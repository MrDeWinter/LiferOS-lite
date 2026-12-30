// The fast chat adapter's work: read the conversation, ask the model once (streaming), hand the
// answer back. The Business posts it as the agent's reply and counts its cost in the agent's budget.

import fs from 'node:fs/promises';

const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';
const DEFAULT_BASE = 'https://openrouter.ai/api/v1';
const MAX_HISTORY_CHARS = 60_000;
const TIMEOUT_MS = 60_000;
// Anthropic models keep a long start of the conversation (the brief) cached between turns.
const CACHE_FROM_CHARS = 6_000;

const str = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v : fallback);
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Where The Business's own API answers, from inside it. */
export function apiBase(env = process.env) {
  const url = env.PAPERCLIP_API_URL || env.PAPERCLIP_RUNTIME_API_URL;
  if (url) return url.replace(/\/+$/, '').replace(/\/api$/, '');
  const port = env.PAPERCLIP_LISTEN_PORT || env.PORT || '3100';
  return `http://127.0.0.1:${port}`;
}

/** The key: from the agent's environment (a secret in The Business), resolved before the run. */
export function apiKeyOf(config) {
  const env = config && typeof config.env === 'object' && config.env ? config.env : {};
  const value = env.OPENROUTER_API_KEY;
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && typeof value.value === 'string') return value.value.trim();
  return '';
}

/**
 * The conversation as chat messages: the person's comments as theirs, the agent's as its own, from the
 * last "/new" on (a reset starts a fresh conversation), newest kept when it's long.
 */
export function messagesFrom(comments, agentId, limit = 40) {
  const live = comments.filter((c) => c && !c.deletedAt && typeof c.body === 'string' && c.body.trim());
  let start = 0;
  live.forEach((c, i) => {
    if (c.body.trim() === '/new') start = i + 1;
  });
  const turns = live
    .slice(start)
    .map((c) => ({ role: c.authorAgentId === agentId || c.authorType === 'agent' ? 'assistant' : 'user', content: c.body.trim() }))
    .slice(-Math.max(2, limit));
  // Keep it within bounds, dropping the oldest first.
  let total = turns.reduce((n, t) => n + t.content.length, 0);
  while (turns.length > 1 && total > MAX_HISTORY_CHARS) total -= turns.shift().content.length;
  // A model needs the conversation to start with the person.
  while (turns.length && turns[0].role !== 'user') turns.shift();
  return turns;
}

/**
 * The conversation up to the newest message that woke this run (several when The Business joined wakes), so each
 * run answers what it was woken for: two messages sent close together get an answer each, and every run has a reply
 * (The Business keeps a chat "answering" after a run that posts none). Without a waking message, all of it.
 */
export function upToWake(comments, context = {}) {
  const ids = new Set([...(Array.isArray(context.wakeCommentIds) ? context.wakeCommentIds : []), context.wakeCommentId, context.commentId].filter((v) => typeof v === 'string' && v));
  let at = -1;
  comments.forEach((c, i) => {
    if (ids.has(c.id)) at = i;
  });
  return at < 0 ? comments : comments.slice(0, at + 1);
}

/** The conversation's comments, oldest first (the newest 120: a long chat keeps its latest part). */
async function readComments(base, token, issueId, signal) {
  const response = await fetch(`${base}/api/issues/${encodeURIComponent(issueId)}/comments?order=desc&limit=120`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    signal: within(signal, 10_000),
  });
  if (!response.ok) throw new Error(`Couldn't read the conversation (${response.status}).`);
  const data = await response.json();
  return (Array.isArray(data) ? data : (data?.items ?? [])).slice().reverse();
}

/** A run's stop (from The Business) and a time limit, together. */
function within(signal, ms) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** What the agent is: its instructions file in The Business (editable there), else the configured text. */
export async function instructionsOf(config, agentName) {
  const file = str(config.instructionsFilePath);
  if (file) {
    try {
      const text = await fs.readFile(file, 'utf8');
      if (text.trim()) return text.trim();
    } catch {
      // gone or unreadable: the configured text instead
    }
  }
  return str(config.instructions, `You are ${agentName}. Answer briefly and warmly.`);
}

const isOpenRouter = (base) => /(^|\.)openrouter\.ai$/i.test(new URL(base).hostname);

