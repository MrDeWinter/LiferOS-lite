import React, { useEffect, useMemo, useState } from 'react';
import { timeAt } from './format';
import { ArrowDown, ArrowUp, CheckCircle2, Disc3, Download, Dumbbell, ExternalLink, FileUp, Pause, Pencil, Play, Plus, RefreshCw, Search, SlidersHorizontal, TrendingUp, Undo2, Wand2, Wrench } from 'lucide-react';
import { prefersReducedMotion } from '../../lib/motion';
import { CrmDialog, SelectInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { openRepdb, repdbPicture, useRepdb, REPDB_SITE } from '../../lib/training/repdb';
import {
  BODY_PARTS,
  BODY_PART_LABELS,
  CATEGORY_LABELS,
  LEVEL_LABELS,
  equipmentLabel,
  findExercises,
  muscleLabel,
  musclesOf,
  swapsFor,
  type BodyPart,
  type Exercise,
  type ExerciseCategory,
  type ExerciseLevel,
} from '../../lib/training/library';
import { STARTER_PLANS, changeLines, daysInWords, setsWords, shapeOf, type TempleRoutine } from '../../lib/training/plan';
import { barOf, suggestNext, weightText, type Suggestion } from '../../lib/training/progress';
import { acceptRoutine, addStarter, dismissRoutine, moveRoutine, saveRoutine, saveTraining, undoRoutineChange, useExercises, useRoutineSuggestions, useRoutines, useTraining } from '../../lib/training/actions';
import { deleteWorkout, useWorkouts } from '../../lib/training/workoutStore';
import { workSets, workoutMinutes, type Workout } from '../../lib/training/workout';
import { syncTrainingXp, xpOfWorkout } from '../../lib/training/sync';
import { syncHealthXp } from '../../lib/temple/healthStore';
import { useTemple } from '../../lib/temple/store';
import { confirmAction } from '../../lib/confirm';
import { dateLocale, weekStartDay } from '../../lib/region';
import { downloadBlob } from '../../lib/csv';
import { dayKey } from '../../lib/temple/days';
import { csvText, strongRows } from '../../lib/training/importExport';
import { TrainingImportDialog } from './TrainingImport';
import { askCoach, useCoach, type CoachAsk } from '../../lib/training/coach';
import { usePeople } from '../../lib/people';
import { openChat } from '../../lib/chat/panel';
import { businessAgents } from '../../lib/chat/agents';
import { Footprints, Trash2 } from 'lucide-react';
import { actsOf, totalOf, weekStartOf } from '../../lib/training/history';
import { IMPORT_SOURCE_WORDS } from '../../lib/training/workout';
import { DEFAULT_GOAL_SPORTS, MILE, distanceWords } from '../../lib/training/activity';
import { EquipmentDialog, OwnExerciseDialog, RoutineDialog, defaultSetsFor } from './RoutineDialog';
import { restWords, weekOrder } from './trainingWords';
import { TrainingProgress } from './TrainingProgress';
import { PlatesDialog } from './PlateCalculator';
import { WorkoutDialog } from './WorkoutDialog';
import { ActivitiesSection } from './ActivitiesSection';
import { onTempleOpen } from '../../lib/temple/open';
import { activityLine } from '../../lib/training/activityView';
import './training.css';
import '../crm/crm.css';

/**
 * The Temple's Training tab: the plan (routines, weekly or in turn, from a starter
 * plan or built from scratch) and the exercise library (RepDB's, downloaded once, and the person's own), with each
 * exercise's pictures, how to do it, the muscles it works and what to do instead. Workouts are recorded on the phone;
 * each routine exercise's next target with its reason, the plate calculator, changing or adding a past
 * workout, and Progress (the week's muscles, bests over time, bodyweight) are Stage 3.
 */

type Section = 'plan' | 'activities' | 'library' | 'progress';
const SECTION_KEY = 'liferos.temple.training.section';

export const TrainingView: React.FC = () => {
  const [section, setSectionState] = useState<Section>(() => {
    try {
      const kept = localStorage.getItem(SECTION_KEY);
      return kept === 'library' || kept === 'progress' || kept === 'activities' ? kept : 'plan';
    } catch {
      return 'plan';
    }
  });
  const setSection = (next: Section) => {
    setSectionState(next);
    try {
      localStorage.setItem(SECTION_KEY, next);
    } catch {
      /* private mode: not remembered */
    }
  };
  useEffect(() => {
    void openRepdb();
  }, []);
  useEffect(() => onTempleOpen((o) => o.section && setSectionState(o.section)), []);
  const [sheet, setSheet] = useState<Exercise | null>(null);
  // A run, walk, hike or ride's page, open in the Activities section (from there, or from Recent workouts).
  const [activity, setActivity] = useState<string | null>(null);
  const openActivity = (id: string | null) => {
    setActivity(id);
    if (id) setSection('activities');
  };

  return (
    <section className="training" aria-labelledby="training-title">
      <header className="temple-quests__head">
        <div>
          <h3 id="training-title" className="temple-quests__title">
            Training
          </h3>
          <p className="temple-quests__sub">Your routines, runs and rides, the exercise library and your progress. Workouts and activities are recorded with LiferCompanion on your phone.</p>
        </div>
        <SegmentedControl
          ariaLabel="Training"
          shape="capsule"
          value={section}
          onChange={setSection}
          options={[
            { value: 'plan', label: 'Plan' },
            { value: 'activities', label: 'Activities' },
            { value: 'library', label: 'Library' },
            { value: 'progress', label: 'Progress' },
          ]}
        />
      </header>
      <LibraryStatus />
      {section === 'plan' ? (
        <PlanSection onOpenExercise={setSheet} onLibrary={() => setSection('library')} onOpenActivity={openActivity} onActivities={() => setSection('activities')} />
      ) : section === 'activities' ? (
        <ActivitiesSection openId={activity} onOpen={openActivity} />
      ) : section === 'library' ? (
        <LibrarySection onOpen={setSheet} />
      ) : (
        <TrainingProgress />
      )}
      <p className="training-credit">
        Exercise data by{' '}
        <a href={REPDB_SITE} target="_blank" rel="noopener noreferrer">
          RepDB (repdb.co)
        </a>
        , under RepDB’s own licence.
      </p>
      <ExerciseSheet exercise={sheet} onOpen={setSheet} onClose={() => setSheet(null)} />
    </section>
  );
};

/** The library's download: said while it happens, and plainly when it couldn't be made. */
const LibraryStatus: React.FC = () => {
  const status = useRepdb((s) => s.status);
  const problem = useRepdb((s) => s.problem);
  if (status === 'loading') return <p className="training-note" role="status">Downloading RepDB’s exercise library (2.6 MB, once)…</p>;
  if (status !== 'failed') return null;
  return (
    <div className="training-note training-note--problem" role="alert">
      <span>{problem}</span>
      <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => void openRepdb()}>
        <RefreshCw size={12} /> Try again
      </button>
    </div>
  );
};

