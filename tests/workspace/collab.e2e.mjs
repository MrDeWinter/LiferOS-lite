// Editing a page together, in two real Chrome windows: both open the same page, type at the same moment, and end up
// with the same text (neither's typing lost, the page's text not doubled), each shows the other's cursor, and a window
// that opens later takes the page from the first. The windows meet through the browser's own BroadcastChannel (the
// room's transport on this computer, turned on with liferos.collab.local); online they meet in a Supabase Realtime
// channel, which this test can't reach. Needs a LiferOS dev server. Screenshots go to tests/.out/workspace.
// Run: npm run test:workspace:collab
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, ORIGIN, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
const outDir = makeOut('workspace');
await needs({ liferos: true });

const doc = (id, title, content) => ({ id, title, category: 'Notes', updatedAt: '2026-11-02', content, tags: [], icon: '📄', kind: 'doc', modules: [] });
const seed = {
  'liferos.workspace.v1': { documents: [doc('d-shared', 'Shared page', '<h1>Shared page</h1><p>Hello</p><p>Second paragraph</p>')], notebooks: [] },
  'liferos.workspace.page': 'pages',
  'liferos.collab.local': '1',
};

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('collab'), { recursive: true, force: true }), profileDir('collab')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const context = browser.defaultBrowserContext();

async function open(name) {
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 860, deviceScaleFactor: 1 });
  // Two tabs of one browser: without this the one behind gets no animation frames, and clicking in it never finishes.
  await page.emulateFocusedPage(true);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ({ me, seed, first }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
      localStorage.setItem('liferos.theme', 'dark');
      if (first) for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    },
    { me: ME, seed, first: name === 'A' },
  );
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.waitForSelector('.ProseMirror', { timeout: 30_000 });
  return page;
}
// The page's words, without the names on the others' cursors.
const text = (page) =>
  page.$eval('.ProseMirror', (e) => {
    const copy = e.cloneNode(true);
    copy.querySelectorAll('.collaboration-carets__caret, .ProseMirror-widget').forEach((n) => n.remove());
    return [...copy.querySelectorAll('h1, p')].map((n) => n.textContent.replace(/[​﻿]/g, '')).join(' ').replace(/\s+/g, ' ').trim();
  });
const count = (haystack, needle) => haystack.split(needle).length - 1;

const a = await open('A');
await sleep(1200);
check(Boolean(await a.$('.live-pill')), 'a page opened where others may join says it is live');
check(count(await text(a), 'Hello') === 1, 'the first window puts the saved text in once', await text(a));

const b = await open('B');
await sleep(1500);
const tb = await text(b);
check(count(tb, 'Hello') === 1 && tb.includes('Second paragraph'), 'a window that opens later takes the page from the first, not a second copy', tb);
check(Boolean(await a.$('.live-pill[data-here]')) && Boolean(await b.$('.live-pill[data-here]')), 'each says the other is here');

// Both type at the same moment, in different places.
const caretAt = async (page, which) => {
  const p = await page.$$('.ProseMirror p');
  await p[which].click();
  await page.keyboard.press(which === 0 ? 'End' : 'Home');
};
await caretAt(a, 0);
await caretAt(b, 1);
await Promise.all([a.keyboard.type(' ALPHA-typed-in-A', { delay: 25 }), b.keyboard.type('BRAVO-typed-in-B ', { delay: 25 })]);
await sleep(1500);
const [ta, tb2] = [await text(a), await text(b)];
check(ta === tb2, 'after typing at the same moment, both windows show the same text', `${ta} | ${tb2}`);
check(ta.includes('ALPHA-typed-in-A') && ta.includes('BRAVO-typed-in-B'), 'and neither window’s typing is lost', ta);
check(count(ta, 'Hello') === 1 && count(ta, 'Second paragraph') === 1, 'and the page’s own text isn’t doubled', ta);

// Each sees the other's cursor (they're in different places).
await a.keyboard.type('!', { delay: 25 });
await sleep(600);
check(Boolean(await b.$('.collaboration-carets__caret')), 'the other window’s cursor shows in this one');
await b.screenshot({ path: path.join(outDir, 'collab-b.png') });

// What's saved is the merged text, from either window.
const saved = await a.evaluate(() => JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}').documents?.[0]?.content ?? '');
check(saved.includes('ALPHA-typed-in-A') && saved.includes('BRAVO-typed-in-B') && count(saved, 'Hello') === 1, 'the saved page holds the merged text', saved.slice(0, 200));

// Undo takes back only your own typing.
await b.keyboard.down('Control');
await b.keyboard.press('z');
await b.keyboard.up('Control');
await sleep(800);
const afterUndo = await text(a);
check(afterUndo.includes('ALPHA-typed-in-A') && !afterUndo.includes('BRAVO-typed-in-B'), 'undo in one window takes back its own typing and not the other’s', afterUndo);

// One window closes; the other carries on, and a new one opens on its text.
await b.close();
await a.keyboard.type(' still here', { delay: 20 });
await sleep(800);
const c = await open('C');
await sleep(1500);
const tc = await text(c);
check(tc.includes('still here') && tc.includes('ALPHA-typed-in-A') && count(tc, 'Hello') === 1, 'a window opened after the other left takes the page from the one still there', tc);
check([a, c].every((p) => p.errors.length === 0), 'no errors in the pages', [...a.errors, ...c.errors].slice(0, 2).join(' | '));

await browser.close();
finish();
