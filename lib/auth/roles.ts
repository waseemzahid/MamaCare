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

type NavItem = { label: string; href: string; group?: string };

const TODAY: NavItem = { label: "Today", href: "/dashboard" };
const PATIENTS: NavItem = { label: "Patients", href: "/dashboard/patients", group: "Care" };
const PREGNANCIES: NavItem = { label: "Pregnancies", href: "/dashboard/pregnancies", group: "Care" };
const HIGH_RISK: NavItem = { label: "High risk", href: "/dashboard/high-risk", group: "Care" };
const POSTNATAL: NavItem = { label: "Postnatal", href: "/dashboard/postnatal", group: "Care" };
const APPOINTMENTS: NavItem = { label: "Appointments", href: "/dashboard/appointments", group: "Care" };
const VACCINES: NavItem = { label: "Vaccines", href: "/dashboard/vaccines", group: "Care" };
const REMINDERS: NavItem = { label: "Reminders", href: "/dashboard/reminders", group: "Care" };
const BILLING: NavItem = { label: "Billing", href: "/dashboard/billing", group: "Money" };
const DISPENSARY: NavItem = { label: "Dispensary", href: "/dashboard/dispensary", group: "Money" };
const ULTRASOUND: NavItem = { label: "Ultrasound", href: "/dashboard/ultrasound", group: "Care" };
const REPORTS: NavItem = { label: "Reports", href: "/dashboard/reports", group: "Insights" };
const WHATSAPP: NavItem = { label: "WhatsApp", href: "/dashboard/messages" };
const ALERTS: NavItem = { label: "Alerts", href: "/dashboard/alerts" };
const KNOWLEDGE: NavItem = { label: "AI assistant", href: "/dashboard/knowledge" };
const EXPENSES: NavItem = { label: "Expenses", href: "/dashboard/expenses", group: "Money" };
const ANALYTICS: NavItem = { label: "Analytics", href: "/dashboard/analytics", group: "Insights" };
const STAFF: NavItem = { label: "Staff", href: "/dashboard/staff", group: "Clinic" };
const SETTINGS: NavItem = { label: "Settings", href: "/dashboard/settings", group: "Clinic" };

/**
 * Navigation per role (least privilege, e.g. receptionists do not see Reports).
 * Hiding a link is never the access control itself: pages and RLS enforce it.
 */
export const NAV_BY_ROLE: Record<StaffRole, NavItem[]> = {
  clinic_admin: [TODAY, ALERTS, WHATSAPP, KNOWLEDGE, PATIENTS, PREGNANCIES, HIGH_RISK, POSTNATAL, APPOINTMENTS, ULTRASOUND, VACCINES, REMINDERS, BILLING, DISPENSARY, EXPENSES, ANALYTICS, REPORTS, STAFF, SETTINGS],
  doctor: [TODAY, ALERTS, WHATSAPP, KNOWLEDGE, PATIENTS, PREGNANCIES, HIGH_RISK, POSTNATAL, APPOINTMENTS, ULTRASOUND, VACCINES, ANALYTICS, REPORTS],
  receptionist: [TODAY, ALERTS, WHATSAPP, PATIENTS, APPOINTMENTS, VACCINES, REMINDERS, BILLING],
  nurse: [TODAY, ALERTS, WHATSAPP, PATIENTS, PREGNANCIES, HIGH_RISK, POSTNATAL, APPOINTMENTS, VACCINES, REMINDERS],
  dispenser: [TODAY, DISPENSARY],
  sonographer: [TODAY, PATIENTS, PREGNANCIES, HIGH_RISK, ULTRASOUND, APPOINTMENTS],
  assistant: [TODAY, ALERTS, WHATSAPP, PATIENTS, PREGNANCIES, HIGH_RISK, POSTNATAL, ULTRASOUND, APPOINTMENTS, VACCINES],
  cashier: [TODAY, PATIENTS, BILLING],
  pharmacist: [TODAY, DISPENSARY],
};
