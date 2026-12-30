-- Games together (the Academy's Games, Stage 3, 2026-11-29): the Boss Raid and the Foot Race
-- with other people in this LiferOS. A room is one game: who made it, who's in (one to four), who's invited (four in
-- all), and what everyone shares (the boss or the track, when it started and ends, how it ended). Each player has one
-- row of their own in it with their numbers only (how much they hit or ran and when, what they used): never which
-- entries of their Temple earned them, which stay private to them. Everyone works the game out from those rows the
-- same way. Only the room's people see it; each writes only their own row; the room changes only through the
-- functions below. Safe to run again.

create table if not exists public.game_rooms (
  id text primary key,
  kind text not null,
  created_by uuid not null,
  member_ids uuid[] not null,
  invited_ids uuid[] not null default '{}',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint game_rooms_kind check (kind in ('raid', 'race')),
  constraint game_rooms_people check (
    cardinality(member_ids) between 1 and 4
    and cardinality(member_ids) + cardinality(invited_ids) <= 4
    and not (member_ids && invited_ids)
  ),
  constraint game_rooms_size check (pg_column_size(data) <= 16384)
);

create table if not exists public.game_players (
  room_id text not null references public.game_rooms (id) on delete cascade,
  person_id uuid not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (room_id, person_id),
  constraint game_players_size check (pg_column_size(data) <= 24576)
);

-- Is the signed-in person playing in this room? (The players' rules use it.)
create or replace function public.game_is_member(rid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.game_rooms r where r.id = rid and (select auth.uid()) = any (r.member_ids))
$$;
revoke execute on function public.game_is_member(text) from public, anon;
grant execute on function public.game_is_member(text) to authenticated;

-- Taking an invitation: only before the game starts.
create or replace function public.game_room_join(rid text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r public.game_rooms;
begin
  select * into r from public.game_rooms where id = rid for update;
  if r.id is null or not (me = any (r.invited_ids)) then raise exception 'You aren’t invited to this game.'; end if;
  if r.data ? 'startedAt' then raise exception 'This game has already started.'; end if;
  update public.game_rooms
     set member_ids = array_append(r.member_ids, me), invited_ids = array_remove(r.invited_ids, me), updated_at = now()
   where id = rid;
end
$$;
revoke execute on function public.game_room_join(text) from public, anon;
grant execute on function public.game_room_join(text) to authenticated;

-- Saying no to an invitation, or leaving a game. Before it starts, a player's row goes with them and the person who
-- made it calls it off for everyone; once it's on, what they did stays in it. The last one out takes the room away.
create or replace function public.game_room_leave(rid text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r public.game_rooms; started boolean;
begin
  select * into r from public.game_rooms where id = rid for update;
  if r.id is null or not (me = any (r.member_ids) or me = any (r.invited_ids)) then return; end if;
  started := r.data ? 'startedAt';
  if me = any (r.invited_ids) then
    update public.game_rooms set invited_ids = array_remove(r.invited_ids, me), updated_at = now() where id = rid;
    return;
  end if;
  if (not started and r.created_by = me) or cardinality(r.member_ids) <= 1 then
    delete from public.game_rooms where id = rid;
    return;
  end if;
  if not started then delete from public.game_players where room_id = rid and person_id = me; end if;
  update public.game_rooms set member_ids = array_remove(r.member_ids, me), updated_at = now() where id = rid;
end
$$;
revoke execute on function public.game_room_leave(text) from public, anon;
grant execute on function public.game_room_leave(text) to authenticated;

-- Inviting more people in this LiferOS, before the game starts (four in all).
create or replace function public.game_room_invite(rid text, people uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r public.game_rooms; adding uuid[];
begin
  select * into r from public.game_rooms where id = rid for update;
  if r.id is null or not (me = any (r.member_ids)) then raise exception 'You aren’t in this game.'; end if;
  if r.data ? 'startedAt' then raise exception 'This game has already started.'; end if;
  select coalesce(array_agg(distinct p), '{}') into adding from unnest(people) p
   where p in (select x.id from public.liferos_people x) and not (p = any (r.member_ids)) and not (p = any (r.invited_ids));
  if cardinality(r.member_ids) + cardinality(r.invited_ids) + cardinality(adding) > 4 then raise exception 'A game is four people at most.'; end if;
  update public.game_rooms set invited_ids = r.invited_ids || adding, updated_at = now() where id = rid;
end
$$;
revoke execute on function public.game_room_invite(text, uuid[]) from public, anon;
grant execute on function public.game_room_invite(text, uuid[]) to authenticated;

-- Starting it: the person who made it, with at least two in. The clock is the database's, so everyone shares it;
-- invitations nobody took go. A game lasts one to seven days.
create or replace function public.game_room_start(rid text, days integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r public.game_rooms; at bigint := floor(extract(epoch from now()) * 1000); changed jsonb;
begin
  select * into r from public.game_rooms where id = rid for update;
  if r.id is null or r.created_by <> me then raise exception 'Only the person who set up the game starts it.'; end if;
  if r.data ? 'startedAt' then return r.data; end if;
  if cardinality(r.member_ids) < 2 then raise exception 'A game together needs someone else in it first.'; end if;
  if days is null or days < 1 or days > 7 then raise exception 'A game lasts one to seven days.'; end if;
  changed := r.data || jsonb_build_object('startedAt', at, 'endsAt', at + days::bigint * 86400000);
  update public.game_rooms set data = changed, invited_ids = '{}', updated_at = now() where id = rid;
  return changed;
end
$$;
revoke execute on function public.game_room_start(text, integer) from public, anon;
grant execute on function public.game_room_start(text, integer) to authenticated;

-- How it ended, written once by whoever saw it first (everyone works it out the same way from the players' rows).
create or replace function public.game_room_settle(rid text, ended jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r public.game_rooms; changed jsonb;
begin
  select * into r from public.game_rooms where id = rid for update;
  if r.id is null or not (me = any (r.member_ids)) then raise exception 'You aren’t in this game.'; end if;
  if not (r.data ? 'startedAt') then raise exception 'This game hasn’t started.'; end if;
  if r.data ? 'ended' then return r.data; end if;
  if jsonb_typeof(ended) <> 'object' or pg_column_size(ended) > 2048 then raise exception 'That isn’t how a game ends.'; end if;
  changed := r.data || jsonb_build_object('ended', ended);
  update public.game_rooms set data = changed, updated_at = now() where id = rid;
  return changed;
end
$$;
revoke execute on function public.game_room_settle(text, jsonb) from public, anon;
grant execute on function public.game_room_settle(text, jsonb) to authenticated;

alter table public.game_rooms enable row level security;
alter table public.game_players enable row level security;

-- Rooms: its players and the people invited see it. You set one up in your own name with people in this LiferOS,
-- not yet started; the person who set it up may delete it.
drop policy if exists "game rooms: players and invited see" on public.game_rooms;
create policy "game rooms: players and invited see" on public.game_rooms for select to authenticated
  using ((select auth.uid()) = any (member_ids) or (select auth.uid()) = any (invited_ids));
drop policy if exists "game rooms: set up with people here" on public.game_rooms;
create policy "game rooms: set up with people here" on public.game_rooms for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and member_ids = array[(select auth.uid())]
    and not exists (select 1 from unnest(invited_ids) m where m not in (select p.id from public.liferos_people p))
    and not (data ? 'startedAt') and not (data ? 'ended')
  );
drop policy if exists "game rooms: who set it up deletes it" on public.game_rooms;
create policy "game rooms: who set it up deletes it" on public.game_rooms for delete to authenticated
  using (created_by = (select auth.uid()));

-- Players: the room's players see everyone's numbers; each writes and takes away only their own row.
drop policy if exists "game players: the room sees" on public.game_players;
create policy "game players: the room sees" on public.game_players for select to authenticated
  using (public.game_is_member(room_id));
drop policy if exists "game players: add your own" on public.game_players;
create policy "game players: add your own" on public.game_players for insert to authenticated
  with check (person_id = (select auth.uid()) and public.game_is_member(room_id));
drop policy if exists "game players: change your own" on public.game_players;
create policy "game players: change your own" on public.game_players for update to authenticated
  using (person_id = (select auth.uid()))
  with check (person_id = (select auth.uid()) and public.game_is_member(room_id));
drop policy if exists "game players: take yours away" on public.game_players;
create policy "game players: take yours away" on public.game_players for delete to authenticated
  using (person_id = (select auth.uid()));

grant select, insert, delete on public.game_rooms to authenticated;
grant select, insert, update, delete on public.game_players to authenticated;

-- Live updates: what the others did arrives as they do it.
do $$
declare t text;
begin
  foreach t in array array['game_rooms', 'game_players'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
