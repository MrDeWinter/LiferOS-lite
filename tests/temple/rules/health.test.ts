import assert from 'node:assert/strict';
import { addDays, dateOf, dayKey } from 'TEMPLE/days';
import {
  beatNormalXp,
  bodyFactsFrom,
  cleanHealthDay,
  healthEntries,
  healthTotals,
  sleepXp,
  stepsNormal,
  stepsXp,
  usualBedtime,
  waterXp,
  workoutXp,
  type HealthDay,
} from 'TEMPLE/health';
import { energyOf, energyLabel } from 'TEMPLE/energy';
import { activeKcalEstimate, bmiOf, bmiWords, effortMinutes, effortOf, maxHeartRate, restingKcal, workoutEffort } from 'TEMPLE/bodyStats';

// The rules the person chose (2026-10-19): steady steps plus beating their own normal, workouts by the minute and a
// weekly bonus, sleep in the healthy range plus a regular bedtime, a little for water; typed-in entries count too.

// ---- Steps ----
assert.equal(stepsXp(1500), 0, 'under the floor');
assert.equal(stepsXp(5000), 12);
assert.equal(stepsXp(10000), 32);
assert.equal(stepsXp(15000), 52);
assert.equal(beatNormalXp(7000, null), 0, 'no normal yet');
assert.equal(beatNormalXp(6999, 7000), 0, 'not reached');
assert.equal(beatNormalXp(7000, 7000), 10, 'reached it');
assert.equal(beatNormalXp(7700, 7000), 12, '10% above: two steps of 5%');
assert.equal(beatNormalXp(30000, 7000), 30, 'at most 20 more');

// ---- Workouts, sleep, water ----
assert.equal(workoutXp(9), 0, 'under 10 minutes');
assert.equal(workoutXp(10), 20);
assert.equal(workoutXp(32.7), 64);
assert.equal(sleepXp(7 * 60), 40);
assert.equal(sleepXp(9 * 60), 40);
assert.equal(sleepXp(6 * 60 + 30), 20);
assert.equal(sleepXp(9 * 60 + 30), 20);
assert.equal(sleepXp(5 * 60), 0);
assert.equal(sleepXp(11 * 60), 0);
assert.equal(waterXp(200), 0);
assert.equal(waterXp(1500), 12);
assert.equal(waterXp(4000), 20, 'at most 20');

// ---- What the phone sends is cleaned ----
const today = '2026-10-19';
const clean = cleanHealthDay({ day: today, steps: 8432, restingHr: 900, hrv: '45.67', weightKg: -3, readAt: '2026-10-19T08:00:00Z', hourly: { steps: [1, 2], activeKcal: new Array(24).fill(10) }, workouts: [{ id: 'w1', type: 'running', label: 'Run', start: '2026-10-19T06:00:00Z', end: '2026-10-19T06:32:00Z', minutes: 32 }, { id: '', minutes: 5 }] });
assert.ok(clean);
assert.equal(clean!.steps, 8432);
assert.equal(clean!.restingHr, undefined, 'an impossible heart rate is left out');
assert.equal(clean!.hrv, 45.7, 'numbers as text are read, to one decimal');
assert.equal(clean!.weightKg, undefined);
assert.deepEqual(clean!.hourly!.steps, new Array(24).fill(0), 'an hour list that isn’t 24 long is empty');
assert.equal(clean!.workouts!.length, 1, 'a workout without an id is left out');
assert.equal(cleanHealthDay({ day: 'yesterday' }), null);

// ---- A month of days ----
const days: Record<string, HealthDay> = {};
const at = (day: string, h: number, m = 0) => {
  const d = dateOf(day);
  d.setHours(h, m);
  return d.toISOString();
};
for (let i = 1; i <= 30; i++) {
  const day = addDays(today, -i);
  days[day] = {
    day,
    readAt: at(day, 22),
    steps: 7000,
    activeKcal: 400,
    restingHr: 58,
    hrv: 50,
    sleep: { start: at(addDays(day, -1), 23, 10), end: at(day, 7, 0), asleepMin: 450, inBedMin: 470 },
  };
}
assert.equal(stepsNormal(days, today), 7000, 'the 30-day average');
assert.equal(stepsNormal({ [addDays(today, -1)]: days[addDays(today, -1)]! }, today), null, 'a week of days at least');
assert.equal(usualBedtime(days, today), (23 * 60 + 10 + 12 * 60) % (24 * 60), 'bedtime as minutes after noon');

