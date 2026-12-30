// The Academy's games in real Chrome on a UI-only LiferOS this test starts itself on port 5178 (the installed app
// keeps 5175): the lobby, choosing what fights for you and what hurts you, an agent's suggestion accepted, the music
// panel fetching a track only when played, the Boss Raid (this week's boss, a hit and a rally played back, a harder
// level mid-raid, a win) and the Foot Race (against a pacer, a move played back on the track, an item used, a win at the
// line), both in the best games, and a raid kept through a reload in the light look. Any error the page throws fails
// the test. Run: npm run test:games:browser. Pictures in tests/.out/games.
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
const shots = outDir('games');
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
  protocolTimeout: 240_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('games'), { recursive: true, force: true }), profileDir('games')),
  args: ['--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required'],
});

const errors = [];
const fetched = [];
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const textOf = (sel) => page.$eval(sel, (e) => e.textContent ?? '').catch(() => '');
async function clickText(selector, text) {
  for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
/** Runs code with LiferOS's own modules in the page. */
async function inPage(source, arg) {
  return page.evaluate(
    async (src, a) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      // eslint-disable-next-line no-new-func
      return new Function('mod', 'a', `return (async () => { ${src} })()`)(mod, a);
    },
    source,
    arg,
  );
}
/** The enemy pose showing in the replay (EnemyArt): which, its picture's address, and whether it has loaded. */
const posed = () => page.evaluate(() => { const i = document.querySelector('.games-replay[data-landed] .games-pose[data-on]'); return i ? `${i.dataset.pose} ${i.getAttribute('src')} ${i.naturalWidth}px` : 'idle'; });
/** How many frames a picture on the page has, read by the browser's own decoder (more than one: it moves). */
const framesOf = (selector) =>
  page.evaluate(async (sel) => {
    const i = document.querySelector(sel);
    if (!i) return 0;
    const data = await (await fetch(i.src)).arrayBuffer();
    const decoder = new ImageDecoder({ data, type: 'image/webp' });
    await decoder.tracks.ready;
    return decoder.tracks.selectedTrack.frameCount;
  }, selector);
/**
 * Waits for a moment of this kind to land in this pose, with its picture loaded: the moving pose, played from its
 * first frame at an address of its own (a blob of the pose's file), so it has more than one frame.
 */
const posedAs = async (kind, pose) => {
  const sel = `.games-replay[data-landed][data-kind="${kind}"] .games-pose[data-on][data-pose="${pose}"]`;
  const landed = await page
    .waitForFunction((q) => { const i = document.querySelector(q); return Boolean(i && i.getAttribute('src').startsWith('blob:') && i.complete && i.naturalWidth >= 512); }, { timeout: 6000 }, sel)
    .then(() => true, () => false);
  return landed && (await framesOf(sel)) > 1;
};
/** Whether an enemy's portrait is moving: its idle loop over its still, loaded, with more than one frame. */
const idling = async (portrait) => {
  const sel = `${portrait} img.games-idle`;
  const loaded = await page
    .waitForFunction((q) => { const i = document.querySelector(q); return Boolean(i && i.getAttribute('src').endsWith('-idle.webp') && i.complete && i.naturalWidth >= 512); }, { timeout: 6000 }, sel)
    .then(() => true, () => false);
  return loaded && (await framesOf(sel)) > 1;
};
const games = () => inPage(`return (await mod('/src/lib/games/store.ts')).gamesData();`);
async function until(read, ok, tries = 40) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await read();
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
/** Puts an entry on the person's Temple record, now or `ago` ms earlier. */
const earn = (key, xp, kind = 'puzzle-solved', ago = 0, label = 'Solved a test puzzle') =>
  inPage(
    `const s = await mod('/src/lib/temple/store.ts'); const d = await mod('/src/lib/temple/days.ts');
     const at = new Date(Date.now() - a.ago);
     s.record({ day: d.dayKey(at), add: { [a.key]: { kind: a.kind, label: a.label, at: at.toISOString(), xp: { 'knowledge.academy': a.xp } } } }); return true;`,
    { key, xp, kind, ago, label },
  );
