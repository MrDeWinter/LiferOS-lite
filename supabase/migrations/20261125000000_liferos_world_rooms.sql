-- Writing together, live (Pages → Worlds, Stage 4, 2026-11-25).
--
-- People writing the same chapter, or the same card's text, of a shared world meet in a private Realtime channel
-- named world:<world id>:<what's being written>, the way shared pages meet in page:<id>
-- (20261102000000_liferos_page_rooms.sql). Only the world's owner and its editors can join or speak in it; viewers
-- follow the saved text. Nothing is kept in the channel: the chapter or card is still its row in world_items.
--
-- The page rooms' rules and these are one rule per action, so Realtime checks a single rule per message.
-- Until this has been run, a shared world's chapters are written as before (each save reaching the others) and the
-- chapter says "Not live yet". Where there is no Realtime (a plain Postgres), this does nothing. Safe to run again.

do $$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'No Realtime here: writing together needs it.';
    return;
  end if;

  drop policy if exists "page rooms: join" on realtime.messages;
  drop policy if exists "page rooms: speak" on realtime.messages;

  drop policy if exists "rooms: join" on realtime.messages;
  create policy "rooms: join" on realtime.messages for select to authenticated
    using (
      realtime.messages.extension in ('broadcast', 'presence')
      and (
        ((select realtime.topic()) like 'page:%'
          and exists (
            select 1 from public.ws_documents d
            where d.id = substr((select realtime.topic()), 6)
              and (d.owner_id = (select auth.uid()) or (select auth.uid()) = any (d.editor_ids))))
        or ((select realtime.topic()) like 'world:%:%'
          and public.world_can_edit(split_part((select realtime.topic()), ':', 2)))));

  drop policy if exists "rooms: speak" on realtime.messages;
  create policy "rooms: speak" on realtime.messages for insert to authenticated
    with check (
      realtime.messages.extension in ('broadcast', 'presence')
      and (
        ((select realtime.topic()) like 'page:%'
          and exists (
            select 1 from public.ws_documents d
            where d.id = substr((select realtime.topic()), 6)
              and (d.owner_id = (select auth.uid()) or (select auth.uid()) = any (d.editor_ids))))
        or ((select realtime.topic()) like 'world:%:%'
          and public.world_can_edit(split_part((select realtime.topic()), ':', 2)))));
end
$$;
