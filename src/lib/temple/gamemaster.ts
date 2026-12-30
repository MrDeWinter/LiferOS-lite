import { useEffect, useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { businessStatus, createBusinessTask, readBusinessTask } from '../business';
import { listConnections } from '../connector/client';
import { dateLocale, startOfWeek } from '../region';
import { dayKey } from './days';
import { questProgress } from './quests';
import type { TempleQuest } from './record';
import { onTempleChange, templeState } from './store';

/**
 * The Temple's Gamemaster: an agent in The Business the person picks (LiferOS's own Gamemaster specialist unless
 * they choose another) that suggests quests. LiferOS gives it a task, from the person's Temple leader window while The
 * Business is running, when there's a reason to (each one the person can switch off):
 * - once a week, from the week's first day;
 * - when every open quest is done and no suggestion is waiting (once a day at most, and only after a quest was
 *   finished since its last task);
 * - after the morning preview, for what the person set out to do or wants in their life (once a day);
 * - after the evening review, for tomorrow (once a day).
 * The morning and evening ones need it to be allowed to read the journal, where previews and reviews are. One task at a
 * time: while the last is still open, the next waits. It reads the person's Temple through its LiferOS tools (the
 * Temple area, Settings → AI connections) and answers with suggestions the person accepts or passes on. It never gives
 * XP. The choice is per person on this device.
 */

export type GamemasterReason = 'week' | 'done' | 'morning' | 'evening' | 'asked';
export type GamemasterWhen = Record<'week' | 'done' | 'morning' | 'evening', boolean>;

export interface GamemasterChoice {
  on: boolean;
  agent?: { id: string; companyId: string; name: string };
  /** When it's asked by itself (all on unless the person switched one off). */
  when?: Partial<GamemasterWhen>;
  /** The week it was last asked about (its first day), the task, and when. */
  asked?: { week: string; issueId: string; identifier?: string; at: string };
  /** The day each daily reason was last asked about. */
  askedFor?: Partial<Record<'done' | 'morning' | 'evening', string>>;
  /** The last task, whatever its reason: the next waits while it's open. */
  last?: { issueId: string; identifier?: string; at: string; reason: GamemasterReason };
  /** Why the last ask didn't go, said in Settings. */
  problem?: string;
}

export const WHEN_CHOICES: { key: keyof GamemasterWhen; label: string; says: string; journal?: boolean }[] = [
  { key: 'week', label: 'Each week', says: 'From your week’s first day: a look at your week and up to three quests.' },
  { key: 'done', label: 'When you’ve done all your quests', says: 'Once your open quests are finished and nothing is waiting, more for the rest of the week.' },
  { key: 'morning', label: 'After your morning preview', says: 'Quests for what you set out to do today, or something you want in your life and can act on.', journal: true },
  { key: 'evening', label: 'After your evening review', says: 'A quest for tomorrow, only when your day gives it a reason.', journal: true },
];

const keyFor = (personId: PersonId) => `liferos.temple.gamemaster.v1.${personId}`;
const EVENT = 'liferos:temple-gamemaster';
const DEFAULT: GamemasterChoice = { on: false };
const cache = new Map<string, { raw: string | null; value: GamemasterChoice }>();
const REASONS: GamemasterReason[] = ['week', 'done', 'morning', 'evening', 'asked'];
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function gamemasterOf(personId: PersonId): GamemasterChoice {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return DEFAULT;
  }
  const kept = cache.get(personId);
  if (kept && kept.raw === raw) return kept.value;
  let value = DEFAULT;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<GamemasterChoice>) : null;
    if (p && typeof p === 'object') {
      const when = p.when && typeof p.when === 'object' ? Object.fromEntries(WHEN_CHOICES.map((c) => [c.key, p.when![c.key] !== false])) : undefined;
      const askedFor = p.askedFor && typeof p.askedFor === 'object' ? Object.fromEntries((['done', 'morning', 'evening'] as const).filter((k) => str(p.askedFor![k])).map((k) => [k, p.askedFor![k]])) : undefined;
      value = {
        on: p.on === true,
        ...(p.agent?.id ? { agent: { id: String(p.agent.id), companyId: String(p.agent.companyId ?? ''), name: String(p.agent.name ?? 'the Gamemaster') } } : {}),
        ...(when ? { when } : {}),
        ...(p.asked?.week && p.asked.issueId
          ? { asked: { week: String(p.asked.week), issueId: String(p.asked.issueId), ...(p.asked.identifier ? { identifier: String(p.asked.identifier) } : {}), at: String(p.asked.at ?? '') } }
          : {}),
        ...(askedFor ? { askedFor } : {}),
        ...(p.last?.issueId
          ? { last: { issueId: String(p.last.issueId), ...(p.last.identifier ? { identifier: String(p.last.identifier) } : {}), at: String(p.last.at ?? ''), reason: REASONS.includes(p.last.reason as GamemasterReason) ? p.last.reason! : 'asked' } }
          : {}),
        ...(str(p.problem) ? { problem: p.problem } : {}),
      };
    }
  } catch {
    value = DEFAULT;
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setGamemaster(personId: PersonId, choice: GamemasterChoice): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(choice));
  } catch {
    // Storage full or blocked: it stays as it was.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useGamemaster(personId: PersonId): GamemasterChoice {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => {
        if (e.key === keyFor(personId)) onChange();
      };
      window.addEventListener(EVENT, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => gamemasterOf(personId),
    () => DEFAULT,
  );
}

