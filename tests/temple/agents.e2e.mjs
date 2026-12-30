// The Temple for AI apps, end to end: a connection for the test person (never a real profile) with the Temple at
// Change and the journal ticked, real MCP calls to LiferOS's connector, and a real Chrome window (a throwaway
// context) that runs them with the Temple's own steps. Checks: the tools offered (no body without its tick), reading
// the Temple and the journal, a suggestion shown with Accept / Not now and counting nothing until accepted, claims
// only with what the person said and marked as the agent's, habits marked the same way, and quick settings never
// giving the private parts. No AI runs. Needs LiferOS's dev server. Run: npm run test:temple:agents
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, TEST_PERSON as ME, check, finish, needs, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

await needs({ liferos: true });
const puppeteer = loadPuppeteer();
const out = outDir('temple-agents');

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = key(now);
const daysAgo = (n) => key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
const iso = (day, hour = 10) => `${day}T${pad(hour)}:00:00`;

/** LiferOS's own page asking about connections. */
async function page(action, body) {
  const response = await fetch(`${ORIGIN}/api/liferos/connector/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ person: ME, ...body }) });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${action} → ${response.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}

/** An AI app calling LiferOS's MCP door with its key. */
let rpcId = 0;
async function mcp(token, method, params = {}) {
  const response = await fetch(`${ORIGIN}/api/liferos/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  return response.json();
}
const tool = async (token, name, args = {}) => {
  const answer = (await mcp(token, 'tools/call', { name, arguments: args })).result;
  return { error: answer?.isError ? answer.content?.[0]?.text : null, data: answer?.structuredContent ?? null, text: answer?.content?.[0]?.text ?? '' };
};

// Connections the test person kept from a run that stopped half-way go first.
for (const c of (await page('list', {})).connections) await page('revoke', { id: c.id }).catch(() => undefined);

const created = await page('create', { name: 'Temple test app', app: 'other', actsFor: 'Sam', access: { temple: { level: 'change', rights: { journal: { read: true } } } } });
const token = created.token;
const conn = created.connection;
check(conn.access.temple.level === 'change' && conn.access.temple.rights.journal.read && !conn.access.temple.rights.body.read, 'a connection with the Temple at Change and only the journal ticked', JSON.stringify(conn.access.temple.rights));

const listed = (await mcp(token, 'tools/list')).result?.tools?.map((t) => t.name) ?? [];
const temple = listed.filter((n) => n.startsWith('temple_'));
check(temple.includes('temple_suggest_quest') && temple.includes('temple_read_journal'), 'it’s offered the Temple’s tools and the journal', temple.join(', '));
check(!temple.includes('temple_body'), 'but not the body, which wasn’t ticked');
check(!listed.some((n) => n.startsWith('crm_')), 'and nothing of other areas');
const initialized = (await mcp(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result;
check(/The Temple/.test(initialized?.instructions ?? '') && /suggestions they accept/.test(initialized.instructions), 'its instructions say how the Temple works');

// A quick setting keeps the journal ticked; switching the area off takes it away.
const full = await page('update', { id: conn.id, patch: { access: { temple: { level: 'full' } } } });
check(full.connection.access.temple.rights.journal.read && !full.connection.access.temple.rights.body.read, 'Full keeps the journal as ticked and never gives the body');
await page('update', { id: conn.id, patch: { access: { temple: { level: 'change' } } } });

// ---- A window running the calls, as the test person, with a small Temple ----
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('temple-agents'), { recursive: true, force: true }), profileDir('temple-agents')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const context = await browser.createBrowserContext();
const tab = await context.newPage();
await tab.setViewport({ width: 1440, height: 2200, deviceScaleFactor: 1 });
const errors = [];
tab.on('pageerror', (e) => errors.push(String(e)));

const person = { id: ME, name: 'Sam Carter', role: 'Founder', title: 'Builder', avatar: '🦊', color: 'violet', setUp: true, region: { country: 'MT', timeZone: '', currency: 'EUR', weekStart: 'monday', dateOrder: 'dmy' }, level: 1, currentXp: 0, nextLevelXp: 500 };
const items = [
  { kind: 'quest', id: 'q-gym', title: 'Work out three times this week', sub: 'vitality.conditioning', xp: 50, target: 3, repeat: 'week', track: 'claim', createdAt: iso(daysAgo(20)) },
  { kind: 'habit', id: 'h-water', title: 'Drink 2 litres of water', sub: 'vitality.fuel', xp: 10, days: [0, 1, 2, 3, 4, 5, 6], createdAt: iso(daysAgo(20)), log: { from: '', days: '' }, best: 0 },
];
const journal = [{ key: `${ME}|${daysAgo(1)}`, personId: ME, day: daysAgo(1), journal: { day: daysAgo(1), text: 'Long day. A walk at lunch cleared my head.', evening: { done: [], wins: 'Shipped the import', misses: 'No gym', grateful: 'Sun', mood: 4, at: iso(daysAgo(1), 21) }, updatedAt: iso(daysAgo(1), 21) } }];
await tab.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
await tab.evaluate(
  async ({ person, items, journal, ME }) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ activeId: ME, people: [person] }));
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('liferos-temple', 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('days', { keyPath: 'key' }).createIndex('personId', 'personId');
        d.createObjectStore('items', { keyPath: 'key' }).createIndex('personId', 'personId');
        d.createObjectStore('totals', { keyPath: 'personId' });
        d.createObjectStore('journal', { keyPath: 'key' }).createIndex('personId', 'personId');
        d.createObjectStore('cards', { keyPath: 'key' }).createIndex('personId', 'personId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['items', 'totals', 'journal'], 'readwrite');
    for (const item of items) tx.objectStore('items').put({ key: `${ME}|${item.id}`, personId: ME, item });
    for (const j of journal) tx.objectStore('journal').put(j);
    tx.objectStore('totals').put({ personId: ME, totals: { closedThrough: '', closed: { 'vitality.conditioning': 400 }, months: {}, carried: true, once: [], version: 1 } });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  },
  { person, items, journal, ME },
);
await tab.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
await tab.waitForSelector('.app-toolbar', { timeout: 90_000 });
await tab.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'temple' })));
await tab.waitForSelector('.temple-status, .temple-bar', { timeout: 20_000 });

