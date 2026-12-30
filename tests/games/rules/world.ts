// Shared stand-ins for the games' rule tests: a Temple record, items and the rest of what a game reads.
import type { GameWorld } from 'LIB/games/feed';
import type { ActivityKind, TempleEntry } from 'LIB/temple/record';

export const MON = (hhmm: string, plusDays = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  // 23 November 2026 is a Monday.
  return new Date(2026, 10, 23 + plusDays, h, m, 0, 0).getTime();
};

export const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function newWorld(over: Partial<GameWorld> = {}): GameWorld {
  return {
    days: {},
    items: [],
    journal: {},
    health: {},
    water: {},
    food: {},
    ...over,
  };
}

/** Puts an entry on the record (XP to Knowledge · Academy unless said). */
export function record(world: GameWorld, at: number, key: string, xp: number, kind: ActivityKind = 'puzzle-solved', extra: Partial<TempleEntry> = {}) {
  const day = dayOf(at);
  const d = (world.days[day] ??= { day, entries: {} });
  d.entries[key] = { kind, label: extra.label ?? `Did ${key}`, at: new Date(at).toISOString(), xp: { 'knowledge.academy': xp }, ...extra };
}
