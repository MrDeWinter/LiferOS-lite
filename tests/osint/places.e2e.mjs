// Odin's "Find a place from clues" panel in Chrome, on its own (tests/osint/places-harness.tsx) with OpenStreetMap's search
// and the place finder stood in for: say what to find (a searchable kind picker) and what it is close to, near a place or
// in the globe's current view, the query that goes out (checked against Odin's own proxy rules in test:osint:places), the
// matches listed with their distance, an unknown place and a made-up tag said in words, and a search saved to a case's
// Findings. Needs a LiferOS dev server. Run: npm run test:osint:odin
import path from 'node:path';
import fs from 'node:fs';
import { ORIGIN, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const puppeteer = loadPuppeteer();
const outDir = makeOut('osint');
await needs({ liferos: true });

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 60_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('osint-odin'), { recursive: true, force: true }), profileDir('osint-odin')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = await browser.newPage();
await page.setViewport({ width: 520, height: 900, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.setRequestInterception(true);
const overpass = [];
page.on('request', (request) => {
  const url = request.url();
  if (url.includes('/api/geocode')) {
    const q = decodeURIComponent(url.split('q=')[1] ?? '');
    return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(/aarhus/i.test(q) ? { results: [{ geometry: { location: { lat: 56.1629, lng: 10.2039 } } }] } : { results: [] }) });
  }
  if (url.includes('/api/overpass')) {
    overpass.push(decodeURIComponent((request.postData() ?? '').replace(/^data=/, '')));
    return request.respond({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ elements: [{ type: 'way', id: 2, center: { lat: 56.1631, lon: 10.2041 }, tags: { amenity: 'place_of_worship', name: 'Aarhus Domkirke' } }, { type: 'node', id: 9, lat: 56.17, lon: 10.2, tags: { amenity: 'place_of_worship' } }] }),
    });
  }
  request.continue();
});

/** Pick a kind from the searchable combobox: type, then click the kind's option. */
async function pickKind(label, type, kindId) {
  await page.focus(`input[aria-label="${label}"]`);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(type);
  await page.waitForSelector(`li[data-kind-id="${kindId}"]`, { timeout: 5000 });
  await page.click(`li[data-kind-id="${kindId}"]`);
}

async function clickButton(exactText) {
  for (const el of await page.$$('button')) if ((await el.evaluate((e) => e.textContent?.trim() ?? '')) === exactText) return el.click();
  throw new Error(`no button “${exactText}”`);
}

await page.goto(`${ORIGIN}/tests/osint/places-harness.html`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
await page.waitForSelector('button[aria-expanded]', { timeout: 60_000 });
await page.click('button[aria-expanded]');
await page.waitForSelector('input[aria-label="Near"]');

// The kind picker finds a kind by the OpenStreetMap tag behind it, not just its name.
await page.focus('input[aria-label="Looking for"]');
await page.keyboard.type('water');
await sleep(250);
const waterHits = await page.evaluate(() => [...document.querySelectorAll('li[data-kind-id]')].map((li) => li.getAttribute('data-kind-id')));
check(waterHits.includes('river') && waterHits.includes('lake'), 'typing a tag word like “water” surfaces the right kinds', waterHits.join(','));
await page.keyboard.press('Escape');

// An unknown place, in words.
await page.type('input[aria-label="Near"]', 'Nowhereville');
await page.keyboard.press('Enter');
await sleep(800);
check((await page.evaluate(() => document.body.textContent)).includes('No place called “Nowhereville”'), 'a place that can’t be found is said in words');
check(overpass.length === 0, 'and nothing is asked of the map');

// A search with a clue, near a named place.
await page.focus('input[aria-label="Near"]');
await page.keyboard.down('Control');
await page.keyboard.press('a');
await page.keyboard.up('Control');
await page.keyboard.type('Aarhus');
await pickKind('Looking for', 'church', 'church');
await clickButton('Add a clue');
await page.select('select[aria-label="Clue 1: how close"]', '150');
await pickKind('Clue 1', 'river', 'river');
await clickButton('Find');
for (let i = 0; i < 30 && overpass.length === 0; i++) await sleep(100);
check(overpass.length === 1 && overpass[0].includes('["amenity"="place_of_worship"]["religion"="christian"](around:2000,56.16290,10.20390)->.t0;') && overpass[0].includes('nwr.t0(around.c1:150)->.t1;'), 'a church within 150 m of a river becomes the query that goes out', overpass[0]);
await sleep(400);
const body = await page.evaluate(() => document.body.textContent);
check(body.includes('2 places') && body.includes('Aarhus Domkirke') && body.includes('a church within 150 m of a river, within 2 km of Aarhus'), 'the matches are listed, with what was asked in words');
check(body.includes('from the middle') && body.includes('OpenStreetMap contributors'), 'each with its distance and the map data’s credit');
await page.screenshot({ path: path.join(outDir, 'odin-find-dark.png') });

// Saved to a case.
await page.select('select[aria-label="Save to which case"]', 'nb-case');
await clickButton('Save');
await sleep(300);
const saved = await page.evaluate(() => window.__saved);
check(saved.length === 1 && saved[0].caseId === 'nb-case' && saved[0].chapter === 'Findings' && saved[0].title.startsWith('Places: a church') && saved[0].html.includes('Aarhus Domkirke') && saved[0].html.includes('nwr.t0(around.c1:150)'), 'a search is saved to the case’s Findings with its matches and the exact query', saved[0]?.title);

// In the globe's current view: no place typed, centred on what the stub camera shows.
const beforeView = overpass.length;
await page.click('[data-value="view"]');
await sleep(150);
await clickButton('Find');
for (let i = 0; i < 30 && overpass.length === beforeView; i++) await sleep(100);
check(overpass.length === beforeView + 1 && overpass[overpass.length - 1].includes('56.16500,10.20500'), 'searching the current view centres the query on what the globe shows', overpass[overpass.length - 1]);
check((await page.evaluate(() => document.body.textContent)).includes('of your current view'), 'and the matches say they were found in the current view');

// A made-up tag, in words.
await page.click('[data-value="place"]');
await page.focus('input[aria-label="Looking for"]');
await page.keyboard.type('foo=ba"r');
await page.waitForSelector('li.kind-option-tag', { timeout: 5000 });
await page.click('li.kind-option-tag');
const before = overpass.length;
await clickButton('Find');
await sleep(600);
check((await page.evaluate(() => document.body.textContent)).includes('isn’t something to look for') && overpass.length === before, 'a made-up tag is refused in words, and nothing goes out');
check(errors.length === 0, 'no errors in the page', errors.slice(0, 2).join(' | '));

await browser.close();
finish();
