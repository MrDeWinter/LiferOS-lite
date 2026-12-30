// LiferOS's side of LiferCompanion, the Android app (it was called Relay; served by vite-plugins/relay.mjs).
// The person's phone, paired with this computer, sends its texts and calls with people in their CRM here,
// and sends the texts written in LiferOS. The phone only ever sends what's with CRM people (LiferOS tells it
// their numbers); what it sends waits in ~/.liferos/relay/<person>/ until a LiferOS window has put it on the
// CRM timelines. The companion's own screens (Today, the Temple…) ask the person's LiferOS window, which
// answers with the person's own rights (`ask`, src/lib/companion/).
//
// Pairing: LiferOS shows a code (a link to this computer on the home network, or through Tailscale) with a
// fresh key in the part of the link browsers never send anywhere. The phone's browser opens the setup page,
// which hands the key to the app; from then on everything between the phone and this computer is sealed with
// that key (AES-256-GCM, with a timestamp and a one-off token), so nothing crosses a network readable or can
// be played back, even though it's plain HTTP. Away from home the phone reaches this computer through
// Tailscale (tailscale.mjs), whose own encryption it travels inside.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { isTailnetAddress, tailscaleNow, tailscaleStatus } from './tailscale.mjs';

// LIFEROS_RELAY_DIR: somewhere else (tests).
export const RELAY_DIR = process.env.LIFEROS_RELAY_DIR || path.join(os.homedir(), '.liferos', 'relay');
export const APK_FILE = path.join(RELAY_DIR, 'LiferOS-Relay.apk');
const APK_INFO = path.join(RELAY_DIR, 'apk.json');
const DEVICES_FILE = path.join(RELAY_DIR, 'devices.json');

/** A pairing code works this long. */
const PAIRING_MS = 15 * 60_000;
/** The phone waits this long for a text to send before asking again; the page, 25 s. */
const PHONE_WAIT_MS = 50_000;
export const WATCH_MS = 25_000;
/** A message the phone sends must be this recent (and new), so nothing recorded can be played back later. */
const CLOCK_MS = 10 * 60_000;
const TEXT_LIMIT = 5000;
const INBOX_LIMIT = 3000;
/** Texts written in LiferOS: what happened to them is kept a day. */
const OUTBOX_KEEP_MS = 24 * 60 * 60_000;
/** A text handed to the phone that it never reported on: after this long, LiferOS says it doesn't know (it's never sent twice). */
const SENDING_MS = 10 * 60_000;
const SENDS_PER_MINUTE = 20;
/** The companion's questions: how long a phone waits for LiferOS's window to answer, and how many a minute. */
const ASK_WAIT_MS = 15_000;
// Mail signs in to the mail server and sends through it, which can take a while.
const MAIL_WAIT_MS = 35_000;
const ASKS_PER_MINUTE = 120;
const ASK_LIMIT = 256 * 1024;
// Pictures and files from the phone (shrunk there first; files 1 MB each, as a card takes them; food photos up to 4).
const FILES_LIMIT = 5_600_000;
/** What's new in chat for the phone to show (`companion-notify`): kept this long, at most this many. */
const NOTICE_KEEP_MS = 2 * 60 * 60_000;
const NOTICES_KEPT = 30;
/** A LiferOS window that hasn't asked for the companion's work this long has closed (it asks every 25 s). */
const WINDOW_GONE_MS = 35_000;
/** What a phone's companion may open, each switched on or off in Settings → Phone. Today is always there. */
const COMPANION_AREAS = ['temple', 'workspace', 'crm', 'mail', 'chat', 'notifications', 'games'];
const AREA_NAMES = { temple: 'The Temple', workspace: 'The Workspace', crm: 'The CRM', mail: 'Mail', chat: 'Chat with The Business', notifications: 'Notifications and approvals', games: 'The games' };
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const nowIso = () => new Date().toISOString();

