import { StagesTable, TripsTable } from "@db/schemas";
import type { SerializedComment } from "@modules/comments/schemas";
import { listCommentsForTarget } from "@modules/comments/tree";
import { assertCanManageResource, type Actor } from "@utils/auth_role";
import { isUniqueConstraintError, isUuid, slugify } from "@utils/slug";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings } from "../../env";
import {
    ensureMediaExists,
    loadMediaMap,
    type ContentStatus,
    type MediaSummary
} from "./media_ref";

export interface SerializedStagePreview {
    id: string;
    tripId: string;
    slug: string;
    name: string;
    title: string;
    description: string | null;
    coverMedia: MediaSummary | null;
    status: ContentStatus;
    stageDate: string;
    orderIndex: number;
    publishedAt: string | null;
    url: string;
}

export interface SerializedTripPreview {
    id: string;
    slug: string;
    name: string;
    title: string;
    description: string | null;
    coverMedia: MediaSummary | null;
    videoMedia: MediaSummary | null;
    status: ContentStatus;
    tripDate: string;
    publishedAt: string | null;
    url: string;
}

export interface SerializedTrip extends SerializedTripPreview {
    content: unknown[];
    contentVersion: number;
    keywords: string[] | null;
    allowComments: boolean;
    authorId: string | null;
    stages: SerializedStagePreview[];
    comments: SerializedComment[];
    createdAt: string;
    updatedAt: string | null;
}

const serializeTripPreview = (
    env: AppBindings,
    row: typeof TripsTable.$inferSelect,
    mediaMap: Map<string, MediaSummary>
): SerializedTripPreview => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    title: row.title,
    description: row.description,
    coverMedia: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
    videoMedia: row.videoMediaId ? (mediaMap.get(row.videoMediaId) ?? null) : null,
    status: row.status,
    tripDate: row.tripDate.toISOString(),
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    url: `${env.HOST}/${row.slug}`
});

export const resolveTripRecord = async (
    env: AppBindings,
    idOrSlug: string,
    includeUnpublished: boolean
) => {
    const db = drizzle(env.DB);
    const idCondition = isUuid(idOrSlug)
        ? eq(TripsTable.id, idOrSlug)
        : eq(TripsTable.slug, idOrSlug);
    const whereClause = includeUnpublished
        ? idCondition
        : and(idCondition, eq(TripsTable.status, "published"));

    return await db.select().from(TripsTable).where(whereClause).get();
};

export const listTrips = async (
    env: AppBindings,
    input: { status?: ContentStatus; page: number; limit: number },
    isEditor: boolean
) => {
    const db = drizzle(env.DB);
    const whereClause = isEditor
        ? input.status
            ? eq(TripsTable.status, input.status)
            : undefined
        : eq(TripsTable.status, "published");
    const offset = (input.page - 1) * input.limit;

    const [rows, totalRow] = await Promise.all([
        db
            .select()
            .from(TripsTable)
            .where(whereClause)
            .orderBy(desc(TripsTable.tripDate))
            .limit(input.limit)
            .offset(offset),
        db.select({ total: count() }).from(TripsTable).where(whereClause).get()
    ]);

    const mediaMap = await loadMediaMap(
        db,
        env,
        rows.flatMap((row) => [row.coverMediaId, row.videoMediaId])
    );
    const total = totalRow?.total ?? 0;

    return {
        items: rows.map((row) => serializeTripPreview(env, row, mediaMap)),
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / input.limit))
    };
};

export const getTrip = async (
    env: AppBindings,
    idOrSlug: string,
    isEditor: boolean
): Promise<SerializedTrip> => {
    const trip = await resolveTripRecord(env, idOrSlug, isEditor);

    if (!trip) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    const db = drizzle(env.DB);
    const stageWhere = isEditor
        ? eq(StagesTable.tripId, trip.id)
        : and(eq(StagesTable.tripId, trip.id), eq(StagesTable.status, "published"));

    const [stages, comments] = await Promise.all([
        db
            .select()
            .from(StagesTable)
            .where(stageWhere)
            .orderBy(asc(StagesTable.orderIndex), asc(StagesTable.stageDate)),
        listCommentsForTarget(
            db,
            env,
            {
                tripId: trip.id,
                stageId: null,
                tripSlug: trip.slug,
                stageSlug: null
            },
            isEditor
        )
    ]);

    const mediaMap = await loadMediaMap(db, env, [
        trip.coverMediaId,
        trip.videoMediaId,
        ...stages.map((stage) => stage.coverMediaId)
    ]);

    return {
        ...serializeTripPreview(env, trip, mediaMap),
        content: trip.content,
        contentVersion: trip.contentVersion,
        keywords: trip.keywords,
        allowComments: trip.allowComments,
        authorId: trip.authorId,
        stages: stages.map((stage) => ({
            id: stage.id,
            tripId: stage.tripId,
            slug: stage.slug,
            name: stage.name,
            title: stage.title,
            description: stage.description,
            coverMedia: stage.coverMediaId ? (mediaMap.get(stage.coverMediaId) ?? null) : null,
            status: stage.status,
            stageDate: stage.stageDate.toISOString(),
            orderIndex: stage.orderIndex,
            publishedAt: stage.publishedAt ? stage.publishedAt.toISOString() : null,
            url: `${env.HOST}/${trip.slug}/${stage.slug}`
        })),
        comments,
        createdAt: trip.createdAt.toISOString(),
        updatedAt: trip.updatedAt ? trip.updatedAt.toISOString() : null
    };
};

