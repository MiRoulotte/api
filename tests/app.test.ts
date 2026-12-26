import { describe, expect, it } from "vitest";
import app from "../src/index";

const createTestEnv = (environment: "development" | "production") =>
    ({
        ENVIRONMENT: environment,
        API_HOST:
            environment === "production" ? "https://api.miroulotte.es" : "http://localhost:3010",
        CDN_HOST: "http://localhost:3000",
        HOST: "http://localhost:3000",
        STUDIO_HOST: "http://localhost:3020",
        EMAIL_FROM: "Mi Roulotte <no-reply@miroulotte.es>",
        JWT_SECRET: "test-jwt-secret",
        RESEND_API_KEY: "test-resend-key",
        TURNSTILE_SECRET_KEY: "test-turnstile-key",
        UNSUBSCRIBE_SECRET: "test-unsubscribe-secret",
        AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
        REFRESH_RATE_LIMITER: { limit: async () => ({ success: true }) },
        COMMENT_RATE_LIMITER: { limit: async () => ({ success: true }) }
    }) as unknown as Parameters<typeof app.request>[2];

describe("HTTP contract", () => {
    it("responds ok on /health", async () => {
        const res = await app.request("/health", undefined, createTestEnv("development"));

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: "ok" });
    });

    it("serves /openapi.json in development with all API modules", async () => {
        const res = await app.request("/openapi.json", undefined, createTestEnv("development"));

        expect(res.status).toBe(200);

        const doc = (await res.json()) as { openapi: string; paths: Record<string, unknown> };

        expect(doc.openapi).toBe("3.1.0");
        expect(doc.paths["/auth/login"]).toBeDefined();
        expect(doc.paths["/auth/verify-mfa"]).toBeDefined();
        expect(doc.paths["/users"]).toBeDefined();
        expect(doc.paths["/media"]).toBeDefined();
        expect(doc.paths["/trips"]).toBeDefined();
        expect(doc.paths["/trips/{tripId}/stages"]).toBeDefined();
        expect(doc.paths["/comments"]).toBeDefined();
        expect(doc.paths["/comments/unsubscribe"]).toBeDefined();
        expect(doc.paths["/comments/{id}/replies"]).toBeDefined();
    });

    it("hides /openapi.json in production", async () => {
        const res = await app.request("/openapi.json", undefined, createTestEnv("production"));

        expect(res.status).toBe(404);
    });

    it("returns 404 for unknown routes", async () => {
        const res = await app.request("/does-not-exist", undefined, createTestEnv("development"));

        expect(res.status).toBe(404);
    });

    it("rejects unauthenticated requests on protected endpoints", async () => {
        const env = createTestEnv("development");
        const profile = await app.request("/auth/profile", undefined, env);
        const media = await app.request("/media", undefined, env);
        const users = await app.request("/users", undefined, env);

        expect(profile.status).toBe(401);
        expect(media.status).toBe(401);
        expect(users.status).toBe(401);
    });
});
