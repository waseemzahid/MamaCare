-- The female-patient check must not reveal anything about another clinic's
-- persons. Run it with the caller's own rights (RLS applies), so a person the
-- caller cannot see gives the same error as one that does not exist.
alter function private.check_pregnancy_person() security invoker;
grant execute on function private.check_pregnancy_person() to authenticated;
