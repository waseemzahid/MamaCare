import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { aiEnabledFor, aiPausedFor, askAssistant, type AssistantResult } from "@/lib/ai/assistant";
import { readReport, transcribeVoice, type Heard } from "@/lib/ai/patient-media";
import { detectDanger, type DangerSign } from "@/lib/danger";
import { connectionFor, wasenderEnabled, type Connection } from "@/lib/wa/connection";
import { storeMedia, type MediaRef, type StoredMedia } from "@/lib/wa/media";
import { sendAndLog, TEMPLATES, wasenderId } from "@/lib/wa/send";
import { toE164 } from "@/lib/wa/signature";
import { autoReply, dangerReply, handoffReply, optKeyword, orangeReply, signsText, startReply, stopReply, unclearReply, voiceReply, voiceSavedReply } from "@/lib/wa/texts";

/**
 * Handles verified webhook payloads (Design Document Section 5), from Meta or
 * from WasenderAPI, whichever the clinic uses:
 *   1. the receiving number (Meta phone_number_id) or the clinic's own Wasender
 *      webhook URL + secret picks exactly ONE clinic;
 *   2. the sender is looked up by phone ONLY inside that clinic;
 *   3. the message is stored, then the danger-sign rules run first;
 *   4. danger: open alert + "go to hospital" reply + WhatsApp to staff;
 *   5. voice notes are written down by the AI and then follow the same path;
 *      report photos are explained without judging them (lib/ai/patient-media.ts);
 *   6. otherwise, if the clinic turned the AI assistant on (and staff have not
 *      taken over this chat): an answer from the approved knowledge base, or
 *      "I am informing the doctor"; the AI is also the second danger check;
 *   7. without the AI: a fixed acknowledgement.
 * `db` is the secret-key client: every query below filters by clinic_id.
 */
export type Clinic = { id: string; name: string; phone: string | null; connection: Connection };
/** One incoming message, provider-neutral. */
export type InMessage = { from: string; id: string; kind: string; body: string | null; media?: MediaRef };
/** One delivery status, provider-neutral (queued | sent | delivered | read | failed). */
export type InStatus = { id: string; status: string; error?: string | null };
type Person = { id: string; full_name: string };

type WaMessage = {
  from: string; id: string; type: string;
  text?: { body?: string }; button?: { text?: string }; image?: { id?: string; caption?: string }; document?: { id?: string; caption?: string };
  audio?: { id?: string }; voice?: { id?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
};
type WaStatus = { id: string; status: string; errors?: { code?: number; title?: string }[] };
type Payload = {
  object?: string;
  entry?: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; messages?: WaMessage[]; statuses?: WaStatus[] } }[] }[];
};

export type InboundSummary = { stored: number; duplicates: number; alerts: number; ignored: number; statuses: number };

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
const AUTO_REPLY_GAP_HOURS = 12;
/** Past this many messages an hour from one number, the AI is not asked (the fixed rules still run). */
const AI_MESSAGES_PER_HOUR = 30;

type Content = Pick<InMessage, "kind" | "body" | "media">;
function metaContent(m: WaMessage): Content {
  const media = (id?: string): MediaRef | undefined => (id ? { provider: "meta", id } : undefined);
  switch (m.type) {
    case "text": return { kind: "text", body: m.text?.body ?? null };
    case "button": return { kind: "text", body: m.button?.text ?? null };
    case "interactive": return { kind: "text", body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null };
    case "image": return { kind: "image", body: m.image?.caption ?? null, media: media(m.image?.id) };
    case "document": return { kind: "document", body: m.document?.caption ?? null, media: media(m.document?.id) };
    case "audio": case "voice": return { kind: "audio", body: null, media: media(m.audio?.id ?? m.voice?.id) };
    default: return { kind: "other", body: null };
  }
}

/** Meta: the receiving number's clinic, only if it is active and set to Meta. */
async function metaClinic(db: SupabaseClient, phoneNumberId: string | undefined): Promise<Clinic | null> {
  if (!phoneNumberId || !/^[0-9]{5,30}$/.test(phoneNumberId)) return null;
  const { data } = await db.from("clinics").select("id, name, phone, wa_phone_number_id, wa_provider, status")
    .eq("wa_phone_number_id", phoneNumberId).maybeSingle();
  if (!data || data.status !== "active" || data.wa_provider !== "meta") return null; // suspended clinics: nothing is processed
  return { id: data.id, name: data.name, phone: data.phone, connection: { provider: "meta", phoneNumberId } };
}

