-- Worlds (Pages → Worlds, 2026-11-23): story worlds, shared the way CRM spaces are.
--
-- world_spaces: one row per world. Its JSON says who owns it and its members ({ personId, role: 'viewer' | 'editor' |
-- 'admin' }); the columns the rules need are filled in from it. The world's card types live in the JSON too.
-- world_items: one row per card (later also per map, timeline, tree, canvas, story and chapter), 512 KB at most.
--
-- Private until shared: the owner and members see a world and its items; viewers only read; editors (and admins)
-- change; the owner and admins share; only the owner deletes a world. world_leave takes only yourself off.
-- Safe to run again.

create table if not exists public.world_spaces (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null default '{}',
  editor_ids uuid[] not null default '{}',
  sharer_ids uuid[] not null default '{}',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint world_spaces_size check (pg_column_size(data) <= 262144)
);

create table if not exists public.world_items (
  id text primary key,
  world_id text not null references public.world_spaces (id) on delete cascade,
  kind text not null default 'card' check (kind in ('card', 'map', 'timeline', 'tree', 'canvas', 'story', 'chapter')),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint world_items_size check (pg_column_size(data) <= 524288)
);

create index if not exists world_items_world on public.world_items (world_id, updated_at);

-- ---- Columns filled in from the JSON ------------------------------------------------

create or replace function public.world_spaces_fill() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.owner_id := public.ws_uuid(new.data ->> 'ownerId');
  new.member_ids := coalesce((select array_agg(public.ws_uuid(m ->> 'personId')) from jsonb_array_elements(coalesce(new.data -> 'members', '[]'::jsonb)) m where public.ws_uuid(m ->> 'personId') is not null), '{}');
  new.editor_ids := coalesce((select array_agg(public.ws_uuid(m ->> 'personId')) from jsonb_array_elements(coalesce(new.data -> 'members', '[]'::jsonb)) m where m ->> 'role' in ('editor', 'admin') and public.ws_uuid(m ->> 'personId') is not null), '{}');
  new.sharer_ids := coalesce((select array_agg(public.ws_uuid(m ->> 'personId')) from jsonb_array_elements(coalesce(new.data -> 'members', '[]'::jsonb)) m where m ->> 'role' = 'admin' and public.ws_uuid(m ->> 'personId') is not null), '{}');
  new.updated_at := now();
  if new.owner_id is null then
    raise exception 'A world needs its owner.';
  end if;
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then
      raise exception 'A world''s owner can''t be changed.';
    end if;
    -- Who's in a world is for the owner and the people they let share. (world_leave marks its own change: a member
    -- taking only themselves out.)
    if (new.member_ids, new.editor_ids, new.sharer_ids) is distinct from (old.member_ids, old.editor_ids, old.sharer_ids)
       and not public.world_can_share(old.id)
       and not (coalesce(current_setting('liferos.leaving', true), '') = (select auth.uid())::text
                and new.member_ids = array_remove(old.member_ids, (select auth.uid()))) then
      raise exception 'Only the owner can change who this world is shared with.';
    end if;
  end if;
  return new;
end
$$;

create or replace function public.world_items_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.kind := coalesce(nullif(new.data ->> 'kind', ''), 'card');
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if tg_op = 'UPDATE' and new.world_id <> old.world_id then
    raise exception 'An item can''t move to another world.';
  end if;
  return new;
end
$$;

drop trigger if exists world_spaces_fill on public.world_spaces;
create trigger world_spaces_fill before insert or update on public.world_spaces for each row execute function public.world_spaces_fill();
drop trigger if exists world_items_touch on public.world_items;
create trigger world_items_touch before insert or update on public.world_items for each row execute function public.world_items_touch();

-- ---- Who may do what ----------------------------------------------------------------

create or replace function public.world_can_view(wid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.world_spaces s where s.id = wid and (s.owner_id = (select auth.uid()) or (select auth.uid()) = any (s.member_ids)))
$$;

create or replace function public.world_can_edit(wid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.world_spaces s where s.id = wid and (s.owner_id = (select auth.uid()) or (select auth.uid()) = any (s.editor_ids)))
$$;

create or replace function public.world_can_share(wid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.world_spaces s where s.id = wid and (s.owner_id = (select auth.uid()) or (select auth.uid()) = any (s.sharer_ids)))
$$;

-- Leaving a world someone shared with you (a viewer can't change the world's row).
create or replace function public.world_leave(wid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('liferos.leaving', (select auth.uid())::text, true);
  update public.world_spaces
     set data = jsonb_set(data, '{members}', coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(data -> 'members', '[]'::jsonb)) m where public.ws_uuid(m ->> 'personId') is distinct from (select auth.uid())), '[]'::jsonb))
   where id = wid and (select auth.uid()) = any (member_ids);
  perform set_config('liferos.leaving', '', true);
end
$$;

revoke execute on function public.world_can_view(text), public.world_can_edit(text), public.world_can_share(text), public.world_leave(text) from public, anon;
grant execute on function public.world_can_view(text), public.world_can_edit(text), public.world_can_share(text), public.world_leave(text) to authenticated;

alter table public.world_spaces enable row level security;
alter table public.world_items enable row level security;

drop policy if exists "worlds: see" on public.world_spaces;
create policy "worlds: see" on public.world_spaces for select to authenticated
  using (owner_id = (select auth.uid()) or (select auth.uid()) = any (member_ids));
drop policy if exists "worlds: create your own" on public.world_spaces;
create policy "worlds: create your own" on public.world_spaces for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "worlds: editors change" on public.world_spaces;
create policy "worlds: editors change" on public.world_spaces for update to authenticated
  using (public.world_can_edit(id) or public.world_can_share(id)) with check (public.world_can_edit(id) or public.world_can_share(id));
drop policy if exists "worlds: owner deletes" on public.world_spaces;
create policy "worlds: owner deletes" on public.world_spaces for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "world items: see" on public.world_items;
create policy "world items: see" on public.world_items for select to authenticated using (public.world_can_view(world_id));
drop policy if exists "world items: editors add" on public.world_items;
create policy "world items: editors add" on public.world_items for insert to authenticated with check (public.world_can_edit(world_id));
drop policy if exists "world items: editors change" on public.world_items;
create policy "world items: editors change" on public.world_items for update to authenticated using (public.world_can_edit(world_id)) with check (public.world_can_edit(world_id));
drop policy if exists "world items: editors delete" on public.world_items;
create policy "world items: editors delete" on public.world_items for delete to authenticated using (public.world_can_edit(world_id));

grant select, insert, update, delete on public.world_spaces, public.world_items to authenticated;

-- Live changes for the windows that have a world open (realtime follows the same rules).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.world_spaces;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.world_items;
    exception when duplicate_object then null;
    end;
  end if;
end
$$;
