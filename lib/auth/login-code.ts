import "server-only";

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginCodeEmail, passwordResetEmail, sendEmail } from "@/lib/email";

/**
 * Email one-time codes for sign-in and password reset.
 *
 * - 6 digits from crypto.randomInt; only an HMAC of the code is stored.
 * - Expires after LOGIN_CODE_TTL_MINUTES (default 10), single use, and any newer
 *   code replaces the older ones. 5 wrong tries lock the code.
 * - Resend limits: 1 per 60 s and 5 per hour per account; 50 per hour per IP.
 * - Comparison is constant-time; callers show generic messages.
 *
 * Tables are written with the secret-key client, always filtered by user_id
 * (they hold no clinic data and have no clinic_id).
 */

export const CODE_TTL_MINUTES = clampInt(process.env.LOGIN_CODE_TTL_MINUTES, 10, 5, 10);
const MAX_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;
const PER_HOUR_USER = 5;
const PER_HOUR_IP = 50; // a whole clinic can share one internet connection
export const TRUSTED_DEVICE_DAYS = 30;

export type Meta = { ip: string | null; userAgent: string | null };
export type CodeResult = { ok: true } | { ok: false; error: string; retryAfter?: number };

function clampInt(v: string | undefined, d: number, min: number, max: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
}

function secret(): string {
  const s = process.env.LOGIN_CODE_SECRET;
  if (!s || s.length < 32) throw new Error("LOGIN_CODE_SECRET is missing or too short (32+ characters).");
  return s;
}

export function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** HMAC bound to the user and purpose, so a hash is useless anywhere else. */
export function hashCode(code: string, userId: string, purpose: "login" | "password_reset"): string {
  return createHmac("sha256", secret()).update(`${purpose}:${userId}:${code}`).digest("hex");
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** "w*****4@gmail.com" */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return "your email";
  if (name.length <= 2) return `${name[0] ?? ""}*@${domain}`;
  return `${name[0]}${"*".repeat(Math.min(5, name.length - 2))}${name[name.length - 1]}@${domain}`;
}

const trim = (s: string | null, n: number) => (s ? s.slice(0, n) : null);

export async function logAuthEvent(event: string, who: { userId?: string | null; email?: string | null }, meta: Meta) {
  await createAdminClient().from("auth_events").insert({
    event,
    user_id: who.userId ?? null,
    email: who.email ? who.email.toLowerCase().slice(0, 320) : null,
    ip: trim(meta.ip, 64),
    user_agent: trim(meta.userAgent, 300),
  });
}

async function throttled(userId: string, meta: Meta): Promise<number | null> {
  const db = createAdminClient();
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const { data: recent } = await db
    .from("login_codes").select("created_at")
    .eq("user_id", userId).gte("created_at", hourAgo)
    .order("created_at", { ascending: false });
  const rows = recent ?? [];
  if (rows[0]) {
    const age = (Date.now() - Date.parse(rows[0].created_at)) / 1000;
    if (age < RESEND_SECONDS) return Math.ceil(RESEND_SECONDS - age);
  }
  if (rows.length >= PER_HOUR_USER) return Math.ceil((Date.parse(rows[rows.length - 1].created_at) + 3_600_000 - Date.now()) / 1000);
  if (meta.ip) {
    const { count } = await db.from("auth_events").select("id", { count: "exact", head: true })
      .eq("ip", meta.ip.slice(0, 64)).eq("event", "code_sent").gte("created_at", hourAgo);
    if ((count ?? 0) >= PER_HOUR_IP) return 3600;
  }
  return null;
}

/** Issues a new code (replacing older ones) and emails it. */
export async function issueCode(opts: {
  userId: string; email: string; purpose: "login" | "password_reset"; sessionId: string | null; meta: Meta;
}): Promise<CodeResult> {
  const wait = await throttled(opts.userId, opts.meta);
  if (wait) {
    await logAuthEvent("code_throttled", { userId: opts.userId, email: opts.email }, opts.meta);
    return { ok: false, error: `Please wait ${wait} seconds before asking for another code.`, retryAfter: wait };
  }
  const db = createAdminClient();
  const now = new Date();
  await db.from("login_codes").update({ replaced_at: now.toISOString() })
    .eq("user_id", opts.userId).eq("purpose", opts.purpose).is("used_at", null).is("replaced_at", null);
  const code = generateCode();
  const { error } = await db.from("login_codes").insert({
    user_id: opts.userId,
    session_id: opts.purpose === "login" ? opts.sessionId : null,
    purpose: opts.purpose,
    code_hash: hashCode(code, opts.userId, opts.purpose),
    expires_at: new Date(now.getTime() + CODE_TTL_MINUTES * 60_000).toISOString(),
    ip: trim(opts.meta.ip, 64),
  });
  if (error) return { ok: false, error: "Could not create a code. Please try again." };
  await sendEmail(opts.purpose === "login" ? loginCodeEmail(opts.email, code, CODE_TTL_MINUTES) : passwordResetEmail(opts.email, code, CODE_TTL_MINUTES));
  await logAuthEvent(opts.purpose === "login" ? "code_sent" : "reset_requested", { userId: opts.userId, email: opts.email }, opts.meta);
  return { ok: true };
}

