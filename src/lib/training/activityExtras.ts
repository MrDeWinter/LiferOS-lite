import { templeState } from '../temple/store';
import type { TempleTraining } from '../temple/record';
import { decodeTrack, encodeTrack, work } from './track';
import { elevationSamples, surfaceLine, surfaceOf, surfaceQuery, weatherAt, withGround, ELEVATION_BATCH, type OsmWay } from './extras';
import { reworked } from './activityBuild';
import { athleteFor } from './activityView';
import { trainingItemId } from './plan';
import { loadTrack, saveTrack } from './trackStore';
import { saveWorkout, workoutsState } from './workoutStore';
import type { Workout } from './workout';

/**
 * What an activity learns from the world, asked from this browser: the ground's height
 * along its route and the weather when it started from Open-Meteo (free, no key; the elevation is the Copernicus DEM
 * GLO-90, both CC BY 4.0, credited where they show), and the surface and kind of way from OpenStreetMap through Odin's
 * Overpass proxy (the desktop app: the website has no Odin). Each is asked for on an activity's page; the weather (and,
 * if the person switched it on, the ground) also by itself for a new activity. What goes out: for the weather, the start
 * to about a kilometre and the hour; for the ground and the surface, the route's points; nothing else, no name.
 */

export class LookupProblem extends Error {}

const settingsOf = (personId: string) => templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId));
const workoutOf = (id: string) => workoutsState().workouts.find((w) => w.id === id && w.activity);

async function save(workout: Workout): Promise<void> {
  await saveWorkout(workout);
}

