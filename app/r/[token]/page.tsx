import { connection } from "next/server";
import { Suspense } from "react";
import { PrintSheet } from "@/components/app/print-sheet";
import { UltrasoundReportBody, type ReportSheetData } from "@/components/ultrasound/report-sheet";
import { sha256 } from "@/lib/auth/login-code";
import { createAdminClient } from "@/lib/supabase/admin";
import { nowIso } from "@/lib/ultrasound";

export const metadata = { title: "Your report", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

/**
 * Patient view of a shared ultrasound report. No sign-in: the link holds a
 * random token; only its hash is stored. It works for a limited time, only for
 * finalized reports, and shows only that one report.
 */
export default function SharedReportPage(props: Props) {
  return <Suspense fallback={null}><Shared {...props} /></Suspense>;
}

function Gone() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream p-6">
      <div className="max-w-sm rounded-2xl bg-white p-8 text-center ring-1 ring-border">
        <h1 className="font-display text-xl font-semibold text-plum">This link has expired</h1>
        <p className="mt-2 text-sm text-ink-soft">Please ask your clinic to send the report again.</p>
        <p className="mt-2 text-sm text-ink-soft" dir="rtl" lang="ur">یہ لنک ختم ہو چکا ہے۔ براہ کرم اپنے کلینک سے رپورٹ دوبارہ بھیجنے کو کہیں۔</p>
      </div>
    </main>
  );
}

async function Shared({ params }: Props) {
  await connection();
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return <Gone />;
  const db = createAdminClient(); // bypasses RLS: looked up by the token hash, then every query is pinned to that report's clinic_id
  const { data: r } = await db.from("ultrasound_reports").select("*")
    .eq("share_token_hash", sha256(token)).neq("status", "draft").gt("share_expires_at", nowIso()).maybeSingle();
  if (!r) return <Gone />;
  const clinicId = r.clinic_id as string;
  const [{ data: clinic }, { data: patient }, { data: addenda }] = await Promise.all([
    db.from("clinics").select("name, city, phone, status").eq("id", clinicId).maybeSingle(),
    db.from("persons").select("full_name, patient_no, date_of_birth").eq("id", r.person_id).eq("clinic_id", clinicId).maybeSingle(),
    db.from("ultrasound_addenda").select("note, created_at, created_by").eq("report_id", r.id).eq("clinic_id", clinicId).order("created_at"),
  ]);
  if (!clinic || clinic.status !== "active") return <Gone />;
  const ids = [r.finalized_by, ...(addenda ?? []).map((a) => a.created_by)].filter(Boolean) as string[];
  const { data: staff } = ids.length
    ? await db.from("staff").select("user_id, name").eq("clinic_id", clinicId).in("user_id", ids)
    : { data: [] as { user_id: string; name: string }[] };
  const nameOf = (u: string | null) => (u ? staff?.find((s) => s.user_id === u)?.name ?? null : null);
  return (
    <PrintSheet clinic={clinic} title="Ultrasound report" footer="Shared privately by your clinic. Please do not forward this link.">
      <UltrasoundReportBody
        r={r as ReportSheetData}
        patient={patient}
        finalizedBy={nameOf(r.finalized_by)}
        addenda={(addenda ?? []).map((a) => ({ note: a.note, created_at: a.created_at, by: nameOf(a.created_by) }))}
      />
    </PrintSheet>
  );
}
