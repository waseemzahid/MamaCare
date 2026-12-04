"use server";

import { revalidatePath } from "next/cache";
import { requireClinicalAccess, requirePatientAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { CONDITIONS, CONSENT_SCOPES, RELATIONS } from "@/lib/family";
import { readPerson } from "@/lib/patients-form";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

// All writes use the caller's own session: RLS limits them to their clinic,
// and composite foreign keys keep every link inside one family of one clinic.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(personId: string, familyId?: string) {
  revalidatePath(`/dashboard/patients/${personId}`);
  if (familyId) revalidatePath(`/dashboard/families/${familyId}`);
}

/** Adds a new family member (or links an existing one) relative to `person_id`. */
export async function addFamilyMember(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const personId = text(fd, "person_id");
  const relation = text(fd, "relation");
  const mode = text(fd, "mode") === "existing" ? "existing" : "new";
  const errors: Record<string, string> = {};
  if (!UUID.test(personId)) return { error: "Patient not found." };
  if (!(RELATIONS as readonly string[]).includes(relation)) errors.relation = "Choose how they are related.";

  const supabase = await createClient();
  const { data: anchor } = await supabase.from("persons").select("id, family_id").eq("id", personId).maybeSingle();
  if (!anchor) return { error: "Patient not found." };

  let relativeId = text(fd, "relative_id");
  let values: ReturnType<typeof readPerson>["values"];
  if (mode === "existing") {
    if (!UUID.test(relativeId)) errors.relative_id = "Choose a family member.";
  } else {
    const r = readPerson(fd);
    Object.assign(errors, r.errors);
    values = r.values;
  }
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  if (mode === "new") {
    const { data: created, error } = await supabase
      .from("persons")
      .insert({ ...values!, family_id: anchor.family_id })
      .select("id")
      .single();
    if (error || !created) return { error: dbErrorMessage(error) };
    relativeId = created.id;
  }

  const { error } = await supabase
    .from("relationships")
    .insert({ family_id: anchor.family_id, person_id: anchor.id, relative_id: relativeId, relation });
  if (error) return { error: dbErrorMessage(error) };
  refresh(personId, anchor.family_id);
  revalidatePath("/dashboard/patients");
  return { ok: true, message: mode === "new" ? "Family member added." : "Family member linked." };
}

export async function removeRelationship(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const id = text(fd, "link_id");
  const personId = text(fd, "person_id");
  if (!UUID.test(id)) return { error: "Link not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("relationships").delete().eq("id", id).select("family_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Link not found." };
  refresh(personId, data[0].family_id);
  return { ok: true, message: "Link removed." };
}

export async function updateFamily(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const id = text(fd, "family_id");
  const family_name = text(fd, "family_name");
  const address = text(fd, "address");
  if (!UUID.test(id)) return { error: "Family not found." };
  if (family_name.length < 2) return { fieldErrors: { family_name: "Enter a family name." }, error: "Please check the highlighted fields." };
  if (address.length > 500) return { fieldErrors: { address: "Address is too long." }, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("families")
    .update({ family_name, address: address || null, cousin_marriage: fd.get("cousin_marriage") === "on" })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Family not found." };
  revalidatePath(`/dashboard/families/${id}`);
  revalidatePath("/dashboard/patients", "layout");
  return { ok: true, message: "Family saved." };
}

/** Saves the patient's choices: which family member may receive what. */
export async function saveConsents(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const personId = text(fd, "person_id");
  if (!UUID.test(personId)) return { error: "Patient not found." };
  const grantees = fd.getAll("grantee").map(String).filter((g) => UUID.test(g));
  const supabase = await createClient();
  const { data: p } = await supabase.from("persons").select("id, family_id").eq("id", personId).maybeSingle();
  if (!p) return { error: "Patient not found." };
  if (!grantees.length) return { error: "Add a family member first." };

  const rows = grantees.flatMap((g) =>
    CONSENT_SCOPES.map((scope) => ({
      family_id: p.family_id,
      person_id: p.id,
      grantee_id: g,
      scope,
      granted: fd.get(`c:${g}:${scope}`) === "on",
    })),
  );
  const { error } = await supabase.from("consents").upsert(rows, { onConflict: "person_id,grantee_id,scope" });
  if (error) return { error: dbErrorMessage(error) };
  refresh(personId);
  return { ok: true, message: "Consent saved." };
}

export async function addCondition(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const personId = text(fd, "person_id");
  const condition = text(fd, "condition");
  const details = text(fd, "details");
  const sinceRaw = text(fd, "since_year");
  const errors: Record<string, string> = {};
  if (!UUID.test(personId)) return { error: "Patient not found." };
  if (!(CONDITIONS as readonly string[]).includes(condition)) errors.condition = "Choose a condition.";
  if (details.length > 1000) errors.details = "Keep it under 1000 characters.";
  const since = sinceRaw ? Number(sinceRaw) : null;
  if (since !== null && (!Number.isInteger(since) || since < 1900 || since > new Date().getFullYear())) errors.since_year = "Enter a year, e.g. 2019.";
  if (condition === "other" && !details) errors.details = "Describe the condition.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("medical_history")
    .insert({ person_id: personId, condition, details: details || null, since_year: since });
  if (error) return { error: dbErrorMessage(error) };
  refresh(personId);
  return { ok: true, message: "Added to medical history." };
}

export async function setConditionActive(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const id = text(fd, "condition_id");
  const personId = text(fd, "person_id");
  if (!UUID.test(id)) return { error: "Entry not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("medical_history")
    .update({ is_active: fd.get("active") === "true" })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Entry not found." };
  refresh(personId);
  return { ok: true };
}
