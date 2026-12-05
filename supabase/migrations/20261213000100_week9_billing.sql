-- Week 9: billing (Module J). Price list (packages), invoices with instalment plans,
-- payments and advances, delivery savings plans, referral commission record.
-- Billing is a Pro/Premium feature (Section 14): every policy also checks the
-- clinic's plan in subscriptions (the single source of truth for the plan).
-- Front desk = receptionist + Clinic Admin (aal2). No platform-admin policy.
-- Amounts are whole Pakistani rupees.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.clinic_has_pro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.subscriptions s
     where s.clinic_id = private.current_clinic_id()
       and s.plan in ('pro', 'premium')
       and s.status <> 'cancelled'
  )
$$;
revoke all on function private.clinic_has_pro() from public, anon;
grant execute on function private.clinic_has_pro() to authenticated, service_role;

create function private.can_bill()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (private.current_staff_role() = 'receptionist' or private.is_clinic_admin()) and private.clinic_has_pro(),
    false)
$$;
revoke all on function private.can_bill() from public, anon;
grant execute on function private.can_bill() to authenticated, service_role;

create function private.can_manage_billing()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(private.is_clinic_admin() and private.clinic_has_pro(), false) $$;
revoke all on function private.can_manage_billing() from public, anon;
grant execute on function private.can_manage_billing() to authenticated, service_role;

-- The app asks which paid features the caller's clinic has (staff cannot read subscriptions).
create function public.my_clinic_features()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select jsonb_build_object('pro', private.clinic_has_pro()) $$;
revoke all on function public.my_clinic_features() from public, anon;
grant execute on function public.my_clinic_features() to authenticated;

-- ---------------------------------------------------------------------------
-- packages: the clinic's price list (single services and packages)
-- ---------------------------------------------------------------------------
create type public.package_kind as enum ('service', 'package');

create table public.packages (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  name        text not null check (length(btrim(name)) between 2 and 120),
  kind        public.package_kind not null default 'service',
  price       integer not null check (price between 0 and 10000000),
  description text check (description is null or length(description) <= 500),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, name)
);

-- ---------------------------------------------------------------------------
-- invoices: items and instalments are small JSON arrays validated by trigger;
-- subtotal/total/paid/status are always computed by the database.
-- ---------------------------------------------------------------------------
create type public.invoice_status as enum ('open', 'paid', 'cancelled');

create table public.invoices (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id        uuid not null,
  invoice_no       integer,
  issued_on        date not null default private.pk_today()
                   check (issued_on between date '2000-01-01' and private.pk_today()),
  items            jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
  instalments      jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(instalments) = 'array' and jsonb_array_length(instalments) <= 24),
  subtotal         integer not null default 0,
  discount         integer not null default 0 check (discount >= 0),
  total            integer not null default 0,
  paid             integer not null default 0,
  status           public.invoice_status not null default 'open',
  notes            text check (notes is null or length(notes) <= 1000),
  cancelled_reason text check (cancelled_reason is null or length(cancelled_reason) <= 500),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, clinic_id),
  unique (id, person_id, clinic_id),
  unique (clinic_id, invoice_no),
  check (discount <= subtotal and total = subtotal - discount),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index invoices_clinic_status_idx on public.invoices (clinic_id, status, issued_on desc);
create index invoices_person_idx on public.invoices (person_id, issued_on desc);

-- ---------------------------------------------------------------------------
-- savings_plans: the delivery savings plan (monthly deposits towards delivery)
-- ---------------------------------------------------------------------------
create type public.savings_status as enum ('active', 'closed');

