import { CommentsTable, CommentSubscriptionsTable, StagesTable, TripsTable } from "@db/schemas";
import { replyCommentTemplate } from "@emails/reply_comment";
import { hmacSha256Hex, sha256Hex } from "@utils/crypto";
import { sendEmail } from "@utils/email";
import { isUuid } from "@utils/slug";
import { verifyTurnstile } from "@utils/turnstile";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings } from "../../env";
import type { CommentStatus, SerializedComment } from "./schemas";
import {
    buildCommentTree,
    buildCommentUrl,
    fetchCommentRowsWithSlugs,
    listCommentsForTarget,
    serializeCommentRow
} from "./tree";

const deriveUnsubscribeToken = async (env: AppBindings, subscriptionId: string): Promise<string> =>
    await hmacSha256Hex(env.UNSUBSCRIBE_SECRET, subscriptionId);

interface ClientMeta {
    userAgent?: string;
    ipAddress?: string;
    userId?: string;
    isEditor: boolean;
}

const enforceTurnstileForPublic = async (
    env: AppBindings,
    token: string | undefined,
    meta: ClientMeta
): Promise<void> => {
    if (meta.isEditor) return;
    if (env.ENVIRONMENT !== "production" && !token) return;

    const result = await verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, meta.ipAddress);

    if (!result.success) {
        throw new HTTPException(403, { message: "Turnstile verification failed" });
    }
};

const resolveCommentTarget = async (
    env: AppBindings,
    tripIdOrSlug: string,
    stageIdOrSlug: string | null | undefined,
    isEditor: boolean
) => {
    const db = drizzle(env.DB);
    const tripWhere = isUuid(tripIdOrSlug)
        ? eq(TripsTable.id, tripIdOrSlug)
        : eq(TripsTable.slug, tripIdOrSlug);
    const trip = await db
        .select({
            id: TripsTable.id,
            slug: TripsTable.slug,
            title: TripsTable.title,
            status: TripsTable.status,
            allowComments: TripsTable.allowComments
        })
        .from(TripsTable)
        .where(isEditor ? tripWhere : and(tripWhere, eq(TripsTable.status, "published")))
        .get();

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    if (!stageIdOrSlug) {
        return {
            tripId: trip.id,
            stageId: null as string | null,
            tripSlug: trip.slug,
            stageSlug: null as string | null,
            title: trip.title,
            allowComments: trip.allowComments
        };
    }

    const stageIdCond = isUuid(stageIdOrSlug)
        ? eq(StagesTable.id, stageIdOrSlug)
        : eq(StagesTable.slug, stageIdOrSlug);
    const stageWhere = isEditor
        ? and(eq(StagesTable.tripId, trip.id), stageIdCond)
        : and(eq(StagesTable.tripId, trip.id), stageIdCond, eq(StagesTable.status, "published"));
    const stage = await db
        .select({
            id: StagesTable.id,
            slug: StagesTable.slug,
            title: StagesTable.title,
            allowComments: StagesTable.allowComments
        })
        .from(StagesTable)
        .where(stageWhere)
        .get();

    if (!stage) {
        throw new HTTPException(404, { message: "Stage not found" });
    }

    return {
        tripId: trip.id,
        stageId: stage.id,
        tripSlug: trip.slug,
        stageSlug: stage.slug,
        title: stage.title,
        allowComments: stage.allowComments
    };
};

const createSubscriptionIfEmail = async (
    env: AppBindings,
    commentId: string,
    email: string | null | undefined
): Promise<void> => {
    if (!email) return;

    const db = drizzle(env.DB);
    const subscriptionId = crypto.randomUUID();
    const rawToken = await deriveUnsubscribeToken(env, subscriptionId);
    const tokenHash = await sha256Hex(rawToken);

    await db.insert(CommentSubscriptionsTable).values({
        id: subscriptionId,
        commentId,
        email,
        tokenHash,
        active: true
    });
};

