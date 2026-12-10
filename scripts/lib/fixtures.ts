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
  role?: "clinic_admin" | "doctor" | "receptionist" | "nurse" | "dispenser" | "sonographer" | "pharmacist" | "cashier" | "assistant";
  /** Signs in with the emailed code in tests (super admin and Clinic Admins). */
  mfa: boolean;
};

export const SEED_USERS: SeedUser[] = [
  { key: "superAdmin", email: "superadmin@mamacare.test", name: "Test Super Admin", kind: "super_admin", mfa: true },
  { key: "adminA", email: "admin.a@mamacare.test", name: "Dr. Test Owner A", kind: "staff", clinicId: CLINIC_A_ID, role: "clinic_admin", mfa: true },
  { key: "doctorA", email: "doctor.a@mamacare.test", name: "Dr. Test Doctor A", kind: "staff", clinicId: CLINIC_A_ID, role: "doctor", mfa: false },
  { key: "receptionA", email: "reception.a@mamacare.test", name: "Test Receptionist A", kind: "staff", clinicId: CLINIC_A_ID, role: "receptionist", mfa: false },
  { key: "nurseA", email: "nurse.a@mamacare.test", name: "Test Nurse A", kind: "staff", clinicId: CLINIC_A_ID, role: "nurse", mfa: false },
  { key: "dispenserA", email: "dispenser.a@mamacare.test", name: "Test Dispenser A", kind: "staff", clinicId: CLINIC_A_ID, role: "dispenser", mfa: false },
  { key: "sonographerA", email: "sonographer.a@mamacare.test", name: "Test Sonographer A", kind: "staff", clinicId: CLINIC_A_ID, role: "sonographer", mfa: false },
  { key: "pharmacistA", email: "pharmacist.a@mamacare.test", name: "Test Pharmacist A", kind: "staff", clinicId: CLINIC_A_ID, role: "pharmacist", mfa: false },
  { key: "cashierA", email: "cashier.a@mamacare.test", name: "Test Cashier A", kind: "staff", clinicId: CLINIC_A_ID, role: "cashier", mfa: false },
  { key: "assistantA", email: "assistant.a@mamacare.test", name: "Test Assistant A", kind: "staff", clinicId: CLINIC_A_ID, role: "assistant", mfa: false },
  { key: "adminB", email: "admin.b@mamacare.test", name: "Dr. Test Owner B", kind: "staff", clinicId: CLINIC_B_ID, role: "clinic_admin", mfa: true },
  { key: "doctorB", email: "doctor.b@mamacare.test", name: "Dr. Test Doctor B", kind: "staff", clinicId: CLINIC_B_ID, role: "doctor", mfa: false },
  { key: "receptionB", email: "reception.b@mamacare.test", name: "Test Receptionist B", kind: "staff", clinicId: CLINIC_B_ID, role: "receptionist", mfa: false },
];

export const SEED_CLINICS = [
  { id: CLINIC_A_ID, name: "Clinic A (Test)", city: "Lahore", type: "clinic" as const, wa_phone_number_id: "100000000000001" },
  { id: CLINIC_B_ID, name: "Clinic B (Test)", city: "Multan", type: "maternity_home" as const, wa_phone_number_id: "100000000000002" },
];


// FAKE families and patients (invented names, numbers and CNICs).
export const FAMILY_A_ID = "fa000000-0000-4000-8000-0000000000a1";
export const FAMILY_B_ID = "fb000000-0000-4000-8000-0000000000b1";
export const PERSON_A_ID = "ea000000-0000-4000-8000-0000000000a1";
export const PERSON_B_ID = "eb000000-0000-4000-8000-0000000000b1";

export const SEED_FAMILIES = [
  { id: FAMILY_A_ID, clinic_id: CLINIC_A_ID, family_name: "Test Family A", address: "Street 1, Test Town, Lahore", cousin_marriage: true },
  { id: "fa000000-0000-4000-8000-0000000000a2", clinic_id: CLINIC_A_ID, family_name: "Sample Family A2", address: null, cousin_marriage: false },
  { id: FAMILY_B_ID, clinic_id: CLINIC_B_ID, family_name: "Test Family B", address: "Street 9, Test Town, Multan", cousin_marriage: false },
];

export const SEED_PERSONS = [
  { id: PERSON_A_ID, clinic_id: CLINIC_A_ID, family_id: FAMILY_A_ID, full_name: "Test Mother A", sex: "female", date_of_birth: "1997-03-14", phone: "+923000000001", cnic: "0000000000001", blood_group: "B+" },
  { id: "ea000000-0000-4000-8000-0000000000a2", clinic_id: CLINIC_A_ID, family_id: FAMILY_A_ID, full_name: "Test Father A", sex: "male", date_of_birth: "1993-08-02", phone: "+923000000002", cnic: null, blood_group: "unknown" },
  { id: "ea000000-0000-4000-8000-0000000000a3", clinic_id: CLINIC_A_ID, family_id: "fa000000-0000-4000-8000-0000000000a2", full_name: "Sample Patient A3", sex: "female", date_of_birth: "2001-01-20", phone: null, cnic: null, blood_group: "O+" },
  { id: PERSON_B_ID, clinic_id: CLINIC_B_ID, family_id: FAMILY_B_ID, full_name: "Test Mother B", sex: "female", date_of_birth: "1995-11-30", phone: "+923000000101", cnic: "0000000000101", blood_group: "A+" },
];

