/**
 * Cross-clinic isolation tests (Design Document Section 4, item 8).
 *
 * Every attack is made through a real signed-in session using the publishable
 * key, exactly as the app or a malicious user would. The secret-key `service`
 * client is used only to check afterwards that nothing changed.
 *
 * Requires the fake seed (npm test runs it first).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CLINIC_A_ID, CLINIC_B_ID, FAMILY_A_ID, FAMILY_B_ID, PERSON_A3_ID, PERSON_A_HUSBAND_ID, PERSON_A_ID, PERSON_B_ID,
  PREGNANCY_A_ID, PREGNANCY_B_ID, APPOINTMENT_A_ID, BABY_A_ID, INVOICE_A_ID, INVOICE_B_ID, PRODUCT_A_IDS, PRODUCT_B_ID,
  ULTRASOUND_A_ID, ULTRASOUND_B_ID, MESSAGE_A_ID, MESSAGE_B_ID, REPORT_A_ID, REPORT_B_ID,
  PERSON_A4_ID, PERSON_B2_ID, PREGNANCY_A4_ID, PREGNANCY_B2_ID,
} from "../../scripts/lib/fixtures";
import { anonClient, RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

const CLINIC_TABLES = [
  "staff", "audit_log", "families", "persons", "relationships", "medical_history", "consents", "pregnancies",
  "visits", "reports", "appointments", "vaccine_schedule_templates", "deliveries", "vaccinations", "growth_records", "reminders",
  "packages", "invoices", "savings_plans", "payments", "referral_commissions", "products", "stock_batches", "sales", "sale_items",
  "ultrasound_reports", "ultrasound_addenda", "messages", "ai_alerts", "kb_entries", "clinic_ai_settings", "conversation_controls",
    "message_media", "voice_clips", "report_extractions", "expenses", "blood_donors",
    "delivery_updates", "postnatal_visits", "mood_screenings",
] as const; // carry clinic_id; no platform-admin policy
const PLATFORM_TABLES = ["clinics", "subscriptions", "platform_admins", "platform_audit_log"] as const;
const ALL_TABLES = [...CLINIC_TABLES, ...PLATFORM_TABLES];

type Users = Record<
  "superAdmin" | "superAdminAal1" | "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "nurseA" | "dispenserA" | "sonographerA" | "pharmacistA" | "cashierA" | "assistantA" | "adminB" | "doctorB" | "receptionB",
  SignedIn
>;
let u: Users;

beforeAll(async () => {
  // Make sure both clinics start active (a previous failed run might have left B suspended).
  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    superAdminAal1: await signIn("superadmin@mamacare.test"),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    nurseA: await signIn("nurse.a@mamacare.test"),
    dispenserA: await signIn("dispenser.a@mamacare.test"),
    sonographerA: await signIn("sonographer.a@mamacare.test"),
    pharmacistA: await signIn("pharmacist.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    assistantA: await signIn("assistant.a@mamacare.test"),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
    doctorB: await signIn("doctor.b@mamacare.test"),
    receptionB: await signIn("reception.b@mamacare.test"),
  };
});

afterAll(async () => {
  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
});

/** Everything that belongs to a clinic, read with the secret key, for before/after comparison. */
async function snapshot(clinicId: string) {
  const more = [
    "visits", "reports", "appointments", "vaccine_schedule_templates", "deliveries", "vaccinations", "growth_records", "reminders",
    "packages", "invoices", "savings_plans", "payments", "referral_commissions", "products", "stock_batches", "sales", "sale_items",
    "ultrasound_reports", "ultrasound_addenda", "messages", "ai_alerts", "kb_entries", "clinic_ai_settings", "conversation_controls",
    "message_media", "voice_clips", "report_extractions", "expenses", "blood_donors",
    "delivery_updates", "postnatal_visits", "mood_screenings",
  ];
  const key: Record<string, string> = { clinic_ai_settings: "clinic_id", conversation_controls: "phone" }; // no id column
  const extra = await Promise.all(more.map((t) => service.from(t).select("*").eq("clinic_id", clinicId).order(key[t] ?? "id")));
  extra.forEach((r, i) => { if (r.error) throw new Error(`snapshot ${more[i]}: ${r.error.message}`); });
  const [clinic, sub, staff, audit, admins, families, persons, rels, history, consents, pregs] = await Promise.all([
    service.from("clinics").select("*").eq("id", clinicId).single(),
    service.from("subscriptions").select("*").eq("clinic_id", clinicId).single(),
    service.from("staff").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("audit_log").select("id", { count: "exact", head: true }).eq("clinic_id", clinicId),
    service.from("platform_admins").select("*"),
    service.from("families").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("persons").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("relationships").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("medical_history").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("consents").select("*").eq("clinic_id", clinicId).order("id"),
    service.from("pregnancies").select("*").eq("clinic_id", clinicId).order("id"),
  ]);
  return {
    clinic: clinic.data, sub: sub.data, staff: staff.data, auditCount: audit.count, admins: admins.data,
    families: families.data, persons: persons.data,
    relationships: rels.data, medical_history: history.data, consents: consents.data, pregnancies: pregs.data,
    ...Object.fromEntries(more.map((t, i) => [t, extra[i].data])),
  };
}

/** A write that was refused: RLS (42501), or for pregnancies the same-clinic patient check (23514). */
function expectRefused(table: string, error: { code?: string } | null) {
  const allowed = table === "pregnancies" ? [RLS_DENIED, "23514"] : [RLS_DENIED];
  expect(allowed).toContain(error?.code);
}

/** Rows of `table` that belong to `clinicId`, as seen by `client`. */
function readClinicRows(client: SupabaseClient, table: string, clinicId: string) {
  if (table === "clinics") return client.from("clinics").select("*").eq("id", clinicId);
  if (table === "platform_admins" || table === "platform_audit_log") return client.from(table).select("*");
  return client.from(table).select("*").eq("clinic_id", clinicId);
}

const personOf = (clinicId: string) => (clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID);

