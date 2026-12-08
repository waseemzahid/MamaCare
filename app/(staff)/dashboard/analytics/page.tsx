import { Suspense } from "react";
import Link from "next/link";
import { Baby, CalendarCheck, HandCoins, MessageCircle, PiggyBank, UserPlus, WalletCards } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { ChartsSkeleton } from "@/components/app/skeletons";
import { StatCard } from "@/components/app/stat-card";
import { UpgradeNotice } from "@/components/app/upgrade-notice";
import { CategoryBars } from "@/components/charts/category-bars";
import { TrendChart } from "@/components/charts/trend-chart";
import {
  bucketDays, changePct, EXPENSE_LABEL, normalizeDays, parsePeriod, periodRange, PERIOD_LABEL, PERIODS, sumDays, VERSUS_LABEL, type Bucket, type Metric,
} from "@/lib/analytics";
import { PURPOSE_LABEL } from "@/lib/appointments";
import { clinicHasPro, isAdmin, requireReports } from "@/lib/auth/guards";
import { isStaffRole, ROLE_LABELS } from "@/lib/auth/roles";
import { formatRs, PAYMENT_METHOD_LABEL } from "@/lib/billing";
import { DELIVERY_MODE_LABEL } from "@/lib/child";
import { getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/labels";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Analytics" };

type Search = Promise<{ period?: string | string[] }>;
type Part = { kind: string; label: string; amount: number | null; n: number };
type Member = { staff_id: string; name: string; role: string; actions: number; days: number };
type Key = Metric | "income" | "spent" | "profit";

