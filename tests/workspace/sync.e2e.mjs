// Pages and notebooks online keep up with changes the live connection missed (a sleeping laptop, a dropped network, a
// frozen tab): when the window is seen again, they're asked for and shown. Runs useOnlineList in Chrome against a fake
// Supabase (tests/workspace/sync-harness.tsx) that can change rows without telling the live connection. It also checks
// that an edit the database refuses is said, that a change made here and not yet saved wins over a late one, and that
// asking what changed doesn't read our own saves back; and, with the database down (503 PGRST002), that the list says
// why, keeps trying, keeps what was made meanwhile and sends refused saves again by itself, and that an answer with no
// rows at all doesn't empty it. Needs a LiferOS dev server. Run: npm run test:workspace:sync
import fs from 'node:fs';
import { ORIGIN, check, finish, needs, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
await needs({ liferos: true });

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('sync'), { recursive: true, force: true }), profileDir('sync')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
await page.goto(`${ORIGIN}/tests/workspace/sync-harness.html`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
await page.waitForFunction(() => window.__ui?.status === 'ready', { timeout: 60_000 });

const titles = () => page.evaluate(() => Object.fromEntries(window.__ui.items.map((d) => [d.id, d.title])));
const dbTitle = (id) => page.evaluate((id) => window.__db.rows.get(id)?.data.title ?? null, id);
const reads = () => page.evaluate(() => [...window.__db.dataReads]);
const seen = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const until = async (test, ms = 4000) => {
  for (let i = 0; i < ms / 100; i++) {
    if (await test()) return true;
    await sleep(100);
  }
  return false;
};

let now = await titles();
check(now.a === 'Mine' && now.b === 'Shared', 'the list loads', JSON.stringify(now));
await sleep(300); // the connection comes up and asks once what it missed: nothing

// The change Nora made while this window's live connection wasn't delivering.
await page.evaluate(() => window.__db.silentPut({ id: 'b', ownerId: 'nora', title: 'Nora’s change' }));
await sleep(500);
check((await titles()).b === 'Shared', 'a change the live connection never delivered isn’t seen by itself (the problem)');
await seen();
check(await until(async () => (await titles()).b === 'Nora’s change'), 'it shows when the window is seen again');

// A change that arrives live is read once, and asking afterwards doesn't read it again.
const before = (await reads()).length;
await page.evaluate(() => window.__db.livePut({ id: 'b', ownerId: 'nora', title: 'Live change' }));
check(await until(async () => (await titles()).b === 'Live change'), 'a live change shows at once');
await seen();
await sleep(500);
check((await reads()).length === before, 'and asking what changed doesn’t read it again', `${(await reads()).length - before} extra reads`);

// A change made here is saved, its stamp is kept, and so asking doesn't read our own save.
await page.evaluate(() => window.__ui.edit('a', 'Edited here'));
check(await until(async () => (await dbTitle('a')) === 'Edited here', 5000), 'a change made here is saved');
const afterSave = (await reads()).length;
await seen();
await sleep(500);
check((await reads()).length === afterSave, 'and our own save isn’t read back', `${(await reads()).length - afterSave} extra reads`);

// Someone else's change while ours is waiting to be saved: ours goes up (last change wins, as before).
await page.evaluate(() => {
  window.__ui.edit('a', 'Typed here');
  window.__db.silentPut({ id: 'a', ownerId: 'me', title: 'Elsewhere' });
  window.dispatchEvent(new Event('focus'));
});
await sleep(1500);
check((await titles()).a === 'Typed here' && (await dbTitle('a')) === 'Typed here', 'a change made here and not saved yet isn’t undone by a late one', `${(await titles()).a} / ${await dbTitle('a')}`);

// Taken away elsewhere.
await page.evaluate(() => window.__db.silentDelete('b'));
await seen();
check(await until(async () => (await titles()).b === undefined), 'a page taken away elsewhere leaves the list');

// An edit the database leaves alone (a page shared to view only) is said, never shown as saved.
await page.evaluate(() => {
  window.__db.put({ id: 'c', ownerId: 'nora', title: 'Hers' });
  window.__db.refuse = true;
});
await seen();
check(await until(async () => (await titles()).c === 'Hers'), 'a page shared with us arrives');
await page.evaluate(() => window.__ui.edit('c', 'My try'));
check(await until(async () => (await page.evaluate(() => window.__errors.length)) > 0, 5000), 'an edit the database refuses is reported');
const said = await page.evaluate(() => window.__errors[0] ?? '');
check(/can’t change this/.test(said), 'in plain words', said);

// A sign-in that lapsed (reads answer no rows) doesn't empty the list when the window is seen again.
await page.evaluate(() => {
  window.__db.refuse = false;
  window.__db.blind = true;
});
const heldBlind = Object.keys(await titles()).length;
await seen();
await sleep(800);
check(Object.keys(await titles()).length === heldBlind && heldBlind > 1, 'an answer with no rows at all doesn’t empty the list', `${heldBlind} → ${Object.keys(await titles()).length}`);
await page.evaluate(() => (window.__db.blind = false));

// The database down (Supabase answering 503 PGRST002, 2026-11-27): the list says why and keeps trying, and is
// never shown empty as if there were nothing.
const down = await browser.newPage();
down.on('pageerror', (e) => pageErrors.push(String(e)));
await down.goto(`${ORIGIN}/tests/workspace/sync-harness.html?down=1`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
await down.waitForFunction(() => window.__ui?.status === 'error', { timeout: 30_000 });
const problem = await down.evaluate(() => window.__ui.problem ?? '');
check(/couldn’t be opened/.test(problem) && /isn’t answering/.test(problem), 'a list the database can’t give says it isn’t answering', problem);
check(!/latest LiferOS setup/.test(problem), 'and doesn’t send the owner to the setup (PGRST002 mentions the schema cache)', problem);
// Made here while it couldn't be opened.
await down.evaluate(() => window.__ui.add({ id: 'n', ownerId: 'me', title: 'Made while down' }));
await down.evaluate(() => (window.__db.down = false));
// It asks again by itself (5 s after the first try) and opens, keeping what was made meanwhile, and saves it.
const opened = await down
  .waitForFunction(() => window.__ui.status === 'ready', { timeout: 15_000 })
  .then(() => true)
  .catch(() => false);
check(opened, 'it opens by itself once the database answers again');
const after = await down.evaluate(() => Object.fromEntries(window.__ui.items.map((d) => [d.id, d.title])));
check(after.a && after.n === 'Made while down' && (await down.evaluate(() => window.__ui.problem)) === null, 'with its pages, and what was made meanwhile kept', JSON.stringify(after));
check(
  await until(async () => (await down.evaluate(() => window.__db.rows.get('n')?.data.title ?? null)) === 'Made while down', 5000),
  'what was made meanwhile is saved',
);

// A save refused while the database is down goes again by itself, and its message is taken down after.
await down.evaluate(() => {
  window.__db.down = true;
  window.__ui.edit('a', 'Saved later');
});
check(await until(async () => (await down.evaluate(() => window.__errors.length)) > 0, 5000), 'a save the database couldn’t take is said');
const saveSaid = await down.evaluate(() => window.__errors.at(-1) ?? '');
check(/isn’t answering/.test(saveSaid), 'in plain words', saveSaid);
await down.evaluate(() => (window.__db.down = false));
check(
  await until(async () => (await down.evaluate(() => window.__db.rows.get('a')?.data.title ?? null)) === 'Saved later', 20_000),
  'and goes again by itself once it answers, with no new edit',
);
check(await until(async () => (await down.evaluate(() => window.__over.includes(window.__errors.at(-1)))), 3000), 'and the message comes down');
check(pageErrors.length === 0, 'no errors in the page', pageErrors.slice(0, 2).join(' | '));

await browser.close();
finish();
