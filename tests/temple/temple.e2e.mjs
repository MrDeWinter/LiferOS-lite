// The Temple in a real Chrome, in throwaway browser contexts (never the person's own LiferOS data). Needs LiferOS's dev
// server. Screenshots go to tests/.out/temple. Run: npm run test:temple:browser [-- scenario,…]
import path from 'node:path';
import fs from 'node:fs';
import { ORIGIN, TEST_PERSON as ME, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer } from '../helpers.mjs';

const only = process.argv[2];
const puppeteer = loadPuppeteer();
const outDir = makeOut('temple');
await needs({ liferos: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = key(now);
const daysAgo = (n) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - n);
  return key(d);
};
const iso = (day, hour = 10) => `${day}T${pad(hour)}:00:00`;

const person = (extra = {}) => ({
  id: ME, name: 'Sam Carter', role: 'Founder', title: 'Product builder', avatar: '🦊', color: 'violet', setUp: true,
  region: { country: 'MT', timeZone: '', currency: 'EUR', weekStart: 'monday', dateOrder: 'dmy' },
  level: 1, currentXp: 0, nextLevelXp: 500, ...extra,
});

// ---- A filled Temple: 12 weeks of work, habits, a thing to avoid, quests ----
function filledTemple() {
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days = [];
  for (let n = 83; n >= 0; n--) {
    const day = daysAgo(n);
    const entries = {};
    if (rand() < 0.3 && n > 0) continue;
    const cards = Math.floor(rand() * 4);
    for (let c = 0; c < cards; c++) entries[`board:b1:c${n}-${c}`] = { kind: 'card-done', label: `Finished “Task ${n}-${c}”`, at: iso(day, 9 + c), xp: { 'dexterity.milestones': [10, 25, 40][c % 3] } };
    if (rand() < 0.35) entries[`crm:stage:r${n}:proposal`] = { kind: 'crm-stage', label: `Moved Nordlys ${n} to Proposal`, at: iso(day, 11), xp: { 'dexterity.milestones': 10 } };
    if (rand() < 0.08) entries[`crm:won:r${n}`] = { kind: 'crm-won', label: `Won Nordlys ${n}`, at: iso(day, 15), xp: { 'dexterity.output': 50 } };
    if (rand() < 0.25) entries[`academy:p${n}`] = { kind: 'puzzle-solved', label: `Solved “Puzzle ${n}”`, at: iso(day, 19), xp: { 'knowledge.academy': 25 } };
    if (rand() < 0.4) entries[`pages:d1:dev`] = { kind: 'words', label: `Wrote ${200 + n * 3} words in “Launch plan”`, at: iso(day, 16), xp: { 'dexterity.output': Math.floor((200 + n * 3) / 10) }, amount: 200 + n * 3, ref: 'd1' };
    if (rand() < 0.7) entries['habit:h-water'] = { kind: 'habit-done', label: 'Drink 2 litres of water', at: iso(day, 20), xp: { 'vitality.fuel': 12, 'endurance.streaks': 8 }, amount: 4, ref: 'h-water' };
    if (rand() < 0.5) entries['habit:h-gym'] = { kind: 'habit-done', label: 'Gym session', at: iso(day, 7), xp: { 'vitality.conditioning': 20, 'endurance.streaks': 6 }, amount: 3, ref: 'h-gym' };
    if (rand() < 0.3) entries['habit:h-plan'] = { kind: 'habit-done', label: 'Plan tomorrow', at: iso(day, 21), xp: { 'spirit.planning': 10, 'endurance.streaks': 4 }, amount: 2, ref: 'h-plan' };
    if (rand() < 0.6) entries['vice:v-scroll'] = { kind: 'clean-day', label: 'Clear of late-night scrolling', at: iso(day, 22), xp: { 'endurance.resistance': 12 }, amount: 7, ref: 'v-scroll' };
    days.push({ key: `${ME}|${day}`, personId: ME, day, entries });
  }
  const log = (len, ch, f) => ({ from: daysAgo(len - 1), days: Array.from({ length: len }, (_, i) => (f(i) ? ch : ch === '1' ? '0' : '.')).join('') });
  const items = [
    { kind: 'habit', id: 'h-water', title: 'Drink 2 litres of water', sub: 'vitality.fuel', xp: 10, days: [0, 1, 2, 3, 4, 5, 6], createdAt: iso(daysAgo(40)), log: log(10, '1', (i) => i !== 3 && i < 9), best: 11 },
    { kind: 'habit', id: 'h-gym', title: 'Gym session', sub: 'vitality.conditioning', xp: 20, days: [1, 3, 5], createdAt: iso(daysAgo(40)), log: log(10, '1', (i) => i % 2 === 0), best: 6 },
    { kind: 'habit', id: 'h-plan', title: 'Plan tomorrow', sub: 'spirit.planning', xp: 10, days: [0, 1, 2, 3, 4], createdAt: iso(daysAgo(20)), log: log(5, '1', (i) => i > 1), best: 3 },
    { kind: 'vice', id: 'v-scroll', title: 'late-night scrolling', createdAt: iso(daysAgo(30)), log: log(8, 'c', (i) => i !== 1 && i < 7), best: 9 },
    { kind: 'quest', id: 'q-gym', title: 'Work out three times this week', sub: 'vitality.conditioning', xp: 50, target: 3, repeat: 'week', track: 'claim', createdAt: iso(daysAgo(20)) },
    { kind: 'quest', id: 'q-cards', title: 'Finish five board cards this week', sub: 'dexterity.milestones', xp: 50, target: 5, repeat: 'week', track: 'card-done', createdAt: iso(daysAgo(20)) },
    { kind: 'quest', id: 'q-words', title: 'Write 2,000 words this week', sub: 'dexterity.output', xp: 50, target: 2000, repeat: 'week', track: 'words', createdAt: iso(daysAgo(20)) },
    { kind: 'quest', id: 'q-read', title: 'Read a chapter of a book', sub: 'knowledge.reading', xp: 10, target: 1, repeat: 'none', track: 'claim', createdAt: iso(daysAgo(2)) },
  ].map((item) => ({ key: `${ME}|${item.id}`, personId: ME, item }));
  const totals = { personId: ME, totals: { closedThrough: '', closed: { 'dexterity.milestones': 2400, 'knowledge.academy': 600, 'vitality.conditioning': 900, 'spirit.planning': 300 }, months: {}, carried: true, once: [], version: 3 } };
  return { days, items, totals };
}

const board = (cards) => ({
  id: 'b-test', title: 'Launch', subtitle: '', ownerId: ME, isShared: false, collaborators: [{ id: ME, name: 'Sam', role: 'admin' }],
  cards, createdAt: iso(daysAgo(30)), updatedAt: iso(today),
});
const card = (id, title, column, moved, extra = {}) => ({
  id, title, columnId: column, order: 0, energy: 'high-voltage', categoryTags: [], subtasks: [], definitionOfReady: [], referenceLinks: [], notes: '',
  createdAt: iso(daysAgo(10)), movedToColumnAt: moved, priorityLabel: 'medium', assigneeIds: [ME], ...extra,
});

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('temple'), { recursive: true, force: true }), profileDir('temple')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

