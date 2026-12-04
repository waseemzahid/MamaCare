-- Week 5: visits (vitals + prescription) and report files (Design Document Module C,
-- Section 4 item 5: files under clinic_id/... with matching storage policies).
-- Clinical tables: Clinic Admin (aal2), doctor, nurse. No platform-admin policy.

-- Keys for composite foreign keys (a visit's pregnancy must be the SAME patient's, same clinic).
alter table public.pregnancies
  add constraint pregnancies_id_clinic_key unique (id, clinic_id),
  add constraint pregnancies_id_person_clinic_key unique (id, person_id, clinic_id);

-- ---------------------------------------------------------------------------
-- visits
-- ---------------------------------------------------------------------------
create type public.sugar_type as enum ('fasting', 'random', 'post_meal');

create table public.visits (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id        uuid not null,
  pregnancy_id     uuid,
  visit_date       date not null default current_date check (visit_date between date '2000-01-01' and current_date),
  bp_systolic      smallint check (bp_systolic is null or bp_systolic between 50 and 260),
  bp_diastolic     smallint check (bp_diastolic is null or bp_diastolic between 30 and 160),
  weight_kg        numeric(5, 1) check (weight_kg is null or weight_kg between 0.5 and 250),
  hb               numeric(4, 1) check (hb is null or hb between 2 and 25),
  blood_sugar      numeric(5, 1) check (blood_sugar is null or blood_sugar between 20 and 700),
  sugar_type       public.sugar_type,
  fetal_heart_rate smallint check (fetal_heart_rate is null or fetal_heart_rate between 50 and 220),
  complaints       text check (complaints is null or length(complaints) <= 2000),
  notes            text check (notes is null or length(notes) <= 4000),
  advice           text check (advice is null or length(advice) <= 2000),
  -- [{ "medicine", "dose", "frequency", "duration", "instructions" }]
  prescription     jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(prescription) = 'array' and jsonb_array_length(prescription) <= 30),
  next_visit_on    date,
  recorded_by      uuid,
  prescribed_by    uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((bp_systolic is null) = (bp_diastolic is null)),
  check (bp_systolic is null or bp_systolic > bp_diastolic),
  check (blood_sugar is null or sugar_type is not null),
  unique (id, clinic_id),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (pregnancy_id, person_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index visits_person_date_idx on public.visits (person_id, visit_date desc);
create index visits_pregnancy_idx on public.visits (pregnancy_id);
create index visits_clinic_date_idx on public.visits (clinic_id, visit_date desc);

-- Only a doctor (or the Clinic Admin) writes a prescription. recorded_by /
-- prescribed_by are stamped from the session and cannot be forged.
create function private.guard_visit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  changed boolean := case when tg_op = 'INSERT' then new.prescription <> '[]'::jsonb
                          else new.prescription is distinct from old.prescription end;
begin
  if changed and auth.uid() is not null
     and coalesce(private.current_staff_role()::text, '') not in ('doctor', 'clinic_admin') then
    raise exception 'only a doctor can write a prescription' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.recorded_by := auth.uid();
    new.prescribed_by := case when new.prescription <> '[]'::jsonb then auth.uid() end;
  else
    new.recorded_by := old.recorded_by;
    new.prescribed_by := case when not changed then old.prescribed_by
                              when new.prescription <> '[]'::jsonb then auth.uid() end;
  end if;
  return new;
end;
$$;

create trigger visits_guard before insert or update on public.visits
  for each row execute function private.guard_visit();
create trigger visits_clinic_immutable before update on public.visits
  for each row execute function private.reject_clinic_change();
create trigger visits_set_updated_at before update on public.visits
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- reports (metadata; the file itself lives in the private "reports" bucket)
-- ---------------------------------------------------------------------------
create type public.report_kind as enum ('lab', 'ultrasound', 'other');

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id    uuid not null,
  pregnancy_id uuid,
  visit_id     uuid,
  kind         public.report_kind not null default 'lab',
  title        text not null check (length(btrim(title)) between 2 and 200),
  report_date  date check (report_date is null or report_date between date '2000-01-01' and current_date),
  storage_path text not null unique,
  mime_type    text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes   integer not null check (size_bytes between 1 and 10485760),
  uploaded_by  uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  -- The file must sit in this clinic's folder: <clinic_id>/<person_id>/<file>
  check (split_part(storage_path, '/', 1) = clinic_id::text and split_part(storage_path, '/', 2) = person_id::text),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (pregnancy_id, person_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict,
  foreign key (visit_id, clinic_id) references public.visits (id, clinic_id) on delete restrict
);
create index reports_person_idx on public.reports (person_id, created_at desc);
create index reports_clinic_idx on public.reports (clinic_id);

create trigger reports_clinic_immutable before update on public.reports
  for each row execute function private.reject_clinic_change();

-- Audit
create or replace function private.audit_clinic_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  entity text := case tg_table_name
    when 'families' then 'family'
    when 'persons' then 'person'
    when 'relationships' then 'relationship'
    when 'consents' then 'consent'
    when 'pregnancies' then 'pregnancy'
    when 'visits' then 'visit'
    when 'reports' then 'report'
    when 'appointments' then 'appointment'
    when 'vaccine_schedule_templates' then 'vaccine_template'
    when 'deliveries' then 'delivery'
    when 'vaccinations' then 'vaccination'
    when 'growth_records' then 'growth_record'
    when 'reminders' then 'reminder'
    else tg_table_name end;
begin
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values ((rec ->> 'clinic_id')::uuid, auth.uid(), entity || '.' || lower(tg_op), entity || ':' || (rec ->> 'id'));
  return null;
end;
$$;
revoke all on function private.audit_clinic_row(), private.guard_visit() from public, anon, authenticated;

create trigger visits_audit after insert or update or delete on public.visits
  for each row execute function private.audit_clinic_row();
create trigger reports_audit after insert or update or delete on public.reports
  for each row execute function private.audit_clinic_row();

-- RLS
alter table public.visits  enable row level security;
alter table public.reports enable row level security;
revoke all on public.visits, public.reports from anon;
revoke truncate, references, trigger on public.visits, public.reports from authenticated;

create policy visits_select_same_clinic on public.visits
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy visits_insert_same_clinic on public.visits
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy visits_update_same_clinic on public.visits
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));

create policy reports_select_same_clinic on public.reports
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy reports_insert_same_clinic on public.reports
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
-- No update/delete: a report is a record. Upload a corrected one instead.

-- ---------------------------------------------------------------------------
-- Storage: private bucket, one folder per clinic. Read via short-lived signed URLs.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reports', 'reports', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy reports_bucket_select_own_clinic on storage.objects
  for select to authenticated
  using (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = (select private.current_clinic_id())::text
    and (select private.can_read_clinical())
  );
create policy reports_bucket_insert_own_clinic on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = (select private.current_clinic_id())::text
    and (select private.can_read_clinical())
  );
-- No update/delete policies: uploaded files are never overwritten or removed through the API.
