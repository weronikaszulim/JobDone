begin;
-- Explicit permissions for projects with automatic API grants disabled.
-- No changes to rows, table definitions, or RLS policies.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.applications to service_role;
-- Trigger functions are invoked by triggers, never directly by browser clients.
revoke all on function public.set_application_updated_at() from public, anon, authenticated;
revoke all on function public.gmail_proposal_audit() from public, anon, authenticated;
revoke all on function public.review_gmail_proposal(uuid, boolean) from public, anon;
grant execute on function public.review_gmail_proposal(uuid, boolean) to authenticated;
commit;
