"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { inviteEmail, trySendEmail } from "@/lib/email";
import { discardInvitedUser, issueInvite, reissueInvite } from "@/lib/invites";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret, secretsKeySet, wasenderEnabled, wasenderSecrets } from "@/lib/wa/connection";
import { isEmail, normalizePkMobile, normalizePkPhone, text } from "@/lib/validation/pk";

const CLINIC_TYPES = ["clinic", "maternity_home", "hospital"];
const PLANS = ["basic", "pro", "premium"];
const SUB_STATUSES = ["pilot", "trial", "active", "past_due", "cancelled"];
const CLINIC_STATUSES = ["active", "suspended", "offboarded"];

type ClinicFields = {
  name: string; city: string; type: string; phone: string | null; whatsapp_number: string | null;
};

function readClinic(fd: FormData): { values?: ClinicFields; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = text(fd, "name");
  const city = text(fd, "city");
  const type = text(fd, "type");
  const phoneRaw = text(fd, "phone");
  const waRaw = text(fd, "whatsapp_number");
  if (name.length < 2) errors.name = "Enter the clinic name.";
  if (city.length < 2) errors.city = "Enter the city.";
  if (!CLINIC_TYPES.includes(type)) errors.type = "Choose a type.";
  const phone = phoneRaw ? normalizePkPhone(phoneRaw) : null;
  if (phoneRaw && !phone) errors.phone = "Use a Pakistani number, e.g. 042 35550000.";
  const wa = waRaw ? normalizePkMobile(waRaw) : null;
  if (waRaw && !wa) errors.whatsapp_number = "Use a mobile number, e.g. 0300 1234567.";
  return Object.keys(errors).length ? { errors } : { values: { name, city, type, phone, whatsapp_number: wa }, errors };
}

function readDate(fd: FormData, key: string): string | null {
  const v = text(fd, key);
  return v ? new Date(`${v}T23:59:59+05:00`).toISOString() : null;
}

