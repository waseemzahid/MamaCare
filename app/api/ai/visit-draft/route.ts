import { NextResponse, type NextRequest } from "next/server";
import { aiError, draftVisit, readRecording, startDoctorTool } from "@/lib/ai/doctor-tools";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Voice-to-record: returns a draft for the visit form. The recording is not kept and nothing is saved. */
export async function POST(req: NextRequest) {
  const fd = await req.formData().catch(() => null);
  const personId = String(fd?.get("person_id") ?? "");
  if (!UUID.test(personId)) return aiError(404, "Patient not found.");
  const ctx = await startDoctorTool("ai.visit_draft", `person:${personId}`);
  if (ctx instanceof NextResponse) return ctx;
  const { data: person } = await (await createClient()).from("persons").select("id").eq("id", personId).maybeSingle(); // RLS
  if (!person) return aiError(404, "Patient not found.");
  const audio = await readRecording(fd?.get("audio"), 4 * 1024 * 1024);
  if (!audio) return aiError(400, "The recording could not be read. Please record again.");
  try {
    return NextResponse.json(await draftVisit(audio, pkToday()));
  } catch (e) {
    console.error("[ai] visit draft:", e instanceof Error ? e.message : "unknown");
    return aiError(502, "The AI could not prepare a draft. Please try again or type the visit.");
  }
}
