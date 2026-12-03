import "server-only";

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * SERVER ONLY. Secret-key client that BYPASSES Row Level Security.
 *
 * Rules (see CLAUDE.md):
 * - The `server-only` import above makes any client-side import fail the build.
 * - Every query on a clinic table MUST filter by clinic_id explicitly.
 * - Never return raw rows from this client to the browser without that filter.
 */
export function createAdminClient() {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) throw new Error("Missing environment variable SUPABASE_SECRET_KEY");
  if (typeof window !== "undefined") {
    throw new Error("createAdminClient() must never run in the browser");
  }

  return createClient(SUPABASE_URL, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
