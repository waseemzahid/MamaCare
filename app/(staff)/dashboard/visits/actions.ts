"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asLabValues } from "@/lib/ai/lab";
import { requireClinicalAccess, requireKbEditor } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";
import { REPORT_MAX_BYTES, REPORT_MIME, readRx } from "@/lib/visits";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function num(fd: FormData, key: string, min: number, max: number, errors: Record<string, string>, label: string) {
  const raw = text(fd, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    errors[key] = `${label}: ${min}–${max}.`;
    return null;
  }
  return n;
}

/** Creates or updates a visit. A prescription is only accepted from a doctor or the Clinic Admin. */
export async function saveVisit(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicalAccess();
  const canPrescribe = ctx.staff.role === "doctor" || ctx.staff.role === "clinic_admin";
  const visitId = text(fd, "visit_id");
  const personId = text(fd, "person_id");
  const pregnancyId = text(fd, "pregnancy_id");
  const appointmentId = text(fd, "appointment_id");
  const errors: Record<string, string> = {};
  const today = pkToday();

  const visit_date = text(fd, "visit_date") || today;
  if (!DATE.test(visit_date) || daysBetween(visit_date, today) < 0) errors.visit_date = "Visit date cannot be in the future.";
  const bp_systolic = num(fd, "bp_systolic", 50, 260, errors, "Systolic");
  const bp_diastolic = num(fd, "bp_diastolic", 30, 160, errors, "Diastolic");
  if ((bp_systolic == null) !== (bp_diastolic == null)) errors.bp_systolic = "Enter both numbers, e.g. 120 / 80.";
  if (bp_systolic != null && bp_diastolic != null && bp_systolic <= bp_diastolic) errors.bp_systolic = "Systolic must be higher than diastolic.";
  const weight_kg = num(fd, "weight_kg", 0.5, 250, errors, "Weight (kg)");
  const hb = num(fd, "hb", 2, 25, errors, "Hb (g/dL)");
  const blood_sugar = num(fd, "blood_sugar", 20, 700, errors, "Sugar (mg/dL)");
  const sugar_type = blood_sugar != null ? text(fd, "sugar_type") || "random" : null;
  const fetal_heart_rate = num(fd, "fetal_heart_rate", 50, 220, errors, "FHR (bpm)");
  const next_visit_on = text(fd, "next_visit_on") || null;
  if (next_visit_on && (!DATE.test(next_visit_on) || daysBetween(today, next_visit_on) < 1 || daysBetween(today, next_visit_on) > 366)) {
    errors.next_visit_on = "Choose a date in the next 12 months.";
  }
  const long = (k: string, max: number) => {
    const v = text(fd, k);
    if (v.length > max) errors[k] = `Keep it under ${max} characters.`;
    return v || null;
  };
  const complaints = long("complaints", 2000);
  const notes = long("notes", 4000);
  const advice = long("advice", 2000);
  const prescription = readRx(fd);
  if (prescription.length && !canPrescribe) return { error: "Only a doctor can write a prescription." };
  if (prescription.length && text(fd, "ai_rx") && fd.get("rx_checked") !== "on") {
    return { error: "AI wrote part of this prescription. Check every medicine, then tick the box." };
  }

  if (!visitId && !UUID.test(personId)) return { error: "Patient not found." };
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const values = {
    visit_date, bp_systolic, bp_diastolic, weight_kg, hb, blood_sugar, sugar_type, fetal_heart_rate,
    complaints, notes, advice, next_visit_on,
    ...(canPrescribe ? { prescription } : {}),
  };
  const supabase = await createClient(); // RLS: clinical roles of the caller's clinic

  let id = visitId;
  let pid = personId;
  if (visitId) {
    const { data, error } = await supabase.from("visits").update(values).eq("id", visitId).select("id, person_id");
    if (error) return { error: dbErrorMessage(error) };
    if (!data?.length) return { error: "Visit not found." };
    pid = data[0].person_id;
  } else {
    const { data, error } = await supabase
      .from("visits")
      .insert({
        ...values,
        person_id: personId,
        pregnancy_id: UUID.test(pregnancyId) ? pregnancyId : null,
        appointment_id: UUID.test(appointmentId) ? appointmentId : null,
      })
      .select("id")
      .single();
    if (error || !data) return { error: dbErrorMessage(error) };
    id = data.id;
    if (UUID.test(appointmentId)) {
      await supabase.from("appointments").update({ status: "completed" }).eq("id", appointmentId);
    }
    // Book the follow-up so it appears in the calendar and gets a reminder.
    if (next_visit_on) {
      await supabase.from("appointments").insert({
        person_id: personId,
        scheduled_on: next_visit_on,
        purpose: UUID.test(pregnancyId) ? "anc_visit" : "checkup",
        notes: "Follow-up booked at visit",
      });
    }
  }
  revalidatePath(`/dashboard/patients/${pid}`);
  if (UUID.test(pregnancyId)) revalidatePath(`/dashboard/pregnancies/${pregnancyId}`);
  revalidatePath(`/dashboard/visits/${id}`);
  if (visitId) return { ok: true, message: "Visit saved." };
  redirect(`/dashboard/visits/${id}?saved=1`);
}

