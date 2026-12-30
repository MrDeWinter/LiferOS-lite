-- Sharing runs, walks, hikes and rides between the people in this LiferOS, opt-in for
-- each person. Crossed paths: each person who switches it on keeps coarse where-and-when marks of their activities (a
-- 100 m square and a minute, never inside their privacy zones, for 30 days) that nobody else can read; the database
-- compares them (activity_marks_publish) and writes each pair who met a crossing of their own, with the minute and
-- the square they met in, a place both of them were. The shared heatmap: the routes (zones taken out) of the people
-- who switched it on, readable only by the others who switched it on too. Nobody ever reads anyone's route itself
-- (temple_tracks stays private). Safe to run again.

-- Who shares what. Everyone in this LiferOS may see who shares (the heatmap names whose routes it shows); each person
-- changes only their own.
create table if not exists public.activity_sharing (
  person_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  crossed boolean not null default false,
  heatmap boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.activity_sharing enable row level security;
drop policy if exists "activity sharing: who shares" on public.activity_sharing;
create policy "activity sharing: who shares" on public.activity_sharing for select to authenticated using (true);
drop policy if exists "activity sharing: your own (add)" on public.activity_sharing;
create policy "activity sharing: your own (add)" on public.activity_sharing for insert to authenticated with check (person_id = (select auth.uid()));
drop policy if exists "activity sharing: your own (change)" on public.activity_sharing;
create policy "activity sharing: your own (change)" on public.activity_sharing for update to authenticated using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
drop policy if exists "activity sharing: your own (remove)" on public.activity_sharing;
create policy "activity sharing: your own (remove)" on public.activity_sharing for delete to authenticated using (person_id = (select auth.uid()));
grant select, insert, update, delete on public.activity_sharing to authenticated;

-- The marks: your own only. They're written and compared through activity_marks_publish.
create table if not exists public.activity_marks (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id text not null check (length(activity_id) <= 120),
  minute integer not null,
  band smallint not null,
  ix integer not null,
  iy integer not null,
  primary key (person_id, activity_id, minute, band, ix, iy)
);
create index if not exists activity_marks_minute on public.activity_marks (minute, band);
alter table public.activity_marks enable row level security;
drop policy if exists "activity marks: your own (read)" on public.activity_marks;
create policy "activity marks: your own (read)" on public.activity_marks for select to authenticated using (person_id = (select auth.uid()));
drop policy if exists "activity marks: your own (remove)" on public.activity_marks;
create policy "activity marks: your own (remove)" on public.activity_marks for delete to authenticated using (person_id = (select auth.uid()));
grant select, delete on public.activity_marks to authenticated;

-- Crossed paths: one row for each person, for each of their activities that met someone (the minute and the square).
create table if not exists public.activity_crossings (
  id bigint generated always as identity primary key,
  person_id uuid not null references auth.users (id) on delete cascade,
  other_id uuid not null references auth.users (id) on delete cascade,
  activity_id text not null,
  at timestamptz not null,
  band smallint not null,
  ix integer not null,
  iy integer not null,
  created_at timestamptz not null default now(),
  unique (person_id, other_id, activity_id)
);
create index if not exists activity_crossings_other on public.activity_crossings (other_id);
alter table public.activity_crossings enable row level security;
drop policy if exists "activity crossings: your own (read)" on public.activity_crossings;
create policy "activity crossings: your own (read)" on public.activity_crossings for select to authenticated using (person_id = (select auth.uid()));
drop policy if exists "activity crossings: your own (remove)" on public.activity_crossings;
create policy "activity crossings: your own (remove)" on public.activity_crossings for delete to authenticated using (person_id = (select auth.uid()));
grant select, delete on public.activity_crossings to authenticated;

-- An activity's marks, kept (its old ones replaced) and compared with everyone else who shares crossed paths: each
-- pair of activities that met (a minute apart at most, in the same or a neighbouring square) gives both people a
-- crossing, at the first minute they met. Answers how many of the caller's crossings this activity made.
create or replace function public.activity_marks_publish(p_activity text, p_marks jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  made integer := 0;
begin
  if me is null then
    raise exception 'Sign in first.';
  end if;
  if not exists (select 1 from public.activity_sharing s where s.person_id = me and s.crossed) then
    raise exception 'Crossed paths is switched off.';
  end if;
  if p_activity is null or length(p_activity) > 120 or jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 20000 then
    raise exception 'Those marks can''t be kept.';
  end if;
  delete from public.activity_marks m where m.person_id = me and m.activity_id = p_activity;
  insert into public.activity_marks (person_id, activity_id, minute, band, ix, iy)
  select me, p_activity, (e ->> 0)::integer, (e ->> 1)::smallint, (e ->> 2)::integer, (e ->> 3)::integer
  from jsonb_array_elements(p_marks) e
  where jsonb_typeof(e) = 'array' and jsonb_array_length(e) = 4
  on conflict do nothing;
  -- Marks older than 30 days go (the caller's own).
  delete from public.activity_marks m where m.person_id = me and m.minute < (extract(epoch from now()) / 60)::integer - 43200;
  with hits as (
    select distinct on (o.person_id, o.activity_id) o.person_id as other, o.activity_id as other_activity, m.minute, m.band, m.ix, m.iy
    from public.activity_marks m
    join public.activity_marks o
      on o.person_id <> me
      and o.minute between m.minute - 1 and m.minute + 1
      and o.band = m.band
      and o.ix between m.ix - 1 and m.ix + 1
      and o.iy between m.iy - 1 and m.iy + 1
    join public.activity_sharing s on s.person_id = o.person_id and s.crossed
    where m.person_id = me and m.activity_id = p_activity
    order by o.person_id, o.activity_id, m.minute
  ),
  theirs as (
    insert into public.activity_crossings (person_id, other_id, activity_id, at, band, ix, iy)
    select h.other, me, h.other_activity, to_timestamp(h.minute * 60), h.band, h.ix, h.iy from hits h
    on conflict (person_id, other_id, activity_id) do nothing
    returning 1
  ),
  mine as (
    insert into public.activity_crossings (person_id, other_id, activity_id, at, band, ix, iy)
    select distinct on (h.other) me, h.other, p_activity, to_timestamp(h.minute * 60), h.band, h.ix, h.iy from hits h order by h.other, h.minute
    on conflict (person_id, other_id, activity_id) do nothing
    returning 1
  )
  select (select count(*) from mine) + 0 * (select count(*) from theirs) into made;
  return made;
end;
$$;
revoke execute on function public.activity_marks_publish(text, jsonb) from public, anon;
grant execute on function public.activity_marks_publish(text, jsonb) to authenticated;

-- The shared heatmap's lines: each activity's route with the person's zones taken out (polylines), readable by the
-- person and, while both of them share the heatmap, by the others who share it.
create table if not exists public.activity_heat (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id text not null check (length(activity_id) <= 120),
  sport text not null check (sport in ('run', 'walk', 'hike', 'ride')),
  day date not null,
  lines jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (person_id, activity_id),
  constraint activity_heat_lines check (jsonb_typeof(lines) = 'array' and pg_column_size(lines) <= 65536)
);
alter table public.activity_heat enable row level security;

-- Whether a person shares the heatmap (security definer: the rules below ask it about someone else's row).
create or replace function public.activity_heat_shared(p_person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.activity_sharing s where s.person_id = p_person and s.heatmap)
$$;
revoke execute on function public.activity_heat_shared(uuid) from public, anon;
grant execute on function public.activity_heat_shared(uuid) to authenticated;

drop policy if exists "activity heat: yours, and theirs while you both share" on public.activity_heat;
create policy "activity heat: yours, and theirs while you both share" on public.activity_heat for select to authenticated
  using (person_id = (select auth.uid()) or (public.activity_heat_shared(person_id) and public.activity_heat_shared((select auth.uid()))));
drop policy if exists "activity heat: your own while you share (add)" on public.activity_heat;
create policy "activity heat: your own while you share (add)" on public.activity_heat for insert to authenticated
  with check (person_id = (select auth.uid()) and public.activity_heat_shared((select auth.uid())));
drop policy if exists "activity heat: your own while you share (change)" on public.activity_heat;
create policy "activity heat: your own while you share (change)" on public.activity_heat for update to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()) and public.activity_heat_shared((select auth.uid())));
drop policy if exists "activity heat: your own (remove)" on public.activity_heat;
create policy "activity heat: your own (remove)" on public.activity_heat for delete to authenticated using (person_id = (select auth.uid()));
grant select, insert, update, delete on public.activity_heat to authenticated;

drop trigger if exists activity_heat_touch on public.activity_heat;
create trigger activity_heat_touch before insert or update on public.activity_heat for each row execute function public.crm_touch();
drop trigger if exists activity_sharing_touch on public.activity_sharing;
create trigger activity_sharing_touch before insert or update on public.activity_sharing for each row execute function public.crm_touch();
