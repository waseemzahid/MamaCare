"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUltrasoundWrite } from "@/lib/auth/guards";
import { sha256 } from "@/lib/auth/login-code";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { siteOrigin } from "@/lib/invites";
import { resolvePatient } from "@/lib/patient-lookup";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";
import { SHARE_DAYS } from "@/lib/ultrasound";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STUDIES = ["obstetric", "abdominal", "pelvic", "other"];

export type ShareState = { error?: string; url?: string; phone?: string | null; name?: string; expires?: string } | undefined;

function num(fd: FormData, key: string, min: number, max: number, errors: Record<string, string>, integer = false): number | null {
  const raw = text(fd, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    errors[key] = `Enter a number from ${min} to ${max}.`;
    return null;
  }
  return integer ? n : Math.round(n * 10) / 10;
}

function limited(fd: FormData, key: string, max: number, errors: Record<string, string>): string | null {
  const v = text(fd, key);
  if (v.length > max) errors[key] = `Keep this under ${max} characters.`;
  return v || null;
}

/** Reads the editable report fields. Obstetric measurements only for obstetric studies. */
function readReport(fd: FormData) {
  const errors: Record<string, string> = {};
  const today = pkToday();
  const study_type = STUDIES.includes(text(fd, "study_type")) ? text(fd, "study_type") : "obstetric";
  const scan_date = text(fd, "scan_date") || today;
  if (!DATE.test(scan_date) || scan_date > today) errors.scan_date = "Scan date cannot be in the future.";
  const obstetric = study_type === "obstetric";
  const edd = obstetric ? text(fd, "edd_by_scan") : "";
  if (edd && !DATE.test(edd)) errors.edd_by_scan = "Enter a valid date.";
  const values = {
    study_type,
    scan_date,
    referring_doctor: limited(fd, "referring_doctor", 120, errors),
    indication: limited(fd, "indication", 500, errors),
    fetus_count: obstetric ? num(fd, "fetus_count", 1, 5, errors, true) : null,
    presentation: obstetric ? limited(fd, "presentation", 40, errors) : null,
    fetal_heart_bpm: obstetric ? num(fd, "fetal_heart_bpm", 60, 240, errors, true) : null,
    bpd_mm: obstetric ? num(fd, "bpd_mm", 5, 120, errors) : null,
    hc_mm: obstetric ? num(fd, "hc_mm", 10, 400, errors) : null,
    ac_mm: obstetric ? num(fd, "ac_mm", 10, 450, errors) : null,
    fl_mm: obstetric ? num(fd, "fl_mm", 2, 90, errors) : null,
    efw_g: obstetric ? num(fd, "efw_g", 50, 6500, errors, true) : null,
    ga_weeks: obstetric ? num(fd, "ga_weeks", 4, 44, errors, true) : null,
    ga_days: obstetric ? num(fd, "ga_days", 0, 6, errors, true) : null,
    edd_by_scan: edd || null,
    placenta: obstetric ? limited(fd, "placenta", 120, errors) : null,
    liquor: obstetric ? limited(fd, "liquor", 120, errors) : null,
    findings: limited(fd, "findings", 4000, errors),
    impression: limited(fd, "impression", 2000, errors),
  };
  return { values, errors };
}

export async function createUltrasound(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUltrasoundWrite();
  const supabase = await createClient(); // RLS: own clinic, ultrasound roles only
  const who = await resolvePatient(supabase, text(fd, "person_id"), text(fd, "patient"));
  const { values, errors } = readReport(fd);
  if ("error" in who) errors.patient = who.error;
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields." };
  const personId = (who as { personId: string }).personId;

  // Obstetric scans attach to the patient's active pregnancy, if there is one.
  let pregnancy_id: string | null = null;
  if (values.study_type === "obstetric") {
    const { data: preg } = await supabase.from("pregnancies").select("id").eq("person_id", personId).eq("status", "active").maybeSingle();
    pregnancy_id = preg?.id ?? null;
  }
  const { data, error } = await supabase.from("ultrasound_reports")
    .insert({ ...values, person_id: personId, pregnancy_id }).select("id").single();
  if (error || !data) return { error: ruleErrorMessage(error) };
  revalidatePath("/dashboard/ultrasound");
  redirect(`/dashboard/ultrasound/${data.id}?saved=1`);
}

/** Saves the draft; with intent=finalize also locks it. */
export async function saveUltrasound(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUltrasoundWrite();
  const id = text(fd, "id");
  if (!UUID.test(id)) return { error: "Report not found." };
  const { values, errors } = readReport(fd);
  const finalize = fd.get("intent") === "finalize";
  if (finalize && !values.impression) errors.impression = "Write the impression before finalizing.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("ultrasound_reports")
    .update({ ...values, ...(finalize ? { status: "finalized" } : {}) })
    .eq("id", id).eq("status", "draft").select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "This report can no longer be edited." };
  revalidatePath(`/dashboard/ultrasound/${id}`);
  revalidatePath("/dashboard/ultrasound");
  if (finalize) redirect(`/dashboard/ultrasound/${id}?finalized=1`);
  return { ok: true, message: "Draft saved." };
}

export async function addUltrasoundAddendum(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUltrasoundWrite();
  const id = text(fd, "report_id");
  const note = text(fd, "note");
  if (!UUID.test(id)) return { error: "Report not found." };
  if (note.length < 2 || note.length > 2000) return { fieldErrors: { note: "Write the addendum (up to 2000 characters)." } };
  const supabase = await createClient();
  const { error } = await supabase.from("ultrasound_addenda").insert({ report_id: id, note });
  if (error) return { error: ruleErrorMessage(error) };
  revalidatePath(`/dashboard/ultrasound/${id}`);
  return { ok: true, message: "Addendum added." };
}

/**
 * Creates a fresh patient link (valid SHARE_DAYS days) and marks the report as
 * shared. Only the token's hash is stored; a new link replaces the old one.
 */
export async function shareUltrasound(_prev: ShareState, fd: FormData): Promise<ShareState> {
  await requireUltrasoundWrite();
  const id = text(fd, "id");
  if (!UUID.test(id)) return { error: "Report not found." };
  const token = randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + SHARE_DAYS * 86_400_000).toISOString();
  const supabase = await createClient();
  const { data, error } = await supabase.from("ultrasound_reports")
    .update({ status: "delivered", share_token_hash: sha256(token), share_expires_at: expires })
    .eq("id", id).neq("status", "draft")
    .select("persons(full_name, phone)").maybeSingle();
  if (error) return { error: ruleErrorMessage(error) };
  if (!data) return { error: "Finalize the report before sharing it." };
  const person = Array.isArray(data.persons) ? data.persons[0] : data.persons;
  revalidatePath(`/dashboard/ultrasound/${id}`);
  return { url: `${await siteOrigin()}/r/${token}`, phone: person?.phone ?? null, name: person?.full_name, expires };
}

/** Stops the current patient link from working. */
export async function revokeUltrasoundShare(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUltrasoundWrite();
  const id = text(fd, "id");
  if (!UUID.test(id)) return { error: "Report not found." };
  const supabase = await createClient();
  const { error } = await supabase.from("ultrasound_reports")
    .update({ share_token_hash: null, share_expires_at: null }).eq("id", id).neq("status", "draft");
  if (error) return { error: ruleErrorMessage(error) };
  revalidatePath(`/dashboard/ultrasound/${id}`);
  return { ok: true, message: "The patient link no longer works." };
}
