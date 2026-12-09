import { Suspense } from "react";
import { ChartsSkeleton, PageHeaderSkeleton } from "@/components/app/skeletons";
import Link from "next/link";
import { ArrowRight, Baby, BellRing, CalendarDays, PackageX, Pill, Plus, Receipt, ShieldAlert, Syringe, UserPlus, Users, Wallet, WalletCards } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { requireStaff } from "@/lib/auth/dal";
import { BILLING_ROLES, clinicHasPro, DISPENSARY_ROLES, isAdmin, isClinical, PATIENT_ROLES } from "@/lib/auth/guards";
import { asInstalments, formatRs, instalmentRows } from "@/lib/billing";
import { loadStockAlerts } from "@/lib/stock-alerts";
import { formatDate } from "@/lib/labels";
import { RISK_TONE, addDays, formatGa, pkToday } from "@/lib/pregnancy";
import { loadRiskRows } from "@/lib/risk-data";
import { NAV_BY_ROLE, ROLE_LABELS } from "@/lib/auth/roles";
import { bucketDays, changePct, normalizeDays, periodRange, sumDays, VERSUS_LABEL } from "@/lib/analytics";
import { TrendChart } from "@/components/charts/trend-chart";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { getLang, getT } from "@/lib/i18n/server";

export const metadata = { title: "Today" };

const TEAL_ICON = "bg-teal-soft text-teal";
const BLUE_ICON = "bg-terracotta-soft text-terracotta";

export default function TodayPage() {
  return (
    <Suspense fallback={<div className="flex flex-col gap-8"><PageHeaderSkeleton /><ChartsSkeleton /></div>}>
      <Today />
    </Suspense>
  );
}

