import "server-only";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * One-time invite links. Uses the secret key (server only) because creating auth
 * users requires it. These helpers never touch clinic data tables; callers insert
 * the staff row themselves (via RLS where possible) with an explicit clinic_id.
 */

type FoundUser = {
  user_id: string;
  banned: boolean;
  activated: boolean;
  staff_clinic_id: string | null;
  is_platform_admin: boolean;
};

export type InviteResult =
  | { ok: true; userId: string; link: string; createdUser: boolean }
  | { ok: false; error: string };

export async function siteOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function findUser(email: string): Promise<FoundUser | null> {
  const { data, error } = await createAdminClient().rpc("admin_find_user", { p_email: email });
  if (error) throw new Error(`admin_find_user: ${error.message}`);
  return (data as FoundUser[])[0] ?? null;
}

function buildLink(origin: string, props: { hashed_token: string; verification_type: string }) {
  const params = new URLSearchParams({ token_hash: props.hashed_token, type: props.verification_type });
  return `${origin}/auth/confirm?${params.toString()}`;
}

/** Invite a person who has no MamaCare account yet (or a removed former staff member). */
export async function issueInvite(email: string, name: string): Promise<InviteResult> {
  const admin = createAdminClient();
  const existing = await findUser(email);
  const origin = await siteOrigin();

  if (existing) {
    if (existing.is_platform_admin || existing.staff_clinic_id) {
      return { ok: false, error: "This email already has a MamaCare account. Use a different email." };
    }
    // Former staff member (removed earlier) or an unfinished invite: re-enable and send a fresh link.
    if (existing.banned) {
      const { error } = await admin.auth.admin.updateUserById(existing.user_id, { ban_duration: "none" });
      if (error) return { ok: false, error: "Could not re-enable this account." };
    }
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error || !data.properties) return { ok: false, error: "Could not create the invite link." };
    return { ok: true, userId: existing.user_id, link: buildLink(origin, data.properties), createdUser: false };
  }

  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { data: { name } },
  });
  if (error || !data.properties || !data.user) return { ok: false, error: "Could not create the invite link." };
  return { ok: true, userId: data.user.id, link: buildLink(origin, data.properties), createdUser: true };
}

/** Fresh link for someone already invited to `clinicId` who has not set a password yet. */
export async function reissueInvite(email: string, clinicId: string): Promise<InviteResult> {
  const existing = await findUser(email);
  if (!existing || existing.staff_clinic_id !== clinicId) {
    return { ok: false, error: "No pending invite found for this person." };
  }
  if (existing.activated) return { ok: false, error: "This person has already set up their account." };
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties) return { ok: false, error: "Could not create the invite link." };
  return { ok: true, userId: existing.user_id, link: buildLink(await siteOrigin(), data.properties), createdUser: false };
}

/** Undo a just-created auth user when the follow-up insert failed. */
export async function discardInvitedUser(userId: string) {
  await createAdminClient().auth.admin.deleteUser(userId);
}

/** Block a removed staff member from signing in again (their history stays). */
export async function blockLogin(userId: string) {
  await createAdminClient().auth.admin.updateUserById(userId, { ban_duration: "876000h" });
}
