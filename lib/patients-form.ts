import { normalizeCnic, normalizePkMobile, text } from "@/lib/validation/pk";

const SEXES = ["female", "male", "other"];
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"];
const LANGS = ["ur", "en", "pa"];
const THAL = ["unknown", "normal", "carrier", "major"];

export type PersonValues = {
  full_name: string; sex: string; date_of_birth: string | null; dob_is_estimated: boolean;
  phone: string | null; cnic: string | null; blood_group: string; preferred_language: string; thalassemia_status: string;
  whatsapp_opt_in: boolean;
};

/** Validates the shared person fields used by registration, editing and "add family member". */
export function readPerson(fd: FormData): { values?: PersonValues; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const full_name = text(fd, "full_name");
  const sex = text(fd, "sex") || "female";
  const dob = text(fd, "date_of_birth");
  const ageRaw = text(fd, "age_years");
  const phoneRaw = text(fd, "phone");
  const cnicRaw = text(fd, "cnic");
  const blood_group = text(fd, "blood_group") || "unknown";
  const preferred_language = text(fd, "preferred_language") || "ur";
  const thalassemia_status = text(fd, "thalassemia_status") || "unknown";
  const whatsapp_opt_in = fd.get("whatsapp_opt_in") === "on";

  if (full_name.length < 2) errors.full_name = "Enter the full name.";
  if (!SEXES.includes(sex)) errors.sex = "Choose one.";
  if (!BLOOD.includes(blood_group)) errors.blood_group = "Choose a blood group.";
  if (!LANGS.includes(preferred_language)) errors.preferred_language = "Choose a language.";
  if (!THAL.includes(thalassemia_status)) errors.thalassemia_status = "Choose a status.";

  let date_of_birth: string | null = null;
  let dob_is_estimated = false;
  if (dob) {
    const d = new Date(dob);
    if (Number.isNaN(d.getTime()) || d > new Date() || d.getFullYear() < 1900) errors.date_of_birth = "Enter a real date of birth.";
    else date_of_birth = dob;
  } else if (ageRaw) {
    const age = Number(ageRaw);
    if (!Number.isInteger(age) || age < 0 || age > 110) errors.age_years = "Enter age in years.";
    else {
      date_of_birth = `${new Date().getFullYear() - age}-07-01`;
      dob_is_estimated = true;
    }
  }

  const phone = phoneRaw ? normalizePkMobile(phoneRaw) : null;
  if (phoneRaw && !phone) errors.phone = "Use a mobile number, e.g. 0300 1234567.";
  const cnic = cnicRaw ? normalizeCnic(cnicRaw) : null;
  if (cnicRaw && !cnic) errors.cnic = "CNIC has 13 digits, e.g. 35202-1234567-1.";

  if (Object.keys(errors).length) return { errors };
  return {
    values: { full_name, sex, date_of_birth, dob_is_estimated, phone, cnic, blood_group, preferred_language, thalassemia_status, whatsapp_opt_in: whatsapp_opt_in && Boolean(phone) },
    errors,
  };
}
