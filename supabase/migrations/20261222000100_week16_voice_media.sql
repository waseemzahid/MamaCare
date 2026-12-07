-- Week 16: patient voice notes, doctor-recorded voice replies, report photos.
-- - message_media: the file a patient sent (private bucket wa-media), its
--   transcript (voice notes) or the values read from it (report photos).
--   Written only by the server; readable by the clinic's messaging roles.
-- - voice_clips: short answers in the DOCTOR'S OWN voice (private bucket
--   voice-clips). Only a doctor records them; editing a knowledge base answer
--   switches its recording off.
-- No platform-admin policy on either table or bucket.

-- ---------------------------------------------------------------------------
-- message_media
-- ---------------------------------------------------------------------------
create table public.message_media (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete restrict,
  message_id   uuid not null unique,
  kind         text not null check (kind in ('audio', 'image', 'document')),
  storage_path text not null unique,
  mime_type    text not null check (length(mime_type) <= 60),
  size_bytes   integer not null check (size_bytes between 1 and 10485760),
  transcript   text check (transcript is null or length(transcript) <= 4096),
  extracted    jsonb check (extracted is null or jsonb_typeof(extracted) = 'array'),
  created_at   timestamptz not null default now(),
  unique (id, clinic_id),
  check (split_part(storage_path, '/', 1) = clinic_id::text),
  foreign key (message_id, clinic_id) references public.messages (id, clinic_id) on delete cascade
);
create index message_media_clinic_idx on public.message_media (clinic_id, created_at desc);
comment on table public.message_media is
  'Files patients sent on WhatsApp. Server writes only. transcript/extracted are read by the AI and may contain mistakes.';

alter table public.message_media enable row level security;
revoke all on public.message_media from anon;
revoke insert, update, delete, truncate, references, trigger on public.message_media from authenticated;
create policy message_media_select_same_clinic on public.message_media
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_message()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wa-media', 'wa-media', false, 10485760,
  array['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy wa_media_bucket_select_own_clinic on storage.objects
  for select to authenticated
  using (
    bucket_id = 'wa-media'
    and (storage.foldername(name))[1] = (select private.current_clinic_id())::text
    and (select private.can_message())
  );
-- No insert/update/delete policies: only the server stores patient files.

-- ---------------------------------------------------------------------------
-- voice_clips
-- ---------------------------------------------------------------------------
create table public.voice_clips (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null default private.current_clinic_id() references public.clinics (id) on delete restrict,
  purpose      text not null check (purpose in ('kb', 'danger', 'handoff')),
  kb_entry_id  uuid,
  storage_path text not null unique,
  mime_type    text not null check (mime_type in ('audio/ogg', 'audio/mp4')),
  size_bytes   integer not null check (size_bytes between 1 and 2097152),
  active       boolean not null default true,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (id, clinic_id),
  check ((purpose = 'kb') = (kb_entry_id is not null)),
  check (split_part(storage_path, '/', 1) = clinic_id::text),
  foreign key (kb_entry_id, clinic_id) references public.kb_entries (id, clinic_id) on delete cascade
);
create unique index voice_clips_one_active on public.voice_clips (clinic_id, purpose, kb_entry_id) nulls not distinct where active;
comment on table public.voice_clips is
  'Answers recorded by a doctor. Sent after the text reply when the patient used a voice note. Never computer speech.';

create function private.guard_voice_clip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active boolean := new.active;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
      new.created_at := now();
      new.active := true;
      -- Same check as the policy, repeated because the update below runs as owner.
      if new.clinic_id is distinct from private.current_clinic_id() or private.current_staff_role() is distinct from 'doctor' then
        raise exception 'Only a doctor can record voice answers.' using errcode = '42501';
      end if;
    end if;
    -- A new recording replaces the old one.
    if new.active then
      update public.voice_clips c set active = false
       where c.clinic_id = new.clinic_id and c.purpose = new.purpose and c.kb_entry_id is not distinct from new.kb_entry_id and c.active;
    end if;
    return new;
  end if;
  -- A recording can only be switched off, never changed or switched back on.
  new := old;
  new.active := old.active and v_active;
  return new;
end;
$$;
revoke all on function private.guard_voice_clip() from public, anon, authenticated;
create trigger voice_clips_guard before insert or update on public.voice_clips
  for each row execute function private.guard_voice_clip();
create trigger voice_clips_audit after insert or update on public.voice_clips
  for each row execute function private.audit_clinic_row();

-- The text changed, so the old recording may say something else.
create function private.retire_kb_voice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.question is distinct from old.question or new.answer_ur is distinct from old.answer_ur or new.answer_en is distinct from old.answer_en then
    update public.voice_clips c set active = false
     where c.clinic_id = new.clinic_id and c.kb_entry_id = new.id and c.active;
  end if;
  return null;
end;
$$;
revoke all on function private.retire_kb_voice() from public, anon, authenticated;
create trigger kb_entries_retire_voice after update on public.kb_entries
  for each row execute function private.retire_kb_voice();

alter table public.voice_clips enable row level security;
revoke all on public.voice_clips from anon;
revoke delete, truncate, references, trigger on public.voice_clips from authenticated;
create policy voice_clips_select_same_clinic on public.voice_clips
  for select to authenticated
  using (clinic_id = (select private.current_clinic_id()) and ((select private.can_message()) or (select private.can_edit_kb())));
create policy voice_clips_insert_doctor on public.voice_clips
  for insert to authenticated
  with check (clinic_id = (select private.current_clinic_id()) and (select private.current_staff_role()) = 'doctor');
create policy voice_clips_update_same_clinic on public.voice_clips
  for update to authenticated
  using (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()))
  with check (clinic_id = (select private.current_clinic_id()) and (select private.can_edit_kb()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-clips', 'voice-clips', false, 2097152, array['audio/ogg', 'audio/mp4'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy voice_clips_bucket_select_own_clinic on storage.objects
  for select to authenticated
  using (
    bucket_id = 'voice-clips'
    and (storage.foldername(name))[1] = (select private.current_clinic_id())::text
    and ((select private.can_message()) or (select private.can_edit_kb()))
  );
create policy voice_clips_bucket_insert_doctor on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'voice-clips'
    and (storage.foldername(name))[1] = (select private.current_clinic_id())::text
    and (select private.current_staff_role()) = 'doctor'
  );

-- ---------------------------------------------------------------------------
-- messages: report explanations, and which recording a voice reply used
-- ---------------------------------------------------------------------------
alter table public.messages drop constraint messages_source_check;
alter table public.messages add constraint messages_source_check
  check (source in ('patient', 'staff', 'reminder', 'danger_reply', 'auto_reply', 'staff_alert', 'system', 'ai_reply', 'ai_handoff', 'ai_report'));
alter table public.messages add column voice_clip_id uuid;
alter table public.messages add constraint messages_voice_clip_fk
  foreign key (voice_clip_id, clinic_id) references public.voice_clips (id, clinic_id);

create or replace function private.clear_staff_kb_ids()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.kb_entry_ids := null;
    new.voice_clip_id := null;
  end if;
  return new;
end;
$$;
