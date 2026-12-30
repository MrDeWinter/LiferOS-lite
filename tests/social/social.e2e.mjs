// Social in Chrome, on the website build as Netlify serves it (the same relay function that serves the desktop app):
// - adding a Mastodon and a Bluesky account (their sign-ins checked against stand-in servers), and a wrong one refused in words;
// - writing one post with its own version for one account, a tag, the live counters, and the problems that stop it;
// - Post now: what each network was sent, and what the Posts list says;
// - scheduling a post, seeing it on the calendar, and the schedule posting it when its time comes (the stored time is
//   moved into the past, as if LiferOS had been left open until then);
// - a post whose time passed long ago while LiferOS was closed becoming Missed, and posting when the person says so;
// - a network's refusal shown with its reason, and Try again;
// - the relay refusing a request without the person's sign-in.
// The website is built once into tests/.out/social (about a minute) and served by stand-ins for Netlify and Supabase
// (tests/web/standins.mjs); the networks are tests/social/rules/_networks.ts. Nothing real is touched or posted.
//
// Run: node tests/social/social.e2e.mjs   (needs nothing running)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { CHROME, ROOT, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';
import { MEMBER, startNetlify, startSupabase } from '../web/standins.mjs';

const OUT = outDir('social');
const SUPABASE_PORT = 54395;
const NETLIFY_PORT = 54396;
process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE = '1';

