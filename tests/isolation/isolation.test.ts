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
  PREGNANCY_A_ID,
} from "../../scripts/lib/fixtures";
import { anonClient, RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

const CLINIC_TABLES = [
  "staff", "audit_log", "families", "persons", "relationships", "medical_history", "consents", "pregnancies",
] as const; // carry clinic_id; no platform-admin policy
const PLATFORM_TABLES = ["clinics", "subscriptions", "platform_admins", "platform_audit_log"] as const;
const ALL_TABLES = [...CLINIC_TABLES, ...PLATFORM_TABLES];

type Users = Record<
  "superAdmin" | "superAdminAal1" | "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "nurseA" | "dispenserA" | "adminB" | "doctorB" | "receptionB",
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
  subscriptions: { plan: "premium" },
  staff: { name: "Hacked" },
  audit_log: { action: "tampered" },
  families: { family_name: "Hacked" },
  persons: { full_name: "Hacked" },
  relationships: { relation: "other" },
  medical_history: { details: "Hacked" },
  consents: { granted: false },
  pregnancies: { risk_notes: "Hacked" },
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
