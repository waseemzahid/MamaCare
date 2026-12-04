"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireClinicAdmin, requireClinicalAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Saves a delivery in one database transaction (record_delivery): baby profiles, family links, vaccines, birth weight. */
export async function recordDelivery(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const pregnancyId = text(fd, "pregnancy_id");
  const deliveredOn = text(fd, "delivered_on");
  const time = text(fd, "delivered_at_time") || null;
  const mode = text(fd, "mode");
  const notes = text(fd, "notes");
  const errors: Record<string, string> = {};
  if (!UUID.test(pregnancyId)) return { error: "Pregnancy record not found." };
  if (!DATE.test(deliveredOn) || daysBetween(deliveredOn, pkToday()) < 0 || daysBetween(deliveredOn, pkToday()) > 60) errors.delivered_on = "Delivery date: today or in the last 60 days.";
  if (time && !/^\d{2}:\d{2}$/.test(time)) errors.delivered_at_time = "Enter a time.";
  if (!["normal", "assisted", "c_section"].includes(mode)) errors.mode = "Choose how the baby was delivered.";
  if (notes.length > 2000) errors.notes = "Keep it under 2000 characters.";

  const names = fd.getAll("baby_name").map(String);
  const sexes = fd.getAll("baby_sex").map(String);
  const weights = fd.getAll("baby_weight").map(String);
  const babies = sexes.map((sex, i) => {
    const w = weights[i]?.trim();
    const grams = w ? Math.round(Number(w)) : null;
    if (!["female", "male", "other"].includes(sex)) errors[`baby_${i}`] = "Choose the baby's sex.";
    if (w && (!Number.isFinite(grams) || grams! < 300 || grams! > 7000)) errors[`baby_${i}`] = "Birth weight in grams, 300–7000.";
    const name = names[i]?.trim().slice(0, 200) ?? "";
    if (name && name.length < 2) errors[`baby_${i}`] = "Name needs at least 2 letters.";
    return { name, sex, birth_weight_g: grams };
  });
  if (babies.length < 1 || babies.length > 4) errors.babies = "Record 1 to 4 babies.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // SECURITY INVOKER function: RLS applies to every step
  const { data, error } = await supabase.rpc("record_delivery", {
    p_pregnancy_id: pregnancyId, p_delivered_on: deliveredOn, p_time: time, p_mode: mode, p_notes: notes || null, p_babies: babies,
  });
  if (error) return { error: error.message.includes("already closed") ? "This pregnancy is already closed." : dbErrorMessage(error) };
  const ids = (data ?? []) as string[];
  revalidatePath(`/dashboard/pregnancies/${pregnancyId}`);
  revalidatePath("/dashboard/pregnancies");
  revalidatePath("/dashboard/vaccines");
  redirect(ids[0] ? `/dashboard/patients/${ids[0]}?born=1` : `/dashboard/pregnancies/${pregnancyId}`);
}

export async function markVaccineGiven(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const id = text(fd, "vaccination_id");
  const undo = fd.get("undo") === "1";
  const givenOn = undo ? null : text(fd, "given_on") || pkToday();
  const batch = text(fd, "batch_no");
  if (!UUID.test(id)) return { error: "Vaccine not found." };
  if (givenOn && (!DATE.test(givenOn) || daysBetween(givenOn, pkToday()) < 0)) return { error: "Date cannot be in the future." };
  if (batch.length > 60) return { error: "Batch number is too long." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vaccinations")
    .update({ given_on: givenOn, batch_no: undo ? null : batch || null })
    .eq("id", id)
    .select("person_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Vaccine not found." };
  revalidatePath(`/dashboard/patients/${data[0].person_id}`);
  revalidatePath("/dashboard/vaccines");
  return { ok: true, message: undo ? "Marked as not given." : "Marked as given." };
}

export async function addOptionalVaccine(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const personId = text(fd, "person_id");
  const templateId = text(fd, "template_id");
  if (!UUID.test(personId) || !UUID.test(templateId)) return { error: "Choose a vaccine." };
  const supabase = await createClient();
  const [{ data: p }, { data: t }] = await Promise.all([
    supabase.from("persons").select("id, date_of_birth").eq("id", personId).maybeSingle(),
    supabase.from("vaccine_schedule_templates").select("id, vaccine_name, dose_label, offset_days").eq("id", templateId).maybeSingle(),
  ]);
  if (!p?.date_of_birth || !t) return { error: "Choose a vaccine (the child needs a date of birth)." };
  const due = new Date(`${p.date_of_birth}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + t.offset_days);
  const { error } = await supabase.from("vaccinations").insert({
    person_id: personId, template_id: t.id, vaccine_name: t.vaccine_name, dose_label: t.dose_label,
    due_on: due.toISOString().slice(0, 10), is_optional: true,
  });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/dashboard/patients/${personId}`);
  return { ok: true, message: "Added to the schedule." };
}

export async function addGrowthRecord(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const personId = text(fd, "person_id");
  const measured = text(fd, "measured_on") || pkToday();
  const errors: Record<string, string> = {};
  const num = (k: string, min: number, max: number, label: string) => {
    const raw = text(fd, k);
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) { errors[k] = `${label}: ${min}–${max}`; return null; }
    return n;
  };
  const weight_kg = num("weight_kg", 0.3, 150, "Weight (kg)");
  const height_cm = num("height_cm", 20, 200, "Height (cm)");
  const head_cm = num("head_cm", 20, 70, "Head (cm)");
  if (!UUID.test(personId)) return { error: "Patient not found." };
  if (!DATE.test(measured) || daysBetween(measured, pkToday()) < 0) errors.measured_on = "Date cannot be in the future.";
  if (weight_kg == null && height_cm == null && head_cm == null && !Object.keys(errors).length) errors.weight_kg = "Enter at least one measurement.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { error } = await supabase.from("growth_records").insert({ person_id: personId, measured_on: measured, weight_kg, height_cm, head_cm });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/dashboard/patients/${personId}`);
  return { ok: true, message: "Measurement saved." };
}

/** Clinic Admin: add an optional private vaccine, or switch a schedule entry on/off. */
export async function saveVaccineTemplate(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "template_id");
  const supabase = await createClient();
  if (UUID.test(id)) {
    const { error } = await supabase.from("vaccine_schedule_templates").update({ is_active: fd.get("active") === "true" }).eq("id", id);
    if (error) return { error: dbErrorMessage(error) };
  } else {
    const name = text(fd, "vaccine_name");
    const dose = text(fd, "dose_label");
    const amount = Number(text(fd, "age_amount"));
    const unit = text(fd, "age_unit");
    const errors: Record<string, string> = {};
    if (name.length < 2 || name.length > 100) errors.vaccine_name = "Enter the vaccine name.";
    if (dose.length > 40) errors.dose_label = "Too long.";
    if (!Number.isInteger(amount) || amount < 0 || amount > 120) errors.age_amount = "Enter the age.";
    if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
    const offset = unit === "months" ? Math.round(amount * 30.44) : unit === "years" ? amount * 365 : amount * 7;
    const { error } = await supabase.from("vaccine_schedule_templates").insert({
      vaccine_name: name, dose_label: dose, offset_days: offset, is_optional: true, sort_order: 900,
    });
    if (error) return { error: dbErrorMessage(error) };
  }
  revalidatePath("/dashboard/settings");
  return { ok: true, message: "Schedule updated." };
}
