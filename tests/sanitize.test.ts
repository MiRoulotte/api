import { ContentBlocksSchema, sanitizePlainText, validateContentBlocks } from "@utils/sanitize";
import { describe, expect, it } from "vitest";

describe("sanitizePlainText", () => {
    it("strips tags, scripts, comments, and bidi control characters", () => {
        const dirty = "Hola\u202E <script>alert(1)</script><!--x--><b>Mundo</b>";

        expect(sanitizePlainText(dirty)).toBe("Hola Mundo");
    });

    it("preserves newlines only when allowed", () => {
        expect(sanitizePlainText("Line 1\nLine 2", false)).toBe("Line 1Line 2");
        expect(sanitizePlainText("Line 1\nLine 2", true)).toBe("Line 1\nLine 2");
    });
});

describe("validateContentBlocks", () => {
    it("accepts safe TipTap-style content blocks", () => {
        const blocks = [
            {
                type: "paragraph",
                content: [{ type: "text", text: "Hello" }]
            },
            {
                type: "image",
                attrs: {
                    src: "https://cdn.miroulotte.es/images/pic.webp",
                    alt: "Caravan"
                }
            },
            {
                type: "link",
                attrs: {
                    href: "/francia-2026"
                }
            }
        ];

        expect(validateContentBlocks(blocks)).toBeNull();
        expect(ContentBlocksSchema.safeParse(blocks).success).toBe(true);
    });

    it("rejects forbidden prototype keys", () => {
        const payload = [JSON.parse('{"__proto__":{"polluted":true}}')];

        expect(validateContentBlocks(payload)).toContain("forbidden key");
    });

    it("rejects event handler attributes", () => {
        const payload = [{ type: "image", attrs: { src: "/a.webp", onerror: "alert(1)" } }];

        expect(validateContentBlocks(payload)).toContain("event handler");
    });

    it("rejects javascript and obfuscated URL schemes", () => {
        const direct = [{ type: "link", attrs: { href: "javascript:alert(1)" } }];
        const obfuscated = [{ type: "link", attrs: { href: "java\nscript:alert(1)" } }];

        expect(validateContentBlocks(direct)).toContain("unsafe URL");
        expect(validateContentBlocks(obfuscated)).toContain("unsafe URL");
    });
});
