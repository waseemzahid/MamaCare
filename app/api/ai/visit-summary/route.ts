import { NextResponse, type NextRequest } from "next/server";
import { hideIdentity } from "@/lib/ai/draft";
import { aiError, startDoctorTool, summariseVisits } from "@/lib/ai/doctor-tools";
import { createClient } from "@/lib/supabase/server";
import { asRx } from "@/lib/visits";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Visit summary for the doctor. Read through RLS, sent without name or number, shown once, not saved. */
export async function POST(req: NextRequest) {
  const { person_id } = ((await req.json().catch(() => null)) ?? {}) as { person_id?: string };
  if (!person_id || !UUID.test(person_id)) return aiError(404, "Patient not found.");
  const ctx = await startDoctorTool("ai.visit_summary", `person:${person_id}`);
  if (ctx instanceof NextResponse) return ctx;
  const supabase = await createClient();
  const [{ data: p }, { data: visits }, { data: history }, { data: scans }] = await Promise.all([
    supabase.from("persons").select("full_name").eq("id", person_id).maybeSingle(),
    supabase.from("visits").select("visit_date, bp_systolic, bp_diastolic, weight_kg, hb, blood_sugar, sugar_type, fetal_heart_rate, complaints, notes, advice, prescription, next_visit_on")
      .eq("person_id", person_id).order("visit_date", { ascending: false }).limit(30),
    supabase.from("medical_history").select("condition, details, since_year, is_active").eq("person_id", person_id).limit(30),
    supabase.from("report_extractions").select("values, created_at, reports!inner(title, report_date, person_id)").eq("reports.person_id", person_id).order("created_at", { ascending: false }).limit(10),
  ]);
  if (!p) return aiError(404, "Patient not found.");
  if (!visits?.length) return aiError(422, "No earlier visits to summarise.");
  const records = JSON.stringify({
    medical_history: history ?? [],
    visits: visits.map((v) => ({ ...v, prescription: asRx(v.prescription) })),
    checked_report_values: (scans ?? []).map((s) => {
      const r = Array.isArray(s.reports) ? s.reports[0] : s.reports;
      return { report: r?.title, date: r?.report_date ?? s.created_at.slice(0, 10), values: s.values };
    }),
  });
  try {
    const bullets = await summariseVisits(hideIdentity(records, p).slice(0, 60_000));
    if (!bullets.length) return aiError(502, "The AI could not make a summary. Please try again.");
    return NextResponse.json({ bullets, visits: visits.length });
  } catch (e) {
    console.error("[ai] visit summary:", e instanceof Error ? e.message : "unknown");
    return aiError(502, "The AI could not make a summary. Please try again.");
  }
}
