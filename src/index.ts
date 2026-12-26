import { OpenAPIHono } from "@hono/zod-openapi";
import authRoutes from "@modules/auth/routes";
import commentsRoutes from "@modules/comments/routes";
import mediaRoutes from "@modules/media/routes";
import stagesRoutes from "@modules/stages/routes";
import tripsRoutes from "@modules/trips/routes";
import usersRoutes from "@modules/users/routes";
import { validationHook } from "@utils/validation_hook";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv } from "./env";

const app = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

app.use("*", secureHeaders());

app.use("*", (ctx, next) =>
    cors({
        origin: [ctx.env.HOST, ctx.env.STUDIO_HOST],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Authorization", "Content-Type", "X-Filename", "X-Turnstile-Token"],
        credentials: true
    })(ctx, next)
);

app.get("/health", (ctx) => ctx.json({ status: "ok" }, 200));

app.route("/auth", authRoutes);
app.route("/users", usersRoutes);
app.route("/comments", commentsRoutes);
app.route("/media", mediaRoutes);
app.route("/trips", tripsRoutes);
app.route("/trips/:tripId/stages", stagesRoutes);

app.use("/openapi.json", async (ctx, next) => {
    if (ctx.env.ENVIRONMENT === "production") {
        return ctx.json({ error: "Not found" }, 404);
    }

    await next();
});

app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: {
        title: "Mi Roulotte API",
        version: "1.0.0",
        description: "Backend API for Mi Roulotte travel blog and studio."
    }
});

app.notFound((ctx) => ctx.json({ error: "Not found" }, 404));

app.onError((err, ctx) => {
    if (err instanceof HTTPException) {
        return ctx.json({ error: err.message }, err.status);
    }

    console.error("Unhandled API error:", err);
    return ctx.json({ error: "Internal server error" }, 500);
});

export default app;
