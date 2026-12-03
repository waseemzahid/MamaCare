import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const REASONS = new Set(["no_access", "not_admin", "signed_out"]);

/** Signs the user out (used when a session has no valid access) and returns to a login page. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();

  const params = request.nextUrl.searchParams;
  const reason = REASONS.has(params.get("reason") ?? "") ? params.get("reason")! : "signed_out";
  const url = request.nextUrl.clone();
  url.pathname = params.get("portal") === "admin" ? "/admin/login" : "/login";
  url.search = `?error=${reason}`;
  return NextResponse.redirect(url);
}
