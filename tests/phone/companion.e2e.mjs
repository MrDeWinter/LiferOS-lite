// LiferCompanion's questions answered by a real LiferOS window (src/lib/companion/), and Settings → Phone, in a
// throwaway Chrome context: the phone connection's answers are stood in for (a phone set up, Tailscale on), and so is
// the mail server behind Mail's relay, so no real phone, Tailscale or mailbox is needed and the phones set up on this
// computer are never touched. The Business's API and the online people chat are stood in for in the chat part.
// Needs LiferOS's dev server. Screenshots go to tests/.out/phone.
// Run: npm run test:phone:browser
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep, ORIGIN } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
const outDir = makeOut('phone');
await needs({ liferos: true });

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = key(now);
const daysAgo = (n) => key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
const iso = (day, hour = 10) => `${day}T${pad(hour)}:00:00`;

// A Temple with some days behind it: water drunk most days (not yet today), reading done today.
function temple() {
  const days = [];
  for (let n = 20; n >= 0; n--) {
    const day = daysAgo(n);
    const entries = { [`board:b1:c${n}`]: { kind: 'card-done', label: `Finished “Task ${n}”`, at: iso(day, 9), xp: { 'dexterity.milestones': 25 } } };
    if (n > 0) entries['habit:h-water'] = { kind: 'habit-done', label: 'Drink 2 litres of water', at: iso(day, 20), xp: { 'vitality.fuel': 12 }, amount: 3, ref: 'h-water' };
    if (n === 0) entries['habit:h-read'] = { kind: 'habit-done', label: 'Read 20 pages', at: iso(day, 8), xp: { 'knowledge.reading': 10 }, amount: 1, ref: 'h-read' };
    days.push({ key: `${ME}|${day}`, personId: ME, day, entries });
  }
  const log = (len, f) => ({ from: daysAgo(len - 1), days: Array.from({ length: len }, (_, i) => (f(i) ? '1' : '0')).join('') });
  const items = [
    { kind: 'habit', id: 'h-water', title: 'Drink 2 litres of water', sub: 'vitality.fuel', xp: 10, days: [0, 1, 2, 3, 4, 5, 6], createdAt: iso(daysAgo(30)), log: log(21, (i) => i < 20), best: 20 },
    { kind: 'habit', id: 'h-read', title: 'Read 20 pages', sub: 'knowledge.reading', xp: 10, days: [0, 1, 2, 3, 4, 5, 6], createdAt: iso(daysAgo(30)), log: log(1, () => true), best: 1 },
    { kind: 'vice', id: 'v-scroll', title: 'late-night scrolling', createdAt: iso(daysAgo(30)), log: { from: daysAgo(4), days: 'cccc' }, best: 6 },
    { kind: 'quest', id: 'q-gym', title: 'Work out three times this week', sub: 'vitality.conditioning', xp: 50, target: 3, repeat: 'week', track: 'claim', createdAt: iso(daysAgo(20)) },
    // Suggested by an agent, waiting for the person's yes.
    { kind: 'quest', id: 'q-walk', title: 'Walk at lunch three days', sub: 'vitality.conditioning', xp: 25, target: 3, repeat: 'week', track: 'claim', createdAt: iso(daysAgo(1)), suggested: { by: 'Gamemaster', why: 'Walks clear your head.', at: iso(daysAgo(1)) } },
    { kind: 'quest', id: 'q-still', title: 'Ten minutes of stillness', sub: 'spirit.stillness', xp: 10, target: 10, repeat: 'week', track: 'ritual', createdAt: iso(daysAgo(1)), suggested: { by: 'Gamemaster', at: iso(daysAgo(1)) } },
    { kind: 'quest', id: 'q-read', title: 'Read a chapter of a book', sub: 'knowledge.reading', xp: 10, target: 1, repeat: 'none', track: 'claim', createdAt: iso(daysAgo(2)), goalId: 'g-run' },
    { kind: 'quest', id: 'q-cards', title: 'Finish fifty board cards this week', sub: 'dexterity.milestones', xp: 50, target: 50, repeat: 'week', track: 'card-done', createdAt: iso(daysAgo(20)) },
    { kind: 'goal', id: 'g-run', title: 'Run a half marathon', why: 'To feel strong again', by: daysAgo(-60), sub: 'vitality.conditioning', steps: [{ id: 's1', text: 'Buy running shoes', doneAt: iso(daysAgo(5)) }, { id: 's2', text: 'Run 5 km without stopping' }, { id: 's3', text: 'Sign up for the race' }], status: 'active', createdAt: iso(daysAgo(10)) },
    { kind: 'ritual', id: 'r-morning', title: 'Morning calm', style: 'breathwork', minutes: 10, pattern: 'box', interval: 2, createdAt: iso(daysAgo(9)) },
  ].map((item) => ({ key: `${ME}|${item.id}`, personId: ME, item }));
  const totals = { personId: ME, totals: { closedThrough: '', closed: { 'dexterity.milestones': 1200 }, months: {}, carried: true, once: [], version: 1 } };
  const journal = [{ key: `${ME}|${daysAgo(1)}`, personId: ME, day: daysAgo(1), journal: { day: daysAgo(1), text: 'Yesterday I planned the launch.', morning: { focus: 'The launch plan', tasks: ['Draft it', 'Send it'], feel: 'Calm', at: iso(daysAgo(1), 8) }, updatedAt: iso(daysAgo(1), 21) } }];
  return { days, items, totals, journal };
}

// ---- The phone connection, stood in for ----
const TAILSCALE_ON = { installed: true, state: 'running', address: '100.101.102.103', name: 'desk.tail1234.ts.net', phones: [{ name: 'pixel-9', online: true, os: 'android' }] };
const TAILSCALE_MISSING = { installed: false, state: 'missing', address: null, name: null, phones: [] };
function standIn(tailscale) {
  const link = {
    tailscale,
    jobs: [],
    done: new Map(),
    asked: [],
    device: {
      id: 'dev-test', name: 'Pixel 9', model: 'Google Pixel 9', android: '17', app: { versionCode: 411600, versionName: '1.0.411600' },
      pairedAt: iso(daysAgo(9)), lastSeen: new Date().toISOString(), permissions: { texts: true, longTexts: true, calls: true, notifications: true, battery: true },
      access: { temple: true, workspace: true, crm: true, mail: true, chat: true, notifications: true }, via: 'tailscale',
    },
    // What the stand-in mail server was asked to do.
    mail: { sent: [], flags: [], moves: [] },
  };
  const snapshot = () => ({
    seq: 1, devices: [link.device], items: [], outbox: [], peopleKnown: true, peopleFingerprint: 'stand-in',
    apk: { versionCode: 411600, versionName: '1.0.411600', builtAt: new Date().toISOString(), size: 6_300_000, sha256: 'x' },
    build: null, addresses: ['192.168.1.20'], tailscale: link.tailscale, window: true, port: 5175,
  });
  const session = { kind: 'deep', minutes: 50, elapsedMs: 12 * 60_000, remainingMs: 38 * 60_000, paused: false, startedAt: Date.now() - 12 * 60_000, id: 's1', soFar: { work: 600_000, reading: 0, distraction: 0, other: 0 } };
  link.answer = async (url, body) => {
    const relay = /\/api\/liferos\/relay\/([\w-]+)/.exec(url)?.[1];
    if (relay) {
      link.asked.push({ action: relay, body });
      if (relay === 'watch') await sleep(8000);
      if (relay === 'companion-work') {
        for (let waited = 0; waited < 8000 && link.jobs.length === 0; waited += 100) await sleep(100);
        return { jobs: link.jobs.splice(0) };
      }
      if (relay === 'companion-done') {
        link.done.set(body.id, body.outcome);
        return { ok: true };
      }
      if (relay === 'access') {
        link.device.access = { ...link.device.access, ...body.access };
        return snapshot();
      }
      if (relay === 'tailscale') return { tailscale: link.tailscale };
      if (relay === 'status' || relay === 'watch') return snapshot();
      return { ok: true };
    }
    if (url.includes('/api/liferos/activity/status')) return { available: true, session, busy: false, ended: null, watching: true, elsewhere: false, now: null, machine: 'pc-test', computer: 'TEST-PC', problem: null };
    const mail = /\/api\/liferos\/mail\/([\w-]+)/.exec(url)?.[1];
    if (mail) return mailServer(link, mail, body);
    if (link.business) return businessApi(link.business, url, body);
    return null;
  };
  link.ask = async (area, op, args = {}, access = link.device.access) => {
    const id = `j-${link.asked.length}-${Math.random().toString(36).slice(2, 7)}`;
    link.jobs.push({ id, area, op, args, device: { id: link.device.id, name: link.device.name, access }, at: new Date().toISOString() });
    for (let waited = 0; waited < 20_000 && !link.done.has(id); waited += 100) await sleep(100);
    return link.done.get(id) ?? null;
  };
  return link;
}

// ---- A mailbox, its mail server stood in for ----
const SAM = { name: 'Sam Carter', address: 'sam@example.com' };
const ANA = { name: 'Ana Silva', address: 'ana@example.com' };
const MAILBOX = {
  accounts: [{ id: 'mbox-test', email: SAM.address, name: SAM.name, username: SAM.address, password: 'stand-in', imap: { host: 'imap.example.com', port: 993, secure: true }, smtp: { host: 'smtp.example.com', port: 465, secure: true }, sentAutomatically: false, signature: 'Sam\nLiferOS', logToCrm: false, addedAt: iso(daysAgo(3)) }],
};
const summary = (uid, subject, from, extra = {}) => ({ uid, subject, from, to: [SAM], cc: [], date: new Date(Date.now() - uid * 3600_000).toISOString(), messageId: `<m${uid}@example.com>`, inReplyTo: null, seen: false, flagged: false, answered: false, size: 2000, attachments: false, ...extra });
const INBOX = [summary(7, 'Pricing for Nordlys', ANA, { attachments: true }), summary(6, 'Re: Pricing for Nordlys', SAM, { inReplyTo: '<m5@example.com>', seen: true, to: [ANA] }), summary(5, 'Pricing for Nordlys', ANA, { seen: true }), summary(3, 'Your weekly news', { name: 'News', address: 'news@shop.example' }, { seen: true })];
const CSV = 'Plan,Price\nBasic,10\n';
function mailServer(link, action, body) {
  const m = link.mail;
  switch (action) {
    case 'folders':
      return { folders: [['INBOX', 'inbox', 1], ['Sent', 'sent', 0], ['Archive', 'archive', 0], ['Trash', 'trash', 0], ['Projects', null, 0]].map(([path, role, unread]) => ({ path, name: path, delimiter: '/', role, selectable: true, total: 4, unread })) };
    case 'list':
      return body.folder === 'INBOX' ? { total: INBOX.length, messages: INBOX.map((x) => ({ ...x, seen: x.seen || m.flags.some((f) => f.uids.includes(x.uid) && f.add?.includes('\\Seen')) })), more: false } : { total: 0, messages: [], more: false };
    case 'search':
      return { messages: body.query ? INBOX.filter((x) => x.subject.toLowerCase().includes(String(body.query).toLowerCase())) : [] };
    case 'newer':
      return { messages: [] };
    case 'warm':
      return { ok: true };
    case 'thread':
      return { messages: INBOX.filter((x) => x.uid !== 7 && /Pricing/.test(x.subject)).map((x) => ({ ...x, folder: 'INBOX' })) };
    case 'message': {
      const s = INBOX.find((x) => x.uid === body.uid) ?? INBOX[0];
      const html = s.uid === 7 ? '<p>Hi Sam,</p><p>Here are <b>the prices</b>.</p><img src="https://tracker.example/p.png"><script>alert(1)</script>' : null;
      return { ...s, replyTo: [], references: s.inReplyTo ? [s.inReplyTo] : [], html, text: 'Hi Sam, here are the prices.', files: s.uid === 7 ? [{ index: 0, name: 'prices.csv', type: 'text/csv', size: CSV.length }] : [], listUnsubscribe: null };
    }
    case 'attachment':
      return { __raw: { body: CSV, headers: { 'X-Mail-File-Name': 'prices.csv', 'X-Mail-File-Type': 'text/csv' } } };
    case 'flags':
      m.flags.push(body);
      return { ok: true };
    case 'move':
      m.moves.push(body);
      return { ok: true };
    case 'send':
      m.sent.push(body);
      return { ok: true, messageId: `<sent${m.sent.length}@example.com>`, savedTo: body.sentFolder ?? null };
    case 'locate':
      return { __status: 404, error: 'Not there.' };
    default:
      return { ok: true };
  }
}

