import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Baby, CalendarDays, CheckCircle2, FileText, HeartPulse, Plus, Ruler, Stethoscope, Syringe, Users } from "lucide-react";
import { BookAppointmentForm } from "@/components/appointments/appointment-forms";
import { LineChart, type Point } from "@/components/charts/line-chart";
import { GrowthForm, MarkGivenForm, OptionalVaccineForm } from "@/components/child/child-forms";
import { ReportUploader } from "@/components/visits/report-uploader";
import { APPT_STATUS_LABEL, APPT_STATUS_TONE, PURPOSE_LABEL, formatTime } from "@/lib/appointments";
import { DELIVERY_MODE_LABEL, VACCINE_STATE_LABEL, VACCINE_STATE_TONE, ageInMonths, vaccineState } from "@/lib/child";
import { pkToday } from "@/lib/pregnancy";
import { REPORT_KIND_LABEL, vitalFlags } from "@/lib/visits";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { AddMemberForm, ConditionForm, ConditionToggle, ConsentForm, UnlinkButton } from "@/components/patients/family-forms";
import { EditPatientForm } from "@/components/patients/patient-form";
import { GaBar } from "@/components/pregnancy/ga-bar";
import { BILLING_ROLES, clinicHasPro, isClinical, requirePatientAccess, ULTRASOUND_WRITE_ROLES } from "@/lib/auth/guards";
import { PatientBilling } from "@/components/billing/patient-billing";
import { CONDITION_LABEL, RELATION_LABEL, THALASSEMIA_LABEL, relationsOf, type RelRow } from "@/lib/family";
import { formatDate } from "@/lib/labels";
import { LANGUAGE_OPTIONS, ageFrom, patientNo } from "@/lib/patients";
import { RISK_TONE, STATUS_LABEL, formatGa, gestationalAge, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatCnic, formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Patient" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ registered?: string; born?: string }> };

type Member = {
  id: string; full_name: string; patient_no: number; sex: string; date_of_birth: string | null;
  dob_is_estimated: boolean; blood_group: string; thalassemia_status: string;
};

export default function PatientPage(props: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
      <Profile {...props} />
    </Suspense>
  );
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
}