/** A fresh, isolated browser context seeded before LiferOS loads. */
async function open({ theme = 'dark', people, local = {}, temple = null, health = null, picture = false, width = 1440, height = 2300, intercept = null }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  // Stand-ins for the desktop suite's answers (the watch of time on this computer, say).
  if (intercept) {
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const answer = intercept(request);
      if (answer) void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
      else void request.continue();
    });
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  // Seed on a plain file of the same origin (LiferOS isn't running there), then open LiferOS.
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    async ({ people, local, theme, temple, health, picture }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      // A photo as Settings makes one: a small square WebP (here a drawn one).
      if (picture) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 192;
        const g = canvas.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 192, 192);
        grad.addColorStop(0, '#f97316');
        grad.addColorStop(1, '#7c3aed');
        g.fillStyle = grad;
        g.fillRect(0, 0, 192, 192);
        g.fillStyle = '#fde68a';
        g.beginPath();
        g.arc(96, 80, 38, 0, Math.PI * 2);
        g.fill();
        for (const p of people.people) if (p.id === people.activeId) p.picture = canvas.toDataURL('image/webp', 0.86);
      }
      if (health) {
        const hdb = await new Promise((resolve, reject) => {
          const req = indexedDB.open('liferos-health', 1);
          req.onupgradeneeded = () => {
            req.result.createObjectStore('days', { keyPath: 'key' }).createIndex('personId', 'personId');
            req.result.createObjectStore('phone', { keyPath: 'personId' });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const htx = hdb.transaction(['days', 'phone'], 'readwrite');
        for (const d of health.days) htx.objectStore('days').put(d);
        htx.objectStore('phone').put(health.phone);
        await new Promise((r) => (htx.oncomplete = r));
        hdb.close();
      }
      localStorage.setItem('liferos.people.v1', JSON.stringify(people));
      localStorage.setItem('liferos.theme', theme);
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, JSON.stringify(v));
      if (!temple) return;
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
      const tx = db.transaction(['days', 'items', 'totals'], 'readwrite');
      for (const d of temple.days) tx.objectStore('days').put(d);
      for (const i of temple.items) tx.objectStore('items').put(i);
      tx.objectStore('totals').put(temple.totals);
      await new Promise((r) => (tx.oncomplete = r));
      db.close();
    },
    { people, local, theme, temple, health, picture },
  );
  // Sessions keep stayLocal per tab: carry it into LiferOS's own tab.
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
  return { page, context, errors };
}

async function toTemple(page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'temple' })));
  await page.waitForSelector('.temple-status, .temple-bar', { timeout: 20_000 });
  await sleep(1800);
}

/** What this browser's Temple has for the person. */
const readTemple = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('liferos-temple');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const all = (store) =>
      db.objectStoreNames.contains(store) ? new Promise((resolve) => (db.transaction(store).objectStore(store).getAll().onsuccess = (e) => resolve(e.target.result))) : Promise.resolve([]);
    const out = { days: await all('days'), items: await all('items'), totals: await all('totals'), journal: await all('journal'), cards: await all('cards') };
    db.close();
    return out;
  });
const keysOf = (data) => data.days.flatMap((d) => Object.keys(d.entries));

let failures = 0;
const check = (name, condition, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ---- Focus sessions: the desktop suite's answers, stood in for ----
function focusWatch() {
  const MIN = 60_000;
  const t = (day, h, m = 0) => new Date(`${day}T${pad(h)}:${pad(m)}:00`).getTime();
  const top = [
    { name: 'Visual Studio Code', kind: 'work', type: 'app', key: 'code', guessed: true, ms: 120 * MIN },
    { name: 'LiferOS: CRM', kind: 'work', type: 'site', key: 'liferos: crm', guessed: true, ms: 26 * MIN },
    { name: 'YouTube', kind: 'distraction', type: 'site', key: 'youtube', guessed: true, ms: 25 * MIN },
    { name: 'book.pdf', kind: 'reading', type: 'app', key: 'sumatrapdf', guessed: true, ms: 12 * MIN },
  ];
  const day = (d, extra = {}) => ({ day: d, ms: { work: 0, reading: 0, distraction: 0, other: 0 }, blocks: { work: [], reading: [] }, top: [], steadyMs: 0, first: null, last: null, ...extra });
  const days = {
    [today]: day(today, { ms: { work: 146 * MIN, reading: 12 * MIN, distraction: 25 * MIN, other: 30 * MIN }, blocks: { work: [100 * MIN, 40 * MIN, 6 * MIN], reading: [12 * MIN] }, top, steadyMs: 4 * MIN, first: t(today, 8), last: t(today, 12) }),
  };
  const clearSession = { id: 's-clear', kind: 'deep', startedAt: t(today, 8), endedAt: t(today, 8, 50), minutes: 50, completed: true, activeMs: 50 * MIN, ms: { work: 46 * MIN, reading: 2 * MIN, distraction: 1 * MIN, other: 1 * MIN }, blocks: { work: [46 * MIN], reading: [] }, top: [{ name: 'Visual Studio Code', kind: 'work', ms: 46 * MIN }], steadyMs: 0 };
  const watch = { asked: [], session: null, ended: null, now: { name: 'Visual Studio Code', kind: 'work', title: 'app.ts', present: true, steady: false }, sessions: [clearSession] };
  const status = () => ({
    available: true,
    session: watch.session,
    busy: false,
    ended: watch.ended,
    watching: Boolean(watch.session),
    elsewhere: false,
    now: watch.session ? watch.now : null,
    machine: 'pc-test',
    computer: 'TEST-PC',
    problem: null,
  });
  watch.intercept = (request) => {
    const match = /\/api\/liferos\/activity\/(\w+)/.exec(request.url());
    if (!match) return null;
    const body = JSON.parse(request.postData() || '{}');
    watch.asked.push({ action: match[1], body });
    const action = match[1];
    if (action === 'status') return status();
    if (action === 'begin') {
      watch.session = { id: 's-new', kind: body.kind, startedAt: Date.now(), minutes: body.minutes, paused: false, elapsedMs: 0, remainingMs: body.minutes ? body.minutes * MIN : null, soFar: { work: 3 * MIN, reading: 0, distraction: 0, other: 0 } };
      watch.ended = null;
      return status();
    }
    if (action === 'pause' || action === 'resume') {
      watch.session = { ...watch.session, paused: action === 'pause' };
      return status();
    }
    if (action === 'end') {
      watch.ended = { id: 's-new', kind: watch.session.kind, startedAt: watch.session.startedAt, endedAt: Date.now(), minutes: watch.session.minutes, completed: false, activeMs: 12 * MIN, ms: { work: 10 * MIN, reading: 0, distraction: 2 * MIN, other: 0 }, blocks: { work: [10 * MIN], reading: [] }, top: [{ name: 'Visual Studio Code', kind: 'work', ms: 10 * MIN }], steadyMs: 0 };
      watch.session = null;
      return { ended: watch.ended };
    }
    if (action === 'summary') {
      const list = [];
      for (let d = body.from; d <= body.to; d = (() => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + 1); return key(x); })()) list.push(days[d] ?? day(d));
      return { machine: 'pc-test', days: list };
    }
    if (action === 'sessions') return { machine: 'pc-test', sessions: watch.sessions };
    if (action === 'details')
      return {
        day: body.day,
        rows: [
          { s: t(today, 8), e: t(today, 9, 40), name: 'Visual Studio Code', kind: 'work', type: 'app', key: 'app:code', labelKey: 'code', guessed: true, title: 'computer.ts - LiferOS - Visual Studio Code', presentMs: 100 * MIN, steady: false },
          { s: t(today, 9, 40), e: t(today, 10, 5), name: 'YouTube', kind: 'distraction', type: 'site', key: 'site:youtube', labelKey: 'youtube', guessed: true, title: 'A talk about compilers - YouTube - Google Chrome', presentMs: 25 * MIN, steady: false },
          { s: t(today, 10, 5), e: t(today, 10, 17), name: 'book.pdf', kind: 'reading', type: 'app', key: 'app:sumatrapdf', labelKey: 'sumatrapdf', guessed: true, title: 'book.pdf', presentMs: 12 * MIN, steady: false },
        ],
      };
    if (action === 'seen') return { items: top };
    if (action === 'label') return { labels: {} };
    return {};
  };
  return watch;
}

