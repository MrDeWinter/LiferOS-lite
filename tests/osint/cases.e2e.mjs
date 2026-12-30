// Investigations in Chrome: a new case from the Pages sidebar (a notebook with Sources, Findings and Timeline, a summary
// and a log), Look something up (a phone number is read on this computer, so no server is needed; a web page and a username
// are answered by a stand-in of the look-ups), saving to the case (a page in Sources with where it came from and when, a line
// in the log), and exporting the case as one document. Needs a LiferOS dev server. Screenshots go to tests/.out/osint.
// Run: npm run test:osint:browser
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, ORIGIN, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
const outDir = makeOut('osint');
await needs({ liferos: true });

const seed = {
  'liferos.workspace.v1': { documents: [{ id: 'd-first', title: 'A page', category: 'Notes', updatedAt: '2026-11-02', content: '<p>Hello</p>', tags: [], icon: '📄', kind: 'doc', modules: [] }], notebooks: [] },
  'liferos.workspace.page': 'pages',
};
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('osint'), { recursive: true, force: true }), profileDir('osint')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const context = await browser.createBrowserContext();
const page = await context.newPage();
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

// The look-ups server's answers, stood in for.
await page.setRequestInterception(true);
const asked = [];
page.on('request', (request) => {
  const url = request.url();
  if (!url.includes('/api/liferos/osint/')) return request.continue();
  const action = url.split('/api/liferos/osint/')[1];
  const body = JSON.parse(request.postData() || '{}');
  asked.push({ action, body });
  const answer =
    action === 'capture'
      ? { url: body.url, finalUrl: body.url, status: 200, contentType: 'text/html', fetchedAt: '2026-11-02T10:15:00.000Z', bytes: 4321, truncated: false, sha256: 'ab'.repeat(32), title: 'Harbour & Co', description: 'Ships and cargo.', text: 'We move cargo.\n\nSince 1998.', headers: { 'last-modified': 'Tue, 01 Sep 2026 10:00:00 GMT' } }
      : action === 'username'
        ? { username: body.username, fetchedAt: '2026-11-02T10:20:00.000Z', found: [{ site: 'GitHub', url: `https://github.com/${body.username}`, state: 'found' }], none: ['GitLab'], unsure: [], byHand: [{ site: 'Instagram', url: `https://www.instagram.com/${body.username}/` }], checked: 24 }
        : null;
  if (!answer) return request.respond({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no' }) });
  request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
});

await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
await page.evaluate(
  ({ me, seed }) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  },
  { me: ME, seed },
);
await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await page.waitForSelector('.app-sidebar .branched-menu', { timeout: 30_000 });
await sleep(800);

const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}'));
const clickText = async (selector, text) => {
  for (const el of await page.$$(selector)) if ((await el.evaluate((e) => e.textContent ?? '')).includes(text)) return (await el.click(), true);
  return false;
};
const until = async (test, ms = 5000) => {
  for (let i = 0; i < ms / 100; i++) {
    if (await test()) return true;
    await sleep(100);
  }
  return false;
};

// A new investigation from the sidebar's + menu.
await page.click('.app-sidebar [title="New page"]');
await sleep(300);
check(await clickText('[data-slot="dropdown-menu-item"]', 'New Investigation'), 'the Pages + menu offers New Investigation');
check(await until(async () => (await stored()).notebooks?.some((n) => n.case)), 'a case is made');
let ws = await stored();
const nb = ws.notebooks.find((n) => n.case);
check(nb.chapters.map((c) => c.name).join('|') === 'Sources|Findings|Timeline' && nb.icon === '🔎', 'a notebook with Sources, Findings and Timeline', JSON.stringify(nb));
const mine = ws.documents.filter((d) => d.notebookId === nb.id);
check(mine.some((d) => d.title === 'Case summary') && mine.some((d) => d.title === 'Case log' && d.chapterId === nb.chapters[2].id), 'with a summary page and a log in the Timeline');
check(Boolean(await page.$('input[aria-label="Notebook name"]')), 'and it asks for its name at once');
await page.keyboard.type('Harbour Co');
await page.keyboard.press('Enter');
await sleep(500);

