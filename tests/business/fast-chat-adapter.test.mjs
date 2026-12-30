// The fast chat adapter (skills/liferos-business/fast-chat-adapter) against stand-ins: a Business comments API and an
// OpenAI-compatible model that streams. Needs nothing running. Run: npm run test:companion
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ADAPTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../skills/liferos-business/fast-chat-adapter');
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${String(detail).slice(0, 300)}` : ''}`);
};

let comments = [];
let modelMode = 'ok';
// In 'cut-once', the model call with this many calls before it is the one cut short.
let cutFrom = 0;
const requests = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  for await (const c of req) body += c;
  // A task for the Food reader (taskMode): the task, its photo, the answer posted on it, the task closed.
  if (url.pathname === '/api/issues/issue-9' && req.method === 'GET') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ id: 'issue-9', title: 'Read a meal (lunch)', description: 'A photo of food or drink for the person’s food log.\n\nPhotos attached: 1', status: 'todo' }));
  }
  if (url.pathname === '/api/issues/issue-9' && req.method === 'PATCH') {
    requests.push({ kind: 'patch', body: JSON.parse(body), auth: req.headers.authorization });
    return res.end('{}');
  }
  if (url.pathname === '/api/issues/issue-9/attachments') {
    requests.push({ kind: 'attachments', auth: req.headers.authorization });
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify([{ id: 'att-1', contentType: 'image/jpeg', contentPath: '/api/attachments/att-1/content' }, { id: 'att-2', contentType: 'application/pdf', contentPath: '/api/attachments/att-2/content' }]));
  }
  if (url.pathname === '/api/attachments/att-1/content') {
    res.setHeader('content-type', 'image/jpeg');
    return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  }
  if (url.pathname === '/api/issues/issue-9/comments' && req.method === 'POST') {
    requests.push({ kind: 'posted', body: JSON.parse(body), auth: req.headers.authorization });
    res.statusCode = 201;
    return res.end('{}');
  }
  if (url.pathname.startsWith('/api/issues/') && url.pathname.endsWith('/comments')) {
    requests.push({ kind: 'comments', auth: req.headers.authorization, query: url.search });
    const list = url.searchParams.get('order') === 'desc' ? [...comments].reverse() : comments;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify(list.slice(0, Number(url.searchParams.get('limit') || 500))));
  }
  if (url.pathname === '/v1/key') {
    res.statusCode = req.headers.authorization === 'Bearer good' ? 200 : 401;
    return res.end('{}');
  }
  if (url.pathname === '/v1/chat/completions') {
    const parsed = JSON.parse(body);
    requests.push({ kind: 'model', body: parsed, auth: req.headers.authorization });
    if (modelMode === '401') {
      res.statusCode = 401;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ error: { message: 'No auth credentials found' } }));
    }
    res.setHeader('content-type', 'text/event-stream');
    const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    // A reading (a task in taskMode) answers a liferos-result block, as the Food reader does.
    const task = JSON.stringify(parsed.messages).includes('Photos attached');
    const whole = task ? '```liferos-result\n{"title": "Toast", "items": [{"name": "Toast", "grams": 60, "kcal": 160}]}\n```' : 'Hello there.';
    const calls = requests.filter((q) => q.kind === 'model').length;
    // As OpenRouter's stream does: pieces, then the reason it stopped and the usage, then [DONE].
    const stream = (text, { finish = 'stop', end = true } = {}) => {
      const pieces = text.match(/.{1,12}/gs) ?? [];
      pieces.forEach((piece, i) => send({ ...(i === 0 ? { model: 'anthropic/claude-haiku-5.5' } : {}), choices: [{ delta: { content: piece } }] }));
      if (!end) return res.end();
      send({ choices: [{ delta: {}, finish_reason: finish }], usage: { prompt_tokens: 120, completion_tokens: 6, prompt_tokens_details: { cached_tokens: 100 }, cost: 0.0000153 } });
      res.write('data: [DONE]\n\n');
      return res.end();
    };
    // The stream breaks off mid-word with no error (the Food reader's "1 tablesp", 2026-12-02): once, or every time.
    if (modelMode === 'cut-once') return stream(calls === cutFrom ? whole.slice(0, whole.length - 9) : whole, { end: calls !== cutFrom });
    if (modelMode === 'cut-always') return stream(whole.slice(0, whole.length - 9), { end: false });
    // The model says it finished, but the reading isn't whole.
    if (modelMode === 'half-reading') return stream(whole.slice(0, whole.length - 20));
    if (modelMode === 'length') return stream(whole.slice(0, 8), { finish: 'length' });
    send({ model: 'anthropic/claude-haiku-5.5', choices: [{ delta: { content: task ? whole : 'Hello' } }] });
    if (modelMode === 'slow') {
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!task) send({ choices: [{ delta: { content: ' there.' } }] });
    send({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 6, prompt_tokens_details: { cached_tokens: 100 }, cost: 0.0000153 } });
    res.write('data: [DONE]\n\n');
    return res.end();
  }
  res.statusCode = 404;
  res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
