// The games together in real Chrome, two people in two windows of their own (separate
// browser contexts, as two computers): Sam sets up a Boss Raid with Ana, Ana is told in her notifications and joins,
// Sam starts it, what each does lands on the other's screen live (numbers only: Ana never sees what earned Sam's
// hits), and the boss comes down and pays them both; then a Foot Race together with an item used and a win at the
// line. LiferOS runs UI-only on port 5178; the online rooms are a small in-memory stand-in in this test that behaves
// as the migration's rules and functions do (supabase/migrations/20261129000000_liferos_game_rooms.sql, checked
// for real by test:db) and pushes changes to both windows as Supabase's realtime would. Run:
// npm run test:games:together. Pictures in tests/.out/games-together.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEST_PERSON, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('games-together');
const SAM = TEST_PERSON;
const ANA = `${TEST_PERSON}-2`;
const PEOPLE = [
  { id: SAM, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true },
  { id: ANA, name: 'Ana Reyes', role: '', title: '', avatar: '🐢', color: 'teal', setUp: true },
];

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

// ---- The online rooms, as the migration has them ----------------------------------------------------------------
const rooms = new Map();
const players = new Map();
const pages = [];
const fail = (message) => ({ data: null, error: { message } });
const push = () => setTimeout(() => pages.forEach((p) => p.evaluate(() => window.__gamesPush?.()).catch(() => undefined)), 30);
function handle(me, op) {
  const sees = (r) => r.member_ids.includes(me) || r.invited_ids.includes(me);
  if (op.kind === 'select' && op.table === 'game_rooms') return { data: [...rooms.values()].filter(sees), error: null };
  if (op.kind === 'select' && op.table === 'game_players') {
    const rows = [...players.values()].filter((p) => (op.inVals ?? []).includes(p.room_id) && rooms.get(p.room_id)?.member_ids.includes(me));
    return { data: rows, error: null };
  }
  if (op.kind === 'insert' && op.table === 'game_rooms') {
    const r = op.row;
    if (r.created_by !== me || JSON.stringify(r.member_ids) !== JSON.stringify([me]) || r.data.startedAt !== undefined) return fail('new row violates row-level security policy');
    if (r.member_ids.length + r.invited_ids.length > 4) return fail('violates check constraint "game_rooms_people"');
    rooms.set(r.id, { ...r, updated_at: new Date().toISOString() });
    push();
    return { data: null, error: null };
  }
  if (op.kind === 'upsert' && op.table === 'game_players') {
    const r = op.row;
    if (r.person_id !== me || !rooms.get(r.room_id)?.member_ids.includes(me)) return fail('new row violates row-level security policy');
    players.set(`${r.room_id}|${me}`, { room_id: r.room_id, person_id: me, data: r.data });
    push();
    return { data: null, error: null };
  }
  if (op.kind === 'rpc') {
    const r = rooms.get(op.args.rid);
    const done = (data = null) => (push(), { data, error: null });
    switch (op.name) {
      case 'game_room_join':
        if (!r || !r.invited_ids.includes(me)) return fail('You aren’t invited to this game.');
        if (r.data.startedAt) return fail('This game has already started.');
        r.member_ids = [...r.member_ids, me];
        r.invited_ids = r.invited_ids.filter((x) => x !== me);
        return done();
      case 'game_room_leave':
        if (!r) return done();
        if (r.invited_ids.includes(me)) r.invited_ids = r.invited_ids.filter((x) => x !== me);
        else if ((!r.data.startedAt && r.created_by === me) || r.member_ids.length <= 1) {
          rooms.delete(r.id);
          for (const k of [...players.keys()]) if (k.startsWith(`${r.id}|`)) players.delete(k);
        } else r.member_ids = r.member_ids.filter((x) => x !== me);
        return done();
      case 'game_room_start': {
        if (!r || r.created_by !== me) return fail('Only the person who set up the game starts it.');
        if (r.member_ids.length < 2) return fail('A game together needs someone else in it first.');
        const at = Date.now();
        r.data = { ...r.data, startedAt: at, endsAt: at + op.args.days * 86_400_000 };
        r.invited_ids = [];
        return done(r.data);
      }
      case 'game_room_settle':
        if (!r || !r.member_ids.includes(me)) return fail('You aren’t in this game.');
        if (!r.data.ended) r.data = { ...r.data, ended: op.args.ended };
        return done(r.data);
      case 'game_room_invite':
        r.invited_ids = [...new Set([...r.invited_ids, ...op.args.people])];
        return done();
    }
  }
  return fail(`The stand-in doesn’t know ${JSON.stringify(op)}`);
}

