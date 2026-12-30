import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Link2, Plus, Search, Trash2, X } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import {
  BODY_PARTS,
  BODY_PART_LABELS,
  CATEGORY_LABELS,
  EQUIPMENT,
  EQUIPMENT_GROUP_LABELS,
  MUSCLES,
  equipmentLabel,
  findExercises,
  type BodyPart,
  type EquipmentGroup,
  type Exercise,
  type ExerciseCategory,
  type Measure,
} from '../../lib/training/library';
import { DEFAULT_REST_SECONDS, keptWeight, shownWeight, type PlannedSet, type Progression, type RoutineExercise, type TempleOwnExercise, type TempleRoutine } from '../../lib/training/plan';
import { lastPosition, newOwnExerciseId, newRoutineId, removeOwnExercise, removeRoutine, saveOwnExercise, saveRoutine, saveTraining, useExercises, useOwnExercises, useRoutines, useTraining } from '../../lib/training/actions';
import { restWords, weekOrder } from './trainingWords';

/** A new exercise's sets in a routine: 3 × 8–12 reps, or 3 × 30 s for a hold or cardio. */
export function defaultSetsFor(exercise: Exercise): PlannedSet[] {
  // Cardio: one stretch with a time goal (a distance goal can be added), done in another app if the person likes.
  if (exercise.category === 'cardio') return [{ kind: 'work', seconds: 30 * 60 }];
  if (exercise.measure === 'time') return Array.from({ length: 3 }, () => ({ kind: 'work' as const, seconds: 30 }));
  if (exercise.measure === 'distance') return [{ kind: 'work', metres: 1000 }];
  return Array.from({ length: 3 }, () => ({ kind: 'work' as const, reps: 8, repsTop: 12 }));
}

const PROGRESSIONS: { value: Progression; label: string }[] = [
  { value: 'double', label: 'Reps, then weight' },
  { value: 'linear', label: 'More weight each time' },
  { value: 'none', label: 'Keep it as it is' },
];
const REST = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];

/** Reads a number typed in the person's way ("62,5" too), or nothing. */
const typed = (text: string): number | undefined => {
  const n = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * A whole number typed in a box: what's typed stays as typed (a box can be emptied to type another), each valid number
 * in range counts at once, and leaving the box settles it (an empty optional one clears; anything else back in range).
 */
const NumberBox: React.FC<{ value: number | undefined; min: number; max: number; onChange: (n: number | undefined) => void; optional?: boolean; placeholder?: string; label: string }> = ({ value, min, max, onChange, optional, placeholder, label }) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  const settle = () => {
    const n = typed(text);
    if (n === undefined) {
      if (optional) onChange(undefined);
      else setText(value === undefined ? '' : String(value));
      return;
    }
    const kept = Math.min(max, Math.max(min, Math.round(n)));
    setText(String(kept));
    if (kept !== value) onChange(kept);
  };
  return (
    <input
      className="crm-input"
      inputMode="numeric"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        const n = typed(e.target.value);
        if (n !== undefined && Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={settle}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          settle();
        }
      }}
    />
  );
};

// ---- A routine ----------------------------------------------------------------------------------------------------

