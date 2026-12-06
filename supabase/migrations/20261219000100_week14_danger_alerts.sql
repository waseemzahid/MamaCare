-- Week 14: danger-sign rules and red alerts (Design Document Section 5), before
-- any AI answers patients; message bundle for billing (admin panel).
--
-- - ai_alerts: one row per incoming message in which the deterministic rules
--   (lib/danger) found a danger sign. Created only by the webhook (secret key).
--   It stays open until a staff member marks it handled; it cannot be deleted
--   through the API and cannot be reopened or edited afterwards.
-- - staff.alert_whatsapp: the staff member's own WhatsApp number for red
--   alerts (set by the Clinic Admin).
-- - subscriptions.message_bundle / message_extra_price_pkr: messages included
--   per month and the price per extra message (super admin, billing view).

alter table public.staff
  add column alert_whatsapp text check (alert_whatsapp is null or alert_whatsapp ~ '^\+92[0-9]{10}$');
comment on column public.staff.alert_whatsapp is 'WhatsApp number that receives red danger alerts. Set by the Clinic Admin.';

alter table public.subscriptions
  add column message_bundle integer not null default 0 check (message_bundle between 0 and 10000000),
  add column message_extra_price_pkr numeric(8, 2) not null default 0 check (message_extra_price_pkr between 0 and 100000);

create type public.alert_severity as enum ('red', 'orange');
create type public.alert_status as enum ('open', 'handled');

create table public.ai_alerts (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete restrict,
  person_id    uuid,
  message_id   uuid not null,
  phone        text not null check (phone ~ '^\+[0-9]{8,15}$'),
  severity     public.alert_severity not null,
  signs        text[] not null check (cardinality(signs) between 1 and 20),
  source       text not null default 'rules' check (source in ('rules', 'ai')),
  status       public.alert_status not null default 'open',
  handled_by   uuid,
  handled_at   timestamptz,
  handled_note text check (handled_note is null or length(handled_note) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (message_id, clinic_id) references public.messages (id, clinic_id) on delete restrict
);
create index ai_alerts_clinic_status_idx on public.ai_alerts (clinic_id, status, created_at desc);
comment on table public.ai_alerts is
  'Danger-sign alerts from incoming WhatsApp messages. Open until a staff member marks them handled.';

-- Staff may only mark an open alert handled (with an optional note). Nothing
-- else changes, and a handled alert stays handled. Applies to everyone.
create function private.guard_alert_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.alert_status := new.status;
  v_note text := new.handled_note;
begin
  if old.status = 'handled' then
    raise exception 'This alert is already handled.' using errcode = '23514';
  end if;
  new := old;
  new.updated_at := now();
  if v_status = 'handled' then
    new.status := 'handled';
    new.handled_note := nullif(btrim(coalesce(v_note, '')), '');
    new.handled_by := auth.uid();
    new.handled_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.guard_alert_update() from public, anon, authenticated;
create trigger ai_alerts_guard before update on public.ai_alerts
  for each row execute function private.guard_alert_update();
create trigger ai_alerts_audit after insert or update on public.ai_alerts
  for each row execute function private.audit_clinic_row();

alter table public.ai_alerts enable row level security;
revoke all on public.ai_alerts from anon;
revoke insert, delete, truncate, references, trigger on public.ai_alerts from authenticated;

create policy ai_alerts_select_same_clinic on public.ai_alerts
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
create policy ai_alerts_update_same_clinic on public.ai_alerts
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
-- No INSERT/DELETE policies: alerts are created only by the webhook.