/** Whether it's asked by itself for this reason (on unless switched off). */
export const asksWhen = (choice: GamemasterChoice, key: keyof GamemasterWhen) => choice.when?.[key] !== false;

/** The first day of this week, in the person's own week order. */
export const thisWeek = (now = new Date()) => dayKey(startOfWeek(now));

// ---- What each task says ------------------------------------------------------------------------------------

const RULES =
  'If your tools include temple_calendar, look at what’s on first, so each quest fits around their days. Each quest: small enough to do in the time it’s for, a reward that matches the effort (10, 25, 50 or 100 XP), and a one-sentence why in plain words that points at what you saw. Prefer what LiferOS counts by itself (temple_list_quests lists every track) and use claim for the rest; link it to a goal when it’s a step toward one. When they train (temple_training has routines, or temple_list_workouts has workouts), a training quest may fit: training-sessions, training-sets, training-bests and training-cardio count recorded workouts by themselves, and activities, run-km, foot-km and ride-km count runs, walks, hikes and rides (aim one at what temple_activity_history shows, a little more at most); aim it at what their plan and the week’s muscles show (a planned session that keeps slipping, a muscle group under the guide), never more than their plan already asks, and nothing that loads a part they said hurts. If your tools include temple_games and they play the Academy’s games, you may also suggest what should hurt them there (temple_suggest_game_rules), only when what you read gives a reason and none is waiting. Never suggest what they already have, or one they passed on lately. Never claim anything for them here: nobody told you they did it. They accept or pass on each suggestion in the Temple or on their phone. Close this task with one or two kind, specific sentences on what you suggested and why (or why nothing), without quoting the journal.';

