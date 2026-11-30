-- PREPARED ONLY. Run in JobDone Test after migrations 003 and 004, with approval.
-- Use an existing dedicated confirmed test user's UUID, NOT an original-project user.
-- Everything is rolled back. No Google requests or secrets are used.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
select set_config('jobdone.lifecycle_test_user','REPLACE_WITH_JOBDONE_TEST_USER_UUID',true);
do $$
declare u uuid:=current_setting('jobdone.lifecycle_test_user')::uuid;
 state text:=gen_random_uuid()::text; proof text:=gen_random_uuid()::text;
 consumed jsonb; disconnect jsonb; current_epoch uuid; connection_before jsonb; audit_before bigint; r text;
begin
 if not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'Confirmed test user required';end if;
 if exists(select 1 from public.applications where user_id=u) or exists(select 1 from public.gmail_lifecycle where user_id=u)
 or exists(select 1 from public.gmail_audit where user_id=u) or exists(select 1 from public.gmail_connections where user_id=u)
 then raise exception 'Dedicated empty test user required';end if;
 foreach r in array array['anon','authenticated'] loop
  if has_table_privilege(r,'public.gmail_lifecycle','SELECT') or has_function_privilege(r,'public.gmail_transition(uuid,text,jsonb)','EXECUTE') or has_function_privilege(r,'public.gmail_consume_oauth(text)','EXECUTE') or has_function_privilege(r,'public.gmail_cleanup_expired()','EXECUTE') then raise exception 'Lifecycle privileges exposed';end if;
 end loop;
 perform public.gmail_transition(u,'begin',jsonb_build_object('state_hash',state));
 consumed:=public.gmail_consume_oauth(state);
 if consumed is null or public.gmail_consume_oauth(state) is not null then raise exception 'State consume/replay failed';end if;
 disconnect:=public.gmail_transition(u,'disconnect_begin');
 if public.gmail_transition(u,'stage',jsonb_build_object('epoch',consumed->>'epoch','proof_hash',proof,'email','fixture@example.invalid','refresh_cipher','DUMMY')) is not null then raise exception 'Late callback accepted';end if;
 if public.gmail_transition(u,'begin',jsonb_build_object('state_hash',state)) is not null or public.gmail_transition(u,'disconnect_begin') is not null then raise exception 'Concurrent revoke/connect permitted';end if;
 perform public.gmail_transition(u,'disconnect_finish',jsonb_build_object('epoch',disconnect->>'epoch'));
 perform public.gmail_transition(u,'begin',jsonb_build_object('state_hash',state));
 consumed:=public.gmail_consume_oauth(state);
 perform public.gmail_transition(u,'stage',jsonb_build_object('epoch',consumed->>'epoch','proof_hash',proof,'email','fixture@example.invalid','refresh_cipher','DUMMY'));
 if public.gmail_transition(u,'disconnect_finish',jsonb_build_object('epoch',disconnect->>'epoch')) is not null then raise exception 'Old worker accepted';end if;
 perform public.gmail_transition(u,'finish',jsonb_build_object('proof_hash',proof));
 if public.gmail_transition(u,'finish',jsonb_build_object('proof_hash',proof)) is not null then raise exception 'Proof replay accepted';end if;
 if (select count(*) from public.gmail_audit where user_id=u and event='connected')<>1 then raise exception 'Non-atomic audit';end if;
 select to_jsonb(c) into connection_before from public.gmail_connections c where user_id=u;
 select count(*) into audit_before from public.gmail_audit where user_id=u;
 -- Simulate abandoned expired temporary rows beside a valid established connection.
 insert into public.gmail_oauth_states(state_hash,user_id,epoch,expires_at) values(state,u,(consumed->>'epoch')::uuid,clock_timestamp()-interval '1 second');
 insert into public.gmail_pending_connections(proof_hash,user_id,epoch,refresh_cipher,email,expires_at) values(proof,u,(consumed->>'epoch')::uuid,'DUMMY','fixture@example.invalid',clock_timestamp()-interval '1 second');
 perform public.gmail_cleanup_expired();
 if exists(select 1 from public.gmail_oauth_states where user_id=u) or exists(select 1 from public.gmail_pending_connections where user_id=u) then raise exception 'Expired rows remain';end if;
 if connection_before is distinct from (select to_jsonb(c) from public.gmail_connections c where user_id=u) or audit_before<>(select count(*) from public.gmail_audit where user_id=u) then raise exception 'Cleanup altered durable data';end if;
 disconnect:=public.gmail_transition(u,'disconnect_begin');
 if public.gmail_transition(u,'connection') is not null then raise exception 'Sync allowed during revocation';end if;
 perform public.gmail_transition(u,'disconnect_failed',jsonb_build_object('epoch',disconnect->>'epoch'));
 disconnect:=public.gmail_transition(u,'disconnect_begin');
 perform public.gmail_transition(u,'disconnect_finish',jsonb_build_object('epoch',disconnect->>'epoch'));
 if exists(select 1 from public.gmail_connections where user_id=u) then raise exception 'Disconnect did not remove token';end if;
 -- Active pending grants survive cleanup, expired grants cannot finish.
 perform public.gmail_transition(u,'begin',jsonb_build_object('state_hash',state));
 consumed:=public.gmail_consume_oauth(state);
 perform public.gmail_transition(u,'stage',jsonb_build_object('epoch',consumed->>'epoch','proof_hash',proof,'email','fixture@example.invalid','refresh_cipher','DUMMY'));
 perform public.gmail_cleanup_expired();
 if not exists(select 1 from public.gmail_pending_connections where user_id=u) then raise exception 'Active pending grant deleted';end if;
 update public.gmail_pending_connections set expires_at=clock_timestamp()-interval '1 second' where user_id=u;
 if public.gmail_transition(u,'finish',jsonb_build_object('proof_hash',proof)) is not null then raise exception 'Expired proof finalized';end if;
 if not exists(select 1 from cron.job where jobname='jobdone-gmail-expiry-cleanup' and active and schedule='* * * * *' and command='select public.gmail_cleanup_expired();') then raise exception 'Scheduled cleanup missing';end if;
 raise notice 'PASS: lifecycle SQL, permissions, expiry and durable-data preservation. Transaction will roll back.';
end $$;
rollback;
