import { OtpsTable, SessionsTable, UsersTable } from "@db/schemas";
import { verifyEmailTemplate } from "@emails/verify_email";
import { verifyTwoFactorAuthTemplate } from "@emails/verify_two_factor_auth";
import {
    generateOpaqueToken,
    generateOtpCode,
    generateToken,
    getJwtClaims,
    hashPassword,
    sha256Hex,
    timingSafeEqualHex,
    validateToken,
    verifyPassword
} from "@utils/crypto";
import { sendEmail } from "@utils/email";
import { enforceRateLimit } from "@utils/rate_limit";
import { verifyTurnstile } from "@utils/turnstile";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { JWTPayload } from "jose";
import type { AppBindings, Role } from "../../env";

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 15; // 15 min
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const EMAIL_VERIFY_TTL_SECONDS = 60 * 30; // 30 min
const MFA_OTP_TTL_SECONDS = 60 * 7; // 7 min
const MAX_OTP_ATTEMPTS = 5;

interface RefreshTokenPayload extends JWTPayload {
    typ: "refresh";
    sub: string;
    sid: string;
    jti: string;
}

interface MfaChallengePayload extends JWTPayload {
    typ: "mfa";
    sub: string;
    jti: string;
}

interface ClientMeta {
    userAgent?: string;
    ipAddress?: string;
}

export interface SerializedUser {
    id: string;
    username: string;
    email: string;
    role: Role;
    isActive: boolean;
    emailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: string;
    updatedAt: string | null;
}

export interface IssuedTokens {
    token: string;
    refreshToken: string;
}

const serializeUser = (user: {
    id: string;
    username: string;
    email: string;
    role: Role;
    isActive: boolean;
    emailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: Date;
    updatedAt: Date | null;
}): SerializedUser => ({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
    mfaEnabled: user.mfaEnabled,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt ? user.updatedAt.toISOString() : null
});

const userPublicColumns = {
    id: UsersTable.id,
    username: UsersTable.username,
    email: UsersTable.email,
    role: UsersTable.role,
    isActive: UsersTable.isActive,
    emailVerified: UsersTable.emailVerified,
    mfaEnabled: UsersTable.mfaEnabled,
    createdAt: UsersTable.createdAt,
    updatedAt: UsersTable.updatedAt
};

const isUniqueConstraintError = (err: unknown): boolean => {
    if (!(err instanceof Error)) return false;

    const message = `${err.message} ${err.cause instanceof Error ? err.cause.message : ""}`;
    return message.includes("UNIQUE constraint failed");
};

const enforceTurnstile = async (
    env: AppBindings,
    token: string | undefined,
    remoteIp?: string
): Promise<void> => {
    if (env.ENVIRONMENT !== "production" && !token) return;

    const result = await verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, remoteIp);

    if (!result.success) {
        throw new HTTPException(403, { message: "Turnstile verification failed" });
    }
};

const issueTokenPair = async (
    env: AppBindings,
    user: { id: string; username: string; role: Role },
    sessionId: string,
    refreshSecret: string
): Promise<IssuedTokens> => {
    const claims = getJwtClaims(env);
    const token = await generateToken(
        {
            typ: "access",
            sub: user.id,
            username: user.username,
            role: user.role,
            sid: sessionId
        },
        env.JWT_SECRET,
        ACCESS_TOKEN_TTL_SECONDS,
        claims
    );
    const refreshToken = await generateToken(
        {
            typ: "refresh",
            sub: user.id,
            sid: sessionId,
            jti: refreshSecret
        },
        env.JWT_SECRET,
        REFRESH_TOKEN_TTL_SECONDS,
        claims
    );

    return { token, refreshToken };
};

const createSession = async (
    env: AppBindings,
    user: { id: string; username: string; role: Role },
    meta: ClientMeta
): Promise<IssuedTokens> => {
    const db = drizzle(env.DB);
    const refreshSecret = generateOpaqueToken(32);
    const refreshHash = await sha256Hex(refreshSecret);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const session = await db
        .insert(SessionsTable)
        .values({
            userId: user.id,
            refreshHash,
            userAgent: meta.userAgent,
            ipAddress: meta.ipAddress,
            expiresAt
        })
        .returning({ id: SessionsTable.id })
        .get();

    return await issueTokenPair(env, user, session.id, refreshSecret);
};

