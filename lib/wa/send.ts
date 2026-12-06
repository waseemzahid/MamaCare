import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * WhatsApp Cloud API sender. Every message is logged in `messages` first
 * (status queued), then sent, then its status updated.
 *
 * Safe by default:
 * - Without WHATSAPP_ACCESS_TOKEN nothing is sent (status not_configured).
 * - Only numbers in WHATSAPP_SEND_ALLOWLIST receive messages, unless
 *   WHATSAPP_SEND_TO_ALL=true (production with real, opted-in patients only).
 *   The test project holds FAKE phone numbers that may belong to strangers.
 *
 * `db` is the secret-key client; every query filters by clinic_id.
 */
export type Outgoing = {
  clinicId: string;
  phoneNumberId: string | null;
  to: string; // +92...
  personId?: string | null;
  source: "staff" | "reminder" | "danger_reply" | "auto_reply" | "staff_alert" | "system";
  text?: string;
  template?: { name: string; params: string[] };
  reminderId?: string | null;
  sentBy?: string | null;
  existingId?: string; // a staff reply already inserted (queued) through RLS
};

const API_VERSION = () => process.env.WHATSAPP_API_VERSION || "v21.0";

export function sendingAllowed(to: string): boolean {
  if (process.env.WHATSAPP_SEND_TO_ALL === "true") return true;
  const list = (process.env.WHATSAPP_SEND_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes(to);
}

export async function sendAndLog(db: SupabaseClient, m: Outgoing): Promise<{ id: string; status: string }> {
  let id = m.existingId;
  if (!id) {
    const { data, error } = await db.from("messages").insert({
      clinic_id: m.clinicId, person_id: m.personId ?? null, phone: m.to, direction: "out",
      kind: m.template ? "template" : "text",
      body: m.text ?? (m.template ? m.template.params.join(" | ").slice(0, 4096) : null),
      template_name: m.template?.name ?? null, source: m.source, status: "queued",
      reminder_id: m.reminderId ?? null, sent_by: m.sentBy ?? null,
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
  if (!token || !m.phoneNumberId) return finish("not_configured");
  if (!sendingAllowed(m.to)) return finish("blocked", { error: "Not on WHATSAPP_SEND_ALLOWLIST" });

  const payload = m.template
    ? {
        messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "template",
        template: {
          name: m.template.name, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          components: [{ type: "body", parameters: m.template.params.map((p) => ({ type: "text", text: p.replace(/\s*\n+\s*/g, " ").slice(0, 1000) })) }],
        },
      }
    : { messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "text", text: { body: (m.text ?? "").slice(0, 4096), preview_url: false } };

  try {
    const res = await fetch(`https://graph.facebook.com/${API_VERSION()}/${m.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !json.messages?.[0]?.id) {
      return finish("failed", { error: `HTTP ${res.status}${json.error?.code ? ` code ${json.error.code}` : ""}: ${(json.error?.message ?? "").slice(0, 200)}` });
    }
    return finish("sent", { wa_message_id: json.messages[0].id });
  } catch {
    return finish("failed", { error: "Network error or timeout" });
  }
}

export const TEMPLATES = {
  reminder: () => process.env.WHATSAPP_TEMPLATE_REMINDER || "mamacare_reminder",
  staffAlert: () => process.env.WHATSAPP_TEMPLATE_STAFF_ALERT || "mamacare_staff_alert",
};
