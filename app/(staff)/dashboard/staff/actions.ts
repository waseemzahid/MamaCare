"use server";

import { revalidatePath } from "next/cache";
import { requireClinicAdmin } from "@/lib/auth/guards";
import { isStaffRole } from "@/lib/auth/roles";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { inviteEmail, trySendEmail } from "@/lib/email";
import { blockLogin, discardInvitedUser, issueInvite, reissueInvite } from "@/lib/invites";
import { createClient } from "@/lib/supabase/server";
import { isEmail, normalizePkMobile, normalizePkPhone, text } from "@/lib/validation/pk";

export async function inviteStaff(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicAdmin();
  const name = text(fd, "name");
  const email = text(fd, "email").toLowerCase();
  const role = text(fd, "role");
  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = "Enter their full name.";
  if (!isEmail(email)) errors.email = "Enter a valid email.";
  if (!isStaffRole(role)) errors.role = "Choose a role.";
  if (Object.keys(errors).length) return { fieldErrors: errors };

  const invite = await issueInvite(email, name);
  if (!invite.ok) return { error: invite.error };

  // Insert through RLS: the database itself only allows this clinic.
  const supabase = await createClient();
  const { error } = await supabase
    .from("staff")
    .insert({ user_id: invite.userId, clinic_id: ctx.clinic.id, name, role, email });
  if (error) {
    if (invite.createdUser) await discardInvitedUser(invite.userId);
    return { error: dbErrorMessage(error) };
  }
  revalidatePath("/dashboard/staff");
  const inviteEmailed = await trySendEmail(inviteEmail(email, name, ctx.clinic.name, invite.link));
  return { ok: true, inviteLink: invite.link, inviteName: name, inviteEmail: email, inviteEmailed };
}

export async function resendStaffInvite(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireClinicAdmin();
  const supabase = await createClient();
  const { data: member } = await supabase
    .from("staff").select("name, email, activated_at").eq("id", text(fd, "staff_id")).maybeSingle();
  if (!member?.email) return { error: "Staff member not found." };
  const result = await reissueInvite(member.email, ctx.clinic.id);
  if (!result.ok) return { error: result.error };
  const inviteEmailed = await trySendEmail(inviteEmail(member.email, member.name, ctx.clinic.name, result.link));
  return { ok: true, inviteLink: result.link, inviteName: member.name, inviteEmail: member.email, inviteEmailed };
}

export async function changeRole(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const role = text(fd, "role");
  if (!isStaffRole(role)) return { error: "Choose a role." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff").update({ role }).eq("id", text(fd, "staff_id")).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Staff member not found." };
  revalidatePath("/dashboard/staff");
  return { ok: true, message: "Role updated." };
}

export async function removeStaff(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const supabase = await createClient();
  // Read through RLS first: only a row of this clinic can be found.
  const { data: member } = await supabase.from("staff").select("id, user_id").eq("id", text(fd, "staff_id")).maybeSingle();
  if (!member) return { error: "Staff member not found." };
  const { error } = await supabase.from("staff").delete().eq("id", member.id);
  if (error) return { error: dbErrorMessage(error) };
  await blockLogin(member.user_id); // user_id came from this clinic's own row
  revalidatePath("/dashboard/staff");
  return { ok: true, message: "Removed. They can no longer sign in." };
}

export async function updateClinicContact(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const phoneRaw = text(fd, "phone");
  const waRaw = text(fd, "whatsapp_number");
  const phone = phoneRaw ? normalizePkPhone(phoneRaw) : null;
  const wa = waRaw ? normalizePkMobile(waRaw) : null;
  const errors: Record<string, string> = {};
  if (phoneRaw && !phone) errors.phone = "Use a Pakistani number, e.g. 042 35550000.";
  if (waRaw && !wa) errors.whatsapp_number = "Use a mobile number, e.g. 0300 1234567.";
  if (Object.keys(errors).length) return { fieldErrors: errors };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_clinic_contact", { p_phone: phone ?? "", p_whatsapp: wa ?? "" });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/dashboard/settings");
  return { ok: true, message: "Clinic contact saved." };
}

/** WhatsApp number that receives red danger alerts for this staff member (empty = none). */
export async function setAlertWhatsapp(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const raw = text(fd, "alert_whatsapp");
  const value = raw ? normalizePkMobile(raw) : null;
  if (raw && !value) return { error: "Use a mobile number, e.g. 0300 1234567." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff").update({ alert_whatsapp: value }).eq("id", text(fd, "staff_id")).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Staff member not found." };
  revalidatePath("/dashboard/staff");
  return { ok: true, message: value ? "Alert number saved." : "Alert number removed." };
}
