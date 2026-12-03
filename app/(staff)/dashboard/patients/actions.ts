"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePatientAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import { normalizeCnic, normalizePkMobile, text } from "@/lib/validation/pk";

const SEXES = ["female", "male", "other"];
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"];
const LANGS = ["ur", "en", "pa"];

type PersonFields = {
  full_name: string; sex: string; date_of_birth: string | null; dob_is_estimated: boolean;
  phone: string | null; cnic: string | null; blood_group: string; preferred_language: string;
};

function readPerson(fd: FormData): { values?: PersonFields; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const full_name = text(fd, "full_name");
  const sex = text(fd, "sex") || "female";
  const dob = text(fd, "date_of_birth");
  const ageRaw = text(fd, "age_years");
  const phoneRaw = text(fd, "phone");
  const cnicRaw = text(fd, "cnic");
  const blood_group = text(fd, "blood_group") || "unknown";
  const preferred_language = text(fd, "preferred_language") || "ur";

  if (full_name.length < 2) errors.full_name = "Enter the full name.";
  if (!SEXES.includes(sex)) errors.sex = "Choose one.";
  if (!BLOOD.includes(blood_group)) errors.blood_group = "Choose a blood group.";
  if (!LANGS.includes(preferred_language)) errors.preferred_language = "Choose a language.";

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
  return { values: { full_name, sex, date_of_birth, dob_is_estimated, phone, cnic, blood_group, preferred_language }, errors };
}

export async function registerPatient(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const { values, errors } = readPerson(fd);
  const familyMode = text(fd, "family_mode");
  const familyId = text(fd, "family_id");
  const familyName = text(fd, "family_name");
  const address = text(fd, "address");
  if (familyMode === "existing" && !familyId) errors.family_id = "Choose a family.";
  if (familyMode !== "existing" && familyName.length < 2) errors.family_name = "Enter a family name, e.g. Khan family.";
  if (!values || Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // RLS: clinic_id defaults to the caller's own clinic
  let fid = familyId;
  if (familyMode !== "existing") {
    const { data: fam, error } = await supabase
      .from("families")
      .insert({ family_name: familyName, address: address || null, cousin_marriage: fd.get("cousin_marriage") === "on" })
      .select("id")
      .single();
    if (error || !fam) return { error: dbErrorMessage(error) };
    fid = fam.id;
  }
  const { data: person, error } = await supabase.from("persons").insert({ ...values, family_id: fid }).select("id").single();
  if (error || !person) return { error: dbErrorMessage(error) };
  revalidatePath("/dashboard/patients");
  redirect(`/dashboard/patients/${person.id}?registered=1`);
}

export async function updatePatient(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const id = text(fd, "person_id");
  const { values, errors } = readPerson(fd);
  if (!values) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("persons").update(values).eq("id", id).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Patient not found." };
  revalidatePath(`/dashboard/patients/${id}`);
  return { ok: true, message: "Saved." };
}
