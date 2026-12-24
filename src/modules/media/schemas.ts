import { z } from "@hono/zod-openapi";

export const ImageMimeTypes = [
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif"
] as const;

export const AudioMimeTypes = ["audio/mpeg", "audio/wav", "audio/ogg"] as const;
export const VideoMimeTypes = ["video/mp4", "video/webm", "video/ogg"] as const;
export const DocumentMimeTypes = ["application/pdf", "text/plain"] as const;

export const ExtensionByMime: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/ogg": "ogv",
    "application/pdf": "pdf",
    "text/plain": "txt"
};

export const MediaTypeSchema = z.enum(["image", "video", "audio", "document"]).openapi("MediaType");

export const MediaSchema = z
    .object({
        id: z.uuid(),
        r2Key: z.string(),
        url: z.url(),
        type: MediaTypeSchema,
        mimeType: z.string(),
        size: z.number().int(),
        width: z.number().int().nullable(),
        height: z.number().int().nullable(),
        placeholder: z.string().nullable(),
        alt: z.string().nullable(),
        createdBy: z.uuid().nullable(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime().nullable()
    })
    .openapi("Media");

export const MediaListQuerySchema = z.object({
    type: MediaTypeSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(24)
});

export const MediaListResponseSchema = z
    .object({
        items: z.array(MediaSchema),
        page: z.number().int(),
        limit: z.number().int(),
        total: z.number().int(),
        totalPages: z.number().int()
    })
    .openapi("MediaListResponse");

export const MediaIdParamSchema = z.object({
    id: z.uuid()
});

export const UploadMediaQuerySchema = z.object({
    width: z.coerce.number().int().positive().max(4096).optional(),
    height: z.coerce.number().int().positive().max(4096).optional(),
    rotate: z.coerce
        .number()
        .int()
        .refine((val) => [0, 90, 180, 270].includes(val), {
            message: "rotate must be one of 0, 90, 180, 270"
        })
        .optional(),
    quality: z.coerce.number().int().min(1).max(100).optional(),
    format: z.enum(ImageMimeTypes).optional(),
    metaWidth: z.coerce.number().int().positive().optional(),
    metaHeight: z.coerce.number().int().positive().optional(),
    placeholder: z.string().max(128).optional(),
    alt: z.string().max(300).optional()
});

export const UpdateMediaSchema = z
    .object({
        alt: z.string().max(300).nullish(),
        placeholder: z.string().max(128).nullish(),
        width: z.number().int().positive().nullish(),
        height: z.number().int().positive().nullish()
    })
    .openapi("UpdateMediaRequest");

export const DeleteMediaQuerySchema = z.object({
    force: z
        .enum(["true", "false"])
        .transform((val) => val === "true")
        .optional()
});
