-- Week 2: clinic onboarding, staff invites, clinic contact settings, patient registration.
-- Same isolation rules as Week 1: every clinic table has clinic_id + RLS via
-- private.current_clinic_id(); no platform-admin policy on any clinic table.

-- ---------------------------------------------------------------------------
-- Onboarding + invite bookkeeping
-- ---------------------------------------------------------------------------
-- Owner contact captured by the super admin's onboarding form (business contact, not patient data).
alter table public.clinics
  add column admin_name  text check (admin_name is null or length(btrim(admin_name)) between 2 and 200),
  add column admin_email text check (admin_email is null or admin_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

alter table public.staff
  add column email        text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column activated_at timestamptz;   -- set when the invited person sets their password

-- Phone formats: stored as +92 followed by 9-10 digits.
alter table public.clinics
  add constraint clinics_phone_format check (phone is null or phone ~ '^\+92[0-9]{9,10}$'),
  add constraint clinics_whatsapp_format check (whatsapp_number is null or whatsapp_number ~ '^\+92[0-9]{10}$');

-- Called by the invited user right after setting their password.
create function public.mark_staff_activated()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.staff
     set activated_at = now()
   where user_id = auth.uid()
     and activated_at is null;
$$;
revoke all on function public.mark_staff_activated() from public, anon;
grant execute on function public.mark_staff_activated() to authenticated;

-- Clinic Admin edits their own clinic's contact numbers (only these two columns).
create function public.update_my_clinic_contact(p_phone text, p_whatsapp text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.current_clinic_id();
begin
  if v_clinic is null or not private.is_clinic_admin() then
    raise exception 'only the Clinic Admin can change clinic settings' using errcode = '42501';
  end if;
  update public.clinics
     set phone = nullif(btrim(p_phone), ''),
         whatsapp_number = nullif(btrim(p_whatsapp), '')
   where id = v_clinic;
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values (v_clinic, auth.uid(), 'clinic.contact.update', 'clinic:' || v_clinic);
end;
$$;
revoke all on function public.update_my_clinic_contact(text, text) from public, anon;
grant execute on function public.update_my_clinic_contact(text, text) to authenticated;

-- SERVER ONLY (secret key): look up an auth user by email before issuing an invite.
create function public.admin_find_user(p_email text)
returns table (
  user_id           uuid,
  banned            boolean,
  activated         boolean,
  staff_clinic_id   uuid,
  is_platform_admin boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         coalesce(u.banned_until > now(), false),
         s.activated_at is not null,
         s.clinic_id,
         exists (select 1 from public.platform_admins pa where pa.user_id = u.id)
  from auth.users u
  left join public.staff s on s.user_id = u.id
  where lower(u.email) = lower(btrim(p_email))
$$;
revoke all on function public.admin_find_user(text) from public, anon, authenticated;
grant execute on function public.admin_find_user(text) to service_role;



-- ---------------------------------------------------------------------------
-- Patient registration: families + persons (Week 3 extends these tables)
-- ---------------------------------------------------------------------------
create type public.sex as enum ('female', 'male', 'other');
create type public.blood_group as enum ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown');
create type public.preferred_language as enum ('ur', 'en', 'pa');

-- Who may register and edit patients (dispenser gets a name lookup in week 10).
create function private.can_write_patients()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'receptionist', 'nurse')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;
revoke all on function private.can_write_patients() from public, anon;
grant execute on function private.can_write_patients() to authenticated, service_role;

create table public.families (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  family_name     text not null check (length(btrim(family_name)) between 2 and 200),
  address         text check (address is null or length(address) <= 500),
  cousin_marriage boolean not null default false,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, clinic_id)            -- target of the composite FK below
);
create index families_clinic_id_name_idx on public.families (clinic_id, lower(family_name));

create table public.persons (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  family_id          uuid not null,
  patient_no         integer not null default 0,     -- per-clinic register number, set by trigger
  full_name          text not null check (length(btrim(full_name)) between 2 and 200),
  sex                public.sex not null default 'female',
  date_of_birth      date check (date_of_birth is null or date_of_birth between date '1900-01-01' and current_date),
  dob_is_estimated   boolean not null default false,
  phone              text check (phone is null or phone ~ '^\+92[0-9]{10}$'),
  cnic               text check (cnic is null or cnic ~ '^[0-9]{13}$'),
  blood_group        public.blood_group not null default 'unknown',
  preferred_language public.preferred_language not null default 'ur',
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- A person can only belong to a family of the SAME clinic.
  foreign key (family_id, clinic_id) references public.families (id, clinic_id) on delete restrict,
  unique (clinic_id, patient_no)
);
create unique index persons_clinic_cnic_key on public.persons (clinic_id, cnic) where cnic is not null;
create index persons_clinic_phone_idx on public.persons (clinic_id, phone);
create index persons_clinic_name_idx on public.persons (clinic_id, lower(full_name));
create index persons_family_idx on public.persons (family_id);

-- Per-clinic sequential register number (1, 2, 3 ...). clinic_id and patient_no are immutable.
create function private.assign_patient_no()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('persons:' || new.clinic_id));
    select coalesce(max(p.patient_no), 0) + 1 into new.patient_no
      from public.persons p where p.clinic_id = new.clinic_id;
  else
    if new.clinic_id is distinct from old.clinic_id then
      raise exception 'persons.clinic_id cannot be changed' using errcode = '42501';
    end if;
    new.patient_no := old.patient_no;
  end if;
  return new;
