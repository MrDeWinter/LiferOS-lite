// Settings → This device → Move to another device, between two browser profiles (two "devices"):
// - the first saves its settings into a file locked with a password (the file holds no key in readable form);
// - the second opens it: a wrong password is refused in words, the right one lists what's inside;
// - put in, the keys, the mailbox and the contacts arrive; this device's own identity, its sign-in and its online
//   project are never carried.
// Needs the dev server (npm run dev). Run: node tests/settings/move-device.e2e.mjs

import fs from 'node:fs';
import path from 'node:path';
import { CHROME, ORIGIN, TEST_PERSON as ME, check, fail, finish, needs, outDir, puppeteer, sleep } from '../helpers.mjs';

await needs({ liferos: true });

const out = outDir('settings');
const downloads = path.join(out, 'downloads');
fs.rmSync(downloads, { recursive: true, force: true });
fs.mkdirSync(downloads, { recursive: true });
const PASSWORD = 'a-long-test-password';
const FAKE_KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=1300,900'] });

async function device(seed) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1300, height: 900 });
  await page.evaluateOnNewDocument(
    (me, values) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
      for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v);
    },
    ME,
    seed,
  );
  await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-sidebar', { timeout: 30000 });
  return { context, page };
}

async function openMoveSection(page) {
  await page.keyboard.down('Control');
  await page.keyboard.press(',');
  await page.keyboard.up('Control');
  await page.waitForSelector('.settings-nav', { timeout: 10000 });
  await page.evaluate(() => [...document.querySelectorAll('.settings-nav__item')].find((b) => b.textContent?.includes('Move settings'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('Save this device’s settings'), { timeout: 10000 });
}

const buttonWithText = (page, text) => page.evaluateHandle((t) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(t)), text);

try {
  // ---- The first device saves -----------------------------------------------------------------------------------
  const first = await device({
    'liferos.settings.v1': JSON.stringify({ openRouterKey: FAKE_KEY, supabaseUrl: 'https://firstdeviceproject.supabase.co', supabaseAnonKey: 'first-anon' }),
    [`liferos.mail.v1.${ME}`]: JSON.stringify({ accounts: [{ id: 'mb1', email: 'sam@example.com', password: 'mailbox-secret' }] }),
    [`liferos.mail.contacts.v1.${ME}`]: JSON.stringify([{ email: 'ana@example.com', name: 'Ana' }]),
    'liferos.temple.device': 'device-one',
    'liferos.theme': 'dark',
  });
  const client = await first.page.createCDPSession();
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, browserContextId: first.context.id });
  await openMoveSection(first.page);
  const [password, again] = await first.page.$$('input[autocomplete="new-password"]');
  await password.type(PASSWORD);
  await again.type(PASSWORD);
  await (await buttonWithText(first.page, 'Save the file')).click();
  let file = null;
  for (let i = 0; i < 30 && !file; i++) {
    await sleep(500);
    file = fs.readdirSync(downloads).find((f) => f.endsWith('.liferos'));
  }
  check(Boolean(file), 'the first device saves its settings into a .liferos file', String(file));
  const text = file ? fs.readFileSync(path.join(downloads, file), 'utf8') : '';
  check(text.length > 0 && !text.includes(FAKE_KEY) && !text.includes('mailbox-secret') && !text.includes('sam@example.com'), 'the file holds nothing readable: no key, password or address');
  check((await first.page.evaluate(() => document.body.innerText)).includes('delete it here'), 'it says to delete the file once it’s moved');
  await first.page.screenshot({ path: path.join(out, 'move-save.png') });
  await first.context.close();

  // ---- The second device brings them in ------------------------------------------------------------------------
  const second = await device({
    'liferos.settings.v1': JSON.stringify({ supabaseUrl: 'https://seconddeviceproject.supabase.co', supabaseAnonKey: 'second-anon' }),
    'liferos.temple.device': 'device-two',
  });
  await openMoveSection(second.page);
  const picker = await second.page.$('input[type="file"][accept=".liferos,application/json"]');
  await picker.uploadFile(path.join(downloads, file));
  await second.page.waitForSelector('input[autocomplete="off"][type="password"]', { timeout: 5000 });
  await second.page.type('input[autocomplete="off"][type="password"]', 'not-the-password');
  await (await buttonWithText(second.page, 'Open it')).click();
  await second.page.waitForFunction(() => document.body.innerText.includes('doesn’t open this file'), { timeout: 15000 }).catch(() => null);
  check((await second.page.evaluate(() => document.body.innerText)).includes('That password doesn’t open this file.'), 'a wrong password is refused, in words');

  await second.page.focus('input[autocomplete="off"][type="password"]');
  await second.page.keyboard.down('Control');
  await second.page.keyboard.press('a');
  await second.page.keyboard.up('Control');
  await second.page.keyboard.press('Backspace');
  await second.page.type('input[autocomplete="off"][type="password"]', PASSWORD);
  await (await buttonWithText(second.page, 'Open it')).click();
  await second.page.waitForFunction(() => document.body.innerText.includes('It has:'), { timeout: 15000 }).catch(() => null);
  const listed = await second.page.evaluate(() => document.body.innerText);
  if (!listed.includes('It has:')) {
    await second.page.screenshot({ path: path.join(out, 'move-open-failed.png') });
    console.log(listed.slice(listed.indexOf('Bring settings'), listed.indexOf('Bring settings') + 600));
  }
  check(listed.includes('1 mailbox, with its password') && listed.includes('Mail’s contacts') && listed.includes('Keys & connections'), 'the right password lists what the file has', listed.slice(listed.indexOf('It has:'), listed.indexOf('It has:') + 200));
  await second.page.screenshot({ path: path.join(out, 'move-open.png') });

  await (await buttonWithText(second.page, 'Put them on this device')).click();
  await second.page.waitForSelector('.confirm-dialog', { timeout: 5000 });
  await Promise.all([second.page.waitForNavigation({ timeout: 20000 }).catch(() => null), (await buttonWithText(second.page, 'Put them in')).click()]);
  await second.page.waitForSelector('.app-sidebar', { timeout: 30000 });
  const after = await second.page.evaluate((me) => ({
    settings: JSON.parse(localStorage.getItem('liferos.settings.v1') ?? '{}'),
    mail: localStorage.getItem(`liferos.mail.v1.${me}`),
    contacts: localStorage.getItem(`liferos.mail.contacts.v1.${me}`),
    device: localStorage.getItem('liferos.temple.device'),
  }), ME);
  check(after.settings.openRouterKey === FAKE_KEY, 'the keys arrived');
  check(Boolean(after.mail?.includes('sam@example.com')) && Boolean(after.contacts?.includes('ana@example.com')), 'the mailbox and the contacts arrived');
  check(after.settings.supabaseUrl === 'https://seconddeviceproject.supabase.co', 'this device keeps its own online project', after.settings.supabaseUrl);
  check(after.device === 'device-two', 'this device keeps its own identity', after.device);
  await second.context.close();
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  fs.rmSync(downloads, { recursive: true, force: true });
}
finish();
