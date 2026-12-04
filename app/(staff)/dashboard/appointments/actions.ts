"use server";

import { revalidatePath } from "next/cache";
import { requirePatientAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { NEXT_STATUS, PURPOSE_OPTIONS } from "@/lib/appointments";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Books an appointment. "Walk-in" books it for today and checks the patient in (token assigned). */
export async function bookAppointment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const errors: Record<string, string> = {};
  const patient = text(fd, "patient");
  const personIdField = text(fd, "person_id");
  const walkIn = fd.get("walk_in") === "on";
  const today = pkToday();
  const scheduled_on = walkIn ? today : text(fd, "scheduled_on") || today;
  const scheduled_time = text(fd, "scheduled_time") || null;
  const purpose = text(fd, "purpose") || "checkup";
  const doctorId = text(fd, "doctor_id");
  const notes = text(fd, "notes");

  if (!DATE.test(scheduled_on) || daysBetween(today, scheduled_on) < 0 || daysBetween(today, scheduled_on) > 366) errors.scheduled_on = "Choose today or a date in the next 12 months.";
  if (scheduled_time && !/^\d{2}:\d{2}$/.test(scheduled_time)) errors.scheduled_time = "Enter a time.";
  if (!PURPOSE_OPTIONS.some((p) => p.value === purpose)) errors.purpose = "Choose a purpose.";
  if (notes.length > 1000) errors.notes = "Keep it under 1000 characters.";

  const supabase = await createClient(); // RLS: own clinic only
  let personId = UUID.test(personIdField) ? personIdField : "";
  if (!personId) {
    const m = patient.match(/P-?0*(\d{1,7})/i);
    if (!m) {
      // A typed full name is accepted when exactly one patient in the clinic has it (RLS: own clinic only).
      const name = patient.trim();
      const { data } = name.length >= 2
        ? await supabase.from("persons").select("id").ilike("full_name", name.replace(/[\\%_]/g, "\\$&")).limit(2)
        : { data: [] };
      if (data?.length === 1) personId = data[0].id;
      else if (data && data.length > 1) errors.patient = "More than one patient has this name. Choose from the list (e.g. P-0012).";
      else errors.patient = "Choose a patient from the list (e.g. P-0012).";
    } else {
      const { data } = await supabase.from("persons").select("id").eq("patient_no", Number(m[1])).maybeSingle();
      if (!data) errors.patient = "No patient with that number in your clinic.";
      else personId = data.id;
    }
  }
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const { data, error } = await supabase
    .from("appointments")
    .insert({
      person_id: personId,
      scheduled_on,
      scheduled_time,
      purpose,
      doctor_id: UUID.test(doctorId) ? doctorId : null,
      notes: notes || null,
      status: walkIn ? "checked_in" : "scheduled",
    })
    .select("token_no")
    .single();
  if (error || !data) return { error: dbErrorMessage(error) };
  revalidatePath("/dashboard/appointments");
  revalidatePath(`/dashboard/patients/${personId}`);
  return { ok: true, message: walkIn ? `Checked in. Token ${data.token_no}.` : "Appointment booked." };
}

export async function setAppointmentStatus(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const id = text(fd, "appointment_id");
  const to = text(fd, "to");
  if (!UUID.test(id)) return { error: "Appointment not found." };
  const supabase = await createClient();
  const { data: appt } = await supabase.from("appointments").select("status, person_id").eq("id", id).maybeSingle();
  if (!appt) return { error: "Appointment not found." };
  if (!NEXT_STATUS[appt.status]?.some((s) => s.to === to)) return { error: "That step is not possible now." };
  const { data, error } = await supabase.from("appointments").update({ status: to }).eq("id", id).eq("status", appt.status).select("token_no");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Someone else just updated this appointment. Refresh the page." };
  revalidatePath("/dashboard/appointments");
  revalidatePath(`/dashboard/patients/${appt.person_id}`);
  return { ok: true, message: to === "checked_in" ? `Token ${data[0].token_no}` : "Updated." };
}