// ---- The Business, stood in for (Paperclip's API as agents.ts calls it) ----
function businessStandIn() {
  return { comments: [], posts: [], answering: false, opened: 0 };
}
function businessApi(b, url, body) {
  const path = new URL(url).pathname;
  if (path === '/api/liferos/business/status') return { running: true, companies: [{ id: 'co-1', name: 'Acme', prefix: 'ACM' }], agents: [], coach: null, mailAssistant: null };
  if (path === '/api/liferos/paperclip/status') return { ok: true };
  if (path === '/api/companies') return [{ id: 'co-1', name: 'Acme', status: 'active' }];
  if (path === '/api/companies/co-1/agents') return [{ id: 'ag-1', name: 'Atlas', title: 'Chief of staff', status: 'idle' }, { id: 'ag-gone', name: 'Old', status: 'terminated' }];
  if (path === '/api/instance/settings/experimental') return { enableAgentChat: true };
  if (path === '/api/companies/co-1/chats/ag-1') {
    b.opened += 1;
    return { id: 'iss-1' };
  }
  if (path === '/api/issues/iss-1') return { id: 'iss-1', conversationState: b.answering ? 'active' : 'idle' };
  if (path === '/api/issues/iss-1/comments') {
    if (body && body.body) {
      b.posts.push(body);
      // As Paperclip's validator does: a chat message's retry id is a UUID.
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.clientRequestId ?? '')) return { __status: 400, error: 'Validation error' };
      // As Paperclip does: the same clientRequestId is the same message.
      if (!b.comments.some((c) => c.clientRequestId === body.clientRequestId)) b.comments.push({ id: `c-${b.comments.length + 1}`, body: body.body, authorType: 'user', createdAt: new Date().toISOString(), clientRequestId: body.clientRequestId });
      b.answering = true;
      return b.comments.at(-1);
    }
    return [...b.comments].reverse();
  }
  return null;
}

// ---- The online people chat, stood in for (the Supabase calls people.ts makes) ----
const PEOPLE_CHAT = `
window.__chatDb = { threads: [], messages: [], reads: [], handlers: [] };
window.__fakeChatClient = (() => {
  const db = window.__chatDb;
  const tables = { chat_threads: 'threads', chat_messages: 'messages', chat_reads: 'reads' };
  class Query {
    constructor(table) { this.table = tables[table]; this.filters = []; this.action = 'select'; this.payload = null; this.desc = false; this.max = 1000; }
    select() { return this; }
    eq(k, v) { this.filters.push((r) => r[k] === v); return this; }
    lt(k, v) { this.filters.push((r) => r[k] < v); return this; }
    order(k, o) { this.desc = o && o.ascending === false; return this; }
    limit(n) { this.max = n; return this; }
    upsert(row) { this.action = 'upsert'; this.payload = row; return this; }
    insert(row) { this.action = 'insert'; this.payload = row; return this; }
    run() {
      const rows = db[this.table];
      if (this.action === 'insert') {
        if (rows.some((r) => r.id === this.payload.id)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        const row = { ...this.payload, created_at: new Date().toISOString() };
        rows.push(row);
        const t = db.threads.find((x) => x.id === row.thread_id);
        if (t) Object.assign(t, { last_message_at: row.created_at, last_author_id: row.author_id, last_preview: row.body.slice(0, 140) });
        return { data: null, error: null };
      }
      if (this.action === 'upsert') {
        const key = this.table === 'reads' ? (r) => r.thread_id === this.payload.thread_id && r.person_id === this.payload.person_id : (r) => r.id === this.payload.id;
        const at = rows.findIndex(key);
        if (at >= 0) rows[at] = { ...rows[at], ...this.payload }; else rows.push({ ...this.payload });
        return { data: null, error: null };
      }
      let out = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.table === 'messages') out = out.slice().sort((a, b) => (this.desc ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));
      return { data: out.slice(0, this.max), error: null };
    }
    then(ok, fail) { return Promise.resolve(this.run()).then(ok, fail); }
  }
  const channel = { on(_kind, filter, fn) { db.handlers.push({ table: filter.table, event: filter.event, fn }); return channel; }, subscribe() { return channel; } };
  return { from: (t) => new Query(t), channel: () => channel, removeChannel: async () => undefined };
})();
`;

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('phone'), { recursive: true, force: true }), profileDir('phone')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

async function open({ theme, link, seed = null, local = {}, height = 1400, others = [] }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    const business = link.business && /\/api\/(companies|issues|instance|liferos\/business\/status|liferos\/paperclip\/status)/.test(url);
    if (!url.includes('/api/liferos/relay/') && !url.includes('/api/liferos/activity/') && !url.includes('/api/liferos/mail/') && !business) return void request.continue();
    let body = {};
    try {
      body = JSON.parse(request.postData() || '{}');
    } catch {
      body = {};
    }
    void link
      .answer(url, body)
      .then((json) => {
        if (!json) return request.continue();
        if (json.__raw) return request.respond({ status: 200, contentType: 'application/octet-stream', headers: json.__raw.headers, body: json.__raw.body });
        if (json.__status) return request.respond({ status: json.__status, contentType: 'application/json', body: JSON.stringify({ error: json.error }) });
        return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
      })
      .catch(() => undefined);
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    async ({ me, theme, seed, local, others }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, JSON.stringify(v));
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: 'Founder', title: '', avatar: '🦊', color: 'violet', setUp: true, region: { country: 'MT', timeZone: '', currency: 'EUR', weekStart: 'monday', dateOrder: 'dmy' } }, ...others], activeId: me }));
      localStorage.setItem('liferos.theme', theme);
      if (!seed) return;
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('liferos-temple', 2);
        req.onupgradeneeded = () => {
          const d = req.result;
          for (const store of ['days', 'items', 'journal', 'cards']) d.createObjectStore(store, { keyPath: 'key' }).createIndex('personId', 'personId');
          d.createObjectStore('totals', { keyPath: 'personId' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['days', 'items', 'totals', 'journal'], 'readwrite');
      for (const d of seed.days) tx.objectStore('days').put(d);
      for (const i of seed.items) tx.objectStore('items').put(i);
      tx.objectStore('totals').put(seed.totals);
      for (const j of seed.journal ?? []) tx.objectStore('journal').put(j);
      await new Promise((r) => (tx.oncomplete = r));
      db.close();
    },
    { me: ME, theme, seed, local, others },
  );
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
  return { page, context, errors };
}

const readEntries = (page) =>
  page.evaluate(async (day) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('liferos-temple');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const days = await new Promise((resolve) => (db.transaction('days').objectStore('days').getAll().onsuccess = (e) => resolve(e.target.result)));
    db.close();
    return days.find((d) => d.day === day)?.entries ?? {};
  }, today);

// ---- The games on the phone (the Games tab) ----
{
  const link = standIn(TAILSCALE_ON);
  link.device.access = { ...link.device.access, games: true };
  const { page, context, errors } = await open({ theme: 'dark', link, seed: temple() });
  await sleep(1500);
  const inPage = (src, a) =>
    page.evaluate(
      async (code, arg) => {
        const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
        // eslint-disable-next-line no-new-func
        return new Function('mod', 'a', `return (async () => { ${code} })()`)(mod, arg);
      },
      src,
      a,
    );
  let o = await link.ask('games', 'home');
  check(o?.ok === true && o.answer.raid.lobby?.panels.some((x) => x.title === 'Your traits') && o.answer.setup?.power?.name && !('quest' in o.answer) && !('battle' in o.answer), 'the Games tab: the raid to start, your traits, and the setup', JSON.stringify(o)?.slice(0, 300));
  check(o.answer.raid.lobby?.panels[0]?.actions[0]?.id === 'raid-start' && o.answer.race.lobby?.panels.filter((x) => x.actions?.length).length === 3, 'the raid’s boss and the race’s three lengths');
  check(o.answer.music.includes('computer') && !JSON.stringify(o.answer).includes('</'), 'plain data, and the music said to be on the computer');
  check(o.answer.raid.form?.available === false && /online/.test(o.answer.raid.form.problem), 'games together say they need LiferOS online', o.answer.raid.form?.problem);

  // The raid alone, and how hard from now.
  o = await link.ask('games', 'act', { action: 'raid-start', opId: 'g-3' });
  check(o.answer.raid.alone?.state === 'on' && o.answer.raid.alone.bars[0].max > 0, 'a raid started from the phone', JSON.stringify(o.answer.raid.alone?.bars));
  o = await link.ask('games', 'act', { action: 'raid-start', opId: 'g-3' });
  check(o?.ok && o.answer.raid.alone?.state === 'on' && !o.answer.said, 'a button sent twice is done once', JSON.stringify(o?.answer?.said));
  check(o.answer.raid.alone.actions[0]?.id === 'raid-leave' && Boolean(o.answer.raid.alone.actions[0].confirm), 'Give up asks first');
  o = await link.ask('games', 'act', { action: 'level', value: 'raid/hard', opId: 'g-4' });
  check(o.answer.raid.alone.pills.some((x) => x.text === 'Hard') && o.answer.setup.level === 'hard', 'Hard from now in the raid', JSON.stringify(o.answer.raid.alone.pills));

  // The setup: what fights and what hurts.
  o = await link.ask('games', 'setup', { power: { kind: 'focus' }, opId: 'g-5' });
  check(/^Focus/.test(o.answer.setup.power.name), 'what fights for you, chosen on the phone', o.answer.setup.power.name);
  const life = o.answer.setup.presets.find((x) => x.id === 'life');
  o = await link.ask('games', 'setup', { rules: life.rules, forOpen: true, opId: 'g-6' });
  check(o.answer.setup.preset === 'life', 'what hurts you too', o.answer.setup.preset);

  // Gear: the figure's places, the stash, a piece's page and its buttons, each sent twice and done once.
  await inPage(
    `const st = await mod('/src/lib/games/store.ts');
     const mk = (id, k, r, d) => ({ id, k, r, il: 4, s: 'seed-' + id, d, at: Date.now(), src: 'A test' });
     st.changeGames((g) => ({ ...g, gold: 800, gear: { ...g.gear, shards: 12, stash: [mk('staff', 'oak-staff', 'magic', 30), mk('band', 'iron-band', 'common', 20), mk('plate', 'breastplate', 'rare', 6)] } }));
     return true;`,
  );
  o = await link.ask('games', 'home');
  let gear = o.answer.gear;
  check(gear?.places?.length === 9 && gear.stash.length === 3 && gear.figure && gear.shards === 12 && gear.stashSize === 40, 'the gear: nine places on the figure, the stash and the shards', JSON.stringify(gear)?.slice(0, 300));
  const staff = gear.stash.find((p) => p.id === 'staff');
  check(staff?.kind === 'oak-staff' && staff.glow === 'magic' && staff.props.length >= 2 && staff.props[0].builtIn && staff.props.some((p) => p.reforge?.id === 'gear-reforge') && staff.actions[0]?.id === 'gear-on', 'a piece’s page: its picture, properties, Reforge and Put on', JSON.stringify(staff)?.slice(0, 300));
  const plateMend = gear.stash.find((p) => p.id === 'plate')?.actions.find((a) => a.id === 'gear-mend');
  check(plateMend?.enabled === true && /gold/.test(plateMend.label), 'mending for gold, whenever', JSON.stringify(plateMend));
  check(gear.stash.find((p) => p.id === 'plate')?.actions.find((a) => a.id === 'gear-salvage')?.confirm, 'salvaging a Rare piece asks first');
  o = await link.ask('games', 'act', { action: 'gear-on', value: 'staff', opId: 'gear-1' });
  o = await link.ask('games', 'act', { action: 'gear-on', value: 'staff', opId: 'gear-1' });
  gear = o.answer.gear;
  check(gear.places.find((p) => p.place === 'weapon')?.piece?.id === 'staff' && gear.stash.length === 2 && gear.summary.startsWith('1 worn'), 'the staff put on from the phone, once', gear.summary);
  check(gear.places.find((p) => p.place === 'weapon').piece.actions[0]?.id === 'gear-off', 'worn, it offers Take off');
  o = await link.ask('games', 'act', { action: 'gear-salvage', value: 'band', opId: 'gear-2' });
  o = await link.ask('games', 'act', { action: 'gear-salvage', value: 'band', opId: 'gear-2' });
  check(o.answer.gear.shards === 13 && !o.answer.gear.stash.some((p) => p.id === 'band'), 'a Common piece salvaged for a shard, once', String(o.answer.gear.shards));
  const before = o.answer.gear.places.find((p) => p.place === 'weapon').piece.props.map((p) => p.text).join('|');
  o = await link.ask('games', 'act', { action: 'gear-reforge', value: 'staff/0', opId: 'gear-3' });
  const after = o.answer.gear.places.find((p) => p.place === 'weapon').piece;
  check(o.answer.gear.shards < 13 && after.props.map((p) => p.text).join('|') !== before, 'a property reforged for shards', `${before} → ${after.props.map((p) => p.text).join('|')}`);
  o = await link.ask('games', 'act', { action: 'gear-off', value: 'weapon', opId: 'gear-4' });
  check(!o.answer.gear.places.find((p) => p.place === 'weapon').piece && o.answer.gear.stash.some((p) => p.id === 'staff'), 'taken off: back in the stash');
  // A drop in the replay carries its piece, to rise from the beaten boss; it waits in the raid’s Found list, to put on from there.
  await inPage(
    `const st = await mod('/src/lib/games/store.ts');
     st.changeGames((g) => { const r = g.raid; const seq = (r.feed.at(-1)?.seq ?? 0) + 1; return { ...g, raid: { ...r, feed: [...r.feed, { seq, at: Date.now(), kind: 'drop', who: 'The King Slime', verb: 'dropped Willow Promise', cause: 'Rare', piece: { id: 'plate', k: 'breastplate', r: 'rare', name: 'Willow Promise' } }] } }; });
     return true;`,
  );
  o = await link.ask('games', 'home');
  const drop = o.answer.raid.alone.replay.find((m) => m.kind === 'drop');
  check(drop?.piece?.kind === 'breastplate' && drop.piece.glow === 'rare' && drop.piece.rarity === 'Rare' && drop.sound === 'drop-rare', 'a drop in the replay: the piece, its glow and its sound', JSON.stringify(drop));

  // Today's card.
  const t = await link.ask('today', 'summary');
  check(t?.answer?.games?.lines?.some((l) => l.tab === 'raid'), 'Today shows the games that are on', JSON.stringify(t?.answer?.games));

  // A game that ended goes to the phone as a notification. (Chrome holds the request behind the stand-in's long waits
  // until one of them answers, so the phone asks something first.)
  link.asked.length = 0;
  await inPage(`(await mod('/src/lib/games/store.ts')).changeGames((d) => ({ ...d, raid: { ...d.raid, ended: { at: Date.now(), outcome: 'escaped', score: 0, gold: 12 } } })); return true;`);
  await link.ask('today', 'summary');
  let told = null;
  for (let i = 0; i < 120 && !told; i += 1) {
    told = link.asked.filter((a) => a.action === 'companion-notify').flatMap((a) => a.body?.notes ?? []).find((n) => n.kind === 'game') ?? null;
    await sleep(250);
  }
  o = await link.ask('games', 'home');
  const found = o.answer.raid.alone?.panels.find((x) => x.title === 'Found in this raid');
  check(found?.rows.some((r) => r.piece?.kind === 'breastplate' && r.act?.id === 'gear-on'), 'what the raid dropped, with its tile, to put on from there', JSON.stringify(found));
  check(told?.id === 'raid' && /got away/.test(told.title) && /12 gold/.test(told.text), 'a raid that ended is told to the phone, opening its tab', JSON.stringify(told));

  // Off for this phone.
  o = await link.ask('games', 'home', {}, { ...link.device.access, games: false });
  check(o?.ok === false && o.code === 'off', 'turned off for the phone, the games say so');
  const off = await link.ask('today', 'summary', {}, { ...link.device.access, games: false });
  check(!off?.answer?.games, '…and Today leaves them out');
  check(errors.length === 0, 'the games on the phone: no errors', errors.slice(0, 3).join(' | '));
  await context.close();
}

