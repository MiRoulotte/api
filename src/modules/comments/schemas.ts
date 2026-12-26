import { z } from "@hono/zod-openapi";
import { sanitizePlainText } from "@utils/sanitize";

const commentAuthorNameSchema = z
    .string()
    .max(240)
    .transform((val) => sanitizePlainText(val, false))
    .refine((val) => val.length >= 1, "must be a non-empty string")
    .refine((val) => val.length <= 80, "must be at most 80 characters");

const commentContentSchema = z
    .string()
    .max(6000)
    .transform((val) => sanitizePlainText(val, true))
    .refine((val) => val.length >= 1, "must be a non-empty string")
    .refine((val) => val.length <= 2000, "must be at most 2000 characters");

export const CommentStatusSchema = z
    .enum(["pending", "approved", "spam", "hidden"])
    .openapi("CommentStatus");

export type CommentStatus = z.infer<typeof CommentStatusSchema>;

export interface SerializedComment {
    id: string;
    tripId: string;
    stageId: string | null;
    parentId: string | null;
    userId?: string | null;
    authorName: string;
    content: string;
    status?: CommentStatus;
    url: string;
    replies: SerializedComment[];
    createdAt: string;
    updatedAt: string | null;
}

const BaseCommentSchema = z.object({
    id: z.uuid(),
    tripId: z.uuid(),
    stageId: z.uuid().nullable(),
    parentId: z.uuid().nullable(),
    userId: z.uuid().nullable().optional(),
    authorName: z.string(),
    content: z.string(),
    status: CommentStatusSchema.optional(),
    url: z.url(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().nullable()
});

export const CommentSchema: z.ZodType<SerializedComment> = BaseCommentSchema.extend({
    replies: z.lazy(() => z.array(CommentSchema))
}).openapi("Comment");

export const CommentIdParamSchema = z.object({
    id: z.uuid()
});

export const CommentListQuerySchema = z.object({
    tripId: z.string().trim().min(1).max(120).optional(),
    stageId: z.string().trim().min(1).max(120).optional(),
    status: CommentStatusSchema.optional()
});

export const CreateCommentSchema = z
    .object({
        tripId: z.string().trim().min(1).max(120),
        stageId: z.string().trim().min(1).max(120).nullish(),
        authorName: commentAuthorNameSchema,
        email: z
            .email("must be a valid email")
            .transform((val) => val.trim().toLowerCase())
            .nullish(),
        content: commentContentSchema,
        turnstileToken: z.string().min(1).optional()
    })
    .openapi("CreateCommentRequest");

export const ReplyCommentSchema = z
    .object({
        authorName: commentAuthorNameSchema,
        email: z
            .email("must be a valid email")
            .transform((val) => val.trim().toLowerCase())
            .nullish(),
        content: commentContentSchema,
        turnstileToken: z.string().min(1).optional()
    })
    .openapi("ReplyCommentRequest");

export const UpdateCommentSchema = z
    .object({
        authorName: commentAuthorNameSchema.optional(),
        content: commentContentSchema.optional(),
        status: CommentStatusSchema.optional()
    })
    .openapi("UpdateCommentRequest");

export const UnsubscribeSchema = z
    .object({
        token: z.string().min(1, "Token is required")
    })
    .openapi("UnsubscribeNotificationsRequest");
