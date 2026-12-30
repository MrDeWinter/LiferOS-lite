import { parseCsv } from '../csv';
import { saveItem, templeState } from '../temple/store';
import { newTempleId } from '../temple/actions';
import { dayOfTime } from '../temple/days';
import { syncTrainingXp } from './sync';
import { saveTrack } from './trackStore';
import { saveWorkouts, workoutsState } from './workoutStore';
import { activityFromTrack, activityTitle, cleanGear, type TempleGear } from './activity';
import { activityWorkout } from './activityBuild';
import { athleteFor, distanceUnitFor } from './activityView';
import { fromFit, importPlan, parseGpx, parseTcx, stravaRows, trackOfFound, withStrava, type FitData, type FoundActivity, type PlannedImport } from './activityFiles';
import type { Sport } from './track';
import type { Workout } from './workout';

/**
 * Bringing runs, walks, hikes and rides in from files, in the browser: GPX, TCX and FIT
 * files (gzipped too), Strava's export (a .zip with activities.csv and a file for each activity) and Garmin's (a .zip
 * of .zips of FIT files). Everything is read on this device; only what the person brings in is saved, as their own
 * activities with their tracks. Imported history earns XP only for what was done in the week before it came in
 * (xp.ts `earnsXp`), and the same file brought in twice adds nothing (each id is made from where it came from).
 */

export interface ReadResult {
  found: FoundActivity[];
  /** Files that couldn't be read, in words. */
  problems: string[];
}

const ext = (name: string) => name.toLowerCase().replace(/\.gz$/, '').split('.').pop() ?? '';

async function gunzip(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

const text = (bytes: ArrayBuffer) => new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '').trim();

async function readFit(bytes: ArrayBuffer): Promise<FitData> {
  const { default: FitParser } = await import('fit-file-parser');
  return (await new FitParser({ force: true, mode: 'list', speedUnit: 'm/s', lengthUnit: 'm', temperatureUnit: 'celsius' }).parseAsync(bytes)) as unknown as FitData;
}

/** One file's activities (GPX, TCX or FIT; gzipped or not). */
async function readOne(name: string, bytes: ArrayBuffer, source?: FoundActivity['source']): Promise<FoundActivity[]> {
  const body = name.toLowerCase().endsWith('.gz') ? await gunzip(bytes) : bytes;
  const kind = ext(name);
  if (kind === 'gpx') return parseGpx(text(body), name, source);
  if (kind === 'tcx') return parseTcx(text(body), name, source);
  if (kind === 'fit') {
    const found = fromFit(await readFit(body), name, source);
    return found ? [found] : [];
  }
  return [];
}

