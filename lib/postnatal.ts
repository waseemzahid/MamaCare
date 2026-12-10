// Week 19: postnatal follow-up, depression screening (EPDS) and live delivery
// updates. Pure functions shared by pages, server actions and tests.
//
// MEDICAL CONTENT: the check-up schedule follows the WHO postnatal contacts
// (first 24 hours, day 3, day 7-14, six weeks). The warning thresholds, the EPDS
// cut-offs and the breastfeeding guidance must be confirmed by the clinic's
// medical advisor before pilot use, like the EPI schedule (Week 7).

import { addDays, daysBetween } from "@/lib/pregnancy";

// ---------------------------------------------------------------------------
// Postnatal check-ups
// ---------------------------------------------------------------------------
export type PostnatalContact = "day1" | "day3" | "week2" | "week6" | "other";

/** The four planned check-ups: due day after delivery and the window (days) in which it counts as on time. */
export const CONTACTS: { key: Exclude<PostnatalContact, "other">; label: string; due: number; from: number; to: number }[] = [
  { key: "day1", label: "First 24 hours", due: 0, from: 0, to: 1 },
  { key: "day3", label: "Day 3", due: 3, from: 2, to: 4 },
  { key: "week2", label: "Day 7-14", due: 7, from: 7, to: 14 },
  { key: "week6", label: "Six weeks", due: 42, from: 35, to: 49 },
];

export const CONTACT_LABEL: Record<PostnatalContact, string> = {
  day1: "First 24 hours", day3: "Day 3", week2: "Day 7-14", week6: "Six weeks", other: "Other visit",
};

/** The check-up a visit on `visitDate` most likely is, for the form's default. */
export function suggestContact(deliveredOn: string, visitDate: string, done: PostnatalContact[] = []): PostnatalContact {
  const d = daysBetween(deliveredOn, visitDate);
  const inWindow = CONTACTS.find((c) => d >= c.from && d <= c.to && !done.includes(c.key));
  if (inWindow) return inWindow.key;
  const next = CONTACTS.find((c) => !done.includes(c.key) && d <= c.to);
  return next && d >= next.from - 3 ? next.key : "other";
}

export type ContactState = "done" | "overdue" | "due" | "upcoming";
export type ContactRow = { key: PostnatalContact; label: string; dueOn: string; state: ContactState; visitDate: string | null };

/** Where each planned check-up stands, given the visits recorded so far. */
export function contactStatus(deliveredOn: string, visits: { contact: PostnatalContact; visit_date: string }[], today: string): ContactRow[] {
  const age = daysBetween(deliveredOn, today);
  return CONTACTS.map((c) => {
    const v = visits.find((x) => x.contact === c.key);
    const state: ContactState = v ? "done" : age > c.to ? "overdue" : age >= c.from ? "due" : "upcoming";
    return { key: c.key, label: c.label, dueOn: addDays(deliveredOn, c.due), state, visitDate: v?.visit_date ?? null };
  });
}

/** The check-up to arrange now: the one in its window, else the next one coming, else the latest missed one. */
export function nextContact(rows: ContactRow[]): ContactRow | null {
  return rows.find((r) => r.state === "due") ?? rows.find((r) => r.state === "upcoming") ?? rows.filter((r) => r.state === "overdue").at(-1) ?? null;
}

/** Mothers stay on the postnatal list this many days after delivery. */
export const POSTNATAL_LIST_DAYS = 60;

export type PostnatalVisit = {
  bp_systolic: number | null; bp_diastolic: number | null; pulse: number | null; temperature_c: number | string | null;
  hb: number | string | null; bleeding: string | null; wound: string | null; breast_problem: string | null; breastfeeding: string | null;
};