// ---- The window answers the phone ----
{
  const link = standIn(TAILSCALE_ON);
  const { page, context, errors } = await open({ theme: 'dark', link, seed: temple() });
  await sleep(1500);
  let outcome = await link.ask('today', 'summary');
  const answer = outcome?.answer;
  check(outcome?.ok === true, 'a window answers the phone’s Today', JSON.stringify(outcome).slice(0, 300));
  check(answer?.person?.name === 'Sam Carter' && answer.person.avatar === '🦊' && /^#/.test(answer.person.color), 'with who it is, in their own colour');
  check(answer?.day === today, 'and the person’s today on the computer');
  const t = answer?.temple;
  check(t && t.character.level >= 2 && t.attributes.length === 5 && t.attributes.every((a) => a.level >= 1 && a.need > 0), 'their level and each attribute’s', JSON.stringify(t?.character));
  check(t?.xpToday === 35 && t.streak === 21, 'today’s XP and the days in a row', `${t?.xpToday} XP, ${t?.streak} days`);
  const water = t?.habits.find((h) => h.id === 'h-water');
  const read = t?.habits.find((h) => h.id === 'h-read');
  check(water && !water.done && water.streak === 20 && water.attribute === 'vitality' && read?.done, 'today’s habits, done or not, with their streaks', JSON.stringify(t?.habits));
  check(answer?.focus?.kind === 'deep' && answer.focus.remainingMs === 38 * 60_000, 'and the focus session running on the computer', JSON.stringify(answer?.focus));
  check(!JSON.stringify(answer).includes('<'), 'plain data, nothing to draw as a page');

  outcome = await link.ask('temple', 'habit', { id: 'h-water', done: true });
  const after = outcome?.answer?.temple;
  check(outcome?.ok && after?.habits.find((h) => h.id === 'h-water')?.done === true && after.xpToday > 35, 'ticking off a habit from the phone keeps it, and answers the new Today', `${after?.xpToday} XP`);
  await sleep(800);
  let entries = await readEntries(page);
  check(entries['habit:h-water']?.kind === 'habit-done' && /21 in a row/.test(entries['habit:h-water'].label), 'the Temple records it as its own button does', JSON.stringify(entries['habit:h-water']));
  outcome = await link.ask('temple', 'habit', { id: 'h-water', done: false });
  await sleep(800);
  entries = await readEntries(page);
  check(outcome?.ok && !entries['habit:h-water'], 'and un-ticking takes it back');

  outcome = await link.ask('temple', 'habit', { id: 'h-water', done: true }, { temple: false, workspace: true, crm: true, mail: true, chat: true });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose Temple is turned off is refused by the window too');
  outcome = await link.ask('today', 'summary', {}, { temple: false, workspace: true, crm: true, mail: true, chat: true });
  check(outcome?.ok && outcome.answer.temple === null && outcome.answer.person.name === 'Sam Carter', '…and its Today leaves the Temple out');
  outcome = await link.ask('temple', 'habit', { id: 'nope', done: true });
  check(outcome?.ok === false && /isn’t in your Temple/.test(outcome.error), 'a habit that isn’t there is said in words', outcome?.error);
  outcome = await link.ask('workspace', 'pages');
  check(outcome?.ok === false && outcome.code === 'unknown', 'something this LiferOS can’t do yet says so');

  // ---- The Temple on the phone ----
  let view = (await link.ask('temple', 'overview'))?.answer?.temple;
  check(view && view.attributes.length === 5 && view.attributes.every((a) => a.subs.length >= 3 && a.about) && view.attributes.find((a) => a.key === 'vitality')?.subs.length === 4, 'the Temple: five attributes, each with its parts (Vitality four, with Strength) and what they are', JSON.stringify(view?.attributes?.[0]).slice(0, 240));
  check(view?.xpWeek >= view?.xpToday && view.questsDone30 === 0, 'XP this week and quests done', `${view?.xpWeek} this week`);
  const waterHabit = view?.habits.find((h) => h.id === 'h-water');
  check(waterHabit?.today.due && !waterHabit.today.done && waterHabit.yesterday.done && waterHabit.part === 'Vitality · Fuel', 'habits with today and yesterday', JSON.stringify(waterHabit));
  const vice = view?.vices.find((v) => v.id === 'v-scroll');
  check(vice?.today === '.' && vice.yesterday === 'c' && vice.run === 4, 'things to avoid: today not said, yesterday clean, the clean run', JSON.stringify(vice));
  const gym = view?.quests.find((q) => q.id === 'q-gym');
  // Fifty, so the seeded card a day never finishes it, whatever weekday the test runs on.
  const cards = view?.quests.find((q) => q.id === 'q-cards');
  check(gym?.claim && gym.count === 0 && gym.target === 3 && gym.line === 'Every week · Vitality · Conditioning' && cards && !cards.claim && cards.unit === 'cards', 'quests: claimed by hand, or counted by LiferOS', JSON.stringify(cards));
  const runGoal = view?.goals.find((g) => g.id === 'g-run');
  check(runGoal?.steps.length === 3 && runGoal.steps[0].done && runGoal.daysLeft === 60 && runGoal.quests.includes('q-read') && Math.abs(runGoal.share - 0.25) < 0.01, 'goals: steps, days left, its quests and how far along', JSON.stringify(runGoal).slice(0, 240));
  check(view?.rituals[0]?.id === 'r-morning' && view.rituals[0].pattern === 'box', 'the person’s saved rituals');
  check(view?.latest.length > 0 && view.latest.every((l) => l.label && l.xp > 0), 'latest XP');

  outcome = await link.ask('temple', 'vice', { id: 'v-scroll', day: today, mark: 'c' });
  view = outcome?.answer?.temple;
  check(view?.vices[0].today === 'c' && view.vices[0].run === 5, 'a clean day marked from the phone', JSON.stringify(view?.vices[0]));
  await link.ask('temple', 'vice', { id: 'v-scroll', day: today, mark: 'c' });
  entries = await readEntries(page);
  check(/5 days in a row/.test(entries['vice:v-scroll']?.label ?? ''), 'sent twice, it’s still one clean day', entries['vice:v-scroll']?.label);

  const claimAt = new Date().toISOString();
  await link.ask('temple', 'quest-claim', { id: 'q-gym', at: claimAt });
  outcome = await link.ask('temple', 'quest-claim', { id: 'q-gym', at: claimAt });
  check(outcome?.answer?.temple?.quests.find((q) => q.id === 'q-gym')?.count === 1, 'a quest claimed twice with the same name counts once', JSON.stringify(outcome).slice(0, 300));
  outcome = await link.ask('temple', 'quest-claim', { id: 'q-read', at: new Date(Date.now() + 1000).toISOString() });
  view = outcome?.answer?.temple;
  entries = await readEntries(page);
  check(view?.quests.find((q) => q.id === 'q-read')?.done && entries['quest:q-read:once']?.kind === 'quest-done', 'a one-off quest claimed from the phone is finished, with its XP');
  outcome = await link.ask('temple', 'quest-undo', { id: 'q-gym' });
  check(outcome?.answer?.temple?.quests.find((q) => q.id === 'q-gym')?.count === 0, 'and a claim can be taken back', JSON.stringify(outcome?.answer?.temple?.quests.find((q) => q.id === 'q-gym') ?? outcome).slice(0, 300));
  outcome = await link.ask('temple', 'quest-claim', { id: 'q-cards' });
  check(outcome?.ok === false && /by itself/.test(outcome.error), 'a quest LiferOS counts can’t be claimed by hand', outcome?.error);

  // Quests an agent suggested: shown as such, accepted or passed on from the phone, each safe to send twice.
  view = (await link.ask('temple', 'overview'))?.answer?.temple;
  const walk = view?.quests.find((q) => q.id === 'q-walk');
  check(walk?.suggested?.by === 'Gamemaster' && walk.suggested.why === 'Walks clear your head.' && walk.count === 0, 'a suggested quest comes with who suggested it and why', JSON.stringify(walk));
  outcome = await link.ask('temple', 'quest-claim', { id: 'q-walk', at: new Date().toISOString() });
  check(outcome?.answer?.temple?.quests.find((q) => q.id === 'q-walk')?.count === 0, 'a suggestion can’t be claimed before it’s accepted');
  await link.ask('temple', 'quest-accept', { id: 'q-walk' });
  outcome = await link.ask('temple', 'quest-accept', { id: 'q-walk' });
  const accepted = outcome?.answer?.temple?.quests.find((q) => q.id === 'q-walk');
  check(accepted && !accepted.suggested, 'Accept on the phone takes it up (sent twice, once)', JSON.stringify(accepted));
  await link.ask('temple', 'quest-dismiss', { id: 'q-still' });
  outcome = await link.ask('temple', 'quest-dismiss', { id: 'q-still' });
  check(outcome?.ok && !outcome.answer.temple.quests.some((q) => q.id === 'q-still'), 'Not now on the phone takes it away');
  outcome = await link.ask('temple', 'quest-dismiss', { id: 'q-walk' });
  check(outcome?.answer?.temple?.quests.some((q) => q.id === 'q-walk'), 'Not now never takes away a quest already accepted');

  outcome = await link.ask('temple', 'goal-step', { goal: 'g-run', step: 's2', done: true });
  entries = await readEntries(page);
  check(outcome?.answer?.temple?.goals[0].steps[1].done && entries['goal-step:g-run:s2']?.xp['vitality.conditioning'] === 10, 'a goal’s step ticked from the phone, with its XP', JSON.stringify(outcome?.answer?.temple?.goals ?? outcome).slice(0, 300) + ' ' + JSON.stringify(entries['goal-step:g-run:s2']));

  outcome = await link.ask('temple', 'habit-set', { id: 'h-water', day: today, done: true });
  check(outcome?.answer?.temple?.habits.find((h) => h.id === 'h-water')?.today.done, 'habits ticked from the Temple tab', JSON.stringify(outcome?.answer?.temple?.habits ?? outcome).slice(0, 300));

  const started = Date.now() - 11 * 60_000;
  const ritual = { id: 'ph-abc123', title: 'Morning calm', style: 'breathwork', minutes: 10, startedAt: started, finishedAt: started + 10 * 60_000 + 5000, feel: 'calmer' };
  await link.ask('temple', 'ritual', ritual);
  outcome = await link.ask('temple', 'ritual', ritual);
  entries = await readEntries(page);
  const kept = Object.entries(entries).filter(([k]) => k.startsWith('ritual-phone-'));
  check(outcome?.answer?.counted && kept.length === 1 && kept[0][1].xp['spirit.stillness'] === 20 && /Morning calm, 10 min, calmer/.test(kept[0][1].label), 'a ritual on the phone counts once, sent twice', JSON.stringify(kept[0]?.[1]));
  outcome = await link.ask('temple', 'ritual', { ...ritual, id: 'ph-long', minutes: 90, finishedAt: started + 20 * 60_000 });
  entries = await readEntries(page);
  check(entries['ritual-phone-ph-long']?.amount === 20, 'a ritual counts no more minutes than it ran', entries['ritual-phone-ph-long']?.amount);
  outcome = await link.ask('temple', 'ritual', { ...ritual, id: 'ph-short', minutes: 2, finishedAt: started + 2 * 60_000 });
  check(outcome?.answer?.counted === false, 'one under three minutes doesn’t count');

  let journal = (await link.ask('temple', 'journal', { day: daysAgo(1) }))?.answer?.journal;
  check(journal?.text === 'Yesterday I planned the launch.' && journal.morning?.focus === 'The launch plan' && journal.recent.length === 14 && journal.recent[1].written, 'an earlier journal day, with its preview and the last two weeks', JSON.stringify(journal).slice(0, 200));
  journal = (await link.ask('temple', 'journal', { day: today }))?.answer?.journal;
  const base = journal?.updatedAt ?? '';
  outcome = await link.ask('temple', 'journal-save', { day: today, text: 'Written on my phone on the bus home.', base, typed: 8 });
  journal = outcome?.answer?.journal;
  entries = await readEntries(page);
  check(journal?.text === 'Written on my phone on the bus home.' && entries['journal:phone-dev-test']?.amount === 8, 'a page written on the phone is kept, and its typed words count', JSON.stringify(entries['journal:phone-dev-test']));
  // The computer writes too; the phone's next save started from before that.
  await page.evaluate(async (day) => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/temple/journal.ts')) ?? '/src/lib/temple/journal.ts';
    (await import(url)).writeJournal(day, 'Written on my phone on the bus home.\n\nAnd more on the computer.');
  }, today);
  outcome = await link.ask('temple', 'journal-save', { day: today, text: 'Written on my phone on the bus home. And more on the phone.', base: journal.updatedAt, typed: 5 });
  check(outcome?.answer?.conflict === true && /more on the computer/.test(outcome.answer.journal.text), 'a page changed on the computer meanwhile isn’t written over: the phone is shown both');
  outcome = await link.ask('temple', 'journal-save', { day: today, text: 'Kept the phone’s.', base: outcome.answer.journal.updatedAt, typed: 0 });
  check(outcome?.answer?.journal?.text === 'Kept the phone’s.', 'and the person can keep the phone’s');
  // The phone says which text it started from by its fingerprint (FNV-1a, as TempleData.kt works it out).
  const fnv = (t) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16);
  };
  outcome = await link.ask('temple', 'journal-save', { day: today, text: 'Kept the phone’s. And a line written later.', baseHash: fnv('Kept the phone’s.'), typed: 4 });
  check(outcome?.answer?.journal?.text === 'Kept the phone’s. And a line written later.', 'a save that started from the text LiferOS has goes through');
  outcome = await link.ask('temple', 'journal-save', { day: today, text: 'From an old copy.', baseHash: fnv('Something else'), typed: 0 });
  check(outcome?.answer?.conflict === true, 'one that started from another text is shown both');

  outcome = await link.ask('temple', 'review', { day: today, kind: 'morning', morning: { focus: 'Ship the companion', tasks: ['Temple tab', 'Ritual timer', 'Lock', 'extra'], feel: 'Focused' } });
  await link.ask('temple', 'review', { day: today, kind: 'morning', morning: { focus: 'Ship the companion', tasks: ['Temple tab', 'Ritual timer', 'Lock'], feel: 'Focused' } });
  entries = await readEntries(page);
  check(outcome?.answer?.journal?.morning?.tasks.length === 3 && entries['review:morning']?.xp['spirit.planning'] === 20, 'the morning preview from the phone: three things at most, its XP once');
  outcome = await link.ask('temple', 'review', { day: today, kind: 'evening', evening: { done: [true, true, false], wins: 'Most of it', misses: 'The lock', grateful: 'Coffee', mood: 9 } });
  entries = await readEntries(page);
  check(outcome?.answer?.journal?.evening?.mood === 5 && entries['review:evening']?.xp['spirit.planning'] === 25, 'the evening review, with its XP');

  // Health from Health Connect (LiferCompanion's Body tab): the days the phone read, sent twice, earn their XP once.
  const healthDays = Array.from({ length: 10 }, (_, i) => {
    const day = daysAgo(9 - i);
    const prev = daysAgo(10 - i);
    return {
      day,
      readAt: new Date().toISOString(),
      steps: i === 9 ? 9000 : 6000,
      restingHr: 58,
      hrv: 50,
      sleep: { start: new Date(`${prev}T23:00:00`).toISOString(), end: new Date(`${day}T06:30:00`).toISOString(), asleepMin: 450, inBedMin: 460 },
      ...(i === 9 ? { workouts: [{ id: 'hc-run-1', type: 'running', label: 'Run', start: new Date(`${day}T07:00:00`).toISOString(), end: new Date(`${day}T07:30:00`).toISOString(), minutes: 30 }] } : {}),
    };
  });
  const sent = { days: healthDays, granted: ['steps', 'sleep', 'exercise', 'restingHr', 'hrv', 'bogus'], background: true };
  await link.ask('temple', 'health-sync', sent);
  outcome = await link.ask('temple', 'health-sync', sent);
  await new Promise((r) => setTimeout(r, 800));
  entries = await readEntries(page);
  check(entries['health:steps']?.xp['vitality.conditioning'] === 28, 'steps from the phone earn Conditioning XP', JSON.stringify(entries['health:steps']));
  check(entries['health:steps-normal']?.xp['vitality.conditioning'] === 20 && /Beat your normal of 6,000 steps by 50%/.test(entries['health:steps-normal']?.label ?? ''), 'beating your own normal adds more', JSON.stringify(entries['health:steps-normal']));
  check(entries['health:workout:hc-run-1']?.xp['vitality.conditioning'] === 60 && entries['health:sleep']?.xp['vitality.recovery'] === 40, 'a workout and a night’s sleep, each once', JSON.stringify([entries['health:workout:hc-run-1'], entries['health:sleep']]));
  check(Object.keys(entries).filter((k) => k.startsWith('health:workout:')).length === 1, 'sent twice, counted once');
  const body = outcome?.answer?.body;
  check(body?.today?.steps === 9000 && body?.today?.stepsNormal === 6000 && body?.energy?.morning > 0 && body?.phone?.granted?.join() === 'steps,sleep,exercise,restingHr,hrv', 'the Body tab’s view comes back, with only real kinds', JSON.stringify(body?.phone ?? outcome).slice(0, 300));
  outcome = await link.ask('temple', 'health');
  check(outcome?.answer?.body?.days?.length === 30 && outcome.answer.body.energy.reasons.length > 0, 'the Body tab asks for it again', JSON.stringify(outcome?.answer?.body?.energy ?? outcome).slice(0, 300));

  // The body, typed on the phone: BMI, resting calories, and the effort bonus on steps and workouts.
  outcome = await link.ask('temple', 'body-set', { heightCm: 180, weightKg: 120, sex: 'male', birthYear: new Date().getFullYear() - 30 });
  const you = outcome?.answer?.body?.you;
  check(you?.bmi === 37 && /obesity range \(class II\)/.test(you?.bmiWords ?? '') && you?.restingKcal === 2180 && you?.effort === 1.25 && you?.maxHr === 187, 'the body from the phone: BMI, resting calories (Mifflin-St Jeor), effort ×1.25 (corrected METs)', JSON.stringify(you));
  await new Promise((r) => setTimeout(r, 800));
  entries = await readEntries(page);
  check(entries['health:steps']?.xp['vitality.conditioning'] === 35 && /effort ×1\.25/.test(entries['health:steps']?.label ?? ''), 'steps’ XP takes the effort bonus', JSON.stringify(entries['health:steps']));
  check(entries['health:workout:hc-run-1']?.xp['vitality.conditioning'] === 75, 'so does the workout’s', JSON.stringify(entries['health:workout:hc-run-1']));
  check(entries['health:steps-normal']?.xp['vitality.conditioning'] === 20, 'beating your own normal stays as it was', JSON.stringify(entries['health:steps-normal']));
  outcome = await link.ask('temple', 'body-set', { birthYear: null });
  await new Promise((r) => setTimeout(r, 800));
  entries = await readEntries(page);
  check(outcome?.answer?.body?.you?.effort === 1 && outcome.answer.body.you.missing.join() === 'your birth year' && entries['health:steps']?.xp['vitality.conditioning'] === 28, 'without a birth year, the bonus goes and says why', JSON.stringify(outcome?.answer?.body?.you));
  outcome = await link.ask('temple', 'health-sync', sent, { temple: false, workspace: true, crm: true, mail: true, chat: true });
  check(outcome?.ok === false && outcome?.code === 'off', 'health needs the Temple to be on for the phone', JSON.stringify(outcome).slice(0, 200));
  check(errors.length === 0, 'answering: no errors in the page', errors.slice(0, 3).join(' | '));
  await context.close();
}

