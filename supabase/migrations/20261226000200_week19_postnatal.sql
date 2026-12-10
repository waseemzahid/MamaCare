-- Week 19: live delivery updates, postnatal follow-up, depression screening
-- (Design Document Module I and USP 7).
--
-- - delivery_updates: a short, fixed status ("admitted", "in labour", ...) that
--   clinical staff send to the family members the mother allowed to receive
--   delivery updates (consents, scope 'delivery_updates'). Only preset stages,
--   never free text, so no medical detail leaves the clinic by accident. The
--   WhatsApp messages themselves are written by the server (secret key) and point
--   back here through messages.delivery_update_id.
-- - postnatal_visits: the mother's check-ups after delivery (first day, day 3,
--   day 7-14, six weeks), with breastfeeding and, only with her consent, family
--   planning. Clinical staff only.
-- - mood_screenings: the Edinburgh Postnatal Depression Scale (EPDS, 10
--   questions, 0-3 each). The score and level are computed by the database.
--   A score of 10 or more, or any answer other than "never" to the self-harm
--   question, opens a review for the doctor. Mental-health records are the most
--   sensitive in the app: only the Clinic Admin (with the login code), doctors
--   and nurses can see them; only a doctor or the Clinic Admin closes a review.
--   The cut-offs must be confirmed by the clinic's medical advisor before pilot use.
-- - Postnatal reminders: day 3, day 7 and six weeks after delivery (1 day before),
--   skipped once that check-up is recorded.

-- ---------------------------------------------------------------------------
-- Helper: who may see and record mood screenings
-- ---------------------------------------------------------------------------
create function private.can_screen_mood()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() in ('clinic_admin', 'doctor', 'nurse')
    and (private.current_staff_role() <> 'clinic_admin' or private.is_aal2()),
    false)
$$;
revoke all on function private.can_screen_mood() from public, anon;
grant execute on function private.can_screen_mood() to authenticated;

-- ---------------------------------------------------------------------------
-- delivery_updates
-- ---------------------------------------------------------------------------
create type public.delivery_stage as enum ('admitted', 'in_labour', 'in_theatre', 'delivered', 'family_meet');

