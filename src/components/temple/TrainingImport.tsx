import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileUp, Search, Undo2 } from 'lucide-react';
import { CrmDialog, SelectInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import { dateLocale } from '../../lib/region';
import { useTemple } from '../../lib/temple/store';
import { syncHealthXp } from '../../lib/temple/healthStore';
import { findExercises, fold, type Exercise, type ExerciseRef } from '../../lib/training/library';
import {
  FORMAT_LABELS,
  IMPORT_FIELDS,
  makeMatcher,
  formatOf,
  guessColumns,
  planWorkouts,
  readImportFile,
  readWorkouts,
  unitsOf,
  type Columns,
  type DraftWorkout,
  type ImportField,
  type ImportFormat,
  type ImportTable,
  type MatchCertainty,
} from '../../lib/training/importExport';
import { IMPORTED_XP_DAYS } from '../../lib/training/xp';
import { newOwnExerciseId, saveOwnExercise, useExercises, useTraining } from '../../lib/training/actions';
import type { TempleOwnExercise } from '../../lib/training/plan';
import { syncTrainingXp } from '../../lib/training/sync';
import { deleteWorkouts, saveWorkouts, useWorkouts } from '../../lib/training/workoutStore';

/**
 * Bringing workouts in from Strong, Hevy or any CSV (the rules are
 * training/importExport.ts): a file, its columns (matched by name; a CSV of another app's can be matched by hand),
 * every exercise name matched to the library and shown to the person to check or change (or made their own, or left
 * out), what will come in and what won't with why, then the import. The names the person settled on are remembered on
 * this device for the next file. An import can be taken back whole.
 */

type Choice = { ref?: ExerciseRef; own?: boolean; out?: boolean; certainty: MatchCertainty };

const rememberedKey = (personId: string) => `liferos.training.import.names.${personId}`;
function remembered(personId: string): Record<string, ExerciseRef> {
  try {
    const kept = JSON.parse(localStorage.getItem(rememberedKey(personId)) ?? '{}') as unknown;
    return kept && typeof kept === 'object' ? (kept as Record<string, ExerciseRef>) : {};
  } catch {
    return {};
  }
}
function remember(personId: string, names: Record<string, ExerciseRef>) {
  try {
    localStorage.setItem(rememberedKey(personId), JSON.stringify({ ...remembered(personId), ...names }));
  } catch {
    /* private mode: not remembered */
  }
}

/** Whether the person's region writes the day before the month (3/2/2026 is 3 February). */
function dayFirst(): boolean {
  const parts = new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(new Date(2001, 1, 3));
  return parts.findIndex((p) => p.type === 'day') < parts.findIndex((p) => p.type === 'month');
}

const dayWords = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const CERTAINTY: Record<MatchCertainty, string> = { sure: 'Matched', check: 'Check this', none: 'Not found' };

/** An own exercise guessed from what the file has in its sets (distance: cardio; only time: held). */
function ownFor(name: string, drafts: readonly DraftWorkout[]): Omit<TempleOwnExercise, 'id'> {
  const sets = drafts.flatMap((d) => d.exercises.filter((e) => e.name === name).flatMap((e) => e.sets));
  const distance = sets.some((s) => s.metres);
  const timed = !distance && sets.length > 0 && sets.every((s) => s.seconds && !s.reps);
  return { kind: 'exercise', title: name.slice(0, 120), category: distance ? 'cardio' : 'strength', measure: distance ? 'distance' : timed ? 'time' : 'reps', primary: [], secondary: [], unilateral: false, createdAt: new Date().toISOString() };
}

export const TrainingImportDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const personId = useTemple((s) => s.personId) ?? '';
  const training = useTraining();
  const { exercises, byRef } = useExercises();
  const workouts = useWorkouts((s) => s.workouts);
  const [table, setTable] = useState<ImportTable | null>(null);
  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<ImportFormat>('csv');
  const [columns, setColumns] = useState<Columns>({});
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lb'>(training.unit);
  const [distanceUnit, setDistanceUnit] = useState<'km' | 'mi'>(training.unit === 'lb' ? 'mi' : 'km');
  const [choices, setChoices] = useState<Map<string, Choice>>(new Map());
  const [picking, setPicking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ count: number; earning: number; at: string; online: number; account: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) return;
    setTable(null);
    setChoices(new Map());
    setProblem(null);
    setDone(null);
    setPicking(null);
  }, [open]);

  const fileUnits = table ? unitsOf(table.headers, columns) : {};
  const read = useMemo(() => (table ? readWorkouts(table, columns, { weightUnit, distanceUnit, dayFirst: dayFirst() }) : null), [table, columns, weightUnit, distanceUnit]);
  const names = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of read?.workouts ?? []) for (const e of w.exercises) counts.set(e.name, (counts.get(e.name) ?? 0) + e.sets.length);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [read]);

  // Each name matched once the library is open (the person's own choices from earlier files first).
  useEffect(() => {
    if (!names.length || !exercises.length) return;
    const matcher = makeMatcher(exercises, remembered(personId));
    setChoices((was) => {
      const next = new Map(was);
      for (const [name] of names) {
        if (next.has(name)) continue;
        const m = matcher.match(name);
        next.set(name, m.ref ? { ref: m.ref, certainty: m.certainty } : { own: true, certainty: 'none' });
      }
      return next;
    });
  }, [names, exercises, personId]);

  const refs = useMemo(() => {
    const out = new Map<string, ExerciseRef | null>();
    names.forEach(([name], i) => {
      const c = choices.get(name);
      out.set(name, !c || c.out ? null : c.own ? `own:new-${i}` : (c.ref ?? null));
    });
    return out;
  }, [names, choices]);
  const plan = useMemo(() => (read ? planWorkouts(read.workouts, refs, byRef, workouts, format) : null), [read, refs, byRef, workouts, format]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setDone(null);
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('That file is larger than 20 MB. Export a shorter stretch of time from the app, and bring each in.');
      const t = readImportFile(await file.text());
      const f = formatOf(t.headers);
      const cols = guessColumns(t.headers);
      setTable(t);
      setFileName(file.name);
      setFormat(f);
      setColumns(cols);
      setChoices(new Map());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const missing = IMPORT_FIELDS.filter((f) => f.needed && columns[f.field] === undefined);
  const toCheck = names.filter(([name]) => choices.get(name)?.certainty === 'check' && !choices.get(name)?.out).length;

  const submit = async () => {
    if (!read || !plan || !plan.workouts.length || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      // The person's own exercises the file needs, made first, so the workouts carry their real ids.
      const real = new Map(refs);
      const library = new Map(byRef);
      names.forEach(([name], i) => {
        if (!choices.get(name)?.own || choices.get(name)?.out) return;
        if (!plan.workouts.some((w) => w.exercises.some((e) => e.exercise === `own:new-${i}`))) return;
        const item: TempleOwnExercise = { ...ownFor(name, read.workouts), id: newOwnExerciseId() };
        saveOwnExercise(item);
        real.set(name, `own:${item.id}`);
      });
      const now = new Date();
      const final = planWorkouts(read.workouts, real, library, workouts, format, now);
      const saved = await saveWorkouts(final.workouts);
      remember(
        personId,
        Object.fromEntries([...real].filter((e): e is [string, ExerciseRef] => Boolean(e[1]) && !e[1]!.startsWith('own:new-')).map(([name, ref]) => [fold(name).trim(), ref])),
      );
      syncTrainingXp(personId);
      syncHealthXp(personId);
      setDone({ count: final.workouts.length, earning: final.earning, at: final.workouts[0]?.imported?.at ?? now.toISOString(), online: saved.online, account: saved.account });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const takeBack = async (at: string, label: string) => {
    const ids = workouts.filter((w) => w.imported?.at === at).map((w) => w.id);
    if (!ids.length) return;
    if (!(await confirmAction({ title: 'Take this import back?', description: `The ${ids.length} workouts brought in from ${label} go, and any XP they earned with them. Exercises it made stay among yours.`, confirmLabel: 'Take it back' }))) return;
    setBusy(true);
    try {
      await deleteWorkouts(ids);
      syncTrainingXp(personId);
      syncHealthXp(personId);
      if (done?.at === at) setDone(null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  // Earlier imports, newest first, each with how many workouts it brought.
  const imports = useMemo(() => {
    const by = new Map<string, { from: string; count: number }>();
    for (const w of workouts) if (w.imported) by.set(w.imported.at, { from: w.imported.from, count: (by.get(w.imported.at)?.count ?? 0) + 1 });
    return [...by].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
  }, [workouts]);

  const columnChoices = useMemo(() => [{ value: '', label: 'Not in the file' }, ...(table?.headers ?? []).map((h, i) => ({ value: String(i), label: h }))], [table]);

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Bring in workouts"
      description="From Strong, Hevy or another app’s CSV export. Nothing changes until you press Import."
      width={760}
      onSubmit={() => void submit()}
      footer={
        done ? (
          <button type="button" className="btn-modern-primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className="btn-modern-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!plan?.workouts.length || busy || missing.length > 0}>
              {busy ? 'Bringing them in…' : plan?.workouts.length ? `Import ${plan.workouts.length} workout${plan.workouts.length === 1 ? '' : 's'}` : 'Import'}
            </button>
          </>
        )
      }
    >
      <div className="temple-scope training-import" data-wide="">
        {done ? (
          <div className="training-import__done" role="status">
            <p>
              <CheckCircle2 size={15} aria-hidden="true" /> Brought in {done.count} workout{done.count === 1 ? '' : 's'}.{' '}
              {done.earning ? `${done.earning} from the last ${IMPORTED_XP_DAYS} days ${done.earning === 1 ? 'earns' : 'earn'} XP; the rest` : 'They'} count for your bests, next-time suggestions and the muscle map.
            </p>
            {done.account && done.online < done.count && <p className="training-hint">Some are on this device only for now; they go to your online account with the next connection.</p>}
            <button type="button" className="training-link" disabled={busy} onClick={() => void takeBack(done.at, 'this file')}>
              <Undo2 size={12} /> Take this import back
            </button>
          </div>
        ) : !table ? (
          <>
            <p className="training-hint">
              In <strong>Strong</strong>: Settings → Export Data. In <strong>Hevy</strong>: Profile → Settings → Export &amp; Import Data → Export Workouts. Any other app’s CSV works too: you match its columns.
            </p>
            <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => void choose(e.target.files?.[0])} aria-label="The CSV file" />
            <button type="button" className="temple-btn temple-btn--outline" onClick={() => input.current?.click()}>
              <FileUp size={14} /> Choose a CSV file
            </button>
            {imports.length > 0 && (
              <div className="training-import__past">
                <h5 className="training-import__head">Brought in before</h5>
                <ul>
                  {imports.map(([at, x]) => {
                    const label = FORMAT_LABELS[x.from as ImportFormat] ?? 'a CSV file';
                    return (
                      <li key={at}>
                        <span>
                          From {label}, {new Date(at).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}: {x.count} workout{x.count === 1 ? '' : 's'}
                        </span>
                        <button type="button" className="training-link" disabled={busy} onClick={() => void takeBack(at, label)}>
                          Take back
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="training-import__file">
              <strong>{fileName}</strong>: {format === 'csv' ? 'match its columns below.' : `${FORMAT_LABELS[format]}’s export.`}{' '}
              <button type="button" className="training-link" onClick={() => setTable(null)}>
                Choose another
              </button>
            </p>

            {format === 'csv' && (
              <div className="training-import__columns">
                {IMPORT_FIELDS.map(({ field, label, needed }) => (
                  <label key={field} className="training-import__column">
                    <span>
                      {label}
                      {needed ? ' *' : ''}
                    </span>
                    <SelectInput
                      value={columns[field] === undefined ? '' : String(columns[field])}
                      onChange={(v) => setColumns((c) => ({ ...c, [field as ImportField]: v === '' ? undefined : Number(v) }))}
                      choices={columnChoices}
                    />
                  </label>
                ))}
              </div>
            )}
            {missing.length > 0 && (
              <p className="training-note training-note--problem" role="alert">
                Which column has {missing.map((m) => m.label.toLowerCase()).join(' and ')}?
              </p>
            )}

            <div className="training-import__units">
              {!fileUnits.weight && (
                <div className="training-setting">
                  <span className="training-setting__label">Weights in the file are in</span>
                  <SegmentedControl ariaLabel="Weights in the file" size="small" value={weightUnit} onChange={setWeightUnit} options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]} />
                </div>
              )}
              {!fileUnits.distance && columns.distance !== undefined && (
                <div className="training-setting">
                  <span className="training-setting__label">Distances in</span>
                  <SegmentedControl ariaLabel="Distances in the file" size="small" value={distanceUnit} onChange={setDistanceUnit} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'miles' }]} />
                </div>
              )}
            </div>

            {names.length > 0 && (
              <div className="training-import__names">
                <h5 className="training-import__head">
                  Exercises ({names.length}){toCheck ? ` · ${toCheck} to check` : ''}
                </h5>
                {!exercises.length && <p className="training-hint">The exercise library is opening…</p>}
                <ul>
                  {names.map(([name, sets]) => {
                    const c = choices.get(name);
                    const matched = c?.ref ? byRef.get(c.ref) : undefined;
                    return (
                      <li key={name} className="training-import__name" data-certainty={c?.out ? 'out' : c?.own ? 'own' : c?.certainty}>
                        <span className="training-import__from">
                          {name} <span className="training-import__count">{sets} set{sets === 1 ? '' : 's'}</span>
                        </span>
                        <span className="training-import__to">
                          {c?.out ? 'Left out' : c?.own ? 'Your own exercise, by this name' : matched ? matched.name : '…'}
                          {c && !c.out && !c.own && <span className="temple-chip">{CERTAINTY[c.certainty]}</span>}
                        </span>
                        <button type="button" className="training-link" onClick={() => setPicking(picking === name ? null : name)} aria-expanded={picking === name}>
                          Change
                        </button>
                        {picking === name && (
                          <NamePicker
                            exercises={exercises}
                            name={name}
                            onPick={(ref) => {
                              setChoices((m) => new Map(m).set(name, ref === 'own' ? { own: true, certainty: 'sure' } : ref === 'out' ? { out: true, certainty: 'sure' } : { ref, certainty: 'sure' }));
                              setPicking(null);
                            }}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {plan && (
              <div className="training-import__preview" role="status">
                {plan.workouts.length ? (
                  <p>
                    <strong>
                      {plan.workouts.length} workout{plan.workouts.length === 1 ? '' : 's'}
                    </strong>{' '}
                    ({plan.sets} sets) from {dayWords(plan.from!)} to {dayWords(plan.to!)} come in.{' '}
                    {plan.earning ? `${plan.earning} done in the last ${IMPORTED_XP_DAYS} days ${plan.earning === 1 ? 'earns' : 'earn'} XP by the Temple’s rules.` : `None are from the last ${IMPORTED_XP_DAYS} days, so they earn no XP.`} All of them count for your bests, next-time suggestions and the muscle map.
                  </p>
                ) : (
                  <p>Nothing to bring in{plan.skipped.length ? ': see why below.' : '.'}</p>
                )}
                {plan.skipped.length > 0 && (
                  <details>
                    <summary>
                      {plan.skipped.length} left out
                    </summary>
                    <ul>
                      {plan.skipped.slice(0, 50).map((s, i) => (
                        <li key={i}>
                          {s.title}, {dayWords(s.day)}: {s.why}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {read && read.problems.length > 0 && (
                  <details>
                    <summary>
                      {read.problems.length} line{read.problems.length === 1 ? '' : 's'} couldn’t be read
                    </summary>
                    <ul>
                      {read.problems.slice(0, 50).map((p) => (
                        <li key={p.line}>
                          Line {p.line}: {p.why}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </>
        )}
        {problem && (
          <p className="training-note training-note--problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </CrmDialog>
  );
};

/** Another exercise for a name: the library searched (starting from the name's own words), your own, or left out. */
const NamePicker: React.FC<{ exercises: Exercise[]; name: string; onPick: (ref: ExerciseRef | 'own' | 'out') => void }> = ({ exercises, name, onPick }) => {
  const [find, setFind] = useState(name.replace(/\(.*?\)/g, '').trim());
  const found = useMemo(() => (find.trim() ? findExercises(exercises, { words: find }).slice(0, 8) : []), [find, exercises]);
  return (
    <div className="training-import__picker">
      <div className="training-search training-edit-find">
        <Search size={14} className="training-search__icon" aria-hidden="true" />
        <input
          className="crm-input"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          // Enter picks the best match, never sends the dialog (which would start the import).
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (found[0]) onPick(found[0].ref);
          }}
          placeholder="Search the library…"
          aria-label={`Find the exercise for ${name}`}
          autoFocus
        />
      </div>
      <ul className="training-edit-found">
        {found.map((x) => (
          <li key={x.ref}>
            <button type="button" onClick={() => onPick(x.ref)}>
              {x.name}
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => onPick('own')}>
            Make it my own exercise
          </button>
        </li>
        <li>
          <button type="button" onClick={() => onPick('out')}>
            Leave it out
          </button>
        </li>
      </ul>
    </div>
  );
};
