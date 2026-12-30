import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { templeState, saveItem } from '../temple/store';
import type { TempleTraining } from '../temple/record';
import { dateLocale } from '../region';
import { decodeTrack, metresBetween, work } from './track';
import { heatLine } from './history';
import { SPORT_WORDS, distanceWords, previewPoints } from './activity';
import { distanceUnitFor } from './activityView';
import { newTraining, trainingItemId } from './plan';
import { loadTrack, readLines } from './trackStore';
import { workoutsState } from './workoutStore';
import { cellMiddle, homeGuess, makeZone, marksOf, sharedLines, type PrivacyZone } from './sharing';

/**
 * Sharing runs, walks, hikes and rides with the other people in this LiferOS, online
 * only and opt-in: crossed paths and the shared heatmap, each switched on by the person (`activity_sharing`). While
 * it's on, the person's LiferOS publishes each activity's coarse marks (the database compares them, nobody reads them)
 * and its route with the privacy zones taken out (the heatmap's lines, readable by the others who share it), and tells
 * the person of each new crossing (a notification, from their own LiferOS). Switching either off takes back what it
 * published. The zones stay in the person's own training settings.
 */

export interface Crossing {
  id: number;
  otherId: string;
  activityId: string;
  at: string;
  /** Where they met: the middle of the square (a place the person was). */
  lat: number;
  lng: number;
}

export interface SharedHeat {
  personId: string;
  activityId: string;
  sport: string;
  day: string;
  lines: string[];
}

export interface SharingState {
  personId: string | null;
  /** Online with the sharing setup run. */
  online: boolean;
  /** Online, but the setup (migration) hasn't been run yet. */
  missing: boolean;
  /** Who shares what (everyone in this LiferOS). */
  shares: Record<string, { crossed: boolean; heatmap: boolean }>;
  crossings: Crossing[];
  /** The others' heatmap lines (while the person shares the heatmap too). */
  shared: SharedHeat[];
  busy: boolean;
  problem: string | null;
}

let state: SharingState = { personId: null, online: false, missing: false, shares: {}, crossings: [], shared: [], busy: false, problem: null };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const set = (next: Partial<SharingState>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};
export const sharingState = () => state;
export function useSharing<T>(select: (s: SharingState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

let client: SupabaseClient | null = null;
const missingTable = (e: { code?: string; message: string }) => e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || /does not exist|Could not find the (table|function)/i.test(e.message);

const settingsOf = (personId: string) => templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId));
export const zonesOf = (personId: string): PrivacyZone[] => settingsOf(personId)?.sharing?.zones ?? [];
const mine = () => (state.personId ? state.shares[state.personId] : undefined);

/** Connects the person's sharing in this window (with their workouts: TempleEverywhere's useTempleConnection). */
export async function connectSharing(personId: string, online: SupabaseClient | null): Promise<void> {
  client = online;
  set({ personId, online: Boolean(online), missing: false, shares: {}, crossings: [], shared: [], problem: null });
  if (online) await loadSharing();
}

/** Who shares, the person's crossings, and the others' heatmap lines. */
export async function loadSharing(): Promise<void> {
  const personId = state.personId;
  if (!client || !personId) return;
  const shares = await client.from('activity_sharing').select('person_id, crossed, heatmap');
  if (shares.error) {
    if (missingTable(shares.error)) set({ missing: true, online: false });
    return;
  }
  const map = Object.fromEntries((shares.data as { person_id: string; crossed: boolean; heatmap: boolean }[]).map((r) => [r.person_id, { crossed: r.crossed, heatmap: r.heatmap }]));
  const crossings = await client.from('activity_crossings').select('id, other_id, activity_id, at, band, ix, iy').order('at', { ascending: false }).limit(50);
  const shared = map[personId]?.heatmap ? await client.from('activity_heat').select('person_id, activity_id, sport, day, lines').neq('person_id', personId).limit(5000) : null;
  if (state.personId !== personId) return;
  set({
    online: true,
    missing: false,
    shares: map,
    crossings: ((crossings.data ?? []) as { id: number; other_id: string; activity_id: string; at: string; band: number; ix: number; iy: number }[]).map((r) => {
      const [lat, lng] = cellMiddle(r.band, r.ix, r.iy);
      return { id: r.id, otherId: r.other_id, activityId: r.activity_id, at: r.at, lat, lng };
    }),
    shared: ((shared?.data ?? []) as { person_id: string; activity_id: string; sport: string; day: string; lines: unknown }[]).map((r) => ({ personId: r.person_id, activityId: r.activity_id, sport: r.sport, day: r.day, lines: Array.isArray(r.lines) ? r.lines.filter((l): l is string => typeof l === 'string') : [] })),
  });
}

// ---- What's published --------------------------------------------------------------------------------------------------------