/** What a task asks for, by its reason. */
export function gamemasterBrief(reason: GamemasterReason, name: string, now = new Date()): { title: string; description: string } {
  const today = now.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const first = new Date(`${thisWeek(now)}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const read = 'Read their Temple first with your temple_… tools (temple_overview, temple_activity, temple_list_quests, temple_list_goals, temple_list_habits; their training with temple_training and temple_training_progress when your tools include them; their journal and body only if your tools include them).';
  switch (reason) {
    case 'morning':
      return {
        title: `Quests from ${name}’s morning`,
        description: [
          `${name} just saved today’s morning preview in their Temple in LiferOS (today is ${today}).`,
          `Read it with temple_read_journal (days: 2), and look at their quests and goals. For what they set out to do today, and for anything they wrote that they want in their life and can do something about, suggest a quest where one would help them do it: for today (a one-off with today as its last day) or for this week. Two at most, and none when nothing fits.`,
          RULES,
        ].join('\n\n'),
      };
    case 'evening':
      return {
        title: `A quest from ${name}’s evening`,
        description: [
          `${name} just saved today’s evening review in their Temple in LiferOS (today is ${today}).`,
          `Read today’s page, preview and review with temple_read_journal (days: 2), and their quests and habits. Suggest one quest for tomorrow or the rest of this week only when the day gives a reason: something they missed and still want to do, something they want in their life that they can act on, a habit that slipped. One at most, and none when nothing calls for it.`,
          RULES,
        ].join('\n\n'),
      };
    case 'done':
      return {
        title: `More quests for ${name}`,
        description: [
          `${name} has finished every open quest in their Temple in LiferOS and has no suggestions waiting (today is ${today}; the week began on ${first}).`,
          `${read} Suggest up to three quests for the rest of this week that build on what they just did, or on what went quiet.`,
          RULES,
        ].join('\n\n'),
      };
    default:
      return {
        title: reason === 'asked' ? `Quests for ${name}, asked for` : `This week’s quests for ${name}`,
        description: [
          `Suggest this week’s quests for ${name} in their Temple in LiferOS: the week that began on ${first} (today is ${today}).${reason === 'asked' ? ' They asked for them themselves.' : ''}`,
          `Follow “The weekly quests” in your instructions. ${read} Suggest three quests at most, with temple_suggest_quest.`,
          RULES,
        ].join('\n\n'),
      };
  }
}

// ---- Asking ------------------------------------------------------------------------------------------------------

export type AskOutcome = 'asked' | 'already' | 'off' | 'no-business' | 'busy';

/** A task left open longer than this no longer holds the next one back (an agent that got stuck). */
const STUCK_MS = 3 * 3_600_000;

/** Whether the last task is still being worked on. */
async function lastStillOpen(choice: GamemasterChoice): Promise<boolean> {
  const last = choice.last;
  if (!last || Date.now() - Date.parse(last.at) > STUCK_MS) return false;
  const task = await readBusinessTask(last.issueId).catch(() => null);
  return Boolean(task && !['done', 'cancelled'].includes(task.status));
}

/**
 * Gives the Gamemaster a task for this reason (`force`: the person pressed Ask now, so it goes even while another is
 * open). Answers what happened.
 */
export async function askGamemaster(personId: PersonId, name: string, reason: GamemasterReason, { force = false } = {}): Promise<AskOutcome> {
  const choice = gamemasterOf(personId);
  if (!choice.on || !choice.agent?.id || !choice.agent.companyId) return 'off';
  const week = thisWeek();
  const today = dayKey();
  if (!force && reason === 'week' && choice.asked?.week === week) return 'already';
  if (!force && (reason === 'done' || reason === 'morning' || reason === 'evening') && choice.askedFor?.[reason] === today) return 'already';
  // LiferOS never starts The Business for this: it asks the next time The Business runs.
  const status = await businessStatus(choice.agent.companyId);
  if (!status?.running) return 'no-business';
  if (!force && (await lastStillOpen(choice))) return 'busy';
  try {
    const task = await createBusinessTask(choice.agent.companyId, choice.agent.id, { ...gamemasterBrief(reason, name), priority: 'medium' });
    const at = new Date().toISOString();
    const made = { issueId: task.issueId, ...(task.identifier ? { identifier: task.identifier } : {}), at };
    const now = gamemasterOf(personId);
    setGamemaster(personId, {
      ...now,
      last: { ...made, reason },
      ...(reason === 'week' || reason === 'asked' ? { asked: { ...made, week } } : {}),
      ...(reason === 'done' || reason === 'morning' || reason === 'evening' ? { askedFor: { ...now.askedFor, [reason]: today } } : {}),
      problem: undefined,
    });
    return 'asked';
  } catch (error) {
    setGamemaster(personId, { ...gamemasterOf(personId), problem: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

/** Asks for this week's quests (the button and the weekly ask). */
export const askForWeeklyQuests = (personId: PersonId, name: string, { force = false } = {}) => askGamemaster(personId, name, force ? 'asked' : 'week', { force });

// ---- When to ask -------------------------------------------------------------------------------------------------

/** A preview or review is asked about this long after it was saved (the person may still be changing it). */
const SETTLE_MS = 60_000;

/** Every open quest is done, nothing suggested is waiting, and a quest was finished since the Gamemaster's last task. */
export function allQuestsDone(quests: TempleQuest[], days: Parameters<typeof questProgress>[1], today: string, since: string): boolean {
  if (quests.some((q) => q.suggested)) return false;
  const mine = quests.filter((q) => !q.suggested);
  if (!mine.length || mine.some((q) => !questProgress(q, days, today).done)) return false;
  return Object.values(days).some((d) => Object.values(d.entries).some((e) => e.kind === 'quest-done' && e.at > since));
}

/** Whether the chosen agent may read the journal (where previews and reviews are), from its LiferOS connection. */
let journalCache: { key: string; at: number; value: boolean } | null = null;
async function mayReadJournal(personId: PersonId, agentId: string, companyId: string): Promise<boolean> {
  const key = `${personId}:${agentId}`;
  if (journalCache?.key === key && Date.now() - journalCache.at < 5 * 60_000) return journalCache.value;
  const { connections } = await listConnections(personId).catch(() => ({ connections: [] as Awaited<ReturnType<typeof listConnections>>['connections'] }));
  const own = connections.find((c) => c.business?.agentId === agentId);
  const org = connections.find((c) => c.app === 'business' && c.business?.companyId === companyId && !c.business.agentId);
  const access = own?.access ?? (org && !org.business?.perAgent ? org.access : undefined);
  const value = Boolean(access?.temple?.rights?.journal?.read);
  journalCache = { key, at: Date.now(), value };
  return value;
}

/** The reason to ask now, if there is one (the oldest kind of reason first), or the time to look again. */
async function dueReason(personId: PersonId, choice: GamemasterChoice): Promise<{ reason: GamemasterReason } | { later: number } | null> {
  const s = templeState();
  if (s.status !== 'ready' || s.personId !== personId || !choice.agent) return null;
  const today = dayKey();
  if (asksWhen(choice, 'week') && choice.asked?.week !== thisWeek()) return { reason: 'week' };
  const page = s.journal[today];
  const journal = (asksWhen(choice, 'morning') || asksWhen(choice, 'evening')) && (page?.morning || page?.evening) ? await mayReadJournal(personId, choice.agent.id, choice.agent.companyId) : false;
  for (const kind of ['evening', 'morning'] as const) {
    const saved = page?.[kind];
    // A morning preview read with the evening review already there is the evening's to answer.
    if (!saved || !journal || !asksWhen(choice, kind) || choice.askedFor?.[kind] === today || (kind === 'morning' && page?.evening)) continue;
    const waited = Date.now() - Date.parse(saved.at);
    if (waited < SETTLE_MS) return { later: SETTLE_MS - waited + 1000 };
    return { reason: kind };
  }
  if (asksWhen(choice, 'done') && choice.askedFor?.done !== today) {
    const quests = s.items.filter((i): i is TempleQuest => i.kind === 'quest');
    if (allQuestsDone(quests, s.days, today, choice.last?.at ?? '')) return { reason: 'done' };
  }
  return null;
}

/**
 * The Gamemaster's tasks, in the person's Temple leader window: when LiferOS opens, a little after each change in the
 * Temple (a preview saved, a quest finished, on any device), when LiferOS is back on screen, and every five minutes.
 */
export function useGamemasterRunner(personId: PersonId, name: string): void {
  const choice = useGamemaster(personId);
  const on = choice.on && Boolean(choice.agent?.id);
  useEffect(() => {
    if (!on) return;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const due = await dueReason(personId, gamemasterOf(personId));
        if (due && 'later' in due) soon(due.later);
        else if (due) await askGamemaster(personId, name, due.reason);
      } catch {
        // said in Settings (the choice's problem); tried again later
      } finally {
        busy = false;
      }
    };
    const soon = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, ms);
    };
    soon(20_000);
    const stop = onTempleChange(() => soon(5000));
    const every = setInterval(() => void run(), 5 * 60_000);
    const back = () => void run();
    document.addEventListener('visibilitychange', back);
    return () => {
      stop();
      if (timer) clearTimeout(timer);
      clearInterval(every);
      document.removeEventListener('visibilitychange', back);
    };
  }, [personId, name, on]);
}
