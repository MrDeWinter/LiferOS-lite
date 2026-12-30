-- Published sites of worlds (Pages → Worlds, Stage 7, 2026-11-25).
--
-- A site's settings (what's in it, its look) are a world item of kind 'site', synced like the rest of the world. What
-- readers get is a snapshot made in the author's browser when they publish, kept here in world_sites; the world's own
-- rows are never opened to anyone. Its pictures and sounds are copies in the public world-sites bucket at
-- <site id>/<name>, names made from the site's file key, which changes with its password (so an address copied before
-- a new password stops working at the next publish).
--
-- Who publishes: the world's owner and the people they let share it (world_can_share). Readers go through ONE
-- function, world_site_open: the only SECURITY DEFINER function signed-out visitors may run in LiferOS, on purpose
-- (it must check a password against a table nobody can read). It answers with the published snapshot only, never the
-- world's rows, and a password-protected site's snapshot only with its password (or to the world's own members).
-- Passwords are kept as bcrypt hashes in world_site_secrets, which no one can read through the API.
-- Safe to run again.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Sites are world items too (and, from 20261127000000, languages: listed here as well so the setup runs again over them).
alter table public.world_items drop constraint if exists world_items_kind_check;
alter table public.world_items add constraint world_items_kind_check check (kind in ('card', 'map', 'timeline', 'tree', 'canvas', 'story', 'chapter', 'site', 'language', 'journey'));

create table if not exists public.world_sites (
  id text primary key,
  world_id text not null references public.world_spaces (id) on delete cascade,
  address text not null unique,
  file_key text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  has_password boolean not null default false,
  snapshot jsonb,
  published_at timestamptz,
  previous jsonb,
  previous_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint world_sites_address check (address ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  constraint world_sites_size check (coalesce(pg_column_size(snapshot), 0) <= 4194304 and coalesce(pg_column_size(previous), 0) <= 4194304)
);
create index if not exists world_sites_world on public.world_sites (world_id);

create table if not exists public.world_site_secrets (
  site_id text primary key references public.world_sites (id) on delete cascade,
  hash text not null
);

alter table public.world_sites enable row level security;
alter table public.world_site_secrets enable row level security;
revoke all on public.world_site_secrets from anon, authenticated;
revoke insert, update, delete on public.world_sites from anon, authenticated;
grant select on public.world_sites to authenticated;

drop policy if exists "world sites: who publishes sees" on public.world_sites;
create policy "world sites: who publishes sees" on public.world_sites for select to authenticated using (public.world_can_share(world_id));

-- ---- Publishing (the owner and the world's sharers) ----------------------------------------------------------------

create or replace function public.world_site_world(sid text) returns text
language sql stable security definer set search_path = '' as $$
  select s.world_id from public.world_sites s where s.id = sid
$$;

create or replace function public.world_site_reserved(addr text) returns boolean
language sql immutable set search_path = '' as $$
  select addr in ('www', 'api', 'admin', 'liferos', 'assets', 'login', 'help', 'about', 'new', 'preview')
$$;

-- Takes (or keeps) an address for a site before anything is published, and answers its file key.
create or replace function public.world_site_claim(sid text, wid text, addr text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.world_sites;
begin
  if not public.world_can_share(wid) then
    raise exception 'Only the world''s owner, and the people they let share it, can publish it.';
  end if;
  if addr is null or addr !~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$' or public.world_site_reserved(addr) then
    raise exception 'That address can''t be used: 3 to 48 lower-case letters, digits and dashes.';
  end if;
  if exists (select 1 from public.world_sites s where s.id = sid and s.world_id <> wid) then
    raise exception 'That site belongs to another world.';
  end if;
  if exists (select 1 from public.world_sites s where s.address = addr and s.id <> sid) then
    raise exception 'That address is taken: try another.';
  end if;
  insert into public.world_sites (id, world_id, address) values (sid, wid, addr)
    on conflict (id) do update set address = excluded.address, updated_at = now()
    returning * into r;
  return jsonb_build_object('fileKey', r.file_key, 'hasPassword', r.has_password, 'publishedAt', r.published_at, 'previousAt', r.previous_at);
end
$$;

-- Sets or clears a site's password (at least 4 characters) and gives it a new file key, which it answers.
create or replace function public.world_site_set_password(sid text, pass text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if not public.world_can_share(public.world_site_world(sid)) then
    raise exception 'Only the world''s owner, and the people they let share it, can change its sites.';
  end if;
  if coalesce(pass, '') = '' then
    delete from public.world_site_secrets where site_id = sid;
    update public.world_sites set has_password = false, file_key = k, updated_at = now() where id = sid;
  else
    if length(pass) < 4 or length(pass) > 200 then
      raise exception 'A password is 4 to 200 characters.';
    end if;
    insert into public.world_site_secrets (site_id, hash) values (sid, extensions.crypt(pass, extensions.gen_salt('bf', 8)))
      on conflict (site_id) do update set hash = excluded.hash;
    update public.world_sites set has_password = true, file_key = k, updated_at = now() where id = sid;
  end if;
  return k;
end
$$;

-- Puts a new snapshot up; the one before is kept, to go back to.
create or replace function public.world_site_publish(sid text, snap jsonb) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  at timestamptz := now();
begin
  if not public.world_can_share(public.world_site_world(sid)) then
    raise exception 'Only the world''s owner, and the people they let share it, can publish it.';
  end if;
  if jsonb_typeof(snap) <> 'object' or snap ->> 'v' is distinct from '1' then
    raise exception 'That isn''t a site LiferOS can publish.';
  end if;
  update public.world_sites
     set previous = coalesce(snapshot, previous), previous_at = case when snapshot is null then previous_at else published_at end,
         snapshot = snap, published_at = at, updated_at = at
   where id = sid;
  return at;
end
$$;

-- Back to the snapshot before (the newer one is kept, so going back twice comes forward again).
create or replace function public.world_site_rollback(sid text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  r public.world_sites;
begin
  if not public.world_can_share(public.world_site_world(sid)) then
    raise exception 'Only the world''s owner, and the people they let share it, can change its sites.';
  end if;
  select * into r from public.world_sites where id = sid;
  if r.previous is null then
    raise exception 'There''s no earlier version of this site to go back to.';
  end if;
  update public.world_sites set snapshot = r.previous, published_at = r.previous_at, previous = r.snapshot, previous_at = r.published_at, updated_at = now() where id = sid;
  return r.previous_at;
end
$$;

-- Takes a site down (its address stays the site's; the last snapshot is kept to put back up).
create or replace function public.world_site_unpublish(sid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.world_can_share(public.world_site_world(sid)) then
    raise exception 'Only the world''s owner, and the people they let share it, can change its sites.';
  end if;
  update public.world_sites
     set previous = coalesce(snapshot, previous), previous_at = case when snapshot is null then previous_at else published_at end,
         snapshot = null, published_at = null, updated_at = now()
   where id = sid;
end
$$;

-- Deletes a site's published copy and frees its address (its files are deleted by the page first).
create or replace function public.world_site_remove(sid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.world_sites where id = sid) then
    return;
  end if;
  if not public.world_can_share(public.world_site_world(sid)) then
    raise exception 'Only the world''s owner, and the people they let share it, can change its sites.';
  end if;
  delete from public.world_sites where id = sid;
end
$$;

revoke execute on function public.world_site_world(text), public.world_site_reserved(text), public.world_site_claim(text, text, text), public.world_site_set_password(text, text),
  public.world_site_publish(text, jsonb), public.world_site_rollback(text), public.world_site_unpublish(text), public.world_site_remove(text) from public, anon;
grant execute on function public.world_site_world(text), public.world_site_reserved(text), public.world_site_claim(text, text, text), public.world_site_set_password(text, text),
  public.world_site_publish(text, jsonb), public.world_site_rollback(text), public.world_site_unpublish(text), public.world_site_remove(text) to authenticated;

-- ---- Reading (anyone with the address) -----------------------------------------------------------------------------

-- The one door readers have. Answers {status: 'ok', snapshot, publishedAt} or {status: 'missing' | 'password' | 'wrong'}.
create or replace function public.world_site_open(addr text, pass text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.world_sites;
  h text;
begin
  select * into r from public.world_sites where address = lower(coalesce(addr, ''));
  if r.id is null or r.snapshot is null then
    return jsonb_build_object('status', 'missing');
  end if;
  if r.has_password and not public.world_can_view(r.world_id) then
    if coalesce(pass, '') = '' then
      return jsonb_build_object('status', 'password', 'name', r.snapshot -> 'site' ->> 'name');
    end if;
    select s.hash into h from public.world_site_secrets s where s.site_id = r.id;
    if h is null or extensions.crypt(pass, h) <> h then
      return jsonb_build_object('status', 'wrong', 'name', r.snapshot -> 'site' ->> 'name');
    end if;
  end if;
  return jsonb_build_object('status', 'ok', 'site', r.id, 'snapshot', r.snapshot, 'publishedAt', r.published_at);
end
$$;

revoke execute on function public.world_site_open(text, text) from public;
grant execute on function public.world_site_open(text, text) to anon, authenticated;

-- ---- The published files ---------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('world-sites', 'world-sites', true, 10485760)
on conflict (id) do update set public = true, file_size_limit = 10485760;

drop policy if exists "world site files: see" on storage.objects;
create policy "world site files: see" on storage.objects for select to authenticated
  using (bucket_id = 'world-sites' and public.world_can_share(public.world_site_world((storage.foldername(name))[1])));
drop policy if exists "world site files: add" on storage.objects;
create policy "world site files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'world-sites' and public.world_can_share(public.world_site_world((storage.foldername(name))[1])));
drop policy if exists "world site files: replace" on storage.objects;
create policy "world site files: replace" on storage.objects for update to authenticated
  using (bucket_id = 'world-sites' and public.world_can_share(public.world_site_world((storage.foldername(name))[1])))
  with check (bucket_id = 'world-sites' and public.world_can_share(public.world_site_world((storage.foldername(name))[1])));
drop policy if exists "world site files: delete" on storage.objects;
create policy "world site files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'world-sites' and public.world_can_share(public.world_site_world((storage.foldername(name))[1])));
