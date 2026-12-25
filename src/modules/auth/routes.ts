import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { authReader, extractAccessToken } from "@middlewares/auth";
import { rateLimitByIp } from "@utils/rate_limit";
import { validationHook } from "@utils/validation_hook";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../env";
import {
    CookieSessionSchema,
    ErrorResponseSchema,
    LoginSchema,
    MfaRequiredSchema,
    RefreshSchema,
    RegisterSchema,
    TokenPairSchema,
    UpdateProfileSchema,
    UserSchema,
    VerifyEmailSchema,
    VerifyMfaSchema
} from "./schemas";
import {
    ACCESS_TOKEN_TTL_SECONDS,
    getUserProfile,
    loginUser,
    REFRESH_TOKEN_TTL_SECONDS,
    registerUser,
    revokeSessionFromTokens,
    rotateRefreshSession,
    updateUserProfile,
    verifyMfaCode,
    verifyUserEmail,
    type IssuedTokens
} from "./service";

const authRoutes = new OpenAPIHono<AppEnv>({
    defaultHook: validationHook
});

const getClientMeta = (ctx: Context<AppEnv>) => ({
    userAgent: ctx.req.header("User-Agent"),
    ipAddress: ctx.req.header("CF-Connecting-IP")
});

const setSessionCookies = (ctx: Context<AppEnv>, tokens: IssuedTokens): void => {
    const secure = ctx.env.ENVIRONMENT === "production";

    setCookie(ctx, "token", tokens.token, {
        httpOnly: true,
        secure,
        sameSite: "Strict",
        path: "/",
        maxAge: ACCESS_TOKEN_TTL_SECONDS
    });
    setCookie(ctx, "refresh", tokens.refreshToken, {
        httpOnly: true,
        secure,
        sameSite: "Strict",
        path: "/",
        maxAge: REFRESH_TOKEN_TTL_SECONDS
    });
};

const clearSessionCookies = (ctx: Context<AppEnv>): void => {
    deleteCookie(ctx, "token", { path: "/" });
    deleteCookie(ctx, "refresh", { path: "/" });
};