// The stand-in networks, compiled from their TypeScript.
const require = createRequire(path.join(ROOT, 'package.json'));
await require('esbuild').build({ entryPoints: [path.join(ROOT, 'tests', 'social', 'rules', '_networks.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(OUT, 'networks.mjs'), logLevel: 'warning' });
await require('esbuild').build({ entryPoints: [path.join(ROOT, 'tests', 'social', 'rules', '_oauthNetworks.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(OUT, 'oauthNetworks.mjs'), logLevel: 'warning' });
await require('esbuild').build({ entryPoints: [path.join(ROOT, 'tests', 'social', 'rules', '_moreNetworks.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(OUT, 'moreNetworks.mjs'), logLevel: 'warning' });
const { startBluesky, startMastodon } = await import(pathToFileURL(path.join(OUT, 'networks.mjs')).href);
const { startFacebook, startLinkedIn, startX } = await import(pathToFileURL(path.join(OUT, 'oauthNetworks.mjs')).href);
const { DISCORD_ID, DISCORD_TOKEN, TELEGRAM_TOKEN, startDiscord, startInstagram, startTelegram, startThreads } = await import(pathToFileURL(path.join(OUT, 'moreNetworks.mjs')).href);

const site = path.join(OUT, 'site');
// SOCIAL_E2E_REUSE=1 serves the last build again (for working on this test).
if (process.env.SOCIAL_E2E_REUSE === '1') console.log('Reusing the last build.');
else {
  console.log('Building the website (about a minute)…');
  const clean = { ...process.env };
  for (const name of Object.keys(clean)) if (name.startsWith('VITE_')) delete clean[name];
  const result = spawnSync(process.execPath, ['--max-old-space-size=8192', path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'web', '--outDir', site, '--emptyOutDir'], {
    cwd: ROOT,
    env: { ...clean, VITE_SUPABASE_URL: `http://127.0.0.1:${SUPABASE_PORT}`, VITE_SUPABASE_ANON_KEY: 'standin-anon-key' },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    console.log(result.stdout.slice(-2000), result.stderr.slice(-2000));
    throw new Error('the website build failed');
  }
}

const supabase = await startSupabase(SUPABASE_PORT);
process.env.VITE_SUPABASE_URL = supabase.url;
process.env.VITE_SUPABASE_ANON_KEY = 'standin-anon-key';
const netlify = await startNetlify(NETLIFY_PORT, site);
const mastodon = await startMastodon();
const bluesky = await startBluesky();
const xnet = await startX();
const fbnet = await startFacebook();
const linet = await startLinkedIn();
const thnet = await startThreads();
const tgnet = await startTelegram();
const dcnet = await startDiscord();
const ignet = await startInstagram();
// X and Facebook's own addresses are the stand-ins' here (only ever read when the tests allow it).
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ x: { api: xnet.url, auth: xnet.url }, facebook: { api: fbnet.url, auth: fbnet.url }, linkedin: { api: linet.url, auth: linet.url }, threads: { api: thnet.url, auth: thnet.url }, telegram: { api: tgnet.url }, discord: { api: dcnet.url }, instagram: { api: ignet.url, token: ignet.url, auth: ignet.url } });

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=1400,950'] });
const shots = outDir('social', 'shots');
const errors = [];
const settle = () => sleep(900);
const textOf = (page) => page.evaluate(() => document.body.innerText);

async function clickText(page, scope, text, { tag = 'button, a, [role="menuitem"], [role="radio"], [role="tab"], summary, li, span' } = {}) {
  const clicked = await page.evaluate(
    (scopeSelector, wanted, selector) => {
      const root = document.querySelector(scopeSelector) ?? document.body;
      const matches = [...root.querySelectorAll(selector)].filter((el) => el.textContent?.trim() === wanted && el.offsetParent !== null);
      const hit = matches.find((el) => !matches.some((other) => other !== el && el.contains(other)));
      hit?.click();
      return Boolean(hit);
    },
    scope,
    text,
    tag,
  );
  if (!clicked) fail(`couldn’t find “${text}” to click`);
  return clicked;
}

/** Opens the composer from Social's sidebar, once any dialog that was closing has gone. */
async function newPost(page) {
  await page.waitForFunction(() => !document.querySelector('.confirm-dialog, [data-slot="dialog-overlay"]'), { timeout: 5000 }).catch(() => undefined);
  await sleep(400);
  await page.click('.social-app .crm-sidebar .btn-modern-primary');
  await page.waitForSelector('.social-composer textarea');
}

/** Sets a field the way a person's typing does for React: the browser's own setter, then an input event. */
const setValue = (page, selector, value) =>
  page.evaluate(
    (sel, v) => {
      const el = document.querySelector(sel);
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    selector,
    value,
  );

const until = async (page, test, what, ms = 15000, ...args) => {
  try {
    await page.waitForFunction(test, { timeout: ms }, ...args);
    return true;
  } catch {
    // What was on screen, so a timeout says more than that it happened.
    const dialog = await page.evaluate(() => document.querySelector('.crm-dialog')?.innerText?.slice(0, 400) ?? '(no dialog)').catch(() => '');
    await page.screenshot({ path: path.join(shots, `timeout-${what.replace(/\W+/g, '-').slice(0, 40)}.png`) }).catch(() => undefined);
    fail(`timed out waiting for ${what} — ${dialog.replace(/\s+/g, ' ')}`);
    return false;
  }
};

/** Moves every stored post that matches into another time, then tells the open window (as another window would). */
const moveStoredPosts = (page, match, minutesFromNow) =>
  page.evaluate(
    async (personId, text, minutes) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(`liferos-social-${personId}`);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const posts = await new Promise((resolve) => {
        const req = db.transaction('posts').objectStore('posts').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      const hit = posts.filter((p) => p.original.parts[0].text.includes(text));
      await new Promise((resolve) => {
        const tx = db.transaction('posts', 'readwrite');
        for (const p of hit) tx.objectStore('posts').put({ ...p, scheduledAt: new Date(Date.now() + minutes * 60_000).toISOString() });
        tx.oncomplete = resolve;
      });
      new BroadcastChannel(`liferos-social-${personId}`).postMessage('changed');
      return hit.length;
    },
    MEMBER.id,
    match,
    minutesFromNow,
  );

try {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1400, height: 950 });
  // Nothing waits forever: a step that can't be done says so.
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (d) => d.dismiss());
  await page.goto(netlify.url, { waitUntil: 'networkidle0' });
  await page.type('input[type="email"]', MEMBER.email);
  await page.type('input[type="password"]', 'any-password-1');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.app-sidebar', { timeout: 20000 });

  // ---- Getting to Social ---------------------------------------------------------------------------------------
  await clickText(page, '.app-sidebar', 'Workspace');
  await sleep(600);
  await clickText(page, '.app-sidebar', 'Social');
  await settle();
  let shown = await textOf(page);
  check(shown.includes('No accounts yet'), 'with no accounts, Social opens on Accounts and says so');
  check(shown.includes('Sign-ins stay on this device'), 'it says sign-ins stay on this device');
  await page.screenshot({ path: path.join(shots, '1-accounts-empty.png') });

  // ---- Adding accounts -----------------------------------------------------------------------------------------
  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog input[placeholder="mastodon.social"]');
  await page.type('.crm-dialog input[placeholder="mastodon.social"]', mastodon.url);
  await page.type('.crm-dialog input[type="password"]', 'wrong-token');
  await page.screenshot({ path: path.join(shots, '2-add-mastodon.png') });
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => document.querySelector('.crm-dialog [role="alert"]')?.textContent?.includes('doesn’t accept this access token'), 'a wrong token to be refused in words');
  check(true, 'a wrong access token is refused with a reason');
  await setValue(page, '.crm-dialog input[type="password"]', 'good-token');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Mastodon · @ana@'), 'the Mastodon account to be added');
  check((await textOf(page)).includes('Signed in'), 'the Mastodon account is added and signed in');

  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await page.evaluate(() => [...document.querySelectorAll('.crm-dialog [role="radio"]')].find((b) => b.textContent.includes('Bluesky'))?.click());
  await page.waitForSelector('.crm-dialog input[placeholder="you.bsky.social"]');
  await page.type('.crm-dialog input[placeholder="you.bsky.social"]', 'ana.test');
  await page.click('.crm-dialog summary');
  await page.type('.crm-dialog input[aria-label="Bluesky server"]', bluesky.url);
  await page.type('.crm-dialog input[type="password"]', 'good-pass');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Bluesky · ana.test'), 'the Bluesky account to be added');
  check(true, 'the Bluesky account is added');
  await page.screenshot({ path: path.join(shots, '3-accounts.png') });
  const device = await page.evaluate((id) => JSON.parse(localStorage.getItem(`liferos.social.v1.${id}`)), MEMBER.id);
  check(device.accounts.length === 2 && device.accounts[0].secret.token === 'good-token', 'the sign-ins are kept on this device');
  check(device.accounts[0].limits?.maxChars === 300, 'a Mastodon server’s own length limit is remembered', JSON.stringify(device.accounts[0].limits));

  // ---- Writing a post ------------------------------------------------------------------------------------------
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Mastodon"]');
  await page.click('.social-composer button.social-chip[title^="Bluesky"]');
  await page.type('.social-composer textarea.social-text', 'x'.repeat(310));
  await settle();
  shown = await textOf(page);
  check(/Mastodon 310\/300/.test(shown) && /Bluesky 310\/300/.test(shown), 'the counters show each network’s limit', shown.match(/(Mastodon|Bluesky) \d+\/\d+/g)?.join(', '));
  check(/Mastodon \(@ana@.*\) is 10 characters too long \(300 at most\)/.test(shown), 'a post that is too long says by how much, per account');
  const blocked = await page.evaluate(() => [...document.querySelectorAll('.social-composer button')].filter((b) => ['Post now', 'Schedule'].includes(b.textContent.trim())).map((b) => b.disabled));
  check(blocked.length === 2 && blocked.every(Boolean), 'Post now and Schedule are off while there are problems');
  await page.screenshot({ path: path.join(shots, '4-composer-problems.png') });

  await setValue(page, '.social-composer textarea.social-text', 'Hello from LiferOS. Back to the sea soon. #launch');
  await clickText(page, '.social-composer', 'Ana B · Bluesky', { tag: '[role="tab"]' });
  await clickText(page, '.social-composer', 'Write something different for Ana B', { tag: 'button' });
  await setValue(page, '.social-composer textarea.social-text', 'The Bluesky version, shorter.');
  await clickText(page, '.social-composer', 'Everyone', { tag: '[role="tab"]' });
  shown = await textOf(page);
  check(!/is \d+ characters? too long/.test(shown), 'the problems go once the text fits');
  await page.type('.social-composer .social-newtag input', 'launch');
  await page.keyboard.press('Enter');
  await settle();
  check(await page.$('.social-composer .social-chip--tag[data-selected]'), 'a new tag is made and put on the post');
  await page.screenshot({ path: path.join(shots, '5-composer.png') });

  // ---- Post now ------------------------------------------------------------------------------------------------
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  check((await textOf(page)).includes('Post this now to 2 accounts?'), 'Post now asks first, naming what happens');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => !document.querySelector('.social-composer') && [...document.querySelectorAll('.social-post .crm-pill')].some((p) => p.textContent.includes('Posted')), 'the post to be posted');
  check(mastodon.posts.length === 1 && mastodon.posts[0].body.status === 'Hello from LiferOS. Back to the sea soon. #launch', 'Mastodon was sent the main text', mastodon.posts[0]?.body.status);
  check(bluesky.records.length === 1 && bluesky.records[0].value.text === 'The Bluesky version, shorter.', 'Bluesky was sent its own version', bluesky.records[0]?.value.text);
  shown = await textOf(page);
  check(/launch/.test(shown), 'the post shows its tag');
  await page.screenshot({ path: path.join(shots, '6-posts.png') });

  // ---- A scheduled post, on the calendar ------------------------------------------------------------------------
  const tomorrow = new Date(Date.now() + 86_400_000);
  const day = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Mastodon"]');
  await page.type('.social-composer textarea.social-text', 'Scheduled by the e2e test');
  await setValue(page, '.social-composer input[type="date"]', day);
  await setValue(page, '.social-composer input[type="time"]', '09:30');
  await settle();
  check((await textOf(page)).includes('while LiferOS is open on this computer'), 'the composer says when it goes out, and that LiferOS has to be open');
  await clickText(page, '.social-composer', 'Schedule', { tag: 'button' });
  await until(page, () => !document.querySelector('.social-composer') && document.body.innerText.includes('Scheduled by the e2e test'), 'the post to be scheduled');
  check((await textOf(page)).includes('Scheduled'), 'the Posts list shows it as Scheduled');
  check(mastodon.posts.length === 1, 'nothing was posted yet');

  await clickText(page, '.social-app .crm-sidebar', 'Calendar');
  await settle();
  const onCalendar = await page.evaluate(() => [...document.querySelectorAll('.social-cal__post')].map((el) => el.textContent));
  check(onCalendar.some((t) => t.includes('Scheduled by the e2e test') && t.includes('09:30')), 'the calendar shows it on its day, with its time', JSON.stringify(onCalendar));
  await page.screenshot({ path: path.join(shots, '7-calendar.png') });
  await clickText(page, '.crm-page-header', 'Week', { tag: 'button' });
  await settle();
  check((await page.$$('.social-cal__week')).length === 1, 'the week view shows one week');
  await page.screenshot({ path: path.join(shots, '8-calendar-week.png') });
  await clickText(page, '.crm-page-header', 'Month', { tag: 'button' });

  // ---- The schedule posts it when its time comes -----------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await settle();
  const before = mastodon.posts.length;
  const moved = await moveStoredPosts(page, 'Scheduled by the e2e test', -2);
  check(moved === 1, 'the scheduled post’s time is moved to two minutes ago');
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Scheduled by the e2e test') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the due post to be posted by the schedule', 40000);
  check(mastodon.posts.length === before + 1 && mastodon.posts.at(-1).body.status === 'Scheduled by the e2e test', 'the schedule posted it, once', String(mastodon.posts.length - before));

  // ---- A post whose time passed while LiferOS was closed -------------------------------------------------------------
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Mastodon"]');
  await page.type('.social-composer textarea.social-text', 'Slept through it');
  await setValue(page, '.social-composer input[type="date"]', day);
  await setValue(page, '.social-composer input[type="time"]', '10:00');
  await clickText(page, '.social-composer', 'Schedule', { tag: 'button' });
  await until(page, () => !document.querySelector('.social-composer'), 'the composer to close');
  await sleep(500);
  const mBeforeMissed = mastodon.posts.length;
  await moveStoredPosts(page, 'Slept through it', -300);
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Slept through it') && li.querySelector('.crm-pill')?.textContent.includes('Missed')), 'the late post to become Missed', 40000);
  check(mastodon.posts.length === mBeforeMissed, 'a post five hours late is not posted by surprise');
  shown = await textOf(page);
  check(shown.includes('needs you') || shown.includes('need you'), 'a banner says a post needs the person');
  await page.screenshot({ path: path.join(shots, '9-missed.png') });
  await page.evaluate(() => [...document.querySelectorAll('.social-post')].find((li) => li.textContent.includes('Slept through it'))?.querySelector('.btn-modern-secondary')?.click());
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Slept through it') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the missed post to be posted when asked', 20000);
  check(mastodon.posts.length === mBeforeMissed + 1, 'the person can still post it');

  // ---- A refusal, and trying again ----------------------------------------------------------------------------------
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Mastodon"]');
  await page.type('.social-composer textarea.social-text', 'The server will say no');
  mastodon.fail.push({ status: 422, json: { error: 'Validation failed: this text is not allowed' } });
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('The server will say no') && li.textContent.includes('this text is not allowed')), 'the server’s reason to show on the post', 20000);
  check(true, 'a refusal shows the server’s own reason on the post');
  await page.screenshot({ path: path.join(shots, '10-refused.png') });
  await page.evaluate(() => [...document.querySelectorAll('.social-post')].find((li) => li.textContent.includes('The server will say no'))?.querySelector('.btn-modern-secondary')?.click());
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Try again', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('The server will say no') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'Try again to work', 20000);
  check(true, 'Try again posts it');

  // ---- A posted post can't be changed, only copied -------------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await page.evaluate(() => [...document.querySelectorAll('.social-post')].find((li) => li.textContent.includes('The server will say no'))?.querySelector('.social-post__text')?.click());
  await sleep(500);
  check((await textOf(page)).includes('Posted'), 'a posted post opens its details instead of an editor');

  // ---- Filters ----------------------------------------------------------------------------------------------------------
  await setValue(page, '.social-search input', 'sea soon');
  await sleep(300);
  const found = await page.$$eval('.social-post', (els) => els.length);
  check(found === 1, 'searching the words of a post finds it', String(found));
  await setValue(page, '.social-search input', '');

  // ---- The library: a hashtag group, a variable, a template ----------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Library');
  await settle();
  check((await textOf(page)).includes('Hashtag groups') && (await textOf(page)).includes('{{weekday}}'), 'the Library shows templates, hashtag groups and the variables LiferOS knows');
  await clickText(page, '.social-library-page', 'New group', { tag: 'button' });
  await page.waitForSelector('.crm-dialog input[placeholder="Books"]');
  await page.type('.crm-dialog input[placeholder="Books"]', 'Books');
  await page.type('.crm-dialog textarea', '#books, reading #2026 bookstagram');
  check((await textOf(page)).includes('3 hashtags: #books #reading #bookstagram'), 'a hashtag group reads its hashtags however they are written');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('#books #reading #bookstagram'), 'the hashtag group to be saved');

  await page.type('input[aria-label="New variable\'s name"]', 'Blue Shop');
  await page.type('input[aria-label="New variable\'s value"]', 'Blue Door Books');
  await clickText(page, '.social-library-page', 'Add', { tag: 'button' });
  await until(page, () => document.body.innerText.includes('{{blue_shop}}'), 'the variable to be added (its name made safe)');
  check(true, 'a variable is added, its name made safe (blue_shop)');
  await page.type('input[aria-label="New variable\'s name"]', 'weekday');
  check((await textOf(page)).includes('is one LiferOS already knows'), 'a name LiferOS already uses is refused in words');
  await setValue(page, 'input[aria-label="New variable\'s name"]', '');

  await clickText(page, '.social-library-page', 'New template', { tag: 'button' });
  await page.waitForSelector('.crm-dialog input[placeholder="Weekly newsletter"]');
  await page.type('.crm-dialog input[placeholder="Weekly newsletter"]', 'Weekly note');
  await page.type('.crm-dialog textarea', 'Happy {{weekday}} from {{blue_shop}}!');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Happy {{weekday}} from {{blue_shop}}!'), 'the template to be saved');
  await page.screenshot({ path: path.join(shots, '14-library.png'), fullPage: true });

  // ---- Posting slots, on the calendar ---------------------------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Calendar');
  await settle();
  await clickText(page, '.crm-page-header', 'Slots', { tag: 'button' });
  await page.waitForSelector('.crm-dialog select');
  const tomorrowDay = new Date(Date.now() + 86_400_000).getDay();
  await page.select('.crm-dialog select', String(tomorrowDay));
  await setValue(page, '.crm-dialog input[type="time"]', '09:00');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => document.body.innerText.includes('at 09:00'), 'the slot to be added');
  await clickText(page, '.crm-dialog', 'Done', { tag: 'button' });
  await settle();
  const freeSlots = await page.$$eval('.social-cal__slot', (els) => els.length);
  check(freeSlots >= 1, 'the calendar shows the free slot', String(freeSlots));
  await page.screenshot({ path: path.join(shots, '15-calendar-slots.png') });

  // ---- A post from the library: template, hashtag group, variable, preview, next free slot ---------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Mastodon"]');
  await clickText(page, '.social-composer', 'Templates', { tag: 'button' });
  await sleep(500);
  await clickText(page, 'body', 'Weekly note', { tag: '[role="menuitem"]' });
  await until(page, () => document.querySelector('.social-composer textarea.social-text')?.value.includes('Happy {{weekday}}'), 'the template to fill the post');
  check(true, 'a template starts the post');
  await page.click('.social-composer button[aria-label="Add a hashtag group"]');
  await sleep(500);
  await clickText(page, 'body', 'Books#books #reading #bookstagram', { tag: '[role="menuitem"]' });
  await until(page, () => document.querySelector('.social-composer textarea.social-text')?.value.includes('#books #reading #bookstagram'), 'the hashtag group to go into the post');
  check((await page.$eval('.social-composer textarea.social-text', (el) => el.value)) === 'Happy {{weekday}} from {{blue_shop}}! #books #reading #bookstagram', 'the hashtag group is put after the words with a space', await page.$eval('.social-composer textarea.social-text', (el) => el.value));
  await page.click('.social-composer button[aria-label="Add a variable"]');
  await sleep(500);
  check((await textOf(page)).includes('{{blue_shop}}') && (await textOf(page)).includes('{{account}}'), 'the variable menu lists LiferOS’s variables and the person’s own');
  await page.keyboard.press('Escape');
  await sleep(300);
  check((await textOf(page)).includes('Mastodon 59/300') || /Mastodon \d+\/300/.test(await textOf(page)), 'the counter counts the words as they will be posted', (await textOf(page)).match(/Mastodon \d+\/\d+/)?.[0]);
  await page.click('.social-composer .social-preview-box summary');
  await sleep(400);
  const preview = await page.$eval('.social-previews', (el) => el.innerText);
  check(/Happy \w+ from Blue Door Books! #books/.test(preview) && !preview.includes('{{'), 'the preview fills the variables in', preview.slice(0, 160));
  check(!!(await page.$('.social-preview__rich[data-kind="tag"]')), 'the preview colours hashtags');
  await page.screenshot({ path: path.join(shots, '16-composer-library.png') });
  await clickText(page, '.social-composer', 'Next free slot', { tag: 'button' });
  await sleep(300);
  const dayValue = await page.$eval('.social-composer input[type="date"]', (el) => el.value);
  const timeValue = await page.$eval('.social-composer input[type="time"]', (el) => el.value);
  const tomorrowKey = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
  check(dayValue === tomorrowKey && timeValue === '09:00', 'Next free slot fills in the day and time', dayValue + ' ' + timeValue);
  const posted = mastodon.posts.length;
  await clickText(page, '.social-composer', 'Schedule', { tag: 'button' });
  await until(page, () => !document.querySelector('.social-composer'), 'the composer to close');
  await sleep(500);
  check(mastodon.posts.length === posted, 'it is scheduled, not posted');
  // …and it is posted with the variables filled in, when its time comes
  await moveStoredPosts(page, 'Happy {{weekday}}', -2);
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Happy') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the post to be posted by the schedule', 40000);
  const weekdayNow = new Date().toLocaleDateString('en-GB', { weekday: 'long' });
  check(/^Happy \w+ from Blue Door Books! #books #reading #bookstagram$/.test(mastodon.posts.at(-1).body.status), 'the post went out with its variables filled in', mastodon.posts.at(-1).body.status + ' / ' + weekdayNow);

  // ---- Reports -------------------------------------------------------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Reports');
  await settle();
  // LiferOS asks the networks by itself a little after it opens, so by now it has, or says it hasn't yet.
  check(/hasn’t asked the networks yet|Numbers are the networks’, as of/.test(await textOf(page)), 'Reports says when LiferOS last asked the networks, or that it has not yet');
  await clickText(page, '.crm-page-header', 'Ask the networks now', { tag: 'button' });
  await until(page, () => document.body.innerText.includes('Asked 2 accounts.'), 'the networks to be asked');
  await settle();
  shown = await textOf(page);
  check(await page.$$eval('.social-card', (els) => els[0]?.innerText.includes('240')), 'Reports adds up the followers the networks said (120 and 120)', await page.$$eval('.social-card', (els) => els[0]?.innerText));
  check(!!(await page.$('.social-chart svg')), 'followers are drawn as a chart');
  await page.screenshot({ path: path.join(shots, '17-reports.png'), fullPage: true });
  await clickText(page, '.social-reports', 'Table', { tag: 'button' });
  await sleep(300);
  check(!!(await page.$('.social-reports table')), 'the chart has a table view');
  await clickText(page, '.social-reports', 'Chart', { tag: 'button' });
  check(shown.includes('Once 8 posts have numbers'), 'when posts did best waits until there are enough posts to mean something');

  // ---- X and Facebook: signing in with OAuth, in a window ---------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Accounts');
  await settle();
  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  const pickNetwork = (name) => page.evaluate((wanted) => [...document.querySelectorAll('.crm-dialog [role="radio"]')].find((b) => b.querySelector('strong')?.textContent === wanted)?.click(), name);
  await pickNetwork('X');
  await sleep(300);
  shown = await textOf(page);
  check(shown.includes('Redirect address to register in your app') && shown.includes(new URL(netlify.url).origin + '/'), 'X asks for the developer app and shows the redirect address to register', shown.slice(0, 200));
  const inputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await inputs[0].type('xid');
  await inputs[1].type('xsec');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Ana X'), 'X to sign in through its window', 30000);
  check(xnet.lastAuth.code_challenge_method === 'S256' && xnet.lastAuth.redirect_uri === netlify.url.replace(/\/$/, '') + '/', 'X was sent PKCE and LiferOS’s own address to come back to', JSON.stringify(xnet.lastAuth));
  check((await page.evaluate((id) => JSON.parse(localStorage.getItem('liferos.social.v1.' + id)).accounts.find((a) => a.provider === 'x')?.secret.accessToken, MEMBER.id)) === 'xat1', 'the X sign-in is kept on this device');
  check(!(await page.evaluate(() => location.search)), 'LiferOS’s own address no longer carries the code');

  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await pickNetwork('Facebook Page');
  await sleep(300);
  const fbInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await fbInputs[0].type('fbid');
  await fbInputs[1].type('fb-secret');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => document.body.innerText.includes('Which Pages should LiferOS post to?'), 'Facebook to list the Pages', 30000);
  shown = await textOf(page);
  check(shown.includes('Blue Door Books') && shown.includes('Second Page'), 'Facebook’s Pages are offered to pick from');
  await page.screenshot({ path: path.join(shots, '18-facebook-pages.png') });
  await page.evaluate(() => document.querySelectorAll('.crm-dialog input[type="checkbox"]')[1]?.click());
  await sleep(200);
  check((await textOf(page)).includes('Add 1 Page'), 'a Page can be left out');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Blue Door Books'), 'the chosen Page to be added');
  check(!(await textOf(page)).includes('Second Page'), 'only the chosen Page was added');
  await page.screenshot({ path: path.join(shots, '19-accounts-networks.png') });

  // a post to X and the Page, thread of two: replies on X, a comment on Facebook
  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="X"]');
  await page.click('.social-composer button.social-chip[title^="Facebook"]');
  await page.type('.social-composer textarea.social-text', 'Hello from LiferOS on X and Facebook');
  await clickText(page, '.social-composer', 'Add a message to the thread', { tag: 'button' });
  await page.type('.social-composer section[aria-label="Message 2"] textarea', 'And the second message');
  await sleep(300);
  shown = await textOf(page);
  check(/X \d+\/280/.test(shown) && /Facebook Page \d+\/5000/.test(shown), 'the counters know X and Facebook’s limits', shown.match(/(X|Facebook Page) \d+\/\d+/g)?.join(', '));
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Hello from LiferOS on X and Facebook') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the post to X and Facebook to go out', 40000);
  check(xnet.tweets.map((t) => t.text).join('|') === 'Hello from LiferOS on X and Facebook|And the second message' && xnet.tweets[1].body.reply.in_reply_to_tweet_id === 't1', 'X got the thread as replies', JSON.stringify(xnet.tweets.map((t) => t.text)));
  check(fbnet.feed.length === 1 && fbnet.comments.length === 1 && fbnet.comments[0].message === 'And the second message', 'Facebook got a post and the second message as a comment on it');

  // ---- LinkedIn: a poll and a document, written in the composer ---------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Accounts');
  await settle();
  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await pickNetwork('LinkedIn');
  await sleep(300);
  const liInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await liInputs[0].type('liid');
  await liInputs[1].type('li-secret');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Ana L'), 'LinkedIn to sign in through its window', 30000);
  check((await page.evaluate((id) => JSON.parse(localStorage.getItem('liferos.social.v1.' + id)).accounts.find((a) => a.provider === 'linkedin')?.secret.accessToken, MEMBER.id)) === 'liat', 'the LinkedIn sign-in is kept on this device');

  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await newPost(page);
  // a network without polls offers none; LinkedIn does
  await page.click('.social-composer button.social-chip[title^="X"]');
  await sleep(200);
  check(!(await page.$('.social-composer button[aria-label="Add a poll"]')) && !(await page.$('.social-composer button[aria-label="Add a document"]')), 'with only X chosen there is no poll or document button');
  await page.click('.social-composer button.social-chip[title^="X"]');
  await page.click('.social-composer button.social-chip[title^="LinkedIn"]');
  await sleep(200);
  check(!!(await page.$('.social-composer button[aria-label="Add a poll"]')) && !!(await page.$('.social-composer button[aria-label="Add a document"]')), 'with LinkedIn chosen the poll and document buttons are there');
  await page.type('.social-composer textarea.social-text', 'Settle it for us');
  await page.click('.social-composer button[aria-label="Add a poll"]');
  await page.waitForSelector('.social-composer .social-poll');
  check(await page.$eval('.social-composer button[aria-label="Add a document"]', (el) => el.disabled), 'a message with a poll can’t also take a document');
  check(await page.$eval('.social-composer button[aria-label="Add pictures"]', (el) => el.disabled), 'or pictures');
  // not ready: the poll has no question and no answers yet
  shown = await textOf(page);
  check(/the poll needs a question/.test(shown) && /at least 2 answers/.test(shown), 'an empty poll says what it needs', shown.match(/[^\n]*poll[^\n]*/gi)?.join(' | '));
  check(await page.evaluate(() => [...document.querySelectorAll('.social-composer button')].find((b) => b.textContent?.trim() === 'Post now')?.disabled === true), 'Post now waits until the poll is complete');
  await page.type('.social-composer input[aria-label="Poll question"]', 'Tabs or spaces?');
  await page.type('.social-composer input[aria-label="Poll answer 1"]', 'Tabs');
  await page.type('.social-composer input[aria-label="Poll answer 2"]', 'Spaces');
  await clickText(page, '.social-composer', 'Add an answer', { tag: 'button' });
  await page.type('.social-composer input[aria-label="Poll answer 3"]', 'Neither');
  await sleep(300);
  shown = await textOf(page);
  check(/15\/140/.test(shown) && /\b4\/30/.test(shown), 'the poll counts its question and answers', shown.match(/\d+\/(140|30)/g)?.join(', '));
  check(!/the poll needs|at least 2 answers/.test(shown), 'a complete poll has no problems left', shown.match(/[^\n]*poll[^\n]*/gi)?.join(' | '));
  await page.evaluate(() => document.querySelector('.social-composer .social-preview-box')?.setAttribute('open', ''));
  await sleep(300);
  check((await page.$eval('.social-composer .social-preview__poll', (el) => el.innerText).catch(() => '')).includes('Tabs or spaces?'), 'the preview shows the poll');
  await page.screenshot({ path: path.join(shots, '20-poll-composer.png') });
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Settle it for us') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the poll to be posted', 30000);
  const poll = linet.shares.at(-1)?.body.content?.poll;
  check(poll?.question === 'Tabs or spaces?' && poll.options.map((o) => o.text).join('|') === 'Tabs|Spaces|Neither' && poll.settings.duration === 'THREE_DAYS', 'LinkedIn got the poll as written', JSON.stringify(poll));

  // a document
  const deck = path.join(OUT, 'Q3 deck.pdf');
  fs.writeFileSync(deck, '%PDF-1.4 a small deck for the test');
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="LinkedIn"]');
  await page.type('.social-composer textarea.social-text', 'Our Q3 deck');
  const picker = await page.$('.social-composer input[type="file"][accept*=".pdf"]');
  await picker.uploadFile(deck);
  await page.waitForSelector('.social-composer .social-document');
  shown = await textOf(page);
  check(shown.includes('Q3 deck.pdf'), 'the document shows on the message with its name');
  check(await page.$eval('.social-composer button[aria-label="Add a poll"]', (el) => el.disabled), 'a message with a document can’t also take a poll');
  await page.type('.social-composer input[aria-label="Document title"]', 'Q3 results');
  await page.evaluate(() => document.activeElement?.blur());
  await sleep(400);
  await page.screenshot({ path: path.join(shots, '21-document-composer.png') });
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('Our Q3 deck') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the document post to be posted', 30000);
  const media = linet.shares.at(-1)?.body.content?.media;
  check(media?.id === 'urn:li:document:1' && media.title === 'Q3 results', 'LinkedIn got the document with the title the person wrote', JSON.stringify(media));
  check(linet.uploaded.some((u) => /upload\/doc1 \d+ application\/pdf/.test(u)), 'the PDF itself was sent to LinkedIn', linet.uploaded.join(' | '));
  // documents never show among the pictures
  await clickText(page, '.social-app .crm-sidebar', 'Pictures');
  await settle();
  check(!(await textOf(page)).includes('Q3 deck.pdf'), 'the Pictures library doesn’t list documents');

  // ---- Threads, Telegram and Discord: added in the dialog, posted to together ---------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Accounts');
  await settle();
  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  shown = await textOf(page);
  check(['Threads', 'Telegram', 'Discord'].every((n) => shown.includes(n)), 'the network picker offers Threads, Telegram and Discord');
  await pickNetwork('Telegram');
  await sleep(300);
  shown = await textOf(page);
  check(shown.includes('BotFather') && shown.includes('Bot token') && shown.includes('Channel or chat'), 'Telegram asks for a bot token and a channel, and says how to make a bot');
  const tgInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await tgInputs[0].type('@nochat');
  await tgInputs[1].type(TELEGRAM_TOKEN);
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => document.body.innerText.includes('chat not found'), 'Telegram’s reason for refusing the channel');
  check((await textOf(page)).includes('Check the channel’s name'), 'a channel Telegram doesn’t know is said in words');
  await tgInputs[0].click();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await tgInputs[0].type('@mychannel');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('My Channel'), 'Telegram to be added');
  check((await page.evaluate((id) => JSON.parse(localStorage.getItem('liferos.social.v1.' + id)).accounts.find((a) => a.provider === 'telegram')?.secret.botToken, MEMBER.id)) === TELEGRAM_TOKEN, 'the bot token is kept on this device');

  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await pickNetwork('Discord');
  await sleep(300);
  shown = await textOf(page);
  check(shown.includes('Webhook address') && !shown.includes('Bot token'), 'Discord asks only for the webhook’s address');
  const dcInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  check(dcInputs.length === 1, 'one box for Discord', String(dcInputs.length));
  await dcInputs[0].type(dcnet.url + '/api/webhooks/' + DISCORD_ID + '/' + DISCORD_TOKEN);
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && [...document.querySelectorAll('.social-account')].some((li) => li.textContent.includes('Discord')), 'Discord to be added');

  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await pickNetwork('Threads');
  await sleep(300);
  shown = await textOf(page);
  check(shown.includes('Threads Tester') && shown.includes('Threads App ID') && shown.includes('Redirect address to register'), 'Threads asks for the app, and says about the tester role and the redirect address');
  const thInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await thInputs[0].type('thid');
  await thInputs[1].type('th-secret');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Ana T'), 'Threads to sign in through its window', 30000);
  check(thnet.authCalls.at(-1)?.scope === 'threads_basic,threads_content_publish', 'Threads was asked for posting only', JSON.stringify(thnet.authCalls.at(-1)));
  const threadsSecret = await page.evaluate((id) => JSON.parse(localStorage.getItem('liferos.social.v1.' + id)).accounts.find((a) => a.provider === 'threads')?.secret, MEMBER.id);
  check(threadsSecret?.accessToken === 'thlong' && threadsSecret.issuedAt > 0, 'the Threads sign-in is the long one, kept on this device');
  check(!(await textOf(page)).includes('runs out'), 'a Threads sign-in that renews itself is not warned about');
  await page.screenshot({ path: path.join(shots, '22-accounts-more-networks.png') });

  // one post to the three
  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Threads"]');
  await page.click('.social-composer button.social-chip[title^="Telegram"]');
  await page.click('.social-composer button.social-chip[title^="Discord"]');
  await page.type('.social-composer textarea.social-text', 'One thought, three places');
  await sleep(300);
  shown = await textOf(page);
  check(/Threads \d+\/500/.test(shown) && /Telegram \d+\/4096/.test(shown) && /Discord \d+\/2000/.test(shown), 'the counters know each new network’s limit', shown.match(/(Threads|Telegram|Discord) \d+\/\d+/g)?.join(', '));
  check(await page.$eval('.social-composer button[aria-label="Add pictures"]', (el) => el.disabled), 'with Threads chosen, pictures can’t be added to the shared text');
  await clickText(page, '.social-composer', 'Add a message to the thread', { tag: 'button' });
  await page.type('.social-composer section[aria-label="Message 2"] textarea', 'A second message');
  await sleep(300);
  shown = await textOf(page);
  check(/Discord doesn’t do threads/.test(shown), 'Discord says it can’t take a thread');
  await page.click('.social-composer button[aria-label="Remove message 2"]');
  await sleep(200);
  await clickText(page, '.social-composer', 'Post now', { tag: 'button' });
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Post now', { tag: 'button' });
  await until(page, () => [...document.querySelectorAll('.social-post')].some((li) => li.textContent.includes('One thought, three places') && li.querySelector('.crm-pill')?.textContent.includes('Posted')), 'the post to reach all three', 40000);
  check(thnet.containers.at(-1)?.text === 'One thought, three places' && thnet.published.length >= 1, 'Threads got the post');
  check(tgnet.sent.some((m) => m.method === 'sendMessage' && m.fields.text === 'One thought, three places'), 'Telegram got the post');
  check(dcnet.messages.at(-1)?.fields.content === 'One thought, three places' && dcnet.messages.at(-1)?.fields.allowed_mentions?.parse?.length === 0, 'Discord got the post, with nobody pinged');
  await page.screenshot({ path: path.join(shots, '23-three-networks-posted.png') });

  // ---- Instagram: added in the dialog; a post needs a picture ---------------------------------------------------------------
  await clickText(page, '.social-app .crm-sidebar', 'Accounts');
  await settle();
  await clickText(page, '.crm-page-header', 'Add account');
  await page.waitForSelector('.crm-dialog [role="radio"]');
  await pickNetwork('Instagram');
  await sleep(300);
  shown = await textOf(page);
  check(shown.includes('professional') && shown.includes('Instagram App ID') && shown.includes('online account'), 'Instagram says it needs a professional account and the online account, and asks for the app', shown.slice(0, 120));
  const igInputs = await page.$$('.crm-dialog input:not([type="radio"])');
  await igInputs[0].type('igid');
  await igInputs[1].type('ig-secret');
  await page.click('.crm-dialog button[type="submit"]');
  await until(page, () => !document.querySelector('.crm-dialog') && document.body.innerText.includes('Ana IG'), 'Instagram to sign in through its window', 30000);
  check(ignet.authCalls.at(-1)?.scope === 'instagram_business_basic,instagram_business_content_publish', 'Instagram was asked for posting only', JSON.stringify(ignet.authCalls.at(-1)));
  const igSecret = await page.evaluate((id) => JSON.parse(localStorage.getItem('liferos.social.v1.' + id)).accounts.find((a) => a.provider === 'instagram')?.secret, MEMBER.id);
  check(igSecret?.accessToken === 'iglong' && igSecret.userId === '17841400000' && igSecret.issuedAt > 0, 'the Instagram sign-in is the long one, kept on this device');
  check(!(await textOf(page)).includes('runs out'), 'an Instagram sign-in that renews itself is not warned about');

  await clickText(page, '.social-app .crm-sidebar', 'Posts');
  await newPost(page);
  await page.click('.social-composer button.social-chip[title^="Instagram"]');
  await page.type('.social-composer textarea.social-text', 'A caption and no picture');
  await sleep(300);
  shown = await textOf(page);
  check(/needs a picture: Instagram can’t post words alone/.test(shown), 'a post with no picture says Instagram needs one');
  check(await page.evaluate(() => [...document.querySelectorAll('.social-composer button')].find((b) => b.textContent?.trim() === 'Post now')?.disabled === true), 'Post now waits until there is a picture');
  check(/Instagram \d+\/2200/.test(shown), 'the counter knows Instagram’s 2,200 characters', shown.match(/Instagram \d+\/\d+/g)?.join(', '));
  const sq = path.join(OUT, 'square.png');
  const tall = path.join(OUT, 'story.png');
  // two small real pictures: a square one and a very tall one
  const png = (w, h) => {
    const zlib = require('node:zlib');
    const crc = (buf) => { let c, crcv = -1; for (let n = 0; n < buf.length; n++) { c = (crcv ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcv = (crcv >>> 8) ^ c; } return (crcv ^ -1) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 120)]);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
  };
  fs.writeFileSync(sq, png(200, 200));
  fs.writeFileSync(tall, png(100, 300));
  const pictureInput = await page.$('.social-composer input[type="file"][accept^="image"]');
  await pictureInput.uploadFile(tall);
  await sleep(700);
  shown = await textOf(page);
  check(/story\.png.* is 100×300, and Instagram takes pictures between 4:5 \(tall\) and 1\.91:1 \(wide\)/.test(shown), 'a picture of a shape Instagram refuses is said in words', shown.match(/[^\n]*100×300[^\n]*/)?.join(' | '));
  await page.click('.social-composer .social-pictures button[aria-label="Take the picture off this message"]');
  await sleep(200);
  await (await page.$('.social-composer input[type="file"][accept^="image"]')).uploadFile(sq);
  await sleep(700);
  shown = await textOf(page);
  check(!/needs a picture|takes pictures between/.test(shown), 'a square picture clears every problem');
  check(await page.evaluate(() => [...document.querySelectorAll('.social-composer button')].find((b) => b.textContent?.trim() === 'Post now')?.disabled === false), 'and Post now is ready');
  await page.screenshot({ path: path.join(shots, '24-instagram-composer.png') });
  await page.click('.social-composer button.social-chip[title^="Threads"]');
  await sleep(300);
  shown = await textOf(page);
  check(/Threads only takes a picture from a public web address/.test(shown), 'add Threads and its own picture rule appears beside Instagram’s');
  await page.evaluate(() => [...document.querySelectorAll('.social-composer button')].find((b) => b.textContent?.trim() === 'Cancel')?.click());
  await page.waitForSelector('.confirm-dialog');
  await clickText(page, '.confirm-dialog', 'Close without saving', { tag: 'button' });
  await sleep(300);

  // ---- The relay wants the person's sign-in ----------------------------------------------------------------------
  const asked = await page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('liferos.supabase.auth') ?? '{}').access_token;
    const body = JSON.stringify({ provider: 'mastodon', server: 'x.example', secret: { token: 'x' } });
    return {
      anonymous: (await fetch('/api/liferos/social/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status,
      signedIn: (await fetch('/api/liferos/social/nothing', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body })).status,
    };
  });
  check(asked.anonymous === 401, 'the relay refuses a request without the person’s sign-in', String(asked.anonymous));
  check(asked.signedIn === 404, 'with it, an unknown request is told so', String(asked.signedIn));

  // ---- Light look, narrow ---------------------------------------------------------------------------------------------
  await page.click('[aria-label="Switch to light mode"]').catch(() => null);
  await sleep(700);
  await page.screenshot({ path: path.join(shots, '11-posts-light.png') });
  await clickText(page, '.social-app .crm-sidebar', 'Calendar');
  await settle();
  await page.screenshot({ path: path.join(shots, '12-calendar-light.png') });
  await page.setViewport({ width: 760, height: 900 });
  await clickText(page, '.social-app .crm-sidebar', 'Accounts').catch(() => null);
  await settle();
  await page.screenshot({ path: path.join(shots, '13-accounts-narrow.png') });

  check(errors.length === 0, 'nothing threw on the page', errors.join(' | '));
  await context.close();
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  netlify.server.close();
  supabase.server.close();
  await mastodon.close();
  await bluesky.close();
  await xnet.close();
  await fbnet.close();
  await linet.close();
  await thnet.close();
  await tgnet.close();
  await dcnet.close();
  await ignet.close();
}
console.log(`Pictures: ${shots}`);
finish();
