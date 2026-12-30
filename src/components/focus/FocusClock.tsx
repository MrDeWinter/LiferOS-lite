import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Clock, Pause, Play, Square, Target, Timer } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { openSettings } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { useAnimatedPresence } from '../../lib/motion';
import { dayKey } from '../../lib/temple/days';
import { COMPUTER_TIME_CHANGED, KIND_LABELS, computerDays, computerSessions, deepBonus, duration, focusMinutes, keptClear, readingMinutes, type DaySummary, type SessionRecord, type TimeKind } from '../../lib/temple/computer';
import { FOCUS_LENGTHS, OPEN_FOCUS, beginFocus, clockText, elapsedNow, endFocus, endedUnseen, markEndedSeen, pauseFocus, resumeFocus, useFocus, type FocusKind, type FocusSession } from '../../lib/temple/focus';
import { ComputerDetails, KIND_COLOR } from '../temple/ComputerPanel';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DesktopOnlyNote } from '../download/DesktopOnly';
import './focus.css';

/**
 * The focus clock in the top bar (in place of the level ring): Work or Deep focus sessions on this computer
 * (lib/temple/focus.ts). Idle it's a clock; while a session runs it's the session's time, in its colour; a
 * distraction in front during Deep focus turns it red. Its panel starts a session, follows it, and sums it up.
 */
export const FocusClock: React.FC = () => {
  const { me } = usePeople();
  const focus = useFocus(me.id);
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const panel = useAnimatedPresence<HTMLDivElement>(open, { origin: 'top right' });
  const [, setTick] = useState(0);
  const session = focus.status?.session ?? null;
  const ended = !session ? endedUnseen(me.id, focus.status?.ended ?? null) : null;

  // The clock moves while a session runs (a second at a time).
  useEffect(() => {
    if (!session || session.paused) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.paused]);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_FOCUS, show);
    return () => window.removeEventListener(OPEN_FOCUS, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const time = session ? (session.minutes ? Math.max(0, session.minutes * 60_000 - elapsedNow(session, focus.readAt)) : elapsedNow(session, focus.readAt)) : 0;
  const label = session ? `${session.kind === 'deep' ? 'Deep focus' : 'Work'}${session.paused ? ', paused' : ''}: ${clockText(time)}${session.minutes ? ' left' : ''}` : ended ? 'Focus: your last session ended' : 'Focus';

  return (
    <div style={{ position: 'relative' }}>
      {session ? (
        <button type="button" className="focus-pill" data-kind={session.kind} data-paused={session.paused ? '' : undefined} data-nudge={focus.nudge ? '' : undefined} onClick={() => setOpen((v) => !v)} aria-label={label} title={label} aria-expanded={open}>
          {session.paused ? <Pause size={14} /> : session.kind === 'deep' ? <Target size={14} /> : <Timer size={14} />}
          <span className="tabular">{clockText(time)}</span>
        </button>
      ) : (
        <button type="button" className="icon-btn focus-clock" onClick={() => setOpen((v) => !v)} aria-label={label} title={label} aria-expanded={open}>
          <Clock size={17} />
          {ended && <span className="focus-clock__dot" aria-hidden="true" />}
        </button>
      )}
      {panel.mounted && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 'calc(var(--z-menu) - 10)' }} onClick={() => setOpen(false)} />
          <div ref={panel.ref} className="menu-surface focus-panel" role="dialog" aria-label="Focus">
            <FocusPanel personId={me.id} focus={focus} session={session} ended={ended} time={time} onDetails={() => setDetails(true)} onClose={() => setOpen(false)} />
          </div>
        </>
      )}
      <ComputerDetails personId={me.id} open={details} onClose={() => setDetails(false)} />
    </div>
  );
};

/** Today's focus, for the panel: minutes counted and sessions. */
function useToday(personId: string, refresh: unknown): { day: DaySummary | null; sessions: SessionRecord[] } {
  const [found, setFound] = useState<{ day: DaySummary | null; sessions: SessionRecord[] }>({ day: null, sessions: [] });
  const load = useCallback(async () => {
    const today = dayKey();
    const [days, sessions] = await Promise.all([computerDays(personId, today, today).catch(() => null), computerSessions(personId, today, today).catch(() => null)]);
    setFound({ day: days?.days[0] ?? null, sessions: sessions?.sessions ?? [] });
  }, [personId]);
  useEffect(() => {
    void load();
    window.addEventListener(COMPUTER_TIME_CHANGED, load);
    return () => window.removeEventListener(COMPUTER_TIME_CHANGED, load);
  }, [load, refresh]);
  return found;
}

