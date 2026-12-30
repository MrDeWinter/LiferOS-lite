// The journal companion end to end in a real Chrome: a recorded sentence plays as the microphone, Whisper hears it
// on this computer, it goes to the Journal companion in a temporary organization in the real Business (a stand-in
// model answers), Kokoro reads the answers out, the page fills in, and Done fills in the morning preview.
// The browser profile is kept between runs (helpers.mjs' profileDir) so the voice (1.8 GB) downloads once; LiferOS's
// own data in it is cleared at the start. The temporary organization is deleted at the end, whatever happens.
// Needs LiferOS's dev server and The Business. Run: npm run test:companion:voice [-- browser]
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { BUSINESS as API, ORIGIN, TEST_PERSON, needs, outDir, profileDir, puppeteer as loadPuppeteer, speechFile } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
await needs({ liferos: true, business: true });
const ENGINE = process.argv[2] === 'browser' ? 'browser' : 'local';
const WAV = speechFile('journal-say.wav');
const OUT = outDir('shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${String(detail).slice(0, 500)}` : ''}`);
};
async function call(method, route, body, base = API) {
  const response = await fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${method} ${route} → ${response.status} ${text.slice(0, 300)}`);
  return json;
}

// ---- The stand-in model (about OpenRouter's speed to the first word) ----
const calls = [];
const FIRST = 'Good morning, Sam. What is the one thing that matters most today?';
const NEXT = 'Finishing the import sounds like the big one. What would make it feel done?';
const model = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const parsed = JSON.parse(body);
  const users = parsed.messages.filter((m) => m.role === 'user');
  const last = String(users.at(-1)?.content?.[0]?.text ?? users.at(-1)?.content ?? '');
  calls.push({ at: Date.now(), last, first: String(users[0]?.content?.[0]?.text ?? users[0]?.content ?? ''), count: parsed.messages.length });
  let answer = users.length <= 1 ? FIRST : NEXT;
  if (/questions to write about/.test(last)) answer = '```liferos-result\n{"questions": ["What made it hard to focus yesterday?", "What would a calm morning look like?", "Who could help with the launch?"]}\n```';
  if (/fill in my morning preview from what I said in this conversation/.test(last)) answer = '```liferos-result\n{"focus": "Finish the import", "tasks": ["Finish the import", "Call Ana about the launch"], "feel": "focused"}\n```';
  await sleep(350);
  res.setHeader('content-type', 'text/event-stream');
  for (const piece of answer.match(/.{1,16}/gs)) {
    res.write(`data: ${JSON.stringify({ model: 'anthropic/claude-haiku-5.5', choices: [{ delta: { content: piece } }] })}\n\n`);
    await sleep(15);
  }
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 400, completion_tokens: 20, cost: 0.00005 } })}\n\ndata: [DONE]\n\n`);
  res.end();
});
await new Promise((r) => model.listen(0, '127.0.0.1', r));
const modelBase = `http://127.0.0.1:${model.address().port}/v1`;

