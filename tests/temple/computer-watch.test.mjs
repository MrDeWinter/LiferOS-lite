// Focus sessions and the watch of time on this computer (vite-plugins/activity/watcher.mjs) in plain Node, in a folder
// of its own, with a stand-in for Windows' sampler and a clock this test moves: nothing is looked at outside a
// session, the lock one LiferOS per computer holds, spans, people stepping away, the screen locking, midnight, a
// mouse jiggler, pausing, ending, a timed Deep focus session ending by itself, labels and forgetting.
// Needs nothing running. Run: npm run test:computer
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, check, finish } from '../helpers.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'liferos-activity-'));
process.env.LIFEROS_ACTIVITY_DIR = dir;
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const realNow = new Date();
const midnight = new Date(realNow.getFullYear(), realNow.getMonth(), realNow.getDate()).getTime();
const today = dayOf(midnight);
const yesterday = dayOf(midnight - 3_600_000);
const at = (h, m = 0, s = 0) => midnight + ((h * 60 + m) * 60 + s) * 1000;
let now = at(0) - 60_000;

// Another LiferOS on this computer holds the watch (this test's parent process stands in for it), and an old day
// file is waiting to be cleaned away.
fs.mkdirSync(path.join(dir, 'people', 'sam', 'days'), { recursive: true });
fs.writeFileSync(path.join(dir, 'lock.json'), JSON.stringify({ pid: process.ppid, at: Date.now() }));
const old = dayOf(midnight - 40 * 86_400_000);
fs.writeFileSync(path.join(dir, 'people', 'sam', 'days', `${old}.jsonl`), '{"s":1,"e":2}\n');

const w = await import(pathToFileURL(path.join(ROOT, 'vite-plugins', 'activity', 'watcher.mjs')).href);
let feed = null;
let starts = 0;
w.startActivity({
  now: () => now,
  sampler: (sample) => {
    starts += 1;
    feed = sample;
    return { stop: () => (feed = null) };
  },
});
const ask = async (action, body = {}) => (await w.handleActivity(action, { person: 'sam', ...body })).json;
const status = (person = 'sam') => ask('status', { person });
/** Samples every 5 seconds from `from` to `to`, moving the clock along. */
const run = (from, to, exe, title, idle = () => 0) => {
  for (let t = from; t <= to; t += 5000) {
    now = t;
    feed?.({ t, idle: idle(t), exe, app: exe === 'Code' ? 'Visual Studio Code' : exe, title });
  }
};

check(!fs.existsSync(path.join(dir, 'people', 'sam', 'days', `${old}.jsonl`)), 'days older than 30 are cleaned away when it starts');
let s = await status();
check(s.available && s.session === null && starts === 0, 'without a session nothing is looked at: the sampler isn’t even running');
check((await w.handleActivity('begin', { person: 'sam', kind: 'deep' })).status === 400, 'Deep focus needs a set time');

s = await ask('begin', { kind: 'work', minutes: null });
check(s.session?.kind === 'work' && s.session.minutes === null && !s.watching && s.elsewhere && starts === 0, 'a session started while another LiferOS holds the watch: that one watches');
fs.rmSync(path.join(dir, 'lock.json'));
w.lookAtLock();
s = await status();
check(s.watching && starts === 1, 'when the other one stops, this LiferOS takes the watch and looks');
const other = await w.handleActivity('begin', { person: 'ana', kind: 'work' });
check(other.status === 409 && (await status('ana')).busy, 'one person’s session at a time on a computer');

// Midnight, then the morning: work, YouTube, away, the screen locked, work, a mouse jiggler, typing again.
run(at(0) - 30_000, at(0) + 30_000, 'Code', 'late.ts');
run(at(9), at(9, 20), 'Code', 'a.ts');
run(at(9, 20, 5), at(9, 25), 'chrome', 'Cats - YouTube - Google Chrome');
run(at(9, 25, 5), at(9, 30), 'Code', 'a.ts', (t) => 200_000 + (t - at(9, 25)));
now = at(9, 31);
feed({ t: now, idle: 0, locked: true });
check((await status()).now?.locked === true, 'the screen locked is said, and not counted');
run(at(10), at(10, 12), 'Code', 'b.ts');
run(at(10, 12, 5), at(10, 22), 'Code', 'b.ts', (t) => (t - at(10, 12, 5)) % 30_000);
run(at(10, 22, 5), at(10, 30), 'Code', 'c.ts');
s = await status();
check(s.now?.name === 'Visual Studio Code' && s.now.kind === 'work' && s.now.title === 'c.ts', 'it says what’s in front now, to its person only');
check(s.session.soFar.work > 40 * 60_000, 'and what the session has counted so far', `${(s.session.soFar.work / 60_000).toFixed(1)} min`);

