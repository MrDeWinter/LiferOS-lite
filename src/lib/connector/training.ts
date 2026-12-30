import type { PersonId } from '../../types/crm';
import { dateLocale, startOfWeek, weekStartDay } from '../region';
import { addDays, dateOf, dayKey } from '../temple/days';
import { newTempleId } from '../temple/actions';
import { cleanItem, type TempleTraining } from '../temple/record';
import { deleteItem, saveItem, templeState } from '../temple/store';
import { CATEGORY_LABELS, equipmentLabel, findExercises, muscleLabel, type BodyPart, type Exercise, type ExerciseCategory, type ExerciseRef } from '../training/library';
import { changeLines, daysInWords, newTraining, ownExercise, planRoutines, routineSuggestions, setsWords, shapeOf, shownWeight, trainingItemId, type PlannedSet, type RoutineShape, type TempleOwnExercise, type TempleRoutine } from '../training/plan';
import { GUIDE_WORDS, MAP_GROUPS, WEEK_GUIDE, bestsOver, guideOf, liftedExercises, muscleWeek, suggestNext, withExerciseFacts } from '../training/progress';
import { openRepdb, repdbState } from '../training/repdb';
import { syncTrainingXp, xpOfWorkout } from '../training/sync';
import { IMPORT_SOURCE_WORDS, cleanWorkout, workSets, workoutMinutes, type Workout } from '../training/workout';
import { saveWorkout, workoutsState } from '../training/workoutStore';
import { nextRoutine } from '../companion/training';
import { syncHealthXp } from '../temple/healthStore';
import { HR_ZONE_WORDS, isSport, routeForMap, zoneEdges } from '../training/track';
import { SPORT_WORDS, distanceWords, durationWords, gearDistances, rateWords, type ActivitySummary, type TempleGear } from '../training/activity';
import { athleteFor, distanceUnitFor } from '../training/activityView';
import { actsOf, bestRecords, fitnessSeries, formWords, gearHistory, sportRecords, totalOf, totalsBy, weekStartOf, zonesByWeek, type PeriodTotal } from '../training/history';
import { loadTrack } from '../training/trackStore';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { Refused, clean, type ConnectorJob } from './shared';

/**
 * Training for AI apps (the tools are described in tools/temple.mjs): the person's plan,
 * workouts and progress to read, by exercise names and ids only (never RepDB's pictures: its licence). An agent
 * suggests routines and changes the person accepts (`TempleRoutine.suggested`, Accept / Not now on the computer and the
 * phone), or, only where the person let it (the part "Your routines, directly"), changes one itself, marked as its
 * change with Undo. A workout is recorded only from what the person said they did (`said`), and earns XP by the
 * Temple's fixed rules like any other.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

/** At most this many routine suggestions wait for the person at a time. */
export const ROUTINE_SUGGESTIONS_WAITING = 5;
/** An agent records workouts from the last week only. */
const RECORD_DAYS = 7;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The person's workouts and the exercise library, opened in this window (RepDB downloads once, if it hasn't yet). */
async function ready(personId: PersonId): Promise<void> {
  for (let waited = 0; !(workoutsState().personId === personId && workoutsState().status === 'ready') && waited < 4000; waited += 100) await pause(100);
  if (workoutsState().personId !== personId || workoutsState().status !== 'ready') throw new Refused('LiferOS is still opening the person’s workouts. Try again in a moment.');
  if (repdbState().status !== 'ready') {
    void openRepdb();
    for (let waited = 0; repdbState().status === 'loading' && waited < 3000; waited += 100) await pause(100);
  }
}

const own = () => templeState().items.filter((i): i is TempleOwnExercise => i.kind === 'exercise');

function library(): Map<ExerciseRef, Exercise> {
  const map = new Map<ExerciseRef, Exercise>();
  if (repdbState().status === 'ready') for (const e of repdbState().exercises) map.set(e.ref, e);
  for (const o of own()) map.set(`own:${o.id}`, ownExercise(o));
  return map;
}

function settingsOf(personId: PersonId): TempleTraining {
  return templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId)) ?? newTraining(personId);
}

const days = (list: readonly number[]) => daysInWords(list, dateLocale(), weekStartDay());

/** An exercise's name: the library's, else the name it was last done under, else its id. */
function nameOf(lib: Map<ExerciseRef, Exercise>, ref: ExerciseRef): string {
  const known = lib.get(ref)?.name;
  if (known) return known;
  for (const w of workoutsState().workouts) for (const e of w.exercises) if (e.exercise === ref) return e.name;
  return ref.startsWith('own:') ? 'An exercise the person deleted' : ref;
}