function plain(message, status = 400) {
  return Object.assign(new Error(message), { plain: true, status });
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  // On the disk before it takes the old one's place: a computer that stopped mid-save once left the list of
  // phones as nothing but zeros, and LiferOS forgot every phone.
  const fd = fs.openSync(temp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(data));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * A short fingerprint of a list (FNV-1a), so a LiferOS window can tell whether the people here are the
 * ones its CRM would give. The page works it out the same way (src/lib/crm/phones.ts, listFingerprint).
 */
function listFingerprint(values) {
  let h = 0x811c9dc5;
  const text = values.join('\n');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${values.length}`;
}

const cleanNumber = (n) => {
  const digits = String(n ?? '').replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15 ? digits : null;
};

const personKey = (person) => (typeof person === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(person) ? person : null);

// ---- Sealing what goes between the phone and this computer -------------------------------

/** Seals a message for the phone: AES-256-GCM with its key; the tag goes after the text, as Android's Cipher does it. */
export function seal(key, payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { iv: iv.toString('base64'), data: data.toString('base64') };
}

/** Opens a message from the phone, or throws when it wasn't sealed with this key. */
export function unseal(key, iv, data) {
  const raw = Buffer.from(String(data ?? ''), 'base64');
  if (raw.length < 17) throw new Error('too short');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(String(iv ?? ''), 'base64'));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]).toString('utf8'));
}

// ---- What's kept --------------------------------------------------------------------------

/** Kept on globalThis, so an in-place restart of the dev server keeps codes waiting to be scanned and who's waiting. */
const state = (globalThis.__liferosRelay ??= { devices: null, people: new Map(), pairings: new Map(), nonces: new Map(), build: null });
// Kept through the dev server's in-place restarts: a state from before a field was added gets it here.
state.mailboxGifts ??= new Map(); // device id -> { list, until }: mailboxes the person sent that phone, in memory only
// Read again when this module is (re)loaded: a list that was read as empty because it was damaged is set aside now.
if (state.devices?.length === 0 && readDevices(DEVICES_FILE) === null) state.devices = null;

const BACKUP_FILE = `${DEVICES_FILE}.bak`;
const DAMAGED_FILE = `${DEVICES_FILE}.damaged`;

/** A list of phones as saved, or null when the file is there but can't be read (damaged). */
function readDevices(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

/**
 * The phones set up on this computer. A damaged list is set aside (devices.json.damaged) and its backup used;
 * with no good backup either, LiferOS starts without phones and Settings says why (`damaged` in the snapshot).
 */
function devices() {
  if (state.devices) return state.devices;
  let list = readDevices(DEVICES_FILE);
  if (list === null) {
    try {
      fs.renameSync(DEVICES_FILE, DAMAGED_FILE);
    } catch {
      // Left where it is; it's read as damaged again next time.
    }
    list = readDevices(BACKUP_FILE) ?? [];
  }
  state.devices = list;
  return state.devices;
}

function saveDevices() {
  writeJson(DEVICES_FILE, state.devices ?? []);
  writeJson(BACKUP_FILE, state.devices ?? []);
}

/** When the list of phones was found damaged, while no phone has been set up since. */
function damagedAt() {
  try {
    return fs.statSync(DAMAGED_FILE).mtime.toISOString();
  } catch {
    return null;
  }
}

/** A person's queue (what the phone sent, waiting for the CRM), texts to send, and their CRM numbers. */
function personOf(person) {
  let p = state.people.get(person);
  if (p) {
    // Kept in memory from before a dev-server restart: what newer LiferOS keeps for a person is added.
    if (!Array.isArray(p.notices)) p.notices = [];
    return p;
  }
  const dir = path.join(RELAY_DIR, person);
  const people = readJson(path.join(dir, 'people.json'), null);
  p = {
    person,
    dir,
    inbox: readJson(path.join(dir, 'inbox.json'), []),
    outbox: readJson(path.join(dir, 'outbox.json'), []),
    people: Array.isArray(people) ? people : [],
    peopleKnown: Array.isArray(people),
    seq: Date.now(),
    phoneSeq: Date.now(),
    // What's new in chat, for the phone (in memory: a notification only matters now).
    notices: [],
    waiters: new Set(),
    phoneWaiters: new Set(),
    sendTimes: [],
  };
  state.people.set(person, p);
  return p;
}

function save(p) {
  writeJson(path.join(p.dir, 'inbox.json'), p.inbox);
  writeJson(path.join(p.dir, 'outbox.json'), p.outbox);
  if (p.peopleKnown) writeJson(path.join(p.dir, 'people.json'), p.people);
}

/** The page watching hears about a change. */
function changed(p) {
  p.seq += 1;
  for (const wake of p.waiters) wake();
  p.waiters.clear();
}

/** The phone waiting hears about a change (a text to send, new CRM numbers). */
function phoneChanged(p) {
  p.phoneSeq += 1;
  for (const wake of p.phoneWaiters) wake();
  p.phoneWaiters.clear();
}

function waitOn(set, isReady, ms, signal) {
  if (isReady() || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      set.delete(wake);
      resolve();
    }, ms);
    const wake = () => {
      clearTimeout(timer);
      set.delete(wake);
      resolve();
    };
    set.add(wake);
    signal?.addEventListener('abort', wake, { once: true });
  });
}

/** Finished texts go after a day; one handed to the phone that never said what happened is marked so. */
function tidyOutbox(p) {
  const now = Date.now();
  let touched = false;
  for (const item of p.outbox) {
    if (item.status === 'sending' && now - Date.parse(item.handedAt ?? item.createdAt) > SENDING_MS) {
      item.status = 'unknown';
      item.at = nowIso();
      touched = true;
    }
  }
  const kept = p.outbox.filter((i) => i.status === 'waiting' || i.status === 'sending' || now - Date.parse(i.at ?? i.createdAt) < OUTBOX_KEEP_MS);
  if (kept.length !== p.outbox.length || touched) {
    p.outbox = kept;
    return true;
  }
  return false;
}

/** What the phone's companion may open (everything, until the person turns something off). */
const accessOf = (d) => Object.fromEntries(COMPANION_AREAS.map((area) => [area, d.access?.[area] !== false]));

const deviceView = (d) => ({
  id: d.id,
  name: d.name,
  model: d.model,
  android: d.android,
  app: d.app,
  pairedAt: d.pairedAt,
  lastSeen: d.lastSeen,
  permissions: d.permissions ?? {},
  access: accessOf(d),
  ...(d.via ? { via: d.via } : {}),
  ...(d.problem ? { problem: d.problem } : {}),
  ...(d.update ? { update: d.update } : {}),
  ...(d.offerAt ? { offerAt: d.offerAt } : {}),
});

const UPDATE_STEPS = new Set(['downloading', 'installing', 'confirming', 'failed']);

/** What the phone says about updating itself (Relay from 1.0.399910 on), kept for Settings → Phone. */
function updateReport(u) {
  const offered = Math.trunc(Number(u.offered) || 0);
  const offeredAt = new Date(Number(u.offeredAt) || 0);
  return {
    ...(offered > 0 ? { offered } : {}),
    ...(offeredAt.getTime() > 0 ? { offeredAt: offeredAt.toISOString() } : {}),
    // Whether the phone shows Relay's notifications about new versions (off when someone turned them off there).
    notices: u.notices !== false,
    // Whether Android lets Relay install its own updates yet (it asks once, the first time).
    canInstall: Boolean(u.canInstall),
    ...(UPDATE_STEPS.has(u.step) ? { step: u.step } : {}),
    ...(u.problem ? { problem: String(u.problem).slice(0, 200) } : {}),
  };
}

function apkInfo() {
  const info = readJson(APK_INFO, null);
  return info && fs.existsSync(APK_FILE) ? info : null;
}

/**
 * The newest Relay as a phone is told about it: which one, its fingerprint (Relay checks its download against
 * it), and when LiferOS last offered it to this phone. A later offer (Settings → Phone → Offer again) makes
 * the phone show it again, even when it offered that version before.
 */
function apkForPhone(device) {
  const apk = apkInfo();
  if (!apk) return null;
  // The installed app offers phones nothing newer than the LiferCompanion it came with (desktop/server.mjs): a phone
  // updated before its computer asks for things the computer can't answer yet. Install by hand still hands it out.
  const upTo = Number(process.env.LIFEROS_COMPANION_UP_TO);
  if (upTo > 0 && apk.versionCode > upTo) return null;
  const offer = Math.max(Date.parse(apk.builtAt) || 0, Date.parse(device.offerAt ?? '') || 0);
  return { versionCode: apk.versionCode, versionName: apk.versionName, size: apk.size, sha256: apk.sha256, offer };
}

const qrOf = async (url) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))}`;

/** This computer's Tailscale address, while Tailscale is running and signed in. */
function tailscaleAddress() {
  const ts = tailscaleNow();
  return ts?.state === 'running' && ts.address ? ts.address : null;
}

/** The address phones reach this computer at: the one asked for, else the likeliest (the home network's first, then Tailscale's). */
function phoneAddress(asked) {
  const ts = tailscaleAddress();
  const addresses = [...lanAddresses(), ...(ts ? [ts] : [])];
  const address = addresses.includes(asked) ? asked : addresses[0];
  if (!address) throw plain('This computer isn’t on a network the phone can reach. Connect it to your Wi-Fi or network, or turn Tailscale on, then try again.', 409);
  if (!port) throw plain('LiferOS doesn’t know which port it runs on.', 500);
  return { address, addresses };
}

/** This computer's addresses on the home network, the likeliest first (Tailscale's is apart, tailscale.mjs). */
export function lanAddresses() {
  const found = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !isTailnetAddress(i.address))
    .map((i) => i.address);
  const rank = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3);
  return [...new Set(found)].sort((a, b) => rank(a) - rank(b));
}

