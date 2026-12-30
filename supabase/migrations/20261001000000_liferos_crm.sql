-- LiferOS on Supabase: its people, the CRM, and the CRM's files.
--
-- Private until shared. Every CRM row belongs to a space, and row-level
-- security lets only that space's owner and members see it. Members who can
-- only view may still comment; only editors change things; only the owner
-- (and people they let share) change who else is in. Nobody else — not even
-- other people in the same LiferOS — can read a space they weren't added to.
--
-- Lean by design (Supabase's free tier): each CRM item is one row holding its
-- JSON, plus the few columns the rules and indexes need, filled in by
-- triggers. Unique keys keep one row per company, person and job posting.

-- ---- People ---------------------------------------------------------------------

create table if not exists public.liferos_people (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null default '',
  avatar text not null default '',
  created_at timestamptz not null default now()
);

-- Emails the owner invited. The first account to sign up owns this LiferOS;
-- after that only invited emails can create an account, four people at most.
create table if not exists public.liferos_allowed_emails (
  email text primary key,
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now()
);

create or replace function public.liferos_owner_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.liferos_people order by created_at, id limit 1
$$;

create or replace function public.liferos_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  people_count int;
begin
  select count(*) into people_count from public.liferos_people;
  if people_count >= 4 then
    raise exception 'This LiferOS already has four people.';
  end if;
  if people_count > 0 and not exists (select 1 from public.liferos_allowed_emails a where lower(a.email) = lower(new.email)) then
    raise exception 'This LiferOS is invite-only. Ask its owner to add your email.';
  end if;
  insert into public.liferos_people (id, email, name)
  values (new.id, lower(new.email), coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)));
  return new;
end
$$;

drop trigger if exists liferos_on_signup on auth.users;
create trigger liferos_on_signup after insert on auth.users
  for each row execute function public.liferos_on_signup();

alter table public.liferos_people enable row level security;
alter table public.liferos_allowed_emails enable row level security;

-- Everyone in this LiferOS sees who else is in it (names for sharing and mentions).
drop policy if exists "people: everyone here" on public.liferos_people;
create policy "people: everyone here" on public.liferos_people for select to authenticated using (true);
drop policy if exists "people: your own name" on public.liferos_people;
create policy "people: your own name" on public.liferos_people for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "invites: the owner" on public.liferos_allowed_emails;
create policy "invites: the owner" on public.liferos_allowed_emails for all to authenticated
  using (auth.uid() = public.liferos_owner_id()) with check (auth.uid() = public.liferos_owner_id());

-- ---- CRM tables -----------------------------------------------------------------

