import { daysBetween } from "@/lib/pregnancy";
import type { RxItem } from "@/lib/visits";

/** Pure helpers for the doctor tools (Week 17). */
export type VisitDraft = { transcript: string; fields: Record<string, string>; prescription: RxItem[] };

export const RANGES: Record<string, [number, number]> = {
  bp_systolic: [50, 260], bp_diastolic: [30, 160], weight_kg: [0.5, 250], hb: [2, 25], blood_sugar: [20, 700], fetal_heart_rate: [50, 220],
};
export const LONG: Record<string, number> = { complaints: 2000, notes: 4000, advice: 2000 };

/** Keeps only values the visit form itself would accept. */
export function cleanDraft(o: Record<string, unknown>, today: string): VisitDraft {
  const s = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");
  const fields: Record<string, string> = {};
  for (const [k, [min, max]] of Object.entries(RANGES)) {
    const raw = s(o[k], 12);
    const n = Number(raw);
    if (raw && Number.isFinite(n) && n >= min && n <= max) fields[k] = String(n);
  }
  if (!fields.bp_systolic || !fields.bp_diastolic || Number(fields.bp_systolic) <= Number(fields.bp_diastolic)) {
    delete fields.bp_systolic;
    delete fields.bp_diastolic;
  }
  if (fields.blood_sugar && ["fasting", "random", "post_meal"].includes(s(o.sugar_type, 20))) fields.sugar_type = s(o.sugar_type, 20);
  for (const [k, max] of Object.entries(LONG)) if (s(o[k], max)) fields[k] = s(o[k], max);
  const next = s(o.next_visit_on, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(next) && !Number.isNaN(Date.parse(next))) {
    const d = daysBetween(today, next);
    if (d >= 1 && d <= 366) fields.next_visit_on = next;
  }
  const rx = (Array.isArray(o.prescription) ? o.prescription : []) as Record<string, unknown>[];
  return {
    transcript: s(o.transcript, 6000),
    fields,
    prescription: rx.map((r) => ({
      medicine: s(r?.medicine, 200), dose: s(r?.dose, 200), frequency: s(r?.frequency, 200), duration: s(r?.duration, 200), instructions: s(r?.instructions, 200),
    })).filter((r) => r.medicine).slice(0, 20),
  };
}

/** The patient's own name and number never go to the AI, even when typed into notes. */
export function hideIdentity(text: string, p: { full_name: string }): string {
  let t = text;
  for (const w of p.full_name.split(/\s+/).filter((x) => x.length > 2)) t = t.split(new RegExp(`(?<!\\p{L})${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "giu")).join("[patient]");
  return t.replace(/\b\d{5}-?\d{7}-?\d\b/g, "[id]").replace(/(?:\+92|0092|\b0)[\s-]?3\d{2}[\s-]?\d{7}\b/g, "[phone]");
}