/**
 * Where a phone reaches this computer, the way it'll try them: on the home network (the address it last reached
 * there, while this computer still has it), and through Tailscale from anywhere. Told to the phone with every
 * answer, sealed, so a phone set up at home learns Tailscale's address as soon as it's there.
 */
function phoneHosts(device) {
  if (!port) return [];
  const homes = lanAddresses();
  const home = device?.homeAddress && homes.includes(device.homeAddress) ? device.homeAddress : homes[0];
  const ts = tailscaleAddress();
  return [...(home ? [{ host: `${home}:${port}`, kind: 'home' }] : []), ...(ts ? [{ host: `${ts}:${port}`, kind: 'tailscale' }] : [])];
}

/** Which way a phone's request came in (the address of this computer it reached), kept to tell it where it can reach. */
function noteWay(device, local) {
  const address = String(local ?? '').replace(/^::ffff:/, '');
  if (!address) return;
  device.via = isTailnetAddress(address) ? 'tailscale' : 'home';
  if (device.via === 'home' && lanAddresses().includes(address)) device.homeAddress = address;
}

// ---- What the page asks for ---------------------------------------------------------------

let port = null;
let buildRunner = null;

export function startRelay(options = {}) {
  port = options.port ?? port;
  buildRunner = options.build ?? buildRunner;
}

function snapshot(p) {
  if (tidyOutbox(p)) save(p);
  return {
    seq: p.seq,
    devices: devices().filter((d) => d.person === p.person).map(deviceView),
    items: p.inbox.slice(0, 200),
    outbox: p.outbox.slice(-50),
    peopleKnown: p.peopleKnown,
    ...(p.peopleKnown ? { peopleFingerprint: listFingerprint(p.people.map((e) => `${e.number} ${e.name}`)) } : {}),
    apk: apkInfo(),
    build: state.build ? { running: state.build.running, ...(state.build.problem ? { problem: state.build.problem } : {}), ...(state.build.at ? { at: state.build.at } : {}) } : null,
    addresses: lanAddresses(),
    tailscale: tailscaleNow(),
    window: Boolean(p.companion && Date.now() - p.companion.seen < WINDOW_GONE_MS),
    ...(devices().length === 0 && damagedAt() ? { damaged: damagedAt() } : {}),
    port,
  };
}

function setPeople(p, list) {
  const byNumber = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    const number = cleanNumber(entry?.number);
    if (number && !byNumber.has(number)) byNumber.set(number, { number, name: String(entry?.name ?? '').slice(0, 80) });
  }
  const next = [...byNumber.values()].sort((a, b) => a.number.localeCompare(b.number));
  const same = p.peopleKnown && next.length === p.people.length && next.every((e, i) => e.number === p.people[i].number && e.name === p.people[i].name);
  p.people = next;
  p.peopleKnown = true;
  if (same) return;
  save(p);
  phoneChanged(p);
  changed(p);
}

// ---- The companion's questions, answered by the person's LiferOS window -------------------------

/** The person's questions from their phones: waiting for a window, and the phones waiting for answers. */
function companionOf(p) {
  p.companion ??= { jobs: [], waiters: new Set(), pending: new Map(), seen: 0, asks: new Map() };
  return p.companion;
}

const cleanOutcome = (outcome) =>
  outcome && typeof outcome === 'object' && outcome.ok === true
    ? { ok: true, answer: outcome.answer ?? null }
    : { ok: false, error: String(outcome?.error ?? 'LiferOS couldn’t do that.').slice(0, 300), ...(outcome?.code ? { code: String(outcome.code).slice(0, 40) } : {}) };

/**
 * A question from the phone's companion (`{ area, op, args }`), handed to the person's LiferOS window, which
 * answers with their own rights (src/lib/companion/runner.ts). Answers what the phone is told.
 */
