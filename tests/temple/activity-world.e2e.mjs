// Runs, walks and rides from elsewhere, and shared, in real Chrome on a UI-only
// LiferOS this test starts itself on port 5178 (the installed app keeps 5175), as the test person on this computer.
// Stage 3: files brought in through the dialog as a person picks them (a GPX, a TCX, a FIT made with fit-file-parser's
// own encoder, Strava's export .zip with a typed-in activity and a kayak, and Garmin's .zip of .zips holding the same
// FIT), what's new and what isn't, XP only for the last week, taking the import back; an activity's weather, the ground's
// height and the surface (Open-Meteo and Odin's Overpass proxy stood in for: no real service is asked), the weather by
// itself after a phone's save, and Health Connect's sessions (a watch's heart rate laid into a run the phone recorded,
// and one from another app saved new). Stage 4: sharing with a second person (Mia), the online tables stood in for in
// this test as the migration has them (supabase/migrations/20261206000000_liferos_activity_sharing.sql, checked for real
// by test:db): a privacy zone round home, crossed paths compared without anyone reading marks, told once as a
// notification, the shared heatmap with Mia's routes and none of the zone's, switching off taking back what was shared;
// and the phone's answers. Run: npm run test:training:world. Pictures in tests/.out/training/world.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const JSZip = require('jszip');
const { FitEncoder, FitBaseType: B } = await import('fit-file-parser/encoder');
const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('training', 'world');
const files = outDir('training', 'world', 'files');
const MIA = `${ME}-mia`;
const HOME = [55.692, 12.548];

// ---- The files a person brings in ------------------------------------------------------------------------------------
const dayAgo = (n, h = 7) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(h, 0, 0, 0);
  return d;
};
const north = (m) => HOME[0] + m / 111_195;
const east = (m) => HOME[1] + m / (111_195 * Math.cos((HOME[0] * Math.PI) / 180));
/** Out north and back at `speed` m/s for `km`, a point a second. */
const outAndBack = (km, speed) => {
  const half = (km * 1000) / 2;
  const n = Math.round((km * 1000) / speed);
  return Array.from({ length: n + 1 }, (_, t) => {
    const m = t * speed;
    const along = m <= half ? m : 2 * half - m;
    return { t, lat: north(along), lng: HOME[1] + 0.00002 * Math.sin(t / 40) };
  });
};
const gpxOf = (start, points, type, name, hr = true) =>
  `<?xml version="1.0"?><gpx creator="Test" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>${name}</name><type>${type}</type><trkseg>${points
    .map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}"><ele>${(12 + p.t / 200).toFixed(1)}</ele><time>${new Date(start.getTime() + p.t * 1000).toISOString()}</time>${hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${130 + Math.round(p.t / 60)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`)
    .join('')}</trkseg></trk></gpx>`;
const runStart = dayAgo(2);
const runPoints = outAndBack(5, 3);
fs.writeFileSync(path.join(files, 'morning.gpx'), gpxOf(runStart, runPoints, 'running', 'Morning run by the lakes'));
const rideStart = dayAgo(3, 17);
const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>${rideStart.toISOString()}</Id><Lap StartTime="${rideStart.toISOString()}"><Track>${Array.from({ length: 1200 }, (_, t) => `<Trackpoint><Time>${new Date(rideStart.getTime() + t * 1000).toISOString()}</Time><Position><LatitudeDegrees>${HOME[0].toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${east(t * 7).toFixed(6)}</LongitudeDegrees></Position><AltitudeMeters>10</AltitudeMeters><Cadence>85</Cadence></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
fs.writeFileSync(path.join(files, 'ride.tcx'), tcx);
// A FIT from a watch, 400 days ago (it counts for totals and records, never XP).
const fitStart = dayAgo(400);
const enc = new FitEncoder();
const ts = (s) => FitEncoder.toFitTimestamp(new Date(fitStart.getTime() + s * 1000));
const semi = (deg) => Math.round((deg / 180) * 2 ** 31);
enc.writeMessage(0, [{ number: 0, size: 1, baseType: B.Enum, value: 4 }, { number: 3, size: 4, baseType: B.Uint32z, value: 77 }, { number: 4, size: 4, baseType: B.Uint32, value: ts(0) }], 0);
for (let s = 0; s < 1500; s++) enc.writeMessage(20, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(s) }, { number: 0, size: 4, baseType: B.Sint32, value: semi(north(s * 3)) }, { number: 1, size: 4, baseType: B.Sint32, value: semi(east(300)) }, { number: 3, size: 1, baseType: B.Uint8, value: 140 }], 1);
enc.writeMessage(18, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(1499) }, { number: 2, size: 4, baseType: B.Uint32, value: ts(0) }, { number: 5, size: 1, baseType: B.Enum, value: 1 }], 2);
const fitBytes = enc.close();
fs.writeFileSync(path.join(files, 'watch.fit'), fitBytes);
// Strava's export: a walk with its file (gzipped), a treadmill run typed in, and a kayak (a kind LiferOS has no word for).
const walkStart = dayAgo(1, 18);
const strava = new JSZip();
const stravaDate = (d) => `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${((d.getUTCHours() + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} ${d.getUTCHours() < 12 ? 'AM' : 'PM'}`;
strava.file(
  'activities.csv',
  [
    'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Activity Gear,Filename,Elapsed Time,Moving Time,Distance',
    `501,"${stravaDate(walkStart)}",Evening walk with Mia,Walk,Slow one,1800,2.4,Old trainers,activities/501.gpx.gz,1800,1750,2400`,
    `502,"${stravaDate(dayAgo(10))}",Treadmill,Run,,1800,5.0,,,1800,1790,5000`,
    `503,"${stravaDate(dayAgo(11))}",Lake,Kayaking,,1500,1.5,,,1500,1400,1500`,
  ].join('\n'),
);
strava.folder('activities').file('501.gpx.gz', zlib.gzipSync(gpxOf(walkStart, outAndBack(2.4, 1.35), 'walking', 'Walk', false)));
fs.writeFileSync(path.join(files, 'strava_export.zip'), await strava.generateAsync({ type: 'nodebuffer' }));
// Garmin's export: a .zip holding a .zip of FIT files (the same watch run).
const inner = new JSZip();
inner.file('someone_123.fit', fitBytes);
const garmin = new JSZip();
garmin.file('DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip', await inner.generateAsync({ type: 'nodebuffer' }));
fs.writeFileSync(path.join(files, 'garmin_export.zip'), await garmin.generateAsync({ type: 'nodebuffer' }));

