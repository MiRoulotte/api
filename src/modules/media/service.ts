import { MediaTable, StagesTable, TripsTable } from "@db/schemas";
import { assertCanManageResource, type Actor } from "@utils/auth_role";
import { generateOpaqueToken } from "@utils/crypto";
import { arrayBufferToStream, sanitizeFilename, streamToArrayBuffer } from "@utils/file";
import { count, desc, eq, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings } from "../../env";
import {
    AudioMimeTypes,
    DocumentMimeTypes,
    ExtensionByMime,
    ImageMimeTypes,
    VideoMimeTypes
} from "./schemas";

type MediaType = "image" | "video" | "audio" | "document";

const MAX_UPLOAD_BYTES: Record<MediaType, number> = {
    image: 15 * 1024 * 1024, // 15 MB
    audio: 25 * 1024 * 1024, // 25 MB
    document: 15 * 1024 * 1024, // 15 MB
    video: 80 * 1024 * 1024 // 80 MB
};

const FOLDER_BY_TYPE: Record<MediaType, string> = {
    image: "images",
    audio: "audios",
    video: "videos",
    document: "documents"
};

export interface SerializedMedia {
    id: string;
    r2Key: string;
    url: string;
    type: MediaType;
    mimeType: string;
    size: number;
    width: number | null;
    height: number | null;
    placeholder: string | null;
    alt: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string | null;
}

const serializeMedia = (
    env: AppBindings,
    row: typeof MediaTable.$inferSelect
): SerializedMedia => ({
    id: row.id,
    r2Key: row.r2Key,
    url: `${env.CDN_HOST}/${row.r2Key}`,
    type: row.type,
    mimeType: row.mimeType,
    size: row.size,
    width: row.width,
    height: row.height,
    placeholder: row.placeholder,
    alt: row.alt,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null
});

const resolveMediaType = (mimeType: string): MediaType | null => {
    if ((ImageMimeTypes as readonly string[]).includes(mimeType)) return "image";
    if ((AudioMimeTypes as readonly string[]).includes(mimeType)) return "audio";
    if ((VideoMimeTypes as readonly string[]).includes(mimeType)) return "video";
    if ((DocumentMimeTypes as readonly string[]).includes(mimeType)) return "document";

    return null;
};

export const listMedia = async (
    env: AppBindings,
    input: { type?: MediaType; page: number; limit: number }
) => {
    const db = drizzle(env.DB);
    const whereClause = input.type ? eq(MediaTable.type, input.type) : undefined;
    const offset = (input.page - 1) * input.limit;

    const [rows, totalRow] = await Promise.all([
        db
            .select()
            .from(MediaTable)
            .where(whereClause)
            .orderBy(desc(MediaTable.createdAt))
            .limit(input.limit)
            .offset(offset),
        db.select({ total: count() }).from(MediaTable).where(whereClause).get()
    ]);

    const total = totalRow?.total ?? 0;

    return {
        items: rows.map((row) => serializeMedia(env, row)),
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / input.limit))
    };
};

export const getMediaById = async (env: AppBindings, id: string): Promise<SerializedMedia> => {
    const db = drizzle(env.DB);
    const row = await db.select().from(MediaTable).where(eq(MediaTable.id, id)).get();

    if (!row) {
        throw new HTTPException(404, { message: "Media not found" });
    }

    return serializeMedia(env, row);
};

