// The journal companion in the real Business: a temporary organization, LiferOS's installer (adapter, secret,
// agent), a stand-in model, Agent Chat turns timed end to end, two quick messages, and a refused key. The
// temporary organization is deleted at the end, whatever happens; the adapter is removed if this test added it.
// Needs LiferOS's dev server and The Business running. Run: npm run test:companion:business
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUSINESS as API, ORIGIN as LIFEROS, needs } from '../helpers.mjs';
const AGENTS_MD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../skills/liferos-business/journal-companion/AGENTS.md');
await needs({ liferos: true, business: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`);
};

async function call(method, route, body, base = API) {
  const response = await fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json', accept: 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!response.ok) throw new Error(`${method} ${route} → ${response.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}

// The stand-in model: answers each turn by number; fill and question requests get their JSON.
const modelCalls = [];
const model = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  if (req.url !== '/v1/chat/completions') {
    res.statusCode = 404;
    return res.end('{}');
  }
  const parsed = JSON.parse(body);
  modelCalls.push({ at: Date.now(), messages: parsed.messages, auth: req.headers.authorization });
  if (req.headers.authorization !== 'Bearer test-key') {
    res.statusCode = 401;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ error: { message: 'User not found.' } }));
  }
  const last = parsed.messages.at(-1).content;
  const text = typeof last === 'string' ? last : last[0].text;
  let answer = `Answer ${modelCalls.length}: what made that matter to you?`;
  if (/fill in my morning preview/.test(text)) answer = '```liferos-result\n{"focus": "Finish the import", "tasks": ["Import", "Call Ana"], "feel": "calm"}\n```';
  res.setHeader('content-type', 'text/event-stream');
  for (const piece of answer.match(/.{1,12}/gs)) res.write(`data: ${JSON.stringify({ model: 'anthropic/claude-haiku-5.5', choices: [{ delta: { content: piece } }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 50, completion_tokens: 12, cost: 0.00001 } })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
});
await new Promise((r) => model.listen(0, '127.0.0.1', r));
const modelBase = `http://127.0.0.1:${model.address().port}/v1`;

let companyId = null;
let addedAdapter = false;
try {
  const adapterThere = (await call('GET', '/adapters')).some((a) => a.type === 'liferos_fast_chat');
  addedAdapter = !adapterThere;
  const company = await call('POST', '/companies', { name: 'LiferOS companion test (temporary)' });
  companyId = company.id;

  // ---- LiferOS's installer
  const t0 = Date.now();
  const installed = await call('POST', '/api/liferos/business/install', { companyId, agent: 'journal-companion', openRouterKey: 'test-key' }, LIFEROS);
  check(installed.created && installed.agentId, 'LiferOS adds the Journal companion', `${Date.now() - t0} ms`);
  check((await call('GET', '/adapters')).some((a) => a.type === 'liferos_fast_chat' && a.source === 'external'), 'the fast chat adapter is installed in The Business');
  let agent = await call('GET', `/agents/${installed.agentId}`);
  const cfg = agent.adapterConfig;
  check(agent.adapterType === 'liferos_fast_chat' && agent.metadata?.liferos === 'journal-companion' && cfg.model === 'anthropic/claude-haiku-5.5', 'the agent is on the fast adapter with Haiku', JSON.stringify({ type: agent.adapterType, meta: agent.metadata, model: cfg.model }));
  check(cfg.env?.OPENROUTER_API_KEY?.type === 'secret_ref' && !JSON.stringify(cfg).includes('test-key'), 'the key is a secret, not in the agent’s settings');
  check(cfg.instructionsFilePath && fs.readFileSync(cfg.instructionsFilePath, 'utf8').trim() === fs.readFileSync(AGENTS_MD, 'utf8').trim(), 'its instructions are LiferOS’s AGENTS.md, as its own file', cfg.instructionsFilePath);
  const status = await call('GET', `/api/liferos/business/status?companyId=${companyId}`, undefined, LIFEROS);
  check(status.journalCompanion?.id === installed.agentId && !status.agents.some((a) => a.id === installed.agentId), 'status shows it as the journal companion, not as an agent to borrow from');
  const again = await call('POST', '/api/liferos/business/install', { companyId, agent: 'journal-companion', openRouterKey: 'test-key' }, LIFEROS);
  check(!again.created && again.agentId === installed.agentId, 'adding it again keeps the one there');

  // The stand-in model instead of OpenRouter.
  await call('PATCH', `/agents/${installed.agentId}`, { adapterConfig: { ...cfg, baseUrl: modelBase } });
  agent = await call('GET', `/agents/${installed.agentId}`);
  check(agent.adapterConfig.baseUrl === modelBase && agent.adapterConfig.env?.OPENROUTER_API_KEY?.type === 'secret_ref', 'settings changed in place keep the secret');

  // ---- Agent Chat, as companion.ts uses it
  const experimental = await call('GET', '/instance/settings/experimental');
  if (!experimental.enableAgentChat) await call('PATCH', '/instance/settings/experimental', { enableAgentChat: true });
  const chat = await call('POST', `/companies/${companyId}/chats/${installed.agentId}`);
  const comments = async () => (await call('GET', `/issues/${chat.id}/comments?order=desc&limit=40`)).slice().reverse();
  const post = (body) => call('POST', `/issues/${chat.id}/comments`, { body, clientRequestId: crypto.randomUUID() });
  async function replyAfter(sentId, timeout = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const list = await comments();
      const at = list.findIndex((c) => c.id === sentId);
      const reply = list.slice(at + 1).find((c) => c.authorAgentId);
      if (reply) return reply;
      await sleep(25);
    }
    return null;
  }
  async function settled() {
    for (let i = 0; i < 100; i++) {
      if ((await call('GET', `/issues/${chat.id}`)).conversationState !== 'active') return true;
      await sleep(50);
    }
    return false;
  }

  // A talk starts: "/new", then the brief at once.
  const brief = 'Let’s plan my day.\n\n_(From the journal in LiferOS: a spoken conversation.)_\n\n**Start**: greet me in a few words and ask your first question.';
  let t = Date.now();
  await post('/new');
  const first = await post(brief);
  let reply = await replyAfter(first.id);
  const firstMs = Date.now() - t;
  check(reply && /^Answer \d+/.test(reply.body), 'the first question comes after /new and the brief', `${firstMs} ms: ${reply?.body}`);
  const firstCall = modelCalls.at(-1);
  check(firstCall.messages.length === 2 && firstCall.messages[1].content.startsWith('Let’s plan my day.') && firstCall.auth === 'Bearer test-key', 'the model got the instructions and the brief only, with the key from the secret', JSON.stringify(firstCall.messages.map((m) => m.role)));
  check(firstCall.messages[0].content.includes('journal companion'), 'the instructions file is the system prompt');
  await settled();

  // Turns, timed.
  const times = [];
  for (let i = 1; i <= 4; i++) {
    t = Date.now();
    const sent = await post(`Turn ${i}: something I said.`);
    reply = await replyAfter(sent.id);
    times.push(Date.now() - t);
    await settled();
  }
  check(times.every((ms) => ms < 2500), 'each turn comes back quickly (The Business’s own part, without a model)', `${times.join(', ')} ms`);

  // Two quick messages (the person went on talking): every message is answered, none twice, and it settles.
  const callsBefore = modelCalls.length;
  const listBefore = (await comments()).length;
  const a = await post('First part of a thought.');
  await sleep(150);
  const b = await post('Second part, after a short pause.\n\n_(From the journal in LiferOS: I went on talking before your last reply was read out.)_');
  await sleep(4000);
  check(await settled(), 'the chat settles after two quick messages');
  const after = await comments();
  const replies = after.slice(listBefore).filter((c) => c.authorAgentId);
  const lastCall = modelCalls.at(-1);
  check(replies.length >= 1 && replies.length <= 2 && modelCalls.length - callsBefore === replies.length && !replies.some((r) => /Nothing new/.test(r.body)), 'one or two answers, one model call each, nothing else posted', `${replies.length} replies, ${modelCalls.length - callsBefore} calls`);
  console.log('   after the two messages:', JSON.stringify(after.slice(listBefore).map((c) => ({ by: c.authorAgentId ? 'agent' : 'user', body: c.body.slice(0, 60), run: c.createdByRunId }))));
  const runsNow = await call('GET', `/issues/${chat.id}/runs`);
  console.log('   runs:', JSON.stringify(runsNow.slice(0, 6).map((r) => ({ id: r.runId.slice(0, 8), status: r.status, wake: r.wakeCommentId?.slice(0, 8), result: JSON.stringify(r.resultJson ?? null).slice(0, 120) }))));
  check(lastCall.messages.at(-1).content.startsWith('Second part'), 'the last answer was written after both parts were in', lastCall.messages.slice(-3).map((m) => `${m.role}:${String(m.content).slice(0, 20)}`).join(' | '));
  check(after.at(-1).authorAgentId, 'the newest message is an answer');

  // The fill request at the end.
  const fill = await post('That’s all for now.\n\n_(From the journal in LiferOS: fill in my morning preview from what I said in this conversation. Answer with only this block:)_\n\n```liferos-result\n{"focus": "", "tasks": [], "feel": ""}\n```');
  reply = await replyAfter(fill.id);
  check(reply && /"focus": "Finish the import"/.test(reply.body), 'the fill comes back as a liferos-result block', reply?.body);
  await settled();

  // A refused key: the run fails, and why can be read.
  await call('POST', '/api/liferos/business/install', { companyId, agent: 'journal-companion', openRouterKey: 'bad-key' }, LIFEROS);
  const sentAt = new Date(Date.now() - 1000).toISOString();
  const bad = await post('This turn meets a refused key.');
  let failedRun = null;
  for (let i = 0; i < 60 && !failedRun; i++) {
    await sleep(250);
    const runs = (await call('GET', `/issues/${chat.id}/runs`)).filter((r) => r.createdAt >= sentAt);
    failedRun = runs.find((r) => ['failed', 'timed_out', 'error'].includes(r.status)) ?? null;
  }
  const detail = failedRun ? await call('GET', `/heartbeat-runs/${failedRun.runId}`) : null;
  check(failedRun && /didn’t accept the key/.test(detail?.error ?? detail?.errorMessage ?? ''), 'a refused key fails the run with words LiferOS can show', JSON.stringify({ status: failedRun?.status, code: detail?.errorCode, error: detail?.error ?? detail?.errorMessage }));
  check(!(await replyAfter(bad.id, 1500)), 'and nothing is posted as an answer');
  console.log('model calls:', modelCalls.length);
} catch (error) {
  failed++;
  console.error('stopped:', error.stack ?? error.message);
} finally {
  model.close();
  if (companyId) {
    try {
      await call('DELETE', `/companies/${companyId}`);
      console.log('temporary organization deleted');
    } catch (error) {
      console.error('COULD NOT DELETE the temporary organization', companyId, error.message);
    }
  }
  if (addedAdapter) {
    try {
      await call('DELETE', '/adapters/liferos_fast_chat');
      console.log('adapter removed again');
    } catch (error) {
      console.error('could not remove the adapter', error.message);
    }
  }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
