import React, { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { weekdayNames, weekStartDay } from '../../lib/region';
import { ATTRIBUTES, subLabel, type SubKey } from '../../lib/temple/attributes';
import { EVERY_DAY } from '../../lib/temple/habits';
import { QUEST_IDEAS, QUEST_REWARDS, TRACKS, trackOf } from '../../lib/temple/quests';
import type { QuestTrack, TempleGoal, TempleHabit, TempleQuest, TempleVice } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';
import { newTempleId, removeHabit, removeQuest, removeVice, saveHabit, saveQuest, saveVice } from '../../lib/temple/actions';
import '../crm/crm.css';

/** The quest and habit forms (the CRM's dialog parts, like every LiferOS form). */

const SUB_CHOICES = ATTRIBUTES.flatMap((a) => a.subs.map((s) => ({ value: s.key, label: subLabel(s.key) })));

/** Where a quest's XP fits best for what it counts. */
const SUB_FOR_TRACK: Partial<Record<QuestTrack, SubKey>> = {
  'card-done': 'dexterity.milestones',
  'crm-stage': 'dexterity.milestones',
  'crm-won': 'dexterity.output',
  'lead-converted': 'dexterity.milestones',
  'puzzle-solved': 'knowledge.academy',
  words: 'dexterity.output',
  'habit-done': 'endurance.streaks',
  'clean-day': 'endurance.resistance',
  ritual: 'spirit.stillness',
  'journal-words': 'spirit.journaling',
  review: 'spirit.planning',
  cards: 'knowledge.remembering',
  'world-words': 'dexterity.output',
  chapters: 'dexterity.output',
  activities: 'vitality.conditioning',
  'run-km': 'vitality.conditioning',
  'foot-km': 'vitality.conditioning',
  'ride-km': 'vitality.conditioning',
};

const REPEATS: { value: TempleQuest['repeat']; label: string }[] = [
  { value: 'none', label: 'Once' },
  { value: 'week', label: 'Every week' },
  { value: 'month', label: 'Every month' },
];

export const QuestDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void; quest: TempleQuest | null }> = ({ open, onOpenChange, quest }) => {
  const [title, setTitle] = useState('');
  const [sub, setSub] = useState<SubKey>('vitality.conditioning');
  const [track, setTrack] = useState<QuestTrack>('claim');
  const [target, setTarget] = useState('1');
  const [repeat, setRepeat] = useState<TempleQuest['repeat']>('none');
  const [xp, setXp] = useState(25);
  const [due, setDue] = useState('');
  const [goalId, setGoalId] = useState('');
  const items = useTemple((s) => s.items);
  const goals = useMemo(() => items.filter((i): i is TempleGoal => i.kind === 'goal' && i.status === 'active'), [items]);

  useEffect(() => {
    if (!open) return;
    setGoalId(quest?.goalId ?? '');
    setTitle(quest?.title ?? '');
    setSub(quest?.sub ?? 'vitality.conditioning');
    setTrack(quest?.track ?? 'claim');
    setTarget(String(quest?.target ?? 1));
    setRepeat(quest?.repeat ?? 'none');
    setXp(quest?.xp ?? 25);
    setDue(quest?.due ?? '');
  }, [open, quest]);

  const close = () => onOpenChange(false);
  const count = Math.max(1, Math.round(Number(target) || 1));
  const submit = () => {
    if (!title.trim()) return;
    saveQuest({
      kind: 'quest',
      id: quest?.id ?? newTempleId('quest'),
      title: title.trim(),
      sub,
      xp,
      target: count,
      repeat,
      track,
      ...(repeat === 'none' && due ? { due } : {}),
      // Saving an agent's suggestion takes it up, as changed: it starts now.
      createdAt: quest && !quest.suggested ? quest.createdAt : new Date().toISOString(),
      ...(quest?.doneAt ? { doneAt: quest.doneAt } : {}),
      ...(quest?.carried ? { carried: quest.carried } : {}),
      ...(goalId ? { goalId } : {}),
    });
    close();
  };
  const remove = async () => {
    if (!quest) return;
    if (await confirmAction({ title: 'Delete this quest?', description: `“${quest.title}” goes. XP it already gave stays.`, confirmLabel: 'Delete Quest' })) {
      removeQuest(quest.id);
      close();
    }
  };
  const pick = (idea: (typeof QUEST_IDEAS)[number]) => {
    setTitle(idea.title);
    setSub(idea.sub);
    setTrack(idea.track);
    setTarget(String(idea.target));
    setRepeat(idea.repeat);
    setXp(idea.xp);
  };
  const unit = trackOf(track).unit[1];

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={quest?.suggested ? 'Change and accept' : quest ? 'Edit quest' : 'New quest'}
      description={
        quest?.suggested
          ? `${quest.suggested.by} suggested it. Change what you like; it starts when you accept it.`
          : quest
            ? undefined
            : 'Something to do in real life. Claim it when it’s done, or let LiferOS count it for you.'
      }
      onSubmit={submit}
      width={600}
      footer={
        <>
          {quest && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={close} submitLabel={quest?.suggested ? 'Accept Quest' : quest ? 'Save' : 'Add Quest'} disabled={!title.trim()} />
        </>
      }
    >
      {!quest && (
        <div className="temple-ideas" data-wide="">
          <span className="crm-form__label">Ideas</span>
          <div className="temple-ideas__list">
            {QUEST_IDEAS.map((idea) => (
              <button key={idea.title} type="button" className="temple-idea" onClick={() => pick(idea)}>
                {idea.title}
              </button>
            ))}
          </div>
        </div>
      )}
      <FormField label="Quest" required wide>
        <TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Run 5 km" maxLength={120} />
      </FormField>
      <FormField label="How it counts" wide hint={track === 'claim' ? 'You press Claim when you’ve done it.' : 'LiferOS counts these by itself; the quest finishes when it reaches the number.'}>
        <SelectInput
          value={track}
          onChange={(v) => {
            const next = v as QuestTrack;
            setTrack(next);
            if (SUB_FOR_TRACK[next]) setSub(SUB_FOR_TRACK[next]!);
          }}
          choices={TRACKS.map((t) => ({ value: t.value, label: t.label }))}
        />
      </FormField>
      <FormField label={track === 'claim' ? 'How many times' : `How many ${unit}`}>
        <TextInput type="number" min={1} step={1} inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} />
      </FormField>
      <FormField label="Repeats">
        <SelectInput value={repeat} onChange={(v) => setRepeat(v as TempleQuest['repeat'])} choices={REPEATS} />
      </FormField>
      <FormField label="Grows">
        <SelectInput value={sub} onChange={(v) => setSub(v as SubKey)} choices={SUB_CHOICES} />
      </FormField>
      <FormField label="Reward">
        <SelectInput value={String(xp)} onChange={(v) => setXp(Number(v))} choices={QUEST_REWARDS.map((r) => ({ value: String(r.xp), label: `${r.label} · ${r.xp} XP` }))} />
      </FormField>
      {repeat === 'none' && (
        <FormField label="Last day" hint="Optional.">
          <TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </FormField>
      )}
      {(goals.length > 0 || goalId) && (
        <FormField label="Part of a goal" hint="Optional.">
          <SelectInput value={goalId} onChange={setGoalId} placeholder="No goal" choices={goals.map((g) => ({ value: g.id, label: g.title }))} />
        </FormField>
      )}
    </CrmDialog>
  );
};