// ---- The Workspace on the phone ----
function workspaceSeed() {
  const doc = (id, title, content, extra = {}) => ({ id, title, category: 'Notes', updatedAt: daysAgo(1), content, tags: [], icon: '📄', kind: 'doc', modules: [], ...extra });
  const documents = [
    doc('d-plan', 'Launch plan', '<h2>This week</h2><p>Ship the <strong>companion</strong>.</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Buy milk</p></div></li><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Call Ana</p></div></li></ul>', { notebookId: 'nb-work' }),
    doc('d-sheet', 'Budget', '', { kind: 'sheet', icon: '📊', sheetData: { rows: 12, cols: 8, cells: { A1: 'Item', B1: 'Cost', A2: 'Rent', B2: '900', A3: 'Food', B3: '300', A4: 'Total', B4: '=SUM(B2:B3)' } } }),
  ];
  const card = (id, title, column, extra = {}) => ({ id, title, columnId: column, order: 0, energy: 'coffee', categoryTags: [], subtasks: [], definitionOfReady: [], referenceLinks: [], notes: '', createdAt: iso(daysAgo(5)), movedToColumnAt: iso(daysAgo(5)), priorityLabel: 'medium', assigneeIds: [ME], assigneeId: ME, ...extra });
  const board = {
    id: 'b-phone', title: 'Companion', subtitle: 'Building LiferCompanion', ownerId: ME, isShared: false,
    collaborators: [{ id: ME, username: ME, name: 'Sam', role: 'admin', avatar: '🦊', color: 'violet' }],
    columns: [
      { id: 'idea', title: 'Idea', emoji: '💡', description: '' },
      { id: 'planning', title: 'Planning', emoji: '📋', description: '', requiresReadyCheck: true },
      { id: 'progress', title: 'In progress', emoji: '🔨', description: '' },
      { id: 'done', title: 'Done', emoji: '✅', description: '' },
    ],
    cards: [
      card('c-tab', 'Temple tab', 'planning', { subtasks: [{ id: 'st1', text: 'Overview', completed: true }, { id: 'st2', text: 'Journal', completed: false }], definitionOfReady: [{ id: 'dor1', text: 'Design agreed', completed: false }], notes: 'Matches the computer.' }),
      card('c-lock', 'Fingerprint lock', 'idea'),
    ],
    archivedCards: [], activities: [], availableTags: [], tagStyles: {}, createdAt: iso(daysAgo(9)), updatedAt: iso(daysAgo(1)),
  };
  return { 'liferos.workspace.v1': { documents, notebooks: [{ id: 'nb-work', name: 'Work', icon: '💼' }] }, liferos_kanban_boards_v2: [board] };
}

