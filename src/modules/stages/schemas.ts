import { z } from "@hono/zod-openapi";
import { CommentSchema } from "@modules/comments/schemas";
import { ContentStatusSchema } from "@modules/trips/media_ref";
import { StagePreviewSchema } from "@modules/trips/schemas";
import { ContentBlocksSchema } from "@utils/sanitize";
import { SlugSchema } from "@utils/slug";

export const StageSchema = StagePreviewSchema.extend({
    content: z.array(z.unknown()),
    contentVersion: z.number().int(),
    keywords: z.array(z.string()).nullable(),
    allowComments: z.boolean(),
    authorId: z.uuid().nullable(),
    comments: z.array(CommentSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().nullable()
}).openapi("Stage");

export const StageParentParamSchema = z.object({
    tripId: z.string().trim().min(1).max(120)
});

export const StageLookupParamSchema = StageParentParamSchema.extend({
    idOrSlug: z.string().trim().min(1).max(120)
});

export const StageIdParamSchema = StageParentParamSchema.extend({
    id: z.uuid()
});

export const StageListQuerySchema = z.object({
    status: ContentStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50)
});

export const StageListResponseSchema = z
    .object({
        items: z.array(StagePreviewSchema),
        page: z.number().int(),
        limit: z.number().int(),
        total: z.number().int(),
        totalPages: z.number().int()
    })
    .openapi("StageListResponse");

export const CreateStageSchema = z
    .object({
        slug: SlugSchema.optional(),
        name: z.string().trim().min(1).max(120),
        title: z.string().trim().min(1).max(200),
        description: z.string().max(1000).nullish(),
        coverMediaId: z.uuid().nullish(),
        content: ContentBlocksSchema.default([]),
        contentVersion: z.number().int().min(1).default(2),
        keywords: z.array(z.string().trim().min(1)).nullish(),
        status: ContentStatusSchema.default("draft"),
        allowComments: z.boolean().default(false),
        stageDate: z.iso.datetime({ offset: true }),
        orderIndex: z.number().int().min(0).default(0)
    })
    .openapi("CreateStageRequest");

export const UpdateStageSchema = z
    .object({
        slug: SlugSchema.optional(),
        name: z.string().trim().min(1).max(120).optional(),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(1000).nullish(),
        coverMediaId: z.uuid().nullish(),
        content: ContentBlocksSchema.optional(),
        contentVersion: z.number().int().min(1).optional(),
        keywords: z.array(z.string().trim().min(1)).nullish(),
        status: ContentStatusSchema.optional(),
        allowComments: z.boolean().optional(),
        stageDate: z.iso.datetime({ offset: true }).optional(),
        orderIndex: z.number().int().min(0).optional()
    })
    .openapi("UpdateStageRequest");
