import "server-only";

import { redirect } from "next/navigation";
import { requireStaff, type StaffContext } from "./dal";
import type { StaffRole } from "./roles";

/** Clinic Admin with 2-step login, or redirect home. */
export async function requireClinicAdmin(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "clinic_admin") redirect("/dashboard");
  if (ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}

export const PATIENT_ROLES: StaffRole[] = ["clinic_admin", "doctor", "receptionist", "nurse"];

export async function requirePatientAccess(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!PATIENT_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  return ctx;
}

/** Clinical records (medical history, pregnancies): Clinic Admin (aal2), doctor, nurse. */
export const CLINICAL_ROLES: StaffRole[] = ["clinic_admin", "doctor", "nurse"];

export function isClinical(ctx: StaffContext): boolean {
  return CLINICAL_ROLES.includes(ctx.staff.role) && (ctx.staff.role !== "clinic_admin" || ctx.aal === "aal2");
}

export async function requireClinicalAccess(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!CLINICAL_ROLES.includes(ctx.staff.role)) redirect("/dashboard");
  if (ctx.staff.role === "clinic_admin" && ctx.aal !== "aal2") redirect("/mfa");
  return ctx;
}
