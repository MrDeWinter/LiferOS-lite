import { addDays, dayKey } from '../temple/days';
import { templeState } from '../temple/store';
import { bodyFacts, healthState } from '../temple/healthStore';
import { median, valuesBefore } from '../temple/health';
import { ageOf, maxHeartRate, restingKcal } from '../temple/bodyStats';
import type { TempleTraining } from '../temple/record';
import { setsWords, shownWeight, trainingItemId } from './plan';
import { BEST_DISTANCES, HR_ZONE_WORDS, chartSamples, routeForMap, zoneEdges, type Athlete, type ChartSample, type Sport, type Track, type TrackSources } from './track';
import { SPORT_WORDS, gearDistances, type ActivitySummary, type TempleGear } from './activity';
import { activityBestsIn } from './xp';
import { surfaceLines, weatherLine } from './extras';
import { workSets, workoutVolumeKg, type Workout } from './workout';

/**
 * An activity as its page shows it, worked out the same way for the computer's page and the
 * phone's (src/lib/companion/training.ts): the summary, the graphs' samples, the route for the map, heart-rate zones,
 * bests, and the person's body as the formulas take it. Reads the person's stores; the formulas are track.ts's.
 */

/** The person as the formulas take them: body (the Body tab, Health Connect's weight), heart rates, resting calories. */
export function athleteFor(personId: string, today = dayKey()): Athlete {
  const facts = bodyFacts(personId);
  const settings = templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId));
  const days = healthState().personId === personId ? healthState().days : {};
  // The heart's rest: its usual over the last month (today's too), else a common 60.
  const rest = median(valuesBefore(days, addDays(today, 1), (d) => d.restingHr));
  return {
    ...(facts.weightKg ? { weightKg: facts.weightKg } : {}),
    ...(facts.heightCm ? { heightCm: facts.heightCm } : {}),
    ...(ageOf(facts.birthYear) !== undefined ? { age: ageOf(facts.birthYear) } : {}),
    ...(facts.sex ? { sex: facts.sex } : {}),
    maxHr: settings?.maxHr ?? maxHeartRate(facts),
    restHr: rest ?? 60,
    restingKcal: restingKcal(facts),
  };
}

/** The person's distance unit for activities (their training settings; km unless they chose miles). */
export function distanceUnitFor(personId: string): 'km' | 'mi' {
  const settings = templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId));
  return settings?.distanceUnit === 'mi' ? 'mi' : 'km';
}

export interface ActivityView {
  id: string;
  title: string;
  day: string;
  startedAt: string;
  endedAt: string;
  notes?: string;
  sport: Sport;
  unit: 'km' | 'mi';
  summary: ActivitySummary;
  /** The graphs (about 300 samples). */
  samples: ChartSample[];
  /** The route for the map ([longitude, latitude] each, with its distance in metres), or null without one. */
  route: { coords: [number, number][]; dist: number[] } | null;
  /** Heart-rate zones: each zone's lowest bpm, its words and the seconds in it. */
  zones: { from: number; words: string; seconds: number }[] | null;
  /** Its best times over each distance, and which are new bests (faster than every earlier run). */
  bests: { key: string; label: string; seconds: number; best: boolean }[];
  gear: { id: string; title: string; metres: number } | null;
  /** Where the track's streams came from. */
  from: TrackSources;
  /** The track is kept but couldn't be read here (offline, say): the numbers stand, without map or graphs. */
  trackMissing?: boolean;
  /** What it learned from the world, in words: the weather, the surface and ways, the ground's height used. */
  world?: { weather?: string; surface?: string; ways?: string; ground?: boolean; credit: string };
  /** A strength session: its sets done, the weight lifted, and each exercise's sets in words. */
  strength?: { sets: number; lifted?: string; exercises: { name: string; sets: string }[] };
}

