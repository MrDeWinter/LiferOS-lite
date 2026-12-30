import { useSyncExternalStore } from 'react';
import { dayOfTime } from './days';
import type { BreathPattern, RitualStyle, TempleEntry } from './record';
import { record, templeState } from './store';

/**
 * The Ritual Timer: a calm, timed session of meditation, breathwork or plain
 * stillness, with an optional breathing guide. It locks nothing: the person
 * can open their own guided session (a video, a track) and the timer keeps
 * counting in the background, from its start time, so a hidden tab or even a
 * reload never loses it (kept in this browser, per person). Finished minutes
 * earn Spirit · Stillness.
 */

export const RITUAL_XP_PER_MINUTE = 2;
/** Shorter than this doesn't count. */
export const MIN_RITUAL_MINUTES = 3;
export const RITUAL_MINUTES = [5, 10, 15, 20, 30];
/** A gentle bell during the ritual, every so many minutes (0: none). */
export const RITUAL_INTERVALS: { value: number; label: string }[] = [
  { value: 0, label: 'No bell' },
  { value: 1, label: 'Every minute' },
  { value: 2, label: 'Every 2 min' },
  { value: 5, label: 'Every 5 min' },
  { value: 10, label: 'Every 10 min' },
];

export const RITUAL_STYLES: { value: RitualStyle; label: string; about: string }[] = [
  { value: 'meditation', label: 'Meditation', about: 'Sit, settle and notice' },
  { value: 'breathwork', label: 'Breathwork', about: 'Breathe with a steady rhythm' },
  { value: 'stillness', label: 'Stillness', about: 'No guidance, just quiet' },
];

export interface BreathPhase {
  say: string;
  seconds: number;
  /** What the circle does: grow, shrink, or rest. */
  move: 'in' | 'out' | 'hold';
}

export const PATTERNS: Record<BreathPattern, { label: string; phases: BreathPhase[] }> = {
  none: { label: 'No breathing guide', phases: [] },
  box: {
    label: 'Box breathing (4 · 4 · 4 · 4)',
    phases: [
      { say: 'Breathe in', seconds: 4, move: 'in' },
      { say: 'Hold', seconds: 4, move: 'hold' },
      { say: 'Breathe out', seconds: 4, move: 'out' },
      { say: 'Hold', seconds: 4, move: 'hold' },
    ],
  },
  relax: {
    label: 'Relaxing breath (4 · 7 · 8)',
    phases: [
      { say: 'Breathe in', seconds: 4, move: 'in' },
      { say: 'Hold', seconds: 7, move: 'hold' },
      { say: 'Breathe out slowly', seconds: 8, move: 'out' },
    ],
  },
  calm: {
    label: 'Calm breathing (5 · 5)',
    phases: [
      { say: 'Breathe in', seconds: 5.5, move: 'in' },
      { say: 'Breathe out', seconds: 5.5, move: 'out' },
    ],
  },
};

export type Feel = 'calmer' | 'same' | 'tense';
export const FEELINGS: { value: Feel; label: string }[] = [
  { value: 'calmer', label: 'Calmer' },
  { value: 'same', label: 'About the same' },
  { value: 'tense', label: 'Still tense' },
];

export interface RitualSettings {
  title: string;
  style: RitualStyle;
  minutes: number;
  pattern: BreathPattern;
  link?: string;
  /** A soft chime when the time is up. */
  sound: boolean;
  /** A gentle bell every so many minutes while it runs (0: none). */
  interval: number;
}

export interface RunningRitual extends RitualSettings {
  id: string;
  startedAt: number;
  /** Set while paused. */
  pausedAt?: number;
  /** Time spent paused so far. */
  pausedMs: number;
  /** Set once it's over (time up, or ended early). */
  finishedAt?: number;
  minutesDone?: number;
  feel?: Feel;
}

export type RitualView = 'closed' | 'setup' | 'open' | 'mini';

interface RitualState {
  personId: string | null;
  running: RunningRitual | null;
  view: RitualView;
}

