"use server";

import { revalidatePath } from "next/cache";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { patientNo } from "@/lib/patients";
import { STAGES, STAGE_LABEL, epdsResult, stageMessage, type DeliveryStage } from "@/lib/postnatal";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";
import { connectionFor } from "@/lib/wa/connection";
import { TEMPLATES, sendAndLog } from "@/lib/wa/send";
import { whatsappUrl } from "@/lib/whatsapp";

const UUID = /^[0-9a-f-]{36}$/i;
const MOOD_ROLES = ["clinic_admin", "doctor", "nurse"];
const REVIEW_ROLES = ["clinic_admin", "doctor"];

const refresh = (pregnancyId: string) => {
  revalidatePath(`/dashboard/postnatal/${pregnancyId}`);
  revalidatePath(`/dashboard/pregnancies/${pregnancyId}`);
  revalidatePath("/dashboard/postnatal");
  revalidatePath("/dashboard");
};

// ---------------------------------------------------------------------------
// Live delivery updates
// ---------------------------------------------------------------------------
type Contact = { id: string; full_name: string; phone: string | null; whatsapp_opt_in: boolean };

/** Family members the mother allowed to receive delivery updates (RLS: this clinic only). */
async function deliveryContacts(motherId: string): Promise<Contact[]> {
  const supabase = await createClient();
  const { data: consents } = await supabase.from("consents").select("grantee_id")
    .eq("person_id", motherId).eq("scope", "delivery_updates").eq("granted", true);
  const ids = (consents ?? []).map((c) => c.grantee_id as string);
  if (!ids.length) return [];
  const { data } = await supabase.from("persons").select("id, full_name, phone, whatsapp_opt_in").in("id", ids);
  return (data ?? []) as Contact[];
}

/**
 * Saves a preset update and tells the family members the mother allowed
 * (consent scope delivery_updates). With the clinic's WhatsApp connected, it goes
 * automatically to those who agreed to WhatsApp messages; everyone else gets a
 * ready "Send on WhatsApp" link for the clinic phone.
 */
export async function sendDeliveryUpdate(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicalAccess();
  const pregnancyId = text(fd, "pregnancy_id");
  const stage = text(fd, "stage") as DeliveryStage;
  if (!UUID.test(pregnancyId) || !STAGES.includes(stage)) return { error: "Choose an update to send." };
  const supabase = await createClient();

  // RLS: only this clinic's pregnancy, only for clinical staff.
  const { data: preg } = await supabase.from("pregnancies").select("id, person_id, persons(full_name)").eq("id", pregnancyId).maybeSingle();
  if (!preg) return { error: "Pregnancy not found." };
  const mother = (Array.isArray(preg.persons) ? preg.persons[0] : preg.persons) as { full_name: string } | null;

  const contacts = await deliveryContacts(preg.person_id);
  if (contacts.length === 0) return { error: "She has not chosen anyone to receive delivery updates. Add it on her profile under Consent." };

  const { data: update, error } = await supabase.from("delivery_updates")
    .insert({ pregnancy_id: preg.id, mother_id: preg.person_id, stage }).select("id").single();
  if (error || !update) return { error: ruleErrorMessage(error) };

  const message = stageMessage(stage, mother?.full_name ?? "", ctx.clinic.name);
  const admin = createAdminClient();
  const connection = await connectionFor(admin, ctx.clinic.id);
  let sent = 0;
  const links: { name: string; url: string }[] = [];
  for (const p of contacts) {
    if (!p.phone) continue;
    if (connection && p.whatsapp_opt_in) {
      // Secret-key client: sendAndLog filters every query by clinic_id.
      const r = await sendAndLog(admin, {
        clinicId: ctx.clinic.id, connection, to: p.phone, personId: p.id, source: "delivery_update",
        template: { name: TEMPLATES.deliveryUpdate(), params: [message] }, deliveryUpdateId: update.id, sentBy: ctx.userId,
      });
      if (r.status === "sent") { sent++; continue; }
    }
    links.push({ name: p.full_name, url: whatsappUrl(p.phone, message) });
  }
  const noPhone = contacts.filter((p) => !p.phone).length;
  refresh(preg.id);
  const parts = [`"${STAGE_LABEL[stage]}" saved.`];
  if (sent) parts.push(`Sent on WhatsApp to ${sent}.`);
  if (links.length) parts.push("Send the rest from the clinic phone:");
  if (noPhone) parts.push(`${noPhone} without a mobile number.`);
  return { ok: true, message: parts.join(" "), links };
}

// ---------------------------------------------------------------------------
// Postnatal visits
// ---------------------------------------------------------------------------
const CONTACTS = ["day1", "day3", "week2", "week6", "other"];
const pick = (fd: FormData, k: string, allowed: string[]) => { const v = text(fd, k); return allowed.includes(v) ? v : null; };
function num(fd: FormData, k: string, min: number, max: number, errors: Record<string, string>, msg: string): number | null {
  const raw = text(fd, k);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) { errors[k] = msg; return null; }
  return n;
}

