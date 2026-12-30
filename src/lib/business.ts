/**
 * The Business (Paperclip, the AI workforce in LiferOS's desktop suite), as
 * LiferOS's own parts see it: whether it's running, its organizations and
 * agents, and LiferOS's agents in it (the Career coach, the Mail assistant,
 * the journal companion). See vite-plugins/careerCoach.mjs. On the web
 * version there's no Business, and these answer null.
 */

export type LiferosAgentKind = 'career-coach' | 'mail-assistant' | 'gamemaster' | 'social-media-manager' | 'training-coach';

export interface BusinessAgent {
  id: string;
  name: string;
  adapterType: string;
  model: string | null;
  status?: string;
}

export interface BusinessStatus {
  running: boolean;
  companyId?: string;
  companies: { id: string; name: string; prefix: string }[];
  /** The organization's own agents (whose AI connection a LiferOS agent can use). */
  agents: BusinessAgent[];
  /** The organization's lead agent, and whether it has LiferOS's guide. */
  lead?: { id: string; name: string; knowsLiferOS: boolean } | null;
  coach: BusinessAgent | null;
  mailAssistant: BusinessAgent | null;
  /** The Temple's journal companion (on LiferOS's fast chat adapter). */
  journalCompanion?: BusinessAgent | null;
  /** The Temple's Gamemaster (LiferOS's specialist). */
  gamemaster?: BusinessAgent | null;
  /** The food log's Food reader (on LiferOS's fast chat adapter: reads meal photos). */
  foodReader?: BusinessAgent | null;
  /** Worlds' Worldbuilding helper (on LiferOS's fast chat adapter: sorts a guided card's answers). */
  worldHelper?: BusinessAgent | null;
  /** The Temple's Training coach (LiferOS's specialist, opt-in). */
  trainingCoach?: BusinessAgent | null;
  /** Social's Social media manager (LiferOS's specialist). */
  socialMediaManager?: BusinessAgent | null;
}

const ADAPTER: Record<string, string> = {
  claude_local: 'Claude',
  antigravity_local: 'Antigravity (Gemini and others)',
  gemini_local: 'Gemini',
  codex_local: 'ChatGPT (Codex)',
  opencode_local: 'OpenCode',
  cursor: 'Cursor',
  liferos_fast_chat: 'OpenRouter, fast chat',
};

/** "Claude · claude-sonnet-…": which AI an agent uses, in words. */
export const connectionName = (agent: Pick<BusinessAgent, 'adapterType' | 'model'>) =>
  [ADAPTER[agent.adapterType] ?? agent.adapterType.replace(/_/g, ' '), agent.model].filter(Boolean).join(' · ');

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error((body as { error?: string } | null)?.error ?? `The Business answered ${response.status}.`);
  return body as T;
}

/** null when this LiferOS has no Business (the web version). */
export async function businessStatus(companyId?: string): Promise<BusinessStatus | null> {
  try {
    const response = await fetch(`/api/liferos/business/status${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''}`);
    if (response.status === 404) return null;
    return await json<BusinessStatus>(response);
  } catch {
    return null;
  }
}

/** Adds one of LiferOS's agents to an organization, borrowing the AI connection of `fromAgentId`. */
export async function addLiferosAgent(companyId: string, fromAgentId: string, agent: LiferosAgentKind): Promise<{ agentId: string; created: boolean }> {
  return json(await fetch('/api/liferos/business/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, fromAgentId, agent }) }));
}

/**
 * Adds the journal companion to an organization (or, for the one there, sets its key again): LiferOS's fast chat
 * adapter, the person's OpenRouter key kept as a secret in the organization, and the agent with its instructions.
 */
export async function addJournalCompanion(companyId: string, openRouterKey: string): Promise<{ agentId: string; created: boolean }> {
  return json(await fetch('/api/liferos/business/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, agent: 'journal-companion', openRouterKey }) }));
}

/** Adds the Food reader to an organization (or, for the one there, sets its key again): the fast chat adapter, the person's OpenRouter key as a secret, its instructions. */
export async function addFoodReader(companyId: string, openRouterKey: string): Promise<{ agentId: string; created: boolean }> {
  return json(await fetch('/api/liferos/business/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, agent: 'food-reader', openRouterKey }) }));
}

/** Changes the model one of LiferOS's fast agents answers with (the Food reader: how carefully it reads), nothing else of it. */
export async function setFastAgentModel(companyId: string, agent: 'food-reader', model: string): Promise<{ agentId: string; model: string }> {
  return json(await fetch('/api/liferos/business/agent-model', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, agent, model }) }));
}

/** Adds the Worldbuilding helper to an organization (or sets its key again): the fast chat adapter, the person's OpenRouter key as a secret, its instructions. */
export async function addWorldHelper(companyId: string, openRouterKey: string): Promise<{ agentId: string; created: boolean }> {
  return json(await fetch('/api/liferos/business/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, agent: 'world-helper', openRouterKey }) }));
}

/** A task in The Business, assigned to an agent: how LiferOS asks its agents for work. */
export async function createBusinessTask(companyId: string, agentId: string, task: { title: string; description: string; priority?: 'low' | 'medium' | 'high' }): Promise<{ issueId: string; identifier?: string }> {
  const issue = await json<{ id: string; identifier?: string }>(
    await fetch(`/api/companies/${companyId}/issues`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: task.title, description: task.description, status: 'todo', priority: task.priority ?? 'medium', assigneeAgentId: agentId }),
    }),
  );
  return { issueId: issue.id, identifier: issue.identifier };
}

/**
 * Paperclip stores comments with every "\n" turned into a real line break,
 * including those inside the JSON's strings, which JSON doesn't allow. This
 * puts the escapes back inside string values (and leaves everything else).
 */
export function escapeBreaksInStrings(json: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of json) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      else if (ch === '\n') {
        out += '\\n';
        continue;
      } else if (ch === '\r') continue;
      else if (ch === '\t') {
        out += '\\t';
        continue;
      }
    } else if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/**
 * The JSON an agent answered with: the last `liferos-result` block that parses (else a `json` block, else the
 * answer itself when it's only JSON), for agents that don't follow the format to the letter. Null when none parses.
 */
export function resultBlock(text: string): Record<string, unknown> | null {
  const fenced = (lang: string) => [...text.matchAll(new RegExp('```' + lang + '\\s*\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]!);
  const tries = [...fenced('liferos-result').reverse(), ...fenced('json').reverse(), text.trim()];
  for (const block of tries) {
    try {
      const data = JSON.parse(escapeBreaksInStrings(block.trim())) as unknown;
      if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
    } catch {
      // not this one
    }
  }
  return null;
}

/** A task's state and its comments, newest first (null: the task is gone). */
export async function readBusinessTask(issueId: string): Promise<{ status: string; comments: string[] } | null> {
  const issueResponse = await fetch(`/api/issues/${issueId}`);
  if (issueResponse.status === 404) return null;
  const issue = await json<{ status: string }>(issueResponse);
  const raw = await json<unknown>(await fetch(`/api/issues/${issueId}/comments?order=desc&limit=50`));
  const list = (Array.isArray(raw) ? raw : ((raw as { items?: unknown[]; comments?: unknown[] })?.items ?? (raw as { comments?: unknown[] })?.comments ?? [])) as { body?: string }[];
  return { status: issue.status, comments: list.map((c) => c.body ?? '').filter(Boolean) };
}
