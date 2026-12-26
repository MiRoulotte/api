export type Role = "reader" | "editor" | "admin";

export interface AppBindings extends Cloudflare.Env {}

export interface AppVariables {
    userId?: string;
    username?: string;
    role?: Role;
    sessionId?: string;
}

export interface AppEnv {
    Bindings: AppBindings;
    Variables: AppVariables;
}
