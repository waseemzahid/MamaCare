/**
 * Danger-sign detection, layer 1 (Design Document Section 5): deterministic
 * keyword rules, independent of any AI. Recognises Urdu (Nastaliq script),
 * Roman Urdu, Punjabi (Shahmukhi and Roman) and English.
 *
 * Safety first: a false alarm costs a phone call; a missed sign can cost a
 * life. So negations ("no bleeding") are NOT treated as safe, and unclear
 * mentions of a symptom raise an ORANGE alert for staff to check.
 *
 * Pure function: no I/O. Covered by tests/unit/danger.test.ts.
 */

export type DangerSign =
  | "bleeding"
  | "ai_flagged"
  | "critical_report"
  | "reduced_fetal_movement"
  | "leaking_fluid"
  | "seizure"
  | "unconscious"
  | "severe_headache"
  | "blurred_vision"
  | "high_fever"
  | "severe_abdominal_pain"
  | "breathing_difficulty"
  | "headache"
  | "fever"
  | "abdominal_pain"
  | "labour_pain"
  | "newborn_danger"
  | "face_swelling"
  | "swelling";

export type DangerResult = { severity: "red" | "orange" | null; signs: DangerSign[] };

export const SIGN_LABELS: Record<DangerSign, string> = {
  bleeding: "Bleeding",
  reduced_fetal_movement: "Baby moving less",
  leaking_fluid: "Leaking fluid / water broke",
  seizure: "Fits / seizure",
  unconscious: "Fainting / unconscious",
  severe_headache: "Severe headache",
  blurred_vision: "Blurred vision",
  high_fever: "High fever",
  severe_abdominal_pain: "Severe abdominal pain",
  breathing_difficulty: "Difficulty breathing",
  headache: "Headache",
  fever: "Fever",
  abdominal_pain: "Abdominal pain",
  labour_pain: "Labour pains",
  newborn_danger: "Newborn danger sign",
  face_swelling: "Swelling of face or hands",
  swelling: "Swelling (feet or legs)",
  critical_report: "Critical value in a report (open the photo)",
  ai_flagged: "Possible danger (flagged by AI, read the message)",
};

const RED: ReadonlySet<DangerSign> = new Set([
  "bleeding", "reduced_fetal_movement", "leaking_fluid", "seizure", "unconscious", "severe_headache",
  "blurred_vision", "high_fever", "severe_abdominal_pain", "breathing_difficulty", "newborn_danger", "face_swelling",
]);

/**
 * Lowercase, unify Arabic/Urdu letter variants, drop diacritics, zero-width
 * characters and punctuation, and squeeze repeated Latin letters ("bleedinggg",
 * "khoooon") so spelling variants match.
 */
