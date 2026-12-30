import React from 'react';
import { BatteryCharging, Check, Layers, NotebookPen, Sunrise, Sunset, Wind } from 'lucide-react';
import { countWords, MOODS } from '../../lib/temple/journal';
import { openRitual, useRitual } from '../../lib/temple/ritual';
import type { JournalDay, TempleBody, TempleDay } from '../../lib/temple/record';
import { dayKey } from '../../lib/temple/days';
import { energyOf } from '../../lib/temple/energy';
import { bodyItemId, useHealth } from '../../lib/temple/healthStore';
import { bodyFactsFrom } from '../../lib/temple/health';
import { trainedDrains } from '../../lib/temple/body';
import { useTemple } from '../../lib/temple/store';
import { useWorkouts } from '../../lib/training/workoutStore';

/**
 * Today at a glance, each a door: a ritual, the morning preview, the evening
 * review, the journal, the flashcards due, and the body (Energy and steps from
 * the phone).
 */
export const TodayStrip: React.FC<{
  day: TempleDay | undefined;
  journal: JournalDay | undefined;
  cardsDue: number;
  hasDecks: boolean;
  onMorning: () => void;
  onEvening: () => void;
  onJournal: () => void;
  onCards: () => void;
  onBody: () => void;
}> = ({ day, journal, cardsDue, hasDecks, onMorning, onEvening, onJournal, onCards, onBody }) => {
  const health = useHealth((s) => s.days);
  const today = health[dayKey()];
  const given = useTemple((s) => s.items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(s.personId ?? '')));
  const workouts = useWorkouts((s) => s.workouts);
  const energy = today ? energyOf(health, today.day, new Date(), trainedDrains(workouts, bodyFactsFrom(given, health), today.day)).now : null;
  const bodyLine = energy !== null ? `Energy ${energy}${today?.steps !== undefined ? ` · ${today.steps.toLocaleString()} steps` : ''}` : today?.steps !== undefined ? `${today.steps.toLocaleString()} steps today` : Object.keys(health).length ? 'Nothing from your phone today yet' : 'Bring in your phone’s health';
  const { running } = useRitual();
  const ritualMinutes = Object.values(day?.entries ?? {})
    .filter((e) => e.kind === 'ritual')
    .reduce((n, e) => n + (e.amount ?? 0), 0);
  const words = countWords(journal?.text ?? '');
  const ritualLine = running && !running.finishedAt ? (running.pausedAt ? 'Paused' : 'Running now') : ritualMinutes ? `${ritualMinutes} min today` : 'Breathwork, meditation, quiet';

  return (
    <section className="temple-today" aria-label="Today">
      <TodayCard icon={<Wind size={17} />} tone="var(--attr-spirit)" title="Ritual" line={ritualLine} done={ritualMinutes > 0} onClick={openRitual} action={running && !running.finishedAt ? 'Back to it' : 'Start'} />
      <TodayCard
        icon={<Sunrise size={17} />}
        tone="var(--attr-spirit)"
        title="Morning preview"
        line={journal?.morning ? journal.morning.focus || `${journal.morning.tasks.length} things planned` : 'Plan the day'}
        done={Boolean(journal?.morning)}
        onClick={onMorning}
        action={journal?.morning ? 'Edit' : 'Plan'}
      />
      <TodayCard
        icon={<Sunset size={17} />}
        tone="var(--attr-spirit)"
        title="Evening review"
        line={journal?.evening ? (journal.evening.mood ? `A ${MOODS[journal.evening.mood].toLowerCase()} day` : 'Reviewed') : 'Look back on today'}
        done={Boolean(journal?.evening)}
        onClick={onEvening}
        action={journal?.evening ? 'Edit' : 'Review'}
      />
      <TodayCard icon={<NotebookPen size={17} />} tone="var(--attr-spirit)" title="Journal" line={words ? `${words.toLocaleString()} words today` : 'Write it out'} done={words > 0} onClick={onJournal} action="Write" />
      <TodayCard
        icon={<Layers size={17} />}
        tone="var(--attr-knowledge)"
        title="Flashcards"
        line={hasDecks ? (cardsDue ? `${cardsDue.toLocaleString()} to review` : 'All caught up') : 'Make your first deck'}
        done={hasDecks && cardsDue === 0}
        onClick={onCards}
        action={cardsDue ? 'Review' : 'Open'}
      />
      <TodayCard icon={<BatteryCharging size={17} />} tone="var(--attr-vitality)" title="Body" line={bodyLine} done={false} onClick={onBody} action={Object.keys(health).length ? 'See' : 'Connect'} />
    </section>
  );
};

const TodayCard: React.FC<{ icon: React.ReactNode; tone: string; title: string; line: string; done: boolean; action: string; onClick: () => void }> = ({ icon, tone, title, line, done, action, onClick }) => (
  <button type="button" className="temple-glass temple-today__card" style={{ '--attr': tone } as React.CSSProperties} onClick={onClick} data-done={done ? '' : undefined}>
    <span className="temple-today__icon" aria-hidden="true">
      {done ? <Check size={16} /> : icon}
    </span>
    <span className="temple-today__text">
      <span className="temple-today__title">{title}</span>
      <span className="temple-today__line">{line}</span>
    </span>
    <span className="temple-today__action">{action}</span>
  </button>
);