// The window takes calls once it's asking for work.
let overview = { error: 'not yet' };
for (let i = 0; i < 30 && overview.error; i++) {
  overview = await tool(token, 'temple_overview');
  if (overview.error) await sleep(1000);
}
check(!overview.error && overview.data?.attributes?.length === 5, 'temple_overview reads the Temple in the window', overview.error ?? '');
check(overview.data?.attributes?.find((a) => a.key === 'vitality')?.parts?.some((p) => p.part === 'vitality.conditioning'), 'with each part’s key for quests');

const read = await tool(token, 'temple_read_journal', { days: 3 });
check(read.data?.days?.find((d) => d.day === daysAgo(1))?.eveningReview?.wins === 'Shipped the import', 'the journal is read, with its evening review', read.error ?? '');

// ---- Suggestions ----
const bad = await tool(token, 'temple_suggest_quest', { title: 'Win big', part: 'vitality.conditioning', track: 'claim', target: 1, repeat: 'week', reward: 500, why: 'x' });
check(Boolean(bad.error) && /10, 25, 50, 100/.test(bad.error), 'a reward outside the fixed sizes is refused', bad.error ?? '');
const suggested = await tool(token, 'temple_suggest_quest', { title: 'Walk at lunch three days', part: 'vitality.conditioning', track: 'workouts', target: 3, repeat: 'week', reward: 25, why: 'You wrote that a walk at lunch cleared your head.' });
check(!suggested.error && suggested.data?.quest?.suggestedBy === 'Temple test app', 'a quest is suggested, by the app', suggested.error ?? JSON.stringify(suggested.data).slice(0, 200));
const suggestedId = suggested.data?.quest?.id;
const again = await tool(token, 'temple_suggest_quest', { title: 'walk at lunch three days', part: 'vitality.conditioning', track: 'workouts', target: 3, repeat: 'week', reward: 25, why: 'again' });
check(Boolean(again.error), 'the same quest isn’t suggested twice', again.error ?? '');
const claimSuggested = await tool(token, 'temple_claim_quest', { id: suggestedId, said: 'I did it' });
check(Boolean(claimSuggested.error) && /suggestion/.test(claimSuggested.error), 'a suggestion can’t be claimed', claimSuggested.error ?? '');

