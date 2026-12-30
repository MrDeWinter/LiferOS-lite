// The food log on the computer, in Chrome: a photo read through a stand-in Business
// (it insists on what the real one needs: the task made in backlog, its photo added, then woken with todo), the reading
// checked and logged; words; a barcode from a stand-in Open Food Facts; typed in; the rings; a meal plan's suggestion
// accepted and a planned meal logged; targets; fasting; Settings → The Temple → Food. Runs on its own UI-only dev server
// (5178), as the test person. Run: npm run test:food:browser
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('food');
const server = await createServer({
  configFile: false,
  root: ROOT,
  plugins: [react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  optimizeDeps: { entries: ['index.html'], exclude: ['@huggingface/transformers', 'kokoro-js'] },
  worker: { format: 'es' },
  server: { port: PORT, strictPort: true, watch: { ignored: ['**/core/**', '**/apps/**', '**/skills/**', '**/tests/.out/**', '**/*.md', '**/dist*/**', '**/release/**'] } },
  logLevel: 'error',
});
await server.listen();

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 120_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('food'), { recursive: true, force: true }), profileDir('food')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

// ---- A stand-in Business that holds the Food reader to the real one's rules ----
const business = { issues: new Map(), problems: [] };
const breakfast = { title: 'Oat pancakes, coffee and water', items: [{ name: 'Oat pancakes', grams: 190, kcal: 320, protein: 14, carbs: 45, fat: 10 }, { name: 'Black coffee', grams: 200, kcal: 2, protein: 0.3, carbs: 0, fat: 0, drink: true }, { name: 'Water', grams: 500, kcal: 0, protein: 0, carbs: 0, fat: 0, drink: true }], sure: 'low' };
const reading = { title: 'Chicken pasta and salad', items: [{ name: 'Penne with chicken in tomato sauce', grams: 320, serving: 'a full plate', kcal: 540, protein: 34, carbs: 68, fat: 14 }, { name: 'Side salad with dressing', grams: 120, kcal: 140, protein: 2, carbs: 6, fat: 12 }], sure: 'medium', note: 'The dressing could add about 100 kcal.' };
async function answer(req) {
  const url = new URL(req.url());
  const method = req.method();
  // Open Food Facts answers any site (as the real one does), so the page can read it.
  const json = (status, body) => req.respond({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  if (url.host === 'world.openfoodfacts.org') {
    if (url.pathname.includes('5000159407236')) return json(200, { status: 1, product: { product_name: 'Oat drink', brands: 'Oatly', serving_quantity: 250, serving_size: '250 ml', categories_tags: ['en:plant-based-foods-and-beverages', 'en:beverages', 'en:plant-milks'], nutriments: { 'energy-kcal_100g': 46, proteins_100g: 1, carbohydrates_100g: 6.6, fat_100g: 1.5 } } });
    return json(404, { status: 0 });
  }
  if (url.origin !== ORIGIN || !url.pathname.startsWith('/api/')) return req.continue();
  // Stopped at first, as after LiferOS updated (2026-11-20): asking starts it, and it takes a while.
  if (url.pathname === '/api/liferos/paperclip/status') {
    business.startAsked ??= Date.now();
    return json(200, { running: Date.now() - business.startAsked > 8000 });
  }
  if (url.pathname === '/api/liferos/business/status') return json(200, { running: business.stopped ? Boolean(business.startAsked && Date.now() - business.startAsked > 8000) : true, companyId: 'co-1', companies: [{ id: 'co-1', name: 'Home', prefix: 'HOM' }], agents: [], coach: null, mailAssistant: null, foodReader: { id: 'agent-food', name: 'Food reader', adapterType: 'liferos_fast_chat', model: 'anthropic/claude-haiku-5.5' } });
  let m;
  if (method === 'POST' && url.pathname === '/api/companies/co-1/issues') {
    const body = JSON.parse(req.postData() ?? '{}');
    if (body.status !== 'backlog') business.problems.push(`a reading's task was made as ${body.status}, so its agent would wake before its photos`);
    if (body.assigneeAgentId !== 'agent-food') business.problems.push('the task isn’t for the Food reader');
    const id = `issue-${business.issues.size + 1}`;
    business.issues.set(id, { ...body, id, attachments: 0, comments: [] });
    return json(201, { id, identifier: `HOM-${business.issues.size}` });
  }
  if (method === 'POST' && (m = /^\/api\/companies\/co-1\/issues\/([^/]+)\/attachments$/.exec(url.pathname))) {
    const issue = business.issues.get(m[1]);
    if (!issue) return json(404, { error: 'Issue not found' });
    if (!/multipart\/form-data/.test(req.headers()['content-type'] ?? '')) business.problems.push('a photo wasn’t sent as a file (multipart, field "file")');
    issue.attachments += 1;
    return json(201, { id: `att-${issue.attachments}` });
  }
  if (method === 'PATCH' && (m = /^\/api\/issues\/([^/]+)$/.exec(url.pathname))) {
    const issue = business.issues.get(m[1]);
    const body = JSON.parse(req.postData() ?? '{}');
    if (body.status === 'todo') {
      if (issue.attachments < Number(/Photos attached: (\d+)/.exec(issue.description)?.[1] ?? 0)) business.problems.push('woken before its photos were on it');
      issue.status = 'todo';
      // The Food reader answers on the task a moment later.
      setTimeout(() => {
        issue.comments.push({ body: '```liferos-result\n' + JSON.stringify(/pancake/.test(issue.description) ? breakfast : reading) + '\n```' });
        issue.status = 'done';
      }, 1200);
    }
    return json(200, { id: issue.id, status: issue.status });
  }
  if (method === 'GET' && (m = /^\/api\/issues\/([^/]+)$/.exec(url.pathname))) {
    const issue = business.issues.get(m[1]);
    return issue ? json(200, { id: issue.id, status: issue.status }) : json(404, {});
  }
  if (method === 'GET' && (m = /^\/api\/issues\/([^/]+)\/comments$/.exec(url.pathname))) return json(200, [...(business.issues.get(m[1])?.comments ?? [])].reverse());
  return req.continue();
}

const errors = [];
let stoppedPage = null;
const clickText = async (page, selector, text) => {
  const done = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim().includes(t));
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
  );
  if (!done) throw new Error(`nothing to click: ${selector} “${text}”`);
};
const inner = (page, sel) => page.evaluate((s) => document.querySelector(s)?.innerText ?? '', sel);
const waitFor = async (page, test, ms = 20_000) => {
  const at = Date.now();
  while (Date.now() - at < ms) {
    if (await page.evaluate(test)) return true;
    await sleep(250);
  }
  return false;
};
const type = async (page, sel, value) => {
  await page.click(sel);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(sel, value);
};

