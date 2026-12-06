-- Email-code login replaces authenticator-app (TOTP) 2-step login (decided 2026-12-06).
--
-- Flow: email + password creates a Supabase session (not yet trusted). The server
-- emails a 6-digit code; when the right code is entered, the server records the
-- session in verified_sessions. private.is_aal2(), used by every privileged
-- policy (Clinic Admin, super admin), now means "this session passed the email
-- code" instead of "this session used TOTP". Policies themselves are unchanged.
--
-- All tables below are written only by server code with the secret key. They
-- have RLS enabled and NO policies, and anon/authenticated have no grants.
--
-- Also: permission helpers learn the new built-in roles.

-- ---------------------------------------------------------------------------
-- Sessions that passed the email code (or a remembered device)
-- ---------------------------------------------------------------------------
create table public.verified_sessions (
  session_id  uuid primary key references auth.sessions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  method      text not null check (method in ('email_code', 'trusted_device', 'recovery')),
  verified_at timestamptz not null default now()
);
create index verified_sessions_user_idx on public.verified_sessions (user_id);

-- ---------------------------------------------------------------------------
-- One-time login codes: only a hash is stored; single use; newest code wins
-- ---------------------------------------------------------------------------
create table public.login_codes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  session_id  uuid references auth.sessions (id) on delete cascade,  -- login codes belong to one session
  purpose     text not null default 'login' check (purpose in ('login', 'password_reset')),
  code_hash   text not null check (length(code_hash) = 64),
  expires_at  timestamptz not null,
  attempts    smallint not null default 0 check (attempts between 0 and 5),
  used_at     timestamptz,
  replaced_at timestamptz,
  ip          text check (ip is null or length(ip) <= 64),
  created_at  timestamptz not null default now(),
  check ((purpose = 'login') = (session_id is not null))
);
create index login_codes_user_idx on public.login_codes (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- "Remember this device for 30 days": hashed random token in a cookie
-- ---------------------------------------------------------------------------
create table public.trusted_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  token_hash   text not null unique check (length(token_hash) = 64),
  user_agent   text check (user_agent is null or length(user_agent) <= 300),
  expires_at   timestamptz not null,
  last_used_at timestamptz,
  created_at   timestamptz not null default now()
);
create index trusted_devices_user_idx on public.trusted_devices (user_id);

-- ---------------------------------------------------------------------------
-- Sign-in events: logins, failed attempts, code requests, resets (append-only)
-- No foreign key on purpose: events outlive deleted accounts.
-- ---------------------------------------------------------------------------
create table public.auth_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid,
  email      text check (email is null or length(email) <= 320),
  event      text not null check (event in (
    'password_ok', 'password_failed', 'code_sent', 'code_ok', 'code_failed', 'code_locked',
    'code_throttled', 'device_trusted', 'device_used', 'reset_requested', 'reset_done', 'recovery_code_issued', 'signed_out'
  )),
  ip         text check (ip is null or length(ip) <= 64),
  user_agent text check (user_agent is null or length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index auth_events_user_idx on public.auth_events (user_id, created_at desc);
create index auth_events_ip_idx on public.auth_events (ip, created_at desc);
create trigger auth_events_append_only before update or delete on public.auth_events
  for each row execute function private.reject_audit_change();

-- ---------------------------------------------------------------------------
-- Test-only mail sink: email to reserved *.test addresses is never sent; it is
-- stored here so fake accounts can sign in on the free test project.
-- ---------------------------------------------------------------------------
create table public.dev_mail_outbox (
  id         uuid primary key default gen_random_uuid(),
  to_email   text not null check (to_email ~* '\.test$'),
  subject    text not null,
  body       text not null,
  created_at timestamptz not null default now()
);
create index dev_mail_outbox_to_idx on public.dev_mail_outbox (to_email, created_at desc);

-- Lock all five tables away from the API.
alter table public.verified_sessions enable row level security;
alter table public.login_codes enable row level security;
alter table public.trusted_devices enable row level security;
alter table public.auth_events enable row level security;
alter table public.dev_mail_outbox enable row level security;
revoke all on public.verified_sessions, public.login_codes, public.trusted_devices, public.auth_events, public.dev_mail_outbox
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- "2-step login passed" now means: this session passed the email code.
-- SECURITY DEFINER because callers have no access to verified_sessions.
-- ---------------------------------------------------------------------------
create or replace function private.is_aal2()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.verified_sessions v
     where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
       and v.user_id = auth.uid()
  )
$$;
revoke all on function private.is_aal2() from public, anon;
grant execute on function private.is_aal2() to authenticated, service_role;

-- Lets the app ask "has my session passed the email code?" without table access.
create function public.my_session_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.is_aal2() $$;
revoke all on function public.my_session_verified() from public, anon;
grant execute on function public.my_session_verified() to authenticated;

-- ---------------------------------------------------------------------------
-- Permission helpers learn the new built-in roles
--   sonographer: patients + clinical records (ultrasound)
--   assistant:   patients + clinical records (enters ultrasound details, vitals)
--   cashier:     patients (lookup) + billing
--   pharmacist:  dispensary (same as dispenser)
-- ---------------------------------------------------------------------------
create or replace function private.can_write_patients()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'receptionist', 'nurse', 'sonographer', 'assistant', 'cashier')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;

create or replace function private.can_read_clinical()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'nurse', 'sonographer', 'assistant')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;

create or replace function private.can_bill()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (private.current_staff_role() in ('receptionist', 'cashier') or private.is_clinic_admin()) and private.clinic_has_pro(),
    false)
$$;

create or replace function private.can_dispense()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (private.current_staff_role() in ('dispenser', 'pharmacist') or private.is_clinic_admin()) and private.clinic_has_pro(),
    false)
$$;
