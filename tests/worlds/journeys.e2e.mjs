// Journeys (Stage 11, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): a character's journey started from the map's Journeys tool, stops put on pins by clicking,
// dated in the world's calendar, a leg too fast for its dates said and mended by the way they travel, a stay, a stop on
// a map inside the first one (measured to the way in, with the chip to go on), the journey on a timeline's lane and
// opened from it, on the card's page, played back across the two maps (and stop to stop with Reduce Motion), a stop
// dragged off its pin, one taken out, hidden and shown, deleted after asking; and every agent tool for journeys. Any
// error the page throws fails the test. Run: npm run test:worlds:journeys. Pictures in tests/.out/worlds/journeys.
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
const shots = outDir('worlds', 'journeys');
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
  protocolTimeout: 180_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-journeys'), { recursive: true, force: true }), profileDir('worlds-journeys')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
async function clickText(page, selector, text) {
  for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
async function store(page, run, arg) {
  return page.evaluate(
    async (source, a) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      const s = await mod('/src/lib/worlds/store.ts');
      const nav = await mod('/src/lib/worlds/nav.ts');
      // eslint-disable-next-line no-new-func
      return new Function('s', 'nav', 'mod', 'a', `return (async () => { ${source} })()`)(s, nav, mod, a);
    },
    run,
    arg,
  );
}
/** A point of the map's picture on the screen, from the stage's own view. */
async function screen(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const g = document.querySelector('.world-map__art > g');
      const m = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(g.getAttribute('transform'));
      const r = document.querySelector('.world-map__surface').getBoundingClientRect();
      return { x: r.left + Number(m[1]) + px * Number(m[3]), y: r.top + Number(m[2]) + py * Number(m[3]) };
    },
    x,
    y,
  );
}
const journey = (page, id) => store(page, `return s.journeyById(a);`, id);
const panelText = (page) => page.evaluate(() => document.querySelector('.world-journeys-panel')?.textContent ?? '');
/** Types into the n-th box with that label and leaves it (which saves it). */
async function typeInto(page, label, n, text) {
  const boxes = await page.$$(`input[aria-label="${label}"]`);
  const box = boxes[n];
  if (!box) throw new Error(`No box ${n} labelled “${label}” (${boxes.length})`);
  await box.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await box.type(text);
  await page.keyboard.press('Enter');
  await sleep(450);
}
async function selectIn(page, labelStart, n, value) {
  const boxes = await page.$$(`select[aria-label^="${labelStart}"]`);
  if (!boxes[n]) throw new Error(`No list ${n} labelled “${labelStart}…”`);
  await boxes[n].select(value);
  await sleep(450);
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  page.on('dialog', (d) => void d.dismiss());
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'light');
    localStorage.setItem('liferos.workspace.page', 'pages');
    localStorage.setItem(`liferos.worlds.nav.v1.${me}`, JSON.stringify({ tab: 'worlds' }));
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-workspace-page', { detail: 'pages' })));
  await page.waitForFunction(() => document.body.textContent.includes('Build a world'), { timeout: 60_000 });
  const ids = await store(page, `
    const C = await mod('/src/lib/worlds/calendar.ts');
    const w = await s.createWorld({ name: 'The Known Coast', genre: 'fantasy' });
    await s.saveWorld({ ...s.worldById(w.id), calendar: C.CALENDAR_PRESETS.earth });
    const mira = await s.saveCard({ worldId: w.id, name: 'Mira Vell', typeId: 't-character', aliases: ['Mira'], html: '<p>A smuggler.</p>', values: {} });
    const ash = await s.saveCard({ worldId: w.id, name: 'Ashford', typeId: 't-settlement', aliases: [], html: '', values: {} });
    const ford = await s.saveCard({ worldId: w.id, name: 'East Ford', typeId: 't-settlement', aliases: [], html: '', values: {} });
    nav.openWorld(w.id); nav.openView('maps');
    return { world: w.id, mira: mira.id, ash: ash.id, ford: ford.id };
  `);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- Two maps: the realm, and a city inside it ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 6000 });
  await page.type('input[placeholder="The Known Coast"]', 'Westreach');
  await clickText(page, '.segmented__item', 'A blank sheet');
  await clickText(page, 'button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-map__surface', { timeout: 20_000 });
  const maps = await store(page, `
    const T = await mod('/src/lib/worlds/timelines.ts');
    const realm = s.mapsOf(a.world)[0];
    const city = await s.saveMap({ ...realm, id: 'map-port-city', name: 'Port City', pins: [], regions: [], labels: [], points: [], decorations: [], scale: { kmPerPx: 0.01, unit: 'km' } });
    const layer = realm.layers[0].id;
    await s.changeMap(realm.id, (m) => ({ ...m, scale: { kmPerPx: 0.5, unit: 'km' }, pins: [
      { id: 'pin-ash', layerId: layer, x: 1100, y: 500, cardId: a.ash, size: 'm' },
      { id: 'pin-ford', layerId: layer, x: 2300, y: 500, cardId: a.ford, size: 'm' },
      { id: 'pin-harbour', layerId: layer, x: 2300, y: 1300, name: 'Harbour gate', mapId: city.id, size: 'm' },
    ] }));
    await s.saveTimeline(T.newTimeline({ id: 'tl-main', worldId: a.world, name: 'The Long Year', precision: 'day', by: 'me', at: new Date().toISOString() }));
    return { realm: realm.id, city: city.id, size: [realm.picture.width, realm.picture.height] };
  `, ids);
  await page.keyboard.press('0');
  await sleep(500);

  // ---- A journey from the Journeys tool ----
  await page.keyboard.press('j');
  await page.waitForSelector('.world-journeys-panel', { timeout: 4000 });
  check((await panelText(page)).includes('someone’s way across your maps'), 'the Journeys tool says what a journey is before there is one');
  await clickText(page, '.world-journeys-panel button', 'New journey');
  await page.select('select[aria-label="Whose journey it is"]', ids.mira);
  await clickText(page, '.world-journeys-panel button[type="submit"]', 'Start it');
  await page.waitForFunction(() => document.querySelector('.world-journeys-panel')?.textContent.includes('Mira Vell’s journey'), { timeout: 5000 });
  const jid = await store(page, `return s.journeysOfWorld(a)[0]?.id;`, ids.world);
  check(!!jid, 'a new journey is kept, named after whose it is');

  // Out a little, and over, so the realm's pins aren't under the panel.
  await page.keyboard.press('-');
  await sleep(200);
  await page.keyboard.press('h');
  {
    const c = await screen(page, 1700, 900);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 200, c.y + 230, { steps: 6 });
    await page.mouse.up();
  }
  await page.keyboard.press('j');
  await sleep(400);
  let p = await screen(page, 1100, 500);
  await page.mouse.click(p.x + 3, p.y + 2);
  await sleep(500);
  const afterOne = await journey(page, jid);
  if (afterOne.stops.length !== 1) { await shot(page, 'debug-first'); console.log('after the first click', JSON.stringify(afterOne.stops), await page.evaluate((x, y) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 200), p.x + 3, p.y + 2)); }
  p = await screen(page, 2300, 500);
  await page.mouse.click(p.x, p.y);
  await sleep(600);
  let j = await journey(page, jid);
  if (j.stops.length !== 2) { await shot(page, 'debug-second'); console.log('second click at', JSON.stringify(p), await page.evaluate((x, y) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 200), p.x, p.y)); }
  check(j.stops.length === 2 && j.stops[0].pinId === 'pin-ash' && j.stops[1].pinId === 'pin-ford', 'clicking on or near a pin puts a stop at that pin', JSON.stringify(j.stops));
  check(j.legs.length === 1 && j.legs[0].way === 'foot', 'between two stops is a leg, on foot to start with');
  check((await panelText(page)).includes('About 600 km, 20 days on foot'), 'a leg says how far it is and how long it takes', (await panelText(page)).slice(0, 400));
  check((await page.$$('.world-journey__stop')).length === 2 && (await page.$$('.world-journey__trail')).length === 1, 'the map draws the stops and the trail between them');

  // Dates on the world's calendar, a leg too fast for them, mended.
  await typeInto(page, 'When they’re there', 0, '1 March 1200');
  await typeInto(page, 'When they’re there', 1, '5 March 1200');
  j = await journey(page, jid);
  check(j.stops[0].when?.y === 1199 && j.stops[0].when?.m === 2 && j.stops[1].when?.d === 4, 'dates are read in the world’s calendar', JSON.stringify(j.stops.map((s) => s.when)));
  check((await panelText(page)).includes('the dates leave 4 days'), 'a leg too fast for its dates is said', (await panelText(page)).slice(0, 900));
  await shot(page, 'too-fast');
  await selectIn(page, 'How they travel from', 0, 'horse');
  await typeInto(page, 'When they’re there', 1, '15 March 1200');
  check(!(await panelText(page)).includes('the dates leave'), 'on horseback, with ten days, it adds up', (await panelText(page)).slice(0, 900));
  await typeInto(page, 'How many days they stay at Ashford', 0, '2');
  j = await journey(page, jid);
  check(j.stops[0].waitHours === 48, 'a stay is kept in hours of the world’s days');
  check((await panelText(page)).includes('“March the fifth” isn’t') === false, 'no stray problem is shown');
  await typeInto(page, 'When they’re there', 1, 'March the fifth');
  check((await panelText(page)).includes('isn’t a date on this world’s calendar'), 'a date the calendar can’t read is said in words');
  await typeInto(page, 'When they’re there', 1, '15 March 1200');

  // Into the city: a stop on the map inside, measured to the way in.
  await store(page, `nav.openMap(a.city, { from: a.realm });`, maps);
  await page.waitForFunction((n) => document.querySelector('.world-map__crumbs-here')?.textContent === n, { timeout: 6000 }, 'Port City');
  await sleep(500);
  await page.waitForSelector('.world-journeys-panel', { timeout: 4000 });
  p = await screen(page, 1500, 1000);
  await page.mouse.click(p.x, p.y);
  await sleep(600);
  j = await journey(page, jid);
  check(j.stops.length === 3 && j.stops[2].mapId === maps.city, 'the journey goes on in a map inside the first one, with the tool still open there');
  check((await panelText(page)).includes('About 400 km') && (await panelText(page)).includes('into Port City'), 'the leg into the city is measured to the harbour gate that leads into it', (await panelText(page)).slice(0, 1200));
  check((await panelText(page)).includes('Expected about'), 'a stop without a date says when it’s expected, by the legs before');
  await shot(page, 'in-the-city');
  await store(page, `nav.openMap(a.realm);`, maps);
  await page.waitForFunction((n) => document.querySelector('.world-map__crumbs-here')?.textContent === n, { timeout: 6000 }, 'Westreach');
  await sleep(500);
  check((await page.$$('.world-journey__cross')).length === 1, 'on the realm, the trail ends in a chip that goes on into Port City');
  await shot(page, 'on-the-realm');

  // On a timeline.
  await selectIn(page, 'The timeline that shows it', 0, 'tl-main');
  await store(page, `nav.openTimeline('tl-main');`);
  await page.waitForSelector('.world-timeline__lane[data-journey]', { timeout: 8000 }).catch(async (e) => {
    await shot(page, 'debug-timeline');
    console.log('timeline?', JSON.stringify(await store(page, `return { tl: s.journeyById(a).timelineId, view: nav.worldsNav?.() }`, jid)), await page.evaluate(() => document.querySelectorAll('.world-timeline__lane').length));
    throw e;
  });
  const lane = await page.evaluate(() => {
    const l = document.querySelector('.world-timeline__lane[data-journey]');
    return { name: l.querySelector('.world-timeline__lanename')?.textContent, stops: [...l.querySelectorAll('.world-timeline__event')].map((e) => e.textContent) };
  });
  check(lane.name === 'Mira Vell’s journey (the journey)' && lane.stops.length === 3 && lane.stops[2].includes('(expected)'), 'the timeline has a lane of the journey’s stops, expected ones marked', JSON.stringify(lane));
  await shot(page, 'timeline');
  const onTimeline = await page.$$('.world-timeline__lane[data-journey] .world-timeline__event');
  await onTimeline[1].click();
  await page.waitForSelector('.world-journeys-panel', { timeout: 6000 });
  check((await page.$('.world-journeys__stop[data-chosen]')) !== null && (await page.evaluate(() => document.querySelector('.world-map__crumbs-here')?.textContent)) === 'Westreach', 'clicking a stop on the timeline opens its map with the stop chosen');

  // On the card's page.
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await page.waitForFunction(() => [...document.querySelectorAll('.world-section__title')].some((h) => h.textContent.startsWith('Journeys · 1')), { timeout: 6000 });
  const cardSays = await page.evaluate(() => document.querySelector('.world-card-journeys')?.textContent ?? '');
  check(cardSays.includes('3 stops') && cardSays.includes('Westreach, Port City'), 'the card’s page lists its journeys with how far and where', cardSays);
  await shot(page, 'card-page');
  await clickText(page, '.world-card-journeys button', 'Open');
  await page.waitForSelector('.world-journeys-panel', { timeout: 6000 });

  // Playing it back, across both maps.
  await clickText(page, '.world-journeys-panel button', 'Play it back');
  await page.waitForSelector('.world-journey-play', { timeout: 4000 });
  await sleep(1200);
  const t1 = await store(page, `return (await mod('/src/components/worlds/MapJourneys.tsx')).journeyState().t;`);
  check(t1 > 0 && (await page.$('.world-journey__traveller')) !== null, 'playing moves the traveller along the trail', String(t1));
  await shot(page, 'playing');
  await page.select('select[aria-label="How fast it plays"]', '365');
  await page.waitForFunction(() => document.querySelector('.world-map__crumbs-here')?.textContent === 'Port City', { timeout: 10_000 });
  check(true, 'playback follows the traveller into Port City');
  await page.waitForFunction(() => document.querySelector('.world-journey-play [aria-label="Play"]'), { timeout: 10_000 });
  const end = await store(page, `return (await mod('/src/components/worlds/MapJourneys.tsx')).journeyState();`);
  check(!end.running && end.t > 0, 'it stops at the journey’s end');
  // Stop to stop, back and on.
  await page.click('.world-journey-play [aria-label="Back a stop"]');
  await sleep(300);
  const back = await store(page, `return (await mod('/src/components/worlds/MapJourneys.tsx')).journeyState().t;`);
  check(back < end.t, 'Back a stop goes to the last stop before');
  // With Reduce Motion it goes stop to stop.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await store(page, `(await mod('/src/components/worlds/MapJourneys.tsx')).setJourneyState({ t: 0, running: true });`);
  await sleep(1500);
  const stepped = await store(page, `
    const M = await mod('/src/components/worlds/MapJourneys.tsx');
    const J = await mod('/src/lib/worlds/journeys.ts');
    const useWorld = s.journeyById(M.journeyState().playing);
    return { t: M.journeyState().t };
  `);
  const starts = await store(page, `
    const J = await mod('/src/lib/worlds/journeys.ts');
    const C = await mod('/src/lib/worlds/calendar.ts');
    const M2 = await mod('/src/lib/worlds/model.ts');
    const j = s.journeyById(a.j);
    const maps = s.mapsOf(a.world);
    const w = { maps, mapsById: new Map(maps.map((m) => [m.id, m])), cardName: (id) => s.cardById(id)?.name, timelinesById: new Map(), calendar: C.CALENDAR_PRESETS.earth, speeds: M2.DEFAULT_SPEEDS };
    return J.stopStarts(J.playSegments(j, w));
  `, { j: jid, world: ids.world });
  check(starts.some((s) => Math.abs(s - stepped.t) < 1e-6) && stepped.t > 0, 'with Reduce Motion it steps from stop to stop', JSON.stringify({ stepped, starts }));
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await page.click('.world-journey-play [aria-label="Stop playing"]');
  await sleep(300);
  check((await page.$('.world-journey-play')) === null, 'Stop playing puts the bar away');

  // Back on the realm: drag a stop off its pin, take one out, hide and show, delete.
  await store(page, `nav.openMap(a.realm);`, maps);
  await page.waitForFunction((n) => document.querySelector('.world-map__crumbs-here')?.textContent === n, { timeout: 6000 }, 'Westreach');
  await sleep(500);
  {
    const sid = (await journey(page, jid)).stops[1].id;
    const box = await (await page.$(`.world-journey__stop[data-stop="${sid}"] circle`)).boundingBox();
    p = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const to = await screen(page, 2200, 800);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + to.x) / 2, (p.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await sleep(600);
  j = await journey(page, jid);
  check(!j.stops[1].pinId && Math.abs(j.stops[1].x - 2200) < 6 && Math.abs(j.stops[1].y - 800) < 6, 'a stop dragged off its pin stays where it was let go', JSON.stringify(j.stops[1]));
  await page.click('[aria-label="Take East Ford out of the journey"], .world-journeys__stopbtns [aria-label^="Take Stop 2"]').catch(async () => {
    const del = await page.$$('.world-journeys__stopbtns [aria-label^="Take "]');
    await del[1].click();
  });
  await sleep(600);
  j = await journey(page, jid);
  check(j.stops.length === 2 && j.legs.length === 1, 'a stop taken out joins the legs either side', JSON.stringify(j.stops.map((s) => s.id)));
  await page.click('.world-journeys-panel [aria-label="Back to every journey"]');
  await sleep(300);
  await page.click('.world-journeys__row [aria-label^="Hide"]');
  await sleep(500);
  check((await journey(page, jid)).hidden === true && (await page.$$('.world-journey__trail')).length === 0, 'a hidden journey isn’t drawn on the map');
  await page.click('.world-journeys__row [aria-label^="Show"]');
  await sleep(500);
  check(!(await journey(page, jid)).hidden && (await page.$$('.world-journey__trail')).length === 1, 'shown again, it’s drawn again');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Chronicler' } });
    const made = (await run('worlds_create_journey', { worldId: a.world, card: 'Mira', color: 'cyan', name: 'The smuggler’s run', timeline: 'The Long Year', stops: [
      { map: 'Westreach', place: 'East Ford', when: '1 June 1200', stayDays: 1, then: 'by ship' },
      { place: 'Ashford', when: '3 June 1200' },
      { map: 'Port City', x: 100, y: 100, name: 'The docks' },
    ] })).result;
    const got = (await run('worlds_get_journey', { journeyId: made.id })).result;
    const changed = (await run('worlds_change_journey', { journeyId: made.id, changeStops: [{ stop: 2, when: '20 June 1200', note: 'Lies low' }], addStops: [{ map: 'Westreach', place: 'Harbour gate', before: 3, then: 'on foot' }], removeStops: [] })).result;
    const list = (await run('worlds_list_journeys', { worldId: a.world, card: 'Mira Vell' })).result;
    let refused = ''; try { await run('worlds_change_journey', { journeyId: made.id, addStops: [{ map: 'Westreach', place: 'Nowhere-in-particular' }] }); } catch (e) { refused = e.message; }
    let badDate = ''; try { await run('worlds_change_journey', { journeyId: made.id, changeStops: [{ stop: 1, when: 'when the moon is blue' }] }); } catch (e) { badDate = e.message; }
    const removed = (await run('worlds_change_journey', { journeyId: made.id, removeStops: [3] })).result;
    return { made, got, changed, list: list.journeys, refused, badDate, removed, by: s.journeyById(made.id).by };
  `, { me: ME, world: ids.world });
  check(agent.made.stops.length === 3 && agent.made.whose === 'Mira Vell' && agent.made.timeline === 'The Long Year', 'an agent makes a journey by card, map and place names', JSON.stringify(agent.made).slice(0, 600));
  check(agent.got.stops[0].then.by === 'By ship' && agent.got.stops[0].then.distance === '600 km', 'an agent reads each leg’s way and length', JSON.stringify(agent.got.stops[0]));
  check(agent.got.problems.some((x) => /by ship, that’s 4 days, but the dates leave 1 day/.test(x)), 'an agent is told what doesn’t add up', JSON.stringify(agent.got.problems));
  check(agent.changed.stops.length === 4 && agent.changed.stops[2].place === 'Harbour gate' && agent.changed.stops[1].note === 'Lies low' && !agent.changed.problems.some((x) => /dates leave/.test(x)), 'an agent changes, adds and dates stops', JSON.stringify(agent.changed).slice(0, 900));
  check(agent.changed.stops[2].then?.into === 'Port City', 'an agent sees a leg go into another map');
  check(agent.list.length === 2, 'an agent lists a card’s journeys', JSON.stringify(agent.list));
  check(/Nothing on Westreach is called/.test(agent.refused), 'a place that isn’t on the map is said in words', agent.refused);
  check(/isn’t a date in The Known Coast’s calendar/.test(agent.badDate), 'a date the calendar can’t read is said in words to an agent', agent.badDate);
  check(agent.removed.stops.length === 3 && /Chronicler/.test(agent.by ?? ''), 'an agent takes a stop out, and the change is marked as the agent’s', JSON.stringify({ n: agent.removed.stops.length, by: agent.by }));
  await sleep(600);
  await shot(page, 'after-agent');

  // ---- Deleting asks first ----
  await page.click('.world-journeys__row .world-journeys__name');
  await sleep(300);
  await clickText(page, '.world-journeys-panel button', 'Delete');
  await page.waitForSelector('.confirm-dialog', { timeout: 3000 });
  await clickText(page, '.confirm-dialog button', 'Delete journey');
  await sleep(700);
  const left = await store(page, `return s.journeysOfWorld(a).length;`, ids.world);
  check(left === 1, 'a journey is deleted after asking, and the others stay', String(left));

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (error) {
  const pages = await browser.pages();
  const last = pages[pages.length - 1];
  if (last) await last.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => undefined);
  const seen = last ? await last.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '') : '';
  check(false, 'the walk-through finished', `${String(error?.message ?? error)}\nOn screen: ${seen.replace(/\s+/g, ' ')}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