// Pausing stops the looking; going on starts it again, and the pause doesn't count as session time.
await ask('pause');
check(feed === null && (await status()).session.paused, 'paused: nothing is looked at');
now = at(10, 45);
await ask('resume');
check(feed !== null && starts === 2, 'going on: it looks again');
run(at(10, 45, 5), at(10, 50), 'Code', 'c.ts');
s = await status();
const elapsedMin = s.session.elapsedMs / 60_000;
check(Math.round(elapsedMin) === Math.round((at(10, 50) - (at(0) - 60_000) - 15 * 60_000) / 60_000), 'the session’s time leaves out the pause', `${elapsedMin.toFixed(1)} min`);

const { ended } = await ask('end');
check(ended && !ended.completed && ended.kind === 'work' && feed === null, 'ending a session stops the looking and keeps its record');
check(!JSON.stringify(ended).includes('a.ts') && !JSON.stringify(ended).includes('Cats'), 'a session’s record carries no titles');
const workMin = ended.ms.work / 60_000;
check(workMin > 45 && workMin < 47, 'work counts while someone is there: not while away, locked or at an even beat', `${workMin.toFixed(1)} min`);
check(ended.steadyMs >= 9.9 * 60_000, 'the even beat is set apart, back to where it began', `${(ended.steadyMs / 60_000).toFixed(1)} min`);

let { days } = await ask('summary', { from: yesterday, to: today });
check(Math.round(days[0].ms.work / 1000) === 30, 'a span over midnight is split: yesterday keeps its part', `${days[0].ms.work / 1000} s`);
check(days[1].ms.distraction >= 4.9 * 60_000 && days[1].ms.distraction <= 5.2 * 60_000, 'five minutes of YouTube count as a distraction');
check(days[1].blocks.work.some((ms) => ms >= 20 * 60_000), 'work comes in blocks', days[1].blocks.work.map((ms) => (ms / 60_000).toFixed(1)).join(', '));
run(at(10, 55), at(10, 58), 'Code', 'between.ts');
check((await ask('summary', { from: today, to: today })).days[0].ms.work === days[1].ms.work, 'between sessions nothing is counted');

// A timed Deep focus session ends by itself.
now = at(11);
s = await ask('begin', { kind: 'deep', minutes: 25 });
check(s.session?.kind === 'deep' && s.session.remainingMs === 25 * 60_000 && starts === 3, 'Deep focus starts for its set time');
run(at(11, 0, 5), at(11, 26), 'Code', 'deep.ts');
s = await status();
check(s.session === null && s.ended?.kind === 'deep' && s.ended.completed && s.ended.minutes === 25, 'when its time is up it ends by itself, run to its end', JSON.stringify(s.ended && { completed: s.ended.completed, minutes: s.ended.minutes }));
check(feed === null, 'and the looking stops');
const { sessions } = await ask('sessions', { from: yesterday, to: today });
check(sessions.length === 2 && sessions[1].ms.work >= 24.5 * 60_000 && sessions[1].ms.distraction === 0, 'both sessions are kept (listed by the day they started)', sessions.map((x) => `${x.kind}:${(x.ms.work / 60_000).toFixed(1)}`).join(', '));

// Labels, details and forgetting.
const details = await ask('details', { day: today });
check(details.rows.some((r) => r.title === 'Cats - YouTube - Google Chrome' && r.name === 'YouTube' && r.kind === 'distraction' && r.guessed), 'the day’s timeline has titles, for its person on this computer');
await ask('label', { type: 'site', key: 'youtube', kind: 'reading' });
({ days } = await ask('summary', { from: today, to: today }));
check(days[0].ms.reading > 4.9 * 60_000 && days[0].ms.distraction === 0, 'a label changes what the time counts as, back through the days kept');
check((await ask('seen')).items.some((i) => i.name === 'YouTube' && i.kind === 'reading' && !i.guessed), 'what’s been seen lists the label');
await ask('forget');
check(!fs.existsSync(path.join(dir, 'people', 'sam', 'days')) && !fs.existsSync(path.join(dir, 'people', 'sam', 'sessions.jsonl')), 'forgotten: its days and sessions are gone from this computer');

await w.stopActivity();
check(!fs.existsSync(path.join(dir, 'lock.json')), 'and the lock is let go when LiferOS stops');
fs.rmSync(dir, { recursive: true, force: true });
finish();