/** The request's messages; on Anthropic models a long first message (a brief) is marked for caching. */
export function withCaching(model, messages) {
  if (!model.startsWith('anthropic/')) return messages;
  const first = messages.findIndex((m) => m.role === 'user');
  if (first < 0 || messages[first].content.length < CACHE_FROM_CHARS) return messages;
  return messages.map((m, i) => (i === first ? { ...m, content: [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }] } : m));
}

/** Plain words for what the model's service answered. */
function problem(status, detail) {
  if (status === 401 || status === 403) return 'OpenRouter didn’t accept the key. Set it again in LiferOS (Settings → The Temple) or in this agent’s settings.';
  if (status === 402) return 'The OpenRouter account is out of credit. Add some at openrouter.ai.';
  if (status === 429) return 'The model is busy right now (too many requests). Try again in a moment.';
  return `The model didn’t answer (${status}${detail ? `: ${detail}` : ''}).`;
}

/** Asks the model, streaming: each piece goes to the run's log as it comes. Answers the text and what it cost. */
export async function askModel({ base, key, model, messages, temperature, maxTokens, onLog, signal }) {
  const openRouter = isOpenRouter(base);
  const response = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'LiferOS', 'http-referer': 'https://liferos.local' },
    body: JSON.stringify({
      model,
      messages: openRouter ? withCaching(model, messages) : messages,
      temperature,
      max_tokens: maxTokens,
      stream: true,
      // OpenRouter: the cost comes with the answer, and the quickest provider answers.
      ...(openRouter ? { usage: { include: true }, provider: { sort: 'latency' } } : {}),
    }),
    signal: within(signal, TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    throw Object.assign(new Error(problem(response.status, body?.error?.message ?? '')), { status: response.status });
  }
  const decoder = new TextDecoder();
  let buffered = '';
  let text = '';
  let usage = null;
  let usedModel = model;
  let finishReason = null;
  let done = false;
  const take = async (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') done = true;
    if (!payload || payload === '[DONE]') return;
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (event.error) throw new Error(problem(event.error.code ?? 500, event.error.message ?? ''));
    if (event.model) usedModel = event.model;
    const choice = event.choices?.[0];
    const piece = choice?.delta?.content;
    if (piece) {
      text += piece;
      await onLog?.('stdout', piece);
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (event.usage) usage = event.usage;
  };
  for await (const chunk of response.body) {
    buffered += decoder.decode(chunk, { stream: true });
    let cut;
    while ((cut = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, cut).trim();
      buffered = buffered.slice(cut + 1);
      await take(line);
    }
  }
  await take(buffered.trim());
  // Finished: the model said why it stopped (other than an error), or the stream ended as streams do ([DONE]).
  const finished = (Boolean(finishReason) && finishReason !== 'error') || (done && !finishReason);
  return { text: text.trim(), usage, model: usedModel, finishReason, finished };
}

/**
 * Asks the model and makes sure the answer is whole: a stream that ended without the model saying it had finished
 * is asked again, once (on 2026-12-02 the Food reader's answer stopped mid-word, "1 tablesp", with no error, and the
 * half answer was posted as if it were the reading). An answer that reached its length limit, or a second one cut
 * short, is an error in words. `whole` checks the text too (a reading must be complete JSON).
 */
export async function askModelWhole(options, whole = () => true) {
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await askModel(options);
    if (answer.finishReason === 'length') {
      throw new Error('The answer was longer than this agent may write (its maxTokens setting), so it stopped part way. Raise maxTokens in the agent’s settings.');
    }
    if (answer.finished && whole(answer.text)) return answer;
    last = answer;
    await options.onLog?.('stderr', `\n[fast chat] The answer stopped before it was finished${attempt === 1 ? '; asking again.' : '.'}\n`);
  }
  const why = last?.finished ? 'wasn’t in a form LiferOS could read' : 'stopped before it was finished';
  throw Object.assign(new Error(`The model’s answer ${why}, twice. Try again in a moment.`), { partial: last?.text ?? '' });
}

/** Line breaks inside JSON strings written as escapes (LiferOS reads answers the same way, src/lib/business.ts). */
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

/**
 * Whether LiferOS can read a task's answer: as `resultBlock` in src/lib/business.ts, the last ```liferos-result
 * block that parses, else a ```json block, else the answer itself when it's only JSON.
 */
