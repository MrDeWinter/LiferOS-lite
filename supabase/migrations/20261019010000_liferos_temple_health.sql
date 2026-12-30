-- The Temple's health data online: each person's daily totals from their phone
-- (Health Connect, through LiferCompanion), so their Body tab and Energy show on
-- every device. Only daily totals: steps, sleep minutes, resting heart rate and
-- the like (lib/temple/health.ts healthTotals). The hour by hour and each
-- workout's times stay on the devices. A day's totals are a few hundred bytes.

create table if not exists public.temple_health (
  person_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (person_id, day),
  constraint temple_health_size check (pg_column_size(data) <= 4096)
);

drop trigger if exists temple_health_touch on public.temple_health;
create trigger temple_health_touch before insert or update on public.temple_health for each row execute function public.crm_touch();

alter table public.temple_health enable row level security;

-- A person's health data is theirs alone.
drop policy if exists "temple health: your own" on public.temple_health;
create policy "temple health: your own" on public.temple_health for all to authenticated
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));

grant select, insert, update, delete on public.temple_health to authenticated;

-- The person's body as they give it (height, weight, sex, birth year: for BMI, resting calories and the effort
-- bonus) is a Temple item of its own, private like every Temple item.
alter table public.temple_items drop constraint if exists temple_items_kind_check;
alter table public.temple_items add constraint temple_items_kind_check check (kind in ('quest', 'habit', 'vice', 'goal', 'deck', 'ritual', 'body', 'routine', 'exercise', 'training', 'food', 'mealplan', 'gear'));
