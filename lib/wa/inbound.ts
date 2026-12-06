import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { detectDanger } from "@/lib/danger";
import { sendAndLog, TEMPLATES } from "@/lib/wa/send";
import { toE164 } from "@/lib/wa/signature";
import { autoReply, dangerReply, optKeyword, orangeReply, signsText, startReply, stopReply, voiceReply } from "@/lib/wa/texts";

/**
 * Handles one verified webhook payload from Meta (Design Document Section 5):
 *   1. the receiving number (phone_number_id) picks exactly ONE clinic;
 *   2. the sender is looked up by phone ONLY inside that clinic;
 *   3. the message is stored, then the danger-sign rules run first;
 *   4. danger: open alert + "go to hospital" reply + WhatsApp to staff;
 *      otherwise a fixed acknowledgement (no AI yet).
 * `db` is the secret-key client: every query below filters by clinic_id.
 */
type Clinic = { id: string; name: string; phone: string | null; wa_phone_number_id: string };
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

function contentOf(m: WaMessage): { kind: string; body: string | null } {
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

async function clinicFor(db: SupabaseClient, phoneNumberId: string | undefined): Promise<Clinic | null> {
  if (!phoneNumberId || !/^[0-9]{5,30}$/.test(phoneNumberId)) return null;
  const { data } = await db.from("clinics").select("id, name, phone, wa_phone_number_id, status")
    .eq("wa_phone_number_id", phoneNumberId).maybeSingle();
  return data && data.status === "active" ? (data as Clinic) : null; // suspended clinics: nothing is processed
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
      clinicId: clinic.id, phoneNumberId: clinic.wa_phone_number_id, to, source: "staff_alert",
      template: { name: TEMPLATES.staffAlert(), params: [who, signsText(signs), clinic.name] },
    });
  }
}

async function handleStatus(db: SupabaseClient, clinic: Clinic, s: WaStatus) {
  if (!s.id || !(s.status in STATUS_RANK)) return;
  const { data: row } = await db.from("messages").select("id, status")
    .eq("clinic_id", clinic.id).eq("wa_message_id", s.id).maybeSingle();
  if (!row || (STATUS_RANK[row.status] ?? 0) >= STATUS_RANK[s.status]) return; // never go backwards
  const error = s.status === "failed" ? `${s.errors?.[0]?.code ?? ""} ${s.errors?.[0]?.title ?? ""}`.trim().slice(0, 300) : null;
  await db.from("messages").update({ status: s.status, error }).eq("id", row.id).eq("clinic_id", clinic.id);
}

async function handleMessage(db: SupabaseClient, clinic: Clinic, m: WaMessage, sum: InboundSummary) {
  const phone = toE164(m.from);
  if (!phone || !m.id) { sum.ignored++; return; }
  const { kind, body } = contentOf(m);
  const person = await personFor(db, clinic.id, phone);

  const { data: stored, error } = await db.from("messages").insert({
    clinic_id: clinic.id, person_id: person?.id ?? null, phone, direction: "in", kind,
    body: body?.slice(0, 4096) ?? null, source: "patient", wa_message_id: m.id.slice(0, 200), status: "received",
  }).select("id").single();
  if (error?.code === "23505") { sum.duplicates++; return; } // Meta retried: already handled
  if (error || !stored) throw new Error(`store message: ${error?.message}`);
  sum.stored++;

  const base = { clinicId: clinic.id, phoneNumberId: clinic.wa_phone_number_id, to: phone, personId: person?.id ?? null };

  if (body) {
    const kw = kind === "text" ? optKeyword(body) : null;
    if (kw) {
      await db.from("persons").update({ whatsapp_opt_in: kw === "start" }).eq("clinic_id", clinic.id).eq("phone", phone);
      await sendAndLog(db, { ...base, source: "system", text: kw === "stop" ? stopReply : startReply });
      return;
    }
    const danger = detectDanger(body);
    if (danger.severity) {
      const { error: aErr } = await db.from("ai_alerts").insert({
        clinic_id: clinic.id, person_id: person?.id ?? null, message_id: stored.id, phone,
        severity: danger.severity, signs: danger.signs, source: "rules",
      });
      if (aErr) throw new Error(`alert: ${aErr.message}`);
      sum.alerts++;
      await sendAndLog(db, { ...base, source: "danger_reply", text: danger.severity === "red" ? dangerReply(clinic.name, clinic.phone) : orangeReply(clinic.name, clinic.phone) });
      if (danger.severity === "red") await alertStaff(db, clinic, person ? `${person.full_name} (${phone})` : phone, danger.signs);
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
      const clinic = await clinicFor(db, change.value.metadata?.phone_number_id);
      if (!clinic) { sum.ignored += (change.value.messages?.length ?? 0); continue; }
      for (const s of change.value.statuses ?? []) { await handleStatus(db, clinic, s); sum.statuses++; }
      for (const m of change.value.messages ?? []) await handleMessage(db, clinic, m, sum);
    }
  }
  return sum;
}
