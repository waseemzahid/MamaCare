import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { GaBar } from "@/components/pregnancy/ga-bar";
import { ClosePregnancyForm, EditPregnancyForm } from "@/components/pregnancy/pregnancy-form";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import { RISK_TONE, STATUS_LABEL, addDays, formatGa, gestationalAge, pkToday, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Pregnancy" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> };

export default function PregnancyPage(props: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
      <Record {...props} />
    </Suspense>
  );
}

async function Record({ params, searchParams }: Props) {
  await requireClinicalAccess();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("pregnancies")
    .select("*, persons(id, full_name, patient_no, date_of_birth, blood_group)")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const mother = Array.isArray(p.persons) ? p.persons[0] : p.persons;
  const { edd, source } = workingEdd(p);
  const active = p.status === "active";
  const ga = edd && active ? gestationalAge(edd) : null;
  const start = edd ? addDays(edd, -280) : null;
  const milestones = start
    ? [
        { label: "End of 1st trimester", week: 13, date: addDays(start, 13 * 7 + 6) },
        { label: "Anomaly scan window", week: 20, date: addDays(start, 18 * 7) },
        { label: "End of 2nd trimester", week: 27, date: addDays(start, 27 * 7 + 6) },
        { label: "Full term", week: 37, date: addDays(start, 37 * 7) },
        { label: "Due date", week: 40, date: edd! },
        { label: "Post-term (review)", week: 42, date: addDays(start, 42 * 7) },
      ]
    : [];
  const today = pkToday();
  const obstetric = [
    p.gravida != null ? `G${p.gravida}` : null,
    p.para != null ? `P${p.para}` : null,
    p.miscarriages ? `${p.miscarriages} miscarriage${p.miscarriages === 1 ? "" : "s"}` : null,
    p.c_sections ? `${p.c_sections} C-section${p.c_sections === 1 ? "" : "s"}` : null,
    p.previous_twins ? "previous twins" : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <Link href="/dashboard/pregnancies" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> Pregnancy dashboard
      </Link>

      {created && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <CheckCircle2 className="size-5 shrink-0" />
          <p className="font-medium">Pregnancy record started. EDD calculated{source === "ultrasound" ? " from the ultrasound" : " from the LMP"}.</p>
        </div>
      )}

      <section className="flex flex-col gap-6 rounded-3xl bg-plum p-6 text-cream">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-peach">Pregnancy record · {STATUS_LABEL[p.status]}</p>
            <h1 className="text-2xl font-semibold text-white sm:text-3xl">
              <Link href={`/dashboard/patients/${mother?.id}`} className="hover:underline">{mother?.full_name}</Link>
            </h1>
            <p className="text-sm text-cream/75">
              {mother ? patientNo(mother.patient_no) : ""} · {ageFrom(mother?.date_of_birth ?? null)}
              {mother?.blood_group && mother.blood_group !== "unknown" ? ` · ${mother.blood_group}` : ""}
              {obstetric ? ` · ${obstetric}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusChip tone={RISK_TONE[p.risk_level as keyof typeof RISK_TONE]}>{p.risk_level} risk</StatusChip>
            {ga && <StatusChip tone="plum">Trimester {ga.trimester}</StatusChip>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl bg-plum-800 p-4">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Gestational age</p>
            <p className="font-display text-3xl font-semibold text-white">{ga ? formatGa(ga) : active ? "—" : STATUS_LABEL[p.status]}</p>
            {ga && <p className="text-sm text-cream/70">{ga.daysToEdd >= 0 ? `${ga.daysToEdd} days to EDD` : `${-ga.daysToEdd} days past EDD`}</p>}
          </div>
          <div className="rounded-2xl bg-plum-800 p-4">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Working EDD</p>
            <p className="font-display text-3xl font-semibold text-white">{edd ? formatDate(edd) : "—"}</p>
            <p className="text-sm text-cream/70">{source === "ultrasound" ? "From ultrasound" : "From LMP"}</p>
          </div>
          <div className="rounded-2xl bg-plum-800 p-4 text-sm">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Dates</p>
            <p className="mt-1">LMP: <span className="font-medium text-white">{p.lmp ? formatDate(p.lmp) : "Not known"}</span></p>
            <p>EDD by LMP: <span className="font-medium text-white">{p.edd_by_lmp ? formatDate(p.edd_by_lmp) : "—"}</span></p>
            <p>Ultrasound EDD: <span className="font-medium text-white">{p.ultrasound_edd ? formatDate(p.ultrasound_edd) : "—"}</span></p>
            {!active && p.ended_on && <p>Closed: <span className="font-medium text-white">{formatDate(p.ended_on)}</span></p>}
          </div>
        </div>
        {ga && <div className="[&_span]:text-cream/70"><GaBar ga={ga} /></div>}
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
        <EditPregnancyForm pregnancy={p} />
        <div className="flex flex-col gap-6">
          {milestones.length > 0 && (
            <Panel title="Key dates">
              <ol className="flex flex-col gap-2.5">
                {milestones.map((m) => {
                  const past = m.date < today;
                  return (
                    <li key={m.label} className={`flex items-center justify-between gap-3 text-sm ${past ? "text-ink-soft line-through decoration-ink-soft/40" : "text-plum"}`}>
                      <span><span className="mr-2 inline-block w-9 font-mono text-xs text-terracotta">{m.week}w</span>{m.label}</span>
                      <span className="font-medium">{formatDate(m.date)}</span>
                    </li>
                  );
                })}
              </ol>
            </Panel>
          )}
          <Panel title="Visits">
            <p className="text-sm text-muted-foreground">BP, weight, Hb and fetal heart rate per visit, with trend charts and prescriptions, arrive in week 5.</p>
          </Panel>
          {active && (
            <Panel title="Close this record" description="When the pregnancy ends or the patient moves elsewhere.">
              <ClosePregnancyForm id={p.id} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
