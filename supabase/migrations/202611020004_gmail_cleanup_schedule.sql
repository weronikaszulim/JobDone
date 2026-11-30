begin;
-- Supabase-supported database extension; no Edge Function, HTTP call or secret needed.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('jobdone-gmail-expiry-cleanup','* * * * *',
 $$select public.gmail_cleanup_expired();$$);
commit;
