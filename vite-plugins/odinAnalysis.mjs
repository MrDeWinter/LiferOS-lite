// Odin's analyses (Explain outlook, What could this affect?, What could happen next?) written by an agent in The
// Business, instead of an AI key inside Odin: the person picks the agent (Settings → Odin), and with it the AI and
// model. Odin's server gathers the data as before (core/gods-eye-view/server/providers/intel/analysis.js); `askTheBusiness`
// turns each question into a task for that agent, carrying the brief, the data and the shape of the answer, and reads
// the answer back from its comment's `liferos-result` block (as the Career coach and the Mail assistant do).
//
// GET  /api/liferos/odin/analyst  → the agent chosen, as The Business has it now (or none).
// POST /api/liferos/odin/analyst { companyId, agentId } → chooses it ({} forgets the choice).
//
// The choice is kept on this computer (~/.liferos/odin/analyst.json), like The Business itself. Tasks waiting for an
// answer are remembered there too (analysis-tasks.json), so a dev server restarted mid-way follows the same task
// instead of asking again.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PAPERCLIP_PORT) || 3100;
const API = `http://127.0.0.1:${PORT}/api`;
const DIR = process.env.LIFEROS_ODIN_DIR || path.join(os.homedir(), '.liferos', 'odin');
const CHOICE_FILE = path.join(DIR, 'analyst.json');
const TASKS_FILE = path.join(DIR, 'analysis-tasks.json');
/** A task made for the same question this recently is followed rather than made again. */
const REUSE_TASK_MS = 30 * 60_000;

const ADAPTER = {
  claude_local: 'Claude',
  antigravity_local: 'Antigravity',
  gemini_local: 'Gemini',
  codex_local: 'ChatGPT (Codex)',
  opencode_local: 'OpenCode',
  cursor: 'Cursor',
};
/** "Claude · claude-sonnet-…": which AI an agent uses, in words (as src/lib/business.ts says it). */
const connectionName = (agent) => [ADAPTER[agent.adapterType] ?? String(agent.adapterType ?? '').replace(/_/g, ' '), agent.adapterConfig?.model || null].filter(Boolean).join(' · ');

function publicError(message, code) {
  return Object.assign(new Error(message), { publicMessage: message, ...(code ? { code } : {}) });
}

const NOT_RUNNING = 'The Business isn’t running. Open The Company once to start it, then try again.';

