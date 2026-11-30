-- REVIEW ONLY. Run exclusively in JobDone Test after the organizer migration.
-- Replace these two UUID placeholders with confirmed disposable test-user IDs.
-- Everything created here is rolled back. If interrupted, execute ROLLBACK.
begin;
set local statement_timeout='30s';
set local lock_timeout='3s';
select set_config('jobdone.test_a','00000000-0000-0000-0000-000000000001',true);
select set_config('jobdone.test_b','00000000-0000-0000-0000-000000000002',true);
do $$ begin
 if current_setting('jobdone.test_a')=current_setting('jobdone.test_b') or
 (select count(*) from auth.users where id in (current_setting('jobdone.test_a')::uuid,current_setting('jobdone.test_b')::uuid) and email_confirmed_at is not null)<>2 then raise exception 'Configure two distinct confirmed test users'; end if;
end $$;
select set_config('jobdone.company_a',gen_random_uuid()::text,true);
select set_config('jobdone.company_b',gen_random_uuid()::text,true);
select set_config('jobdone.app_a',gen_random_uuid()::text,true);
select set_config('jobdone.app_b',gen_random_uuid()::text,true);
select set_config('jobdone.person_a',gen_random_uuid()::text,true);
select set_config('jobdone.person_b',gen_random_uuid()::text,true);
select set_config('jobdone.event_a',gen_random_uuid()::text,true);
select set_config('jobdone.event_b',gen_random_uuid()::text,true);
set local role authenticated;
do $$
declare suffix text; owner_id uuid;
begin
 foreach suffix in array array['a','b'] loop
  owner_id:=current_setting('jobdone.test_'||suffix)::uuid;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated')::text,true);
  insert into public.companies(id,user_id,name) values(current_setting('jobdone.company_'||suffix)::uuid,owner_id,'Disposable organizer company');
  insert into public.applications(id,user_id,company,job_title,status) values(current_setting('jobdone.app_'||suffix)::uuid,owner_id,'Disposable organizer company','Test role','To Apply');
  insert into public.people(id,user_id,name,company_id) values(current_setting('jobdone.person_'||suffix)::uuid,owner_id,'Disposable contact',current_setting('jobdone.company_'||suffix)::uuid);
  insert into public.calendar_events(id,user_id,title,event_type,event_date,application_id) values(current_setting('jobdone.event_'||suffix)::uuid,owner_id,'Disposable deadline','Deadline','2026-12-01',current_setting('jobdone.app_'||suffix)::uuid);
 end loop;
