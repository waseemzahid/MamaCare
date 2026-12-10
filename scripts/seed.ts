/**
 * Seeds FAKE data only: 1 super admin, Clinic A and Clinic B, each with a Clinic
 * Admin, a doctor and a receptionist (Clinic A also a nurse and a dispenser), plus fake patients. Safe to re-run (idempotent).
 *
 * Sign-in uses an emailed code; mail to the reserved *.test addresses is stored
 * in dev_mail_outbox instead of being sent. Run: npm run seed
 */
import { createClient } from "@supabase/supabase-js";
import { assertFakeDataTarget, env } from "./lib/env";
import { STARTER_KB } from "../lib/ai/starter-kb";
import { writeOggOpus } from "../lib/audio/webm-to-ogg";
import { passwordFor } from "./lib/passwords";
import {
  SEED_CLINICS, SEED_CONSENTS, SEED_FAMILIES, SEED_MEDICAL_HISTORY, SEED_PERSONS, SEED_PREGNANCIES,
  SEED_RELATIONSHIPS, SEED_THALASSEMIA, SEED_USERS,
  APPOINTMENT_A3_ID, APPOINTMENT_A_ID, APPOINTMENT_B_ID, BABY_AGE_DAYS, BABY_A_ID, CLINIC_A_ID, CLINIC_B_ID,
  COMMISSION_A_ID, INVOICE_A3_ID, INVOICE_A_ID, INVOICE_B_ID, PACKAGE_A_IDS, PACKAGE_B_ID, PRODUCT_A_IDS, PRODUCT_B_ID, SAVINGS_A_ID,
  MESSAGE_A_ID, MESSAGE_A_DANGER_ID, MESSAGE_B_ID, ALERT_A_ID, ALERT_B_ID, KB_A_IDS, KB_A_DRAFT_ID, KB_B_ID,
  VOICE_MSG_A_ID, VOICE_MSG_B_ID, MEDIA_A_ID, MEDIA_B_ID, CLIP_A_ID, CLIP_B_ID, REPORT_A_ID, REPORT_B_ID, EXTRACTION_A_ID, EXTRACTION_B_ID,
  ULTRASOUND_A_ID, ULTRASOUND_A_DRAFT_ID, ULTRASOUND_B_ID, ADDENDUM_A_ID, ADDENDUM_B_ID,
  DELIVERY_A_ID, PERSON_A3_ID, PERSON_A4_ID, PERSON_A_HUSBAND_ID, PERSON_A_ID, PERSON_B_ID, PREGNANCY_A4_ID, PREGNANCY_A_ID, PREGNANCY_B_ID, VISIT_A_IDS,
  FAMILY_B_ID, PERSON_B2_ID, PREGNANCY_B2_ID, POSTNATAL_A_ID, POSTNATAL_B_ID, MOOD_A_ID, MOOD_B_ID, DELIVERY_UPDATE_A_ID, DELIVERY_UPDATE_B_ID,
} from "./lib/fixtures";

