-- Profiles: each person describes themselves (Settings → Profile): a display
-- name, a role and a title of their own choosing, an avatar and a colour, plus
-- their language and region preferences and their progress (level and XP).
-- Everyone in this LiferOS sees each other's profile; you change only yours.

alter table public.liferos_people
  add column if not exists role text not null default '',
  add column if not exists title text not null default '',
  add column if not exists color text not null default '',
  add column if not exists prefs jsonb not null default '{}'::jsonb,
  add column if not exists progress jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

-- Small by design (Supabase's free tier), and no room for anything but a profile.
alter table public.liferos_people drop constraint if exists liferos_people_sizes;
alter table public.liferos_people add constraint liferos_people_sizes check (
  char_length(name) <= 80
  and char_length(role) <= 80
  and char_length(title) <= 120
  and char_length(avatar) <= 16
  and char_length(color) <= 16
  and pg_column_size(prefs) <= 4096
  and pg_column_size(progress) <= 4096
);

-- You change only your own profile, and only its profile columns: never your
-- email or when you joined (the first person to join owns this LiferOS, so
-- changing that date would make someone else the owner).
revoke update on public.liferos_people from authenticated;
grant update (name, avatar, role, title, color, prefs, progress) on public.liferos_people to authenticated;
-- Nobody adds or removes people rows directly: sign-up adds them, deleting the account removes them.
revoke insert, delete on public.liferos_people from authenticated;

drop trigger if exists liferos_people_touch on public.liferos_people;
create trigger liferos_people_touch before update on public.liferos_people for each row execute function public.crm_touch();

-- Live: a new name or avatar reaches the others straight away.
do $$
begin
  execute 'alter publication supabase_realtime add table public.liferos_people';
exception when others then null; -- already added, or no realtime here
end
$$;
