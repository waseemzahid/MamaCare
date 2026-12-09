/** Week 18: blood donor ready list and the risk_overview() function. FAKE data only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CLINIC_A_ID, CLINIC_B_ID, PERSON_A_HUSBAND_ID, PERSON_A_ID, PERSON_B_ID, PREGNANCY_A_ID, PREGNANCY_B_ID,
} from "../../scripts/lib/fixtures";
import { RLS_DENIED, anonClient, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "superAdmin" | "adminA" | "adminAAal1" | "doctorA" | "nurseA" | "receptionA" | "cashierA" | "dispenserA" | "adminB" | "doctorB";
let u: Record<Who, SignedIn>;
const made: string[] = [];

beforeAll(async () => {
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    nurseA: await signIn("nurse.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    dispenserA: await signIn("dispenser.a@mamacare.test"),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
});
afterAll(async () => {
  if (made.length) await service.from("blood_donors").delete().eq("clinic_id", CLINIC_A_ID).in("id", made);
});

describe("blood donors", () => {
  it("clinical staff of the clinic read them; other roles, the super admin and a session without the login code do not", async () => {
    for (const who of ["adminA", "doctorA", "nurseA"] as const) {
      const rows = (await u[who].client.from("blood_donors").select("clinic_id")).data ?? [];
      expect(rows.length, who).toBeGreaterThan(0);
      expect(rows.every((r) => r.clinic_id === CLINIC_A_ID), who).toBe(true);
    }
    for (const who of ["superAdmin", "adminAAal1", "receptionA", "cashierA", "dispenserA"] as const) {
      expect((await u[who].client.from("blood_donors").select("id")).data ?? [], who).toHaveLength(0);
      const add = await u[who].client.from("blood_donors").insert({ clinic_id: CLINIC_A_ID, pregnancy_id: PREGNANCY_A_ID, full_name: "Fake Forged" });
      expect(add.error?.code, who).toBe(RLS_DENIED);
    }
    const b = (await u.doctorB.client.from("blood_donors").select("clinic_id")).data ?? [];
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((r) => r.clinic_id === CLINIC_B_ID)).toBe(true);
  });

  it("cannot be attached to another clinic's pregnancy or patient", async () => {
    const c = u.doctorA.client;
    const otherPreg = await c.from("blood_donors").insert({ pregnancy_id: PREGNANCY_B_ID, full_name: "Fake Cross" });
    expect(otherPreg.error).not.toBeNull();
    const otherPerson = await c.from("blood_donors").insert({ pregnancy_id: PREGNANCY_A_ID, person_id: PERSON_B_ID, full_name: "Fake Cross" });
    expect(otherPerson.error).not.toBeNull();
    const forgedClinic = await c.from("blood_donors").insert({ clinic_id: CLINIC_B_ID, pregnancy_id: PREGNANCY_B_ID, full_name: "Fake Cross" });
    expect(forgedClinic.error?.code).toBe(RLS_DENIED);
    expect((await service.from("blood_donors").select("id").eq("full_name", "Fake Cross")).data).toHaveLength(0);
  });

  it("a doctor adds, updates and removes a donor; the record and who added it cannot be moved", async () => {
    const c = u.doctorA.client;
    const { data, error } = await c.from("blood_donors")
      .insert({ pregnancy_id: PREGNANCY_A_ID, full_name: "  Fake Donor Cousin ", phone: "+923000000031", blood_group: "O-", created_by: u.adminA.userId })
      .select("id, clinic_id, created_by, full_name").single();
    expect(error).toBeNull();
    made.push(data!.id);
    expect(data).toMatchObject({ clinic_id: CLINIC_A_ID, created_by: u.doctorA.userId, full_name: "Fake Donor Cousin" });
    expect((await c.from("blood_donors").update({ status: "confirmed" }).eq("id", data!.id)).error).toBeNull();
    expect((await c.from("blood_donors").update({ pregnancy_id: "9a000000-0000-4000-8000-0000000000a2" }).eq("id", data!.id)).error?.code).toBe("23514");
    expect((await c.from("blood_donors").insert({ pregnancy_id: PREGNANCY_A_ID, full_name: "Fake", phone: "12345" })).error).not.toBeNull();
    // The same family member is listed once (seed lists the husband already).
    expect((await c.from("blood_donors").insert({ pregnancy_id: PREGNANCY_A_ID, person_id: PERSON_A_HUSBAND_ID, full_name: "Test Father A" })).error?.code).toBe("23505");
    // Another clinic cannot touch it.
    expect((await u.doctorB.client.from("blood_donors").update({ status: "unavailable" }).eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await u.adminB.client.from("blood_donors").delete().eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await c.from("blood_donors").delete().eq("id", data!.id).select()).data).toHaveLength(1);
    const audit = await service.from("audit_log").select("action").eq("clinic_id", CLINIC_A_ID).eq("record_ref", `blood_donors:${data!.id}`);
    expect((audit.data ?? []).map((a) => a.action).sort()).toEqual(["blood_donors.delete", "blood_donors.insert", "blood_donors.update"]);
  });
});

describe("risk_overview()", () => {
  type Row = { id: string; person_id: string; thalassemia: string; husband: { id: string; thalassemia: string } | null; visits: unknown[]; donors_ready: number };

  it("returns only the caller's own clinic's active pregnancies", async () => {
    for (const [who, clinicId] of [["doctorA", CLINIC_A_ID], ["adminA", CLINIC_A_ID], ["doctorB", CLINIC_B_ID], ["adminB", CLINIC_B_ID]] as const) {
      const { data, error } = await u[who].client.rpc("risk_overview");
      expect(error, who).toBeNull();
      const expected = (await service.from("pregnancies").select("id").eq("clinic_id", clinicId).eq("status", "active")).data!.map((p) => p.id).sort();
      expect((data as Row[]).map((r) => r.id).sort(), who).toEqual(expected);
    }
  });

  it("brings the carrier husband, last visits and ready donors for the seeded couple", async () => {
    const rows = (await u.doctorA.client.rpc("risk_overview", { p_pregnancy: PREGNANCY_A_ID })).data as Row[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ person_id: PERSON_A_ID, thalassemia: "carrier", husband: { id: PERSON_A_HUSBAND_ID, thalassemia: "carrier" } });
    expect(rows[0].visits.length).toBeGreaterThan(0);
    expect(rows[0].visits.length).toBeLessThanOrEqual(3);
    expect(rows[0].donors_ready).toBeGreaterThanOrEqual(1);
  });

  it("gives nothing for another clinic's pregnancy, to non-clinical roles, the super admin or without the login code", async () => {
    expect((await u.doctorA.client.rpc("risk_overview", { p_pregnancy: PREGNANCY_B_ID })).data).toEqual([]);
    expect((await u.doctorB.client.rpc("risk_overview", { p_pregnancy: PREGNANCY_A_ID })).data).toEqual([]);
    for (const who of ["receptionA", "cashierA", "dispenserA", "superAdmin", "adminAAal1"] as const) {
      expect((await u[who].client.rpc("risk_overview")).data, who).toEqual([]);
    }
    expect((await anonClient().rpc("risk_overview")).error).not.toBeNull();
  });
});