// ---- The plan -----------------------------------------------------------------------------------------------------

const REST_CHOICES = [0, 30, 60, 90, 120, 150, 180, 240, 300].map((s) => ({ value: String(s), label: restWords(s) }));

/**
 * The week's distance against the person's weekly distance, on the plan too: shown
 * once they have a weekly distance or have recorded a run, walk, hike or ride this week.
 */
const WeekDistanceStrip: React.FC<{ onActivities: () => void }> = ({ onActivities }) => {
  const training = useTraining();
  const workouts = useWorkouts((s) => s.workouts);
  const today = dayKey();
  const from = weekStartOf(today, weekStartDay());
  const sports = training.weekGoal?.sports ?? DEFAULT_GOAL_SPORTS;
  const week = useMemo(() => totalOf(actsOf(workouts), from, today, sports), [workouts, from, today, sports]);
  if (!training.weekGoal && !week.count) return null;
  const unit = training.distanceUnit === 'mi' ? 'mi' : 'km';
  const goalM = (training.weekGoal?.km ?? 0) * 1000;
  const share = goalM ? Math.min(1, week.metres / goalM) : 0;
  return (
    <button type="button" className="temple-glass training-week-distance" onClick={onActivities}>
      <Footprints size={15} aria-hidden="true" />
      <span className="training-week-distance__words">
        This week: <strong>{distanceWords(week.metres, unit, 1)}</strong>
        {training.weekGoal ? ` of ${(goalM / (unit === 'mi' ? MILE : 1000)).toLocaleString('en-GB', { maximumFractionDigits: 1 })} ${unit}` : ''} · {week.count} {week.count === 1 ? 'activity' : 'activities'}
      </span>
      {training.weekGoal && (
        <span className="training-week-distance__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label="This week’s distance against your weekly distance">
          <span style={{ width: `${share * 100}%` }} />
        </span>
      )}
      <span className="training-week-distance__go">Activities</span>
    </button>
  );
};