end;
$$;

create trigger persons_assign_patient_no before insert or update on public.persons
  for each row execute function private.assign_patient_no();

create function private.reject_clinic_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.clinic_id is distinct from old.clinic_id then
    raise exception '%.clinic_id cannot be changed', tg_table_name using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger families_clinic_immutable before update on public.families
  for each row execute function private.reject_clinic_change();

create trigger families_set_updated_at before update on public.families
  for each row execute function private.set_updated_at();
create trigger persons_set_updated_at before update on public.persons
  for each row execute function private.set_updated_at();

-- Clinic audit trail for patient records.
create function private.audit_clinic_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  entity text := case tg_table_name when 'families' then 'family' when 'persons' then 'person' else tg_table_name end;
begin
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values ((rec ->> 'clinic_id')::uuid, auth.uid(), entity || '.' || lower(tg_op), entity || ':' || (rec ->> 'id'));
  return null;
end;
$$;

create trigger families_audit after insert or update or delete on public.families
  for each row execute function private.audit_clinic_row();
create trigger persons_audit after insert or update or delete on public.persons
  for each row execute function private.audit_clinic_row();

-- RLS
alter table public.families enable row level security;
alter table public.persons  enable row level security;
revoke all on public.families, public.persons from anon;
revoke truncate, references, trigger on public.families, public.persons from authenticated;

create policy families_select_same_clinic on public.families
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy families_insert_same_clinic on public.families
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy families_update_same_clinic on public.families
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));

create policy persons_select_same_clinic on public.persons
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy persons_insert_same_clinic on public.persons
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy persons_update_same_clinic on public.persons
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
-- No DELETE policy: patient records are never deleted through the app.

-- SERVER ONLY (secret key): counts for the super admin panel. Counts only, never names.
create function public.admin_clinic_counts()
returns table (clinic_id uuid, staff_count bigint, admins_active bigint, admins_pending bigint, patient_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         (select count(*) from public.staff s where s.clinic_id = c.id),
         (select count(*) from public.staff s where s.clinic_id = c.id and s.role = 'clinic_admin' and s.activated_at is not null),
         (select count(*) from public.staff s where s.clinic_id = c.id and s.role = 'clinic_admin' and s.activated_at is null),
         (select count(*) from public.persons p where p.clinic_id = c.id)
  from public.clinics c
$$;
revoke all on function public.admin_clinic_counts() from public, anon, authenticated;
grant execute on function public.admin_clinic_counts() to service_role;

-- Trigger functions are never callable directly.
revoke all on function private.assign_patient_no(), private.reject_clinic_change(), private.audit_clinic_row()
  from public, anon, authenticated;
