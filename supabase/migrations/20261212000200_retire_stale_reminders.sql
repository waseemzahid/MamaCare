-- Reminders whose event moved or no longer applies (appointment rescheduled,
-- cancelled or done; vaccine given or moved; pregnancy closed or EDD changed) are
-- removed while still pending, so the front desk never sends a wrong date (the
-- audit log keeps a copy). Sent and skipped reminders are history and stay.
-- Runs before each generation (daily pg_cron job and the dashboard button).

create function private.retire_stale_reminders(p_clinic uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.reminders r
   where r.status = 'pending'
     and (p_clinic is null or r.clinic_id = p_clinic)
     and not exists (
       select 1 from public.appointments a
        where r.kind = 'checkup' and a.id = r.source_id
          and a.status = 'scheduled' and a.scheduled_on = r.event_on
       union all
       select 1 from public.vaccinations v
        where r.kind = 'vaccine' and v.id = r.source_id
          and v.given_on is null and v.due_on = r.event_on
       union all
       select 1 from public.pregnancies g
        where r.kind = 'due_date' and g.id = r.source_id
          and g.status = 'active' and coalesce(g.ultrasound_edd, g.edd_by_lmp) = r.event_on
     )
     and r.kind in ('checkup', 'vaccine', 'due_date');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.retire_stale_reminders(uuid) from public, anon, authenticated;

-- Retire first, then generate (same signature, so the cron job and the RPC keep working).
create or replace function public.generate_my_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.current_clinic_id();
begin
  if v_clinic is null or not private.can_write_patients() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.retire_stale_reminders(v_clinic);
  return private.generate_reminders(v_clinic);
end;
$$;

select cron.unschedule('mamacare-daily-reminders');
select cron.schedule(
  'mamacare-daily-reminders', '0 3 * * *',
  $cron$select private.retire_stale_reminders(null); select private.generate_reminders(null)$cron$
);