const registerRoute = createRoute({
    method: "post",
    path: "/register",
    tags: ["Auth"],
    middleware: [rateLimitByIp("AUTH_RATE_LIMITER", "auth:register")] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: RegisterSchema } }
        }
    },
    responses: {
        201: {
            description: "User registered; verification email sent",
            content: { "application/json": { schema: UserSchema } }
        },
        403: {
            description: "Turnstile verification failed",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        409: {
            description: "Email already registered",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        422: {
            description: "Validation error",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(registerRoute, async (ctx) => {
    const body = ctx.req.valid("json");
    const user = await registerUser(ctx.env, body, getClientMeta(ctx));

    return ctx.json(user, 201);
});

const verifyEmailRoute = createRoute({
    method: "post",
    path: "/verify-email",
    tags: ["Auth"],
    middleware: [rateLimitByIp("AUTH_RATE_LIMITER", "auth:verify-email")] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: VerifyEmailSchema } }
        }
    },
    responses: {
        204: { description: "Email verified" },
        401: {
            description: "Invalid or expired verification token",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(verifyEmailRoute, async (ctx) => {
    const body = ctx.req.valid("json");

    await verifyUserEmail(ctx.env, body.token);
    return ctx.body(null, 204);
});

const loginRoute = createRoute({
    method: "post",
    path: "/login",
    tags: ["Auth"],
    middleware: [rateLimitByIp("AUTH_RATE_LIMITER", "auth:login")] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: LoginSchema } }
        }
    },
    responses: {
        200: {
            description: "Authenticated",
            content: {
                "application/json": {
                    schema: TokenPairSchema.or(CookieSessionSchema)
                }
            }
        },
        401: {
            description: "Invalid credentials",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        403: {
            description: "MFA required, account disabled, or email unverified",
            content: {
                "application/json": {
                    schema: MfaRequiredSchema.or(ErrorResponseSchema)
                }
            }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(loginRoute, async (ctx) => {
    const body = ctx.req.valid("json");
    const result = await loginUser(ctx.env, body, getClientMeta(ctx));

    if (result.mfaRequired) {
        return ctx.json(
            {
                error: "Two-factor authentication required. Please provide the verification code sent to your email.",
                mfaToken: result.mfaToken
            },
            403
        );
    }

    if (body.useCookies) {
        setSessionCookies(ctx, result.tokens);
        return ctx.json({ success: true as const }, 200);
    }

    return ctx.json(result.tokens, 200);
});

const verifyMfaRoute = createRoute({
    method: "post",
    path: "/verify-two-factor-auth",
    tags: ["Auth"],
    middleware: [rateLimitByIp("AUTH_RATE_LIMITER", "auth:mfa")] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: VerifyMfaSchema } }
        }
    },
    responses: {
        200: {
            description: "MFA verified and session created",
            content: {
                "application/json": {
                    schema: TokenPairSchema.or(CookieSessionSchema)
                }
            }
        },
        401: {
            description: "Invalid or expired MFA token/code",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(verifyMfaRoute, async (ctx) => {
    const body = ctx.req.valid("json");
    const tokens = await verifyMfaCode(ctx.env, body, getClientMeta(ctx));

    if (body.useCookies) {
        setSessionCookies(ctx, tokens);
        return ctx.json({ success: true as const }, 200);
    }

    return ctx.json(tokens, 200);
});

const refreshRoute = createRoute({
    method: "post",
    path: "/refresh",
    tags: ["Auth"],
    middleware: [rateLimitByIp("REFRESH_RATE_LIMITER", "auth:refresh")] as const,
    request: {
        body: {
            required: false,
            content: { "application/json": { schema: RefreshSchema } }
        }
    },
    responses: {
        200: {
            description: "Session refreshed",
            content: {
                "application/json": {
                    schema: TokenPairSchema.or(CookieSessionSchema)
                }
            }
        },
        401: {
            description: "Invalid or revoked refresh token",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        429: {
            description: "Too many requests",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(refreshRoute, async (ctx) => {
    const body = ctx.req.valid("json") ?? {};
    const cookieRefresh = getCookie(ctx, "refresh");
    const refreshToken = body.refreshToken ?? cookieRefresh;

    if (!refreshToken) {
        throw new HTTPException(401, { message: "Refresh token is required" });
    }

    const tokens = await rotateRefreshSession(ctx.env, refreshToken);
    const shouldUseCookies = body.useCookies ?? (!body.refreshToken && Boolean(cookieRefresh));

    if (shouldUseCookies) {
        setSessionCookies(ctx, tokens);
        return ctx.json({ success: true as const }, 200);
    }

    return ctx.json(tokens, 200);
});

const getProfileRoute = createRoute({
    method: "get",
    path: "/profile",
    tags: ["Auth"],
    middleware: [authReader] as const,
    responses: {
        200: {
            description: "Authenticated user profile",
            content: { "application/json": { schema: UserSchema } }
        },
        401: {
            description: "Authentication required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(getProfileRoute, async (ctx) => {
    const userId = ctx.var.userId;

    if (!userId) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const user = await getUserProfile(ctx.env, userId);

    return ctx.json(user, 200);
});

const updateProfileRoute = createRoute({
    method: "put",
    path: "/profile",
    tags: ["Auth"],
    middleware: [authReader] as const,
    request: {
        body: {
            required: true,
            content: { "application/json": { schema: UpdateProfileSchema } }
        }
    },
    responses: {
        200: {
            description: "Updated user profile",
            content: { "application/json": { schema: UserSchema } }
        },
        400: {
            description: "Current password required",
            content: { "application/json": { schema: ErrorResponseSchema } }
        },
        401: {
            description: "Authentication required or current password incorrect",
            content: { "application/json": { schema: ErrorResponseSchema } }
        }
    }
});

authRoutes.openapi(updateProfileRoute, async (ctx) => {
    const userId = ctx.var.userId;

    if (!userId) {
        throw new HTTPException(401, { message: "Authentication required" });
    }

    const body = ctx.req.valid("json");
    const result = await updateUserProfile(ctx.env, userId, body);

    if (result.sessionsRevoked) {
        clearSessionCookies(ctx);
    }

    return ctx.json(result.user, 200);
});

const logoutRoute = createRoute({
    method: "delete",
    path: "/logout",
    tags: ["Auth"],
    responses: {
        204: { description: "Logged out and session cookies cleared" }
    }
});

authRoutes.openapi(logoutRoute, async (ctx) => {
    const accessToken = extractAccessToken(
        ctx.req.header("Authorization"),
        getCookie(ctx, "token")
    );
    const refreshToken = getCookie(ctx, "refresh");

    await revokeSessionFromTokens(ctx.env, { accessToken, refreshToken });
    clearSessionCookies(ctx);
    return ctx.body(null, 204);
});

export default authRoutes;