// ---- The online tables for sharing, as the migration has them (two people: me and Mia) -------------------------------
const db = { sharing: new Map(), marks: [], crossings: [], heat: [], nextCrossing: 1 };
const CELL = 100;
const cellOf = (lat, lng) => {
  const band = Math.floor(lat);
  const k = Math.cos(((band + 0.5) * Math.PI) / 180);
  return { band, ix: Math.floor((lng * 111_195 * k) / CELL), iy: Math.floor((lat * 111_195) / CELL) };
};
const encodeSigned = (v) => {
  let z = v < 0 ? -2 * v - 1 : 2 * v;
  let out = '';
  while (z >= 32) {
    out += String.fromCharCode(32 + (z % 32) + 63);
    z = Math.floor(z / 32);
  }
  return out + String.fromCharCode(z + 63);
};
const polyline = (pts) => {
  let la0 = 0;
  let lo0 = 0;
  return pts.map(([la, lo]) => {
    const a = Math.round(la * 1e5);
    const b = Math.round(lo * 1e5);
    const s = encodeSigned(a - la0) + encodeSigned(b - lo0);
    la0 = a;
    lo0 = b;
    return s;
  }).join('');
};
// Mia shares both; she crossed the morning run's path 1.5 km north, at the minute the run passed there going out.
db.sharing.set(MIA, { crossed: true, heatmap: true });
const passAt = 1500 / 3;
const miaMinute = Math.floor((runStart.getTime() / 1000 + passAt) / 60);
const miaCell = cellOf(north(1500), HOME[1]);
db.marks.push({ person: MIA, activity: 'workout-mia-1', minute: miaMinute, ...miaCell });
db.heat.push({ person: MIA, activity: 'workout-mia-1', sport: 'run', day: runStart.toISOString().slice(0, 10), lines: [polyline([[north(1500), east(-400)], [north(1500), east(0)], [north(1500), east(500)]])] });
const fail = (message) => ({ data: null, error: { message } });
function handle(me, q) {
  const own = db.sharing.get(me) ?? { crossed: false, heatmap: false };
  const filtered = (rows) => rows.filter((r) => q.filters.every(([op, c, v]) => (op === 'eq' ? r[c] === v : op === 'neq' ? r[c] !== v : op === 'in' ? v.includes(r[c]) : true)));
  if (q.kind === 'rpc' && q.name === 'activity_marks_publish') {
    if (!own.crossed) return fail('Crossed paths is switched off.');
    const { p_activity, p_marks } = q.args;
    db.marks = db.marks.filter((m) => !(m.person === me && m.activity === p_activity));
    for (const [minute, band, ix, iy] of p_marks) db.marks.push({ person: me, activity: p_activity, minute, band, ix, iy });
    const hits = new Map();
    for (const m of db.marks.filter((x) => x.person === me && x.activity === p_activity).sort((a, b) => a.minute - b.minute))
      for (const o of db.marks)
        if (o.person !== me && db.sharing.get(o.person)?.crossed && Math.abs(o.minute - m.minute) <= 1 && o.band === m.band && Math.abs(o.ix - m.ix) <= 1 && Math.abs(o.iy - m.iy) <= 1 && !hits.has(`${o.person}|${o.activity}`)) hits.set(`${o.person}|${o.activity}`, { other: o.person, otherActivity: o.activity, m });
    let made = 0;
    for (const h of hits.values()) {
      const add = (person, other, activity) => {
        if (db.crossings.some((c) => c.person_id === person && c.other_id === other && c.activity_id === activity)) return false;
        db.crossings.push({ id: db.nextCrossing++, person_id: person, other_id: other, activity_id: activity, at: new Date(h.m.minute * 60_000).toISOString(), band: h.m.band, ix: h.m.ix, iy: h.m.iy });
        return true;
      };
      add(h.other, me, h.otherActivity);
      if (add(me, h.other, p_activity)) made += 1;
    }
    return { data: made, error: null };
  }
  if (q.table === 'activity_sharing') {
    if (q.kind === 'select') return { data: [...db.sharing.entries()].map(([person_id, s]) => ({ person_id, ...s })), error: null };
    if (q.kind === 'upsert') {
      if (q.row.person_id !== me) return fail('new row violates row-level security policy');
      db.sharing.set(me, { crossed: Boolean(q.row.crossed), heatmap: Boolean(q.row.heatmap) });
      return { data: null, error: null };
    }
  }
  if (q.table === 'activity_crossings' && q.kind === 'select') {
    let rows = db.crossings.filter((c) => c.person_id === me);
    if (q.order) rows = [...rows].sort((a, b) => (q.order[1] ? 1 : -1) * a[q.order[0]].localeCompare(b[q.order[0]]));
    return { data: rows.slice(0, q.limit ?? 1000), error: null };
  }
  if (q.table === 'activity_marks' && q.kind === 'delete') {
    db.marks = db.marks.filter((m) => !(m.person === me && filtered([{ person_id: m.person, activity_id: m.activity }]).length));
    return { data: null, error: null };
  }
  if (q.table === 'activity_heat') {
    const rows = db.heat.map((h) => ({ person_id: h.person, activity_id: h.activity, sport: h.sport, day: h.day, lines: h.lines }));
    if (q.kind === 'select') return { data: filtered(rows.filter((r) => r.person_id === me || (own.heatmap && db.sharing.get(r.person_id)?.heatmap))).slice(0, q.limit ?? 5000), error: null };
    if (q.kind === 'upsert') {
      if (!own.heatmap) return fail('new row violates row-level security policy for table "activity_heat"');
      db.heat = db.heat.filter((h) => !(h.person === me && h.activity === q.row.activity_id));
      db.heat.push({ person: me, activity: q.row.activity_id, sport: q.row.sport, day: q.row.day, lines: q.row.lines });
      return { data: null, error: null };
    }
    if (q.kind === 'delete') {
      db.heat = db.heat.filter((h) => !(h.person === me && filtered([{ person_id: h.person, activity_id: h.activity }]).length));
      return { data: null, error: null };
    }
  }
  return fail(`The stand-in doesn’t know ${JSON.stringify(q)}`);
}
const FAKE_CLIENT = `
  window.__fakeShareClient = {
    from(table) {
      const q = { table, kind: 'select', filters: [], row: null, order: null, limit: null };
      const b = {
        select() { if (q.kind !== 'delete') q.kind = 'select'; return b; },
        upsert(row) { q.kind = 'upsert'; q.row = row; return b; },
        delete() { q.kind = 'delete'; return b; },
        eq(c, v) { q.filters.push(['eq', c, v]); return b; },
        neq(c, v) { q.filters.push(['neq', c, v]); return b; },
        in(c, v) { q.filters.push(['in', c, v]); return b; },
        order(c, o) { q.order = [c, !(o && o.ascending === false)]; return b; },
        limit(n) { q.limit = n; return b; },
        then(ok, no) { return window.__shareDb(q).then(ok, no); },
      };
      return b;
    },
    rpc(name, args) { return window.__shareDb({ kind: 'rpc', name, args, filters: [] }); },
  };
`;

