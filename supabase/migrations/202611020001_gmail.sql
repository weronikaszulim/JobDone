begin;
-- Backend-only encrypted credentials. No browser role may read or write these tables.
create table public.gmail_connections (
 user_id uuid primary key references auth.users on delete cascade,
 refresh_cipher text not null, email text not null,
 generation uuid not null default gen_random_uuid(),
 connected_at timestamptz not null default now()
);
create table public.gmail_pending_connections (
 proof_hash text primary key, user_id uuid not null references auth.users on delete cascade,
 refresh_cipher text not null, email text not null, expires_at timestamptz not null
);
alter table public.gmail_pending_connections enable row level security;
revoke all on public.gmail_pending_connections from public, anon, authenticated;
grant all on public.gmail_pending_connections to service_role;
create table public.gmail_oauth_states (
 state_hash text primary key, user_id uuid not null references auth.users on delete cascade,
 expires_at timestamptz not null, created_at timestamptz not null default now()
);
alter table public.gmail_connections enable row level security;
alter table public.gmail_oauth_states enable row level security;
revoke all on public.gmail_connections, public.gmail_oauth_states from public, anon, authenticated;
grant all on public.gmail_connections, public.gmail_oauth_states to service_role;
create table public.gmail_proposals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
 message_id text not null, application_id uuid not null references public.applications on delete cascade,
 company text not null, job_title text not null, previous_status text not null,
 proposed_status text not null check(proposed_status in ('Applied','Next Steps','Rejected')),
 expected_updated_at timestamptz not null, reason text not null,
 state text not null default 'pending' check(state in ('pending','approved','dismissed','stale')),
 created_at timestamptz not null default now(), unique(user_id,message_id)
);
create table public.gmail_audit (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
 proposal_id uuid, event text not null, details jsonb not null default '{}', created_at timestamptz not null default now()
);
alter table public.gmail_proposals enable row level security;
alter table public.gmail_audit enable row level security;
revoke all on public.gmail_proposals, public.gmail_audit from public, anon, authenticated;
grant select on public.gmail_proposals, public.gmail_audit to authenticated;
grant all on public.gmail_proposals, public.gmail_audit to service_role;
create policy gmail_proposals_read on public.gmail_proposals for select to authenticated using(user_id=(select auth.uid()));
create policy gmail_audit_read on public.gmail_audit for select to authenticated using(user_id=(select auth.uid()));
create function public.gmail_proposal_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.gmail_audit(user_id,proposal_id,event,details) values(new.user_id,new.id,
 case when TG_OP='INSERT' then 'proposed' else new.state end,
 jsonb_build_object('application_id',new.application_id,'company',new.company,'job_title',new.job_title,'from',new.previous_status,'to',new.proposed_status,'message_id',new.message_id));
 return new;
end; $$;
revoke all on function public.gmail_proposal_audit() from public;
create trigger gmail_proposal_audit after insert or update of state on public.gmail_proposals for each row execute function public.gmail_proposal_audit();
-- Only this transaction can confirm a proposal. Identity is taken from Auth, never from request input.
create function public.review_gmail_proposal(proposal uuid, approve boolean) returns text language plpgsql security definer set search_path='' as $$
declare p public.gmail_proposals; a public.applications;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into p from public.gmail_proposals where id=proposal and user_id=auth.uid() for update;
 if not found then raise exception 'Proposal unavailable'; end if;
 if p.state<>'pending' then return p.state; end if;
 if not approve then update public.gmail_proposals set state='dismissed' where id=p.id; return 'dismissed'; end if;
 select * into a from public.applications where id=p.application_id and user_id=auth.uid() for update;
 if not found or a.updated_at<>p.expected_updated_at or a.status<>p.previous_status then
 update public.gmail_proposals set state='stale' where id=p.id; return 'stale'; end if;
 update public.applications set status=p.proposed_status where id=a.id and user_id=auth.uid();
 update public.gmail_proposals set state='approved' where id=p.id;
 return 'approved';
end; $$;
revoke all on function public.review_gmail_proposal(uuid,boolean) from public,anon;
grant execute on function public.review_gmail_proposal(uuid,boolean) to authenticated;
commit;