export function resultReadable(text) {
  const fenced = (lang) => [...text.matchAll(new RegExp('```' + lang + '\\s*\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]);
  for (const block of [...fenced('liferos-result'), ...fenced('json'), text.trim()]) {
    try {
      const data = JSON.parse(escapeBreaksInStrings(block.trim()));
      if (data && typeof data === 'object' && !Array.isArray(data)) return true;
    } catch {
      // not this one
    }
  }
  return false;
}

/** The task itself (its title and words). */
async function readIssue(base, token, issueId, signal) {
  const response = await fetch(`${base}/api/issues/${encodeURIComponent(issueId)}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: within(signal, 10_000) });
  if (!response.ok) throw new Error(`Couldn't read the task (${response.status}).`);
  return response.json();
}

/** The task's pictures as data addresses (a model takes them inline), at most `max`, waiting a little for ones still uploading. */
export async function taskPictures(base, token, issueId, { expected = 0, max = 4, signal, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let list = [];
  for (let tries = 0; tries < 8; tries++) {
    const response = await fetch(`${base}/api/issues/${encodeURIComponent(issueId)}/attachments`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: within(signal, 10_000) });
    if (!response.ok) throw new Error(`Couldn't read the task's pictures (${response.status}).`);
    const data = await response.json();
    list = (Array.isArray(data) ? data : (data?.items ?? [])).filter((a) => /^image\/(jpeg|png|webp)$/.test(String(a?.contentType ?? '')) && (a.contentPath || a.id));
    if (list.length >= expected) break;
    await wait(1000);
  }
  const out = [];
  for (const a of list.slice(0, max)) {
    const path = a.contentPath || `/api/attachments/${a.id}/content`;
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: within(signal, 15_000) });
    if (!response.ok) continue;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 4 * 1024 * 1024) continue;
    out.push(`data:${a.contentType};base64,${bytes.toString('base64')}`);
  }
  return out;
}

/**
 * A task with no conversation (`taskMode`, LiferOS's Food reader): the task's words and its pictures are the question,
 * asked once; the answer is posted on the task as a comment and the task closed, so LiferOS reads it there.
 */
async function answerTask(ctx, { base, key, model, instructions, issueId }) {
  const { config = {}, onLog, authToken, signal } = ctx;
  const api = apiBase();
  const issue = await readIssue(api, authToken, issueId, signal);
  if (issue.status === 'done' || issue.status === 'cancelled') return { exitCode: 0, signal: null, timedOut: false };
  const text = [str(issue.title), str(issue.description)].filter(Boolean).join('\n\n');
  const expected = Number(/Photos attached: (\d+)/.exec(text)?.[1] ?? 0);
  const pictures = await taskPictures(api, authToken, issueId, { expected, signal });
  if (expected && !pictures.length) throw new Error('The photos didn’t reach the task.');
  // Only an answer LiferOS can read is posted (a half reading isn't one).
  const answer = await askModelWhole({
    base,
    key,
    model,
    messages: [
      { role: 'system', content: instructions },
      { role: 'user', content: pictures.length ? [{ type: 'text', text }, ...pictures.map((url) => ({ type: 'image_url', image_url: { url } }))] : text },
    ],
    temperature: num(config.temperature, 0.2),
    maxTokens: num(config.maxTokens, 900),
    onLog,
    signal,
  }, resultReadable);
  if (!answer.text) throw new Error('The model answered with nothing.');
  const headers = { authorization: `Bearer ${authToken}`, 'content-type': 'application/json', accept: 'application/json' };
  const posted = await fetch(`${api}/api/issues/${encodeURIComponent(issueId)}/comments`, { method: 'POST', headers, body: JSON.stringify({ body: answer.text }), signal: within(signal, 10_000) });
  if (!posted.ok) throw new Error(`Couldn't post the answer on the task (${posted.status}).`);
  await fetch(`${api}/api/issues/${encodeURIComponent(issueId)}`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'done' }), signal: within(signal, 10_000) }).catch(() => undefined);
  return answer;
}