/** An activity's page, from its workout and (when there is one) its track. */
export function activityView(workout: Workout, track: Track | null, athlete: Athlete, all: readonly Workout[], gear: readonly TempleGear[], samples = 300, weightUnit: 'kg' | 'lb' = 'kg'): ActivityView | null {
  const a = workout.activity;
  if (!a) return null;
  const unit = a.splitUnit;
  const edges = zoneEdges(athlete);
  const newBests = new Set(activityBestsIn(workout, all).map((b) => b.key));
  const g = a.gearId ? gear.find((x) => x.id === a.gearId) : undefined;
  return {
    id: workout.id,
    title: workout.title,
    day: workout.day,
    startedAt: workout.startedAt,
    endedAt: workout.endedAt,
    ...(workout.notes ? { notes: workout.notes } : {}),
    sport: a.sport,
    unit,
    summary: a,
    samples: track ? chartSamples(track, a.sport, athlete, samples) : [],
    route: track ? routeForMap(track, a.sport) : null,
    zones: a.zones && edges ? a.zones.map((seconds, i) => ({ from: edges[i], words: HR_ZONE_WORDS[i], seconds })) : null,
    bests: BEST_DISTANCES.filter((d) => a.bests?.[d.key] !== undefined).map((d) => ({ key: d.key, label: d.label, seconds: a.bests![d.key], best: newBests.has(d.key) })),
    gear: g ? { id: g.id, title: g.title, metres: gearDistances([g], all).get(g.id) ?? 0 } : null,
    from: track?.from ?? {},
    ...(a.sport === 'strength' && workout.exercises.length ? { strength: strengthWords(workout, weightUnit) } : {}),
    ...(a.track && !track ? { trackMissing: true } : {}),
    ...(a.weather || a.surface || a.sensors?.includes('ground')
      ? {
          world: {
            ...(a.weather ? { weather: weatherLine(a.weather) } : {}),
            ...(a.surface ? { surface: surfaceLines(a.surface).surface, ways: surfaceLines(a.surface).ways } : {}),
            ...(a.sensors?.includes('ground') ? { ground: true } : {}),
            credit: [a.weather || a.sensors?.includes('ground') ? 'Weather and ground: Open-Meteo (CC BY 4.0)' : '', a.surface ? 'Ways: © OpenStreetMap contributors' : ''].filter(Boolean).join(' · '),
          },
        }
      : {}),
  };
}

/** A strength session's sets in words, for its page on the phone (the computer draws them itself). */
function strengthWords(w: Workout, unit: 'kg' | 'lb'): NonNullable<ActivityView['strength']> {
  const lifted = workoutVolumeKg(w);
  return {
    sets: workSets(w),
    ...(lifted > 0 ? { lifted: `${Math.round(shownWeight(lifted, unit)).toLocaleString('en-GB')} ${unit}` } : {}),
    exercises: w.exercises.map((e) => ({ name: e.name, sets: setsWords(e.sets.map(({ rir: _rir, ...s }) => s), unit) })),
  };
}

/** The activities among workouts (newest first, as workouts are kept). */
export const activitiesOf = (workouts: readonly Workout[]) => workouts.filter((w) => w.activity);

/** A short line for lists: "5.24 km · 31:04 · 5:56 /km". */
export function activityLine(a: ActivitySummary): string {
  const unitM = a.splitUnit === 'mi' ? 1609.344 : 1000;
  const dist = a.distanceM >= 100 ? `${(a.distanceM / unitM).toFixed(2)} ${a.splitUnit}` : null;
  const s = Math.round(a.movingS);
  const time = s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  let rate: string | null = null;
  if (a.distanceM >= 100 && a.movingS > 0) {
    if (a.sport === 'ride') rate = `${((a.distanceM / a.movingS) * 3.6 * (a.splitUnit === 'mi' ? 1000 / 1609.344 : 1)).toFixed(1)} ${a.splitUnit === 'mi' ? 'mph' : 'km/h'}`;
    else {
      const per = Math.round((a.movingS / a.distanceM) * unitM);
      rate = `${Math.floor(per / 60)}:${String(per % 60).padStart(2, '0')} /${a.splitUnit}`;
    }
  }
  return [SPORT_WORDS[a.sport].name, dist, time, rate].filter(Boolean).join(' · ');
}
