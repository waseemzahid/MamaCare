// FAKE test fixtures shared by the seed script and the isolation tests.
// The .test top-level domain is reserved, so these addresses can never receive mail.

export const CLINIC_A_ID = "a0000000-0000-4000-8000-00000000000a";
export const CLINIC_B_ID = "b0000000-0000-4000-8000-00000000000b";

export type SeedUser = {
  key: string;
  email: string;
  name: string;
  kind: "super_admin" | "staff";
  clinicId?: string;
  role?: "clinic_admin" | "doctor" | "receptionist";
  mfa: boolean;
};

export const SEED_USERS: SeedUser[] = [
  { key: "superAdmin", email: "superadmin@mamacare.test", name: "Test Super Admin", kind: "super_admin", mfa: true },
  { key: "adminA", email: "admin.a@mamacare.test", name: "Dr. Test Owner A", kind: "staff", clinicId: CLINIC_A_ID, role: "clinic_admin", mfa: true },
  { key: "doctorA", email: "doctor.a@mamacare.test", name: "Dr. Test Doctor A", kind: "staff", clinicId: CLINIC_A_ID, role: "doctor", mfa: false },
  { key: "receptionA", email: "reception.a@mamacare.test", name: "Test Receptionist A", kind: "staff", clinicId: CLINIC_A_ID, role: "receptionist", mfa: false },
  { key: "adminB", email: "admin.b@mamacare.test", name: "Dr. Test Owner B", kind: "staff", clinicId: CLINIC_B_ID, role: "clinic_admin", mfa: true },
  { key: "doctorB", email: "doctor.b@mamacare.test", name: "Dr. Test Doctor B", kind: "staff", clinicId: CLINIC_B_ID, role: "doctor", mfa: false },
  { key: "receptionB", email: "reception.b@mamacare.test", name: "Test Receptionist B", kind: "staff", clinicId: CLINIC_B_ID, role: "receptionist", mfa: false },
];

export const SEED_CLINICS = [
  { id: CLINIC_A_ID, name: "Clinic A (Test)", city: "Lahore", type: "clinic" as const },
  { id: CLINIC_B_ID, name: "Clinic B (Test)", city: "Multan", type: "maternity_home" as const },
];

export const SEED_SECRETS_FILE = ".seed-secrets.local.json";
