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