// The client the page's games use: the shape of supabase-js's that togetherStore.ts calls.
const FAKE_CLIENT = `
  window.__fakeGamesClient = {
    from(table) {
      return {
        select() {
          const q = { table, kind: 'select', inVals: null };
          const p = { in(_c, vals) { q.inVals = vals; return p; }, then(ok, no) { return window.__gamesDb(q).then(ok, no); } };
          return p;
        },
        insert(row) { return window.__gamesDb({ table, kind: 'insert', row }); },
        upsert(row) { return window.__gamesDb({ table, kind: 'upsert', row }); },
      };
    },
    rpc(name, args) { return window.__gamesDb({ kind: 'rpc', name, args }); },
    channel() {
      const ch = { cbs: [], on(_e, _f, cb) { this.cbs.push(cb); return this; }, subscribe() { (window.__gamesChannels ??= []).push(this); return this; } };
      return ch;
    },
    removeChannel(ch) { window.__gamesChannels = (window.__gamesChannels || []).filter((c) => c !== ch); return Promise.resolve(); },
  };
  window.__gamesPush = () => (window.__gamesChannels || []).forEach((c) => c.cbs.forEach((cb) => cb({})));
`;

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 240_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('games-together'), { recursive: true, force: true }), profileDir('games-together')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
async function windowFor(me) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1360, height: 940, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  page.on('pageerror', (e) => {
    errors.push(`${me}: ${e}`);
    console.log(`page error (${me}): ${String(e).slice(0, 400)}`);
  });
  await page.exposeFunction('__gamesDb', (op) => handle(me, op));
  await page.evaluateOnNewDocument(FAKE_CLIENT);
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate(
    (who, people) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people, activeId: who }));
      localStorage.setItem('liferos.theme', 'dark');
      localStorage.setItem('liferos.academy.view', 'games');
      localStorage.setItem('liferos.games.tab', 'raid');
      localStorage.setItem('liferos.desktop.welcomed', '1');
    },
    me,
    PEOPLE,
  );
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  pages.push(page);
  return page;
}
const inPage = (page, source, arg) =>
  page.evaluate(
    async (src, a) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      // eslint-disable-next-line no-new-func
      return new Function('mod', 'a', `return (async () => { ${src} })()`)(mod, a);
    },
    source,
    arg,
  );
