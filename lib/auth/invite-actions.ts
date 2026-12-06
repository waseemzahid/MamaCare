"use server";

import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/actions";
import { sessionIdOf, verifySession } from "@/lib/auth/login-code";

const OTP_TYPES: EmailOtpType[] = ["invite", "magiclink", "email", "recovery"];

/** Consumes the one-time invite token (POST only, so link previews cannot use it up). */
export async function acceptInvite(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "");
  const type = String(formData.get("type") ?? "") as EmailOtpType;
  if (!tokenHash || !OTP_TYPES.includes(type)) redirect("/login?error=invite_invalid");

  const supabase = await createClient();
  await supabase.auth.signOut(); // never mix with whoever was signed in on this device
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.user || !data.session) redirect("/login?error=invite_invalid");
  // The one-time link was emailed to this address, so it counts as the email code.
  const sessionId = sessionIdOf(data.session.access_token);
  if (sessionId) await verifySession(data.user.id, sessionId, "email_code");
  redirect("/auth/set-password");
}

export async function setPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return { fieldErrors: { password: "Use at least 10 characters with letters and numbers." } };
  }
  if (password !== confirm) return { fieldErrors: { confirm: "The two passwords do not match." } };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: error.message.includes("different") ? "Choose a password you have not used before." : "Could not save the password. Try again." };
  }
  await supabase.rpc("mark_staff_activated");

  const { data: admin } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", claims.claims.sub)
    .maybeSingle();
  redirect(admin ? "/admin/mfa" : "/dashboard");
}
