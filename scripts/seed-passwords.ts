/**
 * Gives every FAKE seeded account its own random password.
 * Writes .seed-passwords.local.json (read by the seed and the tests) and
 * login-details.local.txt (for people). Both are gitignored: never commit them.
 * Then run `npm run seed` to apply. Run: npm run seed:passwords
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { CLINIC_A_ID, CLINIC_B_ID, SEED_USERS } from "./lib/fixtures";
import { PASSWORD_FILE } from "./lib/passwords";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

function randomPassword(): string {
  for (;;) {
    const p = Array.from(randomBytes(14), (b) => ALPHABET[b % ALPHABET.length]).join("");
    if (/[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p)) return p;
  }
}

const map: Record<string, string> = {};
for (const u of SEED_USERS) map[u.email.toLowerCase()] = randomPassword();
writeFileSync(PASSWORD_FILE, JSON.stringify(map, null, 2) + "\n");

const site = "https://mamacare-pk.vercel.app";
const clinicName = (id?: string) => (id === CLINIC_A_ID ? "Clinic A" : id === CLINIC_B_ID ? "Clinic B" : "");
const lines = [
  "MamaCare PK - FAKE TEST ACCOUNTS (test data only). Do not share or commit this file.",
  `Generated: ${new Date().toISOString()}`,
  "",
  `Staff sign-in:       ${site}/login`,
  `Super Admin sign-in: ${site}/admin/login`,
  "",
  "After the password a 6-digit email code is asked. Mail to @mamacare.test is never sent:",
  "the code is stored in the dev_mail_outbox table (Supabase > Table editor > dev_mail_outbox).",
  "",
  "Role".padEnd(30) + "Email".padEnd(32) + "Password",
  "-".repeat(78),
  ...SEED_USERS.map((u) => {
    const role = u.kind === "super_admin" ? "Super Admin" : `${u.role} (${clinicName(u.clinicId)})`;
    return role.padEnd(30) + u.email.padEnd(32) + map[u.email.toLowerCase()];
  }),
  "",
];
writeFileSync("login-details.local.txt", lines.join("\n"));
console.log(`Wrote ${PASSWORD_FILE} and login-details.local.txt. Now run: npm run seed`);