const weekStart = (day: string) => {
  // Weeks start on Monday here (the stand-in region).
  const d = dateOf(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d);
};

days[today] = {
  day: today,
  readAt: at(today, 18),
  steps: 8400,
  waterMl: 1500,
  sleep: { start: at(addDays(today, -1), 23, 30), end: at(today, 6, 45), asleepMin: 420, inBedMin: 435 },
  workouts: [
    { id: 'run-1', type: 'running', label: 'Run', start: at(today, 6, 50), end: at(today, 7, 22), minutes: 32 },
    { id: 'walk-1', type: 'walking', label: 'Walk', start: at(today, 12), end: at(today, 12, 8), minutes: 8 },
    { id: 'gym-1', type: 'strength_training', label: 'Strength training', start: at(today, 17), end: at(today, 17, 45), minutes: 45, manual: true },
  ],
};
const entries = healthEntries(days, today, weekStart);
assert.equal(entries['health:steps']!.xp['vitality.conditioning'], stepsXp(8400));
assert.equal(entries['health:steps-normal']!.xp['vitality.conditioning'], 13, '20% above the normal of 7,000');
assert.match(entries['health:steps-normal']!.label, /Beat your normal of 7,000 steps by 20%/);
assert.equal(entries['health:workout:run-1']!.xp['vitality.conditioning'], 64);
assert.equal(entries['health:workout:walk-1'], undefined, 'an 8-minute walk doesn’t count');
assert.equal(entries['health:workout:gym-1']!.xp['vitality.conditioning'], 90, 'typed in by hand counts too');
assert.match(entries['health:workout:gym-1']!.label, /added by hand/);
assert.equal(entries['health:sleep']!.xp['vitality.recovery'], 40);
assert.equal(entries['health:bedtime']!.xp['vitality.recovery'], 10, '20 minutes after the usual bedtime');
assert.equal(entries['health:water']!.xp['vitality.fuel'], 12);
assert.ok(Object.keys(entries).every((k) => k.startsWith('health:')));

// A late night isn't the usual bedtime.
days[today] = { ...days[today]!, sleep: { start: at(today, 2, 0), end: at(today, 9, 30), asleepMin: 440, inBedMin: 450 } };
assert.equal(healthEntries(days, today, weekStart)['health:bedtime'], undefined);

// ---- The week's bonus: on the day this week's workout time passes last week's ----
const monday = weekStart(today);
const w: Record<string, HealthDay> = {};
const workoutOn = (day: string, minutes: number): HealthDay => ({ day, readAt: at(day, 20), workouts: [{ id: `w-${day}`, type: 'running', label: 'Run', start: at(day, 18), end: at(day, 18, minutes), minutes }] });
w[addDays(monday, -6)] = workoutOn(addDays(monday, -6), 40);
w[addDays(monday, -3)] = workoutOn(addDays(monday, -3), 20); // last week: 60
w[monday] = workoutOn(monday, 30);
w[addDays(monday, 1)] = workoutOn(addDays(monday, 1), 25); // 55, not yet
w[addDays(monday, 2)] = workoutOn(addDays(monday, 2), 15); // 70: passed it
w[addDays(monday, 3)] = workoutOn(addDays(monday, 3), 30);
assert.equal(healthEntries(w, addDays(monday, 1), weekStart)[`health:workout-week:${monday}`], undefined);
assert.equal(healthEntries(w, addDays(monday, 2), weekStart)[`health:workout-week:${monday}`]!.xp['vitality.conditioning'], 15);
assert.equal(healthEntries(w, addDays(monday, 3), weekStart)[`health:workout-week:${monday}`], undefined, 'given once, on the day it passed');
const idle: Record<string, HealthDay> = { [monday]: workoutOn(monday, 20) };
assert.equal(healthEntries(idle, monday, weekStart)[`health:workout-week:${monday}`], undefined, 'after a week off, 30 minutes at least');

