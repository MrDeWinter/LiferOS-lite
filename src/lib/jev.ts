/**
 * Jev, TypeSafe's decision model: given a short text and typed questions, it
 * answers each with probabilities, in well under a second. LiferOS asks it
 * through OpenRouter's Decisions API with the person's own OpenRouter key
 * (Settings → Keys & connections; kept in this browser and sent only to
 * OpenRouter). It's for quick typed decisions, such as which kind of email
 * this is; open-ended work stays with The Business's agents.
 *
 * The request and answer shapes match the Automation wing's AI Router
 * (core/activepieces …/execute/jobs/ai/route.ts), which uses the same model.
 */

export const JEV_MODEL = 'typesafe/jev-1.13';
const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';
const KEY_URL = 'https://openrouter.ai/api/v1/key';
export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/settings/keys';
const TIMEOUT_MS = 12_000;

/** One answer from a list of named options (always include an "otherwise" one), or a yes/no. */
export type JevQuestion = { type: 'choice'; instructions: string; criteria: Record<string, string> } | { type: 'noul'; instructions: string };

export interface JevAnswer {
  /** For a choice: the option picked, and how likely each option is (0–1). */
  choice?: string;
  probabilities?: Record<string, number>;
  /** For a yes/no: how likely "yes" is (0–1). */
  noul?: number;
}

export class JevProblem extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const plainProblem = (status: number, detail: string) =>
  status === 401 || status === 403
    ? 'OpenRouter didn’t accept the key. Check it in Settings → Keys & connections.'
    : status === 402
      ? 'Your OpenRouter account is out of credit. Add some at openrouter.ai to keep sorting with Jev.'
      : status === 429
        ? 'Jev is busy right now (too many requests). LiferOS tries again later.'
        : `Jev didn’t answer (${status}${detail ? `: ${detail}` : ''}).`;

async function call(url: string, key: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'LiferOS', ...(init.headers ?? {}) },
    });
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!response.ok) throw new JevProblem(plainProblem(response.status, body?.error?.message ?? ''), response.status);
    return body;
  } catch (error) {
    if (error instanceof JevProblem) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw new JevProblem('Jev took too long to answer. LiferOS tries again later.');
    throw new JevProblem('Jev couldn’t be reached. Are you online?');
  } finally {
    window.clearTimeout(timer);
  }
}

/** Asks Jev about `state` (plain text). Answers by question key. */
export async function askJev(key: string, state: string, questions: Record<string, JevQuestion>): Promise<Record<string, JevAnswer>> {
  const body = (await call(DECISIONS_URL, key, {
    method: 'POST',
    body: JSON.stringify({ model: JEV_MODEL, state: { text: state }, questions }),
  })) as { answers?: Record<string, JevAnswer | undefined> } | null;
  if (!body?.answers || typeof body.answers !== 'object') throw new JevProblem('Jev answered in a way LiferOS doesn’t understand.');
  const answers: Record<string, JevAnswer> = {};
  for (const [name, answer] of Object.entries(body.answers)) if (answer) answers[name] = answer;
  return answers;
}

/** Checks an OpenRouter key (free: no decision is made). Answers the credit left, when the key has a limit. */
export async function testOpenRouterKey(key: string): Promise<{ creditLeft: number | null }> {
  const body = (await call(KEY_URL, key)) as { data?: { limit?: number | null; usage?: number } } | null;
  const limit = body?.data?.limit;
  return { creditLeft: typeof limit === 'number' ? Math.max(0, limit - (body?.data?.usage ?? 0)) : null };
}

/** The option picked and how sure Jev is of it (0–1). */
export function bestChoice(answer: JevAnswer | undefined): { choice: string; sure: number } | null {
  if (!answer?.choice) return null;
  const sure = answer.probabilities?.[answer.choice];
  return { choice: answer.choice, sure: typeof sure === 'number' ? sure : 1 };
}
