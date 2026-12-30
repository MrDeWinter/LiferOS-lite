-- Mail's settings that follow the person, and LiferOS's own calendar (2026-11-04).
--
-- liferos_prefs: one small row per person and kind ('mail': rules, quick steps, categories, their own templates,
-- saved searches, where senders go, blocked senders, ignored conversations, how the inbox behaves; 'calendar':
-- working hours, whether others see their busy times, defaults). No secrets: mailboxes' passwords and Google's
-- sign-in stay on each device.
--
-- cal_calendars, cal_events: the person's calendars and events, one row each, private to them. A repeating event is
-- one row. Deleted events are kept as markers for 30 days (other devices and Google hear of them), then removed.
--
-- cal_busy: when other LiferOS people are busy, for "Find a time": only start, end and how busy, for people who
-- share it (on unless they switched it off), asked by someone in this LiferOS. Never titles, places or people.

create table if not exists public.liferos_prefs (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('mail', 'calendar')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (person_id, kind),
  constraint liferos_prefs_size check (pg_column_size(data) <= 262144)
);

drop trigger if exists liferos_prefs_touch on public.liferos_prefs;
create trigger liferos_prefs_touch before insert or update on public.liferos_prefs for each row execute function public.crm_touch();

alter table public.liferos_prefs enable row level security;

drop policy if exists "prefs: your own" on public.liferos_prefs;
create policy "prefs: your own" on public.liferos_prefs for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.liferos_prefs to authenticated;

create table if not exists public.cal_calendars (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint cal_calendars_size check (pg_column_size(data) <= 16384)
);

create index if not exists cal_calendars_person on public.cal_calendars (person_id, updated_at);

drop trigger if exists cal_calendars_touch on public.cal_calendars;
create trigger cal_calendars_touch before insert or update on public.cal_calendars for each row execute function public.crm_touch();

alter table public.cal_calendars enable row level security;

drop policy if exists "calendars: your own" on public.cal_calendars;
create policy "calendars: your own" on public.cal_calendars for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.cal_calendars to authenticated;

create table if not exists public.cal_events (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  calendar_id text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  recurring boolean not null default false,
  show_as text not null default 'busy' check (show_as in ('busy', 'free', 'tentative', 'away')),
  deleted boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint cal_events_size check (pg_column_size(data) <= 32768)
);

create index if not exists cal_events_person_changed on public.cal_events (person_id, updated_at);
create index if not exists cal_events_person_time on public.cal_events (person_id, starts_at);

drop trigger if exists cal_events_touch on public.cal_events;
create trigger cal_events_touch before insert or update on public.cal_events for each row execute function public.crm_touch();

alter table public.cal_events enable row level security;

drop policy if exists "events: your own" on public.cal_events;
create policy "events: your own" on public.cal_events for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.cal_events to authenticated;

-- Busy times of other LiferOS people: only when, and how busy. Repeating events come with their rule (the page
-- works out each time), never anything else they say.
create or replace function public.cal_busy(people uuid[], from_at timestamptz, to_at timestamptz)
returns table (
  person_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  show_as text,
  all_day boolean,
  start_text text,
  end_text text,
  rrule text,
  exdates text[],
  time_zone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.person_id,
    e.starts_at,
    e.ends_at,
    e.show_as,
    coalesce((e.data ->> 'allDay')::boolean, false),
    e.data ->> 'start',
    e.data ->> 'end',
    e.data ->> 'rrule',
    array(select jsonb_array_elements_text(coalesce(e.data -> 'exdates', '[]'::jsonb))),
    e.data ->> 'timeZone'
  from public.cal_events e
  where e.person_id = any (people)
    and e.person_id <> (select auth.uid())
    and exists (select 1 from public.liferos_people me where me.id = (select auth.uid()))
    and exists (select 1 from public.liferos_people them where them.id = e.person_id)
    and not e.deleted
    and e.show_as <> 'free'
    and coalesce(e.data ->> 'status', 'confirmed') <> 'cancelled'
    and coalesce(e.data ->> 'myStatus', '') <> 'declined'
    and (e.recurring or (e.starts_at < to_at and e.ends_at > from_at))
    and (e.recurring = false or e.starts_at < to_at)
    and not exists (
      select 1 from public.liferos_prefs p
      where p.person_id = e.person_id and p.kind = 'calendar' and coalesce((p.data ->> 'shareBusy')::boolean, true) = false
    )
  limit 2000
$$;

revoke execute on function public.cal_busy(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.cal_busy(uuid[], timestamptz, timestamptz) to authenticated;