export const registerUser = async (
    env: AppBindings,
    input: { username: string; email: string; password: string; turnstileToken?: string },
    meta: ClientMeta
): Promise<SerializedUser> => {
    await enforceTurnstile(env, input.turnstileToken, meta.ipAddress);

    const db = drizzle(env.DB);
    const passwordHash = await hashPassword(input.password);

    let created;

    try {
        created = await db
            .insert(UsersTable)
            .values({
                username: input.username,
                email: input.email,
                passwordHash
            })
            .returning(userPublicColumns)
            .get();
    } catch (err) {
        if (isUniqueConstraintError(err)) {
            throw new HTTPException(409, { message: "Email is already registered" });
        }

        throw err;
    }

    const rawToken = generateOpaqueToken(32);
    const codeHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_SECONDS * 1000);

    await db.insert(OtpsTable).values({
        userId: created.id,
        purpose: "verify_email",
        codeHash,
        expiresAt
    });

    await sendEmail(env, {
        to: created.email,
        subject: "Activate Your Account",
        html: verifyEmailTemplate({
            username: created.username,
            url: `${env.STUDIO_HOST}/verify-email?token=${encodeURIComponent(rawToken)}`
        })
    });

    return serializeUser(created);
};

export const verifyUserEmail = async (env: AppBindings, token: string): Promise<void> => {
    const db = drizzle(env.DB);
    const codeHash = await sha256Hex(token);
    const now = new Date();

    const otp = await db
        .update(OtpsTable)
        .set({ consumedAt: now })
        .where(
            and(
                eq(OtpsTable.purpose, "verify_email"),
                eq(OtpsTable.codeHash, codeHash),
                isNull(OtpsTable.consumedAt),
                gt(OtpsTable.expiresAt, now)
            )
        )
        .returning({ userId: OtpsTable.userId })
        .get();

    if (!otp) {
        throw new HTTPException(401, { message: "Invalid or expired verification token" });
    }

    await db.update(UsersTable).set({ emailVerified: true }).where(eq(UsersTable.id, otp.userId));
};

export const loginUser = async (
    env: AppBindings,
    input: { email: string; password: string; turnstileToken?: string },
    meta: ClientMeta
): Promise<
    { mfaRequired: true; mfaToken: string } | { mfaRequired: false; tokens: IssuedTokens }
> => {
    await enforceTurnstile(env, input.turnstileToken, meta.ipAddress);

    const emailKey = await sha256Hex(input.email);

    await enforceRateLimit(env.AUTH_RATE_LIMITER, `auth:login:email:${emailKey}`);

    const db = drizzle(env.DB);
    const user = await db
        .select({
            ...userPublicColumns,
            passwordHash: UsersTable.passwordHash
        })
        .from(UsersTable)
        .where(eq(UsersTable.email, input.email))
        .get();

    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new HTTPException(401, { message: "Invalid email or password" });
    }

    if (!user.isActive) {
        throw new HTTPException(403, { message: "Your account has been disabled" });
    }

    if (!user.emailVerified) {
        throw new HTTPException(403, { message: "Email not verified" });
    }

    if (user.mfaEnabled) {
        const now = new Date();
        const code = generateOtpCode(6);
        const codeHash = await sha256Hex(code);
        const expiresAt = new Date(now.getTime() + MFA_OTP_TTL_SECONDS * 1000);

        await db
            .update(OtpsTable)
            .set({ consumedAt: now })
            .where(
                and(
                    eq(OtpsTable.userId, user.id),
                    eq(OtpsTable.purpose, "mfa"),
                    isNull(OtpsTable.consumedAt)
                )
            );

        const otp = await db
            .insert(OtpsTable)
            .values({
                userId: user.id,
                purpose: "mfa",
                codeHash,
                expiresAt
            })
            .returning({ id: OtpsTable.id })
            .get();

        const mfaToken = await generateToken(
            {
                typ: "mfa",
                sub: user.id,
                jti: otp.id
            },
            env.JWT_SECRET,
            MFA_OTP_TTL_SECONDS,
            getJwtClaims(env)
        );

        await sendEmail(env, {
            to: user.email,
            subject: "Your 2FA Code",
            html: verifyTwoFactorAuthTemplate({
                username: user.username,
                code
            })
        });

        return { mfaRequired: true, mfaToken };
    }

    const tokens = await createSession(env, user, meta);

    return { mfaRequired: false, tokens };
};

