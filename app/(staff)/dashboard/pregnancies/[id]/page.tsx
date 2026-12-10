import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Baby, CheckCircle2, HeartHandshake, Plus } from "lucide-react";
import { DELIVERY_MODE_LABEL } from "@/lib/child";
import { LineChart, type Point } from "@/components/charts/line-chart";
import { buttonVariants } from "@/components/ui/button";
import { ReportList } from "@/components/visits/report-list";
import { ReportUploader } from "@/components/visits/report-uploader";
import { vitalFlags } from "@/lib/visits";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { GaBar } from "@/components/pregnancy/ga-bar";
import { ClosePregnancyForm, EditPregnancyForm } from "@/components/pregnancy/pregnancy-form";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import { RISK_TONE, STATUS_LABEL, addDays, formatGa, gestationalAge, pkToday, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { DonorPanel } from "@/components/risk/donor-panel";
import { DeliveryUpdatesPanel } from "@/components/postnatal/delivery-updates-panel";
import { FlagList, ThalassemiaBanner } from "@/components/risk/risk-flags";
import { flagsAboveLevel, riskFlags, suggestedLevel, thalassemiaCheck, type RiskRow } from "@/lib/risk";

export const metadata = { title: "Pregnancy" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> };

export default function PregnancyPage(props: Props) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Record {...props} />
    </Suspense>
  );
}

