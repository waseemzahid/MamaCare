import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { Syringe } from "lucide-react";
import { MarkGivenForm } from "@/components/child/child-forms";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { isClinical, requirePatientAccess } from "@/lib/auth/guards";
import { VACCINE_STATE_LABEL, VACCINE_STATE_TONE, vaccineState } from "@/lib/child";
import { formatDate } from "@/lib/labels";
import { ageFrom, patientNo } from "@/lib/patients";
import { addDays, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Vaccines" };

export default function VaccinesPage() {
  return (
    <>
      <PageHeader eyebrow="Child care" title="Vaccines due" description="EPI vaccines are scheduled automatically when a delivery is saved." />
      <Suspense fallback={<ListSkeleton />}>
        <Vaccines />
      </Suspense>
    </>
  );
}

async function Vaccines() {
  const ctx = await requirePatientAccess();
  const clinical = isClinical(ctx);
  const today = pkToday();
  const supabase = await createClient(); // RLS: own clinic
  const { data } = await supabase
    .from("vaccinations")
    .select("id, person_id, vaccine_name, dose_label, due_on, given_on, persons(full_name, patient_no, date_of_birth)")
    .is("given_on", null)
    .lte("due_on", addDays(today, 30))
    .order("due_on")
    .limit(500);
  const { count: givenThisMonth } = await supabase
    .from("vaccinations").select("id", { count: "exact", head: true })
    .gte("given_on", `${today.slice(0, 7)}-01`);

  const rows = (data ?? []).map((v) => ({ ...v, person: Array.isArray(v.persons) ? v.persons[0] : v.persons, state: vaccineState(v.due_on, v.given_on, today) }));
  const overdue = rows.filter((r) => r.state === "overdue");
  const due = rows.filter((r) => r.state === "due");
  const upcoming = rows.filter((r) => r.state === "upcoming");

  const list = (items: typeof rows, empty: string) =>
    items.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">{empty}</p> : (
      <ul className="divide-y divide-border">
        {items.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-teal-soft text-teal"><Syringe className="size-4" /></span>
              <div>
                <p className="font-medium text-plum">{r.vaccine_name}{r.dose_label ? ` ${r.dose_label}` : ""}</p>
                <p className="text-sm text-ink-soft">
                  <Link href={`/dashboard/patients/${r.person_id}`} className="hover:underline">{r.person?.full_name}</Link>
                  {r.person ? ` · ${patientNo(r.person.patient_no)} · ${ageFrom(r.person.date_of_birth)}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm text-plum">{formatDate(r.due_on)}</span>
              <StatusChip tone={VACCINE_STATE_TONE[r.state]}>{VACCINE_STATE_LABEL[r.state]}</StatusChip>
              {clinical && <MarkGivenForm id={r.id} given={false} />}
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Overdue" value={overdue.length} hint="Past the due date" tone="amber" />
        <StatCard label="Due this week" value={due.length} hint="Next 7 days" tone="teal" />
        <StatCard label="Next 30 days" value={upcoming.length} hint="Coming up" tone="paper" />
        <StatCard label="Given this month" value={givenThisMonth ?? 0} hint="Recorded in MamaCare" tone="blush" />
      </div>
      <p className="rounded-2xl bg-amber-soft px-5 py-3 text-sm text-amber-ink">
        The default EPI schedule must be confirmed by a child specialist or against the current EPI card before use with real patients.
      </p>
      {rows.length === 0 ? (
        <Panel><EmptyState title="No vaccines due in the next 30 days">Vaccines appear here once a delivery is recorded.</EmptyState></Panel>
      ) : (
        <>
          <Panel title={`Overdue (${overdue.length})`} bodyClassName="p-0">{list(overdue, "Nothing overdue.")}</Panel>
          <Panel title={`Due this week (${due.length})`} bodyClassName="p-0">{list(due, "Nothing due this week.")}</Panel>
          <Panel title={`Next 30 days (${upcoming.length})`} bodyClassName="p-0">{list(upcoming, "Nothing else in the next 30 days.")}</Panel>
        </>
      )}
    </div>
  );
}
