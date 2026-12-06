/**
 * Creates the REAL admin accounts from environment variables (no addresses or
 * passwords in the code). Nobody gets a password from this script: each person
 * receives a one-time link and sets their own password.
 *
 *   SUPER_ADMIN_EMAIL=...            the founder (platform_admins row)
 *   ADMIN_EMAILS=a@x.pk,b@y.pk       Clinic Admins of ADMIN_CLINIC_ID
 *   ADMIN_CLINIC_ID=<uuid>           an existing clinic (create it in /admin first)
 *   NEXT_PUBLIC_SITE_URL=https://...  where the links point
 *
 *   npm run seed:admins
 *
 * Links are written to .admin-links.local.json (gitignored), never printed.
 * Send each link privately; it works once and expires in 24 hours.
 * Safe to run again: existing accounts are kept and get a fresh link.
 */
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { env } from "./lib/env";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OUT = ".admin-links.local.json";

const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
const origin = env("NEXT_PUBLIC_SITE_URL").replace(/\/$/, "");

/** One-time link to set a password (new account: invite; existing: magic link). */
async function linkFor(email: string, name: string): Promise<{ userId: string; link: string }> {
  const { data: existing } = await db.rpc("auth_user_id_by_email", { p_email: email });
  const { data, error } = typeof existing === "string"
    ? await db.auth.admin.generateLink({ type: "magiclink", email })
    : await db.auth.admin.generateLink({ type: "invite", email, options: { data: { name } } });
  if (error || !data.properties || !data.user) throw new Error(`Could not create a link for ${email}: ${error?.message ?? "unknown"}`);
  const q = new URLSearchParams({ token_hash: data.properties.hashed_token, type: data.properties.verification_type });
  return { userId: data.user.id, link: `${origin}/auth/confirm?${q}` };
}

async function main() {
  const superEmail = (process.env.SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const adminEmails = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const clinicId = (process.env.ADMIN_CLINIC_ID ?? "").trim();
  if (!superEmail && !adminEmails.length) throw new Error("Set SUPER_ADMIN_EMAIL and/or ADMIN_EMAILS (see the header of this file).");
  for (const e of [superEmail, ...adminEmails].filter(Boolean)) if (!EMAIL.test(e)) throw new Error(`Not an email address: ${e}`);
  if (adminEmails.includes(superEmail)) throw new Error("The super admin cannot also be a Clinic Admin (one account, one role).");

  const links: { email: string; role: string; link: string }[] = [];

  if (superEmail) {
    const { userId, link } = await linkFor(superEmail, "Founder");
    const { data: staffRow } = await db.from("staff").select("id").eq("user_id", userId).maybeSingle();
    if (staffRow) throw new Error(`${superEmail} is clinic staff; the super admin needs its own account.`);
    const { error } = await db.from("platform_admins").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
    if (error) throw new Error(`platform_admins: ${error.message}`);
    links.push({ email: superEmail, role: "super_admin", link });
    console.log("  ✓ super admin account ready");
  }

  if (adminEmails.length) {
    if (!UUID.test(clinicId)) throw new Error("Set ADMIN_CLINIC_ID to the clinic these admins belong to.");
    const { data: clinic } = await db.from("clinics").select("id, name").eq("id", clinicId).maybeSingle();
    if (!clinic) throw new Error("ADMIN_CLINIC_ID does not match a clinic.");
    for (const email of adminEmails) {
      const name = email.split("@")[0];
      const { userId, link } = await linkFor(email, name);
      const { data: admin } = await db.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
      if (admin) throw new Error(`${email} is the super admin; use a different email.`);
      const { data: staffRow } = await db.from("staff").select("clinic_id, role").eq("user_id", userId).maybeSingle();
      if (staffRow && staffRow.clinic_id !== clinicId) throw new Error(`${email} already belongs to another clinic.`);
      if (!staffRow) {
        const { error } = await db.from("staff").insert({ user_id: userId, clinic_id: clinicId, name, role: "clinic_admin" });
        if (error) throw new Error(`staff for ${email}: ${error.message}`);
      }
      links.push({ email, role: `clinic_admin of ${clinic.name}`, link });
      console.log(`  ✓ Clinic Admin ${links.length - (superEmail ? 1 : 0)} ready`);
    }
  }

  writeFileSync(OUT, JSON.stringify({ created_at: new Date().toISOString(), note: "One-time links, valid 24 hours. Send privately, then delete this file.", links }, null, 2));
  await db.from("platform_audit_log").insert({ admin_user_id: null, action: "seed_admins", target: `${links.length} accounts` });
  console.log(`Links saved to ${OUT} (not printed). Send each one privately, then delete the file.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
