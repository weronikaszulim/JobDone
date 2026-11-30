begin;
-- Additive, review-only migration. Requires the Companies migration first.
-- No existing application, company, import or Gmail records are changed.
create table public.people (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 150),
 role text not null default '' check(length(role)<=150),
 company_name text not null default '' check(length(company_name)<=150),
 company_id uuid references public.companies(id) on delete set null,
 email text not null default '' check(length(email)<=254),
 linkedin_url text not null default '' check(length(linkedin_url)<=2048 and (linkedin_url='' or linkedin_url ~* '^https?://([a-z0-9-]+\.)?linkedin\.com/')),
 notes text not null default '' check(length(notes)<=20000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.calendar_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(length(btrim(title)) between 1 and 200),
 event_type text not null check(event_type in ('Phone interview','Video interview','In-person interview','Assignment','Deadline','Follow-up','Other')),
 event_date date not null,
 all_day boolean not null default true,
 start_at timestamptz,
 end_at timestamptz,
 location text not null default '' check(length(location)<=500),
 meeting_url text not null default '' check(length(meeting_url)<=2048 and (meeting_url='' or meeting_url ~* '^https?://[^[:space:]]+$')),
 notes text not null default '' check(length(notes)<=20000),
 application_id uuid references public.applications(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check ((all_day and start_at is null and end_at is null) or (not all_day and start_at is not null and (end_at is null or end_at > start_at)))
);
create index people_owner_created on public.people(user_id,created_at desc,id);
create index calendar_events_owner_created on public.calendar_events(user_id,created_at desc,id);
create index calendar_events_owner_date on public.calendar_events(user_id,event_date);
create index people_company on public.people(company_id);
create index calendar_events_application on public.calendar_events(application_id);
alter table public.people enable row level security;
alter table public.people force row level security;
alter table public.calendar_events enable row level security;
alter table public.calendar_events force row level security;
revoke all on public.people, public.calendar_events from public, anon, authenticated;
grant select, delete on public.people, public.calendar_events to authenticated;
grant insert(id,user_id,name,role,company_id,company_name,email,linkedin_url,notes) on public.people to authenticated;
grant update(name,role,company_id,company_name,email,linkedin_url,notes) on public.people to authenticated;
grant insert(id,user_id,title,event_type,event_date,all_day,start_at,end_at,location,meeting_url,notes,application_id) on public.calendar_events to authenticated;
grant update(title,event_type,event_date,all_day,start_at,end_at,location,meeting_url,notes,application_id) on public.calendar_events to authenticated;
create policy people_select on public.people for select to authenticated using ((select auth.uid())=user_id);
create policy people_delete on public.people for delete to authenticated using ((select auth.uid())=user_id);
create policy people_insert on public.people for insert to authenticated with check ((select auth.uid())=user_id and (company_id is null or exists(select 1 from public.companies c where c.id=company_id and c.user_id=(select auth.uid()))));
create policy people_update on public.people for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id and (company_id is null or exists(select 1 from public.companies c where c.id=company_id and c.user_id=(select auth.uid()))));
create policy calendar_select on public.calendar_events for select to authenticated using ((select auth.uid())=user_id);
create policy calendar_delete on public.calendar_events for delete to authenticated using ((select auth.uid())=user_id);
create policy calendar_insert on public.calendar_events for insert to authenticated with check ((select auth.uid())=user_id and (application_id is null or exists(select 1 from public.applications a where a.id=application_id and a.user_id=(select auth.uid()))));
create policy calendar_update on public.calendar_events for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id and (application_id is null or exists(select 1 from public.applications a where a.id=application_id and a.user_id=(select auth.uid()))));
create function public.set_organizer_updated_at() returns trigger language plpgsql security invoker set search_path='' as $$
begin new.updated_at:=clock_timestamp(); return new; end;
$$;
revoke all on function public.set_organizer_updated_at() from public,anon,authenticated;
create trigger people_updated_at before update on public.people for each row execute function public.set_organizer_updated_at();
create trigger calendar_events_updated_at before update on public.calendar_events for each row execute function public.set_organizer_updated_at();
commit;
