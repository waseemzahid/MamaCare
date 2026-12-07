/**
 * Week 15: AI assistant. Knowledge base roles and approval, settings and
 * take-over, and the assistant itself against a local stand-in for Gemini
 * (no real AI calls, no real messages). The stand-in records every prompt so
 * we can prove a clinic's AI only ever sees that clinic's approved answers and
 * never the patient's name or number.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CLINIC_A_ID, CLINIC_B_ID, KB_A_DRAFT_ID, KB_A_IDS, KB_B_ID, PERSON_A_ID, WA_PHONE_ID_A, WA_PHONE_ID_B,
} from "../../scripts/lib/fixtures";
import { AI_DISCLAIMER, forbiddenContent } from "@/lib/ai/assistant";
import { STARTER_KB } from "@/lib/ai/starter-kb";
import { processWebhook } from "@/lib/wa/inbound";
import { RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "cashierA" | "adminB" | "doctorB";
let u: Record<Who, SignedIn>;
const testStart = new Date().toISOString();
const PHONE = "+923000000066"; // FAKE, not a seeded patient
const PHONE_A = "+923000000001"; // Test Mother A

// ---------------------------------------------------------------------------
// Local Gemini stand-in
// ---------------------------------------------------------------------------
let server: Server;
const prompts: string[] = [];
let calls = 0;
const reply = (o: object) => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.url?.includes(":embedContent")) { res.writeHead(500).end("{}"); return; } // words-only search
      calls++;
      const body = JSON.parse(raw);
      const prompt: string = body.contents[0].parts[0].text;
      prompts.push(prompt);
      const msg = prompt.slice(prompt.indexOf('"""'));
      const base = { danger: false, danger_signs: [], answer_found: false, used_entries: [], reply: "" };
      let out: object | string = base;
      if (msg.includes("STUB_ANSWER")) out = { ...base, answer_found: true, used_entries: [1], reply: "Fake: eat fresh home food." };
      if (msg.includes("STUB_DANGER")) out = { ...base, danger: true, danger_signs: ["breathing_difficulty"] };
      if (msg.includes("STUB_UNKNOWNSIGN")) out = { ...base, danger: true, danger_signs: ["made_up"] };
      if (msg.includes("STUB_MEDICINE")) out = { ...base, answer_found: true, used_entries: [1], reply: "Fake: take 500 mg every day." };
      if (msg.includes("STUB_BADINDEX")) out = { ...base, answer_found: true, used_entries: [42], reply: "Fake: made up." };
      if (msg.includes("STUB_BADJSON")) out = "not json";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(typeof out === "string" ? JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }) : reply(out));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.GEMINI_API_KEY = "fake-test-key";
  process.env.AI_ASSISTANT_ENABLED = "true";

  await service.from("clinics").update({ status: "active" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  u = {
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
});

afterAll(async () => {
  server?.close();
  process.env.AI_ASSISTANT_ENABLED = "";
  process.env.GEMINI_API_KEY = "";
  for (const clinic of [CLINIC_A_ID, CLINIC_B_ID]) {
    await service.from("ai_alerts").delete().eq("clinic_id", clinic).gte("created_at", testStart);
    await service.from("messages").delete().eq("clinic_id", clinic).gte("created_at", testStart);
    await service.from("kb_entries").delete().eq("clinic_id", clinic).gte("created_at", testStart);
  }
  await service.from("conversation_controls").delete().eq("phone", PHONE);
  await service.from("clinic_ai_settings").upsert([{ clinic_id: CLINIC_A_ID, enabled: true }, { clinic_id: CLINIC_B_ID, enabled: false }], { onConflict: "clinic_id" });
  await service.from("kb_entries").update({ status: "draft", approved_by: null, approved_at: null }).eq("id", KB_A_DRAFT_ID);
  const doctorA = u?.doctorA.userId;
  await service.from("kb_entries").update({ ...STARTER_KB[1], status: "approved", approved_by: doctorA }).eq("id", KB_A_IDS[1]);
});

// ---------------------------------------------------------------------------
describe("knowledge base: who may read, write and approve", () => {
  it("messaging roles of the clinic can read its entries; other roles and clinics cannot", async () => {
    expect((await u.receptionA.client.from("kb_entries").select("id").eq("id", KB_A_IDS[0])).data).toHaveLength(1);
    expect((await u.cashierA.client.from("kb_entries").select("id")).data ?? []).toHaveLength(0);
    expect((await u.doctorB.client.from("kb_entries").select("id").eq("clinic_id", CLINIC_A_ID)).data ?? []).toHaveLength(0);
    expect((await u.doctorA.client.from("kb_entries").select("id").eq("id", KB_B_ID)).data ?? []).toHaveLength(0);
  });

  it("receptionists, cashiers and a Clinic Admin without the second step cannot add or edit", async () => {
    for (const who of ["receptionA", "cashierA", "adminAAal1"] as const) {
      const ins = await u[who].client.from("kb_entries").insert({ clinic_id: CLINIC_A_ID, question: "Forged?", answer_en: "Forged" });
      expect(ins.error?.code).toBe(RLS_DENIED);
      const upd = await u[who].client.from("kb_entries").update({ answer_en: "Hacked" }).eq("id", KB_A_IDS[0]).select("id");
      expect(upd.data ?? []).toHaveLength(0);
    }
  });

  it("the Clinic Admin adds drafts but cannot approve", async () => {
    const draft = await u.adminA.client.from("kb_entries").insert({ clinic_id: CLINIC_A_ID, question: "Fake: test draft?", answer_en: "Fake." }).select("id, status, created_by").single();
    expect(draft.data).toMatchObject({ status: "draft", created_by: u.adminA.userId });
    const approve = await u.adminA.client.from("kb_entries").update({ status: "approved" }).eq("id", draft.data!.id);
    expect(approve.error?.code).toBe(RLS_DENIED);
    const insertApproved = await u.adminA.client.from("kb_entries").insert({ clinic_id: CLINIC_A_ID, question: "Fake: sneaky?", answer_en: "Fake.", status: "approved" });
    expect(insertApproved.error?.code).toBe(RLS_DENIED);
  });

  it("a doctor approves; who and when are stamped by the database", async () => {
    const { data } = await u.doctorA.client.from("kb_entries")
      .update({ status: "approved", approved_by: u.adminA.userId, approved_at: "2000-01-01T00:00:00Z" })
      .eq("id", KB_A_DRAFT_ID).select("status, approved_by, approved_at").single();
    expect(data!.status).toBe("approved");
    expect(data!.approved_by).toBe(u.doctorA.userId);
    expect(new Date(data!.approved_at!).getFullYear()).toBeGreaterThan(2020);
  });

  it("editing an approved answer as a non-doctor sends it back to the doctor", async () => {
    const { data } = await u.adminA.client.from("kb_entries").update({ answer_en: "Fake: changed by the admin." })
      .eq("id", KB_A_IDS[1]).select("status, approved_by").single();
    expect(data).toEqual({ status: "draft", approved_by: null });
  });

  it("staff cannot plant search vectors, move entries to another clinic, or delete", async () => {
    const vec = `[${Array(768).fill(0.01).join(",")}]`;
    const ins = await u.doctorA.client.from("kb_entries").insert({ clinic_id: CLINIC_A_ID, question: "Fake: vector?", answer_en: "Fake.", embedding: vec }).select("id").single();
    const { data: row } = await service.from("kb_entries").select("embedding").eq("id", ins.data!.id).single();
    expect(row!.embedding).toBeNull();
    const move = await u.doctorA.client.from("kb_entries").update({ clinic_id: CLINIC_B_ID }).eq("id", ins.data!.id);
    expect(move.error).not.toBeNull();
    const del = await u.doctorA.client.from("kb_entries").delete().eq("id", KB_A_IDS[0]);
    expect(del.error?.code).toBe(RLS_DENIED);
    expect((await service.from("kb_entries").select("id").eq("id", KB_A_IDS[0])).data).toHaveLength(1);
  });

  it("the search function is closed to every signed-in user", async () => {
    for (const who of ["adminA", "doctorA", "doctorB"] as const) {
      const r = await u[who].client.rpc("kb_search", { p_clinic: CLINIC_A_ID, p_query: "eat" });
      expect(r.error?.code).toBe(RLS_DENIED);
    }
    const ok = await service.rpc("kb_search", { p_clinic: CLINIC_A_ID, p_query: "what should I eat in pregnancy" });
    expect(ok.data?.[0]?.id).toBe(KB_A_IDS[0]);
    const other = await service.rpc("kb_search", { p_clinic: CLINIC_B_ID, p_query: "what should I eat in pregnancy" });
    expect((other.data ?? []).some((e: { id: string }) => KB_A_IDS.includes(e.id))).toBe(false);
  });
});

describe("assistant settings and take-over", () => {
  it("only the Clinic Admin (second step) turns the assistant on or off", async () => {
    expect((await u.doctorA.client.from("clinic_ai_settings").update({ enabled: false }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data ?? []).toHaveLength(0);
    expect((await u.adminAAal1.client.from("clinic_ai_settings").update({ enabled: false }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data ?? []).toHaveLength(0);
    expect((await u.adminB.client.from("clinic_ai_settings").update({ enabled: false }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data ?? []).toHaveLength(0);
    expect((await u.adminA.client.from("clinic_ai_settings").update({ enabled: true }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data).toHaveLength(1);
  });

  it("messaging staff take over a chat in their own clinic only", async () => {
    const own = await u.receptionA.client.from("conversation_controls").upsert({ clinic_id: CLINIC_A_ID, phone: PHONE, ai_paused: false }, { onConflict: "clinic_id,phone" });
    expect(own.error).toBeNull();
    expect((await u.cashierA.client.from("conversation_controls").upsert({ clinic_id: CLINIC_A_ID, phone: PHONE, ai_paused: true }, { onConflict: "clinic_id,phone" })).error?.code).toBe(RLS_DENIED);
    expect((await u.doctorB.client.from("conversation_controls").insert({ clinic_id: CLINIC_A_ID, phone: "+923000000067", ai_paused: true })).error?.code).toBe(RLS_DENIED);
    expect((await u.doctorB.client.from("conversation_controls").select("phone").eq("clinic_id", CLINIC_A_ID)).data ?? []).toHaveLength(0);
  });

  it("a staff reply can never claim to come from the knowledge base", async () => {
    await service.from("messages").insert({ clinic_id: CLINIC_A_ID, phone: PHONE, direction: "in", source: "patient", status: "received", body: "Fake: hi", wa_message_id: `wamid.AI-${Date.now()}` });
    const { data } = await u.receptionA.client.from("messages").insert({ phone: PHONE, body: "Fake staff reply", kb_entry_ids: [KB_A_IDS[0]] }).select("kb_entry_ids, source").single();
    expect(data).toEqual({ kb_entry_ids: null, source: "staff" });
  });
});

describe("the assistant on incoming WhatsApp messages", () => {
  const send = (phoneId: string, text: string, from = PHONE) => processWebhook(service, {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, messages: [{ from: from.slice(1), id: `wamid.AI-${Date.now()}-${Math.random().toString(36).slice(2)}`, type: "text", text: { body: text } }] } }] }],
  });
  const lastOut = async (clinic: string, phone = PHONE) => (await service.from("messages").select("source, body, kb_entry_ids, status")
    .eq("clinic_id", clinic).eq("phone", phone).eq("direction", "out").order("created_at", { ascending: false }).limit(1).single()).data!;

  beforeAll(async () => {
    await service.from("conversation_controls").upsert({ clinic_id: CLINIC_A_ID, phone: PHONE, ai_paused: false }, { onConflict: "clinic_id,phone" });
  });

  it("answers from Clinic A's approved entries, adds the disclaimer and records the source", async () => {
    await send(WA_PHONE_ID_A, "STUB_ANSWER what should I eat in pregnancy?");
    const out = await lastOut(CLINIC_A_ID);
    expect(out.source).toBe("ai_reply");
    expect(out.body).toContain("Fake: eat fresh home food.");
    expect(out.body).toContain(AI_DISCLAIMER);
    expect(out.kb_entry_ids).toEqual([KB_A_IDS[0]]);
    expect(["not_configured", "blocked"]).toContain(out.status); // never really sent in tests
  });

  it("the prompt holds only this clinic's approved entries and never the patient's name or number", async () => {
    // The nausea entry went back to draft in the test above; Clinic B has an "opening hours" entry.
    await send(WA_PHONE_ID_A, "STUB_UNKNOWN nausea vomiting morning? opening hours of the clinic?", PHONE_A);
    const p = prompts.at(-1)!;
    expect(p).not.toContain("Clinic B");
    expect(p).not.toContain("Subah ulti"); // drafts are never used
    expect(p).not.toContain("923000000001");
    const { data: mother } = await service.from("persons").select("full_name").eq("id", PERSON_A_ID).single();
    expect(p).not.toContain(mother!.full_name);
    expect(p).toMatch(/week \d+|unknown/);
  });

  it("not in the knowledge base: tells her the doctor is being informed and marks it for the doctor", async () => {
    await send(WA_PHONE_ID_A, "STUB_UNKNOWN can I paint my room?");
    const out = await lastOut(CLINIC_A_ID);
    expect(out.source).toBe("ai_handoff");
    expect(out.body).toContain("I am informing the doctor");
  });

  it("a medicine or dose in the AI's answer is never sent", async () => {
    await service.from("messages").delete().eq("clinic_id", CLINIC_A_ID).eq("phone", PHONE).eq("source", "ai_handoff"); // reset the 2-hour hand-over gap
    await send(WA_PHONE_ID_A, "STUB_MEDICINE what should I eat in pregnancy?");
    expect((await lastOut(CLINIC_A_ID)).source).toBe("ai_handoff");
    expect(forbiddenContent("Take 2 tablets of Panadol")).toBe(true);
    expect(forbiddenContent("آپ یہ دوائی لیں")).toBe(true);
    expect(forbiddenContent(STARTER_KB.map((e) => `${e.answer_en} ${e.answer_ur}`).join(" "))).toBe(false);
  });

  it("an answer citing an entry that was not given is not sent; broken AI output falls back to the doctor", async () => {
    await service.from("messages").delete().eq("clinic_id", CLINIC_A_ID).eq("phone", PHONE).eq("source", "ai_handoff");
    await send(WA_PHONE_ID_A, "STUB_BADINDEX what should I eat in pregnancy?");
    expect((await lastOut(CLINIC_A_ID)).source).toBe("ai_handoff");
    await service.from("messages").delete().eq("clinic_id", CLINIC_A_ID).eq("phone", PHONE).eq("source", "ai_handoff");
    await send(WA_PHONE_ID_A, "STUB_BADJSON what should I eat?");
    expect((await lastOut(CLINIC_A_ID)).source).toBe("ai_handoff");
  });

  it("layer 2: a danger sign the rules missed opens a red alert (source ai) and sends the hospital reply", async () => {
    const sum = await send(WA_PHONE_ID_A, "STUB_DANGER kuch theek nahi lag raha");
    expect(sum.alerts).toBe(1);
    const { data: alert } = await service.from("ai_alerts").select("severity, signs, source, clinic_id").eq("phone", PHONE).order("created_at", { ascending: false }).limit(1).single();
    expect(alert).toEqual({ severity: "red", signs: ["breathing_difficulty"], source: "ai", clinic_id: CLINIC_A_ID });
    expect((await lastOut(CLINIC_A_ID)).source).toBe("danger_reply");
    await send(WA_PHONE_ID_A, "STUB_UNKNOWNSIGN something feels wrong");
    const { data: a2 } = await service.from("ai_alerts").select("signs").eq("phone", PHONE).order("created_at", { ascending: false }).limit(1).single();
    expect(a2!.signs).toEqual(["ai_flagged"]);
  });

  it("the fixed danger rules still run first: the AI is not even asked", async () => {
    const before = calls;
    const sum = await send(WA_PHONE_ID_A, "STUB_ANSWER bohat khoon aa raha hai");
    expect(sum.alerts).toBe(1);
    expect(calls).toBe(before);
  });

  it("after staff take over, the AI stays quiet in that chat", async () => {
    await service.from("conversation_controls").upsert({ clinic_id: CLINIC_A_ID, phone: PHONE, ai_paused: true }, { onConflict: "clinic_id,phone" });
    await service.from("messages").delete().eq("clinic_id", CLINIC_A_ID).eq("phone", PHONE).eq("source", "auto_reply");
    const before = calls;
    await send(WA_PHONE_ID_A, "STUB_ANSWER what should I eat?");
    expect(calls).toBe(before);
    expect((await lastOut(CLINIC_A_ID)).source).toBe("auto_reply");
  });

  it("a clinic with the assistant off never calls the AI", async () => {
    const before = calls;
    await send(WA_PHONE_ID_B, "STUB_ANSWER opening hours?");
    expect(calls).toBe(before);
    expect((await lastOut(CLINIC_B_ID)).source).toBe("auto_reply");
  });
});
