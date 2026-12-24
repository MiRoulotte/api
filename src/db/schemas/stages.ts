import { sql } from "drizzle-orm";
import { index, integer, sqliteTable as table, text, unique } from "drizzle-orm/sqlite-core";
import { UsersTable } from "./auth";
import { MediaTable } from "./media";
import { TripsTable } from "./trips";

export const StagesTable = table(
    "stages",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        tripId: text("trip_id")
            .notNull()
            .references(() => TripsTable.id, { onDelete: "cascade" }),
        slug: text("slug").notNull(),
        name: text("name").notNull(),
        title: text("title").notNull(),
        description: text("description"),
        coverMediaId: text("cover_media_id").references(() => MediaTable.id, {
            onDelete: "set null"
        }),
        content: text("content", { mode: "json" }).$type<unknown[]>().notNull(),
        contentVersion: integer("content_version").notNull().default(2),
        keywords: text("keywords", { mode: "json" }).$type<string[]>(),
        status: text("status", { enum: ["draft", "published", "archived"] })
            .notNull()
            .default("draft"),
        allowComments: integer("allow_comments", { mode: "boolean" }).notNull().default(false),
        stageDate: integer("stage_date", { mode: "timestamp" }).notNull(),
        orderIndex: integer("order_index").notNull().default(0),
        publishedAt: integer("published_at", { mode: "timestamp" }),
        authorId: text("author_id").references(() => UsersTable.id, { onDelete: "set null" }),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
    },
    (self) => [
        unique("stages_trip_slug_unique").on(self.tripId, self.slug),
        unique("stages_trip_id_unique").on(self.tripId, self.id),
        index("stages_trip_status_order_idx").on(self.tripId, self.status, self.orderIndex)
    ]
);