const url = env("NEXT_PUBLIC_SUPABASE_URL");
const secretKey = env("SUPABASE_SECRET_KEY");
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
  const password = passwordFor(email);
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
    // Fresh sign-in state for the FAKE account (codes, remembered devices), so tests start clean.
    check(await admin.from("login_codes").delete().eq("user_id", userId), "clear login codes");
    check(await admin.from("trusted_devices").delete().eq("user_id", userId), "clear trusted devices");
    console.log(`  ✓ ${u.email}${u.role ? ` (${u.role})` : " (super admin)"}`);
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
  // Calendar dates are Pakistan dates (UTC is still "yesterday" before 5 AM PKT).
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date())}T00:00:00Z`);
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

  // Weeks 5-8 (all FAKE): visits, appointments, a delivered baby with EPI schedule and growth.
  // Test clinics only (explicit clinic_id filter): start each seed with no reminders, so dates never go stale.
  check(await admin.from("reminders").delete().in("clinic_id", [CLINIC_A_ID, CLINIC_B_ID]), "clear test reminders");
  const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const lmpA = -(SEED_PREGNANCIES[0].lmpDaysAgo);
  const rx = [
    { medicine: "Tab. Folic acid 5 mg", dose: "1 tab", frequency: "Once daily (OD)", duration: "30 days", instructions: "" },
    { medicine: "Tab. Iron + folic acid", dose: "1 tab", frequency: "Once daily (OD)", duration: "30 days", instructions: "After meal" },
  ];
  check(await admin.from("visits").upsert([
    { id: VISIT_A_IDS[0], clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, pregnancy_id: PREGNANCY_A_ID, visit_date: day(lmpA + 12 * 7), bp_systolic: 110, bp_diastolic: 70, weight_kg: 58, hb: 11.2, fetal_heart_rate: null, complaints: "Fake: nausea", prescription: [] },
    { id: VISIT_A_IDS[1], clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, pregnancy_id: PREGNANCY_A_ID, visit_date: day(lmpA + 20 * 7), bp_systolic: 118, bp_diastolic: 76, weight_kg: 61.5, hb: 10.6, fetal_heart_rate: 146, prescription: [] },
    { id: VISIT_A_IDS[2], clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, pregnancy_id: PREGNANCY_A_ID, visit_date: day(-2), bp_systolic: 142, bp_diastolic: 92, weight_kg: 64, hb: 9.8, fetal_heart_rate: 142, prescription: rx, advice: "Fake: rest, low salt, come back if headache or swelling" },
  ]), "upsert visits");
  check(await admin.from("appointments").upsert([
    { id: APPOINTMENT_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, scheduled_on: day(1), scheduled_time: "10:30", purpose: "anc_visit", status: "scheduled" },
    { id: APPOINTMENT_A3_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, scheduled_on: day(0), purpose: "checkup", status: "scheduled" },
    { id: APPOINTMENT_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, scheduled_on: day(1), purpose: "anc_visit", status: "scheduled" },
  ]), "upsert appointments");

  const birth = day(-BABY_AGE_DAYS);
  check(await admin.from("persons").upsert([
    { id: PERSON_A4_ID, clinic_id: CLINIC_A_ID, family_id: "fa000000-0000-4000-8000-0000000000a2", full_name: "Test Mother A4", sex: "female", date_of_birth: "1999-05-05", phone: "+923000000004" },
    { id: BABY_A_ID, clinic_id: CLINIC_A_ID, family_id: "fa000000-0000-4000-8000-0000000000a2", full_name: "Test Baby A", sex: "male", date_of_birth: birth },
  ]), "upsert mother A4 + baby");
  check(await admin.from("pregnancies").upsert({
    id: PREGNANCY_A4_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A4_ID, lmp: day(-BABY_AGE_DAYS - 275), status: "delivered", ended_on: birth,
  }), "upsert delivered pregnancy");
  check(await admin.from("relationships").upsert({
    id: "7a000000-0000-4000-8000-0000000000a5", clinic_id: CLINIC_A_ID, family_id: "fa000000-0000-4000-8000-0000000000a2",
    person_id: PERSON_A4_ID, relative_id: BABY_A_ID, relation: "son",
  }), "upsert baby link");
  check(await admin.from("deliveries").upsert({
    id: DELIVERY_A_ID, clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, baby_id: BABY_A_ID,
    delivered_on: birth, mode: "normal", birth_weight_g: 3100,
  }), "upsert delivery");
  // Rebuild the baby's schedule from today's birth date (re-seeding moves the dates).
  check(await admin.from("vaccinations").delete().eq("person_id", BABY_A_ID), "reset baby vaccines");
  const { data: templates } = await admin.from("vaccine_schedule_templates").select("id, vaccine_name, dose_label, offset_days, is_optional")
    .eq("clinic_id", CLINIC_A_ID).eq("is_active", true).eq("is_optional", false);
  check(await admin.from("vaccinations").insert((templates ?? []).map((t) => ({
    clinic_id: CLINIC_A_ID, person_id: BABY_A_ID, template_id: t.id, vaccine_name: t.vaccine_name, dose_label: t.dose_label,
    due_on: day(-BABY_AGE_DAYS + t.offset_days), given_on: t.offset_days === 0 ? birth : null,
  }))), "schedule baby vaccines");
  check(await admin.from("growth_records").delete().eq("person_id", BABY_A_ID), "reset growth");
  check(await admin.from("growth_records").insert([
    { clinic_id: CLINIC_A_ID, person_id: BABY_A_ID, measured_on: birth, weight_kg: 3.1, height_cm: 49, head_cm: 34, notes: "Birth weight" },
    { clinic_id: CLINIC_A_ID, person_id: BABY_A_ID, measured_on: day(-BABY_AGE_DAYS + 42), weight_kg: 4.6, height_cm: 55, head_cm: 37.5 },
  ]), "growth records");
  console.log("  ✓ visits, appointments, a delivered baby with EPI schedule and growth records");

  // Weeks 9-10 (all FAKE). Test clinics only, explicit clinic_id filter: start clean each seed.
  const testClinics = [CLINIC_A_ID, CLINIC_B_ID];
  for (const t of ["sale_items", "sales", "stock_batches", "products", "payments", "invoices", "savings_plans", "referral_commissions", "packages", "expenses"]) {
    check(await admin.from(t).delete().in("clinic_id", testClinics), `clear test ${t}`);
  }
  check(await admin.from("packages").insert([
    { id: PACKAGE_A_IDS[0], clinic_id: CLINIC_A_ID, name: "Consultation", kind: "service", price: 1500 },
    { id: PACKAGE_A_IDS[1], clinic_id: CLINIC_A_ID, name: "Ultrasound", kind: "service", price: 2500 },
    { id: PACKAGE_A_IDS[2], clinic_id: CLINIC_A_ID, name: "Normal delivery package", kind: "package", price: 60000, description: "Fake: room, nursing and doctor fee" },
    { id: PACKAGE_A_IDS[3], clinic_id: CLINIC_A_ID, name: "C-section package", kind: "package", price: 120000 },
    { id: PACKAGE_B_ID, clinic_id: CLINIC_B_ID, name: "Consultation", kind: "service", price: 1000 },
  ]), "price lists");
  check(await admin.from("invoices").insert([
    {
      id: INVOICE_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, issued_on: day(-30), discount: 2500, notes: "Fake: delivery package booked",
      items: [{ name: "Normal delivery package", qty: 1, unit_price: 60000, package_id: PACKAGE_A_IDS[2] }, { name: "Ultrasound", qty: 1, unit_price: 2500, package_id: PACKAGE_A_IDS[1] }],
      instalments: [{ due_on: day(-30), amount: 20000 }, { due_on: day(1), amount: 20000 }, { due_on: day(31), amount: 20000 }],
    },
    { id: INVOICE_A3_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, issued_on: day(0), discount: 0, notes: null, instalments: [], items: [{ name: "Consultation", qty: 1, unit_price: 1500, package_id: PACKAGE_A_IDS[0] }] },
    { id: INVOICE_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, issued_on: day(0), discount: 0, notes: null, instalments: [], items: [{ name: "Consultation", qty: 1, unit_price: 1000 }] },
  ]), "invoices");
  check(await admin.from("savings_plans").insert({
    id: SAVINGS_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, pregnancy_id: "9a000000-0000-4000-8000-0000000000a2",
    target_amount: 60000, monthly_amount: 10000, start_on: day(-62),
  }), "savings plan");
  check(await admin.from("payments").insert([
    { clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, invoice_id: INVOICE_A_ID, amount: 20000, method: "cash", paid_on: day(-30), notes: "Fake advance" },
    { clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, invoice_id: INVOICE_A3_ID, amount: 1500, method: "jazzcash", reference: "FAKE-123", paid_on: day(0) },
    { clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, savings_plan_id: SAVINGS_A_ID, amount: 10000, method: "cash", paid_on: day(-62) },
    { clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, savings_plan_id: SAVINGS_A_ID, amount: 10000, method: "easypaisa", paid_on: day(-31) },
  ]), "payments");
  check(await admin.from("referral_commissions").insert({
    id: COMMISSION_A_ID, clinic_id: CLINIC_A_ID, partner_name: "Fake City Lab", kind: "lab", test_name: "CBC", amount: 300, referred_on: day(-3),
  }), "commission");
  check(await admin.from("expenses").insert([
    ...[0, 30, 61, 91].flatMap((d, i) => [
      { clinic_id: CLINIC_A_ID, spent_on: day(-d), category: "salaries", amount: 8000 + i * 500, note: "Fake salaries" },
      { clinic_id: CLINIC_A_ID, spent_on: day(-d), category: "utilities", amount: 1400 - i * 100, note: "Fake electricity" },
    ]),
    { clinic_id: CLINIC_B_ID, spent_on: day(0), category: "rent", amount: 777, note: "Fake rent B" },
  ]), "expenses");

  // Week 18 (FAKE): blood donor ready list.
  check(await admin.from("blood_donors").delete().in("clinic_id", testClinics), "clear test blood donors");
  check(await admin.from("blood_donors").insert([
    { clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A_ID, person_id: PERSON_A_HUSBAND_ID, full_name: "Test Father A", phone: "+923000000002", blood_group: "unknown", relation: "Husband", status: "listed" },
    { clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A_ID, full_name: "Fake Donor Brother A", phone: "+923000000020", blood_group: "B+", relation: "Brother", status: "confirmed" },
    { clinic_id: CLINIC_B_ID, pregnancy_id: PREGNANCY_B_ID, full_name: "Fake Donor B", phone: "+923000000120", blood_group: "A+", relation: "Sister", status: "confirmed" },
  ]), "blood donors");

  // Week 19 (FAKE): a mother in clinic B who delivered 10 days ago; postnatal visits,
  // mood screenings and delivery updates in both clinics. Messages never point at
  // these seed updates, so they can be cleared and recreated.
  check(await admin.from("persons").upsert({
    id: PERSON_B2_ID, clinic_id: CLINIC_B_ID, family_id: FAMILY_B_ID, full_name: "Test Mother B2", sex: "female", date_of_birth: "2000-02-02", phone: "+923000000102",
  }), "upsert mother B2");
  check(await admin.from("pregnancies").upsert({
    id: PREGNANCY_B2_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B2_ID, lmp: day(-10 - 275), status: "delivered", ended_on: day(-10),
  }), "upsert delivered pregnancy B2");
  for (const t of ["delivery_updates", "postnatal_visits", "mood_screenings"]) {
    check(await admin.from(t).delete().in("clinic_id", testClinics), `clear test ${t}`);
  }
  check(await admin.from("postnatal_visits").insert([
    { id: POSTNATAL_A_ID, clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, visit_date: day(-BABY_AGE_DAYS + 3), contact: "day3",
      bp_systolic: 124, bp_diastolic: 82, temperature_c: 37.1, hb: 10.4, bleeding: "normal", wound: "not_applicable", breastfeeding: "exclusive",
      breast_problem: "sore_nipples", feeding_advice: true, fp_consent: true, fp_method: "lam", notes: "Fake: doing well" },
    { id: POSTNATAL_B_ID, clinic_id: CLINIC_B_ID, pregnancy_id: PREGNANCY_B2_ID, mother_id: PERSON_B2_ID, visit_date: day(-7), contact: "day3",
      bp_systolic: 118, bp_diastolic: 76, temperature_c: null, hb: null, bleeding: "normal", wound: null, breastfeeding: "mixed",
      breast_problem: null, feeding_advice: false, fp_consent: false, fp_method: null, notes: null },
  ]), "postnatal visits");
  check(await admin.from("mood_screenings").insert([
    { id: MOOD_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A4_ID, pregnancy_id: PREGNANCY_A4_ID, screened_on: day(-BABY_AGE_DAYS + 14), answers: [1, 2, 1, 2, 1, 1, 1, 1, 1, 0] },
    { id: MOOD_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B2_ID, pregnancy_id: PREGNANCY_B2_ID, screened_on: day(-3), answers: [0, 0, 1, 1, 0, 0, 0, 0, 0, 0] },
  ]), "mood screenings");
  check(await admin.from("delivery_updates").insert([
    { id: DELIVERY_UPDATE_A_ID, clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A_ID, mother_id: PERSON_A_ID, stage: "admitted" },
    { id: DELIVERY_UPDATE_B_ID, clinic_id: CLINIC_B_ID, pregnancy_id: PREGNANCY_B_ID, mother_id: PERSON_B_ID, stage: "admitted" },
  ]), "delivery updates");
  console.log("  ✓ postnatal visits, mood screenings and delivery updates (both clinics)");

  check(await admin.from("products").insert([
    { id: PRODUCT_A_IDS[0], clinic_id: CLINIC_A_ID, name: "Folic Acid", strength: "5 mg", form: "tablet", unit: "tablet", sale_price: 2.5, reorder_level: 50 },
    { id: PRODUCT_A_IDS[1], clinic_id: CLINIC_A_ID, name: "Ferrous Sulphate", strength: "200 mg", form: "tablet", unit: "tablet", sale_price: 4, reorder_level: 50 },
    { id: PRODUCT_A_IDS[2], clinic_id: CLINIC_A_ID, name: "Calcium + Vitamin D", form: "tablet", unit: "tablet", sale_price: 6, reorder_level: 20 },
    { id: PRODUCT_A_IDS[3], clinic_id: CLINIC_A_ID, name: "Paracetamol Syrup", strength: "120 mg/5 ml", form: "syrup", unit: "bottle", sale_price: 95, reorder_level: 5 },
    { id: PRODUCT_B_ID, clinic_id: CLINIC_B_ID, name: "Folic Acid", strength: "5 mg", form: "tablet", unit: "tablet", sale_price: 3, reorder_level: 20 },
  ]), "products");
  const { data: seededBatches, error: batchErr } = await admin.from("stock_batches").insert([
    { clinic_id: CLINIC_A_ID, product_id: PRODUCT_A_IDS[0], batch_no: "FA-001", expiry_on: day(400), qty_received: 500, qty_left: 500, cost_price: 1.8, supplier: "Fake Pharma" },
    { clinic_id: CLINIC_A_ID, product_id: PRODUCT_A_IDS[1], batch_no: "FS-007", expiry_on: day(300), qty_received: 200, qty_left: 200, cost_price: 3 },
    { clinic_id: CLINIC_A_ID, product_id: PRODUCT_A_IDS[2], batch_no: "CA-090", expiry_on: day(45), qty_received: 100, qty_left: 100 },
    { clinic_id: CLINIC_A_ID, product_id: PRODUCT_A_IDS[2], batch_no: "CA-050", expiry_on: day(-5), qty_received: 40, qty_left: 40 },
    { clinic_id: CLINIC_A_ID, product_id: PRODUCT_A_IDS[3], batch_no: "PS-210", expiry_on: day(500), qty_received: 24, qty_left: 24, cost_price: 70 },
    { clinic_id: CLINIC_B_ID, product_id: PRODUCT_B_ID, batch_no: "B-FA-1", expiry_on: day(400), qty_received: 100, qty_left: 100 },
  ]).select("id, batch_no");
  check({ error: batchErr }, "stock batches");
  const fs007 = (seededBatches ?? []).find((b) => b.batch_no === "FS-007");
  if (fs007) check(await admin.from("stock_batches").update({ qty_left: 30, adjust_reason: "Fake: seed low stock" }).eq("id", fs007.id).eq("clinic_id", CLINIC_A_ID), "low stock");
  console.log("  ✓ price list, invoices with instalments, a savings plan, medicines with batches (low, near-expiry, expired)");

  // Ultrasound (FAKE). Finalized reports and addenda are locked / append-only,
  // so they are created once and kept (ignoreDuplicates), never rewritten.
  const finalizedAt = new Date(Date.now() - 86_400_000).toISOString();
  check(await admin.from("ultrasound_reports").upsert([
    {
      id: ULTRASOUND_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, pregnancy_id: PREGNANCY_A_ID, study_type: "obstetric", scan_date: day(-1),
      fetus_count: 1, presentation: "Cephalic", fetal_heart_bpm: 144, bpd_mm: 66.2, hc_mm: 240.5, ac_mm: 218, fl_mm: 49.3, efw_g: 980, ga_weeks: 26, ga_days: 3,
      placenta: "Posterior, upper segment", liquor: "Adequate", findings: "Fake: single live intrauterine fetus.", impression: "Fake: normal growth for 26 weeks.",
      status: "finalized", finalized_at: finalizedAt,
    },
    { id: ULTRASOUND_A_DRAFT_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, study_type: "pelvic", scan_date: day(0), findings: "Fake: draft findings." },
    {
      id: ULTRASOUND_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, pregnancy_id: PREGNANCY_B_ID, study_type: "obstetric", scan_date: day(-2),
      fetus_count: 1, fetal_heart_bpm: 160, impression: "Fake: early pregnancy, normal.", status: "finalized", finalized_at: finalizedAt,
    },
  ], { onConflict: "id", ignoreDuplicates: true, defaultToNull: false }), "ultrasound reports");
  check(await admin.from("ultrasound_addenda").upsert([
    { id: ADDENDUM_A_ID, clinic_id: CLINIC_A_ID, report_id: ULTRASOUND_A_ID, note: "Fake: placenta re-checked, clear of the os." },
    { id: ADDENDUM_B_ID, clinic_id: CLINIC_B_ID, report_id: ULTRASOUND_B_ID, note: "Fake: addendum in clinic B." },
  ], { onConflict: "id", ignoreDuplicates: true, defaultToNull: false }), "ultrasound addenda");
  console.log("  ✓ ultrasound reports (finalized, draft) and addenda");

  // WhatsApp (FAKE): Mother A agreed to reminders; one chat per clinic and an
  // open danger alert in each. Messages and alerts are append-only: kept, never rewritten.
  check(await admin.from("persons").update({ whatsapp_opt_in: true }).eq("id", PERSON_A_ID).eq("clinic_id", CLINIC_A_ID), "opt-in");
  check(await admin.from("messages").upsert([
    { id: MESSAGE_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, phone: "+923000000001", direction: "in", source: "patient", status: "received",
      wa_message_id: "wamid.FAKE-A1", body: "Fake: Assalam o alaikum, meri agli appointment kab hai?" },
    { id: MESSAGE_A_DANGER_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, phone: "+923000000001", direction: "in", source: "patient", status: "received",
      wa_message_id: "wamid.FAKE-A2", body: "Fake: subah se bacha hil nahi raha" },
    { id: MESSAGE_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, phone: "+923000000101", direction: "in", source: "patient", status: "received",
      wa_message_id: "wamid.FAKE-B1", body: "Fake: khoon aa raha hai" },
  ], { onConflict: "id", ignoreDuplicates: true, defaultToNull: false }), "messages");
  check(await admin.from("ai_alerts").upsert([
    { id: ALERT_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, message_id: MESSAGE_A_DANGER_ID, phone: "+923000000001", severity: "red", signs: ["reduced_fetal_movement"] },
    { id: ALERT_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, message_id: MESSAGE_B_ID, phone: "+923000000101", severity: "red", signs: ["bleeding"] },
  ], { onConflict: "id", ignoreDuplicates: true, defaultToNull: false }), "alerts");
  console.log("  ✓ WhatsApp: connected test numbers, chats and open danger alerts");

  // AI assistant (FAKE). Rewritten on every seed so tests start from the same answers.
  const doctorA = await findUserId("doctor.a@mamacare.test");
  const doctorB = await findUserId("doctor.b@mamacare.test");
  const approvedAt = new Date().toISOString();
  check(await admin.from("kb_entries").upsert([
    ...STARTER_KB.map((e, i) => ({ id: KB_A_IDS[i], clinic_id: CLINIC_A_ID, ...e, status: "approved", approved_by: doctorA, approved_at: approvedAt, embedding: null })),
    { id: KB_A_DRAFT_ID, clinic_id: CLINIC_A_ID, topic: "general", question: "Fake draft: Can I fast during Ramzan while pregnant?",
      answer_ur: null, answer_en: "Fake draft answer, not yet checked by a doctor.", status: "draft", approved_by: null, approved_at: null, embedding: null },
    { id: KB_B_ID, clinic_id: CLINIC_B_ID, topic: "appointments", question: "Fake B: What are Clinic B's opening hours?",
      answer_ur: null, answer_en: "Fake: Clinic B is open 10 am to 6 pm, Monday to Saturday.", status: "approved", approved_by: doctorB, approved_at: approvedAt, embedding: null },
  ]), "knowledge base");
  check(await admin.from("clinic_ai_settings").upsert([
    { clinic_id: CLINIC_A_ID, enabled: true, doctor_tools: true }, { clinic_id: CLINIC_B_ID, enabled: false, doctor_tools: false },
  ], { onConflict: "clinic_id" }), "AI settings");
  check(await admin.from("conversation_controls").upsert([
    { clinic_id: CLINIC_A_ID, phone: "+923000000001", ai_paused: false }, { clinic_id: CLINIC_B_ID, phone: "+923000000101", ai_paused: false },
  ], { onConflict: "clinic_id,phone" }), "conversation controls");
  console.log("  ✓ AI assistant: knowledge base (A approved + draft, B approved), A on, B off");

  // Weeks 16-17 (FAKE): a voice note, a doctor's recording (one second of silence) and a report with checked values per clinic.
  const silence = writeOggOpus(Buffer.from("OpusHead\x01\x01\x38\x01\x80\xbb\x00\x00\x00\x00\x00", "latin1"), Array.from({ length: 50 }, () => Buffer.from([0xf8, 0xff, 0xfe])));
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  const twoDaysAgo = new Date(Date.now() - 2 * 86400_000).toISOString();
  for (const c of [
    { clinic: CLINIC_A_ID, person: PERSON_A_ID, phone: "+923000000001", msg: VOICE_MSG_A_ID, media: MEDIA_A_ID, clip: CLIP_A_ID, report: REPORT_A_ID, scan: EXTRACTION_A_ID, doctor: doctorA },
    { clinic: CLINIC_B_ID, person: PERSON_B_ID, phone: "+923000000101", msg: VOICE_MSG_B_ID, media: MEDIA_B_ID, clip: CLIP_B_ID, report: REPORT_B_ID, scan: EXTRACTION_B_ID, doctor: doctorB },
  ]) {
    const once = { onConflict: "id", ignoreDuplicates: true, defaultToNull: false };
    const base = { clinic_id: c.clinic };
    const files = { media: [c.clinic, c.msg + ".ogg"].join("/"), clip: [c.clinic, c.clip + ".ogg"].join("/"), report: [c.clinic, c.person, c.report + ".pdf"].join("/") };
    check(await admin.storage.from("wa-media").upload(files.media, silence, { contentType: "audio/ogg", upsert: true }), "voice note file");
    check(await admin.storage.from("voice-clips").upload(files.clip, silence, { contentType: "audio/ogg", upsert: true }), "recording file");
    check(await admin.storage.from("reports").upload(files.report, pdf, { contentType: "application/pdf", upsert: true }), "report file");
    check(await admin.from("messages").upsert({ ...base, id: c.msg, person_id: c.person, phone: c.phone, direction: "in", source: "patient", status: "received", kind: "audio",
      wa_message_id: "wamid.FAKE-VOICE-" + c.msg.slice(0, 2), created_at: twoDaysAgo }, once), "voice note");
    check(await admin.from("message_media").upsert({ ...base, id: c.media, message_id: c.msg, kind: "audio", storage_path: files.media, mime_type: "audio/ogg", size_bytes: silence.length,
      transcript: "Fake: اگلی اپائنٹمنٹ کب ہے؟" }, once), "voice note details");
    const { count } = await admin.from("voice_clips").select("id", { count: "exact", head: true }).eq("id", c.clip).eq("clinic_id", c.clinic).eq("active", true);
    if (!count) {
      // Replaced or removed while trying things out: start again from the seeded recording.
      await admin.from("messages").delete().eq("clinic_id", c.clinic).eq("voice_clip_id", c.clip);
      await admin.from("voice_clips").delete().eq("id", c.clip).eq("clinic_id", c.clinic);
      check(await admin.from("voice_clips").insert({ ...base, id: c.clip, purpose: "handoff", storage_path: files.clip, mime_type: "audio/ogg", size_bytes: silence.length, created_by: c.doctor }), "recording");
    }
    check(await admin.from("reports").upsert({ ...base, id: c.report, person_id: c.person, kind: "lab", title: "Fake CBC report", storage_path: files.report, mime_type: "application/pdf", size_bytes: pdf.length, uploaded_by: c.doctor }, once), "report");
    check(await admin.from("report_extractions").upsert({ ...base, id: c.scan, report_id: c.report, confirmed_by: c.doctor, values: [{ test: "Hb", value: "11.4", unit: "g/dL", range: "11 - 15" }] }, once), "report values");
  }
  console.log("  ✓ voice note, doctor's recording and checked report values in each clinic");

  console.log("Done. Fake accounts sign in with an authenticator app (or an emailed code kept in dev_mail_outbox; .test mail is never sent).");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
