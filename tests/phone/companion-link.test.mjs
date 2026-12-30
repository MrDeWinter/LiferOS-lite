// LiferCompanion's connection (vite-plugins/relay/server.mjs, relay.mjs, tailscale.mjs) in plain Node, in a folder
// of its own, with a stand-in phone speaking its sealed protocol and a stand-in for Tailscale's status: pairing
// with every way to this computer, a phone learning Tailscale's address, which way it came in, nothing played back,
// the companion's questions going to the person's LiferOS window and back, a window that goes, what a phone may
// open, and Tailscale reaching only LiferCompanion's door.
// Needs nothing running; never touches the phones set up on this computer. Run: npm run test:phone
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, check, finish, sleep } from '../helpers.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'liferos-phone-'));
process.env.LIFEROS_RELAY_DIR = path.join(dir, 'relay');
const tailscaleFile = path.join(dir, 'tailscale.json');
process.env.LIFEROS_TAILSCALE_STATUS = tailscaleFile;
const TS = '100.101.102.103';
const tailnet = (state = 'Running') =>
  fs.writeFileSync(
    tailscaleFile,
    JSON.stringify({
      BackendState: state,
      Self: { HostName: 'desk', DNSName: 'desk.tail1234.ts.net.', TailscaleIPs: [TS, 'fd7a:115c:a1e0::1'], Online: true },
      Peer: { a: { HostName: 'pixel-9', DNSName: 'pixel-9.tail1234.ts.net.', OS: 'android', Online: true, TailscaleIPs: ['100.90.1.2'] }, b: { HostName: 'laptop', OS: 'windows', Online: false } },
    }),
  );
tailnet();

// A list of phones left as zeros by a computer that stopped mid-save (it happened on 2026-10-07).
fs.mkdirSync(process.env.LIFEROS_RELAY_DIR, { recursive: true });
fs.writeFileSync(path.join(process.env.LIFEROS_RELAY_DIR, 'devices.json'), Buffer.alloc(464));

const load = (file) => import(pathToFileURL(path.join(ROOT, 'vite-plugins', ...file)).href);
const server = await load(['relay', 'server.mjs']);
const ts = await load(['relay', 'tailscale.mjs']);
const plugin = await load(['relay.mjs']);
server.startRelay({ port: 5175 });

// ---- Tailscale, as LiferOS reads it ----
const status = await ts.tailscaleStatus(true);
check(status.state === 'running' && status.address === TS && status.name === 'desk.tail1234.ts.net', 'Tailscale’s status: running, this computer’s address and name', JSON.stringify(status));
check(status.phones.length === 1 && status.phones[0].name === 'pixel-9' && status.phones[0].online, 'phones on the tailnet are listed (only phones)');
check(!JSON.stringify(status).includes('100.90.1.2'), 'other devices’ addresses aren’t passed on');
check(ts.isTailnetAddress('100.64.0.1') && ts.isTailnetAddress('::ffff:100.127.255.1') && ts.isTailnetAddress('fd7a:115c:a1e0::5') && !ts.isTailnetAddress('100.128.0.1') && !ts.isTailnetAddress('192.168.1.5'), 'Tailscale’s addresses are told apart');
check(!server.lanAddresses().some((a) => ts.isTailnetAddress(a)), 'the home network’s addresses leave Tailscale’s out');

// ---- A stand-in phone ----
const seal = (key, payload) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { iv: iv.toString('base64'), data: data.toString('base64') };
};
const stamp = (payload) => ({ ...payload, at: Date.now(), nonce: crypto.randomBytes(9).toString('base64url') });
const page = (action, body = {}, options) => server.handlePageAction(action, { person: 'sam', ...body }, options);

let damaged = (await page('status')).json;
check(damaged.devices.length === 0 && Boolean(damaged.damaged) && fs.existsSync(path.join(process.env.LIFEROS_RELAY_DIR, 'devices.json.damaged')), 'a damaged list of phones is set aside, and Settings is told why the phone was forgotten', damaged.damaged);

const pairing = await page('pair', { name: 'Sam', address: TS });
check(pairing.status === 200, 'a code for setting up a phone through Tailscale', JSON.stringify(pairing.json).slice(0, 200));
const fragment = new URLSearchParams(new URL(pairing.json.url).hash.slice(1));
check(fragment.get('h') === `${TS}:5175` && pairing.json.addresses.includes(TS), 'its link goes to Tailscale’s address, which the address choice offers');
const homes = server.lanAddresses();
check(homes.length === 0 || fragment.get('a') === `${homes[0]}:5175`, 'and carries the home network’s way too', fragment.get('a'));
const key = Buffer.from(fragment.get('k'), 'base64url');