async function askWindow(device, p, payload) {
  const area = String(payload.area ?? '');
  const op = String(payload.op ?? '');
  if ((area !== 'today' && !COMPANION_AREAS.includes(area)) || !/^[a-z][a-z0-9-]{0,40}$/.test(op)) return { ok: false, error: 'LiferOS doesn’t know that request.' };
  if (area !== 'today' && !accessOf(device)[area]) return { ok: false, code: 'off', error: `${AREA_NAMES[area]} is turned off for this phone in LiferOS (Settings → Phone).` };
  const args = payload.args && typeof payload.args === 'object' ? payload.args : {};
  // Food photos travel as `photos` (data addresses), so they get the files' room too: a 1,568 px photo is about half
  // a megabyte, and with the questions' 256 KB every photo was "too much to send at once" (2026-12-06).
  const carries = Array.isArray(args.files) || Array.isArray(args.photos);
  if (JSON.stringify(args).length > (carries ? FILES_LIMIT : ASK_LIMIT)) return { ok: false, error: 'That’s too much to send at once.' };
  const c = companionOf(p);
  const minuteAgo = Date.now() - 60_000;
  const times = (c.asks.get(device.id) ?? []).filter((t) => t > minuteAgo);
  if (times.length >= ASKS_PER_MINUTE) return { ok: false, error: 'That’s a lot at once. Wait a moment.' };
  times.push(Date.now());
  c.asks.set(device.id, times);
  if (Date.now() - c.seen > WINDOW_GONE_MS) return { ok: false, code: 'closed', error: 'LiferOS isn’t open on your computer. Open it there, and your phone reaches your things again.' };
  const job = { id: `ask-${crypto.randomBytes(9).toString('base64url')}`, area, op, args, device: { id: device.id, name: device.name, access: accessOf(device) }, at: nowIso(), taken: false };
  c.jobs.push(job);
  for (const wake of [...c.waiters]) wake();
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      c.pending.delete(job.id);
      resolve(null);
      // Saying yes to an agent's request sends it from the computer, as Mail's sending does.
    }, area === 'mail' || (area === 'notifications' && op === 'approve') ? MAIL_WAIT_MS : ASK_WAIT_MS);
    c.pending.set(job.id, (answer) => {
      clearTimeout(timer);
      resolve(answer);
    });
  });
  c.jobs = c.jobs.filter((j) => j !== job);
  if (outcome) return outcome;
  return job.taken
    ? { ok: false, error: 'LiferOS took too long to answer. Try again.' }
    : { ok: false, code: 'closed', error: 'LiferOS on your computer didn’t pick that up. Is it open there?' };
}

