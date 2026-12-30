import { useEffect, useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { computerTimeChanged, type SessionRecord, type TimeKind } from './computer';

/**
 * Focus sessions, from the clock in the top bar (FocusClock): Work (as long as it takes, or a set time) or Deep focus
 * (a set time, with a nudge when a distraction comes to the front, and a bonus when it's kept clear). The desktop
 * suite runs them (vite-plugins/activity/watcher.mjs) and looks at the screen only while one runs; this keeps the
 * page's view of it, shared by every screen that shows it: looked at every 5 seconds in Deep focus, every 15 in Work
 * and every minute otherwise, only while LiferOS is on screen, and counted down between looks.
 */

export type FocusKind = 'work' | 'deep';

export interface FocusSession {
  id: string;
  kind: FocusKind;
  startedAt: number;
  /** How long it was set for (null: as long as it takes). */
  minutes: number | null;
  paused: boolean;
  elapsedMs: number;
  remainingMs: number | null;
  soFar: Record<TimeKind, number>;
}

export type EndedSession = SessionRecord;

export interface FocusStatus {
  /** The desktop suite can run sessions here (Windows). */
  available: boolean;
  session: FocusSession | null;
  /** Someone else's session runs on this computer. */
  busy: boolean;
  /** The session that ended last (a timed one ends by itself). */
  ended: EndedSession | null;
  watching: boolean;
  elsewhere: boolean;
  now: { locked: true } | { name: string; kind: TimeKind; title: string; present: boolean; steady: boolean } | null;
  machine: string;
  computer: string;
  problem: string | null;
}

export const FOCUS_LENGTHS = [25, 50, 90] as const;

// ---- The desktop suite ----------------------------------------------------------------------------------------------

class NoSuite extends Error {}

async function ask<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(`/api/liferos/activity/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new NoSuite('Focus sessions run in the LiferOS desktop app.');
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? `The desktop app answered ${response.status}.`);
  return data;
}

// ---- The shared view ------------------------------------------------------------------------------------------------

interface FocusState {
  personId: string | null;
  /** undefined: not looked yet; null: no desktop suite (the web version). */
  status: FocusStatus | null | undefined;
  /** When `status` was read (the countdown runs on from it). */
  readAt: number;
  /** A distraction is in front during Deep focus. */
  nudge: string | null;
  problem: string | null;
}

let state: FocusState = { personId: null, status: undefined, readAt: 0, nudge: null, problem: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<FocusState>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};

let timer = 0;
let users = 0;
let distractedLooks = 0;
let notified = '';

async function look() {
  const personId = state.personId;
  if (!personId) return;
  window.clearTimeout(timer);
  if (document.visibilityState !== 'hidden') {
    try {
      const status = await ask<FocusStatus>('status', { person: personId });
      if (personId !== state.personId) return;
      // A distraction in front for two looks in a row during Deep focus is pointed out (once each time).
      const s = status.session;
      const distracted = s && s.kind === 'deep' && !s.paused && status.now && !('locked' in status.now) && status.now.kind === 'distraction' ? status.now.name : null;
      distractedLooks = distracted ? distractedLooks + 1 : 0;
      const nudge = distractedLooks >= 2 ? distracted : null;
      if (nudge && notified !== `${s!.id}:${nudge}`) {
        notified = `${s!.id}:${nudge}`;
        tellOutside(`${nudge} isn’t part of your Deep focus`, s!.remainingMs ? `${Math.ceil(s!.remainingMs / 60_000)} min to go. Back to it?` : 'Back to it?');
      }
      if (!distracted) notified = '';
      set({ status, readAt: Date.now(), nudge, problem: null });
    } catch (error) {
      if (personId !== state.personId) return;
      if (error instanceof NoSuite) set({ status: null, readAt: Date.now() });
      else set({ problem: error instanceof Error ? error.message : String(error) });
    }
  }
  const s = state.status?.session;
  const every = !s || s.paused ? 60_000 : s.kind === 'deep' ? 5_000 : 15_000;
  if (users > 0) timer = window.setTimeout(() => void look(), every);
}

/** A system notification, when the person allowed them (asked when a Deep focus session starts). */
function tellOutside(title: string, body: string) {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState === 'hidden') new Notification(title, { body, tag: 'liferos-focus' });
  } catch {
    // no notifications here
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') void look();
}

/** Follows a person's focus sessions while something on screen shows them. */
function follow(personId: PersonId): () => void {
  users += 1;
  if (state.personId !== personId) {
    distractedLooks = 0;
    set({ personId, status: undefined, nudge: null, problem: null });
  }
  if (users === 1) document.addEventListener('visibilitychange', onVisible);
  void look();
  return () => {
    users -= 1;
    if (users === 0) {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

export function useFocus(personId: PersonId): FocusState {
  useEffect(() => follow(personId), [personId]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

/** How long a session has run now, counted on from the last look. */
export function elapsedNow(s: FocusSession, readAt: number, now = Date.now()): number {
  return s.paused ? s.elapsedMs : s.elapsedMs + Math.max(0, now - readAt);
}

async function act<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const result = await ask<T>(action, { person: state.personId, ...body });
  computerTimeChanged();
  await look();
  return result;
}

/** Starts a session (Deep focus asks once for notifications, for its nudges). */
export async function beginFocus(kind: FocusKind, minutes: number | null): Promise<void> {
  if (kind === 'deep' && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    await Notification.requestPermission().catch(() => undefined);
  }
  await act('begin', { kind, minutes });
}
export const pauseFocus = () => act('pause', {});
export const resumeFocus = () => act('resume', {});
export const endFocus = () => act<{ ended: EndedSession | null }>('end', {});

// ---- A session that ended, until its person has seen it --------------------------------------------------------------

const seenKey = (personId: string) => `liferos.focus.seen.${personId}`;

export function endedUnseen(personId: string, ended: EndedSession | null): EndedSession | null {
  if (!ended) return null;
  try {
    return localStorage.getItem(seenKey(personId)) === ended.id ? null : ended;
  } catch {
    return ended;
  }
}

export function markEndedSeen(personId: string, id: string): void {
  try {
    localStorage.setItem(seenKey(personId), id);
  } catch {
    // shown again next time
  }
  set({});
}

/** Opens the focus clock's panel (from the Temple, say). */
export const OPEN_FOCUS = 'liferos:open-focus';
export const openFocus = () => window.dispatchEvent(new Event(OPEN_FOCUS));

/** "24:13", "1:05:09". */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