create table public.delivery_updates (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  pregnancy_id uuid not null,
  mother_id    uuid not null,
  stage        public.delivery_stage not null,
  sent_by      uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (id, clinic_id),
  foreign key (pregnancy_id, mother_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index delivery_updates_clinic_pregnancy_idx on public.delivery_updates (clinic_id, pregnancy_id, created_at desc);
comment on table public.delivery_updates is
  'Preset delivery status updates sent to family members the mother allowed (consent scope delivery_updates). No free text.';

-- Only while she is in labour (active pregnancy) or on the day after delivery;
-- at most 30 per pregnancy; who sent it and when are always the caller and now.
create function private.delivery_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  preg public.pregnancies;
begin
  select * into preg from public.pregnancies where id = new.pregnancy_id;
  if not found then
    raise exception 'pregnancy not found' using errcode = 'P0002';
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
revoke all on function private.delivery_update_guard() from public, anon, authenticated;
create trigger delivery_updates_guard before insert on public.delivery_updates
  for each row execute function private.delivery_update_guard();
create trigger delivery_updates_audit after insert or update or delete on public.delivery_updates
  for each row execute function private.audit_clinic_row();

alter table public.delivery_updates enable row level security;
revoke all on public.delivery_updates from anon;
revoke update, delete, truncate, references, trigger on public.delivery_updates from authenticated;

create policy delivery_updates_select_same_clinic on public.delivery_updates
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy delivery_updates_insert_same_clinic on public.delivery_updates
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
-- No UPDATE/DELETE policies: a sent update is history.

-- Messages sent for an update point back to it (written by the server only).
alter table public.messages
  add column delivery_update_id uuid,
  add constraint messages_delivery_update_fk foreign key (delivery_update_id, clinic_id)
    references public.delivery_updates (id, clinic_id) on delete restrict;
create index messages_delivery_update_idx on public.messages (delivery_update_id) where delivery_update_id is not null;

alter table public.messages drop constraint messages_source_check;
alter table public.messages add constraint messages_source_check
  check (source in ('patient', 'staff', 'reminder', 'danger_reply', 'auto_reply', 'staff_alert', 'system',
                    'ai_reply', 'ai_handoff', 'ai_report', 'delivery_update'));

-- A staff reply (signed-in user) can never claim to belong to a delivery update.
create function private.message_strip_delivery_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.delivery_update_id := null;
  end if;
  return new;
end;
$$;
revoke all on function private.message_strip_delivery_link() from public, anon, authenticated;
create trigger messages_strip_delivery_link before insert on public.messages
  for each row execute function private.message_strip_delivery_link();

-- ---------------------------------------------------------------------------
-- postnatal_visits
-- ---------------------------------------------------------------------------
create type public.postnatal_contact as enum ('day1', 'day3', 'week2', 'week6', 'other');

create table public.postnatal_visits (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  pregnancy_id       uuid not null,
  mother_id          uuid not null,
  visit_date         date not null default private.pk_today() check (visit_date between date '2000-01-01' and private.pk_today()),
  contact            public.postnatal_contact not null,
  bp_systolic        integer check (bp_systolic is null or bp_systolic between 50 and 260),
  bp_diastolic       integer check (bp_diastolic is null or bp_diastolic between 30 and 180),
  pulse              integer check (pulse is null or pulse between 30 and 220),
  temperature_c      numeric(3, 1) check (temperature_c is null or temperature_c between 33 and 43),
  hb                 numeric(4, 1) check (hb is null or hb between 2 and 20),
  bleeding           text check (bleeding is null or bleeding in ('normal', 'heavy', 'foul_smelling', 'stopped')),
  wound              text check (wound is null or wound in ('not_applicable', 'healing', 'red_or_discharge', 'opened')),
  breastfeeding      text check (breastfeeding is null or breastfeeding in ('exclusive', 'mixed', 'formula', 'not_feeding')),
  breast_problem     text check (breast_problem is null or breast_problem in ('none', 'sore_nipples', 'engorgement', 'mastitis')),
  feeding_advice     boolean not null default false,
  fp_consent         boolean not null default false,
  fp_method          text check (fp_method is null or fp_method in
                       ('undecided', 'condom', 'pills', 'injection', 'iud', 'implant', 'lam', 'tubal_ligation', 'other')),
  notes              text check (notes is null or length(notes) <= 2000),
  recorded_by        uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((bp_systolic is null) = (bp_diastolic is null)),
  -- Family planning is recorded only when the mother agreed to discuss it.
  check (fp_method is null or fp_consent),
  foreign key (pregnancy_id, mother_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index postnatal_visits_clinic_idx on public.postnatal_visits (clinic_id, visit_date desc);
create index postnatal_visits_pregnancy_idx on public.postnatal_visits (pregnancy_id, visit_date);
comment on table public.postnatal_visits is
  'Mother''s check-ups after delivery: vitals, bleeding, wound, breastfeeding, family planning (with consent). Clinical staff only.';

create function private.postnatal_visit_guard()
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
  else
    if auth.uid() is not null then
      new.recorded_by := auth.uid();
      new.created_at := now();
    end if;
  end if;
  select * into preg from public.pregnancies where id = new.pregnancy_id;
  if not found or preg.status <> 'delivered' then
    raise exception 'Postnatal visits belong to a delivered pregnancy.' using errcode = '23514';
  end if;
  if new.visit_date < preg.ended_on or new.visit_date > preg.ended_on + 365 then
    raise exception 'The visit date must be within a year after the delivery.' using errcode = '23514';
  end if;
  if not new.fp_consent then
    new.fp_method := null;
  end if;
  new.notes := nullif(btrim(coalesce(new.notes, '')), '');
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.postnatal_visit_guard() from public, anon, authenticated;
create trigger postnatal_visits_guard before insert or update on public.postnatal_visits
  for each row execute function private.postnatal_visit_guard();
create trigger postnatal_visits_clinic_immutable before update on public.postnatal_visits
  for each row execute function private.reject_clinic_change();
create trigger postnatal_visits_audit after insert or update or delete on public.postnatal_visits
  for each row execute function private.audit_clinic_row();

-- Recording a check-up removes its still-pending reminder (the audit log keeps a copy).
create function private.retire_postnatal_reminder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := case new.contact when 'day3' then 3 when 'week2' then 7 when 'week6' then 42 else null end;
begin
  if v_days is not null then
    delete from public.reminders r
     using public.pregnancies g
     where g.id = new.pregnancy_id
       and r.clinic_id = new.clinic_id
       and r.kind = 'postnatal' and r.status = 'pending'
       and r.source_id = new.pregnancy_id
       and r.event_on = g.ended_on + v_days;
  end if;
  return null;
end;
$$;
revoke all on function private.retire_postnatal_reminder() from public, anon, authenticated;
create trigger postnatal_visits_retire_reminder after insert on public.postnatal_visits
  for each row execute function private.retire_postnatal_reminder();

alter table public.postnatal_visits enable row level security;
revoke all on public.postnatal_visits from anon;
revoke delete, truncate, references, trigger on public.postnatal_visits from authenticated;

create policy postnatal_visits_select_same_clinic on public.postnatal_visits
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy postnatal_visits_insert_same_clinic on public.postnatal_visits
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
create policy postnatal_visits_update_same_clinic on public.postnatal_visits
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_read_clinical()));
-- No DELETE policy.

-- ---------------------------------------------------------------------------
-- mood_screenings (EPDS)
-- ---------------------------------------------------------------------------
create type public.mood_review as enum ('not_needed', 'open', 'reviewed');

create table public.mood_screenings (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  person_id     uuid not null,
  pregnancy_id  uuid,
  screened_on   date not null default private.pk_today() check (screened_on between date '2000-01-01' and private.pk_today()),
  tool          text not null default 'epds' check (tool = 'epds'),
  answers       smallint[] not null check (
                  cardinality(answers) = 10 and array_ndims(answers) = 1 and array_lower(answers, 1) = 1
                  and array_position(answers, null) is null and 0 <= all (answers) and 3 >= all (answers)),
  score         smallint generated always as (
                  answers[1] + answers[2] + answers[3] + answers[4] + answers[5]
                  + answers[6] + answers[7] + answers[8] + answers[9] + answers[10]) stored,
  self_harm     boolean generated always as (answers[10] > 0) stored,
  level         text generated always as (
                  case
                    when answers[10] > 0 then 'urgent'
                    when answers[1] + answers[2] + answers[3] + answers[4] + answers[5]
                       + answers[6] + answers[7] + answers[8] + answers[9] + answers[10] >= 13 then 'high'
                    when answers[1] + answers[2] + answers[3] + answers[4] + answers[5]
                       + answers[6] + answers[7] + answers[8] + answers[9] + answers[10] >= 10 then 'possible'
                    else 'low'
                  end) stored,
  notes         text check (notes is null or length(notes) <= 1000),
  review_status public.mood_review not null default 'not_needed',
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  review_note   text check (review_note is null or length(review_note) <= 1000),
  screened_by   uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  foreign key (person_id, clinic_id) references public.persons (id, clinic_id) on delete restrict,
  foreign key (pregnancy_id, person_id, clinic_id) references public.pregnancies (id, person_id, clinic_id) on delete restrict
);
create index mood_screenings_clinic_idx on public.mood_screenings (clinic_id, review_status, created_at desc);
create index mood_screenings_person_idx on public.mood_screenings (person_id, screened_on desc);
comment on table public.mood_screenings is
  'EPDS depression screening. Score and level computed by the database. Clinic Admin (aal2), doctor and nurse only.';

-- Insert: the answers decide whether a doctor must review; review fields start empty.
-- Update: only an open review can be closed, once, by a doctor or the Clinic Admin;
-- the answers and everything else stay as recorded.
create function private.mood_screening_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.mood_review := new.review_status;
  v_note   text := new.review_note;
  v_total  integer;
begin
  if tg_op = 'INSERT' then
    v_total := new.answers[1] + new.answers[2] + new.answers[3] + new.answers[4] + new.answers[5]
             + new.answers[6] + new.answers[7] + new.answers[8] + new.answers[9] + new.answers[10];
    new.review_status := case when new.answers[10] > 0 or v_total >= 10 then 'open' else 'not_needed' end;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
    new.notes := nullif(btrim(coalesce(new.notes, '')), '');
    if auth.uid() is not null then
      new.screened_by := auth.uid();
      new.created_at := now();
    end if;
    return new;
  end if;

  if old.review_status <> 'open' then
    raise exception 'This screening has no open review.' using errcode = '23514';
  end if;
  if auth.uid() is not null and private.current_staff_role() not in ('doctor', 'clinic_admin') then
    raise exception 'Only a doctor can close the review.' using errcode = '42501';
  end if;
  new := old;
  if v_status = 'reviewed' then
    new.review_status := 'reviewed';
    new.review_note := nullif(btrim(coalesce(v_note, '')), '');
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.mood_screening_guard() from public, anon, authenticated;
create trigger mood_screenings_guard before insert or update on public.mood_screenings
  for each row execute function private.mood_screening_guard();
create trigger mood_screenings_clinic_immutable before update on public.mood_screenings
  for each row execute function private.reject_clinic_change();
create trigger mood_screenings_audit after insert or update or delete on public.mood_screenings
  for each row execute function private.audit_clinic_row();

alter table public.mood_screenings enable row level security;
revoke all on public.mood_screenings from anon;
revoke delete, truncate, references, trigger on public.mood_screenings from authenticated;

create policy mood_screenings_select_same_clinic on public.mood_screenings
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_screen_mood()));
create policy mood_screenings_insert_same_clinic on public.mood_screenings
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_screen_mood()));
create policy mood_screenings_update_same_clinic on public.mood_screenings
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_screen_mood()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_screen_mood()));
-- No DELETE policy.