let state: RitualState = { personId: null, running: null, view: 'closed' };
const listeners = new Set<() => void>();
const keyFor = (personId: string) => `liferos.temple.ritual.${personId}`;

function set(next: RitualState) {
  state = next;
  if (next.personId) {
    try {
      if (next.running) localStorage.setItem(keyFor(next.personId), JSON.stringify(next.running));
      else localStorage.removeItem(keyFor(next.personId));
    } catch {
      // Kept for this tab only.
    }
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const ritualState = () => state;
export const useRitual = () => useSyncExternalStore(subscribe, ritualState, ritualState);

/** Whose ritual this window shows (App: whoever uses LiferOS); one left running is picked up again. */
export function connectRitual(personId: string): void {
  if (state.personId === personId) return;
  let running: RunningRitual | null = null;
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(personId)) ?? 'null') as RunningRitual | null;
    if (raw && typeof raw.startedAt === 'number' && typeof raw.minutes === 'number') running = { ...raw, interval: typeof raw.interval === 'number' ? raw.interval : 0 };
  } catch {
    running = null;
  }
  state = { personId, running, view: running ? (running.finishedAt ? 'open' : 'mini') : 'closed' };
  for (const listener of listeners) listener();
}

/** Time spent in the ritual so far (pauses left out). */
export function elapsedMs(r: RunningRitual, now = Date.now()): number {
  const end = r.finishedAt ?? r.pausedAt ?? now;
  return Math.max(0, end - r.startedAt - r.pausedMs);
}

export const plannedMs = (r: RitualSettings) => r.minutes * 60_000;
export const remainingMs = (r: RunningRitual, now = Date.now()) => Math.max(0, plannedMs(r) - elapsedMs(r, now));

export const openRitual = () => set({ ...state, view: state.running ? 'open' : 'setup' });
export const minimizeRitual = () => set({ ...state, view: state.running ? 'mini' : 'closed' });
export const closeRitualSetup = () => set({ ...state, view: 'closed' });

export function startRitual(settings: RitualSettings): RunningRitual {
  const running: RunningRitual = { ...settings, id: `ritual-${Date.now().toString(36)}`, startedAt: Date.now(), pausedMs: 0 };
  set({ ...state, running, view: 'open' });
  return running;
}

export function pauseRitual(): void {
  const r = state.running;
  if (!r || r.pausedAt || r.finishedAt) return;
  set({ ...state, running: { ...r, pausedAt: Date.now() } });
}

export function resumeRitual(): void {
  const r = state.running;
  if (!r || !r.pausedAt || r.finishedAt) return;
  set({ ...state, running: { ...r, pausedMs: r.pausedMs + (Date.now() - r.pausedAt), pausedAt: undefined } });
}

/** Over: time up (`at` is when it ran out) or ended early. Its minutes go on the record. */
export function finishRitual(at = Date.now()): void {
  const r = state.running;
  if (!r || r.finishedAt) return;
  // A pause still going counts as paused up to now; it can't run past its planned end.
  const pausedMs = r.pausedAt ? r.pausedMs + Math.max(0, at - r.pausedAt) : r.pausedMs;
  const finishedAt = Math.min(at, r.startedAt + pausedMs + plannedMs(r));
  const done: RunningRitual = { ...r, pausedAt: undefined, pausedMs, finishedAt };
  done.minutesDone = Math.floor(elapsedMs(done) / 60_000);
  set({ ...state, running: done, view: state.view === 'closed' ? 'mini' : state.view });
  recordRitual(done);
}

/** Checks whether the time is up (the timer's tick, and when the tab comes back). */
export function checkRitual(now = Date.now()): void {
  const r = state.running;
  if (r && !r.finishedAt && !r.pausedAt && remainingMs(r, now) <= 0) finishRitual(r.startedAt + r.pausedMs + plannedMs(r));
}

export function setFeel(feel: Feel): void {
  const r = state.running;
  if (!r) return;
  const next = { ...r, feel };
  set({ ...state, running: next });
  recordRitual(next);
}

