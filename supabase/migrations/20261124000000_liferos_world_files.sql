-- Worlds' files (Pages → Worlds, Stage 2, 2026-11-24): the pictures maps are drawn on.
--
-- Stored at world-files/<world id>/<file id>, private, 15 MB each: the world's members see them, its editors add and
-- delete them, the way its items are (world_can_view / world_can_edit from 20261123000000_liferos_worlds.sql).
-- A map itself (its pins, regions, labels and layers) is one row of world_items, kind 'map'.
-- Safe to run again.

insert into storage.buckets (id, name, public, file_size_limit)
values ('world-files', 'world-files', false, 15728640)
on conflict (id) do update set public = false, file_size_limit = 15728640;

drop policy if exists "world files: see" on storage.objects;
create policy "world files: see" on storage.objects for select to authenticated
  using (bucket_id = 'world-files' and public.world_can_view((storage.foldername(name))[1]));
drop policy if exists "world files: add" on storage.objects;
create policy "world files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'world-files' and public.world_can_edit((storage.foldername(name))[1]));
drop policy if exists "world files: replace" on storage.objects;
create policy "world files: replace" on storage.objects for update to authenticated
  using (bucket_id = 'world-files' and public.world_can_edit((storage.foldername(name))[1]))
  with check (bucket_id = 'world-files' and public.world_can_edit((storage.foldername(name))[1]));
drop policy if exists "world files: delete" on storage.objects;
create policy "world files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'world-files' and public.world_can_edit((storage.foldername(name))[1]));
