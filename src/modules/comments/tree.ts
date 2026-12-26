import { CommentsTable, StagesTable, TripsTable } from "@db/schemas";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { AppBindings } from "../../env";
import type { CommentStatus, SerializedComment } from "./schemas";

interface CommentRowWithSlugs {
    comment: typeof CommentsTable.$inferSelect;
    tripSlug: string;
    stageSlug: string | null;
}

export const buildCommentUrl = (
    env: AppBindings,
    tripSlug: string,
    stageSlug: string | null,
    commentId: string
): string =>
    stageSlug
        ? `${env.HOST}/${tripSlug}/${stageSlug}/#${commentId}`
        : `${env.HOST}/${tripSlug}/#${commentId}`;

export const serializeCommentRow = (
    env: AppBindings,
    row: CommentRowWithSlugs,
    isEditor: boolean = false
): SerializedComment => ({
    id: row.comment.id,
    tripId: row.comment.tripId,
    stageId: row.comment.stageId,
    parentId: row.comment.parentId,
    ...(isEditor ? { userId: row.comment.userId, status: row.comment.status } : {}),
    authorName: row.comment.authorName,
    content: row.comment.content,
    url: buildCommentUrl(env, row.tripSlug, row.stageSlug, row.comment.id),
    replies: [],
    createdAt: row.comment.createdAt.toISOString(),
    updatedAt: row.comment.updatedAt ? row.comment.updatedAt.toISOString() : null
});

export const buildCommentTree = (
    items: SerializedComment[],
    options?: { includeOrphans?: boolean }
): SerializedComment[] => {
    const includeOrphans = options?.includeOrphans ?? false;
    const map = new Map<string, SerializedComment>();

    for (const item of items) {
        map.set(item.id, { ...item, replies: [] });
    }

    const roots: SerializedComment[] = [];

    for (const item of items) {
        const node = map.get(item.id)!;
        const parent = item.parentId ? map.get(item.parentId) : undefined;

        if (parent) {
            parent.replies.push(node);
        } else if (!item.parentId || includeOrphans) {
            roots.push(node);
        }
    }

    return roots;
};

export const listCommentsForTarget = async (
    db: DrizzleD1Database,
    env: AppBindings,
    target: {
        tripId: string;
        stageId: string | null;
        tripSlug: string;
        stageSlug: string | null;
    },
    isEditor: boolean,
    statusFilter?: CommentStatus
): Promise<SerializedComment[]> => {
    const conditions = [
        eq(CommentsTable.tripId, target.tripId),
        target.stageId === null
            ? isNull(CommentsTable.stageId)
            : eq(CommentsTable.stageId, target.stageId)
    ];

    if (isEditor) {
        if (statusFilter) {
            conditions.push(eq(CommentsTable.status, statusFilter));
        }
    } else {
        conditions.push(eq(CommentsTable.status, "approved"));
    }

    const rows = await db
        .select()
        .from(CommentsTable)
        .where(and(...conditions))
        .orderBy(asc(CommentsTable.createdAt));

    return buildCommentTree(
        rows.map((comment) =>
            serializeCommentRow(
                env,
                {
                    comment,
                    tripSlug: target.tripSlug,
                    stageSlug: target.stageSlug
                },
                isEditor
            )
        ),
        { includeOrphans: isEditor && Boolean(statusFilter) }
    );
};

export const fetchCommentRowsWithSlugs = async (
    db: DrizzleD1Database,
    whereClause?: ReturnType<typeof and> | ReturnType<typeof eq>
): Promise<CommentRowWithSlugs[]> => {
    const baseQuery = db
        .select({
            comment: CommentsTable,
            tripSlug: TripsTable.slug,
            stageSlug: StagesTable.slug
        })
        .from(CommentsTable)
        .innerJoin(TripsTable, eq(CommentsTable.tripId, TripsTable.id))
        .leftJoin(StagesTable, eq(CommentsTable.stageId, StagesTable.id));

    return whereClause
        ? await baseQuery.where(whereClause).orderBy(asc(CommentsTable.createdAt))
        : await baseQuery.orderBy(asc(CommentsTable.createdAt));
};