create table public.savings_plans (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id      uuid not null,
  pregnancy_id   uuid,
  target_amount  integer not null check (target_amount between 1000 and 10000000),
  monthly_amount integer not null check (monthly_amount between 100 and 10000000),
  start_on       date not null default private.pk_today(),
  status         public.savings_status not null default 'active',
  notes          text check (notes is null or length(notes) <= 1000),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, clinic_id),
  unique (id, person_id, clinic_id),
  check (monthly_amount <= target_amount),
  check (start_on between date '2000-01-01' and private.pk_today() + 366),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (pregnancy_id, person_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index savings_plans_clinic_idx on public.savings_plans (clinic_id, status);

-- ---------------------------------------------------------------------------
-- payments: money received.
--   invoice payment   : invoice_id                    (cash, JazzCash, ...)
--   savings deposit   : savings_plan_id                (cash, JazzCash, ...)
--   savings -> invoice: invoice_id + savings_plan_id   (method 'savings')
-- Never edited or deleted; the Clinic Admin can void one with a reason.
-- ---------------------------------------------------------------------------
create type public.payment_method as enum ('cash', 'jazzcash', 'easypaisa', 'bank', 'card', 'savings');

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id       uuid not null,
  invoice_id      uuid,
  savings_plan_id uuid,
  receipt_no      integer,
  paid_on         date not null default private.pk_today()
                  check (paid_on between date '2000-01-01' and private.pk_today()),
  amount          integer not null check (amount between 1 and 10000000),
  method          public.payment_method not null default 'cash',
  reference       text check (reference is null or length(reference) <= 100),
  notes           text check (notes is null or length(notes) <= 500),
  voided          boolean not null default false,
  voided_reason   text check (voided_reason is null or length(voided_reason) <= 500),
  voided_at       timestamptz,
  voided_by       uuid,
  received_by     uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, receipt_no),
  check (invoice_id is not null or savings_plan_id is not null),
  check ((method = 'savings') = (invoice_id is not null and savings_plan_id is not null)),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (invoice_id, person_id, clinic_id) references public.invoices (id, person_id, clinic_id) on delete restrict,
  foreign key (savings_plan_id, person_id, clinic_id) references public.savings_plans (id, person_id, clinic_id) on delete restrict
);
create index payments_clinic_day_idx on public.payments (clinic_id, paid_on desc);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_savings_idx on public.payments (savings_plan_id);

-- ---------------------------------------------------------------------------
-- referral_commissions: record of lab / ultrasound referral commissions (Clinic Admin)
-- ---------------------------------------------------------------------------
create type public.referral_kind as enum ('lab', 'ultrasound', 'other');

create table public.referral_commissions (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id    uuid,
  partner_name text not null check (length(btrim(partner_name)) between 2 and 120),
  kind         public.referral_kind not null default 'lab',
  test_name    text check (test_name is null or length(test_name) <= 200),
  referred_on  date not null default private.pk_today()
               check (referred_on between date '2000-01-01' and private.pk_today()),
  amount       integer not null check (amount between 0 and 10000000),
  received_on  date check (received_on is null or received_on between date '2000-01-01' and private.pk_today()),
  notes        text check (notes is null or length(notes) <= 500),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, clinic_id),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict
);
create index referral_commissions_clinic_idx on public.referral_commissions (clinic_id, referred_on desc);

-- ---------------------------------------------------------------------------
-- Balances (definer: they read every payment of the row, own clinic only)
-- ---------------------------------------------------------------------------
create function private.savings_balance(p_plan uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when p.invoice_id is null then p.amount else -p.amount end), 0)::integer
    from public.payments p
   where p.savings_plan_id = p_plan and not p.voided
