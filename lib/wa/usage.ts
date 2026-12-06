/** WhatsApp usage counts per clinic (from public.platform_message_usage; never content). */
export type Usage = { clinic_id: string; inbound: number; outbound: number; billable: number };

/** Current month in Pakistan time, "YYYY-MM". */
export function pkMonth(now = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 7);
}

/** [start, end) of a "YYYY-MM" month in Pakistan time, as ISO timestamps. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1) - 5 * 3600_000);
  const to = new Date(Date.UTC(y, m, 1) - 5 * 3600_000);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Extra messages above the bundle and what they cost. */
export function overage(billable: number, bundle: number, pricePkr: number) {
  const extra = Math.max(0, billable - bundle);
  return { extra, charge: Math.round(extra * pricePkr * 100) / 100 };
}
