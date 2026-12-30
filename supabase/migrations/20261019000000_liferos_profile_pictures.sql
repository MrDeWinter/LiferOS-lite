-- Profile pictures: each person may add their own photo (Settings → Profile),
-- shown wherever their avatar is. LiferOS makes it a small square WebP first
-- (192 px, about 10 KB as a data URL: lib/images.ts profilePicture), so it can
-- ride in the profile row on Supabase's free tier. '' means none (the avatar).

alter table public.liferos_people
  add column if not exists picture text not null default '';

-- A data URL of a picture, and small: nothing else fits here.
alter table public.liferos_people drop constraint if exists liferos_people_picture;
alter table public.liferos_people add constraint liferos_people_picture check (
  picture = ''
  or (char_length(picture) <= 40000 and picture like 'data:image/%')
);

-- You change your own picture as you change the rest of your profile.
grant update (picture) on public.liferos_people to authenticated;
