import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Refreshes the session once so new app_metadata (e.g. a changed role) reaches the
 * JWT. If access still fails afterwards, the user is signed out.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.refreshSession();

  const next = request.nextUrl.searchParams.get("next") ?? "/dashboard";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  let ok = false;
  if (!error && data.user) {
    const { data: staff } = await supabase
      .from("staff")
      .select("id")
      .eq("user_id", data.user.id)
      .maybeSingle();
    ok = Boolean(staff);
  }

  const url = request.nextUrl.clone();
  url.search = "";
  url.pathname = ok ? safeNext : "/auth/signout";
  if (!ok) url.search = "?reason=no_access";
  return NextResponse.redirect(url);
}