export function normalize(text: string): string {
  return ` ${text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ً-ٰٟۖ-ۭ]/g, "") // harakat / Quranic marks
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "") // zero-width and direction marks
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةۀ]/g, "ہ")
    .replace(/ه(?=\s|$)/g, "ہ")
    .replace(/ه/g, "ہ")
    .replace(/[أإ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/([a-z])\1{2,}/g, "$1$1")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

// Building blocks (applied to normalized text, padded with spaces).
const W = String.raw`(?:^|\s)`; // word start
const SEV = String.raw`(?:bohat|bahut|bohot|bhot|bht|boht|buhat|bohut|sakht|shadeed|shadid|tez|taiz|zyada|ziada|zayada|ziyada|bara|bari|severe|high|very|extreme|unbearable|intense|serious|worst|heavy|bardasht|ناقابل|بہت|بوہت|شدید|سخت|تیز|زیادہ|بڑا|بڑی|بوہتا|بوہتی|ڈاہڈا|ڈاہڈی|daadha|dahda|daadhi)`;

type Rule = { sign: DangerSign; patterns: RegExp[] };

const rx = (s: string) => new RegExp(s, "u");

const RULES: Rule[] = [
  {
    sign: "bleeding",
    patterns: [
      rx(String.raw`${W}(?:bleed\w*|spotting|haemorrhag\w*|hemorrhag\w*|clots?)\s`),
      rx(String.raw`${W}(?:passing\sblood|blood\s(?:\S+\s){0,2}(?:coming|came|discharge|flow\w*|loss|clots?|nikal\w*|aa?\s?(?:raha|rha|gaya|gya)|araha|arha))\s`),
      rx(String.raw`${W}(?:khoo?n|khun|khu+n|lahoo?|lahu)\s(?:\S+\s){0,3}(?:aa?|aya|ayi|aai|araha|arha|aarha|raha|rha|nikal\w*|nikl\w*|beh\w*|bah\w*|jari|jaari|chal\w*|aunda|aa\s?gaya|wagda|wag\w*|para|pya|gira|gir\w*|bleeding)\s`),
      rx(String.raw`${W}(?:خون|لہو)(?:\s\S+){0,3}\s(?:آ|آیا|آئی|آرہا|آرہی|رہا|رہی|نکل\S*|بہ\S*|جاری|پڑ\S*|گر\S*|وگ\S*|آؤندا|چل\S*)\s`),
    ],
  },
  {
    sign: "reduced_fetal_movement",
    patterns: [
      rx(String.raw`${W}(?:baby|bacha|bachha|bachay|bachey|bachi|bachcha|bacheh|child|fetus|foetus)\s(?:\S+\s){0,4}(?:not\s(?:moving|kicking)|isn.?t\s(?:moving|kicking)|stopped\s(?:moving|kicking)|hil\s?(?:nahi|nai|nahin|ni|na|rha\snahi|raha\snahi)|hilta\s(?:nahi|nai|nahin)|hilda\s(?:nahi|nai|ni)|harkat|hilna\sband|kam\shil|less|move\w*\sless|no\smovement)`),
      rx(String.raw`${W}(?:harkat|harakat|hil\s?jul|hiljul|movement\w*|kicks?|kicking|phadak\w*)\s(?:\S+\s){0,3}(?:kam|band|nahi|nai|nahin|ni|less|reduced|stopped|decreased|slow|nhi|no)\s`),
      rx(String.raw`${W}(?:less|reduced|decreased|no|fewer)\s(?:fetal\s|foetal\s|baby\s)?(?:movement\w*|kicks?)\s`),
      rx(String.raw`(?:حرکت|ہل\s?جل|ہلنا)(?:\s\S+){0,3}\s(?:کم|بند|نہیں|نئیں|نی)`),
      rx(String.raw`(?:بچہ|بچے|بچی|بچا)(?:\s\S+){0,3}\s(?:ہل|ہلدا|ہلتا|حرکت)(?:\s\S+){0,2}\s(?:نہیں|نئیں|نی|کم|بند)`),
    ],
  },
  {
    sign: "leaking_fluid",
    patterns: [
      rx(String.raw`${W}(?:water|waters)\s(?:\S+\s){0,2}(?:broke|broken|break\w*|leak\w*|burst)`),
      rx(String.raw`${W}(?:leak\w*|discharge\sof\swater|fluid\sleak\w*|amniotic|gush\w*)\s`),
      rx(String.raw`${W}(?:pani|paani|panee|pani|panri)\s(?:\S+\s){0,3}(?:nikal\w*|beh\w*|bah\w*|aa?\s?(?:raha|rha|gaya|gya)|araha|arha|tapak\w*|leak\w*|wagda|wag\w*|chal\w*|aunda|gir\w*|toot\w*|tut\w*|nikl\w*|ja\s?raha)`),
      rx(String.raw`${W}(?:thaili|thaila|bag\sof\swater|jhilli)\s(?:\S+\s){0,2}(?:phat\w*|phut\w*|toot\w*|tut\w*)`),
      rx(String.raw`پانی(?:\s\S+){0,3}\s(?:نکل|بہہ|بہ|بہنا|آ\s?رہا|آرہا|ٹپک|وگ|وگدا|آؤندا|گر|نکلا|نکلنا|جا\sرہا)`),
      rx(String.raw`(?:تھیلی|جھلی)(?:\s\S+){0,2}\s(?:پھٹ|ٹوٹ)`),
    ],
  },
  {
    sign: "seizure",
    patterns: [
      rx(String.raw`${W}(?:fits?|seizures?|convuls\w*|jhatk\w*|jhatak\w*|mirgi|epilep\w*)\s`),
      rx(String.raw`${W}(?:daura|dora|dorah|daurah|dore|dauray)\s(?:\S+\s)?(?:par\w*|pad\w*|pya|pareya|peya|aya|aaya)\s`),
      rx(String.raw`${W}(?:(?:دورہ|دورے)\s(?:پڑ\S*|پیا|آیا)|جھٹکے|جھٹکا|مرگی)\s`),
    ],
  },
  {
    sign: "unconscious",
    patterns: [
      rx(String.raw`${W}(?:behosh\w*|be\shosh\w*|baihosh\w*|unconscious|faint\w*|passed\sout|collaps\w*|hosh\s(?:nahi|nai|kho\w*|gum)|chakkar\s\S*\s?(?:aa?\s?ke|kha\s?ke)\sgir\w*)\s`),
      rx(String.raw`${W}(?:بے\s?ہوش\S*|بیہوش\S*|ہوش\s(?:نہیں|کھو\S*|گم)|غش)\s`),
    ],
  },
  {
    sign: "blurred_vision",
    patterns: [
      rx(String.raw`${W}(?:blurr\w*|blurry|double\svision|vision\s(?:\S+\s){0,2}(?:blur\w*|loss|lost|problem|weak|dim|dark)|can.?t\s(?:see|dekh)|cannot\ssee|spots?\sbefore|flashing\slights|seeing\sstars|stars\sin)\s`),
      rx(String.raw`${W}(?:nazar|nazr|nigah|aankh\w*|ankh\w*|akh\w*)\s(?:\S+\s){0,3}(?:dhundl\w*|dhundh\w*|dhondl\w*|kamzor|andher\w*|andhera|kam|dhoondl\w*|saaf\snahi|saf\snahi|nahi\saa?\s?raha|chamak\w*|tare|taare)`),
      rx(String.raw`${W}(?:dhundl\w*|dhundla\w*|dhundhla\w*|dikhai\s(?:nahi|nai|kam)|nazar\snahi\saa?\w*|dikh\s(?:nahi|nai)\s(?:raha|rha))\s`),
      rx(String.raw`(?:دھندلا|دھندلی|دھندلاہٹ|دکھائی\s(?:نہیں|کم)|نظر\s(?:نہیں|کمزور|کم)|آنکھوں\s(?:کے|اگے|آگے)\s(?:سامنے\s)?اندھیرا|اکھاں\sاگے\sہنیرا|نظر\sدھندلی)`),
    ],
  },
  {
    sign: "breathing_difficulty",
    patterns: [
      rx(String.raw`${W}(?:can.?t\sbreathe|cannot\sbreathe|short(?:ness)?\sof\sbreath|breathless\w*|difficulty\sbreathing|chest\spain|saa?ns\s(?:\S+\s){0,2}(?:nahi|nai|mushkil|ruk\w*|phool\w*|phul\w*|band|tang|uk\w*|charh\w*)|dum\sghut\w*|sans\sphool\w*)\s`),
      rx(String.raw`(?:سانس(?:\s\S+){0,2}\s(?:نہیں|مشکل|رک|پھول|بند|تنگ|چڑھ)|دم\sگھٹ|سینے\sمیں\sدرد)`),
    ],
  },
  {
    sign: "newborn_danger",
    patterns: [
      rx(String.raw`${W}(?:baby|bacha|bachay|bachi|newborn|nomolood|naumolood)\s(?:\S+\s){0,4}(?:not\s(?:feeding|sucking|drinking)|doodh\s(?:nahi|nai|ni)\s(?:pee|pi|pe)\w*|feed\s(?:nahi|nai|ni)|neela|neeli|blue|yellow|peela|peeli|zard|thanda|thandi|cold|limp|dheela|dheeli|sust)\s`),
      rx(String.raw`(?:بچہ|بچے|بچی|نومولود)(?:\s\S+){0,4}\s(?:دودھ\s(?:نہیں|نئیں)|نیلا|نیلی|پیلا|پیلی|زرد|ٹھنڈا|ٹھنڈی|سست|ڈھیلا)`),
    ],
  },
  {
    // Swelling of the face, eyes or hands: a pre-eclampsia warning sign.
    sign: "face_swelling",
    patterns: [
      rx(String.raw`${W}(?:face|facial|eyes?|eyelids?|hands?|fingers?)\s(?:\S+\s){0,3}(?:swell\w*|swollen|puff\w*|bloat\w*)\s`),
      rx(String.raw`${W}(?:swell\w*|swollen|puffy|puffiness)\s(?:\S+\s){0,3}(?:face|eyes?|eyelids?|hands?|fingers?)\s`),
      rx(String.raw`${W}(?:chehr\w*|chera|mun|munh|muh|mooh|moonh|aankh\w*|ankh\w*|akh\w*|hath\w*|haath\w*|hatth\w*|ungl\w*)\s(?:\S+\s){0,3}(?:sooj\w*|suj(?!h)\w*|souj\w*|soj\w*|phool\w*|phul\w*|swell\w*|swollen)\s`),
      rx(String.raw`${W}(?:sooj\w*|suj(?!h)\w*|sojish|sozish|soozish)\s(?:\S+\s){0,3}(?:chehr\w*|chera|mun|munh|muh|mooh|moonh|aankh\w*|ankh\w*|hath\w*|haath\w*|ungl\w*)\s`),
      rx(String.raw`(?:چہرہ|چہرے|چہرا|منہ|مونہہ|موہنہ|مونہ|آنکھیں|آنکھوں|اکھاں|ہاتھ|ہاتھوں|ہتھ|انگلیاں|انگلیوں)(?:\s\S+){0,3}\s(?:سوج\S*|سج\s|سجّ\S*|پھول\S*)`),
      rx(String.raw`(?:سوجن|سوجا|سوجی|سوجے|سوزش)(?:\s\S+){0,3}\s(?:چہرہ|چہرے|منہ|آنکھ\S*|ہاتھ\S*|ہتھ|انگلی\S*)`),
    ],
  },
];

/** Swelling elsewhere (feet, legs) is common in pregnancy: orange, for staff to check. */
const SWELLING = [
  rx(String.raw`${W}(?:swell\w*|swollen|oedema|edema|sooj\w*|suj(?!h)\w*|sojish|sozish|soojan|sujan|waram)\s`),
  rx(String.raw`(?:سوجن|سوج\S*|سوزش|ورم)`),
];

/** Small connecting words allowed between a body part and "pain" ("sar mein bohat dard"). */
const GAP = String.raw`(?:(?:mein|main|me|mai|men|vich|wich|ch|ka|ki|ke|da|di|aur|bhi|${SEV.slice(3, -1)}|میں|وچ|کا|کی|کے|دا|دی|اور|بھی)\s){0,3}`;
const HEADACHE = [
  rx(String.raw`${W}(?:headache|head\sache|head\spain|migraine)\s`),
  rx(String.raw`${W}(?:sar|sir)\s?${GAP}(?:dard|peed|peerh|phat\w*)\s`),
  rx(String.raw`${W}سر\s?${GAP}(?:درد|پیڑ|پھٹ\S*)\s`),
];
const FEVER = [
  rx(String.raw`${W}(?:fever|feverish|temperature|temp|bukhar|bukhaar|bukhār|bokhar|taap|tap\scharh\w*|jism\sgaram|garam\sjism)\s`),
  rx(String.raw`${W}(?:بخار|تاپ|جسم\sگرم)`),
];
const ABDOMINAL = [
  rx(String.raw`${W}(?:abdominal\spain|abdomen\spain|stomach\s(?:ache|pain)|tummy\s(?:ache|pain)|belly\spain|lower\sabdom\w*|marod\w*)\s`),
  rx(String.raw`${W}(?:pet|pait|dhid|dhidd|kokh|naaf)\s?${GAP}(?:dard|peed|peerh|marod\w*)\s`),
  rx(String.raw`${W}(?:پیٹ|ڈھڈ)\s?${GAP}(?:درد|پیڑ|مروڑ)\s`),
  rx(String.raw`${W}مروڑ`),
];
const LABOUR = [
  rx(String.raw`${W}(?:contractions?|labou?r\spains?|in\slabou?r|dard\sshuru|dardein|dardain|dard\s(?:aa?\s?rahe|lag\s?rahe|ho\s?rahe)|zachgi\sdard|dard\se\szeh)\s`),
  rx(String.raw`(?:درد\sشروع|دردیں|دردِ\sزہ|درد\sزہ)`),
];
/** A fever number high enough to matter: >= 101 F or >= 38.5 C. */
const FEVER_NUMBER = /(?:^|\s)(\d{2,3}(?:\.\d)?)\s?(?:f|c|°|degree\w*|ڈگری)?\s/u;

const hits = (patterns: RegExp[], t: string) => patterns.some((p) => p.test(t));
const severeNear = (patterns: RegExp[], t: string) =>
  patterns.some((p) => {
    const m = p.exec(t);
    if (!m) return false;
    const window = t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    return new RegExp(SEV, "u").test(window) || /(?:bardasht|سہا|برداشت)/u.test(window);
  });

export function detectDanger(input: string): DangerResult {
  const t = normalize(input ?? "");
  const signs = new Set<DangerSign>();
  for (const r of RULES) if (hits(r.patterns, t)) signs.add(r.sign);

  if (hits(HEADACHE, t)) signs.add(severeNear(HEADACHE, t) ? "severe_headache" : "headache");
  if (hits(ABDOMINAL, t)) signs.add(severeNear(ABDOMINAL, t) ? "severe_abdominal_pain" : "abdominal_pain");
  if (hits(FEVER, t)) {
    const n = FEVER_NUMBER.exec(t);
    const value = n ? Number(n[1]) : NaN;
    const highNumber = (value >= 101 && value <= 110) || (value >= 38.5 && value <= 43);
    signs.add(highNumber || severeNear(FEVER, t) ? "high_fever" : "fever");
  }
  if (hits(LABOUR, t)) signs.add("labour_pain");
  if (!signs.has("face_swelling") && hits(SWELLING, t)) signs.add("swelling");

  const list = [...signs];
  const severity = list.some((s) => RED.has(s)) ? "red" : list.length ? "orange" : null;
  return { severity, signs: list };
}
