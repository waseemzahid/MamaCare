/**
 * Seeds FAKE data only: 1 super admin, Clinic A and Clinic B, each with a Clinic
 * Admin, a doctor and a receptionist (Clinic A also a nurse and a dispenser), plus fake patients. Safe to re-run (idempotent).
 *
 * TOTP factors are (re-)enrolled for the super admin and Clinic Admins; their
 * secrets are written to .seed-secrets.local.json (gitignored) so the isolation
 * tests can complete 2-step login. Run: npm run seed
 */
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { assertFakeDataTarget, env } from "./lib/env";
import {
  SEED_CLINICS, SEED_CONSENTS, SEED_FAMILIES, SEED_MEDICAL_HISTORY, SEED_PERSONS, SEED_PREGNANCIES,
  SEED_RELATIONSHIPS, SEED_SECRETS_FILE, SEED_THALASSEMIA, SEED_USERS,
} from "./lib/fixtures";
import { totp } from "./lib/totp";

const url = env("NEXT_PUBLIC_SUPABASE_URL");
const publishableKey = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const secretKey = env("SUPABASE_SECRET_KEY");
const password = env("SEED_USER_PASSWORD");
assertFakeDataTarget(url);

const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Ok<R> = NonNullable<Extract<R, { error: null }> extends { data: infer D } ? D : never>;

function must<R extends { data: unknown; error: { message: string } | null }>(result: R, what: string): Ok<R> {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  if (result.data == null) throw new Error(`${what}: no data returned`);
  return result.data as Ok<R>;
}

/** For writes that return no rows: only fail on error. */
function check(result: { error: { message: string } | null }, what: string): void {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
}

async function findUserId(email: string): Promise<string | null> {
  for (let page = 1; page < 50; page++) {
    const { users } = must(await admin.auth.admin.listUsers({ page, perPage: 200 }), "listUsers");
    const hit = users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (users.length < 200) return null;
  }
  return null;
}

async function upsertUser(email: string, name: string): Promise<string> {
  const existing = await findUserId(email);
  if (existing) {
    check(await admin.auth.admin.updateUserById(existing, { password, email_confirm: true }), `update ${email}`);
    return existing;
  }
  const created = must(
    await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } }),
    `create ${email}`,
  );
  return created.user.id;
}

async function enrollTotp(userId: string, email: string): Promise<string> {
  const { factors } = must(await admin.auth.admin.mfa.listFactors({ userId }), "listFactors");
  for (const f of factors) {
    check(await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId }), "deleteFactor");
  }
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  check(await client.auth.signInWithPassword({ email, password }), `sign in ${email}`);
  const enrolled = must(
    await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Seed authenticator" }),
    `enroll ${email}`,
  );
  check(
    await client.auth.mfa.challengeAndVerify({ factorId: enrolled.id, code: totp(enrolled.totp.secret) }),
    `verify ${email}`,
  );
  await client.auth.signOut();
  return enrolled.totp.secret;
}

async function main() {
  console.log(`Seeding FAKE data into ${new URL(url).host}`);

  check(
    await admin.from("clinics").upsert(SEED_CLINICS.map((c) => ({ ...c, status: "active" }))),
    "upsert clinics",
  );
  check(
    await admin
      .from("subscriptions")
      .upsert(
        SEED_CLINICS.map((c) => ({ clinic_id: c.id, plan: "pro", status: "pilot" })),
        { onConflict: "clinic_id" },
      ),
    "upsert subscriptions",
  );

  const secrets: Record<string, string> = {};
  for (const u of SEED_USERS) {
    const userId = await upsertUser(u.email, u.name);
    if (u.kind === "super_admin") {
      check(await admin.from("platform_admins").upsert({ user_id: userId }), "upsert platform_admins");
    } else {
      check(
        await admin
          .from("staff")
          .upsert(
            { user_id: userId, clinic_id: u.clinicId, name: u.name, role: u.role, email: u.email, activated_at: new Date().toISOString() },
            { onConflict: "user_id" },
          ),
        `upsert staff ${u.email}`,
      );
    }
    if (u.mfa) secrets[u.email] = await enrollTotp(userId, u.email);
    console.log(`  ✓ ${u.email}${u.role ? ` (${u.role})` : " (super admin)"}${u.mfa ? " + 2-step login" : ""}`);
  }

  // Fake patients. The secret key bypasses RLS, so clinic_id is always set explicitly.
  check(await admin.from("families").upsert(SEED_FAMILIES), "upsert families");
  check(await admin.from("persons").upsert(SEED_PERSONS), "upsert persons");
  console.log(`  ✓ ${SEED_FAMILIES.length} fake families, ${SEED_PERSONS.length} fake patients`);

  // Week 3-4: family links, medical history, consent, pregnancies (all FAKE).
  for (const [id, status] of Object.entries(SEED_THALASSEMIA)) {
    check(await admin.from("persons").update({ thalassemia_status: status }).eq("id", id), "thalassemia");
  }
  check(await admin.from("relationships").upsert(SEED_RELATIONSHIPS), "upsert relationships");
  check(await admin.from("medical_history").upsert(SEED_MEDICAL_HISTORY), "upsert medical_history");
  check(await admin.from("consents").upsert(SEED_CONSENTS), "upsert consents");
  const today = new Date();
  check(
    await admin.from("pregnancies").upsert(
      SEED_PREGNANCIES.map(({ lmpDaysAgo, ...p }) => ({
        ...p,
        lmp: new Date(today.getTime() - lmpDaysAgo * 86_400_000).toISOString().slice(0, 10),
        status: "active",
        ended_on: null,
      })),
    ),
    "upsert pregnancies",
  );
  console.log(`  ✓ family links, medical history, consent and ${SEED_PREGNANCIES.length} fake pregnancies`);

  writeFileSync(SEED_SECRETS_FILE, JSON.stringify(secrets, null, 2));
  console.log(`Done. TOTP secrets for seeded accounts saved to ${SEED_SECRETS_FILE} (gitignored).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
