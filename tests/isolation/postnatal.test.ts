/** Week 19: live delivery updates, postnatal visits, mood screening (EPDS), postnatal reminders. FAKE data only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CLINIC_A_ID, CLINIC_B_ID, MOOD_A_ID, MOOD_B_ID, PERSON_A4_ID, PERSON_A_ID, PERSON_B2_ID, PERSON_B_ID,
  POSTNATAL_A_ID, POSTNATAL_B_ID, PREGNANCY_A4_ID, PREGNANCY_A_ID, PREGNANCY_B2_ID, PREGNANCY_B_ID,
} from "../../scripts/lib/fixtures";
import { RLS_DENIED, anonClient, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "superAdmin" | "adminA" | "adminAAal1" | "doctorA" | "nurseA" | "assistantA" | "sonographerA" | "receptionA" | "cashierA" | "dispenserA" | "adminB" | "doctorB";
let u: Record<Who, SignedIn>;
const made: Record<"delivery_updates" | "postnatal_visits" | "mood_screenings", string[]> = { delivery_updates: [], postnatal_visits: [], mood_screenings: [] };
const pkToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    nurseA: await signIn("nurse.a@mamacare.test"),
    assistantA: await signIn("assistant.a@mamacare.test"),
    sonographerA: await signIn("sonographer.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    dispenserA: await signIn("dispenser.a@mamacare.test"),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
});
afterAll(async () => {
  for (const [t, ids] of Object.entries(made)) if (ids.length) await service.from(t).delete().eq("clinic_id", CLINIC_A_ID).in("id", ids);
  await service.from("messages").delete().eq("clinic_id", CLINIC_A_ID).in("body", ["Fake hello", "Fake reply"]);
});

describe("delivery updates", () => {
  it("clinical staff of the clinic read them; other roles, the super admin and a session without the login code do not", async () => {
    for (const who of ["adminA", "doctorA", "nurseA", "assistantA"] as const) {
      const rows = (await u[who].client.from("delivery_updates").select("clinic_id")).data ?? [];
      expect(rows.length, who).toBeGreaterThan(0);
      expect(rows.every((r) => r.clinic_id === CLINIC_A_ID), who).toBe(true);
    }
    for (const who of ["superAdmin", "adminAAal1", "receptionA", "cashierA", "dispenserA"] as const) {
      expect((await u[who].client.from("delivery_updates").select("id")).data ?? [], who).toHaveLength(0);
      const add = await u[who].client.from("delivery_updates").insert({ pregnancy_id: PREGNANCY_A_ID, mother_id: PERSON_A_ID, stage: "admitted" });
      expect(add.error?.code, who).toBe(RLS_DENIED);
    }
    const b = (await u.doctorB.client.from("delivery_updates").select("clinic_id")).data ?? [];
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((r) => r.clinic_id === CLINIC_B_ID)).toBe(true);
  });

  it("a nurse sends one for a labouring mother; who sent it is fixed; it cannot be edited or deleted", async () => {
    const c = u.nurseA.client;
    const { data, error } = await c.from("delivery_updates")
      .insert({ pregnancy_id: PREGNANCY_A_ID, mother_id: PERSON_A_ID, stage: "in_labour", sent_by: u.doctorA.userId })
      .select("id, clinic_id, sent_by, stage").single();
    expect(error).toBeNull();
    made.delivery_updates.push(data!.id);
    expect(data).toMatchObject({ clinic_id: CLINIC_A_ID, sent_by: u.nurseA.userId, stage: "in_labour" });
    expect((await c.from("delivery_updates").update({ stage: "delivered" }).eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await c.from("delivery_updates").delete().eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await service.from("delivery_updates").select("stage").eq("id", data!.id).single()).data?.stage).toBe("in_labour");
  });

  it("only during the delivery or the day after, and never for another clinic's mother", async () => {
    const c = u.doctorA.client;
    // A4 delivered weeks ago.
    expect((await c.from("delivery_updates").insert({ pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, stage: "delivered" })).error?.code).toBe("23514");
    // Another clinic's pregnancy, with or without a forged clinic_id.
    expect((await c.from("delivery_updates").insert({ pregnancy_id: PREGNANCY_B_ID, mother_id: PERSON_B_ID, stage: "admitted" })).error).not.toBeNull();
    expect((await c.from("delivery_updates").insert({ clinic_id: CLINIC_B_ID, pregnancy_id: PREGNANCY_B_ID, mother_id: PERSON_B_ID, stage: "admitted" })).error?.code).toBe(RLS_DENIED);
    // The mother must be the pregnancy's own patient.
    expect((await c.from("delivery_updates").insert({ pregnancy_id: PREGNANCY_A_ID, mother_id: PERSON_A4_ID, stage: "admitted" })).error).not.toBeNull();
  });

  it("a staff reply can never claim to belong to a delivery update", async () => {
    const { data: upd } = await service.from("delivery_updates").select("id").eq("clinic_id", CLINIC_A_ID).limit(1).single();
    // Give the fake mother a fresh incoming message so a staff reply is allowed (24-hour window).
    const phone = "+923000000001";
    const { data: inbound } = await service.from("messages")
      .insert({ clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, phone, direction: "in", source: "patient", status: "received", body: "Fake hello" }).select("id").single();
    const { data: reply, error } = await u.nurseA.client.from("messages")
      .insert({ clinic_id: CLINIC_A_ID, phone, body: "Fake reply", delivery_update_id: upd!.id }).select("id, delivery_update_id, source").single();
    expect(error).toBeNull();
    expect(reply).toMatchObject({ delivery_update_id: null, source: "staff" });
    expect(inbound).not.toBeNull();
  });
});

describe("postnatal visits", () => {
  it("clinical staff of the clinic read them; others do not", async () => {
    for (const who of ["adminA", "doctorA", "nurseA", "assistantA", "sonographerA"] as const) {
      const ids = ((await u[who].client.from("postnatal_visits").select("id, clinic_id")).data ?? []);
      expect(ids.map((r) => r.id), who).toContain(POSTNATAL_A_ID);
      expect(ids.every((r) => r.clinic_id === CLINIC_A_ID), who).toBe(true);
    }
    for (const who of ["superAdmin", "adminAAal1", "receptionA", "cashierA", "dispenserA"] as const) {
      expect((await u[who].client.from("postnatal_visits").select("id")).data ?? [], who).toHaveLength(0);
    }
    expect(((await u.doctorB.client.from("postnatal_visits").select("id")).data ?? []).map((r) => r.id)).toEqual([POSTNATAL_B_ID]);
  });

  it("a doctor records one after the delivery; family planning only with her consent; the visit cannot be moved", async () => {
    const c = u.doctorA.client;
    const { data: preg } = await service.from("pregnancies").select("ended_on").eq("id", PREGNANCY_A4_ID).single();
    const { data, error } = await c.from("postnatal_visits").insert({
      pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, visit_date: addDays(preg!.ended_on, 10), contact: "week2",
      bp_systolic: 146, bp_diastolic: 94, fp_consent: false, fp_method: "pills", notes: "  Fake  ", recorded_by: u.adminA.userId,
    }).select("id, recorded_by, fp_method, notes").single();
    expect(error).toBeNull();
    made.postnatal_visits.push(data!.id);
    expect(data).toMatchObject({ recorded_by: u.doctorA.userId, fp_method: null, notes: "Fake" });
    // The database refuses a method without consent written directly.
    expect((await c.from("postnatal_visits").update({ fp_method: "iud" }).eq("id", data!.id).select("fp_method").single()).data?.fp_method).toBeNull();
    expect((await c.from("postnatal_visits").update({ fp_consent: true, fp_method: "iud" }).eq("id", data!.id).select("fp_method").single()).data?.fp_method).toBe("iud");
    expect((await c.from("postnatal_visits").update({ pregnancy_id: PREGNANCY_A_ID }).eq("id", data!.id)).error?.code).toBe("23514");
    // Before the delivery, or for a pregnancy that is still active: refused.
    expect((await c.from("postnatal_visits").insert({ pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, visit_date: addDays(preg!.ended_on, -1), contact: "other" })).error?.code).toBe("23514");
    expect((await c.from("postnatal_visits").insert({ pregnancy_id: PREGNANCY_A_ID, mother_id: PERSON_A_ID, contact: "other" })).error?.code).toBe("23514");
    // No deletes; another clinic cannot touch it.
    expect((await c.from("postnatal_visits").delete().eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await u.doctorB.client.from("postnatal_visits").update({ notes: "Hacked" }).eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await u.doctorB.client.from("postnatal_visits").insert({ pregnancy_id: PREGNANCY_A4_ID, mother_id: PERSON_A4_ID, contact: "other" })).error).not.toBeNull();
    const audit = await service.from("audit_log").select("action").eq("clinic_id", CLINIC_A_ID).eq("record_ref", `postnatal_visits:${data!.id}`);
    expect((audit.data ?? []).map((a) => a.action)).toContain("postnatal_visits.insert");
  });
});

describe("mood screenings (EPDS)", () => {
  it("only the Clinic Admin with the login code, doctors and nurses see them", async () => {
    for (const who of ["adminA", "doctorA", "nurseA"] as const) {
      const ids = ((await u[who].client.from("mood_screenings").select("id, clinic_id")).data ?? []);
      expect(ids.map((r) => r.id), who).toContain(MOOD_A_ID);
      expect(ids.every((r) => r.clinic_id === CLINIC_A_ID), who).toBe(true);
    }
    for (const who of ["superAdmin", "adminAAal1", "assistantA", "sonographerA", "receptionA", "cashierA", "dispenserA"] as const) {
      expect((await u[who].client.from("mood_screenings").select("id")).data ?? [], who).toHaveLength(0);
      const add = await u[who].client.from("mood_screenings").insert({ person_id: PERSON_A4_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
      expect(add.error?.code, who).toBe(RLS_DENIED);
    }
    expect(((await u.doctorB.client.from("mood_screenings").select("id")).data ?? []).map((r) => r.id)).toEqual([MOOD_B_ID]);
    expect((await anonClient().from("mood_screenings").select("id")).data ?? []).toHaveLength(0);
  });

  it("the database scores it: seeded A is 11 (open review), B is 2 (no review)", async () => {
    const a = (await u.doctorA.client.from("mood_screenings").select("score, level, self_harm, review_status").eq("id", MOOD_A_ID).single()).data;
    expect(a).toEqual({ score: 11, level: "possible", self_harm: false, review_status: "open" });
    const b = (await u.doctorB.client.from("mood_screenings").select("score, level, review_status").eq("id", MOOD_B_ID).single()).data;
    expect(b).toEqual({ score: 2, level: "low", review_status: "not_needed" });
  });

  it("a self-harm answer is urgent; only a doctor closes the review, once; answers never change", async () => {
    const { data, error } = await u.nurseA.client.from("mood_screenings")
      .insert({ person_id: PERSON_A4_ID, pregnancy_id: PREGNANCY_A4_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1], review_status: "reviewed", screened_by: u.doctorA.userId })
      .select("id, score, level, self_harm, review_status, screened_by").single();
    expect(error).toBeNull();
    made.mood_screenings.push(data!.id);
    expect(data).toMatchObject({ score: 1, level: "urgent", self_harm: true, review_status: "open", screened_by: u.nurseA.userId });

    expect((await u.nurseA.client.from("mood_screenings").update({ review_status: "reviewed", review_note: "Fake" }).eq("id", data!.id)).error?.code).toBe(RLS_DENIED);
    const done = await u.doctorA.client.from("mood_screenings").update({ review_status: "reviewed", review_note: " Fake: talked, referred ", answers: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3] })
      .eq("id", data!.id).select("review_status, review_note, reviewed_by, score").single();
    expect(done.error).toBeNull();
    expect(done.data).toMatchObject({ review_status: "reviewed", review_note: "Fake: talked, referred", reviewed_by: u.doctorA.userId, score: 1 });
    expect((await u.adminA.client.from("mood_screenings").update({ review_note: "Changed" }).eq("id", data!.id)).error?.code).toBe("23514");
    expect((await u.doctorA.client.from("mood_screenings").delete().eq("id", data!.id).select()).data ?? []).toHaveLength(0);
    expect((await u.doctorB.client.from("mood_screenings").update({ review_status: "reviewed" }).eq("id", MOOD_A_ID).select()).data ?? []).toHaveLength(0);
  });

  it("refuses incomplete or out-of-range answers and another clinic's patient", async () => {
    const c = u.doctorA.client;
    expect((await c.from("mood_screenings").insert({ person_id: PERSON_A4_ID, answers: [0, 0, 0] })).error?.code).toBe("23514");
    expect((await c.from("mood_screenings").insert({ person_id: PERSON_A4_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 4] })).error?.code).toBe("23514");
    expect((await c.from("mood_screenings").insert({ person_id: PERSON_A4_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, null] })).error?.code).toBe("23514");
    expect((await c.from("mood_screenings").insert({ person_id: PERSON_B2_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })).error).not.toBeNull();
    expect((await c.from("mood_screenings").insert({ person_id: PERSON_A4_ID, pregnancy_id: PREGNANCY_B2_ID, answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })).error).not.toBeNull();
  });
});

describe("postnatal reminders", () => {
  const PERSON = "ea000000-0000-4000-8000-0000000000a9";
  const PREG = "9a000000-0000-4000-8000-0000000000a9";
  afterAll(async () => {
    await service.from("reminders").delete().eq("clinic_id", CLINIC_A_ID).eq("source_id", PREG);
    await service.from("postnatal_visits").delete().eq("clinic_id", CLINIC_A_ID).eq("pregnancy_id", PREG);
    await service.from("pregnancies").delete().eq("clinic_id", CLINIC_A_ID).eq("id", PREG);
    await service.from("persons").delete().eq("clinic_id", CLINIC_A_ID).eq("id", PERSON);
  });

  it("goes out the day before the day-7 check-up and disappears once it is recorded", async () => {
    const today = pkToday();
    const born = addDays(today, -6); // day 7 is tomorrow
    expect((await service.from("persons").upsert({ id: PERSON, clinic_id: CLINIC_A_ID, family_id: "fa000000-0000-4000-8000-0000000000a2", full_name: "Fake Mother A9", sex: "female", phone: "+923000000009" })).error).toBeNull();
    expect((await service.from("pregnancies").upsert({ id: PREG, clinic_id: CLINIC_A_ID, person_id: PERSON, lmp: addDays(born, -275), status: "delivered", ended_on: born })).error).toBeNull();

    expect((await u.receptionA.client.rpc("generate_my_reminders")).error).toBeNull();
    const rows = (await u.receptionA.client.from("reminders").select("id, kind, event_on, remind_on, status, message").eq("source_id", PREG)).data ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "postnatal", event_on: addDays(born, 7), remind_on: today, status: "pending" });
    expect(rows[0].message).toContain("Fake Mother A9's one-week postnatal check-up is due on");
    // Another clinic never sees it.
    expect((await u.doctorB.client.from("reminders").select("id").eq("source_id", PREG)).data ?? []).toHaveLength(0);

    const { error } = await u.doctorA.client.from("postnatal_visits").insert({ pregnancy_id: PREG, mother_id: PERSON, visit_date: today, contact: "week2" });
    expect(error).toBeNull();
    expect((await service.from("reminders").select("id").eq("clinic_id", CLINIC_A_ID).eq("source_id", PREG)).data ?? []).toHaveLength(0);
    // Generating again does not bring it back.
    await u.receptionA.client.rpc("generate_my_reminders");
    expect((await service.from("reminders").select("id").eq("clinic_id", CLINIC_A_ID).eq("source_id", PREG)).data ?? []).toHaveLength(0);
  });
});
