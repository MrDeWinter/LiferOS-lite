import { parseCsv, parseNumber } from '../csv';
import { addDays, dayKey } from '../temple/days';
import { EQUIPMENT, fold, type Exercise, type ExerciseRef } from './library';
import { LB_PER_KG, shownWeight } from './plan';
import { withExerciseFacts } from './progress';
import { cleanWorkout, type DoneSet, type ImportSource, type Workout } from './workout';
import { IMPORTED_XP_DAYS, earnsXp } from './xp';

/**
 * Workouts from other apps, and out to them: Strong's and Hevy's CSV exports, or any
 * CSV whose columns the person matches, read into LiferOS's own workouts; and every workout written out as Strong's CSV
 * (which Hevy and other apps read too). Pure: the dialog (TrainingImport.tsx) reads the file and saves what this
 * makes. The CRM's import is the pattern: columns matched by name, values read as people write them, every exercise
 * name matched to the library and checked by the person, a preview, and what's left out listed with why.
 *
 * Imported workouts are the person's history: they count for bests, suggestions and the muscle map, and earn XP only
 * when they were done within IMPORTED_XP_DAYS before they were brought in (xp.ts). Each has an id
 * made from where it came from, when it started and its title, so bringing the same file in again adds nothing twice.
 */

// ---- The columns -----------------------------------------------------------------------------------------------------

export type ImportField =
  | 'date'
  | 'end'
  | 'title'
  | 'duration'
  | 'exercise'
  | 'setOrder'
  | 'setType'
  | 'weight'
  | 'weightUnit'
  | 'reps'
  | 'distance'
  | 'distanceUnit'
  | 'seconds'
  | 'rpe'
  | 'rir'
  | 'notes'
  | 'workoutNotes';

export const IMPORT_FIELDS: { field: ImportField; label: string; needed?: boolean }[] = [
  { field: 'date', label: 'When it started (day and time)', needed: true },
  { field: 'end', label: 'When it ended' },
  { field: 'title', label: 'Workout name' },
  { field: 'duration', label: 'How long the workout took' },
  { field: 'exercise', label: 'Exercise', needed: true },
  { field: 'setOrder', label: 'Set number' },
  { field: 'setType', label: 'Kind of set (warm-up, drop…)' },
  { field: 'weight', label: 'Weight' },
  { field: 'weightUnit', label: 'Weight unit (kg or lb)' },
  { field: 'reps', label: 'Reps' },
  { field: 'distance', label: 'Distance' },
  { field: 'distanceUnit', label: 'Distance unit' },
  { field: 'seconds', label: 'Seconds (of a set)' },
  { field: 'rpe', label: 'Effort (RPE, 1–10)' },
  { field: 'rir', label: 'Reps left in reserve' },
  { field: 'notes', label: 'Exercise notes' },
  { field: 'workoutNotes', label: 'Workout notes' },
];

export type Columns = Partial<Record<ImportField, number>>;

const key = (header: string) => fold(header).replace(/[^a-z0-9]+/g, ' ').trim();

/** Each field's usual column names (Strong's, Hevy's and the usual ones), most telling first. */
const NAMES: Record<ImportField, string[]> = {
  date: ['date', 'start time', 'starttime', 'start', 'started', 'workout date', 'datetime', 'date time', 'day'],
  end: ['end time', 'endtime', 'end', 'ended', 'finished'],
  title: ['workout name', 'title', 'workout', 'routine', 'session', 'name'],
  duration: ['duration', 'workout duration', 'length', 'workout time'],
  exercise: ['exercise name', 'exercise title', 'exercise', 'movement', 'lift'],
  setOrder: ['set order', 'set index', 'set number', 'set no', 'set'],
  setType: ['set type', 'type', 'kind'],
  weight: ['weight', 'weight kg', 'weight lbs', 'weight lb', 'load', 'kg', 'lbs', 'lb'],
  weightUnit: ['weight unit', 'unit', 'units'],
  reps: ['reps', 'repetitions', 'rep'],
  distance: ['distance', 'distance km', 'distance miles', 'distance m', 'km', 'miles'],
  distanceUnit: ['distance unit'],
  seconds: ['seconds', 'duration seconds', 'time seconds', 'secs', 'time'],
  rpe: ['rpe'],
  rir: ['rir', 'reps in reserve'],
  notes: ['notes', 'exercise notes', 'set notes', 'note'],
  workoutNotes: ['workout notes', 'description', 'comment'],
};

