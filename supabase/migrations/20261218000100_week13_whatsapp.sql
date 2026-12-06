-- Week 13: WhatsApp Cloud API (Design Document Sections 4, 5, 6 and 10).
--
-- - Each clinic's WhatsApp Business number is identified by its Meta
--   phone_number_id, stored on clinics (unique: one number, one clinic). The
--   webhook maps every incoming message to exactly one clinic through it.
-- - messages holds every WhatsApp message in or out. Clinic data: clinic_id +
--   RLS, readable by the roles that talk to patients. The webhook and the
--   sender write it with the secret key (always filtering by clinic_id); staff
--   may only add a reply inside Meta's 24-hour customer-service window.
-- - persons.whatsapp_opt_in: automatic messages (reminders) only go to people
--   who agreed. "STOP" from the patient turns it off.
-- - The super admin sees message COUNTS per clinic only (usage view), through
--   a function. There is no platform-admin policy on messages.

-- ---------------------------------------------------------------------------
-- Clinic number, patient opt-in
-- ---------------------------------------------------------------------------
alter table public.clinics
  add column wa_phone_number_id text unique
    check (wa_phone_number_id is null or wa_phone_number_id ~ '^[0-9]{5,30}$');
comment on column public.clinics.wa_phone_number_id is
  'Meta WhatsApp Cloud API phone_number_id of this clinic''s number. Set by the super admin.';

alter table public.persons
  add column whatsapp_opt_in boolean not null default false,
  add column whatsapp_opt_in_at timestamptz;

create function private.stamp_whatsapp_opt_in()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.whatsapp_opt_in and (tg_op = 'INSERT' or not old.whatsapp_opt_in) then
    new.whatsapp_opt_in_at := now();
  elsif not new.whatsapp_opt_in then
    new.whatsapp_opt_in_at := null;
  elsif tg_op = 'UPDATE' then
    new.whatsapp_opt_in_at := old.whatsapp_opt_in_at;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_whatsapp_opt_in() from public, anon, authenticated;
create trigger persons_whatsapp_opt_in before insert or update on public.persons
  for each row execute function private.stamp_whatsapp_opt_in();

-- ---------------------------------------------------------------------------
-- Who may read and answer WhatsApp messages
-- ---------------------------------------------------------------------------
create function private.can_message()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'receptionist', 'nurse', 'assistant')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create type public.message_direction as enum ('in', 'out');
create type public.message_status as enum (
  'received',        -- incoming
  'queued', 'sent', 'delivered', 'read', 'failed',
  'not_configured',  -- WhatsApp API keys not set: nothing was sent
  'blocked'          -- test project: recipient not on the allow-list
);

create table public.messages (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id     uuid,
  phone         text not null check (phone ~ '^\+[0-9]{8,15}$'),
  direction     public.message_direction not null,
  kind          text not null default 'text' check (kind in ('text', 'template', 'audio', 'image', 'document', 'other')),
  body          text check (body is null or length(body) <= 4096),
  template_name text check (template_name is null or length(template_name) <= 100),
  source        text not null check (source in ('patient', 'staff', 'reminder', 'danger_reply', 'auto_reply', 'staff_alert', 'system')),
  wa_message_id text unique check (wa_message_id is null or length(wa_message_id) <= 200),
  status        public.message_status not null,
  error         text check (error is null or length(error) <= 300),
  sent_by       uuid default auth.uid(),
  reminder_id   uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, clinic_id),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index messages_clinic_phone_idx on public.messages (clinic_id, phone, created_at desc);
create index messages_clinic_created_idx on public.messages (clinic_id, created_at desc);
create index messages_reminder_idx on public.messages (reminder_id) where reminder_id is not null;
comment on table public.messages is
  'Every WhatsApp message in or out, per clinic. Written by the webhook/sender (secret key) or as a staff reply inside the 24-hour window.';

-- A staff member (signed-in user) may only add a plain-text reply to someone
-- who wrote to this clinic in the last 24 hours (Meta's free-form window).
-- Everything else about the row is fixed here.
create function private.guard_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new; -- server (secret key): webhook and sender
  end if;
  if new.clinic_id is distinct from private.current_clinic_id() or not private.can_message() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  new.direction := 'out';
  new.kind := 'text';
  new.source := 'staff';
  new.status := 'queued';
  new.template_name := null;
  new.wa_message_id := null;
  new.error := null;
  new.reminder_id := null;
  new.sent_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  if new.body is null or length(btrim(new.body)) = 0 then
    raise exception 'Write a message.' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.messages m
     where m.clinic_id = new.clinic_id and m.phone = new.phone and m.direction = 'in'
       and m.created_at > now() - interval '24 hours'
  ) then
    raise exception 'WhatsApp only allows a reply within 24 hours of the patient''s last message.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_message_insert() from public, anon, authenticated;
create trigger messages_guard_insert before insert on public.messages
  for each row execute function private.guard_message_insert();

-- After insert only delivery fields change (status, error, Meta id), for everyone.
create function private.guard_message_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.message_status := new.status;
  v_error text := new.error;
  v_wa text := new.wa_message_id;
begin
  new := old;
  new.status := v_status;
  new.error := v_error;
  new.wa_message_id := coalesce(old.wa_message_id, v_wa);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_message_update() from public, anon, authenticated;
create trigger messages_guard_update before update on public.messages
  for each row execute function private.guard_message_update();

alter table public.messages enable row level security;
revoke all on public.messages from anon;
revoke update, delete, truncate, references, trigger on public.messages from authenticated;

create policy messages_select_same_clinic on public.messages
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
create policy messages_insert_staff_reply on public.messages
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
-- No UPDATE/DELETE policy: delivery status is written by the server.

-- ---------------------------------------------------------------------------
-- Super admin usage view: counts per clinic, never content
-- ---------------------------------------------------------------------------
create function public.platform_message_usage(p_from timestamptz, p_to timestamptz)
returns table (clinic_id uuid, inbound bigint, outbound bigint, billable bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m.clinic_id,
           count(*) filter (where m.direction = 'in'),
           count(*) filter (where m.direction = 'out'),
           count(*) filter (where m.direction = 'out' and m.status in ('sent', 'delivered', 'read'))
      from public.messages m
     where m.created_at >= p_from and m.created_at < p_to
     group by m.clinic_id;
end;
$$;
revoke all on function public.platform_message_usage(timestamptz, timestamptz) from public, anon;
grant execute on function public.platform_message_usage(timestamptz, timestamptz) to authenticated;
