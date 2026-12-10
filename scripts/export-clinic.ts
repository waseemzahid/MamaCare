/**
 * Super Admin: export ONE clinic's records, encrypted, on the clinic's request
 * (data portability, a lost device, or offboarding). Runs on the founder's
 * computer only; never from the web app. The Super Admin does not browse
 * patient data in the app.
 *
 *   npm run export:clinic -- <clinic_id> --key backup-public.asc
 *
 * - Reads with the secret key, every query filtered by the clinic_id.
 * - Writes exports/<clinic>-<time>.json.gpg, encrypted to the backup public key
 *   (the same key as the daily backup). Plain JSON is never written to disk.
 * - Records "clinic_export" in the platform audit log.
 * Needs gpg on the PATH (Git for Windows includes it).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "./lib/env";

const TABLES = [
  "staff", "families", "persons", "relationships", "medical_history", "consents", "pregnancies", "visits", "reports",
  "appointments", "vaccine_schedule_templates", "deliveries", "vaccinations", "growth_records", "reminders",
  "packages", "invoices", "savings_plans", "payments", "referral_commissions", "products", "stock_batches", "sales", "sale_items", "expenses", "blood_donors",
  "delivery_updates", "postnatal_visits", "mood_screenings",
  "ultrasound_reports", "ultrasound_addenda", "report_extractions", "messages", "message_media", "ai_alerts", "kb_entries", "voice_clips",
  "clinic_ai_settings", "conversation_controls", "audit_log",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function gpg(args: string[], input?: Buffer | string) {
  const r = spawnSync("gpg", args, { input, maxBuffer: 1 << 30 });
  if (r.error) throw new Error("gpg was not found. Install Git for Windows or GnuPG.");
  if (r.status !== 0) throw new Error(`gpg failed: ${r.stderr.toString().trim().split("\n").pop()}`);
  return r.stdout;
}

async function main() {
  const clinicId = process.argv[2];
  const keyFile = arg("--key") ?? process.env.BACKUP_GPG_PUBLIC_KEY_FILE;
  if (!clinicId || !UUID.test(clinicId)) throw new Error("Usage: npm run export:clinic -- <clinic_id> --key <public-key.asc>");
  if (!keyFile) throw new Error("Give the backup public key with --key (exports are always encrypted).");

  const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
  const { data: clinic, error } = await db.from("clinics").select("*").eq("id", clinicId).maybeSingle();
  if (error || !clinic) throw new Error("No clinic with that id.");
  const { data: subscription } = await db.from("subscriptions").select("*").eq("clinic_id", clinicId).maybeSingle();

  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), clinic, subscription };
  for (const table of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await db.from(table).select("*").eq("clinic_id", clinicId).order("created_at").range(from, from + 999);
      if (e) throw new Error(`${table}: ${e.message}`);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    out[table] = rows;
    console.log(`  ${table}: ${rows.length}`);
  }

  // Import the public key into a throwaway keyring, encrypt from memory.
  // Relative path: Git for Windows' gpg mishandles absolute Windows paths for --homedir.
  const home = mkdtempSync(".gpg-tmp-");
  try {
    const base = ["--homedir", home, "--batch", "--yes"];
    gpg([...base, "--import"], readFileSync(keyFile));
    const fpr = gpg([...base, "--with-colons", "--list-keys"]).toString().split("\n").find((l) => l.startsWith("fpr:"))?.split(":")[9];
    if (!fpr) throw new Error("The key file holds no public key.");
    mkdirSync("exports", { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = join("exports", `clinic-${clinicId.slice(0, 8)}-${stamp}.json.gpg`);
    gpg([...base, "--trust-model", "always", "--encrypt", "--recipient", fpr, "--output", file], JSON.stringify(out));
    await db.from("platform_audit_log").insert({ admin_user_id: null, action: "clinic_export", target: clinicId });
    console.log(`Encrypted export written to ${file}. Hand it over only to the Clinic Admin of this clinic.`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