/** Strava's export: its list (activities.csv) names each activity's file and says its name, kind and gear. */
async function readStrava(zip: import('jszip'), problems: string[], progress: (name: string) => void): Promise<FoundActivity[]> {
  const list = zip.file(/(^|\/)activities\.csv$/i)[0];
  const rows = list ? stravaRows(parseCsv(await list.async('string'))) : [];
  const out: FoundActivity[] = [];
  for (const row of rows) {
    progress(row.name || row.filename || row.id);
    let found: FoundActivity | null = null;
    if (row.filename) {
      const entry = zip.file(row.filename) ?? zip.file(new RegExp(`(^|/)${row.filename.split('/').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))[0];
      if (entry) {
        try {
          found = (await readOne(row.filename, await entry.async('arraybuffer'), 'strava'))[0] ?? null;
        } catch {
          problems.push(`${row.filename} couldn’t be read; its numbers from Strava’s list came in instead.`);
        }
      }
    }
    const made = withStrava(found, row);
    if (made) out.push(made);
  }
  return out;
}

/** Any .zip: Strava's export, or files (and .zips of files, as Garmin's export has them) inside it. */
async function readZip(name: string, bytes: ArrayBuffer, problems: string[], progress: (name: string) => void, depth = 0): Promise<FoundActivity[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  if (zip.file(/(^|\/)activities\.csv$/i).length && zip.file(/(^|\/)activities\//i).length) return readStrava(zip, problems, progress);
  const out: FoundActivity[] = [];
  const garmin = Boolean(zip.file(/DI_CONNECT|UploadedFiles/i).length) || /garmin|uploadedfiles/i.test(name);
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const inner = entry.name.toLowerCase();
    try {
      if (inner.endsWith('.zip') && depth < 2) out.push(...(await readZip(entry.name, await entry.async('arraybuffer'), problems, progress, depth + 1)));
      else if (/\.(gpx|tcx|fit)(\.gz)?$/.test(inner)) {
        progress(entry.name);
        out.push(...(await readOne(entry.name, await entry.async('arraybuffer'), garmin || depth > 0 ? 'garmin' : undefined)));
      }
    } catch {
      problems.push(`${entry.name} couldn’t be read.`);
    }
  }
  return out;
}

/** Reads what the person picked: files and archives, on this device. */
export async function readActivityFiles(files: readonly File[], onProgress?: (what: string, done: number) => void): Promise<ReadResult> {
  const found: FoundActivity[] = [];
  const problems: string[] = [];
  let done = 0;
  const progress = (what: string) => {
    done += 1;
    onProgress?.(what, done);
  };
  for (const file of files) {
    const lower = file.name.toLowerCase();
    try {
      const bytes = await file.arrayBuffer();
      if (lower.endsWith('.zip')) found.push(...(await readZip(file.name, bytes, problems, progress)));
      else if (/\.(gpx|tcx|fit)(\.gz)?$/.test(lower)) {
        progress(file.name);
        const read = await readOne(file.name, bytes);
        if (!read.length) problems.push(`${file.name} has no activity with times in it.`);
        found.push(...read);
      } else problems.push(`${file.name} isn’t a file LiferOS reads (GPX, TCX, FIT, or a .zip of them).`);
    } catch {
      problems.push(`${file.name} couldn’t be read: it may be damaged, or not what its name says.`);
    }
  }
  return { found, problems };
}

/** What's new among what was read, against the person's activities now. */
export const planImports = (found: readonly FoundActivity[]): PlannedImport[] => importPlan(found, workoutsState().workouts);

export interface ImportDone {
  added: number;
  /** When it came in (`imported.at`): an import is taken back whole by it. */
  at: string;
  gear: string[];
  /** Ones that couldn't be worked out (no time, no points and no totals). */
  skipped: number;
}

/**
 * Saves the activities picked (each with the sport chosen): their tracks, then the workouts in one go, then their XP.
 * Gear Strava named that the person doesn't have yet is added (shoes for runs, walks and hikes; a bike for rides).
 */
export async function bringIn(personId: string, picked: readonly { plan: PlannedImport; sport: Sport }[], onProgress?: (done: number, total: number) => void): Promise<ImportDone> {
  const at = new Date().toISOString();
  const athlete = athleteFor(personId);
  const unit = distanceUnitFor(personId);
  const gear = templeState().items.filter((i): i is TempleGear => i.kind === 'gear');
  const gearByName = new Map(gear.map((g) => [g.title.toLowerCase(), g]));
  const newGear: string[] = [];
  const workouts: Workout[] = [];
  let skipped = 0;
  for (const [k, { plan, sport }] of picked.entries()) {
    const f = plan.found;
    let gearId: string | undefined;
    if (f.gear) {
      let g = gearByName.get(f.gear.toLowerCase());
      if (!g) {
        g = cleanGear({ kind: 'gear', id: newTempleId('gear'), title: f.gear, type: sport === 'ride' ? 'bike' : 'shoes', sports: sport === 'ride' ? ['ride'] : ['run', 'walk', 'hike'], notes: `Brought in from ${f.source === 'strava' ? 'Strava' : 'a file'}.` }, at) ?? undefined;
        if (g) {
          saveItem(g);
          gearByName.set(g.title.toLowerCase(), g);
          newGear.push(g.title);
        }
      }
      gearId = g?.id;
    }
    const track = trackOfFound(f, plan.id);
    const activity = activityFromTrack(track, { sport, ...(f.indoor ? { indoor: true } : {}), ...(gearId ? { gearId } : {}), sensors: ['file'], ...(f.totals ? { distanceM: f.totals.distanceM ?? 0, movingS: f.totals.movingS ?? f.elapsedS, elapsedS: f.elapsedS, timerS: f.totals.movingS ?? f.elapsedS, splits: [], splitUnit: unit } : {}) }, athlete, unit);
    if (!activity || (!track && !f.totals)) {
      skipped += 1;
      continue;
    }
    if (track) await saveTrack(track);
    const start = new Date(f.start);
    const workout = activityWorkout(
      {
        id: plan.id,
        day: dayOfTime(f.start),
        title: f.title || activityTitle(sport, start, Boolean(f.indoor)),
        startedAt: f.start,
        endedAt: new Date(start.getTime() + Math.max(activity.elapsedS, f.elapsedS) * 1000).toISOString(),
        ...(f.notes ? { notes: f.notes } : {}),
        device: 'import',
        imported: { from: f.source, at },
      },
      activity,
      athlete,
    );
    if (workout) workouts.push(workout);
    else skipped += 1;
    onProgress?.(k + 1, picked.length);
  }
  await saveWorkouts(workouts);
  syncTrainingXp(personId);
  return { added: workouts.length, at, gear: newGear, skipped };
}
