-- Week 3: family tree (Design Document Module B, Section 8 "Family tree" group).
-- relationships, medical_history, consents + thalassemia status on persons.
-- Same isolation rules: clinic_id on every table, RLS via private.current_clinic_id(),
-- no platform-admin policy. Composite foreign keys make cross-clinic (and, for
-- relationships/consents, cross-family) links impossible at the database level.

-- ---------------------------------------------------------------------------
-- persons: thalassemia status + keys used by the composite foreign keys below
-- ---------------------------------------------------------------------------
create type public.thalassemia_status as enum ('unknown', 'normal', 'carrier', 'major');

alter table public.persons
  add column thalassemia_status public.thalassemia_status not null default 'unknown',
  add constraint persons_id_clinic_key unique (id, clinic_id),
  add constraint persons_id_family_clinic_key unique (id, family_id, clinic_id);

-- Clinical data (medical history, pregnancies) is for the Clinic Admin (aal2),
-- doctors and nurses. Receptionists register patients and families but do not
-- read clinical history; dispensers see neither.
create function private.can_read_clinical()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'nurse')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;
revoke all on function private.can_read_clinical() from public, anon;
grant execute on function private.can_read_clinical() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- relationships: "relative_id is the <relation> of person_id"
-- ---------------------------------------------------------------------------
create type public.relation_type as enum (
  'husband', 'wife', 'father', 'mother', 'son', 'daughter', 'brother', 'sister',
  'father_in_law', 'mother_in_law', 'son_in_law', 'daughter_in_law',
  'grandfather', 'grandmother', 'grandson', 'granddaughter', 'other'
);

create table public.relationships (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  family_id   uuid not null,
  person_id   uuid not null,
  relative_id uuid not null,
  relation    public.relation_type not null,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (person_id <> relative_id),
  -- Both people must be in the SAME family of the SAME clinic.
  foreign key (family_id, clinic_id) references public.families (id, clinic_id) on delete restrict,
  foreign key (person_id, family_id, clinic_id) references public.persons (id, family_id, clinic_id) on delete cascade,
  foreign key (relative_id, family_id, clinic_id) references public.persons (id, family_id, clinic_id) on delete cascade
);
-- One link per pair of people, in either direction.
create unique index relationships_pair_key on public.relationships
  (least(person_id, relative_id), greatest(person_id, relative_id));
create index relationships_clinic_family_idx on public.relationships (clinic_id, family_id);
create index relationships_relative_idx on public.relationships (relative_id);

-- ---------------------------------------------------------------------------
-- medical_history: conditions, allergies, previous surgeries
-- ---------------------------------------------------------------------------
create type public.condition_type as enum (
  'diabetes', 'hypertension', 'thyroid', 'allergy', 'surgery', 'asthma',
  'heart_disease', 'hepatitis', 'other'
);

create table public.medical_history (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id  uuid not null,
  condition  public.condition_type not null,
  details    text check (details is null or length(details) <= 1000),
  since_year smallint check (since_year is null or since_year between 1900 and 2100),
  is_active  boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete cascade
);
create index medical_history_person_idx on public.medical_history (person_id);
create index medical_history_clinic_idx on public.medical_history (clinic_id);

-- ---------------------------------------------------------------------------
-- consents: which family member the patient allows to receive what
-- (used by WhatsApp updates later; recorded at the desk now)
-- ---------------------------------------------------------------------------
create type public.consent_scope as enum ('appointments', 'pregnancy_updates', 'reports', 'delivery_updates');

create table public.consents (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  family_id   uuid not null,
  person_id   uuid not null,          -- the patient who decides
  grantee_id  uuid not null,          -- the family member who may see it
  scope       public.consent_scope not null,
  granted     boolean not null default true,
  recorded_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (person_id <> grantee_id),
  foreign key (family_id, clinic_id) references public.families (id, clinic_id) on delete restrict,
  foreign key (person_id, family_id, clinic_id) references public.persons (id, family_id, clinic_id) on delete cascade,
  foreign key (grantee_id, family_id, clinic_id) references public.persons (id, family_id, clinic_id) on delete cascade,
  unique (person_id, grantee_id, scope)
);
create index consents_clinic_idx on public.consents (clinic_id);
create index consents_grantee_idx on public.consents (grantee_id);

-- consents.recorded_by is always the caller (cannot be forged).
create function private.stamp_recorded_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.recorded_by := auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers: immutable clinic_id, updated_at, audit trail
-- ---------------------------------------------------------------------------
create trigger relationships_clinic_immutable before update on public.relationships
  for each row execute function private.reject_clinic_change();
create trigger medical_history_clinic_immutable before update on public.medical_history
  for each row execute function private.reject_clinic_change();
create trigger consents_clinic_immutable before update on public.consents
  for each row execute function private.reject_clinic_change();

create trigger medical_history_set_updated_at before update on public.medical_history
  for each row execute function private.set_updated_at();
create trigger consents_set_updated_at before update on public.consents
  for each row execute function private.set_updated_at();
create trigger consents_stamp_recorded_by before insert or update on public.consents
  for each row execute function private.stamp_recorded_by();

-- Audit entity names for every clinic table that uses audit_clinic_row().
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
    when 'medical_history' then 'medical_history'
    when 'consents' then 'consent'
    when 'pregnancies' then 'pregnancy'
    else tg_table_name end;
begin
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values ((rec ->> 'clinic_id')::uuid, auth.uid(), entity || '.' || lower(tg_op), entity || ':' || (rec ->> 'id'));
  return null;
end;
$$;
revoke all on function private.audit_clinic_row(), private.stamp_recorded_by() from public, anon, authenticated;

create trigger relationships_audit after insert or update or delete on public.relationships
  for each row execute function private.audit_clinic_row();
create trigger medical_history_audit after insert or update or delete on public.medical_history
  for each row execute function private.audit_clinic_row();
create trigger consents_audit after insert or update or delete on public.consents
  for each row execute function private.audit_clinic_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.relationships   enable row level security;
alter table public.medical_history enable row level security;
alter table public.consents        enable row level security;
revoke all on public.relationships, public.medical_history, public.consents from anon;
revoke truncate, references, trigger on public.relationships, public.medical_history, public.consents from authenticated;

-- relationships: anyone who registers patients (admin aal2, doctor, receptionist, nurse).
create policy relationships_select_same_clinic on public.relationships
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy relationships_insert_same_clinic on public.relationships
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy relationships_update_same_clinic on public.relationships
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
-- A wrong link can be removed (the people themselves are never deleted).
create policy relationships_delete_same_clinic on public.relationships
  for delete to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));

-- medical_history: clinical roles only. No delete: entries are marked inactive instead.
create policy medical_history_select_same_clinic on public.medical_history
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy medical_history_insert_same_clinic on public.medical_history
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy medical_history_update_same_clinic on public.medical_history
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));

-- consents: recorded at the desk by anyone who registers patients. No delete: set granted = false.
create policy consents_select_same_clinic on public.consents
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy consents_insert_same_clinic on public.consents
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy consents_update_same_clinic on public.consents
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
