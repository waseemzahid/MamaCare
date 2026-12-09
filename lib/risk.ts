/**
 * High-risk flags, thalassemia couple checks and blood donor matching
 * (Design Document Module H "High-risk alerts", Module B, USPs 4 and 5).
 *
 * These are prompts for the doctor, never a diagnosis: the doctor's own
 * risk level on the pregnancy is never changed by these rules.
 * Pure functions, no I/O. Covered by tests/unit/risk.test.ts.
 */
import { daysBetween, pkToday } from "@/lib/pregnancy";

export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
export const BLOOD_GROUPS: BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const isGroup = (g: string | null | undefined): g is BloodGroup => BLOOD_GROUPS.includes(g as BloodGroup);

/** Red-cell groups a patient can receive (ABO and RhD). */
export function compatibleDonorGroups(recipient: string | null | undefined): BloodGroup[] {
  if (!isGroup(recipient)) return [];
  const abo = recipient.slice(0, -1);
  const rhPos = recipient.endsWith("+");
  return BLOOD_GROUPS.filter((d) => {
    const dAbo = d.slice(0, -1);
    const aboOk = dAbo === "O" || dAbo === abo || abo === "AB";
    const rhOk = rhPos || d.endsWith("-");
    return aboOk && rhOk;
  });
}

export type DonorMatch = "same" | "compatible" | "no" | "unknown";
export function donorMatch(recipient: string | null | undefined, donor: string | null | undefined): DonorMatch {
  if (!isGroup(recipient) || !isGroup(donor)) return "unknown";
  if (recipient === donor) return "same";
  return compatibleDonorGroups(recipient).includes(donor) ? "compatible" : "no";
}

/** Ready donors the clinic should line up: 2 as a rule, 3 for a high-risk or C-section delivery. */
export function donorsNeeded(highRisk: boolean): number {
  return highRisk ? 3 : 2;
}

export type Thal = "unknown" | "normal" | "carrier" | "major" | string;
const isCarrier = (t: Thal | null | undefined) => t === "carrier" || t === "major";

export type ThalCheck =
  | { level: "high"; key: "thal_both"; label: string; detail: string }
  | { level: "watch"; key: "thal_test_husband" | "thal_test_both"; label: string; detail: string }
  | null;

/**
 * Thalassemia check for a couple. Both carriers: each pregnancy has a 1 in 4
 * chance of thalassemia major. One carrier, other untested: test the other.
 */
export function thalassemiaCheck(mother: Thal | null | undefined, husband: Thal | null | undefined, cousinMarriage = false, hasHusband = true): ThalCheck {
  if (isCarrier(mother) && isCarrier(husband)) {
    return {
      level: "high", key: "thal_both", label: "Both parents thalassemia carriers",
      detail: "Each pregnancy has a 1 in 4 chance of thalassemia major. Offer counselling and a prenatal test (CVS at 11-14 weeks).",
    };
  }
  const motherUnknown = !mother || mother === "unknown";
  const husbandUnknown = !hasHusband || !husband || husband === "unknown";
  if (isCarrier(mother) && husbandUnknown) {
    return { level: "watch", key: "thal_test_husband", label: "Test husband for thalassemia", detail: "The mother is a carrier and the husband's status is not known." };
  }
  if (isCarrier(husband) && motherUnknown) {
    return { level: "watch", key: "thal_test_husband", label: "Test mother for thalassemia", detail: "The husband is a carrier and the mother's status is not known." };
  }
  if (cousinMarriage && (motherUnknown || husbandUnknown)) {
    return { level: "watch", key: "thal_test_both", label: "Cousin marriage: test both for thalassemia", detail: "Carrier status is not known for both spouses." };
  }
  return null;
}

export type Visit = { date: string; sys: number | null; dia: number | null; hb: number | null; sugar: number | null; sugar_type: string | null };

export type RiskInput = {
  date_of_birth: string | null;
  blood_group: string | null;
  thalassemia: Thal | null;
  cousin_marriage: boolean;
  edd: string | null;
  risk_level: "low" | "medium" | "high" | string;
  gravida: number | null;
  para: number | null;
  miscarriages: number;
  c_sections: number;
  previous_twins: boolean;
  husband: { thalassemia: Thal; blood_group: string | null } | null;
  conditions: string[];
  /** Newest first. */
  visits: Visit[];
  donors_ready: number;
  donors_total: number;
};

export type FlagKey =
  | "bp_severe" | "bp_high" | "bp_rising" | "hypertension"
  | "hb_severe" | "hb_low"
  | "sugar_high" | "sugar_watch" | "diabetes"
  | "c_section_2" | "c_section_1"
  | "age_40" | "age_35" | "age_young"
  | "grand_multipara" | "miscarriages" | "previous_twins"
  | "heart" | "thyroid" | "hepatitis"
  | "rh_negative" | "blood_group_unknown"
  | "thal_both" | "thal_major" | "thal_test_husband" | "thal_test_both"
  | "post_term" | "donors_needed";

export type Flag = { key: FlagKey; level: "high" | "watch"; label: string; detail?: string };

/** Age in whole years on a date. */
function yearsOn(dob: string, on: string): number {
  const [y1, m1, d1] = dob.split("-").map(Number);
  const [y2, m2, d2] = on.split("-").map(Number);
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0);
}

