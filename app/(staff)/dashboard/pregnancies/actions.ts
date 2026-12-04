"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RISKS = ["low", "medium", "high"];
const CLOSE = ["delivered", "miscarriage", "terminated", "transferred"];

function count(fd: FormData, key: string, max: number, errors: Record<string, string>): number | null {
  const raw = text(fd, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > max) {
    errors[key] = `Enter a number from 0 to ${max}.`;
    return null;
  }
  return n;
}

function readPregnancy(fd: FormData) {
  const errors: Record<string, string> = {};
  const today = pkToday();
  const lmp = text(fd, "lmp");
  const usEdd = text(fd, "ultrasound_edd");
  const usScan = text(fd, "ultrasound_scan_date");
  const risk_level = text(fd, "risk_level") || "low";
  const risk_notes = text(fd, "risk_notes");
  const notes = text(fd, "notes");

  if (lmp) {
    if (!DATE.test(lmp) || daysBetween(lmp, today) < 0) errors.lmp = "LMP cannot be in the future.";
    else if (daysBetween(lmp, today) > 310) errors.lmp = "LMP is more than 44 weeks ago. Check the date.";
  }
  if (usEdd) {
    const d = DATE.test(usEdd) ? daysBetween(today, usEdd) : NaN;
    if (Number.isNaN(d) || d < -30 || d > 300) errors.ultrasound_edd = "Ultrasound EDD should be within the next 40 weeks.";
  }
  if (usScan && (!DATE.test(usScan) || daysBetween(usScan, today) < 0)) errors.ultrasound_scan_date = "Scan date cannot be in the future.";
  if (!lmp && !usEdd) errors.lmp = "Enter the LMP, or an ultrasound EDD if the LMP is not known.";

  const gravida = count(fd, "gravida", 30, errors);
  const para = count(fd, "para", 30, errors);
  const miscarriages = count(fd, "miscarriages", 30, errors) ?? 0;
  const c_sections = count(fd, "c_sections", 15, errors) ?? 0;
  if (gravida === 0) errors.gravida = "Gravida includes this pregnancy, so it is at least 1.";
  if (gravida && (para ?? 0) + miscarriages > gravida - 1) errors.para = "Para + miscarriages cannot exceed gravida − 1.";
  if (!RISKS.includes(risk_level)) errors.risk_level = "Choose a risk level.";
  if (risk_notes.length > 1000) errors.risk_notes = "Keep it under 1000 characters.";
  if (notes.length > 2000) errors.notes = "Keep it under 2000 characters.";

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    values: {
      lmp: lmp || null,
      ultrasound_edd: usEdd || null,
      ultrasound_scan_date: usScan || null,
      gravida,
      para,
      miscarriages,
      c_sections,
      previous_twins: fd.get("previous_twins") === "on",
      risk_level,
      risk_notes: risk_notes || null,
      notes: notes || null,
    },
  };
}

export async function createPregnancy(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const personId = text(fd, "person_id");
  const { values, errors } = readPregnancy(fd);
  if (!UUID.test(personId)) errors.person_id = "Choose a patient.";
  if (!values || Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // RLS: clinical roles of the caller's clinic only
  const { data, error } = await supabase.from("pregnancies").insert({ ...values, person_id: personId }).select("id").single();
  if (error || !data) return { error: dbErrorMessage(error) };
  revalidatePath("/dashboard/pregnancies");
  revalidatePath(`/dashboard/patients/${personId}`);
  redirect(`/dashboard/pregnancies/${data.id}?created=1`);
}

export async function updatePregnancy(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const id = text(fd, "pregnancy_id");
  if (!UUID.test(id)) return { error: "Pregnancy record not found." };
  const { values, errors } = readPregnancy(fd);
  if (!values) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("pregnancies").update(values).eq("id", id).select("id, person_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Pregnancy record not found." };
  revalidatePath(`/dashboard/pregnancies/${id}`);
  revalidatePath("/dashboard/pregnancies");
  revalidatePath(`/dashboard/patients/${data[0].person_id}`);
  return { ok: true, message: "Saved." };
}

export async function closePregnancy(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const id = text(fd, "pregnancy_id");
  const status = text(fd, "status");
  const endedOn = text(fd, "ended_on") || pkToday();
  if (!UUID.test(id)) return { error: "Pregnancy record not found." };
  if (!CLOSE.includes(status)) return { fieldErrors: { status: "Choose an outcome." }, error: "Please choose an outcome." };
  if (!DATE.test(endedOn) || daysBetween(endedOn, pkToday()) < 0) return { fieldErrors: { ended_on: "Date cannot be in the future." }, error: "Please check the date." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pregnancies")
    .update({ status, ended_on: endedOn })
    .eq("id", id)
    .eq("status", "active")
    .select("id, person_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "This record is already closed." };
  revalidatePath(`/dashboard/pregnancies/${id}`);
  revalidatePath("/dashboard/pregnancies");
  revalidatePath(`/dashboard/patients/${data[0].person_id}`);
  return { ok: true, message: "Pregnancy record closed." };
}