// Week 3-4 FAKE clinical data. Pregnancy LMPs are set relative to the seed date.
export const PERSON_A_HUSBAND_ID = "ea000000-0000-4000-8000-0000000000a2";
export const PERSON_A3_ID = "ea000000-0000-4000-8000-0000000000a3";
export const PREGNANCY_A_ID = "9a000000-0000-4000-8000-0000000000a1";
export const PREGNANCY_B_ID = "9b000000-0000-4000-8000-0000000000b1";

export const SEED_THALASSEMIA: Record<string, string> = {
  [PERSON_A_ID]: "carrier",
  [PERSON_A_HUSBAND_ID]: "carrier",
  [PERSON_B_ID]: "normal",
};

export const SEED_RELATIONSHIPS = [
  { id: "7a000000-0000-4000-8000-0000000000a1", clinic_id: CLINIC_A_ID, family_id: FAMILY_A_ID, person_id: PERSON_A_ID, relative_id: PERSON_A_HUSBAND_ID, relation: "husband" },
];

export const SEED_MEDICAL_HISTORY = [
  { id: "8a000000-0000-4000-8000-0000000000a1", clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, condition: "hypertension", details: "Fake entry: mild, diet controlled", since_year: 2023 },
  { id: "8a000000-0000-4000-8000-0000000000a2", clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, condition: "allergy", details: "Fake entry: penicillin", since_year: null },
  { id: "8b000000-0000-4000-8000-0000000000b1", clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, condition: "thyroid", details: "Fake entry: hypothyroid", since_year: 2021 },
];

export const SEED_CONSENTS = [
  { id: "6a000000-0000-4000-8000-0000000000a1", clinic_id: CLINIC_A_ID, family_id: FAMILY_A_ID, person_id: PERSON_A_ID, grantee_id: PERSON_A_HUSBAND_ID, scope: "appointments", granted: true },
  { id: "6a000000-0000-4000-8000-0000000000a2", clinic_id: CLINIC_A_ID, family_id: FAMILY_A_ID, person_id: PERSON_A_ID, grantee_id: PERSON_A_HUSBAND_ID, scope: "delivery_updates", granted: true },
];

/** daysAgo = LMP this many days before the seed date. */
export const SEED_PREGNANCIES = [
  { id: PREGNANCY_A_ID, clinic_id: CLINIC_A_ID, person_id: PERSON_A_ID, lmpDaysAgo: 26 * 7 + 2, gravida: 2, para: 1, c_sections: 1, risk_level: "medium", risk_notes: "Fake: previous C-section" },
  { id: "9a000000-0000-4000-8000-0000000000a2", clinic_id: CLINIC_A_ID, person_id: PERSON_A3_ID, lmpDaysAgo: 37 * 7 + 4, gravida: 1, para: 0, c_sections: 0, risk_level: "high", risk_notes: "Fake: anaemia" },
  { id: PREGNANCY_B_ID, clinic_id: CLINIC_B_ID, person_id: PERSON_B_ID, lmpDaysAgo: 10 * 7, gravida: 1, para: 0, c_sections: 0, risk_level: "low", risk_notes: null },
];

// Weeks 5-8 FAKE data (dates are relative to the seed day).
export const PERSON_A4_ID = "ea000000-0000-4000-8000-0000000000a4";   // mother who delivered
export const BABY_A_ID = "ea000000-0000-4000-8000-0000000000a5";
export const PREGNANCY_A4_ID = "9a000000-0000-4000-8000-0000000000a4";
export const DELIVERY_A_ID = "5a000000-0000-4000-8000-0000000000a1";
export const VISIT_A_IDS = [
  "4a000000-0000-4000-8000-0000000000a1",
  "4a000000-0000-4000-8000-0000000000a2",
  "4a000000-0000-4000-8000-0000000000a3",
];
export const APPOINTMENT_A_ID = "3a000000-0000-4000-8000-0000000000a1";
export const APPOINTMENT_A3_ID = "3a000000-0000-4000-8000-0000000000a3";
export const APPOINTMENT_B_ID = "3b000000-0000-4000-8000-0000000000b1";
export const BABY_AGE_DAYS = 50;

