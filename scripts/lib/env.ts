import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return value;
}

/** Refuse to seed fake data anywhere except a local stack or an explicitly marked test project. */
export function assertFakeDataTarget(url: string) {
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url);
  if (!local && process.env.ALLOW_FAKE_SEED !== "true") {
    throw new Error(
      "Refusing to seed: target is not local. Set ALLOW_FAKE_SEED=true only for the free-tier TEST project.",
    );
  }
}