/** Warning signs in a postnatal visit: a prompt for the doctor, not a diagnosis. */
export function postnatalFlags(v: PostnatalVisit): { text: string; tone: "danger" | "warning" }[] {
  const out: { text: string; tone: "danger" | "warning" }[] = [];
  const sys = v.bp_systolic ?? 0, dia = v.bp_diastolic ?? 0;
  if (sys >= 160 || dia >= 110) out.push({ text: "Severe high BP", tone: "danger" });
  else if (sys >= 140 || dia >= 90) out.push({ text: "High BP after delivery", tone: "warning" });
  const t = v.temperature_c == null ? null : Number(v.temperature_c);
  if (t != null && t >= 38) out.push({ text: "Fever", tone: "danger" });
  if (v.pulse != null && v.pulse > 110) out.push({ text: "Fast pulse", tone: "warning" });
  const hb = v.hb == null ? null : Number(v.hb);
  if (hb != null && hb < 7) out.push({ text: "Severe anaemia", tone: "danger" });
  else if (hb != null && hb < 10) out.push({ text: "Anaemia", tone: "warning" });
  if (v.bleeding === "heavy") out.push({ text: "Heavy bleeding", tone: "danger" });
  if (v.bleeding === "foul_smelling") out.push({ text: "Foul-smelling discharge", tone: "danger" });
  if (v.wound === "red_or_discharge") out.push({ text: "Wound infection signs", tone: "warning" });
  if (v.wound === "opened") out.push({ text: "Wound opened", tone: "danger" });
  if (v.breast_problem === "mastitis") out.push({ text: "Breast infection (mastitis)", tone: "warning" });
  if (v.breastfeeding === "not_feeding") out.push({ text: "Baby not breastfeeding", tone: "warning" });
  return out;
}

export const BLEEDING_LABEL: Record<string, string> = { normal: "Normal", heavy: "Heavy", foul_smelling: "Foul-smelling", stopped: "Stopped" };
export const WOUND_LABEL: Record<string, string> = {
  not_applicable: "No wound", healing: "Healing well", red_or_discharge: "Red or discharge", opened: "Opened",
};
export const FEEDING_LABEL: Record<string, string> = {
  exclusive: "Breast milk only", mixed: "Breast milk and formula", formula: "Formula only", not_feeding: "Not feeding well",
};
export const BREAST_LABEL: Record<string, string> = {
  none: "No problem", sore_nipples: "Sore or cracked nipples", engorgement: "Engorgement", mastitis: "Mastitis (red, painful, fever)",
};
export const FP_LABEL: Record<string, string> = {
  undecided: "Discussed, not decided", condom: "Condoms", pills: "Pills (mini-pill)", injection: "Injection", iud: "IUD (Copper T)",
  implant: "Implant", lam: "Breastfeeding method (LAM)", tubal_ligation: "Tubal ligation", other: "Other",
};

// ---------------------------------------------------------------------------
// Edinburgh Postnatal Depression Scale (EPDS)
// Source: Cox, J.L., Holden, J.M., and Sagovsky, R. 1987. Detection of postnatal
// depression: Development of the 10-item Edinburgh Postnatal Depression Scale.
// British Journal of Psychiatry 150:782-786. The scale may be reproduced without
// further permission provided the copyright is respected by quoting the authors,
// the title and the source of the paper in all reproduced copies.
// Answers are about the past 7 days. Options are listed as printed; `score` is
// the value of each option (items 3 and 5-10 are reverse-scored).
// ---------------------------------------------------------------------------
export const EPDS_SOURCE =
  "Edinburgh Postnatal Depression Scale: Cox, J.L., Holden, J.M., and Sagovsky, R. (1987). British Journal of Psychiatry 150:782-786.";

