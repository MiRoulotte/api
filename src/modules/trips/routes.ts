import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authEditor, authGuest } from "@middlewares/auth";
import { ErrorResponseSchema } from "@modules/auth/schemas";
import { hasRole } from "@utils/auth_role";
import { validationHook } from "@utils/validation_hook";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../env";
import {
    CreateTripSchema,
    TripIdOrSlugParamSchema,
    TripIdParamSchema,
    TripListQuerySchema,
    TripListResponseSchema,
    TripSchema,
    UpdateTripSchema
} from "./schemas";
import { createTrip, deleteTrip, getTrip, listTrips, updateTrip } from "./service";

const tripsRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const listTripsRoute = createRoute({
    method: "get",
    path: "/",
    tags: ["Trips"],
    middleware: [authGuest] as const,
    request: {
        query: TripListQuerySchema
    },
    responses: {
        200: {
            description: "Paginated trip list",
            content: { "application/json": { schema: TripListResponseSchema } }
        }
    }
});

tripsRoutes.openapi(listTripsRoute, async (ctx) => {
    const query = ctx.req.valid("query");
    const isEditor = hasRole(ctx.var.role, "editor");
    const result = await listTrips(ctx.env, query, isEditor);

    return ctx.json(result, 200);
});

const createTripRoute = createRoute({
    method: "post",
    path: "/",
    tags: ["Trips"],
    middleware: [authEditor] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: CreateTripSchema } }
        }
    },
    responses: {
        201: {
            description: "Trip created",
            content: { "application/json": { schema: TripSchema } }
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
        409: {
            description: "Trip slug already in use",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

tripsRoutes.openapi(createTripRoute, async (ctx) => {
    const userId = ctx.var.userId;

    if (!userId) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const body = ctx.req.valid("json");
    const created = await createTrip(ctx.env, userId, body);

    return ctx.json(created, 201);
});

const getTripRoute = createRoute({
    method: "get",
    path: "/{idOrSlug}",
    tags: ["Trips"],
    middleware: [authGuest] as const,
    request: {
        params: TripIdOrSlugParamSchema
    },
    responses: {
        200: {
            description: "Trip detail with stage previews",
            content: { "application/json": { schema: TripSchema } }
        },
        404: {
            description: "Trip not found",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

tripsRoutes.openapi(getTripRoute, async (ctx) => {
    const { idOrSlug } = ctx.req.valid("param");
    const isEditor = hasRole(ctx.var.role, "editor");
    const trip = await getTrip(ctx.env, idOrSlug, isEditor);

    return ctx.json(trip, 200);
});

const updateTripRoute = createRoute({
    method: "patch",
    path: "/{id}",
    tags: ["Trips"],
    middleware: [authEditor] as const,
    request: {
        params: TripIdParamSchema,
        body: {
            required: true,
            content: { "application/json": { schema: UpdateTripSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated trip",
            content: { "application/json": { schema: TripSchema } }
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
            description: "Trip slug already in use",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

tripsRoutes.openapi(updateTripRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { id } = ctx.req.valid("param");
    const body = ctx.req.valid("json");
    const updated = await updateTrip(ctx.env, id, { userId, role }, body);

    return ctx.json(updated, 200);
});

const deleteTripRoute = createRoute({
    method: "delete",
    path: "/{id}",
    tags: ["Trips"],
    middleware: [authEditor] as const,
    request: {
        params: TripIdParamSchema
    },
    responses: {
        204: { description: "Trip deleted" },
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
        }
    }
});

tripsRoutes.openapi(deleteTripRoute, async (ctx) => {
    const userId = ctx.var.userId;
    const role = ctx.var.role;

    if (!userId || !role) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const { id } = ctx.req.valid("param");

    await deleteTrip(ctx.env, id, { userId, role });
    return ctx.body(null, 204);
});

export default tripsRoutes;
