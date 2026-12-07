import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { aiError, readRecording } from "@/lib/ai/doctor-tools";
import { MIME_EXT } from "@/lib/audio/sniff";
import { requireKbEditor } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A doctor saves a spoken answer. Storage and table policies allow only doctors, own clinic. */
export async function POST(req: NextRequest) {
  const ctx = await requireKbEditor();
  if (ctx.staff.role !== "doctor") return aiError(403, "Only a doctor can record voice answers.");
  const fd = await req.formData().catch(() => null);
  const purpose = String(fd?.get("purpose") ?? "");
  const entry = String(fd?.get("kb_entry_id") ?? "");
  if (!["kb", "danger", "handoff"].includes(purpose) || (purpose === "kb") !== UUID.test(entry)) return aiError(400, "Answer not found.");
  const audio = await readRecording(fd?.get("audio"), 2 * 1024 * 1024);
  if (!audio) return aiError(400, "The recording could not be read. Please record again.");
  const supabase = await createClient();
  const path = `${ctx.clinic.id}/${crypto.randomUUID()}.${MIME_EXT[audio.mime]}`;
  const up = await supabase.storage.from("voice-clips").upload(path, audio.bytes, { contentType: audio.mime });
  if (up.error) return aiError(500, "The recording could not be saved. Please try again.");
  const { error } = await supabase.from("voice_clips").insert({
    purpose, kb_entry_id: purpose === "kb" ? entry : null, storage_path: path, mime_type: audio.mime, size_bytes: audio.bytes.length,
  });
  if (error) return aiError(400, "The recording could not be saved. Please try again.");
  revalidatePath("/dashboard/knowledge");
  return NextResponse.json({ ok: true });
}
