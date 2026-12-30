import type { Athlete, Track } from './track';
import { SPORT_MET, SPORT_WORDS, activityFromTrack, type ActivitySummary } from './activity';
import { cleanWorkout, type Workout, type WorkoutExercise } from './workout';

/**
 * A run, walk, hike or ride, or a workout on the clock, as a workout: one exercise, `activity:<sport>`, with a set of the
 * moving seconds, metres and steps, so everything that reads cardio sets sees it; and its MET from what it cost (the
 * calories over its minutes) where it has calories and the person's weight, else the Compendium's for the sport. The
 * phone's saves, files brought in and Health Connect's runs are all made here.
 */

export function activityExercise(activity: ActivitySummary, athlete: Pick<Athlete, 'weightKg'>, steps?: number, at?: string): WorkoutExercise {
  const sport = activity.sport;
  const met =
    activity.kcal && activity.movingS > 60 && athlete.weightKg
      ? Math.min(25, Math.max(1, Math.round((((activity.kcal / (activity.movingS / 60)) * 200) / (3.5 * athlete.weightKg) + 1) * 10) / 10))
      : SPORT_MET[sport];
  return {
    exercise: SPORT_WORDS[sport].ref,
    name: SPORT_WORDS[sport].name,
    // Yoga counts as stretching (Recovery); everything else as cardio (xp.ts).
    category: sport === 'yoga' ? 'stretching' : 'cardio',
    met,
    sets: [{ kind: 'work', seconds: Math.max(1, Math.round(activity.movingS)), ...(activity.distanceM >= 1 ? { metres: Math.round(activity.distanceM) } : {}), ...(steps && steps > 0 ? { steps: Math.round(steps) } : {}), ...(at ? { at } : {}) }],
  } as WorkoutExercise;
}

/** A workout for an activity: what's given (its id, day, title, times, where it came from) with its exercise. */
export function activityWorkout(base: Record<string, unknown> & { id: string }, activity: ActivitySummary, athlete: Pick<Athlete, 'weightKg'>, steps?: number): Workout | null {
  return cleanWorkout({ ...base, activity, exercises: [activityExercise(activity, athlete, steps, typeof base.endedAt === 'string' ? base.endedAt : undefined)] });
}

/**
 * An activity worked out again from its track (the ground's height put in, a watch's heart rate added): its numbers
 * from the track, and what the person said and what was looked up kept.
 */
export function reworked(previous: ActivitySummary, track: Track | null, athlete: Athlete): ActivitySummary | null {
  const next = activityFromTrack(track, { sport: previous.sport, indoor: previous.indoor, felt: previous.felt, gearId: previous.gearId, sensors: previous.sensors, ...(track ? {} : previous) }, athlete, previous.splitUnit);
  if (!next) return null;
  return { ...next, ...(previous.weather ? { weather: previous.weather } : {}), ...(previous.surface ? { surface: previous.surface } : {}) };
}
