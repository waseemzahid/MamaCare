// Visits and prescriptions (Module C).

export type RxItem = { medicine: string; dose: string; frequency: string; duration: string; instructions: string };

export const FREQUENCIES = [
  "Once daily (OD)", "Twice daily (BD)", "Three times daily (TDS)", "Four times daily (QID)",
  "At night (HS)", "In the morning", "When needed (SOS)", "Once a week",
];

export const SUGAR_OPTIONS = [
  { value: "fasting", label: "Fasting" },
  { value: "random", label: "Random" },
  { value: "post_meal", label: "2 h after meal" },
];
export const SUGAR_LABEL: Record<string, string> = Object.fromEntries(SUGAR_OPTIONS.map((o) => [o.value, o.label]));

export const REPORT_KIND_OPTIONS = [
  { value: "lab", label: "Lab report" },
  { value: "ultrasound", label: "Ultrasound" },
  { value: "other", label: "Other" },
];
export const REPORT_KIND_LABEL: Record<string, string> = Object.fromEntries(REPORT_KIND_OPTIONS.map((o) => [o.value, o.label]));
export const REPORT_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const REPORT_MAX_BYTES = 10 * 1024 * 1024;

export function readRx(fd: FormData): RxItem[] {
  const col = (k: string) => fd.getAll(k).map((v) => String(v).trim().slice(0, 200));
  const med = col("rx_medicine");
  const dose = col("rx_dose");
  const freq = col("rx_frequency");
  const dur = col("rx_duration");
  const ins = col("rx_instructions");
  return med
    .map((m, i) => ({ medicine: m, dose: dose[i] ?? "", frequency: freq[i] ?? "", duration: dur[i] ?? "", instructions: ins[i] ?? "" }))
    .filter((r) => r.medicine.length > 0)
    .slice(0, 30);
}

export function asRx(value: unknown): RxItem[] {
  return Array.isArray(value) ? (value as RxItem[]).filter((r) => r && typeof r.medicine === "string") : [];
}

/** Simple flags shown next to a reading. Not a diagnosis: the doctor decides. */
export function vitalFlags(v: { bp_systolic: number | null; bp_diastolic: number | null; hb: number | null }): string[] {
  const f: string[] = [];
  if (v.bp_systolic != null && v.bp_diastolic != null && (v.bp_systolic >= 140 || v.bp_diastolic >= 90)) f.push("BP 140/90 or above");
  if (v.hb != null && v.hb < 10) f.push("Hb below 10");
  return f;
}
