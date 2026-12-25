import { z } from "@hono/zod-openapi";

const passwordSchema = z
    .string()
    .min(8, "must be at least 8 characters long")
    .refine((val) => /[A-Z]/.test(val), "must contain at least one uppercase letter")
    .refine((val) => /[a-z]/.test(val), "must contain at least one lowercase letter")
    .refine((val) => /[0-9]/.test(val), "must contain at least one number");

export const ErrorResponseSchema = z
    .object({
        error: z.string()
    })
    .openapi("ErrorResponse");

export const UserSchema = z
    .object({
        id: z.uuid(),
        username: z.string(),
        email: z.email(),
        role: z.enum(["admin", "editor", "reader"]),
        isActive: z.boolean(),
        emailVerified: z.boolean(),
        mfaEnabled: z.boolean(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime().nullable()
    })
    .openapi("User");

export const RegisterSchema = z
    .object({
        username: z.string().trim().min(1, "must be a non-empty string").max(80),
        email: z.email("must be a valid email").transform((val) => val.trim().toLowerCase()),
        password: passwordSchema,
        turnstileToken: z.string().min(1).optional()
    })
    .openapi("RegisterRequest");

export const VerifyEmailSchema = z
    .object({
        token: z.string().min(1, "Token is required")
    })
    .openapi("VerifyEmailRequest");

export const LoginSchema = z
    .object({
        email: z.email("must be a valid email").transform((val) => val.trim().toLowerCase()),
        password: z.string().min(1, "Password is required"),
        useCookies: z.boolean().optional(),
        turnstileToken: z.string().min(1).optional()
    })
    .openapi("LoginRequest");

export const VerifyMfaSchema = z
    .object({
        mfaToken: z.string().min(1, "MFA token is required"),
        code: z.string().regex(/^\d{6}$/, "Code must be 6 digits"),
        useCookies: z.boolean().optional()
    })
    .openapi("VerifyMfaRequest");

export const RefreshSchema = z
    .object({
        refreshToken: z.string().min(1).optional(),
        useCookies: z.boolean().optional()
    })
    .openapi("RefreshRequest");

export const UpdateProfileSchema = z
    .object({
        username: z.string().trim().min(1).max(80).optional(),
        password: passwordSchema.optional(),
        mfaEnabled: z.boolean().optional(),
        currentPassword: z.string().min(1, "Current password is required").optional()
    })
    .openapi("UpdateProfileRequest");

export const TokenPairSchema = z
    .object({
        token: z.string(),
        refreshToken: z.string()
    })
    .openapi("TokenPair");

export const CookieSessionSchema = z
    .object({
        success: z.literal(true)
    })
    .openapi("CookieSessionResponse");

export const MfaRequiredSchema = z
    .object({
        error: z.string(),
        mfaToken: z.string()
    })
    .openapi("MfaRequiredResponse");
