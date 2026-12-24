const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface TurnstileResponse {
    success: boolean;
    "error-codes"?: string[];
}

export interface TurnstileResult {
    success: boolean;
    errorCodes?: string[];
}

export const verifyTurnstile = async (
    token: string | undefined,
    secret: string,
    remoteIp?: string
): Promise<TurnstileResult> => {
    if (!token) {
        return { success: false, errorCodes: ["missing-input-response"] };
    }

    const body = new URLSearchParams({
        secret,
        response: token
    });

    if (remoteIp) {
        body.set("remoteip", remoteIp);
    }

    try {
        const response = await fetch(TURNSTILE_VERIFY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body
        });

        if (!response.ok) {
            return { success: false, errorCodes: [`http-${response.status}`] };
        }

        const data = (await response.json()) as TurnstileResponse;

        return {
            success: data.success,
            errorCodes: data["error-codes"]
        };
    } catch {
        return { success: false, errorCodes: ["network-error"] };
    }
};
