-- Empties LiferOS's online data so the real setup can start clean:
-- every account, every person, every invite, the whole CRM and its files,
-- the Workspace kept online (pages, notebooks, boards, Academy progress) and the Temple.
-- The tables and rules stay, so nothing has to be set up again.
--
-- There is no undo. Run it in the Supabase SQL editor only when you mean it.
--
-- First empty the CRM's files: Supabase → Storage → crm-files → (⋯) Empty bucket,
-- and the worlds' map pictures and published sites' files the same way (world-files, world-sites).
-- Files can only be deleted through Storage (deleting them with SQL would leave the
-- files themselves behind), so this script stops, changing nothing, while any remain.

begin;

do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'crm-files') then
    raise exception 'Empty the CRM''s files first: Storage → crm-files → (⋯) Empty bucket. Nothing was deleted.';
  end if;
  if exists (select 1 from storage.buckets where id = 'world-files') and exists (select 1 from storage.objects where bucket_id = 'world-files') then
    raise exception 'Empty the worlds'' map pictures first: Storage → world-files → (⋯) Empty bucket. Nothing was deleted.';
  end if;
  if exists (select 1 from storage.buckets where id = 'world-sites') and exists (select 1 from storage.objects where bucket_id = 'world-sites') then
    raise exception 'Empty the published worlds'' files first: Storage → world-sites → (⋯) Empty bucket. Nothing was deleted.';
  end if;
end
$$;

delete from public.ws_documents;
delete from public.ws_notebooks;
delete from public.ws_boards;
delete from public.ws_progress;

-- Tables added by later setups: cleared when this project has them.
do $$
begin
  if to_regclass('public.chat_reads') is not null then delete from public.chat_reads; end if;
  if to_regclass('public.chat_messages') is not null then delete from public.chat_messages; end if;
  if to_regclass('public.chat_threads') is not null then delete from public.chat_threads; end if;
  if to_regclass('public.crm_campaigns') is not null then delete from public.crm_campaigns; end if;
  if to_regclass('public.temple_days') is not null then delete from public.temple_days; end if;
  if to_regclass('public.temple_items') is not null then delete from public.temple_items; end if;
  if to_regclass('public.temple_totals') is not null then delete from public.temple_totals; end if;
  if to_regclass('public.temple_journal') is not null then delete from public.temple_journal; end if;
  if to_regclass('public.temple_cards') is not null then delete from public.temple_cards; end if;
  if to_regclass('public.temple_health') is not null then delete from public.temple_health; end if;
  if to_regclass('public.temple_workouts') is not null then delete from public.temple_workouts; end if;
  if to_regclass('public.temple_tracks') is not null then delete from public.temple_tracks; end if;
  if to_regclass('public.activity_crossings') is not null then delete from public.activity_crossings; end if;
  if to_regclass('public.activity_marks') is not null then delete from public.activity_marks; end if;
  if to_regclass('public.activity_heat') is not null then delete from public.activity_heat; end if;
  if to_regclass('public.activity_sharing') is not null then delete from public.activity_sharing; end if;
  if to_regclass('public.cal_events') is not null then delete from public.cal_events; end if;
  if to_regclass('public.cal_calendars') is not null then delete from public.cal_calendars; end if;
  if to_regclass('public.liferos_prefs') is not null then delete from public.liferos_prefs; end if;
  if to_regclass('public.world_sites') is not null then delete from public.world_sites; end if;
  if to_regclass('public.world_items') is not null then delete from public.world_items; end if;
  if to_regclass('public.world_spaces') is not null then delete from public.world_spaces; end if;
  if to_regclass('public.game_players') is not null then delete from public.game_players; end if;
  if to_regclass('public.game_rooms') is not null then delete from public.game_rooms; end if;
  if to_regclass('public.phone_texts') is not null then delete from public.phone_texts; end if;
  if to_regclass('public.phone_devices') is not null then delete from public.phone_devices; end if;
  if to_regclass('public.liferos_vaults') is not null then delete from public.liferos_vaults; end if;
  if to_regclass('public.liferos_options') is not null then update public.liferos_options set keys_online = false; end if;
end
$$;
delete from public.crm_notifications;
delete from public.crm_files;
delete from public.crm_views;
delete from public.crm_tasks;
delete from public.crm_notes;
delete from public.crm_activities;
delete from public.crm_records;
delete from public.crm_spaces;

delete from public.liferos_allowed_emails;
-- Deleting the accounts also deletes their people rows.
delete from auth.users;

commit;
