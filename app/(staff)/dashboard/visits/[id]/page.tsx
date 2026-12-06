import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CheckCircle2, FileText, MessageCircle, Printer } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { ReportUploader } from "@/components/visits/report-uploader";
import { VisitForm } from "@/components/visits/visit-form";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { addDays, daysBetween, formatGa, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { REPORT_KIND_LABEL, SUGAR_LABEL, asRx, vitalFlags } from "@/lib/visits";
import { whatsappUrl } from "@/lib/whatsapp";

export const metadata = { title: "Visit" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> };

export default function VisitPage(props: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
      <Visit {...props} />
    </Suspense>
  );
}

async function Visit({ params, searchParams }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  const { saved } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: v } = await supabase
    .from("visits")
    .select("*, persons(id, full_name, patient_no, phone), pregnancies(id, edd_by_lmp, ultrasound_edd)")
    .eq("id", id)
    .maybeSingle();
  if (!v) notFound();
  const person = Array.isArray(v.persons) ? v.persons[0] : v.persons;
  const preg = Array.isArray(v.pregnancies) ? v.pregnancies[0] : v.pregnancies;
  const { data: reports } = await supabase.from("reports").select("id, title, kind, report_date, created_at").eq("visit_id", id).order("created_at", { ascending: false });
  const { data: prescriber } = v.prescribed_by
    ? await supabase.from("staff").select("name").eq("user_id", v.prescribed_by).maybeSingle()
    : { data: null };

  const rx = asRx(v.prescription);
  const edd = preg ? workingEdd(preg).edd : null;
  const gaDays = edd ? 280 - daysBetween(v.visit_date, edd) : null;
  const ga = gaDays != null && gaDays >= 0 ? formatGa({ weeks: Math.floor(gaDays / 7), days: gaDays % 7, totalDays: gaDays, trimester: 1, daysToEdd: 0 }) : null;
  const flags = vitalFlags(v);
  const canPrescribe = ctx.staff.role === "doctor" || ctx.staff.role === "clinic_admin";

  const rxText = [
    `${ctx.clinic.name} - Prescription`,
    `${person?.full_name} (${person ? patientNo(person.patient_no) : ""}) - ${formatDate(v.visit_date)}`,
    "",
    ...rx.map((r, i) => `${i + 1}. ${r.medicine}${r.dose ? ` - ${r.dose}` : ""}${r.frequency ? `, ${r.frequency}` : ""}${r.duration ? `, ${r.duration}` : ""}${r.instructions ? ` (${r.instructions})` : ""}`),
    v.advice ? `\nAdvice: ${v.advice}` : "",
    v.next_visit_on ? `Next visit: ${formatDate(v.next_visit_on)}` : "",
    prescriber?.name ? `\n${prescriber.name}` : "",
  ].filter((l) => l !== "").join("\n");

  const vitals = [
    { label: "BP", value: v.bp_systolic ? `${v.bp_systolic}/${v.bp_diastolic}` : null, unit: "mmHg" },
    { label: "Weight", value: v.weight_kg, unit: "kg" },
    { label: "Hb", value: v.hb, unit: "g/dL" },
    { label: `Sugar${v.sugar_type ? ` (${SUGAR_LABEL[v.sugar_type]})` : ""}`, value: v.blood_sugar, unit: "mg/dL" },
    { label: "Fetal heart", value: v.fetal_heart_rate, unit: "bpm" },
  ].filter((x) => x.value != null);

  return (
    <div className="flex flex-col gap-6">
      <Link href={preg ? `/dashboard/pregnancies/${preg.id}` : `/dashboard/patients/${person?.id}`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> {preg ? "Pregnancy record" : person?.full_name}
      </Link>
      {saved && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <CheckCircle2 className="size-5 shrink-0" />
          <p className="font-medium">Visit saved.{v.next_visit_on ? ` Next visit booked for ${formatDate(v.next_visit_on)}.` : ""}</p>
        </div>
      )}

      <section className="flex flex-col gap-5 rounded-3xl bg-brand p-6 text-cream">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-peach">Visit · {formatDate(v.visit_date)}{ga ? ` · ${ga}` : ""}</p>
            <h1 className="text-2xl font-semibold text-white sm:text-3xl">
              <Link href={`/dashboard/patients/${person?.id}`} className="hover:underline">{person?.full_name}</Link>
            </h1>
            <p className="font-mono text-sm text-cream/70">{person ? patientNo(person.patient_no) : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {flags.map((f) => <StatusChip key={f} tone="warning">{f}</StatusChip>)}
          </div>
        </div>
        {vitals.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {vitals.map((x) => (
              <div key={x.label} className="rounded-2xl bg-white/10 p-3 ring-1 ring-white/10">
                <p className="text-xs text-cream/60">{x.label}</p>
                <p className="font-display text-2xl font-semibold text-white">{String(x.value)} <span className="text-xs font-normal text-cream/60">{x.unit}</span></p>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-cream/70">No vitals recorded.</p>}
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-6">
          <Panel
            title="Prescription"
            description={prescriber?.name ? `By ${prescriber.name}` : undefined}
            actions={rx.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                <Link href={`/prescription/${v.id}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm", className: "rounded-full" })}>
                  <Printer className="size-4" /> Print / PDF
                </Link>
                <a href={whatsappUrl(person?.phone, rxText)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#1f8f4e] px-3 text-sm font-semibold text-white hover:bg-[#1a7a43]">
                  <MessageCircle className="size-4" /> WhatsApp
                </a>
              </div>
            ) : null}
          >
            {rx.length === 0 ? (
              <p className="text-sm text-muted-foreground">No medicines prescribed at this visit.</p>
            ) : (
              <ol className="flex flex-col gap-2">
                {rx.map((r, i) => (
                  <li key={i} className="flex gap-3 rounded-xl bg-cream px-4 py-3 ring-1 ring-border">
                    <span className="font-mono text-sm font-semibold text-terracotta">{i + 1}.</span>
                    <div>
                      <p className="font-medium text-plum">{r.medicine}</p>
                      <p className="text-sm text-ink-soft">{[r.dose, r.frequency, r.duration].filter(Boolean).join(" · ")}</p>
                      {r.instructions && <p className="text-sm text-muted-foreground">{r.instructions}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {v.advice && <p className="mt-4 rounded-xl bg-blush/60 px-4 py-3 text-sm text-plum"><span className="font-semibold">Advice: </span>{v.advice}</p>}
          </Panel>

          {(v.complaints || v.notes) && (
            <Panel title="Consultation">
              {v.complaints && <p className="text-sm text-plum"><span className="font-semibold">Complaints: </span>{v.complaints}</p>}
              {v.notes && <p className="mt-2 text-sm whitespace-pre-line text-plum"><span className="font-semibold">Notes: </span>{v.notes}</p>}
            </Panel>
          )}

          <details className="group rounded-2xl bg-paper ring-1 ring-border">
            <summary className="cursor-pointer px-5 py-4 font-semibold text-plum">Edit this visit</summary>
            <div className="px-5 pb-5">
              <VisitForm personId={person!.id} pregnant={Boolean(preg)} canPrescribe={canPrescribe}
                visit={{ ...v, prescription: rx }} />
            </div>
          </details>
        </div>

        <div className="flex flex-col gap-6">
          {v.next_visit_on && (
            <Panel title="Next visit">
              <p className="font-display text-xl font-semibold text-plum">{formatDate(v.next_visit_on)}</p>
              <p className="text-sm text-muted-foreground">{daysBetween(addDays(v.visit_date, 0), v.next_visit_on)} days after this visit</p>
            </Panel>
          )}
          <Panel title="Reports from this visit">
            {(reports ?? []).length > 0 && (
              <ul className="mb-4 flex flex-col gap-1">
                {(reports ?? []).map((r) => (
                  <li key={r.id}>
                    <a href={`/dashboard/reports/${r.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-blush/60">
                      <FileText className="size-4 text-terracotta" />
                      <span className="flex-1 font-medium text-plum">{r.title}</span>
                      <span className="text-xs text-ink-soft">{REPORT_KIND_LABEL[r.kind]}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <ReportUploader clinicId={ctx.clinic.id} personId={person!.id} pregnancyId={preg?.id} visitId={v.id} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
