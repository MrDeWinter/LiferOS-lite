import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../crm/forms';
import { dayKey } from '../../lib/temple/days';
import { syncHealthXp } from '../../lib/temple/healthStore';
import { useTemple } from '../../lib/temple/store';
import { findExercises, type Exercise, type Measure } from '../../lib/training/library';
import type { SetKind } from '../../lib/training/plan';
import { withExerciseFacts } from '../../lib/training/progress';
import { syncTrainingXp } from '../../lib/training/sync';
import { cleanWorkout, type DoneSet, type Workout, type WorkoutExercise } from '../../lib/training/workout';
import { saveWorkout } from '../../lib/training/workoutStore';
import { useExercises, useTraining } from '../../lib/training/actions';
import { WeightBox } from './PlateCalculator';

/**
 * A past workout changed, or one added by hand: its day, start and length, title and
 * notes, its exercises and every set. Saving works its XP out again (training/sync.ts, the last 14 days; an older day
 * keeps what it gave) and its bests and the week's muscles with it. A copy in Health Connect isn't changed.
 */

const KINDS: { value: SetKind; label: string }[] = [
  { value: 'work', label: 'Work' },
  { value: 'warmup', label: 'Warm-up' },
  { value: 'drop', label: 'Drop' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const newId = () => `workout-pc-${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
const whole = (text: string, max: number): number | undefined => {
  const n = Math.round(Number(text.replace(',', '.')));
  return text.trim() && Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};

/** A small whole-number box that keeps what's typed until it's a number (never snaps an emptied box back). */
const Whole: React.FC<{ value: number | undefined; max: number; label: string; onChange: (n: number | undefined) => void }> = ({ value, max, label, onChange }) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  return (
    <input
      className="crm-input training-edit-set__num"
      inputMode="numeric"
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(whole(e.target.value, max));
      }}
    />
  );
};

const measureOf = (e: WorkoutExercise, known?: Exercise): Measure => known?.measure ?? (e.sets.some((s) => s.metres) ? 'distance' : e.sets.some((s) => s.seconds && !s.reps) ? 'time' : 'reps');

export const WorkoutDialog: React.FC<{ workout: Workout | 'new' | null; onClose: () => void }> = ({ workout, onClose }) => {
  const open = workout !== null;
  const personId = useTemple((s) => s.personId) ?? '';
  const { unit } = useTraining();
  const { exercises: library, byRef } = useExercises();
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(dayKey());
  const [start, setStart] = useState('18:00');
  const [minutes, setMinutes] = useState<number | undefined>(60);
  const [notes, setNotes] = useState('');
  const [list, setList] = useState<WorkoutExercise[]>([]);
  const [find, setFind] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProblem('');
    setFind('');
    if (workout === 'new') {
      setTitle('Workout');
      setDay(dayKey());
      setStart('18:00');
      setMinutes(60);
      setNotes('');
      setList([]);
      return;
    }
    setTitle(workout.title);
    setDay(workout.day);
    setStart(timeOf(workout.startedAt));
    setMinutes(Math.max(1, Math.round((Date.parse(workout.endedAt) - Date.parse(workout.startedAt)) / 60_000)));
    setNotes(workout.notes ?? '');
    setList(workout.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) })));
    // Opened again for another workout: its own copy.
  }, [open, workout]);

  const found = useMemo(() => (find.trim() ? findExercises(library, { words: find }).slice(0, 8) : []), [find, library]);

  const change = (i: number, update: (e: WorkoutExercise) => WorkoutExercise) => setList((now) => now.map((e, j) => (j === i ? update(e) : e)));
  const changeSet = (i: number, k: number, patch: Partial<DoneSet>) => change(i, (e) => ({ ...e, sets: e.sets.map((s, j) => (j === k ? { ...s, ...patch } : s)) }));
  const add = (x: Exercise) => {
    const set: DoneSet = x.measure === 'time' ? { kind: 'work', seconds: x.category === 'cardio' ? 600 : 30 } : x.measure === 'distance' ? { kind: 'work', metres: 1000 } : { kind: 'work', reps: 8 };
    setList((now) => [...now, { exercise: x.ref, name: x.name, category: x.category, ...(x.primary.length ? { primary: x.primary } : {}), ...(x.secondary.length ? { secondary: x.secondary } : {}), ...(x.met ? { met: x.met } : {}), sets: [set] }]);
    setFind('');
  };

  const submit = async () => {
    const [h, m] = start.split(':').map(Number);
    const began = new Date(`${day}T00:00:00`);
    began.setHours(h || 0, m || 0, 0, 0);
    if (Number.isNaN(began.getTime())) return setProblem('Which day and time was it?');
    if (began.getTime() > Date.now()) return setProblem('That’s still to come: a workout is added once it’s done.');
    const length = minutes ?? 0;
    if (length < 1) return setProblem('How long did it take?');
    const sets = list.map((e) => ({ ...e, sets: e.sets.filter((s) => s.reps !== undefined || s.seconds !== undefined || s.metres !== undefined) })).filter((e) => e.sets.length);
    if (!sets.length) return setProblem('Add at least one exercise with a set.');
    const base = workout === 'new' ? { id: newId(), byHand: true } : workout!;
    const next = cleanWorkout({ ...base, day, title: title.trim() || 'Workout', startedAt: began.toISOString(), endedAt: new Date(began.getTime() + length * 60_000).toISOString(), notes: notes.trim(), exercises: sets });
    if (!next) return setProblem('That couldn’t be saved: check the day and time.');
    setSaving(true);
    try {
      await saveWorkout(withExerciseFacts(next, byRef));
      syncTrainingXp(personId);
      syncHealthXp(personId);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={workout === 'new' ? 'Add a past workout' : 'Change workout'}
      description={workout === 'new' ? 'One you did without recording it. It counts like one recorded on your phone.' : 'Its XP, bests and the week’s muscles are worked out again. A copy in Health Connect isn’t changed.'}
      onSubmit={() => void submit()}
      width={760}
      footer={<DialogButtons onCancel={onClose} submitLabel={saving ? 'Saving…' : 'Save'} disabled={saving} />}
    >
      <FormField label="Title">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
      </FormField>
      <div className="training-edit__when">
        <FormField label="Day">
          <input className="crm-input" type="date" value={day} max={dayKey()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </FormField>
        <FormField label="Started">
          <input className="crm-input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </FormField>
        <FormField label="Minutes">
          <Whole value={minutes} max={600} label="How many minutes it took" onChange={setMinutes} />
        </FormField>
      </div>

      <div className="crm-form__field training-edit-list" data-wide="">
        <span className="crm-form__label">Exercises</span>
        {list.map((e, i) => {
          const measure = measureOf(e, byRef.get(e.exercise));
          // Cardio and distances in minutes, holds in seconds.
          const per = measure === 'distance' || e.category === 'cardio' ? 60 : 1;
          return (
            <div key={`${e.exercise}-${i}`} className="training-edit-exercise">
              <div className="training-edit-exercise__head">
                <span className="training-edit-exercise__name">{e.name}</span>
                <button type="button" className="icon-btn" onClick={() => setList((now) => now.filter((_, j) => j !== i))} aria-label={`Take ${e.name} out`} title="Take it out">
                  <Trash2 size={13} />
                </button>
              </div>
              <ol className="training-edit-sets">
                {e.sets.map((s, k) => (
                  <li key={k} className="training-edit-set">
                    <span className="training-edit-set__n tabular">{k + 1}</span>
                    <span className="training-edit-set__kind">
                      <SelectInput value={s.kind} onChange={(v) => changeSet(i, k, { kind: v as SetKind })} choices={KINDS} />
                    </span>
                    {measure === 'reps' ? (
                      <>
                        <WeightBox kg={s.weightKg} unit={unit} label={`Set ${k + 1} weight`} onChange={(kg) => changeSet(i, k, { weightKg: kg })} className="training-edit-set__weight" />
                        <span className="training-edit-set__by" aria-hidden="true">
                          ×
                        </span>
                        <Whole value={s.reps} max={1000} label={`Set ${k + 1} reps`} onChange={(n) => changeSet(i, k, { reps: n })} />
                        <span className="training-edit-set__unit">reps</span>
                      </>
                    ) : (
                      <>
                        <Whole value={s.seconds !== undefined ? Math.round(s.seconds / per) : undefined} max={(6 * 60 * 60) / per} label={`Set ${k + 1} time`} onChange={(n) => changeSet(i, k, { seconds: n === undefined ? undefined : n * per })} />
                        <span className="training-edit-set__unit">{per === 60 ? 'min' : 's'}</span>
                        {(measure === 'distance' || s.metres !== undefined) && (
                          <>
                            <Whole value={s.metres} max={500_000} label={`Set ${k + 1} metres`} onChange={(n) => changeSet(i, k, { metres: n })} />
                            <span className="training-edit-set__unit">m</span>
                          </>
                        )}
                      </>
                    )}
                    <button type="button" className="icon-btn" onClick={() => change(i, (x) => ({ ...x, sets: x.sets.filter((_, j) => j !== k) }))} aria-label={`Take set ${k + 1} out`} title="Take this set out">
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ol>
              <button type="button" className="training-link" onClick={() => change(i, (x) => ({ ...x, sets: [...x.sets, { ...(x.sets[x.sets.length - 1] ?? { kind: 'work', reps: 8 }), at: undefined }] }))}>
                <Plus size={12} /> Add a set
              </button>
            </div>
          );
        })}
        <div className="training-search training-edit-find">
          <Search size={14} className="training-search__icon" aria-hidden="true" />
          <input className="crm-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder={library.length ? 'Add an exercise: search the library…' : 'The library is opening…'} aria-label="Find an exercise to add" />
        </div>
        {found.length > 0 && (
          <ul className="training-edit-found">
            {found.map((x) => (
              <li key={x.ref}>
                <button type="button" onClick={() => add(x)}>
                  <Plus size={12} /> {x.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <FormField label="Notes" wide>
        <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} />
      </FormField>
      {problem && (
        <p className="training-note training-note--problem" role="alert" data-wide="">
          {problem}
        </p>
      )}
    </CrmDialog>
  );
};
