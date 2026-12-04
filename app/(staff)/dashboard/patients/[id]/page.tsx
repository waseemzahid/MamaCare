import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Baby, CheckCircle2, HeartPulse, Users } from "lucide-react";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { AddMemberForm, ConditionForm, ConditionToggle, ConsentForm, UnlinkButton } from "@/components/patients/family-forms";
import { EditPatientForm } from "@/components/patients/patient-form";
import { GaBar } from "@/components/pregnancy/ga-bar";
import { isClinical, requirePatientAccess } from "@/lib/auth/guards";
import { CONDITION_LABEL, RELATION_LABEL, THALASSEMIA_LABEL, relationsOf, type RelRow } from "@/lib/family";
import { formatDate } from "@/lib/labels";
import { LANGUAGE_OPTIONS, ageFrom, patientNo } from "@/lib/patients";
import { RISK_TONE, STATUS_LABEL, formatGa, gestationalAge, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatCnic, formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Patient" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ registered?: string }> };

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
  const { id } = await params;
  const { registered } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("persons")
    .select("*, families(id, family_name, address, cousin_marriage)")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const fam = Array.isArray(p.families) ? p.families[0] : p.families;

  const [membersRes, relsRes, consentsRes, historyRes, pregRes] = await Promise.all([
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
  ]);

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
      <Link href="/dashboard/patients" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-plum">
        <ArrowLeft className="size-4" /> All patients
      </Link>

      {registered && (
        <div className="flex items-center gap-3 rounded-2xl bg-teal-soft px-5 py-4 text-teal">
          <CheckCircle2 className="size-5 shrink-0" />
          <p className="font-medium">Registered. Patient number {patientNo(p.patient_no)}: write it on the patient&rsquo;s card.</p>
        </div>
      )}

      <section className="flex flex-col gap-5 rounded-3xl bg-plum p-6 text-cream lg:flex-row lg:items-center lg:justify-between">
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
