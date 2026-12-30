import { addDays, dateOf, dayKey } from '../temple/days';
import { templeState } from '../temple/store';
import type { TempleTraining } from '../temple/record';
import { syncHealthXp, bodyItem, healthState } from '../temple/healthStore';
import { weightSeries } from '../temple/body';
import { BODY_PART_LABELS, CATEGORY_LABELS, EQUIPMENT, EQUIPMENT_GROUP_LABELS, MUSCLES, equipmentLabel, muscleLabel, type Exercise, type ExerciseRef } from '../training/library';
import { STARTER_PLANS, changeLines, daysInWords, newTraining, planRoutines, ownExercise, routineSuggestions, routinesFromStarter, setsWords, shapeOf, trainingItemId, type TempleOwnExercise, type TempleRoutine } from '../training/plan';
import { acceptRoutine, dismissRoutine, undoRoutineChange } from '../training/actions';
import { dateLocale, startOfWeek, weekStartDay } from '../region';
import { cleanItem } from '../temple/record';
import { GUIDE_WORDS, MAP_GROUPS, WEEK_GUIDE, barOf, bestsOver, guideOf, liftedExercises, muscleWeek, platesOf, plateChoices, suggestNext, withExerciseFacts, type MuscleWeek } from '../training/progress';
import { REPDB, repdbState } from '../training/repdb';
import { syncTrainingXp, xpOfWorkout } from '../training/sync';
import { IMPORT_SOURCE_WORDS, cleanWorkout, workSets, workoutMinutes, workoutVolumeKg, type Workout } from '../training/workout';
import { deleteWorkout, saveWorkout, workoutsState } from '../training/workoutStore';
import { deleteItem, saveItem } from '../temple/store';
import { recordsIn } from '../training/xp';
import type { CompanionJob } from './answers';
import { pictureFor, textHash } from './temple';
import { clockSummary, cleanTrack, decodeTrack, encodeTrack, type Track } from '../training/track';
import { DEFAULT_GOAL_SPORTS, SPORT_MET, SPORT_WORDS, cleanActivity, cleanWeekGoal, gearDistances, gearWornOut, activityFromTrack, type TempleGear } from '../training/activity';
import { activityView, athleteFor, distanceUnitFor, type ActivityView } from '../training/activityView';
import { loadTrack, saveTrack } from '../training/trackStore';
import { activityBestsIn } from '../training/xp';
import { activityWorkout, reworked } from '../training/activityBuild';
import { cleanSamples, withSamples, type Samples } from '../training/activityFiles';
import { keptInstead, overlapShare } from '../training/sameActivity';
import { takeOutCopies } from '../training/tidyCopies';
import { lookUpNew } from '../training/activityExtras';
import { HR_ZONE_WORDS, SPORTS, isSport, zoneEdges } from '../training/track';
import { actsOf, bestRecords, fitnessSeries, formWords, gearHistory, sportRecords, totalOf, totalsBy, trainingLog, zonesByWeek, type PeriodTotal } from '../training/history';
import { heatNow } from '../training/heatStore';
import { addZone, changeZone, crossingLines, removeZone, setSharing, sharingState, suggestedHome, zonesOf } from '../training/sharingStore';
import { DEFAULT_ZONE_RADIUS, ZONE_RADII } from '../training/sharing';
import type { Everyone } from './chat';

/**
 * Training on the phone: LiferCompanion records workouts itself, offline, and
 * asks this window for what it needs to (its plan with each exercise's next target and why, last time's sets, its
 * progress: the week's muscles, bests over time and bodyweight; the plate calculator's bar and plates; which RepDB
 * release to download for its own library) and to save, change or delete a workout, which earns its XP here
 * (training/sync.ts). The phone keeps the last answer for the gym with no signal, and a finished or changed workout
 * waits on the phone until LiferOS can take it (its id is the phone's own, so one sent twice is saved once).
 *
 * Routines can be built on the phone too: saved whole (`routine-save`, written over only
 * if it's still the routine the phone read, by its fingerprint `hash`), deleted, put in order, a starter plan added
 * (its routines' ids made from the phone's own id, so one sent twice adds it once), and the schedule, unit and rest
 * changed (`training-set`). These need LiferOS to answer (as ticking a habit does); the phone says so when it can't.
 */

export const TRAINING_OPS = new Set(['training', 'workout-save', 'workout-edit', 'workout-delete', 'training-set', 'routine-save', 'routine-delete', 'routine-order', 'routine-starter', 'exercise-save', 'exercise-delete', 'routine-accept', 'routine-dismiss', 'routine-undo', 'activity-save', 'activity', 'gear-save', 'gear-delete', 'activity-history', 'heatmap', 'sharing-set']);

/** A routine's fingerprint: what the phone shows of it (a change from an older copy is refused, not written over it). */
export const routineHash = (r: TempleRoutine) => textHash(JSON.stringify({ title: r.title, days: r.days, notes: r.notes ?? '', exercises: r.exercises }));

interface PhoneSet {
  kind: string;
  reps?: number;
  repsTop?: number;
  weightKg?: number;
  seconds?: number;
  metres?: number;
  rir?: number;
  steps?: number;
  side?: string;
}

interface PhoneWeek {
  from: string;
  to: string;
  groups: { id: string; label: string; sets: number; mark: string; words: string; drawn: boolean }[];
  unknown: number;
}