const kgWords = (kg: number, unit: 'kg' | 'lb') => `${shownWeight(kg, unit).toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${unit}`;

// ---- Reading -------------------------------------------------------------------------------------------------------

function plan(personId: PersonId): Answer {
  const s = settingsOf(personId);
  const lib = library();
  const workouts = workoutsState().workouts;
  const routines = planRoutines(templeState().items);
  const next = nextRoutine(routines, s.schedule, workouts);
  const routineOut = routines.map((r) => ({
    id: r.id,
    title: r.title,
    ...(s.schedule === 'weekly' ? { days: r.days, onDays: r.days.length ? days(r.days) : 'no set days' } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
    ...(r.changedBy ? { lastChangedBy: { agent: r.changedBy.by, at: r.changedBy.at, ...(r.changedBy.why ? { why: r.changedBy.why } : {}) } } : {}),
    exercises: r.exercises.map((e) => {
      const nextTime = suggestNext(e, workouts, s.unit);
      return {
        exercise: e.exercise,
        name: nameOf(lib, e.exercise),
        sets: e.sets,
        shown: setsWords(e.sets, s.unit),
        restSeconds: e.restSeconds,
        progression: e.progression,
        ...(e.stepKg ? { stepKg: e.stepKg } : {}),
        ...(e.group ? { superset: e.group } : {}),
        ...(e.notes ? { notes: e.notes } : {}),
        ...(nextTime ? { nextTime: { sets: nextTime.sets, shown: setsWords(nextTime.sets, s.unit), why: nextTime.reason } } : {}),
      };
    }),
  }));
  const waiting = routineSuggestions(templeState().items).map((sg) => describeSuggestion(sg, routines, lib, s.unit));
  return {
    result: {
      unit: s.unit,
      schedule: s.schedule === 'weekly' ? 'on set days' : 'in turn (the next routine after the last one done, whatever the day)',
      restSeconds: s.restSeconds,
      equipment: s.have ? s.have.map((id) => ({ id, name: equipmentLabel(id) })) : 'a full gym',
      upNext: next ? { id: next.id, title: next.title } : null,
      routines: routineOut,
      suggestionsWaiting: waiting,
      note: 'Weights are kept in kg; shown is in the person’s unit. Next time is LiferOS’s own progression from what they did; it fills their next session only and never changes the routine.',
    },
    summary: `Read the training plan (${routines.length} routine${routines.length === 1 ? '' : 's'})`,
  };
}

function describeSuggestion(sg: TempleRoutine, routines: readonly TempleRoutine[], lib: Map<ExerciseRef, Exercise>, unit: 'kg' | 'lb') {
  const target = sg.suggested?.replaces ? routines.find((r) => r.id === sg.suggested!.replaces) : undefined;
  return {
    id: sg.id,
    title: sg.title,
    by: sg.suggested!.by,
    why: sg.suggested!.why,
    at: sg.suggested!.at,
    ...(target ? { changes: { id: target.id, title: target.title }, whatChanges: changeLines(shapeOf(target), shapeOf(sg), unit, (ref) => nameOf(lib, ref), days) } : { exercises: sg.exercises.map((e) => `${nameOf(lib, e.exercise)}: ${setsWords(e.sets, unit)}`) }),
  };
}

function cameFrom(w: Workout): string {
  if (w.imported) return `brought in from ${IMPORT_SOURCE_WORDS[w.imported.from]}`;
  if (w.recordedBy) return `recorded by ${w.recordedBy}`;
  if (w.byHand) return 'added by hand';
  return 'recorded on the phone';
}

function listWorkouts(personId: PersonId, args: Args): Answer {
  const unit = settingsOf(personId).unit;
  const back = Math.min(365, Math.max(1, Math.round(Number(args.days) || 28)));
  const limit = Math.min(60, Math.max(1, Math.round(Number(args.limit) || 20)));
  const from = addDays(dayKey(), -(back - 1));
  const list = workoutsState()
    .workouts.filter((w) => w.day >= from)
    .slice(0, limit)
    .map((w) => ({
      id: w.id,
      day: w.day,
      title: w.title,
      minutes: workoutMinutes(w),
      workSets: workSets(w),
      xp: xpOfWorkout(w.id, w.day),
      cameFrom: cameFrom(w),
      ...(w.notes ? { notes: w.notes } : {}),
      ...(w.activity ? { activity: activityNumbers(w.activity, distanceUnitFor(personId)) } : {}),
      exercises: w.exercises.map((e) => ({
        exercise: e.exercise,
        name: e.name,
        sets: e.sets.map((st) => ({ kind: st.kind, ...(st.reps !== undefined ? { reps: st.reps } : {}), ...(st.weightKg !== undefined ? { weightKg: st.weightKg, shown: kgWords(st.weightKg, unit) } : {}), ...(st.seconds ? { seconds: st.seconds } : {}), ...(st.metres ? { metres: st.metres } : {}), ...(st.rir !== undefined ? { rir: st.rir } : {}) })),
      })),
    }));
  return { result: { unit, workouts: list, ...(list.length ? {} : { note: `No workouts in the last ${back} days.` }) }, summary: `Read ${list.length} workout${list.length === 1 ? '' : 's'}` };
}

const gearOf = () => templeState().items.filter((i): i is TempleGear => i.kind === 'gear');

/** A run, walk, hike or ride's numbers for an agent (never where it went: no route, no preview, no bounds). */
function activityNumbers(a: ActivitySummary, unit: 'km' | 'mi') {
  const g = a.gearId ? gearOf().find((x) => x.id === a.gearId) : undefined;
  return {
    sport: SPORT_WORDS[a.sport].name,
    ...(a.indoor ? { indoors: true } : {}),
    distance: distanceWords(a.distanceM, unit),
    distanceM: Math.round(a.distanceM),
    movingTime: durationWords(a.movingS),
    elapsedTime: durationWords(a.elapsedS),
    ...(a.distanceM >= 100 ? { [a.sport === 'ride' ? 'speed' : 'pace']: rateWords(a.sport, a.movingS, a.distanceM, unit) } : {}),
    ...(a.ascentM !== undefined ? { climbedM: a.ascentM, descendedM: a.descentM ?? 0 } : {}),
    ...(a.gapS && a.sport !== 'ride' && a.distanceM > 0 ? { gradeAdjustedPace: rateWords(a.sport, a.gapS, a.distanceM, unit) } : {}),
    ...(a.avgHr ? { heartRate: { average: a.avgHr, max: a.maxHr } } : {}),
    ...(a.avgCad ? { cadence: a.avgCad } : {}),
    ...(a.avgPw ? { powerW: a.avgPw, ...(a.pwEstimated ? { powerEstimated: true } : {}) } : {}),
    ...(a.kcal ? { calories: a.kcal } : {}),
    ...(a.effort !== undefined ? { effortScore: a.effort, effortFrom: a.effortFrom === 'felt' ? 'how it felt' : 'heart rate' } : {}),
    ...(a.felt ? { felt: `${a.felt} of 10` } : {}),
    ...(a.zones ? { zones: a.zones.map((s, i) => ({ zone: HR_ZONE_WORDS[i], time: durationWords(s) })).filter((z, i) => a.zones![i] > 0) } : {}),
    splits: a.splits.map((s) => ({ n: s.n, distance: distanceWords(s.m, unit), time: durationWords(s.s), ...(s.hr ? { heartRate: s.hr } : {}), ...(s.up ? { upM: s.up } : {}) })),
    ...(a.bests ? { bestTimes: Object.fromEntries(Object.entries(a.bests).map(([k, v]) => [k, durationWords(v)])) } : {}),
    ...(g ? { gear: g.title } : {}),
    hasRoute: Boolean(a.track && !a.indoor),
  };
}

/** Runs, walks, hikes and rides over time (history.ts), numbers only. */
function activityHistory(personId: PersonId, args: Args): Answer {
  const today = dayKey();
  const unit = distanceUnitFor(personId);
  const all = actsOf(workoutsState().workouts);
  const sport = isSport(args.sport) ? args.sport : null;
  const sports = sport ? [sport] : undefined;
  if (!all.length) return { result: { note: 'No runs, walks, hikes or rides recorded yet (they’re recorded with LiferCompanion on the phone).' }, summary: 'No activities yet' };
  const weekStart = weekStartDay();
  const words = (t: PeriodTotal) => ({ from: t.from, activities: t.count, distance: distanceWords(t.metres, unit, 1), movingTime: durationWords(t.movingS), climbedM: t.ascentM, effort: t.effort });
  const settings = settingsOf(personId);
  const goalSports = settings.weekGoal?.sports ?? ['run', 'walk', 'hike'];
  const week = totalOf(all, weekStartOf(today, weekStart), today, goalSports);
  const fitness = fitnessSeries(all, today);
  const now = fitness[fitness.length - 1];
  const edges = zoneEdges(athleteFor(personId, today));
  const gear = gearOf();
  const metres = gearDistances(gear, workoutsState().workouts);
  const history = new Map(gearHistory(gear, all, today, 1).map((h) => [h.id, h]));
  return {
    result: {
      unit,
      ...(sport ? { sport: SPORT_WORDS[sport].plural } : {}),
      allTime: words(totalOf(all, undefined, undefined, sports)),
      thisWeek: { ...words(week), ...(settings.weekGoal ? { weeklyDistance: `${settings.weekGoal.km} km`, counts: goalSports.map((s) => SPORT_WORDS[s].plural) } : { weeklyDistance: 'none set' }) },
      weeks: totalsBy(all, 'week', { weekStart, today, sports }).slice(-12).map(words),
      months: totalsBy(all, 'month', { weekStart, today, sports }).slice(-12).map(words),
      years: totalsBy(all, 'year', { weekStart, today, sports }).map(words),
      bestTimes: bestRecords(all, today)
        .filter((r) => r.best)
        .map((r) => ({ distance: r.label, best: durationWords(r.best!.seconds), on: r.best!.day, ...(r.thisYear ? { thisYear: durationWords(r.thisYear.seconds) } : {}), runs: r.runs, timesBeaten: Math.max(0, r.progression.length - 1) })),
      biggest: sportRecords(all).map((s) => ({ kind: SPORT_WORDS[s.sport].plural, count: s.count, distance: distanceWords(s.metres, unit, 0), ...(s.longest ? { longest: `${distanceWords(s.longest.metres, unit)} on ${s.longest.day}` } : {}), ...(s.mostClimb?.metres ? { mostClimbing: `${s.mostClimb.metres} m on ${s.mostClimb.day}` } : {}) })),
      fitness: now
        ? {
            now: { fitness: Math.round(now.fitness), fatigue: Math.round(now.fatigue), form: Math.round(now.form), ...formWords(now.form) },
            weekly: fitness.filter((_, i) => (fitness.length - 1 - i) % 7 === 0).slice(-12).map((d) => ({ day: d.day, fitness: Math.round(d.fitness), fatigue: Math.round(d.fatigue), form: Math.round(d.form) })),
            note: 'A model of their own effort scores (fitness over about six weeks, fatigue over about one), not a measure of their body.',
          }
        : { note: 'No effort scores yet (they come from heart rate, or from how hard an activity felt).' },
      heartRateZones: {
        zones: HR_ZONE_WORDS.map((w, i) => (edges ? `${w} (${i === 0 ? `under ${edges[1]}` : `from ${edges[i]}`} bpm)` : w)),
        weeks: zonesByWeek(all, { weekStart, today, weeks: 8 }).map((w) => ({ from: w.from, ...Object.fromEntries(w.seconds.map((s, i) => [HR_ZONE_WORDS[i], durationWords(s)])), ...(w.noHeart ? { withoutHeartRate: durationWords(w.noHeart) } : {}) })),
      },
      gear: gear.map((g) => ({ name: g.title, kind: g.type, distance: distanceWords(metres.get(g.id) ?? 0, unit, 0), ...(g.replaceAtM ? { replaceAt: distanceWords(g.replaceAtM, unit, 0) } : {}), ...(history.get(g.id)?.wornOn ? { reachedIt: history.get(g.id)!.wornOn } : {}), ...(g.retired ? { retired: true } : {}) })),
    },
    summary: `Read ${sport ? SPORT_WORDS[sport].plural.toLowerCase() : 'activities'} over time`,
  };
}

/** Where one activity went (the private routes part). */
async function activityRoute(personId: PersonId, args: Args): Promise<Answer> {
  const id = clean(args.id, 120);
  const w = workoutsState().workouts.find((x) => x.id === id && x.activity);
  if (!w?.activity) throw new Refused('No activity has that id (temple_list_workouts lists them).');
  if (!w.activity.track || w.activity.indoor) return { result: { id, note: 'It has no route (indoors, or recorded without GPS).' }, summary: 'No route' };
  const track = await loadTrack(w.id).catch(() => null);
  const route = track ? routeForMap(track, w.activity.sport, 300) : null;
  if (!route) return { result: { id, note: 'Its route couldn’t be read just now.' }, summary: 'Route not read' };
  const points = route.coords.map(([lo, la]) => [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5]);
  const unit = distanceUnitFor(personId);
  return {
    result: { id, title: w.title, day: w.day, sport: SPORT_WORDS[w.activity.sport].name, distance: distanceWords(w.activity.distanceM, unit), points, pointsAre: 'latitude, longitude', start: points[0], end: points[points.length - 1], note: 'Private: use it only for what the person asked.' },
    summary: `Read the route of “${w.title}”`,
  };
}

function progress(personId: PersonId): Answer {
  const unit = settingsOf(personId).unit;
  const workouts = workoutsState().workouts;
  const lib = library();
  const today = dayKey();
  const week = dayKey(startOfWeek(dateOf(today)));
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(week, -7 * i);
    const to = addDays(from, 6);
    const these = workouts.filter((w) => w.day >= from && w.day <= to);
    return { weekOf: from, workouts: these.length, workSets: these.reduce((n, w) => n + workSets(w), 0) };
  });
  const groups = (from: string) => {
    const m = muscleWeek(workouts, from, addDays(from, 6), lib);
    return MAP_GROUPS.map((g) => ({ group: g.label, sets: Math.round((m.sets[g.id] ?? 0) * 2) / 2, against: GUIDE_WORDS[guideOf(m.sets[g.id] ?? 0)] })).filter((g) => g.sets > 0 || g.against !== GUIDE_WORDS.none);
  };
  const pointAt = (points: ReturnType<typeof bestsOver>, day: string) => [...points].reverse().find((p) => p.day <= day);
  const bests = liftedExercises(workouts)
    .slice(0, 15)
    .map((x) => {
      const points = bestsOver(x.ref, workouts);
      const now = points[points.length - 1];
      const then4 = pointAt(points, addDays(today, -28));
      const then12 = pointAt(points, addDays(today, -84));
      const words = (p?: (typeof points)[number]) => (p ? `≈ ${kgWords(p.max, unit)} (${kgWords(p.weightKg, unit)} × ${p.reps}, ${p.day})` : 'no session then');
      return { exercise: x.ref, name: x.name, sessions: x.sessions, now: words(now), fourWeeksAgo: words(then4), twelveWeeksAgo: words(then12) };
    });
  return {
    result: {
      weeks,
      thisWeek: { from: week, muscleSets: groups(week) },
      lastWeek: { from: addDays(week, -7), muscleSets: groups(addDays(week, -7)) },
      guide: `${WEEK_GUIDE.low} to ${WEEK_GUIDE.high} work sets a week per muscle group is a common guide (1 for a muscle an exercise mainly works, ½ for one it works besides); not a rule.`,
      bests,
    },
    summary: 'Read training progress',
  };
}

