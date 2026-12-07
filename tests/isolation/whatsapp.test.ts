/**
 * Weeks 13-14: WhatsApp messages, danger alerts, usage counts and the webhook.
 * Attacks go through real signed-in sessions (publishable key); the secret-key
 * `service` client only sets up rows and checks results afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALERT_A_ID, CLINIC_A_ID, CLINIC_B_ID, FAMILY_B_ID, MESSAGE_A_ID, PERSON_A_ID, WA_PHONE_ID_A, WA_PHONE_ID_B,
} from "../../scripts/lib/fixtures";
import { processWebhook } from "@/lib/wa/inbound";
import { signBody, toE164, verifySignature } from "@/lib/wa/signature";
import { RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "superAdmin" | "superAdminAal1" | "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "nurseA" | "assistantA"
  | "cashierA" | "dispenserA" | "pharmacistA" | "sonographerA" | "doctorB";
let u: Record<Who, SignedIn>;
const PHONE_A = "+923000000001";
const createdMessageIds: string[] = [];
const createdAlertIds: string[] = [];
const createdPersonIds: string[] = [];
const testStart = new Date().toISOString();

beforeAll(async () => {
  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  // Left behind if an earlier run was interrupted.
  const { data: old } = await service.from("persons").select("id").eq("clinic_id", CLINIC_B_ID).eq("full_name", "Fake Twin B");
  for (const p of old ?? []) {
    const { data: msgs } = await service.from("messages").select("id").eq("clinic_id", CLINIC_B_ID).eq("person_id", p.id);
    await service.from("ai_alerts").delete().eq("clinic_id", CLINIC_B_ID).eq("person_id", p.id);
    if (msgs?.length) await service.from("messages").delete().in("id", msgs.map((m) => m.id));
    const { error } = await service.from("persons").delete().eq("id", p.id);
    if (error) throw new Error(`leftover test patient: ${error.message}`);
  }
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    superAdminAal1: await signIn("superadmin@mamacare.test"),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    nurseA: await signIn("nurse.a@mamacare.test"),
    assistantA: await signIn("assistant.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    dispenserA: await signIn("dispenser.a@mamacare.test"),
    pharmacistA: await signIn("pharmacist.a@mamacare.test"),
    sonographerA: await signIn("sonographer.a@mamacare.test"),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
  // A fresh incoming message so the 24-hour reply window is open for PHONE_A.
  const { data } = await service.from("messages").insert({
    clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, phone: PHONE_A, direction: "in", source: "patient", status: "received",
    wa_message_id: `wamid.TEST-${Date.now()}`, body: "Fake: test message",
  }).select("id").single();
  createdMessageIds.push(data!.id);
});

afterAll(async () => {
  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  // Everything this file created (seeded rows are older and stay).
  for (const clinic of [CLINIC_A_ID, CLINIC_B_ID]) {
    await service.from("ai_alerts").delete().eq("clinic_id", clinic).gte("created_at", testStart);
    await service.from("messages").delete().eq("clinic_id", clinic).gte("created_at", testStart);
  }
  if (createdPersonIds.length) await service.from("persons").delete().in("id", createdPersonIds);
});

describe("who can read WhatsApp messages and alerts", () => {
  it.each(["adminA", "doctorA", "receptionA", "nurseA", "assistantA"] as const)("%s reads its own clinic's messages and alerts", async (who) => {
    const m = await u[who].client.from("messages").select("id, clinic_id").eq("id", MESSAGE_A_ID);
    expect(m.data).toHaveLength(1);
    const a = await u[who].client.from("ai_alerts").select("id").eq("id", ALERT_A_ID);
    expect(a.data).toHaveLength(1);
  });

  it.each(["adminAAal1", "cashierA", "dispenserA", "pharmacistA", "sonographerA", "doctorB", "superAdmin"] as const)(
    "%s sees no Clinic A messages or alerts", async (who) => {
      expect((await u[who].client.from("messages").select("id").eq("clinic_id", CLINIC_A_ID)).data ?? []).toHaveLength(0);
      expect((await u[who].client.from("ai_alerts").select("id").eq("clinic_id", CLINIC_A_ID)).data ?? []).toHaveLength(0);
    });
});

describe("staff replies", () => {
  it("a receptionist can reply inside the 24-hour window; forged fields are overwritten", async () => {
    const { data, error } = await u.receptionA.client.from("messages").insert({
      phone: PHONE_A, body: "Fake reply", direction: "in", source: "patient", status: "read", wa_message_id: "wamid.FORGED", kind: "template",
    }).select("id, clinic_id, direction, source, status, wa_message_id, kind, sent_by").single();
    expect(error).toBeNull();
    createdMessageIds.push(data!.id);
    expect(data).toMatchObject({ clinic_id: CLINIC_A_ID, direction: "out", source: "staff", status: "queued", wa_message_id: null, kind: "text", sent_by: u.receptionA.userId });
  });

  it("no reply to a number that has not written in the last 24 hours", async () => {
    const { error } = await u.doctorA.client.from("messages").insert({ phone: "+923009999999", body: "Unsolicited" });
    expect(error?.code).toBe("23514");
  });

  it("roles without messaging access cannot send", async () => {
    for (const who of ["cashierA", "dispenserA", "sonographerA", "adminAAal1"] as const) {
      const { error } = await u[who].client.from("messages").insert({ phone: PHONE_A, body: "Nope" });
      expect(error?.code).toBe(RLS_DENIED);
    }
  });

  it("a clinic cannot write into the other clinic's conversation", async () => {
    const { error } = await u.doctorB.client.from("messages").insert({ clinic_id: CLINIC_A_ID, phone: PHONE_A, body: "Cross" });
    expect(error?.code).toBe(RLS_DENIED);
  });

  it("messages cannot be edited or deleted by staff, and the body is fixed even for the secret key", async () => {
    const upd = await u.adminA.client.from("messages").update({ body: "Changed" }).eq("id", MESSAGE_A_ID).select();
    expect(upd.error === null ? upd.data : []).toHaveLength(0);
    const del = await u.adminA.client.from("messages").delete().eq("id", MESSAGE_A_ID).select();
    expect(del.error === null ? del.data : []).toHaveLength(0);
    await service.from("messages").update({ body: "Changed by service", status: "received" }).eq("id", MESSAGE_A_ID);
    const { data } = await service.from("messages").select("body").eq("id", MESSAGE_A_ID).single();
    expect(data!.body).not.toBe("Changed by service");
  });
});

describe("danger alerts", () => {
  let alertId: string;
  beforeAll(async () => {
    const { data } = await service.from("ai_alerts").insert({
      clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, message_id: createdMessageIds[0], phone: PHONE_A, severity: "red", signs: ["bleeding"],
    }).select("id").single();
    alertId = data!.id;
    createdAlertIds.push(alertId);
  });

  it("staff cannot create alerts", async () => {
    const { error } = await u.doctorA.client.from("ai_alerts").insert({ clinic_id: CLINIC_A_ID, message_id: MESSAGE_A_ID, phone: PHONE_A, severity: "red", signs: ["x"] });
    expect(error?.code).toBe(RLS_DENIED);
  });

  it("other clinics cannot handle it", async () => {
    const { data } = await u.doctorB.client.from("ai_alerts").update({ status: "handled", handled_note: "Hacked" }).eq("id", alertId).select();
    expect(data ?? []).toHaveLength(0);
  });

  it("a doctor marks it handled: who and when are stamped, other fields stay", async () => {
    const { data, error } = await u.doctorA.client.from("ai_alerts")
      .update({ status: "handled", handled_note: "Called her, coming in", severity: "orange", signs: ["changed"], handled_by: u.nurseA.userId })
      .eq("id", alertId).select("status, handled_by, handled_at, handled_note, severity, signs").single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ status: "handled", handled_by: u.doctorA.userId, handled_note: "Called her, coming in", severity: "red", signs: ["bleeding"] });
    expect(data!.handled_at).toBeTruthy();
  });

  it("a handled alert cannot be reopened or edited, even with the secret key", async () => {
    expect((await u.adminA.client.from("ai_alerts").update({ status: "open" }).eq("id", alertId).select()).error?.code).toBe("23514");
    expect((await service.from("ai_alerts").update({ handled_note: "Rewritten" }).eq("id", alertId)).error?.code).toBe("23514");
  });

  it("staff cannot delete alerts", async () => {
    const del = await u.adminA.client.from("ai_alerts").delete().eq("id", alertId).select();
    expect(del.error === null ? del.data : []).toHaveLength(0);
    expect((await service.from("ai_alerts").select("id").eq("id", alertId)).data).toHaveLength(1);
  });
});

describe("super admin usage view: counts only", () => {
  const range = { p_from: new Date(Date.now() - 86_400_000 * 40).toISOString(), p_to: new Date(Date.now() + 86_400_000).toISOString() };

  it("returns per-clinic counts and nothing else", async () => {
    const { data, error } = await u.superAdmin.client.rpc("platform_message_usage", range);
    expect(error).toBeNull();
    const a = (data as Record<string, unknown>[]).find((r) => r.clinic_id === CLINIC_A_ID)!;
    expect(Object.keys(a).sort()).toEqual(["billable", "clinic_id", "inbound", "outbound"]);
    expect(Number(a.inbound)).toBeGreaterThan(0);
  });

  it.each(["superAdminAal1", "adminA", "doctorA"] as const)("%s cannot call it", async (who) => {
    const { error } = await u[who].client.rpc("platform_message_usage", range);
    expect(error?.code).toBe(RLS_DENIED);
  });
});

// ---------------------------------------------------------------------------
// Webhook: the receiving number picks exactly one clinic
// ---------------------------------------------------------------------------
const payload = (phoneNumberId: string, from: string, id: string, body: string) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneNumberId }, messages: [{ from, id, type: "text", text: { body } }] } }] }],
});

describe("webhook signature", () => {
  it("accepts only Meta's HMAC with the app secret", () => {
    const raw = JSON.stringify({ a: 1 });
    expect(verifySignature(raw, signBody(raw, "s3cret"), "s3cret")).toBe(true);
    expect(verifySignature(raw, signBody(raw, "other"), "s3cret")).toBe(false);
    expect(verifySignature(raw + " ", signBody(raw, "s3cret"), "s3cret")).toBe(false);
    expect(verifySignature(raw, null, "s3cret")).toBe(false);
    expect(verifySignature(raw, signBody(raw, "s3cret"), undefined)).toBe(false);
  });
  it("normalises Meta numbers", () => {
    expect(toE164("923001234567")).toBe("+923001234567");
    expect(toE164("abc")).toBeNull();
  });
});

describe("webhook processing and clinic isolation", () => {
  const ids = (s: string) => `wamid.TEST-${s}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const track = async (wa: string) => {
    const { data } = await service.from("messages").select("id, clinic_id, person_id, direction").eq("wa_message_id", wa);
    data?.forEach((m) => createdMessageIds.push(m.id));
    return data ?? [];
  };

  it("a message to Clinic B's number lands in Clinic B only, even from a Clinic A patient's phone", async () => {
    const wa = ids("cross");
    const sum = await processWebhook(service, payload(WA_PHONE_ID_B, PHONE_A.slice(1), wa, "Fake: appointment kab hai?"));
    expect(sum.stored).toBe(1);
    const rows = await track(wa);
    expect(rows).toHaveLength(1);
    expect(rows[0].clinic_id).toBe(CLINIC_B_ID);
    expect(rows[0].person_id).toBeNull(); // Clinic A's patient is never matched from Clinic B
    const { data: replies } = await service.from("messages").select("id, clinic_id, source").eq("phone", PHONE_A).eq("clinic_id", CLINIC_B_ID).eq("direction", "out");
    replies?.forEach((r) => createdMessageIds.push(r.id));
    expect(replies?.some((r) => r.source === "auto_reply")).toBe(true);
  });

  it("the same phone registered in both clinics is matched only to the receiving clinic's record", async () => {
    const { data: twin } = await service.from("persons").insert({ clinic_id: CLINIC_B_ID, family_id: FAMILY_B_ID, full_name: "Fake Twin B", phone: PHONE_A }).select("id").single();
    createdPersonIds.push(twin!.id);
    const wa = ids("twin");
    await processWebhook(service, payload(WA_PHONE_ID_B, PHONE_A.slice(1), wa, "Fake: hello"));
    const rows = await track(wa);
    expect(rows[0]).toMatchObject({ clinic_id: CLINIC_B_ID, person_id: twin!.id });
    const wa2 = ids("twinA");
    await processWebhook(service, payload(WA_PHONE_ID_A, PHONE_A.slice(1), wa2, "Fake: hello"));
    expect((await track(wa2))[0]).toMatchObject({ clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID });
  });

  it("a danger sign opens a red alert in the receiving clinic and replies with the hospital message", async () => {
    const wa = ids("danger");
    const sum = await processWebhook(service, payload(WA_PHONE_ID_A, PHONE_A.slice(1), wa, "Fake: khoon aa raha hai"));
    expect(sum.alerts).toBe(1);
    const [msg] = await track(wa);
    const { data: alert } = await service.from("ai_alerts").select("id, clinic_id, severity, signs, status").eq("message_id", msg.id).single();
    createdAlertIds.push(alert!.id);
    expect(alert).toMatchObject({ clinic_id: CLINIC_A_ID, severity: "red", status: "open" });
    expect(alert!.signs).toContain("bleeding");
    const { data: reply } = await service.from("messages").select("id, body, status").eq("clinic_id", CLINIC_A_ID).eq("phone", PHONE_A)
      .eq("source", "danger_reply").order("created_at", { ascending: false }).limit(1).single();
    createdMessageIds.push(reply!.id);
    expect(reply!.body).toMatch(/hospital/);
    expect(["not_configured", "blocked"]).toContain(reply!.status); // tests never send real WhatsApp messages
    expect((await u.doctorB.client.from("ai_alerts").select("id").eq("id", alert!.id)).data ?? []).toHaveLength(0);
  });

  it("unknown numbers, suspended clinics and duplicates are ignored", async () => {
    expect((await processWebhook(service, payload("999999999999999", PHONE_A.slice(1), ids("x"), "hi"))).stored).toBe(0);
    await service.from("clinics").update({ status: "suspended" }).eq("id", CLINIC_B_ID);
    try {
      expect((await processWebhook(service, payload(WA_PHONE_ID_B, PHONE_A.slice(1), ids("s"), "khoon aa raha hai"))).stored).toBe(0);
    } finally {
      await service.from("clinics").update({ status: "active" }).eq("id", CLINIC_B_ID);
    }
    const wa = ids("dup");
    await processWebhook(service, payload(WA_PHONE_ID_A, PHONE_A.slice(1), wa, "Fake: once"));
    const again = await processWebhook(service, payload(WA_PHONE_ID_A, PHONE_A.slice(1), wa, "Fake: once"));
    expect(again).toMatchObject({ stored: 0, duplicates: 1 });
    expect(await track(wa)).toHaveLength(1);
  });

  it("STOP turns off reminders for that number in that clinic only", async () => {
    await processWebhook(service, payload(WA_PHONE_ID_B, PHONE_A.slice(1), ids("stop"), "STOP"));
    const { data: a } = await service.from("persons").select("whatsapp_opt_in").eq("id", PERSON_A_ID).single();
    expect(a!.whatsapp_opt_in).toBe(true); // Clinic A's consent untouched
    await processWebhook(service, payload(WA_PHONE_ID_A, PHONE_A.slice(1), ids("start"), "start"));
    const { data: still } = await service.from("persons").select("whatsapp_opt_in").eq("id", PERSON_A_ID).single();
    expect(still!.whatsapp_opt_in).toBe(true);
    const { data: out } = await service.from("messages").select("id").eq("phone", PHONE_A).eq("source", "system");
    out?.forEach((m) => createdMessageIds.push(m.id));
    const { data: ins } = await service.from("messages").select("id").eq("phone", PHONE_A).in("body", ["STOP", "start"]);
    ins?.forEach((m) => createdMessageIds.push(m.id));
  });
});
