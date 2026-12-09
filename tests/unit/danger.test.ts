import { describe, expect, it } from "vitest";
import { detectDanger, type DangerSign } from "@/lib/danger";

// [message, expected severity, a sign that must be present]
const RED: [string, DangerSign][] = [
  // Bleeding
  ["I am bleeding", "bleeding"],
  ["bleedinggg since morning", "bleeding"],
  ["some spotting today", "bleeding"],
  ["blood is coming", "bleeding"],
  ["khoon aa raha hai", "bleeding"],
  ["Khoon nikal raha hai", "bleeding"],
  ["mujhe khun aya", "bleeding"],
  ["thora sa khoon aa gaya", "bleeding"],
  ["lahu wagda pya", "bleeding"],
  ["خون آ رہا ہے", "bleeding"],
  ["مجھے خون آیا ہے", "bleeding"],
  ["خون نکل رہا ہے", "bleeding"],
  ["لہو وگدا پیا اے", "bleeding"],
  // Baby moving less
  ["baby is not moving", "reduced_fetal_movement"],
  ["the baby isn't kicking since yesterday", "reduced_fetal_movement"],
  ["less fetal movement", "reduced_fetal_movement"],
  ["bacha hil nahi raha", "reduced_fetal_movement"],
  ["bachay ki harkat kam hai", "reduced_fetal_movement"],
  ["harkat band ho gayi", "reduced_fetal_movement"],
  ["bacha hilda nahi", "reduced_fetal_movement"],
  ["بچہ ہل نہیں رہا", "reduced_fetal_movement"],
  ["بچے کی حرکت کم ہے", "reduced_fetal_movement"],
  ["حرکت بند ہو گئی", "reduced_fetal_movement"],
  // Leaking fluid
  ["my water broke", "leaking_fluid"],
  ["leaking fluid", "leaking_fluid"],
  ["pani nikal raha hai", "leaking_fluid"],
  ["paani beh raha hai", "leaking_fluid"],
  ["pani aa raha hai neeche se", "leaking_fluid"],
  ["pani wagda pya", "leaking_fluid"],
  ["پانی نکل رہا ہے", "leaking_fluid"],
  ["پانی بہہ رہا ہے", "leaking_fluid"],
  ["پانی آ رہا ہے", "leaking_fluid"],
  // Seizure / unconscious
  ["she had fits", "seizure"],
  ["seizure", "seizure"],
  ["jhatke lag rahe hain", "seizure"],
  ["daura para", "seizure"],
  ["دورہ پڑا", "seizure"],
  ["جھٹکے لگ رہے ہیں", "seizure"],
  ["she fainted", "unconscious"],
  ["behosh ho gayi", "unconscious"],
  ["بے ہوش ہو گئی", "unconscious"],
  // Severe headache
  ["severe headache", "severe_headache"],
  ["very bad headache", "severe_headache"],
  ["sar mein bohat dard hai", "severe_headache"],
  ["bahut tez sar dard", "severe_headache"],
  ["sir vich bohat peed", "severe_headache"],
  ["سر میں شدید درد ہے", "severe_headache"],
  ["بہت سر درد ہے", "severe_headache"],
  // Blurred vision
  ["my vision is blurry", "blurred_vision"],
  ["blurred vision", "blurred_vision"],
  ["nazar dhundli ho gayi", "blurred_vision"],
  ["aankhon ke samne andhera", "blurred_vision"],
  ["dikhai nahi de raha", "blurred_vision"],
  ["نظر دھندلی ہے", "blurred_vision"],
  ["آنکھوں کے سامنے اندھیرا", "blurred_vision"],
  // High fever
  ["high fever", "high_fever"],
  ["fever 102", "high_fever"],
  ["bukhar 103 hai", "high_fever"],
  ["bohat tez bukhar", "high_fever"],
  ["temperature 39.2", "high_fever"],
  ["بہت تیز بخار ہے", "high_fever"],
  ["بخار 102 ہے", "high_fever"],
  ["taap bohat zyada", "high_fever"],
  // Severe abdominal pain
  ["severe abdominal pain", "severe_abdominal_pain"],
  ["pet mein bohat dard hai", "severe_abdominal_pain"],
  ["pait dard bardasht nahi ho raha", "severe_abdominal_pain"],
  ["dhid vich bohat peed", "severe_abdominal_pain"],
  ["پیٹ میں شدید درد", "severe_abdominal_pain"],
  ["ڈھڈ وچ بوہت پیڑ", "severe_abdominal_pain"],
  // Breathing / newborn
  ["I can't breathe", "breathing_difficulty"],
  ["saans nahi aa rahi", "breathing_difficulty"],
  ["سانس پھول رہی ہے", "breathing_difficulty"],
  ["baby doodh nahi pee raha", "newborn_danger"],
  ["bacha neela ho gaya", "newborn_danger"],
  // Swelling of face or hands (pre-eclampsia warning)
  ["my face is swollen", "face_swelling"],
  ["swelling on my face and hands since morning", "face_swelling"],
  ["hands and fingers are puffy", "face_swelling"],
  ["chehra sooj gaya hai", "face_swelling"],
  ["mera mun suj gaya", "face_swelling"],
  ["aankhen soojh gayi hain", "face_swelling"],
  ["haath phool gaye hain", "face_swelling"],
  ["سوجن چہرے پر ہے", "face_swelling"],
  ["میرا چہرہ سوج گیا ہے", "face_swelling"],
  ["ہتھ سج گئے نیں", "face_swelling"],
];

