"use server";

import { revalidatePath } from "next/cache";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { BLOOD_GROUPS } from "@/lib/risk";
import { createClient } from "@/lib/supabase/server";
import { normalizePkMobile, text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f-]{36}$/i;
const STATUSES = ["listed", "confirmed", "donated", "unavailable"];

const refresh = (pregnancyId: string) => {
  revalidatePath(`/dashboard/pregnancies/${pregnancyId}`);
  revalidatePath("/dashboard/high-risk");
  revalidatePath("/dashboard");
};

/** Add a blood donor: a family member from the records, or a name and phone typed in. */
export async function addDonor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicalAccess();
  const pregnancyId = text(fd, "pregnancy_id");
  const personId = text(fd, "person_id");
  if (!UUID.test(pregnancyId)) return { error: "Pregnancy not found." };
  const supabase = await createClient();

  let row: Record<string, unknown>;
  if (personId) {
    if (!UUID.test(personId)) return { error: "Family member not found." };
    // RLS: only a patient of this clinic is returned.
    const { data: p } = await supabase.from("persons").select("id, full_name, phone, blood_group").eq("id", personId).maybeSingle();
    if (!p) return { error: "Family member not found." };
    row = { person_id: p.id, full_name: p.full_name, phone: p.phone, blood_group: p.blood_group, relation: text(fd, "relation").slice(0, 40) || null };
  } else {
    const name = text(fd, "full_name");
    const rawPhone = text(fd, "phone");
    const phone = rawPhone ? normalizePkMobile(rawPhone) : null;
    const group = text(fd, "blood_group") || "unknown";
    const relation = text(fd, "relation");
    const errors: Record<string, string> = {};
    if (name.length < 2 || name.length > 120) errors.full_name = "Enter the donor's name.";
    if (rawPhone && !phone) errors.phone = "Enter a Pakistani mobile number, e.g. 0300 1234567.";
    if (group !== "unknown" && !BLOOD_GROUPS.includes(group as never)) errors.blood_group = "Choose a blood group.";
    if (relation.length > 40) errors.relation = "Keep it under 40 characters.";
    if (Object.keys(errors).length) return { fieldErrors: errors };
    row = { full_name: name, phone, blood_group: group, relation: relation || null };
  }

  const { error } = await supabase.from("blood_donors").insert({ pregnancy_id: pregnancyId, ...row });
  if (error) {
    if (error.code === "23505") return { error: "This family member is already on the list." };
    return { error: ruleErrorMessage(error) };
  }
  refresh(pregnancyId);
  return { ok: true, message: "Donor added." };
}

export async function updateDonorStatus(fd: FormData): Promise<void> {
  await requireClinicalAccess();
  const id = text(fd, "donor_id");
  const status = text(fd, "status");
  const pregnancyId = text(fd, "pregnancy_id");
  if (!UUID.test(id) || !STATUSES.includes(status)) return;
  const patch: Record<string, unknown> = { status };
  if (status === "donated") patch.last_donated_on = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  await (await createClient()).from("blood_donors").update(patch).eq("id", id);
  if (UUID.test(pregnancyId)) refresh(pregnancyId);
}

export async function removeDonor(fd: FormData): Promise<void> {
  await requireClinicalAccess();
  const id = text(fd, "donor_id");
  const pregnancyId = text(fd, "pregnancy_id");
  if (!UUID.test(id)) return;
  await (await createClient()).from("blood_donors").delete().eq("id", id);
  if (UUID.test(pregnancyId)) refresh(pregnancyId);
}
