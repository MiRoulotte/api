import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authEditor, authGuest } from "@middlewares/auth";
import { ErrorResponseSchema } from "@modules/auth/schemas";
import { hasRole } from "@utils/auth_role";
import { validationHook } from "@utils/validation_hook";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../env";
import {
    CreateStageSchema,
    StageIdParamSchema,
    StageListQuerySchema,
    StageListResponseSchema,
    StageLookupParamSchema,
    StageParentParamSchema,
    StageSchema,
    UpdateStageSchema
} from "./schemas";
import { createStage, deleteStage, getStage, listStages, updateStage } from "./service";

const stagesRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const listStagesRoute = createRoute({
    method: "get",
    path: "/",
    tags: ["Stages"],
    middleware: [authGuest] as const,
    request: {
        params: StageParentParamSchema,
        query: StageListQuerySchema
    },
    responses: {
        200: {
            description: "Paginated stage list for a trip",
            content: { "application/json": { schema: StageListResponseSchema } }
        },
        404: {
            description: "Trip not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

stagesRoutes.openapi(listStagesRoute, async (ctx) => {
    const { tripId } = ctx.req.valid("param");
    const query = ctx.req.valid("query");
    const isEditor = hasRole(ctx.var.role, "editor");
    const result = await listStages(ctx.env, tripId, query, isEditor);

    return ctx.json(result, 200);
});

const createStageRoute = createRoute({
    method: "post",
    path: "/",
    tags: ["Stages"],
    middleware: [authEditor] as const,
    request: {
        params: StageParentParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: CreateStageSchema } }
        }
    },
    responses: {
        201: {
            description: "Stage created",
            content: { "application/json": { schema: StageSchema } }
        },
        400: {
            description: "Referenced media not found",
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
        404: {
            description: "Trip not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        409: {
            description: "Stage slug already in use for this trip",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

stagesRoutes.openapi(createStageRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { tripId } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const created = await createStage(ctx.env, tripId, { userId, role }, body);

    return ctx.json(created, 201);
});

const getStageRoute = createRoute({
    method: "get",
    path: "/{idOrSlug}",
    tags: ["Stages"],
    middleware: [authGuest] as const,
    request: {
        params: StageLookupParamSchema
    },
    responses: {
        200: {
            description: "Stage detail",
            content: { "application/json": { schema: StageSchema } }
        },
        404: {
            description: "Trip or stage not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

stagesRoutes.openapi(getStageRoute, async (ctx) => {
    const { tripId, idOrSlug } = ctx.req.valid("param");
    const isEditor = hasRole(ctx.var.role, "editor");
    const stage = await getStage(ctx.env, tripId, idOrSlug, isEditor);

    return ctx.json(stage, 200);
});

const updateStageRoute = createRoute({
    method: "patch",
    path: "/{id}",
    tags: ["Stages"],
    middleware: [authEditor] as const,
    request: {
        params: StageIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: UpdateStageSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated stage",
            content: { "application/json": { schema: StageSchema } }
        },
        400: {
            description: "Referenced media not found",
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
        404: {
            description: "Trip or stage not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        409: {
            description: "Stage slug already in use for this trip",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

stagesRoutes.openapi(updateStageRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { tripId, id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const updated = await updateStage(ctx.env, tripId, id, { userId, role }, body);

    return ctx.json(updated, 200);
});

const deleteStageRoute = createRoute({
    method: "delete",
    path: "/{id}",
    tags: ["Stages"],
    middleware: [authEditor] as const,
    request: {
        params: StageIdParamSchema
    },
    responses: {
        204: { description: "Stage deleted" },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "Editor role required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        404: {
            description: "Trip or stage not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

stagesRoutes.openapi(deleteStageRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { tripId, id } = ctx.req.valid("param");

    await deleteStage(ctx.env, tripId, id, { userId, role });
    return ctx.body(null, 204);
});

export default stagesRoutes;