export interface TrainingAnswer {
  day: string;
  unit: 'kg' | 'lb';
  schedule: 'weekly' | 'rotation';
  restSeconds: number;
  routines: {
    id: string;
    title: string;
    days: number[];
    /** Its fingerprint (`routineHash`), sent back with a change made on the phone. */
    hash: string;
    notes?: string;
    /** The last change an agent made to it itself, and whether it can be undone. */
    changedBy?: { by: string; at: string; why?: string; undo: boolean };
    exercises: { id: string; exercise: string; name?: string; category?: string; measure?: string; sets: PhoneSet[]; restSeconds: number; group?: string; progression: string; stepKg?: number; notes?: string }[];
  }[];
  /** Routines and changes agents suggested, waiting for the person's Accept or Not now, newest first. */
  suggestions: { id: string; title: string; by: string; why: string; at: string; replaces?: { id: string; title: string }; days?: string; lines: string[] }[];
  /** The person's own exercises (RepDB's are in the phone's own library). */
  own: { ref: string; id: string; name: string; category: string; measure: string; muscles: string[]; primary: string[]; equipment: string; equipmentId?: string; bodyPart?: string; unilateral: boolean; notes?: string; link?: string }[];
  /** The equipment the person has (EQUIPMENT ids); null: a full gym. And the equipment there is, in groups. */
  have: string[] | null;
  equipmentGroups: { id: string; label: string; items: string[] }[];
  /** The routine up next: today's on set days, the one after the last done in turn. */
  next: { id: string; title: string } | null;
  doneToday: boolean;
  /** The last sets done of each exercise (newest workout first), for filling in the weights. */
  last: Record<string, { day: string; sets: PhoneSet[] }>;
  /** Each routine exercise's next target and why (progress.ts suggestNext), by its id in the routine. */
  suggest: Record<string, { sets: PhoneSet[]; reason: string; kind: string; basedOn: string }>;
  /** The plate calculator's bar and the gym's plates (kg), and the plates there are to pick from. */
  plates: { barKg: number; platesKg: number[]; choicesKg: number[]; own: boolean };
  /** The recent workouts whole (for changing one on the phone), newest first; a run, walk, hike or ride with what it came to. */
  recent: { id: string; day: string; title: string; minutes: number; sets: number; volumeKg: number; xp: number; startedAt: string; endedAt: string; updatedAt: string; notes?: string; came?: string; exercises: { exercise: string; name: string; category?: string; sets: PhoneSet[] }[]; activity?: PhoneActivity }[];
  /** Runs, walks and rides: km or miles, the weekly distance and this week's so far, the gear. */
  distanceUnit: 'km' | 'mi';
  weekGoal: { km: number; sports: string[] } | null;
  week: { from: string; metres: number; sports: string[] };
  maxHr: number | null;
  gear: { id: string; title: string; type: string; brand?: string; model?: string; sports: string[]; isDefault: boolean; retired: boolean; metres: number; startM?: number; replaceAtM?: number; worn: boolean; notes?: string }[];
  progress: {
    /** The muscle map's drawing (the Body tab's sex; male when not given) and the guide. */
    figure: 'male' | 'female';
    /** The person's photo's fingerprint, for the face (the phone keeps photos by it: today's summary brings it). */
    pictureId: string;
    guide: { low: number; high: number };
    week: PhoneWeek;
    lastWeek: PhoneWeek;
    /** Bests over time, per exercise lifted with weights (most sessions first). */
    bests: { ref: string; name: string; sessions: number; points: { day: string; max: number; kg: number; reps: number }[] }[];
    /** Bodyweight, oldest first. */
    weight: { day: string; kg: number; typed: boolean }[];
  };
  /** The starter plans the phone can add, as the computer offers them. */
  starters: { id: string; title: string; about: string; schedule: 'weekly' | 'rotation'; routines: string[] }[];
  /** The release the phone downloads for its own library (the archive, pictures included, checked by its SHA-256). */
  repdb: { release: string; url: string; sha256: string; bytes: number };
  /** LiferOS's own plain names for RepDB's ids (the computer's words, on the phone too). */
  labels: { muscles: Record<string, string>; equipment: Record<string, string>; parts: Record<string, string>; kinds: Record<string, string> };
}

/** What a list shows of an activity (its page comes with `activity`). */
interface PhoneActivity {
  sport: string;
  indoor?: boolean;
  distanceM: number;
  movingS: number;
  elapsedS: number;
  unit: 'km' | 'mi';
  ascentM?: number;
  avgHr?: number;
  kcal?: number;
  felt?: number;
  effort?: number;
  preview?: string;
  track?: boolean;
  gearId?: string;
}

const phoneActivity = (w: Workout): PhoneActivity | undefined => {
  const a = w.activity;
  if (!a) return undefined;
  return {
    sport: a.sport,
    ...(a.indoor ? { indoor: true } : {}),
    distanceM: a.distanceM,
    movingS: a.movingS,
    elapsedS: a.elapsedS,
    unit: a.splitUnit,
    ...(a.ascentM !== undefined ? { ascentM: a.ascentM } : {}),
    ...(a.avgHr !== undefined ? { avgHr: a.avgHr } : {}),
    ...(a.kcal !== undefined ? { kcal: a.kcal } : {}),
    ...(a.felt !== undefined ? { felt: a.felt } : {}),
    ...(a.effort !== undefined ? { effort: a.effort } : {}),
    ...(a.preview ? { preview: a.preview } : {}),
    ...(a.track ? { track: true } : {}),
    ...(a.gearId ? { gearId: a.gearId } : {}),
  };
};

const setOf = (s: PhoneSet): PhoneSet => ({
  kind: s.kind,
  ...(s.reps !== undefined ? { reps: s.reps } : {}),
  ...(s.repsTop !== undefined ? { repsTop: s.repsTop } : {}),
  ...(s.weightKg !== undefined ? { weightKg: s.weightKg } : {}),
  ...(s.seconds !== undefined ? { seconds: s.seconds } : {}),
  ...(s.metres !== undefined ? { metres: s.metres } : {}),
  ...(s.rir !== undefined ? { rir: s.rir } : {}),
});
const doneOf = (s: PhoneSet): PhoneSet => ({ ...setOf(s), ...(s.steps !== undefined ? { steps: s.steps } : {}), ...(s.side ? { side: s.side } : {}) });

/** The routine up next (the same rule as the Training tab's "Next up"). */
export function nextRoutine(routines: readonly TempleRoutine[], schedule: 'weekly' | 'rotation', workouts: readonly Workout[], now = new Date()): TempleRoutine | null {
  if (!routines.length) return null;
  if (schedule === 'weekly') return routines.find((r) => r.days.includes(now.getDay())) ?? null;
  const last = workouts.find((w) => w.routineId && routines.some((r) => r.id === w.routineId));
  const at = last ? routines.findIndex((r) => r.id === last.routineId) : -1;
  return routines[(at + 1) % routines.length];
}

/** The library this window has (RepDB's where it's downloaded here, and the person's own), by ref. */
function libraryHere(own: readonly TempleOwnExercise[]): Map<ExerciseRef, Exercise> {
  const map = new Map<ExerciseRef, Exercise>();
  if (repdbState().status === 'ready') for (const e of repdbState().exercises) map.set(e.ref, e);
  for (const o of own) map.set(`own:${o.id}`, ownExercise(o));
  return map;
}