const textOf = (page, sel) => page.$eval(sel, (e) => e.textContent ?? '').catch(() => '');
async function clickText(page, selector, text) {
  for (let i = 0; i < 20; i += 1) {
    for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
    await sleep(250);
  }
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
const games = (page) => inPage(page, `return (await mod('/src/lib/games/store.ts')).gamesData();`);
async function until(read, ok, tries = 60) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await read();
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
const earn = (page, key, xp, label) =>
  inPage(
    page,
    `const s = await mod('/src/lib/temple/store.ts'); const d = await mod('/src/lib/temple/days.ts');
     const at = new Date();
     s.record({ day: d.dayKey(at), add: { [a.key]: { kind: 'card-done', label: a.label, at: at.toISOString(), xp: { 'knowledge.academy': a.xp } } } }); return true;`,
    { key, xp, label },
  );
const connect = (page, me) => inPage(page, `(await mod('/src/lib/games/togetherStore.ts')).connectTogether(window.__fakeGamesClient, a.me); return true;`, { me });
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const replayDone = (page) => page.waitForFunction(() => !document.querySelector('.games-replay'), { timeout: 40_000 });

try {
  const sam = await windowFor(SAM);
  const ana = await windowFor(ANA);
  for (const [page, me] of [
    [sam, SAM],
    [ana, ANA],
  ]) {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
    await page.waitForSelector('.games-tabs', { timeout: 60_000 });
    await connect(page, me);
  }

  // ---- Sam sets up a raid with Ana ----
  await sam.waitForSelector('.games-together[data-mode="raid-together"]', { timeout: 20_000 });
  check((await textOf(sam, '.games-together')).includes('Ana Reyes'), 'Sam can pick Ana, who is in this LiferOS');
  await shot(sam, 'raid-set-up');
  await clickText(sam, '.games-people__chip', 'Ana Reyes');
  await clickText(sam, '.games-together button.btn-modern-primary', 'Invite and set it up');
  await sam.waitForSelector('.games-together-lobby', { timeout: 10_000 });
  check((await textOf(sam, '.games-together-lobby')).includes('Invited'), 'the lobby shows Ana as invited');
  check([...rooms.values()].length === 1 && [...rooms.values()][0].invited_ids.includes(ANA), 'a room online, Ana invited');

  // ---- Ana is told, and joins ----
  await ana.waitForFunction(() => document.querySelector('.chat-button__badge')?.textContent === '1' || document.querySelector('.games-invite'), { timeout: 20_000 });
  const told = await until(() => inPage(ana, `const s = await mod('/src/lib/crm/store.ts'); return s.crmState().notifications.filter((n) => n.kind === 'game').map((n) => n.text + ' / ' + n.actorId);`), (v) => v.length > 0);
  check(told.length === 1 && told[0].includes('invites you to a Boss Raid together') && told[0].includes(SAM), 'Ana’s notifications say Sam invited her', JSON.stringify(told));
  await ana.waitForSelector('.games-invite', { timeout: 10_000 });
  check((await textOf(ana, '.games-invite')).includes('Sam Carter invites you to a raid on'), 'the raid tab shows the invitation', await textOf(ana, '.games-invite'));
  await shot(ana, 'raid-invited');
  await clickText(ana, '.games-invite button', 'Join');
  await ana.waitForSelector('.games-together-lobby', { timeout: 10_000 });
  await sam.waitForFunction(() => (document.querySelector('.games-together-lobby')?.textContent ?? '').includes('Ana Reyes') && !(document.querySelector('.games-together-lobby')?.textContent ?? '').includes('Invited'), { timeout: 10_000 });
  check(true, 'Sam’s lobby shows Ana in, live');
  check(!(await ana.$('.games-together-lobby .btn-modern-primary')), 'only Sam can start it');
  await shot(sam, 'raid-lobby');

  // ---- Sam starts it ----
  await clickText(sam, '.games-together-lobby button', 'Start it');
  await sam.waitForSelector('.games-raid--together', { timeout: 10_000 });
  await ana.waitForSelector('.games-raid--together', { timeout: 10_000 });
  const room = [...rooms.values()][0];
  check(room.data.startedAt > 0 && room.data.endsAt - room.data.startedAt === 7 * 86_400_000, 'it runs a week from the start');
  const boss0 = await until(() => textOf(sam, '.games-raid--together .games-status'), (t) => /\d/.test(t));
  check(/1,512|1512/.test(boss0), 'the boss is both their weeks added up (756 each, no history yet)', boss0.slice(0, 120));

  // ---- What each does reaches the other ----
  await earn(ana, 'ana:1', 90, 'Ana’s secret thing');
  await sam.waitForSelector('.games-raid--together .games-replay', { timeout: 20_000 });
  await sam.waitForFunction(() => (document.querySelector('.games-bubble')?.textContent ?? '').includes('Ana Reyes'), { timeout: 10_000 });
  const bubble = await textOf(sam, '.games-bubble');
  // Ana's 90 XP lands with her traits and the week's weakness, as it would in a raid alone.
  const anaHit = Number((bubble.match(/−(\d[\d,]*)/)?.[1] ?? '0').replace(/,/g, ''));
  check(bubble.includes('Ana Reyes hits') && anaHit >= 90, 'Sam sees Ana’s hit as it lands, in a bubble over the boss, shaped by her traits', bubble);
  const anaRow = players.get(`${room.id}|${ANA}`)?.data ?? {};
  check(anaRow.role && !('traits' in anaRow) && !('shadow' in anaRow) && !('seen' in anaRow), 'the room gets her role and nothing else of her Temple', JSON.stringify(Object.keys(anaRow)));
  check(!bubble.includes('secret'), 'but never what earned it');
  await shot(sam, 'raid-ana-hits');
  await replayDone(sam);
  const anaLog = await until(() => textOf(ana, '.games-log'), (t) => t.includes('secret'));
  check(anaLog.includes('You hit') && anaLog.includes('Ana’s secret thing'), 'Ana’s own log says what earned it', anaLog.slice(0, 200));
  check(!(await textOf(sam, '.games-log')).includes('secret'), 'Sam’s log doesn’t');
  const partsText = await until(() => textOf(sam, '.games-party--bars'), (t) => t.includes(`−${anaHit}`));
  check(partsText.includes('Ana Reyes') && partsText.includes(`−${anaHit}`), 'everyone’s part shows', partsText);
  check(/Guard|Warden|Striker|Seer|Pacer/.test(partsText), 'with each person’s role', partsText);

  // ---- Sam brings it down ----
  const goldSam = (await games(sam)).gold;
  const goldAna = (await games(ana)).gold;
  await earn(sam, 'sam:1', 2000, 'Finished the whole plan');
  await until(() => Promise.resolve([...rooms.values()][0]?.data.ended), (v) => Boolean(v), 80);
  check([...rooms.values()][0].data.ended?.outcome === 'won', 'the room is settled once: won');
  const paidSam = await until(() => games(sam), (d) => d.together.raid?.paid, 80);
  const paidAna = await until(() => games(ana), (d) => d.together.raid?.paid, 80);
  check(paidSam.gold === goldSam + paidSam.together.raid.paid.gold && paidSam.together.raid.paid.gold === 150, 'it pays Sam their level’s gold', `${paidSam.together.raid?.paid?.gold}`);
  check(paidAna.gold === goldAna + 150, 'and Ana hers');
  check(paidAna.best.some((b) => b.game === 'raid' && b.party === 2 && b.outcome === 'won'), 'in Ana’s best runs, played by two');
  await replayDone(sam);
  await sam.waitForFunction(() => (document.querySelector('.games-raid--together .games-ended')?.textContent ?? '').includes('The party brought down'), { timeout: 20_000 });
  await shot(sam, 'raid-won');
  // Each person's own drops: seeded by the room and the person, so they differ, and only in their own stash.
  const samFound = paidSam.together.raid.found ?? [];
  const anaFound = paidAna.together.raid.found ?? [];
  check(samFound.length === 4 && anaFound.length === 4 && samFound.every((p) => paidSam.gear.stash.some((x) => x.id === p.id)), 'a raid won together drops four pieces for each, into their own stash', `${samFound.length} / ${anaFound.length}`);
  check(samFound.map((p) => p.id).join() !== anaFound.map((p) => p.id).join(), 'each gets their own', JSON.stringify([samFound.map((p) => p.name), anaFound.map((p) => p.name)]));
  check(!JSON.stringify([...players.values()]).includes(samFound[0]?.name ?? '§'), 'and the room never hears what dropped');
  // The phone's description of it: roles, and Sam's drops as tiles.
  const phone = await inPage(sam, `const g = await mod('/src/lib/companion/games.ts'); return (await g.answerGames({ op: 'home', args: {} }, a.me, a.everyone));`, { me: SAM, everyone: { [SAM]: { name: 'Sam Carter' }, [ANA]: { name: 'Ana Reyes' } } });
  const tScreen = phone.raid?.together;
  check(tScreen?.panels?.some((p) => p.title === 'Everyone’s part' && p.rows.every((r) => / · (Guard|Warden|Striker|Seer|Pacer)/.test(r.title))) && tScreen.panels.some((p) => p.title === 'Roles' && p.rows.length === 5), 'the phone gets everyone’s role and what the roles do', JSON.stringify(tScreen?.panels?.map((p) => p.title)));
  check(tScreen?.panels?.[0]?.rows?.length === 4 && tScreen.panels[0].rows.every((r) => r.piece?.kind), 'and Sam’s drops as tiles', JSON.stringify(tScreen?.panels?.[0]?.rows)?.slice(0, 200));
  await clickText(sam, '.games-ended button', 'Back to the games');
  await sam.waitForSelector('.games-together[data-mode="raid-together"]', { timeout: 10_000 });
  check(!(await games(sam)).together.raid, 'put away');
  await replayDone(ana);
  await clickText(ana, '.games-ended button', 'Back to the games');
  await until(() => Promise.resolve(rooms.size), (n) => n === 0);
  check(rooms.size === 0, 'the last one out takes the room away');

  // ---- A race together ----
  for (const p of [sam, ana]) await p.click('.games-tabs [data-value="race"]');
  await sam.waitForSelector('.games-together[data-mode="race-together"]', { timeout: 10_000 });
  await clickText(sam, '.games-together .games-people__chip', 'Ana Reyes');
  await clickText(sam, '.games-together button.btn-modern-primary', 'Invite and set it up');
  await ana.waitForSelector('.games-invite', { timeout: 20_000 });
  check((await textOf(ana, '.games-invite')).includes('a day race') && (await textOf(ana, '.games-invite')).includes('each at their own pace'), 'the race invitation says how long and how it’s counted');
  await clickText(ana, '.games-invite button', 'Join');
  await sam.waitForFunction(() => !(document.querySelector('.games-together-lobby')?.textContent ?? '').includes('Invited'), { timeout: 10_000 });
  await clickText(sam, '.games-together-lobby button', 'Start it');
  await sam.waitForSelector('.games-race--together .games-track', { timeout: 10_000 });
  await ana.waitForSelector('.games-race--together .games-track', { timeout: 10_000 });
  check((await sam.$$('.games-race--together .games-lane')).length === 2, 'two lanes');
  // Ana runs a third of her day: she passes a fifth and picks up an item.
  await earn(ana, 'ana:2', 40, 'Ana ran');
  await until(() => games(ana), (d) => (d.together.race?.moves ?? []).length > 0, 80);
  await replayDone(ana);
  await ana.waitForSelector('.games-race__item:not([data-empty])', { timeout: 20_000 });
  const item = await textOf(ana, '.games-race__item');
  check(/Shield|Smokescreen|Treadmill|Gold coin/.test(item), 'in the lead, she gets a defending item', item);
  await shot(ana, 'race-item');
  await clickText(ana, '.games-race__item button', 'Use it');
  await until(() => games(ana), (d) => (d.together.race?.uses ?? []).length === 1);
  await ana.waitForSelector('.games-race__item[data-empty]', { timeout: 10_000 });
  check(true, 'used: the item leaves her hand');
  await sam.waitForFunction(() => [...document.querySelectorAll('.games-log li')].some((li) => /Ana Reyes uses/.test(li.textContent ?? '')), { timeout: 20_000 });
  check(true, 'Sam sees that Ana used an item');
  // Sam sprints over the line.
  await earn(sam, 'sam:2', 3000, 'Everything at once');
  await until(() => Promise.resolve(players.get(`${[...rooms.values()][0]?.id}|${SAM}`)?.data.moves.length ?? 0), (n) => n > 0, 80);
  await replayDone(sam);
  await sam.waitForSelector('.games-race--together .games-race__again', { timeout: 30_000 }).catch(() => undefined);
  const placed = await until(() => textOf(sam, '.games-race--together .games-race__head'), (t) => t.includes('1. You'), 80);
  check(placed.includes('1. You') && placed.includes('2. Ana Reyes'), 'Sam crossed first, Ana second', placed);
  check(Boolean([...rooms.values()][0]?.data.ended), 'the race is settled');
  const raceSam = await until(() => games(sam), (d) => d.together.race?.paid, 80);
  check(raceSam.together.race.paid.gold > 0, 'the winner is paid', `${raceSam.together.race?.paid?.gold}`);
  await shot(sam, 'race-won');
  // The light look, after a reload: the game comes back from the room as it was.
  await sam.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
  await sam.reload({ waitUntil: 'domcontentloaded' });
  await sam.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await sam.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
  await sam.waitForSelector('.games-tabs', { timeout: 60_000 });
  await connect(sam, SAM);
  await sam.waitForSelector('.games-race--together .games-race__again', { timeout: 30_000 });
  check((await textOf(sam, '.games-race--together .games-race__head')).includes('1. You'), 'after a reload the race is as it ended');
  await shot(sam, 'race-won-light');
  check(errors.length === 0, 'no page errors', errors.join('\n'));
} catch (error) {
  check(false, 'the test ran to the end', String(error?.stack ?? error));
  for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(shots, `failed-${i}.png`) }).catch(() => undefined);
  console.log('rows:', JSON.stringify([...players.values()].map((p) => ({ who: p.person_id, moves: p.data.moves, upTo: p.data.upTo }))));
  for (const p of pages) {
    const d = await games(p).catch(() => null);
    const t = await inPage(p, `const t = await mod('/src/lib/temple/store.ts'); const s = await mod('/src/lib/games/togetherStore.ts'); return { temple: t.templeState().status, person: t.templeState().personId, store: s.togetherState().status, me: s.togetherState().me };`).catch((e) => String(e));
    console.log('window:', JSON.stringify(t), JSON.stringify(d?.together?.raid && { startedAt: d.together.raid.startedAt, processedAt: d.together.raid.processedAt, moves: d.together.raid.moves, seenKeys: d.together.raid.seenKeys }));
  }
} finally {
  await browser.close();
  await server.close();
}
finish();
