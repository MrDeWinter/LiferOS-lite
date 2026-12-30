import type { PersonId } from '../../types';
import { addDays, dayKey } from './days';
import { KIND_LABELS, TIME_KINDS, type TimeKind } from './computerKinds.mjs';
import type { TempleEntry } from './record';
import { record, templeState } from './store';
import { stableJson } from '../jsonText';

/**
 * Time on the computer during focus sessions (the clock in the top bar, focus.ts), in the Temple: what the desktop
 * suite's watch saw (vite-plugins/activity/watcher.mjs, at /api/liferos/activity/<action>) turned into XP by fixed
 * rules. Nothing is looked at outside a session. Work counts toward Dexterity · Focus and reading toward Knowledge ·
 * Reading, in blocks (FOCUS_BLOCK_MIN, READING_BLOCK_MIN) so dipping in doesn't count; Focus is held to
 * UNFINISHED_FOCUS_XP on a day nothing got finished (the balance rule: hours in front of work without a card done, a
 * CRM stage moved or words written in pages don't level Dexterity). A Deep focus session kept clear (`keptClear`) adds
 * a bonus. Window titles stay on the computer: the record gets minutes, and only the watch's own screens show titles.
 */

export { KIND_LABELS, TIME_KINDS, type TimeKind };

/** Said (on window) when a session starts or ends, or a label changes: the Temple's leader looks again at once. */
export const COMPUTER_TIME_CHANGED = 'liferos:computer-time';
export const computerTimeChanged = () => window.dispatchEvent(new Event(COMPUTER_TIME_CHANGED));

export const FOCUS_BLOCK_MIN = 10;
export const READING_BLOCK_MIN = 5;
export const MINUTES_PER_XP = 2;
export const UNFINISHED_FOCUS_XP = 60;

export interface TimeRow {
  name: string;
  kind: TimeKind;
  type: 'app' | 'site';
  key: string;
  guessed: boolean;
  ms: number;
}

export interface DaySummary {
  day: string;
  ms: Record<TimeKind, number>;
  blocks: { work: number[]; reading: number[] };
  top: TimeRow[];
  steadyMs: number;
  first: number | null;
  last: number | null;
}

export interface DetailRow {
  s: number;
  e: number;
  name: string;
  kind: TimeKind;
  type: 'app' | 'site';
  /** "app:code", "site:youtube": what the row is counted under. */
  key: string;
  /** The app's or site's key, for labelling it. */
  labelKey: string;
  guessed: boolean;
  title: string;
  presentMs: number;
  steady: boolean;
}

export class NoWatch extends Error {}

/** A focus session that ended, as the watch keeps it (no titles). */
export interface SessionRecord {
  id: string;
  kind: 'work' | 'deep';
  startedAt: number;
  endedAt: number;
  /** How long it was set for (null: as long as it took). */
  minutes: number | null;
  /** It ran its course. */
  completed: boolean;
  activeMs: number;
  ms: Record<TimeKind, number>;
  blocks: { work: number[]; reading: number[] };
  top: { name: string; kind: TimeKind; ms: number }[];
  steadyMs: number;
}

