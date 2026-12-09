import Link from "next/link";
import { ListSkeleton } from "@/components/app/skeletons";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { IncomeChart } from "@/components/reports/income-chart";
import { clinicHasPro, isAdmin, requireReports } from "@/lib/auth/guards";
import { PURPOSE_LABEL } from "@/lib/appointments";
import { formatRs } from "@/lib/billing";
import { DELIVERY_MODE_LABEL } from "@/lib/child";
import { formatDate } from "@/lib/labels";
import { patientNo } from "@/lib/patients";
import { addDays, daysBetween, formatGa, gestationalAge, pkToday, workingEdd } from "@/lib/pregnancy";
import {
  dailyBars, MISSED_LOOKBACK_DAYS, monthEnd, monthlyBars, monthLabel, monthOf, monthStart, normalizeIncome, parseMonth, shiftMonth, sumIncome,
} from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "Reports" };

type Search = Promise<{ month?: string | string[] }>;

export default function ReportsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Reports" title="Clinic dashboard" description="Income, new patients, deliveries and the patients who need a follow-up call." />
      <Suspense fallback={<ListSkeleton />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const pkStart = (d: string) => `${d}T00:00:00+05:00`;

async function Reports({ searchParams }: { searchParams: Search }) {
  const ctx = await requireReports();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Reports" />;
  const admin = isAdmin(ctx);
  const today = pkToday();
  const thisMonth = monthOf(today);
  const month = parseMonth((await searchParams).month, thisMonth);
  const safeMonth = month > thisMonth ? thisMonth : month;
  const from = monthStart(safeMonth);
  const to = monthEnd(safeMonth) < today ? monthEnd(safeMonth) : today;
  const supabase = await createClient(); // RLS: own clinic only
  const t = await getT();

  const [income, newPatients, deliveries, missedVax, missedAppts, highRisk, mediumRisk] = await Promise.all([
    admin
      ? supabase.rpc("report_income", { p_from: monthStart(shiftMonth(safeMonth, -11)), p_to: to })
      : Promise.resolve({ data: null }),
    supabase.from("persons").select("id", { count: "exact", head: true })
      .gte("created_at", pkStart(from)).lt("created_at", pkStart(addDays(to, 1))),
    supabase.from("deliveries").select("id, mode").gte("delivered_on", from).lte("delivered_on", to),
    supabase.from("vaccinations")
      .select("id, person_id, vaccine_name, dose_label, due_on, persons(full_name, patient_no, phone)", { count: "exact" })
      .is("given_on", null).eq("is_optional", false).lt("due_on", today)
      .order("due_on").limit(100),
    supabase.from("appointments")
      .select("id, person_id, scheduled_on, purpose, status, persons(full_name, patient_no, phone)")
      .in("status", ["scheduled", "no_show"]).lt("scheduled_on", today).gte("scheduled_on", addDays(today, -MISSED_LOOKBACK_DAYS))
      .order("scheduled_on", { ascending: false }).limit(200),
    supabase.from("pregnancies")
      .select("id, person_id, ultrasound_edd, edd_by_lmp, risk_notes, c_sections, persons(full_name, patient_no, phone)")
      .eq("status", "active").eq("risk_level", "high").limit(200),
    supabase.from("pregnancies").select("id", { count: "exact", head: true }).eq("status", "active").eq("risk_level", "medium"),
  ]);

  // Missed check-ups: hide patients who already have a later booking.
  const missedRows = missedAppts.data ?? [];
  const ids = [...new Set(missedRows.map((a) => a.person_id))];
  const { data: rebooked } = ids.length
    ? await supabase.from("appointments").select("person_id").in("person_id", ids).eq("status", "scheduled").gte("scheduled_on", today)
    : { data: [] as { person_id: string }[] };
  const rebookedSet = new Set((rebooked ?? []).map((r) => r.person_id));
  const seen = new Set<string>();
  const missed = missedRows.filter((a) => !rebookedSet.has(a.person_id) && !seen.has(a.person_id) && seen.add(a.person_id));

  const highRows = (highRisk.data ?? [])
    .map((p) => ({ ...p, person: one(p.persons), edd: workingEdd(p).edd }))
    .sort((a, b) => (a.edd ?? "9999").localeCompare(b.edd ?? "9999"));
  const deliveryRows = deliveries.data ?? [];
  const cSections = deliveryRows.filter((d) => d.mode === "c_section").length;

  const rows = normalizeIncome(income.data);
  const todayIncome = sumIncome(rows, today, today);
  const monthIncome = sumIncome(rows, from, to);
  const prevIncome = sumIncome(rows, monthStart(shiftMonth(safeMonth, -1)), monthEnd(shiftMonth(safeMonth, -1)));
  const isCurrent = safeMonth === thisMonth;

  const monthNav = (
    <div className="flex items-center gap-2">
      <Link href={`?month=${shiftMonth(safeMonth, -1)}`} aria-label="Previous month" className="rounded-full p-2 text-plum ring-1 ring-border hover:bg-blush"><ChevronLeft className="size-4" /></Link>
      <span className="min-w-36 text-center font-semibold text-plum">{monthLabel(safeMonth)}</span>
      {isCurrent ? <span className="rounded-full p-2 text-ink-soft/40 ring-1 ring-border"><ChevronRight className="size-4" /></span> : (
        <Link href={`?month=${shiftMonth(safeMonth, 1)}`} aria-label="Next month" className="rounded-full p-2 text-plum ring-1 ring-border hover:bg-blush"><ChevronRight className="size-4" /></Link>
      )}
    </div>
  );

  const contact = (p: { phone: string | null } | null) => (p?.phone ? <a href={`tel:${p.phone}`} dir="ltr" className="text-teal hover:underline">{p.phone}</a> : <span>{t("No phone")}</span>);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">{t("Figures for the selected month. The follow-up lists below are always as of today.")}</p>
        {monthNav}
      </div>

      {admin ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {isCurrent && <StatCard label="Income today" value={formatRs(todayIncome.total)} hint={t(todayIncome.receipts === 1 ? "{n} receipt" : "{n} receipts", { n: todayIncome.receipts })} tone="teal" />}
            <StatCard label={isCurrent ? "This month" : monthLabel(safeMonth)} value={formatRs(monthIncome.total)} hint={`${t("Billing")} ${formatRs(monthIncome.billing)} · ${t("Dispensary")} ${formatRs(monthIncome.dispensary)}`} tone={isCurrent ? "blush" : "teal"} />
            <StatCard label="Month before" value={formatRs(prevIncome.total)} hint={monthLabel(shiftMonth(safeMonth, -1))} tone="paper" />
            {!isCurrent && <StatCard label="Receipts" value={monthIncome.receipts} hint={t("Payments and sales")} tone="paper" />}
            <StatCard label="New patients" value={newPatients.count ?? 0} hint={t("Registered in {month}", { month: monthLabel(safeMonth, "short") })} tone="amber" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Daily income" description={`${monthLabel(safeMonth)} · ${t("money received, by day")}`}>
              <IncomeChart bars={dailyBars(rows, safeMonth, to)} caption={`Daily income for ${monthLabel(safeMonth)}`} />
            </Panel>
            <Panel title="Monthly income" description="Last 12 months">
              <IncomeChart bars={monthlyBars(rows, safeMonth, 12)} caption="Monthly income for the last 12 months" />
            </Panel>
          </div>
          <p className="-mt-3 text-xs text-ink-soft">{t("Income counts payments received (not voided) and completed dispensary sales. Savings moved onto an invoice is not counted twice.")}</p>
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard label="New patients" value={newPatients.count ?? 0} hint={t("Registered in {month}", { month: monthLabel(safeMonth, "short") })} tone="amber" />
          <p className="self-center text-sm text-ink-soft">{t("Income figures are shown to the Clinic Admin only.")}</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Deliveries" value={deliveryRows.length} hint={deliveryRows.length ? t("{c} C-section · {o} other", { c: cSections, o: deliveryRows.length - cSections }) : t("In {month}", { month: monthLabel(safeMonth, "short") })} tone="blush" />
        <StatCard label="High-risk pregnancies" value={highRows.length} hint={t("{n} more at medium risk", { n: mediumRisk.count ?? 0 })} tone={highRows.length ? "amber" : "paper"} />
        <StatCard label="Missed check-ups" value={missed.length} hint={t("Last {n} days, not rebooked", { n: MISSED_LOOKBACK_DAYS })} tone={missed.length ? "amber" : "paper"} />
        <StatCard label="Missed vaccinations" value={missedVax.count ?? 0} hint="Past the due date" tone={missedVax.count ? "amber" : "paper"} />
      </div>

      <Panel title={t("High-risk patients ({n})", { n: highRows.length })} description="Active pregnancies marked high risk, nearest due date first." bodyClassName="p-0"
        actions={<Link href="/dashboard/high-risk?view=all" className="text-sm font-medium text-teal hover:underline">{t("All flagged patients")}</Link>}>
        {highRows.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">{t("No active pregnancy is marked high risk.")}</p> : (
          <ul className="divide-y divide-border">
            {highRows.map((p) => (
              <li key={p.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/dashboard/pregnancies/${p.id}`} className="font-medium text-plum hover:underline">{p.person?.full_name}</Link>
                  <p className="truncate text-sm text-ink-soft">
                    {p.person ? patientNo(p.person.patient_no) : ""}{p.c_sections ? ` · ${t("{n} previous C-section", { n: p.c_sections })}` : ""}{p.risk_notes ? ` · ${p.risk_notes}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-sm">
                  {p.edd && <span className="text-plum">{formatGa(gestationalAge(p.edd, today))} · EDD {formatDate(p.edd)}</span>}
                  <StatusChip tone="danger">{t("High risk")}</StatusChip>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title={t("Missed check-ups ({n})", { n: missed.length })} description="Did not come and not booked again. Call to rebook." bodyClassName="p-0">
          {missed.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">{t("Nobody to call. Every missed visit has been rebooked.")}</p> : (
            <ul className="divide-y divide-border">
              {missed.map((a) => {
                const person = one(a.persons);
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                    <div>
                      <Link href={`/dashboard/patients/${a.person_id}`} className="font-medium text-plum hover:underline">{person?.full_name}</Link>
                      <p className="text-xs text-ink-soft">{t(PURPOSE_LABEL[a.purpose] ?? a.purpose)} · {formatDate(a.scheduled_on)} · {contact(person)}</p>
                    </div>
                    <StatusChip tone={a.status === "no_show" ? "danger" : "warning"}>{t("{n} days ago", { n: daysBetween(a.scheduled_on, today) })}</StatusChip>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title={t("Missed vaccinations ({n})", { n: missedVax.count ?? 0 })} description="EPI doses past the due date, oldest first." bodyClassName="p-0">
          {!missedVax.data?.length ? <p className="px-5 py-4 text-sm text-muted-foreground">{t("No vaccination is overdue.")}</p> : (
            <ul className="divide-y divide-border">
              {missedVax.data.map((v) => {
                const person = one(v.persons);
                const late = daysBetween(v.due_on, today);
                return (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                    <div>
                      <Link href={`/dashboard/patients/${v.person_id}`} className="font-medium text-plum hover:underline">{person?.full_name}</Link>
                      <p className="text-xs text-ink-soft">{v.vaccine_name}{v.dose_label ? ` ${v.dose_label}` : ""} · {t("due {date}", { date: formatDate(v.due_on) })} · {contact(person)}</p>
                    </div>
                    <StatusChip tone={late > 30 ? "danger" : "warning"}>{t("{n} days late", { n: late })}</StatusChip>
                  </li>
                );
              })}
            </ul>
          )}
          {(missedVax.count ?? 0) > 100 && <p className={cn("border-t border-border px-5 py-3 text-xs text-ink-soft")}>{t("Showing the 100 oldest.")} <Link href="/dashboard/vaccines" className="underline">{t("Open Vaccines for the full list.")}</Link></p>}
        </Panel>
      </div>
      {deliveryRows.length > 0 && (
        <p className="text-xs text-ink-soft">
          Deliveries in {monthLabel(safeMonth)}: {Object.entries(deliveryRows.reduce<Record<string, number>>((m, d) => ({ ...m, [d.mode]: (m[d.mode] ?? 0) + 1 }), {})).map(([k, n]) => `${DELIVERY_MODE_LABEL[k] ?? k} ${n}`).join(" · ")}
        </p>
      )}
    </div>
  );
}
