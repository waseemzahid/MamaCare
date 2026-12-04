-- Week 4: pregnancy module (Design Document Module C, Section 8 "pregnancies").
-- LMP -> EDD is calculated by the database ("Entering the LMP calculates the EDD").
-- Gestational week is derived from the EDD at read time (it changes every day).
-- Clinical table: Clinic Admin (aal2), doctor and nurse only. No platform-admin policy.

create type public.pregnancy_status as enum ('active', 'delivered', 'miscarriage', 'terminated', 'transferred');
create type public.risk_level as enum ('low', 'medium', 'high');

create table public.pregnancies (
  id                   uuid primary key default gen_random_uuid(),
  clinic_id            uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id            uuid not null,
  lmp                  date check (lmp is null or lmp between date '2000-01-01' and current_date),
  edd_by_lmp           date generated always as (lmp + 280) stored,          -- Naegele's rule: LMP + 280 days
  ultrasound_edd       date check (ultrasound_edd is null or ultrasound_edd between date '2000-01-01' and current_date + 300),
  ultrasound_scan_date date check (ultrasound_scan_date is null or ultrasound_scan_date <= current_date),
  -- Obstetric history at booking
  gravida              smallint check (gravida is null or gravida between 1 and 30),
  para                 smallint check (para is null or para between 0 and 30),
  miscarriages         smallint not null default 0 check (miscarriages between 0 and 30),
  c_sections           smallint not null default 0 check (c_sections between 0 and 15),
  previous_twins       boolean not null default false,
  risk_level           public.risk_level not null default 'low',
  risk_notes           text check (risk_notes is null or length(risk_notes) <= 1000),
  status               public.pregnancy_status not null default 'active',
  ended_on             date check (ended_on is null or ended_on <= current_date),
  notes                text check (notes is null or length(notes) <= 2000),
  created_by           uuid default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (lmp is not null or ultrasound_edd is not null),
  check (status = 'active' or ended_on is not null),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
-- A woman has at most one active pregnancy record per clinic.
create unique index pregnancies_one_active on public.pregnancies (person_id) where status = 'active';
create index pregnancies_clinic_status_idx on public.pregnancies (clinic_id, status);
create index pregnancies_person_idx on public.pregnancies (person_id);

-- Only a female patient can have a pregnancy record.
create function private.check_pregnancy_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.persons p
     where p.id = new.person_id and p.clinic_id = new.clinic_id and p.sex = 'female'
  ) then
    raise exception 'pregnancy records are only for female patients of this clinic' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger pregnancies_check_person before insert or update of person_id on public.pregnancies
  for each row execute function private.check_pregnancy_person();
create trigger pregnancies_clinic_immutable before update on public.pregnancies
  for each row execute function private.reject_clinic_change();
create trigger pregnancies_set_updated_at before update on public.pregnancies
  for each row execute function private.set_updated_at();
create trigger pregnancies_audit after insert or update or delete on public.pregnancies
  for each row execute function private.audit_clinic_row();

revoke all on function private.check_pregnancy_person() from public, anon, authenticated;

-- RLS
alter table public.pregnancies enable row level security;
revoke all on public.pregnancies from anon;
revoke truncate, references, trigger on public.pregnancies from authenticated;

create policy pregnancies_select_same_clinic on public.pregnancies
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy pregnancies_insert_same_clinic on public.pregnancies
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy pregnancies_update_same_clinic on public.pregnancies
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
-- No DELETE policy: pregnancy records are closed with a status, never deleted.