export default function AnalyticsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader eyebrow="Insights" title="Analytics" description="How the clinic is doing, always compared with the period before." />
      <Suspense fallback={<ChartsSkeleton />}>
        <Analytics searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Analytics({ searchParams }: { searchParams: Search }) {
  const ctx = await requireReports();
  if (!(await clinicHasPro())) return <UpgradeNotice feature="Analytics" />;
  const admin = isAdmin(ctx);
  const period = parsePeriod((await searchParams).period);
  const { from, to, prevFrom, prevTo } = periodRange(period, pkToday());
  const supabase = await createClient(); // RLS: own clinic, and only the figures this role may read
  const [daily, breakdown, team, t] = await Promise.all([
    supabase.rpc("report_daily", { p_from: prevFrom, p_to: to }),
    supabase.rpc("report_breakdown", { p_from: from, p_to: to }),
    admin ? supabase.rpc("report_team", { p_from: from, p_to: to }) : Promise.resolve({ data: null, error: null }),
    getT(),
  ]);
  if (daily.error || breakdown.error || team.error) throw new Error("Could not load the analytics.");

  const days = normalizeDays(daily.data);
  const now = sumDays(days, from, to);
  const before = sumDays(days, prevFrom, prevTo);
  const buckets = bucketDays(days, period, from, to);
  const prevBuckets = bucketDays(days, period, prevFrom, prevTo);
  const parts = (breakdown.data ?? []) as Part[];
  const versus = VERSUS_LABEL[period];
  const unit = period === "year" ? "by month" : "by day";
  const main: Key = admin ? "income" : "appointments";

  const kpi = (k: Key, goodWhen: "up" | "down" = "up") => ({
    change: { pct: changePct(now[k], before[k]), goodWhen, versus },
    spark: k === "profit" ? undefined : buckets.map((b) => b[k]),
  });
  const rows = (keys: Key[]) => buckets.map((b: Bucket) => ({ label: b.label, ...Object.fromEntries(keys.map((k) => [k, b[k]])) }));
  const compare = (k: Key) => buckets.map((b, i) => ({
    label: b.label, full: prevBuckets[i] ? `${b.label} / ${prevBuckets[i].label}` : b.label, now: b[k], before: prevBuckets[i]?.[k] ?? 0,
  }));
  const cats = (kind: string, names: Record<string, string>, money: boolean) =>
    parts.filter((p) => p.kind === kind).map((p) => {
      const value = money ? Number(p.amount) : Number(p.n);
      return { label: names[p.label] ?? p.label, value, display: money ? formatRs(Math.round(value)) : String(value) };
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t("Period")} className="flex rounded-full bg-paper p-1 ring-1 ring-border">
          {PERIODS.map((p) => (
            <Link key={p} href={`/dashboard/analytics?period=${p}`} aria-current={p === period ? "page" : undefined}
              className={cn("rounded-full px-4 py-1.5 text-sm font-semibold transition-colors", p === period ? "bg-primary text-white" : "text-ink-soft hover:text-plum")}>
              {t({ week: "Week", month: "Month", year: "Year" }[p])}
            </Link>
          ))}
        </nav>
        <p className="text-sm text-ink-soft">{t(PERIOD_LABEL[period])} · {formatDate(from)} – {formatDate(to)}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {admin && (
          <>
            <StatCard label="Income" value={formatRs(Math.round(now.income))} icon={<HandCoins className="size-4" />} {...kpi("income")} />
            <StatCard label="Spending" value={formatRs(Math.round(now.spent))} icon={<WalletCards className="size-4" />} tone="amber" {...kpi("spent", "down")} />
            <StatCard label="Left over" value={formatRs(Math.round(now.profit))} icon={<PiggyBank className="size-4" />} tone="teal" {...kpi("profit")} />
          </>
        )}
        <StatCard label="New patients" value={now.patients} icon={<UserPlus className="size-4" />} {...kpi("patients")} />
        <StatCard label="Appointments" value={now.appointments} icon={<CalendarCheck className="size-4" />} {...kpi("appointments")} />
        <StatCard label="Deliveries" value={now.deliveries} icon={<Baby className="size-4" />} tone="teal" {...kpi("deliveries")} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        {admin && (
          <Panel title="Income and spending" description={`${t(PERIOD_LABEL[period])}, ${t(unit)}`}>
            <TrendChart money caption={t("Income and spending")} data={rows(["income", "spent"])} className="h-72"
              series={[{ key: "income", label: "Income", color: "#1546b0" }, { key: "spent", label: "Spending", color: "#d97a1f" }]} />
          </Panel>
        )}
        <Panel title={admin ? "Income compared" : "Appointments compared"} description="This period and the one before it">
          <TrendChart money={admin} caption={t("This period and the one before it")} data={compare(main)} className="h-72"
            series={[{ key: "now", label: "This period", color: "#1546b0", type: "area" }, { key: "before", label: "Period before", color: "#8595b3", type: "line", dashed: true }]} />
        </Panel>
        <Panel title="Patient activity" description="Appointments, no-shows and new patients">
          <TrendChart caption={t("Patient activity")} data={rows(["appointments", "missed", "patients"])} className="h-72"
            series={[
              { key: "appointments", label: "Appointments", color: "#1546b0", type: "line" },
              { key: "patients", label: "New patients", color: "#0aa58f", type: "line" },
              { key: "missed", label: "No-shows", color: "#d97a1f", type: "line" },
            ]} />
        </Panel>
        <Panel title="WhatsApp messages from patients" description={t("{n} received", { n: now.messages })} actions={<MessageCircle className="size-5 text-teal" aria-hidden />}>
          <TrendChart caption={t("WhatsApp messages from patients")} data={rows(["messages"])} className="h-72" series={[{ key: "messages", label: "Messages", color: "#0aa58f", type: "area" }]} />
        </Panel>
      </div>

      <div className="-mb-6 gap-6 *:mb-6 *:break-inside-avoid md:columns-2 xl:columns-3">
        {admin && (
          <>
            <Panel title="How patients pay"><CategoryBars rows={cats("method", PAYMENT_METHOD_LABEL, true)} empty="No payments in this period." /></Panel>
            <Panel title="Where the money goes"><CategoryBars rows={cats("expense", { ...EXPENSE_LABEL, stock: "Medicine purchases" }, true)} empty="No spending recorded in this period." /></Panel>
            <Panel title="Best-selling medicines"><CategoryBars rows={cats("medicine", {}, true)} empty="No medicine sales in this period." /></Panel>
          </>
        )}
        <Panel title="Reasons for visits"><CategoryBars rows={cats("purpose", PURPOSE_LABEL, false)} empty="No appointments in this period." /></Panel>
        <Panel title="Deliveries by type"><CategoryBars rows={cats("delivery", DELIVERY_MODE_LABEL, false)} empty="No deliveries in this period." /></Panel>
        {admin && (
          <Panel title="Team activity" description="Records added or changed">
            <CategoryBars empty="No activity in this period." rows={((team.data ?? []) as Member[]).slice(0, 8).map((m) => ({
              id: m.staff_id, label: m.name, value: Number(m.actions), display: Number(m.actions).toLocaleString("en-PK"),
              detail: `${isStaffRole(m.role) ? t(ROLE_LABELS[m.role]) : m.role} · ${t("{n} active days", { n: m.days })}`,
            }))} />
          </Panel>
        )}
      </div>
      {admin && (
        <p className="text-xs text-ink-soft">
          {t("Income is money received. Spending is what you enter under Expenses plus medicine stock bought with a cost price.")}{" "}
          <Link href="/dashboard/expenses" className="font-medium text-teal underline">{t("Add an expense")}</Link>
        </p>
      )}
    </div>
  );
}
