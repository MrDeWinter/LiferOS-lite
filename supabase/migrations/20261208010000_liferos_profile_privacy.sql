-- Profiles between members: everyone in this LiferOS sees who someone is, as they describe themselves (name, picture,
-- role and title, with the emoji and colour a picture falls back on). The rest (email, region and currency, Temple
-- progress) is seen by the person themself. The owner also sees everyone's email, since that's how invitations are
-- matched to who joined (Settings → People).
--
-- The table keeps one row per person as before; only some of its columns are open to read. The whole profile comes
-- through liferos_people_seen(), which leaves out what the reader may not see. Safe to run again.

revoke select on public.liferos_people from authenticated;
grant select (id, name, avatar, picture, role, title, color, created_at, updated_at) on public.liferos_people to authenticated;

create or replace function public.liferos_people_seen()
returns table (id uuid, email text, name text, avatar text, picture text, role text, title text, color text, prefs jsonb, progress jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    case when v.self or v.owner then p.email else '' end,
    p.name,
    p.avatar,
    p.picture,
    p.role,
    p.title,
    p.color,
    case when v.self then p.prefs else '{}'::jsonb end,
    case when v.self then p.progress else '{}'::jsonb end,
    p.created_at
  from public.liferos_people p
  cross join lateral (
    select
      p.id = (select auth.uid()) as self,
      public.liferos_owner_id() = (select auth.uid()) as owner
  ) v
  where exists (select 1 from public.liferos_people me where me.id = (select auth.uid()))
  order by p.created_at, p.id
$$;
revoke execute on function public.liferos_people_seen() from public, anon;
grant execute on function public.liferos_people_seen() to authenticated;
