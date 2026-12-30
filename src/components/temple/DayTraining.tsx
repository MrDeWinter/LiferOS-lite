import React, { useMemo } from 'react';
import { Dumbbell, Trophy } from 'lucide-react';
import { trainingDay } from '../../lib/training/progress';
import { useWorkouts } from '../../lib/training/workoutStore';
import { useTraining } from '../../lib/training/actions';

/**
 * The day's workouts recorded in LiferOS, for the evening review: what was done, how
 * long, the sets and any new best. Nothing on a day without one.
 */
export const DayTraining: React.FC<{ day: string | null; label: string }> = ({ day, label }) => {
  const workouts = useWorkouts((s) => s.workouts);
  const { unit } = useTraining();
  const lines = useMemo(() => (day ? trainingDay(workouts, day, unit) : []), [workouts, day, unit]);
  if (!lines.length) return null;
  return (
    <div className="crm-form__field" data-wide="">
      <span className="crm-form__label">
        <Dumbbell size={12} aria-hidden="true" /> {label}
      </span>
      <ul className="temple-calendar">
        {lines.map((l) => (
          <li key={l.id} className="temple-calendar__event temple-daytraining">
            <span className="temple-calendar__when tabular">{l.minutes} min</span>
            <span className="temple-calendar__title">
              {l.title} · {l.sets} {l.sets === 1 ? 'set' : 'sets'}
              <span className="temple-daytraining__what">{l.exercises}</span>
              {l.bests.map((b) => (
                <span key={b} className="temple-daytraining__best">
                  <Trophy size={11} aria-hidden="true" /> New best: {b}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};