const GENERIC = "That code is not right or has expired. Check the latest email, or ask for a new code.";

/** Checks a code. For "login", the session must be the one the code was issued for. */
export async function checkCode(opts: {
  userId: string; email: string | null; code: string; purpose: "login" | "password_reset"; sessionId: string | null; meta: Meta;
}): Promise<CodeResult> {
  const code = opts.code.replace(/\D/g, "");
  const db = createAdminClient();
  let q = db.from("login_codes").select("id, code_hash, expires_at, attempts")
    .eq("user_id", opts.userId).eq("purpose", opts.purpose).is("used_at", null).is("replaced_at", null)
    .order("created_at", { ascending: false }).limit(1);
  if (opts.purpose === "login") q = q.eq("session_id", opts.sessionId ?? "00000000-0000-0000-0000-000000000000");
  const { data: row } = await q.maybeSingle();
  if (!row || Date.parse(row.expires_at) < Date.now()) {
    await logAuthEvent("code_failed", { userId: opts.userId, email: opts.email }, opts.meta);
    return { ok: false, error: GENERIC };
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    return { ok: false, error: "Too many wrong tries. Ask for a new code." };
  }
  if (code.length !== 6 || !sameHash(hashCode(code, opts.userId, opts.purpose), row.code_hash)) {
    const attempts = row.attempts + 1;
    await db.from("login_codes").update({ attempts }).eq("id", row.id).eq("user_id", opts.userId);
    await logAuthEvent(attempts >= MAX_ATTEMPTS ? "code_locked" : "code_failed", { userId: opts.userId, email: opts.email }, opts.meta);
    return { ok: false, error: attempts >= MAX_ATTEMPTS ? "Too many wrong tries. Ask for a new code." : GENERIC };
  }
  // Single use: only succeeds if still unused (guards against a double submit).
  const { data: used } = await db.from("login_codes").update({ used_at: new Date().toISOString() })
    .eq("id", row.id).eq("user_id", opts.userId).is("used_at", null).select("id");
  if (!used?.length) return { ok: false, error: GENERIC };
  return { ok: true };
}

/** Marks a session as having passed the second step (authenticator, email code or a remembered device). */
export async function verifySession(userId: string, sessionId: string, method: "email_code" | "authenticator" | "trusted_device" | "recovery") {
  const { error } = await createAdminClient().from("verified_sessions")
    .upsert({ session_id: sessionId, user_id: userId, method }, { onConflict: "session_id", ignoreDuplicates: true });
  if (error) throw new Error("Could not finish signing in. Please sign in again.");
}

// ---------------------------------------------------------------------------
// Remembered devices (30 days). The cookie holds a random token; only its hash is stored.
// ---------------------------------------------------------------------------
export function trustedDevicesAllowed(): boolean {
  return process.env.ALLOW_TRUSTED_DEVICES !== "false";
}

export function deviceCookieName(userId: string): string {
  return `mc_dev_${sha256(userId).slice(0, 16)}`;
}

export async function rememberDevice(userId: string, meta: Meta): Promise<{ token: string; maxAge: number }> {
  const token = randomBytes(32).toString("base64url");
  const maxAge = TRUSTED_DEVICE_DAYS * 86_400;
  await createAdminClient().from("trusted_devices").insert({
    user_id: userId,
    token_hash: sha256(token),
    user_agent: trim(meta.userAgent, 300),
    expires_at: new Date(Date.now() + maxAge * 1000).toISOString(),
  });
  await logAuthEvent("device_trusted", { userId }, meta);
  return { token, maxAge };
}

export async function deviceIsTrusted(userId: string, token: string | undefined): Promise<boolean> {
  if (!token || !trustedDevicesAllowed()) return false;
  const db = createAdminClient();
  const { data } = await db.from("trusted_devices").select("id, expires_at")
    .eq("user_id", userId).eq("token_hash", sha256(token)).maybeSingle();
  if (!data || Date.parse(data.expires_at) < Date.now()) return false;
  await db.from("trusted_devices").update({ last_used_at: new Date().toISOString() }).eq("id", data.id).eq("user_id", userId);
  return true;
}

/** session_id from a fresh access token (it came straight from Supabase Auth). */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}
