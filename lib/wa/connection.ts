import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Which WhatsApp provider a clinic uses, and its credentials.
 * - meta: official Cloud API; one platform token (WHATSAPP_ACCESS_TOKEN) plus the
 *   clinic's phone_number_id.
 * - wasender: WasenderAPI (unofficial). Per-clinic API key and webhook secret,
 *   stored encrypted in clinic_wa_secrets (no RLS policies: secret-key server
 *   code only). Off unless WASENDER_ENABLED=true.
 * `db` is the secret-key client; every query filters by clinic_id.
 */
export type Provider = "meta" | "wasender";
export type Connection =
  | { provider: "meta"; phoneNumberId: string }
  | { provider: "wasender"; apiKey: string }
  | null;

export const wasenderEnabled = () => process.env.WASENDER_ENABLED === "true";

function key(): Buffer {
  const raw = process.env.WA_SECRETS_KEY ?? "";
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("WA_SECRETS_KEY must be 32 random bytes, base64.");
  return buf;
}

export const secretsKeySet = () => {
  try { key(); return true; } catch { return false; }
};

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext>, base64url parts. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const [v, iv, tag, data] = enc.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null; // wrong key or tampered
  }
}

export async function wasenderSecrets(db: SupabaseClient, clinicId: string): Promise<{ apiKey: string | null; webhookSecret: string | null }> {
  const { data } = await db.from("clinic_wa_secrets").select("wasender_api_key_enc, wasender_webhook_secret_enc")
    .eq("clinic_id", clinicId).maybeSingle();
  return { apiKey: decryptSecret(data?.wasender_api_key_enc), webhookSecret: decryptSecret(data?.wasender_webhook_secret_enc) };
}

/** The clinic's active connection, or null (not connected, suspended, or Wasender switched off). */
export async function connectionFor(db: SupabaseClient, clinicId: string): Promise<Connection> {
  const { data: c } = await db.from("clinics").select("wa_provider, wa_phone_number_id, status").eq("id", clinicId).maybeSingle();
  if (!c || c.status !== "active") return null;
  if (c.wa_provider === "meta") return c.wa_phone_number_id ? { provider: "meta", phoneNumberId: c.wa_phone_number_id } : null;
  if (c.wa_provider === "wasender" && wasenderEnabled()) {
    const { apiKey } = await wasenderSecrets(db, clinicId);
    return apiKey ? { provider: "wasender", apiKey } : null;
  }
  return null;
}
