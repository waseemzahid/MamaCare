-- Week 17: AI tools for doctors (Design Document, Module H).
-- - clinic_ai_settings.doctor_tools: the Clinic Admin switches them on.
-- - report_extractions: values read from a report, saved only after a doctor
--   (or the Clinic Admin, aal2) checked them. Never changed or deleted; a
--   correction is a new row.
-- Voice-to-record and the visit summary store nothing of their own.

alter table public.clinic_ai_settings add column doctor_tools boolean not null default false;

alter table public.reports add constraint reports_id_clinic_key unique (id, clinic_id);

create table public.report_extractions (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  report_id    uuid not null,
  -- [{ "test", "value", "unit", "range" }]
  "values"     jsonb not null check (jsonb_typeof("values") = 'array' and jsonb_array_length("values") between 1 and 60 and length("values"::text) <= 20000),
  confirmed_by uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (report_id, clinic_id) references public.reports (id, clinic_id) on delete cascade
);
create index report_extractions_report_idx on public.report_extractions (report_id, created_at desc);
create index report_extractions_clinic_idx on public.report_extractions (clinic_id);
comment on table public.report_extractions is
  'Report values read by the AI and then checked by a doctor. Append-only.';

create function private.stamp_report_extraction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.confirmed_by := auth.uid();
    new.created_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_report_extraction() from public, anon, authenticated;
create trigger report_extractions_stamp before insert on public.report_extractions
  for each row execute function private.stamp_report_extraction();
create trigger report_extractions_audit after insert on public.report_extractions
  for each row execute function private.audit_clinic_row();

alter table public.report_extractions enable row level security;
revoke all on public.report_extractions from anon;
revoke update, delete, truncate, references, trigger on public.report_extractions from authenticated;
create policy report_extractions_select_same_clinic on public.report_extractions
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy report_extractions_insert_doctor on public.report_extractions
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()));
