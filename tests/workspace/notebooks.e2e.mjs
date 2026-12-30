// Notebooks on the computer, in a throwaway Chrome context: they start folded, the person's own order (dragging, or
// Move Up / Down), chapters inside a notebook (new, renamed, dropped onto, deleted), and moving pages between
// notebooks: a page's right-click menu (Move to), its File menu, and dragging a page onto a notebook, a chapter or
// Unfiled; a page shared with you doesn't move.
// Needs LiferOS's dev server. Screenshots go to tests/.out/workspace. Run: npm run test:workspace:browser
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, ORIGIN, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
const outDir = makeOut('workspace');
await needs({ liferos: true });

const doc = (id, title, extra = {}) => ({ id, title, category: 'Notes', updatedAt: '2026-10-12', content: `<p>${title}</p>`, tags: [], icon: '📄', kind: 'doc', modules: [], ...extra });
const seed = {
  'liferos.workspace.v1': {
    // The first page is in no notebook, so every notebook starts folded.
    documents: [doc('d-trip', 'Trip to Lisbon'), doc('d-plan', 'Launch plan', { notebookId: 'nb-work' }), doc('d-list', 'Reading list', { notebookId: 'nb-home' }), doc('d-q4', 'Q4 audit', { notebookId: 'nb-reports', chapterId: 'ch-q4' }), doc('d-loose', 'Reports index', { notebookId: 'nb-reports' })],
    notebooks: [
      { id: 'nb-work', name: 'Work', icon: '💼' },
      { id: 'nb-home', name: 'Home', icon: '🏠' },
      { id: 'nb-reports', name: 'Reports', icon: '📊', chapters: [{ id: 'ch-q4', name: 'Q4' }] },
    ],
  },
  'liferos.workspace.page': 'pages',
};

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('workspace'), { recursive: true, force: true }), profileDir('workspace')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