function findInLibrary(personId: PersonId, args: Args): Answer {
  if (repdbState().status !== 'ready') throw new Refused('LiferOS is still downloading the exercise library on the person’s computer. Try again in a minute.');
  const s = settingsOf(personId);
  const part = clean(args.part, 20) as BodyPart;
  const kind = clean(args.kind, 20) as ExerciseCategory;
  const limit = Math.min(40, Math.max(1, Math.round(Number(args.limit) || 15)));
  const found = findExercises([...library().values()], {
    words: clean(args.words, 80),
    ...(clean(args.muscle, 40) ? { muscle: clean(args.muscle, 40) } : {}),
    ...(part ? { part } : {}),
    ...(kind && kind in CATEGORY_LABELS ? { category: kind } : {}),
    ...(args.canDo === true && s.have ? { have: s.have } : {}),
  }).slice(0, limit);
  return {
    result: {
      exercises: found.map((e) => ({
        exercise: e.ref,
        name: e.name,
        kind: CATEGORY_LABELS[e.category],
        mainMuscles: e.primary.map((m) => ({ id: m, name: muscleLabel(m) })),
        otherMuscles: e.secondary.map(muscleLabel),
        equipment: equipmentLabel(e.equipment),
        countedIn: e.measure,
        ...(e.level ? { level: e.level } : {}),
        ...(e.unilateral ? { oneSideAtATime: true } : {}),
        ...(e.source === 'own' ? { theirOwn: true } : {}),
      })),
      ...(found.length ? {} : { note: 'Nothing matched. Try fewer words, or a muscle or body part.' }),
    },
    summary: `Found ${found.length} exercise${found.length === 1 ? '' : 's'}`,
  };
}

