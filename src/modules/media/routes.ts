import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authEditor } from "@middlewares/auth";
import { ErrorResponseSchema } from "@modules/auth/schemas";
import { validationHook } from "@utils/validation_hook";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../env";
import {
    DeleteMediaQuerySchema,
    MediaIdParamSchema,
    MediaListQuerySchema,
    MediaListResponseSchema,
    MediaSchema,
    UpdateMediaSchema,
    UploadMediaQuerySchema
} from "./schemas";
import { deleteMedia, getMediaById, listMedia, updateMedia, uploadMedia } from "./service";

const mediaRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const listMediaRoute = createRoute({
    method: "get",
    path: "/",
    tags: ["Media"],
    middleware: [authEditor] as const,
    request: {
        query: MediaListQuerySchema
    },
    responses: {
        200: {
            description: "Paginated media list",
            content: { "application/json": { schema: MediaListResponseSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

mediaRoutes.openapi(listMediaRoute, async (ctx) => {
    const query = ctx.req.valid("query");
    const result = await listMedia(ctx.env, query);

    return ctx.json(result, 200);
});

const uploadMediaRoute = createRoute({
    method: "post",
    path: "/",
    tags: ["Media"],
    middleware: [authEditor] as const,
    request: {
        query: UploadMediaQuerySchema
    },
    responses: {
        201: {
            description: "Uploaded media record",
            content: { "application/json": { schema: MediaSchema } }
        },
        400: {
            description: "Missing headers or empty body",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        413: {
            description: "File too large",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        415: {
            description: "Unsupported file type",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        422: {
            description: "Invalid query params or image optimization failed",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

mediaRoutes.openapi(uploadMediaRoute, async (ctx) => {
    const userId = ctx.var.userId;

    if (!userId) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const options = ctx.req.valid("query");
    const created = await uploadMedia(ctx.env, {
        filename: ctx.req.header("X-Filename"),
        contentType: ctx.req.header("Content-Type"),
        contentLength: ctx.req.header("Content-Length"),
        buffer: () => ctx.req.arrayBuffer(),
        userId,
        options
    });

    return ctx.json(created, 201);
});

const getMediaRoute = createRoute({
    method: "get",
    path: "/{id}",
    tags: ["Media"],
    middleware: [authEditor] as const,
    request: {
        params: MediaIdParamSchema
    },
    responses: {
        200: {
            description: "Media record",
            content: { "application/json": { schema: MediaSchema } }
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
            description: "Media not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

mediaRoutes.openapi(getMediaRoute, async (ctx) => {
    const { id } = ctx.req.valid("param");
    const item = await getMediaById(ctx.env, id);

    return ctx.json(item, 200);
});

const updateMediaRoute = createRoute({
    method: "patch",
    path: "/{id}",
    tags: ["Media"],
    middleware: [authEditor] as const,
    request: {
        params: MediaIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: UpdateMediaSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated media record",
            content: { "application/json": { schema: MediaSchema } }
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
            description: "Media not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

mediaRoutes.openapi(updateMediaRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const updated = await updateMedia(ctx.env, id, { userId, role }, body);

    return ctx.json(updated, 200);
});

const deleteMediaRoute = createRoute({
    method: "delete",
    path: "/{id}",
    tags: ["Media"],
    middleware: [authEditor] as const,
    request: {
        params: MediaIdParamSchema,
        query: DeleteMediaQuerySchema
    },
    responses: {
        204: { description: "Media deleted" },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Media not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        409: {
            description: "Media still referenced by a trip or stage",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

mediaRoutes.openapi(deleteMediaRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { id } = ctx.req.valid("param");
    const { force } = ctx.req.valid("query");

    await deleteMedia(ctx.env, id, { userId, role }, force);
    return ctx.body(null, 204);
});

export default mediaRoutes;
