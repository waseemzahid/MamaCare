export const CLINIC_TYPE_OPTIONS = [
  { value: "clinic", label: "Clinic" },
  { value: "maternity_home", label: "Maternity home" },
  { value: "hospital", label: "Hospital" },
];
export const PLAN_OPTIONS = [
  { value: "basic", label: "Basic" },
  { value: "pro", label: "Pro" },
  { value: "premium", label: "Premium" },
];
export const SUB_STATUS_OPTIONS = [
  { value: "pilot", label: "Pilot (free)" },
  { value: "trial", label: "Trial" },
  { value: "active", label: "Active (paying)" },
  { value: "past_due", label: "Past due" },
  { value: "cancelled", label: "Cancelled" },
];
export const CLINIC_TYPE_LABEL: Record<string, string> = Object.fromEntries(CLINIC_TYPE_OPTIONS.map((o) => [o.value, o.label]));
export const SUB_STATUS_LABEL: Record<string, string> = { pilot: "Pilot", trial: "Trial", active: "Paying", past_due: "Past due", cancelled: "Cancelled" };

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  // Plain dates (YYYY-MM-DD) are calendar days: format them in UTC so they never shift a day.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat("en-PK", {
    day: "numeric", month: "short", year: "numeric", timeZone: dateOnly ? "UTC" : "Asia/Karachi",
  }).format(new Date(value));
}

export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" }).format(new Date(value));
}

/** yyyy-mm-dd for <input type="date"> in Pakistan time. */
export function dateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(value));
}