const publishedKey = (personId: string) => `liferos.activities.shared.v1.${personId}`;
function published(personId: string): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(publishedKey(personId)) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function savePublished(personId: string, value: Record<string, string>) {
  try {
    localStorage.setItem(publishedKey(personId), JSON.stringify(value));
  } catch {
    /* published again next time */
  }
}
/** What an activity was published with (the zones and what's shared): published again when that changes. */
const zonesHash = (zones: readonly PrivacyZone[]) => zones.map((z) => `${z.id}:${z.radiusM}:${z.hideLat.toFixed(5)},${z.hideLng.toFixed(5)}`).join('|');

/** Crossed paths compares the last 30 days (older marks go). */
const CROSSED_DAYS = 30;
let publishing: Promise<void> | null = null;

/** Publishes what isn't yet (and takes back what went): each activity's marks and its heatmap lines, outside the zones. */
export function publishPending(personId: string): Promise<void> {
  publishing ??= publishNow(personId).finally(() => {
    publishing = null;
  });
  return publishing;
}

async function publishNow(personId: string): Promise<void> {
  const own = mine();
  if (!client || state.personId !== personId || !own || (!own.crossed && !own.heatmap)) return;
  const zones = zonesOf(personId);
  const z = zonesHash(zones);
  const done = published(personId);
  const acts = workoutsState().workouts.filter((w) => w.activity?.track && !w.activity.indoor);
  const ids = new Set(acts.map((w) => w.id));
  const since = Date.now() - CROSSED_DAYS * 86_400_000;
  const lines = new Map((await readLines(personId)).map((l) => [l.id, l.line]));
  // Gone (deleted): their lines and marks go too.
  for (const id of Object.keys(done)) {
    if (ids.has(id)) continue;
    await client.from('activity_heat').delete().eq('activity_id', id);
    await client.from('activity_marks').delete().eq('activity_id', id);
    delete done[id];
  }
  for (const w of acts) {
    const want = `${own.crossed && Date.parse(w.startedAt) >= since ? 'c' : ''}${own.heatmap ? 'h' : ''}:${z}`;
    if (done[w.id] === want) continue;
    if (state.personId !== personId) return;
    const track = await loadTrack(w.id).catch(() => null);
    if (!track) continue;
    if (want.startsWith('c')) {
      const points = decodeTrack(track);
      const marks = points ? marksOf(points, track.start, zones) : [];
      if (marks.length) {
        const { error } = await client.rpc('activity_marks_publish', { p_activity: w.id, p_marks: marks });
        if (error) {
          // Switched off meanwhile: nothing more goes, and that's no problem.
          if (mine()?.crossed) set({ problem: missingTable(error) ? 'Sharing needs its setup run online first (Settings → Online setup).' : `Crossed paths couldn’t be sent: ${error.message}` });
          return;
        }
      }
    }
    if (own.heatmap) {
      const line = lines.get(w.id) ?? heatLine(track, w.activity!.sport);
      const parts = line ? sharedLines(line, zones) : [];
      const { error } = parts.length ? await client.from('activity_heat').upsert({ activity_id: w.id, sport: w.activity!.sport, day: w.day, lines: parts }, { onConflict: 'person_id,activity_id' }) : await client.from('activity_heat').delete().eq('activity_id', w.id);
      if (error) {
        if (mine()?.heatmap) set({ problem: `The heatmap couldn’t be shared: ${error.message}` });
        return;
      }
    }
    done[w.id] = want;
    savePublished(personId, done);
  }
  savePublished(personId, done);
  set({ problem: null });
}

/** Switches crossed paths or the shared heatmap on or off; off takes back what it published. */
export async function setSharing(personId: string, change: { crossed?: boolean; heatmap?: boolean }): Promise<void> {
  if (!client) throw new Error('Sharing works with LiferOS online.');
  const before = state.shares[personId] ?? { crossed: false, heatmap: false };
  const next = { crossed: change.crossed ?? before.crossed, heatmap: change.heatmap ?? before.heatmap };
  set({ busy: true });
  try {
    const { error } = await client.from('activity_sharing').upsert({ person_id: personId, ...next }, { onConflict: 'person_id' });
    if (error) throw new Error(missingTable(error) ? 'Sharing needs its setup run online first (Settings → Online setup).' : error.message);
    if (before.crossed && !next.crossed) await client.from('activity_marks').delete().eq('person_id', personId);
    if (before.heatmap && !next.heatmap) await client.from('activity_heat').delete().eq('person_id', personId);
    // What was published is published again as it's now shared.
    if (!next.crossed || !next.heatmap) savePublished(personId, {});
    set({ shares: { ...state.shares, [personId]: next }, problem: null });
    await loadSharing();
    void publishPending(personId);
  } finally {
    set({ busy: false });
  }
}

// ---- Privacy zones -----------------------------------------------------------------------------------------------------------

