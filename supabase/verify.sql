-- Read-only checks to run in SQL Editor after applying the migration.
select relname, relrowsecurity, relforcerowsecurity
from pg_class where oid in ('public.applications'::regclass, 'public.local_import_receipts'::regclass);
-- Both flags should be true for both tables.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname='public' and tablename in ('applications','local_import_receipts')
order by tablename,cmd;
-- Applications: SELECT, INSERT, UPDATE, DELETE restricted to auth.uid() = user_id.
-- Receipts: only SELECT and INSERT; no client UPDATE or DELETE privilege.
select routine_name, security_type from information_schema.routines
where routine_schema='public' and routine_name='import_local_applications';
-- Expected: INVOKER. SQL Editor runs privileged; it does NOT prove user isolation.
