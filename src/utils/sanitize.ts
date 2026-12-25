import { z } from "@hono/zod-openapi";

const MAX_CONTENT_BLOCKS = 1000;
const MAX_CONTENT_DEPTH = 20;
const MAX_CONTENT_NODES = 5000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const URL_KEYS = new Set([
    "href",
    "src",
    "url",
    "action",
    "formaction",
    "poster",
    "cite",
    "xlink:href",
    "background"
]);
const SAFE_RELATIVE_PREFIXES = ["/", "./", "../", "#"];
const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

const BIDI_AND_CONTROL_SINGLE_LINE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const BIDI_AND_CONTROL_MULTILINE =
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const SCRIPT_OR_STYLE_BLOCK = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const HTML_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g;
const EVENT_HANDLER_KEY = /^on[a-z]+$/i;

export const sanitizePlainText = (value: string, allowNewlines: boolean = false): string => {
    const controlRegex = allowNewlines ? BIDI_AND_CONTROL_MULTILINE : BIDI_AND_CONTROL_SINGLE_LINE;
    let current = value.replace(controlRegex, "");
    let previous: string;

    do {
        previous = current;
        current = current
            .replace(HTML_COMMENT, "")
            .replace(SCRIPT_OR_STYLE_BLOCK, "")
            .replace(HTML_TAG, "");
    } while (current !== previous);

    return current.trim();
};

const isSafeUrl = (raw: string): boolean => {
    const trimmed = raw.trim();

    if (!trimmed) return true;

    // Strip whitespace and control characters used to obfuscate schemes like "java\nscript:"
    const normalized = trimmed.replace(/[\u0000-\u0020\u007F]+/g, "");

    if (SAFE_RELATIVE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
        return true;
    }

    if (!normalized.includes(":")) {
        return true;
    }

    try {
        const parsed = new URL(normalized);

        return ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase());
    } catch {
        return false;
    }
};

const validateNode = (
    value: unknown,
    depth: number,
    inAttrs: boolean,
    state: { nodes: number }
): string | null => {
    state.nodes += 1;

    if (state.nodes > MAX_CONTENT_NODES) {
        return `content exceeds maximum allowed complexity (${MAX_CONTENT_NODES} nodes)`;
    }

    if (depth > MAX_CONTENT_DEPTH) {
        return `content exceeds maximum nesting depth (${MAX_CONTENT_DEPTH})`;
    }

    if (typeof value === "string") {
        if (value.includes("\0")) {
            return "content must not contain null bytes";
        }
        return null;
    }

    if (value === null || typeof value === "boolean" || typeof value === "number") {
        if (typeof value === "number" && !Number.isFinite(value)) {
            return "content numbers must be finite";
        }
        return null;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            const error = validateNode(item, depth + 1, false, state);

            if (error) return error;
        }
        return null;
    }

    if (typeof value === "object") {
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            if (FORBIDDEN_KEYS.has(key)) {
                return `content contains forbidden key '${key}'`;
            }

            if (inAttrs && EVENT_HANDLER_KEY.test(key)) {
                return `content attrs must not contain event handler '${key}'`;
            }

            const lowerKey = key.toLowerCase();

            if (typeof entry === "string" && URL_KEYS.has(lowerKey) && !isSafeUrl(entry)) {
                return `content field '${key}' contains an unsafe URL`;
            }

            const error = validateNode(entry, depth + 1, lowerKey === "attrs", state);

            if (error) return error;
        }
        return null;
    }

    return "content contains an unsupported value type";
};

export const validateContentBlocks = (blocks: unknown[]): string | null => {
    if (blocks.length > MAX_CONTENT_BLOCKS) {
        return `content exceeds maximum allowed blocks (${MAX_CONTENT_BLOCKS})`;
    }

    return validateNode(blocks, 0, false, { nodes: 0 });
};

export const ContentBlocksSchema = z
    .array(z.unknown())
    .max(MAX_CONTENT_BLOCKS, `must contain at most ${MAX_CONTENT_BLOCKS} blocks`)
    .superRefine((blocks, ctx) => {
        const error = validateContentBlocks(blocks);

        if (error) {
            ctx.addIssue({
                code: "custom",
                message: error
            });
        }
    });
