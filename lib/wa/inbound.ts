import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { aiEnabledFor, aiPausedFor, askAssistant, type AssistantResult } from "@/lib/ai/assistant";
import { detectDanger, type DangerSign } from "@/lib/danger";
import { connectionFor, wasenderEnabled, type Connection } from "@/lib/wa/connection";
import { sendAndLog, TEMPLATES, wasenderId } from "@/lib/wa/send";
import { toE164 } from "@/lib/wa/signature";
import { autoReply, dangerReply, handoffReply, optKeyword, orangeReply, signsText, startReply, stopReply, voiceReply } from "@/lib/wa/texts";

/**
 * Handles verified webhook payloads (Design Document Section 5), from Meta or
 * from WasenderAPI, whichever the clinic uses:
 *   1. the receiving number (Meta phone_number_id) or the clinic's own Wasender
 *      webhook URL + secret picks exactly ONE clinic;
 *   2. the sender is looked up by phone ONLY inside that clinic;
 *   3. the message is stored, then the danger-sign rules run first;
 *   4. danger: open alert + "go to hospital" reply + WhatsApp to staff;
 *   5. otherwise, if the clinic turned the AI assistant on (and staff have not
 *      taken over this chat): an answer from the approved knowledge base, or
 *      "I am informing the doctor"; the AI is also the second danger check;
 *   6. without the AI: a fixed acknowledgement.
 * `db` is the secret-key client: every query below filters by clinic_id.
 */
export type Clinic = { id: string; name: string; phone: string | null; connection: Connection };
/** One incoming message, provider-neutral. */
export type InMessage = { from: string; id: string; kind: string; body: string | null };
/** One delivery status, provider-neutral (queued | sent | delivered | read | failed). */
export type InStatus = { id: string; status: string; error?: string | null };
type Person = { id: string; full_name: string };

type WaMessage = {
  from: string; id: string; type: string;
  text?: { body?: string }; button?: { text?: string }; image?: { caption?: string }; document?: { caption?: string };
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

function metaContent(m: WaMessage): { kind: string; body: string | null } {
  switch (m.type) {
    case "text": return { kind: "text", body: m.text?.body ?? null };
    case "button": return { kind: "text", body: m.button?.text ?? null };
    case "interactive": return { kind: "text", body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null };
    case "image": return { kind: "image", body: m.image?.caption ?? null };
    case "document": return { kind: "document", body: m.document?.caption ?? null };
    case "audio": case "voice": return { kind: "audio", body: null };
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

async function repliedRecently(db: SupabaseClient, clinicId: string, phone: string, source: string, hours = AUTO_REPLY_GAP_HOURS): Promise<boolean> {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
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

async function raiseAlert(
  db: SupabaseClient, clinic: Clinic,
  a: { messageId: string; phone: string; person: Person | null; severity: "red" | "orange"; signs: DangerSign[]; source: "rules" | "ai" },
  sum: InboundSummary,
) {
  const { error } = await db.from("ai_alerts").insert({
    clinic_id: clinic.id, person_id: a.person?.id ?? null, message_id: a.messageId, phone: a.phone,
    severity: a.severity, signs: a.signs, source: a.source,
  });
  if (error) throw new Error(`alert: ${error.message}`);
  sum.alerts++;
  const base = { clinicId: clinic.id, connection: clinic.connection, to: a.phone, personId: a.person?.id ?? null };
  await sendAndLog(db, { ...base, source: "danger_reply", text: a.severity === "red" ? dangerReply(clinic.name, clinic.phone) : orangeReply(clinic.name, clinic.phone) });
  if (a.severity === "red") await alertStaff(db, clinic, a.person ? `${a.person.full_name} (${a.phone})` : a.phone, a.signs);
}

async function handleMessage(db: SupabaseClient, clinic: Clinic, m: InMessage, sum: InboundSummary) {
  const phone = toE164(m.from);
  if (!phone || !m.id) { sum.ignored++; return; }
  const { kind, body } = m;
  const person = await personFor(db, clinic.id, phone);

  const { data: stored, error } = await db.from("messages").insert({
    clinic_id: clinic.id, person_id: person?.id ?? null, phone, direction: "in", kind,
    body: body?.slice(0, 4096) ?? null, source: "patient", wa_message_id: m.id.slice(0, 200), status: "received",
  }).select("id").single();
  if (error?.code === "23505") { sum.duplicates++; return; } // provider retried: already handled
  if (error || !stored) throw new Error(`store message: ${error?.message}`);
  sum.stored++;

  const base = { clinicId: clinic.id, connection: clinic.connection, to: phone, personId: person?.id ?? null };

  if (body) {
    const kw = kind === "text" ? optKeyword(body) : null;
    if (kw) {
      await db.from("persons").update({ whatsapp_opt_in: kw === "start" }).eq("clinic_id", clinic.id).eq("phone", phone);
      await sendAndLog(db, { ...base, source: "system", text: kw === "stop" ? stopReply : startReply });
      return;
    }
    const danger = detectDanger(body);
    if (danger.severity) {
      await raiseAlert(db, clinic, { messageId: stored.id, phone, person, severity: danger.severity, signs: danger.signs, source: "rules" }, sum);
      return;
    }
    if (kind === "text" && (await aiEnabledFor(db, clinic.id)) && !(await aiPausedFor(db, clinic.id, phone))) {
      let r: AssistantResult;
      try {
        r = await askAssistant(db, { clinicId: clinic.id, personId: person?.id ?? null, text: body });
      } catch (e) {
        console.error("[ai] assistant failed:", e instanceof Error ? e.message : "unknown");
        r = { kind: "handoff", reason: "AI unavailable" };
      }
      if (r.kind === "danger") {
        await raiseAlert(db, clinic, { messageId: stored.id, phone, person, severity: "red", signs: r.signs, source: "ai" }, sum);
      } else if (r.kind === "answer") {
        await sendAndLog(db, { ...base, source: "ai_reply", text: r.text, kbEntryIds: r.kbIds });
      } else if (!(await repliedRecently(db, clinic.id, phone, "ai_handoff", 2))) {
        await sendAndLog(db, { ...base, source: "ai_handoff", text: handoffReply(clinic.name, clinic.phone) });
      }
      return;
    }
  }
  if (kind === "audio") {
    if (!(await repliedRecently(db, clinic.id, phone, "auto_reply"))) {
      await sendAndLog(db, { ...base, source: "auto_reply", text: voiceReply(clinic.name, clinic.phone) });
    }
    return;
  }
  if (!(await repliedRecently(db, clinic.id, phone, "auto_reply"))) {
    await sendAndLog(db, { ...base, source: "auto_reply", text: autoReply(clinic.name, clinic.phone) });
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

function wasenderContent(m: WsMessage): { kind: string; body: string | null } {
  const raw = m.message ?? {};
  const body = typeof m.messageBody === "string" && m.messageBody.trim() ? m.messageBody : null;
  if ("audioMessage" in raw || "pttMessage" in raw) return { kind: "audio", body: null };
  if ("imageMessage" in raw) return { kind: "image", body };
  if ("documentMessage" in raw || "documentWithCaptionMessage" in raw) return { kind: "document", body };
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
