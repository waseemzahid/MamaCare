-- Week 1 Row Level Security, claim helpers and guard triggers.
--
-- Rules (Design Document Section 4, CLAUDE.md):
--   * clinic_id and role are read from the JWT app_metadata (never user_metadata).
--   * The JWT claims are cross-checked against the staff table and clinics.status on
--     every statement, so stale tokens (removed staff, changed role, suspended clinic)
--     lose access immediately instead of after the token expires.
--   * Platform-admin policies exist ONLY on clinics, subscriptions, platform_audit_log
--     and platform_admins. Clinic data tables have no platform-admin policy at all.
--   * Audit logs are append-only for everyone, including the service role.

-- ---------------------------------------------------------------------------
-- Claim helpers
-- ---------------------------------------------------------------------------

-- clinic_id from the JWT app_metadata (null if missing or malformed).
create function private.jwt_clinic_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select case
    when (auth.jwt() -> 'app_metadata' ->> 'clinic_id')
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (auth.jwt() -> 'app_metadata' ->> 'clinic_id')::uuid
  end
$$;

-- Staff role from the JWT app_metadata (NOT the top-level Postgres "role" claim).
create function private.jwt_role()
returns text
language sql
stable
set search_path = ''
as $$
  select auth.jwt() -> 'app_metadata' ->> 'role'
$$;

-- True when the session passed 2-step login (TOTP).
create function private.is_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

-- The caller's clinic, only if: the JWT clinic_id and role match a staff row for
-- this user AND the clinic is active. Otherwise null, which matches no rows.
-- SECURITY DEFINER so it can read staff/clinics without recursing into their RLS.
create function private.current_clinic_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.clinic_id
  from public.staff s
  join public.clinics c on c.id = s.clinic_id
  where s.user_id = auth.uid()
    and s.clinic_id = private.jwt_clinic_id()
    and s.role::text = private.jwt_role()
    and c.status = 'active'
$$;

create function private.current_staff_role()
returns public.staff_role
language sql
stable
security definer
set search_path = ''
as $$
  select s.role
  from public.staff s
  join public.clinics c on c.id = s.clinic_id
  where s.user_id = auth.uid()
    and s.clinic_id = private.jwt_clinic_id()
    and s.role::text = private.jwt_role()
    and c.status = 'active'
$$;

-- Clinic Admin with 2-step login completed.
create function private.is_clinic_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.current_staff_role() = 'clinic_admin', false) and private.is_aal2()
$$;

-- Super admin with 2-step login completed.
create function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid())
         and private.is_aal2()
$$;


-- ---------------------------------------------------------------------------
-- clinics: super admin manages; staff may read their own active clinic.
-- No DELETE policy: clinics are offboarded via status, never deleted through the API.
-- ---------------------------------------------------------------------------
create policy clinics_platform_admin_select on public.clinics
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy clinics_platform_admin_insert on public.clinics
  for insert to authenticated
  with check ((select private.is_platform_admin()));

create policy clinics_platform_admin_update on public.clinics
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy clinics_staff_select_own on public.clinics
  for select to authenticated
  using (id = (select private.current_clinic_id()));

-- ---------------------------------------------------------------------------
-- subscriptions: super admin manages; Clinic Admin may read their own (plan view).
-- ---------------------------------------------------------------------------
create policy subscriptions_platform_admin_select on public.subscriptions
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy subscriptions_platform_admin_insert on public.subscriptions
  for insert to authenticated
  with check ((select private.is_platform_admin()));

create policy subscriptions_platform_admin_update on public.subscriptions
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy subscriptions_clinic_admin_select_own on public.subscriptions
  for select to authenticated
  using (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  );

-- ---------------------------------------------------------------------------
-- platform_admins: a user may only see their own row (so the app can route them
-- to 2-step login). No insert/update/delete through the API.
-- ---------------------------------------------------------------------------
create policy platform_admins_select_self on public.platform_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- platform_audit_log: super admin reads and appends their own entries.
-- ---------------------------------------------------------------------------
create policy platform_audit_log_platform_admin_select on public.platform_audit_log
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy platform_audit_log_platform_admin_insert on public.platform_audit_log
  for insert to authenticated
  with check (
    (select private.is_platform_admin())
    and admin_user_id = (select auth.uid())
  );

-- ---------------------------------------------------------------------------
-- staff (clinic table): everyone in the clinic sees colleagues;
-- only the Clinic Admin (with 2-step login) adds, edits or removes staff.
-- ---------------------------------------------------------------------------
create policy staff_select_same_clinic on public.staff
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()));

create policy staff_insert_clinic_admin on public.staff
  for insert to authenticated
  with check (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  );

create policy staff_update_clinic_admin on public.staff
  for update to authenticated
  using (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  )
  with check (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  );

create policy staff_delete_clinic_admin on public.staff
  for delete to authenticated
  using (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  );

