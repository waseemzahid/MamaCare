-- WhatsApp provider per clinic: the super admin picks Meta (official Cloud API)
-- or WasenderAPI (unofficial, linked-device session; test project and pilot only,
-- needs legal sign-off before real patients). Everything after the message
-- arrives (danger rules, alerts, inbox, isolation) is the same for both.

alter table public.clinics
  add column wa_provider text not null default 'meta' check (wa_provider in ('meta', 'wasender')),
  add column wa_connected boolean not null default false;
comment on column public.clinics.wa_provider is
  'WhatsApp provider for this clinic: meta (Cloud API) or wasender (WasenderAPI). Set by the super admin.';
comment on column public.clinics.wa_connected is
  'Derived by triggers: meta has a phone_number_id, or wasender has an API key and webhook secret. Never set directly.';

-- WasenderAPI credentials, encrypted by the server (AES-256-GCM, WA_SECRETS_KEY)
-- before they reach the database. RLS on and NO policies: no staff member, no
-- super admin session and no anonymous user can read or write this table through
-- the API. Only server code with the secret key touches it, filtered by clinic_id.
create table public.clinic_wa_secrets (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  wasender_api_key_enc text check (wasender_api_key_enc is null or length(wasender_api_key_enc) <= 2000),
  wasender_webhook_secret_enc text check (wasender_webhook_secret_enc is null or length(wasender_webhook_secret_enc) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.clinic_wa_secrets enable row level security;
revoke all on public.clinic_wa_secrets from anon, authenticated;
comment on table public.clinic_wa_secrets is
  'Encrypted WasenderAPI credentials per clinic. No RLS policies on purpose: secret-key server code only.';

-- wa_connected follows the provider and its settings.
create or replace function private.clinic_wa_connected(p_clinic uuid, p_provider text, p_phone_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_provider
    when 'meta' then p_phone_id is not null
    when 'wasender' then exists (
      select 1 from public.clinic_wa_secrets s
      where s.clinic_id = p_clinic
        and s.wasender_api_key_enc is not null
        and s.wasender_webhook_secret_enc is not null)
    else false
  end;
$$;
revoke all on function private.clinic_wa_connected(uuid, text, text) from public, anon, authenticated;

create or replace function private.set_clinic_wa_connected()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.wa_connected := private.clinic_wa_connected(new.id, new.wa_provider, new.wa_phone_number_id);
  return new;
end;
$$;

create trigger clinics_wa_connected before insert or update on public.clinics
  for each row execute function private.set_clinic_wa_connected();

create or replace function private.touch_clinic_wa_secrets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger clinic_wa_secrets_touch before update on public.clinic_wa_secrets
  for each row execute function private.touch_clinic_wa_secrets();

create or replace function private.refresh_clinic_wa_connected()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := case when tg_op = 'DELETE' then old.clinic_id else new.clinic_id end;
begin
  -- Fires clinics_wa_connected for that one clinic, only when the value changes.
  update public.clinics c
     set wa_connected = private.clinic_wa_connected(c.id, c.wa_provider, c.wa_phone_number_id)
   where c.id = v_clinic
     and c.wa_connected is distinct from private.clinic_wa_connected(c.id, c.wa_provider, c.wa_phone_number_id);
  return null;
end;
$$;

-- AFTER, so the secrets row is visible when wa_connected is recomputed.
create trigger clinic_wa_secrets_refresh after insert or update or delete on public.clinic_wa_secrets
  for each row execute function private.refresh_clinic_wa_connected();

-- Existing Meta connections.
update public.clinics set wa_connected = wa_phone_number_id is not null where wa_provider = 'meta';
