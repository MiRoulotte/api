export type Role = "reader" | "editor" | "admin";

export interface AppBindings extends Bindings {
    JWT_SECRET: string;
    RESEND_API_KEY: string;
    TURNSTILE_SECRET_KEY: string;
    UNSUBSCRIBE_SECRET: string;
}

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