async function Today() {
  const ctx = await requireStaff();
  const supabase = await createClient();
  const canSeePatients = PATIENT_ROLES.includes(ctx.staff.role);
  const clinical = isClinical(ctx);
  const admin = isAdmin(ctx);
  const isBilling = BILLING_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || admin);
  const isDispensary = DISPENSARY_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || admin);
  const todayIso = pkToday();
  const range = periodRange("month", todayIso);
  const none = Promise.resolve({ count: null });
  const countOf = (table: string) => supabase.from(table).select("id", { count: "exact", head: true });
  // Everything the screen needs, asked together (RLS: own clinic, own role).
  const [
    { count: teamCount }, { count: patientCount }, { count: waitingCount }, { count: bookedToday }, { count: remindersPending }, { count: vaccinesWeek },
    risk, { data: todayAppts }, { data: daily }, { data: sub }, pro, lang, t,
  ] = await Promise.all([
    countOf("staff"),
    canSeePatients ? countOf("persons") : none,
    canSeePatients ? countOf("appointments").eq("scheduled_on", todayIso).eq("status", "checked_in") : none,
    canSeePatients ? countOf("appointments").eq("scheduled_on", todayIso).not("status", "in", "(cancelled,no_show)") : none,
    canSeePatients ? countOf("reminders").eq("status", "pending").gte("event_on", todayIso) : none,
    canSeePatients ? countOf("vaccinations").is("given_on", null).lte("due_on", addDays(todayIso, 7)) : none,
    clinical ? loadRiskRows(supabase) : Promise.resolve(null),
    clinical
      ? supabase.from("appointments").select("person_id").eq("scheduled_on", todayIso).in("status", ["scheduled", "checked_in", "in_consultation"]).limit(500)
      : Promise.resolve({ data: null }),
    canSeePatients ? supabase.rpc("report_daily", { p_from: range.prevFrom, p_to: range.to }) : Promise.resolve({ data: null }),
    ctx.staff.role === "clinic_admin"
      ? supabase.from("subscriptions").select("plan, status, pilot_ends_at").maybeSingle()
      : Promise.resolve({ data: null }),
    isBilling || isDispensary ? clinicHasPro() : false,
    getLang(),
    getT(),
  ]);
  const riskRows = risk?.rows ?? [];
  const coming = new Set((todayAppts ?? []).map((a) => a.person_id));
  const highToday = riskRows.filter((r) => r.isHigh && coming.has(r.person_id)).length;
  const highAll = riskRows.filter((r) => r.isHigh).length;
  const thalAlerts = riskRows.filter((r) => r.flags.some((f) => f.key === "thal_both")).length;
  const dueSoon = riskRows
    .filter((p) => p.ga && p.ga.daysToEdd <= 30)
    .sort((a, b) => (a.edd ?? "").localeCompare(b.edd ?? ""))
    .slice(0, 6);
  const [billing, stock, salesToday] = await Promise.all([
    pro && isBilling
      ? Promise.all([
          supabase.from("payments").select("amount").eq("paid_on", todayIso).eq("voided", false).neq("method", "savings"),
          supabase.from("invoices").select("total, paid, instalments").eq("status", "open").limit(1000),
        ]).then(([pays, inv]) => ({
          collected: (pays.data ?? []).reduce((s, p) => s + p.amount, 0),
          due: (inv.data ?? []).reduce((n, i) => n + instalmentRows(asInstalments(i.instalments), i.paid, todayIso)
            .filter((r) => r.state === "overdue" || (r.state !== "paid" && r.due_on <= addDays(todayIso, 7))).length, 0),
          balance: (inv.data ?? []).reduce((s, i) => s + i.total - i.paid, 0),
        }))
      : null,
    pro && isDispensary ? loadStockAlerts() : null,
    pro && isDispensary
      ? supabase.from("sales").select("total").eq("status", "completed").gte("sold_at", new Date(`${todayIso}T00:00:00+05:00`).toISOString())
          .then((r) => (r.data ?? []).reduce((s, x) => s + Number(x.total), 0))
      : null,
  ]);
  const days = normalizeDays(daily);
  const now = sumDays(days, range.from, range.to);
  const before = sumDays(days, range.prevFrom, range.prevTo);
  const buckets = bucketDays(days, "month", range.from, range.to);
  const showMoney = admin && pro;
  const kpi = (k: "income" | "spent" | "patients" | "appointments", goodWhen: "up" | "down" = "up") => ({
    change: { pct: changePct(now[k], before[k]), goodWhen, versus: VERSUS_LABEL.month }, spark: buckets.map((b) => b[k]),
  });
  const menu = NAV_BY_ROLE[ctx.staff.role].map((n) => n.href);
  const tasks = [
    ...(clinical ? [{
      href: "/dashboard/high-risk", icon: ShieldAlert, tone: highToday || thalAlerts ? "bg-danger-soft text-danger" : BLUE_ICON, label: "High-risk patients",
      value: t("{a} coming today · {b} in total", { a: highToday, b: highAll }) + (thalAlerts ? ` · ${t("{n} thalassemia carrier couples", { n: thalAlerts })}` : ""),
    }] : []),
    { href: "/dashboard/appointments", icon: CalendarDays, tone: BLUE_ICON, label: "Queue today", value: t("{a} booked · {b} waiting", { a: bookedToday ?? 0, b: waitingCount ?? 0 }) },
    { href: "/dashboard/reminders", icon: BellRing, tone: BLUE_ICON, label: "Reminders to send", value: t("{n} pending", { n: remindersPending ?? 0 }) },
    { href: "/dashboard/vaccines", icon: Syringe, tone: BLUE_ICON, label: "Vaccines", value: t("{n} due or overdue this week", { n: vaccinesWeek ?? 0 }) },
    ...(billing ? [
      { href: "/dashboard/billing?tab=payments", icon: Wallet, tone: TEAL_ICON, label: "Collected today", value: formatRs(billing.collected) },
      { href: "/dashboard/billing", icon: Receipt, tone: TEAL_ICON, label: "Instalments to collect", value: t("{n} due · {rs} owed", { n: billing.due, rs: formatRs(billing.balance) }) },
    ] : []),
    ...(stock ? [
      { href: "/dashboard/dispensary", icon: Pill, tone: TEAL_ICON, label: "Dispensary sales today", value: formatRs(salesToday ?? 0) },
      { href: "/dashboard/dispensary", icon: PackageX, tone: TEAL_ICON, label: "Stock alerts", value: t("{a} low · {b} near expiry · {c} expired", { a: stock.low.length, b: stock.near.length, c: stock.expired.length }) },
    ] : []),
  ].filter((q) => menu.includes(q.href.split("?")[0]));

  const today = new Intl.DateTimeFormat(lang === "ur" ? "ur-PK" : "en-PK", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const firstName = ctx.staff.name.replace(/^Dr\.?\s+/i, "Dr. ").split(" ").slice(0, 2).join(" ");

  return (
    <>
      <PageHeader
        eyebrow={today}
        title={t("Good day, {name}", { name: firstName })}
        description={t("{role} at {clinic}, {city}.", { role: t(ROLE_LABELS[ctx.staff.role]), clinic: ctx.clinic.name, city: ctx.clinic.city })}
        actions={canSeePatients && menu.includes("/dashboard/appointments") ? (
          <>
            <Link href="/dashboard/appointments" className={buttonVariants({ variant: "outline", className: "h-11 rounded-full bg-white px-5" })}><CalendarDays className="size-4" /> {t("Book a visit")}</Link>
            <Link href="/dashboard/patients/new" className={buttonVariants({ className: "h-11 rounded-full px-5" })}><Plus className="size-4" /> {t("Register patient")}</Link>
          </>
        ) : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {showMoney && (
          <>
            <StatCard label="Income, 30 days" value={formatRs(Math.round(now.income))} icon={<Wallet className="size-4" />} {...kpi("income")} />
            <StatCard label="Spending, 30 days" value={formatRs(Math.round(now.spent))} tone="amber" icon={<WalletCards className="size-4" />} {...kpi("spent", "down")} />
          </>
        )}
        {canSeePatients && (
          <>
            <StatCard label="New patients, 30 days" value={now.patients} tone="teal" icon={<UserPlus className="size-4" />} {...kpi("patients")} />
            <StatCard label="Appointments, 30 days" value={now.appointments} icon={<CalendarDays className="size-4" />} {...kpi("appointments")} />
          </>
        )}
        {!showMoney && (
          <>
            {canSeePatients && (clinical
              ? <StatCard label="Active pregnancies" value={riskRows.length} hint={t("{n} due in the next 30 days", { n: riskRows.filter((p) => p.ga && p.ga.daysToEdd <= 30).length })} tone="teal" icon={<Baby className="size-4" />} />
              : <StatCard label="Patients registered" value={patientCount ?? "–"} hint="In your clinic register" tone="paper" icon={<Users className="size-4" />} />)}
            <StatCard label="Team members" value={teamCount ?? "–"} hint="Active in your clinic" tone="paper" icon={<Users className="size-4" />} />
          </>
        )}
      </div>

      <div className={canSeePatients ? "grid items-start gap-6 xl:grid-cols-[1.9fr_1fr]" : "grid gap-6"}>
        {canSeePatients && (
          <Panel
            title={showMoney ? "Income and spending" : "Patient activity"}
            description="Last 30 days"
            actions={menu.includes("/dashboard/analytics")
              ? <Link href="/dashboard/analytics" className="inline-flex items-center gap-1 text-sm font-medium text-teal hover:underline">{t("Open analytics")} <ArrowRight className="size-4" /></Link> : undefined}
          >
            <TrendChart money={showMoney} className="h-72" caption={t(showMoney ? "Income and spending" : "Patient activity")}
              data={buckets.map((b) => ({ label: b.label, income: b.income, spent: b.spent, appointments: b.appointments, patients: b.patients }))}
              series={showMoney
                ? [{ key: "income", label: "Income", color: "#1546b0" }, { key: "spent", label: "Spending", color: "#d97a1f" }]
                : [{ key: "appointments", label: "Appointments", color: "#1546b0" }, { key: "patients", label: "New patients", color: "#0aa58f" }]} />
          </Panel>
        )}
        <Panel title="To do today" bodyClassName="p-2">
          {tasks.length === 0 ? <p className="px-3 py-4 text-sm text-ink-soft">{t("Nothing waiting for you.")}</p> : (
            <ul className="flex flex-col">
              {tasks.map((q) => (
                <li key={q.label}>
                  <Link href={q.href} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-blush/70">
                    <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${q.tone}`}><q.icon className="size-4" /></span>
                    <span className="min-w-0"><span className="block text-sm font-semibold text-plum">{t(q.label)}</span><span className="block text-xs text-ink-soft">{q.value}</span></span>
                    <ArrowRight className="ms-auto size-4 shrink-0 text-ink-soft transition-colors group-hover:text-plum" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {clinical && (
        <Panel
          title="Due in the next 30 days"
          description="Plan delivery, packages and blood donors early."
          actions={<Link href="/dashboard/pregnancies?view=due" className="inline-flex items-center gap-1 text-sm font-medium text-teal hover:underline">{t("All")} <ArrowRight className="size-4" /></Link>}
          bodyClassName={dueSoon.length ? "p-0" : undefined}
        >
          {dueSoon.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Nobody is due in the next 30 days.")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {dueSoon.map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/pregnancies/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-blush/50">
                    <span className="font-medium text-plum">{p.full_name}</span>
                    <span className="flex items-center gap-3 text-sm">
                      <span className="text-ink-soft">{p.ga ? formatGa(p.ga) : ""}</span>
                      <span className="font-medium text-plum">{formatDate(p.edd!)}</span>
                      <StatusChip tone={p.donors_ready >= p.donorsNeed ? "success" : "warning"}>{t("Donors {a}/{b}", { a: p.donors_ready, b: p.donorsNeed })}</StatusChip>
                      <StatusChip tone={RISK_TONE[p.risk_level as keyof typeof RISK_TONE]}>{p.risk_level}</StatusChip>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {sub && (
        <p className="text-sm text-ink-soft">
          {t("Your plan")}: <span className="font-semibold text-plum capitalize">{sub.plan}</span>
          {sub.status === "pilot" && sub.pilot_ends_at ? ` · ${t("Free pilot until {date}", { date: formatDate(sub.pilot_ends_at) })}` : ""}
          {" · "}{t("{n} patients registered", { n: patientCount ?? 0 })} · {t("{n} team members", { n: teamCount ?? 0 })}
        </p>
      )}
    </>
  );
}