const weekOf = (week: MuscleWeek): PhoneWeek => ({
  from: week.from,
  to: week.to,
  groups: MAP_GROUPS.map((g) => ({ id: g.id, label: g.label, sets: Math.round((week.sets[g.id] ?? 0) * 2) / 2, mark: guideOf(week.sets[g.id] ?? 0), words: GUIDE_WORDS[guideOf(week.sets[g.id] ?? 0)], drawn: g.view !== 'none' })),
  unknown: week.unknown,
});

export function trainingView(personId: string, now = new Date(), picture?: string): TrainingAnswer {
  return trainingViewOf(personId, now, picture);
}

function trainingViewOf(personId: string, now: Date, picture?: string): TrainingAnswer {
  const s = templeState();
  const workouts = workoutsState().personId === personId ? workoutsState().workouts : [];
  const settings = s.items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId)) ?? newTraining(personId);
  const routines = planRoutines(s.items);
  const own = s.items.filter((i): i is TempleOwnExercise => i.kind === 'exercise');
  // RepDB's names where this window has the library (the phone has its own; this is for one that hasn't yet).
  const library = libraryHere(own);
  const ownByRef = new Map(own.map((o) => [`own:${o.id}`, o]));
  const last: TrainingAnswer['last'] = {};
  for (const w of workouts) {
    for (const e of w.exercises) {
      if (last[e.exercise] || Object.keys(last).length >= 300) continue;
      last[e.exercise] = { day: w.day, sets: e.sets.map(setOf) };
    }
  }
  const suggest: TrainingAnswer['suggest'] = {};
  for (const r of routines) {
    for (const e of r.exercises) {
      const next = suggestNext(e, workouts, settings.unit);
      if (next) suggest[e.id] = { sets: next.sets.map(setOf), reason: next.reason, kind: next.kind, basedOn: next.basedOn };
    }
  }
  const today = dayKey(now);
  const weekStart = dayKey(startOfWeek(dateOf(today)));
  const next = nextRoutine(routines, settings.schedule, workouts, now);
  const given = bodyItem(personId);
  const health = healthState().personId === personId ? healthState().days : {};
  return {
    day: today,
    unit: settings.unit,
    schedule: settings.schedule,
    restSeconds: settings.restSeconds,
    routines: routines.map((r) => ({
      id: r.id,
      title: r.title,
      days: r.days,
      hash: routineHash(r),
      ...(r.notes ? { notes: r.notes } : {}),
      ...(r.changedBy ? { changedBy: { by: r.changedBy.by, at: r.changedBy.at, ...(r.changedBy.why ? { why: r.changedBy.why } : {}), undo: Boolean(r.changedBy.before) } } : {}),
      exercises: r.exercises.map((e) => {
        const known = library.get(e.exercise);
        const mine = ownByRef.get(e.exercise);
        return {
          id: e.id,
          exercise: e.exercise,
          ...(mine ? { name: mine.title, category: mine.category, measure: mine.measure } : known ? { name: known.name, category: known.category, measure: known.measure } : {}),
          sets: e.sets.map(setOf),
          restSeconds: e.restSeconds,
          ...(e.group ? { group: e.group } : {}),
          progression: e.progression,
          ...(e.stepKg ? { stepKg: e.stepKg } : {}),
          ...(e.notes ? { notes: e.notes } : {}),
        };
      }),
    })),
    suggestions: routineSuggestions(s.items).map((sg) => {
      const target = sg.suggested?.replaces ? routines.find((r) => r.id === sg.suggested!.replaces) : undefined;
      const nameOf = (ref: string) => ownByRef.get(ref)?.title ?? library.get(ref)?.name ?? 'An exercise';
      const days = (d: number[]) => daysInWords(d, dateLocale(), weekStartDay());
      return {
        id: sg.id,
        title: sg.title,
        by: sg.suggested!.by,
        why: sg.suggested!.why,
        at: sg.suggested!.at,
        ...(target ? { replaces: { id: target.id, title: target.title } } : sg.days.length ? { days: days(sg.days) } : {}),
        lines: target ? changeLines(shapeOf(target), shapeOf(sg), settings.unit, nameOf, days) : sg.exercises.map((e) => `${nameOf(e.exercise)}: ${setsWords(e.sets, settings.unit)}`),
      };
    }),
    own: own.map((o) => ({ ref: `own:${o.id}`, id: o.id, name: o.title, category: o.category, measure: o.measure, muscles: o.primary.map(muscleLabel), primary: o.primary, equipment: o.equipment ? equipmentLabel(o.equipment) : '', ...(o.equipment ? { equipmentId: o.equipment } : {}), ...(o.bodyPart ? { bodyPart: o.bodyPart } : {}), unilateral: o.unilateral, ...(o.notes ? { notes: o.notes } : {}), ...(o.link ? { link: o.link } : {}) })),
    have: settings.have ?? null,
    equipmentGroups: Object.entries(EQUIPMENT_GROUP_LABELS).map(([id, label]) => ({ id, label, items: Object.entries(EQUIPMENT).filter(([, e]) => e.group === id).map(([eid]) => eid) })).filter((g) => g.items.length),
    next: next ? { id: next.id, title: next.title } : null,
    doneToday: workouts.some((w) => w.day === today),
    last,
    suggest,
    plates: { barKg: barOf(settings), platesKg: platesOf(settings), choicesKg: plateChoices(settings.unit), own: Boolean(settings.platesKg?.length || settings.barKg !== undefined) },
    recent: workouts.slice(0, 15).map((w) => ({
      id: w.id,
      day: w.day,
      title: w.title,
      minutes: workoutMinutes(w),
      sets: workSets(w),
      volumeKg: Math.round(workoutVolumeKg(w)),
      xp: xpOfWorkout(w.id, w.day),
      startedAt: w.startedAt,
      endedAt: w.endedAt,
      updatedAt: w.updatedAt,
      ...(w.notes ? { notes: w.notes } : {}),
      ...(w.imported ? { came: `From ${IMPORT_SOURCE_WORDS[w.imported.from]}` } : w.recordedBy ? { came: `Recorded by ${w.recordedBy}` } : {}),
      exercises: w.exercises.map((e) => ({ exercise: e.exercise, name: e.name, ...(e.category ? { category: e.category } : {}), sets: e.sets.map(doneOf) })),
      ...(w.activity ? { activity: phoneActivity(w) } : {}),
    })),
    distanceUnit: settings.distanceUnit === 'mi' ? 'mi' : 'km',
    weekGoal: settings.weekGoal ? { km: settings.weekGoal.km, sports: settings.weekGoal.sports } : null,
    week: (() => {
      const sports: string[] = settings.weekGoal?.sports ?? DEFAULT_GOAL_SPORTS;
      return { from: weekStart, metres: Math.round(workouts.filter((w) => w.day >= weekStart && w.day <= addDays(weekStart, 6) && w.activity && sports.includes(w.activity.sport)).reduce((m, w) => m + w.activity!.distanceM, 0)), sports };
    })(),
    maxHr: settings.maxHr ?? null,
    gear: (() => {
      const gear = s.items.filter((i): i is TempleGear => i.kind === 'gear');
      const metres = gearDistances(gear, workouts);
      return gear
        .sort((a, b) => Number(Boolean(a.retired)) - Number(Boolean(b.retired)) || a.title.localeCompare(b.title))
        .map((g) => ({
          id: g.id,
          title: g.title,
          type: g.type,
          ...(g.brand ? { brand: g.brand } : {}),
          ...(g.model ? { model: g.model } : {}),
          sports: g.sports,
          isDefault: Boolean(g.isDefault),
          retired: Boolean(g.retired),
          metres: Math.round(metres.get(g.id) ?? 0),
          ...(g.startM ? { startM: g.startM } : {}),
          ...(g.replaceAtM ? { replaceAtM: g.replaceAtM } : {}),
          worn: gearWornOut(g, metres.get(g.id) ?? 0),
          ...(g.notes ? { notes: g.notes } : {}),
        }));
    })(),
    progress: {
      figure: given?.sex === 'female' ? 'female' : 'male',
      pictureId: pictureFor(picture, null).pictureId,
      guide: { ...WEEK_GUIDE },
      week: weekOf(muscleWeek(workouts, weekStart, addDays(weekStart, 6), library)),
      lastWeek: weekOf(muscleWeek(workouts, addDays(weekStart, -7), addDays(weekStart, -1), library)),
      bests: liftedExercises(workouts)
        .slice(0, 12)
        .map((x) => ({ ref: x.ref, name: x.name, sessions: x.sessions, points: bestsOver(x.ref, workouts).slice(-30).map((p) => ({ day: p.day, max: p.max, kg: p.weightKg, reps: p.reps })) })),
      weight: weightSeries(health, given, today, 120),
    },
    starters: STARTER_PLANS.map((p) => ({ id: p.id, title: p.title, about: p.about, schedule: p.schedule, routines: p.routines.map((r) => r.title) })),
    repdb: { release: REPDB.release, url: REPDB.archive.url, sha256: REPDB.archive.sha256, bytes: REPDB.archive.bytes },
    labels: {
      muscles: Object.fromEntries(Object.entries(MUSCLES).map(([id, m]) => [id, m.label])),
      equipment: Object.fromEntries(Object.entries(EQUIPMENT).map(([id, e]) => [id, e.label])),
      parts: { ...BODY_PART_LABELS },
      kinds: { ...CATEGORY_LABELS },
    },
  };
}

