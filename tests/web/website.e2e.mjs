// The website (the web edition, as Netlify serves it) in Chrome:
// - built without its online project, it says it isn't set up yet instead of opening an empty LiferOS;
// - it opens on the sign-in screen, without "Use LiferOS on this computer only";
// - signed in, Odin, Automation and The Company say they're in the desktop app and offer it, and the Download page
//   opens from there and from the profile menu (#download), and leaves when a wing is chosen;
// - the Academy opens on its games;
// - Mail, Mailjet and the job search go through the functions with the person's sign-in (and without it, are refused);
// - left alone for half a minute, the page doesn't keep asking for desktop-only addresses, and nothing throws.
// The website is built twice into tests/.out/web (about a minute each) and served by stand-ins for Netlify and
// Supabase (tests/web/standins.mjs): no real project, mailbox or Netlify site is touched.
//
// Run: node tests/web/website.e2e.mjs   (needs nothing running)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME, ROOT, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';
import { MEMBER, startNetlify, startSupabase } from './standins.mjs';

const OUT = outDir('web');
const SUPABASE_PORT = 54392;

function build(dir, env) {
  const clean = { ...process.env };
  for (const name of Object.keys(clean)) if (name.startsWith('VITE_')) delete clean[name];
  const result = spawnSync(process.execPath, ['--max-old-space-size=8192', path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'web', '--outDir', dir, '--emptyOutDir'], {
    cwd: ROOT,
    env: { ...clean, ...env },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    console.log(result.stdout.slice(-2000), result.stderr.slice(-2000));
    throw new Error('the website build failed');
  }
}

console.log('Building the website twice (without and with its online project)…');
const bare = path.join(OUT, 'site-bare');
const site = path.join(OUT, 'site');
build(bare, {});
build(site, { VITE_SUPABASE_URL: `http://127.0.0.1:${SUPABASE_PORT}`, VITE_SUPABASE_ANON_KEY: 'standin-anon-key' });

const supabase = await startSupabase(SUPABASE_PORT);
process.env.VITE_SUPABASE_URL = supabase.url;
process.env.VITE_SUPABASE_ANON_KEY = 'standin-anon-key';
const netlifyBare = await startNetlify(54394, bare);
const netlify = await startNetlify(54393, site);

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=1400,900'] });
const shots = outDir('web', 'shots');
const errors = [];

// Each wing eases in (GSAP): its parts are hidden until then, and hidden text isn't in innerText.
const settle = () => sleep(1200);

async function textOf(page) {
  return page.evaluate(() => document.body.innerText);
}

async function clickText(page, scope, text) {
  const clicked = await page.evaluate(
    (scopeSelector, wanted) => {
      const root = document.querySelector(scopeSelector) ?? document.body;
      const all = [...root.querySelectorAll('button, a, [role="menuitem"], [role="button"], li, span, div')];
      // The innermost element with exactly that text: a click there reaches whatever handles it above.
      const matches = all.filter((el) => el.textContent?.trim() === wanted && el.offsetParent !== null);
      const hit = matches.find((el) => !matches.some((other) => other !== el && el.contains(other)));
      hit?.click();
      return Boolean(hit);
    },
    scope,
    text,
  );
  if (!clicked) fail(`couldn’t find “${text}” to click`);
  return clicked;
}

try {
  // ---- Without its online project -------------------------------------------------------------------------------
  {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.goto(netlifyBare.url, { waitUntil: 'networkidle0' });
    check((await textOf(page)).includes('This LiferOS isn’t set up yet'), 'without its online project, the website says it isn’t set up yet');
    await context.close();
  }

  // ---- Signing in -----------------------------------------------------------------------------------------------
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(netlify.url, { waitUntil: 'networkidle0' });
  const signIn = await textOf(page);
  check(signIn.includes('Sign in to LiferOS'), 'the website opens on the sign-in screen');
  check(!signIn.includes('this computer only'), 'it doesn’t offer “Use LiferOS on this computer only”');
  await page.screenshot({ path: path.join(shots, 'sign-in.png') });

  await page.type('input[type="email"]', MEMBER.email);
  await page.type('input[type="password"]', 'any-password-1');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.app-sidebar', { timeout: 20000 });
  check(true, 'signed in, LiferOS opens');

  // ---- Desktop wings --------------------------------------------------------------------------------------------
  for (const [label, heading] of [
    ['Odin', 'Odin is in the desktop app'],
    ['Automation', 'Automation is in the desktop app'],
    ['The Company', 'The Company is in the desktop app'],
  ]) {
    await clickText(page, '.app-sidebar', label);
    await page.waitForSelector('.desktop-only', { timeout: 5000 }).catch(() => null);
    await settle();
    const shown = await textOf(page);
    check(shown.includes(heading) && shown.includes('Get the desktop app'), `${label}: says it’s in the desktop app and offers it`);
  }
  await page.screenshot({ path: path.join(shots, 'company-dark.png') });

  // ---- The Download page ----------------------------------------------------------------------------------------
  await clickText(page, '.desktop-only', 'Get the desktop app');
  await page.waitForSelector('.download', { timeout: 5000 }).catch(() => null);
  await settle();
  let shown = await textOf(page);
  check(shown.includes('Get LiferOS on your computer and phone'), 'the card’s button opens the Download page');
  check(shown.includes('The first release is on its way'), 'before any release, it says the first one is on its way');
  check((await page.evaluate(() => location.hash)) === '#download', 'the Download page has its own address (#download)');
  await page.screenshot({ path: path.join(shots, 'download-dark.png'), fullPage: true });

  await clickText(page, '.app-sidebar', 'Workspace');
  await sleep(500);
  check(!(await page.$('.download')) && (await page.evaluate(() => location.hash)) !== '#download', 'choosing a wing leaves the Download page');

  await page.evaluate(() => [...document.querySelectorAll('[aria-haspopup="menu"]')].find((b) => b.textContent?.includes('E2E Tester'))?.click());
  await settle();
  check((await textOf(page)).includes('Get the desktop app…'), 'the profile menu has “Get the desktop app…”');
  await clickText(page, 'body', 'Get the desktop app…');
  await settle();
  check(Boolean(await page.$('.download')), 'it opens the Download page');

  // Light look.
  await page.click('[aria-label="Switch to light mode"]').catch(() => null);
  await sleep(800);
  await page.screenshot({ path: path.join(shots, 'download-light.png'), fullPage: true });

  // ---- The Academy -----------------------------------------------------------------------------------------------
  await clickText(page, '.app-sidebar', 'The Academy');
  await sleep(1500);
  shown = await textOf(page);
  check(/Games/.test(shown) && /Flashcards/.test(shown) && !/desktop app/i.test(shown), 'the Academy opens on its games, nothing in it needs the desktop app', shown.slice(0, 300));
  await page.screenshot({ path: path.join(shots, 'academy-light.png') });

  // ---- The functions, from the page ------------------------------------------------------------------------------
  const asked = await page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('liferos.supabase.auth') ?? '{}').access_token;
    const json = async (r) => ({ status: r.status, error: (await r.json().catch(() => ({}))).error });
    return {
      jobs: await json(await fetch('/api/liferos/jobs/freehire/not/public', { headers: { authorization: `Bearer ${token}` } })),
      jobsAnonymous: await json(await fetch('/api/liferos/jobs/freehire/not/public')),
      mail: await json(
        await fetch('/api/liferos/mail/folders', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ account: { email: 'me@example.com', password: 'x', imap: { host: 'localhost', port: 993 } } }),
        }),
      ),
      desktopOnly: (await fetch('/api/liferos/activity/status', { method: 'POST' })).status,
    };
  });
  check(asked.jobs.status === 404 && /Not a public/.test(asked.jobs.error ?? ''), 'the job search answers the signed-in page through its function', JSON.stringify(asked.jobs));
  check(asked.jobsAnonymous.status === 401, 'without the sign-in it’s refused', JSON.stringify(asked.jobsAnonymous));
  check(asked.mail.status === 400 && /private network/.test(asked.mail.error ?? ''), 'Mail’s function answers with the relay’s own rules', JSON.stringify(asked.mail));
  check(asked.desktopOnly === 404, 'a desktop-only address answers 404 (how LiferOS knows a part is the desktop app’s)', String(asked.desktopOnly));

  // ---- Left alone ------------------------------------------------------------------------------------------------
  await clickText(page, '.app-sidebar', 'The Temple');
  netlify.requests.length = 0;
  await sleep(30_000);
  const counts = netlify.requests.reduce((all, r) => ({ ...all, [r]: (all[r] ?? 0) + 1 }), {});
  const busy = Object.entries(counts).filter(([, n]) => n > 6);
  check(busy.length === 0, 'left alone for 30 s, the page doesn’t keep asking for any /api/ address', JSON.stringify(counts));
  console.log('  /api/ requests in those 30 s:', JSON.stringify(counts));
  await page.screenshot({ path: path.join(shots, 'temple-light.png') });

  check(errors.length === 0, 'nothing threw on the page', errors.join(' | '));
  await context.close();
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  netlify.server.close();
  netlifyBare.server.close();
  supabase.server.close();
}
console.log(`Pictures: ${shots}`);
finish();
