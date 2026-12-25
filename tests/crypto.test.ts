import {
    generateOpaqueToken,
    generateOtpCode,
    generateToken,
    getJwtClaims,
    hashPassword,
    hmacSha256Hex,
    sha256Hex,
    timingSafeEqualHex,
    validateToken,
    verifyPassword
} from "@utils/crypto";
import { describe, expect, it } from "vitest";

const SECRET = "test-secret-with-plenty-of-entropy-0123456789";

describe("crypto utils", () => {
    it("hashes and verifies passwords with PBKDF2-SHA256", async () => {
        const stored = await hashPassword("Str0ngPassword!");

        expect(stored.startsWith("pbkdf2_sha256$100000$")).toBe(true);
        expect(await verifyPassword("Str0ngPassword!", stored)).toBe(true);
        expect(await verifyPassword("WrongPassword!", stored)).toBe(false);
        expect(await verifyPassword("Str0ngPassword!", "invalid-hash")).toBe(false);
    });

    it("produces distinct salts for identical passwords", async () => {
        const first = await hashPassword("SamePassword1");
        const second = await hashPassword("SamePassword1");

        expect(first).not.toBe(second);
    });

    it("computes SHA-256 and HMAC-SHA256 hex digests", async () => {
        const digest = await sha256Hex("hello");
        const mac = await hmacSha256Hex(SECRET, "hello");

        expect(digest).toMatch(/^[0-9a-f]{64}$/);
        expect(mac).toMatch(/^[0-9a-f]{64}$/);
        expect(timingSafeEqualHex(digest, digest)).toBe(true);
        expect(timingSafeEqualHex(digest, mac)).toBe(false);
    });

    it("generates unbiased OTP codes and opaque tokens", () => {
        const otp = generateOtpCode(6);
        const token = generateOpaqueToken(32);

        expect(otp).toMatch(/^\d{6}$/);
        expect(token).toMatch(/^[0-9a-f]{64}$/);
    });

    it("signs and validates JWTs with issuer and audience claims", async () => {
        const claims = getJwtClaims({ API_HOST: "https://api.miroulotte.es" });
        const token = await generateToken({ typ: "access", sub: "u1" }, SECRET, 60, claims);

        const valid = await validateToken(token, SECRET, claims);
        const wrongIssuer = await validateToken(token, SECRET, {
            issuer: "https://other.example",
            audience: claims.audience
        });
        const wrongSecret = await validateToken(token, "wrong-secret", claims);

        expect(valid?.sub).toBe("u1");
        expect(wrongIssuer).toBeNull();
        expect(wrongSecret).toBeNull();
    });

    it("rejects expired JWTs", async () => {
        const token = await generateToken({ sub: "u1" }, SECRET, -10);

        expect(await validateToken(token, SECRET)).toBeNull();
    });
});
