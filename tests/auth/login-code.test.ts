/**
 * Email login codes: generation, hashing, expiry, single use, attempt limit,
 * resend throttling, session binding, and lock-down of the auth tables.
 * Uses FAKE seeded accounts; *.test mail lands in dev_mail_outbox.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { anonClient, RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";
import {
  checkCode, generateCode, hashCode, issueCode, maskEmail, sameHash, verifySession,
} from "@/lib/auth/login-code";

const EMAIL = "nurse.a@mamacare.test";
const meta = { ip: "203.0.113.7", userAgent: "vitest" };

async function latestCode(email: string): Promise<string> {
  const { data } = await service.from("dev_mail_outbox").select("body").eq("to_email", email).order("created_at", { ascending: false }).limit(1).single();
  return data!.body.match(/\b(\d{6})\b/)![1];
}

let u: SignedIn;
beforeEach(async () => {
  u = await signIn(EMAIL);
  // Fresh start: forget earlier codes so the 60-second resend limit does not apply.
  await service.from("login_codes").delete().eq("user_id", u.userId);
});

describe("code basics", () => {
  it("codes are 6 random digits; only an HMAC bound to user and purpose is stored", () => {
    const codes = new Set(Array.from({ length: 200 }, generateCode));
    for (const c of codes) expect(c).toMatch(/^\d{6}$/);
    expect(codes.size).toBeGreaterThan(190);
    const h = hashCode("123456", "user-1", "login");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("123456");
    expect(hashCode("123456", "user-2", "login")).not.toBe(h);
    expect(hashCode("123456", "user-1", "password_reset")).not.toBe(h);
    expect(sameHash(h, hashCode("123456", "user-1", "login"))).toBe(true);
    expect(sameHash(h, hashCode("123457", "user-1", "login"))).toBe(false);
  });

  it("masks the email hint", () => {
    expect(maskEmail("waseemzahid64@gmail.com")).toBe("w*****4@gmail.com");
    expect(maskEmail("ab@x.pk")).toBe("a*@x.pk");
  });
});

describe("issuing and checking", () => {
  it("right code works once; stored row never holds the plain code", async () => {
    expect(await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta })).toEqual({ ok: true });
    const code = await latestCode(EMAIL);
    const { data: rows } = await service.from("login_codes").select("code_hash").eq("user_id", u.userId);
    expect(JSON.stringify(rows)).not.toContain(code);
    const check = () => checkCode({ userId: u.userId, email: EMAIL, code, purpose: "login", sessionId: u.sessionId, meta });
    expect(await check()).toEqual({ ok: true });
    expect((await check()).ok).toBe(false); // single use
  });

  it("5 wrong tries lock the code, even the right one afterwards", async () => {
    await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta });
    const code = await latestCode(EMAIL);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      expect((await checkCode({ userId: u.userId, email: EMAIL, code: wrong, purpose: "login", sessionId: u.sessionId, meta })).ok).toBe(false);
    }
    const r = await checkCode({ userId: u.userId, email: EMAIL, code, purpose: "login", sessionId: u.sessionId, meta });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
  });

  it("expired codes and replaced codes are refused; the newest code wins", async () => {
    await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta });
    const first = await latestCode(EMAIL);
    await service.from("login_codes").update({ created_at: new Date(Date.now() - 120_000).toISOString() }).eq("user_id", u.userId);
    await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta });
    const second = await latestCode(EMAIL);
    if (first !== second) {
      expect((await checkCode({ userId: u.userId, email: EMAIL, code: first, purpose: "login", sessionId: u.sessionId, meta })).ok).toBe(false);
    }
    await service.from("login_codes").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("user_id", u.userId).is("replaced_at", null);
    expect((await checkCode({ userId: u.userId, email: EMAIL, code: second, purpose: "login", sessionId: u.sessionId, meta })).ok).toBe(false);
  });

  it("a code only works for the session it was sent to", async () => {
    const other = await signIn(EMAIL);
    await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta });
    const code = await latestCode(EMAIL);
    expect((await checkCode({ userId: u.userId, email: EMAIL, code, purpose: "login", sessionId: other.sessionId, meta })).ok).toBe(false);
  });

  it("resends are limited to one per 60 seconds and five per hour", async () => {
    expect((await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta })).ok).toBe(true);
    const again = await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta });
    expect(again).toMatchObject({ ok: false, retryAfter: expect.any(Number) });
    // Pretend five codes were sent in the last hour (each more than 60 s ago).
    await service.from("login_codes").delete().eq("user_id", u.userId);
    const old = Array.from({ length: 5 }, (_, i) => ({
      user_id: u.userId, session_id: u.sessionId, purpose: "login", code_hash: "0".repeat(64),
      expires_at: new Date().toISOString(), created_at: new Date(Date.now() - (120 + i * 60) * 1000).toISOString(),
    }));
    await service.from("login_codes").insert(old);
    expect((await issueCode({ userId: u.userId, email: EMAIL, purpose: "login", sessionId: u.sessionId, meta })).ok).toBe(false);
  });
});

describe("verified sessions and table lock-down", () => {
  it("only a verified session counts as passing the login code in the database", async () => {
    expect((await u.client.rpc("my_session_verified")).data).toBe(false);
    await verifySession(u.userId, u.sessionId, "email_code");
    expect((await u.client.rpc("my_session_verified")).data).toBe(true);
    const fresh = await signIn(EMAIL);
    expect((await fresh.client.rpc("my_session_verified")).data).toBe(false);
  });

  it("no signed-in or anonymous user can read or write the auth tables", async () => {
    const tables = ["login_codes", "verified_sessions", "trusted_devices", "auth_events", "dev_mail_outbox", "email_log"];
    const admin = await signIn("admin.a@mamacare.test", { mfa: true });
    for (const client of [anonClient(), u.client, admin.client]) {
      for (const t of tables) {
        const read = await client.from(t).select("*").limit(1);
        expect(read.error?.code ?? "none", `${t} read`).toBe(RLS_DENIED);
      }
      const forged = await client.from("verified_sessions").insert({ session_id: u.sessionId, user_id: u.userId, method: "email_code" });
      expect(forged.error?.code).toBe(RLS_DENIED);
    }
    for (const fn of ["auth_user_id_by_email", "recent_sessions_for"]) {
      const r = await admin.client.rpc(fn, fn === "auth_user_id_by_email" ? { p_email: EMAIL } : { p_user: u.userId });
      expect(r.error, fn).not.toBeNull();
    }
  });

  it("sign-in events are append-only, even for the secret key", async () => {
    const { data } = await service.from("auth_events").insert({ event: "password_ok", email: EMAIL }).select("id").single();
    expect((await service.from("auth_events").update({ event: "code_ok" }).eq("id", data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await service.from("auth_events").delete().eq("id", data!.id)).error?.code).toBe(RLS_DENIED);
  });
});
