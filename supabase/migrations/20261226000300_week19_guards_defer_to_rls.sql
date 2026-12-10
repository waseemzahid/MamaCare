-- Week 19 fix: when the caller cannot see the pregnancy (another clinic's, or a
-- role without clinical access), the guards step aside and let RLS refuse the
-- row with a permission error (42501), the same as every other clinic table.
-- Before, they raised "not found" first, which hid the real reason.

create or replace function private.delivery_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  preg public.pregnancies;
begin
  select * into preg from public.pregnancies where id = new.pregnancy_id;
  if not found then
    return new; -- not visible to the caller: RLS (or the foreign key) refuses the row
  end if;
  if not (preg.status = 'active' or (preg.status = 'delivered' and preg.ended_on >= private.pk_today() - 1)) then
    raise exception 'Delivery updates can only be sent during the delivery or on the day after.' using errcode = '23514';
  end if;
  if (select count(*) from public.delivery_updates d where d.pregnancy_id = new.pregnancy_id) >= 30 then
    raise exception 'This delivery already has 30 updates.' using errcode = '23514';
  end if;
  if auth.uid() is not null then
    new.sent_by := auth.uid();
    new.created_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.postnatal_visit_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  preg public.pregnancies;
begin
  if tg_op = 'UPDATE' then
    if (new.pregnancy_id, new.mother_id, new.recorded_by, new.created_at)
       is distinct from (old.pregnancy_id, old.mother_id, old.recorded_by, old.created_at) then
      raise exception 'A postnatal visit cannot be moved to another delivery.' using errcode = '23514';
    end if;
  elsif auth.uid() is not null then
    new.recorded_by := auth.uid();
    new.created_at := now();
  end if;
  if not new.fp_consent then
    new.fp_method := null;
  end if;
  new.notes := nullif(btrim(coalesce(new.notes, '')), '');
  new.updated_at := now();
  select * into preg from public.pregnancies where id = new.pregnancy_id;
  if not found then
    return new; -- not visible to the caller: RLS (or the foreign key) refuses the row
  end if;
  if preg.status <> 'delivered' then
    raise exception 'Postnatal visits belong to a delivered pregnancy.' using errcode = '23514';
  end if;
  if new.visit_date < preg.ended_on or new.visit_date > preg.ended_on + 365 then
    raise exception 'The visit date must be within a year after the delivery.' using errcode = '23514';
  end if;
  return new;
end;
$$;