export const createTrip = async (
    env: AppBindings,
    authorId: string,
    input: {
        slug?: string;
        name: string;
        title: string;
        description?: string | null;
        coverMediaId?: string | null;
        videoMediaId?: string | null;
        content: unknown[];
        contentVersion: number;
        keywords?: string[] | null;
        status: ContentStatus;
        allowComments: boolean;
        tripDate: string;
    }
): Promise<SerializedTrip> => {
    const db = drizzle(env.DB);
    const slug = input.slug ?? slugify(input.name);

    if (!slug) {
        throw new HTTPException(422, { message: "Could not derive a valid slug from name" });
    }

    await ensureMediaExists(db, [input.coverMediaId, input.videoMediaId]);

    try {
        const created = await db
            .insert(TripsTable)
            .values({
                slug,
                name: input.name,
                title: input.title,
                description: input.description ?? null,
                coverMediaId: input.coverMediaId ?? null,
                videoMediaId: input.videoMediaId ?? null,
                content: input.content,
                contentVersion: input.contentVersion,
                keywords: input.keywords ?? null,
                status: input.status,
                allowComments: input.allowComments,
                tripDate: new Date(input.tripDate),
                publishedAt: input.status === "published" ? new Date() : null,
                authorId
            })
            .returning()
            .get();

        return await getTrip(env, created.id, true);
    } catch (err) {
        if (isUniqueConstraintError(err)) {
            throw new HTTPException(409, { message: `Trip slug '${slug}' is already in use` });
        }

        throw err;
    }
};

export const updateTrip = async (
    env: AppBindings,
    id: string,
    actor: Actor,
    input: {
        slug?: string;
        name?: string;
        title?: string;
        description?: string | null;
        coverMediaId?: string | null;
        videoMediaId?: string | null;
        content?: unknown[];
        contentVersion?: number;
        keywords?: string[] | null;
        status?: ContentStatus;
        allowComments?: boolean;
        tripDate?: string;
    }
): Promise<SerializedTrip> => {
    const db = drizzle(env.DB);
    const existing = await db.select().from(TripsTable).where(eq(TripsTable.id, id)).get();

    if (!existing) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    assertCanManageResource(actor, existing.authorId, "trip");

    await ensureMediaExists(db, [input.coverMediaId, input.videoMediaId]);

    const updates: Partial<typeof TripsTable.$inferInsert> = {};

    if (input.slug !== undefined) updates.slug = input.slug;
    if (input.name !== undefined) updates.name = input.name;
    if (input.title !== undefined) updates.title = input.title;
    if (input.description !== undefined) updates.description = input.description;
    if (input.coverMediaId !== undefined) updates.coverMediaId = input.coverMediaId;
    if (input.videoMediaId !== undefined) updates.videoMediaId = input.videoMediaId;
    if (input.content !== undefined) updates.content = input.content;
    if (input.contentVersion !== undefined) updates.contentVersion = input.contentVersion;
    if (input.keywords !== undefined) updates.keywords = input.keywords;
    if (input.allowComments !== undefined) updates.allowComments = input.allowComments;
    if (input.tripDate !== undefined) updates.tripDate = new Date(input.tripDate);

    if (input.status !== undefined) {
        updates.status = input.status;

        if (input.status === "published" && !existing.publishedAt) {
            updates.publishedAt = new Date();
        }
    }

    if (Object.keys(updates).length > 0) {
        try {
            await db.update(TripsTable).set(updates).where(eq(TripsTable.id, id));
        } catch (err) {
            if (isUniqueConstraintError(err)) {
                throw new HTTPException(409, {
                    message: `Trip slug '${input.slug}' is already in use`
                });
            }

            throw err;
        }
    }

    return await getTrip(env, id, true);
};

export const deleteTrip = async (env: AppBindings, id: string, actor: Actor): Promise<void> => {
    const db = drizzle(env.DB);
    const existing = await db
        .select({ id: TripsTable.id, authorId: TripsTable.authorId })
        .from(TripsTable)
        .where(eq(TripsTable.id, id))
        .get();

    if (!existing) {
        throw new HTTPException(404, { message: "Trip not found" });
    }

    assertCanManageResource(actor, existing.authorId, "trip");

    await db.delete(TripsTable).where(eq(TripsTable.id, id));
};
