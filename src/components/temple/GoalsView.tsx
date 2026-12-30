import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { Check, Flag, Pencil, Plus, RotateCcw, Trash2, Trophy } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { prefersReducedMotion } from '../../lib/motion';
import { ATTRIBUTES, attributeColor, attributeOfSub, subLabel, subOf, type SubKey } from '../../lib/temple/attributes';
import { dateOf } from '../../lib/temple/days';
import { GOAL_DONE_XP, GOAL_SET_XP, GOAL_STEP_XP, achieveGoal, dropGoal, goalProgress, reopenGoal, saveGoal, toggleStep } from '../../lib/temple/goals';
import { unitOf } from '../../lib/temple/quests';
import type { TempleDay, TempleGoal, TempleQuest } from '../../lib/temple/record';
import { newTempleId } from '../../lib/temple/actions';
import { deleteItem } from '../../lib/temple/store';
import { AttributeIcon } from './AttributeIcon';
import { shortDate } from './format';
import { GoalTargetFields } from './GoalTarget';
import { cleanTarget, targetBestWords, targetWords, type GoalTarget } from '../../lib/training/progress';
import { useWorkouts } from '../../lib/training/workoutStore';
import { useTraining } from '../../lib/training/actions';
import '../crm/crm.css';

const CONFETTI = ['#a78bfa', '#f472d0', '#67e8f9', '#fbbf24'];
const SUB_CHOICES = ATTRIBUTES.flatMap((a) => a.subs.map((s) => ({ value: s.key, label: subLabel(s.key) })));

const GOAL_IDEAS: { title: string; sub: SubKey; steps: string[] }[] = [
  { title: 'Run a half marathon', sub: 'vitality.conditioning', steps: ['Run 5 km without stopping', 'Run 10 km', 'Run 15 km', 'Sign up for a race'] },
  { title: 'Close three new clients this quarter', sub: 'dexterity.output', steps: ['List 30 companies to approach', 'Book 10 calls', 'Send 5 proposals'] },
  { title: 'Learn the basics of a language', sub: 'knowledge.academy', steps: ['Practise every day for a week', 'Finish the first unit of a course', 'Hold a short conversation'] },
  { title: 'Meditate every day for a month', sub: 'spirit.stillness', steps: ['First week', 'Second week', 'Third week', 'Fourth week'] },
];

