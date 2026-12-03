import { existsSync, readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "../../scripts/lib/env";
import { SEED_SECRETS_FILE } from "../../scripts/lib/fixtures";
import { totp } from "../../scripts/lib/totp";

export const url = env("NEXT_PUBLIC_SUPABASE_URL");
const publishableKey = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const password = env("SEED_USER_PASSWORD");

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

function seedSecrets(): Record<string, string> {
  if (!existsSync(SEED_SECRETS_FILE)) throw new Error("Run `npm run seed` first");
  return JSON.parse(readFileSync(SEED_SECRETS_FILE, "utf8"));
}

export type SignedIn = { client: SupabaseClient; userId: string; email: string };

/** Signs a seeded user in. With mfa: true, also completes TOTP (session becomes aal2). */
export async function signIn(email: string, opts: { mfa?: boolean } = {}): Promise<SignedIn> {
  const client = anonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`sign in ${email}: ${error?.message}`);

  if (opts.mfa) {
    const secret = seedSecrets()[email];
    if (!secret) throw new Error(`No TOTP secret for ${email}; run npm run seed`);
    const factors = await client.auth.mfa.listFactors();
    const factor = factors.data?.totp[0];
    if (!factor) throw new Error(`No verified TOTP factor for ${email}`);

    for (let attempt = 0; ; attempt++) {
      const { error: verifyError } = await client.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: totp(secret),
      });
      if (!verifyError) break;
      if (attempt >= 1) throw new Error(`TOTP verify ${email}: ${verifyError.message}`);
      // Code may already have been used in this 30 s window: wait for the next one.
      await new Promise((r) => setTimeout(r, 30_500 - (Date.now() % 30_000)));
    }
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.data?.currentLevel !== "aal2") throw new Error(`${email} did not reach aal2`);
  }

  return { client, userId: data.user.id, email };
}

/** Postgres "insufficient privilege" / RLS violation. */
export const RLS_DENIED = "42501";