export const uploadMedia = async (
    env: AppBindings,
    input: {
        filename: string | undefined;
        contentType: string | undefined;
        contentLength: string | undefined;
        buffer: () => Promise<ArrayBuffer>;
        userId: string;
        options: {
            width?: number;
            height?: number;
            rotate?: number;
            quality?: number;
            format?: (typeof ImageMimeTypes)[number];
            metaWidth?: number;
            metaHeight?: number;
            placeholder?: string;
            alt?: string;
        };
    }
): Promise<SerializedMedia> => {
    if (!input.filename) {
        throw new HTTPException(400, { message: "X-Filename header is required" });
    }

    const normalizedMime = input.contentType?.split(";")[0]?.trim().toLowerCase();

    if (!normalizedMime) {
        throw new HTTPException(400, { message: "Content-Type header is required" });
    }

    const mediaType = resolveMediaType(normalizedMime);

    if (!mediaType) {
        throw new HTTPException(415, { message: "Unsupported file type" });
    }

    const maxBytes = MAX_UPLOAD_BYTES[mediaType];
    const declaredLength = input.contentLength ? Number(input.contentLength) : undefined;

    if (declaredLength !== undefined && declaredLength > maxBytes) {
        throw new HTTPException(413, {
            message: `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`
        });
    }

    let buffer = await input.buffer();
    let finalMime = normalizedMime;

    if (buffer.byteLength === 0) {
        throw new HTTPException(400, { message: "Empty request body" });
    }

    if (buffer.byteLength > maxBytes) {
        throw new HTTPException(413, {
            message: `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`
        });
    }

    const { options } = input;
    const shouldTransform =
        mediaType === "image" &&
        (options.width !== undefined ||
            options.height !== undefined ||
            options.rotate !== undefined ||
            options.quality !== undefined ||
            options.format !== undefined);

    if (shouldTransform) {
        try {
            const outputFormat = (options.format ?? finalMime) as (typeof ImageMimeTypes)[number];
            const transformed = await env.IMAGES.input(arrayBufferToStream(buffer))
                .transform({
                    width: options.width,
                    height: options.height,
                    rotate: options.rotate as 0 | 90 | 180 | 270 | undefined,
                    fit: "scale-down"
                })
                .output({
                    format: outputFormat,
                    quality: options.quality ?? 85
                });

            buffer = await streamToArrayBuffer(transformed.image());
            finalMime = transformed.contentType();
        } catch {
            throw new HTTPException(422, { message: "Image optimization failed" });
        }
    }

    const extension = ExtensionByMime[finalMime] ?? ExtensionByMime[normalizedMime];
    const safeName = sanitizeFilename(input.filename);
    const suffix = generateOpaqueToken(6);
    const r2Key = `${FOLDER_BY_TYPE[mediaType]}/${safeName}_${suffix}.${extension}`;

    const uploaded = await env.BUCKET.put(r2Key, buffer, {
        httpMetadata: {
            contentType: finalMime,
            cacheControl: "public, max-age=31536000, immutable",
            contentDisposition: "inline"
        }
    });

    const db = drizzle(env.DB);

    try {
        const created = await db
            .insert(MediaTable)
            .values({
                r2Key: uploaded.key,
                type: mediaType,
                mimeType: finalMime,
                size: uploaded.size,
                width: options.metaWidth ?? null,
                height: options.metaHeight ?? null,
                placeholder: options.placeholder ?? null,
                alt: options.alt ?? null,
                createdBy: input.userId
            })
            .returning()
            .get();

        return serializeMedia(env, created);
    } catch (err) {
        await env.BUCKET.delete(uploaded.key);
        throw err;
    }
};

export const updateMedia = async (
    env: AppBindings,
    id: string,
    actor: Actor,
    input: {
        alt?: string | null;
        placeholder?: string | null;
        width?: number | null;
        height?: number | null;
    }
): Promise<SerializedMedia> => {
    const db = drizzle(env.DB);
    const existing = await db.select().from(MediaTable).where(eq(MediaTable.id, id)).get();

    if (!existing) {
        throw new HTTPException(404, { message: "Media not found" });
    }

    assertCanManageResource(actor, existing.createdBy, "media");

    const updates: Partial<typeof MediaTable.$inferInsert> = {};

    if (input.alt !== undefined) updates.alt = input.alt;
    if (input.placeholder !== undefined) updates.placeholder = input.placeholder;
    if (input.width !== undefined) updates.width = input.width;
    if (input.height !== undefined) updates.height = input.height;

    if (Object.keys(updates).length === 0) {
        return serializeMedia(env, existing);
    }

    const updated = await db
        .update(MediaTable)
        .set(updates)
        .where(eq(MediaTable.id, id))
        .returning()
        .get();

    if (!updated) {
        throw new HTTPException(404, { message: "Media not found" });
    }

    return serializeMedia(env, updated);
};

export const deleteMedia = async (
    env: AppBindings,
    id: string,
    actor: Actor,
    force: boolean = false
): Promise<void> => {
    const db = drizzle(env.DB);
    const existing = await db.select().from(MediaTable).where(eq(MediaTable.id, id)).get();

    if (!existing) {
        throw new HTTPException(404, { message: "Media not found" });
    }

    assertCanManageResource(actor, existing.createdBy, "media");

    if (!force) {
        const [tripRef, stageRef] = await Promise.all([
            db
                .select({ id: TripsTable.id })
                .from(TripsTable)
                .where(or(eq(TripsTable.coverMediaId, id), eq(TripsTable.videoMediaId, id)))
                .get(),
            db
                .select({ id: StagesTable.id })
                .from(StagesTable)
                .where(eq(StagesTable.coverMediaId, id))
                .get()
        ]);

        if (tripRef || stageRef) {
            throw new HTTPException(409, {
                message: "Media is referenced as a cover or video; pass ?force=true to delete"
            });
        }
    }

    await db.delete(MediaTable).where(eq(MediaTable.id, id));
    await env.BUCKET.delete(existing.r2Key);
};