/** One request from LiferOS's page. Answers { status, json }; `signal` ends a long wait when the page goes. */
export async function handlePageAction(action, body, { signal } = {}) {
  try {
    const person = personKey(body?.person);
    if (!person) throw plain('Which person this is for wasn’t said.');
    const p = personOf(person);
    switch (action) {
      case 'status':
        return { status: 200, json: snapshot(p) };
      case 'watch': {
        const since = Number(body.since) || 0;
        await waitOn(p.waiters, () => p.seq > since, WATCH_MS);
        return { status: 200, json: snapshot(p) };
      }
      case 'allow':
        setPeople(p, body.people);
        return { status: 200, json: { ok: true } };
      case 'tailscale':
        return { status: 200, json: { tailscale: await tailscaleStatus(true) } };
      case 'access': {
        // What a phone's companion may open (Settings → Phone): the phone hears it with its next answer.
        const device = devices().find((d) => d.id === String(body.device ?? '') && d.person === person);
        if (!device) throw plain('That phone isn’t set up here.', 404);
        const next = accessOf(device);
        for (const area of COMPANION_AREAS) if (typeof body.access?.[area] === 'boolean') next[area] = body.access[area];
        device.access = next;
        saveDevices();
        phoneChanged(p);
        changed(p);
        return { status: 200, json: snapshot(p) };
      }
      case 'companion-work': {
        // The person's LiferOS window asking for the companion's questions (a long wait when there are none).
        const c = companionOf(p);
        c.seen = Date.now();
        await waitOn(c.waiters, () => c.jobs.some((j) => !j.taken), WATCH_MS, signal);
        c.seen = Date.now();
        if (signal?.aborted) return { status: 200, json: { jobs: [] } };
        const jobs = c.jobs.filter((j) => !j.taken).slice(0, 10);
        for (const job of jobs) job.taken = true;
        return { status: 200, json: { jobs: jobs.map(({ taken, ...job }) => job) } };
      }
      case 'companion-notify': {
        // The window answering the phone says what's new in chat, and what an agent asks the person to approve (and
        // when that's answered): the phone shows it as a notification, or takes the request's away.
        const notes = Array.isArray(body.notes) ? body.notes.slice(0, 10) : [];
        const cut = Date.now() - NOTICE_KEEP_MS;
        for (const n of notes) {
          const kind = ['agent', 'person', 'approval', 'approval-done', 'game'].includes(n?.kind) ? n.kind : null;
          if (!kind) continue;
          const note = {
            id: `note-${crypto.randomBytes(6).toString('base64url')}`,
            key: String(n.key ?? '').slice(0, 160),
            kind,
            ref: String(n.id ?? '').slice(0, 160),
            ...(n.companyId ? { companyId: String(n.companyId).slice(0, 160) } : {}),
            title: String(n.title ?? '').slice(0, 120),
            text: String(n.text ?? '').slice(0, 300),
            // A request's two answers, as the computer words them (Send it / Don't send, Allow it / Don't allow).
            ...(kind === 'approval' ? { yes: String(n.yes ?? 'Yes').slice(0, 30), no: String(n.no ?? 'No').slice(0, 30) } : {}),
            at: String(n.at ?? nowIso()).slice(0, 40),
            added: Date.now(),
            delivered: [],
          };
          // One per conversation: a newer one takes the place of one the phone hasn't had yet.
          p.notices = [...p.notices.filter((x) => x.added > cut && !(x.key === note.key && x.delivered.length === 0)), note].slice(-NOTICES_KEPT);
        }
        if (notes.length) phoneChanged(p);
        return { status: 200, json: { ok: true } };
      }
      case 'mailboxes-to-phone': {
        // Settings → Phone → Send my mailboxes (the person's choice, 2026-10-20): this person's mailboxes, with their
        // passwords, for one phone, so Mail works there with the computer off. Kept in memory only (never in
        // devices.json), handed over sealed with that phone's key in its next answer, then gone; 10 minutes at most.
        const device = devices().find((d) => d.id === String(body.device ?? '') && d.person === person);
        if (!device) throw plain('That phone isn’t set up here.', 404);
        const list = Array.isArray(body.mailboxes) ? body.mailboxes.slice(0, 10) : [];
        if (!list.length) throw plain('There’s no mailbox on this computer to send.');
        state.mailboxGifts.set(device.id, { list, until: Date.now() + 10 * 60_000 });
        phoneChanged(p);
        return { status: 200, json: { ok: true, count: list.length } };
      }
      case 'companion-done': {
        const c = companionOf(p);
        const id = String(body.id ?? '');
        const answer = c.pending.get(id);
        if (answer) {
          c.pending.delete(id);
          answer(cleanOutcome(body.outcome));
        }
        return { status: 200, json: { ok: true } };
      }
      case 'ack': {
        const done = new Set(Array.isArray(body.refs) ? body.refs.map(String) : []);
        const before = p.inbox.length;
        p.inbox = p.inbox.filter((i) => !done.has(i.ref));
        if (p.inbox.length !== before) {
          save(p);
          changed(p);
        }
        return { status: 200, json: { ok: true } };
      }
      case 'send':
        return { status: 200, json: { item: queueText(p, person, cleanNumber(body.number), String(body.text ?? '').trim(), body.id) } };
      case 'retry': {
        // The phone sends each text only once, so it goes again as a new one, in the old one's place.
        const old = p.outbox.find((i) => i.id === String(body.id ?? '') && (i.status === 'failed' || i.status === 'unknown'));
        if (!old) throw plain('That text isn’t waiting to go again.', 404);
        const item = queueText(p, person, old.number, old.text);
        p.outbox = p.outbox.filter((i) => i !== old);
        save(p);
        changed(p);
        return { status: 200, json: { item } };
      }
      case 'discard': {
        const before = p.outbox.length;
        p.outbox = p.outbox.filter((i) => !(i.id === String(body.id ?? '') && (i.status === 'failed' || i.status === 'unknown')));
        if (p.outbox.length === before) throw plain('That text isn’t there any more.', 404);
        save(p);
        changed(p);
        return { status: 200, json: { ok: true } };
      }
      case 'pair': {
        // A fresh code and key for one phone; the link goes to this computer on the home network.
        const { address, addresses } = phoneAddress(body.address);
        for (const [code, pairing] of state.pairings) if (pairing.person === person || Date.parse(pairing.expires) < Date.now()) state.pairings.delete(code);
        const code = Array.from(crypto.randomBytes(8), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
        const key = crypto.randomBytes(32).toString('base64url');
        const expires = new Date(Date.now() + PAIRING_MS).toISOString();
        state.pairings.set(code, { person, key, expires });
        const name = String(body.name ?? '').slice(0, 60);
        const host = `${address}:${port}`;
        // Every way to this computer goes along, so the phone can reach it at home and away.
        const others = phoneHosts(null)
          .map((h) => h.host)
          .filter((h) => h !== host);
        const url = `http://${host}/relay/setup#${new URLSearchParams({ c: code, k: key, h: host, ...(others.length ? { a: others.join(',') } : {}), ...(name ? { n: name } : {}) })}`;
        return { status: 200, json: { url, qr: await qrOf(url), expires, address, addresses } };
      }
      case 'offer': {
        // Offer again: the phone shows the newest Relay once more (its long wait answers at once).
        const device = devices().find((d) => d.id === String(body.device ?? '') && d.person === person);
        if (!device) throw plain('That phone isn’t set up here.', 404);
        if (!apkInfo()) throw plain('LiferCompanion hasn’t been built on this computer yet.', 409);
        device.offerAt = nowIso();
        saveDevices();
        phoneChanged(p);
        changed(p);
        return { status: 200, json: snapshot(p) };
      }
      case 'update-link': {
        // Installing the newest Relay by hand (a phone whose Relay is too old to update itself): a code for its camera.
        const { address, addresses } = phoneAddress(body.address);
        const url = `http://${address}:${port}/relay/update`;
        return { status: 200, json: { url, qr: await qrOf(url), address, addresses } };
      }
      case 'unpair': {
        const id = String(body.device ?? '');
        const list = devices();
        const index = list.findIndex((d) => d.id === id && d.person === person);
        if (index === -1) throw plain('That phone isn’t set up here.', 404);
        list.splice(index, 1);
        saveDevices();
        // Texts it hadn't sent yet go back to waiting (another phone, or the next one set up, sends them).
        for (const item of p.outbox) if (item.device === id && item.status === 'sending') Object.assign(item, { status: 'waiting', device: undefined, handedAt: undefined });
        save(p);
        phoneChanged(p);
        changed(p);
        return { status: 200, json: { ok: true } };
      }
      case 'build': {
        if (!buildRunner) throw plain('LiferCompanion can only be built in LiferOS on your computer.', 501);
        if (!state.build?.running) {
          state.build = { running: true, at: nowIso() };
          changed(p);
          buildRunner()
            .then(() => {
              state.build = { running: false, at: nowIso() };
            })
            .catch((error) => {
              state.build = { running: false, at: nowIso(), problem: error?.message ?? String(error) };
            })
            .finally(() => {
              for (const other of state.people.values()) changed(other);
            });
        }
        return { status: 200, json: snapshot(p) };
      }
      default:
        return { status: 404, json: { error: 'LiferOS doesn’t know that phone request.' } };
    }
  } catch (error) {
    if (error?.plain) return { status: error.status ?? 400, json: { error: error.message } };
    return { status: 500, json: { error: `The phone connection didn’t answer as expected: ${error?.message ?? error}` } };
  }
}

// ---- What the phone sends ---------------------------------------------------------------------

function freshEnough(device, payload) {
  const at = Number(payload?.at);
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > CLOCK_MS) return false;
  const nonce = String(payload?.nonce ?? '');
  if (!nonce) return false;
  let seen = state.nonces.get(device);
  if (!seen) state.nonces.set(device, (seen = new Set()));
  if (seen.has(nonce)) return false;
  seen.add(nonce);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  return true;
}