try {
  const page = await browser.newPage();
  stoppedPage = page;
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setRequestInterception(true);
  page.on('request', (req) => void answer(req).catch(() => req.continue().catch(() => undefined)));
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.tab', 'food');
    localStorage.setItem('liferos.desktop.welcomed', '1');
    localStorage.setItem(`liferos.food.reader.v1.${me}`, JSON.stringify({ agent: { id: 'agent-food', companyId: 'co-1', name: 'Food reader' } }));
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.food', { timeout: 60_000 });
  await page.emulateFocusedPage(true);
  // The number counts up as it shows.
  await page.waitForFunction(() => /2,000/.test(document.querySelector('.food-hero')?.innerText ?? ''), { timeout: 10_000 }).catch(() => undefined);
  check(/kcal left/.test(await inner(page, '.food-hero')) && /2,000/.test(await inner(page, '.food-hero')), 'the day starts with the targets (2,000 kcal until the body is given)', (await inner(page, '.food-hero')).replace(/\n/g, ' | ').slice(0, 200));

  // ---- A photo, read through The Business ----
  const photo = path.join(shots, 'meal.png');
  // A small picture made here (a plate-like circle), as a camera's photo.
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 640;
    const g = c.getContext('2d');
    g.fillStyle = '#2b2b2b';
    g.fillRect(0, 0, 640, 640);
    g.fillStyle = '#f4f1ea';
    g.beginPath();
    g.arc(320, 320, 250, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c8502f';
    g.beginPath();
    g.arc(300, 300, 150, 0, Math.PI * 2);
    g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(photo, Buffer.from(png, 'base64'));
  await (await page.$('.food-add input[type="file"]')).uploadFile(photo);
  await page.waitForSelector('.food-scan', { timeout: 10_000 });
  await page.screenshot({ path: path.join(shots, 'reading-dark.png') });
  check(true, 'while it’s read, the photo shows with the scan over it');
  const read = await waitFor(page, () => Boolean(document.querySelector('.food-items')), 30_000);
  const review = (await inner(page, '.crm-dialog')) + (await page.evaluate(() => [...document.querySelectorAll('.crm-dialog input')].map((i) => i.value).join(' | ')));
  check(read && /Penne with chicken/.test(review) && /reasonably sure/.test(review) && /dressing could add/.test(review), 'what the Food reader read is shown to check, with how sure it is', review.replace(/\n/g, ' | ').slice(0, 300));
  check(business.problems.length === 0 && business.issues.size === 1 && business.issues.get('issue-1').attachments === 1, 'the task was made asleep, its photo added, then woken (as The Business needs)', business.problems.join(' | '));
  await page.screenshot({ path: path.join(shots, 'check-dark.png') });
  // Changing an amount scales its numbers.
  await type(page, '.food-items tbody tr:first-child td:nth-child(2) input', '160');
  await waitFor(page, () => document.querySelector('.food-items tbody tr:first-child td:nth-child(3) input')?.value === '270', 3000);
  const halfKcal = await page.$eval('.food-items tbody tr:first-child td:nth-child(3) input', (i) => i.value);
  const halfGrams = await page.$eval('.food-items tbody tr:first-child td:nth-child(2) input', (i) => i.value);
  check(halfKcal === '270', 'half the pasta is half its calories (scaled from what was read, typed digit by digit)', `${halfGrams} g, ${halfKcal} kcal`);
  // A decimal keeps its point while it's typed.
  await type(page, '.food-items tbody tr:nth-child(2) td:nth-child(4) input', '2.5');
  check((await page.$eval('.food-items tbody tr:nth-child(2) td:nth-child(4) input', (i) => i.value)) === '2.5', 'a decimal can be typed (its point isn’t taken away)');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Log');
  await waitFor(page, () => !document.querySelector('.food-items'));
  const day = await inner(page, '.food-slots');
  check(/Chicken pasta and salad/.test(day) && /read by Food reader/.test(day) && /410/.test(day), 'the meal is in the day (270 + 140 kcal), read by the Food reader', day.replace(/\n/g, ' | ').slice(0, 200));

  // ---- Words, with The Business stopped at first and the meal named in them ----
  business.stopped = true;
  await page.evaluate(async () => {
    // Lunchtime by the clock, so the clock alone would say lunch.
    const at = new Date();
    at.setHours(13, 50, 0, 0);
    const RealDate = Date;
    const offset = at.getTime() - RealDate.now();
    globalThis.__realDate = RealDate;
    globalThis.Date = class extends RealDate {
      constructor(...a) {
        super(...(a.length ? a : [RealDate.now() + offset]));
      }
      static now() {
        return RealDate.now() + offset;
      }
    };
  });
  await clickText(page, '.food-add button', 'Describe it');
  await page.type('.food-add__line input', 'I had 5 and a half oat pancakes, one cup of coffee and two glasses of water for breakfast.');
  await clickText(page, '.food-add__line button', 'Read it');
  check(await waitFor(page, () => /Starting The Business/.test(document.querySelector('.crm-dialog')?.textContent ?? ''), 8000), 'with The Business stopped, the reading says it’s starting it first');
  await page.waitForSelector('.food-items', { timeout: 60_000 });
  const morning = await page.evaluate(() => ({
    slot: document.querySelector('.food-review__when select')?.value,
    drinks: [...document.querySelectorAll('.food-items__drink')].map((b) => b.getAttribute('aria-pressed')).join(),
    problem: document.querySelector('.crm-dialog [role="alert"]')?.textContent ?? '',
  }));
  check(morning.slot === 'breakfast' && !morning.problem, 'it waits for The Business, then reads it as breakfast at lunchtime, because the words say so', JSON.stringify(morning));
  check(morning.drinks === 'false,true,true', 'the coffee and the water are marked as drinks', morning.drinks);
  await page.$eval('.food-review__when input[type="time"]', (input) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '19:00'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  check((await page.$eval('.food-review__when select', (s) => s.value)) === 'breakfast', 'a meal the words named stays when the time changes');
  await clickText(page, '.crm-dialog button', 'Cancel');
  await page.evaluate(() => (globalThis.Date = globalThis.__realDate));
  // The dialog gives focus back as it closes: typing before that lands half in the wrong place.
  await waitFor(page, () => !document.querySelector('.crm-dialog'));
  await sleep(400);
  business.stopped = false;

  // ---- A barcode, typed ----
  await clickText(page, '.food-add button', 'Barcode');
  await page.type('.food-add__line input', '5000159407236');
  await clickText(page, '.food-add__line button', 'Look it up');
  await page.waitForSelector('.food-items', { timeout: 10_000 });
  const oat = await page.$eval('.food-items tbody tr:first-child td:first-child input', (i) => i.value);
  check(oat === 'Oat drink (Oatly)' && /Open Food Facts/.test(await inner(page, '.crm-dialog')), 'a barcode fills the product from Open Food Facts, credited', oat);
  check((await page.$eval('.food-items tbody tr:first-child .food-items__drink', (b) => b.getAttribute('aria-pressed'))) === 'true', 'a drink from Open Food Facts counts as water');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Log');
  await waitFor(page, () => !document.querySelector('.food-items'));
  check(await waitFor(page, () => /\b250 \/ /.test(document.querySelector('.food-hero')?.innerText ?? ''), 5000), 'its 250 ml are on the water bar (no Health Connect here)', (await inner(page, '.food-hero')).replace(/\n/g, ' | ').slice(-120));

  // ---- Water typed in for yesterday ----
  await clickText(page, '.food-add button', 'Type it in');
  await page.waitForSelector('.food-items', { timeout: 10_000 });
  await page.type('.food-items tbody tr:first-child td:first-child input', 'Two glasses of water');
  await page.type('.food-items tbody tr:first-child td:nth-child(2) input', '500');
  await page.click('.food-items tbody tr:first-child .food-items__drink');
  const yesterday = await page.evaluate(async () => { const d = await import('/src/lib/temple/days.ts'); return d.addDays(d.dayKey(), -1); });
  await page.$eval('.food-review__when input[type="date"]', (input, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); }, yesterday);
  await clickText(page, '.crm-dialog button[type="submit"]', 'Log');
  await waitFor(page, () => !document.querySelector('.food-items'));
  const back = await inner(page, '.food-days');
  const saved = await page.evaluate(async () => (await import('/src/lib/food/mealStore.ts')).mealsState().meals.find((m) => m.title === 'Two glasses of water'));
  check(/Yesterday/.test(back) && saved?.day === yesterday && /500 ml water/.test(await inner(page, '.food-slots')), 'a meal can go on another day, and the log shows that day', `${back} · ${saved?.day} · ${saved?.at}`);
  check(await waitFor(page, () => /\b500 \/ /.test(document.querySelector('.food-hero')?.innerText ?? ''), 5000), 'its 500 ml are that day’s water', (await inner(page, '.food-hero')).replace(/\n/g, ' | ').slice(-120));
  await page.screenshot({ path: path.join(shots, 'yesterday-water-dark.png') });
  await page.click('.food-days button[aria-label="The day after"]');
  await waitFor(page, () => /Today/.test(document.querySelector('.food-days')?.textContent ?? ''));

  // ---- A meal plan an agent suggested, accepted, and a planned meal logged ----
  await page.evaluate(async () => {
    const temple = await import('/src/lib/temple/store.ts');
    const at = new Date().toISOString();
    temple.saveItem({ kind: 'mealplan', id: 'mealplan-e2e', title: 'Training day', days: [], active: true, meals: [{ id: 'm1', slot: 'dinner', title: 'Salmon, rice and greens', kcal: 720, protein: 45, carbs: 70, fat: 26 }], suggested: { by: 'Training coach', why: 'More protein on training days.', at }, createdAt: at });
  });
  await page.waitForSelector('.training-suggestion', { timeout: 10_000 });
  check(/Suggested by Training coach/.test(await inner(page, '.training-suggestion')), 'a suggested meal plan waits with Accept and Not now');
  await clickText(page, '.training-suggestion button', 'Accept');
  await page.waitForSelector('.food-plan', { timeout: 10_000 });
  await clickText(page, '.food-plan button', 'Log it');
  await waitFor(page, () => /1 of 1 followed/.test(document.querySelector('.food-plan')?.textContent ?? ''));
  check(/1 of 1 followed/.test(await inner(page, '.food-plan')), 'a planned meal logged from the plan follows it');
  const xp = await page.evaluate(async () => {
    const temple = (await import('/src/lib/temple/store.ts')).templeState();
    const days = await import('/src/lib/temple/days.ts');
    return Object.keys(temple.days[days.dayKey()]?.entries ?? {}).filter((k) => k.startsWith('food:'));
  });
  check(xp.includes('food:plan'), 'the day’s plan followed earns its XP', xp.join(', '));

  // ---- Targets and fasting ----
  await clickText(page, '.food-targets [role="radio"], .food-targets button', 'Lose');
  await waitFor(page, () => /Weight/.test(document.querySelector('.food-targets')?.textContent ?? ''));
  await clickText(page, '.food-fast button', 'Start a fast now');
  await waitFor(page, () => /of 16 h/.test(document.querySelector('.food-fast')?.textContent ?? ''));
  check(/of 16 h/.test(await inner(page, '.food-fast')), 'a fast starts, with its goal');
  await page.screenshot({ path: path.join(shots, 'food-dark.png'), fullPage: true });
  await clickText(page, '.food-fast button', 'Started by mistake');
  await waitFor(page, () => /Start a fast now/.test(document.querySelector('.food-fast')?.textContent ?? ''));
  check(/Start a fast now/.test(await inner(page, '.food-fast')), 'one started by mistake is taken back');

  // ---- Settings → The Temple → Food ----
  await page.evaluate(async () => (await import('/src/lib/settings.ts')).openSettings('temple'));
  await page.waitForSelector('section[aria-label="Food"]', { timeout: 15_000 });
  const card = await inner(page, 'section[aria-label="Food"]');
  check(/Food reader reads your meals/.test(card) && /Photos aren’t kept online/.test(card), 'Settings says who reads the photos, and that they aren’t kept online', card.replace(/\n/g, ' | ').slice(0, 300));
  await page.evaluate(() => document.querySelector('section[aria-label="Food"]')?.scrollIntoView());
  await page.screenshot({ path: path.join(shots, 'settings-food-dark.png') });

  check(errors.length === 0, 'nothing threw on the pages', errors.slice(0, 5).join(' | '));
} catch (error) {
  await stoppedPage?.screenshot({ path: path.join(shots, "stopped.png") }).catch(() => undefined);
  check(false, `the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
