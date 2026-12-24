import { hasRole } from "@utils/auth_role";
import { validateToken } from "@utils/crypto";
import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { JWTPayload } from "jose";
import type { AppEnv, Role } from "../env";

export interface AccessTokenPayload extends JWTPayload {
    typ: "access";
    sub: string;
    username: string;
    role: Role;
    sid?: string;
}

const extractAccessToken = (
    header: string | undefined,
    cookie: string | undefined
): string | null => {
    if (header?.startsWith("Bearer ")) {
        const token = header.slice(7).trim();

        return token || null;
    }
    return cookie || null;
};

const requireRole = (requiredRole?: Role): MiddlewareHandler<AppEnv> => {
    return async (ctx, next) => {
        const token = extractAccessToken(ctx.req.header("Authorization"), getCookie(ctx, "token"));

        if (!token) {
            if (requiredRole) {
                throw new HTTPException(401, { message: "Authentication required" });
            }
            return await next();
        }

        const payload = await validateToken<AccessTokenPayload>(token, ctx.env.JWT_SECRET);

        if (!payload || payload.typ !== "access" || !payload.sub || !payload.role) {
            if (requiredRole) {
                throw new HTTPException(401, { message: "Invalid or expired access token" });
            }
            return await next();
        }

        ctx.set("userId", payload.sub);
        ctx.set("username", payload.username);
        ctx.set("role", payload.role);
        if (payload.sid) {
            ctx.set("sessionId", payload.sid);
        }

        if (requiredRole && !hasRole(payload.role, requiredRole)) {
            throw new HTTPException(403, {
                message: `You need ${requiredRole} privileges to access this endpoint`
            });
        }

        await next();
    };
};

export const authAdmin = requireRole("admin");
export const authEditor = requireRole("editor");
export const authReader = requireRole("reader");
export const authGuest = requireRole();
