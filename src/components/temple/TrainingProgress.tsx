import React, { useMemo, useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { dateLocale, startOfWeek } from '../../lib/region';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import type { DayPoint } from '../../lib/temple/derive';
import { weightSeries } from '../../lib/temple/body';
import { bodyItemId, useHealth } from '../../lib/temple/healthStore';
import type { TempleBody } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';
import { useExercises, useTraining } from '../../lib/training/actions';
import { shownWeight } from '../../lib/training/plan';
import { GUIDE_WORDS, MAP_GROUPS, WEEK_GUIDE, bestWords, bestsOver, guideOf, liftedExercises, muscleWeek, weightText } from '../../lib/training/progress';
import { useWorkouts } from '../../lib/training/workoutStore';
import { useRepdb } from '../../lib/training/repdb';
import { SelectInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { TemplePanel, XpChart, XpTable } from './TempleCharts';
import { MuscleMap } from './MuscleMap';
import { shortDate } from './format';

/**
 * Training's progress on the computer: the week's muscles on a body (the person's own
 * photo as the face), best lifts over time (the estimated one-rep max, session by session) and bodyweight, each with a
 * table view beside the chart. LiferCompanion's Train view shows the same (src/lib/companion/training.ts).
 */

type Look = 'chart' | 'table';
const LOOK_OPTIONS = [
  { value: 'chart' as const, label: <BarChart3 size={13} />, title: 'Chart' },
  { value: 'table' as const, label: <Table2 size={13} />, title: 'Table' },
];
const longDay = (day: string) => dateOf(day).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** A scale that starts a little under the lowest value, at a round number. */
const floorFor = (values: number[]) => {
  if (!values.length) return 0;
  const low = Math.min(...values) * 0.9;
  const step = low > 100 ? 10 : 5;
  return Math.max(0, Math.floor(low / step) * step);
};

/** Always the whole view: the body shows even before any workout (every muscle untrained). */
export const TrainingProgress: React.FC = () => {
  return (
    <div className="training-progress">
      <MuscleWeekPanel />
      <BestsPanel />
      <WeightPanel />
    </div>
  );
};

const MuscleWeekPanel: React.FC = () => {
  const workouts = useWorkouts((s) => s.workouts);
  const { byRef } = useExercises();
  const { me } = usePeople();
  const sex = useTemple((s) => s.items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(s.personId ?? ''))?.sex);
  const libraryReady = useRepdb((s) => s.status === 'ready');
  const [which, setWhich] = useState<'this' | 'last'>('this');
  const [look, setLook] = useState<Look>('chart');
  const start = dayKey(startOfWeek(new Date()));
  const from = which === 'this' ? start : addDays(start, -7);
  const week = useMemo(() => muscleWeek(workouts, from, addDays(from, 6), byRef), [workouts, from, byRef]);
  const rows = MAP_GROUPS.map((g) => ({ ...g, sets: week.sets[g.id] ?? 0 }));
  const trained = rows.filter((r) => r.sets > 0);
  return (
    <TemplePanel
      title="Your muscles this week"
      subtitle={`Work sets for each muscle: 1 for a muscle an exercise mainly works, ½ for one it works besides. A common guide for a muscle you train is ${WEEK_GUIDE.low} to ${WEEK_GUIDE.high} sets a week.`}
      className="training-muscles"
      controls={
        <div className="training-progress__controls">
          <SegmentedControl ariaLabel="Which week" size="small" value={which} onChange={setWhich} options={[{ value: 'this', label: 'This week' }, { value: 'last', label: 'Last week' }]} />
          <SegmentedControl ariaLabel="Show as" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />
        </div>
      }
      footer={week.unknown > 0 ? <p className="training-note">{week.unknown} {week.unknown === 1 ? 'set isn’t' : 'sets aren’t'} counted: {libraryReady ? `${week.unknown === 1 ? 'its exercise isn’t' : 'their exercises aren’t'} in the library, so the muscles aren’t known.` : 'the library is still opening.'}</p> : undefined}
    >
      {look === 'chart' ? (
        <div className="training-muscles__body">
          <MuscleMap sets={week.sets} figure={sex === 'female' ? 'female' : 'male'} picture={me.picture} />
          {trained.length === 0 ? (
            <p className="temple-empty">No strength sets {which === 'this' ? 'this week yet' : 'last week'}.</p>
          ) : (
            <ul className="training-muscles__list">
              {trained
                .sort((a, b) => b.sets - a.sets)
                .map((r) => (
                  <li key={r.id} data-mark={guideOf(r.sets)}>
                    <span>{r.label}</span>
                    <span className="tabular">{r.sets.toLocaleString('en-GB', { maximumFractionDigits: 1 })}</span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="temple-table-wrap">
          <table className="temple-table">
            <thead>
              <tr>
                <th scope="col">Muscle</th>
                <th scope="col" data-numeric="">
                  Sets
                </th>
                <th scope="col">Against the guide</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    {r.label}
                    {r.view === 'none' ? <span className="training-muscles__undrawn"> (not drawn)</span> : null}
                  </th>
                  <td data-numeric="">{r.sets.toLocaleString('en-GB', { maximumFractionDigits: 1 })}</td>
                  <td>{GUIDE_WORDS[guideOf(r.sets)]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </TemplePanel>
  );
};

const BestsPanel: React.FC = () => {
  const workouts = useWorkouts((s) => s.workouts);
  const { unit } = useTraining();
  const lifted = useMemo(() => liftedExercises(workouts), [workouts]);
  const [chosen, setChosen] = useState('');
  const [look, setLook] = useState<Look>('chart');
  const pick = lifted.find((l) => l.ref === chosen) ?? lifted[0];
  const points = useMemo(() => (pick ? bestsOver(pick.ref, workouts) : []), [pick, workouts]);
  if (!pick)
    return (
      <TemplePanel title="Best lifts over time">
        <p className="temple-empty">Lifts with a weight show here, session by session.</p>
      </TemplePanel>
    );
  const chartPoints: DayPoint[] = points.map((p) => ({ key: p.workoutId, date: dateOf(p.day), xp: shownWeight(p.max, unit) }));
  const byKey = new Map(points.map((p) => [p.workoutId, p]));
  const text = (p: DayPoint) => bestWords(byKey.get(p.key)!, unit);
  return (
    <TemplePanel
      title="Best lifts over time"
      subtitle={`Your estimated one-rep max each session (from your best set; reps past 12 aren’t counted). Best: ${bestWords(pick.best, unit)}, ${longDay(pick.best.day)}.`}
      controls={
        <div className="training-progress__controls">
          <label className="training-progress__pick">
            <span className="sr-only">Exercise</span>
            <SelectInput value={pick.ref} onChange={setChosen} choices={lifted.map((l) => ({ value: l.ref, label: `${l.name} (${l.sessions})` }))} />
          </label>
          <SegmentedControl ariaLabel="Show as" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />
        </div>
      }
    >
      {look === 'chart' ? (
        <XpChart points={chartPoints} label={(p) => shortDate(p.date)} title={(p) => longDay(byKey.get(p.key)!.day)} ariaLabel={`${pick.name}: estimated one-rep max by session`} tone="var(--attr-vitality)" valueText={text} floor={floorFor(chartPoints.map((p) => p.xp))} />
      ) : (
        <XpTable points={chartPoints} label={(p) => longDay(byKey.get(p.key)!.day)} valueLabel="Estimated max (best set)" valueText={text} />
      )}
    </TemplePanel>
  );
};

const WeightPanel: React.FC = () => {
  const days = useHealth((s) => s.days);
  const { unit } = useTraining();
  const given = useTemple((s) => s.items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(s.personId ?? '')));
  const [look, setLook] = useState<Look>('chart');
  const series = useMemo(() => weightSeries(days, given, dayKey(), 120), [days, given]);
  if (!series.length)
    return (
      <TemplePanel title="Bodyweight">
        <p className="temple-empty">Your weight shows here from Health Connect (a scale that writes to it), or from what you give on the Body tab.</p>
      </TemplePanel>
    );
  const points: DayPoint[] = series.map((p) => ({ key: p.day, date: dateOf(p.day), xp: shownWeight(p.kg, unit) }));
  const typed = new Set(series.filter((p) => p.typed).map((p) => p.day));
  const text = (p: DayPoint) => `${weightText(series.find((x) => x.day === p.key)!.kg, unit)}${typed.has(p.key) ? ' (you gave it)' : ''}`;
  return (
    <TemplePanel
      title="Bodyweight"
      subtitle="The last 120 days, from Health Connect and the Body tab."
      controls={<SegmentedControl ariaLabel="Show as" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />}
    >
      {look === 'chart' ? (
        <XpChart points={points} label={(p) => shortDate(p.date)} title={(p) => longDay(p.key)} ariaLabel="Bodyweight over the last 120 days" height={180} tone="var(--attr-vitality)" valueText={text} floor={floorFor(points.map((p) => p.xp))} />
      ) : (
        <XpTable points={points} label={(p) => longDay(p.key)} valueLabel={`Weight (${unit})`} valueText={text} />
      )}
    </TemplePanel>
  );
};
