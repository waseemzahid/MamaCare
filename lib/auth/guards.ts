import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireStaff, type StaffContext } from "./dal";
import type { StaffRole } from "./roles";

/** Clinic Admin whose sign-in passed the emailed code, or redirect. */
export async function requireClinicAdmin(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "clinic_admin") redirect("/dashboard");
  if (ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

export const PATIENT_ROLES: StaffRole[] = ["clinic_admin", "doctor", "receptionist", "nurse", "sonographer", "assistant", "cashier"];

export async function requirePatientAccess(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!PATIENT_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  return ctx;
}

/** Clinical records (medical history, pregnancies): Clinic Admin (aal2), doctor, nurse. */
export const CLINICAL_ROLES: StaffRole[] = ["clinic_admin", "doctor", "nurse", "sonographer", "assistant"];

export function isClinical(ctx: StaffContext): boolean {
  return CLINICAL_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || ctx.aal === "aal2");
}

export async function requireClinicalAccess(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!CLINICAL_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

/** Billing (Week 9): receptionist and Clinic Admin (aal2). The plan is checked separately (clinicHasPro). */
export const BILLING_ROLES: StaffRole[] = ["clinic_admin", "receptionist", "cashier"];

export async function requireBilling(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!BILLING_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

/** Dispensary (Week 10): dispenser and Clinic Admin (aal2). */
export const DISPENSARY_ROLES: StaffRole[] = ["clinic_admin", "dispenser", "pharmacist"];

export async function requireDispensary(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!DISPENSARY_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

export function isAdmin(ctx: StaffContext): boolean {
  return ctx.staff.role === "clinic_admin" && ctx.aal === "aal2";
}

/** Whether the caller's clinic is on a plan with billing, dispensary and reports (Pro/Premium). */
export const clinicHasPro = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_clinic_features");
  return Boolean((data as { pro?: boolean } | null)?.pro);
});

/** Reports (Week 11): Clinic Admin (aal2) and doctor. Receptionists never see reports. */
export const REPORT_ROLES: StaffRole[] = ["clinic_admin", "doctor"];

export async function requireReports(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!REPORT_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

/** Ultrasound reports: entered by doctor, sonographer, assistant or Clinic Admin (aal2). Nurses read only. */
export const ULTRASOUND_WRITE_ROLES: StaffRole[] = ["clinic_admin", "doctor", "sonographer", "assistant"];
export const ULTRASOUND_FINALIZE_ROLES: StaffRole[] = ["clinic_admin", "doctor", "sonographer"];

export async function requireUltrasoundWrite(): Promise<StaffContext> {
  const ctx = await requireClinicalAccess();
  if (!ULTRASOUND_WRITE_ROLES.includes(ctx.staff.role)) redirect("/dashboard/ultrasound");
  return ctx;
}

/** WhatsApp inbox and danger alerts (Weeks 13-14): the roles that talk to patients. */
export const MESSAGE_ROLES: StaffRole[] = ["clinic_admin", "doctor", "receptionist", "nurse", "assistant"];

export async function requireMessaging(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!MESSAGE_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

/** AI tools for doctors (Week 17): doctor or Clinic Admin (aal2), and switched on by the Clinic Admin. The API routes check again. */
export const doctorToolsOn = cache(async (): Promise<boolean> => {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "doctor" && !isAdmin(ctx)) return false;
  const { data } = await (await createClient()).from("clinic_ai_settings").select("doctor_tools").maybeSingle();
  return Boolean(data?.doctor_tools);
});

/** Knowledge base editors (Section 5): Clinic Admin (aal2) and doctors. Only doctors approve (enforced in the database). */
export const KB_ROLES: StaffRole[] = ["clinic_admin", "doctor"];

export async function requireKbEditor(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!KB_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}