end $$;
do $$
declare suffix text; other text; owner_id uuid; version timestamptz; changed integer; pid uuid; eid uuid;
begin
 foreach suffix in array array['a','b'] loop
  other:=case when suffix='a' then 'b' else 'a' end;
  owner_id:=current_setting('jobdone.test_'||suffix)::uuid;
  pid:=current_setting('jobdone.person_'||suffix)::uuid;eid:=current_setting('jobdone.event_'||suffix)::uuid;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated')::text,true);
  if (select count(*) from public.people where id=pid)<>1 or (select count(*) from public.calendar_events where id=eid)<>1 then raise exception 'Own read failed'; end if;
  if exists(select 1 from public.people where id=current_setting('jobdone.person_'||other)::uuid) or exists(select 1 from public.calendar_events where id=current_setting('jobdone.event_'||other)::uuid) then raise exception 'Cross-user read allowed'; end if;
  update public.people set notes='Forbidden' where id=current_setting('jobdone.person_'||other)::uuid;get diagnostics changed=row_count;if changed<>0 then raise exception 'Cross-user person update';end if;
  update public.calendar_events set notes='Forbidden' where id=current_setting('jobdone.event_'||other)::uuid;get diagnostics changed=row_count;if changed<>0 then raise exception 'Cross-user event update';end if;
  delete from public.people where id=current_setting('jobdone.person_'||other)::uuid;get diagnostics changed=row_count;if changed<>0 then raise exception 'Cross-user person delete';end if;
  delete from public.calendar_events where id=current_setting('jobdone.event_'||other)::uuid;get diagnostics changed=row_count;if changed<>0 then raise exception 'Cross-user event delete';end if;
  begin update public.people set company_id=current_setting('jobdone.company_'||other)::uuid where id=pid;raise exception 'Cross-owner company link allowed';exception when insufficient_privilege then null;end;
  begin update public.calendar_events set application_id=current_setting('jobdone.app_'||other)::uuid where id=eid;raise exception 'Cross-owner application link allowed';exception when insufficient_privilege then null;end;
  begin insert into public.people(user_id,name) values(current_setting('jobdone.test_'||other)::uuid,'Forbidden');raise exception 'Owner spoof allowed';exception when insufficient_privilege then null;end;
  begin insert into public.calendar_events(user_id,title,event_type,event_date) values(current_setting('jobdone.test_'||other)::uuid,'Forbidden','Other','2026-12-01');raise exception 'Event owner spoof allowed';exception when insufficient_privilege then null;end;
  begin update public.people set user_id=current_setting('jobdone.test_'||other)::uuid where id=pid;raise exception 'Owner reassignment allowed';exception when insufficient_privilege then null;end;
  begin update public.calendar_events set updated_at=now() where id=eid;raise exception 'Version tampering allowed';exception when insufficient_privilege then null;end;
  select updated_at into version from public.people where id=pid;
  update public.people set notes='Owner edit' where id=pid and updated_at=version;get diagnostics changed=row_count;if changed<>1 then raise exception 'Own person update failed';end if;
  update public.people set notes='Stale' where id=pid and updated_at=version;get diagnostics changed=row_count;if changed<>0 then raise exception 'Stale person edit allowed';end if;
  select updated_at into version from public.calendar_events where id=eid;
  update public.calendar_events set notes='Owner edit' where id=eid and updated_at=version;get diagnostics changed=row_count;if changed<>1 then raise exception 'Own event update failed';end if;
  update public.calendar_events set notes='Stale' where id=eid and updated_at=version;get diagnostics changed=row_count;if changed<>0 then raise exception 'Stale event edit allowed';end if;
  begin update public.calendar_events set all_day=false,start_at=null where id=eid;raise exception 'Invalid timing allowed';exception when check_violation then null;end;
 end loop;
end $$;
-- Owner deletes after both directions have been checked; nothing pre-existing is touched.
do $$ declare suffix text;changed integer; begin
 foreach suffix in array array['a','b'] loop
  perform set_config('request.jwt.claim.sub',current_setting('jobdone.test_'||suffix),true);
  perform set_config('request.jwt.claims',json_build_object('sub',current_setting('jobdone.test_'||suffix),'role','authenticated')::text,true);
  delete from public.applications where id=current_setting('jobdone.app_'||suffix)::uuid;
  if not exists(select 1 from public.calendar_events where id=current_setting('jobdone.event_'||suffix)::uuid and application_id is null) then raise exception 'Application deletion lost event or retained broken link';end if;
  delete from public.people where id=current_setting('jobdone.person_'||suffix)::uuid;get diagnostics changed=row_count;if changed<>1 then raise exception 'Own person deletion failed';end if;
  delete from public.calendar_events where id=current_setting('jobdone.event_'||suffix)::uuid;get diagnostics changed=row_count;if changed<>1 then raise exception 'Own event deletion failed';end if;
 end loop;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform 1 from public.people;raise exception 'Anonymous people access';exception when insufficient_privilege then null;end;
 begin perform 1 from public.calendar_events;raise exception 'Anonymous calendar access';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
select 'PASS: owner CRUD, bidirectional isolation, owner/link protection, version checks, timing validation, anonymous restrictions; all fixtures rolled back' as result;