const WORKOUT_ID = /^workout-[A-Za-z0-9_-]{4,90}$/;

function settled(personId: string) {
  syncTrainingXp(personId);
  syncHealthXp(personId);
}

/** Training's questions and changes from the phone. */
/**
 * Sharing as the phone shows it: whether it's online, what the person shares, their privacy zones (names and
 * sizes, never the places), whether a home was found to hide, who else shares, and the paths crossed lately.
 */
export function sharingView(personId: string, people: Everyone = {}) {
  const s = sharingState();
  const nameOf = (id: string) => people[id]?.name.split(' ')[0] || 'Someone';
  const own = s.personId === personId ? s.shares[personId] : undefined;
  const home = suggestedHome(personId);
  return {
    online: s.personId === personId && s.online,
    missing: s.missing,
    crossed: Boolean(own?.crossed),
    heatmap: Boolean(own?.heatmap),
    zones: zonesOf(personId).map((z) => ({ id: z.id, name: z.name, radiusM: z.radiusM })),
    radii: [...ZONE_RADII],
    home: home ? { count: home.count } : null,
    others: Object.entries(s.shares)
      .filter(([id, v]) => id !== personId && (v.crossed || v.heatmap))
      .map(([id, v]) => ({ name: nameOf(id), crossed: v.crossed, heatmap: v.heatmap })),
    crossings: s.personId === personId ? crossingLines(personId, nameOf).slice(0, 10) : [],
    ...(s.problem ? { problem: s.problem } : {}),
  };
}