$$;
revoke all on function private.savings_balance(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invoice rules
-- ---------------------------------------------------------------------------
create function private.invoice_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  inst jsonb;
  v_sub bigint := 0;
  v_inst bigint := 0;
  v_prev date;
  v_due date;
begin
  -- Definer trigger runs before RLS: refuse another clinic's rows up front.
  if auth.uid() is not null and new.clinic_id is distinct from private.current_clinic_id() then
    raise exception 'new row violates row-level security policy for table "invoices"' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    perform pg_advisory_xact_lock(hashtext('invoice_no:' || new.clinic_id));
    select coalesce(max(i.invoice_no), 0) + 1 into new.invoice_no from public.invoices i where i.clinic_id = new.clinic_id;
    new.status := 'open';
    new.cancelled_reason := null;
  else
    new.invoice_no := old.invoice_no;
    new.person_id := old.person_id;
    new.created_by := old.created_by;
    new.issued_on := old.issued_on;
    if old.status = 'cancelled' then
      raise exception 'invoice is cancelled' using errcode = '23514';
    end if;
    -- Once money is received, only the Clinic Admin may change what was billed.
    if (new.items is distinct from old.items or new.discount is distinct from old.discount)
       and old.paid > 0 and auth.uid() is not null and not private.is_clinic_admin() then
      raise exception 'only the Clinic Admin can change an invoice that has payments' using errcode = '42501';
    end if;
  end if;

  -- Items: [{name, qty, unit_price, package_id?}]
  for item in select * from jsonb_array_elements(new.items) loop
    if jsonb_typeof(item) <> 'object'
       or jsonb_typeof(item -> 'name') <> 'string' or length(btrim(item ->> 'name')) not between 1 and 120
       or jsonb_typeof(item -> 'qty') <> 'number' or (item ->> 'qty')::numeric not between 1 and 1000
       or (item ->> 'qty')::numeric <> trunc((item ->> 'qty')::numeric)
       or jsonb_typeof(item -> 'unit_price') <> 'number' or (item ->> 'unit_price')::numeric not between 0 and 10000000
       or (item ->> 'unit_price')::numeric <> trunc((item ->> 'unit_price')::numeric) then
      raise exception 'invalid invoice item' using errcode = '23514';
    end if;
    v_sub := v_sub + (item ->> 'qty')::bigint * (item ->> 'unit_price')::bigint;
  end loop;
  if v_sub > 10000000 then
    raise exception 'invoice total is too large' using errcode = '23514';
  end if;
  new.subtotal := v_sub;
  new.total := new.subtotal - new.discount;  -- check constraint refuses discount > subtotal

  -- Instalments: [{due_on, amount}] in date order, adding up to the total.
  if jsonb_array_length(new.instalments) > 0 then
    v_prev := null;
    for inst in select * from jsonb_array_elements(new.instalments) loop
      begin
        v_due := (inst ->> 'due_on')::date;
      exception when others then
        raise exception 'invalid instalment date' using errcode = '23514';
      end;
      if jsonb_typeof(inst) <> 'object' or v_due is null
         or jsonb_typeof(inst -> 'amount') <> 'number' or (inst ->> 'amount')::numeric <= 0
         or (inst ->> 'amount')::numeric <> trunc((inst ->> 'amount')::numeric)
         or (v_prev is not null and v_due <= v_prev)
         or v_due > new.issued_on + 730 then
        raise exception 'invalid instalment' using errcode = '23514';
      end if;
      v_prev := v_due;
      v_inst := v_inst + (inst ->> 'amount')::bigint;
    end loop;
    if v_inst <> new.total then
      raise exception 'instalments must add up to the invoice total' using errcode = '23514';
    end if;
  end if;

  -- Paid amount and status always come from the payments.
  new.paid := coalesce((
    select sum(p.amount) from public.payments p
     where p.invoice_id = new.id and not p.voided), 0);
  if new.total < new.paid then
    raise exception 'invoice total cannot be less than the amount already paid' using errcode = '23514';
  end if;

  if new.status = 'cancelled' then
    if auth.uid() is not null and not private.is_clinic_admin() then
      raise exception 'only the Clinic Admin can cancel an invoice' using errcode = '42501';
    end if;
    if new.paid > 0 then
      raise exception 'void the payments before cancelling the invoice' using errcode = '23514';
    end if;
    if new.cancelled_reason is null or length(btrim(new.cancelled_reason)) < 3 then
      raise exception 'a reason is needed to cancel an invoice' using errcode = '23514';
    end if;
  else
    new.cancelled_reason := null;
    new.status := case when new.paid >= new.total then 'paid' else 'open' end;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payment rules
-- ---------------------------------------------------------------------------
create function private.payment_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv record;
  v_plan record;
  v_reason text;
begin
  if auth.uid() is not null and new.clinic_id is distinct from private.current_clinic_id() then
    raise exception 'new row violates row-level security policy for table "payments"' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    -- Only voiding (by the Clinic Admin, with a reason) is possible.
    if old.voided then
      raise exception 'payment is already void' using errcode = '23514';
    end if;
    if not new.voided then
      raise exception 'payments cannot be edited; void it and record a new one' using errcode = '42501';
    end if;
    if auth.uid() is not null and not private.is_clinic_admin() then
      raise exception 'only the Clinic Admin can void a payment' using errcode = '42501';
    end if;
    v_reason := btrim(coalesce(new.voided_reason, ''));
    if length(v_reason) < 3 then
      raise exception 'a reason is needed to void a payment' using errcode = '23514';
    end if;
    -- A deposit that was already moved to an invoice cannot be voided past zero.
    if old.savings_plan_id is not null and old.invoice_id is null
       and private.savings_balance(old.savings_plan_id) < old.amount then
      raise exception 'this deposit has already been used for an invoice' using errcode = '23514';
    end if;
    new := old;
    new.voided := true;
    new.voided_reason := v_reason;
    new.voided_at := now();
    new.voided_by := auth.uid();
    new.updated_at := now();
    return new;
  end if;

  -- INSERT
  new.received_by := auth.uid();
  new.voided := false;
  new.voided_reason := null;
  new.voided_at := null;
  new.voided_by := null;

  if new.invoice_id is not null then
    select i.status, i.total, i.paid into v_inv
      from public.invoices i
     where i.id = new.invoice_id and i.clinic_id = new.clinic_id
       for update;
    if not found then
      raise exception 'invoice not found' using errcode = '23503';
    end if;
    if v_inv.status <> 'open' then
      raise exception 'this invoice is not open for payment' using errcode = '23514';
    end if;
    if new.amount > v_inv.total - v_inv.paid then
      raise exception 'payment is more than the balance due' using errcode = '23514';
    end if;
  end if;

  if new.savings_plan_id is not null then
    select s.status into v_plan
      from public.savings_plans s
     where s.id = new.savings_plan_id and s.clinic_id = new.clinic_id
       for update;
    if not found then
      raise exception 'savings plan not found' using errcode = '23503';
    end if;
    if new.invoice_id is null and v_plan.status <> 'active' then
      raise exception 'this savings plan is closed' using errcode = '23514';
    end if;
    if new.invoice_id is not null and new.amount > private.savings_balance(new.savings_plan_id) then
      raise exception 'not enough money saved in this plan' using errcode = '23514';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('receipt_no:' || new.clinic_id));
  select coalesce(max(p.receipt_no), 0) + 1 into new.receipt_no from public.payments p where p.clinic_id = new.clinic_id;
  return new;
