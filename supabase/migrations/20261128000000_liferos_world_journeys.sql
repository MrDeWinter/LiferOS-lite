-- Worlds' journeys (Pages → Worlds, Stage 11, 2026-11-26): a card's way across the
-- world's maps is a world item of kind 'journey', one row each, kept and shared as the world's other items are.
-- Safe to run again.

alter table public.world_items drop constraint if exists world_items_kind_check;
alter table public.world_items add constraint world_items_kind_check check (kind in ('card', 'map', 'timeline', 'tree', 'canvas', 'story', 'chapter', 'site', 'language', 'journey'));
