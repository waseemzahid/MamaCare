-- New built-in staff roles (decided 2026-12-06): Sonographer, Pharmacist,
-- Cashier, Assistant. Added in their own migration because a new enum value
-- must be committed before policies and functions can use it.
alter type public.staff_role add value if not exists 'sonographer';
alter type public.staff_role add value if not exists 'pharmacist';
alter type public.staff_role add value if not exists 'cashier';
alter type public.staff_role add value if not exists 'assistant';