export async function answerTraining(job: CompanionJob, personId: string, picture?: string, people: Everyone = {}): Promise<unknown> {
  const trainingView = (id: string) => ({ ...trainingViewOf(id, new Date(), picture), sharing: sharingView(id, people) });
  // Only for now: the phone keeps a workout it sent and tries again (code 'closed').
  if (workoutsState().personId !== personId || workoutsState().status !== 'ready') throw Object.assign(new Error('Your workouts are still opening. Try again in a moment.'), { code: 'closed' });
  if (job.op === 'training') return { training: trainingView(personId) };
  // The plate calculator's bar and plates, as the person keeps them for every device.
  if (job.op === 'training-set') {
    const s = templeState();
    const current = s.items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId)) ?? newTraining(personId);
    const bar = job.args.barKg;
    const plates = job.args.platesKg;
    // A number sets it; null goes back to the usual bar or plates for the person's unit.
    const next: TempleTraining = { ...current };
    if (typeof bar === 'number') next.barKg = bar;
    else if (bar === null) delete next.barKg;
    if (Array.isArray(plates)) next.platesKg = plates.filter((p): p is number => typeof p === 'number');
    else if (plates === null) delete next.platesKg;
    if (job.args.schedule === 'weekly' || job.args.schedule === 'rotation') next.schedule = job.args.schedule;
    if (job.args.unit === 'kg' || job.args.unit === 'lb') next.unit = job.args.unit;
    if (typeof job.args.restSeconds === 'number' && job.args.restSeconds >= 0 && job.args.restSeconds <= 1800) next.restSeconds = Math.round(job.args.restSeconds);
    // The equipment: a list of what the person has, or null for a full gym.
    if (Array.isArray(job.args.have)) next.have = job.args.have.filter((x): x is string => typeof x === 'string' && x in EQUIPMENT);
    else if (job.args.have === null) delete next.have;
    // Runs, walks and rides: km or miles, the weekly distance (null takes it away), their own highest heart rate.
    if (job.args.distanceUnit === 'km' || job.args.distanceUnit === 'mi') next.distanceUnit = job.args.distanceUnit;
    if (job.args.weekGoal === null) delete next.weekGoal;
    else if (job.args.weekGoal !== undefined) {
      const goal = cleanWeekGoal(job.args.weekGoal);
      if (!goal) throw new Error('A weekly distance needs a number of km, from half a km to 2,000.');
      next.weekGoal = goal;
    }
    if (job.args.maxHr === null) delete next.maxHr;
    else if (typeof job.args.maxHr === 'number') next.maxHr = Math.round(job.args.maxHr);
    const cleaned = cleanItem(next);
    if (cleaned) saveItem(cleaned);
    return { training: trainingView(personId) };
  }
  if (job.op === 'routine-save' || job.op === 'routine-delete' || job.op === 'routine-order' || job.op === 'routine-starter') return { ...routineChange(job), training: trainingView(personId) };
  // An agent's suggestion accepted or passed on, or its own change taken back, as the computer's buttons do.
  // Sent twice, the second finds nothing to do and is done all the same.
  if (job.op === 'routine-accept' || job.op === 'routine-dismiss' || job.op === 'routine-undo') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    const did = job.op === 'routine-accept' ? acceptRoutine(id) : job.op === 'routine-dismiss' ? dismissRoutine(id) : undoRoutineChange(id);
    if (did) syncTrainingXp(personId);
    return { done: did, training: trainingView(personId) };
  }
  if (job.op === 'exercise-save' || job.op === 'exercise-delete') return { ...ownExerciseChange(job), training: trainingView(personId) };
  // Runs, walks and rides: one saved with its track, one's page, and the gear.
  if (job.op === 'activity-save') return await saveActivity(job, personId, trainingView);
  if (job.op === 'activity') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    const workout = workoutsState().workouts.find((w) => w.id === id);
    if (!workout?.activity) throw new Error('That activity isn’t in LiferOS any more: it was deleted.');
    return { activity: await pageOf(workout, personId) };
  }
  if (job.op === 'gear-save' || job.op === 'gear-delete') return { ...gearChange(job), training: trainingView(personId) };
  // History: totals, the log, records, fitness, zones and gear; and the heatmap's lines.
  if (job.op === 'activity-history') return { history: historyView(personId, job.args) };
  if (job.op === 'heatmap') {
    const heat = await heatNow(personId, actsOf(workoutsState().workouts));
    // The others who share the heatmap (while the person shares it too): their stretches, outside their zones.
    const shared = sharingState().personId === personId ? sharingState().shared : [];
    return {
      heatmap: {
        lines: heat.lines.map((l) => ({ id: l.id, sport: l.sport, day: l.day, line: l.line })),
        wanted: heat.wanted,
        done: heat.done,
        loading: heat.loading,
        shared: shared.map((h) => ({ sport: h.sport, day: h.day, lines: h.lines })),
        sharers: [...new Set(shared.map((h) => h.personId))].map((id) => people[id]?.name.split(' ')[0] || 'Someone'),
      },
    };
  }
  // Sharing from the phone: switched on or off, a zone round home added, a zone resized or taken away.
  if (job.op === 'sharing-set') {
    const a = job.args;
    if (typeof a.crossed === 'boolean' || typeof a.heatmap === 'boolean') {
      if (!sharingState().online) throw new Error(sharingState().missing ? 'Sharing needs its setup run online first (Settings → Online setup).' : 'Sharing works when LiferOS is online.');
      await setSharing(personId, { ...(typeof a.crossed === 'boolean' ? { crossed: a.crossed } : {}), ...(typeof a.heatmap === 'boolean' ? { heatmap: a.heatmap } : {}) });
    }
    if (a.addHome === true) {
      const home = suggestedHome(personId);
      if (home) addZone(personId, zonesOf(personId).length ? `Place ${zonesOf(personId).length + 1}` : 'Home', home.lat, home.lng, DEFAULT_ZONE_RADIUS);
    }
    if (a.addHere && typeof a.addHere === 'object') {
      const h = a.addHere as { lat?: unknown; lng?: unknown; name?: unknown };
      if (typeof h.lat === 'number' && typeof h.lng === 'number' && Math.abs(h.lat) <= 90 && Math.abs(h.lng) <= 180) addZone(personId, typeof h.name === 'string' ? h.name : '', h.lat, h.lng, DEFAULT_ZONE_RADIUS);
    }
    if (typeof a.removeZone === 'string') removeZone(personId, a.removeZone);
    if (a.zone && typeof a.zone === 'object') {
      const z = a.zone as { id?: unknown; radiusM?: unknown };
      if (typeof z.id === 'string' && typeof z.radiusM === 'number' && (ZONE_RADII as readonly number[]).includes(z.radiusM)) changeZone(personId, z.id, { radiusM: z.radiusM });
    }
    return { training: trainingView(personId) };
  }
  // A workout taken back (finished by mistake) or deleted: gone, with its XP (sent twice, the second finds nothing).
  if (job.op === 'workout-delete') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    if (!WORKOUT_ID.test(id)) throw new Error('Which workout? Its id didn’t come through.');
    if (workoutsState().workouts.some((w) => w.id === id)) await deleteWorkout(id);
    settled(personId);
    return { deleted: true, training: trainingView(personId) };
  }
  const library = libraryHere(templeState().items.filter((i): i is TempleOwnExercise => i.kind === 'exercise'));
  const raw = (job.args.workout ?? null) as Record<string, unknown> | null;
  const id = typeof raw?.id === 'string' ? raw.id : '';
  if (!WORKOUT_ID.test(id)) throw new Error('That workout didn’t come through whole.');
  // A past workout changed on the phone: its sets, exercises, title and notes (its day and times stay as they were),
  // written over only if it's still the one the phone started from (so a change on the computer isn't lost).
  if (job.op === 'workout-edit') {
    const before = workoutsState().workouts.find((w) => w.id === id);
    if (!before) throw new Error('That workout isn’t in LiferOS any more: it was deleted.');
    if (typeof job.args.baseUpdatedAt === 'string' && job.args.baseUpdatedAt !== before.updatedAt) {
      throw Object.assign(new Error(`“${before.title}” was changed elsewhere since this phone read it, so your change wasn’t saved. Open it again to see it as it is now.`), { code: 'changed' });
    }
    const changed = cleanWorkout({ ...before, title: raw!.title ?? before.title, notes: raw!.notes ?? before.notes, exercises: raw!.exercises ?? before.exercises });
    if (!changed) throw new Error('That change didn’t come through whole.');
    if (!changed.exercises.length) throw new Error('A workout needs at least one set. To take it out of LiferOS, delete it.');
    await saveWorkout(withExerciseFacts(changed, library));
    settled(personId);
    return { saved: true, xp: xpOfWorkout(id, changed.day), training: trainingView(personId) };
  }
  // A finished workout from the phone, under the phone's own id: sent twice (its answer was lost), it's saved once, and
  // a late copy never writes over a change made to it since.
  const sent = cleanWorkout({ ...raw, device: job.device.id });
  if (!sent) throw new Error('That workout didn’t come through whole.');
  const before = workoutsState().workouts.filter((w) => w.id !== sent.id);
  const already = workoutsState().workouts.find((w) => w.id === sent.id);
  if (already) return { saved: true, xp: xpOfWorkout(already.id, already.day), records: [], training: trainingView(personId) };
  const { workout, track } = withStrengthClock(job.args, sent, personId);
  if (track) await saveTrack(track);
  const saved = await saveWorkout(withExerciseFacts(workout, library));
  settled(personId);
  const records = recordsIn(workout, before).map((r) => ({ name: r.exercise.name, weightKg: r.set.weightKg ?? 0, reps: r.set.reps ?? 0 }));
  return { saved: saved === 'saved', xp: xpOfWorkout(workout.id, workout.day), records, training: trainingView(personId) };
}