/** The ground's height along the route, in place of the GPS's (the climbing worked out again). */
export async function lookUpGround(personId: string, id: string): Promise<void> {
  const w = workoutOf(id);
  if (!w?.activity?.track || w.activity.indoor) throw new LookupProblem('It has no route to look the ground up along.');
  const track = await loadTrack(id);
  const points = track ? decodeTrack(track) : null;
  if (!track || !points) throw new LookupProblem('Its route couldn’t be read just now.');
  const samples = elevationSamples(points);
  if (samples.length < 2) throw new LookupProblem('It has no route to look the ground up along.');
  const heights: number[] = [];
  for (let i = 0; i < samples.length; i += ELEVATION_BATCH) {
    const batch = samples.slice(i, i + ELEVATION_BATCH);
    const lat = batch.map((k) => points[k].lat!.toFixed(5)).join(',');
    const lng = batch.map((k) => points[k].lng!.toFixed(5)).join(',');
    let response: Response;
    try {
      response = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`, { signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new LookupProblem('Open-Meteo couldn’t be reached. Check the connection and try again.');
    }
    if (response.status === 429) throw new LookupProblem('Open-Meteo is busy (too many questions today). Try again tomorrow.');
    if (!response.ok) throw new LookupProblem(`Open-Meteo didn’t answer (${response.status}). Try again later.`);
    const got = ((await response.json().catch(() => null)) as { elevation?: number[] } | null)?.elevation;
    if (!Array.isArray(got) || got.length !== batch.length) throw new LookupProblem('Open-Meteo’s answer couldn’t be read.');
    heights.push(...got);
  }
  const grounded = withGround(points, samples, heights);
  if (!grounded) throw new LookupProblem('Open-Meteo’s answer couldn’t be read.');
  const next = encodeTrack({ id: track.id, start: track.start, pauses: track.pauses, laps: track.laps, from: { ...(track.from ?? {}), alt: 'ground' } }, grounded);
  const activity = reworked({ ...w.activity, sensors: [...new Set([...(w.activity.sensors ?? []).filter((s) => s !== 'barometer'), 'ground'])] }, next, athleteFor(personId, w.day));
  if (!activity) throw new LookupProblem('The activity couldn’t be worked out again.');
  await saveTrack(next);
  await save({ ...w, activity });
}

/** The weather in the hour it started, where it started (to about a kilometre). */
export async function lookUpWeather(id: string): Promise<void> {
  const w = workoutOf(id);
  if (!w?.activity) throw new LookupProblem('That activity isn’t here any more.');
  let at: [number, number] | null = null;
  const track = w.activity.track ? await loadTrack(id).catch(() => null) : null;
  const first = track ? decodeTrack(track)?.find((p) => p.lat !== undefined) : undefined;
  if (first) at = [first.lat!, first.lng!];
  else if (w.activity.bounds) at = [(w.activity.bounds[0] + w.activity.bounds[2]) / 2, (w.activity.bounds[1] + w.activity.bounds[3]) / 2];
  if (!at) throw new LookupProblem('It has no place to look the weather up for (indoors, or no route).');
  const day = w.startedAt.slice(0, 10);
  const recent = Date.now() - Date.parse(w.startedAt) < 80 * 86_400_000;
  const base = recent ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive';
  const url = `${base}?latitude=${at[0].toFixed(2)}&longitude=${at[1].toFixed(2)}&start_date=${day}&end_date=${day}&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code&timezone=GMT`;
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new LookupProblem('Open-Meteo couldn’t be reached. Check the connection and try again.');
  }
  if (!response.ok) throw new LookupProblem(response.status === 400 ? 'Open-Meteo has no weather for that day yet (the past few days come a little later). Try again in a few days.' : `Open-Meteo didn’t answer (${response.status}). Try again later.`);
  const weather = weatherAt(await response.json().catch(() => null), w.startedAt);
  if (!weather) throw new LookupProblem('Open-Meteo had no weather for that hour.');
  const now = workoutOf(id);
  if (now?.activity) await save({ ...now, activity: { ...now.activity, weather } });
}

/** How it was underfoot and the kind of way, from OpenStreetMap (the desktop app: through Odin's Overpass proxy). */
export async function lookUpSurface(id: string): Promise<void> {
  const w = workoutOf(id);
  if (!w?.activity?.track || w.activity.indoor) throw new LookupProblem('It has no route to look the surface up along.');
  const track = await loadTrack(id);
  const worked = track ? work(track, w.activity.sport) : null;
  if (!worked?.outdoors) throw new LookupProblem('Its route couldn’t be read just now.');
  const route = worked.points.map((p) => [p.lat!, p.lng!] as [number, number]);
  let response: Response;
  try {
    response = await fetch('/api/overpass', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(surfaceQuery(surfaceLine(route)))}`, signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new LookupProblem('OpenStreetMap couldn’t be reached. Check the connection and try again.');
  }
  if (response.status === 404) throw new LookupProblem('The surface is looked up through Odin, which is in the desktop app.');
  if (!response.ok) throw new LookupProblem('OpenStreetMap’s public servers are busy or not answering. It isn’t you: try again in a few minutes.');
  const json = (await response.json().catch(() => null)) as { elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] } | null;
  if (!json?.elements) throw new LookupProblem('OpenStreetMap’s answer couldn’t be read.');
  const ways: OsmWay[] = json.elements.filter((e) => e.type === 'way' && e.tags && e.geometry).map((e) => ({ tags: e.tags!, geometry: e.geometry! }));
  const surface = surfaceOf(route, ways);
  if (!surface) throw new LookupProblem('The route was too short to say.');
  const now = workoutOf(id);
  if (now?.activity) await save({ ...now, activity: { ...now.activity, surface } });
}

/**
 * A new activity's look-ups, as the person set them (weather on, the ground off, unless they chose otherwise), in the
 * background: a failure leaves the activity as it was (each can be asked for again on its page).
 */
export async function lookUpNew(personId: string, id: string): Promise<void> {
  const lookups = settingsOf(personId)?.lookups;
  const w = workoutOf(id);
  if (!w?.activity || w.activity.indoor) return;
  if (lookups?.ground && w.activity.track && !w.activity.sensors?.includes('barometer') && !w.activity.sensors?.includes('ground')) await lookUpGround(personId, id).catch(() => undefined);
  if (lookups?.weather !== false && !workoutOf(id)?.activity?.weather) await lookUpWeather(id).catch(() => undefined);
}
