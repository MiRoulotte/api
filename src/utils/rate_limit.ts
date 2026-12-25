import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../env";

export type RateLimiterBindingName =
    "AUTH_RATE_LIMITER" | "REFRESH_RATE_LIMITER" | "COMMENT_RATE_LIMITER";

const RETRY_AFTER_SECONDS = 60;

export const enforceRateLimit = async (limiter: RateLimit, key: string): Promise<void> => {
    const { success } = await limiter.limit({ key });

    if (!success) {
        throw new HTTPException(429, {
            message: "Too many requests. Please try again later."
        });
    }
};

export const rateLimitByIp = (
    binding: RateLimiterBindingName,
    bucket: string
): MiddlewareHandler<AppEnv> => {
    return async (ctx, next) => {
        const ip = ctx.req.header("CF-Connecting-IP") || "local";
        const { success } = await ctx.env[binding].limit({ key: `${bucket}:ip:${ip}` });

        if (!success) {
            ctx.header("Retry-After", String(RETRY_AFTER_SECONDS));
            throw new HTTPException(429, {
                message: "Too many requests. Please try again later."
            });
        }

        await next();
    };
};
