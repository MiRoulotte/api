import { StagesTable } from "@db/schemas";
import type { SerializedComment } from "@modules/comments/schemas";
import { listCommentsForTarget } from "@modules/comments/tree";
import {
    ensureMediaExists,
    loadMediaMap,
    type ContentStatus,
    type MediaSummary
} from "@modules/trips/media_ref";
import { resolveTripRecord, type SerializedStagePreview } from "@modules/trips/service";
import { assertCanManageResource, type Actor } from "@utils/auth_role";
import { isUniqueConstraintError, isUuid, slugify } from "@utils/slug";
import { and, asc, count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings } from "../../env";

export interface SerializedStage extends SerializedStagePreview {
    content: unknown[];
    contentVersion: number;
    keywords: string[] | null;
    allowComments: boolean;
    authorId: string | null;
    comments: SerializedComment[];
    createdAt: string;
    updatedAt: string | null;
}

const serializeStagePreview = (
    env: AppBindings,
    tripSlug: string,
    row: typeof StagesTable.$inferSelect,
    mediaMap: Map<string, MediaSummary>
): SerializedStagePreview => ({
    id: row.id,
    tripId: row.tripId,
    slug: row.slug,
    name: row.name,
    title: row.title,
    description: row.description,
    coverMedia: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
    status: row.status,
    stageDate: row.stageDate.toISOString(),
    orderIndex: row.orderIndex,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    url: `${env.HOST}/${tripSlug}/${row.slug}`
});

export const listStages = async (
    env: AppBindings,
    tripIdOrSlug: string,
    input: { status?: ContentStatus; page: number; limit: number },
    isEditor: boolean
) => {
    const trip = await resolveTripRecord(env, tripIdOrSlug, isEditor);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    const db = drizzle(env.DB);
    const whereClause = isEditor
        ? input.status
            ? and(eq(StagesTable.tripId, trip.id), eq(StagesTable.status, input.status))
            : eq(StagesTable.tripId, trip.id)
        : and(eq(StagesTable.tripId, trip.id), eq(StagesTable.status, "published"));
    const offset = (input.page - 1) * input.limit;

    const [rows, totalRow] = await Promise.all([
        db
            .select()
            .from(StagesTable)
            .where(whereClause)
            .orderBy(asc(StagesTable.orderIndex), asc(StagesTable.stageDate))
            .limit(input.limit)
            .offset(offset),
        db.select({ total: count() }).from(StagesTable).where(whereClause).get()
    ]);

    const mediaMap = await loadMediaMap(
        db,
        env,
        rows.map((row) => row.coverMediaId)
    );
    const total = totalRow?.total ?? 0;

    return {
        items: rows.map((row) => serializeStagePreview(env, trip.slug, row, mediaMap)),
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / input.limit))
    };
};

export const getStage = async (
    env: AppBindings,
    tripIdOrSlug: string,
    stageIdOrSlug: string,
    isEditor: boolean
): Promise<SerializedStage> => {
    const trip = await resolveTripRecord(env, tripIdOrSlug, isEditor);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    const db = drizzle(env.DB);
    const idCondition = isUuid(stageIdOrSlug)
        ? eq(StagesTable.id, stageIdOrSlug)
        : eq(StagesTable.slug, stageIdOrSlug);
    const whereClause = isEditor
        ? and(eq(StagesTable.tripId, trip.id), idCondition)
        : and(eq(StagesTable.tripId, trip.id), idCondition, eq(StagesTable.status, "published"));

    const stage = await db.select().from(StagesTable).where(whereClause).get();

    if (!stage) {
        throw new HTTPException(404, { message: "Stage not found" });
    }

    const [mediaMap, comments] = await Promise.all([
        loadMediaMap(db, env, [stage.coverMediaId]),
        listCommentsForTarget(
            db,
            env,
            {
                tripId: trip.id,
                stageId: stage.id,
                tripSlug: trip.slug,
                stageSlug: stage.slug
            },
            isEditor
        )
    ]);

    return {
        ...serializeStagePreview(env, trip.slug, stage, mediaMap),
        content: stage.content,
        contentVersion: stage.contentVersion,
        keywords: stage.keywords,
        allowComments: stage.allowComments,
        authorId: stage.authorId,
        comments,
        createdAt: stage.createdAt.toISOString(),
        updatedAt: stage.updatedAt ? stage.updatedAt.toISOString() : null
    };
};