/** One event from the phone as the queue keeps it, or null when it isn't one LiferOS takes. */
function itemOf(device, p, event) {
  const kind = event?.kind;
  const id = String(event?.id ?? '').slice(0, 100);
  const number = cleanNumber(event?.number);
  if (!id || !number) return null;
  // Only CRM people's: the phone knows that too, this is the second look.
  if (!p.people.some((e) => e.number === number)) return null;
  const atMs = typeof event.at === 'number' ? event.at : Date.parse(event.at);
  const at = Number.isFinite(atMs) ? new Date(atMs).toISOString() : nowIso();
  const base = { kind, id: `${device.id}/${id}`, number, at, device: device.id, ...(event.history ? { history: true } : {}) };
  if (kind === 'sms') {
    if (event.direction !== 'in' && event.direction !== 'out') return null;
    const text = String(event.text ?? '');
    // A text the phone sent for LiferOS: which one (LiferOS put it on the timeline when the phone said it went).
    const outbox = typeof event.outbox === 'string' && p.outbox.some((i) => i.id === event.outbox) ? { outbox: event.outbox } : {};
    return { ...base, direction: event.direction, text: text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text, ...outbox };
  }
  if (kind === 'call') {
    if (!['in', 'out', 'missed', 'declined'].includes(event.direction)) return null;
    return { ...base, direction: event.direction, seconds: Math.max(0, Math.min(86_400, Math.round(Number(event.seconds) || 0))) };
  }
  if (kind === 'call-notes') {
    const notes = String(event.notes ?? '').trim();
    return notes ? { ...base, notes: notes.slice(0, TEXT_LIMIT) } : null;
  }
  return null;
}

/** A text to send from the person's phone: waits until a phone of theirs takes it. */
/** A text written in the online account keeps its own id here (`ptext-…`), so the phone sends it once whichever way it comes. */
const ONLINE_TEXT_ID = /^ptext-[A-Za-z0-9_-]{6,40}$/;

function queueText(p, person, number, text, givenId) {
  const onlineId = typeof givenId === 'string' && ONLINE_TEXT_ID.test(givenId) ? givenId : null;
  const had = onlineId && p.outbox.find((i) => i.id === onlineId);
  if (had) return had;
  if (!number || !text) throw plain('There’s nothing to send.');
  if (text.length > 2000) throw plain('That’s too long for a text.');
  if (!p.people.some((e) => e.number === number)) throw plain('Your phone only texts people in your CRM from LiferOS.', 403);
  if (!devices().some((d) => d.person === person)) throw plain('No phone is set up with LiferCompanion yet. Set one up in Settings → Phone.', 409);
  const minuteAgo = Date.now() - 60_000;
  p.sendTimes = p.sendTimes.filter((t) => t > minuteAgo);
  if (p.sendTimes.length >= SENDS_PER_MINUTE) throw plain('That’s a lot of texts in a minute. Wait a moment.', 429);
  p.sendTimes.push(Date.now());
  const item = { id: onlineId ?? `out-${crypto.randomBytes(9).toString('base64url')}`, number, text, status: 'waiting', createdAt: nowIso() };
  p.outbox.push(item);
  save(p);
  phoneChanged(p);
  changed(p);
  return item;
}

let refs = 0;

function takeEvents(device, p, events) {
  let kept = 0;
  for (const event of Array.isArray(events) ? events.slice(0, 500) : []) {
    // A report on a text LiferOS asked it to send.
    if (event?.kind === 'sent') {
      const item = p.outbox.find((i) => i.id === event.id);
      if (item && (item.status === 'sending' || item.status === 'waiting' || item.status === 'unknown')) {
        Object.assign(item, { status: event.ok ? 'sent' : 'failed', at: nowIso(), ...(event.ok ? {} : { error: String(event.error ?? 'The phone couldn’t send it.').slice(0, 200) }) });
        kept += 1;
      }
      continue;
    }
    const item = itemOf(device, p, event);
    if (!item) continue;
    // The same text or call once; notes on a call can change (the last ones win).
    if (item.kind !== 'call-notes' && p.inbox.some((i) => i.kind === item.kind && i.id === item.id)) continue;
    p.inbox.push({ ...item, ref: `${Date.now().toString(36)}-${(refs += 1)}` });
    kept += 1;
  }
  if (p.inbox.length > INBOX_LIMIT) p.inbox.splice(0, p.inbox.length - INBOX_LIMIT);
  return kept;
}

/** What the phone is told each time: CRM people, texts for it to send, and the newest Relay. */
function forPhone(device, p) {
  tidyOutbox(p);
  // The most recently seen phone sends what's waiting.
  const mine = devices()
    .filter((d) => d.person === p.person)
    .sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)))[0];
  const outbox = [];
  for (const item of p.outbox) {
    if (item.status === 'waiting' && mine?.id === device.id) Object.assign(item, { status: 'sending', device: device.id, handedAt: nowIso() });
    if (item.status === 'sending' && item.device === device.id) outbox.push({ id: item.id, number: item.number, text: item.text });
  }
  // What's new in chat, and requests waiting for the person, each once per phone (a phone whose chat, or whose
  // notifications, are off isn't told).
  const cut = Date.now() - NOTICE_KEEP_MS;
  const notes = [];
  const may = accessOf(device);
  for (const n of p.notices) {
    if (n.added < cut || n.delivered.includes(device.id)) continue;
    if (!(n.kind === 'approval' || n.kind === 'approval-done' ? may.notifications : n.kind === 'game' ? may.games : may.chat)) continue;
    n.delivered.push(device.id);
    notes.push({ id: n.id, key: n.key, kind: n.kind, ref: n.ref, ...(n.companyId ? { companyId: n.companyId } : {}), title: n.title, text: n.text, ...(n.yes ? { yes: n.yes, no: n.no } : {}), at: n.at });
  }
  const apk = apkForPhone(device);
  // Mailboxes the person sent this phone (Settings → Phone): once, then forgotten here.
  const gift = state.mailboxGifts.get(device.id);
  if (gift) state.mailboxGifts.delete(device.id);
  const mailboxes = gift && gift.until > Date.now() && accessOf(device).mail ? gift.list : null;
  return { ok: true, seq: p.phoneSeq, people: p.people, peopleKnown: p.peopleKnown, outbox, hosts: phoneHosts(device), access: accessOf(device), ...(notes.length ? { notes } : {}), ...(apk ? { apk } : {}), ...(mailboxes ? { mailboxes } : {}) };
}

