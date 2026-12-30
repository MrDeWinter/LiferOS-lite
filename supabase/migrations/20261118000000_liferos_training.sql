-- The Temple's training: routines, the person's own exercises and their training settings as
-- Temple items, and finished workouts as one row each (the sets done, about 2 KB a workout). Private to their person,
-- like the journal. Safe to run again.

-- Items now also hold routines, the person's own exercises and their training settings.
alter table public.temple_items drop constraint if exists temple_items_kind_check;
alter table public.temple_items add constraint temple_items_kind_check check (kind in ('quest', 'habit', 'vice', 'goal', 'deck', 'ritual', 'body', 'routine', 'exercise', 'training', 'food', 'mealplan', 'gear'));

create table if not exists public.temple_workouts (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint temple_workouts_size check (pg_column_size(data) <= 65536)
);
create index if not exists temple_workouts_person_day on public.temple_workouts (person_id, day);

drop trigger if exists temple_workouts_touch on public.temple_workouts;
create trigger temple_workouts_touch before insert or update on public.temple_workouts for each row execute function public.crm_touch();

alter table public.temple_workouts enable row level security;

-- A person's workouts are theirs alone.
drop policy if exists "temple workouts: your own" on public.temple_workouts;
create policy "temple workouts: your own" on public.temple_workouts for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.temple_workouts to authenticated;

-- Live updates: a workout finished on the phone shows on the computer at once.
do $$
begin
  begin
    alter publication supabase_realtime add table public.temple_workouts;
  exception when others then null; -- already added, or no realtime here
  end;
end
$$;
