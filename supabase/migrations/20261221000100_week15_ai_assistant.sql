-- Week 15: AI assistant v1 (Design Document Section 5).
-- - kb_entries: each clinic's own knowledge base. The AI may answer ONLY from
--   entries a doctor approved. Editing an approved entry sends it back to draft.
-- - clinic_ai_settings: the Clinic Admin turns the assistant on or off.
-- - conversation_controls: staff take over a conversation (AI paused for that number).
-- - messages: new sources ai_reply / ai_handoff and the entries an answer used.
-- No platform-admin policy on any of these tables.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Who may edit the knowledge base: Clinic Admin (aal2) and doctors.
-- Only a doctor may approve (Section 5: every answer approved by a gynecologist).
-- ---------------------------------------------------------------------------
create function private.can_edit_kb()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    private.current_staff_role() = 'doctor'
    or (private.current_staff_role() = 'clinic_admin' and private.is_aal2()),
    false)
$$;

create type public.kb_status as enum ('draft', 'approved', 'retired');

create table public.kb_entries (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  topic       text not null default 'general'
    check (topic in ('diet', 'symptoms', 'dos_donts', 'appointments', 'baby_care', 'vaccines', 'general')),
  question    text not null check (length(btrim(question)) between 3 and 500),
  answer_ur   text check (answer_ur is null or length(answer_ur) <= 2000),
  answer_en   text check (answer_en is null or length(answer_en) <= 2000),
  status      public.kb_status not null default 'draft',
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by  uuid references auth.users (id) on delete set null,
  embedding   extensions.vector(768),
  search      tsvector generated always as (
    to_tsvector('simple', coalesce(question, '') || ' ' || coalesce(answer_en, '') || ' ' || coalesce(answer_ur, ''))
  ) stored,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, clinic_id),
  check (nullif(btrim(coalesce(answer_ur, '')), '') is not null or nullif(btrim(coalesce(answer_en, '')), '') is not null)
);
create index kb_entries_clinic_status on public.kb_entries (clinic_id, status);
create index kb_entries_search on public.kb_entries using gin (search);
comment on table public.kb_entries is
  'Per-clinic knowledge base. The AI answers only from status = approved (approved by a doctor).';

-- Staff writes: approval only by a doctor, stamped by the database; content
-- changes reset approval; staff never set embeddings (computed by the server).
create function private.guard_kb_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_staff_role();
  v_changed boolean;
begin
  if auth.uid() is null then
    return new; -- secret-key server code and seed (embeddings, sample data)
  end if;
  if tg_op = 'UPDATE' and (new.clinic_id is distinct from old.clinic_id or new.created_by is distinct from old.created_by) then
    raise exception 'The clinic and author of an entry cannot change.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.embedding := null;
    v_changed := true;
  else
    v_changed := new.question is distinct from old.question or new.answer_ur is distinct from old.answer_ur
      or new.answer_en is distinct from old.answer_en or new.topic is distinct from old.topic;
    new.embedding := case when v_changed then null else old.embedding end;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();

  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved' or v_changed) then
    if v_role is distinct from 'doctor' then
      if tg_op = 'UPDATE' and old.status = 'approved' and v_changed then
        new.status := 'draft'; -- edited by a non-doctor: needs approval again
      else
        raise exception 'Only a doctor can approve knowledge base answers.' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.status = 'approved' then
    if tg_op = 'INSERT' or old.status <> 'approved' or v_changed then
      new.approved_by := auth.uid();
      new.approved_at := now();
    else
      new.approved_by := old.approved_by;
      new.approved_at := old.approved_at;
    end if;
  else
    new.approved_by := null;
    new.approved_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_kb_entry() from public, anon, authenticated;
create trigger kb_entries_guard before insert or update on public.kb_entries
  for each row execute function private.guard_kb_entry();
create trigger kb_entries_audit after insert or update on public.kb_entries
  for each row execute function private.audit_clinic_row();

alter table public.kb_entries enable row level security;
revoke all on public.kb_entries from anon;
revoke delete, truncate, references, trigger on public.kb_entries from authenticated;

create policy kb_entries_select_same_clinic on public.kb_entries
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and ((select private.can_message()) or (select private.can_edit_kb())));
create policy kb_entries_insert_same_clinic on public.kb_entries
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()));
create policy kb_entries_update_same_clinic on public.kb_entries
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()));
-- No DELETE policy: entries are retired, so past answers stay traceable.

