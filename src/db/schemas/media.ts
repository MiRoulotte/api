import { sql } from "drizzle-orm";
import { index, integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { UsersTable } from "./auth";

export const MediaTable = table(
    "media",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        storageKey: text("storage_key").notNull().unique(),
        type: text("type", { enum: ["image", "video", "audio", "document"] }).notNull(),
        mimeType: text("mime_type").notNull(),
        size: integer("size").notNull(),
        width: integer("width"),
        height: integer("height"),
        placeholder: text("placeholder"),
        alt: text("alt"),
        createdBy: text("created_by").references(() => UsersTable.id, { onDelete: "set null" }),
        createdAt: integer("created_at", { mode: "timestamp" })
            .notNull()
            .default(sql`(unixepoch())`),
        updatedAt: integer("updated_at", { mode: "timestamp" }).$onUpdate(() => new Date())
    },
    (self) => [index("media_type_created_at_idx").on(self.type, self.createdAt)]
);