export const EPDS: { q: string; options: { text: string; score: number }[] }[] = [
  { q: "I have been able to laugh and see the funny side of things", options: [
    { text: "As much as I always could", score: 0 }, { text: "Not quite so much now", score: 1 },
    { text: "Definitely not so much now", score: 2 }, { text: "Not at all", score: 3 }] },
  { q: "I have looked forward with enjoyment to things", options: [
    { text: "As much as I ever did", score: 0 }, { text: "Rather less than I used to", score: 1 },
    { text: "Definitely less than I used to", score: 2 }, { text: "Hardly at all", score: 3 }] },
  { q: "I have blamed myself unnecessarily when things went wrong", options: [
    { text: "Yes, most of the time", score: 3 }, { text: "Yes, some of the time", score: 2 },
    { text: "Not very often", score: 1 }, { text: "No, never", score: 0 }] },
  { q: "I have been anxious or worried for no good reason", options: [
    { text: "No, not at all", score: 0 }, { text: "Hardly ever", score: 1 },
    { text: "Yes, sometimes", score: 2 }, { text: "Yes, very often", score: 3 }] },
  { q: "I have felt scared or panicky for no very good reason", options: [
    { text: "Yes, quite a lot", score: 3 }, { text: "Yes, sometimes", score: 2 },
    { text: "No, not much", score: 1 }, { text: "No, not at all", score: 0 }] },
  { q: "Things have been getting on top of me", options: [
    { text: "Yes, most of the time I haven't been able to cope at all", score: 3 },
    { text: "Yes, sometimes I haven't been coping as well as usual", score: 2 },
    { text: "No, most of the time I have coped quite well", score: 1 }, { text: "No, I have been coping as well as ever", score: 0 }] },
  { q: "I have been so unhappy that I have had difficulty sleeping", options: [
    { text: "Yes, most of the time", score: 3 }, { text: "Yes, sometimes", score: 2 },
    { text: "Not very often", score: 1 }, { text: "No, not at all", score: 0 }] },
  { q: "I have felt sad or miserable", options: [
    { text: "Yes, most of the time", score: 3 }, { text: "Yes, quite often", score: 2 },
    { text: "Not very often", score: 1 }, { text: "No, not at all", score: 0 }] },
  { q: "I have been so unhappy that I have been crying", options: [
    { text: "Yes, most of the time", score: 3 }, { text: "Yes, quite often", score: 2 },
    { text: "Only occasionally", score: 1 }, { text: "No, never", score: 0 }] },
  { q: "The thought of harming myself has occurred to me", options: [
    { text: "Yes, quite often", score: 3 }, { text: "Sometimes", score: 2 },
    { text: "Hardly ever", score: 1 }, { text: "Never", score: 0 }] },
];

export type MoodLevel = "low" | "possible" | "high" | "urgent";

/** Same rule as the database's generated columns (mood_screenings.level). */
export function epdsResult(answers: number[]): { score: number; level: MoodLevel; selfHarm: boolean; needsReview: boolean } {
  if (answers.length !== 10 || answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3)) throw new Error("EPDS needs 10 answers from 0 to 3");
  const score = answers.reduce((s, a) => s + a, 0);
  const selfHarm = answers[9] > 0;
  const level: MoodLevel = selfHarm ? "urgent" : score >= 13 ? "high" : score >= 10 ? "possible" : "low";
  return { score, level, selfHarm, needsReview: selfHarm || score >= 10 };
}

export const MOOD_LABEL: Record<MoodLevel, string> = {
  low: "Low score", possible: "Possible depression", high: "Likely depression", urgent: "Self-harm answer: urgent",
};
export const MOOD_TONE: Record<MoodLevel, "success" | "warning" | "danger"> = { low: "success", possible: "warning", high: "danger", urgent: "danger" };
export const MOOD_ADVICE: Record<MoodLevel, string> = {
  low: "No sign of depression on this screen. Repeat at the six-week check-up or if she or the family are worried.",
  possible: "Possible depression. The doctor should talk with her this week and repeat the screen in 2 weeks.",
  high: "Likely depression. The doctor should assess her today and plan care or referral.",
  urgent: "She answered the self-harm question. Do not leave her alone. The doctor must see her now.",
};

// ---------------------------------------------------------------------------
// Live delivery updates: fixed wording only (never medical details)
// ---------------------------------------------------------------------------
export type DeliveryStage = "admitted" | "in_labour" | "in_theatre" | "delivered" | "family_meet";
export const STAGES: DeliveryStage[] = ["admitted", "in_labour", "in_theatre", "delivered", "family_meet"];

export const STAGE_LABEL: Record<DeliveryStage, string> = {
  admitted: "Admitted", in_labour: "In labour", in_theatre: "In the operation theatre", delivered: "Delivered", family_meet: "Doctor wants to meet the family",
};

