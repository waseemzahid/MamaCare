import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintSheet } from "@/components/app/print-sheet";
import { UltrasoundReportBody, type ReportSheetData } from "@/components/ultrasound/report-sheet";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Ultrasound report" };

type Props = { params: Promise<{ id: string }> };

export default function UltrasoundPrintPage(props: Props) {
  return <Suspense fallback={null}><UltrasoundPrint {...props} /></Suspense>;
}

async function UltrasoundPrint({ params }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: clinical roles of this clinic
  const [{ data: r }, { data: addenda }, { data: clinic }] = await Promise.all([
    supabase.from("ultrasound_reports").select("*, persons(full_name, patient_no, date_of_birth)").eq("id", id).maybeSingle(),
    supabase.from("ultrasound_addenda").select("note, created_at, created_by").eq("report_id", id).order("created_at"),
    supabase.from("clinics").select("name, city, phone").eq("id", ctx.clinic.id).maybeSingle(),
  ]);
  if (!r) notFound();
  const ids = [r.finalized_by, ...(addenda ?? []).map((a) => a.created_by)].filter(Boolean) as string[];
  const { data: staff } = ids.length ? await supabase.from("staff").select("user_id, name").in("user_id", ids) : { data: [] as { user_id: string; name: string }[] };
  const nameOf = (u: string | null) => (u ? staff?.find((s) => s.user_id === u)?.name ?? null : null);
  const patient = Array.isArray(r.persons) ? r.persons[0] : r.persons;
  return (
    <PrintSheet clinic={clinic} title="Ultrasound report" footer="This report was entered by the clinic from the scan. Please bring it to your next visit.">
      <UltrasoundReportBody
        r={r as ReportSheetData}
        patient={patient}
        finalizedBy={nameOf(r.finalized_by)}
        addenda={(addenda ?? []).map((a) => ({ note: a.note, created_at: a.created_at, by: nameOf(a.created_by) }))}
      />
    </PrintSheet>
  );
}