export const verifyMfaCode = async (
    env: AppBindings,
    input: { mfaToken: string; code: string },
    meta: ClientMeta
): Promise<IssuedTokens> => {
    const payload = await validateToken<MfaChallengePayload>(
        input.mfaToken,
        env.JWT_SECRET,
        getJwtClaims(env)
    );

    if (!payload || payload.typ !== "mfa" || !payload.sub || !payload.jti) {
        throw new HTTPException(401, { message: "Invalid or expired MFA token" });
    }

    const db = drizzle(env.DB);
    const now = new Date();
    // Atomically increment attempts before checking to prevent parallel TOCTOU brute force
    const otp = await db
        .update(OtpsTable)
        .set({ attempts: sql`${OtpsTable.attempts} + 1` })
        .where(
            and(
                eq(OtpsTable.id, payload.jti),
                eq(OtpsTable.userId, payload.sub),
                eq(OtpsTable.purpose, "mfa"),
                isNull(OtpsTable.consumedAt),
                gt(OtpsTable.expiresAt, now),
                lt(OtpsTable.attempts, MAX_OTP_ATTEMPTS)
            )
        )
        .returning({
            id: OtpsTable.id,
            codeHash: OtpsTable.codeHash
        })
        .get();

    if (!otp) {
        throw new HTTPException(401, { message: "Invalid or expired verification code" });
    }

    const providedHash = await sha256Hex(input.code);

    if (!timingSafeEqualHex(providedHash, otp.codeHash)) {
        throw new HTTPException(401, { message: "Invalid verification code" });
    }

    const consumed = await db
        .update(OtpsTable)
        .set({ consumedAt: now })
        .where(and(eq(OtpsTable.id, otp.id), isNull(OtpsTable.consumedAt)))
        .returning({ id: OtpsTable.id })
        .get();

    if (!consumed) {
        throw new HTTPException(401, { message: "Verification code already used" });
    }

    const user = await db
        .select(userPublicColumns)
        .from(UsersTable)
        .where(eq(UsersTable.id, payload.sub))
        .get();

    if (!user || !user.isActive || !user.emailVerified) {
        throw new HTTPException(403, { message: "Account is not available" });
    }

    return await createSession(env, user, meta);
};

export const rotateRefreshSession = async (
    env: AppBindings,
    refreshToken: string
): Promise<IssuedTokens> => {
    const payload = await validateToken<RefreshTokenPayload>(
        refreshToken,
        env.JWT_SECRET,
        getJwtClaims(env)
    );

    if (!payload || payload.typ !== "refresh" || !payload.sub || !payload.sid || !payload.jti) {
        throw new HTTPException(401, { message: "Invalid or expired refresh token" });
    }

    const db = drizzle(env.DB);
    const now = new Date();
    const providedHash = await sha256Hex(payload.jti);
    const newSecret = generateOpaqueToken(32);
    const newHash = await sha256Hex(newSecret);
    const newExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const rotated = await db
        .update(SessionsTable)
        .set({
            refreshHash: newHash,
            expiresAt: newExpiresAt
        })
        .where(
            and(
                eq(SessionsTable.id, payload.sid),
                eq(SessionsTable.userId, payload.sub),
                eq(SessionsTable.refreshHash, providedHash),
                isNull(SessionsTable.revokedAt),
                gt(SessionsTable.expiresAt, now)
            )
        )
        .returning({ id: SessionsTable.id })
        .get();

    if (!rotated) {
        throw new HTTPException(401, { message: "Invalid or revoked refresh session" });
    }

    const user = await db
        .select(userPublicColumns)
        .from(UsersTable)
        .where(eq(UsersTable.id, payload.sub))
        .get();

    if (!user || !user.isActive || !user.emailVerified) {
        throw new HTTPException(403, { message: "Account is not available" });
    }

    return await issueTokenPair(env, user, rotated.id, newSecret);
};