const HABIT_REWARDS = [
  { xp: 5, label: 'Small' },
  { xp: 10, label: 'Medium' },
  { xp: 20, label: 'Large' },
];

/** A habit (things to do on set days) or something to stay away from. */
export const HabitDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: 'habit' | 'vice';
  item: TempleHabit | TempleVice | null;
}> = ({ open, onOpenChange, kind, item }) => {
  const habit = item?.kind === 'habit' ? item : null;
  const [title, setTitle] = useState('');
  const [sub, setSub] = useState<SubKey>('vitality.fuel');
  const [days, setDays] = useState<number[]>(EVERY_DAY);
  const [xp, setXp] = useState(10);

  useEffect(() => {
    if (!open) return;
    setTitle(item?.title ?? '');
    setSub(habit?.sub ?? 'vitality.fuel');
    setDays(habit?.days ?? EVERY_DAY);
    setXp(habit?.xp ?? 10);
  }, [open, item, habit]);

  const close = () => onOpenChange(false);
  const createdAt = item?.createdAt ?? new Date().toISOString();
  const submit = () => {
    if (!title.trim() || (kind === 'habit' && !days.length)) return;
    if (kind === 'habit') {
      saveHabit({ kind: 'habit', id: item?.id ?? newTempleId('habit'), title: title.trim(), sub, xp, days: [...days].sort(), createdAt, log: habit?.log ?? { from: '', days: '' }, best: habit?.best ?? 0 });
    } else {
      const vice = item?.kind === 'vice' ? item : null;
      saveVice({ kind: 'vice', id: item?.id ?? newTempleId('vice'), title: title.trim(), createdAt, log: vice?.log ?? { from: '', days: '' }, best: vice?.best ?? 0 });
    }
    close();
  };
  const remove = async () => {
    if (!item) return;
    const what = kind === 'habit' ? 'habit' : 'thing to avoid';
    if (await confirmAction({ title: `Delete this ${what}?`, description: `“${item.title}” and its record of days go. XP it already gave stays.`, confirmLabel: 'Delete' })) {
      if (kind === 'habit') removeHabit(item.id);
      else removeVice(item.id);
      close();
    }
  };

  // Weekdays in the person's own week order.
  const names = weekdayNames('short');
  const order = Array.from({ length: 7 }, (_, i) => (weekStartDay() + i) % 7);
  const toggle = (d: number) => setDays((now) => (now.includes(d) ? now.filter((x) => x !== d) : [...now, d]));

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={kind === 'habit' ? (item ? 'Edit habit' : 'New habit') : item ? 'Edit thing to avoid' : 'Something to stay away from'}
      description={
        kind === 'habit'
          ? 'Something you do on set days. Each day in a row is worth more, and coming back after a miss counts too.'
          : 'Mark each day you stayed clear of it. Clean days in a row are worth more, toward Endurance.'
      }
      onSubmit={submit}
      width={560}
      footer={
        <>
          {item && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={close} submitLabel={item ? 'Save' : kind === 'habit' ? 'Add Habit' : 'Add'} disabled={!title.trim() || (kind === 'habit' && !days.length)} />
        </>
      }
    >
      <FormField label={kind === 'habit' ? 'Habit' : 'What you’re staying away from'} required wide>
        <TextInput
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === 'habit' ? 'Drink 2 litres of water' : 'Scrolling social media at night'}
          maxLength={100}
        />
      </FormField>
      {kind === 'habit' && (
        <>
          <div className="crm-form__field" data-wide="">
            <span className="crm-form__label">Days</span>
            <div className="temple-days" role="group" aria-label="Days it’s due">
              {order.map((d, i) => (
                <button key={d} type="button" className="temple-days__day" aria-pressed={days.includes(d)} onClick={() => toggle(d)}>
                  {names[i]}
                </button>
              ))}
            </div>
            {!days.length && <span className="crm-form__hint">Pick at least one day.</span>}
          </div>
          <FormField label="Grows">
            <SelectInput value={sub} onChange={(v) => setSub(v as SubKey)} choices={SUB_CHOICES} />
          </FormField>
          <FormField label="Reward each day">
            <SelectInput value={String(xp)} onChange={(v) => setXp(Number(v))} choices={HABIT_REWARDS.map((r) => ({ value: String(r.xp), label: `${r.label} · ${r.xp} XP` }))} />
          </FormField>
        </>
      )}
    </CrmDialog>
  );
};