end;
$$;

-- After a payment is added or voided, recompute the invoice (its trigger sums payments).
create function private.payment_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.invoice_id is not null then
    update public.invoices set updated_at = now() where id = new.invoice_id and clinic_id = new.clinic_id;
  end if;
  return null;
end;
$$;

create function private.savings_flow()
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
  end if;
  return new;
end;
$$;

create function private.stamp_created_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;

revoke all on function private.invoice_flow(), private.payment_flow(), private.payment_sync(),
  private.savings_flow(), private.stamp_created_by() from public, anon, authenticated;

create trigger invoices_flow before insert or update on public.invoices
  for each row execute function private.invoice_flow();
create trigger payments_flow before insert or update on public.payments
  for each row execute function private.payment_flow();
create trigger payments_sync after insert or update on public.payments
  for each row execute function private.payment_sync();
create trigger savings_plans_flow before insert or update on public.savings_plans
  for each row execute function private.savings_flow();
create trigger referral_commissions_created_by before insert or update on public.referral_commissions
  for each row execute function private.stamp_created_by();

do $$
declare t text;
begin
  foreach t in array array['packages', 'invoices', 'savings_plans', 'payments', 'referral_commissions'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.reject_clinic_change()', t || '_clinic_immutable', t);
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', t || '_set_updated_at', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_clinic_row()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS (no DELETE policies: money records are cancelled/voided, never deleted,
-- except commission entries the Clinic Admin typed by mistake)
-- ---------------------------------------------------------------------------
create policy packages_select_same_clinic on public.packages
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_bill()));
create policy packages_insert_same_clinic on public.packages
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));
create policy packages_update_same_clinic on public.packages
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));

do $$
declare t text;
begin
  foreach t in array array['invoices', 'savings_plans', 'payments'] loop
    execute format($p$create policy %I on public.%I for select to authenticated
      using (clinic_id = (select private.current_clinic_id()) and (select private.can_bill()))$p$, t || '_select_same_clinic', t);
    execute format($p$create policy %I on public.%I for insert to authenticated
      with check (clinic_id = (select private.current_clinic_id()) and (select private.can_bill()))$p$, t || '_insert_same_clinic', t);
    execute format($p$create policy %I on public.%I for update to authenticated
      using (clinic_id = (select private.current_clinic_id()) and (select private.can_bill()))
      with check (clinic_id = (select private.current_clinic_id()) and (select private.can_bill()))$p$, t || '_update_same_clinic', t);
  end loop;
end $$;

create policy referral_commissions_all_same_clinic on public.referral_commissions
  for all to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_manage_billing()));

