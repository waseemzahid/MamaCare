-- Fix: the ultrasound triggers are SECURITY DEFINER, where current_user is the
-- function owner, so "current_user = 'authenticated'" was never true. Staff
-- could then insert finalized reports, forge the author, and an assistant could
-- finalize. Detect signed-in users by auth.uid() instead. Found by the
-- isolation tests before release; no real data exists.

create or replace function private.ultrasound_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- A signed-in user's request carries a user id; the secret key and SQL do not.
  -- (current_user is the function owner inside SECURITY DEFINER, so it cannot be used.)
  is_user boolean := auth.uid() is not null;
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

create or replace function private.ultrasound_addendum_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then -- signed-in user (current_user is the owner here)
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
