import { SessionsTable, UsersTable } from "@db/schemas";
import type { SerializedUser } from "@modules/auth/service";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { HTTPException } from "hono/http-exception";
import type { AppBindings, Role } from "../../env";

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

export const listUsers = async (
    env: AppBindings,
    input: { role?: Role; isActive?: boolean; page: number; limit: number }
) => {
    const db = drizzle(env.DB);
    const conditions = [];

    if (input.role !== undefined) conditions.push(eq(UsersTable.role, input.role));
    if (input.isActive !== undefined) conditions.push(eq(UsersTable.isActive, input.isActive));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (input.page - 1) * input.limit;

    const [rows, totalRow] = await Promise.all([
        db
            .select(userPublicColumns)
            .from(UsersTable)
            .where(whereClause)
            .orderBy(desc(UsersTable.createdAt))
            .limit(input.limit)
            .offset(offset),
        db.select({ total: count() }).from(UsersTable).where(whereClause).get()
    ]);

    const total = totalRow?.total ?? 0;

    return {
        items: rows.map(serializeUser),
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / input.limit))
    };
};

export const getUserById = async (env: AppBindings, id: string): Promise<SerializedUser> => {
    const db = drizzle(env.DB);
    const user = await db
        .select(userPublicColumns)
        .from(UsersTable)
        .where(eq(UsersTable.id, id))
        .get();

    if (!user) {
        throw new HTTPException(404, { message: "User not found" });
    }

    return serializeUser(user);
};

export const adminUpdateUser = async (
    env: AppBindings,
    actorId: string,
    targetId: string,
    input: { username?: string; role?: Role; isActive?: boolean }
): Promise<SerializedUser> => {
    if (actorId === targetId) {
        if (input.isActive === false) {
            throw new HTTPException(400, { message: "You cannot deactivate your own account" });
        }

        if (input.role !== undefined && input.role !== "admin") {
            throw new HTTPException(400, { message: "You cannot remove your own admin role" });
        }
    }

    const updates: Partial<typeof UsersTable.$inferInsert> = {};

    if (input.username !== undefined) updates.username = input.username;
    if (input.role !== undefined) updates.role = input.role;
    if (input.isActive !== undefined) updates.isActive = input.isActive;

    if (Object.keys(updates).length === 0) {
        return await getUserById(env, targetId);
    }

    const db = drizzle(env.DB);
    const updated = await db
        .update(UsersTable)
        .set(updates)
        .where(eq(UsersTable.id, targetId))
        .returning(userPublicColumns)
        .get();

    if (!updated) {
        throw new HTTPException(404, { message: "User not found" });
    }

    if (input.isActive === false) {
        await db
            .update(SessionsTable)
            .set({ revokedAt: new Date() })
            .where(and(eq(SessionsTable.userId, targetId), isNull(SessionsTable.revokedAt)));
    }

    return serializeUser(updated);
};