// Weeks 9-10 FAKE billing and dispensary data.
export const INVOICE_A_ID = "c1a00000-0000-4000-8000-0000000000a1";   // delivery package with instalments
export const INVOICE_A3_ID = "c1a00000-0000-4000-8000-0000000000a3";  // consultation, paid today
export const INVOICE_B_ID = "c1b00000-0000-4000-8000-0000000000b1";
export const SAVINGS_A_ID = "c2a00000-0000-4000-8000-0000000000a1";
export const PACKAGE_A_IDS = [
  "c3a00000-0000-4000-8000-0000000000a1",
  "c3a00000-0000-4000-8000-0000000000a2",
  "c3a00000-0000-4000-8000-0000000000a3",
  "c3a00000-0000-4000-8000-0000000000a4",
];
export const PACKAGE_B_ID = "c3b00000-0000-4000-8000-0000000000b1";
export const COMMISSION_A_ID = "c4a00000-0000-4000-8000-0000000000a1";
export const PRODUCT_A_IDS = [
  "d1a00000-0000-4000-8000-0000000000a1", // Folic acid: plenty
  "d1a00000-0000-4000-8000-0000000000a2", // Ferrous sulphate: low stock
  "d1a00000-0000-4000-8000-0000000000a3", // Calcium: near expiry + an expired batch
  "d1a00000-0000-4000-8000-0000000000a4", // Paracetamol syrup
];
export const PRODUCT_B_ID = "d1b00000-0000-4000-8000-0000000000b1";

// Ultrasound reports (FAKE). A1 finalized with an addendum, A2 a draft, B1 finalized.
export const ULTRASOUND_A_ID = "7a000000-0000-4000-8000-0000000000a1";
export const ULTRASOUND_A_DRAFT_ID = "7a000000-0000-4000-8000-0000000000a2";
export const ULTRASOUND_B_ID = "7b000000-0000-4000-8000-0000000000b1";
export const ADDENDUM_A_ID = "7c000000-0000-4000-8000-0000000000a1";
export const ADDENDUM_B_ID = "7c000000-0000-4000-8000-0000000000b1";

// WhatsApp (FAKE). Fake Meta phone_number_ids for the two test clinics, one
// conversation per clinic and an open danger alert in each.
export const WA_PHONE_ID_A = "100000000000001";
export const WA_PHONE_ID_B = "100000000000002";
export const MESSAGE_A_ID = "8a000000-0000-4000-8000-0000000000a1";
export const MESSAGE_A_DANGER_ID = "8a000000-0000-4000-8000-0000000000a2";
export const MESSAGE_B_ID = "8b000000-0000-4000-8000-0000000000b1";
export const ALERT_A_ID = "8c000000-0000-4000-8000-0000000000a1";
export const ALERT_B_ID = "8c000000-0000-4000-8000-0000000000b1";

// AI assistant (FAKE, week 15). Clinic A: the starter answers, approved by
// Doctor A, plus one draft; assistant ON. Clinic B: one approved answer; OFF.
export const KB_A_IDS = Array.from({ length: 10 }, (_, i) => `9a000000-0000-4000-8000-0000000000${(i + 1).toString(16).padStart(2, "0")}`);
export const KB_A_DRAFT_ID = "9a000000-0000-4000-8000-0000000000d1";
export const KB_B_ID = "9b000000-0000-4000-8000-0000000000b1";

// Voice notes, doctor recordings and checked report values (FAKE, weeks 16-17), one of each per clinic.
export const VOICE_MSG_A_ID = "8a000000-0000-4000-8000-0000000000c1";
export const VOICE_MSG_B_ID = "8b000000-0000-4000-8000-0000000000c1";
export const MEDIA_A_ID = "8d000000-0000-4000-8000-0000000000a1";
export const MEDIA_B_ID = "8d000000-0000-4000-8000-0000000000b1";
export const CLIP_A_ID = "8e000000-0000-4000-8000-0000000000a1";
export const CLIP_B_ID = "8e000000-0000-4000-8000-0000000000b1";
export const REPORT_A_ID = "8f000000-0000-4000-8000-0000000000a1";
export const REPORT_B_ID = "8f000000-0000-4000-8000-0000000000b1";
export const EXTRACTION_A_ID = "8f000000-0000-4000-8000-0000000000a2";
export const EXTRACTION_B_ID = "8f000000-0000-4000-8000-0000000000b2";

// Week 19 (FAKE): a mother in clinic B who delivered 10 days before the seed,
// one postnatal visit, one mood screening and one delivery update per clinic.
// Mood A scores 11 (open review); mood B scores 2 (no review needed).
export const PERSON_B2_ID = "eb000000-0000-4000-8000-0000000000b2";
export const PREGNANCY_B2_ID = "9b000000-0000-4000-8000-0000000000b2";
export const POSTNATAL_A_ID = "e1a00000-0000-4000-8000-0000000000a1";
export const POSTNATAL_B_ID = "e1b00000-0000-4000-8000-0000000000b1";
export const MOOD_A_ID = "e2a00000-0000-4000-8000-0000000000a1";
export const MOOD_B_ID = "e2b00000-0000-4000-8000-0000000000b1";
export const DELIVERY_UPDATE_A_ID = "e3a00000-0000-4000-8000-0000000000a1";
export const DELIVERY_UPDATE_B_ID = "e3b00000-0000-4000-8000-0000000000b1";