export const listComments = async (
    env: AppBindings,
    input: { tripId?: string; stageId?: string; status?: CommentStatus },
    isEditor: boolean
): Promise<SerializedComment[]> => {
    const db = drizzle(env.DB);

    if (input.tripId) {
        const target = await resolveCommentTarget(env, input.tripId, input.stageId, isEditor);

        return await listCommentsForTarget(db, env, target, isEditor, input.status);
    }

    const whereClause = isEditor
        ? input.status
            ? eq(CommentsTable.status, input.status)
            : undefined
        : eq(CommentsTable.status, "approved");

    const rows = await fetchCommentRowsWithSlugs(db, whereClause);

    return buildCommentTree(
        rows.map((row) => serializeCommentRow(env, row, isEditor)),
        { includeOrphans: isEditor && Boolean(input.status) }
    );
};

export const getCommentById = async (
    env: AppBindings,
    id: string,
    isEditor: boolean
): Promise<SerializedComment> => {
    const db = drizzle(env.DB);
    const rows = await fetchCommentRowsWithSlugs(
        db,
        isEditor
            ? eq(CommentsTable.id, id)
            : and(eq(CommentsTable.id, id), eq(CommentsTable.status, "approved"))
    );
    const root = rows[0];

    if (!root) {
        throw new HTTPException(404, { message: "Comment not found" });
    }

    const allTargetRows = await fetchCommentRowsWithSlugs(
        db,
        and(
            eq(CommentsTable.tripId, root.comment.tripId),
            root.comment.stageId === null
                ? isNull(CommentsTable.stageId)
                : eq(CommentsTable.stageId, root.comment.stageId),
            ...(isEditor ? [] : [eq(CommentsTable.status, "approved")])
        )
    );
    const tree = buildCommentTree(
        allTargetRows.map((row) => serializeCommentRow(env, row, isEditor))
    );

    const findNode = (nodes: SerializedComment[]): SerializedComment | undefined => {
        for (const node of nodes) {
            if (node.id === id) return node;

            const nested = findNode(node.replies);

            if (nested) return nested;
        }

        return undefined;
    };

    return findNode(tree) ?? serializeCommentRow(env, root, isEditor);
};

export const createComment = async (
    env: AppBindings,
    input: {
        tripId: string;
        stageId?: string | null;
        authorName: string;
        email?: string | null;
        content: string;
        turnstileToken?: string;
    },
    meta: ClientMeta
): Promise<SerializedComment> => {
    await enforceTurnstileForPublic(env, input.turnstileToken, meta);

    const target = await resolveCommentTarget(env, input.tripId, input.stageId, meta.isEditor);

    if (!target.allowComments) {
        throw new HTTPException(403, { message: "Comments are disabled for this post" });
    }

    const db = drizzle(env.DB);
    const created = await db
        .insert(CommentsTable)
        .values({
            tripId: target.tripId,
            stageId: target.stageId,
            userId: meta.userId ?? null,
            authorName: input.authorName,
            content: input.content,
            status: "approved",
            userAgent: meta.userAgent,
            ipAddress: meta.ipAddress
        })
        .returning()
        .get();

    await createSubscriptionIfEmail(env, created.id, input.email);

    return serializeCommentRow(
        env,
        {
            comment: created,
            tripSlug: target.tripSlug,
            stageSlug: target.stageSlug
        },
        meta.isEditor
    );
};

