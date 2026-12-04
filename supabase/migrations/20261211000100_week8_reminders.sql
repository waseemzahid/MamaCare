-- Week 8: reminder engine (Module F, Section 6 "Phase 1 (free)").
-- Rules: 1 day before a check-up, 2 days before a vaccine, 14 days before the due
-- date (payment reminders arrive with billing). Generated every day at 8:00 AM
-- Pakistan time by pg_cron, and on demand from the reminder dashboard. Messages
-- are sent by the receptionist from the clinic's own phone ("Send on WhatsApp").

create type public.reminder_kind as enum ('checkup', 'vaccine', 'due_date', 'payment');
create type public.reminder_status as enum ('pending', 'sent', 'skipped');

create table public.reminders (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete restrict,
  person_id       uuid not null,
  kind            public.reminder_kind not null,
  source_id       uuid not null,           -- appointment / vaccination / pregnancy id
  event_on        date not null,
  remind_on       date not null,
  recipient_name  text,
  recipient_phone text check (recipient_phone is null or recipient_phone ~ '^\+92[0-9]{10}$'),
  message         text not null check (length(message) <= 1000),
  status          public.reminder_status not null default 'pending',
  sent_at         timestamptz,
  sent_by         uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (kind, source_id, remind_on),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index reminders_clinic_status_idx on public.reminders (clinic_id, status, remind_on);

-- Who receives a reminder about this person:
--   1. the person's own mobile;
--   2. for a child, a parent's mobile;
--   3. otherwise a family member the patient allowed to receive this kind of update.
create function private.reminder_contact(p_person uuid, p_scope public.consent_scope)
returns table (name text, phone text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.name, x.phone from (
    select p.full_name as name, p.phone, 1 as rank
      from public.persons p where p.id = p_person and p.phone is not null
    union all
    select par.full_name, par.phone, 2
      from public.relationships r
      join public.persons par on par.id = r.person_id
     where r.relative_id = p_person and r.relation in ('son', 'daughter') and par.phone is not null
    union all
    select par.full_name, par.phone, 2
      from public.relationships r
      join public.persons par on par.id = r.relative_id
     where r.person_id = p_person and r.relation in ('mother', 'father') and par.phone is not null
    union all
    select g.full_name, g.phone, 3
      from public.consents c
      join public.persons g on g.id = c.grantee_id
     where c.person_id = p_person and c.scope = p_scope and c.granted and g.phone is not null
  ) x
  order by x.rank
  limit 1
$$;

-- Generates today's reminders for one clinic (or all active clinics when null).
-- Idempotent: the unique key means running it twice creates nothing new.
create function private.generate_reminders(p_clinic uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  n integer := 0;
  k integer;
begin
  -- Check-ups / appointments: 1 day before.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select a.clinic_id, a.person_id, 'checkup', a.id, a.scheduled_on, a.scheduled_on - 1, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': ' || p.full_name || ' has an appointment on '
         || to_char(a.scheduled_on, 'FMDD Mon YYYY')
         || coalesce(' at ' || to_char(date '2000-01-01' + a.scheduled_time, 'FMHH12:MI AM'), '')
         || '. Please bring your clinic card.' || coalesce(' Clinic: ' || c.phone, '')
    from public.appointments a
    join public.clinics c on c.id = a.clinic_id and c.status = 'active'
    join public.persons p on p.id = a.person_id
    left join lateral private.reminder_contact(a.person_id, 'appointments') rc on true
   where (p_clinic is null or a.clinic_id = p_clinic)
     and a.status = 'scheduled'
     and a.scheduled_on between today and today + 1
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Vaccines: 2 days before.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select v.clinic_id, v.person_id, 'vaccine', v.id, v.due_on, v.due_on - 2, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': ' || p.full_name || ' is due for '
         || v.vaccine_name || coalesce(nullif(' ' || v.dose_label, ' '), '') || ' on '
         || to_char(v.due_on, 'FMDD Mon YYYY') || '. Please bring the vaccination card.'
         || coalesce(' Clinic: ' || c.phone, '')
    from public.vaccinations v
    join public.clinics c on c.id = v.clinic_id and c.status = 'active'
    join public.persons p on p.id = v.person_id
    left join lateral private.reminder_contact(v.person_id, 'appointments') rc on true
   where (p_clinic is null or v.clinic_id = p_clinic)
     and v.given_on is null
     and v.due_on between today and today + 2
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Due date: 14 days before the working EDD (ultrasound EDD when entered, else LMP EDD).
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select g.clinic_id, g.person_id, 'due_date', g.id, g.edd, g.edd - 14, rc.name, rc.phone,
         'Assalam-o-Alaikum. Message from ' || c.name || ': ' || p.full_name || '''s expected delivery date is '
         || to_char(g.edd, 'FMDD Mon YYYY') || '. Please keep your delivery bag and documents ready and stay in touch with the clinic.'
         || coalesce(' Clinic: ' || c.phone, '')
    from (select pr.*, coalesce(pr.ultrasound_edd, pr.edd_by_lmp) as edd from public.pregnancies pr where pr.status = 'active') g
    join public.clinics c on c.id = g.clinic_id and c.status = 'active'
    join public.persons p on p.id = g.person_id
    left join lateral private.reminder_contact(g.person_id, 'pregnancy_updates') rc on true
   where (p_clinic is null or g.clinic_id = p_clinic)
     and g.edd between today and today + 14
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  return n;
end;
$$;
revoke all on function private.reminder_contact(uuid, public.consent_scope), private.generate_reminders(uuid)
  from public, anon, authenticated;

-- Dashboard "Check for new reminders" button: only the caller's own clinic.
create function public.generate_my_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.current_clinic_id();
begin
  if v_clinic is null or not private.can_write_patients() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return private.generate_reminders(v_clinic);
end;
$$;
revoke all on function public.generate_my_reminders() from public, anon;
grant execute on function public.generate_my_reminders() to authenticated;

-- Staff only change the status. Everything else is fixed; sent_at/sent_by are stamped.
create function private.guard_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.reminder_status := new.status;
begin
  new := old;
  new.status := v_status;
  new.updated_at := now();
  if v_status = 'sent' and old.status <> 'sent' then
    new.sent_at := now();
    new.sent_by := auth.uid();
  elsif v_status <> 'sent' then
    new.sent_at := null;
    new.sent_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_reminder() from public, anon, authenticated;

create trigger reminders_guard before update on public.reminders
  for each row execute function private.guard_reminder();
create trigger reminders_audit after insert or update or delete on public.reminders
  for each row execute function private.audit_clinic_row();

alter table public.reminders enable row level security;
revoke all on public.reminders from anon;
revoke truncate, references, trigger on public.reminders from authenticated;

create policy reminders_select_same_clinic on public.reminders
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy reminders_update_same_clinic on public.reminders
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
-- No INSERT/DELETE policies: reminders are created only by the generator.

-- Every day at 8:00 AM Pakistan time (03:00 UTC).
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('mamacare-daily-reminders', '0 3 * * *', $cron$select private.generate_reminders(null)$cron$);