/** WasenderAPI: the clinic named in the webhook URL (its secret was already checked). */
export async function wasenderClinic(db: SupabaseClient, clinicId: string): Promise<Clinic | null> {
  if (!wasenderEnabled()) return null;
  const { data } = await db.from("clinics").select("id, name, phone, wa_provider, status").eq("id", clinicId).maybeSingle();
  if (!data || data.status !== "active" || data.wa_provider !== "wasender") return null;
  return { id: data.id, name: data.name, phone: data.phone, connection: await connectionFor(db, clinicId) };
}

/** The patient with this number IN THIS CLINIC; prefers someone with an active pregnancy. */
async function personFor(db: SupabaseClient, clinicId: string, phone: string): Promise<Person | null> {
  const { data: people } = await db.from("persons").select("id, full_name")
    .eq("clinic_id", clinicId).eq("phone", phone).order("created_at").limit(10);
  if (!people?.length) return null;
  if (people.length > 1) {
    const { data: preg } = await db.from("pregnancies").select("person_id")
      .eq("clinic_id", clinicId).eq("status", "active").in("person_id", people.map((p) => p.id)).limit(1);
    const hit = preg?.[0] && people.find((p) => p.id === preg[0].person_id);
    if (hit) return hit;
  }
  return people[0];
}

async function repliedRecently(db: SupabaseClient, clinicId: string, phone: string, source: string): Promise<boolean> {
  const since = new Date(Date.now() - AUTO_REPLY_GAP_HOURS * 3600_000).toISOString();
  const { count } = await db.from("messages").select("id", { count: "exact", head: true })
    .eq("clinic_id", clinicId).eq("phone", phone).eq("direction", "out").eq("source", source).gte("created_at", since);
  return (count ?? 0) > 0;
}

async function alertStaff(db: SupabaseClient, clinic: Clinic, who: string, signs: string[]) {
  const { data: staff } = await db.from("staff").select("alert_whatsapp")
    .eq("clinic_id", clinic.id).not("alert_whatsapp", "is", null);
  const numbers = [...new Set((staff ?? []).map((s) => s.alert_whatsapp as string))];
  for (const to of numbers) {
    await sendAndLog(db, {
      clinicId: clinic.id, connection: clinic.connection, to, source: "staff_alert",
      template: { name: TEMPLATES.staffAlert(), params: [who, signsText(signs), clinic.name] },
    });
  }
}

async function handleStatus(db: SupabaseClient, clinic: Clinic, s: InStatus) {
  if (!s.id || !(s.status in STATUS_RANK)) return;
  const { data: row } = await db.from("messages").select("id, status")
    .eq("clinic_id", clinic.id).eq("wa_message_id", s.id).maybeSingle();
  if (!row || (STATUS_RANK[row.status] ?? 0) >= STATUS_RANK[s.status]) return; // never go backwards
  const error = s.status === "failed" ? (s.error ?? "").slice(0, 300) || null : null;
  await db.from("messages").update({ status: s.status, error }).eq("id", row.id).eq("clinic_id", clinic.id);
}

/** The hand-over message is skipped only while the last thing we sent this number is already a hand-over (so the chat is still under Needs doctor). */
async function handoffPending(db: SupabaseClient, clinicId: string, phone: string): Promise<boolean> {
  const { data } = await db.from("messages").select("source, created_at")
    .eq("clinic_id", clinicId).eq("phone", phone).eq("direction", "out").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data?.source === "ai_handoff" && Date.now() - Date.parse(data.created_at) < 2 * 3600_000;
}

async function aiLimitReached(db: SupabaseClient, clinicId: string, phone: string): Promise<boolean> {
  const { count } = await db.from("messages").select("id", { count: "exact", head: true })
    .eq("clinic_id", clinicId).eq("phone", phone).eq("direction", "in").gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  return (count ?? 0) > AI_MESSAGES_PER_HOUR;
}

type Chat = { db: SupabaseClient; clinic: Clinic; phone: string; person: Person | null; messageId: string; spoken: boolean; sum: InboundSummary };
const to = (c: Chat) => ({ clinicId: c.clinic.id, connection: c.clinic.connection, to: c.phone, personId: c.person?.id ?? null });

