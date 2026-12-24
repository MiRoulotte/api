import type { Hook } from "@hono/zod-openapi";
import type { AppEnv } from "../env";

export const validationHook: Hook<unknown, AppEnv, string, unknown> = (result, ctx) => {
    if (!result.success) {
        const message = result.error.issues
            .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
            .join("; ");

        return ctx.json({ error: message }, 422);
    }
};
