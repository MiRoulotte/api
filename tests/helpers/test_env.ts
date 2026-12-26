import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { hashPassword } from "@utils/crypto";
import type { Role } from "../../src/env";
import app from "../../src/index";

const MIGRATION_SQL = readFileSync(
    resolve(import.meta.dirname, "../../src/db/migrations/0000_init.sql"),
    "utf8"
);

const normalizeParam = (value: unknown): SQLInputValue => {
    if (value === undefined || value === null) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value instanceof Date) return Math.floor(value.getTime() / 1000);
    if (value instanceof ArrayBuffer) return new Uint8Array(value);

    return value as SQLInputValue;
};

const createPreparedStatement = (sqlite: DatabaseSync, query: string, params: unknown[] = []) => {
    const boundParams = () => params.map(normalizeParam);

    return {
        bind(...nextParams: unknown[]) {
            return createPreparedStatement(sqlite, query, nextParams);
        },
        async all<T = Record<string, unknown>>() {
            const stmt = sqlite.prepare(query);
            const results = stmt.all(...boundParams()) as T[];

            return {
                results,
                success: true,
                meta: { changes: 0, last_row_id: 0 }
            };
        },
        async raw<T = unknown[]>(options?: { columnNames?: boolean }) {
            const stmt = sqlite.prepare(query);
            const rows = stmt.all(...boundParams()) as Record<string, unknown>[];
            const columnNames = stmt.columns().map((col) => col.name);
            const values = rows.map((row) => columnNames.map((name) => row[name]));

            if (options?.columnNames) {
                return [columnNames, ...values] as unknown as T[];
            }

            return values as unknown as T[];
        },
        async first<T = unknown>(colName?: string) {
            const stmt = sqlite.prepare(query);
            const row = stmt.get(...boundParams()) as Record<string, unknown> | undefined;

            if (!row) return null;
            if (colName !== undefined) return (row[colName] ?? null) as T;

            return row as T;
        },
        async run() {
            const stmt = sqlite.prepare(query);
            const info = stmt.run(...boundParams());

            return {
                results: [],
                success: true,
                meta: {
                    changes: Number(info.changes),
                    last_row_id: Number(info.lastInsertRowid)
                }
            };
        }
    };
};

const createD1Adapter = (sqlite: DatabaseSync) => ({
    prepare(query: string) {
        return createPreparedStatement(sqlite, query);
    },
    async batch(statements: ReturnType<typeof createPreparedStatement>[]) {
        const results = [];

        for (const stmt of statements) {
            results.push(await stmt.all());
        }

        return results;
    },
    async exec(sql: string) {
        sqlite.exec(sql);
        return { count: 0, duration: 0 };
    }
});

const createInMemoryBucket = () => {
    const store = new Map<string, { body: Uint8Array; contentType?: string }>();

    return {
        store,
        async put(
            key: string,
            value: ArrayBuffer | Uint8Array | string,
            options?: { httpMetadata?: { contentType?: string } }
        ) {
            const bytes =
                value instanceof Uint8Array
                    ? value
                    : value instanceof ArrayBuffer
                      ? new Uint8Array(value)
                      : new TextEncoder().encode(value);

            store.set(key, {
                body: bytes,
                contentType: options?.httpMetadata?.contentType
            });

            return {
                key,
                size: bytes.byteLength,
                uploaded: new Date()
            };
        },
        async delete(key: string) {
            store.delete(key);
        },
        async get(key: string) {
            const item = store.get(key);

            if (!item) return null;

            return {
                key,
                size: item.body.byteLength,
                httpMetadata: { contentType: item.contentType }
            };
        }
    };
};

const createRateLimiter = (limitPerKey: number) => {
    const counts = new Map<string, number>();

    return {
        counts,
        async limit({ key }: { key: string }) {
            const next = (counts.get(key) ?? 0) + 1;

            counts.set(key, next);
            return { success: next <= limitPerKey };
        }
    };
};

