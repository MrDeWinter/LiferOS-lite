-- The Temple (LiferOS's life RPG): each person's record of what earned XP, day by day; their
-- quests, habits and things they stay away from; and their totals. Everything is private to its
-- person. Lean for Supabase's free tier: one row per person per day (the app folds days older
-- than 100 into the totals and removes them), small items, and size limits. Health details never
-- come here, only daily totals (a later stage). Safe to run again.

create table if not exists public.temple_days (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  entries jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (person_id, day),
  constraint temple_days_size check (pg_column_size(entries) <= 65536)
);

create table if not exists public.temple_items (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('quest', 'habit', 'vice')),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint temple_items_size check (pg_column_size(data) <= 16384)
);
create index if not exists temple_items_person on public.temple_items (person_id);

create table if not exists public.temple_totals (
  person_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint temple_totals_size check (pg_column_size(data) <= 65536)
);

drop trigger if exists temple_items_touch on public.temple_items;
create trigger temple_items_touch before insert or update on public.temple_items for each row execute function public.crm_touch();

-- Adds to a day, merged here so devices never overwrite each other: an entry added under a key
-- that's already there stays as it was; replaced entries (words written, counted up through the
-- day) always go in; removed keys go. Answers the day's entries as saved. Runs as the caller, so
-- the rules below decide (your own days only).
create or replace function public.temple_record(p_day date, p_add jsonb default '{}'::jsonb, p_replace jsonb default '{}'::jsonb, p_remove text[] default '{}'::text[])
returns jsonb
language sql security invoker set search_path = '' as $$
  insert into public.temple_days as d (person_id, day, entries)
  values ((select auth.uid()), p_day, (coalesce(p_add, '{}'::jsonb) || coalesce(p_replace, '{}'::jsonb)) - coalesce(p_remove, '{}'::text[]))
  on conflict (person_id, day) do update
    set entries = ((coalesce(p_add, '{}'::jsonb) || d.entries) || coalesce(p_replace, '{}'::jsonb)) - coalesce(p_remove, '{}'::text[]),
        updated_at = now()
  returning d.entries
$$;
revoke execute on function public.temple_record(date, jsonb, jsonb, text[]) from public, anon;
grant execute on function public.temple_record(date, jsonb, jsonb, text[]) to authenticated;

-- Saves your totals only while they're still the version you read (so two devices never fold the
-- same days twice). Answers whether it saved.
create or replace function public.temple_save_totals(p_data jsonb, p_expected integer)
returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.temple_totals as t (person_id, data, version)
  values ((select auth.uid()), p_data, p_expected + 1)
  on conflict (person_id) do update
    set data = excluded.data, version = excluded.version, updated_at = now()
    where t.version = p_expected;
  return found;
end
$$;
revoke execute on function public.temple_save_totals(jsonb, integer) from public, anon;
grant execute on function public.temple_save_totals(jsonb, integer) to authenticated;

alter table public.temple_days enable row level security;
alter table public.temple_items enable row level security;
alter table public.temple_totals enable row level security;

-- Each person's Temple is theirs alone.
drop policy if exists "temple days: your own" on public.temple_days;
create policy "temple days: your own" on public.temple_days for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
drop policy if exists "temple items: your own" on public.temple_items;
create policy "temple items: your own" on public.temple_items for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
drop policy if exists "temple totals: your own" on public.temple_totals;
create policy "temple totals: your own" on public.temple_totals for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.temple_days to authenticated;
grant select, insert, update, delete on public.temple_items to authenticated;
grant select, insert, update on public.temple_totals to authenticated;

-- Live updates: another device's change shows at once.
do $$
declare t text;
begin
  foreach t in array array['temple_days', 'temple_items', 'temple_totals'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