export async function addPostnatalVisit(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const pregnancyId = text(fd, "pregnancy_id");
  if (!UUID.test(pregnancyId)) return { error: "Delivery not found." };
  const supabase = await createClient();
  const { data: preg } = await supabase.from("pregnancies").select("id, person_id, status").eq("id", pregnancyId).maybeSingle();
  if (!preg || preg.status !== "delivered") return { error: "Delivery not found." };

  const errors: Record<string, string> = {};
  const visitDate = text(fd, "visit_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) errors.visit_date = "Enter the visit date.";
  const contact = pick(fd, "contact", CONTACTS);
  if (!contact) errors.contact = "Choose which check-up this is.";
  const sys = num(fd, "bp_systolic", 50, 260, errors, "Systolic must be 50-260.");
  const dia = num(fd, "bp_diastolic", 30, 180, errors, "Diastolic must be 30-180.");
  if ((sys == null) !== (dia == null) && !errors.bp_systolic && !errors.bp_diastolic) errors.bp_systolic = "Enter both BP numbers.";
  const pulse = num(fd, "pulse", 30, 220, errors, "Pulse must be 30-220.");
  const temp = num(fd, "temperature_c", 33, 43, errors, "Temperature must be 33-43 °C.");
  const hb = num(fd, "hb", 2, 20, errors, "Hb must be 2-20 g/dL.");
  const notes = text(fd, "notes");
  if (notes.length > 2000) errors.notes = "Keep notes under 2,000 characters.";
  if (Object.keys(errors).length) return { fieldErrors: errors };

  const fpConsent = fd.get("fp_consent") === "on";
  const { error } = await supabase.from("postnatal_visits").insert({
    pregnancy_id: preg.id, mother_id: preg.person_id, visit_date: visitDate, contact,
    bp_systolic: sys, bp_diastolic: dia, pulse, temperature_c: temp, hb,
    bleeding: pick(fd, "bleeding", ["normal", "heavy", "foul_smelling", "stopped"]),
    wound: pick(fd, "wound", ["not_applicable", "healing", "red_or_discharge", "opened"]),
    breastfeeding: pick(fd, "breastfeeding", ["exclusive", "mixed", "formula", "not_feeding"]),
    breast_problem: pick(fd, "breast_problem", ["none", "sore_nipples", "engorgement", "mastitis"]),
    feeding_advice: fd.get("feeding_advice") === "on",
    fp_consent: fpConsent,
    fp_method: fpConsent ? pick(fd, "fp_method", ["undecided", "condom", "pills", "injection", "iud", "implant", "lam", "tubal_ligation", "other"]) : null,
    notes: notes || null,
  });
  if (error) return { error: ruleErrorMessage(error) };
  refresh(preg.id);
  return { ok: true, message: "Postnatal visit saved." };
}

// ---------------------------------------------------------------------------
// Depression screening (EPDS)
// ---------------------------------------------------------------------------
export async function saveMoodScreening(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicalAccess();
  if (!MOOD_ROLES.includes(ctx.staff.role)) return { error: "Only a doctor or nurse can record a mood screening." };
  const personId = text(fd, "person_id");
  const pregnancyId = text(fd, "pregnancy_id");
  if (!UUID.test(personId)) return { error: "Patient not found." };
  const answers: number[] = [];
  const errors: Record<string, string> = {};
  for (let i = 1; i <= 10; i++) {
    const v = text(fd, `q${i}`);
    if (!/^[0-3]$/.test(v)) errors[`q${i}`] = "Choose an answer.";
    else answers.push(Number(v));
  }
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Answer all 10 questions." };
  const notes = text(fd, "notes").slice(0, 1000);
  const result = epdsResult(answers);

  const supabase = await createClient();
  const { data: row, error } = await supabase.from("mood_screenings")
    .insert({ person_id: personId, pregnancy_id: UUID.test(pregnancyId) ? pregnancyId : null, answers, notes: notes || null })
    .select("id, score, level, review_status, persons(patient_no)").single();
  if (error || !row) return { error: ruleErrorMessage(error) };

  // High or urgent: alert the staff numbers set up for red alerts. No details on
  // WhatsApp, only the patient number and that a doctor must review it.
  let alerted = 0;
  if (result.level === "high" || result.level === "urgent") {
    const p = (Array.isArray(row.persons) ? row.persons[0] : row.persons) as { patient_no: number } | null;
    const admin = createAdminClient();
    const connection = await connectionFor(admin, ctx.clinic.id);
    if (connection) {
      const { data: staff } = await admin.from("staff").select("alert_whatsapp")
        .eq("clinic_id", ctx.clinic.id).in("role", REVIEW_ROLES).not("alert_whatsapp", "is", null);
      for (const to of [...new Set((staff ?? []).map((s) => s.alert_whatsapp as string))]) {
        const r = await sendAndLog(admin, {
          clinicId: ctx.clinic.id, connection, to, source: "staff_alert",
          template: {
            name: TEMPLATES.staffAlert(),
            params: [p ? patientNo(p.patient_no) : "A patient", result.level === "urgent" ? "a postnatal screening that needs a doctor now" : "a postnatal screening that needs a doctor today", ctx.clinic.name],
          },
        });
        if (r.status === "sent") alerted++;
      }
    }
  }
  if (UUID.test(pregnancyId)) refresh(pregnancyId);
  revalidatePath(`/dashboard/patients/${personId}`);
  return {
    ok: true,
    message: `Score ${result.score}.${row.review_status === "open" ? " A doctor must review it." : ""}${alerted ? ` Alert sent to ${alerted} on WhatsApp.` : ""}`,
  };
}

export async function reviewMoodScreening(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicalAccess();
  if (!REVIEW_ROLES.includes(ctx.staff.role)) return { error: "Only a doctor can close the review." };
  const id = text(fd, "screening_id");
  const pregnancyId = text(fd, "pregnancy_id");
  const note = text(fd, "review_note");
  if (!UUID.test(id)) return { error: "Screening not found." };
  if (note.length < 3) return { fieldErrors: { review_note: "Write what was done (e.g. talked with her, referred, follow-up date)." } };
  const { data, error } = await (await createClient()).from("mood_screenings")
    .update({ review_status: "reviewed", review_note: note.slice(0, 1000) }).eq("id", id).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Screening not found." };
  if (UUID.test(pregnancyId)) refresh(pregnancyId);
  return { ok: true, message: "Review saved." };
}