async function Profile({ params, searchParams }: Props) {
  const ctx = await requirePatientAccess();
  const clinical = isClinical(ctx);
  const billing = BILLING_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || ctx.aal === "aal2") && (await clinicHasPro());
  const { id } = await params;
  const { registered, born } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("persons")
    .select("*, families(id, family_name, address, cousin_marriage)")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const fam = Array.isArray(p.families) ? p.families[0] : p.families;

  const today = pkToday();
  const months = ageInMonths(p.date_of_birth, today);
  const isChild = months !== null && months < 60;
  const [membersRes, relsRes, consentsRes, historyRes, pregRes, apptRes, visitRes, reportRes, vaxRes, growthRes, deliveryRes, optRes, doctorRes] = await Promise.all([
    supabase.from("persons")
      .select("id, full_name, patient_no, sex, date_of_birth, dob_is_estimated, blood_group, thalassemia_status")
      .eq("family_id", p.family_id).order("patient_no"),
    supabase.from("relationships").select("id, person_id, relative_id, relation").eq("family_id", p.family_id),
    supabase.from("consents").select("grantee_id, scope, granted").eq("person_id", p.id),
    clinical
      ? supabase.from("medical_history").select("id, condition, details, since_year, is_active, created_at").eq("person_id", p.id).order("is_active", { ascending: false }).order("created_at", { ascending: false })
      : Promise.resolve({ data: null }),
    clinical && p.sex === "female"
      ? supabase.from("pregnancies").select("id, lmp, edd_by_lmp, ultrasound_edd, risk_level, status, ended_on, created_at").eq("person_id", p.id).order("created_at", { ascending: false })
      : Promise.resolve({ data: null }),
    supabase.from("appointments").select("id, scheduled_on, scheduled_time, purpose, status, token_no").eq("person_id", p.id)
      .gte("scheduled_on", today).in("status", ["scheduled", "checked_in", "in_consultation"]).order("scheduled_on").limit(5),
    clinical ? supabase.from("visits").select("id, visit_date, bp_systolic, bp_diastolic, hb, weight_kg, prescription").eq("person_id", p.id).order("visit_date", { ascending: false }).limit(6) : Promise.resolve({ data: null }),
    clinical ? supabase.from("reports").select("id, title, kind, report_date, created_at").eq("person_id", p.id).order("created_at", { ascending: false }).limit(10) : Promise.resolve({ data: null }),
    supabase.from("vaccinations").select("id, vaccine_name, dose_label, due_on, given_on, batch_no, is_optional, template_id").eq("person_id", p.id).order("due_on"),
    clinical && isChild ? supabase.from("growth_records").select("measured_on, weight_kg, height_cm, head_cm").eq("person_id", p.id).order("measured_on") : Promise.resolve({ data: null }),
    clinical ? supabase.from("deliveries").select("delivered_on, mode, birth_weight_g, mother_id").eq("baby_id", p.id).maybeSingle() : Promise.resolve({ data: null }),
    clinical && isChild ? supabase.from("vaccine_schedule_templates").select("id, vaccine_name, dose_label").eq("is_optional", true).eq("is_active", true) : Promise.resolve({ data: null }),
    supabase.from("staff").select("id, name").in("role", ["doctor", "clinic_admin"]).order("name"),
  ]);
  const appts = apptRes.data ?? [];
  const recentVisits = visitRes.data ?? [];
  const reports = reportRes.data ?? [];
  const vaccines = (vaxRes.data ?? []).map((v) => ({ ...v, state: vaccineState(v.due_on, v.given_on, today) }));
  const growth = growthRes.data ?? [];
  const delivery = deliveryRes.data;
  const haveTemplates = new Set(vaccines.map((v) => v.template_id));
  const optionalChoices = (optRes.data ?? []).filter((t) => !haveTemplates.has(t.id)).map((t) => ({ id: t.id, label: `${t.vaccine_name}${t.dose_label ? ` ${t.dose_label}` : ""}` }));
  const gShort = (d: string) => new Date(d).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
  const gData = (k: "weight_kg" | "height_cm" | "head_cm"): Point[] => growth.filter((g) => g[k] != null).map((g) => ({ x: g.measured_on, label: gShort(g.measured_on), v: Number(g[k]) }));

  const members = (membersRes.data ?? []) as Member[];
  const others = members.filter((m) => m.id !== p.id);
  const sexById = Object.fromEntries(members.map((m) => [m.id, m.sex]));
  const rels = relationsOf(p.id, (relsRes.data ?? []) as RelRow[], sexById);
  const linked = others.filter((m) => rels.has(m.id));
  const unlinked = others.filter((m) => !rels.has(m.id));
  const granted = (consentsRes.data ?? []).filter((c) => c.granted).map((c) => `${c.grantee_id}:${c.scope}`);
  const history = historyRes.data ?? [];
  const pregnancies = pregRes.data ?? [];
  const active = pregnancies.find((x) => x.status === "active");
  const lang = LANGUAGE_OPTIONS.find((l) => l.value === p.preferred_language)?.label;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/patients" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
          <ArrowLeft className="size-4" /> All patients
        </Link>
        <div className="flex flex-wrap gap-4">
          {clinical && ULTRASOUND_WRITE_ROLES.includes(ctx.staff.role) && (
            <Link href={`/dashboard/ultrasound/new?person=${p.id}`} className="text-sm font-medium text-teal hover:underline">New ultrasound report</Link>
          )}
          <Link href={`/print/consent/${p.id}`} target="_blank" className="text-sm font-medium text-teal hover:underline">Print consent form (Urdu)</Link>
        </div>
      </div>

      {born && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <Baby className="size-5 shrink-0" />
          <p className="font-medium">Delivery saved. This baby&rsquo;s profile, family links and EPI vaccine schedule were created automatically.</p>
        </div>
      )}
      {registered && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <CheckCircle2 className="size-5 shrink-0" />
          <p className="font-medium">Registered. Patient number {patientNo(p.patient_no)}: write it on the patient&rsquo;s card.</p>
        </div>
      )}

      <section className="flex flex-col gap-5 rounded-3xl bg-brand p-6 text-cream lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-terracotta font-display text-xl font-semibold text-white">
            {initials(p.full_name)}
          </span>
          <div>
            <p className="font-mono text-sm text-peach">{patientNo(p.patient_no)}</p>
            <h1 className="text-2xl font-semibold text-white sm:text-3xl">{p.full_name}</h1>
            <p className="text-sm text-cream/75">
              {p.sex === "female" ? "Female" : p.sex === "male" ? "Male" : "Other"} · {p.dob_is_estimated ? "about " : ""}{ageFrom(p.date_of_birth)}
              {fam && <> · <Link href={`/dashboard/families/${fam.id}`} className="underline-offset-2 hover:underline">{fam.family_name}</Link></>}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:text-right">
          <div><dt className="text-cream/60">Mobile</dt><dd className="font-medium">{formatPkPhone(p.phone) || "—"}</dd></div>
          <div><dt className="text-cream/60">CNIC</dt><dd className="font-medium">{formatCnic(p.cnic) || "—"}</dd></div>
          <div><dt className="text-cream/60">Language</dt><dd className="font-medium">{lang}</dd></div>
          <div><dt className="text-cream/60">Blood group</dt><dd className="font-medium">{p.blood_group === "unknown" ? "Not known" : p.blood_group}</dd></div>
          <div className="col-span-2"><dt className="text-cream/60">Thalassemia</dt><dd className="font-medium">{THALASSEMIA_LABEL[p.thalassemia_status]}</dd></div>
        </dl>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          {clinical && p.sex === "female" && (
            <Panel
              title={<span className="flex items-center gap-2"><Baby className="size-5 text-terracotta" /> Pregnancy</span>}
              actions={active ? (
                <Link href={`/dashboard/pregnancies/${active.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-teal hover:underline">
                  Open record <ArrowRight className="size-4" />
                </Link>
              ) : null}
            >
              {active ? (() => {
                const { edd, source } = workingEdd(active);
                const ga = edd ? gestationalAge(edd) : null;
                return (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Gestational age</p>
                        <p className="font-display text-3xl font-semibold text-plum">{ga ? formatGa(ga) : "—"}</p>
                      </div>
                      <div className="text-right text-sm">
                        <p className="text-ink-soft">EDD {source === "ultrasound" ? "(ultrasound)" : "(from LMP)"}</p>
                        <p className="font-semibold text-plum">{edd ? formatDate(edd) : "—"}</p>
                      </div>
                      <StatusChip tone={RISK_TONE[active.risk_level as keyof typeof RISK_TONE]}>{active.risk_level} risk</StatusChip>
                    </div>
                    {ga && <GaBar ga={ga} />}
                  </div>
                );
              })() : (
                <div className="flex flex-col items-start gap-3">
                  <p className="text-sm text-muted-foreground">No active pregnancy. Enter the LMP and the EDD is calculated automatically.</p>
                  <Link href={`/dashboard/pregnancies/new?person=${p.id}`} className={buttonVariants({ className: "rounded-full px-5" })}>
                    Start pregnancy record
                  </Link>
                </div>
              )}
              {pregnancies.filter((x) => x.status !== "active").length > 0 && (
                <ul className="mt-5 flex flex-col gap-1 border-t border-border pt-4 text-sm">
                  {pregnancies.filter((x) => x.status !== "active").map((x) => (
                    <li key={x.id}>
                      <Link href={`/dashboard/pregnancies/${x.id}`} className="flex justify-between rounded-lg px-2 py-1.5 hover:bg-blush/60">
                        <span className="text-plum">{STATUS_LABEL[x.status]}</span>
                        <span className="text-ink-soft">{x.ended_on ? formatDate(x.ended_on) : "—"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {(isChild || vaccines.length > 0) && (
            <Panel
              title={<span className="flex items-center gap-2"><Syringe className="size-5 text-terracotta" /> Vaccination card</span>}
              description={delivery ? `Born ${formatDate(delivery.delivered_on)} · ${DELIVERY_MODE_LABEL[delivery.mode]}${delivery.birth_weight_g ? ` · ${(delivery.birth_weight_g / 1000).toFixed(2)} kg` : ""}` : "EPI schedule"}
            >
              {vaccines.length === 0 ? (
                <p className="text-sm text-muted-foreground">No vaccines scheduled. Schedules are created automatically when a delivery is recorded in this clinic.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {vaccines.map((v) => (
                    <li key={v.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-medium text-plum">{v.vaccine_name}{v.dose_label ? ` ${v.dose_label}` : ""}{v.is_optional && <span className="ml-2 text-xs font-normal text-ink-soft">optional</span>}</p>
                        <p className="text-xs text-ink-soft">{v.given_on ? `Given ${formatDate(v.given_on)}${v.batch_no ? ` · batch ${v.batch_no}` : ""}` : `Due ${formatDate(v.due_on)}`}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusChip tone={VACCINE_STATE_TONE[v.state]}>{VACCINE_STATE_LABEL[v.state]}</StatusChip>
                        {clinical && <MarkGivenForm id={v.id} given={Boolean(v.given_on)} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {clinical && isChild && <div className="mt-4"><OptionalVaccineForm personId={p.id} options={optionalChoices} /></div>}
            </Panel>
          )}

          {clinical && isChild && (
            <Panel title={<span className="flex items-center gap-2"><Ruler className="size-5 text-terracotta" /> Growth</span>} description="Weight, height and head circumference over time.">
              <div className="mb-5 grid gap-6 lg:grid-cols-3">
                <LineChart title="Weight (kg)" series={[{ key: "v", label: "Weight", unit: "kg" }]} data={gData("weight_kg")} height={180} />
                <LineChart title="Height (cm)" series={[{ key: "v", label: "Height", unit: "cm" }]} data={gData("height_cm")} height={180} />
                <LineChart title="Head (cm)" series={[{ key: "v", label: "Head", unit: "cm" }]} data={gData("head_cm")} height={180} />
              </div>
              <GrowthForm personId={p.id} />
            </Panel>
          )}

          {clinical && (
            <Panel
              title={<span className="flex items-center gap-2"><Stethoscope className="size-5 text-terracotta" /> Visits and reports</span>}
              actions={<Link href={`/dashboard/visits/new?person=${p.id}`} className={buttonVariants({ size: "sm", className: "rounded-full px-3" })}><Plus className="size-4" /> Add visit</Link>}
            >
              {recentVisits.length === 0 ? <p className="mb-4 text-sm text-muted-foreground">No visits yet.</p> : (
                <ul className="mb-4 divide-y divide-border">
                  {recentVisits.map((v) => {
                    const fl = vitalFlags(v);
                    return (
                      <li key={v.id}>
                        <Link href={`/dashboard/visits/${v.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-blush/40">
                          <span className="font-medium text-plum">{formatDate(v.visit_date)}</span>
                          <span className="flex flex-wrap items-center gap-3 text-sm text-ink-soft">
                            {v.bp_systolic ? <span>BP {v.bp_systolic}/{v.bp_diastolic}</span> : null}
                            {v.weight_kg ? <span>{v.weight_kg} kg</span> : null}
                            {Array.isArray(v.prescription) && v.prescription.length > 0 && <span>{v.prescription.length} Rx</span>}
                            {fl.length > 0 && <StatusChip tone="warning">{fl[0]}</StatusChip>}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {reports.length > 0 && (
                <ul className="mb-4 flex flex-col gap-1 border-t border-border pt-3">
                  {reports.map((r) => (
                    <li key={r.id}>
                      <a href={`/dashboard/reports/${r.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-blush/60">
                        <FileText className="size-4 text-terracotta" />
                        <span className="flex-1 font-medium text-plum">{r.title}</span>
                        <span className="text-xs text-ink-soft">{r.report_date ? formatDate(r.report_date) : REPORT_KIND_LABEL[r.kind]}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <ReportUploader clinicId={ctx.clinic.id} personId={p.id} />
            </Panel>
          )}

          {clinical ? (
            <Panel
              title={<span className="flex items-center gap-2"><HeartPulse className="size-5 text-terracotta" /> Medical history</span>}
              description="Conditions, allergies and previous surgeries. Visible to doctors, nurses and the Clinic Admin."
            >
              {history.length === 0 ? (
                <p className="mb-4 text-sm text-muted-foreground">Nothing recorded yet.</p>
              ) : (
                <ul className="mb-4 divide-y divide-border">
                  {history.map((h) => (
                    <li key={h.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className={h.is_active ? "" : "opacity-55"}>
                        <p className="flex flex-wrap items-center gap-2 font-medium text-plum">
                          {CONDITION_LABEL[h.condition as keyof typeof CONDITION_LABEL]}
                          {h.since_year && <span className="text-xs font-normal text-ink-soft">since {h.since_year}</span>}
                          {!h.is_active && <StatusChip tone="neutral">Resolved</StatusChip>}
                        </p>
                        {h.details && <p className="text-sm text-muted-foreground">{h.details}</p>}
                      </div>
                      <ConditionToggle id={h.id} personId={p.id} active={h.is_active} />
                    </li>
                  ))}
                </ul>
              )}
              <ConditionForm personId={p.id} />
            </Panel>
          ) : null}

          <Panel title="Edit details" description={`Registered ${formatDate(p.created_at)}. Every change is recorded in the clinic audit log.`}>
            <EditPatientForm person={{ ...p, phone: formatPkPhone(p.phone), cnic: formatCnic(p.cnic) }} />
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel
            title={<span className="flex items-center gap-2"><Users className="size-5 text-terracotta" /> Family</span>}
            description={fam?.address ?? undefined}
            actions={fam ? <Link href={`/dashboard/families/${fam.id}`} className="text-sm font-medium text-teal hover:underline">Family tree</Link> : null}
          >
            {fam?.cousin_marriage && <div className="mb-3"><StatusChip tone="warning">Cousin marriage</StatusChip></div>}
            {others.length === 0 ? (
              <p className="mb-4 text-sm text-muted-foreground">No other family members yet.</p>
            ) : (
              <ul className="mb-4 flex flex-col gap-1">
                {[...linked, ...unlinked].map((m) => {
                  const r = rels.get(m.id);
                  return (
                    <li key={m.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-blush/50">
                      <Link href={`/dashboard/patients/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blush text-xs font-semibold text-terracotta">{initials(m.full_name)}</span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-plum">{m.full_name}</span>
                          <span className="block text-xs text-ink-soft">
                            {r ? RELATION_LABEL[r.relation] : "Not linked yet"}
                            {m.blood_group !== "unknown" && ` · ${m.blood_group}`}
                            {` · ${ageFrom(m.date_of_birth)}`}
                          </span>
                        </span>
                      </Link>
                      {(m.thalassemia_status === "carrier" || m.thalassemia_status === "major") && (
                        <StatusChip tone="warning">{m.thalassemia_status === "major" ? "Thal. major" : "Carrier"}</StatusChip>
                      )}
                      {r && <UnlinkButton linkId={r.linkId} personId={p.id} name={m.full_name} />}
                    </li>
                  );
                })}
              </ul>
            )}
            <AddMemberForm personId={p.id} personName={p.full_name.split(" ")[0]} linkable={unlinked.map((m) => ({ id: m.id, full_name: m.full_name }))} />
          </Panel>

          <Panel title={<span className="flex items-center gap-2"><CalendarDays className="size-5 text-terracotta" /> Appointments</span>}>
            {appts.length === 0 ? <p className="mb-4 text-sm text-muted-foreground">No upcoming appointments.</p> : (
              <ul className="mb-4 flex flex-col gap-2">
                {appts.map((a) => (
                  <li key={a.id} className="flex items-center justify-between rounded-xl bg-cream px-3 py-2 text-sm ring-1 ring-border">
                    <span>
                      <span className="font-medium text-plum">{formatDate(a.scheduled_on)}{a.scheduled_time ? ` · ${formatTime(a.scheduled_time)}` : ""}</span>
                      <span className="block text-xs text-ink-soft">{PURPOSE_LABEL[a.purpose]}{a.token_no ? ` · Token ${a.token_no}` : ""}</span>
                    </span>
                    <StatusChip tone={APPT_STATUS_TONE[a.status as keyof typeof APPT_STATUS_TONE]}>{APPT_STATUS_LABEL[a.status]}</StatusChip>
                  </li>
                ))}
              </ul>
            )}
            <details>
              <summary className="cursor-pointer text-sm font-medium text-teal hover:underline">Book an appointment</summary>
              <div className="mt-3"><BookAppointmentForm personId={p.id} doctors={doctorRes.data ?? []} compact /></div>
            </details>
          </Panel>

          {billing && <PatientBilling personId={p.id} />}

          <Panel title="Consent" description="Which family member the patient allows to receive what.">
            <ConsentForm
              personId={p.id}
              members={linked.map((m) => ({ id: m.id, full_name: m.full_name, relation: RELATION_LABEL[rels.get(m.id)!.relation] }))}
              granted={granted}
            />
          </Panel>

          {!clinical && (
            <Panel title="Clinical records">
              <EmptyState title="For doctors and nurses">Medical history and pregnancy records are visible to clinical staff only.</EmptyState>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