export type ImportFormat = 'strong' | 'hevy' | 'csv';
export const FORMAT_LABELS: Record<ImportFormat, string> = { strong: 'Strong', hevy: 'Hevy', csv: 'a CSV file' };

/** Which app made a file, from its column names. */
export function formatOf(headers: readonly string[]): ImportFormat {
  const has = (name: string) => headers.some((h) => key(h) === name);
  if (has('exercise title') && has('start time') && (has('weight kg') || has('weight lbs'))) return 'hevy';
  if (has('exercise name') && has('set order') && has('workout name')) return 'strong';
  return 'csv';
}

/**
 * Columns matched to fields by their names (a name used once): Strong's "Duration" is the workout's, Hevy's
 * "duration_seconds" a set's.
 */
export function guessColumns(headers: readonly string[]): Columns {
  const keys = headers.map(key);
  const used = new Set<number>();
  const out: Columns = {};
  for (const { field } of IMPORT_FIELDS) {
    for (const name of NAMES[field]) {
      const at = keys.findIndex((k, i) => k === name && !used.has(i));
      if (at >= 0) {
        out[field] = at;
        used.add(at);
        break;
      }
    }
  }
  return out;
}

/** The unit a column's own name gives (Hevy's weight_lbs, distance_miles). */
export function unitsOf(headers: readonly string[], columns: Columns): { weight?: 'kg' | 'lb'; distance?: 'km' | 'mi' } {
  const w = columns.weight !== undefined ? key(headers[columns.weight] ?? '') : '';
  const d = columns.distance !== undefined ? key(headers[columns.distance] ?? '') : '';
  return {
    ...(/\b(lbs?|pounds)\b/.test(w) ? { weight: 'lb' as const } : /\bkg\b/.test(w) ? { weight: 'kg' as const } : {}),
    ...(/\b(miles?|mi)\b/.test(d) ? { distance: 'mi' as const } : /\bkm\b/.test(d) ? { distance: 'km' as const } : {}),
  };
}

// ---- Values --------------------------------------------------------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (word: string) => MONTHS.indexOf(fold(word).slice(0, 3));

/** A time as apps write it, on the person's clock: "2026-11-08 18:02:11", "8 Nov 2026, 18:02", "Nov 8, 2026, 6:02 PM", "08/11/2026 18:02". */
export function parseWhen(text: string, dayFirst = true): Date | null {
  const t = text.trim();
  const hour = (h: string, ampm?: string) => (ampm ? (Number(h) % 12) + (/p/i.test(ampm) ? 12 : 0) : Number(h));
  const make = (y: number, m: number, d: number, h = 12, min = 0, s = 0) => {
    const date = new Date(y, m, d, h, min, s);
    return date.getFullYear() === y && date.getMonth() === m && date.getDate() === d && h < 24 && min < 60 ? date : null;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (m) {
    // With a zone (an ISO time from some exports), the moment it names.
    if (/(Z|[+-]\d{2}:?\d{2})$/.test(t) && Number.isFinite(Date.parse(t))) return new Date(t);
    return make(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4] ? Number(m[4]) : 12, m[5] ? Number(m[5]) : 0, m[6] ? Number(m[6]) : 0);
  }
  m = /^(\d{1,2})\.? ([A-Za-zé]{3,9})\.? (\d{4}),?(?: (\d{1,2}):(\d{2})(?::\d{2})? ?([AaPp][Mm])?)?$/.exec(t);
  if (m && monthOf(m[2]!) >= 0) return make(Number(m[3]), monthOf(m[2]!), Number(m[1]), m[4] ? hour(m[4], m[6]) : 12, m[5] ? Number(m[5]) : 0);
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4}),?(?: (?:at )?(\d{1,2}):(\d{2})(?::\d{2})? ?([AaPp][Mm])?)?$/.exec(t);
  if (m && monthOf(m[1]!) >= 0) return make(Number(m[3]), monthOf(m[1]!), Number(m[2]), m[4] ? hour(m[4], m[6]) : 12, m[5] ? Number(m[5]) : 0);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4}),?(?: (\d{1,2}):(\d{2})(?::\d{2})? ?([AaPp][Mm])?)?$/.exec(t);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    const [d, mo] = a > 12 ? [a, b] : b > 12 ? [b, a] : dayFirst ? [a, b] : [b, a];
    return make(year, mo - 1, d, m[4] ? hour(m[4], m[6]) : 12, m[5] ? Number(m[5]) : 0);
  }
  return null;
}

