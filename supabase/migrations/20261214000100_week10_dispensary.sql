-- Week 10: dispensary POS (Module K). Medicines, stock batches with expiry,
-- sales and receipts, low-stock and near-expiry alerts.
-- Pro/Premium feature. Dispenser + Clinic Admin (aal2). No platform-admin policy.
-- The dispenser has no patient access, so a sale records a customer name/phone.
-- Sales are created and voided only through record_sale() / void_sale(), which
-- take prices from the product list and stock from the earliest-expiring batch.

create function private.can_dispense()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (private.current_staff_role() = 'dispenser' or private.is_clinic_admin()) and private.clinic_has_pro(),
    false)
$$;
revoke all on function private.can_dispense() from public, anon;
grant execute on function private.can_dispense() to authenticated, service_role;

create type public.product_form as enum ('tablet', 'capsule', 'syrup', 'injection', 'drops', 'cream', 'sachet', 'inhaler', 'other');

create table public.products (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  name          text not null check (length(btrim(name)) between 2 and 120),
  generic_name  text check (generic_name is null or length(generic_name) <= 120),
  form          public.product_form not null default 'tablet',
  strength      text check (strength is null or length(strength) <= 60),
  unit          text not null default 'tablet' check (length(btrim(unit)) between 1 and 30),
  sale_price    numeric(10, 2) not null check (sale_price between 0 and 1000000),
  reorder_level integer not null default 10 check (reorder_level between 0 and 100000),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, clinic_id)
);
create unique index products_clinic_name_key on public.products (clinic_id, lower(name), coalesce(lower(strength), ''));

create table public.stock_batches (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  product_id      uuid not null,
  batch_no        text not null check (length(btrim(batch_no)) between 1 and 60),
  expiry_on       date not null check (expiry_on >= date '2000-01-01'),
  qty_received    integer not null check (qty_received between 1 and 1000000),
  qty_left        integer not null check (qty_left >= 0 and qty_left <= qty_received),
  cost_price      numeric(10, 2) check (cost_price is null or cost_price between 0 and 1000000),
  supplier        text check (supplier is null or length(supplier) <= 120),
  received_on     date not null default private.pk_today()
                  check (received_on between date '2000-01-01' and private.pk_today()),
  adjust_reason   text check (adjust_reason is null or length(adjust_reason) <= 300),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, clinic_id),
  unique (id, product_id, clinic_id),
  foreign key (product_id, clinic_id) references public.products (id, clinic_id) on delete restrict
);
create index stock_batches_product_idx on public.stock_batches (product_id, expiry_on);
create index stock_batches_clinic_expiry_idx on public.stock_batches (clinic_id, expiry_on) where qty_left > 0;

create type public.sale_status as enum ('completed', 'voided');

create table public.sales (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics (id) on delete restrict,
  sale_no        integer not null,
  sold_at        timestamptz not null default now(),
  customer_name  text check (customer_name is null or length(customer_name) <= 120),
  customer_phone text check (customer_phone is null or customer_phone ~ '^\+92[0-9]{10}$'),
  subtotal       numeric(12, 2) not null check (subtotal >= 0),
  discount       numeric(12, 2) not null default 0 check (discount >= 0),
  total          numeric(12, 2) not null,
  method         public.payment_method not null default 'cash' check (method <> 'savings'),
  status         public.sale_status not null default 'completed',
  voided_reason  text check (voided_reason is null or length(voided_reason) <= 500),
  voided_at      timestamptz,
  voided_by      uuid,
  sold_by        uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, clinic_id),
  unique (clinic_id, sale_no),
  check (discount <= subtotal and total = subtotal - discount)
);
create index sales_clinic_day_idx on public.sales (clinic_id, sold_at desc);

create table public.sale_items (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete restrict,
  sale_id    uuid not null,
  product_id uuid not null,
  batch_id   uuid not null,
  qty        integer not null check (qty between 1 and 100000),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  line_total numeric(12, 2) generated always as (qty * unit_price) stored,
  created_at timestamptz not null default now(),
  foreign key (sale_id, clinic_id) references public.sales (id, clinic_id) on delete restrict,
  foreign key (product_id, clinic_id) references public.products (id, clinic_id) on delete restrict,
  foreign key (batch_id, product_id, clinic_id) references public.stock_batches (id, product_id, clinic_id) on delete restrict
);
create index sale_items_sale_idx on public.sale_items (sale_id);

-- ---------------------------------------------------------------------------
-- Stock batch rules: the product never changes; stock counts can be corrected
-- (damaged, expired, recount) only with a reason. Audit records who and when.
-- ---------------------------------------------------------------------------
create function private.batch_flow()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.qty_left := new.qty_received;
    new.adjust_reason := null;
    return new;
  end if;
  new.product_id := old.product_id;
  new.created_by := old.created_by;
  new.received_on := old.received_on;
  if new.qty_received <> old.qty_received then
    raise exception 'the received quantity cannot change; correct the stock left instead' using errcode = '23514';
  end if;
  -- Direct edits by staff (sales go through record_sale, which runs as the owner).
  if current_user = 'authenticated' and new.qty_left <> old.qty_left
     and (new.adjust_reason is null or length(btrim(new.adjust_reason)) < 3 or new.adjust_reason is not distinct from old.adjust_reason) then
    raise exception 'a reason is needed to correct stock' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.batch_flow() from public, anon, authenticated;

create trigger stock_batches_flow before insert or update on public.stock_batches
  for each row execute function private.batch_flow();

