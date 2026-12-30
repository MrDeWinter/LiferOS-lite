import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Mic, Sunrise, Sunset } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import { JOURNAL_PROMPTS, JOURNAL_WORDS_PER_XP, MOODS, countWords, flushJournalWords, noteJournalWords, writeJournal } from '../../lib/temple/journal';
import { fetchJournalDay, useTemple } from '../../lib/temple/store';
import { JOURNAL_MAX_CHARS, type EveningReview, type MorningPreview } from '../../lib/temple/record';
import { companionReady, createTalk, useCompanion, type CompanionChoice, type CompanionMode, type Talk } from '../../lib/temple/companion';
import { CompanionFootnote, CompanionQuestions, TalkPanel, useTalkState } from './JournalCompanion';
import { dayWords, longDate, plural } from './format';

/**
 * The journal: one private page a day, with that day's morning preview and
 * evening review beside it. What the person types saves as they pause, and
 * earns Spirit · Journaling (pasted text doesn't). With the journal companion
 * on (Settings → The Temple), today's page can be talked through, planned or
 * reviewed by voice, and the companion suggests questions to write about.
 */
export const JournalView: React.FC<{
  onMorning: (day: string, draft?: Omit<MorningPreview, 'at'>) => void;
  onEvening: (day: string, draft?: Omit<EveningReview, 'at'>) => void;
}> = ({ onMorning, onEvening }) => {
  const today = dayKey();
  const [day, setDay] = useState(today);
  const journal = useTemple((s) => s.journal);
  const page = journal[day];
  const { me } = usePeople();
  const companion = useCompanion(me.id);
  const canTalk = companionReady(companion) && day === today;
  const [talk, setTalk] = useState<{ talk: Talk; mode: CompanionMode } | null>(null);
  const talkState = useTalkState(talk?.talk ?? null);

  // A talk ends when the journal closes.
  useEffect(() => () => talk?.talk.stop(), [talk]);
  // A talk that ended well closes by itself (one with something to say stays until it's closed).
  useEffect(() => {
    if (talk && talkState.phase === 'ended' && !talkState.problem && !talkState.notice) setTalk(null);
  }, [talk, talkState.phase, talkState.problem, talkState.notice]);

  const startTalk = (mode: CompanionMode) => {
    talk?.talk.stop();
    const next = createTalk({
      choice: companion,
      mode,
      day: today,
      personName: me.name,
      onFilled: (draft) => (draft.kind === 'morning' ? onMorning(draft.day, draft.value) : onEvening(draft.day, draft.value)),
    });
    setTalk({ talk: next, mode });
    void next.start();
  };
  const talking = Boolean(talk && talkState.phase !== 'ended' && talkState.phase !== 'failed');
  const xpToday = useTemple((s) =>
    Object.values(s.days[today]?.entries ?? {})
      .filter((e) => e.kind === 'journal-words')
      .reduce((n, e) => n + (e.xp['spirit.journaling'] ?? 0), 0),
  );

  // Older days are read when opened.
  useEffect(() => {
    void fetchJournalDay(day);
  }, [day]);

  return (
    <div className="temple-journal">
      <header className="temple-glass temple-journal__bar">
        <div className="temple-journal__nav">
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, -1))} aria-label="The day before" title="The day before">
            <ChevronLeft size={16} />
          </button>
          <h3 className="temple-journal__day">{day === today ? `Today, ${longDate(dateOf(day))}` : dayWords(day, today)}</h3>
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label="The day after" title="The day after">
            <ChevronRight size={16} />
          </button>
          {day !== today && (
            <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => setDay(today)}>
              Today
            </button>
          )}
        </div>
        <div className="temple-journal__strip" role="group" aria-label="The last two weeks">
          {Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => {
            const j = journal[d];
            const written = Boolean(j?.text.trim());
            return (
              <button
                key={d}
                type="button"
                className="temple-journal__dot"
                data-written={written ? '' : undefined}
                data-reviewed={j?.morning || j?.evening ? '' : undefined}
                aria-current={d === day ? 'date' : undefined}
                onClick={() => setDay(d)}
                title={`${longDate(dateOf(d))}${written ? ', written' : ''}${j?.morning ? ', planned' : ''}${j?.evening ? ', reviewed' : ''}`}
              >
                <span aria-hidden="true">{dateOf(d).getDate()}</span>
              </button>
            );
          })}
        </div>
        <span className="temple-journal__xp tabular">+{xpToday} XP today from writing</span>
      </header>

      <div className="temple-journal__reviews">
        <ReviewCard
          icon={<Sunrise size={16} aria-hidden="true" />}
          title="Morning preview"
          empty="Plan the day: the one thing that matters, and three to get done."
          action={page?.morning ? 'Edit' : 'Plan the day'}
          onAction={() => onMorning(day)}
          onTalk={canTalk && !talking ? () => startTalk('plan') : undefined}
        >
          {page?.morning && (
            <>
              {page.morning.focus && <p className="temple-review__focus">{page.morning.focus}</p>}
              {page.morning.tasks.length > 0 && (
                <ol className="temple-review__tasks">
                  {page.morning.tasks.map((t, i) => (
                    <li key={i} data-done={page.evening?.done[i] ? '' : undefined}>
                      {t}
                    </li>
                  ))}
                </ol>
              )}
              {page.morning.feel && <p className="temple-review__muted">Wanting to feel: {page.morning.feel}</p>}
            </>
          )}
        </ReviewCard>
        <ReviewCard
          icon={<Sunset size={16} aria-hidden="true" />}
          title="Evening review"
          empty="Look back: what went well, what didn’t, and what you’re grateful for."
          action={page?.evening ? 'Edit' : 'Review the day'}
          onAction={() => onEvening(day)}
          onTalk={canTalk && !talking ? () => startTalk('review') : undefined}
        >
          {page?.evening && (
            <>
              {page.evening.mood > 0 && <p className="temple-review__focus">A {MOODS[page.evening.mood].toLowerCase()} day</p>}
              {page.evening.wins && <p className="temple-review__text"><strong>Went well:</strong> {page.evening.wins}</p>}
              {page.evening.misses && <p className="temple-review__text"><strong>Didn’t:</strong> {page.evening.misses}</p>}
              {page.evening.grateful && <p className="temple-review__text"><strong>Grateful for:</strong> {page.evening.grateful}</p>}
            </>
          )}
        </ReviewCard>
      </div>

      {talk && <TalkPanel talk={talk.talk} mode={talk.mode} agentName={companion.agent?.name ?? 'the companion'} onClose={() => setTalk(null)} />}

      <JournalPage
        key={day}
        day={day}
        saved={page?.text ?? ''}
        talking={talking && day === today}
        companion={canTalk ? companion : null}
        footnote={<CompanionFootnote choice={companion} />}
        personName={me.name}
        onTalk={canTalk && !talking ? () => startTalk('talk') : undefined}
      />
    </div>
  );
};

