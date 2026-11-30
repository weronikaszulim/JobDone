-- Disposable local Supabase database ONLY. Rolls back every test fixture.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.applications(id,user_id,company,job_title) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','Disposable A','Designer'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','Disposable B','Engineer');
insert into public.gmail_proposals(id,user_id,message_id,application_id,company,job_title,previous_status,proposed_status,expected_updated_at,reason)
select a.id,a.user_id,a.id::text,a.id,a.company,a.job_title,a.status,'Applied',a.updated_at,'fixture' from public.applications a where a.id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$ begin
 if (select count(*) from public.gmail_proposals)<>1 then raise exception 'A isolation failed';end if;
 begin perform public.review_gmail_proposal('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);raise exception 'Cross-owner review allowed';exception when raise_exception then if SQLERRM<>'Proposal unavailable' then raise;end if;end;
 if public.review_gmail_proposal('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true)<>'approved' then raise exception 'Approval failed';end if;
 if public.review_gmail_proposal('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true)<>'approved' then raise exception 'Retry failed';end if;
 if (select count(*) from public.gmail_audit where event='approved')<>1 then raise exception 'Duplicate audit';end if;
 begin perform 1 from public.gmail_connections;raise exception 'Token read allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 if (select count(*) from public.gmail_proposals)<>1 then raise exception 'B isolation failed';end if;
 begin perform public.review_gmail_proposal('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);raise exception 'Cross-owner review allowed';exception when raise_exception then if SQLERRM<>'Proposal unavailable' then raise;end if;end;
 update public.applications set status='Next Steps' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 if public.review_gmail_proposal('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true)<>'stale' then raise exception 'Stale review applied';end if;
end $$;
rollback;