{
  const link = standIn(TAILSCALE_ON);
  const { page, context, errors } = await open({ theme: 'dark', link, local: workspaceSeed() });
  await sleep(1500);
  const read = () => page.evaluate(() => ({ ws: JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}'), boards: JSON.parse(localStorage.getItem('liferos_kanban_boards_v2') || '[]') }));
  // The Workspace saves a moment after a change: what this browser keeps, once `ready` says it's there (or after 5 s).
  const stored = async (ready = () => true) => {
    let got = await read();
    for (let waited = 0; waited < 5000 && !ready(got); waited += 200) {
      await sleep(200);
      got = await read();
    }
    return got;
  };
  let outcome = await link.ask('workspace', 'home');
  const home = outcome?.answer;
  const plan = home?.pages?.find((p) => p.id === 'd-plan');
  check(home?.notebooks?.[0]?.name === 'Work' && plan?.notebookId === 'nb-work' && plan.canEdit && /This week Ship the companion/.test(plan.excerpt), 'the Workspace: notebooks, and pages with a line of each', JSON.stringify(plan));
  const companion = home?.boards?.find((b) => b.id === 'b-phone');
  check(companion?.cards === 2 && companion.mine === 2 && companion.columns.length === 4, 'and boards, with their columns', JSON.stringify(companion).slice(0, 200));

  outcome = await link.ask('workspace', 'page', { id: 'd-plan' });
  let md = outcome?.answer?.page?.markdown ?? '';
  check(/## This week/.test(md) && /\*\*companion\*\*/.test(md) && /- \[ \] Buy milk/.test(md) && /- \[x\] Call Ana/.test(md) && outcome.answer.page.hash, 'a page reads as Markdown: headings, bold, to-dos', md.slice(0, 160));
  outcome = await link.ask('workspace', 'page-todo', { id: 'd-plan', index: 0, done: true });
  md = outcome?.answer?.page?.markdown ?? '';
  const planIn = (s) => s.ws.documents?.find((d) => d.id === 'd-plan');
  // Buy milk's own item, ticked (the editor writes its attributes in its own order).
  const milkTicked = (html) => /<li[^>]*data-checked="true"[^>]*>(?:(?!<\/li>)[\s\S])*?<input type="checkbox" checked[^>]*>(?:(?!<\/li>)[\s\S])*?Buy milk/.test(html);
  let saved = planIn(await stored((s) => milkTicked(planIn(s)?.content ?? '')))?.content ?? '';
  check(/- \[x\] Buy milk/.test(md) && milkTicked(saved), 'a to-do ticked from the phone, as the page’s own checkbox does', saved.slice(0, 400));

  await link.ask('workspace', 'page-append', { id: 'd-plan', opId: 'ap-1', markdown: 'Written on the bus.' });
  outcome = await link.ask('workspace', 'page-append', { id: 'd-plan', opId: 'ap-1', markdown: 'Written on the bus.' });
  md = outcome?.answer?.page?.markdown ?? '';
  check((md.match(/Written on the bus/g) ?? []).length === 1, 'added to a page once, sent twice', md.slice(-80));

  const hash = outcome?.answer?.page?.hash;
  outcome = await link.ask('workspace', 'page-edit', { id: 'd-plan', baseHash: 'stale', markdown: '# Gone' });
  check(outcome?.answer?.conflict === true && /Written on the bus/.test(outcome.answer.page.markdown), 'a rewrite from an older copy isn’t written: the phone is shown both');
  outcome = await link.ask('workspace', 'page-edit', { id: 'd-plan', baseHash: hash, markdown: md.replace('Written on the bus.', 'Rewritten on the phone.') });
  saved = planIn(await stored((s) => (planIn(s)?.versions ?? []).length > 0));
  check(/Rewritten on the phone/.test(outcome?.answer?.page?.markdown ?? '') && saved?.versions?.some((v) => /Before changes on Pixel 9/.test(v.label) && /Written on the bus/.test(v.content)), 'a rewrite keeps the page before it in Version History', JSON.stringify(saved?.versions?.map((v) => v.label)));

  await link.ask('workspace', 'page-new', { opId: 'cap-1', title: 'Idea from the bus', notebookId: 'nb-work', markdown: 'A **quick** thought.\n\nhttps://example.com/article' });
  outcome = await link.ask('workspace', 'page-new', { opId: 'cap-1', title: 'Idea from the bus', markdown: 'A **quick** thought.' });
  const pages = (await stored((s) => (s.ws.documents ?? []).some((d) => d.id === 'doc-phone-cap-1'))).ws.documents ?? [];
  check(pages.filter((d) => d.title === 'Idea from the bus').length === 1 && pages.find((d) => d.id === 'doc-phone-cap-1')?.notebookId === 'nb-work' && /<strong>quick<\/strong>/.test(pages.find((d) => d.id === 'doc-phone-cap-1')?.content ?? ''), 'a new page from the phone, once, in its notebook', JSON.stringify(pages.map((d) => d.title)));

  outcome = await link.ask('workspace', 'page', { id: 'd-sheet' });
  check(outcome?.answer?.page?.kind === 'sheet' && outcome.answer.page.rows?.[3]?.slice(0, 2).join('|') === 'Total|1200', 'a sheet shows its values, formulas worked out', JSON.stringify(outcome?.answer?.page?.rows));

  outcome = await link.ask('workspace', 'board', { id: 'b-phone' });
  const board = outcome?.answer?.board;
  const planning = board?.columns?.find((c) => c.id === 'planning');
  check(board?.canEdit && planning?.readyCheck && planning.cards[0]?.title === 'Temple tab' && planning.cards[0].subtasks.done === 1 && /^Sam/.test(planning.cards[0].people[0]?.name ?? ''), 'a board: its columns and their cards', JSON.stringify(planning).slice(0, 240));
  outcome = await link.ask('workspace', 'card', { board: 'b-phone', card: 'c-tab' });
  const card = outcome?.answer?.card;
  check(card?.notes === 'Matches the computer.' && card.steps.length === 2 && card.ready[0]?.done === false && card.columns.length === 4, 'a card opened: notes, steps, its Definition of Ready, where it can go');

  outcome = await link.ask('workspace', 'card-move', { board: 'b-phone', card: 'c-tab', column: 'progress' });
  check(outcome?.ok === false && /Definition of Ready/.test(outcome.error) && /Design agreed/.test(outcome.error), 'it can’t leave Planning before its Definition of Ready is done', outcome?.error);
  await link.ask('workspace', 'card-ready', { board: 'b-phone', card: 'c-tab', item: 'dor1', done: true });
  outcome = await link.ask('workspace', 'card-move', { board: 'b-phone', card: 'c-tab', column: 'progress' });
  let boards = (await stored()).boards;
  const moved = boards[0]?.cards?.find((c) => c.id === 'c-tab');
  const activity = boards[0]?.activities?.find((x) => x.action === 'move' && x.cardId === 'c-tab');
  check(outcome?.ok && moved?.columnId === 'progress' && /^Sam/.test(activity?.partnerName ?? ''), 'once it’s ticked it moves, and the board’s activity names the person', JSON.stringify(activity));

  await link.ask('workspace', 'card-step', { board: 'b-phone', card: 'c-tab', item: 'st2', done: true });
  outcome = await link.ask('workspace', 'card-step', { board: 'b-phone', card: 'c-tab', item: 'st2', done: true });
  check(outcome?.answer?.card?.steps.every((s) => s.done), 'a step ticked (twice is still ticked)');
  await link.ask('workspace', 'card-comment', { board: 'b-phone', card: 'c-tab', opId: 'cm-1', text: 'Looks great on the phone.' });
  outcome = await link.ask('workspace', 'card-comment', { board: 'b-phone', card: 'c-tab', opId: 'cm-1', text: 'Looks great on the phone.' });
  const thread = outcome?.answer?.card?.thread ?? [];
  check(thread.length === 1 && /^Sam/.test(thread[0].author) && thread[0].avatar === '🦊', 'a comment from the phone, once, by the person', JSON.stringify(thread));
  await link.ask('workspace', 'card-new', { board: 'b-phone', opId: 'nc-1', column: 'idea', title: 'Share sheet', link: 'https://example.com/a', mine: true });
  outcome = await link.ask('workspace', 'card-new', { board: 'b-phone', opId: 'nc-1', column: 'idea', title: 'Share sheet' });
  boards = (await stored()).boards;
  const added = boards[0]?.cards?.filter((c) => c.title === 'Share sheet') ?? [];
  check(added.length === 1 && added[0].columnId === 'idea' && added[0].referenceLinks[0]?.url === 'https://example.com/a' && added[0].assigneeIds[0] === ME, 'a new card from the phone, once, with its link and for the person', JSON.stringify(added[0]).slice(0, 200));
  // ---- New notebooks and boards, and moving pages ----
  outcome = await link.ask('workspace', 'notebook-new', { opId: 'nb-1', name: 'Home', icon: '🏠' });
  await link.ask('workspace', 'notebook-new', { opId: 'nb-1', name: 'Home', icon: '🏠' });
  let ws = (await stored((s) => (s.ws.notebooks ?? []).some((n) => n.id === 'nb-phone-nb-1'))).ws;
  check(outcome?.answer?.notebook === 'nb-phone-nb-1' && ws.notebooks.filter((n) => n.name === 'Home').length === 1 && outcome.answer.notebooks.length === 2, 'a new notebook from the phone, once', JSON.stringify(ws.notebooks));
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: 'nb-phone-nb-1' });
  ws = (await stored((s) => planIn(s)?.notebookId === 'nb-phone-nb-1')).ws;
  check(outcome?.answer?.page?.notebookId === 'nb-phone-nb-1' && planIn({ ws })?.notebookId === 'nb-phone-nb-1', 'a page moved to another notebook from the phone', JSON.stringify(outcome?.answer?.page ?? outcome).slice(0, 200));
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: null });
  ws = (await stored((s) => planIn(s) && !planIn(s).notebookId)).ws;
  check(outcome?.ok && !planIn({ ws })?.notebookId && outcome.answer.pages.find((p) => p.id === 'd-plan')?.notebookId === null, '…and out of them, to Unfiled');
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: 'nb-gone' });
  check(outcome?.ok === false && /notebook isn’t/.test(outcome.error), 'a notebook that isn’t there is said in words', outcome?.error);

  // ---- Chapters: folders inside a notebook ----
  outcome = await link.ask('workspace', 'chapter-new', { opId: 'ch-1', notebookId: 'nb-phone-nb-1', name: 'Garden' });
  await link.ask('workspace', 'chapter-new', { opId: 'ch-1', notebookId: 'nb-phone-nb-1', name: 'Garden' });
  ws = (await stored((s) => (s.ws.notebooks ?? []).find((n) => n.id === 'nb-phone-nb-1')?.chapters?.length)).ws;
  check(outcome?.answer?.chapter === 'ch-phone-ch-1' && ws.notebooks.find((n) => n.id === 'nb-phone-nb-1').chapters.length === 1, 'a new chapter from the phone, once', JSON.stringify(ws.notebooks.find((n) => n.id === 'nb-phone-nb-1')));
  check(outcome?.answer?.notebooks?.find((n) => n.id === 'nb-phone-nb-1')?.chapters?.[0]?.name === 'Garden', 'and the notebooks the phone is told have their chapters', JSON.stringify(outcome?.answer?.notebooks));
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: 'nb-phone-nb-1', chapterId: 'ch-phone-ch-1' });
  ws = (await stored((s) => planIn(s)?.chapterId === 'ch-phone-ch-1')).ws;
  check(planIn({ ws })?.notebookId === 'nb-phone-nb-1' && planIn({ ws })?.chapterId === 'ch-phone-ch-1' && outcome?.answer?.page?.chapterId === 'ch-phone-ch-1', 'a page moved into a chapter from the phone', JSON.stringify(outcome?.answer?.page ?? outcome).slice(0, 200));
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: 'nb-phone-nb-1', chapterId: 'ch-gone' });
  check(outcome?.ok === false && /chapter isn’t/.test(outcome.error), 'a chapter that isn’t there is said in words', outcome?.error);
  await link.ask('workspace', 'page-new', { opId: 'cap-ch', title: 'Weeding', notebookId: 'nb-phone-nb-1', chapterId: 'ch-phone-ch-1', markdown: 'Pull the **dandelions**.' });
  ws = (await stored((s) => (s.ws.documents ?? []).some((d) => d.id === 'doc-phone-cap-ch'))).ws;
  check(ws.documents.find((d) => d.id === 'doc-phone-cap-ch')?.chapterId === 'ch-phone-ch-1', 'a new page from the phone goes into the chapter it was written for');
  outcome = await link.ask('workspace', 'page-move', { id: 'd-plan', notebookId: null });
  ws = (await stored((s) => planIn(s) && !planIn(s).notebookId)).ws;
  check(!planIn({ ws })?.chapterId, 'a page taken out of its notebook leaves its chapter too');

  outcome = await link.ask('workspace', 'board-new', { opId: 'bd-1', title: 'Garden', subtitle: 'Spring jobs' });
  await link.ask('workspace', 'board-new', { opId: 'bd-1', title: 'Garden' });
  boards = (await stored((s) => s.boards.some((b) => b.id === 'board-phone-bd-1'))).boards;
  check(outcome?.answer?.board?.title === 'Garden' && outcome.answer.board.columns.length >= 3 && boards.filter((b) => b.title === 'Garden').length === 1 && boards.find((b) => b.id === 'board-phone-bd-1')?.ownerId === ME, 'a new board from the phone, once, with the usual columns', JSON.stringify(outcome?.answer?.board?.columns?.map((c) => c.title)));

  // ---- Pictures and files ----
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  outcome = await link.ask('workspace', 'page-append', { id: 'd-plan', opId: 'pic-1', markdown: '', files: [{ name: 'whiteboard.png', type: 'image/png', data: PNG }] });
  md = outcome?.answer?.page?.markdown ?? '';
  check(/!\[whiteboard\.png\]\(picture:1\)/.test(md), 'a picture from the phone goes at the end of the page, kept in it', md.slice(-120));
  outcome = await link.ask('workspace', 'picture', { id: 'd-plan', name: 'picture:1' });
  check(outcome?.answer?.file?.data === PNG && outcome.answer.file.type === 'image/png', 'and the phone can ask for it, to draw it');
  outcome = await link.ask('workspace', 'page-append', { id: 'd-plan', opId: 'pic-2', files: [{ name: 'notes.pdf', type: 'application/pdf', data: 'JVBERi0xLjQK' }] });
  check(outcome?.ok === false && /isn’t a picture/.test(outcome.error) && /card/.test(outcome.error), 'a page refuses other files, saying they go on a card', outcome?.error);
  outcome = await link.ask('workspace', 'page-new', { opId: 'pic-3', title: 'Photo note', files: [{ name: 'receipt.png', type: 'image/png', data: PNG }] });
  check(/picture:1/.test(outcome?.answer?.page?.markdown ?? ''), 'a new page can be just a picture');

  const lockFiles = [
    { name: 'sketch.png', type: 'image/png', data: PNG },
    { name: 'spec.txt', type: 'text/plain', data: Buffer.from('Use the fingerprint.').toString('base64') },
  ];
  outcome = await link.ask('workspace', 'card-attach', { board: 'b-phone', card: 'c-lock', opId: 'at-1', files: lockFiles });
  await link.ask('workspace', 'card-attach', { board: 'b-phone', card: 'c-lock', opId: 'at-1', files: lockFiles });
  const links = outcome?.answer?.card?.links ?? [];
  check(links.length === 2 && links[0].kind === 'picture' && !links[0].url && links[1].kind === 'file' && links[1].size === 20, 'pictures and files put on a card from the phone are named in its answer, not sent back whole', JSON.stringify(links));
  boards = (await stored()).boards;
  check(boards.find((b) => b.id === 'b-phone')?.cards.find((c) => c.id === 'c-lock')?.referenceLinks.filter((l) => l.url.startsWith('data:')).length === 2, 'sent twice, they’re on it once, kept in the board');
  outcome = await link.ask('workspace', 'card-file', { board: 'b-phone', card: 'c-lock', link: links[1]?.id });
  check(Buffer.from(outcome?.answer?.file?.data ?? '', 'base64').toString() === 'Use the fingerprint.' && outcome.answer.file.name === 'spec.txt', 'a card’s file comes back for the phone to open', JSON.stringify(outcome).slice(0, 200));
  outcome = await link.ask('workspace', 'card-attach', { board: 'b-phone', card: 'c-lock', opId: 'at-2', files: [{ name: 'big.zip', type: 'application/zip', data: Buffer.alloc(1_200_000).toString('base64') }] });
  check(outcome?.ok === false && /up to 1 MB/.test(outcome.error), 'a file over 1 MB is refused, as a card refuses it', outcome?.error);
  outcome = await link.ask('workspace', 'card-new', { board: 'b-phone', opId: 'nc-2', title: 'Shared photo', files: [{ name: 'photo.png', type: 'image/png', data: PNG }] });
  boards = (await stored()).boards;
  check(boards.find((b) => b.id === 'b-phone')?.cards.find((c) => c.id === 'card-phone-nc-2')?.referenceLinks[0]?.type === 'image', 'a new card can carry a shared picture');

  // ---- The board's archive ----
  outcome = await link.ask('workspace', 'card-archive', { board: 'b-phone', card: 'c-lock' });
  await link.ask('workspace', 'card-archive', { board: 'b-phone', card: 'c-lock' });
  check(outcome?.answer?.archived && outcome.answer.board.archived.some((x) => x.id === 'c-lock' && x.from === 'Idea') && !outcome.answer.board.columns.some((c) => c.cards.some((x) => x.id === 'c-lock')), 'a card archived from the phone goes into the board’s archive', JSON.stringify(outcome?.answer?.board?.archived ?? outcome));
  boards = (await stored((s) => (s.boards.find((b) => b.id === 'b-phone')?.archivedCards ?? []).length > 0)).boards;
  const archivedBoard = boards.find((b) => b.id === 'b-phone');
  check(archivedBoard?.archivedCards.length === 1 && archivedBoard.activities.some((x) => x.action === 'archive' && /^Sam/.test(x.partnerName)), 'archived once, by the person');
  outcome = await link.ask('workspace', 'card-restore', { board: 'b-phone', card: 'c-lock' });
  check(outcome?.answer?.column === 'idea' && outcome.answer.board.columns.find((c) => c.id === 'idea')?.cards.some((x) => x.id === 'c-lock') && outcome.answer.board.archived.length === 0, 'and brought back to the column it was in', JSON.stringify(outcome).slice(0, 200));

  outcome = await link.ask('workspace', 'home', {}, { temple: true, workspace: false, crm: true, mail: true, chat: true });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose Workspace is turned off is refused by the window too');
  check(errors.length === 0, 'the Workspace: no errors in the page', errors.slice(0, 3).join(' | '));
  await context.close();
}

