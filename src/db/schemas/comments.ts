import { sql } from "drizzle-orm";
import { foreignKey, index, integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { UsersTable } from "./auth";
import { StagesTable } from "./stages";
import { TripsTable } from "./trips";

export const CommentsTable = table(
    "comments",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        tripId: text("trip_id")
            .notNull()
            .references(() => TripsTable.id, { onDelete: "cascade" }),
        stageId: text("stage_id"),
        parentId: text("parent_id"),
        userId: text("user_id").references(() => UsersTable.id, { onDelete: "set null" }),
        authorName: text("author_name").notNull(),
        content: text("content").notNull(),
        status: text("status", { enum: ["pending", "approved", "spam", "hidden"] })
            .notNull()
            .default("approved"),
        userAgent: text("user_agent"),
        ipAddress: text("ip_address"),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
    },
    (self) => [
        foreignKey({
            name: "comments_trip_stage_fk",
            columns: [self.tripId, self.stageId],
            foreignColumns: [StagesTable.tripId, StagesTable.id]
        }).onDelete("cascade"),
        foreignKey({
            name: "comments_parent_fk",
            columns: [self.parentId],
            foreignColumns: [self.id]
        }).onDelete("cascade"),
        index("comments_target_status_created_idx").on(
            self.tripId,
            self.stageId,
            self.status,
            self.createdAt
        ),
        index("comments_parent_id_idx").on(self.parentId)
    ]
);

export const CommentSubscriptionsTable = table(
    "comment_subscriptions",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        commentId: text("comment_id")
            .notNull()
            .references(() => CommentsTable.id, { onDelete: "cascade" }),
        email: text("email").notNull(),
        tokenHash: text("token_hash").notNull().unique(),
        active: integer("active", { mode: "boolean" }).notNull().default(true),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        unsubscribedAt: integer("unsubscribed_at", { mode: "timestamp" })
    },
    (self) => [index("comment_subscriptions_comment_id_idx").on(self.commentId)]
);
