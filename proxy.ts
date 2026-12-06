import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

const PUBLIC_PATHS = ["/", "/login", "/admin/login", "/suspended", "/auth/signout", "/auth/confirm", "/forgot-password", "/reset-password"];

export async function proxy(request: NextRequest) {
  const { response, claims } = await updateSession(request);
  const { pathname } = request.nextUrl;

  // /r/<token>: patient report links (no sign-in; the token is the key).
  // /api/whatsapp/ and /api/cron/ check their own signature or secret.
  const selfAuthenticated = pathname.startsWith("/api/whatsapp/") || pathname.startsWith("/api/cron/");
  if (!claims && !PUBLIC_PATHS.includes(pathname) && !pathname.startsWith("/r/") && !selfAuthenticated) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.startsWith("/admin") ? "/admin/login" : "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