// ---- The CRM and Mail on the phone ----
{
  const link = standIn(TAILSCALE_ON);
  const { page, context, errors } = await open({ theme: 'dark', link, local: { [`liferos.mail.v1.${ME}`]: MAILBOX } });
  await sleep(2000);
  let outcome = await link.ask('crm', 'home');
  const space = outcome?.answer?.spaces?.[0];
  check(outcome?.ok && space?.canEdit && space.types.map((t) => t.type).join(',') === 'lead,deal,contact,organization', 'the CRM: the person’s own space, with each kind of record', JSON.stringify(outcome).slice(0, 300));

  const ana = { firstName: 'Ana', lastName: 'Silva', email: 'Ana@Example.com', phone: '+356 9912 3456', organizationName: 'Nordlys' };
  await link.ask('crm', 'new', { opId: 'ld-1', space: space?.id, type: 'lead', fields: ana });
  outcome = await link.ask('crm', 'new', { opId: 'ld-1', space: space?.id, type: 'lead', fields: ana });
  let record = outcome?.answer?.record;
  check(record?.id === 'lead-phone-ld-1' && record.name === 'Ana Silva' && record.reach.email === 'ana@example.com' && record.reach.phones[0]?.number && record.status?.label, 'a new lead from the phone, once, with how to reach her and her stage', JSON.stringify(record).slice(0, 300));
  outcome = await link.ask('crm', 'new', { opId: 'ld-2', space: space?.id, type: 'lead', fields: { firstName: 'Ana', email: 'ana@example.com' } });
  check(outcome?.answer?.duplicate?.id === 'lead-phone-ld-1', 'someone already in the CRM is pointed out, not added again', JSON.stringify(outcome?.answer).slice(0, 200));
  outcome = await link.ask('crm', 'list', { space: space?.id, type: 'lead' });
  check(outcome?.answer?.records?.some((r) => r.id === 'lead-phone-ld-1' && r.subtitle === 'Nordlys') && outcome.answer.statuses.length > 2, 'a list of leads, with their stages', JSON.stringify(outcome?.answer?.records?.[0]));
  outcome = await link.ask('crm', 'list', { space: space?.id, type: 'lead', query: 'nordl' });
  check(outcome?.answer?.records?.length === 1, 'searched');

  outcome = await link.ask('crm', 'record', { id: 'lead-phone-ld-1' });
  record = outcome?.answer?.record;
  const fields = record?.sections?.flatMap((s) => s.fields) ?? [];
  const jobTitle = fields.find((f) => f.key === 'jobTitle');
  check(fields.find((f) => f.key === 'email')?.value === 'ana@example.com' && jobTitle?.editable && record.timeline.some((e) => e.kind === 'created'), 'a record: its details by the space’s layout, and its timeline', JSON.stringify(fields.map((f) => f.key)));
  const firstHash = record?.hash;
  outcome = await link.ask('crm', 'field', { id: 'lead-phone-ld-1', key: 'jobTitle', value: 'Head of Sales', hash: firstHash, was: '' });
  record = outcome?.answer?.record;
  check(record?.sections.flatMap((s) => s.fields).find((f) => f.key === 'jobTitle')?.value === 'Head of Sales' && record.timeline.some((e) => e.kind === 'changed' && e.changes.some((c) => c.label === 'Job title' && c.to === 'Head of Sales')), 'a field changed from the phone, on the timeline as a change', JSON.stringify(record?.timeline?.[0]));
  outcome = await link.ask('crm', 'field', { id: 'lead-phone-ld-1', key: 'jobTitle', value: 'CEO', hash: firstHash, was: '' });
  check(outcome?.answer?.conflict === true, 'a field changed meanwhile isn’t written over from an older copy');
  outcome = await link.ask('crm', 'field', { id: 'lead-phone-ld-1', key: 'email', value: 'not an address', hash: record?.hash, was: 'ana@example.com' });
  check(outcome?.ok === false && /email address/.test(outcome.error), 'a value that isn’t right is said in words', outcome?.error);

  const lost = record?.statuses?.find((s) => s.outcome === 'lost');
  outcome = await link.ask('crm', 'status', { id: 'lead-phone-ld-1', status: lost?.id });
  check(outcome?.answer?.needsLostReason && outcome.answer.reasons.length > 0, 'a lost stage asks why first', JSON.stringify(outcome?.answer?.reasons));
  const nextStage = record?.statuses?.filter((s) => s.outcome === 'open')[1];
  outcome = await link.ask('crm', 'status', { id: 'lead-phone-ld-1', status: nextStage?.id });
  check(outcome?.answer?.record?.status?.id === nextStage?.id, 'the stage moved from the phone', nextStage?.label);

  await link.ask('crm', 'comment', { id: 'lead-phone-ld-1', opId: 'cm-1', text: 'Met her at the fair.' });
  outcome = await link.ask('crm', 'comment', { id: 'lead-phone-ld-1', opId: 'cm-1', text: 'Met her at the fair.' });
  check(outcome?.answer?.record?.timeline.filter((e) => e.kind === 'comment' && e.text === 'Met her at the fair.' && /^Sam/.test(e.who)).length === 1, 'a comment from the phone, once, by the person');
  await link.ask('crm', 'note', { id: 'lead-phone-ld-1', opId: 'nt-1', text: 'Wants a demo in November.\nBudget is fine.' });
  outcome = await link.ask('crm', 'note', { id: 'lead-phone-ld-1', opId: 'nt-1', text: 'Wants a demo in November.' });
  check(outcome?.answer?.record?.notes.length === 1 && outcome.answer.record.notes[0].title === 'Wants a demo in November.', 'a note from the phone, once');
  const due = daysAgo(-2);
  await link.ask('crm', 'task', { id: 'lead-phone-ld-1', opId: 'tk-1', title: 'Send the demo invite', due, priority: 'high' });
  outcome = await link.ask('crm', 'task', { id: 'lead-phone-ld-1', opId: 'tk-1', title: 'Send the demo invite', due });
  const task = outcome?.answer?.record?.tasks?.[0];
  check(outcome?.answer?.record?.tasks.length === 1 && task?.due === due && task.priority === 'high', 'a task from the phone, once, due when said', JSON.stringify(task));
  outcome = await link.ask('crm', 'home');
  check(outcome?.answer?.tasks?.some((t) => t.id === task?.id && t.record?.name === 'Ana Silva') && outcome.answer.recent[0]?.id === 'lead-phone-ld-1', 'the CRM’s home lists the person’s open tasks and what changed lately');
  outcome = await link.ask('crm', 'task-done', { task: task?.id, done: true, from: 'record' });
  check(outcome?.answer?.record?.tasks?.[0]?.done === true, 'a task ticked off from the phone');

  outcome = await link.ask('crm', 'attach', { id: 'lead-phone-ld-1', opId: 'fl-1', files: [{ name: 'card.txt', type: 'text/plain', data: Buffer.from('Ana Silva, Nordlys').toString('base64') }] });
  const file = outcome?.answer?.record?.files?.[0];
  check(file?.name === 'card.txt' && file.size === 18 && outcome.answer.record.timeline.some((e) => e.kind === 'file'), 'a file put on the record from the phone', JSON.stringify(file));
  outcome = await link.ask('crm', 'file', { file: file?.id });
  check(Buffer.from(outcome?.answer?.file?.data ?? '', 'base64').toString() === 'Ana Silva, Nordlys', 'and opened again on the phone');
  outcome = await link.ask('crm', 'home', {}, { temple: true, workspace: true, crm: false, mail: true, chat: true });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose CRM is turned off is refused by the window too');

  // ---- Mail ----
  outcome = await link.ask('mail', 'home');
  check(outcome?.answer?.mailboxes?.[0]?.email === SAM.address && outcome.answer.folders[0]?.role === 'inbox' && outcome.answer.folders.some((f) => f.name === 'Projects' && !f.main), 'Mail: the mailbox and its folders, the usual ones first', JSON.stringify(outcome?.answer).slice(0, 300));
  check(!JSON.stringify(outcome?.answer ?? {}).includes('stand-in') && !JSON.stringify(outcome?.answer ?? {}).includes('imap.example.com'), 'no password or server ever goes to the phone');
  outcome = await link.ask('mail', 'list', { mailbox: 'mbox-test', folder: 'INBOX' });
  const convs = outcome?.answer?.conversations ?? [];
  const pricing = convs.find((x) => x.subject === 'Pricing for Nordlys');
  check(convs.length === 2 && pricing?.count === 3 && pricing.unread && pricing.files && pricing.crm[0]?.name === 'Ana Silva' && pricing.crm[0].type === 'lead', 'the Inbox as conversations, with Ana tagged as a lead', JSON.stringify(pricing));
  outcome = await link.ask('mail', 'read', { mailbox: 'mbox-test', folder: 'INBOX', uid: 7, markRead: true });
  let email = outcome?.answer?.email;
  check(email?.subject === 'Pricing for Nordlys' && /the prices/.test(email.document) && !/<script/i.test(email.document) && !/tracker\.example/.test(email.document) && email.remotePictures && !email.picturesShown, 'an email: cleaned, no scripts, its web pictures held back', (email?.document ?? '').slice(-300));
  check(link.mail.flags.some((f) => f.uids.includes(7) && f.add?.includes('\\Seen')), 'opened on the phone, it’s marked read');
  check(email?.conversation?.length === 2 && email.files[0]?.name === 'prices.csv' && email.crm[0]?.id === 'lead-phone-ld-1' && email.reply.to[0]?.address === 'ana@example.com' && email.reply.subject === 'Re: Pricing for Nordlys', 'with the rest of its conversation, its files, Ana in the CRM, and who a reply goes to', JSON.stringify({ c: email?.conversation?.length, r: email?.reply }));
  outcome = await link.ask('mail', 'read', { mailbox: 'mbox-test', folder: 'INBOX', uid: 7, pictures: true });
  check(/tracker\.example/.test(outcome?.answer?.email?.document ?? ''), 'Show pictures brings them');
  outcome = await link.ask('mail', 'file', { mailbox: 'mbox-test', folder: 'INBOX', uid: 7, file: 0 });
  check(Buffer.from(outcome?.answer?.file?.data ?? '', 'base64').toString() === CSV && outcome.answer.file.name === 'prices.csv', 'an email’s file comes to the phone to open');
  outcome = await link.ask('mail', 'suggest', { query: 'ana' });
  check(outcome?.answer?.people?.some((p) => p.address === 'ana@example.com' && p.from === 'crm'), 'writing suggests people from the CRM', JSON.stringify(outcome?.answer));

  const reply = { opId: 'sd-1', mailbox: 'mbox-test', to: ['Ana Silva <ana@example.com>'], subject: 'Re: Pricing for Nordlys', body: 'Thanks Ana, Basic works for us.', replyTo: { folder: 'INBOX', uid: 7 }, files: [{ name: 'order.txt', type: 'text/plain', data: Buffer.from('1 x Basic').toString('base64') }] };
  outcome = await link.ask('mail', 'send', reply);
  const again = await link.ask('mail', 'send', reply);
  const sent = link.mail.sent[0]?.mail;
  check(outcome?.answer?.sent && again?.answer?.again && link.mail.sent.length === 1, 'an email from the phone goes once, sent twice', JSON.stringify(outcome));
  check(sent?.to?.[0]?.address === 'ana@example.com' && sent.inReplyTo === '<m7@example.com>' && /Thanks Ana/.test(sent.html) && /Sam<br>LiferOS/.test(sent.html) && /wrote:/.test(sent.html) && sent.files?.[0]?.name === 'order.txt' && link.mail.sent[0].sentFolder === 'Sent', 'a reply as Mail writes it: in the conversation, signed, quoting the email, with its file, kept in Sent', JSON.stringify(sent).slice(0, 400));
  check(outcome?.answer?.logged === 0, 'a mailbox that keeps its emails out of the CRM keeps the reply out too');
  outcome = await link.ask('mail', 'send', { opId: 'sd-3', mailbox: 'mbox-test', to: ['Ana Silva <ana@example.com>'], subject: 'Demo in November', body: 'Shall we say the 12th?', fromRecord: 'lead-phone-ld-1' });
  check(outcome?.answer?.logged === 1 && link.mail.sent[1]?.mail?.subject === 'Demo in November', 'an email written from Ana’s record goes out', JSON.stringify(outcome));
  outcome = await link.ask('crm', 'record', { id: 'lead-phone-ld-1' });
  check(outcome?.answer?.record?.timeline?.some((e) => e.kind === 'email' && e.direction === 'out' && e.subject === 'Demo in November' && /^Sam/.test(e.who)), '…and goes on her CRM timeline, sent by the person', JSON.stringify(outcome?.answer?.record?.timeline?.slice(0, 2)));
  outcome = await link.ask('mail', 'send', { opId: 'sd-2', mailbox: 'mbox-test', to: ['not-an-address'], subject: 'Hi', body: 'Hello' });
  check(outcome?.ok === false && /aren’t email addresses/.test(outcome.error), 'a wrong address is said in words', outcome?.error);
  outcome = await link.ask('mail', 'move', { mailbox: 'mbox-test', folder: 'INBOX', uids: [7, 6, 5], to: 'archive' });
  check(outcome?.answer?.moved === 3 && link.mail.moves[0]?.to === 'Archive' && link.mail.moves[0].uids.length === 3, 'a conversation archived from the phone', JSON.stringify(link.mail.moves[0]));
  outcome = await link.ask('mail', 'move', { mailbox: 'mbox-test', folder: 'INBOX', uids: [3], to: 'trash' });
  check(link.mail.moves[1]?.to === 'Trash', 'and one deleted, to the Trash');
  outcome = await link.ask('mail', 'flags', { mailbox: 'mbox-test', folder: 'INBOX', uids: [7], starred: true });
  check(link.mail.flags.some((f) => f.add?.includes('\\Flagged')), 'starred');
  outcome = await link.ask('mail', 'home', {}, { temple: true, workspace: true, crm: true, mail: false, chat: true, notifications: true });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose Mail is turned off is refused by the window too');

  // ---- Notifications and an agent's requests on the phone ----
  // An agent asks twice to email Ana (as a connection that asks first does): the window tells the phone at once.
  const asks = await page.evaluate(async (me) => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/crm/store.ts')) ?? '/src/lib/crm/store.ts';
    const m = await import(url);
    const ana = m.crmState().records.find((r) => r.id === 'lead-phone-ld-1');
    const agent = { name: 'Mail assistant', via: 'The Business' };
    const request = (subject, text) => m.requestApproval(me, ana, agent, { connectionId: 'con-test', action: 'send_email', to: 'Ana Silva <ana@example.com>', address: 'ana@example.com', channel: 'email', subject, text }).id;
    return [request('Your demo', 'Hi Ana, shall we book the demo?'), request('Second try', 'Never mind.')];
  }, ME);
  await sleep(1200);
  const pushed = link.asked.filter((a) => a.action === 'companion-notify').flatMap((a) => a.body?.notes ?? []);
  check(pushed.some((n) => n.kind === 'approval' && n.id === asks[0] && n.yes === 'Send it' && n.no === 'Don’t send' && /Mail assistant wants to send an email to Ana Silva/.test(n.title) && /Your demo/.test(n.text)), 'an agent’s request goes to the phone at once, with Send it and Don’t send', JSON.stringify(pushed).slice(0, 400));
  outcome = await link.ask('notifications', 'list');
  const waiting = outcome?.answer?.items?.filter((i) => i.approval?.state === 'waiting') ?? [];
  check(outcome?.answer?.waiting === 2 && waiting.length === 2 && waiting[0].approval.to === 'To Ana Silva <ana@example.com>' && waiting[0].who === 'Mail assistant' && waiting[0].icon === 'agent' && waiting[0].opens?.id === 'lead-phone-ld-1', 'the phone lists both requests, with what they’d send', JSON.stringify(waiting[0]).slice(0, 300));
  outcome = await link.ask('today', 'summary');
  check(outcome?.answer?.notices?.waiting === 2 && outcome.answer.notices.unread >= 2, 'Today carries the bell’s count', JSON.stringify(outcome?.answer?.notices));

  const sentBefore = link.mail.sent.length;
  outcome = await link.ask('notifications', 'approve', { id: asks[0] });
  const again2 = await link.ask('notifications', 'approve', { id: asks[0] });
  check(outcome?.answer?.item?.approval?.state === 'sent' && outcome.answer.item.approval.outcome === 'Sent.' && again2?.answer?.item?.approval?.state === 'sent' && link.mail.sent.length === sentBefore + 1 && link.mail.sent[sentBefore]?.mail?.subject === 'Your demo', 'Send it from the phone sends it once, said twice', JSON.stringify({ o: outcome?.answer?.item?.approval, n: link.mail.sent.length - sentBefore }));
  outcome = await link.ask('notifications', 'decline', { id: asks[1] });
  check(outcome?.answer?.item?.approval?.state === 'declined' && outcome.answer.item.approval.outcome === 'You said not to send it.' && link.mail.sent.length === sentBefore + 1, 'Don’t send from the phone sends nothing', JSON.stringify(outcome?.answer?.item?.approval));
  await sleep(1200);
  const gone = link.asked.filter((a) => a.action === 'companion-notify').flatMap((a) => a.body?.notes ?? []).filter((n) => n.kind === 'approval-done');
  check(gone.some((n) => n.id === asks[0]) && gone.some((n) => n.id === asks[1]), 'answered, the phone is told so its notifications go', JSON.stringify(gone));
  outcome = await link.ask('notifications', 'read', { ids: [asks[0]] });
  const one = outcome?.answer?.items?.find((i) => i.id === asks[0]);
  check(one?.read === true, 'one read from the phone', JSON.stringify(one).slice(0, 120));
  outcome = await link.ask('notifications', 'read');
  check(outcome?.answer?.unread === 0, 'all read from the phone');
  outcome = await link.ask('notifications', 'list', {}, { temple: true, workspace: true, crm: true, mail: true, chat: true, notifications: false });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose notifications are turned off is refused');
  check(errors.length === 0, 'the CRM and Mail: no errors in the page', errors.slice(0, 3).join(' | '));
  await context.close();
}