// ---- Open-Meteo and OpenStreetMap, stood in for ------------------------------------------------------------------------
const outsideAsked = [];
async function standIn(request) {
  const url = request.url();
  if (url.startsWith('https://api.open-meteo.com/v1/elevation')) {
    outsideAsked.push('elevation');
    const n = new URL(url).searchParams.get('latitude').split(',').length;
    return request.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ elevation: Array.from({ length: n }, (_, i) => 10 + i * 0.05) }) });
  }
  if (url.startsWith('https://api.open-meteo.com/v1/forecast') || url.startsWith('https://archive-api.open-meteo.com/')) {
    outsideAsked.push('weather');
    const day = new URL(url).searchParams.get('start_date');
    const hours = Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, '0')}:00`);
    return request.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ hourly: { time: hours, temperature_2m: hours.map((_, h) => 4 + h * 0.3), apparent_temperature: hours.map((_, h) => 1 + h * 0.3), relative_humidity_2m: hours.map(() => 85), precipitation: hours.map(() => 0.2), wind_speed_10m: hours.map(() => 14), wind_direction_10m: hours.map(() => 270), weather_code: hours.map(() => 61) } }) });
  }
  if (url === `${ORIGIN}/api/overpass` && request.method() === 'POST') {
    outsideAsked.push('overpass');
    const ways = [
      { type: 'way', tags: { highway: 'residential', surface: 'asphalt' }, geometry: [{ lat: HOME[0], lon: HOME[1] }, { lat: north(1200), lon: HOME[1] }] },
      { type: 'way', tags: { highway: 'path', surface: 'gravel' }, geometry: [{ lat: north(1200), lon: HOME[1] }, { lat: north(2600), lon: HOME[1] }] },
    ];
    return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ elements: ways }) });
  }
  if (/^https?:\/\/(?!localhost)/.test(url) && !/tiles\.openfreemap\.org|fonts\.|raw\.githubusercontent\.com\/RepDB\//.test(url)) outsideAsked.push(`other: ${url.slice(0, 60)}`);
  return request.continue();
}

// ---- The test ---------------------------------------------------------------------------------------------------------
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
  userDataDir: (fs.rmSync(profileDir('training-world'), { recursive: true, force: true }), profileDir('training-world')),
  args: ['--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const errors = [];
const clickText = async (page, selector, text) => {
  const done = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim() === t) ?? [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim().includes(t));
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
  );
  if (!done) throw new Error(`nothing to click: ${selector} “${text}”`);
};
const job = (op, args) => ({ id: `ask-${op}-${Math.random()}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  await page.setRequestInterception(true);
  page.on('request', (r) => void standIn(r));
  await page.exposeFunction('__shareDb', (q) => handle(ME, q));
  await page.evaluateOnNewDocument(FAKE_CLIENT);
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me, mia) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }, { id: mia, name: 'Mia Lund', role: '', title: '', avatar: '🦉', color: 'teal', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.tab', 'training');
    localStorage.setItem('liferos.temple.training.section', 'activities');
    localStorage.setItem('liferos.temple.activities.view', 'recent');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME, MIA);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.activities', { timeout: 60_000 });
  await page.emulateFocusedPage(true);
  await page.evaluate(async (me) => {
    const { saveItem } = await import('/src/lib/temple/store.ts');
    const health = await import('/src/lib/temple/healthStore.ts');
    saveItem({ kind: 'body', id: health.bodyItemId(me), title: 'Body', heightCm: 178, weightKg: 72, sex: 'male', birthYear: 1990, createdAt: new Date().toISOString() });
  }, ME);
  errors.length = 0;

  // ===== Stage 3: bringing in =====
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.activities')).visibility === 'visible', { timeout: 15_000 });
  await clickText(page, '.activities-list button', 'Bring in from files, Strava or Garmin');
  await page.waitForSelector('.activity-import input[type="file"]', { timeout: 10_000 });
  const input = await page.$('.activity-import input[type="file"]');
  await input.uploadFile(...['morning.gpx', 'ride.tcx', 'watch.fit', 'strava_export.zip', 'garmin_export.zip'].map((f) => path.join(files, f)));
  await page.waitForSelector('.activity-import__summary', { timeout: 60_000 });
  const plan = await page.evaluate(() => ({
    summary: document.querySelector('.activity-import__summary')?.textContent ?? '',
    rows: [...document.querySelectorAll('.activity-import__list tbody tr')].map((r) => ({ status: r.getAttribute('data-status'), what: r.querySelector('.activity-import__title')?.textContent, ticked: r.querySelector('input[type="checkbox"]')?.checked, as: r.querySelector('select')?.value })),
  }));
  console.log(JSON.stringify(plan));
  check(/Found 7 activities: 5 new/.test(plan.summary), 'seven found in five files and archives: five new', plan.summary);
  check(plan.rows.filter((r) => r.status === 'same').length === 1 && plan.rows.filter((r) => r.status === 'other').length === 1, 'the watch run in Garmin’s export too is counted once; the kayak is another kind', JSON.stringify(plan.rows.map((r) => r.status)));
  check(plan.rows.find((r) => r.what === 'Evening walk with Mia')?.as === 'walk' && plan.rows.find((r) => r.what === 'Treadmill')?.as === 'run', 'Strava’s names and kinds come with them');
  check(plan.rows.filter((r) => r.ticked).length === 5, 'the new ones are ticked');
  await page.screenshot({ path: path.join(shots, 'import-check-dark.png') });
  await clickText(page, '.crm-dialog button[type="submit"]', 'Bring in 5 activities');
  await page.waitForSelector('.activity-import__done', { timeout: 60_000 });
  const done = await page.evaluate(async () => {
    const { workoutsState } = await import('/src/lib/training/workoutStore.ts');
    const { xpOfWorkout } = await import('/src/lib/training/sync.ts');
    return {
      text: document.querySelector('.activity-import__done')?.textContent ?? '',
      imported: workoutsState().workouts.filter((w) => w.imported).map((w) => ({ id: w.id, from: w.imported.from, title: w.title, sport: w.activity?.sport, track: Boolean(w.activity?.track), d: Math.round(w.activity?.distanceM ?? 0), gear: w.activity?.gearId ?? null, xp: xpOfWorkout(w.id, w.day), day: w.day })),
    };
  });
  console.log(JSON.stringify(done.imported));
  const byTitle = (t) => done.imported.find((w) => w.title === t);
  check(done.imported.length === 5 && /Brought in 5 activities/.test(done.text) && /Old trainers/.test(done.text), 'five brought in, and Strava’s gear added', done.text);
  check(byTitle('Morning run by the lakes')?.from === 'gpx' && Math.abs(byTitle('Morning run by the lakes').d - 5000) < 120 && byTitle('Morning run by the lakes').track, 'the GPX run with its route and distance', JSON.stringify(byTitle('Morning run by the lakes')));
  check(byTitle('Evening walk with Mia')?.from === 'strava' && byTitle('Evening walk with Mia').gear && byTitle('Treadmill')?.track === false && byTitle('Treadmill')?.d === 5000, 'Strava’s walk with its gear, the treadmill run with its numbers', JSON.stringify([byTitle('Evening walk with Mia'), byTitle('Treadmill')]));
  check(byTitle('Morning run by the lakes').xp > 0, 'last week’s earn XP', String(byTitle('Morning run by the lakes').xp));
  const old = done.imported.find((w) => w.from === 'fit');
  check(old && old.xp === 0 && old.sport === 'run', 'a run from a year ago earns none (it counts for history)', JSON.stringify(old));
  // Taken back whole, then brought in again (nothing twice).
  await clickText(page, '.crm-dialog button', 'Take this import back');
  await page.waitForSelector('.confirm-dialog', { timeout: 5000 });
  await clickText(page, '.confirm-dialog button', 'Take it back');
  await page.waitForFunction(async () => (await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.every((w) => !w.imported), { timeout: 15_000, polling: 300 }).then(() => check(true, 'an import is taken back whole'), () => check(false, 'an import is taken back whole'));
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await clickText(page, '.activities-list button', 'Bring in from files, Strava or Garmin');
  const input2 = await page.waitForSelector('.activity-import input[type="file"]', { timeout: 10_000 });
  await input2.uploadFile(...['morning.gpx', 'ride.tcx', 'watch.fit', 'strava_export.zip'].map((f) => path.join(files, f)));
  await page.waitForSelector('.activity-import__summary', { timeout: 60_000 });
  await clickText(page, '.crm-dialog button[type="submit"]', 'Bring in');
  await page.waitForSelector('.activity-import__done', { timeout: 60_000 });
  await clickText(page, '.crm-dialog button[type="submit"]', 'Done');
  const runId = await page.evaluate(async () => (await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.find((w) => w.title === 'Morning run by the lakes')?.id);
  check(Boolean(runId), 'brought in again');

  // ===== Stage 3: what an activity learns from the world =====
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await clickText(page, '.activities-row', 'Morning run by the lakes');
  await page.waitForSelector('.activity-world', { timeout: 15_000 });
  await clickText(page, '.activity-world button', 'Look up the weather');
  await page.waitForFunction(() => /Rain/.test(document.querySelector('.activity-world__facts')?.textContent ?? ''), { timeout: 15_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.activity-world button')].some((x) => /map of the ground/.test(x.textContent ?? '') && !x.disabled), { timeout: 10_000 });
  await clickText(page, '.activity-world button', 'Climbing from a map of the ground');
  await page.waitForFunction(() => /map of the ground/.test(document.querySelector('.activity-world__facts')?.textContent ?? ''), { timeout: 20_000 }).catch(async (e) => {
    console.log('world section:', await page.evaluate(() => document.querySelector('.activity-world')?.textContent));
    throw e;
  });
  // Each look-up's button is ready again once the one before has finished.
  await page.waitForFunction(() => [...document.querySelectorAll('.activity-world button')].some((b) => /Find the surface/.test(b.textContent ?? '') && !b.disabled), { timeout: 10_000 });
  await clickText(page, '.activity-world button', 'Find the surface');
  await page.waitForFunction(() => /Paved/.test(document.querySelector('.activity-world__facts')?.textContent ?? ''), { timeout: 20_000 }).catch(async (e) => {
    console.log('world section:', await page.evaluate(() => document.querySelector('.activity-world')?.textContent), outsideAsked);
    throw e;
  });
  const world = await page.evaluate(async (id) => {
    const w = (await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.find((x) => x.id === id);
    return { facts: document.querySelector('.activity-world__facts')?.textContent ?? '', credit: document.querySelector('.activity-world .activity-credit')?.textContent ?? '', sensors: w.activity.sensors, surface: w.activity.surface?.surfaces, ascent: w.activity.ascentM };
  }, runId);
  console.log(JSON.stringify(world));
  check(/4\.\d|5|6/.test(world.facts) && /wind 14 km\/h from the west/.test(world.facts), 'the weather when it started', world.facts.slice(0, 120));
  check(world.sensors.includes('ground') && world.ascent >= 0, 'the climbing from the ground’s height', JSON.stringify(world.sensors));
  check(world.surface && world.surface.paved > 30 && world.surface.unpaved > 30, 'how it was underfoot: paved out to 1.2 km, gravel after', JSON.stringify(world.surface));
  check(/Open-Meteo/.test(world.credit) && /OpenStreetMap/.test(world.credit), 'each is credited');
  await page.evaluate(() => document.querySelector('.activity-world')?.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(shots, 'activity-world-dark.png') });
  await clickText(page, '.activity-page__head button', 'Activities');

  // The weather by itself after a phone's save; Health Connect's sessions.
  const phone = await page.evaluate(
    async (me, mia) => {
      const { encodeTrack } = await import('/src/lib/training/track.ts');
      const { answerTraining } = await import('/src/lib/companion/training.ts');
      const store = await import('/src/lib/training/workoutStore.ts');
      const { loadTrack, decodeTrack } = { ...(await import('/src/lib/training/trackStore.ts')), ...(await import('/src/lib/training/track.ts')) };
      const job = (op, args) => ({ id: `ask-${op}-${Math.random()}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });
      const b64 = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))));
      // A walk recorded on the phone this morning, no strap.
      const start = new Date();
      start.setHours(start.getHours() - 2, 0, 0, 0);
      const pts = Array.from({ length: 1500 }, (_, t) => ({ t, lat: 55.692 + (t * 1.3) / 111_195, lng: 12.548 }));
      const id = 'workout-phone-worldwalk1';
      const track = encodeTrack({ id, start: start.toISOString(), from: {} }, pts);
      const workout = { id, day: start.toISOString().slice(0, 10), title: 'Morning walk', startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 1500_000).toISOString(), exercises: [], activity: { sport: 'walk', distanceM: 1950, movingS: 1490, elapsedS: 1500, timerS: 1500, splits: [], splitUnit: 'km', sensors: ['gps'] } };
      await answerTraining(job('activity-save', { workout, files: [{ name: 'track.json', type: 'application/json', data: b64(track) }] }), me);
      let weather = null;
      for (let i = 0; i < 40 && !weather; i++) {
        await new Promise((r) => setTimeout(r, 250));
        weather = store.workoutsState().workouts.find((w) => w.id === id)?.activity?.weather ?? null;
      }
      // The same walk from a watch's app through Health Connect: its heart rate goes into the phone's walk.
      const samples = { start: start.toISOString(), hr: Array.from({ length: 300 }, (_, k) => [k * 5, 100 + (k % 20)]) };
      const hc = { id: 'workout-hc-abcdef0123', day: workout.day, title: 'Walking', startedAt: new Date(start.getTime() + 20_000).toISOString(), endedAt: workout.endedAt, exercises: [], notes: 'From Watch through Health Connect.', imported: { from: 'health', at: new Date().toISOString() }, activity: { sport: 'walk', distanceM: 1900, movingS: 1480, elapsedS: 1480, timerS: 1480, splits: [], splitUnit: 'km', sensors: ['health', 'watch'] } };
      const merged = await answerTraining(job('activity-save', { workout: hc, files: [{ name: 'samples.json', type: 'application/json', data: b64(samples) }] }), me);
      const after = store.workoutsState().workouts.find((w) => w.id === id);
      const t2 = await loadTrack(id);
      // And a ride from another app, two days ago, with its route: a new activity.
      const rideStart = new Date(Date.now() - 2 * 86_400_000);
      rideStart.setHours(12, 0, 0, 0);
      const ridePts = Array.from({ length: 900 }, (_, t) => ({ t, lat: 55.70, lng: 12.55 + (t * 7) / 62_700 }));
      const rideId = 'workout-hc-1234abcd99';
      const rideTrack = encodeTrack({ id: rideId, start: rideStart.toISOString(), from: { alt: 'file' } }, ridePts.map((p) => ({ ...p, alt: 10 })));
      const ride = { id: rideId, day: rideStart.toISOString().slice(0, 10), title: 'Lunch ride', startedAt: rideStart.toISOString(), endedAt: new Date(rideStart.getTime() + 900_000).toISOString(), exercises: [], imported: { from: 'health', at: new Date().toISOString() }, activity: { sport: 'ride', distanceM: 6300, movingS: 900, elapsedS: 900, timerS: 900, splits: [], splitUnit: 'km', sensors: ['health', 'gps', 'watch'] } };
      const rideSaved = await answerTraining(job('activity-save', { workout: ride, files: [{ name: 'track.json', type: 'application/json', data: b64(rideTrack) }, { name: 'samples.json', type: 'application/json', data: b64({ start: rideStart.toISOString(), hr: Array.from({ length: 180 }, (_, k) => [k * 5, 130]), pw: Array.from({ length: 180 }, (_, k) => [k * 5, 180]) }) }] }), me);
      const rideNow = store.workoutsState().workouts.find((w) => w.id === rideId);
      return {
        weather,
        merged: merged.merged,
        added: merged.added,
        avgHr: after?.activity?.avgHr,
        sensors: after?.activity?.sensors,
        hrFrom: t2?.from?.hr,
        noHcCopy: !store.workoutsState().workouts.some((w) => w.id === 'workout-hc-abcdef0123'),
        ride: { saved: rideSaved.saved, from: rideNow?.imported?.from, avgHr: rideNow?.activity?.avgHr, avgPw: rideNow?.activity?.avgPw, estimated: rideNow?.activity?.pwEstimated ?? false, track: rideNow?.activity?.track },
      };
    },
    ME,
    MIA,
  );
  console.log(JSON.stringify(phone));
  check(phone.weather && phone.weather.code === 61, 'a walk saved from the phone gets its weather by itself', JSON.stringify(phone.weather));
  check(phone.merged === 'workout-phone-worldwalk1' && phone.added?.includes('hr') && phone.avgHr >= 100 && phone.sensors.includes('watch') && phone.hrFrom === 'watch' && phone.noHcCopy, 'a watch’s heart rate from Health Connect goes into the walk the phone recorded (no second walk)', JSON.stringify(phone));
  check(phone.ride.saved && phone.ride.from === 'health' && phone.ride.avgHr === 130 && phone.ride.avgPw === 180 && !phone.ride.estimated && phone.ride.track, 'another app’s ride comes in new, with its route, heart rate and power', JSON.stringify(phone.ride));

  // ===== Stage 4: sharing with Mia =====
  await page.evaluate(async (me) => {
    const { connectSharing } = await import('/src/lib/training/sharingStore.ts');
    await connectSharing(me, window.__fakeShareClient);
  }, ME);
  await page.waitForSelector('.activities-sharing__switch input', { timeout: 15_000 });
  const homeButton = await page.evaluate(() => [...document.querySelectorAll('.activities-sharing button')].find((b) => /Hide where most of your activities start/.test(b.textContent ?? ''))?.textContent ?? null);
  check(Boolean(homeButton), 'it offers to hide where most activities start', homeButton);
  await clickText(page, '.activities-sharing button', 'Hide where most of your activities start');
  await page.waitForSelector('.activities-sharing__zones li', { timeout: 10_000 });
  const zone = await page.evaluate(async (me) => (await import('/src/lib/training/sharingStore.ts')).zonesOf(me)[0], ME);
  const dist = (a, b, c, d) => 6_371_008.8 * 2 * Math.asin(Math.sqrt(Math.sin(((c - a) * Math.PI) / 360) ** 2 + Math.cos((a * Math.PI) / 180) * Math.cos((c * Math.PI) / 180) * Math.sin(((d - b) * Math.PI) / 360) ** 2));
  check(zone && dist(zone.lat, zone.lng, HOME[0], HOME[1]) < 80 && dist(zone.hideLat, zone.hideLng, zone.lat, zone.lng) > 1, 'a zone round home, its hidden circle moved a little', JSON.stringify(zone));
  // Crossed paths on: marks published; the database finds Mia; told once.
  await page.click('.activities-sharing__switch input');
  await page.waitForFunction(() => document.querySelectorAll('.activities-sharing__switch input')[0]?.checked, { timeout: 10_000 });
  await page.evaluate(async (me) => {
    const s = await import('/src/lib/training/sharingStore.ts');
    await s.publishPending(me);
    const { notifyCrossedPaths } = await import('/src/lib/crm/store.ts');
    await s.tellCrossings(me, (id) => (id.endsWith('-mia') ? 'Mia' : 'Someone'), notifyCrossedPaths);
    await s.tellCrossings(me, (id) => (id.endsWith('-mia') ? 'Mia' : 'Someone'), notifyCrossedPaths);
  }, ME);
  const crossed = await page.evaluate(async () => {
    const { crmState } = await import('/src/lib/crm/store.ts');
    return crmState().notifications.filter((n) => n.kind === 'crossed').map((n) => `${n.text} ${n.excerpt ?? ''}`);
  });
  const myMarks = db.marks.filter((m) => m.person === ME);
  const insideZone = myMarks.filter((m) => {
    const k = Math.cos(((m.band + 0.5) * Math.PI) / 180);
    const lat = ((m.iy + 0.5) * CELL) / 111_195;
    const lng = ((m.ix + 0.5) * CELL) / (111_195 * k);
    return dist(lat, lng, zone.hideLat, zone.hideLng) < zone.radiusM - 80;
  });
  check(myMarks.length > 20 && insideZone.length === 0, 'marks are published, none inside the zone', `${myMarks.length} marks, ${insideZone.length} inside`);
  check(db.crossings.length === 2 && db.crossings.some((c) => c.person_id === MIA && c.other_id === ME), 'the database finds the crossing, for both', JSON.stringify(db.crossings));
  check(crossed.length === 1 && /You crossed paths with Mia/.test(crossed[0]) && /1\.\d km into your run “Morning run by the lakes”/.test(crossed[0]), 'told once, how far into the run', crossed.join(' | '));
  // The shared heatmap: Sam's lines outside the zone; Mia's seen.
  await page.waitForFunction(() => [...document.querySelectorAll('.activities-sharing__switch input')].every((i) => !i.disabled), { timeout: 10_000 });
  await page.evaluate(() => document.querySelectorAll('.activities-sharing__switch input')[1].click());
  await page.waitForFunction(() => document.querySelectorAll('.activities-sharing__switch input')[1]?.checked, { timeout: 10_000 });
  await page.evaluate(async (me) => (await import('/src/lib/training/sharingStore.ts')).publishPending(me), ME);
  const mine = db.heat.filter((h) => h.person === ME);
  console.log('acts:', JSON.stringify(await page.evaluate(async () => (await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.filter((w) => w.activity).map((w) => [w.id, w.activity.track, w.activity.indoor ?? false]))), 'heat:', JSON.stringify(mine.map((h) => [h.activity, h.lines.length])), 'problem:', await page.evaluate(async () => (await import('/src/lib/training/sharingStore.ts')).sharingState().problem));
  const decode = (text) => {
    const out = [];
    let i = 0;
    let lat = 0;
    let lng = 0;
    const next = () => {
      let r = 0;
      let s = 0;
      let b;
      do {
        b = text.charCodeAt(i++) - 63;
        r |= (b & 0x1f) << s;
        s += 5;
      } while (b >= 0x20);
      return r & 1 ? ~(r >> 1) : r >> 1;
    };
    while (i < text.length) {
      lat += next();
      lng += next();
      out.push([lat / 1e5, lng / 1e5]);
    }
    return out;
  };
  const sharedPoints = mine.flatMap((h) => h.lines.flatMap(decode));
  check(mine.length >= 3 && sharedPoints.length > 10 && sharedPoints.every(([la, lo]) => dist(la, lo, zone.hideLat, zone.hideLng) > zone.radiusM - 1), 'routes shared without anything inside the zone', `${mine.length} activities, ${sharedPoints.length} points`);
  await clickText(page, '.activities-views button, .activities-views [role="radio"]', 'Heatmap');
  await page.waitForSelector('.activity-history__controls', { timeout: 10_000 });
  await clickText(page, '.activity-history__controls button, .activity-history__controls [role="radio"]', 'With others who share');
  await page.waitForSelector('.activity-heatmap__legend', { timeout: 10_000 }).catch(async (e) => {
    console.log('heatmap:', await page.evaluate(() => document.querySelector('.activity-history__panel--map')?.textContent), await page.evaluate(async () => (await import('/src/lib/training/sharingStore.ts')).sharingState().shared.length));
    throw e;
  });
  const legend = await page.evaluate(() => document.querySelector('.activity-heatmap__legend')?.textContent ?? '');
  check(/Mia/.test(legend) && /Yours/.test(legend), 'the heatmap with Mia’s routes, said whose', legend);
  await page.waitForSelector('.activity-heatmap[data-idle]', { timeout: 60_000 }).catch(() => null);
  await sleep(400);
  await page.screenshot({ path: path.join(shots, 'heatmap-shared-dark.png') });
  // The phone's answers.
  const phoneShare = await page.evaluate(
    async (me, mia) => {
      const { answerTraining } = await import('/src/lib/companion/training.ts');
      const job = (op, args) => ({ id: `ask-${op}-${Math.random()}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });
      const people = { [mia]: { name: 'Mia Lund' }, [me]: { name: 'Sam Carter' } };
      const training = (await answerTraining(job('training', {}), me, undefined, people)).training;
      const heat = (await answerTraining(job('heatmap', {}), me, undefined, people)).heatmap;
      const resized = (await answerTraining(job('sharing-set', { zone: { id: training.sharing.zones[0].id, radiusM: 800 } }), me, undefined, people)).training.sharing;
      return { sharing: training.sharing, shared: heat.shared.length, sharers: heat.sharers, resized: resized.zones[0].radiusM, leak: JSON.stringify(training.sharing).includes(String(55.692).slice(0, 5)) };
    },
    ME,
    MIA,
  );
  console.log(JSON.stringify(phoneShare).slice(0, 500));
  check(phoneShare.sharing.online && phoneShare.sharing.crossed && phoneShare.sharing.heatmap && phoneShare.sharing.zones.length === 1 && phoneShare.sharing.others[0]?.name === 'Mia', 'the phone sees what’s shared, the zones and who else shares', JSON.stringify(phoneShare.sharing).slice(0, 300));
  check(!phoneShare.leak, 'the zones go to the phone by name and size, never the place');
  check(phoneShare.sharing.crossings.length === 1 && /Mia/.test(phoneShare.sharing.crossings[0].line), 'and the paths crossed');
  check(phoneShare.shared >= 1 && phoneShare.sharers.includes('Mia'), 'the phone’s heatmap has Mia’s routes');
  check(phoneShare.resized === 800, 'a zone made bigger from the phone');
  // Switching off takes back what was shared.
  await clickText(page, '.activities-views button, .activities-views [role="radio"]', 'Recent');
  await page.waitForSelector('.activities-sharing__switch input', { timeout: 10_000 });
  await page.evaluate(() => document.querySelectorAll('.activities-sharing__switch input')[0].click());
  await page.waitForFunction(() => !document.querySelectorAll('.activities-sharing__switch input')[0]?.checked, { timeout: 10_000 }).catch(async (e) => {
    console.log('switches:', await page.evaluate(async () => ({ inputs: [...document.querySelectorAll('.activities-sharing__switch input')].map((i) => [i.checked, i.disabled]), state: (await import('/src/lib/training/sharingStore.ts')).sharingState() })).then((x) => JSON.stringify({ inputs: x.inputs, busy: x.state.busy, shares: x.state.shares, problem: x.state.problem })));
    throw e;
  });
  await page.waitForFunction(() => [...document.querySelectorAll('.activities-sharing__switch input')].every((i) => !i.disabled), { timeout: 10_000 });
  await page.evaluate(() => document.querySelectorAll('.activities-sharing__switch input')[1].click());
  await page.waitForFunction(() => !document.querySelectorAll('.activities-sharing__switch input')[1]?.checked, { timeout: 10_000 });
  await sleep(500);
  check(db.marks.every((m) => m.person !== ME) && db.heat.every((h) => h.person !== ME), 'switching off takes back the marks and the shared routes', `${db.marks.filter((m) => m.person === ME).length} marks, ${db.heat.filter((h) => h.person === ME).length} routes`);
  await page.evaluate(() => document.querySelector('.activities-sharing')?.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(shots, 'sharing-dark.png') });

  check(!outsideAsked.some((a) => a.startsWith('other')), 'nothing else outside LiferOS was asked', outsideAsked.filter((a) => a.startsWith('other')).join(' | '));
  check(errors.length === 0, 'no errors on the page', errors.join(' | '));
} catch (error) {
  check(false, 'the world test ran to the end', String(error?.stack ?? error));
} finally {
  await browser.close();
  await server.close();
  finish();
}