await tab.waitForSelector('.temple-quest[data-suggested]', { timeout: 10_000 }).catch(() => null);
const card = await tab.evaluate(() => {
  const el = document.querySelector('.temple-quest[data-suggested]');
  return el ? { text: el.textContent ?? '', buttons: [...el.querySelectorAll('button')].map((b) => b.textContent?.trim()) } : null;
});
check(Boolean(card) && /Suggested by Temple test app/.test(card.text) && /cleared your head/.test(card.text), 'the Temple shows it as suggested, with why', card?.text?.slice(0, 200) ?? 'no card');
check(Boolean(card?.buttons?.includes('Accept') && card.buttons.includes('Not now')), 'with Accept and Not now');
await tab.screenshot({ path: path.join(out, 'suggested.png') });

// Accept: the quest is the person's now and starts counting.
await tab.evaluate(() => [...document.querySelectorAll('.temple-quest[data-suggested] button')].find((b) => b.textContent?.trim() === 'Accept')?.click());
await sleep(800);
const afterAccept = await tool(token, 'temple_list_quests');
const accepted = afterAccept.data?.quests?.find((q) => q.id === suggestedId);
check(accepted && !accepted.suggestedBy && /open/.test(accepted.state), 'accepted in the Temple, it’s an open quest', JSON.stringify(accepted ?? {}));
const change = await tool(token, 'temple_update_quest', { id: suggestedId, reward: 100 });
check(Boolean(change.error), 'its reward is the person’s once accepted', change.error ?? '');

// A second suggestion passed on with Not now.
const second = await tool(token, 'temple_suggest_quest', { title: 'Ten minutes of stillness twice', part: 'spirit.stillness', track: 'ritual', target: 20, repeat: 'week', reward: 10, why: 'A calm start.' });
await sleep(800);
await tab.evaluate(() => [...document.querySelectorAll('.temple-quest[data-suggested] button')].find((b) => b.textContent?.trim() === 'Not now')?.click());
await sleep(800);
check(!(await tool(token, 'temple_list_quests')).data?.quests?.some((q) => q.id === second.data?.quest?.id), 'Not now takes it away');

// ---- Claims and habits, only with what the person said ----
const noWords = await tool(token, 'temple_claim_quest', { id: 'q-gym', said: '' });
check(Boolean(noWords.error), 'a claim without the person’s words is refused', noWords.error ?? '');
const claimed = await tool(token, 'temple_claim_quest', { id: 'q-gym', said: 'Just got back from the gym' });
check(!claimed.error && claimed.data?.counted && claimed.data.soFar === 1, 'a claim with their words counts one', claimed.error ?? JSON.stringify(claimed.data));
const habit = await tool(token, 'temple_mark_habit', { id: 'h-water', done: true, said: 'Had my two litres today' });
check(!habit.error && habit.data?.kept, 'a habit is ticked for today', habit.error ?? '');
const stored = await tab.evaluate(async () => {
  const db = await new Promise((resolve) => (indexedDB.open('liferos-temple').onsuccess = (e) => resolve(e.target.result)));
  const days = await new Promise((resolve) => (db.transaction('days').objectStore('days').getAll().onsuccess = (e) => resolve(e.target.result)));
  db.close();
  return days.flatMap((d) => Object.entries(d.entries)).filter(([k]) => k.startsWith('quest-step:q-gym') || k === 'habit:h-water').map(([, e]) => e.by);
});
check(stored.length === 2 && stored.every((by) => by === 'Temple test app'), 'both are recorded as the app’s', JSON.stringify(stored));
const undone = await tool(token, 'temple_claim_quest', { id: 'q-gym', said: 'Sorry, that was yesterday’s', undo: true });
check(!undone.error && undone.data?.undone, 'and a claim can be taken back');

// Latest XP says who recorded it.
await tab.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'temple' })));
await sleep(800);
const latest = await tab.evaluate(() => [...document.querySelectorAll('.temple-latest__when')].map((e) => e.textContent ?? ''));
check(latest.some((t) => /recorded by Temple test app/.test(t)), 'Latest XP says the app recorded it', latest.slice(0, 3).join(' | '));
await tab.screenshot({ path: path.join(out, 'after.png') });

// ---- Taking the journal away ----
await page('update', { id: conn.id, patch: { access: { temple: { rights: { journal: { read: false } } } } } });
const closed = await tool(token, 'temple_read_journal', {});
check(Boolean(closed.error) && /may not use/.test(closed.error), 'unticked, the journal is closed at once', closed.error ?? '');

check(errors.length === 0, 'no errors in the page', errors.slice(0, 3).join(' | '));
await page('revoke', { id: conn.id });
await browser.close();
finish();
