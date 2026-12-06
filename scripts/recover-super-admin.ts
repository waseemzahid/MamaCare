/**
 * Super Admin recovery when the login-code email cannot arrive (Resend down,
 * mailbox lost). Runs on the founder's computer with the secret key; it cannot
 * be triggered from the web.
 *
 *   1. Sign in at /admin/login with the password. The code page opens.
 *   2. Within 15 minutes run:  npm run recover:admin -- <super-admin-email>
 *   3. Reload the code page: that one sign-in is now accepted.
 *
 * Only the newest session of a platform admin started in the last 15 minutes is
 * accepted. The recovery is written to the sign-in log (auth_events).
 * Forgotten password: reset it in the Supabase dashboard (Authentication > Users).
 */
import { createClient } from "@supabase/supabase-js";
import { env } from "./lib/env";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Usage: npm run recover:admin -- <super-admin-email>");
  const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });

  const { data: userId } = await db.rpc("auth_user_id_by_email", { p_email: email });
  if (typeof userId !== "string") throw new Error("No account with that email.");
  const { data: admin } = await db.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!admin) throw new Error("That account is not the super admin. Clinic staff use 'Forgot password' or ask their Clinic Admin.");

  const { data: sessions, error } = await db.rpc("recent_sessions_for", { p_user: userId });
  if (error) throw new Error(error.message);
  const latest = (sessions as { session_id: string; created_at: string }[] | null)?.[0];
  if (!latest) throw new Error("No sign-in in the last 15 minutes. Sign in with the password first, then run this again.");

  const { error: vErr } = await db.from("verified_sessions")
    .upsert({ session_id: latest.session_id, user_id: userId, method: "recovery" }, { onConflict: "session_id", ignoreDuplicates: true });
  if (vErr) throw new Error(vErr.message);
  await db.from("auth_events").insert({ event: "recovery_code_issued", user_id: userId, email, user_agent: "recover-super-admin CLI" });
  console.log(`Accepted the sign-in started at ${new Date(latest.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}. Reload the code page.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