let reply = await server.handlePhone({ code: fragment.get('c'), ...seal(key, stamp({ action: 'pair', name: 'Pixel 9', model: 'Google Pixel 9', android: '17', app: { versionCode: 411500, versionName: '1.0.411500' } })) }, { local: TS });
let answer = server.unseal(key, reply.json.iv, reply.json.data);
const device = answer.device;
check(reply.status === 200 && device, 'the phone is set up');
check(answer.hosts?.some((h) => h.kind === 'tailscale' && h.host === `${TS}:5175`), 'its answer tells it the ways to this computer', JSON.stringify(answer.hosts));
check(answer.access?.temple === true && answer.access.workspace === true && answer.access.chat === true, 'and what its companion may open (everything, to begin with)');

const phone = async (payload, local = TS, envelope = null) => {
  const sent = envelope ?? { device, ...seal(key, stamp(payload)) };
  const r = await server.handlePhone(sent, { local });
  return { status: r.status, json: r.json.iv ? server.unseal(key, r.json.iv, r.json.data) : r.json, sent };
};
let snap = (await page('status')).json;
check(!snap.damaged, 'once a phone is set up again, that note goes');
const saved = JSON.parse(fs.readFileSync(path.join(process.env.LIFEROS_RELAY_DIR, 'devices.json.bak'), 'utf8'));
check(saved.length === 1 && saved[0].id === device, 'the list is saved with a backup copy');
check(snap.devices[0]?.via === 'tailscale' && snap.devices[0].access.temple, 'Settings sees it came in through Tailscale', JSON.stringify(snap.devices[0]));
check(snap.tailscale?.address === TS, 'and Tailscale’s status');

const first = await phone({ action: 'sync', events: [] });
const replayed = await phone(null, TS, first.sent);
check(first.status === 200 && replayed.status === 401, 'a request recorded and sent again is refused');
const wrongKey = await server.handlePhone({ device, ...seal(crypto.randomBytes(32), stamp({ action: 'sync' })) }, { local: TS });
check(wrongKey.status === 401, 'one sealed with another key is refused');
const stale = await server.handlePhone({ device, ...seal(key, { action: 'sync', at: Date.now() - 11 * 60_000, nonce: 'x1' }) }, { local: TS });
check(stale.status === 401, 'and one from more than ten minutes ago');

// ---- The companion's questions ----
let asked = await phone({ action: 'ask', area: 'today', op: 'summary' });
check(asked.json.ok === false && asked.json.code === 'closed', 'with no LiferOS window open, the phone is told at once', asked.json.error);
check((await page('status')).json.window === false, 'and Settings knows no window answers');

// A window asks for work; the phone's question reaches it, and its answer reaches the phone.
const work = page('companion-work');
await sleep(50);
check((await page('status')).json.window === true, 'a window asking for work counts as open');
const question = phone({ action: 'ask', area: 'today', op: 'summary', args: { day: 'today' } });
const handed = await work;
const job = handed.json.jobs[0];
check(job?.area === 'today' && job.op === 'summary' && job.device.id === device && job.device.access.temple === true, 'the window gets the question, with the phone and what it may open', JSON.stringify(job).slice(0, 200));
await page('companion-done', { id: job.id, outcome: { ok: true, answer: { day: '2026-10-13', temple: { character: { level: 3 } } } } });
asked = await question;
check(asked.json.ok === true && asked.json.answer?.temple?.character?.level === 3, 'and the phone gets the window’s answer, sealed');

// A window that reloads while waiting takes nothing: the question waits for the next one.
const gone = new AbortController();
const leaving = page('companion-work', {}, { signal: gone.signal });
await sleep(30);
gone.abort();
check((await leaving).json.jobs.length === 0, 'a window that stops waiting gets no work');
const next = page('companion-work');
const second = phone({ action: 'ask', area: 'temple', op: 'habit', args: { id: 'h1', done: true } });
const nextJob = (await next).json.jobs[0];
check(nextJob?.op === 'habit', 'the next window gets the question');
await page('companion-done', { id: nextJob.id, outcome: { ok: false, error: 'That habit isn’t in your Temple any more.', html: '<b>x</b>' } });
asked = await second;
check(asked.json.ok === false && asked.json.error === 'That habit isn’t in your Temple any more.' && !('html' in asked.json), 'a refusal reaches the phone in words, and nothing else');

