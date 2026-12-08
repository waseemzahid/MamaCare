# MamaCare PK

Multi-tenant clinic platform for maternity and child care in Pakistan: one record from pregnancy until the child turns five, plus (later) a WhatsApp AI assistant. Source of truth: `docs/MamaCare_PK___Product_Design_Document.pdf` (see Sections 4, 6, 8, 10, 12). Product context: `docs/MamaCare_PK___Product_Overview.pdf`.

**The most important requirement in the whole project: no clinic can ever see another clinic's data, and the super admin can never read patient/clinic data.**

## Roles

| Level | Identity | Scope |
|---|---|---|
| Super Admin | Row in `platform_admins` (NOT a staff role). One account, the founder. | Manages clinics, subscriptions, platform audit log. Never reads clinic data in the app. Holds the encrypted daily backup of all clinics and can export one clinic's records on request with the server-side CLI (`npm run export:clinic`). Never sets or sees passwords. |
| Clinic Admin (Owner) | `staff.role = 'clinic_admin'` | Everything inside their own clinic. At least one per clinic. Cannot change own plan or suspend clinic. |
| Doctor, Receptionist, Nurse, Dispenser, Sonographer, Pharmacist, Cashier, Assistant | `staff.role` | Least privilege inside their own clinic. The Clinic Admin assigns these built-in roles (fixed permissions in `private.can_*` helpers and `lib/auth/guards.ts`). |

- One auth account belongs to exactly one clinic (MVP). Staff working at two clinics use two accounts.
- Public signup is disabled. All accounts are created by invite (super admin invites Clinic Admin; Clinic Admin invites staff).
- Login is password + a 6-digit code from an **authenticator app** (TOTP via Supabase MFA; QR setup on first sign-in), with an emailed code as the fallback ("Email me a code instead"). Required for the super admin always, and for every staff role unless `LOGIN_CODE_FOR_ALL_ROLES=false` (then Clinic Admin, doctor and pharmacist only). A session that passed either step is a row in `verified_sessions` (the authenticator step is recorded only after the server sees an aal2 JWT); `private.is_aal2()` checks that row, so every privileged policy still says "aal2". Email codes: HMAC-only storage, 10 min, single use, 5 tries, resend 1/60 s and 5/h, every event in `auth_events`. Lost phone: `npm run reset:authenticator -- <email>`. Super Admin recovery: `npm run recover:admin` (CLI only).

## Isolation rules (non-negotiable)

1. Every clinic data table has `clinic_id uuid not null` and RLS enabled with policies of the form `clinic_id = (select private.current_clinic_id())`. That helper reads `clinic_id`/`role` from the JWT (`private.jwt_clinic_id()`, `private.jwt_role()`) and cross-checks them against the `staff` row and `clinics.status`, so stale tokens lose access at once.
2. `clinic_id` and `role` live in the JWT **`app_metadata`**, never `user_metadata` (users can edit user_metadata). Only server code using the secret key writes app_metadata.
3. The `staff` table is the source of truth for role/clinic. A database trigger (`private.sync_staff_claims`) copies `clinic_id`/`role` into `app_metadata` on every staff insert/update/delete. `staff.clinic_id` and `user_id` are immutable; nobody can change their own role; an active clinic always keeps one Clinic Admin.
4. Suspended/offboarded clinics: access is blocked in the database by checking `clinics.status` (not the JWT, which may be stale up to 1 hour).
5. Platform admin policies exist ONLY on `clinics`, `subscriptions`, `platform_audit_log`, `platform_admins`. **Never add a platform-admin policy to a clinic data table.**
6. Staff may SELECT their own `clinics` row; the Clinic Admin may SELECT their own `subscriptions` row. Staff never write platform tables.
7. `subscriptions` is the single source of truth for a clinic's plan (no `plan` column on `clinics`).
8. Audit logs (`audit_log`, `platform_audit_log`) are append-only, enforced by triggers even for the service role. Staff and clinic/subscription changes are audited automatically by triggers. Privileged policies (Clinic Admin, super admin) also require `aal2` in the database. `platform_admins` rows are created only by seed/SQL, never via the API.
9. Files (later) are stored under `clinic_id/...` with matching storage policies and time-limited signed URLs.
10. Patients are never shared across clinics.
11. Every new table ships with isolation tests in `tests/isolation/` before it is merged.

## Secrets

- **Never use the service/secret key in client code.** It is only available via `lib/supabase/admin.ts`, which imports `server-only`.
- Every server query that uses the admin client must filter by `clinic_id` explicitly (it bypasses RLS).
- Email goes through `lib/email.ts` only (Brevo, then Resend; `docs/operations/email.md`). Every attempt is in `email_log`: masked address, never content.
- Never commit `.env*` files except `.env.example`. Never paste keys into chat, issues or logs.
- Testing uses free tiers and **fake data only**. Never put real patient data anywhere outside the paid production setup.

## Stack (do not change without asking)

Next.js (App Router, TypeScript) · Tailwind CSS · shadcn/ui · Supabase (Postgres, Auth, Storage, RLS) via `@supabase/ssr` · Vitest for tests · Vercel hosting. PWA and Urdu UI come later. Ask before adding any paid service or new dependency category.

## Layout

```
app/                    Next.js routes
  (staff)/              staff app (main domain)
  admin/                super admin (moves to admin.mamacare.pk later)
  login/, mfa/          auth screens
components/             UI (components/ui = shadcn)
lib/supabase/
  client.ts             browser client (publishable key)
  server.ts             server client bound to the user's cookies (RLS applies)
  admin.ts              server-only secret-key client (bypasses RLS)
lib/auth/               session + role helpers
supabase/migrations/    versioned SQL (Supabase CLI)
supabase/seed/          fake-data seed script
tests/isolation/        cross-clinic isolation tests (must pass on every push)
```

## Conventions

- Schema changes only through new files in `supabase/migrations/` (never edit an applied migration).
- SQL: snake_case, `uuid` primary keys (`gen_random_uuid()`), `created_at timestamptz default now()`, RLS enabled in the same migration that creates the table.
- Authorization is enforced on the server and in the database, never only by hiding UI.
- Route protection: `proxy`/middleware refreshes the session; each layout re-checks role and AAL on the server.
- Small, reviewable commits with clear messages.
- Commands: `npm run dev`, `npm run lint`, `npm test` (isolation tests), `npm run seed` (fake data).
