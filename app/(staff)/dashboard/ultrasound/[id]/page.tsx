import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CheckCircle2, Lock, Printer } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { Tx } from "@/components/i18n/lang";
import { buttonVariants } from "@/components/ui/button";
import { AddendumForm, EditUltrasoundForm, SharePanel } from "@/components/ultrasound/ultrasound-forms";
import { requireClinicalAccess, ULTRASOUND_FINALIZE_ROLES, ULTRASOUND_WRITE_ROLES } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { nowIso, obstetricRows, reportNo, STUDY_LABEL, US_STATUS_LABEL, US_STATUS_TONE } from "@/lib/ultrasound";

export const metadata = { title: "Ultrasound report" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; finalized?: string }> };

export default function UltrasoundReportPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Report {...props} />
    </Suspense>
  );
}

async function Report({ params, searchParams }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  const { saved, finalized } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient(); // RLS: own clinic, clinical roles
  const [{ data: r }, { data: addenda }] = await Promise.all([
    supabase.from("ultrasound_reports").select("*, persons(id, full_name, patient_no)").eq("id", id).maybeSingle(),
    supabase.from("ultrasound_addenda").select("id, note, created_at, created_by").eq("report_id", id).order("created_at"),
  ]);
  if (!r) notFound();
  const userIds = [r.finalized_by, r.entered_by, ...(addenda ?? []).map((a) => a.created_by)].filter(Boolean) as string[];
  const { data: staff } = userIds.length
    ? await supabase.from("staff").select("user_id, name").in("user_id", userIds)
    : { data: [] as { user_id: string; name: string }[] };
  const nameOf = (u: string | null) => (u ? staff?.find((s) => s.user_id === u)?.name ?? null : null);
  const p = Array.isArray(r.persons) ? r.persons[0] : r.persons;
  const canWrite = ULTRASOUND_WRITE_ROLES.includes(ctx.staff.role);
  const canFinalize = ULTRASOUND_FINALIZE_ROLES.includes(ctx.staff.role);
  const draft = r.status === "draft";
  const linkLive = Boolean(r.share_expires_at && r.share_expires_at > nowIso());

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/ultrasound" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> <Tx>Ultrasound reports</Tx>
      </Link>

      {finalized && !draft && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <Lock className="size-5 shrink-0" />
          <p className="font-medium"><Tx>Report finalized and locked. Share it with the patient below.</Tx></p>
        </div>
      )}
      {saved && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <CheckCircle2 className="size-5 shrink-0" />
          <p className="font-medium"><Tx>Draft saved.</Tx></p>
        </div>
      )}

      <section className="flex flex-col gap-3 rounded-3xl bg-brand p-6 text-cream sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm text-peach"><span className="font-mono">{reportNo(r.report_no)}</span> · <Tx>{STUDY_LABEL[r.study_type]}</Tx> · {formatDate(r.scan_date)}</p>
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            <Link href={`/dashboard/patients/${p?.id}`} className="hover:underline">{p?.full_name}</Link>
          </h1>
          <p className="text-sm text-cream/75">
            {p ? patientNo(p.patient_no) : ""}
            {r.pregnancy_id && <> · <Link href={`/dashboard/pregnancies/${r.pregnancy_id}`} className="underline"><Tx>Pregnancy record</Tx></Link></>}
            {nameOf(r.entered_by) && <> · <Tx>Entered by</Tx> {nameOf(r.entered_by)}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip tone={US_STATUS_TONE[r.status]}>{US_STATUS_LABEL[r.status]}</StatusChip>
          <Link href={`/print/ultrasound/${r.id}`} target="_blank" className={buttonVariants({ variant: "secondary", className: "rounded-full" })}>
            <Printer className="size-4" /> <Tx>Print / PDF</Tx>
          </Link>
        </div>
      </section>

      {draft && canWrite ? (
        <div className="max-w-4xl"><EditUltrasoundForm report={r} canFinalize={canFinalize} /></div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="flex flex-col gap-6">
            <Panel title="Report" actions={!draft ? <span className="inline-flex items-center gap-1 text-xs text-ink-soft"><Lock className="size-3.5" /> <Tx>Locked</Tx></span> : undefined}>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {r.referring_doctor && <Item label="Referred by">{r.referring_doctor}</Item>}
                {r.indication && <Item label="Reason for scan">{r.indication}</Item>}
                {obstetricRows(r).map((x) => <Item key={x.label} label={x.label}>{x.label === "EDD by scan" ? formatDate(x.value) : x.value}</Item>)}
              </dl>
              {r.findings && <div className="mt-5"><p className="text-xs text-ink-soft"><Tx>Findings</Tx></p><p className="whitespace-pre-line text-plum">{r.findings}</p></div>}
              <div className="mt-5 rounded-xl bg-cream p-4 ring-1 ring-border">
                <p className="text-xs text-ink-soft"><Tx>Impression</Tx></p>
                <p className="whitespace-pre-line font-medium text-plum">{r.impression || "—"}</p>
              </div>
              {r.finalized_at && (
                <p className="mt-4 text-sm text-ink-soft"><Tx>Finalized by</Tx> {nameOf(r.finalized_by) ?? "—"} · {formatDateTime(r.finalized_at)}</p>
              )}
            </Panel>
            {!draft && (
              <Panel title="Addenda" description="Corrections or additions after the report was finalized. They cannot be edited or removed.">
                <div className="flex flex-col gap-4">
                  {(addenda ?? []).length === 0 && <p className="text-sm text-ink-soft"><Tx>No addenda.</Tx></p>}
                  {(addenda ?? []).map((a) => (
                    <div key={a.id} className="border-l-2 border-terracotta pl-3">
                      <p className="whitespace-pre-line text-plum">{a.note}</p>
                      <p className="text-xs text-ink-soft">{formatDateTime(a.created_at)}{nameOf(a.created_by) ? ` · ${nameOf(a.created_by)}` : ""}</p>
                    </div>
                  ))}
                  {canWrite && <AddendumForm reportId={r.id} />}
                </div>
              </Panel>
            )}
          </div>
          {!draft && (
            <Panel title="Share with patient">
              {canWrite ? (
                <SharePanel reportId={r.id} clinic={ctx.clinic.name} hasLink={linkLive} />
              ) : (
                <p className="text-sm text-ink-soft"><Tx>Ask a doctor, sonographer or assistant to share this report.</Tx></p>
              )}
              {r.delivered_at && <p className="mt-3 text-xs text-ink-soft"><Tx>First shared</Tx> {formatDateTime(r.delivered_at)}</p>}
              {linkLive && <p className="text-xs text-ink-soft"><Tx>Link works until</Tx> {formatDateTime(r.share_expires_at!)}</p>}
            </Panel>
          )}
          {draft && <p className="text-sm text-ink-soft"><Tx>This report is still a draft.</Tx></p>}
        </div>
      )}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-soft"><Tx>{label}</Tx></dt>
      <dd className="text-plum">{children}</dd>
    </div>
  );
}