/** Goals: what the person works toward, its steps, its quests, and how far along it is. */
export const GoalsView: React.FC<{ goals: TempleGoal[]; quests: TempleQuest[]; days: Record<string, TempleDay>; today: string }> = ({ goals, quests, days, today }) => {
  const [dialog, setDialog] = useState<{ goal: TempleGoal | null; idea?: (typeof GOAL_IDEAS)[number] } | null>(null);
  const active = goals.filter((g) => g.status === 'active').sort((a, b) => (a.by ?? '9999').localeCompare(b.by ?? '9999'));
  const finished = goals.filter((g) => g.status !== 'active').sort((a, b) => (b.doneAt ?? b.createdAt).localeCompare(a.doneAt ?? a.createdAt));

  return (
    <section className="temple-goals" aria-labelledby="temple-goals-title">
      <header className="temple-quests__head">
        <div>
          <h3 id="temple-goals-title" className="temple-quests__title">
            Goals
          </h3>
          <p className="temple-quests__sub">
            What you’re working toward, why, and the steps to get there. Quests can belong to a goal. Setting one with a why and a date earns {GOAL_SET_XP} XP; each step {GOAL_STEP_XP}; reaching it {GOAL_DONE_XP}.
          </p>
        </div>
        <button type="button" className="temple-btn temple-btn--outline" onClick={() => setDialog({ goal: null })}>
          <Plus size={14} /> New goal
        </button>
      </header>

      {active.length === 0 ? (
        <div className="temple-glass temple-ideas-card">
          <p className="temple-ideas-card__lead">
            <Flag size={15} aria-hidden="true" /> No goals yet. Start from one of these, or set your own.
          </p>
          <div className="temple-ideas__list">
            {GOAL_IDEAS.map((idea) => (
              <button key={idea.title} type="button" className="temple-idea" onClick={() => setDialog({ goal: null, idea })}>
                <AttributeIcon attribute={attributeOfSub(idea.sub)} size={13} /> {idea.title}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="temple-goal-grid">
          {active.map((goal) => (
            <GoalCard key={goal.id} goal={goal} quests={quests} days={days} today={today} onEdit={() => setDialog({ goal })} />
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <div className="temple-goals__finished">
          <h4 className="temple-panel__title">Reached and put aside</h4>
          <ul>
            {finished.map((goal) => (
              <li key={goal.id} className="temple-glass temple-goal-done" style={{ '--attr': attributeColor(attributeOfSub(goal.sub)) } as React.CSSProperties}>
                {goal.status === 'done' ? <Trophy size={15} color="var(--attr)" aria-hidden="true" /> : <Flag size={15} aria-hidden="true" />}
                <span className="temple-goal-done__title">{goal.title}</span>
                <span className="temple-goal-done__when">{goal.status === 'done' && goal.doneAt ? `Reached ${shortDate(new Date(goal.doneAt))}` : 'Put aside'}</span>
                <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => reopenGoal(goal)}>
                  <RotateCcw size={12} /> Work on it again
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <GoalDialog open={dialog !== null} goal={dialog?.goal ?? null} idea={dialog?.idea} onClose={() => setDialog(null)} />
    </section>
  );
};

const GoalCard: React.FC<{ goal: TempleGoal; quests: TempleQuest[]; days: Record<string, TempleDay>; today: string; onEdit: () => void }> = ({ goal, quests, days, today, onEdit }) => {
  const [step, setStep] = useState('');
  const progress = goalProgress(goal, quests, days, today);
  const attribute = attributeOfSub(goal.sub);
  const workouts = useWorkouts((s) => s.workouts);
  const { unit } = useTraining();
  const best = goal.target ? targetBestWords(goal.target, workouts, unit) : null;
  const addStep = () => {
    if (!step.trim()) return;
    saveGoal({ ...goal, steps: [...goal.steps, { id: newTempleId('step'), text: step.trim().slice(0, 200) }] });
    setStep('');
  };
  const reach = async () => {
    if (progress.share < 1 && !(await confirmAction({ title: 'Reached this goal?', description: `Not every step is ticked yet. Mark “${goal.title}” as reached anyway? (+${GOAL_DONE_XP} XP)`, confirmLabel: 'Reached It' }))) return;
    if (!prefersReducedMotion()) confetti({ particleCount: 140, spread: 90, origin: { y: 0.6 }, colors: CONFETTI });
    achieveGoal(goal);
  };
  return (
    <article className="temple-glass temple-goal" style={{ '--attr': attributeColor(attribute) } as React.CSSProperties}>
      <div className="temple-quest__top">
        <span className="temple-quest__icon">
          <AttributeIcon attribute={attribute} size={18} />
        </span>
        <span className="temple-quest__attr">{subOf(goal.sub).label}</span>
        <button type="button" className="icon-btn temple-quest__edit" onClick={onEdit} aria-label={`Edit ${goal.title}`} title="Edit">
          <Pencil size={13} />
        </button>
      </div>
      <h4 className="temple-goal__title">{goal.title}</h4>
      {goal.why && <p className="temple-goal__why">{goal.why}</p>}
      <p className="temple-quest__line">
        {goal.by
          ? progress.daysLeft! >= 0
            ? `By ${shortDate(dateOf(goal.by))} · ${progress.daysLeft === 0 ? 'today' : `${progress.daysLeft} ${progress.daysLeft === 1 ? 'day' : 'days'} left`}`
            : `Was due ${shortDate(dateOf(goal.by))}`
          : 'No date set'}
      </p>
      {goal.target && (
        <p className="temple-quest__line temple-goal__target">
          Reached by itself: {targetWords(goal.target, unit)}
          {best ? ` · ${best}` : ''}
        </p>
      )}
      <div className="temple-quest__progress">
        <div className="temple-meter temple-meter--attr" role="progressbar" aria-label={`${goal.title}: how far along`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.share * 100)}>
          <span style={{ width: `${progress.share * 100}%` }} />
        </div>
        <span className="tabular">
          {progress.steps ? `${progress.stepsDone} of ${progress.steps} steps` : 'No steps yet'}
          {progress.quests.length ? ` · ${progress.quests.length} ${progress.quests.length === 1 ? 'quest' : 'quests'}` : ''}
        </span>
      </div>

      {goal.steps.length > 0 && (
        <ul className="temple-steps">
          {goal.steps.map((s) => (
            <li key={s.id}>
              <button type="button" className="temple-step" aria-pressed={Boolean(s.doneAt)} onClick={() => toggleStep(goal, s.id)}>
                <span className="temple-step__box" aria-hidden="true">
                  {s.doneAt && <Check size={11} />}
                </span>
                <span>{s.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="temple-step-add"
        onSubmit={(e) => {
          e.preventDefault();
          addStep();
        }}
      >
        <input className="crm-input" value={step} onChange={(e) => setStep(e.target.value)} placeholder="Add a step" aria-label="Add a step" maxLength={200} />
        {step.trim() && (
          <button type="submit" className="btn-modern-secondary temple-small-btn">
            Add
          </button>
        )}
      </form>

      {progress.quests.length > 0 && (
        <ul className="temple-goal__quests" aria-label="Its quests">
          {progress.quests.map(({ quest, progress: p }) => (
            <li key={quest.id} data-done={p.done ? '' : undefined}>
              {p.done ? <Check size={12} aria-hidden="true" /> : <span className="temple-goal__bullet" aria-hidden="true" />}
              <span>{quest.title}</span>
              <span className="tabular">
                {p.done ? (quest.repeat === 'none' ? 'Done' : 'Done for now') : `${Math.min(p.count, quest.target).toLocaleString()} of ${quest.target.toLocaleString()} ${unitOf(quest, quest.target)}`}
              </span>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="temple-btn" onClick={() => void reach()}>
        <Trophy size={14} aria-hidden="true" /> Reached it · +{GOAL_DONE_XP} XP
      </button>
    </article>
  );
};

const GoalDialog: React.FC<{ open: boolean; goal: TempleGoal | null; idea?: (typeof GOAL_IDEAS)[number]; onClose: () => void }> = ({ open, goal, idea, onClose }) => {
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [by, setBy] = useState('');
  const [sub, setSub] = useState<SubKey>('dexterity.output');
  const [steps, setSteps] = useState('');
  const [target, setTarget] = useState<GoalTarget | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setTarget(goal?.target);
    setTitle(goal?.title ?? idea?.title ?? '');
    setWhy(goal?.why ?? '');
    setBy(goal?.by ?? '');
    setSub(goal?.sub ?? idea?.sub ?? 'dexterity.output');
    setSteps(idea?.steps.join('\n') ?? '');
  }, [open, goal, idea]);

  const submit = () => {
    if (!title.trim()) return;
    const added = steps
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50)
      .map((text) => ({ id: newTempleId('step'), text: text.slice(0, 200) }));
    saveGoal({
      kind: 'goal',
      id: goal?.id ?? newTempleId('goal'),
      title: title.trim(),
      why: why.trim(),
      ...(by ? { by } : {}),
      sub,
      steps: [...(goal?.steps ?? []), ...added],
      ...(cleanTarget(target) ? { target: cleanTarget(target) } : {}),
      status: goal?.status ?? 'active',
      createdAt: goal?.createdAt ?? new Date().toISOString(),
      ...(goal?.doneAt ? { doneAt: goal.doneAt } : {}),
    });
    onClose();
  };
  const remove = async () => {
    if (!goal) return;
    if (await confirmAction({ title: 'Delete this goal?', description: `“${goal.title}” and its steps go. Its quests stay. XP it already gave stays.`, confirmLabel: 'Delete Goal' })) {
      deleteItem(goal.id);
      onClose();
    }
  };
  const putAside = () => {
    if (!goal) return;
    dropGoal(goal);
    onClose();
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={goal ? 'Edit goal' : 'New goal'}
      description={goal ? undefined : `What you want, why it matters, and by when. With a why and a date it earns ${GOAL_SET_XP} XP for Spirit · Planning.`}
      onSubmit={submit}
      width={600}
      footer={
        <>
          {goal && (
            <>
              <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
                <Trash2 size={13} /> Delete
              </button>
              <button type="button" className="btn-modern-ghost" onClick={putAside}>
                Put aside
              </button>
            </>
          )}
          <DialogButtons onCancel={onClose} submitLabel={goal ? 'Save' : 'Set Goal'} disabled={!title.trim()} />
        </>
      }
    >
      <FormField label="Goal" required wide>
        <TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Run a half marathon" />
      </FormField>
      <FormField label="Why it matters" wide>
        <TextArea value={why} onChange={(e) => setWhy(e.target.value)} rows={3} maxLength={1000} placeholder="So I have the energy to keep up with my kids" />
      </FormField>
      <FormField label="By when">
        <TextInput type="date" value={by} onChange={(e) => setBy(e.target.value)} />
      </FormField>
      <FormField label="Grows">
        <SelectInput value={sub} onChange={(v) => setSub(v as SubKey)} choices={SUB_CHOICES} />
      </FormField>
      <FormField label={goal ? 'Add steps' : 'Steps'} hint="One per line. You can add more on the goal itself." wide>
        <TextArea value={steps} onChange={(e) => setSteps(e.target.value)} rows={4} />
      </FormField>
      <GoalTargetFields target={target} onChange={setTarget} />
    </CrmDialog>
  );
};