/** Done with it: the timer closes. */
export const dismissRitual = () => set({ ...state, running: null, view: 'closed' });

const styleWord = (style: RitualStyle) => RITUAL_STYLES.find((s) => s.value === style)?.label ?? 'Ritual';

/** The ritual's entry (replaced when the feeling is added); nothing under the shortest that counts. */
function recordRitual(r: RunningRitual): void {
  const s = templeState();
  if (s.status !== 'ready' || s.personId !== state.personId) return;
  recordRitualDone({ key: r.id, title: r.title, style: r.style, minutes: r.minutesDone ?? 0, startedAt: r.startedAt, finishedAt: r.finishedAt ?? Date.now(), feel: r.feel });
}

/**
 * A ritual's minutes on the record, under its own key (so the same ritual told twice, or told again with how it
 * felt, is one entry): this window's timer, or one that ran on the person's phone (LiferCompanion). Answers false
 * when it's too short to count.
 */
export function recordRitualDone(r: { key: string; title: string; style: RitualStyle; minutes: number; startedAt: number; finishedAt: number; feel?: Feel }): boolean {
  if (!(r.minutes >= MIN_RITUAL_MINUTES)) return false;
  const feel = r.feel ? `, ${FEELINGS.find((f) => f.value === r.feel)?.label.toLowerCase()}` : '';
  const entry: TempleEntry = {
    kind: 'ritual',
    label: `${r.title || styleWord(r.style)}, ${r.minutes} min${feel}`,
    at: new Date(r.finishedAt).toISOString(),
    xp: { 'spirit.stillness': r.minutes * RITUAL_XP_PER_MINUTE },
    amount: r.minutes,
  };
  record({ day: dayOfTime(new Date(r.startedAt).toISOString()), replace: { [r.key]: entry } });
  return true;
}

/** "07:42" */
export function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// ---- The chime ----------------------------------------------------------------------------------

/**
 * A soft two-note bell, made by the browser (no sound file). Scheduled on the audio clock when the
 * ritual starts or resumes, so it rings on time even while the tab is in the background; cancelled on
 * pause or end. Needs the start click (browsers only allow sound after one).
 */
let audio: AudioContext | null = null;
let scheduled: OscillatorNode[] = [];

export function prepareSound(): void {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

export function cancelChime(): void {
  for (const osc of scheduled) {
    try {
      osc.stop();
    } catch {
      // Already done.
    }
  }
  scheduled = [];
}

/** One soft note at `at` (the audio clock), fading over `fade` seconds. */
function note(at: number, freq: number, peak: number, fade: number): void {
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + fade);
  osc.connect(gain).connect(audio.destination);
  osc.start(at);
  osc.stop(at + fade + 0.1);
  scheduled.push(osc);
}

/** The end: two notes, in `seconds` (0 = now). */
function endChime(seconds: number): void {
  if (!audio) return;
  const start = audio.currentTime + Math.max(0, seconds);
  note(start, 660, 0.18, 2.6);
  note(start + 0.35, 880, 0.18, 2.6);
}

/** Rings the end chime now (a ritual that finished without its sounds scheduled). */
export function scheduleChime(seconds: number): void {
  cancelChime();
  endChime(seconds);
}

/**
 * Everything the ritual will ring from now: its interval bells (a single quieter note at each
 * whole interval since the start) and the end chime, each as it's chosen. Called when it starts or
 * goes on after a pause; a pause cancels them.
 */
export function scheduleRitualSounds(r: RunningRitual, now = Date.now()): void {
  cancelChime();
  if (!audio || r.finishedAt || r.pausedAt) return;
  const elapsed = elapsedMs(r, now) / 1000;
  const planned = plannedMs(r) / 1000;
  if (r.interval > 0) {
    const step = r.interval * 60;
    for (let t = Math.ceil((elapsed + 0.5) / step) * step; t < planned - 1; t += step) note(audio.currentTime + (t - elapsed), 528, 0.11, 1.8);
  }
  if (r.sound) endChime(planned - elapsed);
}
