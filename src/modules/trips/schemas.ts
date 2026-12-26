import { z } from "@hono/zod-openapi";
import { CommentSchema } from "@modules/comments/schemas";
import { ContentBlocksSchema } from "@utils/sanitize";
import { SlugSchema } from "@utils/slug";
import { ContentStatusSchema, MediaSummarySchema } from "./media_ref";

const VideoUrlSchema = z
    .url("must be a valid URL")
    .refine((val) => val.startsWith("https://"), "must use https://");

export const StagePreviewSchema = z
    .object({
        id: z.uuid(),
        tripId: z.uuid(),
        slug: z.string(),
        name: z.string(),
        title: z.string(),
        description: z.string().nullable(),
        coverMedia: MediaSummarySchema.nullable(),
        status: ContentStatusSchema,
        stageDate: z.iso.datetime(),
        orderIndex: z.number().int(),
        publishedAt: z.iso.datetime().nullable(),
        url: z.url()
    })
    .openapi("StagePreview");

export const TripPreviewSchema = z
    .object({
        id: z.uuid(),
        slug: z.string(),
        name: z.string(),
        title: z.string(),
        description: z.string().nullable(),
        cover: MediaSummarySchema.nullable(),
        videoUrl: z.url().nullable(),
        status: ContentStatusSchema.optional(),
        date: z.iso.datetime(),
        publishedAt: z.iso.datetime().nullable(),
        url: z.url()
    })
    .openapi("TripPreview");

export const TripSchema = TripPreviewSchema.extend({
    content: z.array(z.unknown()),
    version: z.number().int().optional(),
    keywords: z.array(z.string()).nullable(),
    allowComments: z.boolean(),
    authorId: z.uuid().nullable().optional(),
    stages: z.array(StagePreviewSchema),
    comments: z.array(CommentSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().nullable()
}).openapi("Trip");

export const TripListQuerySchema = z.object({
    status: ContentStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(12)
});

export const TripListResponseSchema = z
    .object({
        items: z.array(TripPreviewSchema),
        page: z.number().int(),
        limit: z.number().int(),
        total: z.number().int(),
        totalPages: z.number().int()
    })
    .openapi("TripListResponse");

export const TripIdOrSlugParamSchema = z.object({
    idOrSlug: z.string().trim().min(1).max(120)
});

export const TripIdParamSchema = z.object({
    id: z.uuid()
});

export const CreateTripSchema = z
    .object({
        slug: SlugSchema.optional(),
        name: z.string().trim().min(1).max(120),
        title: z.string().trim().min(1).max(200),
        description: z.string().max(1000).nullish(),
        coverId: z.uuid().nullish(),
        videoUrl: VideoUrlSchema.nullish(),
        content: ContentBlocksSchema.default([]),
        version: z.number().int().min(1).default(2),
        keywords: z.array(z.string().trim().min(1)).nullish(),
        status: ContentStatusSchema.default("draft"),
        allowComments: z.boolean().default(false),
        date: z.iso.datetime({ offset: true })
    })
    .openapi("CreateTripRequest");

export const UpdateTripSchema = z
    .object({
        slug: SlugSchema.optional(),
        name: z.string().trim().min(1).max(120).optional(),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(1000).nullish(),
        coverId: z.uuid().nullish(),
        videoUrl: VideoUrlSchema.nullish(),
        content: ContentBlocksSchema.optional(),
        version: z.number().int().min(1).optional(),
        keywords: z.array(z.string().trim().min(1)).nullish(),
        status: ContentStatusSchema.optional(),
        allowComments: z.boolean().optional(),
        date: z.iso.datetime({ offset: true }).optional()
    })
    .openapi("UpdateTripRequest");
