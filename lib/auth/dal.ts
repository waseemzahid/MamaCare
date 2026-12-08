import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStaffRole, loginCodeRequired, type StaffRole } from "./roles";

/**
 * Data Access Layer: the only place that decides who the caller is.
 * Call requireStaff() / requirePlatformAdmin() in every layout, page, server
 * action and route handler that touches data. RLS enforces the same rules again
 * in the database. Results are deduplicated per request, never cached across requests.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Portal = "staff" | "admin";

export type SessionClaims = {
  sub: string;
  email?: string;
  aal?: string;
  session_id?: string;
  app_metadata?: { clinic_id?: string; role?: string };
};

export type StaffContext = {
  userId: string;
  email: string | null;
  /** "aal2" once this session passed the emailed login code, else "aal1". */
  aal: string;
  staff: { id: string; name: string; role: StaffRole };
  clinic: { id: string; name: string; city: string; type: string };
};

/** Verified JWT claims for the current request, or null when signed out. */
export const getClaims = cache(async (): Promise<SessionClaims | null> => {
  await connection(); // per-request auth: never prerendered
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims as unknown as SessionClaims;
});

/** True when this session passed the emailed login code (or a remembered device). */
export const sessionVerified = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_session_verified");
  return data === true;
});

/** Reads the caller's own platform_admins row (RLS: select-self only). */
export const isPlatformAdmin = cache(async (userId: string): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data);
});

export async function requireSignedIn(portal: Portal): Promise<SessionClaims> {
  const claims = await getClaims();
  if (!claims) redirect(portal === "admin" ? "/admin/login" : "/login");
  return claims;
}

export const requireStaff = cache(async (): Promise<StaffContext> => {
  const claims = await requireSignedIn("staff");

  const supabase = await createClient();
  // Three independent checks, asked together: one wait instead of three.
  const [platformAdmin, { data: staff }, verified] = await Promise.all([
    isPlatformAdmin(claims.sub),
    supabase.from("staff").select("id, name, role, clinic_id, clinics(id, name, city, type)").eq("user_id", claims.sub).maybeSingle(),
    sessionVerified(),
  ]);
  if (platformAdmin) redirect("/admin");

  if (!staff) {
    // RLS hides the row when the clinic is not active, the token is stale, or the
    // user is not staff. Find out which, using only the verified JWT clinic_id.
    const clinicId = claims.app_metadata?.clinic_id;
    if (clinicId && UUID.test(clinicId)) {
      // Admin client (bypasses RLS): filtered by the caller's own clinic_id, reads status only.
      const { data: clinic } = await createAdminClient()
        .from("clinics")
        .select("status")
        .eq("id", clinicId)
        .maybeSingle();
      if (clinic && clinic.status !== "active") redirect("/suspended");
      redirect("/auth/refresh?next=/dashboard");
    }
    redirect("/auth/signout?reason=no_access");
  }

  const clinicRel = Array.isArray(staff.clinics) ? staff.clinics[0] : staff.clinics;
  if (!clinicRel || !isStaffRole(staff.role)) redirect("/auth/signout?reason=no_access");

  const role = staff.role;
  if (loginCodeRequired(role) && !verified) redirect("/mfa");

  return {
    userId: claims.sub,
    email: claims.email ?? null,
    aal: verified ? "aal2" : "aal1",
    staff: { id: staff.id, name: staff.name, role },
    clinic: {
      id: clinicRel.id,
      name: clinicRel.name,
      city: clinicRel.city,
      type: clinicRel.type,
    },
  };
});

export const requirePlatformAdmin = cache(async () => {
  const claims = await requireSignedIn("admin");
  const [platformAdmin, verified] = await Promise.all([isPlatformAdmin(claims.sub), sessionVerified()]);
  if (!platformAdmin) {
    redirect("/auth/signout?reason=not_admin&portal=admin");
  }
  if (!verified) redirect("/admin/mfa");
  return { userId: claims.sub, email: claims.email ?? null };
});