// ---- Suggesting and changing routines ----------------------------------------------------------------------------

const SET_KINDS = ['warmup', 'work', 'drop'];

/** A routine's exercises from an agent's arguments, each one checked against the library. */
function exercisesFrom(value: unknown, lib: Map<ExerciseRef, Exercise>, restSeconds: number): TempleRoutine['exercises'] {
  if (!Array.isArray(value) || !value.length) throw new Refused('A routine needs at least one exercise, with its sets.');
  if (repdbState().status !== 'ready' && value.some((e) => String((e as Args)?.exercise ?? '').startsWith('repdb:'))) {
    throw new Refused('LiferOS is still downloading the exercise library on the person’s computer, so it can’t check the exercises yet. Try again in a minute.');
  }
  const unknown: string[] = [];
  const out = value.slice(0, 40).map((raw, i) => {
    const e = (raw ?? {}) as Args;
    const ref = clean(e.exercise, 120);
    const known = lib.get(ref);
    if (!known) unknown.push(ref || '(none)');
    const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, 20).map((s) => {
      const set = (s ?? {}) as Args;
      return { ...set, kind: SET_KINDS.includes(String(set.kind)) ? set.kind : 'work' };
    });
    return {
      id: `${i}-${ref.slice(ref.indexOf(':') + 1, 40)}`,
      exercise: ref,
      sets,
      restSeconds: typeof e.restSeconds === 'number' ? e.restSeconds : restSeconds,
      progression: e.progression === 'double' || e.progression === 'linear' ? e.progression : known?.measure === 'reps' ? 'double' : 'none',
      ...(typeof e.stepKg === 'number' ? { stepKg: e.stepKg } : {}),
      ...(clean(e.superset, 40) ? { group: clean(e.superset, 40) } : {}),
      ...(clean(e.notes, 500) ? { notes: clean(e.notes, 500) } : {}),
    };
  });
  if (unknown.length) throw new Refused(`LiferOS doesn’t know ${unknown.slice(0, 5).join(', ')}. Use exercise ids from temple_find_exercises or temple_training.`);
  // The same cleaning every routine gets (record.ts): planned sets within their limits, nothing else carried.
  const cleaned = cleanItem({ kind: 'routine', id: 'routine-check', title: 'x', days: [], position: 0, exercises: out, createdAt: new Date().toISOString() });
  if (!cleaned || cleaned.kind !== 'routine' || cleaned.exercises.length !== out.length) throw new Refused('Some of those exercises didn’t come through whole: each needs an id and at least one set.');
  const empty = cleaned.exercises.find((e, i) => !(out[i]!.sets as unknown[]).length || e.sets.every((st: PlannedSet) => st.reps === undefined && st.seconds === undefined && st.metres === undefined));
  if (empty) throw new Refused(`${nameOf(lib, empty.exercise)} needs its sets: reps, seconds or metres.`);
  return cleaned.exercises;
}

