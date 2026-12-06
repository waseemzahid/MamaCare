import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "./env";

/**
 * Passwords of the FAKE seeded accounts. If .seed-passwords.local.json exists
 * (gitignored; written by `npm run seed:passwords`) each account has its own
 * random password; otherwise (CI) all use SEED_USER_PASSWORD.
 */
export const PASSWORD_FILE = join(process.cwd(), ".seed-passwords.local.json");

let cache: Record<string, string> | null = null;

export function passwordFor(email: string): string {
  if (cache === null) cache = existsSync(PASSWORD_FILE) ? JSON.parse(readFileSync(PASSWORD_FILE, "utf8")) : {};
  return cache![email.toLowerCase()] ?? env("SEED_USER_PASSWORD");
}
