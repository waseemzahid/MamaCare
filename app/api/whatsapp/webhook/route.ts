import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processWebhook } from "@/lib/wa/inbound";
import { verifySignature } from "@/lib/wa/signature";

/**
 * WhatsApp Cloud API webhook (Meta). GET: one-time subscription check with
 * WHATSAPP_VERIFY_TOKEN. POST: messages and delivery statuses, accepted only
 * with a valid X-Hub-Signature-256 made with WHATSAPP_APP_SECRET.
 * No user session: the signature is the authentication.
 */

function sameText(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (p.get("hub.mode") === "subscribe" && token && sameText(p.get("hub.verify_token") ?? "", token)) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

// The AI assistant may take a few seconds per message.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new NextResponse("Too large", { status: 413 });
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }
  try {
    const summary = await processWebhook(createAdminClient(), payload as Parameters<typeof processWebhook>[1]);
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    // 500 makes Meta retry later; duplicates are ignored by wa_message_id.
    console.error("[whatsapp] webhook failed:", e instanceof Error ? e.message : "unknown");
    return new NextResponse("Error", { status: 500 });
  }
}