const PlanSection: React.FC<{ onOpenExercise: (e: Exercise) => void; onLibrary: () => void; onOpenActivity: (id: string) => void; onActivities: () => void }> = ({ onOpenExercise, onLibrary, onOpenActivity, onActivities }) => {
  const routines = useRoutines();
  const training = useTraining();
  const { byRef } = useExercises();
  const workouts = useWorkouts((s) => s.workouts);
  const lastRoutine = workouts.find((w) => w.routineId)?.routineId;
  const [editing, setEditing] = useState<TempleRoutine | 'new' | null>(null);
  const [equipment, setEquipment] = useState(false);
  const [plates, setPlates] = useState<{ kg?: number } | null>(null);
  // Each routine exercise's next target, from what was done (progress.ts).
  const suggestions = useMemo(() => {
    const out = new Map<string, Suggestion>();
    for (const r of routines)
      for (const e of r.exercises) {
        const next = suggestNext(e, workouts, training.unit);
        if (next) out.set(e.id, next);
      }
    return out;
  }, [routines, workouts, training.unit]);

  // What's next: today's routine on a weekly plan, the one after the last done in a rotation.
  const today = new Date().getDay();
  const next =
    training.schedule === 'weekly'
      ? routines.find((r) => r.days.includes(today))
      : routines[(routines.findIndex((r) => r.id === lastRoutine) + 1) % Math.max(1, routines.length)];

  return (
    <>
      <div className="temple-glass training-settings">
        <div className="training-setting">
          <span className="training-setting__label">Schedule</span>
          <SegmentedControl
            ariaLabel="How your routines are scheduled"
            size="small"
            value={training.schedule}
            onChange={(schedule) => saveTraining({ schedule })}
            options={[
              { value: 'weekly', label: 'On set days' },
              { value: 'rotation', label: 'In turn' },
            ]}
          />
        </div>
        <div className="training-setting">
          <span className="training-setting__label">Weights in</span>
          <SegmentedControl
            ariaLabel="Weights in"
            size="small"
            value={training.unit}
            onChange={(unit) => saveTraining({ unit })}
            options={[
              { value: 'kg', label: 'kg' },
              { value: 'lb', label: 'lb' },
            ]}
          />
        </div>
        <label className="training-setting">
          <span className="training-setting__label">Rest between sets</span>
          <SelectInput value={String(training.restSeconds)} onChange={(v) => saveTraining({ restSeconds: Number(v) })} choices={REST_CHOICES} />
        </label>
        <div className="training-setting">
          <span className="training-setting__label">Your equipment</span>
          <button type="button" className="btn-modern-secondary training-setting__button" onClick={() => setEquipment(true)}>
            <Wrench size={13} /> {training.have ? `${training.have.length} ${training.have.length === 1 ? 'thing' : 'things'}` : 'A full gym'}
          </button>
        </div>
        <div className="training-setting">
          <span className="training-setting__label">Bar and plates</span>
          <button type="button" className="btn-modern-secondary training-setting__button" onClick={() => setPlates({})}>
            <Disc3 size={13} /> {weightText(barOf(training), training.unit)} bar
          </button>
        </div>
      </div>

      <CoachStrip empty={routines.length === 0} />
      <WeekDistanceStrip onActivities={onActivities} />
      <RoutineSuggestions routines={routines} byRef={byRef} unit={training.unit} />

      {routines.length === 0 ? (
        <div className="temple-glass temple-ideas-card training-starters">
          <p className="temple-ideas-card__lead">
            <Dumbbell size={15} aria-hidden="true" /> No routines yet. Start from one of these plans and change anything in it, or build your own.
          </p>
          <div className="training-starter-grid">
            {STARTER_PLANS.map((plan) => (
              <button key={plan.id} type="button" className="training-starter" onClick={() => addStarter(plan, routines)}>
                <span className="training-starter__title">{plan.title}</span>
                <span className="training-starter__about">{plan.about}</span>
                <span className="training-starter__routines">{plan.routines.map((r) => r.title).join(' · ')}</span>
              </button>
            ))}
          </div>
          <div className="training-starters__own">
            <button type="button" className="temple-btn temple-btn--outline" onClick={() => setEditing('new')}>
              <Plus size={14} /> Build your own
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="training-routines__head">
            <p className="training-next">
              {next ? (
                <>
                  Next up: <strong>{next.title}</strong>
                  {training.schedule === 'weekly' ? ' today' : ''}
                </>
              ) : training.schedule === 'weekly' ? (
                'Nothing planned today.'
              ) : null}
            </p>
            <StarterMenu routines={routines} />
            <button type="button" className="temple-btn temple-btn--outline" onClick={() => setEditing('new')}>
              <Plus size={14} /> New routine
            </button>
          </div>
          <div className="training-routine-grid">
            {routines.map((routine, i) => (
              <RoutineCard
                key={routine.id}
                routine={routine}
                letter={training.schedule === 'rotation' ? String.fromCharCode(65 + (i % 26)) : undefined}
                first={i === 0}
                last={i === routines.length - 1}
                byRef={byRef}
                unit={training.unit}
                suggestions={suggestions}
                onPlates={(kg) => setPlates({ kg })}
                onEdit={() => setEditing(routine)}
                onMove={(by) => moveRoutine(routines, routine.id, by)}
                onOpenExercise={onOpenExercise}
              />
            ))}
          </div>
          <p className="training-hint">
            Looking for something else to do? <button type="button" className="training-link" onClick={onLibrary}>Browse the library</button> and add an exercise to a routine from there.
          </p>
        </>
      )}

      <RecentWorkouts onOpenActivity={onOpenActivity} />
      <RoutineDialog routine={editing === 'new' ? null : editing} open={editing !== null} onClose={() => setEditing(null)} />
      <EquipmentDialog open={equipment} onClose={() => setEquipment(false)} />
      <PlatesDialog open={plates !== null} kg={plates?.kg} onClose={() => setPlates(null)} />
    </>
  );
};

const inWords = (days: number[]) => daysInWords(days, dateLocale(), weekStartDay());

