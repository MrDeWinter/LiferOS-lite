-- Texts written in LiferOS, sent by the person's own phone (LiferCompanion), with the computer on or off
-- (LiferOS works without the desktop app).
--
-- phone_texts: a text waits here until the person's phone sends it and says how it went. Its id is made where it was
-- written, so the computer passing it on to the phone as well (LiferOS's relay) never makes the phone send it twice.
-- phone_devices: the person's phones with LiferCompanion signed in to the online account, so LiferOS knows texting is
-- possible without asking a computer. Each person sees and changes only their own rows. Safe to run again.

create table if not exists public.phone_texts (
  id text primary key,
  person_id uuid not null default auth.uid(),
  number text not null,
  body text not null,
  status text not null default 'waiting',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint phone_texts_id check (id ~ '^ptext-[A-Za-z0-9_-]{6,40}$'),
  constraint phone_texts_number check (number ~ '^[0-9]{5,17}$'),
  constraint phone_texts_body check (char_length(body) between 1 and 2000),
  constraint phone_texts_status check (status in ('waiting', 'sent', 'failed', 'discarded')),
  constraint phone_texts_error check (error is null or char_length(error) <= 200)
);
create index if not exists phone_texts_person on public.phone_texts (person_id, created_at desc);

create table if not exists public.phone_devices (
  person_id uuid not null default auth.uid(),
  device_id text not null,
  name text not null default '',
  seen_at timestamptz not null default now(),
  primary key (person_id, device_id),
  constraint phone_devices_sizes check (char_length(device_id) between 1 and 100 and char_length(name) <= 80)
);

alter table public.phone_texts enable row level security;
alter table public.phone_devices enable row level security;

drop policy if exists "phone texts: see yours" on public.phone_texts;
create policy "phone texts: see yours" on public.phone_texts for select to authenticated
  using (person_id = (select auth.uid()));
drop policy if exists "phone texts: write yours" on public.phone_texts;
create policy "phone texts: write yours" on public.phone_texts for insert to authenticated
  with check (person_id = (select auth.uid()) and status = 'waiting');
drop policy if exists "phone texts: change yours" on public.phone_texts;
create policy "phone texts: change yours" on public.phone_texts for update to authenticated
  using (person_id = (select auth.uid()))
  with check (person_id = (select auth.uid()));
drop policy if exists "phone texts: delete yours" on public.phone_texts;
create policy "phone texts: delete yours" on public.phone_texts for delete to authenticated
  using (person_id = (select auth.uid()));

drop policy if exists "phones: see yours" on public.phone_devices;
create policy "phones: see yours" on public.phone_devices for select to authenticated
  using (person_id = (select auth.uid()));
drop policy if exists "phones: add yours" on public.phone_devices;
create policy "phones: add yours" on public.phone_devices for insert to authenticated
  with check (person_id = (select auth.uid()));
drop policy if exists "phones: change yours" on public.phone_devices;
create policy "phones: change yours" on public.phone_devices for update to authenticated
  using (person_id = (select auth.uid()))
  with check (person_id = (select auth.uid()));
drop policy if exists "phones: remove yours" on public.phone_devices;
create policy "phones: remove yours" on public.phone_devices for delete to authenticated
  using (person_id = (select auth.uid()));

-- A text's own row keeps when it last changed (its status), whoever changed it.
create or replace function public.phone_texts_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status = 'sent' and old.status is distinct from 'sent' then new.sent_at := now(); end if;
  return new;
end
$$;
revoke execute on function public.phone_texts_touch() from public, anon, authenticated;
drop trigger if exists phone_texts_touch on public.phone_texts;
create trigger phone_texts_touch before update on public.phone_texts for each row execute function public.phone_texts_touch();

grant select, insert, update, delete on public.phone_texts to authenticated;
grant select, insert, update, delete on public.phone_devices to authenticated;

-- Live updates: a text written on the website reaches the phone's own LiferOS at once while it's open.
do $$
declare t text;
begin
  foreach t in array array['phone_texts'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
