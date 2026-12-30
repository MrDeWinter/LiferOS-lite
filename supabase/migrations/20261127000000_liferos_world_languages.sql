-- Worlds' languages (Pages → Worlds, Stage 8, 2026-11-25): a world's dictionaries are
-- world items of kind 'language', one row each, kept and shared as the world's other items are. A language's own
-- script, when it's a font, is a file of the world (world-files). Safe to run again.

alter table public.world_items drop constraint if exists world_items_kind_check;
alter table public.world_items add constraint world_items_kind_check check (kind in ('card', 'map', 'timeline', 'tree', 'canvas', 'story', 'chapter', 'site', 'language', 'journey'));
