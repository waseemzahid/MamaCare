import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { aiConfigured, embed, generateJson, toVector } from "@/lib/ai/gemini";
import { SIGN_LABELS, type DangerSign } from "@/lib/danger";
import { gestationalAge, workingEdd } from "@/lib/pregnancy";

/**
 * AI assistant v1 (Design Document Section 5). Runs ONLY after the fixed
 * danger rules found nothing. It answers only from the clinic's own approved
 * knowledge base; when unsure it hands over to the doctor. It also acts as the
 * second danger check (layer 2). It never sees the patient's name or number.
 * `db` is the secret-key client: every query filters by clinic_id.
 */
export type AssistantResult =
  | { kind: "answer"; text: string; kbIds: string[] }
  | { kind: "handoff"; reason: string }
  | { kind: "danger"; signs: DangerSign[] };

export const AI_DISCLAIMER = "یہ آپ کے ڈاکٹر کا طبی مشورہ نہیں ہے۔\nThis is not medical advice from your doctor.";

/** Medicines, doses and diagnoses are never sent, whatever the model wrote. */
const FORBIDDEN = [
  /\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|µg|ml|iu|units?)\b/i,
  /\b(?:tablets?|tabs?|capsules?|syrup|injections?|doses?|dosage|antibiotics?|paracetamol|panadol|ibuprofen|brufen|aspirin|metformin|insulin|misoprostol|iron sucrose|folic acid)\b/i,
  /\b(?:goli|golian|dawai|dawa|dawaai|injection lagwa)\b/i,
  // JS \b does not work for Urdu letters: "not followed by another Urdu letter" instead.
  /(?:گولی|گولیاں|دوائی|دوائیں|دوا(?![؀-ۿ])|ٹیکہ لگوا|انجکشن)/u,
  /\b(?:diagnos\w*|you (?:have|are suffering from) (?:a |an )?(?:infection|diabetes|ana?emia|pre-?eclampsia|disease|condition|syndrome))\b/i,
];
export const forbiddenContent = (text: string) => FORBIDDEN.some((re) => re.test(text));

/** Signs the AI may report (critical_report comes only from the fixed limits in lab.ts). */
export const SIGN_KEYS: DangerSign[] = (Object.keys(SIGN_LABELS) as DangerSign[]).filter((s) => s !== "critical_report");
export const knownSigns = (signs: unknown): DangerSign[] => {
  const known = (Array.isArray(signs) ? signs : []).filter((s): s is DangerSign => SIGN_KEYS.includes(s as DangerSign));
  return known.length ? known : ["ai_flagged"];
};

type ModelOut = { danger: boolean; danger_signs: string[]; answer_found: boolean; used_entries: number[]; reply: string };

const SCHEMA = {
  type: "OBJECT",
  properties: {
    danger: { type: "BOOLEAN", description: "true if the message describes ANY pregnancy or newborn danger sign, even if unsure" },
    danger_signs: { type: "ARRAY", items: { type: "STRING", enum: SIGN_KEYS } },
    answer_found: { type: "BOOLEAN", description: "true only if the entries fully answer the question" },
    used_entries: { type: "ARRAY", items: { type: "INTEGER" } },
    reply: { type: "STRING" },
  },
  required: ["danger", "danger_signs", "answer_found", "used_entries", "reply"],
};

const SYSTEM = `You are the WhatsApp assistant of a maternity and child clinic in Pakistan.
Rules, in order of importance:
1. If the patient describes any danger sign (bleeding, baby moving less, leaking fluid, fits, severe headache, blurred vision, high fever, severe abdominal pain, swelling of face or hands, breathing trouble, a newborn not feeding or very sleepy, or anything that sounds urgent), set danger=true. Never call a symptom normal.
2. Answer ONLY from the numbered clinic entries given. Do not add facts that are not in them. If they do not clearly answer the question, set answer_found=false and leave reply empty.
3. Never name a medicine, dose, test result meaning or diagnosis. Never tell her to start or stop any medicine.
4. Reply in the patient's language and script (Urdu script, Roman Urdu or English), short and kind, at most 5 sentences, simple words. Do not add a disclaimer; the clinic adds it.
5. used_entries lists the entry numbers you used.`;

export async function aiEnabledFor(db: SupabaseClient, clinicId: string): Promise<boolean> {
  if (!aiConfigured()) return false;
  const { data } = await db.from("clinic_ai_settings").select("enabled").eq("clinic_id", clinicId).maybeSingle();
  return Boolean(data?.enabled);
}

export async function aiPausedFor(db: SupabaseClient, clinicId: string, phone: string): Promise<boolean> {
  const { data } = await db.from("conversation_controls").select("ai_paused").eq("clinic_id", clinicId).eq("phone", phone).maybeSingle();
  return Boolean(data?.ai_paused);
}

type Entry = { id: string; topic: string; question: string; answer_ur: string | null; answer_en: string | null };

export async function searchKb(db: SupabaseClient, clinicId: string, query: string): Promise<Entry[]> {
  let vector: string | null = null;
  try { vector = toVector(await embed(query, "RETRIEVAL_QUERY")); } catch { /* words-only search */ }
  const { data, error } = await db.rpc("kb_search", { p_clinic: clinicId, p_query: query, p_embedding: vector, p_limit: 4 });
  if (error) throw new Error(`kb_search: ${error.message}`);
  return (data ?? []) as Entry[];
}

async function pregnancyWeek(db: SupabaseClient, clinicId: string, personId: string | null): Promise<number | null> {
  if (!personId) return null;
  const { data } = await db.from("pregnancies").select("ultrasound_edd, edd_by_lmp")
    .eq("clinic_id", clinicId).eq("person_id", personId).eq("status", "active").limit(1).maybeSingle();
  const { edd } = data ? workingEdd(data) : { edd: null };
  return edd ? gestationalAge(edd).weeks : null;
}

export async function askAssistant(db: SupabaseClient, input: { clinicId: string; personId: string | null; text: string }): Promise<AssistantResult> {
  const entries = await searchKb(db, input.clinicId, input.text);
  const week = await pregnancyWeek(db, input.clinicId, input.personId);
  const prompt = [
    week != null ? `Patient context: pregnant, about week ${week}.` : "Patient context: unknown.",
    "",
    "Clinic entries (doctor-approved):",
    ...(entries.length
      ? entries.map((e, i) => `[${i + 1}] Q: ${e.question}\nA (Urdu): ${e.answer_ur ?? "-"}\nA (English): ${e.answer_en ?? "-"}`)
      : ["(none matched)"]),
    "",
    `Patient message: """${input.text.slice(0, 1500)}"""`,
  ].join("\n");

  const out = await generateJson<ModelOut>({ system: SYSTEM, prompt, schema: SCHEMA });

  if (out.danger) return { kind: "danger", signs: knownSigns(out.danger_signs) };
  const used = [...new Set((out.used_entries ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= entries.length))];
  const reply = (out.reply ?? "").trim();
  if (!out.answer_found || !entries.length || !used.length || !reply) return { kind: "handoff", reason: "not in the knowledge base" };
  if (reply.length > 1200) return { kind: "handoff", reason: "answer too long" };
  if (forbiddenContent(reply)) return { kind: "handoff", reason: "mentioned a medicine or diagnosis" };
  return { kind: "answer", text: `${reply}\n\n${AI_DISCLAIMER}`, kbIds: used.map((n) => entries[n - 1].id) };
}
