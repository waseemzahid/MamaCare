export const STAFF_ROLES = [
  "clinic_admin",
  "doctor",
  "receptionist",
  "nurse",
  "dispenser",
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  clinic_admin: "Clinic Admin (Owner)",
  doctor: "Doctor",
  receptionist: "Receptionist",
  nurse: "Nurse",
  dispenser: "Dispenser",
};

/** Roles that must complete 2-step login (TOTP) before using the app. */
export const MFA_REQUIRED_ROLES: readonly StaffRole[] = ["clinic_admin"];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

type NavItem = { label: string; href?: string; week: number };

const TODAY: NavItem = { label: "Today", href: "/dashboard", week: 1 };
const PATIENTS: NavItem = { label: "Patients", href: "/dashboard/patients", week: 2 };
const PREGNANCIES: NavItem = { label: "Pregnancies", href: "/dashboard/pregnancies", week: 4 };
const APPOINTMENTS: NavItem = { label: "Appointments", href: "/dashboard/appointments", week: 6 };
const VACCINES: NavItem = { label: "Vaccines", href: "/dashboard/vaccines", week: 7 };
const REMINDERS: NavItem = { label: "Reminders", href: "/dashboard/reminders", week: 8 };
const BILLING: NavItem = { label: "Billing", href: "/dashboard/billing", week: 9 };
const DISPENSARY: NavItem = { label: "Dispensary", href: "/dashboard/dispensary", week: 10 };
const REPORTS: NavItem = { label: "Reports", href: "/dashboard/reports", week: 11 };
const STAFF: NavItem = { label: "Staff", href: "/dashboard/staff", week: 2 };
const SETTINGS: NavItem = { label: "Settings", href: "/dashboard/settings", week: 2 };

/**
 * Navigation per role (least privilege, e.g. receptionists do not see Reports).
 * Hiding a link is never the access control itself: pages and RLS enforce it.
 */
export const NAV_BY_ROLE: Record<StaffRole, NavItem[]> = {
  clinic_admin: [TODAY, PATIENTS, PREGNANCIES, APPOINTMENTS, VACCINES, REMINDERS, BILLING, DISPENSARY, REPORTS, STAFF, SETTINGS],
  doctor: [TODAY, PATIENTS, PREGNANCIES, APPOINTMENTS, VACCINES, REPORTS],
  receptionist: [TODAY, PATIENTS, APPOINTMENTS, VACCINES, REMINDERS, BILLING],
  nurse: [TODAY, PATIENTS, PREGNANCIES, APPOINTMENTS, VACCINES, REMINDERS],
  dispenser: [TODAY, DISPENSARY],
};
