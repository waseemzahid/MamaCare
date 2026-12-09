-- Week 18: high-risk alerts, blood donor ready list, thalassemia alerts
-- (Design Document Modules B, H and L; USPs 4 and 5).
--
-- - blood_donors: people the family lines up to give blood before a delivery.
--   A donor is either a family member already in the records (person_id) or
--   someone typed in by name and phone. Clinical staff only (Clinic Admin with
--   the login code, doctor, nurse), like the pregnancy record it belongs to.
-- - risk_overview(): SECURITY INVOKER, one row per active pregnancy with what the
--   app needs to raise high-risk and thalassemia flags (lib/risk.ts). RLS
--   applies inside, so callers only ever see their own clinic's patients and
--   non-clinical roles get an empty list. The flags are a prompt for the doctor:
--   they never change risk_level on their own.

create type public.donor_status as enum ('listed', 'confirmed', 'donated', 'unavailable');

create table public.blood_donors (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  pregnancy_id    uuid not null,
  person_id       uuid,
  full_name       text not null check (length(btrim(full_name)) between 2 and 120),
  phone           text check (phone is null or phone ~ '^\+92[0-9]{10}$'),
  blood_group     public.blood_group not null default 'unknown',
  relation        text check (relation is null or length(relation) <= 40),
  status          public.donor_status not null default 'listed',
  last_donated_on date check (last_donated_on is null or last_donated_on between date '2000-01-01' and private.pk_today()),
  notes           text check (notes is null or length(notes) <= 500),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (pregnancy_id, clinic_id) references public.pregnancies (id, clinic_id) on delete restrict,
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index blood_donors_clinic_pregnancy_idx on public.blood_donors (clinic_id, pregnancy_id);
-- The same family member is listed once per pregnancy.
create unique index blood_donors_one_person on public.blood_donors (pregnancy_id, person_id) where person_id is not null;
comment on table public.blood_donors is
  'Blood donor ready list for a delivery. Clinical staff only. Contact details of volunteers, not medical records.';

-- At most 20 donors per pregnancy; who added the row is always the caller.
create function private.blood_donor_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;
    if (select count(*) from public.blood_donors d where d.pregnancy_id = new.pregnancy_id) >= 20 then
      raise exception 'A pregnancy can have at most 20 blood donors.' using errcode = '23514';
    end if;
  else
    if (new.pregnancy_id, new.person_id, new.created_by, new.created_at)
       is distinct from (old.pregnancy_id, old.person_id, old.created_by, old.created_at) then
      raise exception 'Remove the donor and add them again instead.' using errcode = '23514';
    end if;
  end if;
  new.full_name := btrim(new.full_name);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.blood_donor_guard() from public, anon, authenticated;
create trigger blood_donors_guard before insert or update on public.blood_donors
  for each row execute function private.blood_donor_guard();
create trigger blood_donors_clinic_immutable before update on public.blood_donors
  for each row execute function private.reject_clinic_change();
create trigger blood_donors_audit after insert or update or delete on public.blood_donors
  for each row execute function private.audit_clinic_row();

alter table public.blood_donors enable row level security;
revoke all on public.blood_donors from anon;
revoke truncate, references, trigger on public.blood_donors from authenticated;

create policy blood_donors_select_same_clinic on public.blood_donors
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy blood_donors_insert_same_clinic on public.blood_donors
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy blood_donors_update_same_clinic on public.blood_donors
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy blood_donors_delete_same_clinic on public.blood_donors
  for delete to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));

-- ---------------------------------------------------------------------------
-- Risk inputs for every active pregnancy (or one, by id), as one JSON array.
-- ---------------------------------------------------------------------------
create function public.risk_overview(p_pregnancy uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(t.item order by (t.item ->> 'edd') nulls last), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', pg.id,
      'person_id', m.id,
      'full_name', m.full_name,
      'patient_no', m.patient_no,
      'phone', m.phone,
      'date_of_birth', m.date_of_birth,
      'blood_group', m.blood_group,
      'thalassemia', m.thalassemia_status,
      'cousin_marriage', coalesce(f.cousin_marriage, false),
      'edd', coalesce(pg.ultrasound_edd, pg.edd_by_lmp),
      'risk_level', pg.risk_level,
      'risk_notes', pg.risk_notes,
      'gravida', pg.gravida,
      'para', pg.para,
      'miscarriages', pg.miscarriages,
      'c_sections', pg.c_sections,
      'previous_twins', pg.previous_twins,
      'husband', (
        select jsonb_build_object('id', h.id, 'full_name', h.full_name, 'thalassemia', h.thalassemia_status, 'blood_group', h.blood_group)
          from public.relationships r
          join public.persons h on h.id = case when r.person_id = m.id then r.relative_id else r.person_id end
         where (r.person_id = m.id and r.relation = 'husband') or (r.relative_id = m.id and r.relation = 'wife')
         order by r.created_at
         limit 1
      ),
      'conditions', coalesce((
        select jsonb_agg(distinct mh.condition)
          from public.medical_history mh
         where mh.person_id = m.id and mh.is_active
      ), '[]'::jsonb),
      'visits', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'date', v.visit_date, 'sys', v.bp_systolic, 'dia', v.bp_diastolic,
                 'hb', v.hb, 'sugar', v.blood_sugar, 'sugar_type', v.sugar_type)
                 order by v.visit_date desc, v.created_at desc)
          from (
            select * from public.visits v0
             where v0.pregnancy_id = pg.id
             order by v0.visit_date desc, v0.created_at desc
             limit 3
          ) v
      ), '[]'::jsonb),
      'donors_ready', (
        select count(*) from public.blood_donors d
         where d.pregnancy_id = pg.id and d.status in ('confirmed', 'donated')
      ),
      'donors_total', (
        select count(*) from public.blood_donors d
         where d.pregnancy_id = pg.id and d.status <> 'unavailable'
      )
    ) as item
    from public.pregnancies pg
    join public.persons m on m.id = pg.person_id
    left join public.families f on f.id = m.family_id
    where pg.status = 'active'
      and pg.clinic_id = (select private.current_clinic_id())
      and (p_pregnancy is null or pg.id = p_pregnancy)
    limit 2000
  ) t
$$;
revoke all on function public.risk_overview(uuid) from public, anon;
grant execute on function public.risk_overview(uuid) to authenticated;
comment on function public.risk_overview(uuid) is
  'Inputs for high-risk and thalassemia flags of active pregnancies. SECURITY INVOKER: RLS limits it to the caller''s clinic.';
