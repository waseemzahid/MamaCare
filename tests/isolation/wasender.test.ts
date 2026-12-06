/**
 * WhatsApp provider switch: WasenderAPI per clinic. The secrets table is closed
 * to every API session; a Wasender webhook lands only in the clinic whose URL
 * AND secret match; a clinic on Wasender ignores Meta webhooks and vice versa.
 * Tests never send real messages (allowlist empty, API URL points nowhere).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLINIC_A_ID, CLINIC_B_ID, WA_PHONE_ID_B } from "../../scripts/lib/fixtures";
import { decryptSecret, encryptSecret } from "@/lib/wa/connection";
import { processWebhook } from "@/lib/wa/inbound";
import { templateText } from "@/lib/wa/texts";
import { handleWasenderWebhook } from "@/lib/wa/wasender-webhook";
import { RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "superAdmin" | "adminA" | "doctorA" | "adminB" | "doctorB";
let u: Record<Who, SignedIn>;
const SECRET_B = `fake-webhook-secret-B-${Math.random().toString(36).slice(2)}`;
const PHONE = "+923000000077"; // FAKE
const testStart = new Date().toISOString();

const ws = (id: string, text: string, key: Record<string, unknown> = {}) => JSON.stringify({
  event: "messages.received", timestamp: 1, data: { messages: {
    key: { id, fromMe: false, remoteJid: "77777@lid", cleanedSenderPn: PHONE.slice(1), ...key },
    messageBody: text, message: { conversation: text },
  } },
});
const uid = (s: string) => `TEST${s}${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
const post = (clinic: string, raw: string, sig: string | null = SECRET_B) => handleWasenderWebhook(service, clinic, raw, sig);

beforeAll(async () => {
  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    doctorA: await signIn("doctor.a@mamacare.test"),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
  // Clinic B switches to WasenderAPI (keys encrypted exactly as the admin action does).
  await service.from("clinics").update({ wa_provider: "wasender" }).eq("id", CLINIC_B_ID);
  const { error } = await service.from("clinic_wa_secrets").upsert({
    clinic_id: CLINIC_B_ID, wasender_api_key_enc: encryptSecret("fake-api-key-B-0000000000"), wasender_webhook_secret_enc: encryptSecret(SECRET_B),
  });
  if (error) throw error;
});

afterAll(async () => {
  await service.from("clinic_wa_secrets").delete().in("clinic_id", [CLINIC_A_ID, CLINIC_B_ID]);
  await service.from("clinics").update({ wa_provider: "meta", status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  for (const clinic of [CLINIC_A_ID, CLINIC_B_ID]) {
    await service.from("ai_alerts").delete().eq("clinic_id", clinic).gte("created_at", testStart);
    await service.from("messages").delete().eq("clinic_id", clinic).gte("created_at", testStart);
  }
});

describe("WasenderAPI keys are closed to every API session", () => {
  it.each(["superAdmin", "adminA", "doctorA", "adminB", "doctorB"] as const)("%s cannot read, add, change or remove keys", async (who) => {
    const c = u[who].client;
    const read = await c.from("clinic_wa_secrets").select("*");
    expect(read.error?.code).toBe(RLS_DENIED);
    const ins = await c.from("clinic_wa_secrets").insert({ clinic_id: who.endsWith("B") ? CLINIC_B_ID : CLINIC_A_ID, wasender_api_key_enc: "x" });
    expect(ins.error?.code).toBe(RLS_DENIED);
    const upd = await c.from("clinic_wa_secrets").update({ wasender_webhook_secret_enc: "x" }).eq("clinic_id", CLINIC_B_ID);
    expect(upd.error?.code).toBe(RLS_DENIED);
    const del = await c.from("clinic_wa_secrets").delete().eq("clinic_id", CLINIC_B_ID);
    expect(del.error?.code).toBe(RLS_DENIED);
    const { data } = await service.from("clinic_wa_secrets").select("clinic_id").eq("clinic_id", CLINIC_B_ID);
    expect(data).toHaveLength(1);
  });

  it("staff (even the Clinic Admin) cannot switch their own clinic's provider or mark it connected", async () => {
    for (const who of ["adminB", "doctorB"] as const) {
      const { data } = await u[who].client.from("clinics").update({ wa_provider: "meta", wa_connected: false }).eq("id", CLINIC_B_ID).select("id");
      expect(data ?? []).toHaveLength(0);
    }
    const { data: c } = await service.from("clinics").select("wa_provider, wa_connected").eq("id", CLINIC_B_ID).single();
    expect(c).toEqual({ wa_provider: "wasender", wa_connected: true });
  });

  it("wa_connected is derived by the database, not set by callers", async () => {
    await service.from("clinics").update({ wa_connected: false }).eq("id", CLINIC_B_ID);
    const { data: c } = await service.from("clinics").select("wa_connected").eq("id", CLINIC_B_ID).single();
    expect(c!.wa_connected).toBe(true);
    const { data: a } = await service.from("clinics").select("wa_provider, wa_connected, wa_phone_number_id").eq("id", CLINIC_A_ID).single();
    expect(a!.wa_connected).toBe(a!.wa_provider === "meta" && a!.wa_phone_number_id !== null);
  });

  it("keys are encrypted at rest and tampering is detected", async () => {
    const { data } = await service.from("clinic_wa_secrets").select("wasender_webhook_secret_enc").eq("clinic_id", CLINIC_B_ID).single();
    expect(data!.wasender_webhook_secret_enc).not.toContain(SECRET_B);
    expect(decryptSecret(data!.wasender_webhook_secret_enc)).toBe(SECRET_B);
    const parts = data!.wasender_webhook_secret_enc.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
    expect(decryptSecret(parts.join("."))).toBeNull();
  });
});

describe("WasenderAPI webhook routing", () => {
  const rows = async (id: string) => (await service.from("messages").select("clinic_id, direction, kind, body").eq("wa_message_id", `ws:${id}`)).data ?? [];

  it("refuses a missing or wrong secret, another clinic's URL, and a malformed clinic id", async () => {
    const id = uid("deny");
    expect((await post(CLINIC_B_ID, ws(id, "hi"), null)).status).toBe(401);
    expect((await post(CLINIC_B_ID, ws(id, "hi"), SECRET_B + "x")).status).toBe(401);
    expect((await post(CLINIC_A_ID, ws(id, "hi"))).status).toBe(401); // Clinic A is on Meta: B's secret means nothing there
    expect((await post("not-a-uuid", ws(id, "hi"))).status).toBe(401);
    expect(await rows(id)).toHaveLength(0);
  });

  it("a valid message lands in Clinic B only, and Clinic A cannot see it", async () => {
    const id = uid("ok");
    const r = await post(CLINIC_B_ID, ws(id, "Fake: appointment kab hai?"));
    expect(r).toMatchObject({ status: 200, body: { ok: true, stored: 1 } });
    expect(await rows(id)).toEqual([{ clinic_id: CLINIC_B_ID, direction: "in", kind: "text", body: "Fake: appointment kab hai?" }]);
    expect((await u.doctorA.client.from("messages").select("id").eq("wa_message_id", `ws:${id}`)).data ?? []).toHaveLength(0);
    expect((await u.doctorB.client.from("messages").select("id").eq("wa_message_id", `ws:${id}`)).data ?? []).toHaveLength(1);
    const { data: reply } = await service.from("messages").select("source, status, kind").eq("clinic_id", CLINIC_B_ID).eq("phone", PHONE)
      .eq("direction", "out").order("created_at", { ascending: false }).limit(1).single();
    expect(reply).toMatchObject({ source: "auto_reply", status: "blocked", kind: "text" }); // never really sent in tests
  });

  it("danger signs raise a red alert in Clinic B, the same as Meta", async () => {
    const id = uid("danger");
    const r = await post(CLINIC_B_ID, ws(id, "Fake: bohat khoon aa raha hai"));
    expect(r.body.alerts).toBe(1);
    const { data: alert } = await service.from("ai_alerts").select("clinic_id, severity").eq("phone", PHONE).order("created_at", { ascending: false }).limit(1).single();
    expect(alert).toEqual({ clinic_id: CLINIC_B_ID, severity: "red" });
    expect((await u.doctorA.client.from("ai_alerts").select("id").eq("phone", PHONE)).data ?? []).toHaveLength(0);
  });

  it("ignores groups, our own messages, and duplicates; voice notes are stored as audio", async () => {
    expect((await post(CLINIC_B_ID, ws(uid("g"), "hi", { remoteJid: "12345@g.us" }))).body.stored).toBe(0);
    expect((await post(CLINIC_B_ID, ws(uid("me"), "hi", { fromMe: true }))).body.stored).toBe(0);
    const id = uid("dup");
    await post(CLINIC_B_ID, ws(id, "Fake: once"));
    expect((await post(CLINIC_B_ID, ws(id, "Fake: once"))).body).toMatchObject({ stored: 0, duplicates: 1 });
    const v = uid("voice");
    const raw = JSON.stringify({ event: "messages.received", data: { messages: { key: { id: v, fromMe: false, cleanedSenderPn: PHONE.slice(1) }, message: { audioMessage: { mimetype: "audio/ogg" } } } } });
    await post(CLINIC_B_ID, raw);
    expect((await rows(v))[0]).toMatchObject({ kind: "audio", body: null });
  });

  it("delivery updates move forward only, inside the clinic", async () => {
    const id = uid("st");
    const { data: out } = await service.from("messages").insert({
      clinic_id: CLINIC_B_ID, phone: PHONE, direction: "out", source: "system", status: "sent", body: "Fake", wa_message_id: `ws:${id}`,
    }).select("id").single();
    const upd = (status: number) => JSON.stringify({ event: "messages.update", sessionId: "x", data: { update: { status }, key: { id, fromMe: true } } });
    await post(CLINIC_B_ID, upd(4));
    await post(CLINIC_B_ID, upd(3)); // late "delivered" after "read": ignored
    const { data } = await service.from("messages").select("status").eq("id", out!.id).single();
    expect(data!.status).toBe("read");
  });

  it("a clinic on WasenderAPI ignores Meta webhooks for its old number", async () => {
    const sum = await processWebhook(service, {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: WA_PHONE_ID_B }, messages: [{ from: PHONE.slice(1), id: `wamid.${uid("m")}`, type: "text", text: { body: "hi" } }] } }] }],
    });
    expect(sum.stored).toBe(0);
  });

  it("a suspended clinic receives nothing", async () => {
    await service.from("clinics").update({ status: "suspended" }).eq("id", CLINIC_B_ID);
    try {
      expect((await post(CLINIC_B_ID, ws(uid("s"), "khoon aa raha hai"))).status).toBe(401);
    } finally {
      await service.from("clinics").update({ status: "active" }).eq("id", CLINIC_B_ID);
    }
  });

  it("removing the keys disconnects the clinic", async () => {
    await service.from("clinic_wa_secrets").delete().eq("clinic_id", CLINIC_B_ID);
    const { data } = await service.from("clinics").select("wa_connected").eq("id", CLINIC_B_ID).single();
    expect(data!.wa_connected).toBe(false);
    expect((await post(CLINIC_B_ID, ws(uid("gone"), "hi"))).status).toBe(401);
  });
});

describe("template wording for providers without templates", () => {
  it("staff alert and reminder become plain text", () => {
    expect(templateText({ name: "mamacare_staff_alert", params: ["Fake Mother", "Bleeding", "Clinic B"] })).toMatch(/Danger alert \(Clinic B\): Fake Mother\. Signs: Bleeding/);
    expect(templateText({ name: "mamacare_reminder", params: ["Fake: your visit is tomorrow"] })).toBe("Fake: your visit is tomorrow");
  });
});
