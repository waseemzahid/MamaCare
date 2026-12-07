import { NextResponse, type NextRequest } from "next/server";
import { aiError, scanReport, startDoctorTool } from "@/lib/ai/doctor-tools";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Report scan: returns values for the doctor to check. Saved only by saveReportValues after checking. */
export async function POST(req: NextRequest) {
  const { report_id } = ((await req.json().catch(() => null)) ?? {}) as { report_id?: string };
  if (!report_id || !UUID.test(report_id)) return aiError(404, "Report not found.");
  const ctx = await startDoctorTool("ai.report_scan", `report:${report_id}`);
  if (ctx instanceof NextResponse) return ctx;
  const supabase = await createClient(); // RLS and storage policies decide access
  const { data: report } = await supabase.from("reports").select("storage_path, mime_type").eq("id", report_id).maybeSingle();
  const file = report ? await supabase.storage.from("reports").download(report.storage_path) : null;
  if (!report || !file?.data) return aiError(404, "Report not found.");
  try {
    const values = await scanReport({ mime: report.mime_type, bytes: Buffer.from(await file.data.arrayBuffer()) });
    if (!values.length) return aiError(422, "No values could be read. Take a sharper photo or type them.");
    return NextResponse.json({ values });
  } catch (e) {
    console.error("[ai] report scan:", e instanceof Error ? e.message : "unknown");
    return aiError(502, "The AI could not read this report. Please try again.");
  }
}
