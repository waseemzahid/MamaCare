// Pregnancy dating (Module C). Dates are plain YYYY-MM-DD strings in Pakistan time.

const DAY = 86_400_000;

/** Today's date in Pakistan as YYYY-MM-DD. */
export function pkToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
}

function utc(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

export function addDays(d: string, n: number): string {
  return new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY);
}

/** Naegele's rule, same as the database: LMP + 280 days. */
export function eddFromLmp(lmp: string): string {
  return addDays(lmp, 280);
}

/** The EDD the clinic works with: the doctor's ultrasound EDD when entered, otherwise the LMP EDD. */
export function workingEdd(p: { ultrasound_edd: string | null; edd_by_lmp: string | null }): { edd: string | null; source: "ultrasound" | "lmp" | null } {
  if (p.ultrasound_edd) return { edd: p.ultrasound_edd, source: "ultrasound" };
  if (p.edd_by_lmp) return { edd: p.edd_by_lmp, source: "lmp" };
  return { edd: null, source: null };
}

export type GestationalAge = { weeks: number; days: number; totalDays: number; trimester: 1 | 2 | 3; daysToEdd: number };

export function gestationalAge(edd: string, today = pkToday()): GestationalAge {
  const daysToEdd = daysBetween(today, edd);
  const totalDays = Math.max(0, 280 - daysToEdd);
  const weeks = Math.floor(totalDays / 7);
  return { weeks, days: totalDays % 7, totalDays, trimester: weeks < 14 ? 1 : weeks < 28 ? 2 : 3, daysToEdd };
}

export function formatGa(ga: GestationalAge): string {
  return `${ga.weeks}w ${ga.days}d`;
}

export const RISK_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

export const STATUS_LABEL: Record<string, string> = {
  active: "Active", delivered: "Delivered", miscarriage: "Miscarriage", terminated: "Terminated", transferred: "Transferred",
};
export const CLOSE_OPTIONS = [
  { value: "delivered", label: "Delivered (full delivery record comes in week 7)" },
  { value: "miscarriage", label: "Miscarriage" },
  { value: "terminated", label: "Terminated" },
  { value: "transferred", label: "Transferred to another facility" },
];

export const RISK_TONE = { low: "success", medium: "warning", high: "danger" } as const;