async function ask<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(`/api/liferos/activity/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new NoWatch('Focus sessions run in the LiferOS desktop app.');
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw Object.assign(new Error(data?.error ?? `The watch answered ${response.status}.`), { status: response.status, data });
  return data;
}

export const forgetCounted = (personId: PersonId) => ask<{ forgotten: boolean }>('forget', { person: personId });
export const computerDays = (personId: PersonId, from: string, to: string) => ask<{ machine: string; days: DaySummary[] }>('summary', { person: personId, from, to });
export const computerDetails = (personId: PersonId, day: string) => ask<{ day: string; rows: DetailRow[] }>('details', { person: personId, day });
export const computerSessions = (personId: PersonId, from: string, to: string) => ask<{ machine: string; sessions: SessionRecord[] }>('sessions', { person: personId, from, to });
export const computerSeen = (personId: PersonId, days = 7) => ask<{ items: TimeRow[] }>('seen', { person: personId, days });
/** The person's own word for an app or site (null: back to LiferOS's guess). */
export const labelTime = (personId: PersonId, type: 'app' | 'site', key: string, kind: TimeKind | null) => ask<{ labels: unknown }>('label', { person: personId, type, key, kind });

// ---- XP ----------------------------------------------------------------------------------------------------------

const minutesIn = (blocks: number[], least: number) => Math.floor(blocks.filter((ms) => ms >= least * 60_000).reduce((a, b) => a + b, 0) / 60_000);

/** Minutes of focused work a day counts: blocks of FOCUS_BLOCK_MIN or more. */
export const focusMinutes = (day: Pick<DaySummary, 'blocks'>) => minutesIn(day.blocks.work, FOCUS_BLOCK_MIN);
/** Minutes of reading a day counts: blocks of READING_BLOCK_MIN or more. */
export const readingMinutes = (day: Pick<DaySummary, 'blocks'>) => minutesIn(day.blocks.reading, READING_BLOCK_MIN);

/** "1 h 05 min", "40 min". */
export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')} min` : ''}`;
}

const isComputerKey = (key: string) => key.startsWith('computer:');

/** Something got finished that day: a board card, a CRM stage or win, words in pages (Milestones or Output XP). */
export function finishedSomething(entries: Record<string, TempleEntry>): boolean {
  return Object.entries(entries).some(([key, e]) => !isComputerKey(key) && ((e.xp['dexterity.milestones'] ?? 0) > 0 || (e.xp['dexterity.output'] ?? 0) > 0));
}

/** The record's entries for a day's time on this computer (null: nothing to count). */
export function computerEntries(day: DaySummary, machine: string, entries: Record<string, TempleEntry>): { focus: TempleEntry | null; reading: TempleEntry | null; held: boolean } {
  const at = new Date(day.last ?? `${day.day}T12:00:00`).toISOString();
  // Without the watch's last time, noon only places it in its day.
  const timeless = day.last ? {} : { timeless: true as const };
  const focus = focusMinutes(day);
  const reading = readingMinutes(day);
  let focusXp = Math.floor(focus / MINUTES_PER_XP);
  const held = focusXp > UNFINISHED_FOCUS_XP && !finishedSomething(entries);
  if (held) focusXp = UNFINISHED_FOCUS_XP;
  return {
    focus: focus > 0 ? { kind: 'focus-time', label: `${duration(focus)} of focused work on your computer${held ? ` (held at ${UNFINISHED_FOCUS_XP} XP until something gets finished)` : ''}`, at, ...timeless, xp: { 'dexterity.focus': focusXp }, amount: focus, ref: machine } : null,
    reading: reading > 0 ? { kind: 'reading-time', label: `${duration(reading)} of reading on your computer`, at, ...timeless, xp: { 'knowledge.reading': Math.floor(reading / MINUTES_PER_XP) }, amount: reading, ref: machine } : null,
    held,
  };
}

/** Deep focus kept clear: at most this much distraction, and work or reading for at least this share of it. */
export const CLEAR_DISTRACTION_MS = 2 * 60_000;
export const CLEAR_SHARE = 0.6;
/** Its bonus: 1 XP for every this many minutes it was set for. */
export const DEEP_MINUTES_PER_XP = 5;
export const deepBonus = (minutes: number) => Math.floor(minutes / DEEP_MINUTES_PER_XP);

/** A Deep focus session that ran its course with little distraction and real work in it. */
export function keptClear(s: Pick<SessionRecord, 'kind' | 'completed' | 'minutes' | 'ms'>): boolean {
  return s.kind === 'deep' && s.completed && Boolean(s.minutes) && s.ms.distraction <= CLEAR_DISTRACTION_MS && s.ms.work + s.ms.reading >= CLEAR_SHARE * s.minutes! * 60_000;
}

/** The record's entry for a Deep focus session kept clear. */
export function deepEntry(s: SessionRecord): TempleEntry {
  return { kind: 'deep-focus', label: `Deep focus, ${duration(s.minutes ?? 0)}, kept clear`, at: new Date(s.endedAt).toISOString(), xp: { 'dexterity.focus': deepBonus(s.minutes ?? 0) }, amount: s.minutes ?? 0, ref: s.id };
}

const sameEntry = (a: TempleEntry | undefined, b: TempleEntry) => Boolean(a) && a!.label === b.label && a!.amount === b.amount && stableJson(a!.xp) === stableJson(b.xp) && Boolean(a!.timeless) === Boolean(b.timeless);

/**
 * Puts the last week of focus sessions on the record (only what changed): the time on this computer, and a bonus for
 * each Deep focus session kept clear. Run by the Temple's leader window.
 */
export async function syncComputerTime(personId: PersonId): Promise<void> {
  const today = dayKey();
  let days: DaySummary[];
  let sessions: SessionRecord[];
  let machine: string;
  try {
    ({ machine, days } = await computerDays(personId, addDays(today, -6), today));
    ({ sessions } = await computerSessions(personId, addDays(today, -6), today));
  } catch {
    return;
  }
  const state = templeState();
  if (state.status !== 'ready' || state.personId !== personId) return;
  for (const day of days) {
    // A day the watch has nothing for (no session, or forgotten) keeps what it gave.
    if (!day.first) continue;
    const entries = state.days[day.day]?.entries ?? {};
    const { focus, reading } = computerEntries(day, machine, entries);
    const focusKey = `computer:focus:${machine}`;
    const readingKey = `computer:reading:${machine}`;
    const replace: Record<string, TempleEntry> = {};
    const remove: string[] = [];
    if (focus && !sameEntry(entries[focusKey], focus)) replace[focusKey] = focus;
    if (!focus && entries[focusKey]) remove.push(focusKey);
    if (reading && !sameEntry(entries[readingKey], reading)) replace[readingKey] = reading;
    if (!reading && entries[readingKey]) remove.push(readingKey);
    if (Object.keys(replace).length || remove.length) record({ day: day.day, ...(Object.keys(replace).length ? { replace } : {}), ...(remove.length ? { remove } : {}) });
  }
  for (const session of sessions.filter(keptClear)) {
    const day = dayKey(new Date(session.endedAt));
    const key = `deep:${session.id}`;
    if (!state.days[day]?.entries[key]) record({ day, add: { [key]: deepEntry(session) } });
  }
}