-- ---------------------------------------------------------------------------
-- Audit entity names for the new tables (Week 10 tables included)
-- ---------------------------------------------------------------------------
create or replace function private.audit_clinic_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  entity text := case tg_table_name
    when 'families' then 'family'
    when 'persons' then 'person'
    when 'relationships' then 'relationship'
    when 'consents' then 'consent'
    when 'pregnancies' then 'pregnancy'
    when 'visits' then 'visit'
    when 'reports' then 'report'
    when 'appointments' then 'appointment'
    when 'vaccine_schedule_templates' then 'vaccine_template'
    when 'deliveries' then 'delivery'
    when 'vaccinations' then 'vaccination'
    when 'growth_records' then 'growth_record'
    when 'reminders' then 'reminder'
    when 'packages' then 'package'
    when 'invoices' then 'invoice'
    when 'savings_plans' then 'savings_plan'
    when 'payments' then 'payment'
    when 'referral_commissions' then 'referral_commission'
    when 'products' then 'product'
    when 'stock_batches' then 'stock_batch'
    when 'sales' then 'sale'
    when 'sale_items' then 'sale_item'
    else tg_table_name end;
begin
  insert into public.audit_log (clinic_id, user_id, action, record_ref)
  values ((rec ->> 'clinic_id')::uuid, auth.uid(), entity || '.' || lower(tg_op), entity || ':' || (rec ->> 'id'));
  return null;