function saveZones(personId: string, zones: PrivacyZone[]) {
  const current = settingsOf(personId) ?? newTraining(personId);
  saveItem({ ...current, sharing: { zones } });
  // Everything is published again with the new zones.
  void publishPending(personId);
}

/** Where most activities start and end: offered as the first zone (home, usually), unless a zone holds it already. */
export function suggestedHome(personId: string): { lat: number; lng: number; count: number } | null {
  const ends: [number, number][] = [];
  for (const w of workoutsState().workouts) {
    const pts = w.activity ? previewPoints(w.activity) : [];
    if (pts.length >= 2) ends.push(pts[0], pts[pts.length - 1]);
  }
  const home = homeGuess(ends);
  return home && !zonesOf(personId).some((z) => metresBetween(z.lat, z.lng, home.lat, home.lng) < z.radiusM) ? home : null;
}

export function addZone(personId: string, name: string, lat: number, lng: number, radiusM: number): void {
  const zones = zonesOf(personId);
  const id = `zone-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  saveZones(personId, [...zones, makeZone(id, name.trim() || (zones.length ? `Place ${zones.length + 1}` : 'Home'), lat, lng, radiusM)].slice(0, 10));
}

export function changeZone(personId: string, id: string, change: { name?: string; radiusM?: number }): void {
  saveZones(
    personId,
    zonesOf(personId).map((z) => (z.id === id ? (change.radiusM && change.radiusM !== z.radiusM ? { ...makeZone(z.id, change.name ?? z.name, z.lat, z.lng, change.radiusM) } : { ...z, ...(change.name !== undefined ? { name: change.name.trim().slice(0, 40) || z.name } : {}) }) : z)),
  );
}

export function removeZone(personId: string, id: string): void {
  saveZones(personId, zonesOf(personId).filter((z) => z.id !== id));
}

// ---- Telling the person ------------------------------------------------------------------------------------------------------

const seenKey = (personId: string) => `liferos.activities.crossed.seen.v1.${personId}`;

/** How far into the person's own activity they met (km or miles), when its route is here. */
async function distanceInto(c: Crossing, personId: string): Promise<string | null> {
  const w = workoutsState().workouts.find((x) => x.id === c.activityId);
  if (!w?.activity) return null;
  const track = await loadTrack(w.id).catch(() => null);
  const worked = track ? work(track, w.activity.sport) : null;
  if (!track || !worked) return null;
  const at = (Date.parse(c.at) - Date.parse(track.start)) / 1000;
  let best = -1;
  let gap = Infinity;
  worked.points.forEach((p, i) => {
    if (p.lat === undefined || Math.abs(p.t - at) > 150) return;
    const d = metresBetween(p.lat, p.lng!, c.lat, c.lng);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best >= 0 ? distanceWords(worked.dist[best], distanceUnitFor(personId), 1) : null;
}

/** How a crossing is told: the CRM's notifyCrossedPaths (handed in, so the phone's answers don't carry the CRM). */
export type TellCrossing = (personId: string, crossingId: number, otherId: string, text: string, excerpt?: string) => boolean;

/** New crossings, each told once (a notification in the person's own space). Needs the CRM open (the bell's). */
export async function tellCrossings(personId: string, nameOf: (id: string) => string, notifyCrossedPaths: TellCrossing): Promise<void> {
  if (!client || state.personId !== personId) return;
  await loadSharing();
  const seen = Number(localStorage.getItem(seenKey(personId)) ?? '0') || 0;
  const fresh = state.crossings.filter((c) => c.id > seen).sort((a, b) => a.id - b.id);
  for (const c of fresh) {
    const w = workoutsState().workouts.find((x) => x.id === c.activityId);
    const into = await distanceInto(c, personId);
    const when = new Date(c.at);
    const day = when.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
    const time = when.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
    const what = w ? `your ${SPORT_WORDS[w.activity!.sport].name.toLowerCase()} “${w.title}”` : 'an activity of yours';
    const told = notifyCrossedPaths(personId, c.id, c.otherId, `You crossed paths with ${nameOf(c.otherId)} on ${day} at ${time}.`, `${into ? `${into} into ` : 'On '}${what}.`);
    if (!told) return;
    localStorage.setItem(seenKey(personId), String(c.id));
  }
}

/** The person's crossings in words (newest first), for the Sharing card and the phone. */
export function crossingLines(personId: string, nameOf: (id: string) => string): { id: number; activityId: string; line: string; at: string }[] {
  return state.crossings.map((c) => {
    const w = workoutsState().workouts.find((x) => x.id === c.activityId);
    const when = new Date(c.at);
    return {
      id: c.id,
      activityId: c.activityId,
      at: c.at,
      line: `${nameOf(c.otherId)}, ${when.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })} at ${when.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}${w ? `, on “${w.title}”` : ''}`,
    };
  });
}