const ORANGE: [string, DangerSign][] = [
  ["I have a headache", "headache"],
  ["sar dard hai", "headache"],
  ["سر درد ہے", "headache"],
  ["halka bukhar hai", "fever"],
  ["fever since yesterday", "fever"],
  ["بخار ہے", "fever"],
  ["pet dard", "abdominal_pain"],
  ["stomach pain after eating", "abdominal_pain"],
  ["پیٹ میں درد ہے", "abdominal_pain"],
  ["dard shuru ho gaye", "labour_pain"],
  ["contractions started", "labour_pain"],
  ["my feet are swollen", "swelling"],
  ["pairon mein soojan hai", "swelling"],
  ["پاؤں سوج گئے ہیں", "swelling"],
];

const SAFE = [
  "Assalam o alaikum, appointment kab hai?",
  "What should I eat in the 7th month?",
  "kya main chai pi sakti hoon",
  "شکریہ ڈاکٹر صاحبہ",
  "my blood test report is ready?",
  "khoon ka test kab karwana hai",
  "doctor sahiba ka daura kab hai",
  "pani zyada peena chahiye?",
  "baby is moving well, thank you",
  "Thank you!",
  "میں کل آؤں گی",
  "hospital ka address bhej dein",
  "koi sujhao dein khane ke liye",
  "haath dhone ka tareeqa",
  "شادی میں سجی ہوئی تھی",
];

describe("danger-sign rules: red", () => {
  it.each(RED)("%s", (msg, sign) => {
    const r = detectDanger(msg);
    expect(r.severity).toBe("red");
    expect(r.signs).toContain(sign);
  });
});

describe("danger-sign rules: orange (staff should check)", () => {
  it.each(ORANGE)("%s", (msg, sign) => {
    const r = detectDanger(msg);
    expect(r.severity).toBe("orange");
    expect(r.signs).toContain(sign);
  });
});

describe("danger-sign rules: ordinary messages raise nothing", () => {
  it.each(SAFE)("%s", (msg) => {
    expect(detectDanger(msg)).toEqual({ severity: null, signs: [] });
  });
});

describe("danger-sign rules: robustness", () => {
  it("negation is not treated as safe", () => {
    expect(detectDanger("no bleeding but some pain").signs).toContain("bleeding");
  });
  it("mixed Urdu and English, punctuation and capitals", () => {
    expect(detectDanger("Doctor!!! KHOON aa raha hai, please help...").severity).toBe("red");
  });
  it("Arabic letter variants and diacritics", () => {
    expect(detectDanger("خُون آ رہا ہے").severity).toBe("red"); // with a zamma
    expect(detectDanger("بچہ ہل نهيں رہا").severity).toBe("red"); // Arabic yeh/heh
  });
  it("several signs at once", () => {
    const r = detectDanger("sar mein bohat dard aur nazar dhundli");
    expect(r.signs).toEqual(expect.arrayContaining(["severe_headache", "blurred_vision"]));
  });
  it("empty input", () => {
    expect(detectDanger("")).toEqual({ severity: null, signs: [] });
  });
});