process.env.PAPERCLIP_API_URL = `${base}/api`;

const mod = await import(pathToFileURL(path.join(ADAPTER, 'index.js')).href);
const srv = await import(pathToFileURL(path.join(ADAPTER, 'server.js')).href);
const adapter = mod.createServerAdapter();
check(adapter.type === 'liferos_fast_chat' && adapter.supportsLocalAgentJwt && adapter.supportsInstructionsBundle && adapter.instructionsPathKey === 'instructionsFilePath', 'adapter module shape');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fastchat-'));
const instructionsFile = path.join(dir, 'AGENTS.md');
fs.writeFileSync(instructionsFile, 'You are the journal companion. Be brief.');
const agent = { id: 'agent-1', name: 'Journal companion' };
const user = (id, body) => ({ id, body, authorUserId: 'u1', authorAgentId: null, createdAt: new Date().toISOString() });
const bot = (id, body) => ({ id, body, authorAgentId: 'agent-1', authorType: 'agent', createdAt: new Date().toISOString() });
const ctx = (extra = {}) => {
  const logs = [];
  return {
    logs,
    value: {
      runId: 'run-1',
      agent,
      config: { model: 'anthropic/claude-haiku-5.5', baseUrl: `${base}/v1`, instructionsFilePath: instructionsFile, env: { OPENROUTER_API_KEY: 'good' } },
      context: { taskId: 'issue-1' },
      authToken: 'run-jwt',
      onLog: async (stream, chunk) => logs.push([stream, chunk]),
      onDispatch: () => logs.push(['dispatch']),
      onCancellationReady: async () => logs.push(['cancellable']),
      ...extra,
    },
  };
};

// 1. A normal turn.
comments = [user('c0', 'old talk'), bot('c1', 'old answer'), user('c2', '/new'), user('c3', 'Let’s plan my day.\n\n_(From the journal in LiferOS…)_'), bot('c4', 'Morning! What matters most today?'), user('c5', 'Finishing the import.')];
let c = ctx();
let r = await adapter.execute(c.value);
const call = requests.filter((q) => q.kind === 'model').at(-1);
check(r.exitCode === 0 && r.resultJson?.finalResponse?.text === 'Hello there.' && r.resultJson.finalResponse.disposition === 'final', 'answers with the streamed text as the final response', JSON.stringify(r));
check(r.usage?.inputTokens === 120 && r.usage.outputTokens === 6 && r.usage.cachedInputTokens === 100 && r.usageBasis === 'per_run', 'reports usage per run');
check(r.costUsd === 0.0000153 && r.provider === 'openrouter' && r.billingType === 'api' && r.model === 'anthropic/claude-haiku-5.5', 'reports cost, provider and model');
check(call.body.messages[0].role === 'system' && call.body.messages[0].content === 'You are the journal companion. Be brief.', 'instructions come from the agent’s instructions file');
check(call.body.messages.length === 4 && call.body.messages[1].content.startsWith('Let’s plan') && call.body.messages[2].role === 'assistant' && call.body.messages[3].content === 'Finishing the import.', 'only the conversation since /new goes to the model', JSON.stringify(call.body.messages.map((m) => m.role)));
check(call.body.stream === true && call.auth === 'Bearer good' && !('provider' in call.body), 'streams with the key; no OpenRouter-only fields for another API');
check(c.logs.some((l) => l[0] === 'stdout' && l[1] === 'Hello') && c.logs.some((l) => l[0] === 'cancellable') && c.logs.some((l) => l[0] === 'dispatch'), 'streams pieces to the run log; opts into cancellation');
const commentCall = requests.filter((q) => q.kind === 'comments').at(-1);
check(commentCall.auth === 'Bearer run-jwt' && /order=desc/.test(commentCall.query), 'reads the conversation newest first with the run key');

