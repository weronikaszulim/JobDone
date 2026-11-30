-- MANUAL TEST ONLY: JobDone Test, after 202611060001_companies_research.sql.
-- Replace only the two UUID placeholders with confirmed disposable test users.
-- No passwords/tokens needed. All fixtures are rolled back, including on failure.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '3s';
select set_config('jobdone.crm_user_a', '00000000-0000-0000-0000-000000000001', true);
select set_config('jobdone.crm_user_b', '00000000-0000-0000-0000-000000000002', true);
select set_config('jobdone.crm_company_a', gen_random_uuid()::text, true);
select set_config('jobdone.crm_company_b', gen_random_uuid()::text, true);
do $$
begin
  if current_setting('jobdone.crm_user_a') = current_setting('jobdone.crm_user_b') then raise exception 'Use two different test users'; end if;
  if (select count(*) from auth.users where id in (current_setting('jobdone.crm_user_a')::uuid, current_setting('jobdone.crm_user_b')::uuid) and email_confirmed_at is not null) <> 2 then
    raise exception 'Two confirmed disposable users required';
  end if;
end $$;
-- Preserve a read-only comparison of existing application data inside this session.
create temporary table crm_application_baseline on commit drop as
  select id, to_jsonb(a) as payload from public.applications a;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('jobdone.crm_user_a'), true);
select set_config('request.jwt.claims', json_build_object('sub',current_setting('jobdone.crm_user_a'),'role','authenticated')::text, true);
do $$
declare cid uuid := current_setting('jobdone.crm_company_a')::uuid; old_version timestamptz; changed integer;
begin
  insert into public.companies(id,user_id,name,website,industry,location,careers_page,research_notes,notes)
    values(cid, auth.uid(), 'Disposable CRM A', 'https://example.com', 'Research', 'Test', '', 'Products', 'Notes');
  if (select count(*) from public.company_research where company_id=cid and user_id=auth.uid()) <> 1 then raise exception 'Missing research entry'; end if;
  select updated_at into old_version from public.companies where id=cid;
  update public.companies set notes='Edited once' where id=cid and updated_at=old_version;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Owner update failed'; end if;
  update public.companies set notes='Stale overwrite' where id=cid and updated_at=old_version;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Optimistic update failed'; end if;
  update public.companies set name='Disposable CRM A renamed' where id=cid;
  if (select count(*) from public.company_research where company_id=cid) <> 1 then raise exception 'Edit duplicated research'; end if;
  begin
    insert into public.companies(id,user_id,name) values(cid,auth.uid(),'Duplicate retry');
    raise exception 'Duplicate company ID allowed';
  exception when unique_violation then null; end;
  if (select count(*) from public.company_research where company_id=cid) <> 1 then raise exception 'Retry duplicated research'; end if;
  begin
    insert into public.company_research(company_id,user_id) values(cid,auth.uid());
    raise exception 'Direct card insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.company_research where company_id=cid;
    raise exception 'Direct card deletion allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.company_research set created_at=now() where company_id=cid;
    raise exception 'Direct card update allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.companies set user_id=current_setting('jobdone.crm_user_b')::uuid where id=cid;
    raise exception 'Owner reassignment allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.companies(user_id,name) values(current_setting('jobdone.crm_user_b')::uuid,'Forged owner');
    raise exception 'Foreign owner insert allowed';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', current_setting('jobdone.crm_user_b'), true);
select set_config('request.jwt.claims', json_build_object('sub',current_setting('jobdone.crm_user_b'),'role','authenticated')::text, true);
do $$
declare other_id uuid := current_setting('jobdone.crm_company_a')::uuid; changed integer;
begin
  if exists(select 1 from public.companies where id=other_id) or exists(select 1 from public.company_research where company_id=other_id) then raise exception 'B read A'; end if;
  update public.companies set notes='B attack' where id=other_id;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'B modified A'; end if;
  begin
    delete from public.companies where id=other_id;
    raise exception 'B could issue deletion';
  exception when insufficient_privilege then null; end;
  insert into public.companies(id,user_id,name) values(current_setting('jobdone.crm_company_b')::uuid,auth.uid(),'Disposable CRM B');
  update public.companies set notes='Owner B edit' where id=current_setting('jobdone.crm_company_b')::uuid;
  if (select count(*) from public.company_research where company_id=current_setting('jobdone.crm_company_b')::uuid) <> 1 then raise exception 'B research missing'; end if;
end $$;

select set_config('request.jwt.claim.sub', current_setting('jobdone.crm_user_a'), true);
select set_config('request.jwt.claims', json_build_object('sub',current_setting('jobdone.crm_user_a'),'role','authenticated')::text, true);
do $$
declare other_id uuid := current_setting('jobdone.crm_company_b')::uuid; changed integer;
begin
  if exists(select 1 from public.companies where id=other_id) or exists(select 1 from public.company_research where company_id=other_id) then raise exception 'A read B'; end if;
  update public.companies set notes='A attack' where id=other_id;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'A modified B'; end if;
  begin
    delete from public.companies where id=other_id;
    raise exception 'A could issue deletion';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
set local role anon;
do $$
begin
  begin perform 1 from public.companies; raise exception 'Anonymous company access'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.company_research; raise exception 'Anonymous research access'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
begin
  if exists((select id,payload from crm_application_baseline except select id,to_jsonb(a) from public.applications a)
    union all (select id,to_jsonb(a) from public.applications a except select id,payload from crm_application_baseline)) then
    raise exception 'Existing application data changed';
  end if;
  if (select count(*) from public.company_research where company_id in (current_setting('jobdone.crm_company_a')::uuid,current_setting('jobdone.crm_company_b')::uuid)) <> 2 then raise exception 'Unexpected card count'; end if;
end $$;
rollback;
select 'PASS: company creation/edit/retry, one research entry, two-way isolation, protected research writes, anonymous denial, application preservation. Fixtures rolled back.' as result;
