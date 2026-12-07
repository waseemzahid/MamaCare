/**
 * Report values read by the AI, and the fixed limits that always raise a red
 * alert when a patient sends a report on WhatsApp. The limits are plain numbers
 * in code, not an AI opinion. They are not a diagnosis and must be agreed with
 * the clinic's gynecologist before real patients. When a unit is unclear we
 * lean towards alerting. Pure functions: tests/unit/lab.test.ts.
 */
export type LabValue = { test: string; value: string; unit: string; range: string };

const clean = (x: unknown, max: number) => (typeof x === "string" || typeof x === "number" ? String(x) : "").replace(/\s+/g, " ").trim().slice(0, max);

/** Model or browser input to tidy rows; rows without a test name or a value are dropped. */
export function asLabValues(input: unknown, max = 60): LabValue[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((r) => ({ test: clean(r?.test, 80), value: clean(r?.value, 40), unit: clean(r?.unit, 30), range: clean(r?.range, 60) }))
    .filter((r) => r.test && r.value)
    .slice(0, max);
}

const num = (s: string) => {
  const m = /\d+(?:\.\d+)?/.exec(s.replace(/(\d),(?=\d{2,3}\b)/g, "$1"));
  return m ? Number(m[0]) : NaN;
};

export function criticalFindings(values: LabValue[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    const t = v.test.toLowerCase();
    const u = v.unit.toLowerCase();
    const n = num(v.value);
    const show = `${v.test} ${v.value}${v.unit ? ` ${v.unit}` : ""}`;
    const bp = /(\d{2,3})\s*\/\s*(\d{2,3})/.exec(v.value);
    if (/\bbp\b|blood pressure/.test(t)) {
      if (bp ? Number(bp[1]) >= 160 || Number(bp[2]) >= 110 : n >= 160) out.push(show);
    } else if (/urine|urinary/.test(t + u) ? /protein|albumin/.test(t) : /^(?:protein|albumin)$/.test(t) && /\+/.test(v.value)) {
      const plus = /(\d)\s*\+|\+\s*(\d)/.exec(v.value);
      const level = plus ? Number(plus[1] ?? plus[2]) : (v.value.match(/\+/g) ?? []).length;
      if (level >= 2) out.push(show);
    } else if (/^(?:hb|hgb)\b|ha?emoglobin/.test(t) && !/a1c|glyc|corpuscular|mch|electro|fetal|hb\s?[a-z]\d?\b|hbs/.test(t)) {
      const g = /g\/l\b/.test(u) || n > 30 ? n / 10 : n;
      if (g < 7) out.push(show);
    } else if (/platelet|\bplt\b/.test(t) && !/volume|width|mpv|pdw/.test(t)) {
      const all = `${u} ${v.value.toLowerCase()}`;
      const thousands = /10\s*[\^*]?\s*[39]|k\/|thou|x10/.test(all);
      const lakh = /la(?:c|kh)/.test(all) || (!thousands && n <= 6);
      const count = lakh ? n * 100_000 : thousands || n < 2000 ? (n < 2000 ? n * 1000 : n) : n;
      if (count < 100_000) out.push(show);
    } else if (/glucose|sugar|\b(?:bsr|bsf|fbs|rbs)\b/.test(t) && !/urine/.test(t)) {
      const mg = /mmol/.test(u) ? n * 18 : n;
      if (mg >= 300 || mg < 50) out.push(show);
    } else if (/bilirubin/.test(t) && !/urine|direct|conjugated/.test(t)) {
      const mg = /mol/.test(u) ? n / 17.1 : n;
      if (mg >= 15) out.push(show);
    }
  }
  return out;
}
