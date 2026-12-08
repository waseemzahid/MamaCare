"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClaims, isPlatformAdmin } from "@/lib/auth/dal";
import { isStaffRole, loginCodeRequired } from "@/lib/auth/roles";
import {
  checkCode, deviceCookieName, sessionIdOf, deviceIsTrusted, issueCode, logAuthEvent, rememberDevice, trustedDevicesAllowed, verifySession,
  type Meta,
} from "@/lib/auth/login-code";
import { passwordChangedEmail, trySendEmail } from "@/lib/email";

export type LoginState = { error?: string } | undefined;
export type CodeState = { error?: string; sent?: boolean; retryAfter?: number } | undefined;
export type ResetState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

async function meta(): Promise<Meta> {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip"), userAgent: h.get("user-agent") };
}

export async function staffLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return login(formData, "staff");
}

export async function adminLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return login(formData, "admin");
}

async function login(formData: FormData, portal: "staff" | "admin"): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  const m = await meta();

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.session) {
    await logAuthEvent("password_failed", { email }, m);
    return { error: "Incorrect email or password." };
  }
  const userId = data.user.id;

  const { data: adminRow } = await supabase.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  const isAdmin = Boolean(adminRow);
  if (portal === "staff" && isAdmin) {
    await supabase.auth.signOut();
    return { error: "This account signs in at the admin login." };
  }
  if (portal === "admin" && !isAdmin) {
    await supabase.auth.signOut();
    return { error: "Incorrect email or password." };
  }
  await logAuthEvent("password_ok", { userId, email }, m);

  // Does this account need the emailed code? (Super admin: always.)
  let needsCode = isAdmin;
  if (!isAdmin) {
    const { data: staff } = await supabase.from("staff").select("role").eq("user_id", userId).maybeSingle();
    needsCode = !staff || !isStaffRole(staff.role) || loginCodeRequired(staff.role);
  }
  const home = portal === "admin" ? "/admin" : "/dashboard";
  const codePage = portal === "admin" ? "/admin/mfa" : "/mfa";
  if (!needsCode) redirect(home);

  const sessionId = sessionIdOf(data.session.access_token);
  if (!sessionId) return { error: "Could not start the sign-in. Please try again." };

  // A remembered device skips the code.
  const jar = await cookies();
  if (await deviceIsTrusted(userId, jar.get(deviceCookieName(userId))?.value)) {
    await verifySession(userId, sessionId, "trusted_device");
    await logAuthEvent("device_used", { userId, email }, m);
    redirect(home);
  }

  // Step 2 page: authenticator app first; the emailed code is sent only on request.
  redirect(codePage);
}

async function rememberIfAsked(userId: string, remember: boolean, m: Meta) {
  if (!remember || !trustedDevicesAllowed()) return;
  const { token, maxAge } = await rememberDevice(userId, m);
  (await cookies()).set(deviceCookieName(userId), token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge,
  });
}

/**
 * Step 2 with the authenticator app. The browser verified the TOTP code with
 * Supabase, which upgraded this session's token to aal2; the server checks
 * that verified claim before marking the session as verified.
 */
export async function confirmAuthenticator(remember: boolean): Promise<{ error?: string; to?: string }> {
  const claims = await getClaims();
  if (!claims?.session_id) return { to: "/login" };
  if (claims.aal !== "aal2") return { error: "That code did not work. Please try again." };
  const m = await meta();
  await verifySession(claims.sub, claims.session_id, "authenticator");
  await logAuthEvent("authenticator_ok", { userId: claims.sub, email: claims.email }, m);
  await rememberIfAsked(claims.sub, remember, m);
  return { to: (await isPlatformAdmin(claims.sub)) ? "/admin" : "/dashboard" };
}

/** Step 2 (fallback): the 6-digit code from the email. */
export async function verifyLoginCode(_prev: CodeState, formData: FormData): Promise<CodeState> {
  const claims = await getClaims();
  if (!claims?.session_id) redirect("/login");
  const m = await meta();
  const result = await checkCode({
    userId: claims.sub, email: claims.email ?? null, code: String(formData.get("code") ?? ""), purpose: "login", sessionId: claims.session_id, meta: m,
  });
  if (!result.ok) return { error: result.error };
  await verifySession(claims.sub, claims.session_id, "email_code");
  await logAuthEvent("code_ok", { userId: claims.sub, email: claims.email }, m);

  await rememberIfAsked(claims.sub, formData.get("remember") === "on", m);
  redirect((await isPlatformAdmin(claims.sub)) ? "/admin" : "/dashboard");
}

/** "Send a new code" (rate-limited). */
export async function resendLoginCode(): Promise<CodeState> {
  const claims = await getClaims();
  if (!claims?.session_id || !claims.email) redirect("/login");
  try {
    const r = await issueCode({ userId: claims.sub, email: claims.email, purpose: "login", sessionId: claims.session_id, meta: await meta() });
    return r.ok ? { sent: true } : { error: r.error, retryAfter: r.retryAfter };
  } catch {
    return { error: "We could not send the email. Please try again in a minute." };
  }
}

// ---------------------------------------------------------------------------
// Password reset with an emailed code (no links that sign anyone in)
// ---------------------------------------------------------------------------
async function userIdByEmail(email: string): Promise<string | null> {
  const { data } = await createAdminClient().rpc("auth_user_id_by_email", { p_email: email });
  return typeof data === "string" ? data : null;
}

export async function requestPasswordReset(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { fieldErrors: { email: "Enter your email address." } };
  const userId = await userIdByEmail(email);
  // Same answer whether or not the account exists.
  if (userId) {
    try {
      const r = await issueCode({ userId, email, purpose: "password_reset", sessionId: null, meta: await meta() });
      if (!r.ok && r.retryAfter) return { error: r.error };
    } catch {
      return { error: "We could not send the email. Please try again in a minute." };
    }
  }
  redirect(`/reset-password?email=${encodeURIComponent(email)}`);
}

export async function resetPassword(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const code = String(formData.get("code") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return { fieldErrors: { password: "Use at least 10 characters with letters and numbers." } };
  }
  if (password !== confirm) return { fieldErrors: { confirm: "The two passwords do not match." } };
  const m = await meta();
  const userId = await userIdByEmail(email);
  if (!userId) return { error: "That code is not right or has expired. Ask for a new code." };
  const r = await checkCode({ userId, email, code, purpose: "password_reset", sessionId: null, meta: m });
  if (!r.ok) return { error: r.error };

  const db = createAdminClient();
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  if (error) return { error: "Could not save the password. Choose a different one and try again." };
  // Every device must pass a new code; remembered devices are forgotten.
  await db.from("verified_sessions").delete().eq("user_id", userId);
  await db.from("trusted_devices").delete().eq("user_id", userId);
  await logAuthEvent("reset_done", { userId, email }, m);
  await trySendEmail(passwordChangedEmail(email));
  redirect("/login?reset=1");
}

export async function signOut(formData: FormData) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(formData.get("portal") === "admin" ? "/admin/login" : "/login");
}
