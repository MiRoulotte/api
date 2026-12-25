import { SessionsTable, UsersTable } from "@db/schemas";
import { hasRole } from "@utils/auth_role";
import { getJwtClaims, validateToken } from "@utils/crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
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

export const extractAccessToken = (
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

        const payload = await validateToken<AccessTokenPayload>(
            token,
            ctx.env.JWT_SECRET,
            getJwtClaims(ctx.env)
        );

        if (!payload || payload.typ !== "access" || !payload.sub || !payload.role || !payload.sid) {
            if (requiredRole) {
                throw new HTTPException(401, { message: "Invalid or expired access token" });
            }
            return await next();
        }

        const db = drizzle(ctx.env.DB);
        const now = new Date();
        const session = await db
            .select({
                userId: UsersTable.id,
                username: UsersTable.username,
                role: UsersTable.role,
                isActive: UsersTable.isActive,
                emailVerified: UsersTable.emailVerified
            })
            .from(SessionsTable)
            .innerJoin(UsersTable, eq(SessionsTable.userId, UsersTable.id))
            .where(
                and(
                    eq(SessionsTable.id, payload.sid),
                    eq(SessionsTable.userId, payload.sub),
                    isNull(SessionsTable.revokedAt),
                    gt(SessionsTable.expiresAt, now)
                )
            )
            .get();

        if (!session || !session.isActive || !session.emailVerified) {
            if (requiredRole) {
                throw new HTTPException(401, { message: "Session is invalid or has been revoked" });
            }
            return await next();
        }

        ctx.set("userId", session.userId);
        ctx.set("username", session.username);
        ctx.set("role", session.role);
        ctx.set("sessionId", payload.sid);

        if (requiredRole && !hasRole(session.role, requiredRole)) {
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
