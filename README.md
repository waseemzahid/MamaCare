# MamaCare PK

Multi-tenant maternity and child clinic platform. Read [CLAUDE.md](CLAUDE.md) first: roles, isolation rules and conventions.

**Testing uses free tiers and FAKE data only.**

## Setup (test project)

1. Create a free Supabase project for testing. In the dashboard:
   - Authentication → Sign In / Providers: turn **off** "Allow new users to sign up".
   - Authentication → Multi-Factor: TOTP enabled (default).
2. `cp .env.example .env.local` and fill in the URL, publishable key and secret key
   (Project Settings → API Keys). Set `ALLOW_FAKE_SEED=true` on this test project only.
3. `npx supabase login` then `npx supabase link --project-ref <ref>`.
4. `npm install`, then `npm run db:push` to apply migrations.
5. `npm test` seeds fake users and patients and runs the isolation tests.
6. `npm run dev` and sign in at `/login` (staff) or `/admin/login` (super admin).

Seeded accounts (password = `SEED_USER_PASSWORD`): `superadmin@`, `admin.a@`, `doctor.a@`, `reception.a@`, `nurse.a@`, `dispenser.a@`,
`admin.b@`, `doctor.b@`, `reception.b@` — all `@mamacare.test`. 2-step login secrets for the super admin
and Clinic Admins are in `.seed-secrets.local.json` (add the secret to an authenticator app to sign in by hand).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm test` | Seed fake data + cross-clinic isolation tests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run db:push` | Apply migrations to the linked Supabase project |

CI (GitHub Actions) runs lint, types, isolation tests against a throwaway local Supabase, and a build on every push.