async function paperclip(method, route, body) {
  let response;
  try {
    response = await fetch(`${API}${route}`, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw publicError(NOT_RUNNING, 'business-stopped');
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) throw Object.assign(publicError(data?.error ?? data?.message ?? `The Business answered ${response.status}.`), { status: response.status });
  return data;
}

const listOf = (data) => (Array.isArray(data) ? data : (data?.items ?? data?.comments ?? []));

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

// ---- Who answers -----------------------------------------------------------------------------

/** The agent chosen for Odin's analyses, as The Business has it now; throws a sentence saying what's missing. */
async function analyst() {
  const chosen = await readJson(CHOICE_FILE, null);
  if (!chosen?.agentId) throw publicError('Choose which agent in The Business writes Odin’s analyses: Settings → Odin.', 'choose-agent');
  let agent;
  try {
    agent = await paperclip('GET', `/agents/${encodeURIComponent(chosen.agentId)}`);
  } catch (error) {
    if (error.status === 404) agent = null;
    else throw error;
  }
  if (!agent || agent.status === 'terminated') throw publicError('The agent chosen for Odin’s analyses isn’t in The Business any more. Choose another in Settings → Odin.', 'choose-agent');
  if (agent.status === 'paused') throw publicError(`${agent.name} is paused in The Business. Resume it there, or choose another agent in Settings → Odin.`, 'agent-paused');
  return { id: agent.id, name: agent.name, companyId: agent.companyId, connection: connectionName(agent) };
}

// ---- The task and its answer -----------------------------------------------------------------

function describe(system, prompt, tool) {
  return [
    'Odin, the globe in LiferOS, asks for an analysis. Answer it yourself in **one comment**, then mark this task done. Don’t hand it on, and don’t make subtasks, files or pages: the person is waiting in Odin for this answer.',
    '',
    '## How to write it',
    system,
    '',
    '## The question, and what Odin gathered',
    prompt,
    '',
    '## Your answer',
    'One comment holding a `liferos-result` block: a JSON object in this shape (JSON Schema). Write only what the data supports; say in the answer when it’s thin.',
    '',
    '```json',
    JSON.stringify(tool.input_schema, null, 2),
    '```',
    '',
    'Like this:',
    '',
    '```liferos-result',
    '{ … }',
    '```',
  ].join('\n');
}

/**
 * Paperclip stores comments with every "\n" turned into a real line break, including those inside the JSON's strings,
 * which JSON doesn't allow. This puts the escapes back inside string values (as src/lib/jobs/careerCoach.ts does).
 */
function escapeBreaksInStrings(json) {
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

const fits = (value, schema) => {
  if (!schema?.type) return value !== undefined;
  if (schema.type === 'array') return Array.isArray(value);
  if (schema.type === 'object') return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  if (schema.type === 'string') return typeof value === 'string';
  if (schema.type === 'number' || schema.type === 'integer') return typeof value === 'number';
  return true;
};

/** The answer in a comment: the last `liferos-result` (or JSON) block with everything the shape asks for. */
export function parseAnalysisAnswer(text, schema) {
  const blocks = [...String(text).matchAll(/```(?:liferos-result|json)\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const block of blocks.reverse()) {
    let data;
    try {
      data = JSON.parse(escapeBreaksInStrings(block));
    } catch {
      continue;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    const properties = schema?.properties ?? {};
    if (!(schema?.required ?? []).every((key) => fits(data[key], properties[key]))) continue;
    // Only what the shape has: nothing else from the comment reaches Odin's page.
    return Object.fromEntries(Object.keys(properties).filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));
  }
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The `ask` for Odin's analysis.js: one question as a task for the chosen agent, its answer read back.
 * `key` names the question (the same key follows the same task); `onProgress` hears who is asked and the task.
 */
export function askTheBusiness({ timeoutMs = 10 * 60_000, pollMs = 3000 } = {}) {
  ask.who = async () => (await readJson(CHOICE_FILE, null))?.agentId ?? '';
  // Said before Odin gathers anything: no agent chosen, or The Business not running.
  ask.ready = async () => {
    await analyst();
  };
  return ask;
  async function ask({ system, prompt, tool, key, title, onProgress }) {
    const who = await analyst();
    const by = { name: who.name, connection: who.connection };
    onProgress?.({ by });
    const taskKey = `${who.id}|${key ?? title}`;
    const tasks = await readJson(TASKS_FILE, {});
    const kept = tasks[taskKey];
    let issueId = kept && Date.now() - kept.at < REUSE_TASK_MS ? kept.issueId : null;
    let identifier = kept?.identifier;
    if (!issueId) {
      const issue = await paperclip('POST', `/companies/${who.companyId}/issues`, {
        title: String(title || 'Odin analysis').slice(0, 200),
        description: describe(system, prompt, tool),
        status: 'todo',
        priority: 'medium',
        assigneeAgentId: who.id,
      });
      issueId = issue.id;
      identifier = issue.identifier;
      const now = await readJson(TASKS_FILE, {});
      for (const [k, v] of Object.entries(now)) if (Date.now() - v.at > REUSE_TASK_MS) delete now[k];
      now[taskKey] = { issueId, identifier, at: Date.now() };
      await writeJson(TASKS_FILE, now);
    }
    onProgress?.({ by, task: identifier ?? null });
    const forget = async () => {
      const now = await readJson(TASKS_FILE, {});
      delete now[taskKey];
      await writeJson(TASKS_FILE, now).catch(() => undefined);
    };
    const started = Date.now();
    for (;;) {
      await sleep(pollMs);
      let issue;
      try {
        issue = await paperclip('GET', `/issues/${issueId}`);
      } catch (error) {
        if (error.status === 404) {
          await forget();
          throw publicError('The task for this analysis was deleted in The Business.');
        }
        // The Business restarting: keep waiting until the time is up.
        if (Date.now() - started > timeoutMs) throw error;
        continue;
      }
      const comments = listOf(await paperclip('GET', `/issues/${issueId}/comments?order=desc&limit=20`).catch(() => []));
      for (const comment of comments) {
        const answer = comment?.body ? parseAnalysisAnswer(comment.body, tool.input_schema) : null;
        if (answer) {
          await forget();
          return { ...answer, by: { ...by, task: identifier ?? null } };
        }
      }
      if (issue.status === 'cancelled') {
        await forget();
        throw publicError(`The task was cancelled in The Business${identifier ? ` (${identifier})` : ''}.`);
      }
      if (issue.status === 'done') {
        await forget();
        throw publicError(`${who.name} closed the task without an answer Odin could read. Try again, or choose another agent in Settings → Odin.`);
      }
      if (Date.now() - started > timeoutMs) {
        throw publicError(`${who.name} hasn’t answered in ${Math.round(timeoutMs / 60_000)} minutes. It may still be working on it${identifier ? ` (${identifier} in The Company)` : ''}; ask again later and Odin picks up its answer.`);
      }
    }
  }
}

// ---- Choosing the agent (Settings → Odin) ----------------------------------------------------------

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 10_000) throw publicError('Too much was sent.');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function sameOrigin(req) {
  try {
    return Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function choiceNow() {
  const chosen = await readJson(CHOICE_FILE, null);
  if (!chosen?.agentId) return { chosen: null };
  try {
    const agent = await paperclip('GET', `/agents/${encodeURIComponent(chosen.agentId)}`);
    return { chosen, agent: { id: agent.id, name: agent.name, companyId: agent.companyId, status: agent.status, connection: connectionName(agent) } };
  } catch (error) {
    if (error.status === 404) return { chosen, agent: null, problem: 'That agent isn’t in The Business any more.' };
    return { chosen, agent: null, problem: error.publicMessage ?? error.message };
  }
}

export function odinAnalysisPlugin() {
  return {
    name: 'liferos-odin-analysis',
    configureServer(server) {
      server.middlewares.use('/api/liferos/odin/analyst', async (req, res) => {
        try {
          if (req.method === 'GET') return send(res, 200, await choiceNow());
          if (req.method !== 'POST') return send(res, 405, { error: 'Use GET or POST.' });
          if (!sameOrigin(req)) return send(res, 403, { error: 'Only LiferOS itself can choose Odin’s analyst.' });
          const { companyId, agentId } = await readBody(req);
          if (!agentId) {
            await fs.rm(CHOICE_FILE, { force: true });
            return send(res, 200, { chosen: null });
          }
          const agent = await paperclip('GET', `/agents/${encodeURIComponent(String(agentId))}`).catch(() => null);
          if (!agent || agent.status === 'terminated' || (companyId && agent.companyId !== companyId)) return send(res, 400, { error: 'That agent isn’t in The Business.' });
          await writeJson(CHOICE_FILE, { companyId: agent.companyId, agentId: agent.id });
          send(res, 200, await choiceNow());
        } catch (error) {
          send(res, 500, { error: error.publicMessage ?? error.message });
        }
      });
    },
  };
}
