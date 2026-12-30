-- A LiferOS online takes 20 people. Sign-up stays invite-only. Profiles kept in one browser stay at four (that's the
-- page's rule, src/lib/people.ts). Safe to run again.

create or replace function public.liferos_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  people_count int;
begin
  select count(*) into people_count from public.liferos_people;
  if people_count >= 20 then
    raise exception 'This LiferOS already has 20 people.';
  end if;
  if people_count > 0 and not exists (select 1 from public.liferos_allowed_emails a where lower(a.email) = lower(new.email)) then
    raise exception 'This LiferOS is invite-only. Ask its owner to add your email.';
  end if;
  insert into public.liferos_people (id, email, name)
  values (new.id, lower(new.email), coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)));
  return new;
end
$$;
