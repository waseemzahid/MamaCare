// Child care (Module E): vaccination status and ages.
import { daysBetween } from "@/lib/pregnancy";

export type VaccineState = "given" | "overdue" | "due" | "upcoming";

export function vaccineState(dueOn: string, givenOn: string | null, today: string): VaccineState {
  if (givenOn) return "given";
  const d = daysBetween(today, dueOn);
  if (d < 0) return "overdue";
  if (d <= 7) return "due";
  return "upcoming";
}

export const VACCINE_STATE_LABEL: Record<VaccineState, string> = { given: "Given", overdue: "Overdue", due: "Due this week", upcoming: "Upcoming" };
export const VACCINE_STATE_TONE = { given: "success", overdue: "danger", due: "warning", upcoming: "neutral" } as const;

/** "6 weeks", "9 months", "At birth" from a schedule offset in days. */
export function offsetLabel(days: number): string {
  if (days === 0) return "At birth";
  if (days < 120) return `${Math.round(days / 7)} weeks`;
  return `${Math.round(days / 30.44)} months`;
}

export function ageInMonths(dob: string | null, today: string): number | null {
  if (!dob) return null;
  return Math.floor(daysBetween(dob, today) / 30.44);
}

export const DELIVERY_MODE_OPTIONS = [
  { value: "normal", label: "Normal (vaginal)" },
  { value: "assisted", label: "Assisted (vacuum / forceps)" },
  { value: "c_section", label: "C-section" },
];
export const DELIVERY_MODE_LABEL: Record<string, string> = Object.fromEntries(DELIVERY_MODE_OPTIONS.map((o) => [o.value, o.label]));
