import type { ChipTone } from "@/components/app/status-chip";

/** Ultrasound reports entered by hand (no machine integration). */

export const STUDY_OPTIONS = [
  { value: "obstetric", label: "Obstetric (pregnancy)" },
  { value: "abdominal", label: "Abdominal" },
  { value: "pelvic", label: "Pelvic" },
  { value: "other", label: "Other" },
];
export const STUDY_LABEL: Record<string, string> = Object.fromEntries(STUDY_OPTIONS.map((o) => [o.value, o.label]));

export const US_STATUS_LABEL: Record<string, string> = { draft: "Draft", finalized: "Finalized", delivered: "Shared with patient" };
export const US_STATUS_TONE: Record<string, ChipTone> = { draft: "warning", finalized: "success", delivered: "plum" };

export const PRESENTATION_OPTIONS = ["", "Cephalic", "Breech", "Transverse", "Oblique", "Variable"].map((v) => ({ value: v, label: v || "—" }));

/** How long a patient share link stays valid. */
export const SHARE_DAYS = 7;

export function reportNo(n: number): string {
  return `US-${String(n).padStart(4, "0")}`;
}

/** Measurement rows shown on the report (only filled ones). */
export function obstetricRows(r: Record<string, unknown>): { label: string; value: string }[] {
  const mm = (v: unknown) => (v == null ? null : `${Number(v)} mm`);
  const rows: [string, string | null][] = [
    ["Number of fetuses", r.fetus_count == null ? null : String(r.fetus_count)],
    ["Presentation", (r.presentation as string) || null],
    ["Fetal heart rate", r.fetal_heart_bpm == null ? null : `${r.fetal_heart_bpm} bpm`],
    ["BPD", mm(r.bpd_mm)],
    ["HC", mm(r.hc_mm)],
    ["AC", mm(r.ac_mm)],
    ["FL", mm(r.fl_mm)],
    ["Estimated fetal weight", r.efw_g == null ? null : `${r.efw_g} g`],
    ["Gestational age by scan", r.ga_weeks == null ? null : `${r.ga_weeks} weeks ${r.ga_days ?? 0} days`],
    ["EDD by scan", (r.edd_by_scan as string) || null],
    ["Placenta", (r.placenta as string) || null],
    ["Liquor", (r.liquor as string) || null],
  ];
  return rows.filter((x): x is [string, string] => x[1] != null).map(([label, value]) => ({ label, value }));
}

/** Current time as ISO text (kept outside components so render stays pure). */
export function nowIso(): string {
  return new Date().toISOString();
}
