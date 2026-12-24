import { z } from "@hono/zod-openapi";

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SlugSchema = z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(SLUG_REGEX, "must contain only lowercase letters, numbers, and single hyphens");

export const slugify = (value: string): string =>
    value
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120);

export const isUuid = (value: string): boolean =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const isUniqueConstraintError = (err: unknown): boolean => {
    if (!(err instanceof Error)) return false;

    const message = `${err.message} ${err.cause instanceof Error ? err.cause.message : ""}`;
    return message.includes("UNIQUE constraint failed");
};
