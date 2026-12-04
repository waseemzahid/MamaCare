"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePatientAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import { readPerson } from "@/lib/patients-form";
import { text } from "@/lib/validation/pk";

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