// Look something up, from the notebook's menu.
await clickText('.app-sidebar .notebook-head', 'Harbour Co').then(() => undefined);
await sleep(300);
await page.evaluate(() => {
  const head = [...document.querySelectorAll('.app-sidebar .notebook-head')].find((e) => e.textContent?.includes('Harbour Co'));
  head?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
});
await sleep(300);
check(await clickText('[data-slot="dropdown-menu-item"]', 'Look Something Up'), 'the case’s menu has Look Something Up');
await page.waitForSelector('input[aria-label="Web page"]', { timeout: 5000 });
await page.screenshot({ path: path.join(outDir, 'lookup-dark.png') });

// A web page.
await page.type('input[aria-label="Web page"]', 'https://harbour.example/about');
await page.keyboard.press('Enter');
check(await until(async () => Boolean(await page.$('.settings-card'))), 'a web page is looked up');
check(asked.at(-1)?.action === 'capture' && asked.at(-1).body.url === 'https://harbour.example/about', 'asking the look-ups for that address');
await page.screenshot({ path: path.join(outDir, 'lookup-result-dark.png') });
await clickText('button', 'Save to the case');
await sleep(600);
ws = await stored();
const source = ws.documents.find((d) => d.title === 'Page: Harbour & Co');
check(source && source.notebookId === nb.id && source.chapterId === nb.chapters[0].id && source.tags.includes('Source'), 'it is saved as a page in Sources', JSON.stringify(source?.title));
check(source?.content.includes('abababab') && source.content.includes('SHA-256') && source.content.includes('2026-11-02T10:15:00Z') && source.content.includes('We move cargo.'), 'with its fingerprint, when it was looked at, and what it said');
let log = ws.documents.find((d) => d.notebookId === nb.id && d.title === 'Case log');
check(/Looked at the page https:\/\/harbour\.example\/about \(SHA-256 abababababab/.test(log.content), 'and a line in the case log', log.content.slice(-200));

// A username, and a phone number (read here, nothing asked of anyone).
await clickText('button', 'Username');
await sleep(300);
await page.type('input[aria-label="Username"]', 'harbourco');
await page.keyboard.press('Enter');
check(await until(async () => (await page.evaluate(() => document.body.textContent)).includes('exists on 1 of 24 sites')), 'a username is looked up and the answer read');
await clickText('button', 'Save to the case');
await sleep(500);
await clickText('button', 'Phone');
await sleep(300);
const before = asked.length;
await page.type('input[aria-label="Phone"]', '+45 20 12 34 56');
await page.keyboard.press('Enter');
check(await until(async () => (await page.evaluate(() => document.body.textContent)).includes('+45 20 12 34 56')), 'a phone number is read on this computer');
check(asked.length === before, 'without asking anyone');
await clickText('button', 'Save to the case');
await sleep(600);
ws = await stored();
log = ws.documents.find((d) => d.notebookId === nb.id && d.title === 'Case log');
check(ws.documents.filter((d) => d.tags?.includes('Source')).length === 3 && (log.content.match(/<p><strong>/g) ?? []).length === 3, 'three look-ups, three source pages, three lines in the log', `${(log.content.match(/<p><strong>/g) ?? []).length}`);

// The whole case as one document.
const markdown = await page.evaluate(async () => {
  const { caseDocument } = await import('/src/lib/osint/cases.ts');
  const s = JSON.parse(localStorage.getItem('liferos.workspace.v1'));
  return caseDocument(s.notebooks.find((n) => n.case), s.documents);
});
check(/^# Harbour Co/.test(markdown) && markdown.includes('## Summary') && markdown.includes('## Sources') && markdown.includes('### Harbour & Co') && markdown.includes('## Log') && markdown.indexOf('## Sources') < markdown.indexOf('## Log'), 'the case exports as one document: summary, sources, then the log', markdown.slice(0, 300));
check(markdown.includes('abababababababab') && markdown.includes('Username: harbourco'), 'with the evidence in it');
check(errors.length === 0, 'no errors in the page', errors.slice(0, 2).join(' | '));

await browser.close();
finish();
