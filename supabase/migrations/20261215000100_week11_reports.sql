-- Week 11: reports dashboard (Module L).
--
-- No new tables. Income is summed in the database so totals are exact (row
-- limits in the API would silently truncate a client-side sum).
--
-- SECURITY INVOKER on purpose: the caller's RLS applies to payments and sales,
-- so a user only ever sums rows they could already read (billing roles see
-- payments, dispensary roles see sales, both only on a Pro plan). The explicit
-- clinic filter is a second fence. No platform-admin access.

create function public.report_income(p_from date, p_to date)
returns table (day date, billing bigint, billing_count integer, dispensary numeric, dispensary_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select greatest(p_from, p_to - 400) as d_from, p_to as d_to
  ),
  pay as (
    -- Savings moved onto an invoice is not new money (the deposit was counted when made).
    select p.paid_on as day, sum(p.amount)::bigint as amount, count(*)::integer as n
      from public.payments p, bounds b
     where p.clinic_id = (select private.current_clinic_id())
       and not p.voided
       and p.method <> 'savings'
       and p.paid_on between b.d_from and b.d_to
     group by p.paid_on
  ),
  sold as (
    select (s.sold_at at time zone 'Asia/Karachi')::date as day, sum(s.total) as amount, count(*)::integer as n
      from public.sales s, bounds b
     where s.clinic_id = (select private.current_clinic_id())
       and s.status = 'completed'
       and s.sold_at >= (b.d_from::timestamp at time zone 'Asia/Karachi')
       and s.sold_at <  ((b.d_to + 1)::timestamp at time zone 'Asia/Karachi')
     group by 1
  )
  select coalesce(pay.day, sold.day) as day,
         coalesce(pay.amount, 0) as billing,
         coalesce(pay.n, 0) as billing_count,
         coalesce(sold.amount, 0) as dispensary,
         coalesce(sold.n, 0) as dispensary_count
    from pay full join sold on sold.day = pay.day
   order by 1
$$;

revoke all on function public.report_income(date, date) from public, anon;
grant execute on function public.report_income(date, date) to authenticated;

comment on function public.report_income(date, date) is
  'Daily income (billing payments excluding savings transfers; completed dispensary sales), Pakistan dates, at most 400 days. Invoker: RLS applies.';
