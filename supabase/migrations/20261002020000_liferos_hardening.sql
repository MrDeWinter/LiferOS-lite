-- Hardening from Supabase's security and performance advisors, for what the earlier
-- migrations set up. Nothing here changes who may see or change what. Safe to run again.

-- ---- Functions: called by signed-in people only ----------------------------------------

-- Postgres lets everyone (PUBLIC, so also signed-out visitors) run a new function unless
-- that's taken back. The sharing rules and the app call these as a signed-in person.
revoke execute on function
  public.crm_can_view(text), public.crm_can_edit(text), public.crm_can_share(text),
  public.crm_person_can_view(text, uuid), public.crm_leave_space(text), public.liferos_owner_id()
  from public, anon;
grant execute on function
  public.crm_can_view(text), public.crm_can_edit(text), public.crm_can_share(text),
  public.crm_person_can_view(text, uuid), public.crm_leave_space(text), public.liferos_owner_id()
  to authenticated;
-- Runs when an account is created; nobody calls it directly. (A trigger fires whether or
-- not the person signing up may run its function.)
revoke execute on function public.liferos_on_signup() from public, anon, authenticated;

-- A fixed, empty search_path: every name in these functions is written out in full.
alter function public.liferos_owner_id() set search_path = '';
alter function public.liferos_on_signup() set search_path = '';
alter function public.crm_spaces_fill() set search_path = '';
alter function public.crm_records_fill() set search_path = '';
alter function public.crm_touch() set search_path = '';
alter function public.crm_can_view(text) set search_path = '';
alter function public.crm_person_can_view(text, uuid) set search_path = '';
alter function public.crm_can_edit(text) set search_path = '';
alter function public.crm_can_share(text) set search_path = '';
alter function public.crm_leave_space(text) set search_path = '';

-- ---- Rules: who's signed in is looked up once per query, not once per row ------------------

alter policy "people: your own name" on public.liferos_people
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy "invites: the owner" on public.liferos_allowed_emails
  using ((select auth.uid()) = (select public.liferos_owner_id()))
  with check ((select auth.uid()) = (select public.liferos_owner_id()));

alter policy "spaces: see" on public.crm_spaces
  using (owner_id = (select auth.uid()) or (select auth.uid()) = any (member_ids));
alter policy "spaces: create your own" on public.crm_spaces
  with check (owner_id = (select auth.uid()));
alter policy "spaces: owner deletes" on public.crm_spaces
  using (owner_id = (select auth.uid()));

alter policy "timeline: add" on public.crm_activities
  with check (actor_id = (select auth.uid()) and (public.crm_can_edit(space_id) or (kind = 'comment' and public.crm_can_view(space_id))));
alter policy "timeline: your comments" on public.crm_activities
  using (actor_id = (select auth.uid()) and kind = 'comment')
  with check (actor_id = (select auth.uid()) and kind = 'comment');
alter policy "timeline: delete" on public.crm_activities
  using ((actor_id = (select auth.uid()) and kind = 'comment') or public.crm_can_edit(space_id));

alter policy "notifications: yours" on public.crm_notifications
  using (person_id = (select auth.uid()));
alter policy "notifications: mark read" on public.crm_notifications
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
alter policy "notifications: clear" on public.crm_notifications
  using (person_id = (select auth.uid()));

-- Saved views: one rule decides who sees a view (yours, or shared with a space you're in);
-- you add, change and delete only your own, in spaces you can see.
alter policy "views: see" on public.crm_views
  using (owner_id = (select auth.uid()) or (shared and public.crm_can_view(space_id)));
drop policy if exists "views: yours" on public.crm_views;
drop policy if exists "views: add yours" on public.crm_views;
create policy "views: add yours" on public.crm_views for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.crm_can_view(space_id));
drop policy if exists "views: change yours" on public.crm_views;
create policy "views: change yours" on public.crm_views for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and public.crm_can_view(space_id));
drop policy if exists "views: delete yours" on public.crm_views;
create policy "views: delete yours" on public.crm_views for delete to authenticated
  using (owner_id = (select auth.uid()));