end;
$$;
revoke all on function private.audit_clinic_row() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reminders "before each payment or savings instalment" (Module F)
-- ---------------------------------------------------------------------------
-- Instalments of open invoices that are still unpaid (cumulative schedule vs paid).
create function private.due_instalments(p_clinic uuid)
returns table (invoice_id uuid, clinic_id uuid, person_id uuid, due_on date, amount integer, still_due integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id, x.clinic_id, x.person_id, x.due_on, x.amount,
         least(x.amount, x.cum - x.paid)::integer
    from (
      select i.id, i.clinic_id, i.person_id, i.paid,
             (e.value ->> 'due_on')::date as due_on,
             (e.value ->> 'amount')::integer as amount,
             sum((e.value ->> 'amount')::integer) over (partition by i.id order by e.ord) as cum
        from public.invoices i
        cross join lateral jsonb_array_elements(i.instalments) with ordinality as e(value, ord)
       where i.status = 'open' and (p_clinic is null or i.clinic_id = p_clinic)
    ) x
   where x.cum > x.paid
$$;
revoke all on function private.due_instalments(uuid) from public, anon, authenticated;

-- Next monthly savings date on or after p_from, and whether deposits are behind.
create function private.savings_due(p_clinic uuid, p_on date)
returns table (plan_id uuid, clinic_id uuid, person_id uuid, due_on date, monthly_amount integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.clinic_id, s.person_id, p_on, s.monthly_amount
    from public.savings_plans s
    cross join lateral (
      select (extract(year from age(p_on, s.start_on)) * 12 + extract(month from age(p_on, s.start_on)))::integer as k
    ) m
   where s.status = 'active'
     and (p_clinic is null or s.clinic_id = p_clinic)
     and p_on > s.start_on
     and (s.start_on + make_interval(months => m.k))::date = p_on
     and private.savings_balance(s.id) < least(s.target_amount, s.monthly_amount * (m.k + 1))
$$;
revoke all on function private.savings_due(uuid, date) from public, anon, authenticated;

create or replace function private.generate_reminders(p_clinic uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := private.pk_today();
  n integer := 0;
  k integer;
begin
  -- Check-ups / appointments: 1 day before.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select a.clinic_id, a.person_id, 'checkup', a.id, a.scheduled_on, a.scheduled_on - 1, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': ' || p.full_name || ' has an appointment on '
         || to_char(a.scheduled_on, 'FMDD Mon YYYY')
         || coalesce(' at ' || to_char(date '2000-01-01' + a.scheduled_time, 'FMHH12:MI AM'), '')
         || '. Please bring your clinic card.' || coalesce(' Clinic: ' || c.phone, '')
    from public.appointments a
    join public.clinics c on c.id = a.clinic_id and c.status = 'active'
    join public.persons p on p.id = a.person_id
    left join lateral private.reminder_contact(a.person_id, 'appointments') rc on true
   where (p_clinic is null or a.clinic_id = p_clinic)
     and a.status = 'scheduled'
     and a.scheduled_on between today and today + 1
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Vaccines: 2 days before.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select v.clinic_id, v.person_id, 'vaccine', v.id, v.due_on, v.due_on - 2, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': ' || p.full_name || ' is due for '
         || v.vaccine_name || coalesce(nullif(' ' || v.dose_label, ' '), '') || ' on '
         || to_char(v.due_on, 'FMDD Mon YYYY') || '. Please bring the vaccination card.'
         || coalesce(' Clinic: ' || c.phone, '')
    from public.vaccinations v
    join public.clinics c on c.id = v.clinic_id and c.status = 'active'
    join public.persons p on p.id = v.person_id
    left join lateral private.reminder_contact(v.person_id, 'appointments') rc on true
   where (p_clinic is null or v.clinic_id = p_clinic)
     and v.given_on is null
     and v.due_on between today and today + 2
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Due date: 14 days before the working EDD.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select g.clinic_id, g.person_id, 'due_date', g.id, g.edd, g.edd - 14, rc.name, rc.phone,
         'Assalam-o-Alaikum. Message from ' || c.name || ': ' || p.full_name || '''s expected delivery date is '
         || to_char(g.edd, 'FMDD Mon YYYY') || '. Please keep your delivery bag and documents ready and stay in touch with the clinic.'
         || coalesce(' Clinic: ' || c.phone, '')
    from (select pr.*, coalesce(pr.ultrasound_edd, pr.edd_by_lmp) as edd from public.pregnancies pr where pr.status = 'active') g
    join public.clinics c on c.id = g.clinic_id and c.status = 'active'
    join public.persons p on p.id = g.person_id
    left join lateral private.reminder_contact(g.person_id, 'pregnancy_updates') rc on true
   where (p_clinic is null or g.clinic_id = p_clinic)
     and g.edd between today and today + 14
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Invoice instalments: 1 day before (only clinics on a plan with billing).
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select d.clinic_id, d.person_id, 'payment', d.invoice_id, d.due_on, d.due_on - 1, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': an instalment of Rs. '
         || to_char(d.still_due, 'FM999,999,990') || ' for ' || p.full_name || ' is due on '
         || to_char(d.due_on, 'FMDD Mon YYYY') || '. JazzCash, Easypaisa or cash at the clinic.'
         || coalesce(' Clinic: ' || c.phone, '')
    from private.due_instalments(p_clinic) d
    join public.clinics c on c.id = d.clinic_id and c.status = 'active'
    join public.subscriptions sub on sub.clinic_id = d.clinic_id and sub.plan in ('pro', 'premium') and sub.status <> 'cancelled'
    join public.persons p on p.id = d.person_id
    left join lateral private.reminder_contact(d.person_id, 'appointments') rc on true
   where d.due_on between today and today + 1
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Delivery savings: 1 day before the monthly deposit, when behind schedule.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select d.clinic_id, d.person_id, 'payment', d.plan_id, d.due_on, d.due_on - 1, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': the monthly delivery savings deposit of Rs. '
         || to_char(d.monthly_amount, 'FM999,999,990') || ' for ' || p.full_name || ' is due on '
         || to_char(d.due_on, 'FMDD Mon YYYY') || '.' || coalesce(' Clinic: ' || c.phone, '')
    from (select * from private.savings_due(p_clinic, today) union all select * from private.savings_due(p_clinic, today + 1)) d
    join public.clinics c on c.id = d.clinic_id and c.status = 'active'
    join public.subscriptions sub on sub.clinic_id = d.clinic_id and sub.plan in ('pro', 'premium') and sub.status <> 'cancelled'
    join public.persons p on p.id = d.person_id
    left join lateral private.reminder_contact(d.person_id, 'appointments') rc on true
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  return n;
end;
$$;

-- Pending payment reminders disappear once paid, cancelled or rescheduled.
create or replace function private.retire_stale_reminders(p_clinic uuid)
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
       union all
       select 1 from private.due_instalments(r.clinic_id) d
        where r.kind = 'payment' and d.invoice_id = r.source_id and d.due_on = r.event_on
       union all
       select 1 from private.savings_due(r.clinic_id, r.event_on) s
        where r.kind = 'payment' and s.plan_id = r.source_id
     );
  get diagnostics n = row_count;
  return n;
end;
$$;