/**
 * One request from the phone, sealed: `{ code, iv, data }` to pair, `{ device, iv, data }` after.
 * Answers { status, json } where json is sealed for the phone (or a plain error it can show). `local` is the
 * address of this computer the request came in on (the home network's, or Tailscale's).
 */
export async function handlePhone(envelope, { local } = {}) {
  try {
    if (envelope?.code) {
      const code = String(envelope.code).toUpperCase();
      const pairing = state.pairings.get(code);
      if (!pairing || Date.parse(pairing.expires) < Date.now()) return { status: 410, json: { error: 'This code ran out. Make a new one in LiferOS (Settings → Phone → LiferCompanion).' } };
      const key = Buffer.from(pairing.key, 'base64url');
      let payload;
      try {
        payload = unseal(key, envelope.iv, envelope.data);
      } catch {
        return { status: 401, json: { error: 'This link doesn’t belong to that code. Scan the code in LiferOS again.' } };
      }
      if (payload.action !== 'pair' || !freshEnough(code, payload)) return { status: 401, json: { error: 'Check that the phone’s clock is right, then try again.' } };
      state.pairings.delete(code);
      const device = {
        id: `dev-${crypto.randomBytes(9).toString('base64url')}`,
        person: pairing.person,
        name: String(payload.name ?? 'Phone').slice(0, 80),
        model: String(payload.model ?? '').slice(0, 80),
        android: String(payload.android ?? '').slice(0, 20),
        app: payload.app ?? null,
        key: pairing.key,
        pairedAt: nowIso(),
        lastSeen: nowIso(),
        permissions: {},
      };
      noteWay(device, local);
      devices().push(device);
      saveDevices();
      const p = personOf(pairing.person);
      changed(p);
      return { status: 200, json: seal(key, { ok: true, device: device.id, ...forPhone(device, p) }) };
    }
    const device = devices().find((d) => d.id === envelope?.device);
    if (!device) return { status: 401, json: { error: 'LiferOS doesn’t know this phone any more. Set it up again from Settings → Phone → LiferCompanion.' } };
    const key = Buffer.from(device.key, 'base64url');
    let payload;
    try {
      payload = unseal(key, envelope.iv, envelope.data);
    } catch {
      return { status: 401, json: { error: 'LiferOS couldn’t read that. Set the phone up again from Settings → Phone → LiferCompanion.' } };
    }
    if (!freshEnough(device.id, payload)) return { status: 401, json: { error: 'Check that the phone’s clock is right, then try again.' } };
    const p = personOf(device.person);
    device.lastSeen = nowIso();
    noteWay(device, local);
    if (payload.permissions && typeof payload.permissions === 'object') device.permissions = Object.fromEntries(Object.entries(payload.permissions).map(([k, v]) => [k, Boolean(v)]));
    if (payload.app && typeof payload.app === 'object') device.app = { versionCode: Number(payload.app.versionCode) || 0, versionName: String(payload.app.versionName ?? '').slice(0, 40) };
    if (payload.update && typeof payload.update === 'object') device.update = updateReport(payload.update);
    device.problem = payload.problem ? String(payload.problem).slice(0, 200) : undefined;
    let touched = false;
    switch (payload.action) {
      case 'sync':
        touched = takeEvents(device, p, payload.events) > 0;
        break;
      case 'wait': {
        const since = Number(payload.since) || 0;
        await waitOn(p.phoneWaiters, () => p.phoneSeq > since || !devices().includes(device), PHONE_WAIT_MS);
        if (!devices().includes(device)) return { status: 401, json: { error: 'This phone was taken off LiferOS. Set it up again from Settings → Phone → LiferCompanion.' } };
        break;
      }
      case 'ask': {
        // The companion's screens: answered by the person's LiferOS window, not with the phone's usual answer.
        saveDevices();
        changed(p);
        return { status: 200, json: seal(key, await askWindow(device, p, payload)) };
      }
      case 'leave': {
        // Disconnected in Relay: LiferOS forgets the phone too; texts it hadn't sent go back to waiting.
        const list = devices();
        list.splice(list.indexOf(device), 1);
        saveDevices();
        for (const item of p.outbox) if (item.device === device.id && item.status === 'sending') Object.assign(item, { status: 'waiting', device: undefined, handedAt: undefined });
        save(p);
        phoneChanged(p);
        changed(p);
        return { status: 200, json: seal(key, { ok: true }) };
      }
      default:
        return { status: 400, json: seal(key, { error: 'LiferOS doesn’t know that request.' }) };
    }
    saveDevices();
    const reply = forPhone(device, p);
    save(p);
    // The page hears about new texts and calls, and about the phone itself (last in touch, what it may do).
    if (touched || payload.action === 'sync') changed(p);
    return { status: 200, json: seal(key, reply) };
  } catch (error) {
    return { status: 500, json: { error: `LiferOS couldn’t take that: ${error?.message ?? error}` } };
  }
}

// ---- The setup page the phone's browser opens ----------------------------------------------------