/** Super admin: create clinic + subscription + Clinic Admin invite in one step. */
export async function onboardClinic(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePlatformAdmin();
  const { values, errors } = readClinic(fd);
  const adminName = text(fd, "admin_name");
  const adminEmail = text(fd, "admin_email").toLowerCase();
  const plan = text(fd, "plan");
  const subStatus = text(fd, "sub_status");
  if (adminName.length < 2) errors.admin_name = "Enter the Clinic Admin's name.";
  if (!isEmail(adminEmail)) errors.admin_email = "Enter a valid email.";
  if (!PLANS.includes(plan)) errors.plan = "Choose a plan.";
  if (!SUB_STATUSES.includes(subStatus)) errors.sub_status = "Choose a status.";
  if (!values || Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // RLS: platform-admin policies on platform tables
  const { data: clinic, error: clinicError } = await supabase
    .from("clinics")
    .insert({ ...values, admin_name: adminName, admin_email: adminEmail })
    .select("id, name")
    .single();
  if (clinicError || !clinic) return { error: dbErrorMessage(clinicError) };

  const { error: subError } = await supabase.from("subscriptions").insert({
    clinic_id: clinic.id,
    plan,
    status: subStatus,
    pilot_ends_at: readDate(fd, "pilot_ends_at"),
    renews_at: readDate(fd, "renews_at"),
  });
  if (subError) return { error: `Clinic created, but the plan could not be saved: ${dbErrorMessage(subError)}`, id: clinic.id };

  const invite = await createOwnerInvite(clinic.id, adminName, adminEmail, me.userId);
  revalidatePath("/admin");
  if (!invite.ok) return { error: `Clinic created, but the invite failed: ${invite.error} Open the clinic to try again.`, id: clinic.id };
  const inviteEmailed = await trySendEmail(inviteEmail(adminEmail, adminName, clinic.name, invite.link));
  return {
    ok: true,
    id: clinic.id,
    inviteEmail: adminEmail,
    inviteEmailed,
    inviteLink: invite.link,
    inviteName: adminName,
    invitePhone: values.whatsapp_number,
    message: `${clinic.name} is ready.`,
  };
}

/** Creates the Clinic Admin's account + staff row for a clinic. Secret key, explicit clinic_id. */
async function createOwnerInvite(clinicId: string, name: string, email: string, adminUserId: string) {
  const invite = await issueInvite(email, name);
  if (!invite.ok) return invite;
  const { error } = await createAdminClient()
    .from("staff")
    .insert({ user_id: invite.userId, clinic_id: clinicId, name, role: "clinic_admin", email });
  if (error) {
    if (invite.createdUser) await discardInvitedUser(invite.userId);
    return { ok: false as const, error: dbErrorMessage(error) };
  }
  const supabase = await createClient();
  await supabase.from("platform_audit_log").insert({
    admin_user_id: adminUserId, action: "clinic_admin.invite", target: `clinic:${clinicId}`,
  });
  return invite;
}

/** Super admin: new invite link for the clinic's owner (first invite failed, or link expired). */
export async function resendOwnerInvite(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePlatformAdmin();
  const clinicId = text(fd, "clinic_id");
  const supabase = await createClient();
  const { data: clinic } = await supabase
    .from("clinics").select("id, name, admin_name, admin_email, whatsapp_number").eq("id", clinicId).maybeSingle();
  if (!clinic?.admin_email || !clinic.admin_name) return { error: "This clinic has no owner email on file." };

  let result = await reissueInvite(clinic.admin_email, clinic.id);
  if (!result.ok && result.error.startsWith("No pending invite")) {
    result = await createOwnerInvite(clinic.id, clinic.admin_name, clinic.admin_email, me.userId);
  } else if (result.ok) {
    await supabase.from("platform_audit_log").insert({
      admin_user_id: me.userId, action: "clinic_admin.reinvite", target: `clinic:${clinic.id}`,
    });
  }
  if (!result.ok) return { error: result.error };
  const inviteEmailed = await trySendEmail(inviteEmail(clinic.admin_email, clinic.admin_name, clinic.name, result.link));
  return { ok: true, inviteLink: result.link, inviteName: clinic.admin_name, invitePhone: clinic.whatsapp_number, inviteEmail: clinic.admin_email, inviteEmailed };
}

export async function updateClinic(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const id = text(fd, "clinic_id");
  const { values, errors } = readClinic(fd);
  if (!values) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { error } = await supabase.from("clinics").update(values).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/admin/clinics/${id}`);
  return { ok: true, message: "Clinic details saved." };
}

export async function updateSubscription(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const clinicId = text(fd, "clinic_id");
  const plan = text(fd, "plan");
  const status = text(fd, "sub_status");
  if (!PLANS.includes(plan) || !SUB_STATUSES.includes(status)) return { error: "Choose a plan and status." };
  const bundle = Number(text(fd, "message_bundle") || 0);
  const extraPrice = Number(text(fd, "message_extra_price_pkr") || 0);
  if (!Number.isInteger(bundle) || bundle < 0 || bundle > 10_000_000) return { error: "Messages per month must be a whole number." };
  if (!Number.isFinite(extraPrice) || extraPrice < 0 || extraPrice > 100_000) return { error: "Enter the price per extra message in rupees." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("subscriptions")
    .update({
      plan, status, pilot_ends_at: readDate(fd, "pilot_ends_at"), renews_at: readDate(fd, "renews_at"),
      message_bundle: bundle, message_extra_price_pkr: extraPrice,
    })
    .eq("clinic_id", clinicId);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { ok: true, message: "Plan saved." };
}

export async function setClinicStatus(fd: FormData) {
  await requirePlatformAdmin();
  const clinicId = text(fd, "clinic_id");
  const status = text(fd, "status");
  if (!CLINIC_STATUSES.includes(status)) return;
  const supabase = await createClient();
  await supabase.from("clinics").update({ status }).eq("id", clinicId);
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
}

/**
 * Super admin: picks the clinic's WhatsApp provider and connects it.
 * - meta: the clinic's Meta phone_number_id (official Cloud API).
 * - wasender: WasenderAPI session API key + webhook secret (unofficial; test
 *   project and pilot only, needs WASENDER_ENABLED=true). Both are encrypted
 *   before storage; blank fields keep the saved value; they are never shown again.
 */
export async function updateWhatsAppConnection(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePlatformAdmin();
  const id = text(fd, "clinic_id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Clinic not found." };
  const provider = text(fd, "wa_provider") || "meta";
  if (provider !== "meta" && provider !== "wasender") return { fieldErrors: { wa_provider: "Choose a provider." } };
  const raw = text(fd, "wa_phone_number_id").replace(/\s/g, "");
  if (raw && !/^[0-9]{5,30}$/.test(raw)) return { fieldErrors: { wa_phone_number_id: "The Phone number ID is digits only (Meta WhatsApp Manager > API setup)." } };
  const apiKey = text(fd, "wasender_api_key").replace(/\s/g, "");
  const webhookSecret = text(fd, "wasender_webhook_secret").replace(/\s/g, "");
  const clearWasender = fd.get("wasender_clear") === "on";

  const admin = createAdminClient(); // clinic_wa_secrets only, always filtered by clinic_id
  if (provider === "wasender" && !clearWasender) {
    if (!wasenderEnabled()) return { error: "WasenderAPI is switched off on this server (WASENDER_ENABLED)." };
    if (!secretsKeySet()) return { error: "WA_SECRETS_KEY is not set on this server, so keys cannot be stored safely." };
    if (apiKey && (apiKey.length < 10 || apiKey.length > 500)) return { fieldErrors: { wasender_api_key: "This does not look like a WasenderAPI key." } };
    if (webhookSecret && (webhookSecret.length < 8 || webhookSecret.length > 500)) return { fieldErrors: { wasender_webhook_secret: "This does not look like a webhook secret." } };
    if (!apiKey || !webhookSecret) {
      const saved = await wasenderSecrets(admin, id);
      if (!apiKey && !saved.apiKey) return { fieldErrors: { wasender_api_key: "Paste the session's API key." } };
      if (!webhookSecret && !saved.webhookSecret) return { fieldErrors: { wasender_webhook_secret: "Paste the session's webhook secret." } };
    }
  }

  // Through RLS (platform admin, aal2): proves the right to change this clinic; audited by trigger.
  const supabase = await createClient();
  const { data: updated, error } = await supabase.from("clinics")
    .update({ wa_provider: provider, wa_phone_number_id: raw || null }).eq("id", id).select("id");
  if (error) {
    if (error.code === "23505") return { fieldErrors: { wa_phone_number_id: "This number is already connected to another clinic." } };
    return { error: dbErrorMessage(error) };
  }
  if (!updated?.length) return { error: "Clinic not found." };

  if (clearWasender) {
    await admin.from("clinic_wa_secrets").delete().eq("clinic_id", id);
    await supabase.from("platform_audit_log").insert({ admin_user_id: me.userId, action: "whatsapp.wasender_removed", target: `clinic:${id}` });
  } else if (provider === "wasender" && (apiKey || webhookSecret)) {
    const row: Record<string, string> = { clinic_id: id };
    if (apiKey) row.wasender_api_key_enc = encryptSecret(apiKey);
    if (webhookSecret) row.wasender_webhook_secret_enc = encryptSecret(webhookSecret);
    const { error: sErr } = await admin.from("clinic_wa_secrets").upsert(row, { onConflict: "clinic_id" });
    if (sErr) return { error: "Could not save the WasenderAPI keys." };
    await supabase.from("platform_audit_log").insert({ admin_user_id: me.userId, action: "whatsapp.wasender_keys_set", target: `clinic:${id}` });
  }
  revalidatePath(`/admin/clinics/${id}`);
  const { data: now } = await supabase.from("clinics").select("wa_connected").eq("id", id).single();
  const name = provider === "meta" ? "Meta" : "WasenderAPI";
  return { ok: true, message: now?.wa_connected ? `WhatsApp connected through ${name}.` : `Saved. ${name} is selected but not connected yet.` };
}