// 2. The newest message is the agent's: nothing more to say, no model call.
const before = requests.filter((q) => q.kind === 'model').length;
comments = [user('c3', 'hi'), bot('c4', 'Hello.')];
r = await adapter.execute(ctx().value);
check(r.exitCode === 0 && !r.resultJson && requests.filter((q) => q.kind === 'model').length === before, 'says nothing when its answer is the newest message', JSON.stringify(r));

// 3. A refused key.
comments = [user('c3', 'hi')];
modelMode = '401';
r = await adapter.execute(ctx().value);
check(r.exitCode === 1 && /didn’t accept the key/.test(r.errorMessage), 'a refused key is said in words', r.errorMessage);
modelMode = 'ok';

// 4. No key.
c = ctx();
c.value.config = { ...c.value.config, env: {} };
r = await adapter.execute(c.value);
check(r.errorCode === 'missing_api_key', 'no key: missing_api_key');

// 5. Stopped in The Business mid-answer.
modelMode = 'slow';
const stop = new AbortController();
setTimeout(() => stop.abort(), 300);
const t0 = Date.now();
r = await adapter.execute(ctx({ signal: stop.signal }).value);
check(r.errorCode === 'cancelled' && Date.now() - t0 < 1500, 'a stop ends the model call at once', `${Date.now() - t0} ms ${JSON.stringify(r)}`);
modelMode = 'ok';

// 6. No instructions file: the configured text.
c = ctx();
c.value.config = { ...c.value.config, instructionsFilePath: path.join(dir, 'missing.md'), instructions: 'Configured.' };
await adapter.execute(c.value);
check(requests.filter((q) => q.kind === 'model').at(-1).body.messages[0].content === 'Configured.', 'falls back to the configured instructions');

// 7. Helpers.
const long = 'x'.repeat(7000);
const cached = srv.withCaching('anthropic/claude-haiku-5.5', [{ role: 'system', content: 's' }, { role: 'user', content: long }, { role: 'user', content: 'y' }]);
check(Array.isArray(cached[1].content) && cached[1].content[0].cache_control?.type === 'ephemeral' && cached[2].content === 'y', 'a long brief is marked for caching on Anthropic models');
check(srv.withCaching('google/gemini-3.5-flash-lite', [{ role: 'user', content: long }])[0].content === long, 'other models are left alone');
const many = Array.from({ length: 50 }, (_, i) => (i % 2 ? bot(`b${i}`, 'a') : user(`u${i}`, 'q')));
const turns = srv.messagesFrom(many, 'agent-1', 10);
check(turns.length <= 10 && turns[0].role === 'user', 'keeps the newest turns, starting with the person', turns.length);

// 7b. A run answers the message that woke it, not ones sent after.
const cut = srv.upToWake([user('a', 'one'), bot('b', 'x'), user('c', 'two'), user('d', 'three')], { wakeCommentId: 'c' });
check(cut.length === 3 && cut.at(-1).id === 'c', 'answers up to its waking message');
check(srv.upToWake([user('a', 'one'), user('c', 'two'), user('d', 'three')], { wakeCommentIds: ['a', 'd'] }).length === 3, 'joined wakes: up to the newest');
check(srv.upToWake([user('a', 'one')], {}).length === 1, 'no waking message: everything');

// 7c. The Food reader (taskMode): a task with no conversation is the question, its photos go to the model, and the
// answer is posted on the task, which is closed.
comments = [];
c = ctx({ config: { model: 'anthropic/claude-haiku-5.5', baseUrl: `${base}/v1`, instructionsFilePath: instructionsFile, taskMode: true, env: { OPENROUTER_API_KEY: 'good' } }, context: { taskId: 'issue-9' } });
r = await adapter.execute(c.value);
const vision = requests.filter((q) => q.kind === 'model').at(-1);
const parts = vision.body.messages[1].content;
const reading = '```liferos-result\n{"title": "Toast", "items": [{"name": "Toast", "grams": 60, "kcal": 160}]}\n```';
check(r.exitCode === 0 && r.resultJson?.finalResponse?.text === reading, 'a task is answered once', JSON.stringify(r).slice(0, 200));
check(Array.isArray(parts) && /Photos attached: 1/.test(parts[0].text) && parts.length === 2 && parts[1].image_url.url.startsWith('data:image/jpeg;base64,/9j/'), 'its words and its photo (not the PDF) go to the model', JSON.stringify(parts).slice(0, 200));
check(vision.body.temperature === 0.2, 'a reading is asked steadily (low temperature)');
const posted = requests.filter((q) => q.kind === 'posted').at(-1);
check(posted?.body.body === reading && posted.auth === 'Bearer run-jwt', 'the answer is posted on the task with the run key');
check(requests.filter((q) => q.kind === 'patch').at(-1)?.body.status === 'done', 'and the task is closed');
// Already answered (a rerun): nothing more.
comments = [bot('a1', 'the answer')];
const asked = requests.filter((q) => q.kind === 'model').length;
r = await adapter.execute(c.value);
check(r.exitCode === 0 && requests.filter((q) => q.kind === 'model').length === asked, 'a task it answered already isn’t asked again');
// Without taskMode, an empty conversation still says nothing (the journal companion).
comments = [];
r = await adapter.execute(ctx({ context: { taskId: 'issue-9' } }).value);
check(r.exitCode === 0 && requests.filter((q) => q.kind === 'model').length === asked, 'other agents on the adapter don’t answer tasks');

