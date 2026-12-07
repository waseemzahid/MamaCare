/**
 * Weeks 16-17: voice notes, doctor recordings, report photos, doctor tools.
 * One local server stands in for Meta, WasenderAPI and Gemini: no real AI
 * calls, no real messages. Only the FAKE number is on the allowlist.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CLINIC_A_ID, CLINIC_B_ID, CLIP_A_ID, CLIP_B_ID, KB_A_IDS, MEDIA_A_ID, MEDIA_B_ID, REPORT_A_ID, REPORT_B_ID, VOICE_MSG_A_ID, WA_PHONE_ID_A, WA_PHONE_ID_B,
} from "../../scripts/lib/fixtures";
import { cleanDraft, hideIdentity } from "@/lib/ai/draft";
import { reassuring } from "@/lib/ai/patient-media";
import { encryptSecret } from "@/lib/wa/connection";
import { processWebhook } from "@/lib/wa/inbound";
import { handleWasenderWebhook } from "@/lib/wa/wasender-webhook";
import { RLS_DENIED, service, signIn, type SignedIn } from "../helpers/supabase";

type Who = "superAdmin" | "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "nurseA" | "cashierA" | "doctorB";
let u: Record<Who, SignedIn>;
const testStart = new Date().toISOString();
const PHONE = "+923000000088"; // FAKE
const OGG = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(300)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300)]);

let server: Server;
let origin = "";
let file: Buffer = OGG; // what the provider hands over
let ai: object | string = {}; // the answer about a recording or photo
let assistant: object = {}; // the answer to a question in words
let aiCalls: { media: string | null; prompt: string }[] = [];
let sent: { path: string; body: Record<string, unknown> }[] = [];
let mainModelStatus = 0; // e.g. 503: the main Gemini model is overloaded
const decrypted: unknown[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString();
      const json = (o: object) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
      const url = req.url ?? "";
      if (url.includes(":embedContent")) return void res.writeHead(500).end("{}");
      if (url.includes(":generateContent")) {
        if (mainModelStatus && !url.includes("flash-lite")) return void res.writeHead(mainModelStatus).end("{}");
        const parts = JSON.parse(raw).contents[0].parts;
        aiCalls.push({ media: parts[1]?.inlineData?.mimeType ?? null, prompt: parts[0].text });
        const out = parts[1] ? ai : assistant;
        return json({ candidates: [{ content: { parts: [{ text: typeof out === "string" ? out : JSON.stringify(out) }] } }] });
      }
      if (url === "/file") return void res.writeHead(200).end(file);
      if (url.endsWith("/decrypt-media")) { decrypted.push(JSON.parse(raw)); return json({ success: true, publicUrl: `${origin}/file` }); }
      if (req.method === "POST") {
        sent.push({ path: url, body: JSON.parse(raw) });
        return json({ success: true, data: { msgId: `T${Date.now()}${Math.random()}` }, messages: [{ id: `wamid.OUT-${Date.now()}-${Math.random()}` }] });
      }
      return json({ url: `${origin}/file`, mime_type: "text/html" }); // Meta media info (its claimed type is ignored)
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    GEMINI_API_BASE: origin, GEMINI_API_KEY: "fake", AI_ASSISTANT_ENABLED: "true", WHATSAPP_GRAPH_BASE: origin, WHATSAPP_ACCESS_TOKEN: "fake",
    WASENDER_API_URL: `${origin}/api/send-message`, WHATSAPP_SEND_ALLOWLIST: PHONE,
  });
  await service.from("clinics").update({ status: "active", wa_provider: "meta" }).in("id", [CLINIC_A_ID, CLINIC_B_ID]);
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test"),
    receptionA: await signIn("reception.a@mamacare.test"),
    nurseA: await signIn("nurse.a@mamacare.test"),
    cashierA: await signIn("cashier.a@mamacare.test"),
    doctorB: await signIn("doctor.b@mamacare.test"),
  };
});

afterAll(async () => {
  server?.close();
  Object.assign(process.env, {
    AI_ASSISTANT_ENABLED: "", GEMINI_API_KEY: "", WHATSAPP_ACCESS_TOKEN: "", WHATSAPP_SEND_ALLOWLIST: "", WHATSAPP_GRAPH_BASE: "", WASENDER_API_URL: "http://127.0.0.1:9/never",
  });
  for (const clinic of [CLINIC_A_ID, CLINIC_B_ID]) {
    await service.from("ai_alerts").delete().eq("clinic_id", clinic).eq("phone", PHONE);
    await service.from("messages").delete().eq("clinic_id", clinic).eq("phone", PHONE);
    await service.from("voice_clips").delete().eq("clinic_id", clinic).gte("created_at", testStart);
    await service.from("report_extractions").delete().eq("clinic_id", clinic).gte("created_at", testStart);
  }
  if (storedMedia.length) await service.storage.from("wa-media").remove(storedMedia);
  if (storedClips.length) await service.storage.from("voice-clips").remove(storedClips);
  await service.from("conversation_controls").delete().eq("phone", PHONE);
  await service.from("clinic_wa_secrets").delete().eq("clinic_id", CLINIC_B_ID);
  await service.from("clinics").update({ wa_provider: "meta" }).eq("id", CLINIC_B_ID);
});
const storedMedia: string[] = [];
const storedClips: string[] = [];

// ---------------------------------------------------------------------------
describe("who may see and record", () => {
  it("patient files: messaging roles of the clinic only, table and storage", async () => {
    const path = `${CLINIC_A_ID}/${VOICE_MSG_A_ID}.ogg`;
    expect((await u.receptionA.client.from("message_media").select("id").eq("id", MEDIA_A_ID)).data).toHaveLength(1);
    expect((await u.receptionA.client.storage.from("wa-media").download(path)).data).toBeTruthy();
    for (const who of ["cashierA", "doctorB", "superAdmin", "adminAAal1"] as const) {
      expect((await u[who].client.from("message_media").select("id").eq("id", MEDIA_A_ID)).data ?? []).toHaveLength(0);
      expect((await u[who].client.storage.from("wa-media").download(path)).data).toBeNull();
      expect((await u[who].client.storage.from("wa-media").createSignedUrl(path, 60)).data?.signedUrl).toBeFalsy();
    }
    expect((await u.doctorA.client.from("message_media").select("id").eq("id", MEDIA_B_ID)).data ?? []).toHaveLength(0);
    expect((await u.doctorA.client.storage.from("wa-media").upload(`${CLINIC_A_ID}/x.ogg`, OGG, { contentType: "audio/ogg" })).error).toBeTruthy();
  });

  it("recordings: the other clinic and the super admin cannot listen", async () => {
    const path = `${CLINIC_A_ID}/${CLIP_A_ID}.ogg`;
    expect((await u.doctorA.client.storage.from("voice-clips").download(path)).data).toBeTruthy();
    for (const who of ["doctorB", "superAdmin", "cashierA"] as const) {
      expect((await u[who].client.from("voice_clips").select("id").eq("id", CLIP_A_ID)).data ?? []).toHaveLength(0);
      expect((await u[who].client.storage.from("voice-clips").download(path)).data).toBeNull();
    }
  });

  it("only doctors record, only in their own clinic; author stamped; a new recording replaces the old", async () => {
    const row = (clinic = CLINIC_A_ID) => ({ purpose: "kb", kb_entry_id: KB_A_IDS[2], storage_path: `${clinic}/t-${Math.random()}.ogg`, mime_type: "audio/ogg", size_bytes: 10 });
    for (const who of ["adminA", "receptionA", "nurseA"] as const) {
      expect((await u[who].client.from("voice_clips").insert(row())).error?.code).toBe(RLS_DENIED);
      expect((await u[who].client.storage.from("voice-clips").upload(`${CLINIC_A_ID}/${who}.ogg`, OGG, { contentType: "audio/ogg" })).error).toBeTruthy();
    }
    expect((await u.doctorB.client.from("voice_clips").insert(row(CLINIC_B_ID))).error).toBeTruthy(); // Clinic A's answer
    expect((await u.doctorB.client.from("voice_clips").insert({ ...row(), clinic_id: CLINIC_A_ID })).error?.code).toBe(RLS_DENIED);
    expect((await u.doctorB.client.storage.from("voice-clips").upload(`${CLINIC_A_ID}/b.ogg`, OGG, { contentType: "audio/ogg" })).error).toBeTruthy();
    const a = await u.doctorA.client.from("voice_clips").insert({ ...row(), created_by: u.adminA.userId }).select("id, created_by, active").single();
    expect(a.data).toMatchObject({ created_by: u.doctorA.userId, active: true });
    const b = await u.doctorA.client.from("voice_clips").insert(row()).select("id").single();
    expect((await service.from("voice_clips").select("active").eq("id", a.data!.id).single()).data!.active).toBe(false);
    // Off stays off, and nothing else can change.
    await u.doctorA.client.from("voice_clips").update({ active: true, storage_path: `${CLINIC_A_ID}/other.ogg` }).eq("id", a.data!.id);
    const { data: after } = await service.from("voice_clips").select("active, storage_path").eq("id", a.data!.id).single();
    expect(after!.active).toBe(false);
    expect(after!.storage_path).not.toContain("other");
    // Editing the answer switches its recording off.
    const { data: kb } = await service.from("kb_entries").select("answer_en").eq("id", KB_A_IDS[2]).single();
    await service.from("kb_entries").update({ answer_en: `${kb!.answer_en} ` }).eq("id", KB_A_IDS[2]);
    expect((await service.from("voice_clips").select("active").eq("id", b.data!.id).single()).data!.active).toBe(false);
    await service.from("kb_entries").update({ answer_en: kb!.answer_en }).eq("id", KB_A_IDS[2]);
  });

  it("report values: saved by a doctor or verified Clinic Admin, read by clinical roles, never changed", async () => {
    const row = { report_id: REPORT_A_ID, values: [{ test: "Hb", value: "10.9", unit: "g/dL", range: "" }] };
    for (const who of ["nurseA", "receptionA", "adminAAal1", "doctorB", "superAdmin"] as const) {
      expect((await u[who].client.from("report_extractions").insert({ ...row, clinic_id: CLINIC_A_ID })).error).toBeTruthy();
    }
    expect((await u.doctorA.client.from("report_extractions").insert({ ...row, report_id: REPORT_B_ID })).error).toBeTruthy();
    const ok = await u.doctorA.client.from("report_extractions").insert({ ...row, confirmed_by: u.adminA.userId }).select("id, confirmed_by").single();
    expect(ok.data?.confirmed_by).toBe(u.doctorA.userId);
    expect((await u.nurseA.client.from("report_extractions").select("id").eq("id", ok.data!.id)).data).toHaveLength(1);
    expect((await u.receptionA.client.from("report_extractions").select("id")).data ?? []).toHaveLength(0);
    expect((await u.doctorA.client.from("report_extractions").update({ values: [] }).eq("id", ok.data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await u.doctorA.client.from("report_extractions").delete().eq("id", ok.data!.id)).error?.code).toBe(RLS_DENIED);
  });

  it("only the verified Clinic Admin switches the doctor tools", async () => {
    for (const who of ["doctorA", "adminAAal1", "doctorB"] as const) {
      expect((await u[who].client.from("clinic_ai_settings").update({ doctor_tools: false }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data ?? []).toHaveLength(0);
    }
    expect((await u.adminA.client.from("clinic_ai_settings").update({ doctor_tools: true }).eq("clinic_id", CLINIC_A_ID).select("clinic_id")).data).toHaveLength(1);
  });

  it("a staff reply cannot claim to be a doctor's recording", async () => {
    await service.from("messages").insert({ clinic_id: CLINIC_A_ID, phone: PHONE, direction: "in", source: "patient", status: "received", body: "Fake: hi", wa_message_id: `wamid.V-${Date.now()}` });
    const { data } = await u.receptionA.client.from("messages").insert({ phone: PHONE, body: "Fake reply", voice_clip_id: CLIP_A_ID }).select("voice_clip_id, kind").single();
    expect(data).toEqual({ voice_clip_id: null, kind: "text" });
  });
});

// ---------------------------------------------------------------------------
const heard = { transcript: "", urdu: "", clear: true, danger: false, danger_signs: [] as string[] };
const none = { danger: false, danger_signs: [], answer_found: false, used_entries: [], reply: "" };
const photo = {
  is_report: true, readable: true, values: [{ test: "Hb", value: "11.2", unit: "g/dL", range: "Normal: 11 - 15" }],
  explanation: "ہیموگلوبن خون کا ایک حصہ ہے۔", danger: false, danger_signs: [] as string[],
};
let lastId = "";
const receive = (type: "audio" | "image", caption?: string, phoneId = WA_PHONE_ID_A) => {
  lastId = `wamid.V-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return processWebhook(service, {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneId }, messages: [{ from: PHONE.slice(1), id: lastId, type, [type]: { id: "12345", caption } }] } }] }],
  });
};
const outs = async (clinic = CLINIC_A_ID) =>
  (await service.from("messages").select("source, kind, body, voice_clip_id, status").eq("clinic_id", clinic).eq("phone", PHONE).eq("direction", "out").order("created_at")).data!;
const mediaOf = async (wa: string) => {
  const { data: m } = await service.from("messages").select("id").eq("wa_message_id", wa).single();
  return (await service.from("message_media").select("*").eq("message_id", m!.id).maybeSingle()).data;
};
const alerts = async () => (await service.from("ai_alerts").select("severity, signs, source, clinic_id").eq("phone", PHONE)).data!;

async function reset() {
  aiCalls = []; sent = []; file = OGG; ai = heard; assistant = none;
  for (const clinic of [CLINIC_A_ID, CLINIC_B_ID]) {
    const { data } = await service.from("message_media").select("storage_path, messages!inner(phone)").eq("clinic_id", clinic).eq("messages.phone", PHONE);
    storedMedia.push(...(data ?? []).map((m) => m.storage_path));
    await service.from("ai_alerts").delete().eq("phone", PHONE).eq("clinic_id", clinic);
    await service.from("messages").delete().eq("phone", PHONE).eq("clinic_id", clinic);
  }
  await service.from("conversation_controls").delete().eq("phone", PHONE);
}

describe("voice notes", () => {
  beforeEach(reset);

  it("an answered question: text first, then the doctor's own recording of that answer", async () => {
    const path = `${CLINIC_A_ID}/kb-${Date.now()}.ogg`;
    storedClips.push(path);
    expect((await u.doctorA.client.storage.from("voice-clips").upload(path, OGG, { contentType: "audio/ogg" })).error).toBeNull();
    const clip = await u.doctorA.client.from("voice_clips").insert({ purpose: "kb", kb_entry_id: KB_A_IDS[0], storage_path: path, mime_type: "audio/ogg", size_bytes: OGG.length }).select("id").single();
    ai = { ...heard, transcript: "what should I eat in pregnancy" };
    assistant = { ...none, answer_found: true, used_entries: [1], reply: "Fake: fresh home food." };
    await receive("audio");
    const o = await outs();
    expect(o.map((m) => [m.source, m.kind, m.status])).toEqual([["ai_reply", "text", "sent"], ["ai_reply", "audio", "sent"]]);
    expect(o[1].voice_clip_id).toBe(clip.data!.id);
    expect(sent[1].body).toMatchObject({ type: "audio", audio: { voice: true } });
    expect((sent[1].body.audio as { link: string }).link).toContain("/voice-clips/");
    const m = await mediaOf(lastId);
    expect(m).toMatchObject({ clinic_id: CLINIC_A_ID, mime_type: "audio/ogg", transcript: "what should I eat in pregnancy" });
    expect(m!.storage_path.startsWith(`${CLINIC_A_ID}/`)).toBe(true);
    expect(aiCalls.some((c) => c.prompt.includes(PHONE.slice(1)))).toBe(false);
  });

  it("spoken danger signs: the fixed rules read the transcript and the plain Urdu; the AI's own flag is the second layer", async () => {
    ai = { ...heard, transcript: "bohat khoon aa raha hai" };
    expect((await receive("audio")).alerts).toBe(1);
    ai = { ...heard, transcript: "something in Punjabi", urdu: "خون آ رہا ہے" };
    expect((await receive("audio")).alerts).toBe(1);
    ai = { ...heard, transcript: "ajeeb lag raha hai", clear: false, danger: true, danger_signs: ["made_up"] };
    expect((await receive("audio")).alerts).toBe(1);
    const a = await alerts();
    expect(a.map((x) => x.severity)).toEqual(["red", "red", "red"]);
    expect(a.map((x) => x.source).sort()).toEqual(["ai", "rules", "rules"]);
    expect(aiCalls.every((c) => c.media)).toBe(true); // the question-answering AI was never asked
    expect((await outs())[0].source).toBe("danger_reply");
  });

  it("the AI fails: she is told, and it goes to the doctor (with this clinic's own recording)", async () => {
    ai = "not json";
    await receive("audio");
    const o = await outs();
    expect(o.map((m) => [m.source, m.kind])).toEqual([["ai_handoff", "text"], ["ai_handoff", "audio"]]);
    expect(o[0].body).toContain("not clear");
    expect(o[1].voice_clip_id).toBe(CLIP_A_ID);
  });

  it("after staff take over: still checked for danger, never answered", async () => {
    await service.from("conversation_controls").upsert({ clinic_id: CLINIC_A_ID, phone: PHONE, ai_paused: true }, { onConflict: "clinic_id,phone" });
    ai = { ...heard, transcript: "what should I eat" };
    await receive("audio");
    expect((await outs()).map((m) => m.source)).toEqual(["auto_reply"]);
    ai = { ...heard, transcript: "bohat khoon aa raha hai" };
    expect((await receive("audio")).alerts).toBe(1);
  });

  it("a clinic with the AI off: the file is kept for that clinic's staff, the AI is never called", async () => {
    await receive("audio", undefined, WA_PHONE_ID_B);
    expect(aiCalls).toHaveLength(0);
    expect(await mediaOf(lastId)).toMatchObject({ clinic_id: CLINIC_B_ID, transcript: null });
    const o = await outs(CLINIC_B_ID);
    expect(o.map((m) => m.source)).toEqual(["auto_reply"]);
    expect(o[0].body).toContain("We received your voice note");
  });

  it("a file that is not really audio is not stored", async () => {
    file = Buffer.from("<html><script>alert(1)</script></html>");
    await receive("audio");
    expect(await mediaOf(lastId)).toBeNull();
    expect(aiCalls).toHaveLength(0);
    expect((await outs())[0].source).toBe("ai_handoff");
  });
});

describe("report photos", () => {
  beforeEach(async () => { await reset(); file = JPG; ai = photo; });

  it("explains without judging, says discuss with your doctor, and keeps the source for Needs doctor", async () => {
    await receive("image");
    const o = await outs();
    expect(o.map((m) => [m.source, m.kind])).toEqual([["ai_report", "text"]]);
    expect(o[0].body).toContain("Hb: 11.2 g/dL (11 - 15)");
    expect(o[0].body).toContain("Please discuss this report with your doctor");
    expect(o[0].body).toContain("This is not medical advice from your doctor.");
    expect(o[0].body).not.toMatch(/normal/i);
    expect((await mediaOf(lastId))!.extracted).toHaveLength(1);
  });

  it("critical values always raise a red alert, whatever the AI thinks", async () => {
    ai = { ...photo, values: [{ test: "Haemoglobin", value: "5.9", unit: "g/dL", range: "11-15" }] };
    expect((await receive("image")).alerts).toBe(1);
    expect((await alerts())[0]).toMatchObject({ severity: "red", signs: ["critical_report"], clinic_id: CLINIC_A_ID });
    expect((await outs()).map((m) => m.source)).toEqual(["danger_reply"]);
  });

  it.each([
    ["reassuring words", { explanation: "آپ کی رپورٹ نارمل ہے" }], ["a medicine", { explanation: "Take iron tablets" }],
    ["not a report", { is_report: false }], ["unreadable", { readable: false }], ["no values", { values: [] }],
  ])("%s: nothing is explained, the doctor is informed", async (_n, change) => {
    ai = { ...photo, ...change };
    await receive("image");
    expect((await outs()).map((m) => m.source)).toEqual(["ai_handoff"]);
  });

  it("a danger sign in the caption alerts at once, without the AI; the photo is kept", async () => {
    expect((await receive("image", "bohat khoon aa raha hai")).alerts).toBe(1);
    expect(aiCalls).toHaveLength(0);
    expect(await mediaOf(lastId)).toMatchObject({ kind: "image", mime_type: "image/jpeg" });
  });

  it("spots judging words in Urdu, Roman Urdu and English", () => {
    for (const t of ["Everything is normal", "sab theek hai", "سب ٹھیک ہے", "فکر نہ کریں", "Don't worry"]) expect(reassuring(t)).toBe(true);
    expect(reassuring("This test looks at your blood.")).toBe(false);
  });
});

describe("safety of the message pipeline", () => {
  beforeEach(reset);

  it("main AI model overloaded: the fallback model answers; a refused key is not retried", async () => {
    ai = { ...heard, transcript: "bohat khoon aa raha hai" };
    try {
      mainModelStatus = 503;
      expect((await receive("audio")).alerts).toBe(1);
      expect(aiCalls).toHaveLength(1);
      mainModelStatus = 403;
      await receive("audio");
      expect(aiCalls).toHaveLength(1);
      expect((await outs()).at(-1)!.source).toBe("ai_handoff");
    } finally {
      mainModelStatus = 0;
    }
  });

  it("a heavy sender no longer reaches the AI, but the danger rules still run", async () => {
    await service.from("messages").insert(Array.from({ length: 31 }, (_, i) => ({
      clinic_id: CLINIC_A_ID, phone: PHONE, direction: "in", source: "patient", status: "received", body: "x", wa_message_id: `wamid.V-many-${Date.now()}-${i}`,
    })));
    await receive("audio");
    expect(aiCalls).toHaveLength(0);
    expect((await outs())[0].source).toBe("ai_handoff");
    file = JPG;
    expect((await receive("image", "bohat khoon aa raha hai")).alerts).toBe(1);
  });

  it("WasenderAPI: the file comes through decrypt-media and voice replies use audioUrl", async () => {
    await service.from("clinics").update({ wa_provider: "wasender" }).eq("id", CLINIC_B_ID);
    await service.from("clinic_wa_secrets").upsert({ clinic_id: CLINIC_B_ID, wasender_api_key_enc: encryptSecret("fake-key-B"), wasender_webhook_secret_enc: encryptSecret("fake-hook-B") });
    await service.from("clinic_ai_settings").update({ enabled: true }).eq("clinic_id", CLINIC_B_ID);
    try {
      ai = { ...heard, transcript: "kya main kamra paint kar sakti hoon" };
      const id = `TESTV${Date.now()}`;
      const audioMessage = { url: "https://mmg.whatsapp.net/x", mediaKey: "k", mimetype: "audio/ogg" };
      const r = await handleWasenderWebhook(service, CLINIC_B_ID, JSON.stringify({
        event: "messages.received", data: { messages: { key: { id, fromMe: false, remoteJid: "1@lid", cleanedSenderPn: PHONE.slice(1) }, message: { audioMessage } } },
      }), "fake-hook-B");
      expect(r.status).toBe(200);
      expect(decrypted.at(-1)).toEqual({ data: { messages: { key: { id }, message: { audioMessage } } } });
      const o = await outs(CLINIC_B_ID);
      expect(o.map((m) => [m.source, m.kind])).toEqual([["ai_handoff", "text"], ["ai_handoff", "audio"]]);
      expect(o[1].voice_clip_id).toBe(CLIP_B_ID);
      expect(sent.at(-1)!.body).toMatchObject({ to: PHONE, audioUrl: expect.stringContaining("/voice-clips/") });
    } finally {
      await service.from("clinic_ai_settings").update({ enabled: false }).eq("clinic_id", CLINIC_B_ID);
    }
  });
});

describe("doctor tools: what reaches the form and the AI", () => {
  it("keeps only values the visit form accepts", () => {
    const d = cleanDraft({
      transcript: "x", bp_systolic: "120", bp_diastolic: "80", hb: "110", weight_kg: "62.5", blood_sugar: "95", sugar_type: "fasting", notes: " ok ",
      next_visit_on: "2026-12-21", prescription: [{ medicine: "Folic acid", dose: "1 tab" }, { medicine: "" }, null],
    }, "2026-12-07");
    expect(d.fields).toEqual({ bp_systolic: "120", bp_diastolic: "80", weight_kg: "62.5", blood_sugar: "95", sugar_type: "fasting", notes: "ok", next_visit_on: "2026-12-21" });
    expect(d.prescription).toEqual([{ medicine: "Folic acid", dose: "1 tab", frequency: "", duration: "", instructions: "" }]);
    expect(cleanDraft({ bp_systolic: "120", next_visit_on: "2020-01-01" }, "2026-12-07").fields).toEqual({});
  });

  it("removes the patient's name, phone and CNIC before the summary", () => {
    const t = hideIdentity("Ayesha Bibi came, ayesha says call 0300-1234567 or +923001234567, CNIC 35202-1234567-1. Hb 11.2", { full_name: "Ayesha Bibi" });
    expect(t).not.toMatch(/ayesha|bibi|1234567/i);
    expect(t).toContain("Hb 11.2");
  });
});