-- ---------------------------------------------------------------------------
-- Reminders: the Week 9 generator plus postnatal check-ups.
-- ---------------------------------------------------------------------------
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

  -- Postnatal check-ups (Week 19): day 3, day 7 and six weeks after delivery,
  -- 1 day before, unless that check-up is already recorded.
  insert into public.reminders (clinic_id, person_id, kind, source_id, event_on, remind_on, recipient_name, recipient_phone, message)
  select g.clinic_id, g.person_id, 'postnatal', g.id, g.ended_on + x.days, g.ended_on + x.days - 1, rc.name, rc.phone,
         'Assalam-o-Alaikum. Reminder from ' || c.name || ': ' || p.full_name || '''s ' || x.label || ' is due on '
         || to_char(g.ended_on + x.days, 'FMDD Mon YYYY') || '. Please bring the baby as well.'
         || coalesce(' Clinic: ' || c.phone, '')
    from public.pregnancies g
    cross join (values ('day3'::public.postnatal_contact, 3, 'postnatal check-up'),
                       ('week2'::public.postnatal_contact, 7, 'one-week postnatal check-up'),
                       ('week6'::public.postnatal_contact, 42, 'six-week postnatal check-up')) as x (contact, days, label)
    join public.clinics c on c.id = g.clinic_id and c.status = 'active'
    join public.persons p on p.id = g.person_id
    left join lateral private.reminder_contact(g.person_id, 'appointments') rc on true
   where (p_clinic is null or g.clinic_id = p_clinic)
     and g.status = 'delivered' and g.ended_on is not null
     and g.ended_on + x.days between today and today + 1
     and not exists (select 1 from public.postnatal_visits v where v.pregnancy_id = g.id and v.contact = x.contact)
  on conflict (kind, source_id, remind_on) do nothing;
  get diagnostics k = row_count; n := n + k;

  return n;
end;
$$;