export function riskFlags(p: RiskInput, today = pkToday()): Flag[] {
  const out: Flag[] = [];
  const add = (key: FlagKey, level: Flag["level"], label: string, detail?: string) => out.push({ key, level, label, detail });

  // Blood pressure: latest reading, then the trend over the last visits.
  const bp = p.visits.filter((v) => v.sys != null && v.dia != null);
  const last = bp[0];
  if (last && (last.sys! >= 160 || last.dia! >= 110)) add("bp_severe", "high", "Severe high BP", `${last.sys}/${last.dia} on the last visit`);
  else if (last && (last.sys! >= 140 || last.dia! >= 90)) add("bp_high", "high", "High BP", `${last.sys}/${last.dia} on the last visit`);
  else if (last && bp.length >= 2) {
    const first = bp[bp.length - 1];
    if ((last.sys! - first.sys! >= 15 || last.dia! - first.dia! >= 10) && (last.sys! >= 130 || last.dia! >= 85)) {
      add("bp_rising", "watch", "BP rising", `${first.sys}/${first.dia} → ${last.sys}/${last.dia}`);
    }
  }
  if (p.conditions.includes("hypertension")) add("hypertension", "high", "Known high blood pressure");

  // Haemoglobin (WHO: severe anaemia below 7, moderate below 10).
  const hb = p.visits.find((v) => v.hb != null)?.hb;
  if (hb != null && hb < 7) add("hb_severe", "high", "Severe anaemia", `Hb ${hb}`);
  else if (hb != null && hb < 10) add("hb_low", "watch", "Low Hb", `Hb ${hb}`);

  // Blood sugar on the latest visit that measured it.
  const s = p.visits.find((v) => v.sugar != null);
  if (s && s.sugar != null) {
    const high = s.sugar_type === "fasting" ? s.sugar >= 126 : s.sugar >= 200;
    const watch = s.sugar_type === "fasting" ? s.sugar >= 92 : s.sugar_type === "post_meal" ? s.sugar >= 153 : false;
    if (high) add("sugar_high", "high", "High blood sugar", `${s.sugar} mg/dL`);
    else if (watch) add("sugar_watch", "watch", "Sugar above pregnancy target", `${s.sugar} mg/dL`);
  }
  if (p.conditions.includes("diabetes")) add("diabetes", "high", "Diabetes");

  // Obstetric history.
  if (p.c_sections >= 2) add("c_section_2", "high", `${p.c_sections} previous C-sections`);
  else if (p.c_sections === 1) add("c_section_1", "watch", "Previous C-section");
  if ((p.para ?? 0) >= 5) add("grand_multipara", "watch", "Five or more previous births");
  if (p.miscarriages >= 2) add("miscarriages", "watch", `${p.miscarriages} previous miscarriages`);
  if (p.previous_twins) add("previous_twins", "watch", "Twins before");

  // Age at the due date.
  if (p.date_of_birth) {
    const age = yearsOn(p.date_of_birth, p.edd ?? today);
    if (age >= 40) add("age_40", "high", "Age 40 or more", `${age} at the due date`);
    else if (age >= 35) add("age_35", "watch", "Age 35 or more", `${age} at the due date`);
    else if (age < 18) add("age_young", "watch", "Under 18", `${age} at the due date`);
  }

  if (p.conditions.includes("heart_disease")) add("heart", "high", "Heart disease");
  if (p.conditions.includes("thyroid")) add("thyroid", "watch", "Thyroid disease");
  if (p.conditions.includes("hepatitis")) add("hepatitis", "watch", "Hepatitis");

  // Thalassemia.
  if (p.thalassemia === "major") add("thal_major", "high", "Mother has thalassemia major");
  const thal = thalassemiaCheck(p.thalassemia, p.husband?.thalassemia, p.cousin_marriage, !!p.husband);
  if (thal) add(thal.key, thal.level, thal.label, thal.detail);

  // Blood group and donors as the delivery gets close.
  const daysToEdd = p.edd ? daysBetween(today, p.edd) : null;
  if (p.blood_group?.endsWith("-")) add("rh_negative", "watch", "Rh negative", "Check antibodies; anti-D after delivery if the baby is Rh positive");
  if (!isGroup(p.blood_group) && daysToEdd != null && daysToEdd <= 56) add("blood_group_unknown", "watch", "Blood group not recorded");
  if (daysToEdd != null && daysToEdd < -7) add("post_term", "high", "More than a week past the due date");

  const highRisk = p.risk_level === "high" || out.some((f) => f.level === "high") || p.c_sections > 0;
  const need = donorsNeeded(highRisk);
  if (daysToEdd != null && daysToEdd <= 30 && p.donors_ready < need) {
    add("donors_needed", "watch", "Blood donors not ready", `${p.donors_ready} of ${need} confirmed`);
  }

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "high" ? -1 : 1));
}

/** The level the flags point to. Only a suggestion: the doctor sets the real level. */
export function suggestedLevel(flags: Flag[]): "low" | "medium" | "high" {
  if (flags.some((f) => f.level === "high")) return "high";
  return flags.some((f) => f.level === "watch" && f.key !== "donors_needed" && f.key !== "blood_group_unknown") ? "medium" : "low";
}

const RANK = { low: 0, medium: 1, high: 2 } as const;
/** True when the flags point higher than the level the doctor set. */
export function flagsAboveLevel(flags: Flag[], level: string): boolean {
  return RANK[suggestedLevel(flags)] > (RANK[level as keyof typeof RANK] ?? 0);
}

/** Row as returned by the risk_overview() database function. */
export type RiskRow = RiskInput & {
  id: string; person_id: string; full_name: string; patient_no: number; phone: string | null;
  risk_notes: string | null; husband: ({ id: string; full_name: string } & NonNullable<RiskInput["husband"]>) | null;
};