-- ---------------------------------------------------------------------------
-- audit_log (clinic table): any staff member appends entries as themselves;
-- only the Clinic Admin reads them.
-- ---------------------------------------------------------------------------
create policy audit_log_clinic_admin_select on public.audit_log
  for select to authenticated
  using (
    clinic_id = (select private.current_clinic_id())
    and (select private.is_clinic_admin())
  );

create policy audit_log_staff_insert on public.audit_log
  for insert to authenticated
  with check (
    clinic_id = (select private.current_clinic_id())
    and user_id = (select auth.uid())
  );

-- ===========================================================================
-- Guard triggers (apply to every caller, including the service role)
-- ===========================================================================

-- Audit logs are append-only.
create function private.reject_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;

create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function private.reject_audit_change();
create trigger platform_audit_log_append_only before update or delete on public.platform_audit_log
  for each row execute function private.reject_audit_change();

-- Staff rows: clinic_id and user_id are immutable; nobody changes their own role or
-- removes themselves; an active clinic always keeps at least one Clinic Admin.
create function private.guard_staff_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.clinic_id is distinct from old.clinic_id then
      raise exception 'staff.clinic_id cannot be changed' using errcode = '42501';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'staff.user_id cannot be changed' using errcode = '42501';
    end if;
    if old.user_id = auth.uid() and new.role is distinct from old.role then
      raise exception 'you cannot change your own role' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'DELETE' and old.user_id = auth.uid() then
    raise exception 'you cannot remove yourself' using errcode = '42501';
  end if;

  if old.role = 'clinic_admin'
     and (tg_op = 'DELETE' or new.role <> 'clinic_admin')
     and exists (select 1 from public.clinics c where c.id = old.clinic_id and c.status = 'active')
     and not exists (
       select 1 from public.staff s
       where s.clinic_id = old.clinic_id and s.role = 'clinic_admin' and s.id <> old.id
     )
  then
    raise exception 'a clinic must keep at least one Clinic Admin' using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger staff_guard before update or delete on public.staff
  for each row execute function private.guard_staff_change();

-- A super admin can never also be staff, and vice versa.
create function private.reject_platform_admin_as_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.platform_admins pa where pa.user_id = new.user_id) then
    raise exception 'a platform admin cannot be clinic staff' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger staff_not_platform_admin before insert on public.staff
  for each row execute function private.reject_platform_admin_as_staff();

create function private.reject_staff_as_platform_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.staff s where s.user_id = new.user_id) then
    raise exception 'clinic staff cannot be a platform admin' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger platform_admin_not_staff before insert or update on public.platform_admins
  for each row execute function private.reject_staff_as_platform_admin();

-- Keep the JWT app_metadata in step with the staff table (staff is the source of truth).
-- Users cannot edit app_metadata; only this trigger and server code can.
create function private.sync_staff_claims()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update auth.users
       set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'clinic_id' - 'role'
     where id = old.user_id;
    return old;
  end if;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             || jsonb_build_object('clinic_id', new.clinic_id, 'role', new.role)
   where id = new.user_id;
  return new;
end;
$$;

create trigger staff_sync_claims after insert or update or delete on public.staff
  for each row execute function private.sync_staff_claims();

-- Clinic audit trail for staff changes.
create function private.audit_staff_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.staff;
begin
  rec := case when tg_op = 'DELETE' then old else new end;
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values (rec.clinic_id, auth.uid(), 'staff.' || lower(tg_op), 'staff:' || rec.id);
  return null;
end;
$$;

create trigger staff_audit after insert or update or delete on public.staff
  for each row execute function private.audit_staff_change();

-- Platform audit trail for clinic and subscription changes.
create function private.audit_platform_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  action_name text := tg_table_name || '.' || lower(tg_op);
  -- to_jsonb avoids referencing a column that only one of the two tables has.
  target_id text := case when tg_table_name = 'clinics' then to_jsonb(new) ->> 'id'
                         else to_jsonb(new) ->> 'clinic_id' end;
begin
  if tg_table_name = 'clinics' and tg_op = 'UPDATE' and new.status is distinct from old.status then
    action_name := 'clinics.status.' || new.status;
  end if;
  insert into public.platform_audit_log (admin_user_id, action, target)
  values (auth.uid(), action_name, 'clinic:' || target_id);
  return null;
end;
$$;

create trigger clinics_platform_audit after insert or update on public.clinics
  for each row execute function private.audit_platform_change();
create trigger subscriptions_platform_audit after insert or update on public.subscriptions
  for each row execute function private.audit_platform_change();

-- ---------------------------------------------------------------------------
-- Function privileges: only the claim helpers used inside policies are executable
-- by signed-in users. Trigger functions are never callable directly.
-- ---------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.jwt_clinic_id(), private.jwt_role(), private.is_aal2(),
  private.current_clinic_id(), private.current_staff_role(),
  private.is_clinic_admin(), private.is_platform_admin()
to authenticated, service_role;
