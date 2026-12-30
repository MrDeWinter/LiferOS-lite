import { useSyncExternalStore } from 'react';
import { isSport, type Sport } from './track';
import { heatLine, type Act } from './history';
import { loadTracks, readLines, tracksPerson, writeLine } from './trackStore';

/**
 * The person's own heatmap: every route they recorded, each simplified once
 * (heatLine in history.ts) and kept in this browser beside the tracks, so the map draws years of routes without
 * reading every track again. Routes not kept here yet are read from this browser's tracks, else from the online
 * account a few at a time, and the map fills in as they come. Private: it's the person's own routes, on their own
 * screens (and their own phone, through their window).
 */

export interface HeatLine {
  id: string;
  sport: Sport;
  day: string;
  /** The route as a polyline (5 decimals). */
  line: string;
}

export interface HeatState {
  personId: string | null;
  lines: HeatLine[];
  /** Activities with a route, and how many of them are read so far. */
  wanted: number;
  done: number;
  loading: boolean;
}

let state: HeatState = { personId: null, lines: [], wanted: 0, done: 0, loading: false };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const set = (next: Partial<HeatState>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

export const heatState = () => state;
export function useHeat<T>(select: (s: HeatState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

let running: Promise<void> | null = null;
let again = false;
let latest: readonly Act[] = [];

/** Brings the lines up to date with the activities: kept ones at once, the rest as their tracks are read. */
export function updateHeat(personId: string, acts: readonly Act[]): Promise<void> {
  latest = acts;
  if (state.personId !== personId) set({ personId, lines: [], wanted: 0, done: 0 });
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await fill(personId, latest);
    } while (again && state.personId === personId);
  })()
    .catch(() => undefined)
    .finally(() => {
      running = null;
      set({ loading: false });
    });
  return running;
}

async function fill(personId: string, acts: readonly Act[]): Promise<void> {
  const routed = acts.filter((x) => x.a.track && !x.a.indoor);
  const wanted = new Map(routed.map((x) => [x.id, x]));
  const kept = await readLines(personId);
  // Lines of activities that went (deleted) go too.
  for (const k of kept) if (!wanted.has(k.id)) await writeLine(personId, null, k.id);
  const have = new Map(kept.filter((k) => wanted.has(k.id) && isSport(k.sport)).map((k) => [k.id, k]));
  const lines: HeatLine[] = routed.filter((x) => have.get(x.id)?.line).map((x) => ({ id: x.id, sport: x.a.sport, day: x.day, line: have.get(x.id)!.line }));
  const missing = routed.filter((x) => !have.has(x.id));
  set({ lines, wanted: routed.length, done: routed.length - missing.length, loading: missing.length > 0 });
  if (!missing.length || tracksPerson() !== personId) return;
  const byId = new Map(missing.map((x) => [x.id, x]));
  const fresh: HeatLine[] = [];
  let done = state.done;
  let shown = Date.now();
  await loadTracks(
    missing.map((x) => x.id),
    async (id, track) => {
      const x = byId.get(id);
      if (!x || state.personId !== personId) return;
      const line = heatLine(track, x.a.sport) ?? '';
      // Kept even when there's no line (a route with no positions), so it isn't read again.
      await writeLine(personId, { id, sport: x.a.sport, day: x.day, line }, id);
      if (line) fresh.push({ id, sport: x.a.sport, day: x.day, line });
      done += 1;
      if (Date.now() - shown > 400) {
        set({ lines: [...state.lines, ...fresh.splice(0)], done });
        shown = Date.now();
      }
    },
  );
  if (state.personId === personId) set({ lines: [...state.lines, ...fresh], done });
}

/** The lines as they are now, after waiting a little for more (the phone's question waits at most so long). */
export async function heatNow(personId: string, acts: readonly Act[], waitMs = 5000): Promise<HeatState> {
  await Promise.race([updateHeat(personId, acts), new Promise((resolve) => setTimeout(resolve, waitMs))]);
  return state;
}
