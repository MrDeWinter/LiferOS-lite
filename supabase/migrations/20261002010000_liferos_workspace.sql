-- The Workspace online: pages, notebooks, boards and Academy progress.
--
-- Private until shared, like the CRM: a page or notebook belongs to the person
-- who made it, and only the people it's shared with (in its JSON's sharedWith)
-- see it; editors change it, viewers only read it. A board follows its own
-- sharing: shared boards are seen by their collaborators, admins may change who
-- they are. Academy progress is each person's own.
--
-- Lean by design (Supabase's free tier): one row per item holding its JSON, the
-- few columns the rules need (filled in by triggers), and a size limit per row.

-- An id that is an account id, or null (boards also hold a sample teammate).
create or replace function public.ws_uuid(value text) returns uuid
language sql immutable set search_path = '' as $$
  select case when value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then value::uuid end
$$;

create table if not exists public.ws_notebooks (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null default '{}',
  editor_ids uuid[] not null default '{}',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint ws_notebooks_size check (pg_column_size(data) <= 65536)
);

create table if not exists public.ws_documents (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null default '{}',
  editor_ids uuid[] not null default '{}',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  -- Covers and pictures are shrunk before they're saved; this keeps any one page in bounds.
  constraint ws_documents_size check (pg_column_size(data) <= 4194304)
);

create table if not exists public.ws_boards (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null default '{}',
  editor_ids uuid[] not null default '{}',
  sharer_ids uuid[] not null default '{}',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint ws_boards_size check (pg_column_size(data) <= 4194304)
);

create table if not exists public.ws_progress (
  person_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint ws_progress_size check (pg_column_size(data) <= 65536)
);

create index if not exists ws_documents_owner on public.ws_documents (owner_id);
create index if not exists ws_documents_members on public.ws_documents using gin (member_ids);
create index if not exists ws_notebooks_members on public.ws_notebooks using gin (member_ids);
create index if not exists ws_boards_members on public.ws_boards using gin (member_ids);

-- ---- Columns filled in from the JSON ------------------------------------------------

-- Pages and notebooks: ownerId, and sharedWith [{ personId, role: 'viewer' | 'editor' }].
create or replace function public.ws_pages_fill() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.owner_id := public.ws_uuid(new.data ->> 'ownerId');
  if new.owner_id is null then
    raise exception 'A page or notebook needs its owner.';
  end if;
  new.member_ids := coalesce((
    select array_agg(distinct public.ws_uuid(m ->> 'personId'))
    from jsonb_array_elements(coalesce(new.data -> 'sharedWith', '[]'::jsonb)) m
    where public.ws_uuid(m ->> 'personId') is not null and public.ws_uuid(m ->> 'personId') <> new.owner_id), '{}');
  new.editor_ids := coalesce((
    select array_agg(distinct public.ws_uuid(m ->> 'personId'))
    from jsonb_array_elements(coalesce(new.data -> 'sharedWith', '[]'::jsonb)) m
    where m ->> 'role' = 'editor' and public.ws_uuid(m ->> 'personId') is not null and public.ws_uuid(m ->> 'personId') <> new.owner_id), '{}');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then
      raise exception 'Who owns a page can''t be changed.';
    end if;
    -- (ws_leave marks its own change: someone taking only themselves off.)
    if (new.member_ids, new.editor_ids) is distinct from (old.member_ids, old.editor_ids) and auth.uid() is distinct from old.owner_id
       and not (coalesce(current_setting('liferos.leaving', true), '') = auth.uid()::text
                and (new.member_ids, new.editor_ids) = (array_remove(old.member_ids, auth.uid()), array_remove(old.editor_ids, auth.uid()))) then
      raise exception 'Only the owner can change who this is shared with.';
    end if;
  end if;
  return new;
end
$$;

-- Boards: ownerId, isShared, collaborators [{ id, role: 'admin' | 'editor' | 'viewer' }].
create or replace function public.ws_boards_fill() returns trigger
language plpgsql set search_path = '' as $$
declare
  shared boolean := coalesce((new.data ->> 'isShared')::boolean, false);
begin
  new.owner_id := public.ws_uuid(new.data ->> 'ownerId');
  if new.owner_id is null then
    raise exception 'A board needs its owner.';
  end if;
  new.member_ids := case when shared then coalesce((
    select array_agg(distinct public.ws_uuid(c ->> 'id'))
    from jsonb_array_elements(coalesce(new.data -> 'collaborators', '[]'::jsonb)) c
    where public.ws_uuid(c ->> 'id') is not null and public.ws_uuid(c ->> 'id') <> new.owner_id), '{}') else '{}' end;
  new.editor_ids := case when shared then coalesce((
    select array_agg(distinct public.ws_uuid(c ->> 'id'))
    from jsonb_array_elements(coalesce(new.data -> 'collaborators', '[]'::jsonb)) c
    where c ->> 'role' in ('admin', 'editor') and public.ws_uuid(c ->> 'id') is not null and public.ws_uuid(c ->> 'id') <> new.owner_id), '{}') else '{}' end;
  new.sharer_ids := case when shared then coalesce((
    select array_agg(distinct public.ws_uuid(c ->> 'id'))
    from jsonb_array_elements(coalesce(new.data -> 'collaborators', '[]'::jsonb)) c
    where c ->> 'role' = 'admin' and public.ws_uuid(c ->> 'id') is not null and public.ws_uuid(c ->> 'id') <> new.owner_id), '{}') else '{}' end;
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then
      raise exception 'Who owns a board can''t be changed.';
    end if;
    if (new.member_ids, new.editor_ids, new.sharer_ids) is distinct from (old.member_ids, old.editor_ids, old.sharer_ids)
       and auth.uid() is distinct from old.owner_id and not (auth.uid() = any (old.sharer_ids))
       and not (coalesce(current_setting('liferos.leaving', true), '') = auth.uid()::text
                and (new.member_ids, new.editor_ids, new.sharer_ids)
                    = (array_remove(old.member_ids, auth.uid()), array_remove(old.editor_ids, auth.uid()), array_remove(old.sharer_ids, auth.uid()))) then
      raise exception 'Only the board''s owner and admins can change who it''s shared with.';
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists ws_documents_fill on public.ws_documents;
create trigger ws_documents_fill before insert or update on public.ws_documents for each row execute function public.ws_pages_fill();
drop trigger if exists ws_notebooks_fill on public.ws_notebooks;
create trigger ws_notebooks_fill before insert or update on public.ws_notebooks for each row execute function public.ws_pages_fill();
drop trigger if exists ws_boards_fill on public.ws_boards;
create trigger ws_boards_fill before insert or update on public.ws_boards for each row execute function public.ws_boards_fill();
drop trigger if exists ws_progress_touch on public.ws_progress;
create trigger ws_progress_touch before insert or update on public.ws_progress for each row execute function public.crm_touch();

-- ---- Leaving something shared with you -------------------------------------------------

-- Only an owner deletes, and a viewer can't change the row, so taking a page, notebook or
-- board out of your own list takes you off its sharing instead. The owner keeps it.
create or replace function public.ws_leave(tbl text, item_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('liferos.leaving', auth.uid()::text, true);
  if tbl in ('ws_documents', 'ws_notebooks') then
    execute format(
      'update public.%I set data = jsonb_set(data, ''{sharedWith}'', coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(data -> ''sharedWith'', ''[]''::jsonb)) m'
      ' where public.ws_uuid(m ->> ''personId'') is distinct from auth.uid()), ''[]''::jsonb)) where id = $1 and auth.uid() = any (member_ids)', tbl)
      using item_id;
  elsif tbl = 'ws_boards' then
    update public.ws_boards
       set data = jsonb_set(data, '{collaborators}', coalesce((select jsonb_agg(c) from jsonb_array_elements(coalesce(data -> 'collaborators', '[]'::jsonb)) c
                                                               where public.ws_uuid(c ->> 'id') is distinct from auth.uid()), '[]'::jsonb))
     where id = item_id and auth.uid() = any (member_ids);
  else
    raise exception 'Nothing to leave in %.', tbl;
  end if;
  perform set_config('liferos.leaving', '', true);
end
$$;

-- ---- Who may do what -------------------------------------------------------------------

alter table public.ws_notebooks enable row level security;
alter table public.ws_documents enable row level security;
alter table public.ws_boards enable row level security;
alter table public.ws_progress enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ws_notebooks', 'ws_documents', 'ws_boards'] loop
    execute format('drop policy if exists "see" on public.%I', t);
    execute format('create policy "see" on public.%I for select to authenticated using (owner_id = (select auth.uid()) or (select auth.uid()) = any (member_ids))', t);
    execute format('drop policy if exists "make your own" on public.%I', t);
    execute format('create policy "make your own" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
    execute format('drop policy if exists "owner and editors change" on public.%I', t);
    execute format('create policy "owner and editors change" on public.%I for update to authenticated using (owner_id = (select auth.uid()) or (select auth.uid()) = any (editor_ids)) with check (owner_id = (select auth.uid()) or (select auth.uid()) = any (editor_ids))', t);
    execute format('drop policy if exists "owner deletes" on public.%I', t);
    execute format('create policy "owner deletes" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))', t);
  end loop;
end
$$;

drop policy if exists "your own progress" on public.ws_progress;
create policy "your own progress" on public.ws_progress for all to authenticated using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.ws_notebooks, public.ws_documents, public.ws_boards, public.ws_progress to authenticated;
-- New functions are callable by everyone (PUBLIC, so also signed-out visitors) unless taken back.
revoke execute on function public.ws_leave(text, text) from public, anon;
grant execute on function public.ws_leave(text, text) to authenticated;

-- ---- Live updates -------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['ws_notebooks', 'ws_documents', 'ws_boards', 'ws_progress'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