// What a phone may open.
await page('access', { device, access: { temple: false } });
const sync = await phone({ action: 'sync', events: [] });
check(sync.json.access?.temple === false && sync.json.access.workspace === true, 'turning the Temple off reaches the phone with its next answer');
// A window waiting for work (refused questions never reach it; the food photo below does).
const waiting = page('companion-work');
asked = await phone({ action: 'ask', area: 'temple', op: 'habit', args: { id: 'h1', done: true } });
check(asked.json.ok === false && asked.json.code === 'off' && /Settings → Phone/.test(asked.json.error), 'and the Temple’s questions are refused at the door', asked.json.error);
asked = await phone({ action: 'ask', area: 'garden', op: 'list' });
check(asked.json.ok === false && /doesn’t know/.test(asked.json.error), 'something it doesn’t know isn’t passed on');
asked = await phone({ action: 'ask', area: 'today', op: 'summary', args: { big: 'x'.repeat(300 * 1024) } });
check(asked.json.ok === false && /too much/.test(asked.json.error), 'nor something too big');
// A food photo (1,568 px, about half a megabyte as a data address) is a photo, not too much: it gets the files' room.
await page('access', { device, access: { temple: true } });
const photoWork = waiting;
const photoAsk = phone({ action: 'ask', area: 'temple', op: 'food-read', args: { readId: 'r1', photos: [`data:image/jpeg;base64,${'A'.repeat(600 * 1024)}`], text: '' } });
const photoJob = (await photoWork).json.jobs[0];
check(photoJob?.op === 'food-read' && photoJob.args.photos[0].length > 600 * 1024, 'a food photo reaches the window whole', JSON.stringify(photoJob ?? {}).slice(0, 200));
if (photoJob) await page('companion-done', { id: photoJob.id, outcome: { ok: true, answer: { read: { state: 'reading' } } } });
asked = await photoAsk;
check(asked.json.ok === true && asked.json.answer?.read?.state === 'reading', 'and the phone hears it is being read', JSON.stringify(asked.json).slice(0, 200));
asked = await phone({ action: 'ask', area: 'temple', op: 'food-read', args: { readId: 'r2', photos: ['x'.repeat(6 * 1024 * 1024)] } });
check(asked.json.ok === false && /too much/.test(asked.json.error), 'but photos past the files’ room still are');

// What's new in chat: the window says so, the phone hears it once (and a phone whose chat is off doesn't).
const notice = (text) => ({ key: 'agent:ag-1', kind: 'agent', id: 'ag-1', companyId: 'co-1', title: 'Atlas', text, at: new Date().toISOString() });
await page('companion-notify', { notes: [notice('First answer'), { kind: 'nonsense' }] });
await page('companion-notify', { notes: [notice('Second answer')] });
let heard = (await phone({ action: 'sync', events: [] })).json.notes ?? [];
check(heard.length === 1 && heard[0].text === 'Second answer' && heard[0].title === 'Atlas' && heard[0].ref === 'ag-1', 'chat news reaches the phone, one per conversation (the newest)', JSON.stringify(heard));
heard = (await phone({ action: 'sync', events: [] })).json.notes ?? [];
check(heard.length === 0, 'and only once');
await page('access', { device, access: { chat: false } });
await page('companion-notify', { notes: [notice('Third answer')] });
heard = (await phone({ action: 'sync', events: [] })).json.notes ?? [];
check(heard.length === 0, 'a phone whose chat is off isn’t told');
await page('access', { device, access: { chat: true } });
// A person kept in memory from before chat notices (the dev server restarts in place and keeps them): still fine.
delete globalThis.__liferosRelay.people.get('sam').notices;
const kept = await phone({ action: 'sync', events: [] });
check(kept.json.ok === true && !kept.json.error, 'a person LiferOS kept from before chat notices still syncs', JSON.stringify(kept.json).slice(0, 200));
await page('companion-notify', { notes: [notice('After a restart')] });
heard = (await phone({ action: 'sync', events: [] })).json.notes ?? [];
check(heard[0]?.text === 'After a restart', 'and hears chat news after it', JSON.stringify(heard));

// Home again: the phone came in on the home network.
if (homes.length) {
  await phone({ action: 'sync', events: [] }, homes[0]);
  snap = (await page('status')).json;
  check(snap.devices[0].via === 'home', 'back home, Settings says it came in on the home network');
}

// Tailscale stops: phones are told only the home network's way.
tailnet('Stopped');
await ts.tailscaleStatus(true);
const without = await phone({ action: 'sync', events: [] });
check(!without.json.hosts.some((h) => h.kind === 'tailscale'), 'with Tailscale off, its address isn’t handed out', JSON.stringify(without.json.hosts));
tailnet();
await ts.tailscaleStatus(true);

