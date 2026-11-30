begin;
create table public.gmail_lifecycle (
 user_id uuid primary key references auth.users on delete cascade,
 epoch uuid not null default gen_random_uuid(),
 phase text not null default 'disconnected' check(phase in ('disconnected','authorizing','connected','disconnecting')),
 deadline timestamptz
);
alter table public.gmail_lifecycle enable row level security;
revoke all on public.gmail_lifecycle from public,anon,authenticated;
grant all on public.gmail_lifecycle to service_role;
-- Preserve established connections on upgrade; legacy in-flight attempts cannot be finalized.
insert into public.gmail_lifecycle(user_id,epoch,phase)
select user_id,generation,'connected' from public.gmail_connections;
insert into public.gmail_lifecycle(user_id)
select user_id from (select user_id from public.gmail_oauth_states union select user_id from public.gmail_pending_connections) existing where true
on conflict(user_id) do nothing;
alter table public.gmail_oauth_states add column epoch uuid;
alter table public.gmail_pending_connections add column epoch uuid;
create index gmail_oauth_expiry on public.gmail_oauth_states(expires_at);
create index gmail_pending_expiry on public.gmail_pending_connections(expires_at);

-- Only verified backend callers may invoke this RPC. All operations for an owner
-- take the same row lock, including callback staging, finalization and cleanup.
create function public.gmail_transition(owner_id uuid, operation text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.gmail_lifecycle; c public.gmail_connections; p public.gmail_pending_connections;
 a public.applications; new_epoch uuid; affected integer; now_at timestamptz;
begin
 if owner_id is null then raise exception 'Owner required';end if;
 insert into public.gmail_lifecycle(user_id) values(owner_id) on conflict do nothing;
 select * into l from public.gmail_lifecycle where user_id=owner_id for update;
 now_at:=clock_timestamp();
 delete from public.gmail_oauth_states where user_id=owner_id and expires_at<=now_at;
 delete from public.gmail_pending_connections where user_id=owner_id and expires_at<=now_at;
 if l.phase='authorizing' and l.deadline<=now_at then
  update public.gmail_lifecycle set phase='disconnected',epoch=gen_random_uuid(),deadline=null where user_id=owner_id returning * into l;
 end if;
 if operation='cleanup' then return jsonb_build_object('ok',true);end if;
 select * into c from public.gmail_connections where user_id=owner_id;
 if operation='status' then return jsonb_build_object('connected',c.user_id is not null,'email',c.email);end if;
 if operation='connection' then
  if l.phase<>'connected' or c.user_id is null or c.generation is distinct from l.epoch then return null;end if;
  return to_jsonb(c);
 end if;
 if operation='begin' then
  if l.phase in ('connected','disconnecting') or c.user_id is not null then return null;end if;
  new_epoch:=gen_random_uuid();
  delete from public.gmail_oauth_states where user_id=owner_id;
  delete from public.gmail_pending_connections where user_id=owner_id;
  update public.gmail_lifecycle set epoch=new_epoch,phase='authorizing',deadline=now_at+interval '10 minutes' where user_id=owner_id;
  insert into public.gmail_oauth_states(state_hash,user_id,expires_at,epoch) values(payload->>'state_hash',owner_id,now_at+interval '10 minutes',new_epoch);
  return jsonb_build_object('ok',true);
 end if;
 if operation='stage' then
  if l.phase<>'authorizing' or l.epoch is distinct from (payload->>'epoch')::uuid then return null;end if;
  -- One callback may stage once for this version. Consume-state replay is checked separately.
  if exists(select 1 from public.gmail_pending_connections where user_id=owner_id and epoch=l.epoch) then return null;end if;
  insert into public.gmail_pending_connections(proof_hash,user_id,refresh_cipher,email,expires_at,epoch)
   values(payload->>'proof_hash',owner_id,payload->>'refresh_cipher',payload->>'email',least(l.deadline,now_at+interval '5 minutes'),l.epoch);
  return jsonb_build_object('ok',true);
 end if;
 if operation='finish' then
  if l.phase<>'authorizing' then return null;end if;
  delete from public.gmail_pending_connections where user_id=owner_id and proof_hash=payload->>'proof_hash' and epoch=l.epoch and expires_at>now_at returning * into p;
  if not found then return null;end if;
  insert into public.gmail_connections(user_id,refresh_cipher,email,generation) values(owner_id,p.refresh_cipher,p.email,l.epoch);
  update public.gmail_lifecycle set phase='connected',deadline=null where user_id=owner_id;
  insert into public.gmail_audit(user_id,event) values(owner_id,'connected');
  return jsonb_build_object('ok',true);
 end if;
 if operation='disconnect_begin' then
  -- One revocation worker at a time. HTTP timeout is 15s; a 60s lease lets a
  -- crashed worker be retried without allowing parallel revocations of a grant.
  if l.phase='disconnecting' and l.deadline>now_at then return null;end if;
  update public.gmail_lifecycle set epoch=gen_random_uuid(),phase='disconnecting',deadline=now_at+interval '60 seconds' where user_id=owner_id returning * into l;
  delete from public.gmail_oauth_states where user_id=owner_id;
  delete from public.gmail_pending_connections where user_id=owner_id;
  -- Keep the encrypted established credential until revocation succeeds, for safe retry.
  return jsonb_build_object('epoch',l.epoch,'refresh_cipher',c.refresh_cipher);
 end if;
 if operation='disconnect_failed' then
  if l.phase='disconnecting' and l.epoch=(payload->>'epoch')::uuid then
   update public.gmail_lifecycle set deadline=now_at where user_id=owner_id;
  end if;
  return null;
 end if;
 if operation='disconnect_finish' then
  if l.epoch is distinct from (payload->>'epoch')::uuid then return null;end if;
  if l.phase='disconnected' then return jsonb_build_object('ok',true);end if;
  if l.phase<>'disconnecting' then return null;end if;
  delete from public.gmail_connections where user_id=owner_id;
  update public.gmail_lifecycle set phase='disconnected',deadline=null where user_id=owner_id;
  insert into public.gmail_audit(user_id,event) values(owner_id,'disconnected');
  return jsonb_build_object('ok',true);
 end if;
 if operation='proposal' then
  if l.phase<>'connected' or l.epoch is distinct from (payload->>'epoch')::uuid then return null;end if;
  select * into a from public.applications where id=(payload->>'application_id')::uuid and user_id=owner_id;
  if not found then return null;end if;
  insert into public.gmail_proposals(user_id,message_id,application_id,company,job_title,previous_status,proposed_status,expected_updated_at,reason)
   values(owner_id,payload->>'message_id',a.id,payload->>'company',payload->>'job_title',payload->>'previous_status',payload->>'proposed_status',(payload->>'expected_updated_at')::timestamptz,payload->>'reason')
   on conflict(user_id,message_id) do nothing;
  get diagnostics affected=row_count;
  return jsonb_build_object('inserted',affected=1);
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function public.gmail_transition(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.gmail_transition(uuid,text,jsonb) to service_role;

create function public.gmail_consume_oauth(state_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; s public.gmail_oauth_states; l public.gmail_lifecycle;
begin
 select user_id into owner_id from public.gmail_oauth_states where state_hash=state_digest;
 if owner_id is null then return null;end if;
 -- Lock lifecycle first, matching every other path (no state-row/lifecycle lock inversion).
 perform public.gmail_transition(owner_id,'cleanup');
 select * into l from public.gmail_lifecycle where user_id=owner_id;
 delete from public.gmail_oauth_states where state_hash=state_digest and user_id=owner_id returning * into s;
 if not found or l.phase<>'authorizing' or s.epoch is distinct from l.epoch or s.expires_at<=clock_timestamp() then return null;end if;
 return jsonb_build_object('user_id',owner_id,'epoch',s.epoch);
end $$;
revoke all on function public.gmail_consume_oauth(text) from public,anon,authenticated;
grant execute on function public.gmail_consume_oauth(text) to service_role;

create function public.gmail_cleanup_expired() returns integer
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; cleaned integer:=0;
begin
 -- Bounded batches; skip owners currently in a transaction. Future runs retry them.
 for owner_id in select l.user_id from public.gmail_lifecycle l where
  (l.phase='authorizing' and l.deadline<=clock_timestamp()) or
  exists(select 1 from public.gmail_oauth_states s where s.user_id=l.user_id and s.expires_at<=clock_timestamp()) or
  exists(select 1 from public.gmail_pending_connections p where p.user_id=l.user_id and p.expires_at<=clock_timestamp())
  order by l.user_id limit 500 for update of l skip locked
 loop
  perform public.gmail_transition(owner_id,'cleanup');cleaned:=cleaned+1;
 end loop;
 return cleaned;
end $$;
revoke all on function public.gmail_cleanup_expired() from public,anon,authenticated;
grant execute on function public.gmail_cleanup_expired() to service_role;
commit;