// 7d. An answer that stops before it's finished (2026-12-02: the Food reader's reading ended at "1 tablesp", with no
// error, and the half reading was posted). It's asked again; a second cut, a reading that isn't whole, or one that
// hit its length limit is an error in words, and nothing is posted or closed.
const modelCalls = () => requests.filter((q) => q.kind === 'model').length;
const postsNow = () => requests.filter((q) => q.kind === 'posted').length;
const readTask = () => ctx({ config: { model: 'anthropic/claude-haiku-5.5', baseUrl: `${base}/v1`, instructionsFilePath: instructionsFile, taskMode: true, env: { OPENROUTER_API_KEY: 'good' } }, context: { taskId: 'issue-9' } }).value;
comments = [];
modelMode = 'cut-once';
cutFrom = modelCalls() + 1;
let calls0 = modelCalls();
let posts0 = postsNow();
r = await adapter.execute(readTask());
check(r.exitCode === 0 && modelCalls() === calls0 + 2 && postsNow() === posts0 + 1 && requests.filter((q) => q.kind === 'posted').at(-1).body.body === reading, 'a reading cut short is asked again, and only the whole one is posted', `${modelCalls() - calls0} calls, ${JSON.stringify(r).slice(0, 160)}`);
modelMode = 'cut-always';
calls0 = modelCalls();
posts0 = postsNow();
const patches0 = requests.filter((q) => q.kind === 'patch').length;
r = await adapter.execute(readTask());
check(r.exitCode === 1 && /stopped before it was finished/.test(r.errorMessage) && modelCalls() === calls0 + 2 && postsNow() === posts0 && requests.filter((q) => q.kind === 'patch').length === patches0, 'cut short twice: an error, nothing posted, the task left open', `${r.errorMessage}`);
modelMode = 'half-reading';
calls0 = modelCalls();
posts0 = postsNow();
r = await adapter.execute(readTask());
check(r.exitCode === 1 && /couldn’t|could read/.test(r.errorMessage) && modelCalls() === calls0 + 2 && postsNow() === posts0, 'a reading LiferOS couldn’t read is asked again, then an error', `${r.errorMessage}`);
modelMode = 'length';
calls0 = modelCalls();
r = await adapter.execute(readTask());
check(r.exitCode === 1 && /maxTokens/.test(r.errorMessage) && modelCalls() === calls0 + 1, 'an answer that reached its length limit says so (no second try)', `${r.errorMessage}`);
// A chat turn cut short is asked again too; a whole one goes out as before.
comments = [user('c3', 'hi')];
modelMode = 'cut-once';
cutFrom = modelCalls() + 1;
calls0 = modelCalls();
r = await adapter.execute(ctx().value);
check(r.exitCode === 0 && r.resultJson?.finalResponse?.text === 'Hello there.' && modelCalls() === calls0 + 2, 'a chat answer cut short is asked again', JSON.stringify(r).slice(0, 160));
modelMode = 'ok';
check(srv.resultReadable('```liferos-result\n{"a": "two\nlines"}\n```') && srv.resultReadable('{"a": 1}') && !srv.resultReadable('```liferos-result\n{"a": "1 tablesp'), 'what LiferOS can read: as resultBlock in business.ts');

// 8. Checking the key.
let env = await adapter.testEnvironment({ config: { baseUrl: `${base}/v1`, env: { OPENROUTER_API_KEY: 'good' } }, adapterType: 'liferos_fast_chat' });
check(env.status === 'pass', 'testEnvironment: a good key passes', JSON.stringify(env.checks));
env = await adapter.testEnvironment({ config: { baseUrl: `${base}/v1`, env: { OPENROUTER_API_KEY: 'bad' } } });
check(env.status === 'fail', 'testEnvironment: a refused key fails');

server.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
