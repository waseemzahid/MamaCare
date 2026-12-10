import Link from "next/link";
import { Suspense } from "react";
import { BrainCircuit, CalendarClock, HeartHandshake, TriangleAlert } from "lucide-react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { T } from "@/components/i18n/lang";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import {
  MOOD_LABEL, MOOD_TONE, POSTNATAL_LIST_DAYS, contactStatus, nextContact, postnatalFlags,
  type MoodLevel, type PostnatalContact, type PostnatalVisit,
} from "@/lib/postnatal";
import { addDays, daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";

export const metadata = { title: "Postnatal" };

export default function PostnatalPage() {
  return (
    <>
      <PageHeader
        eyebrow="Care"
        title="Postnatal care"
        description="Mothers in the first 60 days after delivery: check-ups on day 1, day 3, day 7-14 and at six weeks, breastfeeding and mood screening."
      />
      <Suspense fallback={<ListSkeleton />}>
        <List />
      </Suspense>
    </>
  );
}

type VisitRow = PostnatalVisit & { pregnancy_id: string; contact: PostnatalContact; visit_date: string };
type Person = { id: string; full_name: string; patient_no: number; phone: string | null };
const one = <X,>(v: X | X[] | null): X | null => (Array.isArray(v) ? v[0] ?? null : v);

async function List() {
  await requireClinicalAccess();
  const supabase = await createClient();
  const today = pkToday();
  const { data: pregs, error } = await supabase.from("pregnancies")
    .select("id, person_id, ended_on, persons(id, full_name, patient_no, phone)")
    .eq("status", "delivered").gte("ended_on", addDays(today, -POSTNATAL_LIST_DAYS))
    .order("ended_on", { ascending: false }).limit(300);
  const ids = (pregs ?? []).map((p) => p.id);
  const [{ data: visits }, { data: moods }] = await Promise.all([
    ids.length
      ? supabase.from("postnatal_visits")
          .select("pregnancy_id, contact, visit_date, bp_systolic, bp_diastolic, pulse, temperature_c, hb, bleeding, wound, breast_problem, breastfeeding")
          .in("pregnancy_id", ids).order("visit_date")
      : Promise.resolve({ data: [] as VisitRow[] }),
    // Only the Clinic Admin, doctors and nurses get rows here (RLS).
    supabase.from("mood_screenings").select("id, person_id, pregnancy_id, level, score, screened_on, review_status, persons(full_name, patient_no)")
      .order("created_at", { ascending: false }).limit(500),
  ]);

  const rows = (pregs ?? []).map((p) => {
    const vs = ((visits ?? []) as VisitRow[]).filter((v) => v.pregnancy_id === p.id);
    const contacts = contactStatus(p.ended_on!, vs, today);
    const last = vs.at(-1);
    const mood = (moods ?? []).find((m) => m.person_id === p.person_id && m.screened_on >= p.ended_on!);
    return {
      id: p.id, person: one(p.persons) as Person | null, deliveredOn: p.ended_on!, day: daysBetween(p.ended_on!, today),
      contacts, next: nextContact(contacts), flags: last ? postnatalFlags(last) : [], mood,
    };
  });
  const overdue = rows.filter((r) => r.contacts.some((c) => c.state === "overdue"));
  const dueNow = rows.filter((r) => r.contacts.some((c) => c.state === "due"));
  const flagged = rows.filter((r) => r.flags.some((f) => f.tone === "danger"));
  const openReviews = (moods ?? []).filter((m) => m.review_status === "open");
  const sorted = [...rows].sort((a, b) =>
    Number(b.flags.some((f) => f.tone === "danger")) - Number(a.flags.some((f) => f.tone === "danger"))
    || Number(b.next?.state === "overdue") - Number(a.next?.state === "overdue")
    || (a.next?.dueOn ?? "9999").localeCompare(b.next?.dueOn ?? "9999"));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="In postnatal care" value={rows.length} hint={`Delivered in the last ${POSTNATAL_LIST_DAYS} days`} icon={<HeartHandshake className="size-4" />} />
        <StatCard label="Check-up due now" value={dueNow.length} hint="In the window today" tone="teal" icon={<CalendarClock className="size-4" />} />
        <StatCard label="Check-up missed" value={overdue.length} hint="Call her to come in" tone={overdue.length ? "amber" : "paper"} icon={<TriangleAlert className="size-4" />} />
        <StatCard label="Mood reviews open" value={openReviews.length} hint={flagged.length ? `${flagged.length} with warning signs` : "Screenings a doctor must see"} tone={openReviews.length ? "amber" : "paper"} icon={<BrainCircuit className="size-4" />} />
      </div>

      {openReviews.length > 0 && (
        <Panel title="Mood screenings to review" description="A doctor talks with each mother and records what was done.">
          <ul className="flex flex-col divide-y divide-border">
            {openReviews.map((m) => {
              const p = one(m.persons) as { full_name: string; patient_no: number } | null;
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span>
                    <Link href={m.pregnancy_id ? `/dashboard/postnatal/${m.pregnancy_id}#mood` : `/dashboard/patients/${m.person_id}`} className="font-medium text-plum hover:underline">{p?.full_name}</Link>
                    <span className="ms-2 font-mono text-xs text-terracotta">{p ? patientNo(p.patient_no) : ""}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm text-ink-soft">
                    <StatusChip tone={MOOD_TONE[m.level as MoodLevel]}>{MOOD_LABEL[m.level as MoodLevel]}</StatusChip>
                    {`${m.score}/30 · ${formatDate(m.screened_on)}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel bodyClassName="p-0">
        {error ? (
          <EmptyState title="Could not load the list">Please refresh the page.</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState title="No mothers in postnatal care">Deliveries recorded in the last 60 days appear here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-border text-xs text-ink-soft">
                <tr>
                  <th className="px-5 py-3 text-start font-medium"><T>Mother</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Delivered</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Check-ups</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Next</T></th>
                  <th className="px-5 py-3 text-start font-medium"><T>Warning signs · mood</T></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sorted.map((r) => (
                  <tr key={r.id} className="align-top transition-colors hover:bg-blush/50">
                    <td className="px-5 py-3">
                      <Link href={`/dashboard/postnatal/${r.id}`} className="font-medium text-plum hover:underline">{r.person?.full_name}</Link>
                      <p className="text-xs text-ink-soft">
                        <span className="font-mono text-terracotta">{r.person ? patientNo(r.person.patient_no) : ""}</span>
                        {r.person?.phone ? ` · ${formatPkPhone(r.person.phone)}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-medium text-plum">{formatDate(r.deliveredOn)}</span>
                      <p className="text-xs text-ink-soft"><T vars={{ n: r.day }}>{"Day {n}"}</T></p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex gap-1" aria-label="Check-ups">
                        {r.contacts.map((c) => (
                          <span key={c.key} title={c.label}
                            className={`size-3 rounded-full ${c.state === "done" ? "bg-teal" : c.state === "overdue" ? "bg-danger" : c.state === "due" ? "bg-[#d97a1f]" : "bg-border"}`} />
                        ))}
                      </div>
                      <p className="mt-1 text-xs text-ink-soft">{`${r.contacts.filter((c) => c.state === "done").length} / 4`}</p>
                    </td>
                    <td className="px-3 py-3">
                      {r.next ? (
                        <>
                          <StatusChip tone={r.next.state === "overdue" ? "danger" : r.next.state === "due" ? "warning" : "neutral"}>{r.next.label}</StatusChip>
                          <p className="mt-1 text-xs text-ink-soft">{formatDate(r.next.dueOn)}</p>
                        </>
                      ) : <StatusChip tone="success">All done</StatusChip>}
                    </td>
                    <td className="max-w-[320px] px-5 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {r.flags.slice(0, 3).map((f) => <StatusChip key={f.text} tone={f.tone}>{f.text}</StatusChip>)}
                        {r.mood && <StatusChip tone={MOOD_TONE[r.mood.level as MoodLevel]}>{`EPDS ${r.mood.score}`}</StatusChip>}
                        {r.flags.length === 0 && !r.mood && <span className="text-xs text-ink-soft">—</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
