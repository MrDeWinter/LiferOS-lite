-- Keys that follow each person's account (every key a person adds, under the admin's
-- switch, done safely).
--
-- liferos_options: this LiferOS's own switches, one row. keys_online is off until the owner turns it on in Settings →
-- Online setup, and only liferos_set_keys_online changes it. Turning it off deletes every vault (each device keeps
-- its own copies of its keys, as before).
--
-- liferos_vaults: one row per person, theirs alone. It holds only sealed text: the person's keys sealed with their own
-- vault key (AES-256-GCM), and that vault key sealed with a key made from their LiferOS password (PBKDF2-SHA256,
-- 600,000 rounds). Neither the password nor the vault key ever reaches the database, so nobody who can read it (the
-- owner, Supabase, a backup) can open anyone's keys. The checks below refuse anything that isn't shaped like sealed
-- text, so a mistake can never store keys readable here. Safe to run again.

create table if not exists public.liferos_options (
  id boolean primary key default true,
  keys_online boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint liferos_options_one check (id)
);
insert into public.liferos_options (id) values (true) on conflict (id) do nothing;

alter table public.liferos_options enable row level security;
drop policy if exists "options: people here read them" on public.liferos_options;
create policy "options: people here read them" on public.liferos_options for select to authenticated
  using (exists (select 1 from public.liferos_people p where p.id = (select auth.uid())));
revoke insert, update, delete on public.liferos_options from anon, authenticated;
grant select on public.liferos_options to authenticated;

create or replace function public.liferos_keys_online() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select o.keys_online from public.liferos_options o where o.id), false)
$$;
revoke execute on function public.liferos_keys_online() from public, anon;
grant execute on function public.liferos_keys_online() to authenticated;

create table if not exists public.liferos_vaults (
  person_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  vault_id text not null,
  lock jsonb not null,
  iv text not null,
  data text not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint liferos_vaults_id check (vault_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  constraint liferos_vaults_sealed check (
    iv ~ '^[A-Za-z0-9+/]{16}$'
    and data ~ '^[A-Za-z0-9+/]+={0,2}$'
    and char_length(data) <= 1000000
  ),
  constraint liferos_vaults_lock check (
    jsonb_typeof(lock) = 'object'
    and lock ->> 'kdf' = 'PBKDF2-SHA256'
    and (lock ->> 'rounds') ~ '^[0-9]{6,8}$'
    and (lock ->> 'rounds')::int >= 600000
    and lock ->> 'salt' ~ '^[A-Za-z0-9+/]{22}==$'
    and lock ->> 'iv' ~ '^[A-Za-z0-9+/]{16}$'
    and lock ->> 'key' ~ '^[A-Za-z0-9+/]{64}$'
    and pg_column_size(lock) <= 1024
  )
);

alter table public.liferos_vaults enable row level security;
drop policy if exists "vaults: see yours" on public.liferos_vaults;
create policy "vaults: see yours" on public.liferos_vaults for select to authenticated
  using (person_id = (select auth.uid()));
drop policy if exists "vaults: make yours" on public.liferos_vaults;
create policy "vaults: make yours" on public.liferos_vaults for insert to authenticated
  with check (person_id = (select auth.uid()) and (select public.liferos_keys_online()));
drop policy if exists "vaults: change yours" on public.liferos_vaults;
create policy "vaults: change yours" on public.liferos_vaults for update to authenticated
  using (person_id = (select auth.uid()))
  with check (person_id = (select auth.uid()) and (select public.liferos_keys_online()));
drop policy if exists "vaults: take yours out" on public.liferos_vaults;
create policy "vaults: take yours out" on public.liferos_vaults for delete to authenticated
  using (person_id = (select auth.uid()));
grant select, insert, update, delete on public.liferos_vaults to authenticated;

-- Each save says which version it replaces, so two devices saving at once never overwrite each other: the second is
-- refused and reads again. The database keeps the time.
create or replace function public.liferos_vaults_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  elsif new.version is distinct from old.version + 1 then
    raise exception 'liferos_vault_stale' using errcode = '40001';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.liferos_vaults_touch() from public, anon, authenticated;
drop trigger if exists liferos_vaults_touch on public.liferos_vaults;
create trigger liferos_vaults_touch before insert or update on public.liferos_vaults for each row execute function public.liferos_vaults_touch();

-- The owner's switch. Off takes every vault out at once.
create or replace function public.liferos_set_keys_online(p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is distinct from public.liferos_owner_id() then
    raise exception 'Only the owner of this LiferOS can change this.' using errcode = '42501';
  end if;
  update public.liferos_options set keys_online = coalesce(p_on, false), updated_at = now() where id;
  if not coalesce(p_on, false) then
    delete from public.liferos_vaults;
  end if;
  return coalesce(p_on, false);
end
$$;
revoke execute on function public.liferos_set_keys_online(boolean) from public, anon;
grant execute on function public.liferos_set_keys_online(boolean) to authenticated;

-- Live: a key added on one device reaches the others while they're open; the switch reaches everyone.
do $$
declare t text;
begin
  foreach t in array array['liferos_vaults', 'liferos_options'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
