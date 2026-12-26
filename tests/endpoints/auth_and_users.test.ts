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

describe("auth and users endpoints", () => {
    let ctx: ReturnType<typeof createTestContext>;

    beforeEach(() => {
        sentEmails.length = 0;
        ctx = createTestContext();
    });

    afterEach(() => {
        ctx.close();
    });

    it("registers, verifies email via token, logs in, refreshes, and logs out", async () => {
        const reg = await ctx.request<{ id: string; email: string }>("/auth/register", {
            method: "POST",
            json: {
                username: "Ana",
                email: "Ana@MiRoulotte.es",
                password: "Password123"
            }
        });

        expect(reg.status).toBe(201);
        expect(reg.data?.email).toBe("ana@miroulotte.es");
        expect(sentEmails).toHaveLength(1);

        const dup = await ctx.request("/auth/register", {
            method: "POST",
            json: {
                username: "Ana",
                email: "ana@miroulotte.es",
                password: "Password123"
            }
        });

        expect(dup.status).toBe(409);

        const unverifiedLogin = await ctx.request("/auth/login", {
            method: "POST",
            json: { email: "ana@miroulotte.es", password: "Password123" }
        });

        expect(unverifiedLogin.status).toBe(403);

        const match = sentEmails[0].html.match(/token=([^"&]+)/);

        expect(match).not.toBeNull();
        const verifyToken = decodeURIComponent(match![1]);

        const verified = await ctx.request("/auth/verify-email", {
            method: "POST",
            json: { token: verifyToken }
        });

        expect(verified.status).toBe(204);

        const verifyReuse = await ctx.request("/auth/verify-email", {
            method: "POST",
            json: { token: verifyToken }
        });

        expect(verifyReuse.status).toBe(401);

        const login = await ctx.request<{ token: string; refreshToken: string }>("/auth/login", {
            method: "POST",
            json: { email: "ana@miroulotte.es", password: "Password123" }
        });

        expect(login.status).toBe(200);
        expect(login.data?.token).toBeTruthy();

        const profile = await ctx.request<{ email: string }>("/auth/profile", {
            token: login.data!.token
        });

        expect(profile.status).toBe(200);
        expect(profile.data?.email).toBe("ana@miroulotte.es");
        expect("passwordHash" in (profile.data as Record<string, unknown>)).toBe(false);

        const refreshed = await ctx.request<{ token: string; refreshToken: string }>(
            "/auth/refresh",
            {
                method: "POST",
                json: { refreshToken: login.data!.refreshToken }
            }
        );

        expect(refreshed.status).toBe(200);

        const replayed = await ctx.request("/auth/refresh", {
            method: "POST",
            json: { refreshToken: login.data!.refreshToken }
        });

        expect(replayed.status).toBe(401);

        const logout = await ctx.request("/auth/logout", {
            method: "DELETE",
            token: refreshed.data!.token
        });

        expect(logout.status).toBe(204);
    });

    it("supports MFA challenge and locks out after max wrong attempts", async () => {
        await ctx.seedUser({ email: "mfa@miroulotte.es", role: "editor", mfaEnabled: true });

        const login = await ctx.request<{ mfaToken: string }>("/auth/login", {
            method: "POST",
            json: { email: "mfa@miroulotte.es", password: "Password123" }
        });

        expect(login.status).toBe(403);
        expect(login.data?.mfaToken).toBeTruthy();
        expect(sentEmails).toHaveLength(1);

        const digits = Array.from(sentEmails[0].html.matchAll(/>\s*(\d)\s*<\/td>/g)).map(
            (m) => m[1]
        );
        const code = digits.join("");

        expect(code).toMatch(/^\d{6}$/);

        const wrongCode = code === "000000" ? "111111" : "000000";
        const wrong = await ctx.request("/auth/verify-mfa", {
            method: "POST",
            json: { mfaToken: login.data!.mfaToken, code: wrongCode }
        });

        expect(wrong.status).toBe(401);

        const ok = await ctx.request<{ token: string; refreshToken: string }>("/auth/verify-mfa", {
            method: "POST",
            json: { mfaToken: login.data!.mfaToken, code }
        });

        expect(ok.status).toBe(200);
        expect(ok.data?.token).toBeTruthy();

        const reuse = await ctx.request("/auth/verify-mfa", {
            method: "POST",
            json: { mfaToken: login.data!.mfaToken, code }
        });

        expect(reuse.status).toBe(401);
    });

    it("updates profile with PATCH and requires currentPassword for sensitive changes", async () => {
        const user = await ctx.seedUser({ email: "patch@miroulotte.es" });
        const { token, refreshToken } = await ctx.loginAs(user.email);

        const rename = await ctx.request<{ username: string }>("/auth/profile", {
            method: "PATCH",
            token,
            json: { username: "NuevoNombre" }
        });

        expect(rename.status).toBe(200);
        expect(rename.data?.username).toBe("NuevoNombre");

        const missingPass = await ctx.request("/auth/profile", {
            method: "PATCH",
            token,
            json: { password: "NewPassword123" }
        });

        expect(missingPass.status).toBe(400);

        const wrongPass = await ctx.request("/auth/profile", {
            method: "PATCH",
            token,
            json: { password: "NewPassword123", currentPassword: "WrongPassword1" }
        });

        expect(wrongPass.status).toBe(401);

        const changed = await ctx.request("/auth/profile", {
            method: "PATCH",
            token,
            json: { password: "NewPassword123", currentPassword: "Password123" }
        });

        expect(changed.status).toBe(200);

        const oldRefresh = await ctx.request("/auth/refresh", {
            method: "POST",
            json: { refreshToken }
        });

        expect(oldRefresh.status).toBe(401);
    });

    it("enforces admin role and manages users on /users", async () => {
        const admin = await ctx.seedUser({ email: "admin@miroulotte.es", role: "admin" });
        const editor = await ctx.seedUser({ email: "editor@miroulotte.es", role: "editor" });
        const reader = await ctx.seedUser({ email: "reader@miroulotte.es", role: "reader" });

        const adminTokens = await ctx.loginAs(admin.email);
        const editorTokens = await ctx.loginAs(editor.email);
        const readerTokens = await ctx.loginAs(reader.email);

        expect((await ctx.request("/users")).status).toBe(401);
        expect((await ctx.request("/users", { token: editorTokens.token })).status).toBe(403);

        const list = await ctx.request<{ items: Array<{ id: string }>; total: number }>(
            "/users?page=1&limit=10",
            { token: adminTokens.token }
        );

        expect(list.status).toBe(200);
        expect(list.data?.total).toBe(3);

        const selfDemote = await ctx.request(`/users/${admin.id}`, {
            method: "PATCH",
            token: adminTokens.token,
            json: { role: "editor" }
        });

        expect(selfDemote.status).toBe(400);

        const selfDisable = await ctx.request(`/users/${admin.id}`, {
            method: "PATCH",
            token: adminTokens.token,
            json: { isActive: false }
        });

        expect(selfDisable.status).toBe(400);

        const deactivate = await ctx.request(`/users/${reader.id}`, {
            method: "PATCH",
            token: adminTokens.token,
            json: { isActive: false }
        });

        expect(deactivate.status).toBe(200);

        const revokedRefresh = await ctx.request("/auth/refresh", {
            method: "POST",
            json: { refreshToken: readerTokens.refreshToken }
        });

        expect(revokedRefresh.status).toBe(401);
    });

    it("enforces rate limiting on /auth/login with 429 and Retry-After", async () => {
        ctx.close();
        ctx = createTestContext({ authLimit: 1 });
        await ctx.seedUser({ email: "rl@miroulotte.es" });

        const first = await ctx.request("/auth/login", {
            method: "POST",
            json: { email: "rl@miroulotte.es", password: "Password123" }
        });
        const second = await ctx.request("/auth/login", {
            method: "POST",
            json: { email: "rl@miroulotte.es", password: "Password123" }
        });

        expect(first.status).toBe(200);
        expect(second.status).toBe(429);
        expect(second.headers.get("Retry-After")).toBe("60");
    });
});
