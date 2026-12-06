-- Exactly one REAL super admin (the founder). The fake seed account
-- superadmin@mamacare.test (reserved .test domain, test projects only) may exist
-- next to it so the isolation tests can still sign in as a super admin.
-- Rows are still created only by SQL/seed (no API policy allows inserts).

drop index if exists public.platform_admins_single_row;

create or replace function private.enforce_single_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  select email into v_email from auth.users where id = new.user_id;
  if v_email is null then
    raise exception 'Super admin must be an existing account.';
  end if;
  if lower(v_email) like '%.test' then
    return new; -- fake seed account (reserved domain, never real)
  end if;
  perform pg_advisory_xact_lock(hashtext('platform_admins_single_real'));
  if exists (
    select 1 from public.platform_admins pa
    join auth.users u on u.id = pa.user_id
    where pa.user_id <> new.user_id and lower(u.email) not like '%.test'
  ) then
    raise exception 'Only one super admin is allowed.';
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_single_super_admin() from public, anon, authenticated;

create trigger platform_admins_single_real
  before insert or update on public.platform_admins
  for each row execute function private.enforce_single_super_admin();

comment on table public.platform_admins is
  'The single real super admin (plus the fake .test seed account on test projects). Rows are created only by SQL/seed, never through the API.';