// ---- Only totals go online ----
const totals = healthTotals({ ...days[addDays(today, -1)]!, hourly: { steps: new Array(24).fill(1), activeKcal: new Array(24).fill(1) }, workouts: days[today]!.workouts });
assert.equal('hourly' in totals, false);
assert.equal('workouts' in totals, false);
assert.equal(totals.workoutCount, 2);
assert.equal(totals.workoutMin, 77);
assert.equal(totals.sleep!.asleepMin, 450);
assert.equal('start' in totals.sleep!, false, 'no night’s exact times, only its clock times');
assert.equal(totals.sleep!.wake, 7 * 60);

// ---- Energy ----
const noon = dateOf(today);
noon.setHours(12);
const e = energyOf(
  { ...days, [today]: { day: today, readAt: at(today, 12), restingHr: 58, hrv: 55, sleep: { start: at(addDays(today, -1), 23, 0), end: at(today, 7, 0), asleepMin: 470, inBedMin: 480, deepMin: 90, remMin: 100 } } },
  today,
  noon,
);
assert.ok(e.morning! >= 85, `a good night and a rested heart: ${e.morning}`);
assert.ok(e.now! < e.morning!, 'it drains through the day');
assert.ok(e.reasons.some((r) => r.effect === 'up' && /heart-rate variability is 10% above/.test(r.text)));
assert.equal(e.wokeAt, 7 * 60);
const tired = energyOf(
  { ...days, [addDays(today, -1)]: { ...days[addDays(today, -1)]!, activeKcal: 900 }, [today]: { day: today, readAt: at(today, 12), restingHr: 64, hrv: 38, sleep: { start: at(today, 1, 0), end: at(today, 6, 0), asleepMin: 290, inBedMin: 300 } } },
  today,
  noon,
);
assert.ok(tired.morning! < 50, `short sleep, a raised resting heart rate and a hard day: ${tired.morning}`);
assert.ok(tired.reasons.some((r) => /6 beats above your normal/.test(r.text)));
assert.ok(tired.reasons.some((r) => /Yesterday was a hard day/.test(r.text)));
const noSleep = energyOf({ ...days, [today]: { day: today, readAt: at(today, 12), restingHr: 58, hrv: 50 } }, today, noon);
assert.ok(noSleep.morning !== null, 'heart data alone gives an Energy');
assert.match(noSleep.missing[0]!, /Wear your watch or ring to bed/);
const nothing = energyOf({ [today]: { day: today, readAt: at(today, 12), steps: 3000 } }, today, noon);
assert.equal(nothing.morning, null, 'steps alone don’t');
assert.equal(energyLabel(80), 'Ready for a big day');
assert.equal(energyLabel(20), 'Take it easy');
// Hour by hour: an active hour drains more than a quiet one.
const hourly = new Array(24).fill(0);
hourly[9] = 450;
const curve = energyOf({ ...days, [today]: { day: today, readAt: at(today, 12), restingHr: 58, hrv: 50, sleep: days[addDays(today, -1)]!.sleep && { ...days[addDays(today, -1)]!.sleep!, start: at(addDays(today, -1), 23), end: at(today, 7) }, hourly: { steps: new Array(24).fill(0), activeKcal: hourly } } }, today, noon).curve;
const drop = (h: number) => curve.find((p) => p.minute === h * 60)!.value - curve.find((p) => p.minute === (h + 1) * 60)!.value;
assert.ok(drop(9) > drop(10) + 5, 'the active hour drains more');