/** After the text reply to a VOICE NOTE: the same answer in the doctor's own recorded voice, if there is one. Never blocks anything else. */
async function sendVoice(c: Chat, source: "danger_reply" | "ai_handoff" | "ai_reply", purpose: "danger" | "handoff" | "kb", kbEntryId?: string) {
  if (!c.spoken) return;
  try {
    let q = c.db.from("voice_clips").select("id, storage_path, mime_type").eq("clinic_id", c.clinic.id).eq("purpose", purpose).eq("active", true);
    if (kbEntryId) q = q.eq("kb_entry_id", kbEntryId);
    const { data: clip } = await q.maybeSingle();
    const { data: link } = clip ? await c.db.storage.from("voice-clips").createSignedUrl(clip.storage_path, 600) : { data: null };
    if (clip && link) await sendAndLog(c.db, { ...to(c), source, voice: { clipId: clip.id, url: link.signedUrl, mime: clip.mime_type } });
  } catch (e) {
    console.error("[wa] voice reply:", e instanceof Error ? e.message : "unknown");
  }
}

async function raiseAlert(c: Chat, a: { severity: "red" | "orange"; signs: DangerSign[]; source: "rules" | "ai" }) {
  const { db, clinic, person, phone } = c;
  const { error } = await db.from("ai_alerts").insert({
    clinic_id: clinic.id, person_id: person?.id ?? null, message_id: c.messageId, phone, severity: a.severity, signs: a.signs, source: a.source,
  });
  if (error) throw new Error(`alert: ${error.message}`);
  c.sum.alerts++;
  // A problem telling the patient must never stop the staff alert, and the other way round.
  try {
    await sendAndLog(db, { ...to(c), source: "danger_reply", text: a.severity === "red" ? dangerReply(clinic.name, clinic.phone) : orangeReply(clinic.name, clinic.phone) });
  } catch (e) {
    console.error("[wa] danger reply:", e instanceof Error ? e.message : "unknown");
  }
  if (a.severity === "red") {
    try {
      await alertStaff(db, clinic, person ? `${person.full_name} (${phone})` : phone, a.signs);
    } catch (e) {
      console.error("[wa] staff alert:", e instanceof Error ? e.message : "unknown");
    }
    await sendVoice(c, "danger_reply", "danger");
  }
}

async function handOver(c: Chat, text: string) {
  if (await handoffPending(c.db, c.clinic.id, c.phone)) return;
  await sendAndLog(c.db, { ...to(c), source: "ai_handoff", text });
  await sendVoice(c, "ai_handoff", "handoff");
}

/** A question in words (typed, or written down from a voice note) with no danger sign: the AI answers or hands over. */
async function answer(c: Chat, text: string) {
  let r: AssistantResult;
  try {
    r = await askAssistant(c.db, { clinicId: c.clinic.id, personId: c.person?.id ?? null, text });
  } catch (e) {
    console.error("[ai] assistant failed:", e instanceof Error ? e.message : "unknown");
    r = { kind: "handoff", reason: "AI unavailable" };
  }
  if (r.kind === "danger") return raiseAlert(c, { severity: "red", signs: r.signs, source: "ai" });
  if (r.kind === "handoff") return handOver(c, handoffReply(c.clinic.name, c.clinic.phone));
  await sendAndLog(c.db, { ...to(c), source: "ai_reply", text: r.text, kbEntryIds: r.kbIds });
  if (r.kbIds.length === 1) await sendVoice(c, "ai_reply", "kb", r.kbIds[0]);
}

/** Returns true when the message is fully dealt with. In a chat staff took over, only danger is acted on. */
async function voiceNote(c: Chat, media: StoredMedia | null, paused: boolean): Promise<boolean> {
  let heard: Heard | null = null;
  if (media) {
    try {
      heard = await transcribeVoice(media);
      if (heard.text) await c.db.from("message_media").update({ transcript: heard.text }).eq("id", media.id).eq("clinic_id", c.clinic.id);
    } catch (e) {
      console.error("[ai] voice note:", e instanceof Error ? e.message : "unknown");
    }
  }
  if (heard?.severity) { await raiseAlert(c, { severity: heard.severity, signs: heard.signs, source: heard.by }); return true; }
  if (paused) return false;
  if (!heard?.clear) await handOver(c, unclearReply(c.clinic.name, c.clinic.phone));
  else await answer(c, heard.text);
  return true;
}

