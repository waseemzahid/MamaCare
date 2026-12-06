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

Seeded accounts (all `@mamacare.test`): `superadmin@`, `admin.a@`, `doctor.a@`, `reception.a@`, `nurse.a@`, `dispenser.a@`,
`sonographer.a@`, `pharmacist.a@`, `cashier.a@`, `assistant.a@`, `admin.b@`, `doctor.b@`, `reception.b@`. By default they all use
`SEED_USER_PASSWORD`. For a random password per account run `npm run seed:passwords` then `npm run seed`: this writes
`.seed-passwords.local.json` (read by the seed and tests) and `login-details.local.txt` (gitignored, never commit).
The 6-digit login code for these accounts is stored in the `dev_mail_outbox` table (mail to `.test` is never sent).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm test` | Seed fake data + cross-clinic isolation tests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run db:push` | Apply migrations to the linked Supabase project |

CI (GitHub Actions) runs lint, types, isolation tests against a throwaway local Supabase, and a build on every push.
