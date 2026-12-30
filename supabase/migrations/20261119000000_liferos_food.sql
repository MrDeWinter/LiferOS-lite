-- The Temple's food log: the person's food settings and meal plans as Temple
-- items, and each meal as one row (what was eaten and its numbers, well under 2 KB; photos never go online). Private to
-- their person, like workouts. Safe to run again.

-- Items now also hold the food settings and meal plans.
alter table public.temple_items drop constraint if exists temple_items_kind_check;
alter table public.temple_items add constraint temple_items_kind_check check (kind in ('quest', 'habit', 'vice', 'goal', 'deck', 'ritual', 'body', 'routine', 'exercise', 'training', 'food', 'mealplan', 'gear'));

create table if not exists public.temple_meals (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint temple_meals_size check (pg_column_size(data) <= 16384)
);
create index if not exists temple_meals_person_day on public.temple_meals (person_id, day);

drop trigger if exists temple_meals_touch on public.temple_meals;
create trigger temple_meals_touch before insert or update on public.temple_meals for each row execute function public.crm_touch();

alter table public.temple_meals enable row level security;

-- A person's meals are theirs alone.
drop policy if exists "temple meals: your own" on public.temple_meals;
create policy "temple meals: your own" on public.temple_meals for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.temple_meals to authenticated;

-- Live updates: a meal logged on the phone shows on the computer at once.
do $$
begin
  begin
    alter publication supabase_realtime add table public.temple_meals;
  exception when others then null; -- already added, or no realtime here
  end;
end
$$;