let companyId = null;
let addedAdapter = false;
let browser = null;
try {
  addedAdapter = !(await call('GET', '/adapters')).some((a) => a.type === 'liferos_fast_chat');
  companyId = (await call('POST', '/companies', { name: 'LiferOS companion e2e (temporary)' })).id;
  const { agentId } = await call('POST', '/api/liferos/business/install', { companyId, agent: 'journal-companion', openRouterKey: 'test-key' }, ORIGIN);
  const agent = await call('GET', `/agents/${agentId}`);
  await call('PATCH', `/agents/${agentId}`, { adapterConfig: { ...agent.adapterConfig, baseUrl: modelBase } });

  browser = await puppeteer.launch({
    headless: true,
    protocolTimeout: 180_000,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    userDataDir: profileDir('journal-voice'),
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--enable-unsafe-webgpu',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${WAV}`,
    ],
  });
  await browser.defaultBrowserContext().overridePermissions(ORIGIN, ['microphone']);
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1500, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource|onnxruntime|VerifyEachNode|Rerunning/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  // Count what's played (Kokoro's sentences) and what the browser's voice says.
  await page.evaluateOnNewDocument((engine) => {
    // Headless Chrome has no voices to read out with: a stand-in that counts (the recognizer is Chrome's own).
    window.__browserSpoke = [];
    if (engine === 'browser')
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {}, speak(u) { window.__browserSpoke.push(u.text); setTimeout(() => u.onstart?.(), 10); setTimeout(() => u.onend?.(), 600); } }, configurable: true });
    window.__played = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.__played += this.buffer ? this.buffer.duration : 0;
      return start.apply(this, args);
    };
    window.__browserSpoke = [];
    const speak = window.speechSynthesis?.speak?.bind(window.speechSynthesis);
    if (speak && engine !== 'browser') window.speechSynthesis.speak = (u) => {
      window.__browserSpoke.push(u.text);
      return speak(u);
    };
  }, ENGINE);

  // A clean LiferOS in this profile (the voice's download stays in its cache).
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    async ({ agentId, companyId, engine, me }) => {
      localStorage.clear();
      await new Promise((r) => {
        const q = indexedDB.deleteDatabase('liferos-temple');
        q.onsuccess = q.onerror = q.onblocked = () => r();
      });
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: 'Founder', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
      localStorage.setItem('liferos.theme', 'dark');
      localStorage.setItem('liferos.temple.tab', 'journal');
      localStorage.setItem(`liferos.temple.companion.v1.${me}`, JSON.stringify({ on: true, agent: { id: agentId, companyId, name: 'Journal companion' }, readsDays: 2, engine, lang: 'en-GB', pauseMs: 1500 }));
    },
    { agentId, companyId, engine: ENGINE, me: TEST_PERSON },
  );
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'temple' })));
  await page.waitForSelector('.temple-journal__text', { timeout: 30_000 });
  await sleep(1500);

  // Something written first, for the companion to read.
  await page.click('.temple-journal__text');
  await page.keyboard.type('Yesterday I struggled to focus on the import.');
  await sleep(1200);
  check(Boolean(await page.$('.temple-idea--talk')) && Boolean(await page.$('.temple-idea--ai')), 'the journal offers Talk it through and Questions for you');
  check((await page.$$('.temple-review__actions .btn-modern-ghost')).length === 2, 'both review cards offer Talk');

  // Questions to write about.
  let t = Date.now();
  await page.click('.temple-idea--ai');
  await page.waitForSelector('.temple-idea--asked, .temple-journal__problem', { timeout: 60_000 }).catch(() => undefined);
  const problemNow = await page.$eval('.temple-journal__problem', (el) => el.textContent).catch(() => '');
  if (problemNow || !(await page.$('.temple-idea--asked'))) {
    console.log('problem:', problemNow, '| model calls:', calls.length, '| errors:', errors.slice(0, 3).join(' | '), '| button:', await page.$eval('.temple-idea--ai', (el) => el.textContent));
    const chatId = (await call('POST', `/companies/${companyId}/chats/${agentId}`)).id;
    const list = await call('GET', `/issues/${chatId}/comments?order=asc&limit=50`);
    console.log(JSON.stringify(list.map((c) => ({ id: c.id.slice(0, 8), agent: c.authorAgentId?.slice(0, 8), type: c.authorType, body: c.body.slice(0, 80) })), null, 1));
    console.log('runs:', JSON.stringify((await call('GET', `/issues/${chatId}/runs`)).map((r) => ({ s: r.status, code: r.errorCode }))));
    console.log('page sees:', await page.evaluate(async (id) => { const r = await fetch(`/api/issues/${id}/comments?order=desc&limit=12`); return r.status + ' ' + (await r.text()).slice(0, 300); }, chatId));
    throw new Error('no questions');
  }
  const questions = await page.$$eval('.temple-idea--asked', (els) => els.map((e) => e.textContent));
  check(questions.length === 3 && questions[0].includes('focus'), 'the companion’s questions show as chips', `${Date.now() - t} ms: ${questions.join(' | ')}`);
  check(calls.at(-1).last.includes('Yesterday I struggled to focus'), 'its request carried the journal it may read');
  await page.click('.temple-idea--asked');
  await sleep(300);
  check((await page.$eval('.temple-journal__text', (el) => el.value)).includes('What made it hard to focus yesterday?'), 'a question goes on the page');
  await sleep(900);

  // Plan the day by talking.
  await page.click('.temple-review__actions .btn-modern-ghost');
  await page.waitForSelector('.temple-talk', { timeout: 10_000 });
  t = Date.now();
  const seen = [];
  let shot = false;
  let heardAt = 0;
  let answeredAt = 0;
  const end = Date.now() + 8 * 60_000;
  while (Date.now() < end) {
    const snap = await page.evaluate(() => {
      const talk = document.querySelector('.temple-talk');
      return {
        who: talk?.dataset.who ?? '-',
        status: talk?.querySelector('.temple-talk__status')?.textContent ?? '',
        reply: talk?.querySelector('.temple-talk__reply')?.textContent ?? '',
        you: talk?.querySelector('.temple-talk__you')?.textContent ?? '',
        note: talk?.querySelector('.temple-talk__note')?.textContent ?? '',
        played: window.__played,
        readOnly: document.querySelector('.temple-journal__text')?.readOnly,
        level: talk?.querySelector('.temple-talk__orb')?.style.getPropertyValue('--level') ?? '',
      };
    });
    const line = `${snap.who} | ${snap.status.replace(/\d+ %/, 'n %')} | reply: ${snap.reply.slice(0, 40)} | you: ${snap.you.slice(0, 50)}${snap.note ? ` | note: ${snap.note.slice(0, 80)}` : ''}`;
    if (seen.at(-1)?.line !== line) seen.push({ line, at: ((Date.now() - t) / 1000).toFixed(1), snap });
    if (!heardAt && /import/i.test(snap.you)) heardAt = Date.now();
    if (heardAt && !answeredAt && snap.reply.startsWith('Finishing the import')) answeredAt = Date.now();
    if (!shot && snap.who === 'ai' && snap.reply.startsWith('Finishing')) {
      await page.screenshot({ path: path.join(OUT, `talk-${ENGINE}.png`), clip: { x: 0, y: 0, width: 1440, height: 1100 } });
      shot = true;
    }
    if (answeredAt && snap.who !== 'ai' && (snap.played > 4 || (await page.evaluate(() => window.__browserSpoke.length)) >= 2)) break;
    await sleep(200);
  }
  console.log('--- what the talk showed');
  for (const s of seen) console.log(`${s.at}s ${s.line}`);
  const played = await page.evaluate(() => window.__played);
  check(seen.some((s) => s.snap.reply.startsWith('Good morning, Sam')), 'the first question shows');
  check(heardAt > 0, 'what was said was heard', seen.find((s) => /import/i.test(s.snap.you))?.snap.you);
  check(answeredAt > 0, 'the companion answered it', answeredAt ? `${answeredAt - heardAt} ms from the words showing to its answer showing` : '');
  if (ENGINE === 'local') check(played > 4, 'Kokoro read the answers out', `${played.toFixed(1)} s played`);
  check(seen.some((s) => s.snap.readOnly), 'the page is read only while talking');
  check(seen.some((s) => Number(s.snap.level) > 0.05), 'the orb follows the sound');

  // Done: the companion fills in the morning preview.
  await page.click('.temple-talk .temple-btn');
  await page.waitForSelector('.crm-dialog', { timeout: 30_000 });
  await sleep(500);
  const dialog = await page.evaluate(() => {
    const d = document.querySelector('.crm-dialog');
    return { text: d.textContent, inputs: [...d.querySelectorAll('input')].map((i) => i.value) };
  });
  check(/Filled in from your talk/.test(dialog.text) && dialog.inputs[0] === 'Finish the import' && dialog.inputs[2] === 'Call Ana about the launch' && dialog.inputs.at(-1) === 'focused', 'Done opens the morning preview filled in from the talk', JSON.stringify(dialog.inputs));
  await page.screenshot({ path: path.join(OUT, `talk-filled-${ENGINE}.png`) });
  await page.click('.crm-dialog button[type="submit"]');
  await sleep(800);
  check((await page.$eval('.temple-review__focus', (el) => el.textContent)) === 'Finish the import', 'saved, it shows on the morning card');
  check(!(await page.$('.temple-talk')), 'the talk panel closes');

  // What was kept.
  const pageText = await page.$eval('.temple-journal__text', (el) => el.value);
  check(pageText.includes('› Good morning, Sam.') && /› Finishing the import/.test(pageText), 'the page has its questions', pageText.slice(0, 600));
  // The recorded sentence loops on Chrome's own clock, so listening can begin partway through it (later when the
  // voice took longer to load): any of its parts heard counts as the person's words kept.
  check(/import today|call ann?a about the launch/i.test(pageText), 'and the person’s own words', pageText.split('\n').filter((l) => l && !l.startsWith('›')).slice(-2).join(' | '));
  const firstBrief = calls.find((c) => c.first.startsWith('Let’s plan my day.'));
  check(firstBrief && /My journal/.test(firstBrief.first) && /Yesterday I struggled to focus/.test(firstBrief.first) && /British English/.test(firstBrief.first), 'the talk’s brief carried the journal and the language', firstBrief?.first.slice(0, 300));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await sleep(800);
  const words = await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const q = indexedDB.open('liferos-temple');
      q.onsuccess = () => resolve(q.result);
    });
    const days = await new Promise((resolve) => (db.transaction('days').objectStore('days').getAll().onsuccess = (e) => resolve(e.target.result)));
    db.close();
    return days.flatMap((d) => Object.entries(d.entries)).filter(([k]) => k.startsWith('journal:')).map(([, e]) => e);
  });
  check(words[0]?.amount > 15, 'spoken words count as journal words', JSON.stringify(words[0]));
  const chat = (await call('GET', `/issues/${(await call('POST', `/companies/${companyId}/chats/${agentId}`)).id}/comments?order=asc&limit=100`)).map((c) => `${c.authorAgentId ? 'agent' : 'me'}: ${c.body.split('\n')[0].slice(0, 70)}`);
  console.log('--- the chat in The Business\n' + chat.join('\n'));
  const chatId = (await call('POST', `/companies/${companyId}/chats/${agentId}`)).id;
  const all = await call('GET', `/issues/${chatId}/comments?order=asc&limit=100`);
  const label = Object.fromEntries(all.map((c, i) => [c.id, `#${i} ${c.body.split('\n')[0].slice(0, 18)}`]));
  for (const r of (await call('GET', `/issues/${chatId}/runs`)).reverse()) console.log('run', r.status, 'wake', label[r.wakeCommentId] ?? r.wakeCommentId, JSON.stringify((r.wakeCommentIds ?? []).map((x) => label[x] ?? x)));
  console.log('--- the model saw:\n ' + calls.map((c) => `${c.count} msgs, first: ${c.first.slice(0, 30).replace(/\n/g, ' ')} | last: ${c.last.slice(0, 40).replace(/\n/g, ' ')}`).join('\n '));
  check(errors.length === 0, 'no errors in the page', errors.slice(0, 5).join(' | '));
} catch (error) {
  failed++;
  console.error('stopped:', error.stack ?? error.message);
} finally {
  await browser?.close().catch(() => undefined);
  model.close();
  if (companyId) {
    try {
      await call('DELETE', `/companies/${companyId}`);
      console.log('temporary organization deleted');
    } catch (error) {
      console.error('COULD NOT DELETE the temporary organization', companyId, error.message);
    }
  }
  if (addedAdapter) await call('DELETE', '/adapters/liferos_fast_chat').then(() => console.log('adapter removed again'), () => undefined);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