// ---- A month from the phone (Health Connect through LiferCompanion), as healthStore.ts keeps it ----
function healthMonth() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const at = (day, h, m = 0) => {
    const [y, mo, d] = day.split('-').map(Number);
    return new Date(y, mo - 1, d, h, m).toISOString();
  };
  const days = [];
  for (let n = 30; n >= 0; n--) {
    const day = daysAgo(n);
    const bedH = 22 + Math.floor(rand() * 2);
    const asleep = 380 + Math.floor(rand() * 120);
    const d = {
      day,
      readAt: n === 0 ? new Date().toISOString() : at(day, 22),
      steps: n === 0 ? 7400 : 5000 + Math.floor(rand() * 6000),
      distanceM: 5200,
      floors: 6,
      activeKcal: n === 0 ? 380 : 300 + Math.floor(rand() * 250),
      totalKcal: 2300,
      restingHr: 56 + Math.floor(rand() * 4),
      hrv: 44 + Math.floor(rand() * 10),
      weightKg: Math.round((78.4 - n * 0.03) * 10) / 10,
      waterMl: n === 0 ? 1500 : 1800,
      sleep: { start: at(daysAgo(n + 1), bedH, 20), end: at(day, 6, 50), asleepMin: asleep, inBedMin: asleep + 20, deepMin: 80, lightMin: asleep - 180, remMin: 100, awakeMin: 20 },
    };
    if (n % 2 === 0) d.workouts = [{ id: `run-${n}`, type: 'running', label: 'Run', start: at(day, 18), end: at(day, 18, 35), minutes: 35 }];
    if (n === 0) {
      d.workouts = [{ id: 'gym-today', type: 'strength_training', label: 'Strength training', start: at(day, 7, 30), end: at(day, 8, 15), minutes: 45, manual: true }];
      const steps = new Array(24).fill(0);
      const kcal = new Array(24).fill(0);
      for (let h = 7; h <= Math.min(23, new Date().getHours()); h++) {
        steps[h] = 300 + Math.floor(rand() * 500);
        kcal[h] = h === 7 ? 260 : 20 + Math.floor(rand() * 30);
      }
      d.hourly = { steps, activeKcal: kcal };
    }
    days.push({ key: `${ME}|${day}`, personId: ME, day, data: d });
  }
  return { days, phone: { personId: ME, phone: { device: 'phone-1', name: 'Pixel 9', at: new Date().toISOString(), granted: ['steps', 'distance', 'floors', 'activeKcal', 'totalKcal', 'exercise', 'sleep', 'restingHr', 'heartRate', 'hrv', 'weight', 'water'], background: true } } };
}

/** One of the Temple's tabs, by its words. */
async function clickTab(page, name) {
  for (const b of await page.$$('.temple-tabs .segmented__item')) if ((await b.evaluate((el) => el.textContent.trim())) === name) await b.click();
}

/** The Temple's Body tab. */
async function openBodyTab(page) {
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.temple-tabs button, .temple-tabs [role="radio"]')].find((el) => el.textContent.trim() === 'Body');
    tab?.click();
  });
}

