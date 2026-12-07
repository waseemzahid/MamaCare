export const STAFF_ROLES = [
  "clinic_admin",
  "doctor",
  "receptionist",
  "nurse",
  "dispenser",
  "sonographer",
  "pharmacist",
  "cashier",
  "assistant",
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  clinic_admin: "Clinic Admin (Owner)",
  doctor: "Doctor",
  receptionist: "Receptionist",
  nurse: "Nurse",
  dispenser: "Dispenser",
  sonographer: "Sonographer",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  assistant: "Doctor's assistant",
};

/**
 * Roles that must enter an emailed one-time code on every sign-in (the super
 * admin always does). Other roles too unless LOGIN_CODE_FOR_ALL_ROLES=false.
 * The database itself requires the code for Clinic Admin and super admin actions.
 */
export const CODE_REQUIRED_ROLES: readonly StaffRole[] = ["clinic_admin", "doctor", "pharmacist"];

export function loginCodeRequired(role: StaffRole): boolean {
  return CODE_REQUIRED_ROLES.includes(role) || process.env.LOGIN_CODE_FOR_ALL_ROLES !== "false";
}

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
const ULTRASOUND: NavItem = { label: "Ultrasound", href: "/dashboard/ultrasound", week: 12 };
const REPORTS: NavItem = { label: "Reports", href: "/dashboard/reports", week: 11 };
const WHATSAPP: NavItem = { label: "WhatsApp", href: "/dashboard/messages", week: 13 };
const ALERTS: NavItem = { label: "Alerts", href: "/dashboard/alerts", week: 14 };
const KNOWLEDGE: NavItem = { label: "AI assistant", href: "/dashboard/knowledge", week: 15 };
const STAFF: NavItem = { label: "Staff", href: "/dashboard/staff", week: 2 };
const SETTINGS: NavItem = { label: "Settings", href: "/dashboard/settings", week: 2 };

/**
 * Navigation per role (least privilege, e.g. receptionists do not see Reports).
 * Hiding a link is never the access control itself: pages and RLS enforce it.
 */
export const NAV_BY_ROLE: Record<StaffRole, NavItem[]> = {
  clinic_admin: [TODAY, ALERTS, WHATSAPP, KNOWLEDGE, PATIENTS, PREGNANCIES, APPOINTMENTS, ULTRASOUND, VACCINES, REMINDERS, BILLING, DISPENSARY, REPORTS, STAFF, SETTINGS],
  doctor: [TODAY, ALERTS, WHATSAPP, KNOWLEDGE, PATIENTS, PREGNANCIES, APPOINTMENTS, ULTRASOUND, VACCINES, REPORTS],
  receptionist: [TODAY, ALERTS, WHATSAPP, PATIENTS, APPOINTMENTS, VACCINES, REMINDERS, BILLING],
  nurse: [TODAY, ALERTS, WHATSAPP, PATIENTS, PREGNANCIES, APPOINTMENTS, VACCINES, REMINDERS],
  dispenser: [TODAY, DISPENSARY],
  sonographer: [TODAY, PATIENTS, PREGNANCIES, ULTRASOUND, APPOINTMENTS],
  assistant: [TODAY, ALERTS, WHATSAPP, PATIENTS, PREGNANCIES, ULTRASOUND, APPOINTMENTS, VACCINES],
  cashier: [TODAY, PATIENTS, BILLING],
  pharmacist: [TODAY, DISPENSARY],
};