const ReviewCard: React.FC<{ icon: React.ReactNode; title: string; empty: string; action: string; onAction: () => void; onTalk?: () => void; children: React.ReactNode }> = ({ icon, title, empty, action, onAction, onTalk, children }) => {
  const filled = React.Children.toArray(children).some(Boolean);
  return (
    <section className="temple-glass temple-review" aria-label={title}>
      <header className="temple-review__head">
        <span className="temple-review__title">
          {icon} {title}
        </span>
        <span className="temple-review__actions">
          {onTalk && (
            <button type="button" className="btn-modern-ghost temple-small-btn" onClick={onTalk} title={`${title} by talking it through with your journal companion`}>
              <Mic size={13} aria-hidden="true" /> Talk
            </button>
          )}
          <button type="button" className="btn-modern-secondary temple-small-btn" onClick={onAction}>
            {action}
          </button>
        </span>
      </header>
      {filled ? children : <p className="temple-review__muted">{empty}</p>}
    </section>
  );
};

/**
 * The day's page: saves as the person pauses; words typed count toward today. While a talk writes on it, it's read
 * only (what's said lands at its end).
 */
const JournalPage: React.FC<{
  day: string;
  saved: string;
  talking: boolean;
  /** The companion, when it can be asked here (today's page, switched on). */
  companion: CompanionChoice | null;
  footnote: React.ReactNode;
  personName: string;
  onTalk?: () => void;
}> = ({ day, saved, talking, companion, footnote, personName, onTalk }) => {
  const [text, setText] = useState(saved);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const typing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState<'saved' | 'saving'>('saved');

  // Written in another window, by a talk, or arriving from the account, while this one isn't being typed in.
  useEffect(() => {
    if (!typing.current && saved !== text) setText(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  // A talk is starting: what's being typed is saved first, so the talk adds to it.
  useEffect(() => {
    if (!talking || !timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    typing.current = false;
    writeJournal(day, areaRef.current?.value ?? text);
    setState('saved');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [talking]);

  // Saved on the way out (another day, another tab).
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        writeJournal(day, areaRef.current?.value ?? '');
      }
      flushJournalWords();
    },
    [day],
  );

  // The page grows with what's written.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(320, el.scrollHeight)}px`;
  }, [text]);

  const change = (next: string) => {
    noteJournalWords(countWords(next) - countWords(text));
    setText(next);
    typing.current = true;
    setState('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      typing.current = false;
      writeJournal(day, next);
      setState('saved');
    }, 700);
  };

  const prompt = (p: string) => {
    const next = `${text}${text && !text.endsWith('\n') ? '\n\n' : ''}${p}\n`;
    setText(next);
    writeJournal(day, next);
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  };

  const words = countWords(text);
  return (
    <section className="temple-glass temple-journal__page" aria-label="Journal page">
      <div className="temple-journal__prompts">
        {onTalk && (
          <button type="button" className="temple-idea temple-idea--talk" onClick={onTalk}>
            <Mic size={12} aria-hidden="true" /> Talk it through
          </button>
        )}
        {companion && <CompanionQuestions choice={companion} personName={personName} onPick={prompt} />}
        {JOURNAL_PROMPTS.map((p) => (
          <button key={p} type="button" className="temple-idea" onClick={() => prompt(p)}>
            {p}
          </button>
        ))}
      </div>
      <textarea
        ref={areaRef}
        className="temple-journal__text"
        value={text}
        onChange={(e) => change(e.target.value)}
        placeholder="Write whatever’s on your mind."
        maxLength={JOURNAL_MAX_CHARS}
        aria-label="Your journal"
        readOnly={talking}
        title={talking ? 'The page fills in as you talk. Edit it when the talk is done.' : undefined}
        spellCheck
      />
      <footer className="temple-journal__foot">
        <span>
          <Lock size={12} aria-hidden="true" /> {footnote}
        </span>
        <span className="tabular">
          {plural(words, 'word', 'words')} · {state === 'saving' ? 'Saving…' : 'Saved'} · 1 XP for every {JOURNAL_WORDS_PER_XP} words you write
        </span>
      </footer>
    </section>
  );
};
