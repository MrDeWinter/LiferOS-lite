-- The Temple's tools: the journal (one private page a day, with that day's morning preview and
-- evening review), flashcards (one row per card, with its review schedule), and goals, decks and
-- favourite rituals as Temple items. Private to their person. Safe to run again.

-- Items now also hold goals, flashcard decks and favourite rituals.
alter table public.temple_items drop constraint if exists temple_items_kind_check;
alter table public.temple_items add constraint temple_items_kind_check check (kind in ('quest', 'habit', 'vice', 'goal', 'deck', 'ritual', 'body', 'routine', 'exercise', 'training', 'food', 'mealplan', 'gear'));

create table if not exists public.temple_journal (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (person_id, day),
  constraint temple_journal_size check (pg_column_size(data) <= 65536)
);

create table if not exists public.temple_cards (
  id text primary key,
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  deck_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint temple_cards_size check (pg_column_size(data) <= 8192)
);
create index if not exists temple_cards_person on public.temple_cards (person_id);

drop trigger if exists temple_journal_touch on public.temple_journal;
create trigger temple_journal_touch before insert or update on public.temple_journal for each row execute function public.crm_touch();
drop trigger if exists temple_cards_touch on public.temple_cards;
create trigger temple_cards_touch before insert or update on public.temple_cards for each row execute function public.crm_touch();

alter table public.temple_journal enable row level security;
alter table public.temple_cards enable row level security;

-- A person's journal and cards are theirs alone.
drop policy if exists "temple journal: your own" on public.temple_journal;
create policy "temple journal: your own" on public.temple_journal for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
drop policy if exists "temple cards: your own" on public.temple_cards;
create policy "temple cards: your own" on public.temple_cards for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update on public.temple_journal to authenticated;
grant select, insert, update, delete on public.temple_cards to authenticated;

-- Live updates: another device's change shows at once.
do $$
declare t text;
begin
  foreach t in array array['temple_journal', 'temple_cards'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- already added, or no realtime here
    end;
  end loop;
end
$$;
