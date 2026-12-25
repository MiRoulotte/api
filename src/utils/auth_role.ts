import { HTTPException } from "hono/http-exception";
import type { Role } from "../env";

export interface Actor {
    userId: string;
    role: Role;
}

export const RoleHierarchy: Record<Role, number> = {
    reader: 1,
    editor: 2,
    admin: 3
};

export const hasRole = (userRole: Role | undefined, requiredRole: Role): boolean => {
    if (!userRole) return false;

    return RoleHierarchy[userRole] >= RoleHierarchy[requiredRole];
};

export const isAdmin = (role: Role | undefined): boolean => hasRole(role, "admin");

export const assertCanManageResource = (
    actor: Actor,
    ownerId: string | null,
    resourceName: string
): void => {
    if (isAdmin(actor.role)) return;

    if (!ownerId || ownerId !== actor.userId) {
        throw new HTTPException(403, {
            message: `You do not have permission to modify this ${resourceName}`
        });
    }
};
