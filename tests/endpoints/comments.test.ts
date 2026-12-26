import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestContext } from "../helpers/test_env";

const sentEmails = vi.hoisted(() => [] as Array<{ to: string; subject: string; html: string }>);

vi.mock("@utils/email", () => ({
    sendEmail: vi.fn(
        async (_env: unknown, input: { to: string; subject: string; html: string }) => {
            sentEmails.push(input);
        }
    )
}));

describe("comments endpoints", () => {
    let ctx: ReturnType<typeof createTestContext>;

    beforeEach(() => {
        sentEmails.length = 0;
        ctx = createTestContext();
    });

    afterEach(() => {
        ctx.close();
    });

    it("supports commenting, replying with notification email, unsubscribing, moderation, and hiding parent subtrees", async () => {
        const editor = await ctx.seedUser({ email: "editor@miroulotte.es", role: "editor" });
        const editorToken = (await ctx.loginAs(editor.email)).token;

        const closedTrip = await ctx.request<{ id: string }>("/trips", {
            method: "POST",
            token: editorToken,
            json: {
                slug: "cerrado",
                name: "Cerrado",
                title: "Cerrado",
                content: [],
                status: "published",
                allowComments: false,
                date: "2026-07-01T10:00:00Z"
            }
        });

        expect(closedTrip.status).toBe(201);

        const blocked = await ctx.request("/comments", {
            method: "POST",
            json: { tripId: "cerrado", authorName: "Marta", content: "Hola" }
        });

        expect(blocked.status).toBe(403);

        await ctx.request("/trips", {
            method: "POST",
            token: editorToken,
            json: {
                slug: "abierto",
                name: "Abierto",
                title: "Viaje Abierto",
                content: [],
                status: "published",
                allowComments: true,
                date: "2026-07-02T10:00:00Z"
            }
        });

        const comment = await ctx.request<Record<string, unknown>>("/comments", {
            method: "POST",
            json: {
                tripId: "abierto",
                authorName: "<b>Marta</b>",
                email: "marta@example.com",
                content: "Buen viaje!<script>alert(1)</script>"
            }
        });

        expect(comment.status).toBe(201);
        expect(comment.data?.authorName).toBe("Marta");
        expect(comment.data?.content).toBe("Buen viaje!");
        expect(comment.data?.status).toBeUndefined();
        expect(comment.data?.userId).toBeUndefined();

        const commentId = comment.data!.id as string;

        const reply = await ctx.request<Record<string, unknown>>(`/comments/${commentId}/replies`, {
            method: "POST",
            token: editorToken,
            json: {
                authorName: "Alejandro",
                content: "Gracias Marta!"
            }
        });

        expect(reply.status).toBe(201);
        expect(reply.data?.status).toBe("approved");
        expect(reply.data?.userId).toBe(editor.id);
        expect(sentEmails).toHaveLength(1);
        expect(sentEmails[0].to).toBe("marta@example.com");

        const tokenMatch = sentEmails[0].html.match(/token=([^"&]+)/);

        expect(tokenMatch).not.toBeNull();
        const unsubscribeToken = decodeURIComponent(tokenMatch![1]);

        const unsub = await ctx.request("/comments/unsubscribe", {
            method: "POST",
            json: { token: unsubscribeToken }
        });

        expect(unsub.status).toBe(204);

        const unsubAgain = await ctx.request("/comments/unsubscribe", {
            method: "POST",
            json: { token: unsubscribeToken }
        });

        expect(unsubAgain.status).toBe(404);

        const replyAfterUnsub = await ctx.request(`/comments/${commentId}/replies`, {
            method: "POST",
            token: editorToken,
            json: {
                authorName: "Alejandro",
                content: "Otro mensaje"
            }
        });

        expect(replyAfterUnsub.status).toBe(201);
        expect(sentEmails).toHaveLength(1);

        const hidden = await ctx.request<{ status: string }>(`/comments/${commentId}`, {
            method: "PATCH",
            token: editorToken,
            json: { status: "hidden" }
        });

        expect(hidden.status).toBe(200);
        expect(hidden.data?.status).toBe("hidden");

        const publicList = await ctx.request<unknown[]>("/comments?tripId=abierto");

        expect(publicList.status).toBe(200);
        expect(publicList.data).toEqual([]);

        const editorFiltered = await ctx.request<Array<{ id: string }>>(
            "/comments?tripId=abierto&status=hidden",
            { token: editorToken }
        );

        expect(editorFiltered.status).toBe(200);
        expect(editorFiltered.data?.map((c) => c.id)).toEqual([commentId]);

        const deleted = await ctx.request(`/comments/${commentId}`, {
            method: "DELETE",
            token: editorToken
        });

        expect(deleted.status).toBe(204);
    });
});