export const createTestContext = (options?: {
    environment?: "development" | "production";
    authLimit?: number;
    commentLimit?: number;
}) => {
    const sqlite = new DatabaseSync(":memory:");

    sqlite.exec("PRAGMA foreign_keys = ON;");

    const statements = MIGRATION_SQL.split("--> statement-breakpoint")
        .map((chunk) => chunk.trim())
        .filter(Boolean);

    for (const statement of statements) {
        sqlite.exec(statement);
    }

    const db = createD1Adapter(sqlite);
    const bucket = createInMemoryBucket();
    const environment = options?.environment ?? "development";
    let imagesTransformCalled = false;

    const images = {
        input() {
            return {
                transform() {
                    imagesTransformCalled = true;
                    return {
                        async output(opts: { format: string }) {
                            const bytes = new Uint8Array([1, 2, 3, 4]);

                            return {
                                image: () =>
                                    new ReadableStream({
                                        start(controller) {
                                            controller.enqueue(bytes);
                                            controller.close();
                                        }
                                    }),
                                contentType: () => opts.format
                            };
                        }
                    };
                }
            };
        }
    };

    const env = {
        DB: db,
        BUCKET: bucket,
        IMAGES: images,
        AUTH_RATE_LIMITER: createRateLimiter(options?.authLimit ?? 100),
        REFRESH_RATE_LIMITER: createRateLimiter(100),
        COMMENT_RATE_LIMITER: createRateLimiter(options?.commentLimit ?? 100),
        ENVIRONMENT: environment,
        API_HOST:
            environment === "production" ? "https://api.miroulotte.es" : "http://localhost:3010",
        CDN_HOST:
            environment === "production" ? "https://cdn.miroulotte.es" : "http://localhost:3000",
        HOST: environment === "production" ? "https://miroulotte.es" : "http://localhost:3000",
        STUDIO_HOST:
            environment === "production" ? "https://studio.miroulotte.es" : "http://localhost:3020",
        EMAIL_FROM: "Mi Roulotte <no-reply@miroulotte.es>",
        JWT_SECRET: "test-jwt-secret-with-plenty-of-entropy-123456",
        RESEND_API_KEY: "test-resend-key",
        TURNSTILE_SECRET_KEY: "test-turnstile-key",
        UNSUBSCRIBE_SECRET: "test-unsubscribe-secret-with-plenty-of-entropy"
    } as unknown as Parameters<typeof app.request>[2];

    const request = async <T = unknown>(
        path: string,
        init?: RequestInit & { token?: string; json?: unknown }
    ) => {
        const headers = new Headers(init?.headers);

        if (init?.token) {
            headers.set("Authorization", `Bearer ${init.token}`);
        }

        let body = init?.body;

        if (init?.json !== undefined) {
            headers.set("Content-Type", "application/json");
            body = JSON.stringify(init.json);
        }

        const res = await app.request(
            path,
            {
                ...init,
                headers,
                body
            },
            env
        );
        const text = await res.text();
        let data: T | null = null;

        try {
            data = text ? (JSON.parse(text) as T) : null;
        } catch {
            data = text as unknown as T;
        }

        return { status: res.status, data, headers: res.headers };
    };

    const seedUser = async (params: {
        email: string;
        username?: string;
        password?: string;
        role?: Role;
        emailVerified?: boolean;
        isActive?: boolean;
        mfaEnabled?: boolean;
    }) => {
        const id = crypto.randomUUID();
        const password = params.password ?? "Password123";
        const passwordHash = await hashPassword(password);

        sqlite
            .prepare(
                `INSERT INTO users (id, username, email, password_hash, role, is_active, email_verified, mfa_enabled)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
                id,
                params.username ?? "Tester",
                params.email.toLowerCase(),
                passwordHash,
                params.role ?? "reader",
                params.isActive === false ? 0 : 1,
                params.emailVerified === false ? 0 : 1,
                params.mfaEnabled ? 1 : 0
            );

        return { id, email: params.email.toLowerCase(), password };
    };

    const loginAs = async (email: string, password: string = "Password123") => {
        const res = await request<{ token: string; refreshToken: string }>("/auth/login", {
            method: "POST",
            json: { email, password }
        });

        if (res.status !== 200 || !res.data?.token) {
            throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.data)}`);
        }

        return res.data;
    };

    return {
        sqlite,
        bucket,
        env,
        request,
        seedUser,
        loginAs,
        wasImageTransformed: () => imagesTransformCalled,
        close: () => sqlite.close()
    };
};
