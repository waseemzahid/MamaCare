import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta signs every webhook POST: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256
 * of the raw body with the app secret. Constant-time comparison.
 */
export function signBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

export function verifySignature(rawBody: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || !header || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from(signBody(rawBody, secret));
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Meta sends numbers without "+" ("923001234567"). */
export function toE164(waId: string): string | null {
  const digits = (waId ?? "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}
