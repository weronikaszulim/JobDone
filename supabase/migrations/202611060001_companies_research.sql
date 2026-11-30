begin;

-- Company research is separate from vacancy applications. No existing rows,
-- application constraints, import receipts, or Gmail objects are changed.
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  website text not null default '' check (length(website) <= 2048 and (website = '' or website ~* '^https?://[^[:space:]]+$')),
  industry text not null default '' check (length(industry) <= 150),
  location text not null default '' check (length(location) <= 200),
  careers_page text not null default '' check (length(careers_page) <= 2048 and (careers_page = '' or careers_page ~* '^https?://[^[:space:]]+$')),
  research_notes text not null default '' check (length(research_notes) <= 20000),
  notes text not null default '' check (length(notes) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index companies_owner_created_idx on public.companies(user_id, created_at desc, id);

-- One research card per company identity. No invented job title or vacancy.
create table public.company_research (
  company_id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (company_id, user_id) references public.companies(id, user_id) on delete cascade
);
create index company_research_owner_idx on public.company_research(user_id);

alter table public.companies enable row level security;
alter table public.companies force row level security;
alter table public.company_research enable row level security;
alter table public.company_research force row level security;
revoke all on public.companies, public.company_research from public, anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.companies, public.company_research to authenticated;
grant insert (id, user_id, name, website, industry, location, careers_page, research_notes, notes)
  on public.companies to authenticated;
grant update (name, website, industry, location, careers_page, research_notes, notes)
  on public.companies to authenticated;
create policy companies_select on public.companies for select to authenticated using ((select auth.uid()) = user_id);
create policy companies_insert on public.companies for insert to authenticated with check ((select auth.uid()) = user_id);
create policy companies_update on public.companies for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy company_research_select on public.company_research for select to authenticated using ((select auth.uid()) = user_id);

create function public.create_company_research() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Runs atomically with the INSERT, never on edits. A failure rolls back both.
  insert into public.company_research(company_id, user_id) values(new.id, new.user_id);
  return new;
end;
$$;
revoke all on function public.create_company_research() from public, anon, authenticated;
create trigger company_research_created after insert on public.companies
  for each row execute function public.create_company_research();

create function public.set_company_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.set_company_updated_at() from public, anon, authenticated;
create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_company_updated_at();
commit;