/** The message the family receives: English, then Roman Urdu. Names only, no medical detail. */
export function stageMessage(stage: DeliveryStage, mother: string, clinic: string): string {
  const m = mother.trim(), c = clinic.trim();
  const en: Record<DeliveryStage, string> = {
    admitted: `${m} has been admitted to ${c} for delivery. The team is looking after her. We will keep you updated here.`,
    in_labour: `${m} is in labour at ${c}. The doctor and nurses are with her.`,
    in_theatre: `${m} has been taken to the operation theatre at ${c}. The team is with her. We will update you soon.`,
    delivered: `Mubarak! ${m} has delivered at ${c}. The doctor will share the details with the family.`,
    family_meet: `Please come to the reception at ${c}. The doctor would like to meet the family.`,
  };
  const ur: Record<DeliveryStage, string> = {
    admitted: `${m} delivery ke liye ${c} mein admit ho gayi hain. Team un ka khayal rakh rahi hai. Hum aap ko yahan update karte rahen ge.`,
    in_labour: `${m} ka labour shuru ho gaya hai. Doctor aur nurses un ke saath hain.`,
    in_theatre: `${m} ko operation theatre le jaya gaya hai. Team un ke saath hai. Hum jald update karen ge.`,
    delivered: `Mubarak ho! ${m} ki delivery ho gayi hai. Doctor family ko tafseel batayen ge.`,
    family_meet: `Meherbani kar ke ${c} ki reception par tashreef layen. Doctor family se milna chahte hain.`,
  };
  return `${en[stage]}\n\n${ur[stage]}`;
}

// ---------------------------------------------------------------------------
// Breastfeeding guidance (to share with the mother). To be confirmed by the
// clinic's doctor before pilot use.
// ---------------------------------------------------------------------------
export const BREASTFEEDING_TIPS: { en: string; ur: string }[] = [
  { en: "Start breastfeeding within the first hour after birth.", ur: "پیدائش کے پہلے گھنٹے میں دودھ پلانا شروع کریں۔" },
  { en: "The first thick yellow milk (colostrum) is the baby's first protection. Do not throw it away.", ur: "پہلا گاڑھا پیلا دودھ بچے کی پہلی حفاظت ہے، اسے ضائع نہ کریں۔" },
  { en: "Give only breast milk for the first 6 months: no water, honey, ghutti or other milk.", ur: "پہلے 6 مہینے صرف ماں کا دودھ دیں: پانی، شہد، گھٹی یا کوئی اور دودھ نہیں۔" },
  { en: "Feed whenever the baby wants, day and night: usually 8 to 12 times in 24 hours.", ur: "جب بچہ چاہے دودھ پلائیں، دن رات: عام طور پر 24 گھنٹوں میں 8 سے 12 بار۔" },
  { en: "Good attachment: baby's mouth wide open, lower lip turned out, chin touching the breast.", ur: "صحیح طریقہ: بچے کا منہ پورا کھلا، نچلا ہونٹ باہر کو مڑا، ٹھوڑی چھاتی سے لگی ہو۔" },
  { en: "After day 5, six or more wet nappies a day means the baby is getting enough milk.", ur: "پانچویں دن کے بعد دن میں چھ یا زیادہ گیلے نیپی کا مطلب ہے بچے کو کافی دودھ مل رہا ہے۔" },
  { en: "The mother needs extra water and food, and rest whenever the baby sleeps.", ur: "ماں کو زیادہ پانی، اچھی خوراک اور بچے کے سونے پر آرام کی ضرورت ہے۔" },
  { en: "Come to the clinic if the breast is red, hot and painful with fever, or the baby is not feeding, very sleepy or yellow.", ur: "اگر چھاتی سرخ، گرم اور درد کے ساتھ بخار ہو، یا بچہ دودھ نہ پیے، بہت سویا رہے یا پیلا ہو تو کلینک آئیں۔" },
];

export function breastfeedingMessage(clinic: string): string {
  return [
    `Breastfeeding guidance from ${clinic.trim()}:`,
    ...BREASTFEEDING_TIPS.map((t, i) => `${i + 1}. ${t.en}`),
    "",
    "دودھ پلانے کے بارے میں ہدایات:",
    ...BREASTFEEDING_TIPS.map((t, i) => `${i + 1}. ${t.ur}`),
  ].join("\n");
}