create table if not exists public.crm_spaces (
  id text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null default '{}',
  editor_ids uuid[] not null default '{}',
  sharer_ids uuid[] not null default '{}',
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.crm_records (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  type text not null,
  -- One row per real thing: a company's domain, a person's email, a job posting.
  dedupe_key text,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create unique index if not exists crm_records_one_per_thing on public.crm_records (space_id, dedupe_key) where dedupe_key is not null;
create index if not exists crm_records_space on public.crm_records (space_id);

create table if not exists public.crm_activities (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  record_id text not null,
  actor_id uuid not null,
  kind text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_activities_record on public.crm_activities (record_id);
create index if not exists crm_activities_space on public.crm_activities (space_id);

create table if not exists public.crm_notes (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_notes_space on public.crm_notes (space_id);

create table if not exists public.crm_tasks (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_tasks_space on public.crm_tasks (space_id);

create table if not exists public.crm_views (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  owner_id uuid not null,
  shared boolean not null default false,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_views_space on public.crm_views (space_id);

create table if not exists public.crm_notifications (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  person_id uuid not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_notifications_person on public.crm_notifications (person_id);

create table if not exists public.crm_files (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  record_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_files_space on public.crm_files (space_id);

-- ---- Columns filled in from the JSON ------------------------------------------------

create or replace function public.crm_spaces_fill() returns trigger
language plpgsql as $$
begin
  new.owner_id := (new.data ->> 'ownerId')::uuid;
  new.member_ids := coalesce((select array_agg((m ->> 'personId')::uuid) from jsonb_array_elements(new.data -> 'members') m), '{}');
  new.editor_ids := coalesce((select array_agg((m ->> 'personId')::uuid) from jsonb_array_elements(new.data -> 'members') m where m ->> 'role' in ('editor', 'admin')), '{}');
  new.sharer_ids := coalesce((select array_agg((m ->> 'personId')::uuid) from jsonb_array_elements(new.data -> 'members') m where m ->> 'role' = 'admin'), '{}');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then
      raise exception 'A space''s owner can''t be changed.';
    end if;
    -- Changing who's in the space is for the owner and the people they let share.
    -- (crm_leave_space marks its own change: a member taking only themselves out.)
    if (new.member_ids, new.editor_ids, new.sharer_ids) is distinct from (old.member_ids, old.editor_ids, old.sharer_ids)
       and not public.crm_can_share(old.id)
       and not (coalesce(current_setting('liferos.leaving', true), '') = auth.uid()::text
                and new.member_ids = array_remove(old.member_ids, auth.uid())) then
      raise exception 'Only the owner can change who this space is shared with.';
    end if;
  end if;
  return new;
end
$$;

create or replace function public.crm_records_fill() returns trigger
language plpgsql as $$
begin
  new.type := new.data ->> 'type';
  new.dedupe_key := case new.type
    when 'organization' then 'organization:' || nullif(lower(new.data ->> 'domain'), '')
    when 'contact' then 'contact:' || nullif(lower(new.data ->> 'email'), '')
    when 'lead' then 'lead:' || nullif(lower(new.data ->> 'email'), '')
    when 'application' then 'application:' || nullif(new.data ->> 'sourceKey', '')
    else null
  end;
  new.updated_at := now();
  return new;
end
$$;

create or replace function public.crm_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists crm_spaces_fill on public.crm_spaces;
create trigger crm_spaces_fill before insert or update on public.crm_spaces for each row execute function public.crm_spaces_fill();
drop trigger if exists crm_records_fill on public.crm_records;
create trigger crm_records_fill before insert or update on public.crm_records for each row execute function public.crm_records_fill();
do $$
declare t text;
begin
  foreach t in array array['crm_activities', 'crm_notes', 'crm_tasks', 'crm_views', 'crm_notifications', 'crm_files'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.crm_touch()', t || '_touch', t);
  end loop;
end
$$;

-- ---- Who may do what ----------------------------------------------------------------

create or replace function public.crm_can_view(sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crm_spaces s where s.id = sid and (s.owner_id = auth.uid() or auth.uid() = any (s.member_ids)))
$$;

create or replace function public.crm_person_can_view(sid text, pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crm_spaces s where s.id = sid and (s.owner_id = pid or pid = any (s.member_ids)))
$$;

create or replace function public.crm_can_edit(sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crm_spaces s where s.id = sid and (s.owner_id = auth.uid() or auth.uid() = any (s.editor_ids)))
$$;

create or replace function public.crm_can_share(sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crm_spaces s where s.id = sid and (s.owner_id = auth.uid() or auth.uid() = any (s.sharer_ids)))
$$;

-- Leaving a space someone shared with you (view-only members can't edit the space row).
create or replace function public.crm_leave_space(sid text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('liferos.leaving', auth.uid()::text, true);
  update public.crm_spaces
     set data = jsonb_set(data, '{members}', coalesce((select jsonb_agg(m) from jsonb_array_elements(data -> 'members') m where (m ->> 'personId')::uuid <> auth.uid()), '[]'::jsonb))
   where id = sid and auth.uid() = any (member_ids);
  perform set_config('liferos.leaving', '', true);
end
$$;

alter table public.crm_spaces enable row level security;
alter table public.crm_records enable row level security;
alter table public.crm_activities enable row level security;
alter table public.crm_notes enable row level security;
alter table public.crm_tasks enable row level security;
alter table public.crm_views enable row level security;
alter table public.crm_notifications enable row level security;
alter table public.crm_files enable row level security;

drop policy if exists "spaces: see" on public.crm_spaces;
create policy "spaces: see" on public.crm_spaces for select to authenticated using (owner_id = auth.uid() or auth.uid() = any (member_ids));
drop policy if exists "spaces: create your own" on public.crm_spaces;
create policy "spaces: create your own" on public.crm_spaces for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "spaces: editors change" on public.crm_spaces;
create policy "spaces: editors change" on public.crm_spaces for update to authenticated using (public.crm_can_edit(id)) with check (public.crm_can_edit(id) or public.crm_can_share(id));
drop policy if exists "spaces: owner deletes" on public.crm_spaces;
create policy "spaces: owner deletes" on public.crm_spaces for delete to authenticated using (owner_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['crm_records', 'crm_notes', 'crm_tasks', 'crm_files'] loop
    execute format('drop policy if exists "see" on public.%I', t);
    execute format('create policy "see" on public.%I for select to authenticated using (public.crm_can_view(space_id))', t);
    execute format('drop policy if exists "editors add" on public.%I', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated with check (public.crm_can_edit(space_id))', t);
    execute format('drop policy if exists "editors change" on public.%I', t);
    execute format('create policy "editors change" on public.%I for update to authenticated using (public.crm_can_edit(space_id)) with check (public.crm_can_edit(space_id))', t);
    execute format('drop policy if exists "editors delete" on public.%I', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.crm_can_edit(space_id))', t);
  end loop;
end
$$;

-- The timeline: editors log changes; anyone in the space may comment; you change and delete only your own comments.
drop policy if exists "timeline: see" on public.crm_activities;
create policy "timeline: see" on public.crm_activities for select to authenticated using (public.crm_can_view(space_id));
drop policy if exists "timeline: add" on public.crm_activities;
create policy "timeline: add" on public.crm_activities for insert to authenticated
  with check (actor_id = auth.uid() and (public.crm_can_edit(space_id) or (kind = 'comment' and public.crm_can_view(space_id))));
drop policy if exists "timeline: your comments" on public.crm_activities;
create policy "timeline: your comments" on public.crm_activities for update to authenticated
  using (actor_id = auth.uid() and kind = 'comment') with check (actor_id = auth.uid() and kind = 'comment');
drop policy if exists "timeline: delete" on public.crm_activities;
create policy "timeline: delete" on public.crm_activities for delete to authenticated
  using ((actor_id = auth.uid() and kind = 'comment') or public.crm_can_edit(space_id));

-- Saved views: your own, plus the ones shared with the space.
drop policy if exists "views: see" on public.crm_views;
create policy "views: see" on public.crm_views for select to authenticated using (owner_id = auth.uid() or (shared and public.crm_can_view(space_id)));
drop policy if exists "views: yours" on public.crm_views;
create policy "views: yours" on public.crm_views for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.crm_can_view(space_id));

-- Notifications: only yours; anyone in a space can notify someone else in it.
drop policy if exists "notifications: yours" on public.crm_notifications;
create policy "notifications: yours" on public.crm_notifications for select to authenticated using (person_id = auth.uid());
drop policy if exists "notifications: mark read" on public.crm_notifications;
create policy "notifications: mark read" on public.crm_notifications for update to authenticated using (person_id = auth.uid()) with check (person_id = auth.uid());
drop policy if exists "notifications: clear" on public.crm_notifications;
create policy "notifications: clear" on public.crm_notifications for delete to authenticated using (person_id = auth.uid());
drop policy if exists "notifications: send" on public.crm_notifications;
create policy "notifications: send" on public.crm_notifications for insert to authenticated
  with check (public.crm_can_view(space_id) and public.crm_person_can_view(space_id, person_id));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.liferos_people, public.liferos_allowed_emails, public.crm_spaces, public.crm_records, public.crm_activities, public.crm_notes, public.crm_tasks, public.crm_views, public.crm_notifications, public.crm_files to authenticated;
grant execute on function public.crm_leave_space(text) to authenticated;

-- ---- Files --------------------------------------------------------------------------
-- Stored at crm-files/<space id>/<file id>, private, 10 MB each.

insert into storage.buckets (id, name, public, file_size_limit)
values ('crm-files', 'crm-files', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "crm files: see" on storage.objects;
create policy "crm files: see" on storage.objects for select to authenticated
  using (bucket_id = 'crm-files' and public.crm_can_view((storage.foldername(name))[1]));
drop policy if exists "crm files: add" on storage.objects;
create policy "crm files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'crm-files' and public.crm_can_edit((storage.foldername(name))[1]));
drop policy if exists "crm files: delete" on storage.objects;
create policy "crm files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'crm-files' and public.crm_can_edit((storage.foldername(name))[1]));

-- ---- Live updates -------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['crm_spaces', 'crm_records', 'crm_activities', 'crm_notes', 'crm_tasks', 'crm_views', 'crm_notifications', 'crm_files'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