// ---- From any other device, only LiferCompanion's door ----
const middlewares = [];
let upgrade = null;
plugin.networkGuardPlugin().configureServer({ middlewares: { use: (fn) => middlewares.push(fn) }, httpServer: { prependListener: (event, fn) => event === 'upgrade' && (upgrade = fn) } });
// An address no device on this computer has: another device on the home network (or a café's Wi-Fi).
const OTHER = '192.0.2.77';
const OWN = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && !ts.isTailnetAddress(i.address))?.address;
const through = (url, remote, local = '127.0.0.1') => {
  let passed = false;
  const res = { statusCode: 200, body: '', setHeader() {}, end(text) { this.body = text; } };
  middlewares[0]({ url, socket: { localAddress: local, remoteAddress: remote } }, res, () => (passed = true));
  return passed ? 'passed' : res.statusCode;
};
check(through('/api/liferos/relay/phone', '100.70.0.9', TS) === 'passed' && through('/relay/setup', '100.70.0.9', TS) === 'passed' && through('/relay/LiferCompanion.apk', '100.70.0.9', TS) === 'passed', 'through Tailscale the phone’s door and its pages are open');
check(through('/', '100.70.0.9', TS) === 403 && through('/src/main.tsx', '100.70.0.9', TS) === 403 && through('/api/liferos/relay/status', '100.70.0.9', TS) === 403 && through('/api/liferos/mcp', '100.70.0.9', `::ffff:${TS}`) === 403, 'everything else of LiferOS is closed to the tailnet');
check(through('/api/liferos/relay/phone', OTHER, '192.0.2.1') === 'passed' && through('/relay/setup', OTHER, '192.0.2.1') === 'passed' && through('/relay/version', `::ffff:${OTHER}`, '192.0.2.1') === 'passed', 'from the home network the phone’s door and its pages are open');
check(through('/', OTHER, '192.0.2.1') === 403 && through('/api/companies', OTHER, '192.0.2.1') === 403 && through('/api/liferos/parts/install', OTHER, '192.0.2.1') === 403 && through('/__open-in-editor', OTHER, '192.0.2.1') === 403 && through('/relay/setup/../../api/companies', OTHER, '192.0.2.1') === 403, 'everything else, The Business behind /api included, is closed to other devices on the network');
check(through('/', '127.0.0.1') === 'passed' && through('/api/companies', '::1') === 'passed' && through('/src/main.tsx', '::ffff:127.0.0.1') === 'passed', 'on this computer nothing changes');
if (OWN) check(through('/', OWN, OWN) === 'passed', 'nor for a page this computer opens at its own home-network address');
check(through('/', undefined) === 403, 'a request with no address is turned away');
let destroyed = false;
upgrade({ socket: { localAddress: TS, remoteAddress: '100.70.0.9' } }, { destroy: () => (destroyed = true) });
check(destroyed, 'the dev server’s live connection can’t be opened through Tailscale');
destroyed = false;
upgrade({ socket: { localAddress: '192.0.2.1', remoteAddress: OTHER } }, { destroy: () => (destroyed = true) });
check(destroyed, 'nor from another device on the network');
destroyed = false;
upgrade({ socket: { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1' } }, { destroy: () => (destroyed = true) });
check(!destroyed, 'while this computer’s own live connection opens as before');

// A text written in the online account, passed on by this computer: it keeps its own id (so the phone, handed it by
// its own LiferOS too, sends it once), and passing it on twice makes one text.
await page('allow', { people: [{ number: '35699000002', name: 'Ana' }] });
const online = await page('send', { number: '+356 9900 0002', text: 'Welcome aboard', id: 'ptext-linktest1' });
const again = await page('send', { number: '+356 9900 0002', text: 'Welcome aboard', id: 'ptext-linktest1' });
const passedOn = (await page('status')).json.outbox.filter((t) => t.id === 'ptext-linktest1');
check(online.json?.item?.id === 'ptext-linktest1' && again.json?.item?.id === 'ptext-linktest1' && passedOn.length === 1, 'a text from the online account keeps its id here, once', JSON.stringify(passedOn));
const own = await page('send', { number: '+356 9900 0002', text: 'Hello', id: 'not-an-online-id' });
check(/^out-/.test(own.json?.item?.id ?? ''), 'any other id is this computer’s own', own.json?.item?.id);

// Taken off: the phone is told, and its questions stop.
await page('unpair', { device });
const after = await server.handlePhone({ device, ...seal(key, stamp({ action: 'ask', area: 'today', op: 'summary' })) }, { local: TS });
check(after.status === 401, 'a phone taken off can’t ask anything');

fs.rmSync(dir, { recursive: true, force: true });
finish();
