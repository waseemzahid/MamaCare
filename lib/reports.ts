// Reports dashboard helpers (Module L). Dates are YYYY-MM-DD in Pakistan time.
import { addDays } from "@/lib/pregnancy";

export type IncomeDay = { day: string; billing: number; billing_count: number; dispensary: number; dispensary_count: number };

/** "2026-12" for a YYYY-MM-DD date. */
export function monthOf(d: string): string {
  return d.slice(0, 7);
}

/** A valid YYYY-MM month from a query value, else the fallback. */
export function parseMonth(value: string | string[] | undefined, fallback: string): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : fallback;
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  return addDays(monthStart(shiftMonth(month, 1)), -1);
}

export function monthLabel(month: string, style: "long" | "short" = "long"): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: style, year: style === "long" ? "numeric" : "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function normalizeIncome(rows: unknown): IncomeDay[] {
  return ((rows as IncomeDay[] | null) ?? []).map((r) => ({
    day: String(r.day),
    billing: Number(r.billing),
    billing_count: Number(r.billing_count),
    dispensary: Number(r.dispensary),
    dispensary_count: Number(r.dispensary_count),
  }));
}

export type IncomeBar = { key: string; label: string; billing: number; dispensary: number };

/** One bar per day of the month (empty days included). */
export function dailyBars(rows: IncomeDay[], month: string, lastDay: string): IncomeBar[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: IncomeBar[] = [];
  for (let d = monthStart(month); d <= lastDay && d <= monthEnd(month); d = addDays(d, 1)) {
    const r = byDay.get(d);
    out.push({ key: d, label: String(Number(d.slice(8))), billing: r?.billing ?? 0, dispensary: r?.dispensary ?? 0 });
  }
  return out;
}

/** One bar per month for the `count` months ending at `lastMonth`. */
export function monthlyBars(rows: IncomeDay[], lastMonth: string, count: number): IncomeBar[] {
  const sums = new Map<string, { billing: number; dispensary: number }>();
  for (const r of rows) {
    const s = sums.get(monthOf(r.day)) ?? { billing: 0, dispensary: 0 };
    s.billing += r.billing;
    s.dispensary += r.dispensary;
    sums.set(monthOf(r.day), s);
  }
  return Array.from({ length: count }, (_, i) => {
    const m = shiftMonth(lastMonth, i - count + 1);
    const s = sums.get(m);
    const name = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
    return { key: m, label: m.endsWith("-01") ? `${name} ${m.slice(2, 4)}` : name, billing: s?.billing ?? 0, dispensary: s?.dispensary ?? 0 };
  });
}

export function sumIncome(rows: IncomeDay[], from: string, to: string) {
  const inRange = rows.filter((r) => r.day >= from && r.day <= to);
  const billing = inRange.reduce((s, r) => s + r.billing, 0);
  const dispensary = inRange.reduce((s, r) => s + r.dispensary, 0);
  return { billing, dispensary, total: billing + dispensary, receipts: inRange.reduce((s, r) => s + r.billing_count + r.dispensary_count, 0) };
}

/** Missed check-ups older than this are no longer listed (they are history, not follow-up). */
export const MISSED_LOOKBACK_DAYS = 90;
