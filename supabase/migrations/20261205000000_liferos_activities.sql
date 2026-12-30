-- Runs, walks, hikes and rides in the Temple: each activity's track (its route and
-- second-by-second times, heart rate, cadence, power and altitude, about 35 KB an hour) as one row, readable only by its
-- person (routes online, private). The activity's summary rides in its workout
-- (temple_workouts); shoes and bikes are Temple items of kind 'gear'. Safe to run again.

-- Items now also hold the person's gear.
alter table public.temple_items drop constraint if exists temple_items_kind_check;
alter table public.temple_items add constraint temple_items_kind_check check (kind in ('quest', 'habit', 'vice', 'goal', 'deck', 'ritual', 'body', 'routine', 'exercise', 'training', 'food', 'mealplan', 'gear'));

create table if not exists public.temple_tracks (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  -- A day and a half of points at one a second fits; anything bigger isn't a track.
  constraint temple_tracks_size check (pg_column_size(data) <= 4194304)
);
create index if not exists temple_tracks_person_start on public.temple_tracks (person_id, started_at);

drop trigger if exists temple_tracks_touch on public.temple_tracks;
create trigger temple_tracks_touch before insert or update on public.temple_tracks for each row execute function public.crm_touch();

alter table public.temple_tracks enable row level security;

-- A person's routes are theirs alone (sharing, if they ever switch it on, works through its own table: Stage 4).
drop policy if exists "temple tracks: your own" on public.temple_tracks;
create policy "temple tracks: your own" on public.temple_tracks for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.temple_tracks to authenticated;
