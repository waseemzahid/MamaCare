-- Week 7: delivery record, automatic baby profile, EPI schedule, growth chart
-- (Modules D and E). "Saving a delivery schedules all of the baby's vaccines."
--
-- NOTE (Design Document Section 8): the default EPI schedule below must be
-- confirmed by a child specialist or against the current EPI card before pilot use.

create type public.delivery_mode as enum ('normal', 'assisted', 'c_section');

-- ---------------------------------------------------------------------------
-- vaccine_schedule_templates: per clinic, so a clinic can add optional private vaccines
-- ---------------------------------------------------------------------------
create table public.vaccine_schedule_templates (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  vaccine_name text not null check (length(btrim(vaccine_name)) between 2 and 100),
  dose_label   text not null default '' check (length(dose_label) <= 40),
  offset_days  integer not null check (offset_days between 0 and 3650),
  is_optional  boolean not null default false,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, vaccine_name, dose_label)
);
create index vaccine_templates_clinic_idx on public.vaccine_schedule_templates (clinic_id, offset_days);

-- Default Pakistan EPI schedule (TO BE CONFIRMED against the current EPI card).
create function private.seed_epi_templates(p_clinic uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.vaccine_schedule_templates (clinic_id, vaccine_name, dose_label, offset_days, sort_order)
  values
    (p_clinic, 'BCG', '', 0, 10), (p_clinic, 'OPV', '0', 0, 11), (p_clinic, 'Hepatitis B', 'Birth', 0, 12),
    (p_clinic, 'OPV', '1', 42, 20), (p_clinic, 'Pentavalent', '1', 42, 21), (p_clinic, 'PCV', '1', 42, 22), (p_clinic, 'Rotavirus', '1', 42, 23),
    (p_clinic, 'OPV', '2', 70, 30), (p_clinic, 'Pentavalent', '2', 70, 31), (p_clinic, 'PCV', '2', 70, 32), (p_clinic, 'Rotavirus', '2', 70, 33),
    (p_clinic, 'OPV', '3', 98, 40), (p_clinic, 'Pentavalent', '3', 98, 41), (p_clinic, 'PCV', '3', 98, 42), (p_clinic, 'IPV', '1', 98, 43),
    (p_clinic, 'Measles-Rubella (MR)', '1', 274, 50), (p_clinic, 'Typhoid (TCV)', '', 274, 51), (p_clinic, 'IPV', '2', 274, 52),
    (p_clinic, 'Measles-Rubella (MR)', '2', 456, 60)
  on conflict (clinic_id, vaccine_name, dose_label) do nothing;
$$;
revoke all on function private.seed_epi_templates(uuid) from public, anon, authenticated;

-- Every clinic, existing and new, starts with the default schedule (reference data, no patient data).
select private.seed_epi_templates(id) from public.clinics;

create function private.on_clinic_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_epi_templates(new.id);
  return null;
end;
$$;
revoke all on function private.on_clinic_created() from public, anon, authenticated;
create trigger clinics_seed_epi after insert on public.clinics
  for each row execute function private.on_clinic_created();

-- ---------------------------------------------------------------------------
-- deliveries: one row per baby (twins = two rows of the same pregnancy)
-- ---------------------------------------------------------------------------
create table public.deliveries (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  pregnancy_id      uuid not null,
  mother_id         uuid not null,
  baby_id           uuid not null unique,
  delivered_on      date not null check (delivered_on between date '2000-01-01' and current_date),
  delivered_at_time time,
  mode              public.delivery_mode not null,
  birth_weight_g    integer check (birth_weight_g is null or birth_weight_g between 300 and 7000),
  notes             text check (notes is null or length(notes) <= 2000),
  recorded_by       uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  foreign key (pregnancy_id, mother_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict,
  foreign key (baby_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index deliveries_clinic_date_idx on public.deliveries (clinic_id, delivered_on desc);
create index deliveries_mother_idx on public.deliveries (mother_id);

-- ---------------------------------------------------------------------------
-- vaccinations
-- ---------------------------------------------------------------------------
create table public.vaccinations (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id    uuid not null,
  template_id  uuid,
  vaccine_name text not null check (length(btrim(vaccine_name)) between 2 and 100),
  dose_label   text not null default '' check (length(dose_label) <= 40),
  due_on       date not null,
  given_on     date check (given_on is null or given_on between date '2000-01-01' and current_date),
  given_by     uuid,
  batch_no     text check (batch_no is null or length(batch_no) <= 60),
  notes        text check (notes is null or length(notes) <= 500),
  is_optional  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (person_id, template_id),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (template_id, clinic_id) references public.vaccine_schedule_templates (id, clinic_id) on delete restrict
);
create index vaccinations_clinic_due_idx on public.vaccinations (clinic_id, due_on) where given_on is null;
create index vaccinations_person_idx on public.vaccinations (person_id, due_on);

create function private.stamp_vaccination()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.given_on is null then
    new.given_by := null;
  elsif tg_op = 'INSERT' or old.given_on is null or new.given_on is distinct from old.given_on then
    new.given_by := auth.uid();
  else
    new.given_by := old.given_by;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- growth_records
-- ---------------------------------------------------------------------------
create table public.growth_records (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id   uuid not null,
  measured_on date not null default current_date check (measured_on between date '2000-01-01' and current_date),
  weight_kg   numeric(5, 2) check (weight_kg is null or weight_kg between 0.3 and 150),
  height_cm   numeric(5, 1) check (height_cm is null or height_cm between 20 and 200),
  head_cm     numeric(4, 1) check (head_cm is null or head_cm between 20 and 70),
  notes       text check (notes is null or length(notes) <= 500),
  recorded_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (weight_kg is not null or height_cm is not null or head_cm is not null),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index growth_person_idx on public.growth_records (person_id, measured_on);

-- ---------------------------------------------------------------------------
-- Saving a delivery schedules the baby's EPI vaccines (caller's rights: RLS applies).
-- ---------------------------------------------------------------------------
create function private.schedule_baby_vaccines()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.vaccinations (clinic_id, person_id, template_id, vaccine_name, dose_label, due_on, is_optional)
  select new.clinic_id, new.baby_id, t.id, t.vaccine_name, t.dose_label, new.delivered_on + t.offset_days, false
    from public.vaccine_schedule_templates t
   where t.clinic_id = new.clinic_id and t.is_active and not t.is_optional
  on conflict (person_id, template_id) do nothing;
  return null;
end;
$$;

create trigger deliveries_schedule_vaccines after insert on public.deliveries
  for each row execute function private.schedule_baby_vaccines();

-- ---------------------------------------------------------------------------
-- record_delivery: one transaction. Creates each baby's profile in the mother's
-- family, links mother (and husband, if linked), saves the delivery (which
-- schedules vaccines), records birth weight, and closes the pregnancy.
-- SECURITY INVOKER: every step runs under the caller's RLS.
-- ---------------------------------------------------------------------------
create function public.record_delivery(
  p_pregnancy_id uuid,
  p_delivered_on date,
  p_time         time,
  p_mode         public.delivery_mode,
  p_notes        text,
  p_babies       jsonb      -- [{ "name": "...", "sex": "female|male|other", "birth_weight_g": 3100 }]
)
returns setof uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  preg      public.pregnancies;
  mother    public.persons;
  b         jsonb;
  v_baby    uuid;
  v_sex     public.sex;
  v_rel     public.relation_type;
  v_name    text;
  v_weight  integer;
  v_husband uuid;
begin
  if not private.can_read_clinical() then
    raise exception 'only clinical staff can record a delivery' using errcode = '42501';
  end if;
  select * into preg from public.pregnancies where id = p_pregnancy_id for update;
  if not found then
    raise exception 'pregnancy not found' using errcode = 'P0002';
  end if;
  if preg.status <> 'active' then
    raise exception 'this pregnancy is already closed' using errcode = '23514';
  end if;
  if p_babies is null or jsonb_typeof(p_babies) <> 'array' or jsonb_array_length(p_babies) not between 1 and 4 then
    raise exception 'record between 1 and 4 babies' using errcode = '22023';
  end if;

  select * into mother from public.persons where id = preg.person_id;
  select case when r.person_id = mother.id then r.relative_id else r.person_id end
    into v_husband
    from public.relationships r
   where (r.person_id = mother.id and r.relation = 'husband')
      or (r.relative_id = mother.id and r.relation = 'wife')
   limit 1;

  for b in select value from jsonb_array_elements(p_babies) loop
    v_sex := coalesce(nullif(b ->> 'sex', ''), 'female')::public.sex;
    v_rel := case v_sex when 'male' then 'son' when 'female' then 'daughter' else 'other' end;
    v_name := coalesce(nullif(btrim(b ->> 'name'), ''), left('Baby of ' || mother.full_name, 200));
    v_weight := nullif(b ->> 'birth_weight_g', '')::integer;

    insert into public.persons (family_id, full_name, sex, date_of_birth, preferred_language)
    values (mother.family_id, v_name, v_sex, p_delivered_on, mother.preferred_language)
    returning id into v_baby;

    insert into public.relationships (family_id, person_id, relative_id, relation)
    values (mother.family_id, mother.id, v_baby, v_rel);
    if v_husband is not null then
      insert into public.relationships (family_id, person_id, relative_id, relation)
      values (mother.family_id, v_husband, v_baby, v_rel);
    end if;

    insert into public.deliveries (pregnancy_id, mother_id, baby_id, delivered_on, delivered_at_time, mode, birth_weight_g, notes)
    values (preg.id, mother.id, v_baby, p_delivered_on, p_time, p_mode, v_weight, nullif(btrim(p_notes), ''));

    if v_weight is not null then
      insert into public.growth_records (person_id, measured_on, weight_kg, notes)
      values (v_baby, p_delivered_on, round(v_weight / 1000.0, 2), 'Birth weight');
    end if;
    return next v_baby;
  end loop;

  update public.pregnancies set status = 'delivered', ended_on = p_delivered_on where id = preg.id;
end;
$$;
revoke all on function public.record_delivery(uuid, date, time, public.delivery_mode, text, jsonb) from public, anon;
grant execute on function public.record_delivery(uuid, date, time, public.delivery_mode, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers + RLS
-- ---------------------------------------------------------------------------
create trigger vaccine_templates_clinic_immutable before update on public.vaccine_schedule_templates
  for each row execute function private.reject_clinic_change();
create trigger vaccine_templates_set_updated_at before update on public.vaccine_schedule_templates
  for each row execute function private.set_updated_at();
create trigger vaccine_templates_audit after insert or update or delete on public.vaccine_schedule_templates
  for each row execute function private.audit_clinic_row();

create trigger deliveries_clinic_immutable before update on public.deliveries
  for each row execute function private.reject_clinic_change();
create trigger deliveries_audit after insert or update or delete on public.deliveries
  for each row execute function private.audit_clinic_row();

create trigger vaccinations_stamp before insert or update on public.vaccinations
  for each row execute function private.stamp_vaccination();
create trigger vaccinations_clinic_immutable before update on public.vaccinations
  for each row execute function private.reject_clinic_change();
create trigger vaccinations_set_updated_at before update on public.vaccinations
  for each row execute function private.set_updated_at();
create trigger vaccinations_audit after insert or update or delete on public.vaccinations
  for each row execute function private.audit_clinic_row();

create trigger growth_clinic_immutable before update on public.growth_records
  for each row execute function private.reject_clinic_change();
create trigger growth_audit after insert or update or delete on public.growth_records
  for each row execute function private.audit_clinic_row();

revoke all on function private.stamp_vaccination(), private.schedule_baby_vaccines() from public, anon, authenticated;

alter table public.vaccine_schedule_templates enable row level security;
alter table public.deliveries                 enable row level security;
alter table public.vaccinations               enable row level security;
alter table public.growth_records             enable row level security;
revoke all on public.vaccine_schedule_templates, public.deliveries, public.vaccinations, public.growth_records from anon;
revoke truncate, references, trigger on public.vaccine_schedule_templates, public.deliveries, public.vaccinations, public.growth_records from authenticated;

-- Templates: everyone who registers patients reads them; only the Clinic Admin (aal2) changes them.
create policy vaccine_templates_select_same_clinic on public.vaccine_schedule_templates
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy vaccine_templates_insert_admin on public.vaccine_schedule_templates
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.is_clinic_admin()));
create policy vaccine_templates_update_admin on public.vaccine_schedule_templates
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.is_clinic_admin()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.is_clinic_admin()));

-- Deliveries and growth: clinical roles.
create policy deliveries_select_same_clinic on public.deliveries
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy deliveries_insert_same_clinic on public.deliveries
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));

create policy growth_select_same_clinic on public.growth_records
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy growth_insert_same_clinic on public.growth_records
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy growth_update_same_clinic on public.growth_records
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));

-- Vaccinations: the front desk reads them (for reminders and the queue); clinical staff record them.
create policy vaccinations_select_same_clinic on public.vaccinations
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_patients()));
create policy vaccinations_insert_same_clinic on public.vaccinations
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy vaccinations_update_same_clinic on public.vaccinations
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
-- No DELETE policies on any of these tables.