export const revokeSession = async (
    env: AppBindings,
    userId: string,
    sessionId?: string
): Promise<void> => {
    if (!sessionId) return;

    const db = drizzle(env.DB);

    await db
        .update(SessionsTable)
        .set({ revokedAt: new Date() })
        .where(
            and(
                eq(SessionsTable.id, sessionId),
                eq(SessionsTable.userId, userId),
                isNull(SessionsTable.revokedAt)
            )
        );
};

export const revokeSessionFromTokens = async (
    env: AppBindings,
    tokens: { accessToken: string | null; refreshToken: string | undefined }
): Promise<void> => {
    const claims = getJwtClaims(env);

    if (tokens.accessToken) {
        const accessPayload = await validateToken<{ typ?: string; sub?: string; sid?: string }>(
            tokens.accessToken,
            env.JWT_SECRET,
            claims
        );

        if (accessPayload?.typ === "access" && accessPayload.sub && accessPayload.sid) {
            await revokeSession(env, accessPayload.sub, accessPayload.sid);
            return;
        }
    }

    if (tokens.refreshToken) {
        const refreshPayload = await validateToken<RefreshTokenPayload>(
            tokens.refreshToken,
            env.JWT_SECRET,
            claims
        );

        if (
            refreshPayload?.typ === "refresh" &&
            refreshPayload.sub &&
            refreshPayload.sid &&
            refreshPayload.jti
        ) {
            const db = drizzle(env.DB);
            const providedHash = await sha256Hex(refreshPayload.jti);

            await db
                .update(SessionsTable)
                .set({ revokedAt: new Date() })
                .where(
                    and(
                        eq(SessionsTable.id, refreshPayload.sid),
                        eq(SessionsTable.userId, refreshPayload.sub),
                        eq(SessionsTable.refreshHash, providedHash),
                        isNull(SessionsTable.revokedAt)
                    )
                );
        }
    }
};

export const getUserProfile = async (env: AppBindings, userId: string): Promise<SerializedUser> => {
    const db = drizzle(env.DB);
    const user = await db
        .select(userPublicColumns)
        .from(UsersTable)
        .where(eq(UsersTable.id, userId))
        .get();

    if (!user) {
        throw new HTTPException(404, { message: "User not found" });
    }

    return serializeUser(user);
};

export const updateUserProfile = async (
    env: AppBindings,
    userId: string,
    input: {
        username?: string;
        password?: string;
        mfaEnabled?: boolean;
        currentPassword?: string;
    }
): Promise<{ user: SerializedUser; sessionsRevoked: boolean }> => {
    const db = drizzle(env.DB);
    const existing = await db
        .select({
            ...userPublicColumns,
            passwordHash: UsersTable.passwordHash
        })
        .from(UsersTable)
        .where(eq(UsersTable.id, userId))
        .get();

    if (!existing) {
        throw new HTTPException(404, { message: "User not found" });
    }

    const isChangingPassword = input.password !== undefined;
    const isDisablingMfa = input.mfaEnabled === false && existing.mfaEnabled;

    if (isChangingPassword || isDisablingMfa) {
        if (!input.currentPassword) {
            throw new HTTPException(400, {
                message:
                    "Current password is required to change password or disable two-factor authentication"
            });
        }

        if (!(await verifyPassword(input.currentPassword, existing.passwordHash))) {
            throw new HTTPException(401, { message: "Current password is incorrect" });
        }
    }

    const updates: Partial<typeof UsersTable.$inferInsert> = {};

    if (input.username !== undefined) updates.username = input.username;
    if (input.mfaEnabled !== undefined) updates.mfaEnabled = input.mfaEnabled;

    if (input.password !== undefined) {
        updates.passwordHash = await hashPassword(input.password);
    }

    if (Object.keys(updates).length === 0) {
        return { user: serializeUser(existing), sessionsRevoked: false };
    }

    const updated = await db
        .update(UsersTable)
        .set(updates)
        .where(eq(UsersTable.id, userId))
        .returning(userPublicColumns)
        .get();

    if (!updated) {
        throw new HTTPException(404, { message: "User not found" });
    }

    if (isChangingPassword) {
        await db
            .update(SessionsTable)
            .set({ revokedAt: new Date() })
            .where(and(eq(SessionsTable.userId, userId), isNull(SessionsTable.revokedAt)));
    }

    return { user: serializeUser(updated), sessionsRevoked: isChangingPassword };
};