async function Record({ params, searchParams }: Props) {
  const ctx = await requireClinicalAccess();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("pregnancies")
    .select("*, persons(id, full_name, patient_no, date_of_birth, blood_group, family_id)")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const mother = Array.isArray(p.persons) ? p.persons[0] : p.persons;
  const [{ data: visits }, { data: reports }, { data: deliveries }, { data: riskData }] = await Promise.all([
    supabase.from("visits").select("id, visit_date, bp_systolic, bp_diastolic, weight_kg, hb, fetal_heart_rate, prescription")
      .eq("pregnancy_id", id).order("visit_date").order("created_at"),
    supabase.from("reports").select("id, title, kind, report_date, created_at").eq("pregnancy_id", id).order("created_at", { ascending: false }),
    supabase.from("deliveries").select("id, delivered_on, delivered_at_time, mode, birth_weight_g, notes, baby_id, persons(full_name, sex)").eq("pregnancy_id", id),
    p.status === "active" ? supabase.rpc("risk_overview", { p_pregnancy: id }) : Promise.resolve({ data: [] }),
  ]);
  const risk = ((riskData ?? []) as RiskRow[])[0];
  const flags = risk ? riskFlags(risk) : [];
  const thal = risk ? thalassemiaCheck(risk.thalassemia, risk.husband?.thalassemia, risk.cousin_marriage, !!risk.husband) : null;
  const suggestion = suggestedLevel(flags);
  const vlist = visits ?? [];
  const short = (d: string) => new Date(d).toLocaleDateString("en-PK", { day: "numeric", month: "short", timeZone: "UTC" });
  const bpData: Point[] = vlist.filter((v) => v.bp_systolic != null).map((v) => ({ x: v.visit_date, label: short(v.visit_date), sys: v.bp_systolic, dia: v.bp_diastolic }));
  const wtData: Point[] = vlist.filter((v) => v.weight_kg != null).map((v) => ({ x: v.visit_date, label: short(v.visit_date), w: Number(v.weight_kg) }));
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
  // Delivery updates: from 24 weeks (or no EDD known) until the day after delivery.
  const updatesOpen = (active && (!ga || ga.weeks >= 24)) || (p.status === "delivered" && !!p.ended_on && p.ended_on >= addDays(today, -1));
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

      {thal?.level === "high" && <ThalassemiaBanner check={thal} />}

      <section className="flex flex-col gap-6 rounded-3xl bg-brand p-6 text-cream">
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
          <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/10">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Gestational age</p>
            <p className="font-display text-3xl font-semibold text-white">{ga ? formatGa(ga) : active ? "—" : STATUS_LABEL[p.status]}</p>
            {ga && <p className="text-sm text-cream/70">{ga.daysToEdd >= 0 ? `${ga.daysToEdd} days to EDD` : `${-ga.daysToEdd} days past EDD`}</p>}
          </div>
          <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/10">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Working EDD</p>
            <p className="font-display text-3xl font-semibold text-white">{edd ? formatDate(edd) : "—"}</p>
            <p className="text-sm text-cream/70">{source === "ultrasound" ? "From ultrasound" : "From LMP"}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/10 text-sm">
            <p className="text-xs tracking-wide text-cream/60 uppercase">Dates</p>
            <p className="mt-1">LMP: <span className="font-medium text-white">{p.lmp ? formatDate(p.lmp) : "Not known"}</span></p>
            <p>EDD by LMP: <span className="font-medium text-white">{p.edd_by_lmp ? formatDate(p.edd_by_lmp) : "—"}</span></p>
            <p>Ultrasound EDD: <span className="font-medium text-white">{p.ultrasound_edd ? formatDate(p.ultrasound_edd) : "—"}</span></p>
            {!active && p.ended_on && <p>Closed: <span className="font-medium text-white">{formatDate(p.ended_on)}</span></p>}
          </div>
        </div>
        {ga && <div className="[&_span]:text-cream/70"><GaBar ga={ga} /></div>}
      </section>

      {(deliveries ?? []).length > 0 && (
        <Panel title={<span className="flex items-center gap-2"><Baby className="size-5 text-terracotta" /> Delivery</span>}
          description={`${formatDate(deliveries![0].delivered_on)} · ${DELIVERY_MODE_LABEL[deliveries![0].mode]}`}
          actions={<Link href={`/dashboard/postnatal/${p.id}`} className={buttonVariants({ variant: "outline", className: "rounded-full px-4" })}><HeartHandshake className="size-4" /> Postnatal care</Link>}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {deliveries!.map((d) => {
              const baby = Array.isArray(d.persons) ? d.persons[0] : d.persons;
              return (
                <li key={d.id}>
                  <Link href={`/dashboard/patients/${d.baby_id}`} className="flex items-center justify-between rounded-xl bg-cream px-4 py-3 ring-1 ring-border hover:bg-blush">
                    <span className="font-medium text-plum">{baby?.full_name}</span>
                    <span className="text-sm text-ink-soft">{baby?.sex === "male" ? "Boy" : baby?.sex === "female" ? "Girl" : ""}{d.birth_weight_g ? ` · ${(d.birth_weight_g / 1000).toFixed(2)} kg` : ""}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {deliveries![0].notes && <p className="mt-3 text-sm text-muted-foreground">{deliveries![0].notes}</p>}
        </Panel>
      )}

      {updatesOpen && mother && <DeliveryUpdatesPanel pregnancyId={p.id} mother={{ id: mother.id, full_name: mother.full_name }} clinic={ctx.clinic.name} />}

      {risk && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <Panel
            title="Risk check"
            description="Flags from the visits, history and family. A prompt for the doctor, not a diagnosis."
            actions={<StatusChip tone={suggestion === "high" ? "danger" : suggestion === "medium" ? "warning" : "success"}>{`Flags suggest: ${suggestion}`}</StatusChip>}
          >
            {flagsAboveLevel(flags, p.risk_level) && (
              <p className="mb-3 rounded-xl bg-amber-soft px-3.5 py-2.5 text-sm text-amber-ink">
                {`The doctor's level is ${p.risk_level}. Change it under Risk and notes below if you agree.`}
              </p>
            )}
            <FlagList flags={flags} />
          </Panel>
          <DonorPanel pregnancyId={p.id} mother={{ id: mother!.id, family_id: mother!.family_id, blood_group: mother!.blood_group }}
            highRisk={p.risk_level === "high" || suggestion === "high" || p.c_sections > 0} active={active} />
        </div>
      )}

      <Panel
        title={`Visits (${vlist.length})`}
        description="Each check-up with its vitals and prescription."
        actions={active ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`/dashboard/pregnancies/${p.id}/delivery`} className={buttonVariants({ variant: "outline", className: "rounded-full px-4" })}>
              <Baby className="size-4" /> Record delivery
            </Link>
            <Link href={`/dashboard/visits/new?person=${mother?.id}`} className={buttonVariants({ className: "rounded-full px-4" })}>
              <Plus className="size-4" /> Add visit
            </Link>
          </div>
        ) : null}
      >
        {vlist.length === 0 ? (
          <p className="text-sm text-muted-foreground">No visits yet. Add the first antenatal visit to start the BP and weight charts.</p>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <LineChart title="Blood pressure (mmHg)" series={[{ key: "sys", label: "Systolic", unit: "mmHg" }, { key: "dia", label: "Diastolic", unit: "mmHg" }]}
                data={bpData} references={[{ value: 140, label: "140" }, { value: 90, label: "90" }]} />
              <LineChart title="Weight (kg)" series={[{ key: "w", label: "Weight", unit: "kg" }]} data={wtData} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="border-b border-border text-left text-xs text-ink-soft">
                  <tr><th className="py-2 pr-3 font-medium">Date</th><th className="px-3 py-2 font-medium">BP</th><th className="px-3 py-2 font-medium">Weight</th><th className="px-3 py-2 font-medium">Hb</th><th className="px-3 py-2 font-medium">FHR</th><th className="px-3 py-2 font-medium">Rx</th><th className="py-2 pl-3 font-medium" /></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...vlist].reverse().map((v) => {
                    const fl = vitalFlags(v);
                    return (
                      <tr key={v.id} className="hover:bg-blush/40">
                        <td className="py-2.5 pr-3"><Link href={`/dashboard/visits/${v.id}`} className="font-medium text-plum hover:underline">{formatDate(v.visit_date)}</Link></td>
                        <td className="px-3 py-2.5 text-plum">{v.bp_systolic ? `${v.bp_systolic}/${v.bp_diastolic}` : "—"}</td>
                        <td className="px-3 py-2.5 text-plum">{v.weight_kg ?? "—"}</td>
                        <td className="px-3 py-2.5 text-plum">{v.hb ?? "—"}</td>
                        <td className="px-3 py-2.5 text-plum">{v.fetal_heart_rate ?? "—"}</td>
                        <td className="px-3 py-2.5 text-ink-soft">{Array.isArray(v.prescription) && v.prescription.length ? `${v.prescription.length} item${v.prescription.length === 1 ? "" : "s"}` : "—"}</td>
                        <td className="py-2.5 pl-3 text-right">{fl.length > 0 && <StatusChip tone="warning">{fl[0]}</StatusChip>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>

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
          <Panel title="Reports" description="Lab and ultrasound reports for this pregnancy.">
            <ReportList reports={reports ?? []} />
            <ReportUploader clinicId={ctx.clinic.id} personId={mother!.id} pregnancyId={p.id} />
          </Panel>
          {active && (
            <Panel title="Close without delivery" description="Miscarriage, termination, or transfer to another facility. For a birth, use Record delivery.">
              <ClosePregnancyForm id={p.id} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
