// Appointments and the daily queue (Module F).

export const PURPOSE_OPTIONS = [
  { value: "checkup", label: "Check-up" },
  { value: "anc_visit", label: "Antenatal visit" },
  { value: "vaccination", label: "Vaccination" },
  { value: "ultrasound", label: "Ultrasound" },
  { value: "consultation", label: "Consultation" },
  { value: "postnatal", label: "Postnatal" },
  { value: "other", label: "Other" },
];
export const PURPOSE_LABEL: Record<string, string> = Object.fromEntries(PURPOSE_OPTIONS.map((o) => [o.value, o.label]));

export const APPT_STATUS_LABEL: Record<string, string> = {
  scheduled: "Not arrived", checked_in: "Waiting", in_consultation: "With doctor",
  completed: "Done", cancelled: "Cancelled", no_show: "No-show",
};
export const APPT_STATUS_TONE = {
  scheduled: "neutral", checked_in: "warning", in_consultation: "plum", completed: "success", cancelled: "neutral", no_show: "danger",
} as const;

/** Allowed next steps from each status. */
export const NEXT_STATUS: Record<string, { to: string; label: string }[]> = {
  scheduled: [{ to: "checked_in", label: "Check in" }, { to: "no_show", label: "No-show" }, { to: "cancelled", label: "Cancel" }],
  checked_in: [{ to: "in_consultation", label: "Send in" }, { to: "completed", label: "Done" }, { to: "cancelled", label: "Cancel" }],
  in_consultation: [{ to: "completed", label: "Done" }],
  completed: [],
  cancelled: [],
  no_show: [{ to: "checked_in", label: "Arrived late" }],
};

export function formatTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ap}`;
}

/** Monday of the week containing `d` (YYYY-MM-DD). */
export function weekStart(d: string): string {
  const dt = new Date(`${d}T00:00:00Z`);
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}