// ---- Chat on the phone ----
{
  const link = standIn(TAILSCALE_ON);
  link.business = businessStandIn();
  const ANA_ID = 'e2e-ana';
  // Ana is in this LiferOS too (a second profile on this computer).
  const { page, context, errors } = await open({ theme: 'dark', link, others: [{ id: ANA_ID, name: 'Ana Silva', role: '', title: '', avatar: '🌻', color: 'amber', setUp: true }] });
  await sleep(1500);

  let outcome = await link.ask('chat', 'home');
  const homeAnswer = outcome?.answer;
  check(homeAnswer?.business?.state === 'ready' && homeAnswer.business.agents.length === 1 && homeAnswer.business.agents[0].name === 'Atlas' && homeAnswer.business.agents[0].companyName === 'Acme', 'chat: the agents in The Business (not ones let go)', JSON.stringify(homeAnswer?.business));
  check(homeAnswer?.people?.online === false && /online/.test(homeAnswer.people.note ?? ''), 'chat with people says it needs LiferOS online when it isn’t', homeAnswer?.people?.note);

  outcome = await link.ask('chat', 'agent', { agent: 'ag-1', companyId: 'co-1' });
  check(outcome?.answer?.issueId === 'iss-1' && Array.isArray(outcome.answer.messages) && outcome.answer.answering === false, 'an agent’s chat opens in The Business', JSON.stringify(outcome).slice(0, 200));
  const sendTo = { agent: 'ag-1', companyId: 'co-1', opId: 'm-1', text: 'What’s on for **today**?' };
  await link.ask('chat', 'agent-send', sendTo);
  outcome = await link.ask('chat', 'agent-send', sendTo);
  const posts = link.business.posts;
  check(posts.length === 2 && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(posts[0].clientRequestId) && posts[1].clientRequestId === posts[0].clientRequestId && link.business.comments.length === 1, 'a message sent twice carries one id (a UUID, as The Business requires), so it keeps it once', JSON.stringify(posts.map((p) => p.clientRequestId)));
  check(outcome?.answer?.answering === true && outcome.answer.messages.at(-1)?.mine && outcome.answer.messages.at(-1).text === 'What’s on for **today**?', 'and the chat shows it, with the agent answering');
  let waiting = await page.evaluate((me) => JSON.parse(localStorage.getItem(`liferos.chat.agents.v1.${me}`) || '{}').chats?.['ag-1'], ME);
  check(waiting?.waiting === true && waiting.issueId === 'iss-1', 'the computer’s chat knows it’s waiting for an answer, as when it’s asked there', JSON.stringify(waiting));

  // The agent answers: the window notices and tells the phone.
  link.business.comments.push({ id: 'c-a', body: 'Three meetings and the **launch review**.', authorType: 'agent', authorAgentId: 'ag-1', createdAt: new Date(Date.now() + 1000).toISOString() });
  link.business.answering = false;
  let told = null;
  for (let waited = 0; waited < 30_000 && !told; waited += 500) {
    await sleep(500);
    told = link.asked.find((a) => a.action === 'companion-notify')?.body?.notes?.[0] ?? null;
  }
  check(told?.key === 'agent:ag-1' && told.kind === 'agent' && told.title === 'Atlas' && /launch review/.test(told.text), 'the window tells the phone when the agent answers', JSON.stringify(told));
  outcome = await link.ask('chat', 'home');
  check(outcome?.answer?.business?.agents?.[0]?.unread === true, 'and the answer counts as new until it’s read');
  outcome = await link.ask('chat', 'agent', { agent: 'ag-1', companyId: 'co-1' });
  check(outcome?.answer?.messages?.at(-1)?.text === 'Three meetings and the **launch review**.' && !outcome.answer.messages.at(-1).mine, 'the answer reads on the phone');
  outcome = await link.ask('chat', 'home');
  check(outcome?.answer?.business?.agents?.[0]?.unread === false, 'read on the phone, it’s read on the computer too');

  // The computer's chat panel, left open on Atlas in another window, reads the next answer by itself.
  const panel = await context.newPage();
  await panel.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  const panelReads = () =>
    panel.evaluate(async (me) => {
      const { updateAgentChatsSeen } = await import('/src/lib/chat/agents.ts');
      updateAgentChatsSeen(me, (s) => ({ chats: { ...s.chats, 'ag-1': { ...s.chats['ag-1'], waiting: false, seenAt: new Date(Date.now() + 5000).toISOString() } } }));
    }, ME);
  const answers = async (opId, words) => {
    await link.ask('chat', 'agent-send', { agent: 'ag-1', companyId: 'co-1', opId, text: `Question ${opId}` });
    link.asked.length = 0;
    link.business.comments.push({ id: `c-${opId}`, body: words, authorType: 'agent', authorAgentId: 'ag-1', createdAt: new Date(Date.now() + 2000).toISOString() });
    link.business.answering = false;
  };
  const toldAfter = async (ms) => {
    for (let waited = 0; waited < ms; waited += 300) {
      await sleep(300);
      const n = link.asked.find((a) => a.action === 'companion-notify')?.body?.notes?.[0];
      if (n) return n;
    }
    return null;
  };
  // Nobody's at the computer: the phone hears it anyway.
  await page.evaluate(() => localStorage.setItem('liferos.activeAt', '0'));
  await answers('m-2', 'The review is on Thursday now.');
  await panelReads();
  told = await toldAfter(8000);
  check(told?.key === 'agent:ag-1' && /Thursday/.test(told.text), 'an answer a panel left open read while nobody was at the computer still reaches the phone', JSON.stringify(told));
  // Someone is at the computer, reading it there: the phone isn't bothered.
  await page.evaluate(() => localStorage.setItem('liferos.activeAt', String(Date.now())));
  await answers('m-3', 'Done.');
  await panelReads();
  told = await toldAfter(5000);
  check(told === null, 'one read on the computer by someone there isn’t sent to the phone', JSON.stringify(told));
  await panel.close();

  // People: LiferOS online, with the chat's tables stood in for.
  await page.evaluate(PEOPLE_CHAT);
  await page.evaluate(async (me) => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/chat/people.ts')) ?? '/src/lib/chat/people.ts';
    (await import(url)).connectPeopleChat(window.__fakeChatClient, me);
  }, ME);
  await sleep(800);
  outcome = await link.ask('chat', 'home');
  const ana = outcome?.answer?.people?.list?.find((p) => p.id === ANA_ID);
  check(outcome?.answer?.people?.online && ana?.name === 'Ana Silva' && ana.avatar === '🌻' && /^#/.test(ana.color), 'online: the people in this LiferOS, in their own colours', JSON.stringify(ana));
  const toAna = { person: ANA_ID, opId: 'p-1', text: 'Dinner at 8?' };
  await link.ask('chat', 'person-send', toAna);
  outcome = await link.ask('chat', 'person-send', toAna);
  const kept = await page.evaluate(() => window.__chatDb.messages);
  check(kept.length === 1 && kept[0].id === 'phone-p-1' && kept[0].body === 'Dinner at 8?' && outcome?.answer?.messages?.at(-1)?.mine, 'a message to a person, sent twice, is one message', JSON.stringify(kept));
  const threadId = outcome?.answer?.threadId;
  check(threadId === [ME, ANA_ID].sort().join('-').replace(/^/, 'dm-'), 'in the chat between the two of them, as the computer makes it', threadId);

  // Ana writes back with a GIF: the window tells the phone.
  link.asked.length = 0;
  await page.evaluate(({ threadId, ana }) => {
    const db = window.__chatDb;
    const row = { id: 'ana-1', thread_id: threadId, author_id: ana, body: 'Yes! https://i.giphy.com/3o7TKSjRrfIPjeiVyM.gif', created_at: new Date(Date.now() + 2000).toISOString() };
    db.messages.push(row);
    const t = db.threads.find((x) => x.id === threadId);
    Object.assign(t, { last_message_at: row.created_at, last_author_id: ana, last_preview: row.body });
    for (const h of db.handlers.filter((h) => h.table === 'chat_messages' && h.event === 'INSERT')) h.fn({ new: row });
  }, { threadId, ana: ANA_ID });
  told = null;
  for (let waited = 0; waited < 10_000 && !told; waited += 300) {
    await sleep(300);
    told = link.asked.find((a) => a.action === 'companion-notify')?.body?.notes?.[0] ?? null;
  }
  check(told?.key === `person:${threadId}` && told.title === 'Ana Silva' && told.text === 'Yes!', 'a message from someone tells the phone, once its sender is named', JSON.stringify(told));
  outcome = await link.ask('chat', 'person', { person: ANA_ID });
  const gifMessage = outcome?.answer?.messages?.find((m) => m.id === 'ana-1');
  check(gifMessage?.text === 'Yes!' && gifMessage.gif === 'https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.webp' && !gifMessage.mine, 'a GIF in a message comes as the GIF to draw', JSON.stringify(gifMessage));
  const read = await page.evaluate((me) => window.__chatDb.reads.find((r) => r.person_id === me), ME);
  check(Boolean(read?.read_at), 'opened on the phone, it’s read (as the computer counts it)');
  outcome = await link.ask('chat', 'gifs', {});
  check(outcome?.ok && outcome.answer.noKey === true && Array.isArray(outcome.answer.items), 'GIFs without a GIPHY key: the person’s own library, and why searching needs a key', JSON.stringify(outcome).slice(0, 200));
  outcome = await link.ask('chat', 'home', {}, { temple: true, workspace: true, crm: true, mail: true, chat: false });
  check(outcome?.ok === false && outcome.code === 'off', 'a phone whose chat is turned off is refused by the window too');
  check(errors.length === 0, 'chat: no errors in the page', errors.slice(0, 3).join(' | '));
  await context.close();
}

