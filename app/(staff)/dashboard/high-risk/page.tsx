import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, Droplets, ShieldAlert, Users } from "lucide-react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { T } from "@/components/i18n/lang";
import { FlagChips } from "@/components/risk/risk-flags";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { RISK_TONE, formatGa, pkToday } from "@/lib/pregnancy";
import { loadRiskRows, type RiskListRow } from "@/lib/risk-data";
import { createClient } from "@/lib/supabase/server";
import { formatPkPhone } from "@/lib/validation/pk";
import { cn } from "cn";

export const metadata = { title: "High risk" };

type Search = Promise<{ view?: string }>;

const VIEWS = [
  { key: "high", label: "High risk" },
  { key: "today", label: "Coming today" },
  { key: "thal", label: "Thalassemia" },
  { key: "donors", label: "Donors not ready" },
  { key: "review", label: "Flags above doctor's level" },
  { key: "all", label: "All flagged" },
] as const;

const THAL = new Set(["thal_both", "thal_major", "thal_test_husband", "thal_test_both"]);
const RANK = { low: 0, medium: 1, high: 2 } as const;

export default function HighRiskPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        eyebrow="Care"
        title="High-risk patients"
        description="Flags from BP, Hb, sugar, history, age, thalassemia and blood donors. A prompt for the doctor: the doctor decides the risk level."
      />
      <Suspense fallback={<ListSkeleton />}>
        <List searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function List({ searchParams }: { searchParams: Search }) {
  await requireClinicalAccess();
  const { view = "high" } = await searchParams;
  const supabase = await createClient();
  const today = pkToday();
  const [{ rows, error }, { data: appts }] = await Promise.all([
    loadRiskRows(supabase),
    supabase.from("appointments").select("person_id").eq("scheduled_on", today).in("status", ["scheduled", "checked_in", "in_consultation"]).limit(500),
  ]);
  const comingToday = new Set((appts ?? []).map((a) => a.person_id));

  const flagged = rows.filter((r) => r.flags.length > 0 || r.risk_level !== "low");
  const high = rows.filter((r) => r.isHigh);
  const thal = rows.filter((r) => r.flags.some((f) => THAL.has(f.key)));
  const donors = rows.filter((r) => r.flags.some((f) => f.key === "donors_needed"));
  const review = rows.filter((r) => RANK[r.suggestion] > (RANK[r.risk_level as keyof typeof RANK] ?? 0));
  const todayRows = rows.filter((r) => comingToday.has(r.person_id) && (r.isHigh || r.flags.length > 0));
  const byView: Record<string, RiskListRow[]> = { high, today: todayRows, thal, donors, review, all: flagged };
  const shown = [...(byView[view] ?? high)].sort((a, b) =>
    Number(b.isHigh) - Number(a.isHigh)
    || b.flags.filter((f) => f.level === "high").length - a.flags.filter((f) => f.level === "high").length
    || (a.edd ?? "9999").localeCompare(b.edd ?? "9999"));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="High risk" value={high.length} hint={`of ${rows.length} active pregnancies`} tone={high.length ? "amber" : "paper"} icon={<ShieldAlert className="size-4" />} />
        <StatCard label="Coming today" value={todayRows.length} hint="Flagged patients with an appointment" tone="teal" icon={<CalendarClock className="size-4" />} />
        <StatCard label="Thalassemia alerts" value={thal.length} hint="Carrier couples and tests to do" icon={<Users className="size-4" />} />
        <StatCard label="Donors not ready" value={donors.length} hint="Due within 30 days" icon={<Droplets className="size-4" />} />
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filter">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === "high" ? "/dashboard/high-risk" : `/dashboard/high-risk?view=${v.key}`}
            className={cn("rounded-full px-4 py-1.5 text-sm font-medium ring-1 transition-colors",
              view === v.key ? "bg-plum text-white ring-plum" : "bg-paper text-ink-soft ring-border hover:text-plum")}>
            <T>{v.label}</T> <span className="opacity-70">{byView[v.key].length}</span>
          </Link>
        ))}
      </nav>

      <Panel bodyClassName="p-0">
        {error ? (
          <EmptyState title="Could not load the list">Please refresh the page.</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState title="Nobody in this view">{rows.length ? "Try another filter." : "No active pregnancies yet."}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-border text-start text-xs text-ink-soft">
                <tr>
                  <th className="px-5 py-3 text-start font-medium"><T>Patient</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Weeks · EDD</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Doctor&apos;s level</T></th>
                  <th className="px-3 py-3 text-start font-medium"><T>Flags</T></th>
                  <th className="px-5 py-3 text-start font-medium"><T>Donors</T></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => (
                  <tr key={r.id} className="align-top transition-colors hover:bg-blush/50">
                    <td className="px-5 py-3">
                      <Link href={`/dashboard/pregnancies/${r.id}`} className="font-medium text-plum hover:underline">{r.full_name}</Link>
                      <p className="text-xs text-ink-soft">
                        <span className="font-mono text-terracotta">{patientNo(r.patient_no)}</span>
                        {r.phone ? ` · ${formatPkPhone(r.phone)}` : ""}
                      </p>
                      {comingToday.has(r.person_id) && <StatusChip tone="success" className="mt-1">Coming today</StatusChip>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-semibold text-plum">{r.ga ? formatGa(r.ga) : "—"}</span>
                      <p className="text-xs text-ink-soft">{r.edd ? formatDate(r.edd) : ""}</p>
                    </td>
                    <td className="px-3 py-3">
                      <StatusChip tone={RISK_TONE[r.risk_level as keyof typeof RISK_TONE]}>{r.risk_level}</StatusChip>
                      {RANK[r.suggestion] > (RANK[r.risk_level as keyof typeof RANK] ?? 0) && (
                        <p className="mt-1 text-xs text-amber-ink"><T>{`Flags suggest ${r.suggestion}`}</T></p>
                      )}
                    </td>
                    <td className="max-w-[360px] px-3 py-3"><FlagChips flags={r.flags} max={4} /></td>
                    <td className="px-5 py-3">
                      {r.ga && r.ga.daysToEdd <= 60
                        ? <StatusChip tone={r.donors_ready >= r.donorsNeed ? "success" : "warning"}>{`${r.donors_ready} / ${r.donorsNeed}`}</StatusChip>
                        : <span className="text-xs text-ink-soft">{r.donors_total ? `${r.donors_total} listed` : "—"}</span>}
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
