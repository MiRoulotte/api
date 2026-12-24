import { jwtVerify, SignJWT, type JWTPayload } from "jose";

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEY_LENGTH = 32;
const PBKDF2_SALT_LENGTH = 16;
const PBKDF2_PREFIX = "pbkdf2_sha256";

const encoder = new TextEncoder();

const bytesToBase64 = (bytes: Uint8Array): string => {
    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary);
};

const base64ToBytes = (base64: string): Uint8Array<ArrayBuffer> => {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));

    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
};

const bytesToHex = (bytes: Uint8Array): string =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;

    let diff = 0;

    for (let i = 0; i < a.length; i++) {
        diff |= a[i] ^ b[i];
    }
    return diff === 0;
};

const derivePbkdf2Bits = async (
    password: string,
    salt: Uint8Array<ArrayBuffer>,
    iterations: number,
    length: number
): Promise<Uint8Array<ArrayBuffer>> => {
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        encoder.encode(password),
        "PBKDF2",
        false,
        ["deriveBits"]
    );
    const derived = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            hash: "SHA-256",
            salt,
            iterations
        },
        keyMaterial,
        length * 8
    );

    return new Uint8Array(derived);
};

export const hashPassword = async (password: string): Promise<string> => {
    const salt = new Uint8Array(new ArrayBuffer(PBKDF2_SALT_LENGTH));

    crypto.getRandomValues(salt);

    const derived = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEY_LENGTH);

    return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
};

export const verifyPassword = async (password: string, storedHash: string): Promise<boolean> => {
    const parts = storedHash.split("$");

    if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;

    const iterations = Number(parts[1]);

    if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1_000_000) return false;

    try {
        const salt = base64ToBytes(parts[2]);
        const expected = base64ToBytes(parts[3]);
        const actual = await derivePbkdf2Bits(password, salt, iterations, expected.length);

        return timingSafeEqual(actual, expected);
    } catch {
        return false;
    }
};

export const sha256Hex = async (value: string): Promise<string> => {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));

    return bytesToHex(new Uint8Array(digest));
};

export const generateOtpCode = (length: number = 6): string => {
    const bytes = new Uint8Array(length);

    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => (byte % 10).toString()).join("");
};

export const generateOpaqueToken = (byteLength: number = 32): string => {
    const bytes = new Uint8Array(byteLength);

    crypto.getRandomValues(bytes);
    return bytesToHex(bytes);
};

export const generateToken = async (
    payload: JWTPayload,
    secret: string,
    expiresInSeconds: number
): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);
    const key = encoder.encode(secret);

    return await new SignJWT(payload)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt(now)
        .setExpirationTime(now + expiresInSeconds)
        .sign(key);
};

export const validateToken = async <T extends JWTPayload = JWTPayload>(
    token: string,
    secret: string
): Promise<T | null> => {
    if (!token) return null;

    try {
        const key = encoder.encode(secret);
        const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });

        return payload as T;
    } catch {
        return null;
    }
};
