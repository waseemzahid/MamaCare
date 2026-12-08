-- Expenses, analytics and the email delivery log.
-- - expenses: clinic running costs (rent, salaries, ...). Clinic Admin (aal2) of
--   a Pro clinic only. Never edited or deleted: a wrong entry is voided.
--   Medicine purchases are NOT typed here; they come from stock_batches.
-- - report_daily / report_breakdown / report_team: SECURITY INVOKER, so every
--   caller only ever sums rows their own RLS lets them read.
-- - email_log: did each email go out? No body, no code, masked address only.
--   Server-side (secret key) access only, like the other auth tables.

create type public.expense_category as enum
  ('salaries', 'rent', 'utilities', 'supplies', 'equipment', 'marketing', 'transport', 'other');

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  spent_on      date not null default private.pk_today()
                check (spent_on between date '2000-01-01' and private.pk_today()),
  category      public.expense_category not null,
  amount        integer not null check (amount between 1 and 100000000),
  note          text check (note is null or length(note) <= 300),
  voided        boolean not null default false,
  voided_reason text check (voided_reason is null or length(voided_reason) <= 300),
  voided_at     timestamptz,
  voided_by     uuid,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index expenses_clinic_day_idx on public.expenses (clinic_id, spent_on desc);
comment on table public.expenses is 'Clinic running costs. Clinic Admin only. Voided, never edited or deleted.';

create function private.expense_flow()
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
    new.voided := false; new.voided_reason := null; new.voided_at := null; new.voided_by := null;
    return new;
  end if;
  if old.voided then
    raise exception 'This expense is already voided.' using errcode = '23514';
  end if;
  if (new.id, new.clinic_id, new.spent_on, new.category, new.amount, new.note, new.created_by, new.created_at)
     is distinct from (old.id, old.clinic_id, old.spent_on, old.category, old.amount, old.note, old.created_by, old.created_at) then
    raise exception 'An expense cannot be changed. Void it and add a new one.' using errcode = '23514';
  end if;
  if new.voided then
    if length(btrim(coalesce(new.voided_reason, ''))) < 3 then
      raise exception 'Give a reason for voiding this expense.' using errcode = '23514';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
  else
    new.voided_reason := null; new.voided_at := null; new.voided_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.expense_flow() from public, anon, authenticated;
create trigger expenses_flow before insert or update on public.expenses
  for each row execute function private.expense_flow();
create trigger expenses_audit after insert or update or delete on public.expenses
  for each row execute function private.audit_clinic_row();

alter table public.expenses enable row level security;
revoke all on public.expenses from anon;
revoke delete, truncate, references, trigger on public.expenses from authenticated;
create policy expenses_select_admin on public.expenses for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));
create policy expenses_insert_admin on public.expenses for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));
create policy expenses_update_admin on public.expenses for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));

