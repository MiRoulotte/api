import { MediaTable } from "@db/schemas";
import { z } from "@hono/zod-openapi";
import { inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings } from "../../env";

export const ContentStatusSchema = z
    .enum(["draft", "published", "archived"])
    .openapi("ContentStatus");

export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const MediaSummarySchema = z
    .object({
        id: z.uuid(),
        url: z.url(),
        type: z.enum(["image", "video", "audio", "document"]),
        mimeType: z.string(),
        width: z.number().int().nullable(),
        height: z.number().int().nullable(),
        placeholder: z.string().nullable(),
        alt: z.string().nullable()
    })
    .openapi("MediaSummary");

export type MediaSummary = z.infer<typeof MediaSummarySchema>;

export const loadMediaMap = async (
    db: DrizzleD1Database,
    env: AppBindings,
    rawIds: Array<string | null | undefined>
): Promise<Map<string, MediaSummary>> => {
    const ids = Array.from(new Set(rawIds.filter((id): id is string => Boolean(id))));
    const map = new Map<string, MediaSummary>();

    if (ids.length === 0) return map;

    const rows = await db
        .select({
            id: MediaTable.id,
            storageKey: MediaTable.storageKey,
            type: MediaTable.type,
            mimeType: MediaTable.mimeType,
            width: MediaTable.width,
            height: MediaTable.height,
            placeholder: MediaTable.placeholder,
            alt: MediaTable.alt
        })
        .from(MediaTable)
        .where(inArray(MediaTable.id, ids));

    for (const row of rows) {
        map.set(row.id, {
            id: row.id,
            url: `${env.CDN_HOST}/${row.storageKey}`,
            type: row.type,
            mimeType: row.mimeType,
            width: row.width,
            height: row.height,
            placeholder: row.placeholder,
            alt: row.alt
        });
    }

    return map;
};

export const ensureMediaExists = async (
    db: DrizzleD1Database,
    rawIds: Array<string | null | undefined>
): Promise<void> => {
    const ids = Array.from(new Set(rawIds.filter((id): id is string => Boolean(id))));

    if (ids.length === 0) return;

    const rows = await db
        .select({ id: MediaTable.id })
        .from(MediaTable)
        .where(inArray(MediaTable.id, ids));

    if (rows.length !== ids.length) {
        throw new HTTPException(400, { message: "Referenced media does not exist" });
    }
};