/** How long, in minutes: "1h 2m", "45m", "62 min", "1:02:00", or seconds as a plain number (Strong's newer files). */
export function parseMinutes(text: string): number | undefined {
  const t = fold(text.trim());
  if (!t) return undefined;
  const hms = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (hms) return hms[3] !== undefined ? Number(hms[1]) * 60 + Number(hms[2]) + Number(hms[3]) / 60 : Number(hms[1]) + Number(hms[2]) / 60;
  const parts = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)\b/g)];
  if (parts.length) {
    return parts.reduce((n, p) => {
      const v = Number(p[1]!.replace(',', '.'));
      return n + (p[2]!.startsWith('h') ? v * 60 : p[2]!.startsWith('s') ? v / 60 : v);
    }, 0);
  }
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? (n > 600 ? n / 60 : n) : undefined;
}

/** The kind of set from Strong's set order ("W", "D", a number) or Hevy's set type ("warmup", "dropset", "normal", "failure"). */
function kindOf(setType: string, setOrder: string): DoneSet['kind'] | 'skip' {
  const t = fold(`${setType} ${setOrder}`);
  if (/rest/.test(t)) return 'skip';
  if (/warm|^\s*w\b|\bw\s*$/.test(t)) return 'warmup';
  if (/drop|^\s*d\b|\bd\s*$/.test(t)) return 'drop';
  return 'work';
}

// ---- Reading a file into workouts ------------------------------------------------------------------------------------

export interface ImportTable {
  headers: string[];
  rows: string[][];
}

export function readImportFile(text: string): ImportTable {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
  const [head, ...body] = rows;
  if (!head) throw new Error('The file is empty.');
  return { headers: head.map((h, i) => h.trim() || `Column ${i + 1}`), rows: body };
}

export interface ImportOptions {
  /** The unit weights are in when the file doesn't say (Strong writes the app's unit). */
  weightUnit: 'kg' | 'lb';
  distanceUnit: 'km' | 'mi';
  /** How the person's region writes days (3/2/2026 is 3 February). */
  dayFirst: boolean;
}

/** A workout as the file has it, its exercises by the names it uses, before they're matched to the library. */
export interface DraftWorkout {
  key: string;
  title: string;
  startedAt: string;
  endedAt: string;
  /** The file said how long it took (or when it ended); otherwise it's worked out from its sets. */
  timed: boolean;
  notes?: string;
  exercises: { name: string; sets: DoneSet[]; notes?: string }[];
}