async function reportPhoto(c: Chat, media: StoredMedia | null, caption: string | null, paused: boolean): Promise<boolean> {
  let r: Awaited<ReturnType<typeof readReport>> | null = null;
  if (media) {
    try {
      r = await readReport(media, caption);
      if (r.values.length) await c.db.from("message_media").update({ extracted: r.values }).eq("id", media.id).eq("clinic_id", c.clinic.id);
    } catch (e) {
      console.error("[ai] report photo:", e instanceof Error ? e.message : "unknown");
    }
  }
  if (r?.kind === "danger") { await raiseAlert(c, { severity: "red", signs: r.signs, source: "ai" }); return true; }
  if (paused) return false;
  if (r?.kind === "explain") await sendAndLog(c.db, { ...to(c), source: "ai_report", text: r.text });
  else await handOver(c, media ? handoffReply(c.clinic.name, c.clinic.phone) : unclearReply(c.clinic.name, c.clinic.phone));
  return true;
}

async function handleMessage(db: SupabaseClient, clinic: Clinic, m: InMessage, sum: InboundSummary) {
  const phone = toE164(m.from);
  if (!phone || !m.id) { sum.ignored++; return; }
  const person = await personFor(db, clinic.id, phone);

  const { data: stored, error } = await db.from("messages").insert({
    clinic_id: clinic.id, person_id: person?.id ?? null, phone, direction: "in", kind: m.kind,
    body: m.body?.slice(0, 4096) ?? null, source: "patient", wa_message_id: m.id.slice(0, 200), status: "received",
  }).select("id").single();
  if (error?.code === "23505") { sum.duplicates++; return; } // provider retried: already handled
  if (error || !stored) throw new Error(`store message: ${error?.message}`);
  sum.stored++;

  const c: Chat = { db, clinic, phone, person, messageId: stored.id, spoken: m.kind === "audio", sum };
  try {
    await respond(c, m);
  } catch (e) {
    // Forget the message so the provider's retry is handled again and a danger sign is never lost.
    // If an alert already points at it, the delete is refused and the message stays.
    const { data: file } = await db.from("message_media").select("storage_path").eq("clinic_id", clinic.id).eq("message_id", stored.id).maybeSingle();
    const { error: kept } = await db.from("messages").delete().eq("clinic_id", clinic.id).eq("id", stored.id);
    if (!kept && file) await db.storage.from("wa-media").remove([file.storage_path]);
    throw e;
  }
}

async function respond(c: Chat, m: InMessage) {
  const { db, clinic, phone } = c;
  const { kind, body } = m;
  const keepFile = () => storeMedia(db, clinic.connection, clinic.id, c.messageId, kind, m.media);

  if (body) {
    const kw = kind === "text" ? optKeyword(body) : null;
    if (kw) {
      await db.from("persons").update({ whatsapp_opt_in: kw === "start" }).eq("clinic_id", clinic.id).eq("phone", phone);
      await sendAndLog(db, { ...to(c), source: "system", text: kw === "stop" ? stopReply : startReply });
      return;
    }
    const danger = detectDanger(body);
    if (danger.severity) {
      await raiseAlert(c, { severity: danger.severity, signs: danger.signs, source: "rules" });
      await keepFile();
      return;
    }
  }
  const media = await keepFile(); // staff can open the file in the inbox, with or without the AI
  const ai = (kind === "text" ? Boolean(body) : kind !== "other") && (await aiEnabledFor(db, clinic.id));
  if (ai) {
    const paused = await aiPausedFor(db, clinic.id, phone);
    if (await aiLimitReached(db, clinic.id, phone)) {
      if (!paused) return handOver(c, handoffReply(clinic.name, clinic.phone));
    } else if (kind === "text") {
      if (!paused) return answer(c, body!);
    } else if (await (kind === "audio" ? voiceNote(c, media, paused) : reportPhoto(c, media, body, paused))) {
      return;
    }
  }
  if (!(await repliedRecently(db, clinic.id, phone, "auto_reply"))) {
    const text = kind !== "audio" ? autoReply : media ? voiceSavedReply : voiceReply;
    await sendAndLog(db, { ...to(c), source: "auto_reply", text: text(clinic.name, clinic.phone) });
  }
}

export async function processWebhook(db: SupabaseClient, payload: Payload): Promise<InboundSummary> {
  const sum: InboundSummary = { stored: 0, duplicates: 0, alerts: 0, ignored: 0, statuses: 0 };
  if (payload?.object !== "whatsapp_business_account") return sum;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages" || !change.value) continue;
      const clinic = await metaClinic(db, change.value.metadata?.phone_number_id);
      if (!clinic) { sum.ignored += (change.value.messages?.length ?? 0); continue; }
      for (const s of change.value.statuses ?? []) {
        await handleStatus(db, clinic, { id: s.id, status: s.status, error: `${s.errors?.[0]?.code ?? ""} ${s.errors?.[0]?.title ?? ""}`.trim() });
        sum.statuses++;
      }
      for (const m of change.value.messages ?? []) await handleMessage(db, clinic, { from: m.from, id: m.id, ...metaContent(m) }, sum);
    }
  }
  return sum;
}

