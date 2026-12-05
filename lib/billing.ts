// Billing helpers shared by server and client (no secrets, no database access).
import { addDays, daysBetween } from "@/lib/pregnancy";

/** Rs 12,500 (or Rs 12.50 for paisa amounts in the dispensary). */
export function formatRs(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  const whole = Number.isInteger(n);
  return `Rs ${n.toLocaleString("en-PK", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Cash", jazzcash: "JazzCash", easypaisa: "Easypaisa", bank: "Bank transfer", card: "Card", savings: "From savings plan",
};
/** Methods staff can pick (moving savings to an invoice has its own button). */
export const PAYMENT_METHOD_OPTIONS = ["cash", "jazzcash", "easypaisa", "bank", "card"].map((v) => ({ value: v, label: PAYMENT_METHOD_LABEL[v] }));

export const INVOICE_STATUS_LABEL: Record<string, string> = { open: "Balance due", paid: "Paid", cancelled: "Cancelled" };
export const INVOICE_STATUS_TONE = { open: "warning", paid: "success", cancelled: "neutral" } as const;

export const PACKAGE_KIND_OPTIONS = [
  { value: "service", label: "Service (e.g. consultation, ultrasound)" },
  { value: "package", label: "Package (e.g. delivery package)" },
];
export const PACKAGE_KIND_LABEL: Record<string, string> = { service: "Service", package: "Package" };

export const REFERRAL_KIND_OPTIONS = [
  { value: "lab", label: "Laboratory" },
  { value: "ultrasound", label: "Ultrasound" },
  { value: "other", label: "Other" },
];
export const REFERRAL_KIND_LABEL: Record<string, string> = Object.fromEntries(REFERRAL_KIND_OPTIONS.map((o) => [o.value, o.label]));

export type InvoiceItem = { name: string; qty: number; unit_price: number; package_id?: string | null };
export type Instalment = { due_on: string; amount: number };

export function asItems(value: unknown): InvoiceItem[] {
  return Array.isArray(value) ? (value as InvoiceItem[]).filter((i) => i && typeof i.name === "string") : [];
}
export function asInstalments(value: unknown): Instalment[] {
  return Array.isArray(value) ? (value as Instalment[]).filter((i) => i && typeof i.due_on === "string") : [];
}

/** YYYY-MM-DD plus n calendar months (end of month is clamped, e.g. 31 Jan + 1 = 28/29 Feb). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * Builds an instalment plan for `total`: an optional advance due today, then
 * `count` monthly instalments starting `firstDue` (the last one takes the remainder).
 */
export function buildInstalments(total: number, advance: number, count: number, today: string, firstDue: string): Instalment[] {
  const plan: Instalment[] = [];
  if (advance > 0) plan.push({ due_on: today, amount: advance });
  const rest = total - advance;
  if (count < 1 || rest <= 0) return plan;
  const each = Math.floor(rest / count);
  for (let i = 0; i < count; i++) {
    const amount = i === count - 1 ? rest - each * (count - 1) : each;
    if (amount > 0) plan.push({ due_on: addMonths(firstDue, i), amount });
  }
  return plan;
}

export type InstalmentRow = Instalment & { covered: number; state: "paid" | "part" | "overdue" | "due" | "upcoming" };

/** Applies the amount paid so far to the schedule in order. */
export function instalmentRows(plan: Instalment[], paid: number, today: string): InstalmentRow[] {
  let left = paid;
  return plan.map((p) => {
    const covered = Math.max(0, Math.min(p.amount, left));
    left -= covered;
    const state: InstalmentRow["state"] =
      covered >= p.amount ? "paid"
      : daysBetween(p.due_on, today) > 0 ? "overdue"
      : daysBetween(today, p.due_on) <= 7 ? (covered > 0 ? "part" : "due")
      : covered > 0 ? "part" : "upcoming";
    return { ...p, covered, state };
  });
}
export const INSTALMENT_STATE_LABEL = { paid: "Paid", part: "Part paid", overdue: "Overdue", due: "Due soon", upcoming: "Upcoming" } as const;
export const INSTALMENT_STATE_TONE = { paid: "success", part: "warning", overdue: "danger", due: "warning", upcoming: "neutral" } as const;

/** Months since the plan started, and how much should have been saved by today. */
export function savingsExpected(startOn: string, monthly: number, target: number, today: string): number {
  if (daysBetween(startOn, today) < 0) return 0;
  let months = 0;
  while (addMonths(startOn, months + 1) <= today) months++;
  return Math.min(target, monthly * (months + 1));
}

export function nextSavingsDate(startOn: string, today: string): string {
  let k = 0;
  while (addMonths(startOn, k) < today) k++;
  return addMonths(startOn, k);
}

export { addDays };
