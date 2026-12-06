-- Ultrasound reports entered in the system (decided 2026-12-06: no machine
-- integration; the doctor or assistant fills the report and shares it).
--
--   draft      entered by doctor, sonographer, assistant or Clinic Admin
--   finalized  locked; only doctor, sonographer or Clinic Admin can finalize
--   delivered  a share link was created for the patient
-- Changes after finalizing go into ultrasound_addenda (append-only).
-- Clinical table: no platform-admin policy.

create type public.ultrasound_study as enum ('obstetric', 'abdominal', 'pelvic', 'other');
create type public.ultrasound_status as enum ('draft', 'finalized', 'delivered');

-- Who may enter ultrasound reports, and who may finalize them.
create function private.can_write_ultrasound()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.current_staff_role() in ('doctor', 'sonographer', 'assistant') or private.is_clinic_admin(), false)
$$;
create function private.can_finalize_ultrasound()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.current_staff_role() in ('doctor', 'sonographer') or private.is_clinic_admin(), false)
$$;
revoke all on function private.can_write_ultrasound(), private.can_finalize_ultrasound() from public, anon;
grant execute on function private.can_write_ultrasound(), private.can_finalize_ultrasound() to authenticated, service_role;

create table public.ultrasound_reports (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  report_no        integer not null default 0,
  person_id        uuid not null,
  pregnancy_id     uuid,
  study_type       public.ultrasound_study not null default 'obstetric',
  scan_date        date not null default private.pk_today() check (scan_date between date '2000-01-01' and private.pk_today()),
  referring_doctor text check (referring_doctor is null or length(referring_doctor) <= 120),
  indication       text check (indication is null or length(indication) <= 500),
  -- Obstetric measurements (all optional)
  fetus_count      smallint check (fetus_count is null or fetus_count between 1 and 5),
  presentation     text check (presentation is null or length(presentation) <= 40),
  fetal_heart_bpm  smallint check (fetal_heart_bpm is null or fetal_heart_bpm between 60 and 240),
  bpd_mm           numeric(5, 1) check (bpd_mm is null or bpd_mm between 5 and 120),
  hc_mm            numeric(5, 1) check (hc_mm is null or hc_mm between 10 and 400),
  ac_mm            numeric(5, 1) check (ac_mm is null or ac_mm between 10 and 450),
  fl_mm            numeric(5, 1) check (fl_mm is null or fl_mm between 2 and 90),
  efw_g            integer check (efw_g is null or efw_g between 50 and 6500),
  ga_weeks         smallint check (ga_weeks is null or ga_weeks between 4 and 44),
  ga_days          smallint check (ga_days is null or ga_days between 0 and 6),
  edd_by_scan      date check (edd_by_scan is null or edd_by_scan between date '2000-01-01' and private.pk_today() + 300),
  placenta         text check (placenta is null or length(placenta) <= 120),
  liquor           text check (liquor is null or length(liquor) <= 120),
  -- Report
  findings         text check (findings is null or length(findings) <= 4000),
  impression       text check (impression is null or length(impression) <= 2000),
  status           public.ultrasound_status not null default 'draft',
  entered_by       uuid default auth.uid(),
  finalized_by     uuid,
  finalized_at     timestamptz,
  delivered_at     timestamptz,
  share_token_hash text unique check (share_token_hash is null or length(share_token_hash) = 64),
  share_expires_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, report_no),
  check (status = 'draft' or (finalized_at is not null and impression is not null and length(btrim(impression)) > 0)),
  check ((share_token_hash is null) = (share_expires_at is null)),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (pregnancy_id, person_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index ultrasound_reports_clinic_idx on public.ultrasound_reports (clinic_id, status, scan_date desc);
create index ultrasound_reports_person_idx on public.ultrasound_reports (person_id, scan_date desc);

create table public.ultrasound_addenda (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  report_id  uuid not null,
  note       text not null check (length(btrim(note)) between 2 and 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (report_id, clinic_id) references public.ultrasound_reports (id, clinic_id) on delete restrict
);
create index ultrasound_addenda_report_idx on public.ultrasound_addenda (report_id, created_at);

-- ---------------------------------------------------------------------------
-- Report rules: number, lock after finalizing, who may finalize.
-- DEFINER (to number per clinic), so it refuses other clinics' rows up front.
-- ---------------------------------------------------------------------------
create function private.ultrasound_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_user boolean := current_user = 'authenticated';
begin
  if is_user and new.clinic_id is distinct from private.current_clinic_id() then
    raise exception 'new row violates row-level security policy for table "ultrasound_reports"' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('ultrasound_no:' || new.clinic_id));
    select coalesce(max(r.report_no), 0) + 1 into new.report_no from public.ultrasound_reports r where r.clinic_id = new.clinic_id;
    if is_user then
      new.status := 'draft';
      new.entered_by := auth.uid();
      new.finalized_by := null; new.finalized_at := null; new.delivered_at := null;
      new.share_token_hash := null; new.share_expires_at := null;
    end if;
    return new;
  end if;

  -- UPDATE: identity never changes.
  new.clinic_id := old.clinic_id; new.report_no := old.report_no; new.person_id := old.person_id;
  new.entered_by := old.entered_by; new.created_at := old.created_at;

  if old.status = 'draft' and new.status = 'draft' then
    new.finalized_by := null; new.finalized_at := null; new.delivered_at := null;
    new.share_token_hash := null; new.share_expires_at := null;
    return new;
  end if;

  if old.status = 'draft' and new.status = 'finalized' then
    if is_user and not private.can_finalize_ultrasound() then
      raise exception 'Only a doctor, sonographer or the Clinic Admin can finalize a report.' using errcode = '42501';
    end if;
    if new.impression is null or length(btrim(new.impression)) = 0 then
      raise exception 'Write the impression before finalizing.' using errcode = '23514';
    end if;
    new.finalized_by := coalesce(auth.uid(), new.finalized_by);
    new.finalized_at := now();
    new.delivered_at := null; new.share_token_hash := null; new.share_expires_at := null;
    return new;
  end if;

  if old.status = 'draft' then
    raise exception 'Finalize the report before sharing it.' using errcode = '23514';
  end if;

  -- Finalized or delivered: the content is locked. Only sharing can change.
  if new.status = 'draft' then
    raise exception 'A finalized report cannot go back to draft. Add an addendum instead.' using errcode = '23514';
  end if;
  if (to_jsonb(new) - array['status', 'delivered_at', 'share_token_hash', 'share_expires_at', 'updated_at'])
     is distinct from (to_jsonb(old) - array['status', 'delivered_at', 'share_token_hash', 'share_expires_at', 'updated_at']) then
    raise exception 'This report is finalized and locked. Add an addendum instead.' using errcode = '23514';
  end if;
  if new.status = 'finalized' and old.status = 'delivered' then
    new.status := 'delivered'; -- delivered stays delivered
  end if;
  if new.status = 'delivered' and old.status = 'finalized' then
    new.delivered_at := now();
  else
    new.delivered_at := old.delivered_at;
  end if;
  return new;
end;
$$;
revoke all on function private.ultrasound_flow() from public, anon, authenticated;
create trigger ultrasound_reports_flow before insert or update on public.ultrasound_reports
  for each row execute function private.ultrasound_flow();

-- Addenda only on finalized reports; author is stamped; append-only.
create function private.ultrasound_addendum_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if new.clinic_id is distinct from private.current_clinic_id() then
      raise exception 'new row violates row-level security policy for table "ultrasound_addenda"' using errcode = '42501';
    end if;
    new.created_by := auth.uid();
  end if;
  if not exists (select 1 from public.ultrasound_reports r where r.id = new.report_id and r.clinic_id = new.clinic_id and r.status <> 'draft') then
    raise exception 'Addenda are for finalized reports. Edit the draft instead.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.ultrasound_addendum_flow() from public, anon, authenticated;
create trigger ultrasound_addenda_flow before insert on public.ultrasound_addenda
  for each row execute function private.ultrasound_addendum_flow();
create trigger ultrasound_addenda_append_only before update or delete on public.ultrasound_addenda
  for each row execute function private.reject_audit_change();

-- Standard clinic-table triggers: clinic_id immutable, updated_at, audit log.
create trigger ultrasound_reports_set_updated_at before update on public.ultrasound_reports
  for each row execute function private.set_updated_at();
create trigger ultrasound_reports_audit after insert or update or delete on public.ultrasound_reports
  for each row execute function private.audit_clinic_row();
create trigger ultrasound_addenda_audit after insert on public.ultrasound_addenda
  for each row execute function private.audit_clinic_row();

-- ---------------------------------------------------------------------------
-- RLS: own clinic only. Clinical roles read; ultrasound roles write. No delete.
-- ---------------------------------------------------------------------------
alter table public.ultrasound_reports enable row level security;
alter table public.ultrasound_addenda enable row level security;
revoke truncate, references, trigger on public.ultrasound_reports, public.ultrasound_addenda from authenticated;

create policy ultrasound_select_same_clinic on public.ultrasound_reports
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy ultrasound_insert_same_clinic on public.ultrasound_reports
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_ultrasound()));
create policy ultrasound_update_same_clinic on public.ultrasound_reports
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_write_ultrasound()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_ultrasound()));

create policy ultrasound_addenda_select_same_clinic on public.ultrasound_addenda
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy ultrasound_addenda_insert_same_clinic on public.ultrasound_addenda
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_write_ultrasound()));
