import type { Role } from "../env";

export const RoleHierarchy: Record<Role, number> = {
    reader: 1,
    editor: 2,
    admin: 3
};

export const hasRole = (userRole: Role | undefined, requiredRole: Role): boolean => {
    if (!userRole) return false;

    return RoleHierarchy[userRole] >= RoleHierarchy[requiredRole];
};