export async function execute(ctx) {
  const { config = {}, context = {}, agent, onLog, authToken, signal } = ctx;
  const key = apiKeyOf(config);
  if (!key) {
    return { exitCode: 1, signal: null, timedOut: false, errorCode: 'missing_api_key', errorMessage: 'This agent has no OpenRouter key (env OPENROUTER_API_KEY).' };
  }
  const issueId = str(context.taskId) || str(context.issueId);
  if (!issueId) {
    return { exitCode: 1, signal: null, timedOut: false, errorCode: 'no_conversation', errorMessage: 'The fast chat adapter answers conversations; this run has none.' };
  }
  if (!authToken) {
    return { exitCode: 1, signal: null, timedOut: false, errorCode: 'no_run_key', errorMessage: 'The Business gave this run no key to read the conversation.' };
  }
  const model = str(config.model, DEFAULT_MODEL);
  try {
    // A stop in The Business ends the call to the model too.
    await ctx.onCancellationReady?.();
    ctx.onDispatch?.();
    const [comments, instructions] = await Promise.all([readComments(apiBase(), authToken, issueId, signal), instructionsOf(config, agent.name)]);
    const turns = messagesFrom(upToWake(comments, context), agent.id, num(config.historyMessages, 40));
    // A task with nothing said on it yet, for an agent that answers tasks (the Food reader): the task is the question.
    const taskAnswer = config.taskMode === true && !comments.some((c) => c && c.authorAgentId === agent.id) ? await answerTask(ctx, { base: str(config.baseUrl, DEFAULT_BASE), key, model, instructions, issueId }) : null;
    if (taskAnswer && !taskAnswer.text) return taskAnswer;
    // Only the person's words get an answer: a run whose message was answered already says nothing (no summary
    // either, since The Business posts a run's summary as its reply).
    if (!taskAnswer && (!turns.length || turns[turns.length - 1].role !== 'user')) return { exitCode: 0, signal: null, timedOut: false };
    const answer = taskAnswer ?? await askModelWhole({
      base: str(config.baseUrl, DEFAULT_BASE),
      key,
      model,
      messages: [{ role: 'system', content: instructions }, ...turns],
      temperature: num(config.temperature, 0.7),
      maxTokens: num(config.maxTokens, 600),
      onLog,
      signal,
    });
    if (!answer.text) return { exitCode: 1, signal: null, timedOut: false, errorCode: 'empty_answer', errorMessage: 'The model answered with nothing.' };
    const usage = answer.usage
      ? {
          inputTokens: num(answer.usage.prompt_tokens, 0),
          outputTokens: num(answer.usage.completion_tokens, 0),
          ...(answer.usage.prompt_tokens_details?.cached_tokens ? { cachedInputTokens: answer.usage.prompt_tokens_details.cached_tokens } : {}),
        }
      : undefined;
    return {
      exitCode: 0,
      signal: null,
      timedOut: false,
      provider: 'openrouter',
      model: answer.model,
      billingType: 'api',
      ...(usage ? { usage, usageBasis: 'per_run' } : {}),
      ...(typeof answer.usage?.cost === 'number' ? { costUsd: answer.usage.cost } : {}),
      summary: answer.text.length > 200 ? `${answer.text.slice(0, 197)}…` : answer.text,
      resultJson: { finalResponse: { disposition: 'final', text: answer.text } },
    };
  } catch (error) {
    if (signal?.aborted) return { exitCode: null, signal: null, timedOut: false, errorCode: 'cancelled', errorMessage: 'Stopped.' };
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      exitCode: timedOut ? null : 1,
      signal: null,
      timedOut,
      errorCode: timedOut ? 'timeout' : 'model_error',
      errorMessage: timedOut ? 'The model took too long to answer.' : error?.message || String(error),
    };
  }
}

export async function testEnvironment(ctx) {
  const config = ctx.config ?? {};
  const checks = [];
  const key = apiKeyOf(config);
  if (!key) {
    checks.push({ level: 'error', code: 'missing_api_key', message: 'No OpenRouter key: add OPENROUTER_API_KEY to this agent’s environment (as a secret).' });
  } else {
    try {
      const response = await fetch(`${str(config.baseUrl, DEFAULT_BASE).replace(/\/+$/, '')}/key`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      if (response.ok) checks.push({ level: 'info', code: 'key_ok', message: 'OpenRouter accepted the key.' });
      else checks.push({ level: response.status === 401 || response.status === 403 ? 'error' : 'warn', code: 'key_check', message: problem(response.status, '') });
    } catch (error) {
      checks.push({ level: 'warn', code: 'key_unchecked', message: `Couldn’t reach OpenRouter to check the key: ${error?.message ?? error}` });
    }
  }
  checks.push({ level: 'info', code: 'model', message: `Model: ${str(config.model, DEFAULT_MODEL)}` });
  return { adapterType: ctx.adapterType ?? 'liferos_fast_chat', status: checks.some((c) => c.level === 'error') ? 'fail' : checks.some((c) => c.level === 'warn') ? 'warn' : 'pass', checks, testedAt: new Date().toISOString() };
}
