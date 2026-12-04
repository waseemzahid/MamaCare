-- Week 6: appointment calendar and daily queue with token numbers (Module F).
-- Front-desk table: everyone who registers patients (Clinic Admin aal2, doctor,
-- receptionist, nurse). No platform-admin policy.

create type public.appointment_purpose as enum (
  'checkup', 'anc_visit', 'vaccination', 'ultrasound', 'consultation', 'postnatal', 'other'
);
create type public.appointment_status as enum (
  'scheduled', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show'
);

create table public.appointments (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id      uuid not null,
  doctor_id      uuid,                       -- staff.id of a doctor/Clinic Admin of the same clinic (checked by trigger)
  scheduled_on   date not null check (scheduled_on between date '2000-01-01' and current_date + 366),
  scheduled_time time,
  purpose        public.appointment_purpose not null default 'checkup',
  notes          text check (notes is null or length(notes) <= 1000),
  status         public.appointment_status not null default 'scheduled',
  token_no       smallint check (token_no is null or token_no between 1 and 9999),
  checked_in_at  timestamptz,
  completed_at   timestamptz,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, scheduled_on, token_no),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index appointments_clinic_day_idx on public.appointments (clinic_id, scheduled_on, status);
create index appointments_person_idx on public.appointments (person_id, scheduled_on desc);

-- Token numbers: assigned in arrival order when the patient checks in, per clinic
-- per day, never changed afterwards. Also validates the doctor and stamps times.
create function private.appointment_flow()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- This trigger runs before RLS WITH CHECK and with definer rights: refuse
  -- another clinic's rows up front so nothing about them can be probed.
  if auth.uid() is not null and new.clinic_id is distinct from private.current_clinic_id() then
    raise exception 'new row violates row-level security policy for table "appointments"' using errcode = '42501';
  end if;
  if new.doctor_id is not null and (tg_op = 'INSERT' or new.doctor_id is distinct from old.doctor_id) then
    -- new.clinic_id is pinned to the caller's clinic by RLS, so another clinic's staff never match.
    if not exists (
      select 1 from public.staff s
       where s.id = new.doctor_id and s.clinic_id = new.clinic_id and s.role in ('doctor', 'clinic_admin')
    ) then
      raise exception 'doctor must be a doctor of this clinic' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.token_no is not null then
      new.token_no := old.token_no;
      new.scheduled_on := old.scheduled_on;  -- a checked-in visit stays on its day
    end if;
    new.created_by := old.created_by;
  else
    new.created_by := auth.uid();
    new.token_no := null;
  end if;

  if new.status in ('checked_in', 'in_consultation', 'completed') and new.token_no is null then
    perform pg_advisory_xact_lock(hashtext('tokens:' || new.clinic_id || ':' || new.scheduled_on));
    select coalesce(max(a.token_no), 0) + 1 into new.token_no
      from public.appointments a
     where a.clinic_id = new.clinic_id and a.scheduled_on = new.scheduled_on;
    new.checked_in_at := coalesce(new.checked_in_at, now());
  end if;
  if new.status = 'completed' and new.completed_at is null then
    new.completed_at := now();
  end if;
  return new;
end;
$$;

-- The token query must see every appointment of the day, so this one helper
-- reads them with definer rights (only this clinic's rows, by clinic_id).
alter function private.appointment_flow() security definer;

create trigger appointments_flow before insert or update on public.appointments
  for each row execute function private.appointment_flow();
create trigger appointments_clinic_immutable before update on public.appointments
  for each row execute function private.reject_clinic_change();
create trigger appointments_set_updated_at before update on public.appointments
  for each row execute function private.set_updated_at();
create trigger appointments_audit after insert or update or delete on public.appointments
  for each row execute function private.audit_clinic_row();

revoke all on function private.appointment_flow() from public, anon, authenticated;

alter table public.appointments enable row level security;
revoke all on public.appointments from anon;
revoke truncate, references, trigger on public.appointments from authenticated;

create policy appointments_select_same_clinic on public.appointments
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy appointments_insert_same_clinic on public.appointments
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy appointments_update_same_clinic on public.appointments
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
-- No DELETE policy: appointments are cancelled, never deleted.

-- Visits can be linked to the appointment they came from.
alter table public.visits
  add column appointment_id uuid,
  add constraint visits_appointment_fk foreign key (appointment_id, clinic_id)
    references public.appointments (id, clinic_id) on delete restrict;