/**
 * A strength session recorded on the phone: its clock, and its heart rate when a strap was paired (its
 * track, `track.json`), worked out as any activity's (time, heart, zones, calories, effort; how hard it felt gives
 * the effort without a heart). Its XP stays its sets' (xp.ts). Anything else sent as its activity is left out.
 */
function withStrengthClock(args: Record<string, unknown>, sent: Workout, personId: string): { workout: Workout; track: Track | null } {
  const given = sent.activity;
  if (!given || given.sport !== 'strength') return { workout: { ...sent, activity: undefined }, track: null };
  const track = trackFrom(args, sent.id);
  const athlete = athleteFor(personId, sent.day);
  const seconds = (Date.parse(sent.endedAt) - Date.parse(sent.startedAt)) / 1000;
  const base = track ? {} : clockSummary('strength', seconds, athlete);
  const activity = activityFromTrack(track, { ...given, ...base, sport: 'strength', indoor: true }, athlete, distanceUnitFor(personId));
  if (!activity) return { workout: { ...sent, activity: undefined }, track: null };
  return { workout: { ...sent, activity }, track };
}

/** A week's, month's or year's total as the phone draws it. */
const phoneTotal = (t: PeriodTotal) => ({ from: t.from, to: t.to, count: t.count, days: t.days, metres: t.metres, movingS: t.movingS, ascentM: t.ascentM, effort: t.effort, kcal: t.kcal });

/**
 * Runs, walks, hikes and rides over time, for the phone's history (the computer's Activities, ActivityHistory.tsx,
 * from the same rules): one sport or all (`sport`), the log `weeks` back (8 unless asked for more).
 */
export function historyView(personId: string, args: Record<string, unknown> = {}, today = dayKey()) {
  const workouts = workoutsState().workouts;
  const all = actsOf(workouts);
  const sport = isSport(args.sport) ? args.sport : null;
  const sports = sport ? [sport] : undefined;
  const acts = sport ? all.filter((x) => x.a.sport === sport) : all;
  const weekStart = weekStartDay();
  const unit = distanceUnitFor(personId);
  const weeks = typeof args.weeks === 'number' && Number.isFinite(args.weeks) ? Math.min(104, Math.max(4, Math.round(args.weeks))) : 8;
  const week = totalsBy(all, 'week', { weekStart, today, sports });
  const month = totalsBy(all, 'month', { weekStart, today, sports });
  const year = totalsBy(all, 'year', { weekStart, today, sports });
  const fitness = fitnessSeries(all, today);
  const now = fitness[fitness.length - 1];
  const edges = zoneEdges(athleteFor(personId, today));
  const gear = templeState().items.filter((i): i is TempleGear => i.kind === 'gear');
  const first = acts.reduce<string | null>((m, x) => (m === null || x.day < m ? x.day : m), null);
  return {
    unit,
    sport,
    sports: SPORTS.filter((s) => all.some((x) => x.a.sport === s)),
    first,
    totals: { week: week.slice(-26).map(phoneTotal), month: month.slice(-24).map(phoneTotal), year: year.map(phoneTotal) },
    tiles: {
      week: week.length ? phoneTotal(week[week.length - 1]) : null,
      lastWeek: week.length > 1 ? phoneTotal(week[week.length - 2]) : null,
      month: month.length ? phoneTotal(month[month.length - 1]) : null,
      year: phoneTotal(totalOf(all, `${today.slice(0, 4)}-01-01`, today, sports)),
      all: phoneTotal(totalOf(all, undefined, undefined, sports)),
    },
    log: trainingLog(acts, { weekStart, today, weeks }).map((w) => ({ from: w.from, total: phoneTotal(w.total), days: w.days.map((d) => ({ day: d.day, acts: d.acts.map((a) => ({ id: a.id, title: a.title, sport: a.sport, metres: a.metres, movingS: a.movingS })) })) })),
    more: Boolean(first && trainingLog(acts, { weekStart, today, weeks })[weeks - 1]?.from > first),
    records: bestRecords(all, today)
      .filter((r) => r.best)
      .map((r) => ({ key: r.key, label: r.label, metres: r.metres, runs: r.runs, best: r.best, thisYear: r.thisYear, top: r.top, progression: r.progression })),
    biggest: sportRecords(all),
    fitness: {
      days: fitness.slice(-180).map((d) => ({ day: d.day, load: d.load, fitness: d.fitness, fatigue: d.fatigue, form: d.form })),
      now: now ? { fitness: now.fitness, fatigue: now.fatigue, form: now.form, ...formWords(now.form) } : null,
    },
    zones: { words: HR_ZONE_WORDS, edges, weeks: zonesByWeek(all, { weekStart, today, weeks: 12 }) },
    gear: gearHistory(gear, all, today, 12).map((h) => ({ id: h.id, months: h.months, total: h.total, wornOn: h.wornOn })),
  };
}

