-- Email campaigns (Mailjet, Mail stage 5 part 4): one row per campaign, with what happened
-- to each email it sent. The same rules as notes and tasks: everyone in the space sees its
-- campaigns; its editors add, change and delete them. Safe to run again.

create table if not exists public.crm_campaigns (
  id text primary key,
  space_id text not null references public.crm_spaces (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists crm_campaigns_space on public.crm_campaigns (space_id);

drop trigger if exists crm_campaigns_touch on public.crm_campaigns;
create trigger crm_campaigns_touch before insert or update on public.crm_campaigns for each row execute function public.crm_touch();

alter table public.crm_campaigns enable row level security;

drop policy if exists "see" on public.crm_campaigns;
create policy "see" on public.crm_campaigns for select to authenticated using (public.crm_can_view(space_id));
drop policy if exists "editors add" on public.crm_campaigns;
create policy "editors add" on public.crm_campaigns for insert to authenticated with check (public.crm_can_edit(space_id));
drop policy if exists "editors change" on public.crm_campaigns;
create policy "editors change" on public.crm_campaigns for update to authenticated using (public.crm_can_edit(space_id)) with check (public.crm_can_edit(space_id));
drop policy if exists "editors delete" on public.crm_campaigns;
create policy "editors delete" on public.crm_campaigns for delete to authenticated using (public.crm_can_edit(space_id));

grant select, insert, update, delete on public.crm_campaigns to authenticated;

-- Live updates (results arriving while someone else has the campaign open).
do $$
begin
  begin
    alter publication supabase_realtime add table public.crm_campaigns;
  exception when others then null; -- already added, or no realtime here
  end;
end
$$;