/** The person's Training coach, when they set one up (Settings → The Temple): ask it for a look or a first plan, or chat. */
const CoachStrip: React.FC<{ empty: boolean }> = ({ empty }) => {
  const { me } = usePeople();
  const coach = useCoach(me.id);
  const [said, setSaid] = useState<{ text: string; problem?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!coach.on || !coach.agent) return null;
  const who = coach.agent.name;
  const ask = async (what: CoachAsk) => {
    setBusy(true);
    setSaid(null);
    try {
      const outcome = await askCoach(me.id, me.name, what);
      setSaid(
        outcome === 'asked'
          ? { text: `${who} is on it. What it suggests shows here.` }
          : outcome === 'busy'
            ? { text: `${who} is still on the last thing you asked.`, problem: true }
            : outcome === 'no-business'
              ? { text: 'The Business isn’t running. Start it, then ask again.', problem: true }
              : { text: 'Choose who coaches you in Settings → The Temple.', problem: true },
      );
    } catch (error) {
      setSaid({ text: error instanceof Error ? error.message : String(error), problem: true });
    } finally {
      setBusy(false);
    }
  };
  const chat = async () => {
    const found = await businessAgents().catch(() => null);
    const agent = found?.kind === 'ready' ? found.agents.find((a) => a.id === coach.agent!.id) : undefined;
    if (agent) openChat({ kind: 'agent', agent });
    else setSaid({ text: `${who} can’t be reached: The Business isn’t running.`, problem: true });
  };
  return (
    <div className="training-coach">
      <Wand2 size={13} aria-hidden="true" />
      <span className="training-coach__who">{who}</span>
      <button type="button" className="training-link" disabled={busy} onClick={() => void ask(empty ? 'plan' : 'review')}>
        {empty ? 'Ask for a first plan' : 'Ask for a look at your training'}
      </button>
      <button type="button" className="training-link" onClick={() => void chat()}>
        Chat
      </button>
      {said && (
        <span className="training-coach__said" role={said.problem ? 'alert' : 'status'} data-problem={said.problem ? '' : undefined}>
          {said.text}
        </span>
      )}
    </div>
  );
};

/**
 * Routines and changes agents suggested, waiting for the person's Accept or Not now: a change says what it
 * changes in plain lines; nothing in the plan changes until it's accepted.
 */
