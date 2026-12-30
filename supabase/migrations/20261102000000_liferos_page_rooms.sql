-- Editing a page together, live.
--
-- People who have the same shared page open meet in a private Realtime channel named page:<the page's id>. LiferOS
-- sends the page's changes and each person's cursor through it, so what two people type at the same moment merges and
-- shows at once instead of waiting for each save. Nothing is kept in the channel: the page itself is still the row in
-- ws_documents.
--
-- Only the page's owner and the people it's shared with to edit can join the channel or speak in it; everyone else is
-- refused at the door. (A page open to view only follows the saved page, as before.) Realtime keeps its rules for this
-- in its own table, realtime.messages; where there is no Realtime (a plain Postgres), this does nothing.
--
-- Until this has been run, LiferOS still works: a shared page is edited as before and its changes reach the others as
-- they are saved, and the page says "Not live yet".

do $$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'No Realtime here: editing a page together needs it.';
    return;
  end if;

  begin
    alter table realtime.messages enable row level security;
  exception when others then
    raise notice 'Realtime keeps row-level security on realtime.messages itself (%).', sqlerrm;
  end;

  drop policy if exists "page rooms: join" on realtime.messages;
  create policy "page rooms: join" on realtime.messages for select to authenticated
    using (
      realtime.messages.extension in ('broadcast', 'presence')
      and (select realtime.topic()) like 'page:%'
      and exists (
        select 1 from public.ws_documents d
        where d.id = substr((select realtime.topic()), 6)
          and (d.owner_id = (select auth.uid()) or (select auth.uid()) = any (d.editor_ids))));

  drop policy if exists "page rooms: speak" on realtime.messages;
  create policy "page rooms: speak" on realtime.messages for insert to authenticated
    with check (
      realtime.messages.extension in ('broadcast', 'presence')
      and (select realtime.topic()) like 'page:%'
      and exists (
        select 1 from public.ws_documents d
        where d.id = substr((select realtime.topic()), 6)
          and (d.owner_id = (select auth.uid()) or (select auth.uid()) = any (d.editor_ids))));
end
$$;