const daysFrom = (value: unknown, fallback: number[]): number[] => (Array.isArray(value) ? [...new Set(value.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : fallback);

function suggestRoutine(personId: PersonId, args: Args, agent: string): Answer {
  const lib = library();
  const s = settingsOf(personId);
  const routines = planRoutines(templeState().items);
  const waiting = routineSuggestions(templeState().items);
  const why = clean(args.why, 400);
  if (!why) throw new Refused('Say why it fits (why): the person reads it before deciding.');
  const title = clean(args.title, 80);
  if (!title) throw new Refused('A routine needs a title.');
  const replaces = clean(args.replaces, 120);
  const target = replaces ? routines.find((r) => r.id === replaces) : undefined;
  if (replaces && !target) throw new Refused('There’s no routine with that id in the person’s plan. temple_training lists them.');
  const shape: RoutineShape = {
    title,
    days: daysFrom(args.days, target?.days ?? []),
    exercises: exercisesFrom(args.exercises, lib, s.restSeconds),
    ...(args.notes !== undefined ? (clean(args.notes, 1000) ? { notes: clean(args.notes, 1000) } : {}) : target?.notes ? { notes: target.notes } : {}),
  };
  if (target && !changeLines(shapeOf(target), shape, s.unit, (ref) => nameOf(lib, ref), days).length) throw new Refused(`That’s “${target.title}” as it is: nothing would change.`);
  // A newer suggestion for the same routine (or a new one with the same name) takes the place of the older.
  const older = waiting.find((w) => (target ? w.suggested?.replaces === target.id : !w.suggested?.replaces && w.title.toLowerCase() === title.toLowerCase()));
  if (!older && waiting.length >= ROUTINE_SUGGESTIONS_WAITING) throw new Refused(`${ROUTINE_SUGGESTIONS_WAITING} routine suggestions already wait for the person. Let them answer those first, or take one back (temple_remove_routine).`);
  const at = new Date().toISOString();
  const raw = { kind: 'routine', id: newTempleId('routine'), position: 0, ...shape, suggested: { by: agent, why, at, ...(target ? { replaces: target.id } : {}) }, createdAt: at };
  const item = cleanItem(raw);
  if (!item || item.kind !== 'routine') throw new Refused('That routine didn’t come through whole.');
  saveItem(item);
  if (older) deleteItem(older.id);
  const described = describeSuggestion(item, routines, lib, s.unit);
  return {
    result: { suggested: true, suggestion: described, ...(older ? { replacedYourEarlierSuggestion: true } : {}), message: 'It waits for the person’s Accept or Not now, in the Training tab and on their phone.' },
    summary: target ? `Suggested a change to “${target.title}”` : `Suggested the routine “${title}”`,
  };
}

function changeRoutine(personId: PersonId, args: Args, agent: string): Answer {
  const lib = library();
  const s = settingsOf(personId);
  const target = planRoutines(templeState().items).find((r) => r.id === clean(args.id, 120));
  if (!target) throw new Refused('There’s no routine with that id in the person’s plan. temple_training lists them.');
  const title = args.title !== undefined ? clean(args.title, 80) : target.title;
  if (!title) throw new Refused('A routine needs a title.');
  const shape: RoutineShape = {
    title,
    days: daysFrom(args.days, target.days),
    exercises: args.exercises !== undefined ? exercisesFrom(args.exercises, lib, s.restSeconds) : target.exercises,
    ...(args.notes !== undefined ? (clean(args.notes, 1000) ? { notes: clean(args.notes, 1000) } : {}) : target.notes ? { notes: target.notes } : {}),
  };
  const lines = changeLines(shapeOf(target), shape, s.unit, (ref) => nameOf(lib, ref), days);
  if (!lines.length) throw new Refused(`That’s “${target.title}” as it is: nothing changed.`);
  const why = clean(args.why, 400);
  const { changedBy: _was, ...rest } = target;
  const next = { ...rest, ...shape, changedBy: { by: agent, at: new Date().toISOString(), ...(why ? { why } : {}), before: shapeOf(target) } } as TempleRoutine;
  if (!shape.notes) delete next.notes;
  const item = cleanItem(next);
  if (!item || item.kind !== 'routine') throw new Refused('That change didn’t come through whole.');
  saveItem(item);
  return { result: { changed: true, routine: { id: item.id, title: item.title }, whatChanged: lines, message: 'The routine shows that you changed it, and the person can undo it.' }, summary: `Changed “${title}” (${lines.length} change${lines.length === 1 ? '' : 's'})` };
}

function removeRoutine(args: Args, job: ConnectorJob): Answer {
  const id = clean(args.id, 120);
  const items = templeState().items;
  const suggestion = routineSuggestions(items).find((r) => r.id === id);
  if (suggestion) {
    if (!allows(job.connection.access, 'temple', 'training.create')) throw new Refused('This connection may not suggest routines, so it can’t take suggestions back either.');
    deleteItem(id);
    return { result: { removed: true }, summary: `Took back the suggestion “${suggestion.title}”` };
  }
  const routine = planRoutines(items).find((r) => r.id === id);
  if (!routine) throw new Refused('There’s no routine or suggestion with that id. temple_training lists them.');
  if (!allows(job.connection.access, 'temple', 'routines.delete')) throw new Refused('The person hasn’t let this connection delete their routines. Suggest a change instead, or ask them to delete it.');
  deleteItem(id);
  return { result: { removed: true, note: 'Workouts done with it stay.' }, summary: `Deleted the routine “${routine.title}”` };
}

// ---- Recording a workout the person did -------------------------------------------------------------------------

function saidOf(args: Args): string {
  const said = clean(args.said, 400);
  if (said.length < 3) throw new Refused('Only when the person told you they did it: put what they said in said.');
  return said;
}

async function recordWorkout(personId: PersonId, args: Args, agent: string): Promise<Answer> {
  saidOf(args);
  const lib = library();
  const today = dayKey();
  const asked = clean(args.day, 20).toLowerCase();
  const day = asked === 'today' || !asked ? today : asked === 'yesterday' ? addDays(today, -1) : /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : '';
  if (!day) throw new Refused('day is today, yesterday or a date written YYYY-MM-DD.');
  if (day > today) throw new Refused('That day hasn’t come yet.');
  if (day < addDays(today, -(RECORD_DAYS - 1))) throw new Refused(`Agents record workouts from the last ${RECORD_DAYS} days. Older ones the person adds themselves (Training → Recent workouts → Add a past workout).`);
  const start = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clean(args.start, 5) || '18:00');
  if (!start) throw new Refused('start is a time written HH:MM.');
  const minutes = Math.min(600, Math.max(1, Math.round(Number(args.minutes) || 0)));
  if (!Number(args.minutes)) throw new Refused('Say how long it took (minutes).');
  const begin = dateOf(day);
  begin.setHours(Number(start[1]), Number(start[2]), 0, 0);
  const end = new Date(begin.getTime() + minutes * 60_000);
  if (end.getTime() > Date.now() + 5 * 60_000) throw new Refused('That would end later than now. Give the time it started.');
  const raw = Array.isArray(args.exercises) ? args.exercises : [];
  if (!raw.length) throw new Refused('Say what they did: at least one exercise with its sets.');
  const unknown = raw.map((e) => clean((e as Args)?.exercise, 120)).filter((ref) => !lib.has(ref));
  if (unknown.length) throw new Refused(repdbState().status !== 'ready' ? 'LiferOS is still downloading the exercise library on the person’s computer. Try again in a minute.' : `LiferOS doesn’t know ${unknown.slice(0, 5).join(', ')}. Use exercise ids from temple_find_exercises or temple_training.`);
  // The same workout recorded already (on the phone, or by another agent): the person's own record stands.
  const overlap = workoutsState().workouts.find((w) => Math.min(end.getTime(), Date.parse(w.endedAt)) - Math.max(begin.getTime(), Date.parse(w.startedAt)) > 0);
  if (overlap) throw new Refused(`There’s already a workout then: “${overlap.title}” on ${overlap.day} (temple_list_workouts). Nothing was recorded twice.`);
  const routineId = clean(args.routineId, 120);
  const routine = routineId ? planRoutines(templeState().items).find((r) => r.id === routineId) : undefined;
  const workout = cleanWorkout({
    id: `workout-agent-${Math.random().toString(36).slice(2, 12)}`,
    day,
    title: clean(args.title, 80) || routine?.title || 'Workout',
    startedAt: begin.toISOString(),
    endedAt: end.toISOString(),
    ...(routine ? { routineId: routine.id } : {}),
    exercises: raw.slice(0, 40).map((value) => {
      const e = value as Args;
      const ref = clean(e.exercise, 120);
      const known = lib.get(ref)!;
      return { exercise: ref, name: known.name, category: known.category, sets: (Array.isArray(e.sets) ? e.sets : []).map((s) => ({ ...(s as Args), kind: SET_KINDS.includes(String((s as Args)?.kind)) ? (s as Args).kind : 'work' })) };
    }),
    ...(clean(args.notes, 2000) ? { notes: clean(args.notes, 2000) } : {}),
    device: 'agent',
    byHand: true,
    recordedBy: agent,
    updatedAt: new Date().toISOString(),
  });
  if (!workout || !workout.exercises.length) throw new Refused('That workout needs at least one set with reps, seconds or metres.');
  await saveWorkout(withExerciseFacts(workout, lib));
  syncTrainingXp(personId);
  syncHealthXp(personId);
  return {
    result: { recorded: true, workout: { id: workout.id, day, title: workout.title, minutes, workSets: workSets(workout) }, xp: xpOfWorkout(workout.id, day), note: 'Its XP comes from the Temple’s fixed rules (recorded by you). The person can change or delete it in Training → Recent workouts.' },
    summary: `Recorded “${workout.title}” on ${day}`,
  };
}

/** Training's tools, or null when the tool isn't one of them (connector/temple.ts runs the rest). */
export async function runTrainingTool(personId: PersonId, job: ConnectorJob, agent: string): Promise<Answer | null> {
  const args = job.args ?? {};
  if (!TRAINING_TOOLS.has(job.tool)) return null;
  await ready(personId);
  switch (job.tool) {
    case 'temple_training':
      return plan(personId);
    case 'temple_list_workouts':
      return listWorkouts(personId, args);
    case 'temple_training_progress':
      return progress(personId);
    case 'temple_activity_history':
      return activityHistory(personId, args);
    case 'temple_activity_route':
      return activityRoute(personId, args);
    case 'temple_find_exercises':
      return findInLibrary(personId, args);
    case 'temple_suggest_routine':
      return suggestRoutine(personId, args, agent);
    case 'temple_change_routine':
      return changeRoutine(personId, args, agent);
    case 'temple_remove_routine':
      return removeRoutine(args, job);
    case 'temple_record_workout':
      return recordWorkout(personId, args, agent);
    default:
      return null;
  }
}

const TRAINING_TOOLS = new Set(['temple_training', 'temple_list_workouts', 'temple_training_progress', 'temple_activity_history', 'temple_activity_route', 'temple_find_exercises', 'temple_suggest_routine', 'temple_change_routine', 'temple_remove_routine', 'temple_record_workout']);