const RoutineSuggestions: React.FC<{ routines: TempleRoutine[]; byRef: Map<string, Exercise>; unit: 'kg' | 'lb' }> = ({ routines, byRef, unit }) => {
  const suggestions = useRoutineSuggestions();
  if (!suggestions.length) return null;
  const nameOf = (ref: string) => byRef.get(ref)?.name ?? (ref.startsWith('own:') ? 'An exercise you deleted' : 'An exercise');
  return (
    <div className="temple-suggested training-suggested" aria-label="Suggested routines">
      <p className="temple-suggested__lead">
        <Wand2 size={14} aria-hidden="true" /> Suggested for you. Nothing in your plan changes until you accept one.
      </p>
      <div className="training-routine-grid">
        {suggestions.map((s) => {
          const target = s.suggested?.replaces ? routines.find((r) => r.id === s.suggested!.replaces) : undefined;
          const lines = target ? changeLines(shapeOf(target), shapeOf(s), unit, nameOf, inWords) : s.exercises.map((e) => `${nameOf(e.exercise)}: ${setsWords(e.sets, unit)}`);
          return (
            <article key={s.id} className="temple-glass training-routine training-suggestion" data-suggested="">
              <div className="training-routine__top">
                <h4 className="training-routine__title">{target ? `A change to ${target.title}` : s.title}</h4>
              </div>
              <p className="training-suggestion__kind">{target ? (s.title !== target.title ? `Renamed ${s.title}` : 'One of your routines') : s.days.length ? `A new routine · ${inWords(s.days)}` : 'A new routine'}</p>
              {s.suggested?.why && <p className="temple-quest__why">{s.suggested.why}</p>}
              <ul className="training-suggestion__lines">
                {lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="temple-quest__rewards">
                <span className="temple-chip">Suggested by {s.suggested?.by}</span>
              </div>
              <div className="temple-quest__choice">
                <button type="button" className="temple-btn" onClick={() => acceptRoutine(s.id)}>
                  <CheckCircle2 size={14} aria-hidden="true" /> Accept
                </button>
                <button type="button" className="btn-modern-ghost" onClick={() => dismissRoutine(s.id)}>
                  Not now
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

/** Another starter plan, added after the routines the person has. */
const StarterMenu: React.FC<{ routines: TempleRoutine[] }> = ({ routines }) => {
  const [value, setValue] = useState('');
  return (
    <label className="training-starter-menu">
      <span className="sr-only">Add a starter plan</span>
      <SelectInput
        value={value}
        placeholder="Add a starter plan…"
        onChange={(id) => {
          const plan = STARTER_PLANS.find((p) => p.id === id);
          if (plan) addStarter(plan, routines);
          setValue('');
        }}
        choices={STARTER_PLANS.map((p) => ({ value: p.id, label: p.title }))}
      />
    </label>
  );
};

const RoutineCard: React.FC<{
  routine: TempleRoutine;
  letter?: string;
  first: boolean;
  last: boolean;
  byRef: Map<string, Exercise>;
  unit: 'kg' | 'lb';
  suggestions: Map<string, Suggestion>;
  onPlates: (kg: number) => void;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onOpenExercise: (e: Exercise) => void;
}> = ({ routine, letter, first, last, byRef, unit, suggestions, onPlates, onEdit, onMove, onOpenExercise }) => {
  const exercises = routine.exercises.map((e) => byRef.get(e.exercise)).filter((e): e is Exercise => Boolean(e));
  const muscles = musclesOf(exercises).filter((m) => m.main > 0).slice(0, 5);
  const week = weekOrder();
  return (
    <article className="temple-glass training-routine">
      <div className="training-routine__top">
        {letter ? <span className="training-routine__letter" aria-label={`In turn: ${letter}`}>{letter}</span> : null}
        <h4 className="training-routine__title">{routine.title}</h4>
        <div className="training-routine__tools">
          <button type="button" className="icon-btn" onClick={() => onMove(-1)} disabled={first} aria-label={`Move ${routine.title} up`} title="Move up">
            <ArrowUp size={13} />
          </button>
          <button type="button" className="icon-btn" onClick={() => onMove(1)} disabled={last} aria-label={`Move ${routine.title} down`} title="Move down">
            <ArrowDown size={13} />
          </button>
          <button type="button" className="icon-btn" onClick={onEdit} aria-label={`Edit ${routine.title}`} title="Edit">
            <Pencil size={13} />
          </button>
        </div>
      </div>
      {routine.changedBy && (
        <p className="training-routine__changed">
          <Wand2 size={11} aria-hidden="true" /> Changed by {routine.changedBy.by}, {new Date(routine.changedBy.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}
          {routine.changedBy.why ? `: ${routine.changedBy.why}` : ''}
          {routine.changedBy.before && (
            <>
              {' '}
              <button type="button" className="training-link" onClick={() => undoRoutineChange(routine.id)}>
                <Undo2 size={11} /> Undo
              </button>
            </>
          )}
        </p>
      )}
      {!letter && (
        <div className="training-days" aria-label="Planned on">
          {week.map(([d, name]) => (
            <span key={d} className="training-days__day" data-on={routine.days.includes(d) ? '' : undefined}>
              {name}
            </span>
          ))}
        </div>
      )}
      {muscles.length > 0 && (
        <p className="training-routine__muscles">
          {muscles.map((m) => muscleLabel(m.muscle)).join(' · ')}
        </p>
      )}
      <ol className="training-routine__list">
        {routine.exercises.map((e, i) => {
          const exercise = byRef.get(e.exercise);
          const superset = e.group && routine.exercises[i + 1]?.group === e.group;
          return (
            <li key={e.id} data-superset={e.group ? '' : undefined} data-joined={superset ? '' : undefined}>
              {exercise ? (
                <button type="button" className="training-routine__exercise" onClick={() => onOpenExercise(exercise)}>
                  {exercise.name}
                </button>
              ) : (
                <span className="training-routine__exercise training-routine__exercise--gone">{e.exercise.startsWith('own:') ? 'An exercise you deleted' : 'Opening…'}</span>
              )}
              <span className="training-routine__sets">{setsWords(e.sets, unit)}</span>
              {suggestions.get(e.id) && <NextTime suggestion={suggestions.get(e.id)!} unit={unit} onPlates={onPlates} />}
            </li>
          );
        })}
        {routine.exercises.length === 0 && <li className="training-routine__empty">No exercises yet. Edit it to add some.</li>}
      </ol>
    </article>
  );
};

/**
 * The person's last workouts (recorded with LiferCompanion), each with what it earned and Delete: one finished by
 * mistake, or not done at all, goes with its XP (training/sync.ts takes back what a workout gave in the last 14 days).
 */
const RecentWorkouts: React.FC<{ onOpenActivity: (id: string) => void }> = ({ onOpenActivity }) => {
  const workouts = useWorkouts((s) => s.workouts);
  const personId = useTemple((s) => s.personId) ?? '';
  // XP read from the record (it changes as the leader records it).
  useTemple((s) => s.days);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Workout | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const unit = useTraining().unit;
  // Every workout as Strong's CSV, which Hevy and other apps read too.
  const exportAll = () => downloadBlob(new Blob([csvText(strongRows(workouts, unit))], { type: 'text/csv;charset=utf-8' }), `liferos-workouts-${dayKey()}.csv`);
  const remove = async (w: Workout) => {
    const xp = xpOfWorkout(w.id, w.day);
    if (!(await confirmAction({ title: `Delete ${w.title}?`, description: `The workout of ${new Date(`${w.day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })} goes${xp ? `, and the ${xp} XP it earned with it` : ''}. A copy LiferCompanion put in Health Connect stays there; delete it on the phone to take that too.`, confirmLabel: 'Delete' }))) return;
    setBusy(w.id);
    try {
      await deleteWorkout(w.id);
      syncTrainingXp(personId);
      syncHealthXp(personId);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="temple-glass training-recent">
      <div className="training-recent__head">
        <h4 className="temple-panel__title">Recent workouts</h4>
        <div className="training-recent__tools">
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setImporting(true)} title="From Strong, Hevy or another app’s CSV">
            <FileUp size={12} /> Import…
          </button>
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={exportAll} disabled={!workouts.length} title="Every workout, as Strong’s CSV (Hevy and other apps read it)">
            <Download size={12} /> Export
          </button>
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setEditing('new')}>
            <Plus size={12} /> Add a past workout
          </button>
        </div>
      </div>
      {!workouts.length && <p className="temple-empty">None yet. Record one with LiferCompanion on your phone, or add one you did without it.</p>}
      <ul>
        {workouts.slice(0, 10).map((w) => {
          const xp = xpOfWorkout(w.id, w.day);
          return (
            <li key={w.id} className="training-recent__row">
              <span className="training-recent__what">
                {w.activity ? (
                  <button type="button" className="training-recent__title training-link" onClick={() => onOpenActivity(w.id)}>
                    {w.title}
                  </button>
                ) : (
                  <span className="training-recent__title">{w.title}</span>
                )}
                <span className="training-recent__meta">
                  {new Date(`${w.day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}{timeAt(w.startedAt)} · {w.activity && w.activity.sport !== 'strength' ? activityLine(w.activity) : `${workoutMinutes(w)} min · ${workSets(w)} sets${w.activity?.avgHr ? ` · ${w.activity.avgHr} bpm` : ''}`}
                  {w.imported ? ` · from ${IMPORT_SOURCE_WORDS[w.imported.from]}` : w.recordedBy ? ` · recorded by ${w.recordedBy}` : ''}
                </span>
              </span>
              {xp > 0 && <span className="training-recent__xp">+{xp} XP</span>}
              {(!w.activity || w.activity.sport === 'strength') && (
                <button type="button" className="icon-btn" onClick={() => setEditing(w)} aria-label={`Change ${w.title}`} title="Change">
                  <Pencil size={13} />
                </button>
              )}
              <button type="button" className="icon-btn" onClick={() => void remove(w)} disabled={busy === w.id} aria-label={`Delete ${w.title}`} title="Delete">
                <Trash2 size={13} />
              </button>
            </li>
          );
        })}
      </ul>
      <WorkoutDialog workout={editing} onClose={() => setEditing(null)} />
      <TrainingImportDialog open={importing} onClose={() => setImporting(false)} />
    </div>
  );
};

/** An exercise's next target and why (progress.ts), its weight opening the plate calculator. */
const NextTime: React.FC<{ suggestion: Suggestion; unit: 'kg' | 'lb'; onPlates: (kg: number) => void }> = ({ suggestion, unit, onPlates }) => {
  const work = suggestion.sets.filter((s) => s.kind === 'work');
  const kg = work.reduce((n, s) => Math.max(n, s.weightKg ?? 0), 0);
  const reps = work.map((s) => s.reps ?? 0);
  const same = reps.every((r) => r === reps[0]);
  const held = work[0]?.seconds !== undefined && work[0]?.reps === undefined;
  const what = held ? work.map((s) => `${s.seconds} s`).join(', ') : `${work.length} × ${same ? reps[0] : reps.join('/')}`;
  return (
    <span className="training-next-time" data-kind={suggestion.kind}>
      <span className="training-next-time__what">
        <TrendingUp size={11} aria-hidden="true" /> Next time: {what}
        {kg > 0 && (
          <>
            {' at '}
            <button type="button" className="training-link" onClick={() => onPlates(kg)} title="Which plates">
              {weightText(kg, unit)}
            </button>
          </>
        )}
      </span>
      <span className="training-next-time__why">{suggestion.reason}</span>
    </span>
  );
};

// ---- The library --------------------------------------------------------------------------------------------------

const PAGE = 60;

const LibrarySection: React.FC<{ onOpen: (e: Exercise) => void }> = ({ onOpen }) => {
  const { exercises } = useExercises();
  const training = useTraining();
  const [words, setWords] = useState('');
  const [part, setPart] = useState<BodyPart | ''>('');
  const [category, setCategory] = useState<ExerciseCategory | ''>('');
  const [level, setLevel] = useState<ExerciseLevel | ''>('');
  const [mine, setMine] = useState<'all' | 'none' | 'have' | 'own'>('all');
  const [shown, setShown] = useState(PAGE);
  const [adding, setAdding] = useState(false);

  const found = useMemo(
    () =>
      findExercises(exercises, {
        words,
        ...(part ? { part } : {}),
        ...(category ? { category } : {}),
        ...(level ? { level } : {}),
        ...(mine === 'have' && training.have ? { have: training.have } : {}),
        ...(mine === 'own' ? { source: 'own' as const } : {}),
        ...(mine === 'none' ? { noEquipment: true } : {}),
      }),
    [exercises, words, part, category, level, mine, training.have],
  );
  useEffect(() => setShown(PAGE), [words, part, category, level, mine]);

  return (
    <>
      <div className="training-filters">
        <label className="training-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Find an exercise</span>
          <input className="crm-input" type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find an exercise, a muscle or equipment" />
        </label>
        <SelectInput aria-label="Kind of exercise" value={category} onChange={(v) => setCategory(v as ExerciseCategory | '')} choices={[{ value: '', label: 'Every kind' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]} />
        <SelectInput aria-label="Level" value={level} onChange={(v) => setLevel(v as ExerciseLevel | '')} choices={[{ value: '', label: 'Every level' }, ...Object.entries(LEVEL_LABELS).map(([value, label]) => ({ value, label }))]} />
        <SelectInput
          aria-label="Which exercises"
          value={mine}
          onChange={(v) => setMine(v as typeof mine)}
          choices={[
            { value: 'all', label: 'All exercises' },
            { value: 'none', label: 'No equipment' },
            ...(training.have ? [{ value: 'have', label: 'What I can do here' }] : []),
            { value: 'own', label: 'My own' },
          ]}
        />
        <button type="button" className="temple-btn temple-btn--outline" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add your own
        </button>
      </div>
      <div className="training-parts" role="group" aria-label="Body part">
        <button type="button" className="temple-chip temple-chip--glow" data-on={part === '' ? '' : undefined} aria-pressed={part === ''} onClick={() => setPart('')}>
          Everything
        </button>
        {BODY_PARTS.map((p) => (
          <button key={p} type="button" className="temple-chip temple-chip--glow" data-on={part === p ? '' : undefined} aria-pressed={part === p} onClick={() => setPart(p)}>
            {BODY_PART_LABELS[p]}
          </button>
        ))}
      </div>
      <p className="training-count" role="status">
        {found.length === 0 ? (exercises.length ? 'Nothing matches. Try fewer words or another body part.' : '') : `${found.length.toLocaleString()} ${found.length === 1 ? 'exercise' : 'exercises'}`}
      </p>
      <div className="training-library">
        {found.slice(0, shown).map((exercise) => (
          <ExerciseTile key={exercise.ref} exercise={exercise} onOpen={() => onOpen(exercise)} />
        ))}
      </div>
      {found.length > shown && (
        <div className="training-more">
          <button type="button" className="btn-modern-secondary" onClick={() => setShown((n) => n + PAGE)}>
            Show more ({(found.length - shown).toLocaleString()} left)
          </button>
        </div>
      )}
      <OwnExerciseDialog exercise={null} open={adding} onClose={() => setAdding(false)} />
    </>
  );
};

/** An exercise's picture (RepDB's): in the library loaded as it comes on screen, in an exercise's sheet at once. */
const Picture: React.FC<{ exercise: Exercise; pose?: string; className?: string; eager?: boolean }> = ({ exercise, pose, className, eager }) => {
  const [broken, setBroken] = useState(false);
  const which = pose ?? (exercise.poses.includes('main') ? 'main' : exercise.poses[exercise.poses.length - 1]);
  if (exercise.source !== 'repdb' || !which || broken)
    return (
      <span className={`${className ?? ''} training-picture training-picture--none`} aria-hidden="true">
        <Dumbbell size={22} />
      </span>
    );
  return <img className={`${className ?? ''} training-picture`} src={repdbPicture(exercise.ref.slice(6), which)} alt={`${exercise.name}${exercise.poses.length > 1 ? `, ${which === 'start' ? 'starting position' : 'end of the movement'}` : ''}`} loading={eager ? 'eager' : 'lazy'} decoding="async" width={512} height={512} onError={() => setBroken(true)} />;
};

const ExerciseTile: React.FC<{ exercise: Exercise; onOpen: () => void }> = ({ exercise, onOpen }) => {
  // The end pose is only fetched once someone points at the tile (700 tiles never load twice the pictures).
  const [woke, setWoke] = useState(false);
  return (
  <button type="button" className="temple-glass training-tile" onClick={onOpen} onPointerEnter={() => setWoke(true)} onFocus={() => setWoke(true)}>
    {twoPoses(exercise) ? <Poses exercise={exercise} mode="hover" withEnd={woke} className="training-tile__picture" /> : <Picture exercise={exercise} className="training-tile__picture" />}
    <span className="training-tile__name">{exercise.name}</span>
    <span className="training-tile__meta">
      {[exercise.primary.slice(0, 2).map(muscleLabel).join(', '), exercise.equipment ? equipmentLabel(exercise.equipment) : 'No equipment'].filter(Boolean).join(' · ')}
    </span>
    {exercise.source === 'own' && <span className="temple-chip training-tile__own">Yours</span>}
  </button>
  );
};

/** Whether RepDB drew an exercise in two poses (where it starts and where the movement ends). */
const twoPoses = (exercise: Exercise) => exercise.source === 'repdb' && exercise.poses.includes('start') && exercise.poses.includes('peak');

/**
 * An exercise's two poses in turn: the start, a soft fade to the end of the movement, and back, as RepDB's own README
 * suggests showing them. It's the two published pictures shown in the app, never a made file (an animation made from
 * them would be a derived dataset under RepDB's licence). Only opacity changes, on the compositor. "hover" moves only
 * while the pointer or the keyboard is on its tile; "loop" moves until paused. With Reduce Motion it doesn't move.
 */
const Poses: React.FC<{ exercise: Exercise; mode: 'hover' | 'loop'; withEnd?: boolean; paused?: boolean; className?: string; eager?: boolean }> = ({ exercise, mode, withEnd = true, paused, className, eager }) => {
  const [broken, setBroken] = useState(false);
  const id = exercise.ref.slice(6);
  if (broken) return <Picture exercise={exercise} pose="start" className={className} />;
  return (
    <span className={`${className ?? ''} training-poses`} data-mode={mode} data-paused={paused ? '' : undefined} role="img" aria-label={`${exercise.name}: the starting position and the end of the movement, shown in turn`}>
      <img className="training-picture" src={repdbPicture(id, 'start')} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" width={512} height={512} onError={() => setBroken(true)} />
      {withEnd && <img className="training-picture training-poses__end" src={repdbPicture(id, 'peak')} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" width={512} height={512} />}
    </span>
  );
};

// ---- One exercise -------------------------------------------------------------------------------------------------

export const ExerciseSheet: React.FC<{ exercise: Exercise | null; onOpen: (e: Exercise) => void; onClose: () => void }> = ({ exercise, onOpen, onClose }) => {
  const { exercises } = useExercises();
  const training = useTraining();
  const routines = useRoutines();
  const own = exercise?.source === 'own';
  const [editing, setEditing] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => setAdded(null), [exercise]);
  // The poses loop until paused; with Reduce Motion they're shown still, side by side.
  const [paused, setPaused] = useState(false);
  const still = prefersReducedMotion();
  const swaps = useMemo(() => (exercise ? swapsFor(exercise, exercises, training.have) : []), [exercise, exercises, training.have]);
  const shown = exercise ?? null;

  const addTo = (routineId: string) => {
    const routine = routines.find((r) => r.id === routineId);
    if (!routine || !shown) return;
    saveRoutine({
      ...routine,
      exercises: [...routine.exercises, { id: `${Date.now().toString(36)}-${shown.ref.slice(shown.ref.indexOf(':') + 1, 40)}`, exercise: shown.ref, sets: defaultSetsFor(shown), restSeconds: training.restSeconds, progression: shown.measure === 'reps' ? 'double' : 'none', ...(shown.measure === 'reps' ? { stepKg: 2.5 } : {}) }],
    });
    setAdded(routine.title);
  };

  return (
    <>
      <CrmDialog
        open={shown !== null && !editing}
        onOpenChange={(open) => !open && onClose()}
        title={shown?.name ?? ''}
        description={shown ? [CATEGORY_LABELS[shown.category], shown.level ? LEVEL_LABELS[shown.level] : '', shown.equipment ? equipmentLabel(shown.equipment) : 'No equipment', shown.unilateral ? 'One side at a time' : ''].filter(Boolean).join(' · ') : undefined}
        width={760}
        footer={
          <>
            {own && (
              <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => setEditing(true)}>
                <Pencil size={13} /> Edit
              </button>
            )}
            {routines.length > 0 && (
              <label className="training-add-to">
                <span className="sr-only">Add to a routine</span>
                <SelectInput value="" placeholder={added ? `Added to ${added}` : 'Add to a routine…'} onChange={addTo} choices={routines.map((r) => ({ value: r.id, label: r.title }))} />
              </label>
            )}
            <button type="button" className="btn-modern-primary" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        {shown && (
          <div className="training-sheet" data-wide="">
            {shown.source === 'repdb' && twoPoses(shown) && !still ? (
              <div className="training-sheet__moving">
                <Poses exercise={shown} mode="loop" paused={paused} className="training-sheet__picture" eager />
                <button type="button" className="btn-modern-secondary training-sheet__pause" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
                  {paused ? <Play size={13} /> : <Pause size={13} />} {paused ? 'Play' : 'Pause'}
                </button>
              </div>
            ) : (
              shown.source === 'repdb' &&
              shown.poses.length > 0 && (
                <div className="training-sheet__pictures" data-count={shown.poses.length}>
                  {shown.poses.map((pose) => (
                    <Picture key={pose} exercise={shown} pose={pose} className="training-sheet__picture" eager />
                  ))}
                </div>
              )
            )}
            {shown.description && <p className="training-sheet__about">{shown.description}</p>}
            {shown.link && (
              <a className="training-sheet__link" href={shown.link} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={13} /> Your link for it
              </a>
            )}
            <dl className="training-sheet__muscles">
              {shown.primary.length > 0 && (
                <div>
                  <dt>Works</dt>
                  <dd>{shown.primary.map(muscleLabel).join(', ')}</dd>
                </div>
              )}
              {shown.secondary.length > 0 && (
                <div>
                  <dt>Also</dt>
                  <dd>{shown.secondary.map(muscleLabel).join(', ')}</dd>
                </div>
              )}
              <div>
                <dt>Counted in</dt>
                <dd>{shown.measure === 'reps' ? 'Reps and weight' : shown.measure === 'time' ? 'Time' : 'Distance'}</dd>
              </div>
            </dl>
            {shown.instructions.length > 0 && (
              <>
                <h5 className="training-sheet__head">How to do it</h5>
                <ol className="training-sheet__steps">
                  {shown.instructions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </>
            )}
            {shown.tips.length > 0 && (
              <>
                <h5 className="training-sheet__head">Tips</h5>
                <ul className="training-sheet__tips">
                  {shown.tips.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </>
            )}
            {swaps.length > 0 && (
              <>
                <h5 className="training-sheet__head">
                  <SlidersHorizontal size={13} aria-hidden="true" /> Instead of it
                </h5>
                <div className="training-sheet__swaps">
                  {swaps.map((s) => (
                    <button key={s.ref} type="button" className="temple-chip training-swap" onClick={() => onOpen(s)}>
                      {s.name}
                      <span className="training-swap__eq">{s.equipment ? equipmentLabel(s.equipment) : 'No equipment'}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {shown.source === 'repdb' && <p className="training-sheet__small">Exercise data by RepDB (repdb.co). It’s information, not medical advice: see a doctor before starting something new if you’re unsure.</p>}
          </div>
        )}
      </CrmDialog>
      {own && shown && <OwnExerciseDialog exercise={shown} open={editing} onClose={() => setEditing(false)} onDeleted={onClose} />}
    </>
  );
};