export const createStage = async (
    env: AppBindings,
    tripIdOrSlug: string,
    actor: Actor,
    input: {
        slug?: string;
        name: string;
        title: string;
        description?: string | null;
        coverMediaId?: string | null;
        content: unknown[];
        contentVersion: number;
        keywords?: string[] | null;
        status: ContentStatus;
        allowComments: boolean;
        stageDate: string;
        orderIndex: number;
    }
): Promise<SerializedStage> => {
    const trip = await resolveTripRecord(env, tripIdOrSlug, true);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    assertCanManageResource(actor, trip.authorId, "trip");

    const slug = input.slug ?? slugify(input.name);

    if (!slug) {
        throw new HTTPException(422, { message: "Could not derive a valid slug from name" });
    }

    const db = drizzle(env.DB);

    await ensureMediaExists(db, [input.coverMediaId]);

    try {
        const created = await db
            .insert(StagesTable)
            .values({
                tripId: trip.id,
                slug,
                name: input.name,
                title: input.title,
                description: input.description ?? null,
                coverMediaId: input.coverMediaId ?? null,
                content: input.content,
                contentVersion: input.contentVersion,
                keywords: input.keywords ?? null,
                status: input.status,
                allowComments: input.allowComments,
                stageDate: new Date(input.stageDate),
                orderIndex: input.orderIndex,
                publishedAt: input.status === "published" ? new Date() : null,
                authorId: actor.userId
            })
            .returning()
            .get();

        return await getStage(env, trip.id, created.id, true);
    } catch (err) {
        if (isUniqueConstraintError(err)) {
            throw new HTTPException(409, {
                message: `Stage slug '${slug}' is already in use for this trip`
            });
        }

        throw err;
    }
};

export const updateStage = async (
    env: AppBindings,
    tripIdOrSlug: string,
    stageId: string,
    actor: Actor,
    input: {
        slug?: string;
        name?: string;
        title?: string;
        description?: string | null;
        coverMediaId?: string | null;
        content?: unknown[];
        contentVersion?: number;
        keywords?: string[] | null;
        status?: ContentStatus;
        allowComments?: boolean;
        stageDate?: string;
        orderIndex?: number;
    }
): Promise<SerializedStage> => {
    const trip = await resolveTripRecord(env, tripIdOrSlug, true);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    const db = drizzle(env.DB);
    const existing = await db
        .select()
        .from(StagesTable)
        .where(and(eq(StagesTable.tripId, trip.id), eq(StagesTable.id, stageId)))
        .get();

    if (!existing) {
        throw new HTTPException(404, { message: "Stage not found" });
    }

    assertCanManageResource(actor, existing.authorId, "stage");

    await ensureMediaExists(db, [input.coverMediaId]);

    const updates: Partial<typeof StagesTable.$inferInsert> = {};

    if (input.slug !== undefined) updates.slug = input.slug;
    if (input.name !== undefined) updates.name = input.name;
    if (input.title !== undefined) updates.title = input.title;
    if (input.description !== undefined) updates.description = input.description;
    if (input.coverMediaId !== undefined) updates.coverMediaId = input.coverMediaId;
    if (input.content !== undefined) updates.content = input.content;
    if (input.contentVersion !== undefined) updates.contentVersion = input.contentVersion;
    if (input.keywords !== undefined) updates.keywords = input.keywords;
    if (input.allowComments !== undefined) updates.allowComments = input.allowComments;
    if (input.stageDate !== undefined) updates.stageDate = new Date(input.stageDate);
    if (input.orderIndex !== undefined) updates.orderIndex = input.orderIndex;

    if (input.status !== undefined) {
        updates.status = input.status;

        if (input.status === "published" && !existing.publishedAt) {
            updates.publishedAt = new Date();
        }
    }

    if (Object.keys(updates).length > 0) {
        try {
            await db
                .update(StagesTable)
                .set(updates)
                .where(and(eq(StagesTable.tripId, trip.id), eq(StagesTable.id, stageId)));
        } catch (err) {
            if (isUniqueConstraintError(err)) {
                throw new HTTPException(409, {
                    message: `Stage slug '${input.slug}' is already in use for this trip`
                });
            }

            throw err;
        }
    }

    return await getStage(env, trip.id, stageId, true);
};

export const deleteStage = async (
    env: AppBindings,
    tripIdOrSlug: string,
    stageId: string,
    actor: Actor
): Promise<void> => {
    const trip = await resolveTripRecord(env, tripIdOrSlug, true);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    const db = drizzle(env.DB);
    const existing = await db
        .select({ id: StagesTable.id, authorId: StagesTable.authorId })
        .from(StagesTable)
        .where(and(eq(StagesTable.tripId, trip.id), eq(StagesTable.id, stageId)))
        .get();

    if (!existing) {
        throw new HTTPException(404, { message: "Stage not found" });
    }

    assertCanManageResource(actor, existing.authorId, "stage");

    await db
        .delete(StagesTable)
        .where(and(eq(StagesTable.tripId, trip.id), eq(StagesTable.id, stageId)));
};
