import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Check, Mic, Pause, Play, SkipForward, Sparkles, X } from 'lucide-react';
import { openSettings } from '../../lib/settings';
import { prefersReducedMotion } from '../../lib/motion';
import { askForQuestions, type CompanionChoice, type CompanionMode, type Talk, type TalkState } from '../../lib/temple/companion';

/**
 * The journal companion on the journal page (lib/temple/companion.ts): a live talk, drawn while it lasts, and
 * questions to write about. Shown only when the person switched the companion on (Settings → The Temple).
 */

const IDLE: TalkState = { phase: 'ended', turn: 'idle', loading: null, soFar: '', heard: '', reply: '', notice: null, problem: null, waitingSince: null };
const noSubscription = () => () => undefined;

export function useTalkState(talk: Talk | null): TalkState {
  return useSyncExternalStore(talk?.subscribe ?? noSubscription, () => talk?.get() ?? IDLE, () => IDLE);
}

const MODE_LABEL: Record<CompanionMode, string> = {
  talk: 'Talking it through',
  plan: 'Planning your day',
  review: 'Looking back on your day',
};

/** What's happening now, in a few words. */
function statusOf(s: TalkState, agentName: string): string {
  if (s.loading) return s.loading;
  switch (s.phase) {
    case 'starting':
      return `Starting a talk with ${agentName}…`;
    case 'thinking':
      return s.turn === 'user' ? 'Listening…' : `${agentName} is thinking…`;
    case 'speaking':
      return `${agentName} is speaking`;
    case 'listening':
      return s.turn === 'user' ? 'Listening…' : 'Your turn: say what’s on your mind';
    case 'resting':
      return 'Paused';
    case 'filling':
      return `${agentName} is filling it in from your talk…`;
    case 'failed':
      return 'The talk stopped';
    default:
      return 'The talk has ended';
  }
}

/**
 * A live talk: an orb that follows the voice (the microphone, or the companion's voice while it speaks), what's
 * happening, the companion's last words and the person's, and Pause, Skip and Done.
 */
export const TalkPanel: React.FC<{ talk: Talk; mode: CompanionMode; agentName: string; onClose: () => void }> = ({ talk, mode, agentName, onClose }) => {
  const s = useTalkState(talk);
  const orbRef = useRef<HTMLSpanElement>(null);
  const live = s.phase !== 'ended' && s.phase !== 'failed';

  // The orb follows the sound while the talk is live (and stands still with Reduce Motion).
  useEffect(() => {
    if (!live || prefersReducedMotion()) return;
    let frame = 0;
    let smooth = 0;
    const draw = () => {
      const level = Math.min(1, talk.level() * 9);
      smooth = smooth * 0.75 + level * 0.25;
      orbRef.current?.style.setProperty('--level', smooth.toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      orbRef.current?.style.removeProperty('--level');
    };
  }, [talk, live]);

  const who = s.turn === 'user' ? 'user' : s.phase === 'speaking' ? 'ai' : s.phase;
  const showYou = s.soFar || (s.heard && s.phase === 'thinking');
  return (
    <section className="temple-glass temple-talk" aria-label={`${MODE_LABEL[mode]} with ${agentName}`} data-who={who}>
      <header className="temple-talk__head">
        <span ref={orbRef} className="temple-talk__orb" aria-hidden="true">
          <Mic size={18} />
        </span>
        <div className="temple-talk__titles">
          <span className="temple-talk__title">
            {MODE_LABEL[mode]} with {agentName}
          </span>
          <span className="temple-talk__status" role="status" aria-live="polite">
            {statusOf(s, agentName)}
          </span>
        </div>
        <div className="temple-talk__actions">
          {live ? (
            <>
              {s.phase === 'speaking' && (
                <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => talk.hush()} title="Stop it speaking, and say something">
                  <SkipForward size={13} /> Skip
                </button>
              )}
              {s.phase !== 'filling' && s.phase !== 'starting' && (
                <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => talk.rest(s.phase !== 'resting')}>
                  {s.phase === 'resting' ? (
                    <>
                      <Play size={13} /> Go on
                    </>
                  ) : (
                    <>
                      <Pause size={13} /> Pause
                    </>
                  )}
                </button>
              )}
              <button type="button" className="temple-btn temple-small-btn" disabled={s.phase === 'filling'} onClick={() => void talk.finish()}>
                <Check size={13} /> {mode === 'plan' ? 'Done: fill in my preview' : mode === 'review' ? 'Done: fill in my review' : 'Done'}
              </button>
            </>
          ) : (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close">
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {(s.reply || showYou) && (
        <div className="temple-talk__lines">
          {s.reply && <p className="temple-talk__reply">{s.reply}</p>}
          {showYou && (
            <p className="temple-talk__you">
              <span className="temple-talk__you-label">You</span> {s.soFar || s.heard}
            </p>
          )}
        </div>
      )}

      {s.notice && (
        <p className="temple-talk__note" data-tone={s.notice.tone}>
          <AlertTriangle size={12} aria-hidden="true" /> <strong>{s.notice.title}.</strong> {s.notice.text}
        </p>
      )}
      {s.problem && (
        <p className="temple-talk__note" data-tone="error">
          <AlertTriangle size={12} aria-hidden="true" /> {s.problem}
        </p>
      )}
      {live && !s.notice && !s.problem && <p className="temple-talk__hint">Your words and its questions go on today’s page as you talk. Words you say count like words you write.</p>}
    </section>
  );
};

/** Questions to write about, from the companion (with the journal when the person allowed it). */
export const CompanionQuestions: React.FC<{ choice: CompanionChoice; personName: string; onPick: (question: string) => void }> = ({ choice, personName, onPick }) => {
  const [questions, setQuestions] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const ask = async () => {
    setAsking(true);
    setProblem(null);
    try {
      const found = await askForQuestions(choice, personName);
      if (alive.current) setQuestions(found);
    } catch (error) {
      if (alive.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (alive.current) setAsking(false);
    }
  };

  return (
    <>
      <button type="button" className="temple-idea temple-idea--ai" onClick={() => void ask()} disabled={asking} aria-busy={asking}>
        <Sparkles size={12} aria-hidden="true" /> {asking ? `Asking ${choice.agent?.name ?? 'the companion'}…` : questions.length ? 'Other questions' : 'Questions for you'}
      </button>
      {questions.map((q) => (
        <button key={q} type="button" className="temple-idea temple-idea--asked" onClick={() => onPick(q)}>
          {q}
        </button>
      ))}
      {problem && (
        <span className="temple-journal__problem" role="alert">
          <AlertTriangle size={12} aria-hidden="true" /> {problem}
        </span>
      )}
    </>
  );
};

/** The journal page's line about who can read it: the person alone, or their companion too (and what of it). */
export const CompanionFootnote: React.FC<{ choice: CompanionChoice }> = ({ choice }) => {
  if (!choice.on)
    return (
      <>
        Only you can read your journal. AI apps can’t open it.{' '}
        <button type="button" className="temple-journal__link" onClick={() => openSettings('temple')}>
          Talk it through with a companion?
        </button>
      </>
    );
  const reads = choice.readsDays === 0 ? 'none of it' : choice.readsDays === 2 ? 'today and yesterday' : 'the last week';
  return (
    <>
      Your journal companion reads {reads} when you talk or ask; AI apps can’t open your journal.{' '}
      <button type="button" className="temple-journal__link" onClick={() => openSettings('temple')}>
        Change
      </button>
    </>
  );
};
