import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleWasenderWebhook } from "@/lib/wa/wasender-webhook";

/**
 * WasenderAPI webhook for ONE clinic (URL shown to the super admin on the
 * clinic page). No user session: the clinic's own webhook secret is the
 * authentication. Off unless WASENDER_ENABLED=true.
 */
// The AI assistant may take a few seconds per message.
export const maxDuration = 30;

export async function POST(req: NextRequest, { params }: { params: Promise<{ clinicId: string }> }) {
  const { clinicId } = await params;
  const raw = await req.text();
  try {
    const r = await handleWasenderWebhook(createAdminClient(), clinicId, raw, req.headers.get("x-webhook-signature"));
    return NextResponse.json(r.body, { status: r.status });
  } catch (e) {
    // 500 makes WasenderAPI retry; duplicates are ignored by message id.
    console.error("[wasender] webhook failed:", e instanceof Error ? e.message : "unknown");
    return new NextResponse("Error", { status: 500 });
  }
}