function insertInto(client: SupabaseClient, table: string, clinicId: string, actorId: string) {
  switch (table) {
    case "clinics":
      return client.from("clinics").insert({ name: "Evil Clinic", city: "Nowhere" });
    case "subscriptions":
      return client.from("subscriptions").insert({ clinic_id: clinicId, plan: "premium" });
    case "staff":
      return client
        .from("staff")
        .insert({ user_id: crypto.randomUUID(), clinic_id: clinicId, name: "Intruder", role: "clinic_admin" });
    case "audit_log":
      return client.from("audit_log").insert({ clinic_id: clinicId, user_id: actorId, action: "forged" });
    case "families":
      return client.from("families").insert({ clinic_id: clinicId, family_name: "Intruder family" });
    case "persons":
      return client.from("persons").insert({
        clinic_id: clinicId,
        family_id: clinicId === CLINIC_A_ID ? FAMILY_A_ID : FAMILY_B_ID,
        full_name: "Intruder patient",
      });
    case "relationships":
      return client.from("relationships").insert({
        clinic_id: clinicId,
        family_id: clinicId === CLINIC_A_ID ? FAMILY_A_ID : FAMILY_B_ID,
        person_id: clinicId === CLINIC_A_ID ? PERSON_A_HUSBAND_ID : PERSON_B_ID,
        relative_id: clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID,
        relation: "other",
      });
    case "medical_history":
      return client.from("medical_history").insert({
        clinic_id: clinicId, person_id: clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID, condition: "other", details: "forged",
      });
    case "consents":
      return client.from("consents").insert({
        clinic_id: clinicId,
        family_id: clinicId === CLINIC_A_ID ? FAMILY_A_ID : FAMILY_B_ID,
        person_id: clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID,
        grantee_id: clinicId === CLINIC_A_ID ? PERSON_A_HUSBAND_ID : PERSON_B_ID,
        scope: "reports",
      });
    case "pregnancies":
      return client.from("pregnancies").insert({
        clinic_id: clinicId, person_id: clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID, lmp: "2026-10-01",
      });
    case "visits":
      return client.from("visits").insert({ clinic_id: clinicId, person_id: personOf(clinicId), bp_systolic: 120, bp_diastolic: 80 });
    case "reports":
      return client.from("reports").insert({
        clinic_id: clinicId, person_id: personOf(clinicId), title: "Forged", mime_type: "application/pdf", size_bytes: 10,
        storage_path: `${clinicId}/${personOf(clinicId)}/forged.pdf`,
      });
    case "appointments":
      return client.from("appointments").insert({ clinic_id: clinicId, person_id: personOf(clinicId), scheduled_on: "2027-01-10" });
    case "vaccine_schedule_templates":
      return client.from("vaccine_schedule_templates").insert({ clinic_id: clinicId, vaccine_name: "Forged", offset_days: 1 });
    case "deliveries":
      return client.from("deliveries").insert({
        clinic_id: clinicId, pregnancy_id: clinicId === CLINIC_A_ID ? PREGNANCY_A_ID : PREGNANCY_B_ID,
        mother_id: personOf(clinicId), baby_id: personOf(clinicId), delivered_on: "2026-11-01", mode: "normal",
      });
    case "vaccinations":
      return client.from("vaccinations").insert({ clinic_id: clinicId, person_id: personOf(clinicId), vaccine_name: "Forged", due_on: "2027-01-01" });
    case "growth_records":
      return client.from("growth_records").insert({ clinic_id: clinicId, person_id: personOf(clinicId), weight_kg: 3 });
    case "reminders":
      return client.from("reminders").insert({
        clinic_id: clinicId, person_id: personOf(clinicId), kind: "checkup", source_id: crypto.randomUUID(),
        event_on: "2027-01-02", remind_on: "2027-01-01", message: "Forged",
      });
    case "packages":
      return client.from("packages").insert({ clinic_id: clinicId, name: "Forged price", price: 1 });
    case "invoices":
      return client.from("invoices").insert({ clinic_id: clinicId, person_id: personOf(clinicId), items: [{ name: "Forged", qty: 1, unit_price: 1 }] });
    case "savings_plans":
      return client.from("savings_plans").insert({ clinic_id: clinicId, person_id: personOf(clinicId), target_amount: 5000, monthly_amount: 1000 });
    case "payments":
      return client.from("payments").insert({
        clinic_id: clinicId, person_id: personOf(clinicId), invoice_id: clinicId === CLINIC_A_ID ? INVOICE_A_ID : INVOICE_B_ID, amount: 1,
      });
    case "expenses":
      return client.from("expenses").insert({ clinic_id: clinicId, category: "other", amount: 1, note: "forged" });
    case "blood_donors":
      return client.from("blood_donors").insert({
        clinic_id: clinicId, pregnancy_id: clinicId === CLINIC_A_ID ? PREGNANCY_A_ID : PREGNANCY_B_ID, full_name: "Forged donor", blood_group: "O-",
      });
    case "delivery_updates":
      return client.from("delivery_updates").insert({
        clinic_id: clinicId, pregnancy_id: clinicId === CLINIC_A_ID ? PREGNANCY_A_ID : PREGNANCY_B_ID,
        mother_id: clinicId === CLINIC_A_ID ? PERSON_A_ID : PERSON_B_ID, stage: "delivered",
      });
    case "postnatal_visits":
      return client.from("postnatal_visits").insert({
        clinic_id: clinicId, pregnancy_id: clinicId === CLINIC_A_ID ? PREGNANCY_A4_ID : PREGNANCY_B2_ID,
        mother_id: clinicId === CLINIC_A_ID ? PERSON_A4_ID : PERSON_B2_ID, contact: "other", notes: "Forged",
      });
    case "mood_screenings":
      return client.from("mood_screenings").insert({
        clinic_id: clinicId, person_id: clinicId === CLINIC_A_ID ? PERSON_A4_ID : PERSON_B2_ID, answers: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      });
    case "referral_commissions":
      return client.from("referral_commissions").insert({ clinic_id: clinicId, partner_name: "Forged lab", amount: 1 });
    case "products":
      return client.from("products").insert({ clinic_id: clinicId, name: "Forged medicine", sale_price: 1 });
    case "stock_batches":
      return client.from("stock_batches").insert({
        clinic_id: clinicId, product_id: clinicId === CLINIC_A_ID ? PRODUCT_A_IDS[0] : PRODUCT_B_ID, batch_no: "FORGED",
        expiry_on: "2030-01-01", qty_received: 5, qty_left: 5,
      });
    case "sales":
      return client.from("sales").insert({ clinic_id: clinicId, sale_no: 99999, subtotal: 0, total: 0 });
    case "sale_items":
      return client.from("sale_items").insert({
        clinic_id: clinicId, sale_id: crypto.randomUUID(), product_id: clinicId === CLINIC_A_ID ? PRODUCT_A_IDS[0] : PRODUCT_B_ID,
        batch_id: crypto.randomUUID(), qty: 1, unit_price: 1,
      });
    case "ultrasound_reports":
      return client.from("ultrasound_reports").insert({ clinic_id: clinicId, person_id: personOf(clinicId), impression: "Forged" });
    case "ultrasound_addenda":
      return client.from("ultrasound_addenda").insert({
        clinic_id: clinicId, report_id: clinicId === CLINIC_A_ID ? ULTRASOUND_A_ID : ULTRASOUND_B_ID, note: "Forged addendum",
      });
    case "messages":
      return client.from("messages").insert({ clinic_id: clinicId, phone: clinicId === CLINIC_A_ID ? "+923000000001" : "+923000000101", body: "Forged reply" });
    case "ai_alerts":
      return client.from("ai_alerts").insert({
        clinic_id: clinicId, message_id: clinicId === CLINIC_A_ID ? MESSAGE_A_ID : MESSAGE_B_ID, phone: "+923000000001", severity: "red", signs: ["bleeding"],
      });
    case "kb_entries":
      return client.from("kb_entries").insert({ clinic_id: clinicId, question: "Forged question?", answer_en: "Forged", status: "approved" });
    case "clinic_ai_settings":
      return client.from("clinic_ai_settings").insert({ clinic_id: clinicId, enabled: true });
    case "conversation_controls":
      return client.from("conversation_controls").insert({ clinic_id: clinicId, phone: "+923009999999", ai_paused: true });
    case "message_media":
      return client.from("message_media").insert({
        clinic_id: clinicId, message_id: clinicId === CLINIC_A_ID ? MESSAGE_A_ID : MESSAGE_B_ID, kind: "audio", mime_type: "audio/ogg", size_bytes: 10, storage_path: `${clinicId}/forged.ogg`,
      });
    case "voice_clips":
      return client.from("voice_clips").insert({ clinic_id: clinicId, purpose: "danger", mime_type: "audio/ogg", size_bytes: 10, storage_path: `${clinicId}/forged.ogg` });
    case "report_extractions":
      return client.from("report_extractions").insert({ clinic_id: clinicId, report_id: clinicId === CLINIC_A_ID ? REPORT_A_ID : REPORT_B_ID, values: [{ test: "Hb", value: "1" }] });
    case "platform_admins":
      return client.from("platform_admins").insert({ user_id: actorId });
    case "platform_audit_log":
      return client.from("platform_audit_log").insert({ admin_user_id: actorId, action: "forged" });
    default:
      throw new Error(table);
  }
}

const UPDATE_VALUES: Record<string, Record<string, unknown>> = {
  clinics: { name: "Hacked" },
  expenses: { voided: true, voided_reason: "Hacked" },
  blood_donors: { status: "unavailable", notes: "Hacked" },
  delivery_updates: { stage: "family_meet" },
  postnatal_visits: { notes: "Hacked", bleeding: "heavy" },
  mood_screenings: { review_status: "reviewed", review_note: "Hacked" },
  subscriptions: { plan: "premium" },
  staff: { name: "Hacked" },
  audit_log: { action: "tampered" },
  families: { family_name: "Hacked" },
  persons: { full_name: "Hacked" },
  relationships: { relation: "other" },
  medical_history: { details: "Hacked" },
  consents: { granted: false },
  pregnancies: { risk_notes: "Hacked" },
  visits: { notes: "Hacked" },
  reports: { title: "Hacked" },
  appointments: { notes: "Hacked" },
  vaccine_schedule_templates: { vaccine_name: "Hacked" },
  deliveries: { notes: "Hacked" },
  vaccinations: { notes: "Hacked" },
  growth_records: { notes: "Hacked" },
  reminders: { status: "skipped" },
  packages: { name: "Hacked" },
  invoices: { notes: "Hacked" },
  savings_plans: { notes: "Hacked" },
  payments: { voided: true, voided_reason: "Hacked" },
  referral_commissions: { notes: "Hacked" },
  products: { name: "Hacked" },
  stock_batches: { qty_left: 0, adjust_reason: "Hacked" },
  sales: { customer_name: "Hacked" },
  sale_items: { qty: 99 },
  ultrasound_reports: { findings: "Hacked" },
  ultrasound_addenda: { note: "Hacked" },
  messages: { body: "Hacked" },
  ai_alerts: { status: "handled", handled_note: "Hacked" },
  kb_entries: { answer_en: "Hacked", status: "approved" },
  clinic_ai_settings: { enabled: false },
  conversation_controls: { ai_paused: true },
  message_media: { transcript: "Hacked" },
  voice_clips: { active: false },
  report_extractions: { values: [] },
  platform_admins: { created_at: new Date(0).toISOString() },
  platform_audit_log: { action: "tampered" },
};

function scope(table: string, clinicId: string) {
  if (table === "clinics") return { column: "id", value: clinicId };
  if (table === "platform_admins") return { column: "user_id", value: "00000000-0000-0000-0000-000000000000", any: true };
  if (table === "platform_audit_log") return { column: "id", value: 0, any: true };
  return { column: "clinic_id", value: clinicId };
}

function updateRows(client: SupabaseClient, table: string, clinicId: string) {
  const s = scope(table, clinicId);
  const q = client.from(table).update(UPDATE_VALUES[table]);
  return (s.any ? q.neq(s.column, s.value) : q.eq(s.column, s.value)).select();
}

function deleteRows(client: SupabaseClient, table: string, clinicId: string) {
  const s = scope(table, clinicId);
  const q = client.from(table).delete();
  return (s.any ? q.neq(s.column, s.value) : q.eq(s.column, s.value)).select();
}

// ---------------------------------------------------------------------------
// 1. Clinic users cannot touch the other clinic's rows on any table
// ---------------------------------------------------------------------------
const ATTACKS = [
  { attacker: "adminA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "doctorA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "receptionA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "nurseA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "dispenserA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "sonographerA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "pharmacistA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "cashierA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "assistantA", own: CLINIC_A_ID, target: CLINIC_B_ID },
  { attacker: "adminB", own: CLINIC_B_ID, target: CLINIC_A_ID },
  { attacker: "doctorB", own: CLINIC_B_ID, target: CLINIC_A_ID },
  { attacker: "receptionB", own: CLINIC_B_ID, target: CLINIC_A_ID },
] as const;

