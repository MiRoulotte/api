import { z } from "@hono/zod-openapi";
import { UserSchema } from "@modules/auth/schemas";

export const UserIdParamSchema = z.object({
    id: z.uuid()
});

export const UserListQuerySchema = z.object({
    role: z.enum(["admin", "editor", "reader"]).optional(),
    isActive: z
        .enum(["true", "false"])
        .transform((val) => val === "true")
        .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(24)
});

export const UserListResponseSchema = z
    .object({
        items: z.array(UserSchema),
        page: z.number().int(),
        limit: z.number().int(),
        total: z.number().int(),
        totalPages: z.number().int()
    })
    .openapi("UserListResponse");

export const AdminUpdateUserSchema = z
    .object({
        username: z.string().trim().min(1).max(80).optional(),
        role: z.enum(["admin", "editor", "reader"]).optional(),
        isActive: z.boolean().optional()
    })
    .openapi("AdminUpdateUserRequest");
