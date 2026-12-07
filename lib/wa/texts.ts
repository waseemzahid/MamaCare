/**
 * Fixed WhatsApp texts sent automatically (no AI). Urdu first, then English.
 * Never call a symptom "normal" and never suggest a medicine (Section 5).
 */
import { SIGN_LABELS, type DangerSign } from "@/lib/danger";

const callLine = (clinic: string, phone: string | null) => (phone ? `${clinic}: ${phone}` : clinic);

export function dangerReply(clinic: string, phone: string | null): string {
  return [
    "⚠️ یہ خطرے کی علامت ہو سکتی ہے۔ فوراً قریبی ہسپتال جائیں یا کلینک کو کال کریں۔ ہم نے ڈاکٹر کو اطلاع دے دی ہے۔",
    `⚠️ This may be a danger sign. Go to the nearest hospital now or call the clinic. We have informed the doctor.`,
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

export function orangeReply(clinic: string, phone: string | null): string {
  return [
    "شکریہ۔ ہم نے کلینک کی ٹیم کو اطلاع دے دی ہے، وہ آپ سے رابطہ کریں گے۔ اگر خون آئے، شدید درد ہو، دورہ پڑے، پانی نکلے یا بچے کی حرکت کم ہو تو فوراً ہسپتال جائیں۔",
    "Thank you. We have told the clinic team and they will contact you. If you have bleeding, severe pain, fits, leaking water or the baby moves less, go to hospital immediately.",
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

export function autoReply(clinic: string, phone: string | null): string {
  return [
    `آپ کا پیغام ${clinic} کو مل گیا ہے۔ کلینک کی ٹیم اوقاتِ کار میں جواب دے گی۔ ایمرجنسی میں (خون آنا، شدید درد، دورہ، پانی نکلنا، بچے کی حرکت کم ہونا) فوراً قریبی ہسپتال جائیں۔`,
    `Your message has reached ${clinic}. The clinic team will reply during clinic hours. In an emergency (bleeding, severe pain, fits, leaking water, baby moving less) go to the nearest hospital now.`,
    `📞 ${callLine(clinic, phone)}`,
    "یہ خودکار پیغام ہے۔",
    "This is an automatic message.",
  ].join("\n\n");
}

/** The AI could not answer from the approved knowledge base (Section 5: "I am informing the doctor"). */
export function handoffReply(clinic: string, phone: string | null): string {
  return [
    "شکریہ۔ ہم آپ کا سوال ڈاکٹر تک پہنچا رہے ہیں، کلینک کی ٹیم جلد جواب دے گی۔ ایمرجنسی میں فوراً قریبی ہسپتال جائیں۔",
    "Thank you. I am informing the doctor, and the clinic team will reply soon. In an emergency go to the nearest hospital now.",
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

/** AI on, but the voice note, photo or file could not be understood. Staff see it under Needs doctor. */
export function unclearReply(clinic: string, phone: string | null): string {
  return [
    "معذرت، آپ کا پیغام ٹھیک سے سمجھ نہیں آیا۔ ہم ڈاکٹر کو اطلاع دے رہے ہیں۔ ہو سکے تو لکھ کر بھیجیں یا کلینک کو کال کریں۔ ایمرجنسی میں (خون آنا، شدید درد، دورہ، پانی نکلنا، بچے کی حرکت کم ہونا) فوراً قریبی ہسپتال جائیں۔",
    "Sorry, your message was not clear. I am informing the doctor. If you can, please type it or call the clinic. In an emergency (bleeding, severe pain, fits, leaking water, baby moving less) go to the nearest hospital now.",
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

/** AI off: the voice note is saved and staff listen to it. */
export function voiceSavedReply(clinic: string, phone: string | null): string {
  return [
    "آپ کا آواز والا پیغام مل گیا ہے۔ کلینک کی ٹیم اوقاتِ کار میں سنے گی۔ ایمرجنسی ہو تو انتظار نہ کریں، فوراً قریبی ہسپتال جائیں یا کلینک کو کال کریں۔",
    "We received your voice note. The clinic team will listen to it during clinic hours. In an emergency do not wait: go to the nearest hospital now or call the clinic.",
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

export function voiceReply(clinic: string, phone: string | null): string {
  return [
    "معذرت، آپ کا آواز والا پیغام نہیں کھل سکا۔ براہِ کرم لکھ کر بھیجیں یا کلینک کو کال کریں۔ ایمرجنسی میں فوراً قریبی ہسپتال جائیں۔",
    "Sorry, we could not open your voice note. Please type your message or call the clinic. In an emergency go to the nearest hospital now.",
    `📞 ${callLine(clinic, phone)}`,
  ].join("\n\n");
}

export const stopReply =
  "آپ کو اب خودکار یاد دہانیاں نہیں بھیجی جائیں گی۔ دوبارہ شروع کرنے کے لیے START لکھیں۔\n\nYou will no longer receive automatic reminders. Send START to turn them back on.";
export const startReply =
  "یاد دہانیاں دوبارہ شروع کر دی گئی ہیں۔ بند کرنے کے لیے STOP لکھیں۔\n\nReminders are on again. Send STOP to turn them off.";

const STOP = /^(?:stop|unsubscribe|band\s?karo|band\s?kar\s?dein|بند|بند\s?کرو|بند\s?کریں)$/iu;
const START = /^(?:start|subscribe|shuru|shuru\s?karo|شروع|شروع\s?کرو|شروع\s?کریں)$/iu;

/** "stop" / "start" when the whole message is only that keyword. */
export function optKeyword(text: string): "stop" | "start" | null {
  const t = text.trim().replace(/[.!؟?]+$/u, "");
  if (STOP.test(t)) return "stop";
  if (START.test(t)) return "start";
  return null;
}

export function signsText(signs: readonly string[]): string {
  return signs.map((s) => SIGN_LABELS[s as DangerSign] ?? s).join(", ");
}

/**
 * Plain-text wording of our Meta templates, for providers without templates
 * (WasenderAPI). Params are in the same order as the Meta template.
 */
export function templateText(t: { name: string; params: string[] }): string {
  if (t.name === (process.env.WHATSAPP_TEMPLATE_STAFF_ALERT || "mamacare_staff_alert")) {
    const [who, signs, clinic] = t.params;
    return [
      `🚨 خطرے کی علامت: ${who}۔ علامات: ${signs}۔ فوراً رابطہ کریں۔`,
      `🚨 Danger alert (${clinic}): ${who}. Signs: ${signs}. Please contact her now and open MamaCare > Alerts.`,
    ].join("\n\n");
  }
  return t.params.join("\n\n"); // reminder: the reminder text itself
}