// ---- Settings → Phone ----
for (const theme of ['dark', 'light']) {
  const link = standIn(theme === 'dark' ? TAILSCALE_ON : TAILSCALE_MISSING);
  const { page, context, errors } = await open({ theme, link, height: 2000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-settings', { detail: 'phone' })));
  await page.waitForSelector('section[aria-label="LiferCompanion"] .phone-device', { timeout: 15_000 });
  await sleep(1200);
  const card = await page.$eval('section[aria-label="LiferCompanion"]', (el) => el.textContent);
  check(/Pixel 9/.test(card) && /LiferCompanion 1\.0\.411600, the newest/.test(card) && /through Tailscale/.test(card), `(${theme}) Settings calls it LiferCompanion, with the phone, its version and the way it came in`, card.slice(0, 240));
  check(!/Relay/.test(card), `(${theme}) nothing there says Relay`);
  const away = await page.$eval('section[aria-label="Away from home"]', (el) => el.textContent);
  if (theme === 'dark') check(/desk<\/strong> on your tailnet|desk on your tailnet/.test(away) && /100\.101\.102\.103/.test(away) && /pixel-9/.test(away), 'Tailscale on: this computer’s name and address, and the phone on the tailnet', away.slice(0, 300));
  else check(/tailscale\.com\/download/.test(away) && /Google Play/.test(away) && /same account/.test(away), 'Tailscale missing: how to set it up, step by step', away.slice(0, 300));
  await (await page.$('section[aria-label="LiferCompanion"]')).screenshot({ path: path.join(outDir, `settings-companion-${theme}.png`) });
  await (await page.$('section[aria-label="Away from home"]')).screenshot({ path: path.join(outDir, `settings-away-${theme}.png`) });
  if (theme === 'dark') {
    await page.click('section[aria-label="LiferCompanion"] .phone-access__row input');
    await sleep(600);
    const sent = link.asked.find((a) => a.action === 'access');
    check(sent?.body.device === 'dev-test' && sent.body.access.temple === false, 'turning the Temple off for the phone tells the connection', JSON.stringify(sent?.body));
    check(!(await page.$eval('section[aria-label="LiferCompanion"] .phone-access__row input', (el) => el.checked)), '…and the box shows it');
  } else {
    link.tailscale = TAILSCALE_ON;
    for (const b of await page.$$('section[aria-label="Away from home"] button')) if ((await b.evaluate((el) => el.textContent)).includes('Check again')) await b.click();
    await sleep(1200);
    const again = await page.$eval('section[aria-label="Away from home"]', (el) => el.textContent);
    check(/100\.101\.102\.103/.test(again), 'Check again shows Tailscale once it’s on', again.slice(0, 200));
  }
  check(errors.length === 0, `(${theme}) Settings: no errors`, errors.slice(0, 3).join(' | '));
  await context.close();
}

await browser.close();
finish();