do $$
declare t text;
begin
  foreach t in array array['products', 'stock_batches', 'sales'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.reject_clinic_change()', t || '_clinic_immutable', t);
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', t || '_set_updated_at', t);
  end loop;
  foreach t in array array['products', 'stock_batches', 'sales', 'sale_items'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_clinic_row()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;

-- RLS. Products and batches: dispensary staff manage them. Sales: read-only
-- through the API (written by the functions below). Nothing is ever deleted.
create policy products_select_same_clinic on public.products
  for select to authenticated using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));
create policy products_insert_same_clinic on public.products
  for insert to authenticated with check (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));
create policy products_update_same_clinic on public.products
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));

create policy stock_batches_select_same_clinic on public.stock_batches
  for select to authenticated using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));
create policy stock_batches_insert_same_clinic on public.stock_batches
  for insert to authenticated with check (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));
create policy stock_batches_update_same_clinic on public.stock_batches
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));

create policy sales_select_same_clinic on public.sales
  for select to authenticated using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));
create policy sale_items_select_same_clinic on public.sale_items
  for select to authenticated using (clinic_id = (select private.current_clinic_id()) and (select private.can_dispense()));

-- ---------------------------------------------------------------------------
-- record_sale: p_items = [{product_id, qty}]. Allocates stock first-expiry-first
-- from unexpired batches, prices from the product list, one transaction.
-- ---------------------------------------------------------------------------
create function public.record_sale(
  p_items          jsonb,
  p_discount       numeric default 0,
  p_method         public.payment_method default 'cash',
  p_customer_name  text default null,
  p_customer_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.current_clinic_id();
  v_today date := private.pk_today();
  v_sale uuid := gen_random_uuid();
  v_no integer;
  v_sub numeric(12, 2) := 0;
  it record;
  b record;
  v_need integer;
  v_take integer;
begin
  if v_clinic is null or not private.can_dispense() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'a sale needs 1 to 50 lines' using errcode = '23514';
  end if;
  if p_method = 'savings' then
    raise exception 'invalid payment method' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtext('sale_no:' || v_clinic));
  select coalesce(max(s.sale_no), 0) + 1 into v_no from public.sales s where s.clinic_id = v_clinic;
  insert into public.sales (id, clinic_id, sale_no, customer_name, customer_phone, subtotal, discount, total, method, sold_by)
  values (v_sale, v_clinic, v_no, nullif(btrim(p_customer_name), ''), p_customer_phone, 0, 0, 0, p_method, auth.uid());

  for it in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e
     group by 1
  loop
    if it.qty is null or it.qty < 1 or it.qty > 100000 then
      raise exception 'invalid quantity' using errcode = '23514';
    end if;
    -- Product must belong to the caller's clinic and be on sale.
    perform 1 from public.products p where p.id = it.product_id and p.clinic_id = v_clinic and p.active;
    if not found then
      raise exception 'product not found' using errcode = '23503';
    end if;
    v_need := it.qty;
    for b in
      select sb.id, sb.qty_left, p.sale_price, p.name
        from public.stock_batches sb
        join public.products p on p.id = sb.product_id
       where sb.product_id = it.product_id and sb.clinic_id = v_clinic
         and sb.qty_left > 0 and sb.expiry_on > v_today
       order by sb.expiry_on, sb.received_on, sb.created_at
         for update of sb
    loop
      exit when v_need = 0;
      v_take := least(v_need, b.qty_left);
      update public.stock_batches set qty_left = qty_left - v_take where id = b.id;
      insert into public.sale_items (clinic_id, sale_id, product_id, batch_id, qty, unit_price)
      values (v_clinic, v_sale, it.product_id, b.id, v_take, b.sale_price);
      v_sub := v_sub + v_take * b.sale_price;
      v_need := v_need - v_take;
    end loop;
    if v_need > 0 then
      raise exception 'not enough stock: %', (select p.name from public.products p where p.id = it.product_id)
        using errcode = '23514';
    end if;
  end loop;

  if p_discount is null or p_discount < 0 or p_discount > v_sub then
    raise exception 'discount cannot be more than the total' using errcode = '23514';
  end if;
  update public.sales set subtotal = v_sub, discount = p_discount, total = v_sub - p_discount where id = v_sale;
  return v_sale;
end;
$$;
revoke all on function public.record_sale(jsonb, numeric, public.payment_method, text, text) from public, anon;
grant execute on function public.record_sale(jsonb, numeric, public.payment_method, text, text) to authenticated;

-- void_sale: Clinic Admin only, with a reason; the stock goes back to its batches.
create function public.void_sale(p_sale uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.current_clinic_id();
  v_status public.sale_status;
begin
  if v_clinic is null or not (private.is_clinic_admin() and private.clinic_has_pro()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'a reason is needed to void a sale' using errcode = '23514';
  end if;
  select s.status into v_status from public.sales s where s.id = p_sale and s.clinic_id = v_clinic for update;
  if not found then
    raise exception 'sale not found' using errcode = '23503';
  end if;
  if v_status = 'voided' then
    raise exception 'sale is already void' using errcode = '23514';
  end if;
  update public.stock_batches sb
     set qty_left = sb.qty_left + x.qty
    from (select si.batch_id, sum(si.qty)::integer as qty from public.sale_items si
           where si.sale_id = p_sale and si.clinic_id = v_clinic group by si.batch_id) x
   where sb.id = x.batch_id and sb.clinic_id = v_clinic;
  update public.sales
     set status = 'voided', voided_reason = left(btrim(p_reason), 500), voided_at = now(), voided_by = auth.uid()
   where id = p_sale and clinic_id = v_clinic;
end;
$$;
revoke all on function public.void_sale(uuid, text) from public, anon;
grant execute on function public.void_sale(uuid, text) to authenticated;