export interface ReadResult {
  workouts: DraftWorkout[];
  /** Lines that couldn't be used, each with why (line numbers as a spreadsheet counts them, the names on line 1). */
  problems: { line: number; why: string }[];
  /** Lines with no set in them (no reps, time or distance): left out without fuss. */
  emptyLines: number;
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function readWorkouts(table: ImportTable, columns: Columns, options: ImportOptions): ReadResult {
  const units = unitsOf(table.headers, columns);
  const cell = (row: string[], field: ImportField) => (columns[field] !== undefined ? (row[columns[field]!] ?? '').trim() : '');
  const groups = new Map<string, DraftWorkout & { last?: string }>();
  const problems: ReadResult['problems'] = [];
  let emptyLines = 0;
  table.rows.forEach((row, i) => {
    const line = i + 2;
    const when = parseWhen(cell(row, 'date'), options.dayFirst);
    if (!when) return void problems.push({ line, why: cell(row, 'date') ? `“${cell(row, 'date')}” isn’t a day and time LiferOS can read.` : 'It has no day.' });
    const name = cell(row, 'exercise');
    if (!name) return void problems.push({ line, why: 'It has no exercise.' });
    const kind = kindOf(cell(row, 'setType'), cell(row, 'setOrder'));
    if (kind === 'skip') return;
    const weightUnit = units.weight ?? (/lb/i.test(cell(row, 'weightUnit')) ? 'lb' : /kg/i.test(cell(row, 'weightUnit')) ? 'kg' : options.weightUnit);
    const distanceUnit = units.distance ?? (/mi/i.test(cell(row, 'distanceUnit')) ? 'mi' : /km/i.test(cell(row, 'distanceUnit')) ? 'km' : /^m$|metre|meter/i.test(cell(row, 'distanceUnit')) ? 'm' : options.distanceUnit);
    const reps = parseNumber(cell(row, 'reps'));
    const weight = parseNumber(cell(row, 'weight'));
    const seconds = parseNumber(cell(row, 'seconds'));
    const distance = parseNumber(cell(row, 'distance'));
    const rpe = parseNumber(cell(row, 'rpe'));
    const rir = parseNumber(cell(row, 'rir'));
    const set: DoneSet = { kind };
    if (reps !== undefined && reps > 0) set.reps = Math.round(reps);
    if (weight !== undefined && weight > 0) set.weightKg = round(weightUnit === 'lb' ? weight / LB_PER_KG : weight);
    if (seconds !== undefined && seconds > 0) set.seconds = Math.round(seconds);
    if (distance !== undefined && distance > 0) set.metres = Math.round(distanceUnit === 'mi' ? distance * 1609.344 : distanceUnit === 'm' ? distance : distance * 1000);
    if (rir !== undefined && rir >= 0 && rir <= 10) set.rir = Math.round(rir);
    else if (rpe !== undefined && rpe >= 1 && rpe <= 10) set.rir = Math.max(0, Math.min(10, Math.round(10 - rpe)));
    if (set.reps === undefined && set.seconds === undefined && set.metres === undefined) return void (emptyLines += 1);
    const title = cell(row, 'title') || 'Workout';
    const groupKey = `${when.toISOString()}|${title}`;
    let w = groups.get(groupKey);
    if (!w) {
      const ended = parseWhen(cell(row, 'end'), options.dayFirst);
      const minutes = parseMinutes(cell(row, 'duration'));
      const end = ended && ended > when ? ended : minutes ? new Date(when.getTime() + minutes * 60_000) : null;
      w = { key: groupKey, title: title.slice(0, 80), startedAt: when.toISOString(), endedAt: (end ?? when).toISOString(), timed: Boolean(end), ...(cell(row, 'workoutNotes') ? { notes: cell(row, 'workoutNotes').slice(0, 2000) } : {}), exercises: [] };
      groups.set(groupKey, w);
    }
    // An exercise's sets come one after another; the same exercise later on (after another) is done again.
    const lastExercise = w.exercises[w.exercises.length - 1];
    if (lastExercise && w.last === name) lastExercise.sets.push(set);
    else w.exercises.push({ name: name.slice(0, 120), sets: [set], ...(cell(row, 'notes') ? { notes: cell(row, 'notes').slice(0, 500) } : {}) });
    w.last = name;
  });
  const workouts = [...groups.values()].map(({ last: _last, ...w }) => {
    // No end in the file: about two and a half minutes a set (with the rest between), ten at least.
    if (!w.timed) {
      const sets = w.exercises.reduce((n, e) => n + e.sets.length, 0);
      const held = w.exercises.reduce((n, e) => n + e.sets.reduce((m, s) => m + (s.seconds ?? 0), 0), 0) / 60;
      w.endedAt = new Date(Date.parse(w.startedAt) + Math.max(10, Math.round(held + sets * 2.5)) * 60_000).toISOString();
    }
    return w;
  });
  return { workouts: workouts.sort((a, b) => a.startedAt.localeCompare(b.startedAt)), problems, emptyLines };
}

// ---- Exercise names to the library ------------------------------------------------------------------------------------

/** Words for the same thing, written as one (so "Lat Pull-Down" and "Lat Pulldown" are one). */
const JOINED: [RegExp, string][] = [
  [/\bpull[\s-]?downs?\b/g, 'pulldown'],
  [/\bpull[\s-]?ups?\b/g, 'pullup'],
  [/\bchin[\s-]?ups?\b/g, 'chinup'],
  [/\bpush[\s-]?ups?\b/g, 'pushup'],
  [/\bsit[\s-]?ups?\b/g, 'situp'],
  [/\bstep[\s-]?ups?\b/g, 'stepup'],
  [/\bpush[\s-]?downs?\b/g, 'pushdown'],
  [/\bez[\s-]?bar\b/g, 'ezbar'],
  [/\bt[\s-]?bar\b/g, 'tbar'],
  [/\bskull[\s-]?crushers?\b/g, 'skullcrusher'],
  [/\bsmith machine\b/g, 'smith'],
  [/\bdb\b/g, 'dumbbell'],
  [/\bbb\b/g, 'barbell'],
  [/\bkb\b/g, 'kettlebell'],
  [/\bohp\b/g, 'overhead press'],
  [/\brdl\b/g, 'romanian deadlift'],
];
/** Words that say how an app counts a set, not what the exercise is (Strong's "(Bodyweight)", "(Reps Only)"). */
const NOT_WHAT = new Set(['bodyweight', 'weighted', 'reps', 'only', 'duration', 'other', 'cardio', 'the', 'with', 'and', 'on', 'a', 'of', 'to']);
const EQUIPMENT_WORDS = new Set(['barbell', 'dumbbell', 'cable', 'kettlebell', 'machine', 'smith', 'band', 'banded', 'ezbar', 'tbar', 'trx', 'landmine', 'plate', 'sled']);

const singular = (w: string) => (/(ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const biceps = (w: string) => (w === 'bicep' || w === 'biceps' ? 'bicep' : w === 'tricep' || w === 'triceps' ? 'tricep' : w);

export function nameWords(name: string): string[] {
  let t = fold(name).replace(/[()[\],/]/g, ' ');
  for (const [from, to] of JOINED) t = t.replace(from, to);
  return [...new Set(t.split(/[^a-z0-9]+/).filter(Boolean).map((w) => biceps(singular(w))).filter((w) => !NOT_WHAT.has(w)))];
}

/**
 * Common names in Strong and Hevy that could be several of RepDB's (a "Squat (Barbell)" is a back squat), by their
 * words in order. Checked against the pinned release by the rules tests.
 */
const ALIASES: Record<string, string> = {
  'squat barbell': 'repdb:squat',
  'back squat barbell': 'repdb:squat',
  'overhead press barbell': 'repdb:ohp',
  'shoulder press barbell': 'repdb:ohp',
  'military press barbell': 'repdb:ohp',
  'deadlift barbell': 'repdb:deadlift',
  'bench press barbell': 'repdb:bench-press',
  'incline bench press barbell': 'repdb:incline-bench-press',
  'incline bench press dumbbell': 'repdb:incline-db-press',
  'overhead press dumbbell': 'repdb:dumbbell-shoulder-press',
  'tricep pushdown cable straight bar': 'repdb:tricep-pushdown',
  'cable crossover': 'repdb:cable-fly',
  'dip': 'repdb:dips',
  'chest dip': 'repdb:dips',
  'bent over row barbell': 'repdb:barbell-row',
  'row barbell': 'repdb:barbell-row',
  'lat pulldown cable': 'repdb:lat-pulldown',
  'pullup': 'repdb:pull-up',
  'chinup': 'repdb:chin-ups',
  'pushup': 'repdb:push-up',
  'running': 'repdb:running',
  'running outdoor': 'repdb:running',
  'running treadmill': 'repdb:treadmill-running',
  'treadmill': 'repdb:treadmill-running',
  'walking': 'repdb:walking',
  'cycling': 'repdb:cycling',
  'rowing machine': 'repdb:rowing-machine',
  'plank': 'repdb:plank',
  'leg press machine': 'repdb:leg-press',
  'leg extension machine': 'repdb:leg-extension',
  'lying leg curl machine': 'repdb:leg-curl',
  'leg curl machine': 'repdb:leg-curl',
  'bicep curl dumbbell': 'repdb:bicep-curl',
  'hammer curl dumbbell': 'repdb:hammer-curl',
  'lateral raise dumbbell': 'repdb:lateral-raise',
  'triceps pushdown cable': 'repdb:tricep-pushdown',
  'tricep pushdown cable': 'repdb:tricep-pushdown',
  'face pull cable': 'repdb:face-pull',
  'hip thrust barbell': 'repdb:hip-thrust',
  'romanian deadlift barbell': 'repdb:romanian-deadlift',
};
export const IMPORT_ALIASES: Readonly<Record<string, string>> = ALIASES;

export type MatchCertainty = 'sure' | 'check' | 'none';
export interface NameMatch {
  name: string;
  ref?: ExerciseRef;
  certainty: MatchCertainty;
  /** Other close ones, best first. */
  others: ExerciseRef[];
}

/** An exercise's words: its name's, and its equipment's that its name doesn't say (RepDB's "Lat Pulldown" is done on a cable). */
function wordsOf(e: Exercise): { name: string[]; kit: string[] } {
  const name = nameWords(e.name);
  const kit = e.equipment ? nameWords((EQUIPMENT[e.equipment]?.label ?? e.equipment).replace(/_/g, ' ')).filter((w) => !name.includes(w)) : [];
  return { name, kit };
}

export interface Matcher {
  match(name: string): NameMatch;
}

/**
 * Matches names to the library: the person's own choices for a name first (from earlier imports), then their own
 * exercises by name, then the common names above, then by shared words (every word of the name in the exercise's
 * counts most; words the exercise has besides count a little against it; a different piece of equipment a lot).
 * "Sure" is a near-exact match well ahead of the next; "check" is a likely one; "none", nothing close.
 */
export function makeMatcher(library: readonly Exercise[], remembered: Readonly<Record<string, ExerciseRef>> = {}): Matcher {
  const byRef = new Map(library.map((e) => [e.ref, e]));
  const candidates = library.map((e) => {
    const w = wordsOf(e);
    return { e, words: [...w.name, ...w.kit], size: w.name.length + w.kit.length / 2, named: w.name.length, own: fold(e.name).trim() };
  });
  return {
    match(name) {
      const known = remembered[fold(name).trim()];
      if (known && byRef.has(known)) return { name, ref: known, certainty: 'sure', others: [] };
      const own = candidates.find((c) => c.e.source === 'own' && c.own === fold(name).trim());
      if (own) return { name, ref: own.e.ref, certainty: 'sure', others: [] };
      const words = nameWords(name);
      if (!words.length) return { name, certainty: 'none', others: [] };
      const alias = ALIASES[words.join(' ')] ?? ALIASES[[...words].sort().join(' ')];
      if (alias && byRef.has(alias)) return { name, ref: alias, certainty: 'sure', others: [] };
      const asked = new Set(words);
      const kit = words.filter((w) => EQUIPMENT_WORDS.has(w));
      const scored = candidates
        .map((c) => {
          const shared = c.words.filter((w) => asked.has(w)).length;
          if (!shared) return { c, score: 0 };
          // The equipment's own words count half against it: a name needn't say it's done on a machine.
          let score = 0.7 * (shared / asked.size) + 0.3 * Math.min(1, shared / c.size);
          if (kit.length && !kit.some((k) => c.words.includes(k))) score -= 0.35;
          return { c, score };
        })
        .filter((s) => s.score > 0.35)
        .sort((a, b) => b.score - a.score || a.c.named - b.c.named || a.c.e.name.localeCompare(b.c.e.name));
      const best = scored[0];
      if (!best || best.score < 0.55) return { name, certainty: 'none', others: scored.slice(0, 5).map((s) => s.c.e.ref) };
      const next = scored[1]?.score ?? 0;
      const certainty: MatchCertainty = best.score >= 0.95 && best.score - next >= 0.05 ? 'sure' : 'check';
      return { name, ref: best.c.e.ref, certainty, others: scored.slice(1, 6).map((s) => s.c.e.ref) };
    },
  };
}

// ---- Into LiferOS's workouts ---------------------------------------------------------------------------------------------

/** FNV-1a as hex, for ids made from what a workout is. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const importedId = (source: ImportSource, draft: Pick<DraftWorkout, 'startedAt' | 'title'>) => `workout-import-${source}-${fnv(`${draft.startedAt}|${draft.title}`)}${fnv(`${draft.title}|${draft.startedAt}`).slice(0, 4)}`;

export interface ImportPlan {
  workouts: Workout[];
  /** Workouts left out, with why (already in LiferOS, nothing left in it). */
  skipped: { title: string; day: string; why: string }[];
  /** How many of the workouts earn XP (done within IMPORTED_XP_DAYS before today). */
  earning: number;
  sets: number;
  from?: string;
  to?: string;
}

/**
 * The workouts to save: each exercise by the ref the person settled on (null leaves it out), the facts the library has
 * (muscles, MET, kind) kept with it, and none that LiferOS has already (the same import, or one recorded here that
 * overlaps it by more than half).
 */
export function planWorkouts(drafts: readonly DraftWorkout[], refs: ReadonlyMap<string, ExerciseRef | null>, library: ReadonlyMap<ExerciseRef, Exercise>, existing: readonly Workout[], source: ImportSource, now = new Date()): ImportPlan {
  const at = now.toISOString();
  const ids = new Set(existing.map((w) => w.id));
  const workouts: Workout[] = [];
  const skipped: ImportPlan['skipped'] = [];
  for (const d of drafts) {
    const day = dayKey(new Date(d.startedAt));
    const id = importedId(source, d);
    if (ids.has(id)) {
      skipped.push({ title: d.title, day, why: 'Brought in before.' });
      continue;
    }
    const a = Date.parse(d.startedAt);
    const b = Date.parse(d.endedAt);
    const same = existing.find((w) => {
      if (w.imported) return false;
      const overlap = Math.min(b, Date.parse(w.endedAt)) - Math.max(a, Date.parse(w.startedAt));
      return overlap > Math.min(b - a, Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 2;
    });
    if (same) {
      skipped.push({ title: d.title, day, why: `LiferOS has it already (“${same.title}”).` });
      continue;
    }
    const exercises = d.exercises
      .map((e) => {
        const ref = refs.get(e.name);
        if (!ref) return null;
        const known = library.get(ref);
        return { exercise: ref, name: known?.name ?? e.name, ...(known ? { category: known.category } : {}), sets: e.sets, ...(e.notes ? { notes: e.notes } : {}) };
      })
      .filter((e) => e !== null);
    if (!exercises.length) {
      skipped.push({ title: d.title, day, why: 'Every exercise in it was left out.' });
      continue;
    }
    const workout = cleanWorkout({ id, day, title: d.title, startedAt: d.startedAt, endedAt: d.endedAt, exercises, ...(d.notes ? { notes: d.notes } : {}), device: 'import', byHand: true, imported: { from: source, at }, updatedAt: at });
    if (!workout || !workout.exercises.length) {
      skipped.push({ title: d.title, day, why: 'Nothing in it could be read.' });
      continue;
    }
    ids.add(id);
    workouts.push(withExerciseFacts(workout, library));
  }
  const days = workouts.map((w) => w.day).sort();
  return {
    workouts,
    skipped,
    earning: workouts.filter((w) => earnsXp(w) && w.day >= addDays(dayKey(now), -(IMPORTED_XP_DAYS - 1))).length,
    sets: workouts.reduce((n, w) => n + w.exercises.reduce((m, e) => m + e.sets.length, 0), 0),
    ...(days.length ? { from: days[0], to: days[days.length - 1] } : {}),
  };
}

// ---- Out, as Strong writes it ----------------------------------------------------------------------------------------------

export const STRONG_COLUMNS = ['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE'];

const EQUIPMENT_FIRST: [RegExp, string][] = [
  [/^smith machine /i, 'Smith Machine'],
  [/^(ez[- ]?bar) /i, 'EZ Bar'],
  [/^barbell /i, 'Barbell'],
  [/^dumbbells? /i, 'Dumbbell'],
  [/^cable /i, 'Cable'],
  [/^kettlebell /i, 'Kettlebell'],
  [/^machine /i, 'Machine'],
  [/^band(ed)? /i, 'Band'],
];

/** An exercise's name as Strong and Hevy write theirs: the equipment in brackets ("Barbell Bench Press" → "Bench Press (Barbell)"). */
export function strongName(name: string): string {
  for (const [re, equipment] of EQUIPMENT_FIRST) if (re.test(name)) return `${name.replace(re, '').trim()} (${equipment})`;
  return name;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const durationWords = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h}h ${m}m` : `${m}m`;
};
const numberText = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Every workout as Strong's CSV (one line a set, oldest first): weights and distances in the person's unit (kg and km,
 * or lb and miles), warm-ups as "W" and drop sets as "D" in the set order, effort as RPE (10 − reps in reserve).
 */
export function strongRows(workouts: readonly Workout[], unit: 'kg' | 'lb'): string[][] {
  const rows: string[][] = [STRONG_COLUMNS];
  for (const w of [...workouts].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const minutes = Math.max(1, Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60_000));
    for (const e of w.exercises) {
      let n = 0;
      for (const s of e.sets) {
        const order = s.kind === 'warmup' ? 'W' : s.kind === 'drop' ? 'D' : String((n += 1));
        rows.push([
          localTime(w.startedAt),
          w.title,
          durationWords(minutes),
          strongName(e.name),
          order,
          s.weightKg !== undefined ? numberText(unit === 'lb' ? shownWeight(s.weightKg, 'lb') : s.weightKg) : '',
          s.reps !== undefined ? String(s.reps) : '',
          s.metres !== undefined ? numberText(unit === 'lb' ? s.metres / 1609.344 : s.metres / 1000) : '',
          s.seconds !== undefined ? String(s.seconds) : '',
          e.notes ?? '',
          w.notes ?? '',
          s.rir !== undefined ? String(10 - s.rir) : '',
        ]);
      }
    }
  }
  return rows;
}

/** CSV text as Strong writes it (no byte-order mark: other apps' imports read it as part of the first name). */
export const csvText = (rows: readonly string[][]) => rows.map((row) => row.map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(',')).join('\n');
