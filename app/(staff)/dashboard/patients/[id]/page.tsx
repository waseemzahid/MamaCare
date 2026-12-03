import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { EditPatientForm } from "@/components/patients/patient-form";
import { requirePatientAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { LANGUAGE_OPTIONS, ageFrom, patientNo } from "@/lib/patients";
import { createClient } from "@/lib/supabase/server";
import { formatCnic, formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Patient" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ registered?: string }> };

export default function PatientPage(props: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-blush" />}>
      <Profile {...props} />
    </Suspense>
  );
}

async function Profile({ params, searchParams }: Props) {
  await requirePatientAccess();
  const { id } = await params;
  const { registered } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("persons")
    .select("*, families(id, family_name, address, cousin_marriage, persons(id, full_name, patient_no, sex, date_of_birth))")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const fam = Array.isArray(p.families) ? p.families[0] : p.families;
  const members = ((fam?.persons ?? []) as { id: string; full_name: string; patient_no: number; sex: string; date_of_birth: string | null }[])
    .filter((m) => m.id !== p.id);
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

      <section className="flex flex-col gap-5 rounded-3xl bg-plum p-6 text-cream sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex size-14 items-center justify-center rounded-full bg-terracotta font-display text-xl font-semibold text-white">
            {p.full_name.split(" ").slice(0, 2).map((s: string) => s[0]).join("").toUpperCase()}
          </span>
          <div>
            <p className="font-mono text-sm text-peach">{patientNo(p.patient_no)}</p>
            <h1 className="text-2xl font-semibold text-white sm:text-3xl">{p.full_name}</h1>
            <p className="text-sm text-cream/75">
              {p.sex === "female" ? "Female" : p.sex === "male" ? "Male" : "Other"} · {p.dob_is_estimated ? "about " : ""}{ageFrom(p.date_of_birth)}
              {fam && ` · ${fam.family_name}`}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:text-right">
          <dt className="text-cream/60">Mobile</dt><dd className="font-medium">{formatPkPhone(p.phone) || "—"}</dd>
          <dt className="text-cream/60">CNIC</dt><dd className="font-medium">{formatCnic(p.cnic) || "—"}</dd>
          <dt className="text-cream/60">Blood group</dt><dd className="font-medium">{p.blood_group === "unknown" ? "Not known" : p.blood_group}</dd>
          <dt className="text-cream/60">Language</dt><dd className="font-medium">{lang}</dd>
        </dl>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
        <Panel title="Edit details" description={`Registered ${formatDate(p.created_at)}. Every change is recorded in the clinic audit log.`}>
          <EditPatientForm person={{ ...p, phone: formatPkPhone(p.phone), cnic: formatCnic(p.cnic) }} />
        </Panel>
        <div className="flex flex-col gap-6">
          <Panel title="Family" description={fam?.address ?? undefined}>
            {fam?.cousin_marriage && <div className="mb-3"><StatusChip tone="warning">Cousin marriage</StatusChip></div>}
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">No other members yet. Linking husband and children comes in week 3.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {members.map((m) => (
                  <li key={m.id}>
                    <Link href={`/dashboard/patients/${m.id}`} className="flex items-center justify-between rounded-xl px-3 py-2 hover:bg-blush/60">
                      <span className="font-medium text-plum">{m.full_name}</span>
                      <span className="font-mono text-xs text-terracotta">{patientNo(m.patient_no)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Coming next">
            <ul className="flex flex-col gap-2 text-sm text-ink-soft">
              <li>Week 3 · Family links and medical history</li>
              <li>Week 4 · Pregnancy record and visits</li>
              <li>Week 7 · Vaccination schedule</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
