// LiferOS inside LiferCompanion, with the computer off (OnlineRunner.kt opens the website in a hidden view): both
// LiferCompanion's own page (companion.html, which loads only what answers the phone and nothing that moves) and the
// whole website (which LiferCompanions before it open), each given the phone's bridge (LiferCompanionNative, stood in for here exactly as the app adds it, before
// the page's own scripts), tells the phone whether it's signed in, answers the phone's questions with the same steps
// as the computer's window (Today, the Temple, the Workspace, chat's home), puts the phone's texts and calls on the
// timelines, keeps mailboxes sent from the computer as the person's own (one per address), and never asks the
// computer's relay for anything.
// The website is built into tests/.out/web/companion-site (about a minute) and served by the stand-ins for Netlify
// and Supabase (tests/web/standins.mjs): no real project, phone or computer is touched.
//
// Run: node tests/web/companion.e2e.mjs   (needs nothing running)

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { CHROME, ROOT, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';
import { MEMBER, OUTSIDER, startNetlify, startSupabase } from './standins.mjs';

const OUT = outDir('web');
const SUPABASE_PORT = 54396;

const site = path.join(OUT, 'companion-site');
console.log('Building the website…');
{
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

// A text written on the website for the member's phone, to someone who isn't in their CRM: the phone's own LiferOS
// doesn't hand it to the phone (as the computer's relay wouldn't), and says so on the text.
// (Written 20 minutes ago: a text to someone not in the CRM waits ten minutes, in case they were just added.)
const WAITING_TEXT = { id: 'ptext-e2ewaiting1', person_id: MEMBER.id, number: '35699000001', body: 'Running late', status: 'waiting', created_at: new Date(Date.now() - 20 * 60_000).toISOString(), updated_at: new Date().toISOString() };
// One written just now to someone added to the CRM a moment later: handed to the phone once the CRM has them.
const NEW_TEXT = { id: 'ptext-e2enewlead1', person_id: MEMBER.id, number: '35699000002', body: 'Welcome aboard', status: 'waiting', created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
// An event in two hours with a reminder half an hour before: the phone rings it with an alarm of its own, nothing of
// LiferOS open (CalendarAlarms.kt).
const CALENDAR = { id: 'cal-e2e', ownerId: MEMBER.id, name: 'Calendar', color: 'blue', kind: 'own', isDefault: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
const inTwoHours = new Date(Date.now() + 2 * 3_600_000);
const EVENT = { id: 'ev-e2e-dentist', calendarId: CALENDAR.id, ownerId: MEMBER.id, uid: 'ev-e2e-dentist@liferos', sequence: 0, title: 'Dentist', location: 'Valletta', start: inTwoHours.toISOString(), end: new Date(inTwoHours.getTime() + 3_600_000).toISOString(), allDay: false, timeZone: 'UTC', attendees: [], isOrganizer: true, showAs: 'busy', reminders: [30], status: 'confirmed', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
const supabase = await startSupabase(SUPABASE_PORT, { tables: { phone_texts: [WAITING_TEXT, NEW_TEXT], cal_calendars: [{ data: CALENDAR }], cal_events: [{ data: EVENT }] } });
process.env.VITE_SUPABASE_URL = supabase.url;
process.env.VITE_SUPABASE_ANON_KEY = 'standin-anon-key';
const netlify = await startNetlify(54397, site);
const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=420,900'] });
const errors = [];

/** The phone's bridge, as OnlineRunner adds it (addJavascriptInterface is there before the page's scripts run). */
function bridge() {
  window.__said = [];
  window.__answers = {};
  window.__notes = [];
  window.__frames = 0;
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    window.__frames += 1;
    return frame(cb);
  };
  window.LiferCompanionNative = {
    state: (json) => window.__said.push(JSON.parse(json)),
    answered: (id, json) => (window.__answers[id] = JSON.parse(json)),
    notes: (json) => window.__notes.push(...JSON.parse(json)),
  };
}

const DEVICE = { id: 'phone-e2e', name: 'Stand-in phone', access: { temple: true, workspace: true, crm: true, mail: true, chat: true, notifications: true } };
let asked = 0;

/** One question, as OnlineRunner.ask sends it, and the answer the page gave through the bridge. */
async function ask(page, area, op, args = {}) {
  const id = `q-${++asked}`;
  const job = { id, area, op, args, device: DEVICE, at: new Date().toISOString() };
  await page.evaluate((qid, j) => window.__liferosCompanion.ask(qid, j), id, job);
  const at = Date.now();
  while (Date.now() - at < 20_000) {
    const answer = await page.evaluate((qid) => window.__answers[qid], id);
    if (answer) return answer;
    await sleep(200);
  }
  return { ok: false, error: 'no answer within 20 s' };
}

const lastState = (page) => page.evaluate(() => window.__said.at(-1) ?? null);

/** The phone's questions answered by one page of the website: `lean` is LiferCompanion's own (companion.html). */
async function phonePage(pathname, label, lean) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const scripts = [];
  page.on('pageerror', (error) => errors.push(`${label}: ${error.message}`));
  // No real service is asked: Open-Meteo (the weather a run saved from the phone looks up by itself) is refused.
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname);
    void (/open-meteo\.com/.test(r.url()) ? r.abort() : r.continue());
  });
  await page.evaluateOnNewDocument(bridge);
  await page.goto(`${netlify.url}${pathname}`, { waitUntil: 'networkidle0' });

  let state = await lastState(page);
  check(state?.state === 'signed-out', `${label}: before signing in, it tells the phone nobody is signed in`, JSON.stringify(state));

  await page.type('input[type="email"]', MEMBER.email);
  await page.type('input[type="password"]', 'any-password-1');
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => window.__said.at(-1)?.state === 'ready', { timeout: 20_000 }).catch(() => null);
  state = await lastState(page);
  check(state?.state === 'ready' && state.person?.id === MEMBER.id && state.person?.name === 'E2E Tester', `${label}: signed in, it tells the phone it’s ready, as whom`, JSON.stringify(state));
  netlify.requests.length = 0;

  // ---- The calendar's reminders, as the phone's own alarms ----------------------------------------------------------
  await page.waitForFunction(() => window.__notes.some((n) => n.kind === 'reminders' && n.list?.length), { timeout: 20_000 }).catch(() => null);
  const reminders = await page.evaluate(() => window.__notes.filter((n) => n.kind === 'reminders').at(-1)?.list ?? []);
  const dentist = reminders.find((r) => r.title === 'Dentist');
  check(Boolean(dentist) && Math.abs(dentist.at - (inTwoHours.getTime() - 30 * 60_000)) < 1000 && /In 30 minutes · Valletta/.test(dentist.text), `${label}: the calendar’s reminders are handed to the phone to ring itself`, JSON.stringify(reminders).slice(0, 300));

  // ---- Texts written anywhere in LiferOS, for this phone -------------------------------------------------------------
  const textWrite = () => supabase.writes.find((w) => w.table === 'phone_texts' && w.method === 'PATCH' && w.query.includes(WAITING_TEXT.id) && w.body?.status === 'failed');
  const waitedFor = Date.now();
  while (!textWrite() && Date.now() - waitedFor < 15_000) await sleep(250);
  check(Boolean(textWrite()) && /only texts people in your CRM/.test(textWrite()?.body?.error ?? ''), `${label}: a text to someone outside the CRM isn’t handed to the phone, and says why`, JSON.stringify(supabase.writes.filter((w) => w.table === 'phone_texts')).slice(0, 300));
  check(!(await page.evaluate(() => window.__notes.some((n) => n.kind === 'text'))), `${label}: …and the phone isn’t asked to send it`);
  supabase.writes.length = 0;

  // ---- Questions ---------------------------------------------------------------------------------------------------
  const today = await ask(page, 'today', 'summary');
  check(supabase.writes.some((w) => w.table === 'phone_devices' && w.body?.device_id === DEVICE.id), `${label}: a phone that asks is noted as able to text, for texts written anywhere`, JSON.stringify(supabase.writes.map((w) => w.table)));
  const reported = await ask(page, 'phone', 'text-sent', { id: WAITING_TEXT.id, ok: true });
  check(reported.ok && supabase.writes.some((w) => w.table === 'phone_texts' && w.method === 'PATCH' && w.body?.status === 'sent'), `${label}: the phone’s word that a text went is kept on it`, JSON.stringify(reported).slice(0, 200));
  check(!supabase.writes.some((w) => w.table === 'phone_texts' && w.query.includes(NEW_TEXT.id)) && !(await page.evaluate((id) => window.__notes.some((n) => n.id === id), NEW_TEXT.id)), `${label}: a text to someone not in the CRM yet waits (not refused, not sent)`);
  const crmHome = await ask(page, 'crm', 'home');
  const spaceId = crmHome.answer?.spaces?.[0]?.id;
  const lead = await ask(page, 'crm', 'new', { space: spaceId, type: 'lead', opId: `e2etextlead${lean ? 'a' : 'b'}`, fields: { firstName: 'Ana', phone: '+356 9900 0002' } });
  await page.waitForFunction((id) => window.__notes.some((n) => n.kind === 'text' && n.id === id), { timeout: 15_000 }, NEW_TEXT.id).catch(() => null);
  const handed = await page.evaluate((id) => window.__notes.filter((n) => n.kind === 'text' && n.id === id), NEW_TEXT.id);
  check(lead.ok && handed.length === 1 && handed[0].number === NEW_TEXT.number && handed[0].text === NEW_TEXT.body, `${label}: once they’re in the CRM, the text is handed to the phone to send, once`, JSON.stringify({ lead: lead.ok ? 'ok' : lead, handed }).slice(0, 300));
  check(today.ok && today.answer?.person?.name === 'E2E Tester' && today.answer?.day, `${label}: Today answers with the person and the day`, JSON.stringify(today).slice(0, 300));

  const temple = await ask(page, 'temple', 'overview');
  check(temple.ok, `${label}: the Temple’s overview answers from the online account`, JSON.stringify(temple).slice(0, 300));

  // Training: the plan and what the phone needs for its own library, and a workout sent twice saved once with its XP.
  const training = await ask(page, 'temple', 'training');
  check(training.ok && /^https:\/\/github\.com\/RepDB\//.test(training.answer?.training?.repdb?.url ?? '') && training.answer?.training?.repdb?.sha256?.length === 64 && training.answer?.training?.labels?.muscles?.pectoralis_major === 'Chest', `${label}: Training answers with the plan, RepDB’s pinned release and LiferOS’s words`, JSON.stringify(training).slice(0, 200));
  const day = new Date().toISOString().slice(0, 10);
  const workout = {
    id: `workout-phone-e2e${lean ? 'lean' : 'full'}`,
    day,
    title: 'Push',
    startedAt: new Date(Date.now() - 50 * 60_000).toISOString(),
    endedAt: new Date().toISOString(),
    exercises: [{ exercise: 'repdb:bench-press', name: 'Barbell Bench Press', category: 'strength', sets: [1, 2, 3, 4].map(() => ({ kind: 'work', reps: 8, weightKg: 60 })) }],
  };
  const saved = await ask(page, 'temple', 'workout-save', { workout });
  const again = await ask(page, 'temple', 'workout-save', { workout });
  check(saved.ok && saved.answer?.xp === 4 * 3 + 15, `${label}: a finished workout earns its XP (4 sets and the session)`, JSON.stringify(saved).slice(0, 200));
  check(again.ok && again.answer?.xp === 4 * 3 + 15 && again.answer?.training?.recent?.filter((w) => w.id === workout.id).length === 1, `${label}: sent twice, it’s saved once and counted once`, JSON.stringify(again.answer?.training?.recent ?? []).slice(0, 200));
  // Stage 3: the recent workout whole (for changing it on the phone), progress, plates.
  const mine = again.answer?.training?.recent?.find((w) => w.id === workout.id);
  const p = again.answer?.training?.progress;
  check(mine?.exercises?.[0]?.sets?.length === 4 && mine.updatedAt && p?.week?.groups?.length > 15 && p?.bests?.[0]?.points?.length === 1 && again.answer?.training?.plates?.barKg === 20, `${label}: Training answers with the recent workout whole, the week’s muscles, bests and the plates`, JSON.stringify({ mine: Boolean(mine), groups: p?.week?.groups?.length, bests: p?.bests, plates: again.answer?.training?.plates }).slice(0, 300));
  // A change from the phone: written over the copy it started from; one from a stale copy is refused in words.
  const changed = await ask(page, 'temple', 'workout-edit', { workout: { ...workout, title: 'Push (changed)', exercises: [{ ...workout.exercises[0], sets: workout.exercises[0].sets.slice(0, 2) }] }, baseUpdatedAt: mine?.updatedAt });
  check(changed.ok && changed.answer?.xp === 2 * 3 && changed.answer?.training?.recent?.find((w) => w.id === workout.id)?.title === 'Push (changed)', `${label}: a workout changed on the phone is saved, its XP worked out again`, JSON.stringify(changed).slice(0, 240));
  const stale = await ask(page, 'temple', 'workout-edit', { workout: { ...workout, title: 'Old copy' }, baseUpdatedAt: mine?.updatedAt });
  check(!stale.ok && /changed elsewhere/.test(stale.error ?? ''), `${label}: a change from a copy changed elsewhere since is refused, in words`, JSON.stringify(stale).slice(0, 200));
  const late = await ask(page, 'temple', 'workout-save', { workout });
  check(late.ok && late.answer?.training?.recent?.find((w) => w.id === workout.id)?.title === 'Push (changed)', `${label}: a late copy of the finished workout doesn’t undo the change`, JSON.stringify(late.answer?.training?.recent?.[0] ?? {}).slice(0, 200));
  // Runs, walks and rides: one recorded on the phone, its track in a file as the phone sends
  // it, saved once however often it's sent, worked out from the track, its page asked for, and shoes for it.
  const runId = `workout-phone-e2erun${lean ? 'lean' : 'full'}`;
  const points = Array.from({ length: 901 }, (_, s) => ({ s, lat: 55.68 + (s * 3) / 111_195, lng: 12.57 }));
  const encode = (values) => {
    let out = '';
    let before = 0;
    for (const value of values) {
      const v = Math.round(value);
      let z = v - before < 0 ? -2 * (v - before) - 1 : 2 * (v - before);
      before = v;
      while (z >= 32) {
        out += String.fromCharCode(32 + (z % 32) + 63);
        z = Math.floor(z / 32);
      }
      out += String.fromCharCode(z + 63);
    }
    return out;
  };
  const started = new Date(Date.now() - 20 * 60_000);
  const track = { v: 1, id: runId, start: started.toISOString(), n: points.length, t: encode(points.map((p) => p.s * 10)), lat: encode(points.map((p) => p.lat * 1e6)), lng: encode(points.map((p) => p.lng * 1e6)), hr: encode(points.map((p) => 130 + (p.s % 20))) };
  const run = { id: runId, day, title: 'Morning run', startedAt: started.toISOString(), endedAt: new Date(started.getTime() + 900_000).toISOString(), exercises: [], activity: { sport: 'run', distanceM: 2700, movingS: 900, elapsedS: 900, timerS: 900, splits: [], splitUnit: 'km', felt: 5, sensors: ['gps', 'strap'] } };
  const files = [{ name: 'track.json', type: 'application/json', data: Buffer.from(JSON.stringify(track)).toString('base64') }];
  const ran = await ask(page, 'temple', 'activity-save', { workout: run, files });
  const ranAgain = await ask(page, 'temple', 'activity-save', { workout: run, files });
  const pageOf = ran.answer?.activity;
  check(ran.ok && Math.abs((pageOf?.summary?.distanceM ?? 0) - 2700) < 60 && pageOf?.summary?.splits?.length === 3 && pageOf?.samples?.length > 50 && pageOf?.route?.coords?.length > 1 && ran.answer?.xp >= 30, `${label}: a run from the phone is worked out from its track, with its page and XP`, JSON.stringify({ ok: ran.ok, error: ran.error, d: pageOf?.summary?.distanceM, splits: pageOf?.summary?.splits?.length, xp: ran.answer?.xp }).slice(0, 300));
  check(ranAgain.ok && ranAgain.answer?.training?.recent?.filter((w) => w.id === runId).length === 1 && ranAgain.answer?.training?.recent?.find((w) => w.id === runId)?.activity?.sport === 'run', `${label}: sent twice, the run is saved once, listed as a run`);
  const askedPage = await ask(page, 'temple', 'activity', { id: runId });
  check(askedPage.ok && askedPage.answer?.activity?.id === runId && askedPage.answer?.activity?.samples?.length > 50, `${label}: the phone asks for the run’s page`, JSON.stringify(askedPage).slice(0, 200));
  const shoes = await ask(page, 'temple', 'gear-save', { gear: { id: `gear-phone-e2e${lean ? 'lean' : 'full'}`, title: 'Pegasus 41', type: 'shoes', startM: 100_000, replaceAtM: 700_000, isDefault: true } });
  const shoesListed = shoes.answer?.training?.gear?.find((g) => g.title === 'Pegasus 41');
  check(shoes.ok && shoesListed?.metres === 100_000 && shoesListed?.isDefault === true, `${label}: shoes made on the phone, with the distance they had`, JSON.stringify(shoesListed ?? shoes).slice(0, 200));
  const goal = await ask(page, 'temple', 'training-set', { weekGoal: { km: 2, sports: ['run'] }, distanceUnit: 'km' });
  check(goal.ok && goal.answer?.training?.weekGoal?.km === 2 && goal.answer?.training?.week?.metres > 2000, `${label}: the weekly distance set from the phone, this week’s run counting toward it`, JSON.stringify(goal.answer?.training?.week ?? goal).slice(0, 200));
  // History and the heatmap, answered by the phone's own LiferOS too.
  const history = await ask(page, 'temple', 'activity-history', {});
  const h = history.answer?.history;
  check(history.ok && h?.tiles?.all?.count >= 1 && h?.totals?.week?.length >= 1 && h?.log?.length === 8 && Array.isArray(h?.records) && h?.fitness?.days?.length >= 1, `${label}: the phone’s history of runs, walks and rides`, JSON.stringify(history).slice(0, 240));
  const heat = await ask(page, 'temple', 'heatmap', {});
  check(heat.ok && heat.answer?.heatmap?.lines?.some((l) => l.id === runId && l.line.length > 4), `${label}: and the heatmap with the run’s route`, JSON.stringify(heat).slice(0, 240));
  const runGone = await ask(page, 'temple', 'workout-delete', { id: runId });
  check(runGone.ok && !runGone.answer?.training?.recent?.some((w) => w.id === runId), `${label}: a run deleted on the phone goes`);
  // Routines built on the phone (2026-11-19): saved whole, changed from the copy read, put in order, a starter plan
  // sent twice added once, deleted; the plan's settings.
  const routine = { id: `routine-phone-e2e${lean ? 'lean' : 'full'}`, title: 'Phone push', days: [1, 4], notes: '', exercises: [{ id: 'x1', exercise: 'repdb:bench-press', sets: [{ kind: 'work', reps: 8, repsTop: 12 }, { kind: 'work', reps: 8, repsTop: 12 }], restSeconds: 120, progression: 'double', stepKg: 2.5 }] };
  const built = await ask(page, 'temple', 'routine-save', { routine, hash: '' });
  const builtR = built.answer?.training?.routines?.find((r) => r.id === routine.id);
  check(built.ok && builtR?.title === 'Phone push' && builtR.exercises.length === 1 && builtR.hash, `${label}: a routine built on the phone is saved`, JSON.stringify(built).slice(0, 240));
  const renamed = await ask(page, 'temple', 'routine-save', { routine: { ...routine, title: 'Phone push A' }, hash: builtR?.hash });
  check(renamed.ok && renamed.answer?.training?.routines?.find((r) => r.id === routine.id)?.title === 'Phone push A', `${label}: and changed from the copy it read`, JSON.stringify(renamed).slice(0, 200));
  const staleRoutine = await ask(page, 'temple', 'routine-save', { routine: { ...routine, title: 'Old copy' }, hash: builtR?.hash });
  check(!staleRoutine.ok && /changed elsewhere/.test(staleRoutine.error ?? ''), `${label}: a change from an older copy is refused, in words`, JSON.stringify(staleRoutine).slice(0, 200));
  const starter = await ask(page, 'temple', 'routine-starter', { plan: 'upper-lower', opId: `e2e${lean ? 'lean' : 'full'}starter` });
  const starterAgain = await ask(page, 'temple', 'routine-starter', { plan: 'upper-lower', opId: `e2e${lean ? 'lean' : 'full'}starter` });
  const titles = starterAgain.answer?.training?.routines?.map((r) => r.title) ?? [];
  check(starter.ok && starterAgain.ok && titles.filter((t) => t === 'Upper').length === 1 && starter.answer?.training?.starters?.length === 4, `${label}: a starter plan sent twice is added once`, JSON.stringify(titles));
  const ids = starterAgain.answer?.training?.routines?.map((r) => r.id) ?? [];
  const ordered = await ask(page, 'temple', 'routine-order', { ids: [...ids].reverse() });
  check(ordered.ok && ordered.answer?.training?.routines?.map((r) => r.id).join() === [...ids].reverse().join(), `${label}: routines are put in the phone’s order`, JSON.stringify(ordered.answer?.training?.routines?.map((r) => r.title)));
  for (const id of ids) await ask(page, 'temple', 'routine-delete', { id });
  const cleared = await ask(page, 'temple', 'routine-delete', { id: routine.id });
  check(cleared.ok && cleared.answer?.training?.routines?.length === 0, `${label}: routines are deleted, safely twice`, JSON.stringify(cleared.answer?.training?.routines ?? []).slice(0, 120));
  // Stage 4: agents' suggestions answered from the phone (accepting one that's gone, twice, is done all the same).
  const accepted = await ask(page, 'temple', 'routine-accept', { id: 'routine-gone' });
  const undone = await ask(page, 'temple', 'routine-undo', { id: 'routine-gone' });
  const dismissed = await ask(page, 'temple', 'routine-dismiss', { id: 'routine-gone' });
  check(accepted.ok && accepted.answer?.done === false && undone.ok && dismissed.ok && Array.isArray(accepted.answer?.training?.suggestions), `${label}: Accept, Not now and Undo are answered, safely when there’s nothing to do`, JSON.stringify(accepted).slice(0, 200));
  // Stage 5: the food log from the phone. A meal sent twice is saved once; a photo can't be read here (The Business is
  // on the computer), so it says so as `closed` and the phone keeps it; fasting starts and ends.
  const food = await ask(page, 'temple', 'food');
  check(food.ok && food.answer?.food?.targets?.kcal > 0 && Array.isArray(food.answer.food.meals) && /Open Food Facts/.test(food.answer.food.credit), `${label}: the food log answers with the day and its targets`, JSON.stringify(food).slice(0, 200));
  const mealId = `meal-phone-e2e${lean ? 'lean' : 'full'}`;
  const lunch = { id: mealId, day, at: new Date().toISOString(), slot: 'lunch', title: 'Soup and bread', source: 'typed', items: [{ name: 'Tomato soup', grams: 400, kcal: 240, protein: 6, carbs: 30, fat: 9 }, { name: 'Bread', kcal: 160, protein: 5, carbs: 30, fat: 2 }] };
  const ate = await ask(page, 'temple', 'meal-save', { meal: lunch });
  const ateAgain = await ask(page, 'temple', 'meal-save', { meal: lunch });
  check(ate.ok && ateAgain.ok && ateAgain.answer?.food?.meals?.filter((m) => m.id === mealId).length === 1 && ateAgain.answer.food.totals.kcal >= 400, `${label}: a meal from the phone is saved, once when sent twice`, JSON.stringify(ateAgain.answer?.food?.totals ?? ateAgain).slice(0, 200));
  const photo = await ask(page, 'temple', 'food-read', { readId: `read-e2e-${lean ? 'lean' : 'full'}`, photos: ['data:image/jpeg;base64,/9j/4AAQ'], slot: 'lunch' });
  check(!photo.ok && photo.code === 'closed' && /computer is back/.test(photo.error ?? ''), `${label}: a photo can’t be read without the computer, and says so (it waits on the phone)`, JSON.stringify(photo).slice(0, 200));
  const fasting = await ask(page, 'temple', 'fast-start', { goalHours: 16 });
  const fed = await ask(page, 'temple', 'fast-end', {});
  check(fasting.ok && fasting.answer?.food?.fast?.goalHours === 16 && fed.ok && !fed.answer?.food?.fast && fed.answer.food.fasts.length >= 1, `${label}: a fast starts and ends from the phone`, JSON.stringify([fasting.answer?.food?.fast, fed.answer?.food?.fasts?.length]));
  const gone = await ask(page, 'temple', 'meal-delete', { id: mealId });
  check(gone.ok && !gone.answer?.food?.meals?.some((m) => m.id === mealId), `${label}: and a meal is deleted`);
  const settings = await ask(page, 'temple', 'training-set', { schedule: 'rotation', unit: 'lb', restSeconds: 90 });
  check(settings.ok && settings.answer?.training?.schedule === 'rotation' && settings.answer.training.unit === 'lb' && settings.answer.training.restSeconds === 90, `${label}: the plan’s schedule, unit and rest are set from the phone`, JSON.stringify({ s: settings.answer?.training?.schedule, u: settings.answer?.training?.unit, r: settings.answer?.training?.restSeconds }));
  await ask(page, 'temple', 'training-set', { schedule: 'weekly', unit: 'kg', restSeconds: 120 });
  // Own exercises and equipment from the phone, as on the computer.
  const ownId = `exercise-phone-e2e${lean ? 'lean' : 'full'}`;
  const own = await ask(page, 'temple', 'exercise-save', { exercise: { id: ownId, title: 'Sled push', category: 'strength', measure: 'distance', bodyPart: 'upper_legs', primary: ['quadriceps'], equipment: 'sled', unilateral: false, notes: 'Low and fast' } });
  const ownBack = own.answer?.training?.own?.find((o) => o.id === ownId);
  check(own.ok && ownBack?.name === 'Sled push' && ownBack.primary?.[0] === 'quadriceps' && ownBack.measure === 'distance', `${label}: an own exercise made on the phone is saved`, JSON.stringify(ownBack ?? own).slice(0, 240));
  const badLink = await ask(page, 'temple', 'exercise-save', { exercise: { id: ownId, title: 'Sled push', link: 'javascript:alert(1)' } });
  check(!badLink.ok && /https/.test(badLink.error ?? ''), `${label}: a link that isn’t https is refused, in words`, JSON.stringify(badLink));
  const ownGone = await ask(page, 'temple', 'exercise-delete', { id: ownId });
  const ownGoneAgain = await ask(page, 'temple', 'exercise-delete', { id: ownId });
  check(ownGone.ok && ownGoneAgain.ok && !ownGone.answer?.training?.own?.some((o) => o.id === ownId), `${label}: and deleted, safely twice`);
  const kit = await ask(page, 'temple', 'training-set', { have: ['dumbbell', 'flat_bench', 'not-a-thing'] });
  const gym = await ask(page, 'temple', 'training-set', { have: null });
  check(kit.ok && kit.answer?.training?.have?.join() === 'dumbbell,flat_bench' && gym.ok && gym.answer?.training?.have === null && kit.answer.training.equipmentGroups?.length >= 5, `${label}: the equipment is set from the phone (unknown things left out), and back to a full gym`, JSON.stringify([kit.answer?.training?.have, gym.answer?.training?.have]));
  const plates = await ask(page, 'temple', 'training-set', { barKg: 15, platesKg: [20, 10, 5] });
  const usual = await ask(page, 'temple', 'training-set', { barKg: null, platesKg: null });
  check(plates.ok && plates.answer?.training?.plates?.barKg === 15 && plates.answer.training.plates.platesKg.join() === '20,10,5' && usual.ok && usual.answer?.training?.plates?.barKg === 20 && !usual.answer.training.plates.own, `${label}: the bar and plates are kept, and put back to the usual`, JSON.stringify([plates.answer?.training?.plates, usual.answer?.training?.plates]).slice(0, 240));
  // Finished by mistake: taken back, its XP with it (sent twice, the second finds nothing and says so as done).
  const deleted = await ask(page, 'temple', 'workout-delete', { id: workout.id });
  const deletedAgain = await ask(page, 'temple', 'workout-delete', { id: workout.id });
  check(deleted.ok && deletedAgain.ok && !deleted.answer?.training?.recent?.some((w) => w.id === workout.id), `${label}: a workout taken back is gone, safely twice`, JSON.stringify(deleted.answer?.training?.recent ?? []).slice(0, 160));
  const after = await ask(page, 'temple', 'overview');
  // Both pages are the same stand-in account, so what the first page counted is in the record: entries are checked by key.
  check(after.ok && !after.answer?.temple?.latest?.some((l) => l.xp && l.key.includes(workout.id)), `${label}: and its XP goes with it`, JSON.stringify({ xp: after.answer?.temple?.xpToday, latest: after.answer?.temple?.latest?.filter((l) => l.xp) }));
  // A card finished on a board counts when the phone next asks about the Temple (LiferCompanion's own page runs no
  // Temple leader: phoneCatchUp.ts counts then, at most every 10 s), and the same card asked again adds nothing more.
  const tag = lean ? 'lean' : 'full';
  const board = await ask(page, 'workspace', 'board-new', { opId: `e2e${tag}board`, title: 'Phone board' });
  const boardId = board.answer?.board?.id;
  const card = await ask(page, 'workspace', 'card-new', { opId: `e2e${tag}card`, board: boardId, title: 'Finished on the phone', column: 'done', mine: true });
  check(board.ok && card.ok, `${label}: a board and a finished card made from the phone`, JSON.stringify({ board: board.ok ? 'ok' : board, card: card.ok ? 'ok' : card }).slice(0, 300));
  await sleep(10_500);
  const counted = await ask(page, 'temple', 'overview');
  const cardKey = `board:${boardId}:${card.answer?.card?.id ?? `card-phone-e2e${tag}card`}`;
  const cardEntries = (answer) => (answer.answer?.temple?.latest ?? []).filter((l) => l.key === cardKey && l.xp > 0);
  const cardXp = counted.answer?.temple?.xpToday ?? 0;
  check(counted.ok && cardEntries(counted).length === 1, `${label}: the finished card’s XP is counted when the Temple is asked`, JSON.stringify(counted.answer?.temple?.latest?.slice(0, 3)).slice(0, 400));
  await sleep(10_500);
  const recounted = await ask(page, 'temple', 'overview');
  check(recounted.ok && cardEntries(recounted).length === 1 && recounted.answer?.temple?.xpToday === cardXp, `${label}: and counted once`, JSON.stringify(recounted.answer?.temple?.xpToday));

  const broken = await ask(page, 'temple', 'workout-save', { workout: { ...workout, id: 'not-a-phone-id' } });
  check(!broken.ok && broken.error, `${label}: a workout that didn’t come through whole is refused in words`, JSON.stringify(broken));

  const workspace = await ask(page, 'workspace', 'home');
  check(workspace.ok, `${label}: the Workspace answers (pages and boards)`, JSON.stringify(workspace).slice(0, 300));

  const chat = await ask(page, 'chat', 'home');
  check(chat.ok, `${label}: chat’s home answers (people online; agents need the computer)`, JSON.stringify(chat).slice(0, 300));

  const unknown = await ask(page, 'today', 'no-such-thing');
  check(!unknown.ok && unknown.error, `${label}: a question it doesn’t know is answered as refused, in words`, JSON.stringify(unknown));

  // ---- Texts and calls --------------------------------------------------------------------------------------------
  const events = await ask(page, 'phone', 'events', {
    events: [
      { kind: 'sms', id: 'sms-1', number: '+356 9900 0000', direction: 'in', text: 'Hello', at: Date.now() },
      { kind: 'call', id: 'call-1', number: '+356 9900 0000', direction: 'missed', seconds: 0, at: Date.now() },
    ],
  });
  check(events.ok && events.answer?.put === 0, `${label}: texts and calls with someone not in the CRM are answered and left out`, JSON.stringify(events));

  // ---- Mailboxes from the computer --------------------------------------------------------------------------------
  const mailbox = (password) => ({ id: 'mb-computer', email: 'Me@Example.com', name: 'Me', password, imap: { host: 'imap.example.com', port: 993, secure: true }, smtp: { host: 'smtp.example.com', port: 465, secure: true } });
  await page.evaluate((list) => window.__liferosCompanion.putMailboxes(list), [mailbox('first-password')]);
  await page.evaluate((list) => window.__liferosCompanion.putMailboxes(list), [{ ...mailbox('second-password'), email: 'me@example.com' }]);
  const kept = await page.evaluate((personId) => {
    const list = JSON.parse(localStorage.getItem(`liferos.mail.v1.${personId}`) || '{}').accounts ?? [];
    return { count: list.length, newest: list[0]?.password === 'second-password' };
  }, MEMBER.id);
  check(kept.count === 1 && kept.newest, `${label}: mailboxes sent from the computer are kept as the person’s, one per address, the newer copy replacing`, JSON.stringify(kept));

  // The phone's own "Add a mailbox": the list never carries a password, and removing takes it off this phone.
  const listed = await ask(page, 'phone', 'mailboxes');
  check(listed.ok && listed.answer?.mailboxes?.length === 1 && listed.answer.mailboxes[0].email === 'me@example.com' && !JSON.stringify(listed).includes('password'), `${label}: the phone’s mailbox list names the mailboxes, never their passwords`, JSON.stringify(listed));
  const missing = await ask(page, 'phone', 'mailbox-add', { email: 'me@example.com' });
  check(!missing.ok && /password/.test(missing.error ?? ''), `${label}: adding a mailbox without its password is refused in words`, JSON.stringify(missing));
  const removed = await ask(page, 'phone', 'mailbox-remove', { id: listed.answer?.mailboxes?.[0]?.id });
  check(removed.ok && removed.answer?.mailboxes?.length === 0, `${label}: removing a mailbox takes it off this phone`, JSON.stringify(removed));

  // ---- Never the computer's relay ---------------------------------------------------------------------------------
  await sleep(3000);
  const relay = netlify.requests.filter((r) => r.includes('/api/liferos/relay/'));
  check(relay.length === 0, `${label}: it never asks the computer’s relay (nothing there on the website)`, relay.join(', '));

  const threw = errors.filter((e) => e.startsWith(`${label}:`));
  check(threw.length === 0, `${label}: nothing threw on the page`, threw.join(' | '));

  if (lean) {
    // What LiferCompanion's own page leaves out (CompanionApp.tsx): the whole of LiferOS, and anything that moves.
    check(!scripts.some((p) => /\/assets\/main-[^/]*\.js$/.test(p)), `${label}: it doesn’t load LiferOS’s whole app`, scripts.join(', '));
    const frames = await page.evaluate(async () => {
      const before = window.__frames;
      await new Promise((done) => setTimeout(done, 3000));
      return window.__frames - before;
    });
    check(frames === 0, `${label}: nothing asks for animation frames once it’s open`, `${frames} in 3 s`);
    check((await page.$('canvas')) === null, `${label}: no animated background`);
  }
  await context.close();
}

try {
  // LiferCompanion's own page, which LiferCompanion opens, and the whole website, which LiferCompanions before it open.
  await phonePage('/companion.html', 'LiferCompanion’s page', true);
  await phonePage('/', 'the whole website', false);
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  netlify.server.close();
  supabase.server.close();
}
finish();
