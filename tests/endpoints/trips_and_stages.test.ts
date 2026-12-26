import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "../helpers/test_env";

describe("trips and stages endpoints", () => {
    let ctx: ReturnType<typeof createTestContext>;

    beforeEach(() => {
        ctx = createTestContext();
    });

    afterEach(() => {
        ctx.close();
    });

    it("handles trips CRUD, exact pagination, YouTube videoUrl, and clean public payloads", async () => {
        const editorA = await ctx.seedUser({ email: "a@miroulotte.es", role: "editor" });
        const editorB = await ctx.seedUser({ email: "b@miroulotte.es", role: "editor" });
        const tokenA = (await ctx.loginAs(editorA.email)).token;
        const tokenB = (await ctx.loginAs(editorB.email)).token;

        const badContent = await ctx.request("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                name: "Bad",
                title: "Bad",
                content: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
                date: "2026-07-15T10:00:00Z"
            }
        });

        expect(badContent.status).toBe(422);

        const badVideo = await ctx.request("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                name: "Bad Video",
                title: "Bad Video",
                videoUrl: "http://insecure.example/video",
                content: [],
                date: "2026-07-15T10:00:00Z"
            }
        });

        expect(badVideo.status).toBe(422);

        const published = await ctx.request<Record<string, unknown>>("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "pirineos-2026",
                name: "Pirineos 2026",
                title: "Ruta por los Pirineos",
                videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Hola" }] }],
                status: "published",
                allowComments: true,
                date: "2026-07-15T10:00:00Z"
            }
        });

        expect(published.status).toBe(201);
        expect(published.data?.status).toBe("published");
        expect(published.data?.version).toBe(2);
        expect(published.data?.authorId).toBe(editorA.id);
        expect(published.data?.videoUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");

        const draft = await ctx.request<{ id: string }>("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "borrador-2026",
                name: "Borrador",
                title: "Borrador",
                content: [],
                status: "draft",
                date: "2026-08-01T10:00:00Z"
            }
        });

        expect(draft.status).toBe(201);

        const dupSlug = await ctx.request("/trips", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "pirineos-2026",
                name: "Dup",
                title: "Dup",
                content: [],
                date: "2026-07-15T10:00:00Z"
            }
        });

        expect(dupSlug.status).toBe(409);

        const publicList = await ctx.request<{
            items: Array<Record<string, unknown>>;
            total: number;
        }>("/trips?page=1&limit=10");

        expect(publicList.status).toBe(200);
        expect(publicList.data?.total).toBe(1);
        expect(publicList.data?.items[0].status).toBeUndefined();

        const editorList = await ctx.request<{ total: number }>("/trips?page=1&limit=10", {
            token: tokenA
        });

        expect(editorList.data?.total).toBe(2);

        const draftAsPublic = await ctx.request("/trips/borrador-2026");

        expect(draftAsPublic.status).toBe(404);

        const stage2 = await ctx.request<{ id: string }>("/trips/pirineos-2026/stages", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "dia-2",
                name: "Dia 2",
                title: "Dia 2",
                content: [],
                status: "published",
                date: "2026-07-16T10:00:00Z"
            }
        });
        const stage1 = await ctx.request<{ id: string }>("/trips/pirineos-2026/stages", {
            method: "POST",
            token: tokenA,
            json: {
                slug: "dia-1",
                name: "Dia 1",
                title: "Dia 1",
                content: [],
                status: "published",
                date: "2026-07-15T12:00:00Z"
            }
        });

        expect(stage1.status).toBe(201);
        expect(stage2.status).toBe(201);

        const publicDetail = await ctx.request<
            Record<string, unknown> & { stages: Array<Record<string, unknown>> }
        >("/trips/pirineos-2026");

        expect(publicDetail.status).toBe(200);
        expect(publicDetail.data?.status).toBeUndefined();
        expect(publicDetail.data?.authorId).toBeUndefined();
        expect(publicDetail.data?.version).toBeUndefined();
        expect(publicDetail.data?.stages.map((s) => s.slug)).toEqual(["dia-1", "dia-2"]);
        expect(publicDetail.data?.stages[0].status).toBeUndefined();

        const stageDetail = await ctx.request<Record<string, unknown>>(
            "/trips/pirineos-2026/stages/dia-1"
        );

        expect(stageDetail.status).toBe(200);
        expect(stageDetail.data?.status).toBeUndefined();
        expect(stageDetail.data?.authorId).toBeUndefined();
        expect(stageDetail.data?.version).toBeUndefined();

        const forbiddenUpdate = await ctx.request(`/trips/${published.data!.id}`, {
            method: "PATCH",
            token: tokenB,
            json: { title: "Nope" }
        });

        expect(forbiddenUpdate.status).toBe(403);

        const deletedStage = await ctx.request(`/trips/pirineos-2026/stages/${stage1.data!.id}`, {
            method: "DELETE",
            token: tokenA
        });

        expect(deletedStage.status).toBe(204);

        const deletedTrip = await ctx.request(`/trips/${published.data!.id}`, {
            method: "DELETE",
            token: tokenA
        });

        expect(deletedTrip.status).toBe(204);
    });
});
