-- Authenticator app (TOTP) is back as the main second step; the emailed code
-- stays as a fallback. A session that passed either is a verified_sessions row,
-- so private.is_aal2() and every aal2 policy are unchanged.

alter table public.verified_sessions drop constraint verified_sessions_method_check;
alter table public.verified_sessions add constraint verified_sessions_method_check
  check (method in ('email_code', 'authenticator', 'trusted_device', 'recovery'));

alter table public.auth_events drop constraint auth_events_event_check;
alter table public.auth_events add constraint auth_events_event_check check (event in (
  'password_ok', 'password_failed', 'code_sent', 'code_ok', 'code_failed', 'code_locked',
  'code_throttled', 'device_trusted', 'device_used', 'reset_requested', 'reset_done', 'recovery_code_issued', 'signed_out',
  'authenticator_ok'
));
