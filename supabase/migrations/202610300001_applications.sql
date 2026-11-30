begin;

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company text not null check (length(btrim(company)) between 1 and 100),
  job_title text not null check (length(btrim(job_title)) between 1 and 150),
  job_url text not null default '' check (job_url = '' or job_url ~* '^https?://'),
  location text not null default '',
  status text not null default 'To Apply' check (status in ('To Apply', 'Applied', 'Next Steps', 'Rejected')),
  applied_at date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index applications_user_created_idx on public.applications(user_id, created_at desc, id);
alter table public.applications enable row level security;
alter table public.applications force row level security;
revoke all on public.applications from public, anon, authenticated;
grant select, insert, update, delete on public.applications to authenticated;
create policy applications_select on public.applications for select to authenticated using ((select auth.uid()) = user_id);
create policy applications_insert on public.applications for insert to authenticated with check ((select auth.uid()) = user_id);
create policy applications_update on public.applications for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy applications_delete on public.applications for delete to authenticated using ((select auth.uid()) = user_id);

create function public.set_application_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger applications_updated_at before update on public.applications
for each row execute function public.set_application_updated_at();

-- A durable, per-user receipt makes retries safe even after cloud rows are edited/deleted.
-- It intentionally has no foreign key to application rows.
create table public.local_import_receipts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source_snapshot jsonb not null,
  imported_ids uuid[] not null,
  completed_at timestamptz not null default now()
);
alter table public.local_import_receipts enable row level security;
alter table public.local_import_receipts force row level security;
revoke all on public.local_import_receipts from public, anon, authenticated;
grant select, insert on public.local_import_receipts to authenticated;
create policy receipts_select on public.local_import_receipts for select to authenticated using ((select auth.uid()) = user_id);
create policy receipts_insert on public.local_import_receipts for insert to authenticated with check ((select auth.uid()) = user_id);

create function public.import_local_applications(source_snapshot jsonb, expected_user_id uuid)
returns uuid[] language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  receipt public.local_import_receipts%rowtype;
  item jsonb;
  row_id uuid;
  ids uuid[] := '{}';
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  if owner_id is distinct from expected_user_id then raise exception 'Account changed; import cancelled'; end if;
  if jsonb_typeof(source_snapshot) is distinct from 'array' then raise exception 'Expected an array'; end if;
  if jsonb_array_length(source_snapshot) = 0 then raise exception 'No local applications to import'; end if;
  -- Serialize concurrent retries by this user. Transaction rollback releases the lock.
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  select * into receipt from public.local_import_receipts where user_id = owner_id;
  if found then
    if receipt.source_snapshot <> source_snapshot then
      raise exception 'Local import already completed with different data; reconcile manually';
    end if;
    return receipt.imported_ids;
  end if;
  for item in select value from jsonb_array_elements(source_snapshot) loop
    row_id := (item->>'id')::uuid;
    if row_id = any(ids) then raise exception 'Duplicate source ID'; end if;
    -- Deliberately do not upsert: an ID collision aborts the entire import, never overwrites.
    insert into public.applications(id,user_id,company,job_title,job_url,status,created_at)
    values(row_id,owner_id,item->>'company',item->>'title',coalesce(item->>'url',''),item->>'status',
      ((item->>'date')::date::text || 'T12:00:00Z')::timestamptz);
    ids := array_append(ids,row_id);
  end loop;
  insert into public.local_import_receipts(user_id,source_snapshot,imported_ids)
    values(owner_id,source_snapshot,ids);
  return ids;
end;
$$;
revoke all on function public.import_local_applications(jsonb, uuid) from public, anon;
grant execute on function public.import_local_applications(jsonb, uuid) to authenticated;
commit;