/** Saves report values the AI read, after the doctor compared them with the report. RLS: doctor or Clinic Admin (aal2). */
export async function saveReportValues(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireKbEditor();
  const reportId = text(fd, "report_id");
  if (!UUID.test(reportId)) return { error: "Report not found." };
  if (fd.get("checked") !== "on") return { error: "Compare every value with the report first, then tick the box." };
  let raw: unknown = null;
  try { raw = JSON.parse(String(fd.get("values") ?? "")); } catch { /* handled below */ }
  const values = asLabValues(raw);
  if (!values.length) return { error: "There are no values to save." };
  const supabase = await createClient();
  const { data: report } = await supabase.from("reports").select("person_id, visit_id, pregnancy_id").eq("id", reportId).maybeSingle();
  if (!report) return { error: "Report not found." };
  const { error } = await supabase.from("report_extractions").insert({ report_id: reportId, values });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/dashboard/patients/${report.person_id}`);
  if (report.visit_id) revalidatePath(`/dashboard/visits/${report.visit_id}`);
  if (report.pregnancy_id) revalidatePath(`/dashboard/pregnancies/${report.pregnancy_id}`);
  return { ok: true, message: "Values saved." };
}

/** Records a report after the browser uploaded the file to <clinic_id>/<person_id>/... */
export async function createReport(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicalAccess();
  const personId = text(fd, "person_id");
  const path = text(fd, "storage_path");
  const title = text(fd, "title");
  const kind = text(fd, "kind") || "lab";
  const mime = text(fd, "mime_type");
  const size = Number(text(fd, "size_bytes"));
  const reportDate = text(fd, "report_date") || null;
  const pregnancyId = text(fd, "pregnancy_id");
  const visitId = text(fd, "visit_id");
  if (!UUID.test(personId)) return { error: "Patient not found." };
  if (!path.startsWith(`${ctx.clinic.id}/${personId}/`) || path.includes("..")) return { error: "Upload failed. Please try again." };
  if (title.length < 2) return { fieldErrors: { title: "Give the report a name." }, error: "Please name the report." };
  if (!REPORT_MIME.includes(mime) || !(size > 0 && size <= REPORT_MAX_BYTES)) return { error: "Use a photo or PDF up to 10 MB." };
  if (reportDate && (!DATE.test(reportDate) || daysBetween(reportDate, pkToday()) < 0)) return { error: "Report date cannot be in the future." };
  if (!["lab", "ultrasound", "other"].includes(kind)) return { error: "Choose a report type." };

  const supabase = await createClient();
  const { error } = await supabase.from("reports").insert({
    person_id: personId, storage_path: path, title: title.slice(0, 200), kind, mime_type: mime, size_bytes: size,
    report_date: reportDate,
    pregnancy_id: UUID.test(pregnancyId) ? pregnancyId : null,
    visit_id: UUID.test(visitId) ? visitId : null,
  });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/dashboard/patients/${personId}`);
  if (UUID.test(pregnancyId)) revalidatePath(`/dashboard/pregnancies/${pregnancyId}`);
  if (UUID.test(visitId)) revalidatePath(`/dashboard/visits/${visitId}`);
  return { ok: true, message: "Report saved." };
}