-- ---------------------------------------------------------------------------
-- One row per day with activity (as JSON, so the API row limit cannot cut it).
-- At most 800 days: two years for a year-on-year comparison.
-- ---------------------------------------------------------------------------
create function public.report_daily(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with b as (
    select greatest(p_from, p_to - 800) as f, p_to as t, (select private.current_clinic_id()) as c
  ), ts as (
    select b.*, (b.f::timestamp at time zone 'Asia/Karachi') as t0, ((b.t + 1)::timestamp at time zone 'Asia/Karachi') as t1 from b
  ), raw as (
    select p.paid_on as day, 'billing' as k, sum(p.amount)::numeric as v from public.payments p, ts
     where p.clinic_id = ts.c and not p.voided and p.method <> 'savings' and p.paid_on between ts.f and ts.t group by 1
    union all
    select (s.sold_at at time zone 'Asia/Karachi')::date, 'dispensary', sum(s.total) from public.sales s, ts
     where s.clinic_id = ts.c and s.status = 'completed' and s.sold_at >= ts.t0 and s.sold_at < ts.t1 group by 1
    union all
    select e.spent_on, 'expenses', sum(e.amount)::numeric from public.expenses e, ts
     where e.clinic_id = ts.c and not e.voided and e.spent_on between ts.f and ts.t group by 1
    union all
    -- Money spent on medicine, on the day the stock arrived (batches with a cost).
    select q.received_on, 'stock', sum(q.qty_received * q.cost_price) from public.stock_batches q, ts
     where q.clinic_id = ts.c and q.cost_price is not null and q.received_on between ts.f and ts.t group by 1
    union all
    select (r.created_at at time zone 'Asia/Karachi')::date, 'patients', count(*)::numeric from public.persons r, ts
     where r.clinic_id = ts.c and r.created_at >= ts.t0 and r.created_at < ts.t1 group by 1
    union all
    select a.scheduled_on, case when a.status = 'no_show' then 'missed' else 'appointments' end, count(*)::numeric from public.appointments a, ts
     where a.clinic_id = ts.c and a.status <> 'cancelled' and a.scheduled_on between ts.f and ts.t group by 1, 2
    union all
    select d.delivered_on, 'deliveries', count(*)::numeric from public.deliveries d, ts
     where d.clinic_id = ts.c and d.delivered_on between ts.f and ts.t group by 1
    union all
    select (m.created_at at time zone 'Asia/Karachi')::date, 'messages', count(*)::numeric from public.messages m, ts
     where m.clinic_id = ts.c and m.direction = 'in' and m.created_at >= ts.t0 and m.created_at < ts.t1 group by 1
  ), days as (
    select day, jsonb_object_agg(k, v) as vals from raw group by day
  )
  select coalesce(jsonb_agg(vals || jsonb_build_object('day', day) order by day), '[]'::jsonb) from days
$$;
revoke all on function public.report_daily(date, date) from public, anon;
grant execute on function public.report_daily(date, date) to authenticated;

-- Totals by category for one period.
create function public.report_breakdown(p_from date, p_to date)
returns table (kind text, label text, amount numeric, n bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with b as (
    select greatest(p_from, p_to - 800) as f, p_to as t, (select private.current_clinic_id()) as c
  ), ts as (
    select b.*, (b.f::timestamp at time zone 'Asia/Karachi') as t0, ((b.t + 1)::timestamp at time zone 'Asia/Karachi') as t1 from b
  ), money_in as (
    select p.method::text as label, p.amount::numeric as amount from public.payments p, ts
     where p.clinic_id = ts.c and not p.voided and p.method <> 'savings' and p.paid_on between ts.f and ts.t
    union all
    select s.method::text, s.total from public.sales s, ts
     where s.clinic_id = ts.c and s.status = 'completed' and s.sold_at >= ts.t0 and s.sold_at < ts.t1
  )
  select 'method', label, sum(amount), count(*) from money_in group by label
  union all
  (select 'medicine', pr.name, sum(i.line_total), sum(i.qty)::bigint
     from public.sale_items i
     join public.sales s on s.id = i.sale_id and s.clinic_id = i.clinic_id
     join public.products pr on pr.id = i.product_id and pr.clinic_id = i.clinic_id, ts
    where i.clinic_id = ts.c and s.status = 'completed' and s.sold_at >= ts.t0 and s.sold_at < ts.t1
    group by pr.name order by 3 desc limit 6)
  union all
  select 'expense', e.category::text, sum(e.amount)::numeric, count(*) from public.expenses e, ts
   where e.clinic_id = ts.c and not e.voided and e.spent_on between ts.f and ts.t group by 2
  union all
  select 'expense', 'stock', sum(q.qty_received * q.cost_price), count(*) from public.stock_batches q, ts
   where q.clinic_id = ts.c and q.cost_price is not null and q.received_on between ts.f and ts.t having count(*) > 0
  union all
  select 'purpose', a.purpose::text, null, count(*) from public.appointments a, ts
   where a.clinic_id = ts.c and a.status <> 'cancelled' and a.scheduled_on between ts.f and ts.t group by 2
  union all
  select 'delivery', d.mode::text, null, count(*) from public.deliveries d, ts
   where d.clinic_id = ts.c and d.delivered_on between ts.f and ts.t group by 2
$$;
revoke all on function public.report_breakdown(date, date) from public, anon;
grant execute on function public.report_breakdown(date, date) to authenticated;

-- How much each team member used the system (counts from the audit log).
-- RLS lets only the Clinic Admin (aal2) read audit_log, so others get zero rows.
create function public.report_team(p_from date, p_to date)
returns table (staff_id uuid, name text, role text, actions bigint, days bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.name, s.role::text, count(*), count(distinct (l.created_at at time zone 'Asia/Karachi')::date)
    from public.audit_log l
    join public.staff s on s.user_id = l.user_id and s.clinic_id = l.clinic_id
   where l.clinic_id = (select private.current_clinic_id())
     and l.created_at >= (greatest(p_from, p_to - 800)::timestamp at time zone 'Asia/Karachi')
     and l.created_at <  ((p_to + 1)::timestamp at time zone 'Asia/Karachi')
   group by s.id, s.name, s.role
   order by 4 desc
   limit 50
$$;
revoke all on function public.report_team(date, date) from public, anon;
grant execute on function public.report_team(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Email delivery log (platform level: no clinic, no patient, no body)
-- ---------------------------------------------------------------------------
create table public.email_log (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('login_code', 'password_reset', 'invite', 'password_changed', 'test')),
  to_masked   text not null check (length(to_masked) <= 320 and to_masked like '%*%'),
  provider    text not null check (provider in ('brevo', 'resend', 'test_outbox', 'none')),
  status      text not null check (status in ('sent', 'failed')),
  http_status integer,
  error       text check (error is null or length(error) <= 300),
  message_id  text check (message_id is null or length(message_id) <= 200),
  created_at  timestamptz not null default now()
);
create index email_log_created_idx on public.email_log (created_at desc);
alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
comment on table public.email_log is 'Whether each email went out. Masked address, no content. Server-side access only.';
