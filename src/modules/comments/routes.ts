import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { authEditor, authGuest } from "@middlewares/auth";
import { ErrorResponseSchema } from "@modules/auth/schemas";
import { hasRole } from "@utils/auth_role";
import { rateLimitByIp } from "@utils/rate_limit";
import { validationHook } from "@utils/validation_hook";
import type { Context } from "hono";
import type { AppEnv } from "../../env";
import {
    CommentIdParamSchema,
    CommentListQuerySchema,
    CommentSchema,
    CreateCommentSchema,
    ReplyCommentSchema,
    UnsubscribeSchema,
    UpdateCommentSchema
} from "./schemas";
import {
    createComment,
    deleteComment,
    getCommentById,
    listComments,
    replyToComment,
    unsubscribeCommentNotifications,
    updateComment
} from "./service";

const commentsRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const getClientMeta = (ctx: Context<AppEnv>) => ({
    userAgent: ctx.req.header("User-Agent"),
    ipAddress: ctx.req.header("CF-Connecting-IP"),
    userId: ctx.var.userId,
    isEditor: hasRole(ctx.var.role, "editor")
});

const listCommentsRoute = createRoute({
    method: "get",
    path: "/",
    tags: ["Comments"],
    middleware: [authGuest] as const,
    request: {
        query: CommentListQuerySchema
    },
    responses: {
        200: {
            description: "Threaded comments list",
            content: { "application/json": { schema: z.array(CommentSchema) } }
        },
        404: {
            description: "Target trip or stage not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(listCommentsRoute, async (ctx) => {
    const query = ctx.req.valid("query");
    const isEditor = hasRole(ctx.var.role, "editor");
    const items = await listComments(ctx.env, query, isEditor);

    return ctx.json(items, 200);
});

const createCommentRoute = createRoute({
    method: "post",
    path: "/",
    tags: ["Comments"],
    middleware: [rateLimitByIp("COMMENT_RATE_LIMITER", "comments:create"), authGuest] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: CreateCommentSchema } }
        }
    },
    responses: {
        201: {
            description: "Comment created",
            content: { "application/json": { schema: CommentSchema } }
        },
        403: {
            description: "Turnstile failed or comments disabled",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Target trip or stage not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(createCommentRoute, async (ctx) => {
    const body = ctx.req.valid("json");
    const created = await createComment(ctx.env, body, getClientMeta(ctx));

    return ctx.json(created, 201);
});

const unsubscribeRoute = createRoute({
    method: "post",
    path: "/unsubscribe-notifications",
    tags: ["Comments"],
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: UnsubscribeSchema } }
        }
    },
    responses: {
        204: { description: "Unsubscribed from reply notifications" },
        404: {
            description: "Subscription not found or already unsubscribed",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(unsubscribeRoute, async (ctx) => {
    const body = ctx.req.valid("json");

    await unsubscribeCommentNotifications(ctx.env, body.token);
    return ctx.body(null, 204);
});

const getCommentRoute = createRoute({
    method: "get",
    path: "/{id}",
    tags: ["Comments"],
    middleware: [authGuest] as const,
    request: {
        params: CommentIdParamSchema
    },
    responses: {
        200: {
            description: "Comment detail with replies",
            content: { "application/json": { schema: CommentSchema } }
        },
        404: {
            description: "Comment not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(getCommentRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");
    const isEditor = hasRole(ctx.var.role, "editor");
    const item = await getCommentById(ctx.env, id, isEditor);

    return ctx.json(item, 200);
});

const replyCommentRoute = createRoute({
    method: "post",
    path: "/{id}",
    tags: ["Comments"],
    middleware: [rateLimitByIp("COMMENT_RATE_LIMITER", "comments:reply"), authGuest] as const,
    request: {
        params: CommentIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: ReplyCommentSchema } }
        }
    },
    responses: {
        201: {
            description: "Reply created",
            content: { "application/json": { schema: CommentSchema } }
        },
        403: {
            description: "Turnstile failed or comments disabled",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Parent comment or target post not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(replyCommentRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const created = await replyToComment(ctx.env, id, body, getClientMeta(ctx));

    return ctx.json(created, 201);
});

const updateCommentRoute = createRoute({
    method: "patch",
    path: "/{id}",
    tags: ["Comments"],
    middleware: [authEditor] as const,
    request: {
        params: CommentIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: UpdateCommentSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated comment",
            content: { "application/json": { schema: CommentSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Comment not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(updateCommentRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const updated = await updateComment(ctx.env, id, body);

    return ctx.json(updated, 200);
});

const deleteCommentRoute = createRoute({
    method: "delete",
    path: "/{id}",
    tags: ["Comments"],
    middleware: [authEditor] as const,
    request: {
        params: CommentIdParamSchema
    },
    responses: {
        204: { description: "Comment deleted" },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Comment not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

commentsRoutes.openapi(deleteCommentRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");

    await deleteComment(ctx.env, id);
    return ctx.body(null, 204);
});

export default commentsRoutes;