/** An activity's page (with its track when it's kept; without when it can't be read, its numbers all the same). */
async function pageOf(workout: Workout, personId: string): Promise<ActivityView | null> {
  const track = workout.activity?.track ? await loadTrack(workout.id).catch(() => null) : null;
  const gear = templeState().items.filter((i): i is TempleGear => i.kind === 'gear');
  const unit = templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId))?.unit ?? 'kg';
  return activityView(workout, track, athleteFor(personId), workoutsState().workouts, gear, 300, unit);
}

/** The track sent with an activity: in its own file (base64 JSON, for a long one) or as it is. */
/** A JSON file sent with an ask (base64), or undefined when it wasn't. */
function jsonFile(args: Record<string, unknown>, name: string): unknown {
  const files = Array.isArray(args.files) ? (args.files as { name?: string; data?: string }[]) : [];
  const file = files.find((f) => f && f.name === name && typeof f.data === 'string');
  if (!file) return undefined;
  try {
    const bytes = Uint8Array.from(atob(file.data!), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${name === 'track.json' ? 'The route' : 'The readings'} didn’t come through whole.`);
  }
}

function trackFrom(args: Record<string, unknown>, id: string): Track | null {
  let raw: unknown = args.track;
  const fromFile = jsonFile(args, 'track.json');
  if (fromFile !== undefined) raw = fromFile;
  if (raw === undefined || raw === null) return null;
  const track = cleanTrack({ ...(raw as object), id });
  if (!track) throw new Error('The route didn’t come through whole.');
  return track;
}

/**
 * A run, walk, hike or ride from the phone, under the phone's own id: its track kept, its summary worked out here from
 * the track (the phone's own numbers stand where there's no track), and its workout saved with the activity as its one
 * exercise. Sent twice (its answer was lost), it's saved once; a late copy never writes over a change made since.
 */
async function saveActivity(job: CompanionJob, personId: string, trainingView: (id: string) => TrainingAnswer): Promise<unknown> {
  const raw = (job.args.workout ?? null) as Record<string, unknown> | null;
  const id = typeof raw?.id === 'string' ? raw.id : '';
  if (!raw || !WORKOUT_ID.test(id)) throw new Error('That activity didn’t come through whole.');
  const already = workoutsState().workouts.find((w) => w.id === id);
  if (already?.activity) return { saved: true, xp: xpOfWorkout(already.id, already.day), bests: [], activity: await pageOf(already, personId), training: trainingView(personId) };
  const given = cleanActivity(raw.activity);
  if (!given) throw new Error('That activity didn’t come through whole: what it was is missing.');
  // One another app saved in Health Connect: a watch's readings with it, laid on its route; and when it's the
  // same activity as one recorded here (a watch worn on a run the phone recorded), its readings go into that one.
  const fromHealth = (raw.imported as { from?: string } | undefined)?.from === 'health';
  const samples = fromHealth ? cleanSamples(jsonFile(job.args, 'samples.json')) : null;
  if (fromHealth) {
    const merged = await mergeHealth(personId, raw, samples);
    if (merged) return { saved: true, ...merged, training: trainingView(personId) };
  }
  let track = trackFrom(job.args, id);
  if (track && samples) {
    const points = decodeTrack(track);
    const laid = points ? withSamples(points, track.start, samples) : null;
    if (laid?.added.length) track = encodeTrack({ id, start: track.start, pauses: track.pauses, laps: track.laps, from: { ...(track.from ?? {}), ...Object.fromEntries(laid.added.map((k) => [k, 'watch'])) } }, laid.points);
  }
  const activity = activityFromTrack(track, given, athleteFor(personId, typeof raw.day === 'string' ? raw.day : undefined), distanceUnitFor(personId));
  if (!activity) throw new Error('That activity didn’t come through whole.');
  const steps = typeof (raw.steps as unknown) === 'number' ? Math.round(raw.steps as number) : undefined;
  const workout = activityWorkout({ ...raw, id, device: job.device.id }, activity, athleteFor(personId), steps);
  if (!workout) throw new Error('That activity didn’t come through whole.');
  // Another copy of an activity LiferOS has (an app saving a walk again as it grows): the one there stays.
  const instead = fromHealth ? keptInstead(workout, workoutsState().workouts) : null;
  if (instead) return { saved: true, merged: instead.id, added: [], training: trainingView(personId) };
  const before = workoutsState().workouts.filter((w) => w.id !== workout.id);
  if (track) await saveTrack(track);
  await saveWorkout(workout);
  // Health Connect's earlier copies of this one (shorter, or this is the person's own recording) taken out.
  await takeOutCopies(personId);
  settled(personId);
  const saved = workoutsState().workouts.find((w) => w.id === id) ?? workout;
  // The weather (and the ground, if the person chose it) looked up in the background; its page shows them once there.
  void lookUpNew(personId, id);
  const bests = activityBestsIn(saved, before).map((b) => ({ key: b.key, label: b.label, seconds: b.seconds }));
  return { saved: true, xp: xpOfWorkout(id, saved.day), bests, activity: await pageOf(saved, personId), training: trainingView(personId) };
}

/**
 * A Health Connect session that is an activity LiferOS already has (recorded on the phone, brought in from a file):
 * its watch's readings go into that activity's track where it had none (heart rate, cadence, power), and it's worked
 * out again. Null when it's a new activity.
 */
async function mergeHealth(personId: string, raw: Record<string, unknown>, samples: Samples | null): Promise<Record<string, unknown> | null> {
  const start = Date.parse(String(raw.startedAt ?? ''));
  const end = Date.parse(String(raw.endedAt ?? ''));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const same = workoutsState().workouts.find((w) => w.activity && w.imported?.from !== 'health' && overlapShare(start, end, Date.parse(w.startedAt), Date.parse(w.endedAt)) > 0.5);
  if (!same?.activity) return null;
  if (!samples || !same.activity.track) return { merged: same.id, added: [] };
  const track = await loadTrack(same.id).catch(() => null);
  const points = track ? decodeTrack(track) : null;
  if (!track || !points) return { merged: same.id, added: [] };
  const laid = withSamples(points, track.start, samples);
  if (!laid.added.length) return { merged: same.id, added: [] };
  const next = encodeTrack({ id: track.id, start: track.start, pauses: track.pauses, laps: track.laps, from: { ...(track.from ?? {}), ...Object.fromEntries(laid.added.map((k) => [k, 'watch'])) } }, laid.points);
  const activity = reworked({ ...same.activity, sensors: [...new Set([...(same.activity.sensors ?? []), 'watch'])] }, next, athleteFor(personId, same.day));
  if (!activity) return { merged: same.id, added: [] };
  await saveTrack(next);
  await saveWorkout({ ...same, activity });
  settled(personId);
  return { merged: same.id, added: laid.added };
}

const GEAR_ID = /^gear-[A-Za-z0-9_-]{4,90}$/;

/** Shoes or a bike made, changed, retired or deleted on the phone, as the computer's gear list does it. */
function gearChange(job: CompanionJob): Record<string, unknown> {
  const gear = templeState().items.filter((i): i is TempleGear => i.kind === 'gear');
  if (job.op === 'gear-delete') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    // Activities that used it keep their distance; they just no longer name it. Twice is done all the same.
    if (gear.some((g) => g.id === id)) deleteItem(id);
    return { deleted: true };
  }
  const raw = (job.args.gear ?? null) as Record<string, unknown> | null;
  const id = typeof raw?.id === 'string' ? raw.id : '';
  if (!raw || !GEAR_ID.test(id)) throw new Error('That gear didn’t come through whole.');
  const before = gear.find((g) => g.id === id);
  const item = cleanItem({ ...raw, kind: 'gear', id, title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Shoes', createdAt: before?.createdAt ?? new Date().toISOString() });
  if (!item || item.kind !== 'gear') throw new Error('That gear didn’t come through whole.');
  saveItem(item);
  // One default for each sport: another default for the same sports gives way.
  if (item.isDefault) for (const g of gear) if (g.id !== item.id && g.isDefault && g.sports.some((s) => item.sports.includes(s))) saveItem({ ...g, isDefault: false });
  return { saved: true, id };
}

const ROUTINE_ID = /^routine-[A-Za-z0-9_-]{4,90}$/;
const OP_ID = /^[A-Za-z0-9_-]{4,60}$/;

/** A routine built or changed on the phone, through the same Temple items as the computer's routine editor. */
function routineChange(job: CompanionJob): Record<string, unknown> {
  const routines = planRoutines(templeState().items);
  if (job.op === 'routine-delete') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    // Sent twice, the second finds nothing and is done all the same.
    if (routines.some((r) => r.id === id)) deleteItem(id);
    return { deleted: true };
  }
  if (job.op === 'routine-order') {
    // The whole order (not a step up or down), so sending it twice changes nothing more.
    const ids = Array.isArray(job.args.ids) ? job.args.ids.filter((x): x is string => typeof x === 'string') : [];
    ids.forEach((id, i) => {
      const r = routines.find((x) => x.id === id);
      if (r && r.position !== i + 1) saveItem({ ...r, position: i + 1 });
    });
    return { ordered: true };
  }
  if (job.op === 'routine-starter') {
    const plan = STARTER_PLANS.find((p) => p.id === job.args.plan);
    const opId = typeof job.args.opId === 'string' ? job.args.opId : '';
    if (!plan) throw new Error('That starter plan isn’t one LiferOS has.');
    if (!OP_ID.test(opId)) throw new Error('That didn’t come through whole.');
    let n = 0;
    const made = routinesFromStarter(plan, routines.reduce((m, r) => Math.max(m, r.position), 0), () => `routine-phone-${opId}-${n++}`);
    // Already added (its answer was lost): the same routines, not a second copy.
    if (made.every((r) => routines.some((x) => x.id === r.id))) return { added: 0 };
    for (const r of made) saveItem(r);
    if (!routines.length) {
      const id = trainingItemId(templeState().personId ?? '');
      const settings = templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === id) ?? newTraining(templeState().personId ?? '');
      saveItem({ ...settings, schedule: plan.schedule });
    }
    return { added: made.length };
  }
  // routine-save: the whole routine as the phone built it.
  const raw = (job.args.routine ?? null) as Record<string, unknown> | null;
  const id = typeof raw?.id === 'string' ? raw.id : '';
  if (!raw || !ROUTINE_ID.test(id)) throw new Error('That routine didn’t come through whole.');
  const before = routines.find((r) => r.id === id);
  if (before && typeof job.args.hash === 'string' && job.args.hash && job.args.hash !== routineHash(before)) {
    throw Object.assign(new Error(`“${before.title}” was changed elsewhere since this phone read it, so your change wasn’t saved. Open it again to see it as it is now.`), { code: 'changed' });
  }
  const routine = cleanItem({
    ...raw,
    kind: 'routine',
    id,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Routine',
    position: before?.position ?? routines.reduce((m, r) => Math.max(m, r.position), 0) + 1,
    ...(before?.starter ? { starter: before.starter } : {}),
    createdAt: before?.createdAt ?? new Date().toISOString(),
  });
  if (!routine || routine.kind !== 'routine') throw new Error('That routine didn’t come through whole.');
  saveItem(routine);
  return { saved: true, id };
}

const OWN_ID = /^exercise-[A-Za-z0-9_-]{4,90}$/;

/** The person's own exercise made or changed on the phone, as the computer's own-exercise dialog does it. */
function ownExerciseChange(job: CompanionJob): Record<string, unknown> {
  const own = templeState().items.filter((i): i is TempleOwnExercise => i.kind === 'exercise');
  if (job.op === 'exercise-delete') {
    const id = typeof job.args.id === 'string' ? job.args.id : '';
    // Routines that had it show it as deleted; workouts keep its name (as on the computer). Twice is done all the same.
    if (own.some((o) => o.id === id)) deleteItem(id);
    return { deleted: true };
  }
  const raw = (job.args.exercise ?? null) as Record<string, unknown> | null;
  const id = typeof raw?.id === 'string' ? raw.id : '';
  if (!raw || !OWN_ID.test(id)) throw new Error('That exercise didn’t come through whole.');
  if (typeof raw.link === 'string' && raw.link.trim() && !/^https:\/\/\S{3,}$/i.test(raw.link.trim())) throw new Error('A link needs to be a web address starting with https://.');
  const before = own.find((o) => o.id === id);
  const item = cleanItem({ ...raw, kind: 'exercise', id, title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Exercise', secondary: before?.secondary ?? [], createdAt: before?.createdAt ?? new Date().toISOString() });
  if (!item || item.kind !== 'exercise') throw new Error('That exercise didn’t come through whole.');
  saveItem(item);
  return { saved: true, ref: `own:${id}` };
}
