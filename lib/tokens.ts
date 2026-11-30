import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** 256-bit random link token. Only its SHA-256 hash is stored. */
export function generateLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** OTP stored as an HMAC bound to the link, so a leaked row cannot be brute-forced offline without the secret. */
export function hmacOtp(secret: string, linkId: string, code: string): string {
  return createHmac("sha256", secret).update(`${linkId}:${code}`).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ba.length !== bb.length || ba.length === 0) return false;
  return timingSafeEqual(ba, bb);
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}
