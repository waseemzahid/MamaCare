import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "../../scripts/lib/env";
import { passwordFor } from "../../scripts/lib/passwords";

export const url = env("NEXT_PUBLIC_SUPABASE_URL");
const publishableKey = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

const noPersist = { auth: { persistSession: false, autoRefreshToken: false } } as const;

/** Unauthenticated client (publishable key). */
export function anonClient(): SupabaseClient {
  return createClient(url, publishableKey, noPersist);
}

/**
 * Secret-key client. Used ONLY by the test harness to verify that data did not
 * change behind the scenes. Never used to perform the attacks themselves.
 */
export const service = createClient(url, env("SUPABASE_SECRET_KEY"), noPersist);

export type SignedIn = { client: SupabaseClient; userId: string; email: string; sessionId: string };

function sessionIdOf(accessToken: string): string {
  return JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8")).session_id;
}

/**
 * Signs a seeded user in with email + password. With mfa: true the session is
 * also marked as having passed the emailed login code, exactly as the app does
 * after a correct code (the code flow itself is tested in login-code.test.ts).
 */
export async function signIn(email: string, opts: { mfa?: boolean } = {}): Promise<SignedIn> {
  const client = anonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password: passwordFor(email) });
  if (error || !data.user || !data.session) throw new Error(`sign in ${email}: ${error?.message}`);
  const sessionId = sessionIdOf(data.session.access_token);
  if (opts.mfa) {
    const { error: vErr } = await service.from("verified_sessions").insert({ session_id: sessionId, user_id: data.user.id, method: "email_code" });
    if (vErr) throw new Error(`verify session ${email}: ${vErr.message}`);
    const { data: ok } = await client.rpc("my_session_verified");
    if (ok !== true) throw new Error(`${email} session not verified`);
  }
  return { client, userId: data.user.id, email, sessionId };
}

/** Postgres "insufficient privilege" / RLS violation. */
export const RLS_DENIED = "42501";