// ---- The body: BMI, resting calories, the effort bonus (the 2024 Compendium's corrected MET) ----
const then = new Date('2026-10-19T12:00:00');
const man = (kg: number) => ({ heightCm: 180, weightKg: kg, sex: 'male' as const, birthYear: 1996 });
assert.equal(bmiOf(man(75)), 23.1);
assert.equal(bmiWords(23.1), 'in the healthy range');
assert.equal(bmiWords(31), 'in the obesity range (class I)');
assert.equal(restingKcal(man(75), then), 1730, 'Mifflin-St Jeor: 10 × 75 + 6.25 × 180 − 5 × 30 + 5');
assert.equal(effortOf(man(75), then), 1.05, 'a man of 75 kg: about the Compendium’s own resting rate');
assert.equal(effortOf(man(120), then), 1.25, 'the same man at 120 kg works harder for the same steps');
assert.equal(effortOf({ heightCm: 165, weightKg: 90, sex: 'female', birthYear: 1991 }, then), 1.37, 'a woman of 35 at 90 kg');
assert.equal(effortOf({ heightCm: 185, weightKg: 65, sex: 'male', birthYear: 2001 }, then), 1, 'nobody gets less than 1');
assert.equal(effortOf({ heightCm: 150, weightKg: 300, sex: 'female', birthYear: 1950 }, then), 1.5, 'at most 1.5');
assert.equal(effortOf({ heightCm: 180, weightKg: 75 }, then), 1, 'without a birth year, no bonus');
const other = effortOf({ heightCm: 170, weightKg: 80, sex: 'other', birthYear: 1990 }, then);
assert.ok(other > effortOf({ heightCm: 170, weightKg: 80, sex: 'male', birthYear: 1990 }, then) && other < effortOf({ heightCm: 170, weightKg: 80, sex: 'female', birthYear: 1990 }, then), 'rather not say: between the two');
assert.equal(maxHeartRate(man(75), then), 187, 'Tanaka: 208 − 0.7 × 30');
assert.deepEqual(effortMinutes({ '140': 10, '120': 15, '100': 5 }, 60, 187), { moderate: 15, vigorous: 10 }, 'ACSM: 40% and 60% of the heart-rate reserve');
assert.equal(Math.round(workoutEffort(1.25, 30, 10) * 100) / 100, 1.67);
assert.equal(workoutEffort(1.5, 30, 30), 2, 'all told at most ×2');
assert.equal(activeKcalEstimate(man(75), 10000, [{ type: 'yoga', minutes: 60 }]), 398, 'walking 0.5 kcal/kg/km at 41.5% of height a step, yoga (2.5 − 1) METs');
assert.equal(activeKcalEstimate(man(75), 10000, [{ type: 'running', minutes: 30 }]), 280, 'a run is in the steps already');

// The effort bonus on the record.
const effortDays: Record<string, HealthDay> = { [today]: { day: today, readAt: at(today, 18), steps: 10000, restingHr: 60, workouts: [{ id: 'w-hr', type: 'running', label: 'Run', start: at(today, 7), end: at(today, 7, 30), minutes: 30, hr: { '140': 10, '120': 15, '100': 5 } }] } };
const withEffort = healthEntries(effortDays, today, weekStart, { effort: 1.25, maxHr: 187 });
assert.equal(withEffort['health:steps']!.xp['vitality.conditioning'], 40, '32 XP of steps × 1.25');
assert.match(withEffort['health:steps']!.label, /effort ×1\.25/);
assert.equal(withEffort['health:workout:w-hr']!.xp['vitality.conditioning'], 100, '60 XP × 1.25 × (1 + 10 vigorous of 30 minutes)');
assert.match(withEffort['health:workout:w-hr']!.label, /10 min vigorous/);
assert.equal(healthEntries(effortDays, today, weekStart)['health:workout:w-hr']!.xp['vitality.conditioning'], 60, 'without the body, as before');
// A newer weight from Health Connect wins over a typed one.
const facts = bodyFactsFrom({ heightCm: 180, weightKg: 90, weightAt: `${addDays(today, -3)}T10:00:00Z`, sex: 'male', birthYear: 1996 }, { [today]: { day: today, readAt: at(today, 8), weightKg: 88 } });
assert.equal(facts.weightKg, 88);
assert.equal(facts.weightFrom, 'health');
assert.equal(bodyFactsFrom({ weightKg: 90, weightAt: `${today}T10:00:00Z` }, { [addDays(today, -2)]: { day: addDays(today, -2), readAt: at(today, 8), weightKg: 88 } }).weightKg, 90, 'a weight typed since stays');

console.log('steps, workouts, sleep, water, the week’s bonus, totals, Energy, the body and the effort bonus');
