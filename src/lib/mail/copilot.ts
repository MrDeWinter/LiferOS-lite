import { useEffect, useRef, useState } from 'react';
import type { PersonId } from '../../types';
import { personStore } from './localStore';
import { createBusinessTask, readBusinessTask, resultBlock } from '../business';

/**
 * The Company as Copilot: an agent the person picks in The Business (Settings → Mail → Your Copilot) does what
 * Outlook's Copilot does: summarises a conversation, drafts or coaches a reply, catches the person up, prepares and
 * recaps meetings, finds a time, translates. Each request is a task for that agent carrying only what the person is
 * looking at, with the shape its answer must have; the answer is the `liferos-result` block of its comment (as the
 * Career coach and the Mail assistant answer). Nothing is ever sent or changed by it: drafts go into the editor,
 * invitations into the meeting form, for the person to check.
 *
 * The Business runs on the computer (the desktop app); on the website the Copilot says so.
 */

export interface CopilotChoice {
  companyId: string;
  agentId: string;
  /** For showing who it is. */
  agentName?: string;
  companyName?: string;
}

interface CopilotState {
  choice: CopilotChoice | null;
}

const store = personStore<CopilotState>('liferos.mail.copilot.v1', { choice: null });

export const copilotOf = (personId: PersonId) => store.read(personId).choice;
export const useCopilotChoice = (personId: PersonId) => store.use(personId).choice;
export const setCopilot = (personId: PersonId, choice: CopilotChoice | null) => store.update(personId, () => ({ choice }));

export type CopilotKind = 'summary' | 'draft' | 'coach' | 'catch-up' | 'schedule' | 'prepare' | 'recap' | 'translate' | 'ask' | 'rule';

export const COPILOT_TITLES: Record<CopilotKind, string> = {
  summary: 'Summarise an email conversation',
  draft: 'Draft a reply',
  coach: 'Coach a draft',
  'catch-up': 'Catch me up',
  schedule: 'Schedule from an email',
  prepare: 'Prepare for a meeting',
  recap: 'Recap a meeting',
  translate: 'Translate an email',
  ask: 'A question about my mail',
  rule: 'An email for you, from a Mail rule',
};

export class CopilotProblem extends Error {}

const POLL_MS = 3000;
const WAIT_MS = 10 * 60_000;

/**
 * A request to the Copilot: the task's brief, the data it may read (JSON, trimmed by the caller), and the answer's
 * shape. Answers the issue the task became (for following it).
 */
export async function askCopilot(personId: PersonId, kind: CopilotKind, request: { brief: string; data: unknown; shape: string; title?: string }): Promise<{ issueId: string; identifier?: string }> {
  const choice = copilotOf(personId);
  if (!choice) throw new CopilotProblem('Pick your Copilot first: an agent in The Business (Settings → Mail → Your Copilot).');
  const description = [
    `LiferOS asks you, as ${choice.agentName ?? 'the person’s Copilot'}, for this: ${COPILOT_TITLES[kind]}.`,
    '',
    request.brief.trim(),
    '',
    'Work only from what is below and what you were told. Never invent facts, names, dates or promises. Write in the language the email or the person uses unless told otherwise. Don’t send, move or change anything yourself: LiferOS shows your answer to the person, who decides.',
    '',
    'What LiferOS gives you (JSON):',
    '```json',
    JSON.stringify(request.data, null, 1).slice(0, 60_000),
    '```',
    '',
    'Answer with one comment that ends with a fenced block marked liferos-result holding JSON of exactly this shape:',
    '```',
    request.shape.trim(),
    '```',
  ].join('\n');
  return createBusinessTask(choice.companyId, choice.agentId, { title: request.title ?? COPILOT_TITLES[kind], description, priority: 'high' });
}

/** Waits for the Copilot's answer to a request: its result block, or a problem in words. */
export async function copilotAnswer(issueId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    if (signal?.aborted) throw new CopilotProblem('Stopped.');
    const task = await readBusinessTask(issueId).catch(() => null);
    if (task === null) throw new CopilotProblem('The task for your Copilot isn’t in The Business any more.');
    for (const comment of task.comments) {
      const result = resultBlock(comment);
      if (result) return result;
    }
    if (task.status === 'cancelled') throw new CopilotProblem('The task for your Copilot was cancelled in The Business.');
    await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
  }
  throw new CopilotProblem('Your Copilot hasn’t answered in ten minutes. It may still be working: look in The Company.');
}

export interface CopilotRun<T> {
  state: 'idle' | 'asking' | 'done' | 'failed';
  result: T | null;
  problem: string | null;
  /** The task in The Business, to open it there. */
  identifier?: string;
  start: (request: { brief: string; data: unknown; shape: string; title?: string }) => void;
  reset: () => void;
}

/** One Copilot request at a time from a screen: start it, then its answer (or why not) arrives. */
export function useCopilotRun<T>(personId: PersonId, kind: CopilotKind, read: (result: Record<string, unknown>) => T): CopilotRun<T> {
  const [state, setState] = useState<CopilotRun<T>['state']>('idle');
  const [result, setResult] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState<string | undefined>();
  const abort = useRef<AbortController | null>(null);
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => () => abort.current?.abort(), []);
  return {
    state,
    result,
    problem,
    identifier,
    start: (request) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState('asking');
      setProblem(null);
      setResult(null);
      void (async () => {
        try {
          const task = await askCopilot(personId, kind, request);
          if (controller.signal.aborted) return;
          setIdentifier(task.identifier);
          const answer = await copilotAnswer(task.issueId, controller.signal);
          if (controller.signal.aborted) return;
          setResult(reader.current(answer));
          setState('done');
        } catch (error) {
          if (controller.signal.aborted) return;
          setProblem(error instanceof Error ? error.message : String(error));
          setState('failed');
        }
      })();
    },
    reset: () => {
      abort.current?.abort();
      setState('idle');
      setResult(null);
      setProblem(null);
    },
  };
}
