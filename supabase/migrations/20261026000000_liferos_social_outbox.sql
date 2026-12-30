-- Social: a place for pictures to wait for Instagram.
--
-- Instagram only takes a picture from a public web address (it fetches the picture itself), so LiferOS puts each picture
-- here under a random name just before the post goes out, hands Instagram its address, and deletes it right after. The post is
-- public anyway; the pictures are only here for a minute, and the names can't be guessed. Nothing else is kept here.
--
-- Stored at social-outbox/<person id>/<random>.jpg, public to read (that is the point), 8 MB each. A person may add and
-- remove only what is in their own folder, and LiferOS clears anything left over after a day.

insert into storage.buckets (id, name, public, file_size_limit)
values ('social-outbox', 'social-outbox', true, 8388608)
on conflict (id) do update set public = true, file_size_limit = 8388608;

drop policy if exists "social outbox: see own" on storage.objects;
create policy "social outbox: see own" on storage.objects for select to authenticated
  using (bucket_id = 'social-outbox' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "social outbox: add own" on storage.objects;
create policy "social outbox: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'social-outbox' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "social outbox: delete own" on storage.objects;
create policy "social outbox: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'social-outbox' and (storage.foldername(name))[1] = (select auth.uid())::text);
