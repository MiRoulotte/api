import { escapeHtml } from "@emails/escape_html";
import type { SerializedComment } from "@modules/comments/schemas";
import { buildCommentTree } from "@modules/comments/tree";
import { assertCanManageResource, hasRole, isAdmin } from "@utils/auth_role";
import { sanitizeFilename } from "@utils/file";
import { isUuid, slugify } from "@utils/slug";
import { describe, expect, it } from "vitest";

const makeComment = (id: string, parentId: string | null = null): SerializedComment => ({
    id,
    tripId: "00000000-0000-0000-0000-000000000001",
    stageId: null,
    parentId,
    userId: null,
    authorName: "Alice",
    content: `Comment ${id}`,
    status: "approved",
    url: `https://miroulotte.es/trip/#${id}`,
    replies: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: null
});

describe("auth_role utils", () => {
    it("evaluates role hierarchy correctly", () => {
        expect(hasRole("admin", "editor")).toBe(true);
        expect(hasRole("editor", "reader")).toBe(true);
        expect(hasRole("reader", "editor")).toBe(false);
        expect(hasRole(undefined, "reader")).toBe(false);
        expect(isAdmin("admin")).toBe(true);
        expect(isAdmin("editor")).toBe(false);
    });

    it("enforces ownership unless admin", () => {
        expect(() =>
            assertCanManageResource({ userId: "u1", role: "admin" }, "u2", "trip")
        ).not.toThrow();
        expect(() =>
            assertCanManageResource({ userId: "u1", role: "editor" }, "u1", "trip")
        ).not.toThrow();
        expect(() =>
            assertCanManageResource({ userId: "u1", role: "editor" }, "u2", "trip")
        ).toThrow();
    });
});

describe("slug and file utils", () => {
    it("slugifies accented strings cleanly", () => {
        expect(slugify("  Pirineos & Côte d'Azur 2026! ")).toBe("pirineos-cote-d-azur-2026");
    });

    it("detects valid UUIDs", () => {
        expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
        expect(isUuid("francia-2026")).toBe(false);
    });

    it("sanitizes uploaded filenames safely", () => {
        expect(sanitizeFilename("../../Foto Verano.JPEG")).toBe("foto-verano");
        expect(sanitizeFilename("   ")).toBe("file");
    });
});

describe("escapeHtml", () => {
    it("escapes HTML special characters", () => {
        expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
            "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;"
        );
    });
});

describe("buildCommentTree", () => {
    it("nests multi-level replies under parent comments", () => {
        const tree = buildCommentTree([
            makeComment("c1"),
            makeComment("c2", "c1"),
            makeComment("c3", "c2"),
            makeComment("c4")
        ]);

        expect(tree).toHaveLength(2);
        expect(tree[0].id).toBe("c1");
        expect(tree[0].replies).toHaveLength(1);
        expect(tree[0].replies[0].id).toBe("c2");
        expect(tree[0].replies[0].replies[0].id).toBe("c3");
        expect(tree[1].id).toBe("c4");
    });

    it("hides orphaned replies when parent is filtered out unless includeOrphans is true", () => {
        const orphaned = [
            makeComment("reply-1", "hidden-parent"),
            makeComment("reply-2", "reply-1")
        ];

        expect(buildCommentTree(orphaned)).toEqual([]);
        expect(buildCommentTree(orphaned, { includeOrphans: true }).map((c) => c.id)).toEqual([
            "reply-1"
        ]);
    });
});
