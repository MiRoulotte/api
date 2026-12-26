import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "../helpers/test_env";

const TINY_PNG = new Uint8Array(
    Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64"
    )
);

describe("media endpoints", () => {
    let ctx: ReturnType<typeof createTestContext>;

    beforeEach(() => {
        ctx = createTestContext();
    });

    afterEach(() => {
        ctx.close();
    });

    it("uploads, transforms, lists, updates, enforces ownership, and deletes media", async () => {
        const admin = await ctx.seedUser({ email: "admin@miroulotte.es", role: "admin" });
        const editorA = await ctx.seedUser({ email: "a@miroulotte.es", role: "editor" });
        const editorB = await ctx.seedUser({ email: "b@miroulotte.es", role: "editor" });
        const reader = await ctx.seedUser({ email: "r@miroulotte.es", role: "reader" });

        const adminToken = (await ctx.loginAs(admin.email)).token;
        const tokenA = (await ctx.loginAs(editorA.email)).token;
        const tokenB = (await ctx.loginAs(editorB.email)).token;
        const readerToken = (await ctx.loginAs(reader.email)).token;

        expect((await ctx.request("/media")).status).toBe(401);
        expect((await ctx.request("/media", { token: readerToken })).status).toBe(403);

        const unsupported = await ctx.request("/media", {
            method: "POST",
            token: tokenA,
            headers: { "X-Filename": "evil.exe", "Content-Type": "application/x-msdownload" },
            body: TINY_PNG
        });

        expect(unsupported.status).toBe(415);

        const uploaded = await ctx.request<Record<string, unknown>>(
            "/media?maxWidth=800&format=image/webp&width=800&height=600&alt=Portada&placeholder=LEHV6n",
            {
                method: "POST",
                token: tokenA,
                headers: { "X-Filename": "Pirineos Foto.PNG", "Content-Type": "image/png" },
                body: TINY_PNG
            }
        );

        expect(uploaded.status).toBe(201);
        expect(ctx.wasImageTransformed()).toBe(true);
        expect(uploaded.data?.url).toBeTypeOf("string");
        expect(uploaded.data?.key).toBeUndefined();
        expect(uploaded.data?.width).toBe(800);
        expect(uploaded.data?.height).toBe(600);
        expect(uploaded.data?.alt).toBe("Portada");
        expect(uploaded.data?.placeholder).toBe("LEHV6n");

        const mediaId = uploaded.data!.id as string;

        const list = await ctx.request<{ items: Array<{ id: string }>; total: number }>(
            "/media?type=image&page=1&limit=10",
            { token: tokenA }
        );

        expect(list.status).toBe(200);
        expect(list.data?.total).toBe(1);
        expect(list.data?.items[0].id).toBe(mediaId);

        const detail = await ctx.request<{ id: string }>(`/media/${mediaId}`, { token: tokenA });

        expect(detail.status).toBe(200);

        const forbiddenPatch = await ctx.request(`/media/${mediaId}`, {
            method: "PATCH",
            token: tokenB,
            json: { alt: "Hijacked" }
        });

        expect(forbiddenPatch.status).toBe(403);

        const patched = await ctx.request<{ alt: string }>(`/media/${mediaId}`, {
            method: "PATCH",
            token: tokenA,
            json: { alt: "Nueva portada" }
        });

        expect(patched.status).toBe(200);
        expect(patched.data?.alt).toBe("Nueva portada");

        const trip = await ctx.request<{ id: string }>("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "pirineos-media-test",
                name: "Pirineos",
                title: "Pirineos",
                coverId: mediaId,
                content: [],
                status: "published",
                date: "2026-07-15T10:00:00Z"
            }
        });

        expect(trip.status).toBe(201);

        const blockedDelete = await ctx.request(`/media/${mediaId}`, {
            method: "DELETE",
            token: tokenA
        });

        expect(blockedDelete.status).toBe(409);

        const forbiddenDelete = await ctx.request(`/media/${mediaId}?force=true`, {
            method: "DELETE",
            token: tokenB
        });

        expect(forbiddenDelete.status).toBe(403);

        const forcedDelete = await ctx.request(`/media/${mediaId}?force=true`, {
            method: "DELETE",
            token: adminToken
        });

        expect(forcedDelete.status).toBe(204);
        expect(ctx.bucket.store.size).toBe(0);
    });
});
