// Dispensary helpers shared by server and client.
import { daysBetween } from "@/lib/pregnancy";

/** Batches expiring within this many days are flagged "near expiry". */
export const NEAR_EXPIRY_DAYS = 90;

export const PRODUCT_FORM_OPTIONS = [
  { value: "tablet", label: "Tablet" },
  { value: "capsule", label: "Capsule" },
  { value: "syrup", label: "Syrup" },
  { value: "injection", label: "Injection" },
  { value: "drops", label: "Drops" },
  { value: "cream", label: "Cream / ointment" },
  { value: "sachet", label: "Sachet" },
  { value: "inhaler", label: "Inhaler" },
  { value: "other", label: "Other" },
];
export const PRODUCT_FORM_LABEL: Record<string, string> = Object.fromEntries(PRODUCT_FORM_OPTIONS.map((o) => [o.value, o.label]));

export type ExpiryState = "expired" | "near" | "ok";

export function expiryState(expiryOn: string, today: string): ExpiryState {
  const days = daysBetween(today, expiryOn);
  if (days <= 0) return "expired";
  if (days <= NEAR_EXPIRY_DAYS) return "near";
  return "ok";
}
export const EXPIRY_LABEL: Record<ExpiryState, string> = { expired: "Expired", near: "Near expiry", ok: "OK" };
export const EXPIRY_TONE = { expired: "danger", near: "warning", ok: "success" } as const;

export function productLabel(p: { name: string; strength?: string | null }): string {
  return p.strength ? `${p.name} ${p.strength}` : p.name;
}

export type Batch = { id: string; product_id: string; batch_no: string; expiry_on: string; qty_left: number; qty_received: number };

/** Stock that can still be sold (unexpired), and the nearest expiry among it. */
export function sellable(batches: Batch[], today: string) {
  const live = batches.filter((b) => b.qty_left > 0 && daysBetween(today, b.expiry_on) > 0);
  return {
    qty: live.reduce((s, b) => s + b.qty_left, 0),
    nextExpiry: live.map((b) => b.expiry_on).sort()[0] ?? null,
    expiredQty: batches.filter((b) => b.qty_left > 0 && daysBetween(today, b.expiry_on) <= 0).reduce((s, b) => s + b.qty_left, 0),
  };
}

/** "30 tablets", "1 bottle". */
export function units(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 || /s$/i.test(unit) ? "" : "s"}`;
}
