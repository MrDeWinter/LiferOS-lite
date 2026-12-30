import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Monitor } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { openSettings } from '../../lib/settings';
import { dateLocale } from '../../lib/region';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import {
  COMPUTER_TIME_CHANGED,
  FOCUS_BLOCK_MIN,
  KIND_LABELS,
  MINUTES_PER_XP,
  READING_BLOCK_MIN,
  TIME_KINDS,
  UNFINISHED_FOCUS_XP,
  computerDays,
  computerDetails,
  computerEntries,
  computerSessions,
  computerTimeChanged,
  deepBonus,
  duration,
  keptClear,
  labelTime,
  type DaySummary,
  type DetailRow,
  type SessionRecord,
  type TimeKind,
} from '../../lib/temple/computer';
import { openFocus, useFocus } from '../../lib/temple/focus';
import { useTemple } from '../../lib/temple/store';
import { TemplePanel } from './TempleCharts';
import { dayWords, longDate } from './format';
import './temple.css';

/**
 * Focus today in the Temple (lib/temple/computer.ts, focus.ts): the time today's focus sessions counted, by kind,
 * what it earned, and what it went on, with the day's timeline a click away. Shown in the desktop suite, where
 * sessions run (the clock in the top bar starts them).
 */

/** Each kind's colour: work and reading wear their attribute's, distractions Vitality's red, the rest grey. */
export const KIND_COLOR: Record<TimeKind, string> = {
  work: 'var(--attr-dexterity)',
  reading: 'var(--attr-knowledge)',
  distraction: 'var(--attr-vitality)',
  other: 'color-mix(in srgb, var(--text-muted) 55%, transparent)',
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

/** An app's or site's kind: LiferOS's guess, or the person's own word for it. */
export const KindSelect: React.FC<{ value: TimeKind; guessed: boolean; label: string; onChange: (kind: TimeKind | null) => void; disabled?: boolean }> = ({ value, guessed, label, onChange, disabled }) => (
  <select className="temple-kind-select" aria-label={`What ${label} counts as`} value={guessed ? '' : value} disabled={disabled} onChange={(e) => onChange((e.target.value || null) as TimeKind | null)} data-kind={value}>
    <option value="">{guessed ? `${KIND_LABELS[value]} (LiferOS’s guess)` : 'LiferOS’s guess'}</option>
    {TIME_KINDS.map((k) => (
      <option key={k} value={k}>
        {KIND_LABELS[k]}
      </option>
    ))}
  </select>
);

export const ComputerPanel: React.FC<{ personId: string }> = ({ personId }) => {
  const focus = useFocus(personId);
  const status = focus.status;
  const day = dayKey();
  const entries = useTemple((s) => s.days[day]?.entries);
  const [details, setDetails] = useState(false);
  const [today, setToday] = useState<{ summary: DaySummary | null; sessions: SessionRecord[]; machine: string } | null>(null);
  const running = status?.session ?? null;

  const load = useCallback(async () => {
    const [days, sessions] = await Promise.all([computerDays(personId, day, day).catch(() => null), computerSessions(personId, day, day).catch(() => null)]);
    setToday({ summary: days?.days[0] ?? null, sessions: sessions?.sessions ?? [], machine: days?.machine ?? '' });
  }, [personId, day]);
  useEffect(() => {
    if (!status?.available) return;
    void load();
    window.addEventListener(COMPUTER_TIME_CHANGED, load);
    // While a session runs, its minutes come in.
    const timer = running ? window.setInterval(() => void load(), 60_000) : 0;
    return () => {
      window.removeEventListener(COMPUTER_TIME_CHANGED, load);
      window.clearInterval(timer);
    };
  }, [load, status?.available, running?.id]);

  if (!status?.available) return null;
  const summary = today?.summary ?? null;
  const total = summary ? TIME_KINDS.reduce((n, k) => n + summary.ms[k], 0) : 0;
  const earned = summary ? computerEntries(summary, today!.machine, entries ?? {}) : null;
  const longest = Math.max(0, ...(summary?.blocks.work ?? []));
  const sessions = today?.sessions ?? [];
  const clear = sessions.filter(keptClear);

  return (
    <div className="temple-row temple-row--one">
      <TemplePanel
        title="Focus today"
        subtitle={`${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} on ${status.computer}${running ? ', one running now' : ''}`}
        className="temple-computer"
        controls={
          <div className="temple-panel__controls">
            <button type="button" className="btn-modern-ghost temple-small-btn" onClick={openFocus}>
              {running ? 'Open the session' : 'Start a session'}
            </button>
            <button type="button" className="btn-modern-secondary temple-small-btn" onClick={() => setDetails(true)}>
              Where it went
            </button>
          </div>
        }
      >
        {status.problem && (
          <p className="temple-computer__note" data-tone="error">
            <AlertTriangle size={12} aria-hidden="true" /> {status.problem}
          </p>
        )}
        {!total ? (
          <p className="temple-empty temple-empty--card">No focus time yet today. Start a Work or Deep focus session from the clock in the top bar.</p>
        ) : (
          <>
            <div className="temple-computer__bar" role="img" aria-label={TIME_KINDS.filter((k) => summary!.ms[k]).map((k) => `${KIND_LABELS[k]} ${duration(summary!.ms[k] / 60_000)}`).join(', ')}>
              {TIME_KINDS.filter((k) => summary!.ms[k] > 0).map((k) => (
                <span key={k} style={{ flexGrow: summary!.ms[k], background: KIND_COLOR[k] }} title={`${KIND_LABELS[k]}: ${duration(summary!.ms[k] / 60_000)}`} />
              ))}
            </div>
            <ul className="temple-computer__legend">
              {TIME_KINDS.map((k) => (
                <li key={k}>
                  <span className="temple-computer__dot" style={{ background: KIND_COLOR[k] }} aria-hidden="true" />
                  {KIND_LABELS[k]} <strong className="tabular">{duration((summary?.ms[k] ?? 0) / 60_000)}</strong>
                </li>
              ))}
            </ul>
            <div className="temple-computer__stats">
              <div>
                <span className="temple-computer__stat-label">Focus</span>
                <span className="temple-computer__stat tabular">{earned?.focus ? `${duration(earned.focus.amount ?? 0)} · +${earned.focus.xp['dexterity.focus']} XP` : '—'}</span>
              </div>
              <div>
                <span className="temple-computer__stat-label">Reading</span>
                <span className="temple-computer__stat tabular">{earned?.reading ? `${duration(earned.reading.amount ?? 0)} · +${earned.reading.xp['knowledge.reading']} XP` : '—'}</span>
              </div>
              <div>
                <span className="temple-computer__stat-label">Deep focus kept clear</span>
                <span className="temple-computer__stat tabular">{clear.length ? `${clear.length} · +${clear.reduce((n, s) => n + deepBonus(s.minutes ?? 0), 0)} XP` : '—'}</span>
              </div>
            </div>
            {longest > 0 && <p className="temple-computer__note">Longest block of work: {duration(longest / 60_000)}.</p>}
            {earned?.held && (
              <p className="temple-computer__note">
                Work time is held at {UNFINISHED_FOCUS_XP} XP until something gets finished today: a board card, a CRM stage, or words in pages.
              </p>
            )}
            {summary!.steadyMs > 60_000 && (
              <p className="temple-computer__note">
                {duration(summary!.steadyMs / 60_000)} didn’t count: the keyboard or mouse moved at an even beat with nothing else happening, the way a mouse jiggler does.
              </p>
            )}
            <ul className="temple-computer__top">
              {summary!.top.slice(0, 5).map((row) => (
                <li key={`${row.type}:${row.key}`}>
                  <span className="temple-computer__dot" style={{ background: KIND_COLOR[row.kind] }} aria-hidden="true" />
                  <span className="temple-computer__name">{row.name}</span>
                  <span className="temple-computer__kind">{KIND_LABELS[row.kind]}</span>
                  <span className="tabular">{duration(row.ms / 60_000)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="temple-computer__foot">
          During a session, work in blocks of {FOCUS_BLOCK_MIN} minutes or more counts toward Focus and reading in blocks of {READING_BLOCK_MIN} or more toward Reading: 1 XP for every {MINUTES_PER_XP} minutes. Window titles stay on this computer.{' '}
          <button type="button" className="temple-journal__link" onClick={() => openSettings('temple')}>
            What counts as what
          </button>
        </p>
      </TemplePanel>
      <ComputerDetails personId={personId} open={details} onClose={() => setDetails(false)} />
    </div>
  );
};

/** A day's timeline on this computer, with titles (only here), where each app or site can be given its kind. */
export const ComputerDetails: React.FC<{ personId: string; open: boolean; onClose: () => void }> = ({ personId, open, onClose }) => {
  const today = dayKey();
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<DetailRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setRows((await computerDetails(personId, day)).rows);
    } catch (error) {
      setRows([]);
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, [personId, day]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const label = async (row: DetailRow, kind: TimeKind | null) => {
    await labelTime(personId, row.type, row.labelKey, kind);
    computerTimeChanged();
    await load();
  };

  const shown = (rows ?? []).filter((r) => r.e - r.s >= 30_000).reverse();
  return (
    <Sheet open={open} onClose={onClose} title="Where your time went" subtitle={day === today ? `Today, ${longDate(dateOf(day))}` : dayWords(day, today)} width={760} className="temple-scope">
      <div className="temple-details">
        <div className="temple-details__bar">
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, -1))} aria-label="The day before" title="The day before" disabled={day <= addDays(today, -29)}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, 1))} aria-label="The day after" title="The day after" disabled={day >= today}>
            <ChevronRight size={16} />
          </button>
          <p className="temple-details__note">
            <Monitor size={13} aria-hidden="true" /> Titles stay on this computer and go after 30 days. Telling LiferOS what an app or site is counts all of its time that way, from the last week on.
          </p>
        </div>
        {problem && <p className="temple-computer__note" data-tone="error">{problem}</p>}
        {rows === null ? (
          <p className="temple-empty">Looking…</p>
        ) : !shown.length ? (
          <p className="temple-empty">Nothing counted on this day.</p>
        ) : (
          <ul className="temple-details__list">
            {shown.map((row) => (
              <li key={`${row.s}:${row.key}`} className="temple-details__row" data-away={row.presentMs ? undefined : ''}>
                <span className="temple-details__time tabular">
                  {clock(row.s)}–{clock(row.e)}
                </span>
                <span className="temple-computer__dot" style={{ background: KIND_COLOR[row.kind] }} aria-hidden="true" />
                <span className="temple-details__what">
                  <span className="temple-details__name">{row.name}</span>
                  <span className="temple-details__title">{row.title || 'No title'}</span>
                  {!row.presentMs && <span className="temple-details__away">Nobody at the keyboard</span>}
                  {row.steady && <span className="temple-details__away">Even beat: not counted</span>}
                </span>
                <KindSelect value={row.kind} guessed={row.guessed} label={row.name} onChange={(kind) => void label(row, kind)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
};