/** Switches the Academy's view (so the games are off screen, as when the person is busy elsewhere). */
const academyView = (view) => inPage(`(await mod('/src/lib/academyView.ts')).openAcademyView(a.view); return true;`, { view });
const difficultyOfLabel = (id) => ({ gentle: 'Gentle', easy: 'Easy', normal: 'Normal', hard: 'Hard', hell: 'Hell' })[id];
const replayDone = () => page.waitForFunction(() => !document.querySelector('.games-replay'), { timeout: 30_000 });

let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/games/')) fetched.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.academy.view', 'games');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
  await page.waitForSelector('.games-mode', { timeout: 60_000 });

  // ---- The lobby ----
  check((await page.$$('.games-tabs [data-value]')).length === 2 && Boolean(await page.$('.games-mode[data-mode="raid"]')), 'two games, opening on the Boss Raid');
  check(!fetched.some((f) => f.includes('/music/')), 'no music is fetched before it’s played');
  await until(async () => fetched, (f) => f.some((x) => x.includes('/pictures/')), 20);
  check(fetched.some((f) => f.startsWith('200') && f.includes('/pictures/')), 'the boss’s picture loads', fetched.join(', '));
  // The Temple's traits: a new person's five levels are even, so every trait is ×1 and they're Rounded.
  await page.waitForSelector('.games-traits-card', { timeout: 8000 });
  check((await page.$$('.games-traits-card .games-traits > li')).length === 6, 'the lobby shows the five traits and Rounded');
  check((await textOf('.games-traits-card')).includes('Hardy') && (await textOf('.games-traits-card')).includes('Rounded'), 'by name, in words');
  await shot(page, 'lobby');

  // ---- What fights for you ----
  await clickText('.games-setup__row button', 'Change');
  await page.waitForSelector('.games-choices', { timeout: 8000 });
  await clickText('.games-choice', 'An attribute');
  await page.waitForSelector('.games-attrs', { timeout: 4000 });
  await clickText('.games-attr__all', 'Knowledge');
  await shot(page, 'power');
  await clickText('button[type="submit"]', 'Save');
  await sleep(300);
  check((await games()).setup.power.kind === 'attribute' && (await textOf('.games-setup')).includes('Knowledge'), 'Knowledge fights for you now');

  // ---- What hurts you ----
  const rows = await page.$$('.games-setup__row button');
  await rows[1].click();
  await page.waitForSelector('.games-presets', { timeout: 8000 });
  await clickText('.games-preset', 'On point in life');
  check((await page.$$('.games-rule[data-on]')).length === 6, 'the preset switches six life rules on');
  await shot(page, 'rules');
  await clickText('button[type="submit"]', 'Save');
  await sleep(300);
  const rules = (await games()).setup.rules;
  check(rules.life.habit.on && rules.life.morning.on, 'the setup keeps the rules', JSON.stringify(rules.life.morning));
  check((await textOf('.games-setup')).includes('Missed habits'), 'and says them in words');

  // ---- The Gamemaster suggests what hurts you; the person accepts ----
  const said = await inPage(
    `const g = await mod('/src/lib/connector/games.ts');
     const job = (tool, args) => ({ id: tool, tool, args, connection: {}, agent: { name: 'Gamemaster' }, at: '' });
     const r = await g.runGamesTool(a.me, job('temple_suggest_game_rules', { preset: 'life', rules: [{ rule: 'morning', by: '08:30' }, { rule: 'steps', least: 7000, size: 'light' }], why: 'You said you want better mornings and more walks.' }), 'Gamemaster');
     const o = await g.runGamesTool(a.me, job('temple_games', {}), 'Gamemaster');
     let refused = '';
     try { await g.runGamesTool(a.me, job('temple_suggest_game_rules', { preset: 'life' }), 'Gamemaster'); } catch (e) { refused = String(e.message ?? e); }
     return { r: r.result, o: o.result, refused };`,
    { me: ME },
  );
  check(said.o.suggestionWaiting?.by === 'Gamemaster' && said.o.setup.whatHurts.lifeRules.length === 6, 'an agent’s suggestion waits; the setup is unchanged', JSON.stringify(said.o.suggestionWaiting).slice(0, 200));
  check(/why/.test(said.refused), 'a suggestion without a why is refused', said.refused);
  await page.waitForSelector('.games-suggestion', { timeout: 6000 });
  check((await textOf('.games-suggestion')).includes('Gamemaster suggests'), 'the games show the suggestion');
  await shot(page, 'suggestion');
  await clickText('.games-suggestion button', 'Accept');
  await sleep(300);
  const accepted = await games();
  check(accepted.suggestion === null && accepted.setup.rules.life.morning.by === '08:30' && accepted.setup.rules.life.steps.least === 7000, 'Accept makes it the setup', JSON.stringify(accepted.setup.rules.life.steps));

  // ---- Music, in the top bar beside the focus clock, only when played ----
  check(!(await page.$('.games .music-player')) && Boolean(await page.$('.app-toolbar .music-player')), 'the music player is in the top bar, not the games');
  await page.click('.app-toolbar .music-player__button');
  await page.waitForSelector('.music-player__panel', { timeout: 4000 });
  check((await page.$$('.music-player__list li')).length === 25, 'all 25 loops are listed');
  await shot(page, 'music');
  await clickText('.music-player__list button', 'Racing the Sun');
  const music = await until(async () => fetched.filter((f) => f.includes('/music/')), (f) => f.length > 0, 20);
  check(music.some((f) => /^20[06] \/games\/music\/08\.webm$/.test(f)), 'the chosen track is fetched when played', music.join(', '));
  await page.keyboard.press('Escape');

  // ---- The Boss Raid ----
  await sleep(400);
  await page.waitForSelector('.games-mode[data-mode="raid"]', { timeout: 8000 });
  check((await textOf('.games-mode')).includes('This week’s boss') && (await textOf('.games-mode')).includes('7 days'), 'the raid tab offers this week’s boss, for a week');
  await shot(page, 'raid-lobby');
  await clickText('.games-mode button', 'Start the raid');
  await page.waitForSelector('.games-raid', { timeout: 8000 });
  const raid0 = (await games()).raid;
  check(raid0 && raid0.hp === raid0.maxHp && raid0.endsAt - raid0.startedAt === 7 * 24 * 3_600_000, 'the raid is on, the boss at full health, a week to go', `${raid0?.hp}/${raid0?.maxHp}`);
  check((await textOf('.games-raid')).includes('a day'), 'it says what it takes a day');
  check(await idling('.games-raid__portrait'), 'the boss moves: its idle animation, loaded');
  await shot(page, 'raid');
  // Away: something done, and a miss of the morning rule, made to have happened since the raid was last looked at.
  await academyView('cards');
  await page.waitForFunction(() => !document.querySelector('.games-raid'), { timeout: 8000 });
  await earn('raid:1', 40, 'card-done', 30 * 60_000, 'Finished “Ship the beta”');
  // The morning rule's time is set to ten minutes ago, after the hit (a boss at full health has nothing to heal).
  const missBy = await inPage(
    `const st = await mod('/src/lib/games/store.ts'); const days = await mod('/src/lib/temple/days.ts');
     const midnight = days.dateOf(days.dayKey()).getTime();
     const t = new Date(Date.now() - 10 * 60_000);
     const by = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
     st.changeGames((d) => {
       const struck = Object.fromEntries(Object.entries(d.raid.struck).filter(([k]) => !k.startsWith('morning:')));
       return { ...d, raid: { ...d.raid, processedAt: Date.now() - 40 * 60_000, rules: { ...d.raid.rules, life: { ...d.raid.rules.life, morning: { ...d.raid.rules.life.morning, on: true, by } } }, ruleSince: { ...d.raid.ruleSince, morning: midnight }, struck } };
     });
     return by;`,
  );
  await academyView('games');
  await page.waitForSelector('.games-raid .games-replay', { timeout: 10_000 });
  check((await textOf('.games-replay__head')).includes('While you were away'), 'coming back to the raid plays what happened', await textOf('.games-replay__head'));
  await page.waitForSelector('.games-bubble[data-kind="hit"]', { timeout: 8000 });
  check((await textOf('.games-bubble[data-kind="hit"]')).includes('Ship the beta') && !!(await page.$('.games-replay__side[data-side="foe"] .games-bubble')), 'what you did hits the boss, in a bubble over it', await textOf('.games-bubble'));
  check(await posedAs('hit', 'hit'), 'the boss shows its hit pose as the hit lands, the whole picture loaded', await posed());
  await page.waitForSelector('.games-bubble[data-kind="rally"]', { timeout: 10_000 });
  check((await textOf('.games-bubble[data-kind="rally"]')).includes(`No morning preview by ${missBy}`), 'and the miss makes it rally', await textOf('.games-bubble'));
  check(await posedAs('rally', 'strike'), 'the boss rallies in its strike pose', await posed());
  await sleep(350);
  await shot(page, 'raid-rally');
  await replayDone();
  const raid1 = (await games()).raid;
  // 40 Knowledge XP, against this week's weakness. How much more or less is the rule tests' (traits.test.ts).
  const raidHits = raid1.feed.filter((e) => e.kind === 'hit' && e.who === 'You');
  const tag = raid1.weak?.weak === 'knowledge' ? 'weak' : raid1.weak?.resists === 'knowledge' ? 'resisted' : undefined;
  check(raidHits.length === 1 && raidHits[0].attr === 'knowledge' && raidHits[0].tag === tag, 'the hit lands as Knowledge, against the week’s weakness', `${JSON.stringify(raidHits[0])} (${JSON.stringify(raid1.weak)})`);
  check(raid1.stats.damage === raidHits[0]?.amount && Boolean(raid1.traits), 'the raid keeps its traits, and the damage is the hit’s', `${raid1.stats.damage}`);
  check(raid1.stats.healed > 0 && raid1.seenSeq === raid1.seq, 'the hit and the rally are kept, and seen', `${raid1.stats.damage} / +${raid1.stats.healed}`);
  // Harder from now: the boss keeps its share of health.
  const level0 = raid1.difficulty;
  await clickText('.games-raid .games-pill--button', difficultyOfLabel(level0));
  await page.waitForSelector('.games-levels', { timeout: 6000 });
  check((await textOf('.games-levels')).includes('heals 10%') && (await textOf('[role="dialog"]')).includes('The boss keeps its share of health'), 'the raid’s levels say how much a miss heals it');
  await clickText('.games-level', 'Hard');
  await clickText('button[type="submit"]', 'Use it from now');
  await sleep(300);
  const raid2 = (await games()).raid;
  check(raid2.difficulty === 'hard' && raid2.levels.length === 2 && Math.abs(raid2.hp / raid2.maxHp - raid1.hp / raid1.maxHp) < 0.01, 'Hard from now, the boss as worn down as before', `${raid1.hp}/${raid1.maxHp} → ${raid2.hp}/${raid2.maxHp}`);
  // Bring it down.
  const goldBeforeRaid = (await games()).gold;
  await earn('raid:2', 20_000, 'card-done', 0, 'Finished the whole plan');
  await until(games, (d) => d.raid?.ended);
  await replayDone();
  const raid3 = (await games()).raid;
  check(raid3.ended?.outcome === 'won' && (await games()).gold === goldBeforeRaid + raid3.ended.gold && raid3.ended.gold > 0, 'it’s down, and the gold lands', `${raid3.ended?.gold} gold`);
  await page.waitForFunction(() => document.querySelector('.games-raid .games-ended')?.textContent?.includes('You brought down'), { timeout: 8000 });
  await shot(page, 'raid-won');
  await clickText('.games-raid .games-ended button', 'Back to the games');
  await page.waitForSelector('.games-mode[data-mode="raid"]', { timeout: 8000 });
  check((await textOf('.games-best')).includes('raid'), 'the raid is in the best games', await textOf('.games-best'));

  // ---- The Foot Race ----
  await page.click('.games-tabs [data-value="race"]');
  await page.waitForSelector('.games-mode[data-mode="race"]', { timeout: 8000 });
  check((await page.$$('.games-mode[data-mode="race"]')).length === 3, 'three races: a day, three days, a week');
  await shot(page, 'race-lobby');
  await clickText('.games-mode[data-mode="race"] button', 'Start the race');
  await page.waitForSelector('.games-race .games-track', { timeout: 8000 });
  const race0 = (await games()).race;
  check(race0 && race0.length === 'day' && race0.pacer && (await page.$$('.games-lane')).length === 2, 'a day race, against a pacer (nothing last week to race), on two lanes', JSON.stringify({ pacer: race0?.pacer, track: race0?.track }));
  await academyView('cards');
  await page.waitForFunction(() => !document.querySelector('.games-race'), { timeout: 8000 });
  await earn('race:1', 25, 'card-done', 20 * 60_000, 'Finished “Draft the talk”');
  await inPage(`(await mod('/src/lib/games/store.ts')).changeGames((d) => ({ ...d, race: { ...d.race, processedAt: Date.now() - 30 * 60_000 } })); return true;`);
  await academyView('games');
  await page.waitForSelector('.games-race .games-replay', { timeout: 10_000 });
  await page.waitForSelector('.games-lane[data-who="you"] .games-bubble[data-kind="run"]', { timeout: 8000 });
  check((await textOf('.games-bubble[data-kind="run"]')).includes('Draft the talk'), 'coming back, your move plays over your lane', await textOf('.games-bubble'));
  await shot(page, 'race-replay');
  await replayDone();
  check((await games()).race.you === 25, 'you ran 25');
  // An item in hand, used.
  await inPage(`(await mod('/src/lib/games/store.ts')).changeGames((d) => ({ ...d, race: { ...d.race, item: 'snare' } })); return true;`);
  await page.waitForSelector('.games-race__item:not([data-empty])', { timeout: 6000 });
  check((await textOf('.games-race__item')).includes('Snare'), 'the item in hand shows with what it does');
  await shot(page, 'race-item');
  await clickText('.games-race__item button', 'Use it');
  await page.waitForFunction(() => document.querySelector('.games-race .games-status')?.textContent?.includes('Snare set'), { timeout: 6000 });
  check((await games()).race.effects.snare === true && !(await games()).race.item, 'used: the snare is set for the ghost’s next move');
  await replayDone();
  // Across the line.
  const goldBeforeRace = (await games()).gold;
  await earn('race:2', 5000, 'card-done', 0, 'Finished everything');
  await until(games, (d) => d.race?.ended);
  await replayDone();
  const race1 = (await games()).race;
  check(race1.ended?.outcome === 'won' && race1.ended.by === 'finish' && (await games()).gold === goldBeforeRace + race1.ended.gold, 'you crossed the line first, and the gold lands', `${race1.ended?.gold} gold`);
  check((await textOf('.games-race')).includes('You won at the line'), 'the race says so');
  await shot(page, 'race-won');
  await clickText('.games-race button', 'Back to the games');
  await page.waitForSelector('.games-mode[data-mode="race"]', { timeout: 8000 });
  check((await textOf('.games-best')).includes('A day race'), 'the race is in the best games too');
  const told = await inPage(`const g = await mod('/src/lib/connector/games.ts'); return (await g.runGamesTool(a.me, { id: 't', tool: 'temple_games', args: {}, connection: {}, agent: { name: 'Gamemaster' }, at: '' }, 'Gamemaster')).result;`, { me: ME });
  check(told.raid === null && told.race === null && told.bestGames.some((b) => /raid$/.test(b.game)), 'agents read the raid and the race (both put away now) and the best games', JSON.stringify(told.bestGames).slice(0, 200));
  await page.click('.games-tabs [data-value="raid"]');
  await page.waitForSelector('.games-mode[data-mode="raid"]', { timeout: 8000 });
  await clickText('.games-mode button', 'Start the raid');
  await page.waitForSelector('.games-raid', { timeout: 8000 });
  const kept = (await games()).raid;
  await sleep(800);

  // ---- Kept through a reload, in the light look ----
  await page.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
  await page.waitForSelector('.games-raid', { timeout: 30_000 });
  const again = (await games()).raid;
  check(again?.id === kept.id && again.maxHp === kept.maxHp, 'the raid is still there after a reload');
  await sleep(500);
  await shot(page, 'raid-light');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (e) {
  check(false, 'the walk-through finished', String(e?.stack ?? e).slice(0, 800));
  if (page) await shot(page, 'failed').catch(() => undefined);
} finally {
  await browser.close();
  await server.close();
}
finish();
