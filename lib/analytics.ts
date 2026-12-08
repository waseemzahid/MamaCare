// Analytics periods and sums. Dates are YYYY-MM-DD in Pakistan time.
import { addDays } from "@/lib/pregnancy";
import { monthEnd, monthOf, monthStart, shiftMonth } from "@/lib/reports";

export const METRICS = ["billing", "dispensary", "expenses", "stock", "patients", "appointments", "missed", "deliveries", "messages"] as const;
export type Metric = (typeof METRICS)[number];
export type Day = { day: string } & Record<Metric, number>;
export type Totals = Record<Metric, number> & { income: number; spent: number; profit: number };
export type Bucket = Totals & { key: string; label: string };

export const PERIODS = ["week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = { week: "Last 7 days", month: "Last 30 days", year: "Last 12 months" };
export const VERSUS_LABEL: Record<Period, string> = { week: "vs the 7 days before", month: "vs the 30 days before", year: "vs the year before" };

export function parsePeriod(v: string | string[] | undefined): Period {
  return PERIODS.find((p) => p === v) ?? "month";
}

/** The period ending today, and an equally long one just before it. */
export function periodRange(period: Period, today: string) {
  if (period === "year") {
    const lastYear = shiftMonth(monthOf(today), -12);
    const sameDay = `${lastYear}-${today.slice(8)}`;
    return {
      from: monthStart(shiftMonth(monthOf(today), -11)), to: today,
      prevFrom: monthStart(shiftMonth(lastYear, -11)), prevTo: sameDay > monthEnd(lastYear) ? monthEnd(lastYear) : sameDay,
    };
  }
  const n = period === "week" ? 7 : 30;
  return { from: addDays(today, 1 - n), to: today, prevFrom: addDays(today, 1 - 2 * n), prevTo: addDays(today, -n) };
}

export function normalizeDays(rows: unknown): Day[] {
  return (Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []).map((r) => ({
    day: String(r.day),
    ...(Object.fromEntries(METRICS.map((m) => [m, Number(r[m] ?? 0)])) as Record<Metric, number>),
  }));
}

export function sumDays(days: Day[], from: string, to: string): Totals {
  const t = Object.fromEntries(METRICS.map((m) => [m, 0])) as Record<Metric, number>;
  for (const d of days) if (d.day >= from && d.day <= to) for (const m of METRICS) t[m] += d[m];
  const income = t.billing + t.dispensary;
  const spent = t.expenses + t.stock;
  return { ...t, income, spent, profit: income - spent };
}

/** One bucket per day (week, month) or per calendar month (year), empty ones included. */
export function bucketDays(days: Day[], period: Period, from: string, to: string): Bucket[] {
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const out: Bucket[] = [];
  if (period === "year") {
    for (let m = monthOf(from); m <= monthOf(to); m = shiftMonth(m, 1)) {
      out.push({ key: m, label: fmt(monthStart(m), { month: "short", year: "2-digit" }), ...sumDays(days, monthStart(m), monthEnd(m) < to ? monthEnd(m) : to) });
    }
    return out;
  }
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push({ key: d, label: fmt(d, period === "week" ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" }), ...sumDays(days, d, d) });
  }
  return out;
}

/** Percentage change, or null when there is nothing sensible to compare with. */
export function changePct(now: number, before: number): number | null {
  if (before === 0) return now === 0 ? 0 : null;
  return ((now - before) / Math.abs(before)) * 100;
}

export const EXPENSE_LABEL: Record<string, string> = {
  salaries: "Salaries", rent: "Rent", utilities: "Electricity, gas, water", supplies: "Clinic supplies", equipment: "Equipment",
  marketing: "Marketing", transport: "Transport", other: "Other",
};
export const EXPENSE_OPTIONS = Object.entries(EXPENSE_LABEL).map(([value, label]) => ({ value, label }));