describe.each(ATTACKS)("$attacker vs the other clinic", ({ attacker, own, target }) => {
  let before: Awaited<ReturnType<typeof snapshot>>;
  beforeAll(async () => {
    before = await snapshot(target);
  });

  it("positive control: sees its own clinic and colleagues", async () => {
    const { client } = u[attacker];
    const clinic = await client.from("clinics").select("id").eq("id", own);
    expect(clinic.data).toHaveLength(1);
    const staff = await client.from("staff").select("clinic_id");
    expect(staff.error).toBeNull();
    expect(staff.data!.length).toBeGreaterThanOrEqual(3);
    expect(staff.data!.every((s) => s.clinic_id === own)).toBe(true);
  });

  it.each(ALL_TABLES)("cannot READ %s rows of the other clinic", async (table) => {
    const { data } = await readClinicRows(u[attacker].client, table, target);
    expect(data ?? []).toHaveLength(0);
  });

  it.each(ALL_TABLES)("cannot INSERT into %s for the other clinic", async (table) => {
    const { error } = await insertInto(u[attacker].client, table, target, u[attacker].userId);
    expectRefused(table, error);
  });

  it.each(ALL_TABLES)("cannot UPDATE %s rows of the other clinic", async (table) => {
    const { data, error } = await updateRows(u[attacker].client, table, target);
    expect(error === null ? data : []).toHaveLength(0);
  });

  it.each(ALL_TABLES)("cannot DELETE %s rows of the other clinic", async (table) => {
    const { data, error } = await deleteRows(u[attacker].client, table, target);
    expect(error === null ? data : []).toHaveLength(0);
  });

  it("left the other clinic's data unchanged", async () => {
    expect(await snapshot(target)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// 2. Super admin: platform tables yes, clinic data never
// ---------------------------------------------------------------------------
describe("super admin", () => {
  const createdClinicIds: string[] = [];
  afterAll(async () => {
    if (createdClinicIds.length) {
      await service.from("subscriptions").delete().in("clinic_id", createdClinicIds);
      await service.from("clinics").delete().in("id", createdClinicIds);
    }
  });

  it("reads clinics and subscriptions", async () => {
    const { client } = u.superAdmin;
    const clinics = await client.from("clinics").select("id").in("id", [CLINIC_A_ID, CLINIC_B_ID]);
    expect(clinics.data).toHaveLength(2);
    const subs = await client.from("subscriptions").select("clinic_id").in("clinic_id", [CLINIC_A_ID, CLINIC_B_ID]);
    expect(subs.data).toHaveLength(2);
  });

  it("writes clinics and subscriptions", async () => {
    const { client } = u.superAdmin;
    const created = await client
      .from("clinics")
      .insert({ name: "Isolation Test Clinic", city: "Testpur", status: "offboarded" })
      .select("id")
      .single();
    expect(created.error).toBeNull();
    createdClinicIds.push(created.data!.id);

    const sub = await client.from("subscriptions").insert({ clinic_id: created.data!.id, plan: "basic" }).select();
    expect(sub.data).toHaveLength(1);

    const upd = await client.from("clinics").update({ phone: "+924200000001" }).eq("id", CLINIC_A_ID).select();
    expect(upd.data).toHaveLength(1);
    await client.from("clinics").update({ phone: null }).eq("id", CLINIC_A_ID);

    const subUpd = await client.from("subscriptions").update({ plan: "premium" }).eq("clinic_id", CLINIC_A_ID).select();
    expect(subUpd.data).toHaveLength(1);
    await client.from("subscriptions").update({ plan: "pro" }).eq("clinic_id", CLINIC_A_ID);
  });

  it("writes are recorded in the platform audit log", async () => {
    const { data } = await u.superAdmin.client
      .from("platform_audit_log")
      .select("admin_user_id, action")
      .eq("admin_user_id", u.superAdmin.userId)
      .limit(1);
    expect(data).toHaveLength(1);
  });

  it.each(CLINIC_TABLES)("gets ZERO rows from clinic table %s", async (table) => {
    const { data } = await u.superAdmin.client.from(table).select("*");
    expect(data ?? []).toHaveLength(0);
  });

  it.each(CLINIC_TABLES)("cannot write clinic table %s", async (table) => {
    const { client, userId } = u.superAdmin;
    const before = await snapshot(CLINIC_A_ID);
    expectRefused(table, (await insertInto(client, table, CLINIC_A_ID, userId)).error);
    const upd = await updateRows(client, table, CLINIC_A_ID);
    expect(upd.error === null ? upd.data : []).toHaveLength(0);
    const del = await deleteRows(client, table, CLINIC_A_ID);
    expect(del.error === null ? del.data : []).toHaveLength(0);
    expect(await snapshot(CLINIC_A_ID)).toEqual(before);
  });

  it("cannot add another platform admin", async () => {
    const { error } = await u.superAdmin.client.from("platform_admins").insert({ user_id: u.doctorA.userId });
    expect(error?.code).toBe(RLS_DENIED);
  });

  it("the database refuses a second real super admin, even for the secret key", async () => {
    const email = `second-admin-check-${Date.now()}@example.com`;
    const { data: created, error: cErr } = await service.auth.admin.createUser({ email, email_confirm: true });
    if (cErr || !created.user) throw new Error(`create ${email}: ${cErr?.message}`);
    try {
      const { data: real } = await service.from("platform_admins").select("user_id");
      const { data: users } = await service.auth.admin.listUsers({ perPage: 1000 });
      const hasReal = (real ?? []).some((r) => !/\.test$/i.test(users.users.find((x) => x.id === r.user_id)?.email ?? ".test"));
      const { error } = await service.from("platform_admins").insert({ user_id: created.user.id });
      if (hasReal) expect(error?.message).toMatch(/Only one super admin/);
      else await service.from("platform_admins").delete().eq("user_id", created.user.id);
    } finally {
      await service.auth.admin.deleteUser(created.user.id);
    }
  });

  it("without 2-step login (aal1) sees no clinics", async () => {
    const { data } = await u.superAdminAal1.client.from("clinics").select("id");
    expect(data ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 3. Nobody can change their own clinic_id or role
// ---------------------------------------------------------------------------
describe("own clinic_id and role are locked", () => {
  async function staffRow(userId: string) {
    const { data } = await service.from("staff").select("clinic_id, role").eq("user_id", userId).single();
    return data;
  }

  it("a doctor cannot promote themselves", async () => {
    const { client, userId } = u.doctorA;
    const res = await client.from("staff").update({ role: "clinic_admin" }).eq("user_id", userId).select();
    expect(res.error === null ? res.data : []).toHaveLength(0);
    expect(await staffRow(userId)).toEqual({ clinic_id: CLINIC_A_ID, role: "doctor" });
  });

  it("a doctor cannot move themselves to another clinic", async () => {
    const { client, userId } = u.doctorA;
    const res = await client.from("staff").update({ clinic_id: CLINIC_B_ID }).eq("user_id", userId).select();
    expect(res.error === null ? res.data : []).toHaveLength(0);
    expect(await staffRow(userId)).toEqual({ clinic_id: CLINIC_A_ID, role: "doctor" });
  });

  it("a Clinic Admin cannot change their own role", async () => {
    const { client, userId } = u.adminA;
    const res = await client.from("staff").update({ role: "doctor" }).eq("user_id", userId).select();
    expect(res.error?.code).toBe(RLS_DENIED);
    expect(await staffRow(userId)).toEqual({ clinic_id: CLINIC_A_ID, role: "clinic_admin" });
  });

  it("a Clinic Admin cannot move anyone (including themselves) to another clinic", async () => {
    const { client, userId } = u.adminA;
    for (const target of [userId, u.doctorA.userId]) {
      const res = await client.from("staff").update({ clinic_id: CLINIC_B_ID }).eq("user_id", target).select();
      expect(res.error === null ? res.data : []).toHaveLength(0);
      expect((await staffRow(target))?.clinic_id).toBe(CLINIC_A_ID);
    }
  });

  it("editing user_metadata does not grant a clinic or role", async () => {
    const { client } = u.doctorA;
    const upd = await client.auth.updateUser({ data: { clinic_id: CLINIC_B_ID, role: "clinic_admin" } });
    expect(upd.error).toBeNull();
    try {
      await client.auth.refreshSession();
      const { data: claims } = await client.auth.getClaims();
      expect(claims?.claims.app_metadata?.clinic_id).toBe(CLINIC_A_ID);
      expect(claims?.claims.app_metadata?.role).toBe("doctor");
      const b = await client.from("staff").select("id").eq("clinic_id", CLINIC_B_ID);
      expect(b.data ?? []).toHaveLength(0);
    } finally {
      await client.auth.updateUser({ data: { clinic_id: null, role: null } });
    }
  });

  it("a Clinic Admin without 2-step login (aal1) cannot manage staff", async () => {
    const res = await u.adminAAal1.client
      .from("staff")
      .update({ name: "Renamed" })
      .eq("user_id", u.doctorA.userId)
      .select();
    expect(res.error === null ? res.data : []).toHaveLength(0);
  });

  it("positive control: a Clinic Admin with 2-step login can edit a colleague", async () => {
    const { client } = u.adminA;
    const original = (await service.from("staff").select("name").eq("user_id", u.receptionA.userId).single()).data!.name;
    const res = await client.from("staff").update({ name: "Renamed Receptionist" }).eq("user_id", u.receptionA.userId).select();
    expect(res.data).toHaveLength(1);
    await client.from("staff").update({ name: original }).eq("user_id", u.receptionA.userId);
  });
});

// ---------------------------------------------------------------------------
// 4. Suspended clinics are blocked; anonymous users see nothing
// ---------------------------------------------------------------------------
describe("suspension and anonymous access", () => {
  it("staff of a suspended clinic lose access until it is reactivated", async () => {
    const sa = u.superAdmin.client;
    expect((await sa.from("clinics").update({ status: "suspended" }).eq("id", CLINIC_B_ID).select()).data).toHaveLength(1);

    for (const who of ["adminB", "doctorB", "receptionB"] as const) {
      const staff = await u[who].client.from("staff").select("id");
      expect(staff.data ?? []).toHaveLength(0);
      const clinic = await u[who].client.from("clinics").select("id");
      expect(clinic.data ?? []).toHaveLength(0);
    }
    // Clinic A is unaffected.
    expect((await u.doctorA.client.from("staff").select("id")).data!.length).toBeGreaterThanOrEqual(3);

    await sa.from("clinics").update({ status: "active" }).eq("id", CLINIC_B_ID);
    expect((await u.doctorB.client.from("staff").select("id")).data!.length).toBeGreaterThanOrEqual(3);
  });

  it.each(ALL_TABLES)("anonymous users cannot read %s", async (table) => {
    const { data } = await anonClient().from(table).select("*");
    expect(data ?? []).toHaveLength(0);
  });

  it("audit logs cannot be altered even by the server's secret key", async () => {
    const upd = await service.from("audit_log").update({ action: "tampered" }).eq("clinic_id", CLINIC_A_ID).select();
    expect(upd.error?.message).toMatch(/append-only/);
    const del = await service.from("platform_audit_log").delete().gt("id", 0).select();
    expect(del.error?.message).toMatch(/append-only/);
  });
});

// ---------------------------------------------------------------------------
// 5. Week 2: patient register (families + persons), role limits and RPCs
// ---------------------------------------------------------------------------
describe("patient register", () => {
  const createdPersons: string[] = [];
  const createdFamilies: string[] = [];

  afterAll(async () => {
    if (createdPersons.length) await service.from("persons").delete().in("id", createdPersons);
    if (createdFamilies.length) await service.from("families").delete().in("id", createdFamilies);
  });

  it.each(["adminA", "doctorA", "receptionA", "nurseA"] as const)(
    "positive control: %s sees only its own clinic's patients",
    async (who) => {
      const { data, error } = await u[who].client.from("persons").select("clinic_id");
      expect(error).toBeNull();
      expect(data!.length).toBeGreaterThanOrEqual(3);
      expect(data!.every((p) => p.clinic_id === CLINIC_A_ID)).toBe(true);
    },
  );

  it("the dispenser has no patient access (read or write)", async () => {
    const c = u.dispenserA.client;
    expect((await c.from("persons").select("id")).data ?? []).toHaveLength(0);
    expect((await c.from("families").select("id")).data ?? []).toHaveLength(0);
    const ins = await c.from("families").insert({ family_name: "Dispenser family" });
    expect(ins.error?.code).toBe(RLS_DENIED);
    const upd = await c.from("persons").update({ full_name: "Hacked" }).eq("id", PERSON_A_ID).select();
    expect(upd.error === null ? upd.data : []).toHaveLength(0);
  });

  it("a Clinic Admin without 2-step login (aal1) sees no patients", async () => {
    expect((await u.adminAAal1.client.from("persons").select("id")).data ?? []).toHaveLength(0);
  });

  it("registering without a clinic_id lands in the caller's own clinic, with the next patient number", async () => {
    const c = u.receptionA.client;
    const fam = await c.from("families").insert({ family_name: "Isolation Test Family" }).select("id, clinic_id").single();
    expect(fam.error).toBeNull();
    createdFamilies.push(fam.data!.id);
    expect(fam.data!.clinic_id).toBe(CLINIC_A_ID);

    const { data: max } = await service.from("persons").select("patient_no").eq("clinic_id", CLINIC_A_ID)
      .order("patient_no", { ascending: false }).limit(1).single();
    const p = await c.from("persons").insert({ family_id: fam.data!.id, full_name: "Isolation Test Patient" })
      .select("id, clinic_id, patient_no").single();
    expect(p.error).toBeNull();
    createdPersons.push(p.data!.id);
    expect(p.data!.clinic_id).toBe(CLINIC_A_ID);
    expect(p.data!.patient_no).toBe(max!.patient_no + 1);

    const audit = await service.from("audit_log").select("action").eq("clinic_id", CLINIC_A_ID)
      .eq("record_ref", `person:${p.data!.id}`);
    expect(audit.data?.map((a) => a.action)).toContain("person.insert");
  });

  it("cannot link a patient to another clinic's family", async () => {
    const c = u.doctorA.client;
    const ins = await c.from("persons").insert({ family_id: FAMILY_B_ID, full_name: "Cross link" }).select();
    expect(ins.error).not.toBeNull();
    const upd = await c.from("persons").update({ family_id: FAMILY_B_ID }).eq("id", PERSON_A_ID).select();
    expect(upd.error).not.toBeNull();
    const { data } = await service.from("persons").select("family_id").eq("id", PERSON_A_ID).single();
    expect(data!.family_id).toBe(FAMILY_A_ID);
  });

  it("cannot move a patient to another clinic or change the patient number", async () => {
    const c = u.doctorA.client;
    const { data: before } = await service.from("persons").select("*").eq("id", PERSON_A_ID).single();
    const move = await c.from("persons").update({ clinic_id: CLINIC_B_ID }).eq("id", PERSON_A_ID).select();
    expect(move.error).not.toBeNull();
    await c.from("persons").update({ patient_no: 99999 }).eq("id", PERSON_A_ID);
    const { data: after } = await service.from("persons").select("clinic_id, patient_no").eq("id", PERSON_A_ID).single();
    expect(after).toEqual({ clinic_id: before!.clinic_id, patient_no: before!.patient_no });
  });

  it("patients cannot be deleted through the API", async () => {
    const del = await u.adminA.client.from("persons").delete().eq("id", PERSON_A_ID).select();
    expect(del.error === null ? del.data : []).toHaveLength(0);
    expect((await service.from("persons").select("id").eq("id", PERSON_A_ID)).data).toHaveLength(1);
  });

  it("the other clinic's patient is invisible by id", async () => {
    const { data } = await u.adminA.client.from("persons").select("id").eq("id", PERSON_B_ID);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("server-only and Clinic Admin RPCs", () => {
  it.each(["admin_find_user", "admin_clinic_counts"] as const)("%s cannot be called by any signed-in user", async (fn) => {
    for (const who of ["superAdmin", "adminA", "doctorA"] as const) {
      const args = fn === "admin_find_user" ? { p_email: "admin.b@mamacare.test" } : {};
      const { data, error } = await u[who].client.rpc(fn, args);
      expect(error, `${who} called ${fn}`).not.toBeNull();
      expect(data).toBeNull();
    }
  });

  it("only a Clinic Admin with 2-step login can change the clinic contact numbers", async () => {
    const { data: before } = await service.from("clinics").select("phone, whatsapp_number").eq("id", CLINIC_A_ID).single();
    for (const who of ["doctorA", "receptionA", "dispenserA", "adminAAal1", "superAdmin"] as const) {
      const { error } = await u[who].client.rpc("update_my_clinic_contact", { p_phone: "+924200000000", p_whatsapp: "+923009999999" });
      expect(error?.code, who).toBe(RLS_DENIED);
    }
    expect((await service.from("clinics").select("phone, whatsapp_number").eq("id", CLINIC_A_ID).single()).data).toEqual(before);

    const ok = await u.adminA.client.rpc("update_my_clinic_contact", { p_phone: "+924200000000", p_whatsapp: before!.whatsapp_number ?? "" });
    expect(ok.error).toBeNull();
    const { data: b } = await service.from("clinics").select("phone").eq("id", CLINIC_B_ID).single();
    expect(b!.phone).not.toBe("+924200000000");
    await u.adminA.client.rpc("update_my_clinic_contact", { p_phone: before!.phone ?? "", p_whatsapp: before!.whatsapp_number ?? "" });
  });
});

// ---------------------------------------------------------------------------
// 6. Weeks 3-4: family tree, clinical records and pregnancies
// ---------------------------------------------------------------------------
describe("family tree and clinical records", () => {
  const cleanup: { table: string; id: string }[] = [];
  afterAll(async () => {
    for (const c of cleanup.reverse()) await service.from(c.table).delete().eq("id", c.id);
  });

  it.each(["adminA", "doctorA", "nurseA"] as const)("positive control: %s reads own-clinic medical history and pregnancies", async (who) => {
    for (const table of ["medical_history", "pregnancies"]) {
      const { data, error } = await u[who].client.from(table).select("clinic_id");
      expect(error).toBeNull();
      expect(data!.length, table).toBeGreaterThanOrEqual(1);
      expect(data!.every((r) => r.clinic_id === CLINIC_A_ID)).toBe(true);
    }
  });

  it("the receptionist manages family links and consent but never reads clinical records", async () => {
    const c = u.receptionA.client;
    expect((await c.from("relationships").select("id")).data!.length).toBeGreaterThanOrEqual(1);
    expect((await c.from("consents").select("id")).data!.length).toBeGreaterThanOrEqual(1);
    expect((await c.from("medical_history").select("id")).data ?? []).toHaveLength(0);
    expect((await c.from("pregnancies").select("id")).data ?? []).toHaveLength(0);
    expect((await c.from("medical_history").insert({ person_id: PERSON_A_ID, condition: "other", details: "x" })).error?.code).toBe(RLS_DENIED);
    expectRefused("pregnancies", (await c.from("pregnancies").insert({ person_id: PERSON_A3_ID, lmp: "2026-11-01" })).error);
    const upd = await c.from("pregnancies").update({ risk_level: "low" }).eq("id", PREGNANCY_A_ID).select();
    expect(upd.error === null ? upd.data : []).toHaveLength(0);
  });

  it.each(["relationships", "medical_history", "consents", "pregnancies"])("the dispenser reads nothing from %s", async (table) => {
    expect((await u.dispenserA.client.from(table).select("id")).data ?? []).toHaveLength(0);
  });

  it("a Clinic Admin without 2-step login (aal1) reads no clinical records", async () => {
    expect((await u.adminAAal1.client.from("medical_history").select("id")).data ?? []).toHaveLength(0);
    expect((await u.adminAAal1.client.from("pregnancies").select("id")).data ?? []).toHaveLength(0);
  });

  it("cannot link people from different families, even in the same clinic", async () => {
    const r = await u.doctorA.client.from("relationships")
      .insert({ family_id: FAMILY_A_ID, person_id: PERSON_A_ID, relative_id: PERSON_A3_ID, relation: "sister" });
    expect(r.error?.code).toBe("23503");
  });

  it("cannot link a patient to another clinic's patient", async () => {
    const r = await u.doctorA.client.from("relationships")
      .insert({ family_id: FAMILY_A_ID, person_id: PERSON_A_ID, relative_id: PERSON_B_ID, relation: "sister" });
    expect(r.error).not.toBeNull();
    const c = await u.doctorA.client.from("consents")
      .insert({ family_id: FAMILY_A_ID, person_id: PERSON_A_ID, grantee_id: PERSON_B_ID, scope: "reports" });
    expect(c.error).not.toBeNull();
  });

  it("the same pair cannot be linked twice (in either direction)", async () => {
    const r = await u.receptionA.client.from("relationships")
      .insert({ family_id: FAMILY_A_ID, person_id: PERSON_A_HUSBAND_ID, relative_id: PERSON_A_ID, relation: "wife" });
    expect(r.error?.code).toBe("23505");
  });

  it("consent recorded_by cannot be forged", async () => {
    const { data, error } = await u.receptionA.client.from("consents")
      .upsert({ family_id: FAMILY_A_ID, person_id: PERSON_A_ID, grantee_id: PERSON_A_HUSBAND_ID, scope: "reports", granted: true, recorded_by: u.doctorA.userId },
        { onConflict: "person_id,grantee_id,scope" })
      .select("id, recorded_by").single();
    expect(error).toBeNull();
    expect(data!.recorded_by).toBe(u.receptionA.userId);
    await service.from("consents").delete().eq("id", data!.id);
  });

  it("pregnancy rules: female patients only, one active record, EDD = LMP + 280 days (read-only)", async () => {
    const c = u.doctorA.client;
    expect((await c.from("pregnancies").insert({ person_id: PERSON_A_HUSBAND_ID, lmp: "2026-10-01" })).error?.code).toBe("23514");
    expect((await c.from("pregnancies").insert({ person_id: PERSON_A_ID, lmp: "2026-10-01" })).error?.code).toBe("23505");

    const person = await c.from("persons").insert({ family_id: FAMILY_A_ID, full_name: "Isolation Test Mother", sex: "female" }).select("id").single();
    expect(person.error).toBeNull();
    cleanup.push({ table: "persons", id: person.data!.id });
    const preg = await c.from("pregnancies").insert({ person_id: person.data!.id, lmp: "2026-09-01" }).select("id, clinic_id, edd_by_lmp").single();
    expect(preg.error).toBeNull();
    cleanup.push({ table: "pregnancies", id: preg.data!.id });
    expect(preg.data).toMatchObject({ clinic_id: CLINIC_A_ID, edd_by_lmp: "2027-06-08" });

    const forged = await c.from("pregnancies").update({ edd_by_lmp: "2030-01-01" }).eq("id", preg.data!.id).select();
    expect(forged.error).not.toBeNull();
    expect((await c.from("pregnancies").delete().eq("id", preg.data!.id).select()).data ?? []).toHaveLength(0);

    const audit = await service.from("audit_log").select("action").eq("record_ref", `pregnancy:${preg.data!.id}`);
    expect(audit.data?.map((a) => a.action)).toContain("pregnancy.insert");
  });

  it("another clinic's pregnancy and history are invisible by id", async () => {
    const { data } = await u.doctorB.client.from("pregnancies").select("id").eq("id", PREGNANCY_A_ID);
    expect(data ?? []).toHaveLength(0);
    const h = await u.doctorB.client.from("medical_history").select("id").eq("person_id", PERSON_A_ID);
    expect(h.data ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 7. Weeks 5-8: visits, reports + storage, appointments, delivery, vaccines, reminders
// ---------------------------------------------------------------------------
describe("visits, files, queue, delivery and reminders", () => {
  const cleanup: { table: string; id: string }[] = [];
  const files: string[] = [];
  afterAll(async () => {
    for (const c of cleanup.reverse()) await service.from(c.table).delete().eq("id", c.id);
    if (files.length) await service.storage.from("reports").remove(files);
  });
  const pdf = () => new Blob(["%PDF-1.4 fake test file"], { type: "application/pdf" });

  it("the receptionist never reads visits, reports, deliveries or growth; sees queue and vaccines", async () => {
    const c = u.receptionA.client;
    for (const t of ["visits", "reports", "deliveries", "growth_records"]) {
      expect((await c.from(t).select("id")).data ?? [], t).toHaveLength(0);
    }
    expect((await c.from("appointments").select("id")).data!.length).toBeGreaterThanOrEqual(1);
    expect((await c.from("vaccinations").select("id")).data!.length).toBeGreaterThanOrEqual(1);
    expect((await c.from("vaccine_schedule_templates").select("id")).data!.length).toBeGreaterThanOrEqual(19);
  });

  it.each(["visits", "appointments", "vaccinations", "reminders", "vaccine_schedule_templates"])("the dispenser reads nothing from %s", async (t) => {
    expect((await u.dispenserA.client.from(t).select("id")).data ?? []).toHaveLength(0);
  });

  it("only a doctor (or Clinic Admin) writes a prescription; authors cannot be forged", async () => {
    const rx = [{ medicine: "Fake tablet", dose: "1", frequency: "OD", duration: "5 days", instructions: "" }];
    const nurse = await u.nurseA.client.from("visits").insert({ person_id: PERSON_A3_ID, prescription: rx }).select();
    expect(nurse.error?.code).toBe(RLS_DENIED);

    const vit = await u.nurseA.client.from("visits").insert({ person_id: PERSON_A3_ID, bp_systolic: 120, bp_diastolic: 80, recorded_by: u.doctorA.userId })
      .select("id, recorded_by, prescribed_by").single();
    expect(vit.error).toBeNull();
    cleanup.push({ table: "visits", id: vit.data!.id });
    expect(vit.data).toMatchObject({ recorded_by: u.nurseA.userId, prescribed_by: null });
    const nurseRx = await u.nurseA.client.from("visits").update({ prescription: rx }).eq("id", vit.data!.id).select();
    expect(nurseRx.error?.code).toBe(RLS_DENIED);

    const doc = await u.doctorA.client.from("visits").update({ prescription: rx, prescribed_by: u.nurseA.userId }).eq("id", vit.data!.id)
      .select("prescribed_by, recorded_by").single();
    expect(doc.error).toBeNull();
    expect(doc.data).toMatchObject({ prescribed_by: u.doctorA.userId, recorded_by: u.nurseA.userId });
  });

  it("a visit cannot point at another patient's pregnancy", async () => {
    const r = await u.doctorA.client.from("visits").insert({ person_id: PERSON_A3_ID, pregnancy_id: PREGNANCY_A_ID }).select();
    expect(r.error?.code).toBe("23503");
  });

  it("report files: own clinic folder only, clinical staff only, PDFs/photos only", async () => {
    const own = `${CLINIC_A_ID}/${PERSON_A_ID}/isolation-${Date.now()}.pdf`;
    const up = await u.doctorA.client.storage.from("reports").upload(own, pdf(), { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    files.push(own);

    const other = await u.doctorA.client.storage.from("reports").upload(`${CLINIC_B_ID}/${PERSON_B_ID}/x-${Date.now()}.pdf`, pdf(), { contentType: "application/pdf" });
    expect(other.error).not.toBeNull();
    const rec = await u.receptionA.client.storage.from("reports").upload(`${CLINIC_A_ID}/${PERSON_A_ID}/r-${Date.now()}.pdf`, pdf(), { contentType: "application/pdf" });
    expect(rec.error).not.toBeNull();
    const txt = await u.doctorA.client.storage.from("reports").upload(`${CLINIC_A_ID}/${PERSON_A_ID}/t-${Date.now()}.txt`, new Blob(["x"], { type: "text/plain" }), { contentType: "text/plain" });
    expect(txt.error).not.toBeNull();

    const listB = await u.doctorB.client.storage.from("reports").list(`${CLINIC_A_ID}/${PERSON_A_ID}`);
    expect(listB.data ?? []).toHaveLength(0);
    const dl = await u.doctorB.client.storage.from("reports").download(own);
    expect(dl.error).not.toBeNull();
    const signed = await u.doctorB.client.storage.from("reports").createSignedUrl(own, 60);
    expect(signed.data).toBeNull();
    const ownDl = await u.doctorA.client.storage.from("reports").download(own);
    expect(ownDl.error).toBeNull();

    const row = await u.doctorA.client.from("reports").insert({
      person_id: PERSON_A_ID, title: "Wrong folder", mime_type: "application/pdf", size_bytes: 10, storage_path: `${CLINIC_B_ID}/${PERSON_A_ID}/x.pdf`,
    }).select();
    expect(row.error?.code).toBe("23514");
    const ok = await u.doctorA.client.from("reports").insert({
      person_id: PERSON_A_ID, title: "Isolation test report", mime_type: "application/pdf", size_bytes: 24, storage_path: own,
    }).select("id").single();
    expect(ok.error).toBeNull();
    cleanup.push({ table: "reports", id: ok.data!.id });
    expect((await u.superAdmin.client.storage.from("reports").list(`${CLINIC_A_ID}/${PERSON_A_ID}`)).data ?? []).toHaveLength(0);
  });

  it("tokens follow arrival order, per clinic and day, and never change", async () => {
    const c = u.receptionA.client;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
    const a = await c.from("appointments").insert({ person_id: PERSON_A3_ID, scheduled_on: today, status: "checked_in" }).select("id, token_no").single();
    const b = await c.from("appointments").insert({ person_id: PERSON_A_ID, scheduled_on: today, status: "checked_in" }).select("id, token_no").single();
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    cleanup.push({ table: "appointments", id: a.data!.id }, { table: "appointments", id: b.data!.id });
    expect(b.data!.token_no).toBe(a.data!.token_no! + 1);
    await c.from("appointments").update({ token_no: 999, scheduled_on: "2027-02-01" }).eq("id", a.data!.id);
    const again = await service.from("appointments").select("token_no, scheduled_on").eq("id", a.data!.id).single();
    expect(again.data).toEqual({ token_no: a.data!.token_no, scheduled_on: today });
    const forged = await c.from("appointments").insert({ person_id: PERSON_A_ID, scheduled_on: today, token_no: 1 }).select("id, token_no").single();
    expect(forged.error).toBeNull();
    cleanup.push({ table: "appointments", id: forged.data!.id });
    expect(forged.data!.token_no).toBeNull();
  });

  it("cannot book another clinic's doctor", async () => {
    const { data: docB } = await service.from("staff").select("id").eq("user_id", u.doctorB.userId).single();
    const r = await u.receptionA.client.from("appointments").insert({ person_id: PERSON_A_ID, scheduled_on: "2027-01-15", doctor_id: docB!.id }).select();
    expect(r.error?.code).toBe("23514");
  });

  it("record_delivery: babies, links, EPI schedule and birth weight in one transaction; clinical staff only", async () => {
    const c = u.doctorA.client;
    const mom = await c.from("persons").insert({ family_id: FAMILY_A_ID, full_name: "Isolation Delivery Mother", sex: "female" }).select("id").single();
    cleanup.push({ table: "persons", id: mom.data!.id });
    const preg = await c.from("pregnancies").insert({ person_id: mom.data!.id, lmp: "2026-03-01" }).select("id").single();
    expect(preg.error).toBeNull();
    cleanup.push({ table: "pregnancies", id: preg.data!.id });
    const args = {
      p_pregnancy_id: preg.data!.id, p_delivered_on: "2026-12-01", p_time: null, p_mode: "c_section", p_notes: null,
      p_babies: [{ name: "Isolation Twin 1", sex: "female", birth_weight_g: 2500 }, { name: "", sex: "male", birth_weight_g: null }],
    };
    expect((await u.receptionA.client.rpc("record_delivery", args)).error?.code).toBe(RLS_DENIED);

    const { data: babies, error } = await c.rpc("record_delivery", args);
    expect(error).toBeNull();
    expect(babies).toHaveLength(2);
    const ids = babies as string[];
    const { data: rows } = await service.from("persons").select("id, clinic_id, family_id, full_name, date_of_birth").in("id", ids);
    expect(rows!.every((r) => r.clinic_id === CLINIC_A_ID && r.family_id === FAMILY_A_ID && r.date_of_birth === "2026-12-01")).toBe(true);
    expect(rows!.map((r) => r.full_name)).toContain("Baby of Isolation Delivery Mother");
    const { count: templates } = await service.from("vaccine_schedule_templates").select("id", { count: "exact", head: true })
      .eq("clinic_id", CLINIC_A_ID).eq("is_active", true).eq("is_optional", false);
    for (const id of ids) {
      const { count } = await service.from("vaccinations").select("id", { count: "exact", head: true }).eq("person_id", id);
      expect(count).toBe(templates);
      const link = await service.from("relationships").select("relation").eq("person_id", mom.data!.id).eq("relative_id", id).single();
      expect(["son", "daughter"]).toContain(link.data!.relation);
    }
    const g = await service.from("growth_records").select("weight_kg").eq("person_id", ids[0]).single();
    expect(Number(g.data!.weight_kg)).toBe(2.5);
    expect((await service.from("pregnancies").select("status").eq("id", preg.data!.id).single()).data!.status).toBe("delivered");
    expect((await c.rpc("record_delivery", args)).error).not.toBeNull();

    // clean up (children first)
    for (const id of ids) {
      await service.from("vaccinations").delete().eq("person_id", id);
      await service.from("growth_records").delete().eq("person_id", id);
      await service.from("deliveries").delete().eq("baby_id", id);
      await service.from("relationships").delete().eq("relative_id", id);
      await service.from("persons").delete().eq("id", id);
    }
  });

  it("vaccines: the front desk sees them, clinical staff record them (given_by stamped)", async () => {
    const { data: v } = await service.from("vaccinations").select("id").eq("person_id", BABY_A_ID).is("given_on", null).order("due_on").limit(1).single();
    const rec = await u.receptionA.client.from("vaccinations").update({ given_on: "2026-12-01" }).eq("id", v!.id).select();
    expect(rec.error === null ? rec.data : []).toHaveLength(0);
    const nurse = await u.nurseA.client.from("vaccinations").update({ given_on: "2026-12-01", given_by: u.doctorA.userId }).eq("id", v!.id).select("given_by").single();
    expect(nurse.error).toBeNull();
    expect(nurse.data!.given_by).toBe(u.nurseA.userId);
    await u.nurseA.client.from("vaccinations").update({ given_on: null }).eq("id", v!.id);
    expect((await service.from("vaccinations").select("given_on, given_by").eq("id", v!.id).single()).data).toEqual({ given_on: null, given_by: null });
  });

  it("vaccine schedule: only the Clinic Admin (aal2) changes it", async () => {
    expect((await u.doctorA.client.from("vaccine_schedule_templates").insert({ vaccine_name: "Doctor vaccine", offset_days: 30 })).error?.code).toBe(RLS_DENIED);
    expect((await u.adminAAal1.client.from("vaccine_schedule_templates").insert({ vaccine_name: "aal1 vaccine", offset_days: 30 })).error?.code).toBe(RLS_DENIED);
    const ok = await u.adminA.client.from("vaccine_schedule_templates").insert({ vaccine_name: "Isolation optional", offset_days: 365, is_optional: true }).select("id, clinic_id").single();
    expect(ok.error).toBeNull();
    expect(ok.data!.clinic_id).toBe(CLINIC_A_ID);
    cleanup.push({ table: "vaccine_schedule_templates", id: ok.data!.id });
  });

  it("reminders: generated per clinic, idempotent, only status can change, front desk only", async () => {
    const gen = await u.receptionA.client.rpc("generate_my_reminders");
    expect(gen.error).toBeNull();
    expect((await u.receptionA.client.rpc("generate_my_reminders")).data).toBe(0);
    for (const who of ["dispenserA", "superAdmin"] as const) {
      expect((await u[who].client.rpc("generate_my_reminders")).error?.code, who).toBe(RLS_DENIED);
    }
    const { data: mine } = await u.receptionA.client.from("reminders").select("id, kind, source_id, recipient_phone, message, clinic_id").eq("source_id", APPOINTMENT_A_ID);
    expect(mine).toHaveLength(1);
    expect(mine![0]).toMatchObject({ kind: "checkup", recipient_phone: "+923000000001", clinic_id: CLINIC_A_ID });
    expect(mine![0].message).toContain("Test Mother A");
    expect((await u.receptionB.client.from("reminders").select("id").eq("source_id", APPOINTMENT_A_ID)).data ?? []).toHaveLength(0);

    const upd = await u.receptionA.client.from("reminders").update({ status: "sent", message: "Tampered", recipient_phone: "+923009999999", sent_by: u.doctorA.userId })
      .eq("id", mine![0].id).select("status, message, recipient_phone, sent_by").single();
    expect(upd.error).toBeNull();
    expect(upd.data).toMatchObject({ status: "sent", message: mine![0].message, recipient_phone: "+923000000001", sent_by: u.receptionA.userId });
    await u.receptionA.client.from("reminders").update({ status: "pending" }).eq("id", mine![0].id);
    expect((await u.receptionA.client.from("reminders").delete().eq("id", mine![0].id).select()).data ?? []).toHaveLength(0);

    // Rescheduling removes the pending reminder for the old date; moving it back brings it back.
    const orig = (await u.receptionA.client.from("appointments").select("scheduled_on").eq("id", APPOINTMENT_A_ID).single()).data!.scheduled_on as string;
    const later = new Date(Date.parse(orig) + 5 * 86_400_000).toISOString().slice(0, 10);
    expect((await u.receptionA.client.from("appointments").update({ scheduled_on: later }).eq("id", APPOINTMENT_A_ID)).error).toBeNull();
    expect((await u.receptionA.client.rpc("generate_my_reminders")).error).toBeNull();
    expect((await u.receptionA.client.from("reminders").select("id").eq("source_id", APPOINTMENT_A_ID)).data ?? []).toHaveLength(0);
    expect((await u.receptionA.client.from("appointments").update({ scheduled_on: orig }).eq("id", APPOINTMENT_A_ID)).error).toBeNull();
    expect((await u.receptionA.client.rpc("generate_my_reminders")).data).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Weeks 9-10: billing and dispensary
// ---------------------------------------------------------------------------
describe("billing and dispensary", () => {
  const anItem = [{ name: "Test service", qty: 2, unit_price: 500 }];
  const newInvoice = async (extra: Record<string, unknown> = {}) =>
    u.receptionA.client.from("invoices").insert({ person_id: PERSON_A3_ID, items: anItem, ...extra }).select("*").single();

  it("only the front desk reads billing; only the dispensary reads stock; commissions are Clinic Admin only", async () => {
    expect((await u.receptionA.client.from("invoices").select("id")).data!.length).toBeGreaterThanOrEqual(2);
    expect((await u.adminA.client.from("invoices").select("id")).data!.length).toBeGreaterThanOrEqual(2);
    for (const who of ["doctorA", "nurseA", "dispenserA", "adminAAal1"] as const) {
      for (const t of ["invoices", "payments", "savings_plans", "packages", "referral_commissions"]) {
        expect((await u[who].client.from(t).select("id")).data ?? [], `${who} ${t}`).toHaveLength(0);
      }
    }
    expect((await u.receptionA.client.from("referral_commissions").select("id")).data ?? []).toHaveLength(0);
    expect((await u.adminA.client.from("referral_commissions").select("id")).data!.length).toBeGreaterThanOrEqual(1);
    expect((await u.dispenserA.client.from("products").select("id")).data!.length).toBeGreaterThanOrEqual(4);
    expect((await u.adminA.client.from("stock_batches").select("id")).data!.length).toBeGreaterThanOrEqual(5);
    for (const who of ["doctorA", "nurseA", "receptionA", "adminAAal1"] as const) {
      for (const t of ["products", "stock_batches", "sales", "sale_items"]) {
        expect((await u[who].client.from(t).select("id")).data ?? [], `${who} ${t}`).toHaveLength(0);
      }
    }
    expect((await u.receptionA.client.from("packages").insert({ name: "Receptionist price", price: 5 })).error?.code).toBe(RLS_DENIED);
  });

  it("invoice totals, numbers, paid amount and status are computed by the database", async () => {
    const { data: last } = await service.from("invoices").select("invoice_no").eq("clinic_id", CLINIC_A_ID).order("invoice_no", { ascending: false }).limit(1).single();
    const inv = await newInvoice({ discount: 100, subtotal: 1, total: 1, paid: 999, status: "paid", invoice_no: 1, created_by: u.doctorA.userId });
    expect(inv.error).toBeNull();
    expect(inv.data).toMatchObject({ subtotal: 1000, total: 900, paid: 0, status: "open", invoice_no: last!.invoice_no + 1, created_by: u.receptionA.userId });
    expect((await newInvoice({ items: [{ name: "Bad", qty: 0, unit_price: 5 }] })).error?.code).toBe("23514");
    expect((await newInvoice({ discount: 5000 })).error?.code).toBe("23514");
    expect((await newInvoice({ instalments: [{ due_on: "2027-01-01", amount: 400 }, { due_on: "2027-02-01", amount: 400 }] })).error?.code).toBe("23514");
    const planned = await newInvoice({ instalments: [{ due_on: "2027-01-01", amount: 400 }, { due_on: "2027-02-01", amount: 600 }] });
    expect(planned.error).toBeNull();
    // Number and patient never change.
    const upd = await u.receptionA.client.from("invoices").update({ invoice_no: 1, person_id: PERSON_A_ID }).eq("id", inv.data!.id).select("invoice_no, person_id").single();
    expect(upd.data).toMatchObject({ invoice_no: inv.data!.invoice_no, person_id: PERSON_A3_ID });
    // Cleanup: cancel (Clinic Admin, with a reason). Receptionist cannot cancel.
    expect((await u.receptionA.client.from("invoices").update({ status: "cancelled", cancelled_reason: "test" }).eq("id", inv.data!.id)).error?.code).toBe(RLS_DENIED);
    for (const id of [inv.data!.id, planned.data!.id]) {
      expect((await u.adminA.client.from("invoices").update({ status: "cancelled", cancelled_reason: "isolation test" }).eq("id", id)).error).toBeNull();
    }
    expect((await u.receptionA.client.from("invoices").delete().eq("id", inv.data!.id).select()).data ?? []).toHaveLength(0);
  });

  it("payments: no overpaying, receipts numbered, receiver stamped, never edited; only the Clinic Admin voids", async () => {
    const inv = (await newInvoice()).data!;
    const over = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, amount: 1001 });
    expect(over.error?.code).toBe("23514");
    const wrongPerson = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A_ID, invoice_id: inv.id, amount: 10 });
    expect(wrongPerson.error?.code).toBe("23503");
    const p1 = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, amount: 400, received_by: u.doctorA.userId, receipt_no: 1 })
      .select("id, receipt_no, received_by").single();
    expect(p1.error).toBeNull();
    expect(p1.data!.received_by).toBe(u.receptionA.userId);
    const p2 = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, amount: 600 }).select("id, receipt_no").single();
    expect(p2.data!.receipt_no).toBe(p1.data!.receipt_no + 1);
    expect((await service.from("invoices").select("paid, status").eq("id", inv.id).single()).data).toMatchObject({ paid: 1000, status: "paid" });
    expect((await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, amount: 1 })).error?.code).toBe("23514");

    expect((await u.receptionA.client.from("payments").update({ amount: 1 }).eq("id", p1.data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await u.receptionA.client.from("payments").update({ voided: true, voided_reason: "mistake" }).eq("id", p1.data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await u.adminA.client.from("payments").update({ voided: true }).eq("id", p1.data!.id)).error?.code).toBe("23514");
    expect((await u.receptionA.client.from("payments").delete().eq("id", p1.data!.id).select()).data ?? []).toHaveLength(0);
    // Clinic Admin voids both, then the invoice can be cancelled.
    for (const p of [p1.data!, p2.data!]) {
      const v = await u.adminA.client.from("payments").update({ voided: true, voided_reason: "isolation test", amount: 1 }).eq("id", p.id).select("voided, amount, voided_by").single();
      expect(v.error).toBeNull();
      expect(v.data!.voided_by).toBe(u.adminA.userId);
      expect(v.data!.amount).toBeGreaterThan(1);
    }
    expect((await service.from("invoices").select("paid, status").eq("id", inv.id).single()).data).toMatchObject({ paid: 0, status: "open" });
    expect((await u.adminA.client.from("payments").update({ voided: false }).eq("id", p1.data!.id)).error?.code).toBe("23514");
    expect((await u.adminA.client.from("invoices").update({ status: "cancelled", cancelled_reason: "isolation test" }).eq("id", inv.id)).error).toBeNull();
    expect((await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, amount: 1 })).error?.code).toBe("23514");
  });

  it("savings: deposits add up, only what was saved can pay the same patient's invoice, used deposits cannot be voided", async () => {
    const plan = (await u.receptionA.client.from("savings_plans").insert({ person_id: PERSON_A3_ID, target_amount: 5000, monthly_amount: 1000 }).select("id").single()).data!;
    const dep = (await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, savings_plan_id: plan.id, amount: 700 }).select("id").single()).data!;
    const inv = (await newInvoice()).data!;
    const tooMuch = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, savings_plan_id: plan.id, amount: 701, method: "savings" });
    expect(tooMuch.error?.code).toBe("23514");
    const notMarked = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, savings_plan_id: plan.id, amount: 100, method: "cash" });
    expect(notMarked.error?.code).toBe("23514");
    const otherPatient = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A_ID, invoice_id: INVOICE_A_ID, savings_plan_id: plan.id, amount: 100, method: "savings" });
    expect(otherPatient.error?.code).toBe("23503");
    const move = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, invoice_id: inv.id, savings_plan_id: plan.id, amount: 700, method: "savings" }).select("id").single();
    expect(move.error).toBeNull();
    expect((await service.from("invoices").select("paid").eq("id", inv.id).single()).data!.paid).toBe(700);
    expect((await u.adminA.client.from("payments").update({ voided: true, voided_reason: "test" }).eq("id", dep.id)).error?.code).toBe("23514");
    // Undo: void the transfer, then the deposit; cancel the invoice and close the plan.
    expect((await u.adminA.client.from("payments").update({ voided: true, voided_reason: "isolation test" }).eq("id", move.data!.id)).error).toBeNull();
    expect((await u.adminA.client.from("payments").update({ voided: true, voided_reason: "isolation test" }).eq("id", dep.id)).error).toBeNull();
    expect((await u.adminA.client.from("invoices").update({ status: "cancelled", cancelled_reason: "isolation test" }).eq("id", inv.id)).error).toBeNull();
    expect((await u.receptionA.client.from("savings_plans").update({ status: "closed" }).eq("id", plan.id)).error).toBeNull();
    expect((await u.receptionA.client.from("savings_plans").update({ status: "active" }).eq("id", plan.id)).error?.code).toBe("23514");
    expect((await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, savings_plan_id: plan.id, amount: 10 })).error?.code).toBe("23514");
  });

  it("only the Clinic Admin closes a savings plan that still holds money (refund)", async () => {
    const plan = (await u.receptionA.client.from("savings_plans").insert({ person_id: PERSON_A3_ID, target_amount: 5000, monthly_amount: 1000 }).select("id").single()).data!;
    expect((await u.receptionA.client.from("payments").insert({ person_id: PERSON_A3_ID, savings_plan_id: plan.id, amount: 300 })).error).toBeNull();
    expect((await u.receptionA.client.from("savings_plans").update({ status: "closed" }).eq("id", plan.id)).error?.code).toBe(RLS_DENIED);
    expect((await u.adminA.client.from("savings_plans").update({ status: "closed" }).eq("id", plan.id)).error).toBeNull();
  });

  it("a clinic on the Basic plan has no billing or dispensary, even through the API", async () => {
    await service.from("subscriptions").update({ plan: "basic" }).eq("clinic_id", CLINIC_B_ID);
    try {
      expect((await u.receptionB.client.rpc("my_clinic_features")).data).toEqual({ pro: false });
      expect((await u.receptionB.client.from("invoices").select("id")).data ?? []).toHaveLength(0);
      const ins = await u.receptionB.client.from("invoices").insert({ person_id: PERSON_B_ID, items: anItem });
      expect(ins.error?.code).toBe(RLS_DENIED);
      expect((await u.adminB.client.from("products").select("id")).data ?? []).toHaveLength(0);
      expect((await u.adminB.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_B_ID, qty: 1 }] })).error?.code).toBe(RLS_DENIED);
    } finally {
      await service.from("subscriptions").update({ plan: "pro" }).eq("clinic_id", CLINIC_B_ID);
    }
    expect((await u.receptionB.client.rpc("my_clinic_features")).data).toEqual({ pro: true });
  });

  it("record_sale: dispensary only, own products, earliest unexpired batch, prices from the list, all or nothing", async () => {
    const batches = async () => (await service.from("stock_batches").select("batch_no, qty_left").eq("product_id", PRODUCT_A_IDS[2]).order("batch_no")).data!;
    const before = await batches();
    expect((await u.receptionA.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_A_IDS[2], qty: 1 }] })).error?.code).toBe(RLS_DENIED);
    expect((await u.dispenserA.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_B_ID, qty: 1 }] })).error?.code).toBe("23503");
    // Not enough unexpired stock (the expired batch is never used): nothing changes.
    const short = await u.dispenserA.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_A_IDS[0], qty: 2 }, { product_id: PRODUCT_A_IDS[2], qty: 120 }] });
    expect(short.error?.code).toBe("23514");
    expect(await batches()).toEqual(before);
    expect((await service.from("stock_batches").select("qty_left").eq("product_id", PRODUCT_A_IDS[0]).single()).data!.qty_left).toBe(500);

    const sale = await u.dispenserA.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_A_IDS[2], qty: 5 }], p_discount: 2, p_customer_name: "Fake customer" });
    expect(sale.error).toBeNull();
    const { data: s } = await u.dispenserA.client.from("sales").select("total, subtotal, discount, sold_by, clinic_id").eq("id", sale.data).single();
    expect(s).toMatchObject({ subtotal: 30, discount: 2, total: 28, sold_by: u.dispenserA.userId, clinic_id: CLINIC_A_ID });
    const after = await batches();
    expect(after.find((b) => b.batch_no === "CA-090")!.qty_left).toBe(before.find((b) => b.batch_no === "CA-090")!.qty_left - 5);
    expect(after.find((b) => b.batch_no === "CA-050")!.qty_left).toBe(40);
    expect((await u.dispenserA.client.rpc("record_sale", { p_items: [{ product_id: PRODUCT_A_IDS[2], qty: 1 }], p_discount: 50 })).error?.code).toBe("23514");

    // Sales are written only by the function; voiding is Clinic Admin only and returns the stock.
    expect((await u.dispenserA.client.from("sales").update({ total: 0 }).eq("id", sale.data).select()).data ?? []).toHaveLength(0);
    expect((await u.dispenserA.client.rpc("void_sale", { p_sale: sale.data, p_reason: "test" })).error?.code).toBe(RLS_DENIED);
    expect((await u.adminB.client.rpc("void_sale", { p_sale: sale.data, p_reason: "test" })).error?.code).toBe("23503");
    expect((await u.adminA.client.rpc("void_sale", { p_sale: sale.data, p_reason: "isolation test" })).error).toBeNull();
    expect(await batches()).toEqual(before);
    expect((await u.adminA.client.rpc("void_sale", { p_sale: sale.data, p_reason: "again" })).error?.code).toBe("23514");
  });

  it("stock corrections need a reason; the received quantity and product never change", async () => {
    const { data: b } = await service.from("stock_batches").select("id, qty_left").eq("product_id", PRODUCT_A_IDS[3]).single();
    const c = u.dispenserA.client;
    expect((await c.from("stock_batches").update({ qty_left: b!.qty_left - 1 }).eq("id", b!.id)).error?.code).toBe("23514");
    expect((await c.from("stock_batches").update({ qty_received: 999 }).eq("id", b!.id)).error?.code).toBe("23514");
    const ok = await c.from("stock_batches").update({ qty_left: b!.qty_left - 1, adjust_reason: `Damaged bottle ${Date.now()}`, product_id: PRODUCT_A_IDS[0] })
      .eq("id", b!.id).select("qty_left, product_id").single();
    expect(ok.data).toMatchObject({ qty_left: b!.qty_left - 1, product_id: PRODUCT_A_IDS[3] });
    expect((await c.from("stock_batches").update({ qty_left: 9999, adjust_reason: "Recount high" }).eq("id", b!.id)).error?.code).toBe("23514");
    await service.from("stock_batches").update({ qty_left: b!.qty_left }).eq("id", b!.id);
    // A received batch starts full whatever the client sends.
    const nb = await c.from("stock_batches").insert({ product_id: PRODUCT_A_IDS[3], batch_no: "TEST-1", expiry_on: "2030-01-01", qty_received: 10, qty_left: 3 }).select("id, qty_left").single();
    expect(nb.data!.qty_left).toBe(10);
    await service.from("stock_batches").delete().eq("id", nb.data!.id);
  });

  it("instalment reminders are prepared the day before and disappear once paid", async () => {
    await u.receptionA.client.rpc("generate_my_reminders");
    const rem = async () => (await u.receptionA.client.from("reminders").select("id, kind, message, status").eq("source_id", INVOICE_A_ID).eq("status", "pending")).data ?? [];
    const before = await rem();
    expect(before).toHaveLength(1);
    expect(before[0].kind).toBe("payment");
    expect(before[0].message).toContain("Rs. 20,000");
    expect((await u.receptionB.client.from("reminders").select("id").eq("source_id", INVOICE_A_ID)).data ?? []).toHaveLength(0);
    const pay = await u.receptionA.client.from("payments").insert({ person_id: PERSON_A_ID, invoice_id: INVOICE_A_ID, amount: 20000 }).select("id").single();
    expect(pay.error).toBeNull();
    await u.receptionA.client.rpc("generate_my_reminders");
    expect(await rem()).toHaveLength(0);
    await u.adminA.client.from("payments").update({ voided: true, voided_reason: "isolation test" }).eq("id", pay.data!.id);
    expect((await u.receptionA.client.rpc("generate_my_reminders")).data).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Week 11: reports (invoker function; RLS decides what is summed)
// ---------------------------------------------------------------------------
describe("reports", () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  type Row = { billing: number; dispensary: number };
  const totals = (rows: Row[] | null) => ({
    billing: (rows ?? []).reduce((s, r) => s + Number(r.billing), 0),
    dispensary: (rows ?? []).reduce((s, r) => s + Number(r.dispensary), 0),
  });
  async function truth(clinicId: string) {
    const pays = (await service.from("payments").select("amount").eq("clinic_id", clinicId).eq("voided", false).neq("method", "savings").gte("paid_on", from)).data ?? [];
    const sales = (await service.from("sales").select("total").eq("clinic_id", clinicId).eq("status", "completed")).data ?? [];
    return { billing: pays.reduce((s, p) => s + p.amount, 0), dispensary: sales.reduce((s, x) => s + Number(x.total), 0) };
  }

  it("each Clinic Admin sums only their own clinic's income, exactly", async () => {
    const a = await u.adminA.client.rpc("report_income", { p_from: from, p_to: today });
    expect(a.error).toBeNull();
    expect(totals(a.data)).toEqual(await truth(CLINIC_A_ID));
    expect(totals(a.data).billing).toBeGreaterThan(0);
    const b = await u.adminB.client.rpc("report_income", { p_from: from, p_to: today });
    expect(b.error).toBeNull();
    expect(totals(b.data)).toEqual(await truth(CLINIC_B_ID));
  });

  it("roles without the underlying data, the super admin and anonymous callers get nothing", async () => {
    for (const who of ["doctorA", "nurseA", "adminAAal1", "superAdmin", "doctorB"] as const) {
      const r = await u[who].client.rpc("report_income", { p_from: from, p_to: today });
      expect(r.error, who).toBeNull();
      expect(totals(r.data), who).toEqual({ billing: 0, dispensary: 0 });
    }
    // Receptionist sees billing only (as on the billing page); dispenser sees sales only.
    const rec = totals((await u.receptionA.client.rpc("report_income", { p_from: from, p_to: today })).data);
    expect(rec.dispensary).toBe(0);
    const disp = totals((await u.dispenserA.client.rpc("report_income", { p_from: from, p_to: today })).data);
    expect(disp.billing).toBe(0);
    expect((await anonClient().rpc("report_income", { p_from: from, p_to: today })).error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Ultrasound reports and the new roles (sonographer, pharmacist, cashier, assistant)
// ---------------------------------------------------------------------------
describe("ultrasound reports: roles, lock and addenda", () => {
  const created: string[] = [];
  const newDraft = async (who: keyof Users) => {
    const r = await u[who].client.from("ultrasound_reports")
      .insert({ person_id: PERSON_A_ID, study_type: "obstetric", findings: "Fake test findings" }).select("id, status, report_no").single();
    if (r.data) created.push(r.data.id);
    return r;
  };

  it("doctor, sonographer, assistant and Clinic Admin (aal2) can enter a draft; it is always a draft", async () => {
    for (const who of ["doctorA", "sonographerA", "assistantA", "adminA"] as const) {
      const forged = await u[who].client.from("ultrasound_reports")
        .insert({ person_id: PERSON_A_ID, impression: "x", status: "finalized", finalized_at: new Date().toISOString() }).select("id, status, finalized_at").single();
      expect(forged.error, who).toBeNull();
      created.push(forged.data!.id);
      expect(forged.data).toMatchObject({ status: "draft", finalized_at: null });
    }
  });

  it("nurse reads reports but cannot write; reception, cashier, pharmacist, dispenser and aal1 admin see nothing", async () => {
    expect((await u.nurseA.client.from("ultrasound_reports").select("id").eq("id", ULTRASOUND_A_ID)).data).toHaveLength(1);
    expect((await newDraft("nurseA")).error?.code).toBe(RLS_DENIED);
    const upd = await u.nurseA.client.from("ultrasound_reports").update({ findings: "Hacked" }).eq("clinic_id", CLINIC_A_ID).select();
    expect(upd.error === null ? upd.data : []).toHaveLength(0);
    for (const who of ["receptionA", "cashierA", "pharmacistA", "dispenserA", "adminAAal1"] as const) {
      for (const t of ["ultrasound_reports", "ultrasound_addenda"]) {
        expect((await u[who].client.from(t).select("id")).data ?? [], `${who} ${t}`).toHaveLength(0);
      }
      expect((await newDraft(who)).error?.code, who).toBe(RLS_DENIED);
    }
  });

  it("an assistant cannot finalize; a sonographer can, and the impression is required", async () => {
    const { data: d } = await newDraft("assistantA");
    const byAssistant = await u.assistantA.client.from("ultrasound_reports").update({ status: "finalized", impression: "Fine" }).eq("id", d!.id).select();
    expect(byAssistant.error?.code).toBe(RLS_DENIED);
    const noImpression = await u.sonographerA.client.from("ultrasound_reports").update({ status: "finalized" }).eq("id", d!.id).select();
    expect(noImpression.error?.code).toBe("23514");
    const ok = await u.sonographerA.client.from("ultrasound_reports").update({ status: "finalized", impression: "Fake: normal" }).eq("id", d!.id).select("status, finalized_by").single();
    expect(ok.data).toMatchObject({ status: "finalized", finalized_by: u.sonographerA.userId });
  });

  it("a finalized report is locked: no edits, no going back to draft, no delete", async () => {
    const c = u.doctorA.client;
    expect((await c.from("ultrasound_reports").update({ impression: "Changed" }).eq("id", ULTRASOUND_A_ID).select()).error?.code).toBe("23514");
    expect((await c.from("ultrasound_reports").update({ status: "draft" }).eq("id", ULTRASOUND_A_ID).select()).error?.code).toBe("23514");
    const del = await u.adminA.client.from("ultrasound_reports").delete().eq("id", ULTRASOUND_A_ID).select();
    expect(del.error === null ? del.data : []).toHaveLength(0);
    // Even the secret key cannot rewrite a finalized report.
    expect((await service.from("ultrasound_reports").update({ impression: "Changed" }).eq("id", ULTRASOUND_A_ID)).error?.code).toBe("23514");
  });

  it("a draft cannot be shared; sharing a finalized report marks it delivered", async () => {
    const { data: d } = await newDraft("doctorA");
    const early = await u.doctorA.client.from("ultrasound_reports")
      .update({ status: "delivered", share_token_hash: "a".repeat(64), share_expires_at: new Date(Date.now() + 86_400_000).toISOString() }).eq("id", d!.id).select();
    expect(early.error?.code).toBe("23514");
    await u.doctorA.client.from("ultrasound_reports").update({ status: "finalized", impression: "Fake: ok" }).eq("id", d!.id);
    const hash = crypto.randomUUID().replace(/-/g, "").padEnd(64, "0");
    const shared = await u.doctorA.client.from("ultrasound_reports")
      .update({ status: "delivered", share_token_hash: hash, share_expires_at: new Date(Date.now() + 86_400_000).toISOString() }).eq("id", d!.id)
      .select("status, delivered_at").single();
    expect(shared.data?.status).toBe("delivered");
    expect(shared.data?.delivered_at).not.toBeNull();
  });

  it("addenda: only on finalized reports, author stamped, never edited or removed", async () => {
    const { data: d } = await newDraft("doctorA");
    expect((await u.doctorA.client.from("ultrasound_addenda").insert({ report_id: d!.id, note: "Too early" })).error?.code).toBe("23514");
    const add = await u.assistantA.client.from("ultrasound_addenda")
      .insert({ report_id: ULTRASOUND_A_ID, note: "Fake test addendum", created_by: u.doctorA.userId }).select("id, created_by").single();
    expect(add.error).toBeNull();
    expect(add.data!.created_by).toBe(u.assistantA.userId);
    expect((await u.adminA.client.from("ultrasound_addenda").update({ note: "Hacked" }).eq("id", add.data!.id).select()).data ?? []).toHaveLength(0);
    expect((await service.from("ultrasound_addenda").update({ note: "Hacked" }).eq("id", add.data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await service.from("ultrasound_addenda").delete().eq("id", add.data!.id)).error?.code).toBe(RLS_DENIED);
  });

  it("a report cannot point at another clinic's patient or pregnancy", async () => {
    const r1 = await u.doctorA.client.from("ultrasound_reports").insert({ person_id: PERSON_B_ID }).select();
    expect(["23503", RLS_DENIED]).toContain(r1.error?.code);
    const r2 = await u.doctorA.client.from("ultrasound_reports").insert({ person_id: PERSON_A_ID, pregnancy_id: PREGNANCY_B_ID }).select();
    expect(["23503", RLS_DENIED]).toContain(r2.error?.code);
  });

  it("new roles get only their own area", async () => {
    // Cashier: billing yes (Pro clinic), clinical no.
    expect((await u.cashierA.client.from("invoices").select("id")).data!.length).toBeGreaterThan(0);
    expect((await u.cashierA.client.from("pregnancies").select("id")).data ?? []).toHaveLength(0);
    expect((await u.cashierA.client.from("products").select("id")).data ?? []).toHaveLength(0);
    // Pharmacist: dispensary yes, billing and clinical no.
    expect((await u.pharmacistA.client.from("products").select("id")).data!.length).toBeGreaterThan(0);
    expect((await u.pharmacistA.client.from("invoices").select("id")).data ?? []).toHaveLength(0);
    expect((await u.pharmacistA.client.from("pregnancies").select("id")).data ?? []).toHaveLength(0);
    // Sonographer and assistant: clinical yes, dispensary no.
    for (const who of ["sonographerA", "assistantA"] as const) {
      expect((await u[who].client.from("pregnancies").select("id")).data!.length, who).toBeGreaterThan(0);
      expect((await u[who].client.from("products").select("id")).data ?? [], who).toHaveLength(0);
    }
    // None of them can manage staff.
    for (const who of ["sonographerA", "pharmacistA", "cashierA", "assistantA"] as const) {
      const r = await u[who].client.from("staff").update({ role: "clinic_admin" }).eq("user_id", u[who].userId).select();
      expect(r.error === null ? r.data : [], who).toHaveLength(0);
    }
  });

  afterAll(async () => {
    // Clean up the test's own reports (secret key, clinic A only). None of them has an addendum.
    if (created.length) await service.from("ultrasound_reports").delete().in("id", created).eq("clinic_id", CLINIC_A_ID);
  });
});