export const RoutineDialog: React.FC<{ routine: TempleRoutine | null; open: boolean; onClose: () => void }> = ({ routine, open, onClose }) => {
  const routines = useRoutines();
  const training = useTraining();
  const { byRef } = useExercises();
  const [title, setTitle] = useState('');
  const [days, setDays] = useState<number[]>([]);
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<RoutineExercise[]>([]);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(routine?.title ?? '');
    setDays(routine?.days ?? []);
    setNotes(routine?.notes ?? '');
    setRows(routine?.exercises ?? []);
    setPicking(!routine);
  }, [open, routine]);

  const unit = training.unit;
  const weekly = training.schedule === 'weekly';
  const change = (id: string, patch: Partial<RoutineExercise>) => setRows((now) => now.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (index: number, by: -1 | 1) =>
    setRows((now) => {
      const next = [...now];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });
  const add = (exercise: Exercise) =>
    setRows((now) => [
      ...now,
      { id: `${Date.now().toString(36)}-${now.length}`, exercise: exercise.ref, sets: defaultSetsFor(exercise), restSeconds: training.restSeconds || DEFAULT_REST_SECONDS, progression: exercise.measure === 'reps' ? 'double' : 'none', ...(exercise.measure === 'reps' ? { stepKg: 2.5 } : {}) },
    ]);
  /** Joins an exercise with the next one as a superset, or takes it out of one. */
  const toggleSuperset = (index: number) =>
    setRows((now) => {
      const next = [...now];
      const here = next[index];
      const after = next[index + 1];
      if (!after) return now;
      if (here.group && here.group === after.group) {
        next[index + 1] = { ...after, group: undefined };
        if (!next[index - 1] || next[index - 1].group !== here.group) next[index] = { ...here, group: undefined };
      } else {
        const group = here.group ?? `ss-${Date.now().toString(36)}`;
        next[index] = { ...here, group };
        next[index + 1] = { ...after, group };
      }
      return next;
    });

  const submit = () => {
    if (!title.trim()) return;
    saveRoutine({
      kind: 'routine',
      id: routine?.id ?? newRoutineId(),
      title: title.trim().slice(0, 80),
      days: [...days].sort(),
      position: routine?.position ?? lastPosition(routines) + 1,
      exercises: rows,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(routine?.starter ? { starter: routine.starter } : {}),
      createdAt: routine?.createdAt ?? new Date().toISOString(),
    });
    onClose();
  };
  const remove = async () => {
    if (!routine) return;
    if (await confirmAction({ title: `Delete ${routine.title}?`, description: 'The routine goes. Workouts you did with it stay in your history.', confirmLabel: 'Delete' })) {
      removeRoutine(routine.id);
      onClose();
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={routine ? `Edit ${routine.title}` : 'New routine'}
      description="A session’s exercises, in the order you do them, with their sets and rest. LiferCompanion fills in your last weights when you start it."
      onSubmit={submit}
      width={820}
      footer={
        <>
          {routine && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel={routine ? 'Save' : 'Add Routine'} disabled={!title.trim()} />
        </>
      }
    >
      <FormField label="Name" required>
        <TextInput autoFocus={Boolean(routine)} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Push day" maxLength={80} />
      </FormField>
      {weekly ? (
        <div className="crm-form__field">
          <span className="crm-form__label">Days</span>
          <div className="temple-days" role="group" aria-label="Days it’s planned on">
            {weekOrder().map(([d, name]) => (
              <button key={d} type="button" className="temple-days__day" aria-pressed={days.includes(d)} onClick={() => setDays((now) => (now.includes(d) ? now.filter((x) => x !== d) : [...now, d]))}>
                {name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="crm-form__field">
          <span className="crm-form__label">When</span>
          <span className="crm-form__hint">In turn with your other routines, in the order of your list (Settings: In turn).</span>
        </div>
      )}

      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Exercises</span>
        {rows.length === 0 && <span className="crm-form__hint">None yet: find one below.</span>}
        <ol className="training-edit-list">
          {rows.map((row, i) => (
            <RoutineRow
              key={row.id}
              row={row}
              exercise={byRef.get(row.exercise)}
              unit={unit}
              first={i === 0}
              last={i === rows.length - 1}
              joined={Boolean(row.group && rows[i + 1]?.group === row.group)}
              onChange={(patch) => change(row.id, patch)}
              onMove={(by) => move(i, by)}
              onRemove={() => setRows((now) => now.filter((r) => r.id !== row.id))}
              onSuperset={() => toggleSuperset(i)}
            />
          ))}
        </ol>
        {picking ? (
          <ExercisePicker onPick={add} onDone={() => setPicking(false)} />
        ) : (
          <button type="button" className="btn-modern-secondary training-add" onClick={() => setPicking(true)}>
            <Plus size={13} /> Add an exercise
          </button>
        )}
      </div>

      <FormField label="Notes" wide>
        <TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Warm up on the bike first" maxLength={1000} />
      </FormField>
    </CrmDialog>
  );
};

const RoutineRow: React.FC<{
  row: RoutineExercise;
  exercise: Exercise | undefined;
  unit: 'kg' | 'lb';
  first: boolean;
  last: boolean;
  joined: boolean;
  onChange: (patch: Partial<RoutineExercise>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onSuperset: () => void;
}> = ({ row, exercise, unit, first, last, joined, onChange, onMove, onRemove, onSuperset }) => {
  const work = row.sets.filter((s) => s.kind === 'work');
  const sample = work[0] ?? row.sets[0] ?? { kind: 'work' as const };
  const measure: Measure = exercise?.measure ?? (sample.seconds ? 'time' : sample.metres ? 'distance' : 'reps');
  const name = exercise?.name ?? (row.exercise.startsWith('own:') ? 'An exercise you deleted' : 'Opening…');
  const [weight, setWeight] = useState(sample.weightKg !== undefined ? String(shownWeight(sample.weightKg, unit)) : '');
  // Cardio has a time goal and/or a distance goal (done here or in another app, like a running app).
  const cardio = exercise?.category === 'cardio';
  const [km, setKm] = useState(sample.metres ? String(Math.round(sample.metres / 100) / 10) : '');
  useEffect(() => setKm(sample.metres ? String(Math.round(sample.metres / 100) / 10) : ''), [sample.metres]);
  useEffect(() => setWeight(sample.weightKg !== undefined ? String(shownWeight(sample.weightKg, unit)) : ''), [unit, sample.weightKg]);

  /** Every work set the same: n sets of this (warm-ups and drop sets kept as they are). */
  const setAll = (patch: Partial<PlannedSet>, count = work.length || 1) => {
    const base: PlannedSet = { ...sample, kind: 'work', ...patch };
    for (const key of Object.keys(patch) as (keyof PlannedSet)[]) if (patch[key] === undefined) delete base[key];
    const others = row.sets.filter((s) => s.kind !== 'work');
    onChange({ sets: [...others.filter((s) => s.kind === 'warmup'), ...Array.from({ length: count }, () => ({ ...base })), ...others.filter((s) => s.kind === 'drop')] });
  };
  const warmups = row.sets.filter((s) => s.kind === 'warmup').length;
  const setWarmups = (n: number) => onChange({ sets: [...Array.from({ length: n }, () => ({ kind: 'warmup' as const, ...(sample.reps ? { reps: Math.max(5, sample.reps) } : {}) })), ...row.sets.filter((s) => s.kind !== 'warmup')] });

  return (
    <li className="training-edit" data-superset={row.group ? '' : undefined} data-joined={joined ? '' : undefined}>
      <div className="training-edit__top">
        <span className="training-edit__name">{name}</span>
        <div className="training-edit__tools">
          <button type="button" className="icon-btn" onClick={() => onMove(-1)} disabled={first} aria-label={`Move ${name} up`} title="Move up">
            <ArrowUp size={13} />
          </button>
          <button type="button" className="icon-btn" onClick={() => onMove(1)} disabled={last} aria-label={`Move ${name} down`} title="Move down">
            <ArrowDown size={13} />
          </button>
          {!last && (
            <button type="button" className="icon-btn" aria-pressed={joined} onClick={onSuperset} aria-label={joined ? `Do ${name} on its own` : `Do ${name} as a superset with the next one`} title={joined ? 'Not a superset with the next one' : 'Superset with the next one'}>
              <Link2 size={13} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onRemove} aria-label={`Take ${name} out`} title="Take out">
            <X size={13} />
          </button>
        </div>
      </div>
      <div className="training-edit__fields">
        <label className="training-field">
          <span>Sets</span>
          <NumberBox label="Sets" min={1} max={12} value={work.length || 1} onChange={(n) => setAll({}, n ?? 1)} />
        </label>
        {measure === 'reps' && (
          <>
            <label className="training-field">
              <span>Reps</span>
              <NumberBox label="Reps" min={1} max={100} value={sample.reps} onChange={(n) => setAll({ reps: n, ...(n !== undefined && sample.repsTop !== undefined && n >= sample.repsTop ? { repsTop: undefined } : {}) })} />
            </label>
            <label className="training-field">
              <span>Up to</span>
              <NumberBox label="Up to" optional min={1} max={100} value={sample.repsTop} placeholder="—" onChange={(n) => setAll({ repsTop: n !== undefined && n > (sample.reps ?? 0) ? n : undefined })} />
            </label>
            <label className="training-field">
              <span>Start at ({unit})</span>
              <input
                className="crm-input"
                inputMode="decimal"
                value={weight}
                placeholder="Last time’s"
                onChange={(e) => setWeight(e.target.value)}
                onBlur={() => setAll({ weightKg: typed(weight) !== undefined ? keptWeight(typed(weight)!, unit) : undefined })}
              />
            </label>
          </>
        )}
        {measure === 'time' && cardio && (
          <>
            <label className="training-field">
              <span>Minutes</span>
              <NumberBox label="Minutes" optional min={1} max={360} value={sample.seconds ? Math.round(sample.seconds / 60) : undefined} placeholder="—" onChange={(n) => setAll({ seconds: n !== undefined ? n * 60 : undefined })} />
            </label>
            <label className="training-field">
              <span>Km</span>
              <input
                className="crm-input"
                inputMode="decimal"
                aria-label="Kilometres"
                value={km}
                placeholder="—"
                onChange={(e) => setKm(e.target.value)}
                onBlur={() => setAll({ metres: typed(km) !== undefined ? Math.round(typed(km)! * 1000) : undefined })}
              />
            </label>
          </>
        )}
        {measure === 'time' && !cardio && (
          <label className="training-field">
            <span>Seconds</span>
            <NumberBox label="Seconds" min={5} max={21600} value={sample.seconds} onChange={(n) => setAll({ seconds: n })} />
          </label>
        )}
        {measure === 'distance' && (
          <label className="training-field">
            <span>Metres</span>
            <NumberBox label="Metres" min={10} max={500000} value={sample.metres} onChange={(n) => setAll({ metres: n })} />
          </label>
        )}
        <label className="training-field">
          <span>Rest</span>
          <SelectInput value={String(row.restSeconds)} onChange={(v) => onChange({ restSeconds: Number(v) })} choices={REST.map((s) => ({ value: String(s), label: restWords(s) }))} />
        </label>
        {measure === 'reps' && (
          <>
            <label className="training-field">
              <span>Warm-up sets</span>
              <NumberBox label="Warm-up sets" min={0} max={5} value={warmups} onChange={(n) => setWarmups(n ?? 0)} />
            </label>
            <label className="training-field training-field--wide">
              <span>Next time</span>
              <SelectInput value={row.progression} onChange={(v) => onChange({ progression: v as Progression })} choices={PROGRESSIONS} />
            </label>
          </>
        )}
      </div>
    </li>
  );
};

/** Finding an exercise to add, inside a dialog. */
const ExercisePicker: React.FC<{ onPick: (e: Exercise) => void; onDone: () => void }> = ({ onPick, onDone }) => {
  const { exercises } = useExercises();
  const training = useTraining();
  const [words, setWords] = useState('');
  const [onlyHave, setOnlyHave] = useState(Boolean(training.have));
  const found = useMemo(() => findExercises(exercises, { words, ...(onlyHave && training.have ? { have: training.have } : {}) }).slice(0, 30), [exercises, words, onlyHave, training.have]);
  return (
    <div className="training-picker">
      <div className="training-picker__bar">
        <label className="training-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Find an exercise to add</span>
          <input className="crm-input" type="search" autoFocus value={words} onChange={(e) => setWords(e.target.value)} placeholder="Bench press, glutes, kettlebell…" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
        </label>
        {training.have && (
          <label className="training-picker__have">
            <input type="checkbox" checked={onlyHave} onChange={(e) => setOnlyHave(e.target.checked)} /> Only what I have
          </label>
        )}
        <button type="button" className="btn-modern-ghost" onClick={onDone}>
          Done adding
        </button>
      </div>
      <ul className="training-picker__list">
        {found.map((e) => (
          <li key={e.ref}>
            <button type="button" className="training-picker__item" onClick={() => onPick(e)}>
              <Plus size={13} aria-hidden="true" />
              <span className="training-picker__name">{e.name}</span>
              <span className="training-picker__meta">{e.equipment ? equipmentLabel(e.equipment) : 'No equipment'}</span>
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="crm-form__hint">{exercises.length ? 'Nothing matches those words.' : 'The library is still downloading.'}</li>}
      </ul>
    </div>
  );
};

// ---- The person's own exercise ------------------------------------------------------------------------------------

const MUSCLE_CHOICES = Object.entries(MUSCLES).map(([value, m]) => ({ value, label: m.label }));

export const OwnExerciseDialog: React.FC<{ exercise: Exercise | null; open: boolean; onClose: () => void; onDeleted?: () => void }> = ({ exercise, open, onClose, onDeleted }) => {
  const own = useOwnExercises();
  const item = exercise?.source === 'own' ? own.find((o) => `own:${o.id}` === exercise.ref) ?? null : null;
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExerciseCategory>('strength');
  const [measure, setMeasure] = useState<Measure>('reps');
  const [part, setPart] = useState<BodyPart | ''>('');
  const [muscle, setMuscle] = useState('');
  const [equipment, setEquipment] = useState('');
  const [unilateral, setUnilateral] = useState(false);
  const [notes, setNotes] = useState('');
  const [link, setLink] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(item?.title ?? '');
    setCategory(item?.category ?? 'strength');
    setMeasure(item?.measure ?? 'reps');
    setPart(item?.bodyPart ?? '');
    setMuscle(item?.primary[0] ?? '');
    setEquipment(item?.equipment ?? '');
    setUnilateral(item?.unilateral ?? false);
    setNotes(item?.notes ?? '');
    setLink(item?.link ?? '');
  }, [open, item]);

  const linkOk = !link.trim() || /^https:\/\/\S{3,}$/i.test(link.trim());
  const submit = () => {
    if (!title.trim() || !linkOk) return;
    const saved: TempleOwnExercise = {
      kind: 'exercise',
      id: item?.id ?? newOwnExerciseId(),
      title: title.trim(),
      category,
      measure,
      ...(part ? { bodyPart: part } : {}),
      primary: muscle ? [muscle] : [],
      secondary: item?.secondary ?? [],
      ...(equipment ? { equipment } : {}),
      unilateral,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(link.trim() ? { link: link.trim() } : {}),
      createdAt: item?.createdAt ?? new Date().toISOString(),
    };
    saveOwnExercise(saved);
    onClose();
  };
  const remove = async () => {
    if (!item) return;
    if (await confirmAction({ title: `Delete ${item.title}?`, description: 'It goes from your library. Routines that have it show it as deleted; workouts you did keep its name.', confirmLabel: 'Delete' })) {
      removeOwnExercise(item.id);
      onClose();
      onDeleted?.();
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={item ? `Edit ${item.title}` : 'Your own exercise'}
      description="One RepDB doesn’t have, or one you do your own way. It’s yours alone."
      onSubmit={submit}
      width={600}
      footer={
        <>
          {item && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel={item ? 'Save' : 'Add Exercise'} disabled={!title.trim() || !linkOk} />
        </>
      }
    >
      <FormField label="Name" required wide>
        <TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sled push" maxLength={120} />
      </FormField>
      <FormField label="Kind">
        <SelectInput value={category} onChange={(v) => setCategory(v as ExerciseCategory)} choices={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} />
      </FormField>
      <FormField label="Counted in">
        <SelectInput
          value={measure}
          onChange={(v) => setMeasure(v as Measure)}
          choices={[
            { value: 'reps', label: 'Reps and weight' },
            { value: 'time', label: 'Time' },
            { value: 'distance', label: 'Distance' },
          ]}
        />
      </FormField>
      <FormField label="Body part">
        <SelectInput value={part} onChange={(v) => setPart(v as BodyPart | '')} choices={[{ value: '', label: 'Not set' }, ...BODY_PARTS.map((p) => ({ value: p, label: BODY_PART_LABELS[p] }))]} />
      </FormField>
      <FormField label="Main muscle">
        <SelectInput value={muscle} onChange={setMuscle} choices={[{ value: '', label: 'Not set' }, ...MUSCLE_CHOICES]} />
      </FormField>
      <FormField label="Equipment">
        <SelectInput value={equipment} onChange={setEquipment} choices={[{ value: '', label: 'None' }, ...Object.keys(EQUIPMENT).map((id) => ({ value: id, label: equipmentLabel(id) }))]} />
      </FormField>
      <label className="crm-form__field training-check">
        <input type="checkbox" checked={unilateral} onChange={(e) => setUnilateral(e.target.checked)} /> One side at a time
      </label>
      <FormField label="How you do it" wide>
        <TextArea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </FormField>
      <FormField label="A video or guide" hint={linkOk ? undefined : 'An address starting with https://'} wide>
        <TextInput value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" maxLength={500} />
      </FormField>
    </CrmDialog>
  );
};

// ---- The person's equipment ---------------------------------------------------------------------------------------

const GROUPS = Object.keys(EQUIPMENT_GROUP_LABELS).filter((g) => g !== 'other') as EquipmentGroup[];

export const EquipmentDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const training = useTraining();
  const [fullGym, setFullGym] = useState(true);
  const [have, setHave] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    setFullGym(!training.have);
    setHave(training.have ?? []);
  }, [open, training.have]);
  const toggle = (id: string) => setHave((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const submit = () => {
    saveTraining({ have: fullGym ? undefined : have });
    onClose();
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Your equipment"
      description="What you train with, so the library and swaps can show what you can do. Bodyweight exercises always count."
      onSubmit={submit}
      width={720}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save" />}
    >
      <label className="crm-form__field training-check" data-wide="">
        <input type="checkbox" checked={fullGym} onChange={(e) => setFullGym(e.target.checked)} /> A full gym (everything)
      </label>
      {!fullGym &&
        GROUPS.map((group) => (
          <fieldset key={group} className="training-equipment" data-wide="">
            <legend className="crm-form__label">{EQUIPMENT_GROUP_LABELS[group]}</legend>
            <div className="training-equipment__list">
              {Object.entries(EQUIPMENT)
                .filter(([, e]) => e.group === group)
                .map(([id, e]) => (
                  <label key={id} className="training-equipment__item">
                    <input type="checkbox" checked={have.includes(id)} onChange={() => toggle(id)} /> {e.label}
                  </label>
                ))}
            </div>
          </fieldset>
        ))}
    </CrmDialog>
  );
};
