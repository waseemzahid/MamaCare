import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { connectionFor, type Connection } from "@/lib/wa/connection";
import { graphBase, graphVersion } from "@/lib/wa/media";
import { templateText } from "@/lib/wa/texts";

/**
 * WhatsApp sender for both providers (Meta Cloud API or WasenderAPI, chosen per
 * clinic by the super admin). Every message is logged in `messages` first
 * (status queued), then sent, then its status updated.
 *
 * Safe by default:
 * - Not connected (or Meta without WHATSAPP_ACCESS_TOKEN): nothing is sent (not_configured).
 * - Only numbers in WHATSAPP_SEND_ALLOWLIST receive messages, unless
 *   WHATSAPP_SEND_TO_ALL=true (production with real, opted-in patients only).
 *   The test project holds FAKE phone numbers that may belong to strangers.
 *
 * `db` is the secret-key client; every query filters by clinic_id.
 */
export type Outgoing = {
  clinicId: string;
  /** Already loaded by the caller; omitted = looked up for this clinic. */
  connection?: Connection;
  to: string; // +92...
  personId?: string | null;
  source: "staff" | "reminder" | "danger_reply" | "auto_reply" | "staff_alert" | "system" | "ai_reply" | "ai_handoff" | "ai_report" | "delivery_update";
  text?: string;
  template?: { name: string; params: string[] };
  reminderId?: string | null;
  /** Week 19: the delivery update this message belongs to. */
  deliveryUpdateId?: string | null;
  sentBy?: string | null;
  existingId?: string; // a staff reply already inserted (queued) through RLS
  /** A doctor's recording (voice_clips), sent as a voice note. */
  voice?: { clipId: string; url: string; mime: string };
  kbEntryIds?: string[]; // ai_reply: approved knowledge base entries used
};

const WASENDER_URL = () => process.env.WASENDER_API_URL || "https://www.wasenderapi.com/api/send-message";
/** Wasender ids are prefixed so they never collide with Meta's wamid values. */
export const wasenderId = (id: string | number) => `ws:${id}`;

export function sendingAllowed(to: string): boolean {
  if (process.env.WHATSAPP_SEND_TO_ALL === "true") return true;
  const list = (process.env.WHATSAPP_SEND_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes(to);
}

type Result = { status: "sent" | "failed"; error?: string; wa_message_id?: string };

async function sendMeta(phoneNumberId: string, token: string, m: Outgoing): Promise<Result> {
  const payload = m.voice
    ? { messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "audio", audio: { link: m.voice.url, ...(m.voice.mime === "audio/ogg" ? { voice: true } : {}) } }
    : m.template
    ? {
        messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "template",
        template: {
          name: m.template.name, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          components: [{ type: "body", parameters: m.template.params.map((p) => ({ type: "text", text: p.replace(/\s*\n+\s*/g, " ").slice(0, 1000) })) }],
        },
      }
    : { messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "text", text: { body: (m.text ?? "").slice(0, 4096), preview_url: false } };
  const res = await fetch(`${graphBase()}/${graphVersion()}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok || !json.messages?.[0]?.id) {
    return { status: "failed", error: `HTTP ${res.status}${json.error?.code ? ` code ${json.error.code}` : ""}: ${(json.error?.message ?? "").slice(0, 200)}` };
  }
  return { status: "sent", wa_message_id: json.messages[0].id };
}

async function sendWasender(apiKey: string, body: { text: string } | { audioUrl: string }, to: string): Promise<Result> {
  const res = await fetch(WASENDER_URL(), {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ to, ...body }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; data?: { msgId?: string | number }; message?: string; retry_after?: number };
  if (!res.ok || !json.success || json.data?.msgId == null) {
    const wait = json.retry_after ? ` (retry after ${json.retry_after}s)` : "";
    return { status: "failed", error: `WasenderAPI HTTP ${res.status}: ${(json.message ?? "").slice(0, 200)}${wait}` };
  }
  return { status: "sent", wa_message_id: wasenderId(json.data.msgId) };
}

export async function sendAndLog(db: SupabaseClient, m: Outgoing): Promise<{ id: string; status: string }> {
  const conn = m.connection === undefined ? await connectionFor(db, m.clinicId) : m.connection;
  // WasenderAPI has no templates: the same wording goes as plain text.
  const plain = m.template && conn?.provider === "wasender" ? templateText(m.template) : null;

  let id = m.existingId;
  if (!id) {
    const { data, error } = await db.from("messages").insert({
      clinic_id: m.clinicId, person_id: m.personId ?? null, phone: m.to, direction: "out",
      kind: m.voice ? "audio" : m.template && !plain ? "template" : "text", voice_clip_id: m.voice?.clipId ?? null,
      body: plain ?? m.text ?? (m.template ? m.template.params.join(" | ").slice(0, 4096) : null),
      template_name: m.template?.name ?? null, source: m.source, status: "queued",
      reminder_id: m.reminderId ?? null, delivery_update_id: m.deliveryUpdateId ?? null, sent_by: m.sentBy ?? null, kb_entry_ids: m.kbEntryIds?.length ? m.kbEntryIds : null,
    }).select("id").single();
    if (error || !data) throw new Error(`Could not log the message: ${error?.message}`);
    id = data.id as string;
  }

  const finish = async (status: string, extra: { error?: string; wa_message_id?: string } = {}) => {
    await db.from("messages").update({ status, error: extra.error ?? null, wa_message_id: extra.wa_message_id ?? null })
      .eq("id", id).eq("clinic_id", m.clinicId);
    return { id: id!, status };
  };

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!conn || (conn.provider === "meta" && !token)) return finish("not_configured");
  if (!sendingAllowed(m.to)) return finish("blocked", { error: "Not on WHATSAPP_SEND_ALLOWLIST" });

  try {
    const r = conn.provider === "meta"
      ? await sendMeta(conn.phoneNumberId, token!, m)
      : await sendWasender(conn.apiKey, m.voice ? { audioUrl: m.voice.url } : { text: (plain ?? m.text ?? "").slice(0, 4096) }, m.to);
    return finish(r.status, { error: r.error, wa_message_id: r.wa_message_id });
  } catch {
    return finish("failed", { error: "Network error or timeout" });
  }
}

export const TEMPLATES = {
  reminder: () => process.env.WHATSAPP_TEMPLATE_REMINDER || "mamacare_reminder",
  staffAlert: () => process.env.WHATSAPP_TEMPLATE_STAFF_ALERT || "mamacare_staff_alert",
  deliveryUpdate: () => process.env.WHATSAPP_TEMPLATE_DELIVERY_UPDATE || "mamacare_delivery_update",
};
