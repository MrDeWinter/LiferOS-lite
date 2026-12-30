import React, { useEffect, useMemo, useState } from 'react';
import { Dumbbell, Search, X } from 'lucide-react';
import { findExercises } from '../../lib/training/library';
import { openRepdb } from '../../lib/training/repdb';
import { cleanTarget, targetBestWords, targetWords, type GoalTarget } from '../../lib/training/progress';
import { useExercises, useTraining } from '../../lib/training/actions';
import { useWorkouts } from '../../lib/training/workoutStore';
import { WeightBox } from './PlateCalculator';

/**
 * A goal reached by itself: an exercise and what to reach in it (a weight for some
 * reps, reps alone, a distance in a time, or a hold), reached by the first workout that meets it (training/sync.ts).
 */

const whole = (text: string, max: number): number | undefined => {
  const n = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
};

const Box: React.FC<{ value: number | undefined; label: string; unit: string; max: number; decimals?: boolean; onChange: (n: number | undefined) => void }> = ({ value, label, unit, max, decimals, onChange }) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  return (
    <span className="training-weightbox">
      <input
        className="crm-input"
        inputMode={decimals ? 'decimal' : 'numeric'}
        aria-label={`${label} (${unit})`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = whole(e.target.value, max);
          onChange(n === undefined ? undefined : decimals ? n : Math.round(n));
        }}
      />
      <span className="training-weightbox__unit" aria-hidden="true">
        {unit}
      </span>
    </span>
  );
};

/** The goal dialog's "Reached by itself" fields. */
export const GoalTargetFields: React.FC<{ target: GoalTarget | undefined; onChange: (t: GoalTarget | undefined) => void }> = ({ target, onChange }) => {
  const { unit } = useTraining();
  const { exercises, byRef } = useExercises();
  const [find, setFind] = useState('');
  useEffect(() => {
    void openRepdb();
  }, []);
  const found = useMemo(() => (find.trim() ? findExercises(exercises, { words: find }).slice(0, 6) : []), [find, exercises]);
  const measure = target ? (byRef.get(target.exercise)?.measure ?? (target.metres !== undefined ? 'distance' : target.seconds !== undefined && target.kg === undefined && target.reps === undefined ? 'time' : 'reps')) : 'reps';
  const set = (patch: Partial<GoalTarget>) => target && onChange({ ...target, ...patch });

  if (!target)
    return (
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">
          <Dumbbell size={12} aria-hidden="true" /> Reached by itself (optional)
        </span>
        <div className="training-search training-edit-find">
          <Search size={14} className="training-search__icon" aria-hidden="true" />
          <input className="crm-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="An exercise: Squat, Run, Plank…" aria-label="An exercise this goal is reached in" />
        </div>
        {found.length > 0 && (
          <ul className="training-edit-found">
            {found.map((x) => (
              <li key={x.ref}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(x.measure === 'distance' ? { exercise: x.ref, name: x.name, metres: 5000 } : x.measure === 'time' ? { exercise: x.ref, name: x.name, seconds: 60 } : x.bodyweight ? { exercise: x.ref, name: x.name, reps: 10 } : { exercise: x.ref, name: x.name, kg: 60, reps: 5 });
                    setFind('');
                  }}
                >
                  {x.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <span className="crm-form__hint">The first workout that does it reaches the goal, with its XP.</span>
      </div>
    );
  return (
    <GoalTargetSet target={target} measure={measure} unit={unit} onSet={set} onClear={() => onChange(undefined)} />
  );
};

const GoalTargetSet: React.FC<{ target: GoalTarget; measure: string; unit: 'kg' | 'lb'; onSet: (p: Partial<GoalTarget>) => void; onClear: () => void }> = ({ target, measure, unit, onSet, onClear }) => {
  const workouts = useWorkouts((s) => s.workouts);
  const whole = cleanTarget(target);
  const best = whole ? targetBestWords(whole, workouts, unit) : null;
  return (
    <div className="crm-form__field" data-wide="">
      <span className="crm-form__label">
        <Dumbbell size={12} aria-hidden="true" /> Reached by itself when you do
      </span>
      <div className="training-goal-target">
        <span className="training-goal-target__name">{target.name}</span>
        {measure === 'distance' ? (
          <>
            <Box value={target.metres !== undefined ? target.metres / 1000 : undefined} label="Distance" unit="km" max={500} decimals onChange={(km) => onSet({ metres: km === undefined ? undefined : Math.round(km * 1000) })} />
            <span className="training-edit-set__unit">in at most</span>
            <Box value={target.seconds !== undefined ? Math.round(target.seconds / 60) : undefined} label="Time, at most" unit="min" max={1440} onChange={(m) => onSet({ seconds: m === undefined ? undefined : m * 60 })} />
          </>
        ) : measure === 'time' ? (
          <Box value={target.seconds} label="Held for" unit="s" max={24 * 3600} onChange={(s) => onSet({ seconds: s })} />
        ) : (
          <>
            <WeightBox kg={target.kg} unit={unit} label="Weight" onChange={(kg) => onSet({ kg })} />
            <span className="training-edit-set__by" aria-hidden="true">
              ×
            </span>
            <Box value={target.reps} label="Reps" unit="reps" max={1000} onChange={(r) => onSet({ reps: r })} />
          </>
        )}
        <button type="button" className="icon-btn" onClick={onClear} aria-label="No exercise target" title="No exercise target">
          <X size={13} />
        </button>
      </div>
      <span className="crm-form__hint">
        {whole ? targetWords(whole, unit) : 'Say what to reach.'}
        {best ? ` · ${best}` : ''}
      </span>
    </div>
  );
};
