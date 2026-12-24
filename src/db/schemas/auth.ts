import { sql } from "drizzle-orm";
import { index, integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";

export const UsersTable = table("users", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => crypto.randomUUID()),
    username: text("username").notNull(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: ["admin", "editor", "reader"] })
        .notNull()
        .default("reader"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
    mfaEnabled: integer("mfa_enabled", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp" })
        .notNull()
        .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
});

export const SessionsTable = table(
    "sessions",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        userId: text("user_id")
            .notNull()
            .references(() => UsersTable.id, { onDelete: "cascade" }),
        refreshHash: text("refresh_hash").notNull(),
        userAgent: text("user_agent"),
        ipAddress: text("ip_address"),
        expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
        revokedAt: integer("revoked_at", { mode: "timestamp" }),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
    },
    (self) => [
        index("sessions_user_id_idx").on(self.userId),
        index("sessions_expires_at_idx").on(self.expiresAt)
    ]
);

export const OtpsTable = table(
    "otps",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        userId: text("user_id")
            .notNull()
            .references(() => UsersTable.id, { onDelete: "cascade" }),
        purpose: text("purpose", { enum: ["verify_email", "mfa", "reset_password"] }).notNull(),
        codeHash: text("code_hash").notNull(),
        attempts: integer("attempts").notNull().default(0),
        expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
        consumedAt: integer("consumed_at", { mode: "timestamp" }),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`)
    },
    (self) => [index("otps_user_purpose_idx").on(self.userId, self.purpose)]
);