const scenarios = {
  async body() {
    // Nothing from the phone yet: how to connect it.
    {
      const { page, context, errors } = await open({ theme: 'dark', people: { people: [person()], activeId: ME } });
      await toTemple(page);
      await openBodyTab(page);
      await page.waitForSelector('.body-connect', { timeout: 8000 });
      await sleep(500);
      await page.screenshot({ path: path.join(outDir, 'body-connect.png') });
      check('body: before the phone, how to connect it', Boolean(await page.$('.body-connect')));
      check('body (empty): no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
      await context.close();
    }
    for (const theme of ['dark', 'light']) {
      const { page, context, errors } = await open({ theme, people: { people: [person()], activeId: ME }, health: healthMonth(), picture: true });
      await toTemple(page);
      const avatar = await page.$eval('.temple-portrait__avatar', (el) => getComputedStyle(el).backgroundImage);
      check(`body (${theme}): your photo in the Temple's portrait`, avatar.includes('data:image/webp'), avatar.slice(0, 40));
      const toolbar = await page.$eval('.app-toolbar .person-avatar', (el) => getComputedStyle(el).backgroundImage);
      check(`body (${theme}): and in the toolbar`, toolbar.includes('data:image/webp'), toolbar.slice(0, 40));
      const strip = await page.$$eval('.temple-today__title', (els) => els.map((e) => e.textContent));
      check(`body (${theme}): the Today strip has a Body door`, strip.includes('Body'), strip.join());
      await openBodyTab(page);
      await page.waitForSelector('.body-energy', { timeout: 8000 });
      await sleep(1200);
      await page.screenshot({ path: path.join(outDir, `body-${theme}.png`) });
      const ring = await page.$eval('.body-ring__value', (el) => el.textContent);
      check(`body (${theme}): Energy shows`, /^\d+$/.test(ring), ring);
      const reasons = await page.$$eval('.body-reasons li', (els) => els.map((e) => e.textContent));
      check(`body (${theme}): with why`, reasons.length >= 1 && reasons.some((r) => /slept|sleep/i.test(r)), reasons.join(' | '));
      const tiles = await page.$$eval('.body-tile .temple-tile__value', (els) => els.map((e) => e.textContent.trim()));
      check(`body (${theme}): today's steps`, tiles[0] === (7400).toLocaleString(), tiles.join(' | '));
      const overflow = await page.evaluate(() => document.querySelector('.main-viewport-clean').scrollWidth - document.querySelector('.main-viewport-clean').clientWidth);
      check(`body (${theme}): no sideways scroll`, overflow <= 0, String(overflow));
      if (theme === 'dark') {
        // The XP it earned: the last 7 days, not the whole month.
        await sleep(1500);
        const data = await readTemple(page);
        const on = (day) => Object.keys(data.days.find((d) => d.day === day)?.entries ?? {}).filter((k) => k.startsWith('health:'));
        check('body: today’s steps, sleep, water and workout earn XP', ['health:steps', 'health:sleep', 'health:water', 'health:workout:gym-today'].every((k) => on(today).includes(k)), on(today).join(' '));
        check('body: so did the days this week', on(daysAgo(6)).includes('health:steps'), on(daysAgo(6)).join(' '));
        check('body: but not the month the phone brought for your normal', on(daysAgo(8)).length === 0, on(daysAgo(8)).join(' '));
        // You: height, weight, sex and birth year, typed here; BMI, rest and the effort bonus follow, and so does the XP.
        await page.type('.body-you input[aria-label="Height"]', '180');
        await page.click('.body-you input[aria-label="Weight"]', { clickCount: 3 });
        await page.type('.body-you input[aria-label="Weight"]', '120');
        await page.select('.body-you select', 'male');
        await page.type('.body-you input[aria-label="Born in"]', String(new Date().getFullYear() - 30));
        await sleep(2000);
        const facts = await page.$$eval('.body-you .body-facts dd', (els) => els.map((e) => e.textContent));
        check('body: BMI, rest and the effort bonus from what you typed', facts[0]?.startsWith('37') && /obesity range \(class II\)/.test(facts[0]) && /2,180 kcal/.test(facts[1]) && /×1\.25/.test(facts[2]), facts.join(' | '));
        const typed = await readTemple(page);
        const bodyRow = typed.items.find((i) => i.item?.kind === 'body');
        check('body: kept as a private Temple item', bodyRow?.item?.heightCm === 180 && bodyRow?.item?.weightKg === 120 && bodyRow?.item?.sex === 'male', JSON.stringify(bodyRow?.item));
        const stepsNow = typed.days.find((d) => d.day === today)?.entries['health:steps'];
        check('body: today’s steps take the effort bonus', stepsNow?.xp['vitality.conditioning'] === Math.floor(((7400 - 2000) / 250 | 0) * 1.25) && /effort ×1\.25/.test(stepsNow?.label ?? ''), JSON.stringify(stepsNow));
        await (await page.$('.body-you'))?.screenshot({ path: path.join(outDir, 'body-you.png') });
        // The last 30 days as a table.
        await page.click('.temple-row .temple-panel__controls [title="Table"]');
        await sleep(400);
        const rows = await page.$$eval('.temple-row .temple-table tbody tr', (els) => els.length);
        check('body: the last 30 days as a table', rows === 30, String(rows));
        await page.screenshot({ path: path.join(outDir, 'body-table.png') });
        // As narrow as the desktop app is laid out for (the phone has LiferCompanion).
        await page.setViewport({ width: 1000, height: 2400, deviceScaleFactor: 1 });
        await sleep(800);
        await page.screenshot({ path: path.join(outDir, 'body-narrow.png') });
        const narrow = await page.evaluate(() => document.querySelector('.main-viewport-clean').scrollWidth - document.querySelector('.main-viewport-clean').clientWidth);
        check('body: narrow, no sideways scroll', narrow <= 0, String(narrow));
      }
      check(`body (${theme}): no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await context.close();
    }
  },
  async filled() {
    for (const theme of ['dark', 'light']) {
      const { page, context, errors } = await open({ theme, people: { people: [person()], activeId: ME }, temple: filledTemple() });
      await toTemple(page);
      await page.screenshot({ path: path.join(outDir, `filled-${theme}.png`) });
      const overflow = await page.evaluate(() => document.querySelector('.main-viewport-clean').scrollWidth - document.querySelector('.main-viewport-clean').clientWidth);
      check(`filled (${theme}): no sideways scroll`, overflow <= 0, String(overflow));
      check(`filled (${theme}): no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      if (theme === 'dark') {
        // An attribute up close.
        await page.click('.temple-attrs li:nth-child(4) .temple-attr');
        await page.waitForSelector('.temple-detail', { timeout: 5000 });
        await sleep(700);
        await page.screenshot({ path: path.join(outDir, 'detail-dexterity.png') });
        const subs = await page.$$eval('.temple-sub__name', (els) => els.map((e) => e.textContent));
        check('the detail shows Dexterity’s three parts', subs.join() === 'Focus,Milestones,Output', subs.join());
        await page.keyboard.press('Escape');
        await sleep(400);
        // The quest form.
        await page.click('.temple-quests__actions .temple-btn');
        await page.waitForSelector('.crm-dialog', { timeout: 5000 });
        await sleep(400);
        await page.screenshot({ path: path.join(outDir, 'quest-dialog.png') });
        await page.keyboard.press('Escape');
      }
      await context.close();
    }
    const { page, context } = await open({ theme: 'dark', people: { people: [person()], activeId: ME }, temple: filledTemple(), width: 1000, height: 3200 });
    await toTemple(page);
    await page.screenshot({ path: path.join(outDir, 'filled-narrow.png') });
    await context.close();
  },

  async small() {
    const { page, context, errors } = await open({ theme: 'light', people: { people: [person()], activeId: ME }, temple: filledTemple(), height: 900 });
    await toTemple(page);
    await page.click('.temple-attrs li:nth-child(5) .temple-attr');
    await page.waitForSelector('.temple-detail', { timeout: 5000 });
    await sleep(700);
    const fit = await page.evaluate(() => {
      const sheet = document.querySelector('.sheet').getBoundingClientRect();
      const body = document.querySelector('.temple-detail');
      body.scrollTop = body.scrollHeight;
      return { sheetBottom: Math.round(sheet.bottom), window: innerHeight, scrolls: body.scrollHeight > body.clientHeight, atEnd: Math.abs(body.scrollTop + body.clientHeight - body.scrollHeight) < 2 };
    });
    check('the detail fits a normal window and scrolls inside', fit.sheetBottom <= fit.window && fit.scrolls && fit.atEnd, JSON.stringify(fit));
    await sleep(300);
    await page.screenshot({ path: path.join(outDir, 'detail-small-light.png') });
    check('small: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  async crm() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 1400 });
    await toTemple(page);
    // Through the CRM's own store, as its screens do (the same module LiferOS loaded).
    const result = await page.evaluate(async (ME) => {
      // The very module LiferOS loaded (after hot reloads its address carries a ?t= stamp).
      const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/crm/store.ts')) ?? '/src/lib/crm/store.ts';
      const crm = await import(url);
      for (let i = 0; i < 50 && crm.crmState().status !== 'ready'; i++) await new Promise((r) => setTimeout(r, 200));
      const state = crm.crmState();
      const sample = state.spaces.find((s) => s.sample);
      const space = crm.createSpace(ME, 'Real pipeline');
      crm.createRecord(ME, { id: 'deal-real', type: 'deal', spaceId: space.id, name: 'Acme renewal', status: 'qualification', ownerId: ME, assignedTo: [], sharedWith: [], custom: {} });
      crm.updateRecord(ME, 'deal-real', { status: 'proposal' });
      crm.updateRecord(ME, 'deal-real', { status: 'won' });
      // A change in the sample pipeline.
      const sampleDeal = crm.crmState().records.find((r) => r.spaceId === sample?.id && r.type === 'deal');
      if (sampleDeal) crm.updateRecord(ME, sampleDeal.id, { status: 'won' });
      return { sample: Boolean(sample), sampleDeal: sampleDeal?.id ?? null };
    }, ME);
    await sleep(3000);
    const data = await readTemple(page);
    const keys = keysOf(data);
    check('moving a deal to a stage counts', keys.includes('crm:stage:deal-real:proposal') && keys.includes('crm:stage:deal-real:won'), keys.join(' '));
    const day = data.days.find((d) => d.day === today);
    check('…and winning it counts toward Output', day?.entries['crm:won:deal-real']?.xp['dexterity.output'] === 50 && /Won Acme renewal/.test(day.entries['crm:won:deal-real'].label));
    check('the sample pipeline never counts', result.sample && result.sampleDeal && !keys.some((k) => k.includes(result.sampleDeal)), JSON.stringify(result));
    check('crm: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  // ---- Stage 2 ----

  async tabs() {
    for (const theme of ['dark', 'light']) {
      const { page, context, errors } = await open({ theme, people: { people: [person()], activeId: ME }, temple: filledTemple(), height: 1500 });
      await toTemple(page);
      await page.screenshot({ path: path.join(outDir, `s2-overview-${theme}.png`) });
      const today = await page.$$eval('.temple-today__title', (els) => els.map((e) => e.textContent));
      check(`(${theme}) the Today strip has its six doors`, today.join() === 'Ritual,Morning preview,Evening review,Journal,Flashcards,Body', today.join());
      const tabNames = await page.$$eval('.temple-tabs .segmented__item', (els) => els.map((e) => e.textContent.trim()));
      check(`(${theme}) the Temple's tabs are Overview, Body, Food, Training, Journal and Goals`, tabNames.join() === 'Overview,Body,Food,Training,Journal,Goals', tabNames.join());
      for (const tab of ['Journal', 'Goals']) {
        const buttons = await page.$$('.temple-tabs .segmented__item');
        for (const b of buttons) if ((await b.evaluate((el) => el.textContent)).startsWith(tab)) await b.click();
        await sleep(700);
        await page.screenshot({ path: path.join(outDir, `s2-${tab.toLowerCase()}-${theme}.png`) });
        check(`(${theme}) ${tab}: the compact bar replaces the status window`, (await page.$('.temple-bar')) !== null && (await page.$('.temple-status')) === null);
      }
      if (theme === 'dark') {
        // The Flashcards door opens the Academy on its flashcards.
        await (await page.$$('.temple-tabs .segmented__item'))[0].click();
        await sleep(600);
        await page.click('.temple-today__card:nth-child(5)');
        await page.waitForSelector('.cards-banner', { timeout: 10_000 });
        await sleep(600);
        const pressed = await page.$$eval('.segmented__item[aria-selected="true"]', (els) => els.map((e) => e.textContent.trim()));
        check('the Flashcards door opens the Academy’s flashcards', pressed.some((t) => t.startsWith('Flashcards')), pressed.join());
        await page.screenshot({ path: path.join(outDir, 's2-academy-cards.png') });
      }
      check(`(${theme}) tabs: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await context.close();
    }
  },

  async ritual() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 1100 });
    await toTemple(page);
    await page.click('.temple-today__card:first-child');
    await page.waitForSelector('.ritual-setup', { timeout: 5000 });
    await sleep(500);
    // Breathwork, 5 minutes, box breathing.
    const kinds = await page.$$('.ritual-setup .segmented__item');
    await kinds[1].click();
    const chips = await page.$$('.ritual-setup .ritual-chips:first-of-type .ritual-chip');
    for (const c of chips) if ((await c.evaluate((el) => el.textContent)) === '5 min') await c.click();
    for (const c of await page.$$('.ritual-setup .ritual-chip')) if ((await c.evaluate((el) => el.textContent)) === 'Every minute') await c.click();
    await sleep(300);
    check('a bell every minute can be chosen', await page.$$eval('.ritual-setup .ritual-chip[aria-pressed="true"]', (els) => els.some((e) => e.textContent === 'Every minute')));
    await page.screenshot({ path: path.join(outDir, 's2-ritual-setup.png') });
    await page.click('.ritual-setup__foot .temple-btn');
    await page.waitForSelector('.ritual-session', { timeout: 5000 });
    await sleep(2500);
    await page.screenshot({ path: path.join(outDir, 's2-ritual-session.png') });
    const phase = await page.$eval('.ritual-session__phase', (el) => el.textContent);
    check('the breathing guide speaks', /Breathe|Hold/.test(phase), phase);
    const scale = await page.$eval('.ritual-breath__circle', (el) => getComputedStyle(el).transform);
    check('…and the circle moves', scale !== 'none', scale);
    // Escape tucks it away; it keeps running.
    await page.keyboard.press('Escape');
    await sleep(600);
    const pill = await page.$eval('.ritual-pill', (el) => el.textContent).catch(() => null);
    check('Escape tucks it into a pill that keeps counting', Boolean(pill && /0[0-4]:\d\d/.test(pill)), pill ?? 'no pill');
    // Five minutes on (through the ritual's own module, the one LiferOS loaded).
    await page.evaluate(async () => {
      const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/temple/ritual.ts')) ?? '/src/lib/temple/ritual.ts';
      const ritual = await import(url);
      ritual.finishRitual(Date.now() + 6 * 60_000);
      ritual.openRitual();
    });
    await page.waitForSelector('.ritual-done', { timeout: 5000 });
    await sleep(600);
    await page.click('.ritual-done .ritual-chip:first-child');
    await sleep(800);
    const picked = await page.$eval('.ritual-done .ritual-chip:first-child', (el) => ({ pressed: el.getAttribute('aria-pressed'), bg: getComputedStyle(el).backgroundImage }));
    check('the feeling picked shows as picked', picked.pressed === 'true' && picked.bg.includes('gradient'), JSON.stringify(picked));
    check('…and says it was noted', /Noted/.test(await page.$eval('.ritual-done__noted', (el) => el.textContent)));
    await page.screenshot({ path: path.join(outDir, 's2-ritual-done.png') });
    const data = await readTemple(page);
    const entry = data.days.flatMap((d) => Object.values(d.entries)).find((e) => e.kind === 'ritual');
    check('five minutes of breathwork count toward Stillness', entry?.amount === 5 && entry?.xp['spirit.stillness'] === 10, JSON.stringify(entry));
    check('…with how they felt', /calmer/.test(entry?.label ?? ''), entry?.label);
    const kept = await page.evaluate((ME) => JSON.parse(localStorage.getItem(`liferos.temple.ritual.${ME}`) || 'null'), ME);
    check('the ritual kept its bell', kept === null || JSON.stringify(kept).includes('"interval":1'), JSON.stringify(kept)?.slice(0, 200));
    await page.click('.ritual-done .temple-btn');
    await sleep(500);
    check('Done closes it', (await page.$('.ritual-root')) === null);
    check('ritual: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  async journal() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 1300 });
    await toTemple(page);
    // Morning preview from the Today strip.
    await page.click('.temple-today__card:nth-child(2)');
    await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
    const inputs = await page.$$('.crm-dialog input');
    await inputs[0].type('Send the proposal');
    await inputs[1].type('Call Anna');
    await inputs[2].type('Gym');
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(500);
    // The journal tab: write.
    await clickTab(page, 'Journal');
    await page.waitForSelector('.temple-journal__text', { timeout: 5000 });
    await page.click('.temple-journal__text');
    const words = 'Today felt good. The proposal went out early and Anna said yes to a call next week. I want to keep this calm pace. ';
    await page.keyboard.type(words + words + words);
    await sleep(1500);
    // The evening review, ticking one of the morning's things.
    await page.click('.temple-journal__reviews .temple-review:nth-child(2) .btn-modern-secondary');
    await page.waitForSelector('.crm-dialog textarea', { timeout: 5000 });
    await page.click('.temple-checklist__item input');
    await page.type('.crm-dialog textarea', 'Shipped the proposal before lunch.');
    const moods = await page.$$('.crm-dialog .temple-days__day');
    await moods[3].click();
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    // Leave the journal tab (it saves, and the words go on today).
    await (await page.$$('.temple-tabs .segmented__item'))[0].click();
    await sleep(1500);
    let data = await readTemple(page);
    const todayRow = data.days.find((d) => d.day === today);
    const entries = Object.entries(todayRow?.entries ?? {});
    const journalWords = entries.find(([k]) => k.startsWith('journal:'))?.[1];
    check('words typed in the journal count toward Journaling', journalWords?.amount === 72 && journalWords?.xp['spirit.journaling'] === 14, JSON.stringify(journalWords));
    check('the morning preview earns Planning once', todayRow?.entries['review:morning']?.xp['spirit.planning'] === 20);
    check('the evening review too', todayRow?.entries['review:evening']?.xp['spirit.planning'] === 25);
    const page_ = data.journal.find((j) => j.day === today)?.journal;
    check('the journal page is kept, with both reviews', page_?.text.startsWith('Today felt good') && page_?.morning?.focus === 'Send the proposal' && page_?.morning?.tasks.length === 2 && page_?.evening?.done[0] === true && page_?.evening?.mood === 4, JSON.stringify({ morning: page_?.morning?.tasks, evening: page_?.evening }));
    // Saving the preview again gives nothing more.
    await page.click('.temple-today__card:nth-child(2)');
    await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(500);
    data = await readTemple(page);
    check('…and only once a day', Object.keys(data.days.find((d) => d.day === today).entries).filter((k) => k === 'review:morning').length === 1);
    await clickTab(page, 'Journal');
    await sleep(700);
    await page.screenshot({ path: path.join(outDir, 's2-journal-written.png') });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-toolbar', { timeout: 60_000 });
    await toTemple(page);
    const text = await page.$eval('.temple-journal__text', (el) => el.value).catch(() => '');
    check('after a reload the page is still there', text.startsWith('Today felt good'), text.slice(0, 40));
    check('journal: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  async goals() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 1300 });
    await toTemple(page);
    await clickTab(page, 'Goals');
    await page.waitForSelector('.temple-goals .temple-idea', { timeout: 5000 });
    await (await page.$$('.temple-goals .temple-idea'))[0].click(); // Run a half marathon, with steps
    await page.waitForSelector('.crm-dialog textarea', { timeout: 5000 });
    await page.type('.crm-dialog textarea', 'To have energy for my family');
    await page.$eval('.crm-dialog input[type="date"]', (el) => {
      const d = new Date();
      d.setDate(d.getDate() + 60);
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, d.toISOString().slice(0, 10));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.temple-goal', { timeout: 5000 });
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(400);
    await page.click('.temple-step');
    await sleep(600);
    let data = await readTemple(page);
    const e = data.days.find((d) => d.day === today)?.entries ?? {};
    const setKey = Object.keys(e).find((k) => k.startsWith('goal-set:'));
    const stepKey = Object.keys(e).find((k) => k.startsWith('goal-step:'));
    check('setting a goal with a why and a date earns Planning', setKey && e[setKey].xp['spirit.planning'] === 25);
    check('a step ticked earns the goal’s own part', stepKey && e[stepKey].xp['vitality.conditioning'] === 10);
    await page.screenshot({ path: path.join(outDir, 's2-goal.png') });
    // Reaching it (not every step ticked: it asks first).
    await page.click('.temple-goal > .temple-btn');
    await page.waitForSelector('.confirm-dialog button', { timeout: 5000 });
    const confirm = await page.$$('.confirm-dialog button');
    await confirm[confirm.length - 1].click();
    await sleep(900);
    data = await readTemple(page);
    const done = Object.entries(data.days.find((d) => d.day === today).entries).find(([k]) => k.startsWith('goal-done:'))?.[1];
    check('reaching it earns 100', done?.xp['vitality.conditioning'] === 100);
    check('…and it moves to Reached', (await page.$$('.temple-goal-done')).length === 1);
    check('goals: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  async cards() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 1200 });
    // The Academy, on its Flashcards view.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
    await page.waitForFunction(() => [...document.querySelectorAll('.segmented__item')].some((b) => b.textContent.startsWith('Flashcards')), { timeout: 20_000 });
    for (const b of await page.$$('.segmented__item')) if ((await b.evaluate((el) => el.textContent)).startsWith('Flashcards')) await b.click();
    await page.waitForSelector('.cards-first .btn-modern-primary', { timeout: 10_000 });
    await page.click('.cards-first .btn-modern-primary');
    await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
    await page.type('.crm-dialog input', 'Spanish');
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(400);
    if (await page.$('.cards-deck__open')) await page.click('.cards-deck__open');
    await page.waitForSelector('.cards-actions .btn-modern-secondary', { timeout: 5000 });
    // Paste four cards.
    const buttons = await page.$$('.cards-actions .btn-modern-secondary');
    await buttons[0].click();
    await page.waitForSelector('.crm-dialog textarea', { timeout: 5000 });
    await page.type('.crm-dialog textarea', 'hola ; hello\ngracias ; thank you\nperro ; dog\ngato ; cat');
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(500);
    check('pasted lines become cards', (await page.$$('.cards-row')).length === 4);
    await page.screenshot({ path: path.join(outDir, 's2-academy-deck.png') });
    // Review: Space shows the answer, 1–4 answer.
    await page.click('.cards-actions .btn-modern-primary');
    await page.waitForSelector('.cards-face', { timeout: 5000 });
    await sleep(500);
    await page.keyboard.press('Space');
    await sleep(300);
    await page.screenshot({ path: path.join(outDir, 's2-review.png') });
    const when = await page.$$eval('.cards-grade__when', (els) => els.map((e) => e.textContent));
    check('each answer says when the card comes back', when.length === 4 && /min/.test(when[0]), when.join(' | '));
    await page.keyboard.press('3'); // Good
    for (let i = 0; i < 3; i++) {
      await sleep(250);
      await page.keyboard.press('Space');
      await sleep(150);
      await page.keyboard.press(i === 0 ? '4' : '3');
    }
    // "Good" on a new card brings it back within minutes, so the session goes on until they're learned.
    for (let i = 0; i < 20 && !(await page.$('.cards-done')); i++) {
      await sleep(200);
      await page.keyboard.press('Space');
      await sleep(120);
      await page.keyboard.press('4');
    }
    await page.waitForSelector('.cards-done', { timeout: 5000 });
    const summary = await page.$eval('.cards-done', (el) => el.textContent);
    await sleep(500);
    const data = await readTemple(page);
    const e = Object.entries(data.days.find((d) => d.day === today)?.entries ?? {});
    const reviews = e.find(([k]) => k.startsWith('cards:') && k !== 'cards:caught-up')?.[1];
    check('reviews count toward Remembering', reviews?.amount >= 4 && reviews?.xp['knowledge.remembering'] >= 8, JSON.stringify(reviews));
    check('clearing the day’s reviews earns the extra', e.some(([k, v]) => k === 'cards:caught-up' && v.xp['knowledge.remembering'] === 10));
    check('each card keeps its schedule', data.cards.length === 4 && data.cards.every((c) => c.card.state !== 0 && new Date(c.card.due) > new Date()), JSON.stringify(data.cards.map((c) => [c.card.state, c.card.due])));
    check('the session sums it up', /remembered/.test(summary), summary);
    await page.screenshot({ path: path.join(outDir, 's2-review-done.png') });
    check('cards: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },

  async focus() {
    for (const theme of ['dark', 'light']) {
      const watch = focusWatch();
      const { page, context, errors } = await open({ theme, people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 2400, intercept: watch.intercept });
      check(`(${theme}) the top bar has the focus clock where the level was`, Boolean(await page.$('.app-toolbar .focus-clock')) && !(await page.$('.level-chip')));
      await toTemple(page);
      await page.waitForSelector('.temple-computer', { timeout: 15_000 });
      await sleep(2500);
      const panel = await page.$eval('.temple-computer', (el) => el.textContent);
      if (theme === 'dark') {
        check('the Temple shows today’s focus', /Work\s*2 h 26 min/.test(panel) && /Reading\s*12 min/.test(panel) && /Distraction\s*25 min/.test(panel), panel.slice(0, 200));
        check('work counts in blocks of 10 minutes or more, held without anything finished', /2 h 20 min · \+60 XP/.test(panel) && /held at 60 XP/.test(panel));
        check('a Deep focus session kept clear shows its bonus', /Deep focus kept clear\s*1 · \+10 XP/.test(panel), panel.slice(200, 500));
        const data = await readTemple(page);
        const entries = data.days.find((d) => d.day === today)?.entries ?? {};
        check('the record gets Focus, Reading and the Deep focus bonus', entries['computer:focus:pc-test']?.xp['dexterity.focus'] === 60 && entries['computer:reading:pc-test']?.xp['knowledge.reading'] === 6 && entries['deep:s-clear']?.xp['dexterity.focus'] === 10 && entries['deep:s-clear']?.kind === 'deep-focus', JSON.stringify(Object.keys(entries)));
        await (await page.$('.temple-computer')).screenshot({ path: path.join(outDir, 'focus-today-dark.png') });
      }
      // The clock: start Deep focus.
      await page.click('.app-toolbar .focus-clock');
      await page.waitForSelector('.focus-panel', { timeout: 5000 });
      await sleep(400);
      for (const b of await page.$$('.focus-panel .segmented__item')) if ((await b.evaluate((el) => el.textContent)).includes('Deep focus')) await b.click();
      await sleep(300);
      const lengths = await page.$$eval('.focus-panel .focus-chip', (els) => els.map((e) => `${e.textContent}${e.getAttribute('aria-pressed') === 'true' ? '*' : ''}`));
      check(`(${theme}) Deep focus offers set lengths, 50 minutes picked`, lengths.join() === '25 min,50 min*,90 min', lengths.join());
      await (await page.$('.focus-panel')).screenshot({ path: path.join(outDir, `focus-start-${theme}.png`) });
      await page.click('.focus-panel__start');
      await page.waitForSelector('.app-toolbar .focus-pill', { timeout: 10_000 });
      const begun = watch.asked.find((a) => a.action === 'begin');
      check(`(${theme}) it starts a 50-minute Deep focus session`, begun?.body.kind === 'deep' && begun.body.minutes === 50, JSON.stringify(begun?.body));
      await sleep(2200);
      const pill = await page.$eval('.app-toolbar .focus-pill', (el) => ({ text: el.textContent, kind: el.dataset.kind }));
      check(`(${theme}) the top bar counts down`, pill.kind === 'deep' && /^(49|50):\d\d$/.test(pill.text.trim()), JSON.stringify(pill));
      if (theme === 'dark') {
        // A distraction comes to the front: pointed out after two looks.
        watch.now = { name: 'YouTube', kind: 'distraction', title: 'x - YouTube - Google Chrome', present: true, steady: false };
        await page.waitForSelector('.app-toolbar .focus-pill[data-nudge]', { timeout: 20_000 }).catch(() => undefined);
        check('a distraction during Deep focus turns the clock red', Boolean(await page.$('.app-toolbar .focus-pill[data-nudge]')));
        if (!(await page.$('.focus-panel'))) await page.click('.app-toolbar .focus-pill');
        await page.waitForSelector('.focus-panel__nudge', { timeout: 5000 }).catch(() => undefined);
        const nudge = await page.$eval('.focus-panel__nudge', (el) => el.textContent).catch(() => '');
        check('…and the panel says so', /YouTube isn’t part of your Deep focus/.test(nudge), nudge);
        await (await page.$('.focus-panel')).screenshot({ path: path.join(outDir, 'focus-running-dark.png') });
        await (await page.$('.app-toolbar .focus-pill')).screenshot({ path: path.join(outDir, 'focus-pill-nudge.png') });
        watch.now = { name: 'Visual Studio Code', kind: 'work', title: 'app.ts', present: true, steady: false };
        // Ending early asks first, and says there's no bonus.
        if (!(await page.$('.focus-panel'))) await page.click('.app-toolbar .focus-pill');
        await page.waitForSelector('.focus-panel__actions .btn-modern-ghost', { timeout: 5000 });
        await page.click('.focus-panel__actions .btn-modern-ghost');
        await page.waitForSelector('.confirm-dialog button', { timeout: 5000 });
        const confirm = await page.$$('.confirm-dialog button');
        await confirm[confirm.length - 1].click();
        await page.waitForSelector('.focus-panel__summary', { timeout: 10_000 });
        await page.waitForSelector('.confirm-dialog', { hidden: true, timeout: 5000 });
        await sleep(300);
        const summary = await page.$eval('.focus-panel', (el) => el.textContent);
        check('ending early sums it up, without the bonus', /Deep focus, 12 min/.test(summary) && /Ended before its time: no bonus/.test(summary), summary.slice(0, 160));
        await page.click('.focus-panel__actions .btn-modern-primary');
        await sleep(400);
        const afterDone = await page.evaluate(() => ({ clock: Boolean(document.querySelector('.app-toolbar .focus-clock')), pill: Boolean(document.querySelector('.app-toolbar .focus-pill')), summary: document.querySelector('.focus-panel__summary')?.textContent ?? null, seen: Object.keys(localStorage).filter((k) => k.startsWith('liferos.focus')).map((k) => k + '=' + localStorage.getItem(k)) }));
        check('Done puts the clock back', afterDone.clock && !afterDone.summary, JSON.stringify(afterDone));
        await page.keyboard.press('Escape');
        await sleep(300);
        // Where it went: titles, and saying what something is.
        await page.click('.temple-computer .btn-modern-secondary');
        await page.waitForSelector('.temple-details__row', { timeout: 10_000 });
        await sleep(500);
        const rows = await page.$$eval('.temple-details__row', (els) => els.map((e) => e.textContent));
        check('the timeline lists the day with titles', rows.length === 3 && rows.some((r) => r.includes('A talk about compilers')), rows.join(' | '));
        const selects = await page.$$('.temple-details__row .temple-kind-select');
        await selects[1].select('reading');
        await sleep(800);
        const label = watch.asked.find((a) => a.action === 'label');
        check('choosing a kind labels the app or site', label?.body.type === 'site' && label.body.key === 'youtube' && label.body.kind === 'reading', JSON.stringify(label?.body));
        await page.keyboard.press('Escape');
        await sleep(500);
      } else {
        if (!(await page.$('.focus-panel'))) await page.click('.app-toolbar .focus-pill');
        await sleep(400);
        await (await page.$('.focus-panel')).screenshot({ path: path.join(outDir, `focus-running-${theme}.png`) });
        await page.keyboard.press('Escape');
      }
      // Settings → The Temple → Focus sessions.
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-settings', { detail: 'temple' })));
      await page.waitForSelector('section[aria-label="Focus sessions"] .temple-seen li', { timeout: 10_000 });
      await sleep(600);
      check(`(${theme}) Settings lists the apps and sites to label`, (await page.$$('section[aria-label="Focus sessions"] .temple-seen li')).length === 4);
      await (await page.$('section[aria-label="Focus sessions"]')).screenshot({ path: path.join(outDir, `focus-settings-${theme}.png`) });
      check(`(${theme}) focus: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await context.close();
    }
  },

  async carryover() {
    // Someone from before the record: two starter quests done, and a card finished yesterday.
    const { page, context, errors } = await open({
      people: { people: [person({ level: 2, currentXp: 210, nextLevelXp: 625, questIds: ['q1', 'q3'] })], activeId: ME },
      local: {
        liferos_kanban_boards_v2: [board([card('c-done', 'Ship the beta', 'done', iso(daysAgo(1), 16)), card('c-open', 'Write docs', 'inprogress', iso(daysAgo(1), 9)), card('c-theirs', 'Their card', 'done', iso(today, 9), { assigneeIds: ['someone-else'] })])],
      },
      height: 1600,
    });
    await toTemple(page);
    await sleep(2500);
    const data = await readTemple(page);
    const keys = keysOf(data);
    check('earlier quests are carried in', keys.includes('carried:quest:q1') && keys.includes('carried:quest:q3'), keys.join(' '));
    check('…once (marked carried)', data.totals[0]?.totals.carried === true);
    check('a card finished yesterday counts on yesterday', data.days.find((d) => d.day === daysAgo(1))?.entries['board:b-test:c-done']?.xp['dexterity.milestones'] === 40);
    check('cards not done, or someone else’s, don’t', !keys.some((k) => k.includes('c-open') || k.includes('c-theirs')));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('liferos.people.v1')).people[0]);
    check('the profile keeps the summary the toolbar reads', saved.templeXp && saved.templeXp.vitality === 150 && saved.templeXp.spirit === 180 && saved.templeXp.dexterity === 40 && !saved.templeXp.knowledge, JSON.stringify(saved.templeXp));
    const level = await page.$eval('.temple-portrait__level', (el) => el.textContent.replace(/\s+/g, ' '));
    check('…and the level from it', /Level 1/.test(level), level);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-toolbar', { timeout: 60_000 });
    await toTemple(page);
    await sleep(2000);
    const again = keysOf(await readTemple(page));
    check('opening again counts nothing twice', again.length === keys.length, `${keys.length} → ${again.length}`);
    check('carry-over: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await page.screenshot({ path: path.join(outDir, 'carryover.png') });
    await context.close();
  },

  async interact() {
    const { page, context, errors } = await open({ people: { people: [person({ templeXp: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 } })], activeId: ME }, height: 2000 });
    await toTemple(page);
    // A second window: it should show changes at once.
    console.log('  step:', 'A second window: it should show changes at once.');
    const other = await context.newPage();
    await other.setViewport({ width: 1440, height: 2000 });
    await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
    await other.evaluate(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
    await other.reload({ waitUntil: 'domcontentloaded' });
    await other.waitForSelector('.app-toolbar', { timeout: 60_000 });
    await toTemple(other);
    // Clicks wait for a drawn frame, which a background tab never draws.
    await page.bringToFront();

    // A habit, through its form.
    console.log('  step:', 'A habit, through its form.');
    await page.click('.temple-habits .temple-panel__controls button:last-child');
    await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
    await page.type('.crm-dialog input', 'Drink 2 litres of water');
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.temple-habit', { timeout: 5000 });
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(400);
    await page.click('.temple-habit .temple-tick');
    await sleep(800);
    let data = await readTemple(page);
    const habitKey = keysOf(data).find((k) => k.startsWith('habit:'));
    check('ticking a habit records today', Boolean(habitKey) && data.days.some((d) => d.day === today));
    const habitEntry = data.days.find((d) => d.day === today)?.entries[habitKey];
    check('…with its XP and Endurance', habitEntry?.xp['vitality.fuel'] === 10 && habitEntry?.xp['endurance.streaks'] === 2, JSON.stringify(habitEntry?.xp));
    await sleep(700);
    const otherTicked = await other.$eval('.temple-habit .temple-tick', (el) => el.getAttribute('aria-pressed')).catch(() => 'missing');
    check('the other window shows it at once', otherTicked === 'true', otherTicked);
    // Untick and tick again: no double XP.
    console.log('  step:', 'Untick and tick again: no double XP.');
    await page.click('.temple-habit .temple-tick');
    await sleep(500);
    data = await readTemple(page);
    check('unticking takes it back', !keysOf(data).includes(habitKey));
    await page.click('.temple-habit .temple-tick');
    await sleep(500);

    // Something to avoid, marked clean.
    console.log('  step:', 'Something to avoid, marked clean.');
    await page.click('.temple-habits .temple-panel__controls button:first-child');
    await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
    await page.type('.crm-dialog input', 'late-night scrolling');
    await page.click('.crm-dialog button[type="submit"]');
    await page.waitForSelector('.temple-habit--vice', { timeout: 5000 });
    await page.waitForSelector('.crm-dialog', { hidden: true, timeout: 5000 });
    await sleep(400);
    await page.click('.temple-habit--vice .temple-vice__today .temple-tick');
    await sleep(600);
    data = await readTemple(page);
    check('a clean day counts toward Clean days', data.days.find((d) => d.day === today)?.entries[keysOf(data).find((k) => k.startsWith('vice:'))]?.xp['endurance.resistance'] === 6);

    // A quest from the ideas, claimed.
    console.log('  step:', 'A quest from the ideas, claimed.');
    // Read a chapter of a book (claim, once)
    await page.evaluate(() => [...document.querySelectorAll('.temple-ideas-card .temple-idea')].find((el) => el.textContent.includes('Read a chapter')).click());
    await page.waitForSelector('.temple-quest', { timeout: 5000 });
    await page.click('.temple-quest .temple-btn');
    await sleep(900);
    data = await readTemple(page);
    const finish = keysOf(data).find((k) => k.startsWith('quest:') && k.endsWith(':once'));
    check('claiming a quest finishes it with its XP', Boolean(finish) && data.days.find((d) => d.day === today).entries[finish].xp['knowledge.reading'] === 10);
    check('…and moves it to Done', (await page.$$('.temple-quest')).length === 0 || (await page.$eval('.temple-quests__head .segmented', (el) => el.textContent)).includes('Done1'));

    // A quest LiferOS counts: two board cards this week; a card finished now.
    console.log('  step:', 'A quest LiferOS counts: two board cards this week; a card finished now.');
    check('the demo board everyone starts with never counts', !keysOf(await readTemple(page)).some((k) => k.startsWith('board:board-creative-flow')));
    await other.evaluate((ME) => {
      const today = new Date();
      const iso = today.toISOString();
      const boards = [{ id: 'b-live', title: 'Live', subtitle: '', ownerId: ME, isShared: false, collaborators: [], cards: [{ id: 'c1', title: 'First', columnId: 'done', order: 0, energy: 'coffee', categoryTags: [], subtasks: [], definitionOfReady: [], referenceLinks: [], notes: '', createdAt: iso, movedToColumnAt: iso, priorityLabel: 'medium', assigneeIds: [] }], createdAt: iso, updatedAt: iso }];
      localStorage.setItem('liferos_kanban_boards_v2', JSON.stringify(boards));
    }, ME);
    await sleep(2500);
    data = await readTemple(page);
    check('a card finished on your own board counts', keysOf(data).includes('board:b-live:c1'), keysOf(data).join(' '));

    // Latest XP lists them; the tiles add up.
    console.log('  step:', 'Latest XP lists them; the tiles add up.');
    const latest = await page.$$eval('.temple-latest__label', (els) => els.map((e) => e.textContent));
    check('Latest XP shows what earned it', latest.some((l) => l.includes('Finished “First”')) && latest.some((l) => l.includes('Quest: Read a chapter')), latest.join(' | '));
    const todayChip = await page.$eval('.temple-chip--glow', (el) => el.textContent);
    check('today’s XP adds up', todayChip.includes('+53 XP'), todayChip);
    await page.screenshot({ path: path.join(outDir, 'interact.png') });

    // Reloaded, it's all still there.
    console.log('  step:', "Reloaded, it's all still there.");
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-toolbar', { timeout: 60_000 });
    await toTemple(page);
    const after = await page.$eval('.temple-chip--glow', (el) => el.textContent);
    check('after a reload it’s all still there', after === todayChip, `${after}`);
    check('interactions: no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  },
};

for (const [name, run] of Object.entries(scenarios)) {
  if (only && !only.split(',').includes(name)) continue;
  console.log(`— ${name}`);
  try {
    await run();
  } catch (error) {
    failures += 1;
    console.log(`✗ ${name} stopped: ${error.message}`);
  }
}
await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exitCode = failures ? 1 : 0;
