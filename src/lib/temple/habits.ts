import type { SubKey } from './attributes';
import { addDays, dateOf, daysBetween, dayOfTime } from './days';
import type { DayLog, TempleHabit, TempleVice, XpMap } from './record';

/**
 * Habits (things to do on set days) and things to avoid, kept as one
 * character per day so a long streak stays exact long after the record has
 * folded its days away. A habit's XP grows with its streak; coming back soon
 * after a miss earns Comebacks, and each clean day earns Clean days.
 */

/** Days a log keeps (more than a year, so the best streak and comebacks stay true). */
export const LOG_DAYS = 400;

export function logAt(log: DayLog, day: string): string {
  if (!log.from) return '';
  const i = daysBetween(log.from, day);
  return i >= 0 && i < log.days.length ? log.days[i] : '';
}

/** The log with `day` set to `mark`; days in between are filled with `filler`. */
export function withLog(log: DayLog, day: string, mark: string, filler: string): DayLog {
  if (!log.from) return { from: day, days: mark };
  let { from, days } = log;
  const i = daysBetween(from, day);
  if (i < 0) {
    days = mark + filler.repeat(-i - 1) + days;
    from = day;
  } else if (i >= days.length) {
    days = days + filler.repeat(i - days.length) + mark;
  } else {
    days = days.slice(0, i) + mark + days.slice(i + 1);
  }
  if (days.length > LOG_DAYS) {
    const drop = days.length - LOG_DAYS;
    days = days.slice(drop);
    from = addDays(from, drop);
  }
  return { from, days };
}

// ---- Habits -------------------------------------------------------------------------------

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const habitStart = (habit: TempleHabit) => dayOfTime(habit.createdAt);

/** Is the habit due on `day` (one of its weekdays, and not before it was made)? */
export const isDue = (habit: TempleHabit, day: string) => day >= habitStart(habit) && habit.days.includes(dateOf(day).getDay());

export const isDone = (habit: TempleHabit, day: string) => logAt(habit.log, day) === '1';

/** Due days done in a row up to `day`, counting `day` as done. */
export function streakWith(habit: TempleHabit, day: string): number {
  let streak = 1;
  for (let d = addDays(day, -1), n = 0; d >= habitStart(habit) && n < LOG_DAYS; d = addDays(d, -1), n++) {
    if (!isDue(habit, d)) continue;
    if (!isDone(habit, d)) break;
    streak += 1;
  }
  return streak;
}

/** The streak as it stands today: a due day not done yet today doesn't break it. */
export function currentHabitStreak(habit: TempleHabit, today: string): number {
  if (isDone(habit, today)) return streakWith(habit, today);
  let d = addDays(today, -1);
  for (let n = 0; d >= habitStart(habit) && n < LOG_DAYS; d = addDays(d, -1), n++) {
    if (!isDue(habit, d)) continue;
    return isDone(habit, d) ? streakWith(habit, d) : 0;
  }
  return 0;
}

/** Due days missed in a row just before `day`. */
export function missedBefore(habit: TempleHabit, day: string): number {
  let missed = 0;
  for (let d = addDays(day, -1), n = 0; d >= habitStart(habit) && n < LOG_DAYS; d = addDays(d, -1), n++) {
    if (!isDue(habit, d)) continue;
    if (isDone(habit, d)) break;
    missed += 1;
  }
  return missed;
}

/** Endurance XP for coming back after `missed` due days. */
export const comebackXp = (missed: number) => (missed <= 0 ? 0 : missed === 1 ? 20 : missed <= 3 ? 10 : 5);
/** Endurance XP for a streak of `streak` days. */
export const streakXp = (streak: number) => 2 * Math.min(streak, 20);
/** A habit's own XP grows by a tenth for each day in a row, up to double. */
export const streakBoost = (streak: number) => 1 + 0.1 * Math.min(Math.max(streak - 1, 0), 10);

/** What doing the habit on `day` earns, and the streak it makes. */
export function habitXp(habit: TempleHabit, day: string): { xp: XpMap; streak: number; missed: number } {
  const streak = streakWith(habit, day);
  const missed = missedBefore(habit, day);
  const xp: XpMap = {};
  const add = (sub: SubKey, value: number) => {
    if (value > 0) xp[sub] = (xp[sub] ?? 0) + Math.round(value);
  };
  add(habit.sub, habit.xp * streakBoost(streak));
  add('endurance.streaks', streakXp(streak));
  add('endurance.comebacks', comebackXp(missed));
  return { xp, streak, missed };
}

/** After a miss, how many due days it usually takes to come back (from the log); null without misses. */
export function comebackAverage(habit: TempleHabit, today: string): number | null {
  const runs: number[] = [];
  let run = 0;
  for (let d = habitStart(habit), n = 0; d < today && n < LOG_DAYS * 2; d = addDays(d, 1), n++) {
    if (!isDue(habit, d)) continue;
    if (isDone(habit, d)) {
      if (run > 0) runs.push(run);
      run = 0;
    } else {
      run += 1;
    }
  }
  return runs.length ? runs.reduce((a, b) => a + b, 0) / runs.length : null;
}

// ---- Things to avoid ----------------------------------------------------------------------------

/** Clean days in a row up to `day`, counting `day` as clean. */
export function cleanRunWith(vice: TempleVice, day: string): number {
  let run = 1;
  for (let d = addDays(day, -1), n = 0; n < LOG_DAYS; d = addDays(d, -1), n++) {
    if (logAt(vice.log, d) !== 'c') break;
    run += 1;
  }
  return run;
}

/** Clean days in a row as it stands today (today not said yet doesn't break it). */
export function currentCleanRun(vice: TempleVice, today: string): number {
  const mark = logAt(vice.log, today);
  if (mark === 'c') return cleanRunWith(vice, today);
  if (mark === 's') return 0;
  return logAt(vice.log, addDays(today, -1)) === 'c' ? cleanRunWith(vice, addDays(today, -1)) : 0;
}

/** Endurance XP for a clean day that makes a run of `run`. */
export const cleanDayXp = (run: number) => 5 + Math.min(run, 20);
