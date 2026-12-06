import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { maskEmail, RESEND_SECONDS, trustedDevicesAllowed } from "@/lib/auth/login-code";

/** What the code screen needs: masked email, resend countdown, and whether a code must be sent first. */
export async function codePageState(userId: string, sessionId: string | undefined, email: string | undefined) {
  const { data } = await createAdminClient()
    .from("login_codes").select("created_at, expires_at, used_at, replaced_at, attempts")
    .eq("user_id", userId).eq("session_id", sessionId ?? "00000000-0000-0000-0000-000000000000").eq("purpose", "login")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const live = data && !data.used_at && !data.replaced_at && Date.parse(data.expires_at) > Date.now() && data.attempts < 5;
  const age = data ? (Date.now() - Date.parse(data.created_at)) / 1000 : Infinity;
  return {
    maskedEmail: maskEmail(email ?? ""),
    autoSend: !live,
    waitSeconds: live && age < RESEND_SECONDS ? Math.ceil(RESEND_SECONDS - age) : 0,
    allowRemember: trustedDevicesAllowed(),
  };
}
