-- Chat between the people in this LiferOS (the chat that pops open from anywhere). A chat is
-- two to four people; only they see it and its messages. Messages are plain text and small
-- (Supabase's free tier). Chats with agents aren't here: they're in The Business, on the
-- desktop. Safe to run again.

create table if not exists public.chat_threads (
  id text primary key,
  member_ids uuid[] not null,
  name text not null default '',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  last_author_id uuid,
  last_preview text not null default '',
  constraint chat_threads_members check (cardinality(member_ids) between 2 and 4),
  constraint chat_threads_sizes check (char_length(name) <= 80 and char_length(last_preview) <= 140)
);

create table if not exists public.chat_messages (
  id text primary key,
  thread_id text not null references public.chat_threads (id) on delete cascade,
  author_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint chat_messages_body check (char_length(body) between 1 and 4000)
);
create index if not exists chat_messages_thread on public.chat_messages (thread_id, created_at);

create table if not exists public.chat_reads (
  thread_id text not null references public.chat_threads (id) on delete cascade,
  person_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (thread_id, person_id)
);

-- Is the signed-in person in this chat? (The rules for messages and read marks use it.)
create or replace function public.chat_is_member(tid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_threads t where t.id = tid and (select auth.uid()) = any (t.member_ids))
$$;
revoke execute on function public.chat_is_member(text) from public, anon;
grant execute on function public.chat_is_member(text) to authenticated;

-- A new message is the chat's newest: when, who, and its first words (for the list of chats).
create or replace function public.chat_messages_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_threads
     set last_message_at = new.created_at,
         last_author_id = new.author_id,
         last_preview = left(regexp_replace(new.body, '\s+', ' ', 'g'), 140)
   where id = new.thread_id;
  return new;
end
$$;
revoke execute on function public.chat_messages_after() from public, anon, authenticated;
drop trigger if exists chat_messages_after on public.chat_messages;
create trigger chat_messages_after after insert on public.chat_messages for each row execute function public.chat_messages_after();

alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reads enable row level security;

-- Chats: their members see them; you start one with people in this LiferOS, you among them.
drop policy if exists "chats: members see" on public.chat_threads;
create policy "chats: members see" on public.chat_threads for select to authenticated
  using ((select auth.uid()) = any (member_ids));
drop policy if exists "chats: start with people here" on public.chat_threads;
create policy "chats: start with people here" on public.chat_threads for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select auth.uid()) = any (member_ids)
    and not exists (select 1 from unnest(member_ids) m where m not in (select p.id from public.liferos_people p))
  );

-- Messages: the chat's members read and write them, each as themselves; you delete only your own.
drop policy if exists "messages: members see" on public.chat_messages;
create policy "messages: members see" on public.chat_messages for select to authenticated
  using (public.chat_is_member(thread_id));
drop policy if exists "messages: members write" on public.chat_messages;
create policy "messages: members write" on public.chat_messages for insert to authenticated
  with check (author_id = (select auth.uid()) and public.chat_is_member(thread_id));
drop policy if exists "messages: delete your own" on public.chat_messages;
create policy "messages: delete your own" on public.chat_messages for delete to authenticated
  using (author_id = (select auth.uid()));

-- Read marks: your own, in your chats.
drop policy if exists "reads: see yours" on public.chat_reads;
create policy "reads: see yours" on public.chat_reads for select to authenticated
  using (person_id = (select auth.uid()));
drop policy if exists "reads: add yours" on public.chat_reads;
create policy "reads: add yours" on public.chat_reads for insert to authenticated
  with check (person_id = (select auth.uid()) and public.chat_is_member(thread_id));
drop policy if exists "reads: change yours" on public.chat_reads;
create policy "reads: change yours" on public.chat_reads for update to authenticated
  using (person_id = (select auth.uid()))
  with check (person_id = (select auth.uid()) and public.chat_is_member(thread_id));

grant select, insert on public.chat_threads to authenticated;
grant select, insert, delete on public.chat_messages to authenticated;
grant select, insert, update on public.chat_reads to authenticated;

-- Live updates: new messages arrive as they're sent.
do $$
declare t text;
begin
  foreach t in array array['chat_threads', 'chat_messages'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