const FocusPanel: React.FC<{
  personId: string;
  focus: ReturnType<typeof useFocus>;
  session: FocusSession | null;
  ended: SessionRecord | null;
  time: number;
  onDetails: () => void;
  onClose: () => void;
}> = ({ personId, focus, session, ended, time, onDetails, onClose }) => {
  const [kind, setKind] = useState<FocusKind>('work');
  const [length, setLength] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const today = useToday(personId, session?.id ?? ended?.id ?? '');
  const status = focus.status;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const choose = (next: FocusKind) => {
    setKind(next);
    setLength(next === 'deep' ? 50 : null);
  };
  const end = async () => {
    if (session?.kind === 'deep' && session.minutes && !(await confirmAction({ title: 'End Deep focus now?', description: 'Ended before its time, it earns no Deep focus bonus. Its work still counts.', confirmLabel: 'End it' }))) return;
    await run(endFocus);
  };

  if (status === undefined) return <p className="focus-panel__note">Looking…</p>;
  if (status === null || !status.available)
    return (
      <>
        <PanelHead />
        <p className="focus-panel__note">
          <DesktopOnlyNote>Focus sessions run in the LiferOS desktop app on Windows, where LiferOS can see which app you’re working in.</DesktopOnlyNote>
        </p>
      </>
    );

  const todayFocus = today.day ? focusMinutes(today.day) : 0;
  const todayReading = today.day ? readingMinutes(today.day) : 0;
  const todayLine = (
    <div className="focus-panel__today">
      <span>
        Today: <strong className="tabular">{duration(todayFocus)}</strong> focused{todayReading ? `, ${duration(todayReading)} reading` : ''} · {today.sessions.length} {today.sessions.length === 1 ? 'session' : 'sessions'}
      </span>
      <span className="focus-panel__links">
        <button type="button" className="focus-panel__link" onClick={onDetails}>
          Where it went
        </button>
        <button type="button" className="focus-panel__link" onClick={() => { onClose(); openSettings('temple'); }}>
          What counts
        </button>
      </span>
    </div>
  );

  // A session running.
  if (session) {
    const now = status.now;
    return (
      <>
        <PanelHead kind={session.kind} />
        <div className="focus-panel__time tabular" data-kind={session.kind}>
          {clockText(time)}
          <span className="focus-panel__time-sub">{session.paused ? 'paused' : session.minutes ? 'left' : 'so far'}</span>
        </div>
        {session.minutes && (
          <div className="focus-panel__meter" role="progressbar" aria-label="How far along" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((1 - time / (session.minutes * 60_000)) * 100)}>
            <span style={{ width: `${Math.min(100, (1 - time / (session.minutes * 60_000)) * 100)}%` }} data-kind={session.kind} />
          </div>
        )}
        {focus.nudge && (
          <p className="focus-panel__nudge" role="alert">
            <AlertTriangle size={13} aria-hidden="true" /> {focus.nudge} isn’t part of your Deep focus.
          </p>
        )}
        <p className="focus-panel__now">
          {session.paused ? 'Nothing is counted while it’s paused.' : !now ? 'Getting started…' : 'locked' in now ? 'The screen is locked: not counted.' : (
            <>
              Now: <strong>{now.name}</strong> <span className="focus-panel__kind" data-kind={now.kind}>{KIND_LABELS[now.kind]}</span>
              {!now.present && ' · nobody at the keyboard'}
            </>
          )}
        </p>
        <SoFar ms={session.soFar} />
        {session.kind === 'deep' && <p className="focus-panel__note">Kept clear (2 minutes of distraction at most) and run to the end, it earns +{deepBonus(session.minutes ?? 0)} XP on top.</p>}
        <div className="focus-panel__actions">
          {session.paused ? (
            <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => void run(resumeFocus)}>
              <Play size={13} /> Go on
            </button>
          ) : (
            <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => void run(pauseFocus)}>
              <Pause size={13} /> Pause
            </button>
          )}
          <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => void end()}>
            <Square size={12} /> End
          </button>
        </div>
        {(problem || status.problem) && <p className="focus-panel__problem">{problem ?? status.problem}</p>}
        {todayLine}
      </>
    );
  }

  // A session that just ended.
  if (ended) {
    const clear = keptClear(ended);
    const minutes = Math.round(ended.activeMs / 60_000);
    const why = ended.kind !== 'deep' ? null : clear ? null : !ended.completed ? 'Ended before its time: no bonus.' : ended.ms.distraction > 2 * 60_000 ? `${duration(ended.ms.distraction / 60_000)} of distraction: no bonus this time.` : 'Too little work in it for the bonus.';
    return (
      <>
        <PanelHead kind={ended.kind} />
        <p className="focus-panel__summary">
          {ended.kind === 'deep' ? 'Deep focus' : 'Work'}, {duration(minutes)}
          {clear && <span className="focus-panel__clear"><Check size={13} /> Kept clear: +{deepBonus(ended.minutes ?? 0)} XP</span>}
        </p>
        {why && <p className="focus-panel__note">{why}</p>}
        <SoFar ms={ended.ms} />
        {ended.top.length > 0 && (
          <ul className="focus-panel__top">
            {ended.top.slice(0, 3).map((row) => (
              <li key={row.name}>
                <span className="temple-computer__dot" style={{ background: KIND_COLOR[row.kind] }} aria-hidden="true" />
                <span className="focus-panel__top-name">{row.name}</span>
                <span className="tabular">{duration(row.ms / 60_000)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="focus-panel__actions">
          <button type="button" className="btn-modern-primary" onClick={() => markEndedSeen(personId, ended.id)}>
            Done
          </button>
        </div>
        {todayLine}
      </>
    );
  }

  // Ready to start one.
  return (
    <>
      <PanelHead />
      {status.busy ? (
        <p className="focus-panel__note">Someone else’s focus session is running on this computer.</p>
      ) : (
        <>
          <SegmentedControl
            ariaLabel="Kind of session"
            value={kind}
            onChange={choose}
            options={[
              { value: 'work', label: 'Work' },
              { value: 'deep', label: 'Deep focus' },
            ]}
          />
          <p className="focus-panel__note">
            {kind === 'work'
              ? 'Your time in work and reading apps and sites counts toward Focus and Reading while it runs.'
              : 'A set time for one thing. LiferOS points out a distraction that comes to the front, and a session kept clear earns a bonus.'}
          </p>
          <div className="focus-panel__lengths" role="group" aria-label="How long">
            {kind === 'work' && (
              <button type="button" className="focus-chip" aria-pressed={length === null} onClick={() => setLength(null)}>
                As long as it takes
              </button>
            )}
            {FOCUS_LENGTHS.map((m) => (
              <button key={m} type="button" className="focus-chip" aria-pressed={length === m} onClick={() => setLength(m)}>
                {m} min
              </button>
            ))}
          </div>
          <button type="button" className="btn-modern-primary focus-panel__start" disabled={busy} onClick={() => void run(() => beginFocus(kind, kind === 'deep' ? (length ?? 50) : length))}>
            {kind === 'deep' ? <Target size={14} /> : <Timer size={14} />} Start {kind === 'deep' ? 'Deep focus' : 'working'}
          </button>
          <p className="focus-panel__privacy">LiferOS looks at which app is in front and its window title only while a session runs. Titles stay on this computer.</p>
        </>
      )}
      {problem && <p className="focus-panel__problem">{problem}</p>}
      {todayLine}
    </>
  );
};

const PanelHead: React.FC<{ kind?: FocusKind }> = ({ kind }) => (
  <div className="focus-panel__head">
    <span className="focus-panel__title">{kind === 'deep' ? 'Deep focus' : kind === 'work' ? 'Working' : 'Focus'}</span>
    {kind && <span className="focus-panel__badge" data-kind={kind} />}
  </div>
);

/** A session's time by kind, as small figures. */
const SoFar: React.FC<{ ms: Record<TimeKind, number> }> = ({ ms }) => (
  <ul className="focus-panel__sofar">
    {(['work', 'reading', 'distraction'] as TimeKind[]).map((k) => (
      <li key={k}>
        <span className="temple-computer__dot" style={{ background: KIND_COLOR[k] }} aria-hidden="true" />
        {KIND_LABELS[k]} <strong className="tabular">{duration(ms[k] / 60_000)}</strong>
      </li>
    ))}
  </ul>
);
