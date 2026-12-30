import { isDistanceSport } from './track';
import type { Workout } from './workout';

/**
 * One run, walk, hike or ride, kept once (a long walk came in four times). Google Fit
 * writes a walk into Health Connect while it's still going and writes it again, under a new id, each time it grows
 * (1.98 km, then 3.98, then 5.80 km, all from 14:23), and it saw the walk LiferCompanion was recording too. Each new id
 * was a new activity to LiferOS, with its own XP. Pure: the window's saves and the Temple's leader both use it.
 */

/** Two times' overlap, as a share of the shorter. */
export const overlapShare = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(1, Math.min(a1 - a0, b1 - b0));

const spanOf = (w: Workout): [number, number] | null => {
  const a = Date.parse(w.startedAt);
  const b = Date.parse(w.endedAt);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
};

/** A run, walk, hike or ride (timed kinds such as strength are never the same as a walk around them). */
const moving = (w: Workout) => Boolean(w.activity && isDistanceSport(w.activity.sport) && spanOf(w));

export const fromHealthConnect = (w: Workout) => w.imported?.from === 'health';

/** The same activity: more than half of the shorter of the two overlaps the other. */
export function sameActivity(a: Workout, b: Workout): boolean {
  const x = spanOf(a);
  const y = spanOf(b);
  return Boolean(x && y && overlapShare(x[0], x[1], y[0], y[1]) > 0.5);
}

/**
 * Which copy stays, best first: one the person recorded or brought in from a file over Health Connect's; between
 * Health Connect's, the one that ran longest (the finished walk), then the furthest, then the last to come in.
 */
function better(a: Workout, b: Workout): number {
  const ha = fromHealthConnect(a);
  const hb = fromHealthConnect(b);
  if (ha !== hb) return ha ? 1 : -1;
  const [a0, a1] = spanOf(a)!;
  const [b0, b1] = spanOf(b)!;
  return b1 - b0 - (a1 - a0) || (b.activity?.distanceM ?? 0) - (a.activity?.distanceM ?? 0) || (b.imported?.at ?? '').localeCompare(a.imported?.at ?? '') || a.id.localeCompare(b.id);
}

/**
 * Health Connect's copies of activities LiferOS already keeps, to take out. Only ever a Health Connect copy: the
 * person's own recordings and files brought in all stay, even when two of them overlap.
 */
export function duplicateImports(workouts: readonly Workout[]): string[] {
  const kept: Workout[] = [];
  const out: string[] = [];
  for (const w of workouts.filter(moving).sort(better)) {
    if (fromHealthConnect(w) && kept.some((k) => sameActivity(k, w))) out.push(w.id);
    else kept.push(w);
  }
  return out;
}

/** The activity a new Health Connect copy is the same as, which stays instead of it; null when the copy is wanted. */
export function keptInstead(copy: Workout, workouts: readonly Workout[]): Workout | null {
  const all = [...workouts.filter((w) => w.id !== copy.id), copy];
  if (!duplicateImports(all).includes(copy.id)) return null;
  return all.filter((w) => w.id !== copy.id && moving(w) && sameActivity(w, copy)).sort(better)[0] ?? null;
}
