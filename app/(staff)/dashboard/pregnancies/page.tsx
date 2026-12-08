import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { AlertTriangle, Baby, CalendarClock, Plus } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { RISK_TONE, formatGa, gestationalAge, pkToday, workingEdd } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { cn } from "cn";

export const metadata = { title: "Pregnancies" };

type Search = Promise<{ view?: string }>;

const VIEWS = [
  { key: "all", label: "All active" },
  { key: "due", label: "Due in 30 days" },
  { key: "high", label: "High risk" },
  { key: "t1", label: "1st trimester" },
  { key: "t2", label: "2nd trimester" },
  { key: "t3", label: "3rd trimester" },
] as const;

export default function PregnanciesPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Pregnancy dashboard"
        title="Active pregnancies"
        description="Gestational age updates every day from the EDD. Sorted by who is due first."
        actions={
          <Link href="/dashboard/pregnancies/new" className={buttonVariants({ className: "h-11 rounded-full px-5 text-base" })}>
            <Plus className="size-4" /> New pregnancy
          </Link>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Dashboard({ searchParams }: { searchParams: Search }) {
  await requireClinicalAccess();
  const { view = "all" } = await searchParams;
  const supabase = await createClient(); // RLS: clinical roles, own clinic only
  const { data, error } = await supabase
    .from("pregnancies")
    .select("id, lmp, edd_by_lmp, ultrasound_edd, risk_level, persons(id, full_name, patient_no, phone)")
    .eq("status", "active")
    .limit(1000);

  const today = pkToday();
  const rows = (data ?? [])
    .map((p) => {
      const { edd, source } = workingEdd(p);
      const person = Array.isArray(p.persons) ? p.persons[0] : p.persons;
      return { ...p, person, edd, source, ga: edd ? gestationalAge(edd, today) : null };
    })
    .sort((a, b) => (a.edd ?? "9999").localeCompare(b.edd ?? "9999"));

  const due = rows.filter((r) => r.ga && r.ga.daysToEdd >= 0 && r.ga.daysToEdd <= 30);
  const overdue = rows.filter((r) => r.ga && r.ga.daysToEdd < 0);
  const high = rows.filter((r) => r.risk_level === "high");
  const shown = rows.filter((r) => {
    switch (view) {
      case "due": return r.ga && r.ga.daysToEdd <= 30;
      case "high": return r.risk_level === "high";
      case "t1": return r.ga?.trimester === 1;
      case "t2": return r.ga?.trimester === 2;
      case "t3": return r.ga?.trimester === 3;
      default: return true;
    }
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active pregnancies" value={rows.length} hint="In your clinic" icon={<Baby className="size-4" />} />
        <StatCard label="Due in 30 days" value={due.length} hint="Plan delivery and blood donors" tone="teal" icon={<CalendarClock className="size-4" />} />
        <StatCard label="High risk" value={high.length} hint="Marked by the doctor" tone="amber" icon={<AlertTriangle className="size-4" />} />
        <StatCard label="Past due date" value={overdue.length} hint="Beyond 40 weeks" tone="paper" />
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filter">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === "all" ? "/dashboard/pregnancies" : `/dashboard/pregnancies?view=${v.key}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1 transition-colors",
              view === v.key ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
            {v.label}
          </Link>
        ))}
      </nav>

      <Panel bodyClassName="p-0">
        {error ? (
          <EmptyState title="Could not load pregnancies">Please refresh the page.</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState title={rows.length ? "No pregnancies in this view" : "No active pregnancies yet"}>
            {rows.length ? "Try another filter." : "Open a female patient's profile and choose “Start pregnancy record”."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border text-left text-xs text-ink-soft">
                <tr>
                  <th className="px-5 py-3 font-medium">Patient</th>
                  <th className="px-3 py-3 font-medium">Gestational age</th>
                  <th className="px-3 py-3 font-medium">Trimester</th>
                  <th className="px-3 py-3 font-medium">EDD</th>
                  <th className="px-3 py-3 font-medium">Risk</th>
                  <th className="px-5 py-3 font-medium">Mobile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-blush/50">
                    <td className="px-5 py-3">
                      <Link href={`/dashboard/pregnancies/${r.id}`} className="font-medium text-plum hover:underline">{r.person?.full_name}</Link>
                      <p className="font-mono text-xs text-terracotta">{r.person ? patientNo(r.person.patient_no) : ""}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-semibold text-plum">{r.ga ? formatGa(r.ga) : "—"}</span>
                      {r.ga && (
                        <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-blush">
                          <div className="h-full rounded-full bg-terracotta" style={{ width: `${Math.min(100, (r.ga.totalDays / 280) * 100)}%` }} />
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">{r.ga ? <StatusChip tone="plum">T{r.ga.trimester}</StatusChip> : "—"}</td>
                    <td className="px-3 py-3">
                      <span className="text-plum">{r.edd ? formatDate(r.edd) : "—"}</span>
                      <p className="text-xs text-ink-soft">
                        {r.ga ? (r.ga.daysToEdd < 0 ? `${-r.ga.daysToEdd} days past` : r.ga.daysToEdd === 0 ? "Today" : `in ${r.ga.daysToEdd} days`) : ""}
                        {r.source === "ultrasound" ? " · US" : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3"><StatusChip tone={RISK_TONE[r.risk_level as keyof typeof RISK_TONE]}>{r.risk_level}</StatusChip></td>
                    <td className="px-5 py-3 text-ink-soft">{formatPkPhone(r.person?.phone ?? null) || "—"}</td>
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
