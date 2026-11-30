-- READ ONLY. Run in JobDone Test after the three migrations.
-- No credentials, emails, token values or application records are selected.
begin read only;
do $$
declare t text; role_name text; op text;
begin
 foreach t in array array['applications','local_import_receipts','gmail_connections','gmail_pending_connections','gmail_oauth_states','gmail_proposals','gmail_audit'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then raise exception 'Missing table or RLS: %',t;end if;
 end loop;
 foreach t in array array['gmail_connections','gmail_pending_connections','gmail_oauth_states'] loop
  foreach role_name in array array['anon','authenticated'] loop
   foreach op in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(role_name,'public.'||t,op) then raise exception 'Unexpected private-table privilege';end if;
   end loop;
  end loop;
 end loop;
 foreach t in array array['gmail_proposals','gmail_audit'] loop
  if not has_table_privilege('authenticated','public.'||t,'SELECT') then raise exception 'Missing authenticated SELECT';end if;
  foreach op in array array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
   if has_table_privilege('authenticated','public.'||t,op) then raise exception 'Unexpected authenticated write privilege';end if;
  end loop;
  if has_table_privilege('anon','public.'||t,'SELECT') then raise exception 'Anonymous access allowed';end if;
 end loop;
 if not has_function_privilege('authenticated','public.review_gmail_proposal(uuid,boolean)','EXECUTE') then raise exception 'Missing review permission';end if;
 if has_function_privilege('anon','public.review_gmail_proposal(uuid,boolean)','EXECUTE') then raise exception 'Anonymous review allowed';end if;
 if has_function_privilege('authenticated','public.gmail_proposal_audit()','EXECUTE') or has_function_privilege('anon','public.gmail_proposal_audit()','EXECUTE') then raise exception 'Trigger function directly executable';end if;
 foreach op in array array['SELECT','INSERT','UPDATE','DELETE'] loop
  if not has_table_privilege('service_role','public.applications',op) then raise exception 'Missing backend fixture permission: %',op;end if;
 end loop;
 raise notice 'PASS: tables, RLS and expected permissions verified';
end $$;
rollback;
