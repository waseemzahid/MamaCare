-- Closing a delivery savings plan that still holds money means the family is
-- being refunded: only the Clinic Admin (aal2) may do that. Anyone on the front
-- desk can close an empty plan.
create or replace function private.savings_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.clinic_id is distinct from private.current_clinic_id() then
    raise exception 'new row violates row-level security policy for table "savings_plans"' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.status := 'active';
  else
    new.person_id := old.person_id;
    new.created_by := old.created_by;
    if old.status = 'closed' and new.status = 'active' then
      raise exception 'a closed savings plan cannot be reopened' using errcode = '23514';
    end if;
    if old.status = 'active' and new.status = 'closed' and auth.uid() is not null
       and not private.is_clinic_admin() and private.savings_balance(old.id) > 0 then
      raise exception 'only the Clinic Admin can close a plan that still has money saved (refund)' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.savings_flow() from public, anon, authenticated;
