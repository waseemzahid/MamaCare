import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { wasenderSecrets } from "@/lib/wa/connection";
import { processWasender, wasenderClinic, type InboundSummary, type WasenderPayload } from "@/lib/wa/inbound";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * One WasenderAPI webhook call for the clinic in the URL. WasenderAPI sends the
 * session's Webhook Secret in X-Webhook-Signature (a plain secret, not an HMAC),
 * so each clinic has its OWN URL and its OWN secret: a request is processed only
 * if the secret matches that clinic's stored one, and only into that clinic.
 * Every refusal looks the same, so the URL reveals nothing about clinics.
 */
export async function handleWasenderWebhook(
  db: SupabaseClient, clinicId: string, raw: string, signature: string | null,
): Promise<{ status: number; body: { ok: boolean } & Partial<InboundSummary> }> {
  const denied = { status: 401, body: { ok: false } };
  if (!UUID.test(clinicId) || !signature || raw.length > 1_000_000) return denied;
  const clinic = await wasenderClinic(db, clinicId);
  if (!clinic) return denied;
  const { webhookSecret } = await wasenderSecrets(db, clinicId);
  if (!webhookSecret || !same(signature, webhookSecret)) return denied;
  let payload: WasenderPayload;
  try {
    payload = JSON.parse(raw) as WasenderPayload;
  } catch {
    return { status: 400, body: { ok: false } };
  }
  const summary = await processWasender(db, clinic, payload);
  return { status: 200, body: { ok: true, ...summary } };
}
