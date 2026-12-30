import React, { useEffect, useState } from 'react';
import { CrmDialog, DialogButtons, FormField, TextArea, TextInput } from '../crm/forms';
import { dateOf, dayKey } from '../../lib/temple/days';
import { EVENING_XP, MOODS, MORNING_XP, journalOf, saveEvening, saveMorning } from '../../lib/temple/journal';
import { useTemple } from '../../lib/temple/store';
import type { EveningReview, MorningPreview } from '../../lib/temple/record';
import { longDate } from './format';
import { DayCalendar } from './DayCalendar';
import { DayTraining } from './DayTraining';
import '../crm/crm.css';

/** Whether a day's preview or review has earned its XP already (it's once a day). */
const useEarned = (day: string, which: 'morning' | 'evening') => useTemple((s) => Boolean(s.days[day]?.entries[`review:${which}`]));

const forDay = (day: string) => (day === dayKey() ? 'today' : longDate(dateOf(day)));

/** Said when a form was filled in from a talk with the journal companion. */
const FROM_TALK = ' Filled in from your talk: check it, then save.';

/**
 * The morning preview: the one thing that matters, three things to get done, and how to feel. `draft` is what the
 * journal companion filled in from a talk (what it left empty keeps what was saved).
 */
export const MorningDialog: React.FC<{ day: string | null; draft?: Omit<MorningPreview, 'at'>; onClose: () => void }> = ({ day, draft, onClose }) => {
  const open = day !== null;
  const shown = day ?? dayKey();
  const earned = useEarned(shown, 'morning');
  const [focus, setFocus] = useState('');
  const [tasks, setTasks] = useState(['', '', '']);
  const [feel, setFeel] = useState('');

  useEffect(() => {
    if (!open) return;
    const m = journalOf(shown).morning;
    setFocus(draft?.focus || m?.focus || '');
    setTasks([0, 1, 2].map((i) => (draft?.tasks.length ? draft.tasks[i] : m?.tasks[i]) ?? ''));
    setFeel(draft?.feel || m?.feel || '');
  }, [open, shown, draft]);

  const ready = focus.trim() || tasks.some((t) => t.trim());
  const submit = () => {
    if (!ready) return;
    saveMorning(shown, { focus: focus.trim(), tasks: tasks.map((t) => t.trim()).filter(Boolean), feel: feel.trim() });
    onClose();
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Morning preview"
      description={`A minute to plan ${forDay(shown)}.${earned ? '' : ` +${MORNING_XP} XP, Spirit · Planning.`}${draft ? FROM_TALK : ''}`}
      onSubmit={submit}
      width={560}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save" disabled={!ready} />}
    >
      <DayCalendar day={day} label={`${shown === dayKey() ? 'Today' : 'That day'} in your calendar`} />
      <FormField label="The one thing that matters most" wide>
        <TextInput autoFocus value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={300} placeholder="Send the proposal to Nordlys" />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Three things to get done</span>
        <div className="temple-tasks-input">
          {tasks.map((t, i) => (
            <TextInput key={i} value={t} onChange={(e) => setTasks((now) => now.map((x, j) => (j === i ? e.target.value : x)))} maxLength={200} placeholder={`${i + 1}.`} aria-label={`Thing ${i + 1}`} />
          ))}
        </div>
      </div>
      <FormField label="How do you want to feel today?" wide>
        <TextInput value={feel} onChange={(e) => setFeel(e.target.value)} maxLength={200} placeholder="Calm and focused" />
      </FormField>
    </CrmDialog>
  );
};

/**
 * The evening review: what got done, what went well, what didn't, gratitude, and how the day was. `draft` is what
 * the journal companion filled in from a talk (what it left empty keeps what was saved).
 */
export const EveningDialog: React.FC<{ day: string | null; draft?: Omit<EveningReview, 'at'>; onClose: () => void }> = ({ day, draft, onClose }) => {
  const open = day !== null;
  const shown = day ?? dayKey();
  const earned = useEarned(shown, 'evening');
  const morning = useTemple((s) => s.journal[shown]?.morning);
  const [done, setDone] = useState<boolean[]>([]);
  const [wins, setWins] = useState('');
  const [misses, setMisses] = useState('');
  const [grateful, setGrateful] = useState('');
  const [mood, setMood] = useState(0);

  useEffect(() => {
    if (!open) return;
    const e = journalOf(shown).evening;
    setDone(draft?.done.some(Boolean) ? draft.done : (e?.done ?? []));
    setWins(draft?.wins || e?.wins || '');
    setMisses(draft?.misses || e?.misses || '');
    setGrateful(draft?.grateful || e?.grateful || '');
    setMood(draft?.mood || e?.mood || 0);
  }, [open, shown, draft]);

  const ready = wins.trim() || misses.trim() || grateful.trim() || mood > 0;
  const submit = () => {
    if (!ready) return;
    saveEvening(shown, { done: (morning?.tasks ?? []).map((_, i) => Boolean(done[i])), wins: wins.trim(), misses: misses.trim(), grateful: grateful.trim(), mood });
    onClose();
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Evening review"
      description={`Look back on ${forDay(shown)}.${earned ? '' : ` +${EVENING_XP} XP, Spirit · Planning.`}${draft ? FROM_TALK : ''}`}
      onSubmit={submit}
      width={600}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save" disabled={!ready} />}
    >
      <DayCalendar day={day} label={`What was on ${shown === dayKey() ? 'today' : 'that day'}`} />
      <DayTraining day={shown} label={`Training ${shown === dayKey() ? 'today' : 'that day'}`} />
      {morning && morning.tasks.length > 0 && (
        <div className="crm-form__field" data-wide="">
          <span className="crm-form__label">This morning’s three things</span>
          <div className="temple-checklist">
            {morning.tasks.map((t, i) => (
              <label key={i} className="temple-checklist__item">
                <input type="checkbox" checked={Boolean(done[i])} onChange={(e) => setDone((now) => morning.tasks.map((_, j) => (j === i ? e.target.checked : Boolean(now[j]))))} />
                {t}
              </label>
            ))}
          </div>
        </div>
      )}
      <FormField label="What went well?" wide>
        <TextArea autoFocus value={wins} onChange={(e) => setWins(e.target.value)} rows={3} maxLength={2000} />
      </FormField>
      <FormField label="What didn’t, and what would you do differently?" wide>
        <TextArea value={misses} onChange={(e) => setMisses(e.target.value)} rows={3} maxLength={2000} />
      </FormField>
      <FormField label="Something you’re grateful for" wide>
        <TextInput value={grateful} onChange={(e) => setGrateful(e.target.value)} maxLength={500} />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">How was today?</span>
        <div className="temple-days" role="group" aria-label="How was today?">
          {MOODS.slice(1).map((label, i) => (
            <button key={label} type="button" className="temple-days__day" aria-pressed={mood === i + 1} onClick={() => setMood(mood === i + 1 ? 0 : i + 1)}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </CrmDialog>
  );
};
