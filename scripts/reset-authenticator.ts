/**
 * Removes a person's authenticator app (lost or new phone). Their next sign-in
 * shows a fresh QR code to set it up again. Also signs out their verified
 * sessions and forgets remembered devices. Runs on the founder's computer only.
 *
 *   npm run reset:authenticator -- person@example.com
 *
 * Only do this after confirming the request with the person (phone call, or the
 * Clinic Admin in person): whoever signs in next with the password sets it up.
 */
import { createClient } from "@supabase/supabase-js";
import { env } from "./lib/env";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Usage: npm run reset:authenticator -- <email>");
  const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
  const { data: userId } = await db.rpc("auth_user_id_by_email", { p_email: email });
  if (typeof userId !== "string") throw new Error("No account with that email.");
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(error.message);
  for (const f of data.factors) {
    const { error: e } = await db.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    if (e) throw new Error(e.message);
  }
  await db.from("verified_sessions").delete().eq("user_id", userId);
  await db.from("trusted_devices").delete().eq("user_id", userId);
  if (!email.endsWith(".test")) {
    await db.from("platform_audit_log").insert({ admin_user_id: null, action: "authenticator_reset", target: userId });
  }
  console.log(`Removed ${data.factors.length} authenticator(s). The next sign-in will show a new QR code.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