-- Search for the assistant: approved entries of ONE clinic, by meaning
-- (embedding) and by words. Secret-key server code only.
create function public.kb_search(p_clinic uuid, p_query text, p_embedding extensions.vector(768) default null, p_limit int default 4)
returns table (id uuid, topic text, question text, answer_ur text, answer_en text, similarity real, rank real)
language sql
stable
set search_path = ''
as $$
  with words as (
    select string_agg(distinct w, ' | ') as q
    from regexp_split_to_table(lower(regexp_replace(coalesce(p_query, ''), '[[:punct:]]+', ' ', 'g')), '\s+') as w
    where length(w) >= 3
  ),
  scored as (
    select e.id, e.topic, e.question, e.answer_ur, e.answer_en,
      case when p_embedding is not null and e.embedding is not null
        then (1 - (e.embedding operator(extensions.<=>) p_embedding))::real else 0::real end as similarity,
      case when (select q from words) is not null
        then ts_rank(e.search, to_tsquery('simple', (select q from words)))::real else 0::real end as rank
    from public.kb_entries e
    where e.clinic_id = p_clinic and e.status = 'approved'
  )
  select * from scored
  where similarity >= 0.55 or rank > 0
  order by similarity desc, rank desc
  limit least(greatest(coalesce(p_limit, 4), 1), 8);
$$;
revoke all on function public.kb_search(uuid, text, extensions.vector, int) from public, anon, authenticated;
grant execute on function public.kb_search(uuid, text, extensions.vector, int) to service_role;

-- ---------------------------------------------------------------------------
-- clinic_ai_settings: the assistant is OFF until the Clinic Admin turns it on.
-- ---------------------------------------------------------------------------
create table public.clinic_ai_settings (
  clinic_id  uuid primary key references public.clinics (id) on delete cascade,
  enabled    boolean not null default false,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function private.stamp_ai_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.clinic_id is distinct from old.clinic_id then
    raise exception 'The clinic cannot change.' using errcode = '42501';
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_ai_settings() from public, anon, authenticated;
create trigger clinic_ai_settings_stamp before insert or update on public.clinic_ai_settings
  for each row execute function private.stamp_ai_settings();
create trigger clinic_ai_settings_audit after insert or update on public.clinic_ai_settings
  for each row execute function private.audit_clinic_row();

alter table public.clinic_ai_settings enable row level security;
revoke all on public.clinic_ai_settings from anon;
revoke delete, truncate, references, trigger on public.clinic_ai_settings from authenticated;

create policy clinic_ai_settings_select_same_clinic on public.clinic_ai_settings
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and ((select private.can_message()) or (select private.can_edit_kb())));
create policy clinic_ai_settings_insert_admin on public.clinic_ai_settings
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.current_staff_role()) = 'clinic_admin' and (select private.is_aal2()));
create policy clinic_ai_settings_update_admin on public.clinic_ai_settings
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.current_staff_role()) = 'clinic_admin' and (select private.is_aal2()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.current_staff_role()) = 'clinic_admin' and (select private.is_aal2()));

-- ---------------------------------------------------------------------------
-- conversation_controls: "take over" pauses the AI for one number in one clinic.
-- ---------------------------------------------------------------------------
create table public.conversation_controls (
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  phone      text not null check (phone ~ '^\+[0-9]{8,15}$'),
  ai_paused  boolean not null default false,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (clinic_id, phone)
);

create function private.stamp_conversation_control()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.clinic_id is distinct from old.clinic_id or new.phone is distinct from old.phone) then
    raise exception 'The clinic and number cannot change.' using errcode = '42501';
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_conversation_control() from public, anon, authenticated;
create trigger conversation_controls_stamp before insert or update on public.conversation_controls
  for each row execute function private.stamp_conversation_control();

alter table public.conversation_controls enable row level security;
revoke all on public.conversation_controls from anon;
revoke delete, truncate, references, trigger on public.conversation_controls from authenticated;

create policy conversation_controls_select_same_clinic on public.conversation_controls
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
create policy conversation_controls_insert_same_clinic on public.conversation_controls
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));
create policy conversation_controls_update_same_clinic on public.conversation_controls
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));

-- ---------------------------------------------------------------------------
-- messages: AI sources and the entries an answer was built from.
-- ---------------------------------------------------------------------------
alter table public.messages drop constraint messages_source_check;
alter table public.messages add constraint messages_source_check
  check (source in ('patient', 'staff', 'reminder', 'danger_reply', 'auto_reply', 'staff_alert', 'system', 'ai_reply', 'ai_handoff'));
alter table public.messages add column kb_entry_ids uuid[] check (kb_entry_ids is null or cardinality(kb_entry_ids) <= 8);
comment on column public.messages.kb_entry_ids is 'For ai_reply: the approved knowledge base entries the answer was built from.';

-- Staff replies never claim to come from the knowledge base.
create function private.clear_staff_kb_ids()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.kb_entry_ids := null;
  end if;
  return new;
end;
$$;
revoke all on function private.clear_staff_kb_ids() from public, anon, authenticated;
create trigger messages_staff_no_kb_ids before insert on public.messages
  for each row execute function private.clear_staff_kb_ids();
