-- Server-only helpers for email-code sign-in (secret key / service_role only).

-- Password reset: find an account by email without listing all users.
create function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u
   where lower(u.email) = lower(btrim(p_email)) and u.deleted_at is null
   limit 1
$$;
revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

-- Super admin recovery (CLI): the account's sessions started in the last 15 minutes.
create function public.recent_sessions_for(p_user uuid)
returns table (session_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.created_at from auth.sessions s
   where s.user_id = p_user and s.created_at > now() - interval '15 minutes'
   order by s.created_at desc
$$;
revoke all on function public.recent_sessions_for(uuid) from public, anon, authenticated;
grant execute on function public.recent_sessions_for(uuid) to service_role;