const PAGE_HEAD = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>
  :root { --bg: #f5f5f7; --card: #ffffff; --text: #1d1d1f; --muted: #6e6e73; --accent: #5856d6; --line: rgba(0,0,0,0.08); }
  @media (prefers-color-scheme: dark) { :root { --bg: #000000; --card: #1c1c1e; --text: #f5f5f7; --muted: #98989d; --accent: #5e5ce6; --line: rgba(255,255,255,0.08); } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 -apple-system, system-ui, 'Segoe UI', Roboto, sans-serif; }
  main { max-width: 520px; margin: 0 auto; padding: 32px 16px 48px; }
  h1 { margin: 0 0 4px; font-size: 28px; letter-spacing: -0.02em; }
  .sub { margin: 0 0 24px; color: var(--muted); }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; counter-reset: step; }
  li { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 16px; counter-increment: step; }
  li::before { content: counter(step); display: inline-grid; place-items: center; width: 24px; height: 24px; margin-right: 8px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 13px; font-weight: 700; }
  li strong { font-size: 17px; }
  li p { margin: 8px 0 0; color: var(--muted); font-size: 15px; }
  .button { display: block; margin-top: 12px; padding: 12px; border-radius: 12px; background: var(--accent); color: #fff; text-align: center; font-weight: 600; text-decoration: none; }
  .note { margin: 20px 4px 0; color: var(--muted); font-size: 14px; }
  .problem { margin: 0 0 16px; padding: 12px 16px; border-radius: 12px; background: rgba(255,59,48,0.12); color: #ff3b30; }
</style>`;

/** The page the code opens on the phone: download LiferCompanion, then open it with the key (which never leaves the phone). */
export function setupPage() {
  return `<!doctype html>
<html lang="en">
<head>
${PAGE_HEAD}
<title>LiferCompanion</title>
</head>
<body>
<main>
  <h1>LiferCompanion</h1>
  <p class="sub">LiferOS on <span id="who">your</span> phone: your day, your Temple, and your texts and calls with the people in your CRM.</p>
  <p id="problem" class="problem" hidden>This link has lost its code. Scan the code in LiferOS again (Settings → Phone → LiferCompanion).</p>
  <ol>
    <li><strong>Download LiferCompanion</strong> and install it.
      <p id="install">Android asks once to allow installing apps from your browser: allow it.</p>
      <a class="button" id="download" href="/relay/LiferCompanion.apk" download="LiferCompanion.apk">Download LiferCompanion</a></li>
    <li><strong>Open LiferCompanion</strong> to connect it to LiferOS.
      <p>It shows what it needs next.</p>
      <a class="button" id="open" href="#">Open LiferCompanion</a></li>
    <li><strong>Allow what it asks for.</strong>
      <p>On Android 15 and later, texts need one more step: App info → ⋮ (or More) → Allow restricted settings, then Permissions → SMS → Allow.</p></li>
  </ol>
  <p class="note">Your phone reaches your computer on the same Wi-Fi, and from anywhere with Tailscale on both. Everything between them is sealed with this phone’s own key; only texts and calls with people in your CRM go to LiferOS.</p>
</main>
<script>
  var hash = new URLSearchParams(location.hash.slice(1));
  var k = hash.get('k'), c = hash.get('c'), h = hash.get('h'), a = hash.get('a'), n = hash.get('n');
  if (n) document.getElementById('who').textContent = n + '’s';
  if (!k || !c || !h) {
    document.getElementById('problem').hidden = false;
    document.getElementById('open').remove();
  } else {
    var query = new URLSearchParams({ k: k, c: c, h: h });
    if (a) query.set('a', a);
    if (n) query.set('n', n);
    document.getElementById('open').href = 'intent://pair?' + query.toString() + '#Intent;scheme=liferos-relay;package=app.liferos.relay;end';
  }
  // Which LiferCompanion this computer hands out (or that it hasn't been built yet).
  fetch('/relay/version').then(function (r) { return r.ok ? r.json() : null; }).then(function (info) {
    if (info) document.getElementById('install').textContent = 'Version ' + info.versionName + '. Android asks once to allow installing apps from your browser: allow it.';
    else {
      document.getElementById('install').textContent = 'LiferCompanion hasn’t been built on your computer yet. In LiferOS: Settings → Phone → LiferCompanion → Build LiferCompanion, then reload this page.';
      document.getElementById('download').remove();
    }
  }).catch(function () {});
</script>
</body>
</html>`;
}

/**
 * Installing the newest LiferCompanion by hand, over the one on the phone (Settings → Phone → Install by hand):
 * for a Relay too old to update itself. Its connection to LiferOS stays, because an update keeps the app's data.
 */
export function updatePage() {
  return `<!doctype html>
<html lang="en">
<head>
${PAGE_HEAD}
<title>Update LiferCompanion</title>
</head>
<body>
<main>
  <h1>Update LiferCompanion</h1>
  <p class="sub">The newest LiferCompanion (it was called Relay) from LiferOS on your computer, installed over the one on this phone. It stays connected to LiferOS.</p>
  <ol>
    <li><strong>Download LiferCompanion</strong>
      <p id="install">The newest one from your computer.</p>
      <a class="button" id="download" href="/relay/LiferCompanion.apk" download="LiferCompanion.apk">Download LiferCompanion</a></li>
    <li><strong>Install it over this one.</strong>
      <p>Open the download and tap Update when Android asks. If Android first asks to allow installing apps from your browser, allow it.</p></li>
    <li><strong>Open LiferCompanion.</strong>
      <p>Its version is at the bottom of its page. From now on it updates itself: it says when a newer one is ready, and Update installs it.</p></li>
  </ol>
  <p class="note">Your phone reaches your computer on the same Wi-Fi, or with Tailscale on both.</p>
</main>
<script>
  fetch('/relay/version').then(function (r) { return r.ok ? r.json() : null; }).then(function (info) {
    if (info) document.getElementById('install').textContent = 'Version ' + info.versionName + ' from your computer.';
    else {
      document.getElementById('install').textContent = 'LiferCompanion hasn’t been built on your computer yet. In LiferOS: Settings → Phone → LiferCompanion → Build LiferCompanion, then reload this page.';
      document.getElementById('download').remove();
    }
  }).catch(function () {});
</script>
</body>
</html>`;
}
