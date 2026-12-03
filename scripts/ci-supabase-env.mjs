// Reads `supabase status -o json` on stdin and appends the app's env vars to $GITHUB_ENV.
// Handles both the newer (publishable/secret) and older (anon/service_role) key names.
import { appendFileSync, readFileSync } from "node:fs";

const status = JSON.parse(readFileSync(0, "utf8"));
const pick = (...names) => {
  for (const n of names) if (status[n]) return status[n];
  throw new Error(`supabase status is missing ${names.join(" / ")}`);
};

const vars = {
  NEXT_PUBLIC_SUPABASE_URL: pick("API_URL"),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pick("PUBLISHABLE_KEY", "ANON_KEY"),
  SUPABASE_SECRET_KEY: pick("SECRET_KEY", "SERVICE_ROLE_KEY"),
};

for (const [k, v] of Object.entries(vars)) {
  console.log(`::add-mask::${v}`);
  appendFileSync(process.env.GITHUB_ENV, `${k}=${v}\n`);
}
console.log(`Configured ${Object.keys(vars).join(", ")}`);
