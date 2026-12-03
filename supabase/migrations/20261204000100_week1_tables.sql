-- Week 1 core tables (Design Document Section 8, platform + clinic/staff + audit groups).
-- RLS is enabled on every table in this migration, so they are deny-all until the
-- policies in the next migration are applied.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.clinic_type as enum ('clinic', 'maternity_home', 'hospital');
create type public.clinic_status as enum ('active', 'suspended', 'offboarded');
create type public.staff_role as enum ('clinic_admin', 'doctor', 'receptionist', 'nurse', 'dispenser');
create type public.plan_tier as enum ('basic', 'pro', 'premium');
create type public.subscription_status as enum ('pilot', 'trial', 'active', 'past_due', 'cancelled');

-- ---------------------------------------------------------------------------
-- Shared helpers (private schema is not exposed through the Data API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform tables (super admin only, plus narrow read access for own clinic)
-- ---------------------------------------------------------------------------
create table public.clinics (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(btrim(name)) between 2 and 200),
  city            text not null check (length(btrim(city)) between 2 and 100),
  type            public.clinic_type not null default 'clinic',
  phone           text,
  whatsapp_number text unique,           -- each WhatsApp number maps to exactly one clinic
  status          public.clinic_status not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.clinics is 'Tenants. Plan lives in subscriptions (single source of truth).';

create table public.subscriptions (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null unique references public.clinics (id) on delete restrict,
  plan          public.plan_tier not null default 'basic',
  status        public.subscription_status not null default 'pilot',
  pilot_ends_at timestamptz,
  renews_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table public.platform_admins is
  'The single super admin identity. Rows are created only by SQL/seed, never through the API.';
-- Exactly one super admin (Design Document Section 4).
create unique index platform_admins_single_row on public.platform_admins ((true));

create table public.platform_audit_log (
  id            bigint generated always as identity primary key,
  admin_user_id uuid,                     -- null = server/system action (e.g. seed script)
  action        text not null,
  target        text,
  created_at    timestamptz not null default now()
);
create index platform_audit_log_created_at_idx on public.platform_audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Clinic tables (protected by clinic-level RLS)
-- ---------------------------------------------------------------------------
create table public.staff (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references auth.users (id) on delete cascade, -- one clinic per account
  clinic_id  uuid not null references public.clinics (id) on delete restrict,
  name       text not null check (length(btrim(name)) between 2 and 200),
  role       public.staff_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index staff_clinic_id_idx on public.staff (clinic_id);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  clinic_id  uuid not null references public.clinics (id) on delete restrict,
  user_id    uuid,                        -- actor; null = server/system action
  action     text not null,
  record_ref text,
  created_at timestamptz not null default now()
);
create index audit_log_clinic_id_created_at_idx on public.audit_log (clinic_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger clinics_set_updated_at before update on public.clinics
  for each row execute function private.set_updated_at();
create trigger subscriptions_set_updated_at before update on public.subscriptions
  for each row execute function private.set_updated_at();
create trigger staff_set_updated_at before update on public.staff
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Lock down: RLS on, no anonymous access, no TRUNCATE (TRUNCATE ignores RLS).
-- ---------------------------------------------------------------------------
alter table public.clinics            enable row level security;
alter table public.subscriptions      enable row level security;
alter table public.platform_admins    enable row level security;
alter table public.platform_audit_log enable row level security;
alter table public.staff              enable row level security;
alter table public.audit_log          enable row level security;

revoke all on public.clinics, public.subscriptions, public.platform_admins,
              public.platform_audit_log, public.staff, public.audit_log
  from anon;
revoke truncate, references, trigger on public.clinics, public.subscriptions, public.platform_admins,
              public.platform_audit_log, public.staff, public.audit_log
  from authenticated;
