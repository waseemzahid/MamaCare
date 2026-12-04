-- Fix: date checks used current_date, which is the UTC date. Between midnight and
-- 5:00 AM in Pakistan the UTC date is still yesterday, so "today" was refused as a
-- future date (visits, deliveries, vaccines, growth, reports, births...).
-- Every "not in the future" rule now uses the clinic's local date (Asia/Karachi).

create function private.pk_today()
returns date
language sql
stable
set search_path = ''
as $$ select (pg_catalog.now() at time zone 'Asia/Karachi')::date $$;

grant execute on function private.pk_today() to authenticated, service_role;

-- Drop the old checks (generated names) that compare with CURRENT_DATE.
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.connamespace = 'public'::regnamespace
       and pg_get_constraintdef(c.oid) ilike '%CURRENT_DATE%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.persons
  add constraint persons_date_of_birth_check
  check (date_of_birth is null or date_of_birth between date '1900-01-01' and private.pk_today());

alter table public.pregnancies
  add constraint pregnancies_lmp_check
    check (lmp is null or lmp between date '2000-01-01' and private.pk_today()),
  add constraint pregnancies_ultrasound_edd_check
    check (ultrasound_edd is null or ultrasound_edd between date '2000-01-01' and private.pk_today() + 300),
  add constraint pregnancies_ultrasound_scan_date_check
    check (ultrasound_scan_date is null or ultrasound_scan_date <= private.pk_today()),
  add constraint pregnancies_ended_on_check
    check (ended_on is null or ended_on <= private.pk_today());

alter table public.visits
  alter column visit_date set default private.pk_today(),
  add constraint visits_visit_date_check
    check (visit_date between date '2000-01-01' and private.pk_today());

alter table public.reports
  add constraint reports_report_date_check
    check (report_date is null or report_date between date '2000-01-01' and private.pk_today());

alter table public.appointments
  add constraint appointments_scheduled_on_check
    check (scheduled_on between date '2000-01-01' and private.pk_today() + 366);

alter table public.deliveries
  add constraint deliveries_delivered_on_check
    check (delivered_on between date '2000-01-01' and private.pk_today());

alter table public.vaccinations
  add constraint vaccinations_given_on_check
    check (given_on is null or given_on between date '2000-01-01' and private.pk_today());

alter table public.growth_records
  alter column measured_on set default private.pk_today(),
  add constraint growth_records_measured_on_check
    check (measured_on between date '2000-01-01' and private.pk_today());
