import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authAdmin } from "@middlewares/auth";
import { ErrorResponseSchema, UserSchema } from "@modules/auth/schemas";
import { validationHook } from "@utils/validation_hook";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../env";
import {
    AdminUpdateUserSchema,
    UserIdParamSchema,
    UserListQuerySchema,
    UserListResponseSchema
} from "./schemas";
import { adminUpdateUser, getUserById, listUsers } from "./service";

const usersRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const listUsersRoute = createRoute({
    method: "get",
    path: "/",
    tags: ["Users"],
    middleware: [authAdmin] as const,
    request: {
        query: UserListQuerySchema
    },
    responses: {
        200: {
            description: "Paginated users list",
            content: { "application/json": { schema: UserListResponseSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Admin role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

usersRoutes.openapi(listUsersRoute, async (ctx) => {
    const query = ctx.req.valid("query");
    const result = await listUsers(ctx.env, query);

    return ctx.json(result, 200);
});

const getUserRoute = createRoute({
    method: "get",
    path: "/{id}",
    tags: ["Users"],
    middleware: [authAdmin] as const,
    request: {
        params: UserIdParamSchema
    },
    responses: {
        200: {
            description: "User detail",
            content: { "application/json": { schema: UserSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Admin role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "User not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

usersRoutes.openapi(getUserRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");
    const user = await getUserById(ctx.env, id);

    return ctx.json(user, 200);
});

const updateUserRoute = createRoute({
    method: "patch",
    path: "/{id}",
    tags: ["Users"],
    middleware: [authAdmin] as const,
    request: {
        params: UserIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: AdminUpdateUserSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated user",
            content: { "application/json": { schema: UserSchema } }
        },
        400: {
            description: "Invalid self-modification",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Admin role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "User not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

usersRoutes.openapi(updateUserRoute, async (ctx) => {
    const actorId = ctx.var.userId;

    if (!actorId) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const updated = await adminUpdateUser(ctx.env, actorId, id, body);

    return ctx.json(updated, 200);
});

export default usersRoutes;