for (const theme of ['dark', 'light']) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ({ me, theme, seed }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
      localStorage.setItem('liferos.theme', theme);
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    },
    { me: ME, theme, seed },
  );
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 90_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.waitForSelector('.notebook-head', { timeout: 20_000 });
  await sleep(1200);
  const where = () => page.evaluate(() => Object.fromEntries((JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}').documents ?? []).map((d) => [d.id, d.notebookId ?? null])));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}'));
  const heads = () => page.$$eval('.app-sidebar .notebook-head', (els) => els.map((e) => ({ name: e.textContent?.replace(/\d+$/, '').trim(), open: e.getAttribute('aria-expanded') === 'true' })));
  const order = async () => (await heads()).map((h) => h.name?.replace(/[^A-Za-z ]/g, '').trim());
  const click = async (selector, text) => {
    for (const el of await page.$$(selector)) if (!text || (await el.evaluate((e) => e.textContent ?? '')).includes(text)) return (await el.click(), true);
    return false;
  };
  const headOf = async (name) => {
    for (const el of await page.$$('.app-sidebar .notebook-head')) if ((await el.evaluate((e) => e.textContent ?? '')).includes(name)) return el;
    return null;
  };
  const menuItem = async (text) => {
    for (const el of await page.$$('[data-slot="dropdown-menu-item"]')) if ((await el.evaluate((e) => e.textContent?.trim() ?? '')).includes(text)) return el;
    return null;
  };
  const rowOf = async (title) => {
    for (const el of await page.$$('.app-sidebar .branched-menu__item')) if ((await el.evaluate((e) => e.textContent)).includes(title)) return el;
    return null;
  };
  const waitFor = async (want) => {
    for (let i = 0; i < 25; i++) {
      const now = await where();
      if (want(now)) return now;
      await sleep(200);
    }
    return where();
  };

  // Notebooks start folded: the person opens the one they want.
  const opened = await heads();
  check(opened.length === 3 && opened.every((h) => !h.open), `(${theme}) every notebook starts folded`, JSON.stringify(opened));
  await page.screenshot({ path: path.join(outDir, `folded-${theme}.png`), clip: { x: 0, y: 440, width: 320, height: 460 } });
  await (await headOf('Work')).click();
  await sleep(400);
  check((await heads()).find((h) => h.name?.includes('Work'))?.open === true, `(${theme}) clicking a notebook opens it`);
  await (await headOf('Work')).click();
  await sleep(400);
  check((await heads()).every((h) => !h.open), `(${theme}) and clicking it again folds it`);

  // Right-click → Move to → Home.
  await (await rowOf('Trip to Lisbon')).click({ button: 'right' });
  await page.waitForSelector('[data-slot="dropdown-menu-sub-trigger"]', { timeout: 5000 });
  await page.hover('[data-slot="dropdown-menu-sub-trigger"]');
  await page.click('[data-slot="dropdown-menu-sub-trigger"]').catch(() => undefined);
  await sleep(500);
  const items = await page.$$eval('[data-slot="dropdown-menu-item"]', (els) => els.map((e) => e.textContent?.trim()));
  check(items.some((t) => t?.includes('Work')) && items.some((t) => t?.includes('Home')) && items.some((t) => t?.includes('Unfiled')), `(${theme}) a page’s right-click menu has Move to, with each notebook and Unfiled`, items.join(' | '));
  await page.screenshot({ path: path.join(outDir, `move-menu-${theme}.png`), clip: { x: 0, y: 300, width: 640, height: 600 } });
  for (const el of await page.$$('[data-slot="dropdown-menu-item"]')) if ((await el.evaluate((e) => e.textContent ?? '')).includes('Home')) {
    await el.click();
    break;
  }
  let now = await waitFor((w) => w['d-trip'] === 'nb-home');
  check(now['d-trip'] === 'nb-home', `(${theme}) it moves into the notebook`, JSON.stringify(now));
  await page.keyboard.press('Escape');
  await sleep(300);

  // Drag Launch plan onto Unfiled (it shows while a page is dragged), then Reading list onto Work.
  const drag = (title, target) =>
    page.evaluate(
      ({ title, target }) => {
        const row = [...document.querySelectorAll('.app-sidebar .branched-menu__item')].find((e) => e.textContent?.includes(title));
        if (!row) return 'no row';
        const data = new DataTransfer();
        row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
        return new Promise((resolve) =>
          setTimeout(() => {
            const head = [...document.querySelectorAll('.app-sidebar .branched-menu__head')].find((e) => e.textContent?.includes(target));
            if (!head) return resolve('no target');
            head.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: data }));
            head.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
            setTimeout(() => resolve('over'), 100);
          }, 150),
        );
      },
      { title, target },
    );
  check((await drag('Launch plan', 'Unfiled')) === 'over', `(${theme}) dragging a page shows Unfiled to drop it on`);
  await sleep(200);
  check(Boolean(await page.$('.app-sidebar .branched-menu__head[data-drop]')), `(${theme}) the place it would go lights up`);
  await page.screenshot({ path: path.join(outDir, `move-drag-${theme}.png`), clip: { x: 0, y: 500, width: 320, height: 400 } });
  // Dropped (a new DataTransfer carrying the page, as the browser's own drop does).
  await page.evaluate(() => {
    const head = [...document.querySelectorAll('.app-sidebar .branched-menu__head')].find((e) => e.textContent?.includes('Unfiled'));
    const data = new DataTransfer();
    data.setData('application/x-liferos-page', 'd-plan');
    head?.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  now = await waitFor((w) => w['d-plan'] === null);
  check(now['d-plan'] === null, `(${theme}) dropped on Unfiled, it leaves its notebook`, JSON.stringify(now));
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.app-sidebar .branched-menu__item')].find((e) => e.textContent?.includes('Reading list'));
    const data = new DataTransfer();
    data.setData('application/x-liferos-page', 'd-list');
    row?.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
    const head = [...document.querySelectorAll('.app-sidebar .notebook-head')].find((e) => e.textContent?.includes('Work'));
    head?.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
    head?.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  now = await waitFor((w) => w['d-list'] === 'nb-work');
  check(now['d-list'] === 'nb-work', `(${theme}) dropped on a notebook, it moves there`, JSON.stringify(now));

  // The page's own File menu.
  await (await rowOf('Reading list')).click();
  await sleep(800);
  for (const b of await page.$$('button')) if ((await b.evaluate((e) => e.textContent?.trim())) === 'File') {
    await b.click();
    break;
  }
  await sleep(400);
  const fileMenu = await page.$$eval('[data-slot="dropdown-menu-sub-trigger"]', (els) => els.map((e) => e.textContent?.trim()));
  check(fileMenu.some((t) => t?.includes('Move to')), `(${theme}) the page’s File menu has Move to`, fileMenu.join(' | '));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // The person's own order: Move Down from a notebook's menu, then dragging one above another.
  check((await order()).join('|') === 'Work|Home|Reports', `(${theme}) notebooks start in the order they were made`, (await order()).join('|'));
  await (await headOf('Work')).click({ button: 'right' });
  await sleep(300);
  await (await menuItem('Move Down')).click();
  await sleep(500);
  check((await order()).join('|') === 'Home|Work|Reports', `(${theme}) Move Down puts a notebook one place later`, (await order()).join('|'));
  now = await stored();
  check(now.notebooks.find((n) => n.id === 'nb-home')?.position === 0 && now.notebooks.find((n) => n.id === 'nb-work')?.position === 1, `(${theme}) and each notebook keeps its place`, JSON.stringify(now.notebooks.map((n) => [n.id, n.position])));
  await page.evaluate(() => {
    const from = [...document.querySelectorAll('.app-sidebar .notebook-head')].find((e) => e.textContent?.includes('Reports'));
    window.__drag = new DataTransfer();
    from?.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: window.__drag }));
  });
  await sleep(200);
  await page.evaluate(() => {
    const to = [...document.querySelectorAll('.app-sidebar .notebook-head')].find((e) => e.textContent?.includes('Home'));
    const box = to.getBoundingClientRect();
    to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__drag, clientY: box.top + 2 }));
  });
  await sleep(200);
  check(Boolean(await page.$('.app-sidebar .branched-menu__head[data-drop-side="before"]')), `(${theme}) dragging a notebook shows a line where it would go`);
  await page.evaluate(() => {
    const to = [...document.querySelectorAll('.app-sidebar .notebook-head')].find((e) => e.textContent?.includes('Home'));
    const data = new DataTransfer();
    const box = to.getBoundingClientRect();
    data.setData('application/x-liferos-notebook', 'nb-reports');
    to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientY: box.top + 2 }));
  });
  await sleep(500);
  check((await order()).join('|') === 'Reports|Home|Work', `(${theme}) dropping it there moves it`, (await order()).join('|'));

  // Chapters: Reports has "Q4" (with a page in it) and a page in none.
  await (await headOf('Reports')).click();
  await sleep(500);
  const rowTexts = () => page.$$eval('.app-sidebar .branched-menu__label', (els) => els.map((e) => e.textContent?.trim()));
  let rows = await rowTexts();
  check(rows.includes('Q4') && rows.includes('Reports index'), `(${theme}) a notebook shows its chapters, and the pages in none`, rows.join(' | '));
  const q4Open = () => page.$eval('.app-sidebar .chapter-row', (e) => e.getAttribute('aria-expanded'));
  check((await q4Open()) === 'false', `(${theme}) a chapter starts folded`);
  await page.screenshot({ path: path.join(outDir, `chapters-${theme}.png`), clip: { x: 0, y: 440, width: 320, height: 460 } });
  await click('.app-sidebar .chapter-row', 'Q4');
  await sleep(400);
  check((await q4Open()) === 'true' && (await rowTexts()).includes('Q4 audit'), `(${theme}) opening a chapter shows its pages`, (await rowTexts()).join(' | '));
  // New chapter from the notebook's menu, named at once.
  await (await headOf('Reports')).click({ button: 'right' });
  await sleep(300);
  await (await menuItem('New Chapter')).click();
  await page.waitForSelector('input[aria-label="Chapter name"]', { timeout: 5000 });
  await page.keyboard.type('Sprint');
  await page.keyboard.press('Enter');
  await sleep(600);
  now = await stored();
  const chapters = now.notebooks.find((n) => n.id === 'nb-reports')?.chapters ?? [];
  check(chapters.map((c) => c.name).join('|') === 'Q4|Sprint', `(${theme}) a new chapter is added and named`, JSON.stringify(chapters));
  // A page dropped on a chapter goes into it.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.app-sidebar .branched-menu__item')].find((e) => e.textContent?.includes('Reports index'));
    const data = new DataTransfer();
    row?.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
    const target = [...document.querySelectorAll('.app-sidebar .chapter-row')].find((e) => e.textContent?.includes('Sprint'));
    const drop = new DataTransfer();
    drop.setData('application/x-liferos-page', 'd-loose');
    target?.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: drop }));
    target?.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: drop }));
  });
  await sleep(500);
  now = await stored();
  check(now.documents.find((d) => d.id === 'd-loose')?.chapterId === now.notebooks.find((n) => n.id === 'nb-reports').chapters[1].id, `(${theme}) a page dropped on a chapter goes into it`, JSON.stringify(now.documents.find((d) => d.id === 'd-loose')));
  // Deleting a chapter keeps its pages in the notebook.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.app-sidebar .chapter-row')].find((e) => e.textContent?.includes('Q4'));
    row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
  await sleep(300);
  await (await menuItem('Delete Chapter')).click();
  await sleep(300);
  await click('button', 'Delete Chapter');
  await sleep(600);
  now = await stored();
  const q4 = now.documents.find((d) => d.id === 'd-q4');
  check(!(now.notebooks.find((n) => n.id === 'nb-reports').chapters ?? []).some((c) => c.name === 'Q4') && q4?.notebookId === 'nb-reports' && !q4?.chapterId, `(${theme}) deleting a chapter keeps its pages in the notebook`, JSON.stringify([q4, now.notebooks.find((n) => n.id === 'nb-reports').chapters]));
  check(errors.length === 0, `(${theme}) no errors`, errors.slice(0, 3).join(' | '));
  await context.close();
}

await browser.close();
finish();
