import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { businessStatus, createBusinessTask, readBusinessTask } from '../business';
import { dateLocale } from '../region';

/**
 * The Training coach: an agent in The Business the person picks, LiferOS's own Training
 * coach specialist unless they choose another, opt-in, on a borrowed AI connection. It
 * reads their training through LiferOS's Temple tools and suggests routines and changes they accept; it talks in the
 * chat, and LiferOS gives it a task only when the person asks (a look at their training, or a first plan). The choice is
 * per person on this device, like the Gamemaster's.
 */

export type CoachAsk = 'review' | 'plan';

export interface CoachChoice {
  on: boolean;
  agent?: { id: string; companyId: string; name: string };
  /** The last task: the next waits while it's open. */
  last?: { issueId: string; identifier?: string; at: string; ask: CoachAsk };
  problem?: string;
}

const keyFor = (personId: PersonId) => `liferos.training.coach.v1.${personId}`;
const EVENT = 'liferos:training-coach';
const DEFAULT: CoachChoice = { on: false };
const cache = new Map<string, { raw: string | null; value: CoachChoice }>();
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function coachOf(personId: PersonId): CoachChoice {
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
    const p = raw ? (JSON.parse(raw) as Partial<CoachChoice>) : null;
    if (p && typeof p === 'object') {
      value = {
        on: p.on === true,
        ...(p.agent?.id ? { agent: { id: String(p.agent.id), companyId: String(p.agent.companyId ?? ''), name: String(p.agent.name ?? 'the Training coach') } } : {}),
        ...(p.last?.issueId ? { last: { issueId: String(p.last.issueId), ...(p.last.identifier ? { identifier: String(p.last.identifier) } : {}), at: String(p.last.at ?? ''), ask: p.last.ask === 'plan' ? 'plan' : 'review' } } : {}),
        ...(str(p.problem) ? { problem: p.problem } : {}),
      };
    }
  } catch {
    value = DEFAULT;
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setCoach(personId: PersonId, choice: CoachChoice): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(choice));
  } catch {
    // Storage full or blocked: it stays as it was.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useCoach(personId: PersonId): CoachChoice {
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
    () => coachOf(personId),
    () => DEFAULT,
  );
}

/** What a task asks for. */
export function coachBrief(ask: CoachAsk, name: string, now = new Date()): { title: string; description: string } {
  const today = now.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const rules =
    'Suggest with temple_suggest_routine (each with a one-sentence why that points at what you saw); never change a routine directly from a task. Never record a workout from a task: nobody told you they did it. Mind your safety rules. Close the task with a comment in plain words, kind and specific.';
  if (ask === 'plan') {
    return {
      title: `A first training plan for ${name}`,
      description: [
        `${name} asked for a first training plan in their Temple in LiferOS (today is ${today}).`,
        'Read temple_training (their settings, schedule and equipment; they may have no routines yet) and temple_list_workouts. Suggest one plan of two to four routines that fits their days and equipment, following “A routine that fits” in your instructions; use temple_find_exercises with canDo for exercise ids. If one of LiferOS’s starter plans (Full body 3 days, Upper and lower 4 days, Push pull legs, Five sets of five) fits as it is, say so in your comment.',
        rules,
      ].join('\n\n'),
    };
  }
  return {
    title: `A look at ${name}’s training`,
    description: [
      `${name} asked you to look at their training in their Temple in LiferOS (today is ${today}).`,
      'Follow “A look at their training” in your instructions: read temple_training, temple_list_workouts (days: 28) and temple_training_progress, then close the task with four to six sentences on how it’s going, and suggest at most two changes only where one would clearly help.',
      rules,
    ].join('\n\n'),
  };
}

export type CoachOutcome = 'asked' | 'off' | 'no-business' | 'busy';

/** A task left open longer than this no longer holds the next one back. */
const STUCK_MS = 3 * 3_600_000;

/** Gives the Training coach a task (the person pressed a button). */
export async function askCoach(personId: PersonId, name: string, ask: CoachAsk): Promise<CoachOutcome> {
  const choice = coachOf(personId);
  if (!choice.on || !choice.agent?.id || !choice.agent.companyId) return 'off';
  // LiferOS never starts The Business for this.
  const status = await businessStatus(choice.agent.companyId);
  if (!status?.running) return 'no-business';
  const last = choice.last;
  if (last && Date.now() - Date.parse(last.at) < STUCK_MS) {
    const task = await readBusinessTask(last.issueId).catch(() => null);
    if (task && !['done', 'cancelled'].includes(task.status)) return 'busy';
  }
  try {
    const task = await createBusinessTask(choice.agent.companyId, choice.agent.id, { ...coachBrief(ask, name), priority: 'medium' });
    setCoach(personId, { ...coachOf(personId), last: { issueId: task.issueId, ...(task.identifier ? { identifier: task.identifier } : {}), at: new Date().toISOString(), ask }, problem: undefined });
    return 'asked';
  } catch (error) {
    setCoach(personId, { ...coachOf(personId), problem: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
