"use server";

import { revalidatePath } from "next/cache";
import { requireKbEditor } from "@/lib/auth/guards";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { aiConfigured, embed, toVector } from "@/lib/ai/gemini";
import { STARTER_KB } from "@/lib/ai/starter-kb";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOPICS = ["diet", "symptoms", "dos_donts", "appointments", "baby_care", "vaccines", "general"];

/** Embedding for search by meaning (best effort; words-only search works without it). */
async function refreshEmbedding(clinicId: string, id: string) {
  if (!aiConfigured()) return;
  const admin = createAdminClient(); // filtered by clinic_id
  const { data: e } = await admin.from("kb_entries").select("question, answer_ur, answer_en").eq("id", id).eq("clinic_id", clinicId).maybeSingle();
  if (!e) return;
  try {
    const v = await embed([e.question, e.answer_en, e.answer_ur].filter(Boolean).join("\n"), "RETRIEVAL_DOCUMENT");
    await admin.from("kb_entries").update({ embedding: toVector(v) }).eq("id", id).eq("clinic_id", clinicId);
  } catch (err) {
    console.error("[ai] embedding failed:", err instanceof Error ? err.message : "unknown");
  }
}

/** Add or edit an entry (RLS: own clinic, Clinic Admin or doctor). The database decides approval. */
export async function saveKbEntry(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireKbEditor();
  const id = text(fd, "id");
  const topic = text(fd, "topic");
  const question = text(fd, "question").slice(0, 500);
  const answer_ur = text(fd, "answer_ur").slice(0, 2000) || null;
  const answer_en = text(fd, "answer_en").slice(0, 2000) || null;
  const approve = fd.get("approve") === "on" && ctx.staff.role === "doctor";
  const errors: Record<string, string> = {};
  if (!TOPICS.includes(topic)) errors.topic = "Choose a topic.";
  if (question.length < 3) errors.question = "Write the patient's question.";
  if (!answer_ur && !answer_en) errors.answer_ur = "Write the answer in Urdu, English or both.";
  if (Object.keys(errors).length) return { fieldErrors: errors };

  const supabase = await createClient();
  const values = { topic, question, answer_ur, answer_en, ...(approve ? { status: "approved" } : {}) };
  let entryId = id;
  if (id) {
    if (!UUID.test(id)) return { error: "Entry not found." };
    const { data, error } = await supabase.from("kb_entries").update(values).eq("id", id).select("id, status");
    if (error) return { error: ruleErrorMessage(error) };
    if (!data?.length) return { error: "Entry not found." };
  } else {
    const { data, error } = await supabase.from("kb_entries").insert({ ...values, clinic_id: ctx.clinic.id }).select("id").single();
    if (error || !data) return { error: ruleErrorMessage(error) };
    entryId = data.id;
  }
  await refreshEmbedding(ctx.clinic.id, entryId);
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: approve ? "Saved and approved." : ctx.staff.role === "doctor" ? "Saved as draft." : "Saved. A doctor must approve it before the AI uses it." };
}

/** Approve (doctor only, checked by the database), back to draft, retire or restore. */
export async function setKbStatus(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireKbEditor();
  const id = text(fd, "id");
  const status = text(fd, "status");
  if (!UUID.test(id) || !["approved", "draft", "retired"].includes(status)) return { error: "Entry not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("kb_entries").update({ status }).eq("id", id).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Entry not found." };
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: status === "approved" ? "Approved. The AI can use it now." : status === "retired" ? "Retired. The AI no longer uses it." : "Moved to drafts." };
}

/** Adds the starter entries as drafts (skips questions the clinic already has). */
export async function addStarterEntries(): Promise<ActionState> {
  const ctx = await requireKbEditor();
  const supabase = await createClient();
  const { data: have } = await supabase.from("kb_entries").select("question");
  const known = new Set((have ?? []).map((e) => e.question));
  const rows = STARTER_KB.filter((e) => !known.has(e.question)).map((e) => ({ ...e, clinic_id: ctx.clinic.id }));
  if (!rows.length) return { ok: true, message: "The starter entries are already in your list." };
  const { data, error } = await supabase.from("kb_entries").insert(rows).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  for (const r of data ?? []) await refreshEmbedding(ctx.clinic.id, r.id);
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: `${rows.length} starter entries added as drafts. A doctor must read and approve each one.` };
}

/** Switches a doctor's recording off (doctor or Clinic Admin). A recording is never switched back on; record a new one. */
export async function removeVoiceClip(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireKbEditor();
  const id = text(fd, "id");
  if (!UUID.test(id)) return { error: "Recording not found." };
  const { data, error } = await (await createClient()).from("voice_clips").update({ active: false }).eq("id", id).select("id");
  if (error || !data?.length) return { error: "Recording not found." };
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: "Recording removed." };
}

/** Clinic Admin turns the AI tools for doctors on or off (RLS: Clinic Admin, aal2). */
export async function setDoctorTools(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireKbEditor();
  if (ctx.staff.role !== "clinic_admin") return { error: "Only the Clinic Admin can turn the doctor tools on or off." };
  const doctor_tools = text(fd, "enabled") === "true";
  const { error } = await (await createClient()).from("clinic_ai_settings").upsert({ clinic_id: ctx.clinic.id, doctor_tools }, { onConflict: "clinic_id" });
  if (error) return { error: ruleErrorMessage(error) };
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: doctor_tools ? "The AI tools for doctors are on." : "The AI tools for doctors are off." };
}

/** Clinic Admin turns the assistant on or off (RLS: Clinic Admin, aal2). */
export async function setAiEnabled(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireKbEditor();
  if (ctx.staff.role !== "clinic_admin") return { error: "Only the Clinic Admin can turn the assistant on or off." };
  const enabled = text(fd, "enabled") === "true";
  const supabase = await createClient();
  if (enabled) {
    const { count } = await supabase.from("kb_entries").select("id", { count: "exact", head: true }).eq("status", "approved");
    if (!count) return { error: "Approve at least one answer first. The AI only answers from approved entries." };
  }
  const { error } = await supabase.from("clinic_ai_settings").upsert({ clinic_id: ctx.clinic.id, enabled }, { onConflict: "clinic_id" });
  if (error) return { error: ruleErrorMessage(error) };
  revalidatePath("/dashboard/knowledge");
  return { ok: true, message: enabled ? "The AI assistant is on." : "The AI assistant is off. Patients get the automatic acknowledgement." };
}