export const replyToComment = async (
    env: AppBindings,
    parentId: string,
    input: {
        authorName: string;
        email?: string | null;
        content: string;
        turnstileToken?: string;
    },
    meta: ClientMeta
): Promise<SerializedComment> => {
    await enforceTurnstileForPublic(env, input.turnstileToken, meta);

    const db = drizzle(env.DB);
    const parentRows = await fetchCommentRowsWithSlugs(
        db,
        meta.isEditor
            ? eq(CommentsTable.id, parentId)
            : and(eq(CommentsTable.id, parentId), eq(CommentsTable.status, "approved"))
    );
    const parentRow = parentRows[0];

    if (!parentRow) {
        throw new HTTPException(404, { message: "Parent comment not found" });
    }

    const target = await resolveCommentTarget(
        env,
        parentRow.comment.tripId,
        parentRow.comment.stageId,
        meta.isEditor
    );

    if (!target.allowComments) {
        throw new HTTPException(403, { message: "Comments are disabled for this post" });
    }

    const created = await db
        .insert(CommentsTable)
        .values({
            tripId: target.tripId,
            stageId: target.stageId,
            parentId: parentRow.comment.id,
            userId: meta.userId ?? null,
            authorName: input.authorName,
            content: input.content,
            status: "approved",
            userAgent: meta.userAgent,
            ipAddress: meta.ipAddress
        })
        .returning()
        .get();

    await createSubscriptionIfEmail(env, created.id, input.email);

    const subscription = await db
        .select({
            id: CommentSubscriptionsTable.id,
            email: CommentSubscriptionsTable.email
        })
        .from(CommentSubscriptionsTable)
        .where(
            and(
                eq(CommentSubscriptionsTable.commentId, parentRow.comment.id),
                eq(CommentSubscriptionsTable.active, true)
            )
        )
        .get();

    if (subscription && subscription.email !== input.email) {
        try {
            const unsubscribeToken = await deriveUnsubscribeToken(env, subscription.id);
            const commentUrl = buildCommentUrl(
                env,
                target.tripSlug,
                target.stageSlug,
                parentRow.comment.id
            );

            await sendEmail(env, {
                to: subscription.email,
                subject: `New Reply to Your Comment in “${target.title}”`,
                html: replyCommentTemplate({
                    username: parentRow.comment.authorName,
                    post: target.title,
                    originalComment: parentRow.comment.content,
                    replySnippet: created.content,
                    url: commentUrl,
                    unsubscribeUrl: `${env.HOST}/unsubscribe-notifications?token=${encodeURIComponent(unsubscribeToken)}`
                })
            });
        } catch (err) {
            console.error("Failed to send reply notification email:", err);
        }
    }

    return serializeCommentRow(
        env,
        {
            comment: created,
            tripSlug: target.tripSlug,
            stageSlug: target.stageSlug
        },
        meta.isEditor
    );
};

export const updateComment = async (
    env: AppBindings,
    id: string,
    input: { authorName?: string; content?: string; status?: CommentStatus }
): Promise<SerializedComment> => {
    const updates: Partial<typeof CommentsTable.$inferInsert> = {};

    if (input.authorName !== undefined) updates.authorName = input.authorName;
    if (input.content !== undefined) updates.content = input.content;
    if (input.status !== undefined) updates.status = input.status;

    const db = drizzle(env.DB);

    if (Object.keys(updates).length > 0) {
        const updated = await db
            .update(CommentsTable)
            .set(updates)
            .where(eq(CommentsTable.id, id))
            .returning({ id: CommentsTable.id })
            .get();

        if (!updated) {
            throw new HTTPException(404, { message: "Comment not found" });
        }
    }

    return await getCommentById(env, id, true);
};

export const deleteComment = async (env: AppBindings, id: string): Promise<void> => {
    const db = drizzle(env.DB);
    const deleted = await db
        .delete(CommentsTable)
        .where(eq(CommentsTable.id, id))
        .returning({ id: CommentsTable.id })
        .get();

    if (!deleted) {
        throw new HTTPException(404, { message: "Comment not found" });
    }
};

export const unsubscribeCommentNotifications = async (
    env: AppBindings,
    token: string
): Promise<void> => {
    const tokenHash = await sha256Hex(token);
    const db = drizzle(env.DB);
    const updated = await db
        .update(CommentSubscriptionsTable)
        .set({
            active: false,
            unsubscribedAt: new Date()
        })
        .where(
            and(
                eq(CommentSubscriptionsTable.tokenHash, tokenHash),
                eq(CommentSubscriptionsTable.active, true)
            )
        )
        .returning({ id: CommentSubscriptionsTable.id })
        .get();

    if (!updated) {
        throw new HTTPException(404, { message: "Subscription not found" });
    }
};
