import { sql } from "drizzle-orm";
import { index, integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { UsersTable } from "./auth";
import { MediaTable } from "./media";

export const TripsTable = table(
    "trips",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        slug: text("slug").notNull().unique(),
        name: text("name").notNull(),
        title: text("title").notNull(),
        description: text("description"),
        coverId: text("cover_id").references(() => MediaTable.id, {
            onDelete: "set null"
        }),
        videoUrl: text("video_url"),
        content: text("content", { mode: "json" }).$type<unknown[]>().notNull(),
        version: integer("version").notNull().default(2),
        keywords: text("keywords", { mode: "json" }).$type<string[]>(),
        status: text("status", { enum: ["draft", "published", "archived"] })
            .notNull()
            .default("draft"),
        allowComments: integer("allow_comments", { mode: "boolean" }).notNull().default(false),
        date: integer("date", { mode: "timestamp" }).notNull(),
        publishedAt: integer("published_at", { mode: "timestamp" }),
        authorId: text("author_id").references(() => UsersTable.id, { onDelete: "set null" }),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
    },
    (self) => [index("trips_status_date_idx").on(self.status, self.date)]
);
