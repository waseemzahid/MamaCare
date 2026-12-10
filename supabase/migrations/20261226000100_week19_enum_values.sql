-- Week 19 (part 1): new enum value used by the postnatal reminders in the next
-- migration. Kept in its own file because Postgres cannot use a newly added enum
-- value inside the transaction that added it.

alter type public.reminder_kind add value if not exists 'postnatal';
