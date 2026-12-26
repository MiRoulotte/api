import { bindings, defineConfig } from "cf/config";

export default defineConfig(({ mode }) => {
    const isDev = mode === "development";

    return {
        worker: {
            name: "mi-roulotte-api",
            compatibilityDate: "2026-12-01",
            compatibilityFlags: ["nodejs_compat"],
            entrypoint: "./src/index.ts",
            observability: {
                enabled: true
            },
            domains: isDev ? undefined : ["api.miroulotte.es"],
            env: {
                DB: bindings.d1({
                    id: "00000000-0000-0000-0000-000000000000",
                    name: "mi-roulotte-db"
                }),
                BUCKET: bindings.r2({
                    name: "mi-roulotte-assets"
                }),
                IMAGES: bindings.images(),
                AUTH_RATE_LIMITER: bindings.rateLimit({
                    namespace: "1001",
                    simple: {
                        limit: 5,
                        period: 60
                    }
                }),
                REFRESH_RATE_LIMITER: bindings.rateLimit({
                    namespace: "1002",
                    simple: {
                        limit: 20,
                        period: 60
                    }
                }),
                COMMENT_RATE_LIMITER: bindings.rateLimit({
                    namespace: "1003",
                    simple: {
                        limit: 5,
                        period: 60
                    }
                }),
                ENVIRONMENT: bindings.text(isDev ? "development" : "production"),
                API_HOST: bindings.text(
                    isDev ? "http://localhost:3010" : "https://api.miroulotte.es"
                ),
                CDN_HOST: bindings.text(
                    isDev ? "http://localhost:3000" : "https://cdn.miroulotte.es"
                ),
                HOST: bindings.text(isDev ? "http://localhost:3000" : "https://miroulotte.es"),
                STUDIO_HOST: bindings.text(
                    isDev ? "http://localhost:3020" : "https://studio.miroulotte.es"
                ),
                EMAIL_FROM: bindings.text("Mi Roulotte <no-reply@miroulotte.es>"),
                JWT_SECRET: bindings.secret(),
                RESEND_API_KEY: bindings.secret(),
                TURNSTILE_SECRET_KEY: bindings.secret(),
                UNSUBSCRIBE_SECRET: bindings.secret()
            }
        }
    };
});