// ---------------------------------------------------------------------------
// WasenderAPI (unofficial; per-clinic webhook URL). Payload shapes from
// wasenderapi.com/api-docs: messages.received / messages.upsert carry
// data.messages (one object or a list); messages.update carries data.key.id and
// data.update.status (0 error, 1 pending, 2 sent, 3 delivered, 4 read, 5 played).
// ---------------------------------------------------------------------------
type WsKey = { id?: string; fromMe?: boolean; remoteJid?: string; senderPn?: string; cleanedSenderPn?: string };
type WsMessage = { key?: WsKey; messageBody?: string | null; message?: Record<string, unknown> | null };
type WsUpdate = { key?: WsKey; update?: { status?: number } };
export type WasenderPayload = { event?: string; data?: { messages?: WsMessage | WsMessage[]; key?: WsKey; update?: { status?: number } } | WsUpdate[] };

const WS_STATUS: Record<number, string> = { 0: "failed", 1: "queued", 2: "sent", 3: "delivered", 4: "read", 5: "read" };
const list = <T,>(x: T | T[] | undefined | null): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

function wasenderContent(m: WsMessage): Content {
  let raw = m.message ?? {};
  const wrapped = (raw.documentWithCaptionMessage as { message?: Record<string, unknown> } | undefined)?.message;
  if (wrapped) raw = wrapped;
  const media = (from: string, type: "audioMessage" | "imageMessage" | "documentMessage"): MediaRef | undefined => {
    const content = raw[from];
    return content && typeof content === "object" && m.key?.id ? { provider: "wasender", keyId: m.key.id, type, content: content as Record<string, unknown> } : undefined;
  };
  const body = typeof m.messageBody === "string" && m.messageBody.trim() ? m.messageBody : null;
  if ("audioMessage" in raw) return { kind: "audio", body: null, media: media("audioMessage", "audioMessage") };
  if ("pttMessage" in raw) return { kind: "audio", body: null, media: media("pttMessage", "audioMessage") };
  if ("imageMessage" in raw) return { kind: "image", body, media: media("imageMessage", "imageMessage") };
  if ("documentMessage" in raw || "documentWithCaptionMessage" in raw) return { kind: "document", body, media: media("documentMessage", "documentMessage") };
  if (body) return { kind: "text", body };
  return { kind: "other", body: null };
}

/** Sender number of a private chat; groups, our own messages and LID-only senders are skipped. */
function wasenderFrom(k: WsKey | undefined): string | null {
  if (!k || k.fromMe) return null;
  if ((k.remoteJid ?? "").endsWith("@g.us") || (k.remoteJid ?? "").endsWith("@broadcast")) return null;
  const pn = k.cleanedSenderPn ?? (k.senderPn ?? "").split("@")[0] ?? "";
  if (pn) return pn;
  const jid = k.remoteJid ?? "";
  return jid.endsWith("@s.whatsapp.net") ? jid.split("@")[0] : null;
}

/** Call only after the clinic's webhook secret has been verified. */
export async function processWasender(db: SupabaseClient, clinic: Clinic, payload: WasenderPayload): Promise<InboundSummary> {
  const sum: InboundSummary = { stored: 0, duplicates: 0, alerts: 0, ignored: 0, statuses: 0 };
  const event = payload?.event ?? "";
  if (event === "messages.received" || event === "messages.upsert") {
    const data = Array.isArray(payload.data) ? undefined : payload.data;
    for (const m of list(data?.messages)) {
      const from = wasenderFrom(m.key);
      if (!from || !m.key?.id) { sum.ignored++; continue; }
      await handleMessage(db, clinic, { from, id: wasenderId(m.key.id).slice(0, 200), ...wasenderContent(m) }, sum);
    }
  } else if (event === "messages.update") {
    for (const u of list(payload.data as WsUpdate | WsUpdate[] | undefined)) {
      const status = WS_STATUS[u.update?.status ?? -1];
      if (!u.key?.id || !status) continue;
      await handleStatus(db, clinic, { id: wasenderId(u.key.id), status, error: status === "failed" ? "WasenderAPI reported an error" : null });
      sum.statuses++;
    }
  }
  return sum; // session.status and other events: nothing to store
}
