// LiferOS's WhatsApp connector, in the desktop suite (served by vite-plugins/whatsapp.mjs).
//
// Each person links their own WhatsApp the way WhatsApp Desktop is linked ("Linked devices" on the
// phone), and it stays connected while LiferOS runs on this computer. Only conversations with people
// in their CRM are kept: LiferOS (the page) says which numbers those are, and everything else (other
// chats, groups, channels, status updates) is dropped the moment it arrives and never written down.
// What's kept waits in ~/.liferos/whatsapp/<person>/ until LiferOS has put it on the CRM timelines.
// A work number can also keep messages from numbers that aren't in the CRM yet, so they can be added.
// Files in those messages (photos, documents, voice messages…) stay on WhatsApp until one is opened
// in LiferOS: then it's fetched (WhatsApp asks the phone for it again when its copy has gone) and
// kept in media/ on this computer, the oldest opened going first past 1 GB. Files sent from LiferOS
// are kept there too.
//
// Built on Baileys (MIT; its libsignal dependency is GPL-3.0, installed from npm, never copied in).

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import makeWASocket, {
  BufferJSON,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  isHostedLidUser,
  isHostedPnUser,
  isLidUser,
  isPnUser,
  jidDecode,
  makeCacheableSignalKeyStore,
  normalizeMessageContent,
  toNumber,
  useMultiFileAuthState,
  WAMessageStubType,
} from 'baileys';
import QRCode from 'qrcode';

// LIFEROS_WHATSAPP_DIR: somewhere else (tests).
export const DATA_DIR = process.env.LIFEROS_WHATSAPP_DIR || path.join(os.homedir(), '.liferos', 'whatsapp');
const LOG_FILE = path.join(DATA_DIR, 'whatsapp.log');

/** The most of a message's text that's kept (the same as an email's on a timeline). */
const TEXT_LIMIT = 5000;
/** Waiting to go on the CRM timelines: at most this many messages per person. */
const INBOX_LIMIT = 2000;
/** A work number's messages from numbers not in the CRM: at most this many, for at most 30 days. */
const STRANGERS_LIMIT = 300;
const STRANGERS_MS = 30 * 24 * 60 * 60_000;
/** Linking brings WhatsApp's recent history: messages with CRM people from the last 30 days are kept, at most 30 each. */
const HISTORY_MS = 30 * 24 * 60 * 60_000;
const HISTORY_PER_NUMBER = 30;
/** History that came before LiferOS said who's in the CRM waits this long for it, then is dropped. */
const HISTORY_WAIT_MS = 2 * 60_000;
/** No bulk sending (WhatsApp bans numbers for it): at most this many messages a minute per person. */
const SENDS_PER_MINUTE = 20;
const SEND_TEXT_LIMIT = 4096;
/** A file bigger than this is opened (or sent) with WhatsApp on the phone, not through LiferOS. */
const FILE_LIMIT = 100 * 1024 * 1024;
/** Photos and videos up to these sizes go as photos and videos; bigger ones go as documents. */
const PHOTO_LIMIT = 16 * 1024 * 1024;
const VIDEO_LIMIT = 64 * 1024 * 1024;
/** Files kept on this computer for opening in LiferOS: at most this much per person (the longest unopened go first). */
const MEDIA_CACHE_BYTES = 1024 * 1024 * 1024;
/** What LiferOS remembers about files it can fetch: at most this many per person. */
const MEDIA_INDEX_LIMIT = 5000;
/** GIFs are sent from GIPHY (or Tenor) only, and at most this big. */
const GIF_BYTES = 15 * 1024 * 1024;
const GIF_HOSTS = /(^|\.)(giphy\.com|tenor\.com)$/i;
/** Waiting again after a dropped connection: 2 s, 5 s, … up to 5 minutes. */
const RETRY_SECONDS = [2, 5, 15, 30, 60, 120, 300];
/** A watch (long poll) answers at the latest after this long, so the page can ask again. */
export const WATCH_MS = 25_000;

// ---- Small helpers --------------------------------------------------------------------

const nowIso = () => new Date().toISOString();

/** A plain sentence for the page (errors made with it are shown as they are). */
function plain(message, status = 400) {
  return Object.assign(new Error(message), { plain: true, status });
}

/** The number in a WhatsApp id, digits only ("4512345678@s.whatsapp.net" → "4512345678"). */
const digitsOf = (jid) => jidDecode(jid)?.user?.replace(/\D/g, '') || null;
const isPersonJid = (jid) => isPnUser(jid) || isHostedPnUser(jid);
const isPrivateIdJid = (jid) => isLidUser(jid) || isHostedLidUser(jid);

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  // On the disk before it takes the old one's place: a computer that stops mid-save can otherwise leave only zeros.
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
 * Baileys' log, kept short and without anyone's number or messages: only its own sentence is
 * written (never the details it attaches), with long digit runs blanked out.
 */
function writeLog(level, msg) {
  if (typeof msg !== 'string' || !msg) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 512 * 1024) fs.renameSync(LOG_FILE, `${LOG_FILE}.old`);
    fs.appendFileSync(LOG_FILE, `${nowIso()} ${level} ${msg.replace(/\d{6,}/g, '[number]').slice(0, 300)}\n`);
  } catch {
    // no log, then
  }
}

const logger = {
  level: 'warn',
  child() {
    return logger;
  },
  trace() {},
  debug() {},
  info() {},
  warn(obj, msg) {
    writeLog('warn', msg ?? (typeof obj === 'string' ? obj : ''));
  },
  error(obj, msg) {
    writeLog('error', msg ?? (typeof obj === 'string' ? obj : ''));
  },
};

/** The WhatsApp Web version to connect as: today's (asked of web.whatsapp.com once), or the one Baileys knows. */
let webVersion = null;
async function currentVersion() {
  if (webVersion && Date.now() - webVersion.at < 12 * 60 * 60_000) return webVersion.version;
  const { version, isLatest } = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) });
  webVersion = { version, at: isLatest ? Date.now() : Date.now() - 11 * 60 * 60_000 };
  return version;
}

/**
 * A short fingerprint of a list (FNV-1a), so a LiferOS window can tell whether the list here is the
 * one its CRM would give. The page works it out the same way (src/lib/crm/phones.ts, listFingerprint).
 */
export function listFingerprint(values) {
  let h = 0x811c9dc5;
  const text = values.join('\n');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${values.length}`;
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

// ---- What a message says --------------------------------------------------------------

const duration = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/** What's in a message besides text, in words ("Photo", "Voice message (0:12)", "Document: offer.pdf"). */
function mediaOf(content) {
  if (content.imageMessage) return 'Photo';
  if (content.videoMessage) return content.videoMessage.gifPlayback ? 'GIF' : 'Video';
  if (content.ptvMessage) return 'Video message';
  if (content.audioMessage) return content.audioMessage.ptt ? `Voice message${content.audioMessage.seconds ? ` (${duration(content.audioMessage.seconds)})` : ''}` : 'Audio';
  if (content.documentMessage) return `Document${content.documentMessage.fileName ? `: ${content.documentMessage.fileName}` : ''}`;
  if (content.stickerMessage) return 'Sticker';
  if (content.locationMessage) return `Location${content.locationMessage.name ? `: ${content.locationMessage.name}` : ''}`;
  if (content.liveLocationMessage) return 'Live location';
  if (content.contactMessage) return `Contact card${content.contactMessage.displayName ? `: ${content.contactMessage.displayName}` : ''}`;
  if (content.contactsArrayMessage) return 'Contact cards';
  const poll = content.pollCreationMessage || content.pollCreationMessageV2 || content.pollCreationMessageV3;
  if (poll) return `Poll${poll.name ? `: ${poll.name}` : ''}`;
  if (content.eventMessage) return `Event${content.eventMessage.name ? `: ${content.eventMessage.name}` : ''}`;
  return null;
}

/** WhatsApp's kinds of files, as LiferOS names them. */
const FILE_KINDS = { imageMessage: 'image', videoMessage: 'video', ptvMessage: 'video', audioMessage: 'audio', documentMessage: 'document', stickerMessage: 'sticker' };
/** What's needed to fetch a file from WhatsApp again (its keys stay on this computer, never sent to the page). */
const FETCH_FIELDS = ['url', 'directPath', 'mediaKey', 'mimetype', 'fileLength', 'fileName', 'fileSha256', 'fileEncSha256', 'mediaKeyTimestamp', 'seconds', 'ptt', 'gifPlayback'];

const numberOf = (value) => (typeof value === 'number' ? value : value && typeof value.toNumber === 'function' ? value.toNumber() : Number(value) || 0);
const cleanType = (value) => (/^[\w.+-]+\/[\w.+-]+$/.test(String(value ?? '').split(';')[0].trim()) ? String(value).split(';')[0].trim().toLowerCase() : '');
const cleanName = (value) => String(value ?? '').replace(/[\u0000-\u001f\\/:*?"<>|]/g, '').trim().slice(0, 200);

/** A message's file, as the page is told about it (what it is, never its keys); null when it has none. */
function fileOf(content) {
  for (const [type, kind] of Object.entries(FILE_KINDS)) {
    const media = content?.[type];
    if (!media) continue;
    const size = numberOf(media.fileLength);
    const seconds = numberOf(media.seconds);
    const name = cleanName(media.fileName);
    const file = {
      kind: type === 'videoMessage' && media.gifPlayback ? 'gif' : type === 'audioMessage' && media.ptt ? 'voice' : kind,
      type: cleanType(media.mimetype) || (kind === 'image' ? 'image/jpeg' : kind === 'sticker' ? 'image/webp' : kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/ogg' : 'application/octet-stream'),
      ...(name ? { name } : {}),
      ...(size > 0 ? { size } : {}),
      ...(seconds > 0 ? { seconds } : {}),
    };
    return { field: type, file, fetch: Object.fromEntries(FETCH_FIELDS.filter((f) => media[f] !== undefined && media[f] !== null).map((f) => [f, media[f]])) };
  }
  return null;
}

/** A message's own words: its text, or a photo's, video's or document's caption. */
function textOf(content) {
  const text =
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    '';
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text;
}

/**
 * The other person's number in a one-to-one chat. WhatsApp names some people by a private id
 * instead of their number; then the number comes with the message, or from what WhatsApp has told
 * this link before (Baileys keeps that). A message you sent from your phone carries your own
 * number alongside, which isn't the chat's.
 */
async function chatNumber(session, sock, key) {
  const jid = key.remoteJid;
  if (isPersonJid(jid)) return digitsOf(jid);
  if (!isPrivateIdJid(jid)) return null;
  const alt = key.remoteJidAlt;
  if (alt && isPersonJid(alt)) {
    const number = digitsOf(alt);
    if (number && number !== session.me?.number) return number;
  }
  try {
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(jid);
    return pn ? digitsOf(pn) : null;
  } catch {
    return null;
  }
}

/**
 * A message as LiferOS keeps it, or null for anything that isn't one-to-one conversation (groups,
 * channels, status updates, reactions and WhatsApp's own housekeeping).
 */
async function itemOf(session, sock, message, extra = {}) {
  const key = message?.key;
  const jid = key?.remoteJid;
  if (!jid || !key.id || !message.message) return null;
  if (!isPersonJid(jid) && !isPrivateIdJid(jid)) return null;
  const content = normalizeMessageContent(message.message);
  if (!content || content.protocolMessage || content.reactionMessage) return null;
  const text = textOf(content);
  const media = mediaOf(content);
  if (!text && !media) return null;
  const number = await chatNumber(session, sock, key);
  if (!number) return null;
  const seconds = toNumber(message.messageTimestamp) || Math.floor(Date.now() / 1000);
  // A view-once photo or video can only be seen on the phone.
  const found = viewOnce(message.message) ? null : fileOf(content);
  const item = {
    id: key.id,
    number,
    direction: key.fromMe ? 'out' : 'in',
    at: new Date(seconds * 1000).toISOString(),
    ...(text ? { text } : {}),
    ...(media ? { media } : {}),
    ...(found ? { file: found.file } : {}),
    ...(!key.fromMe && message.pushName ? { name: String(message.pushName).slice(0, 80) } : {}),
    // A GIF sent from LiferOS: how it shows on the timeline, when WhatsApp sends it back.
    ...(key.fromMe && session.sentGifs.has(key.id) ? { gif: session.sentGifs.get(key.id) } : {}),
    ...extra,
  };
  if (found) {
    // `field`: which kind of WhatsApp message holds it (imageMessage…); `type`: the file's own type.
    const held = { key: { remoteJid: key.remoteJid, id: key.id, fromMe: Boolean(key.fromMe), ...(key.participant ? { participant: key.participant } : {}) }, field: found.field, content: found.fetch, number, at: item.at, ...found.file };
    Object.defineProperty(item, 'held', { value: held, enumerable: false });
  }
  return item;
}

const viewOnce = (message) => Boolean(message?.viewOnceMessage || message?.viewOnceMessageV2 || message?.viewOnceMessageV2Extension);

// ---- Sessions ---------------------------------------------------------------------------

/**
 * Kept on globalThis so that when the dev server restarts in place (it reloads this module), the
 * new copy can close the old copy's connections before opening its own.
 */
const registry = (globalThis.__liferosWhatsApp ??= { sessions: new Map(), generation: 0 });
let port = null;
// Tests hand in a stand-in for WhatsApp.
let makeSocket = makeWASocket;
// The generation this copy of the module started (see startWhatsApp); null until it starts.
let started = null;
// Tests hand in a stand-in for fetching files from WhatsApp too.
let downloadMedia = downloadMediaMessage;

// What's waiting is written down when the process ends (once per process, whichever copy of this module is current).
if (!registry.exitHook) {
  registry.exitHook = true;
  process.on('exit', () => registry.flushAll?.());
}

const personKey = (person) => (typeof person === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(person) ? person : null);

function folderOf(person) {
  return path.join(DATA_DIR, person);
}

function sessionFor(person) {
  let session = registry.sessions.get(person);
  if (session) return session;
  const dir = folderOf(person);
  const settings = readJson(path.join(dir, 'settings.json'), {});
  session = {
    person,
    dir,
    authDir: path.join(dir, 'auth'),
    state: fs.existsSync(path.join(dir, 'auth', 'creds.json')) ? 'connecting' : 'unlinked',
    stateAt: Date.now(),
    qr: null,
    me: settings.me ?? null,
    problem: null,
    since: null,
    mode: settings.mode === 'work' ? 'work' : 'personal',
    allow: new Set(Array.isArray(settings.allow) ? settings.allow : []),
    allowReady: Array.isArray(settings.allow),
    inbox: readJson(path.join(dir, 'inbox.json'), []),
    strangers: readJson(path.join(dir, 'strangers.json'), []),
    heldHistory: [],
    sock: null,
    stopping: false,
    retries: 0,
    retryTimer: null,
    // Counts changes; starts from the clock so it keeps going up when LiferOS restarts (pages watching notice at once).
    seq: Date.now(),
    waiters: new Set(),
    sent: new Map(),
    sentGifs: new Map(),
    media: readMediaIndex(dir),
    sendTimes: [],
    onWhatsApp: new Map(),
    generation: registry.generation,
  };
  registry.sessions.set(person, session);
  return session;
}

/** Something changed: whoever is watching hears about it. */
function changed(session) {
  session.seq += 1;
  for (const wake of session.waiters) wake();
  session.waiters.clear();
}

function saveSettings(session) {
  if (!fs.existsSync(session.dir)) return;
  writeJson(path.join(session.dir, 'settings.json'), { mode: session.mode, allow: [...session.allow], me: session.me });
}

let saveTimers = new Map();
/** Writes the inbox and strangers a moment after they change (several messages at once are one write). */
function saveLists(session) {
  if (saveTimers.has(session.person)) return;
  saveTimers.set(
    session.person,
    setTimeout(() => {
      saveTimers.delete(session.person);
      if (!fs.existsSync(session.dir)) return;
      writeJson(path.join(session.dir, 'inbox.json'), session.inbox);
      writeJson(path.join(session.dir, 'strangers.json'), session.strangers);
    }, 300),
  );
}

function flushLists(session) {
  const timer = saveTimers.get(session.person);
  if (!timer) return;
  clearTimeout(timer);
  saveTimers.delete(session.person);
  if (!fs.existsSync(session.dir)) return;
  writeJson(path.join(session.dir, 'inbox.json'), session.inbox);
  writeJson(path.join(session.dir, 'strangers.json'), session.strangers);
}

function setState(session, state, extra = {}) {
  session.state = state;
  session.stateAt = Date.now();
  Object.assign(session, extra);
  changed(session);
}

/**
 * A connection that says "connecting" but has nothing connecting (it was closed under it) is
 * started again: checked whenever a page asks, so it never stays stuck.
 */
function healStuck(session) {
  if (started === null || started !== registry.generation || registry.sessions.get(session.person) !== session || process.env.LIFEROS_WHATSAPP_OFF === '1') return;
  if (session.state !== 'connecting' || session.sock || session.connecting || Date.now() - (session.stateAt ?? 0) < 30_000) return;
  if (!fs.existsSync(path.join(session.authDir, 'creds.json'))) return;
  writeLog('warn', 'a connection was stuck connecting; starting it again');
  session.stopping = false;
  void connect(session);
}

// One LiferOS on this computer runs a person's WhatsApp at a time (two would keep pushing each other off).
const lockFile = (session) => path.join(session.dir, 'lock.json');

function takeLock(session) {
  const lock = readJson(lockFile(session), null);
  if (lock && lock.pid !== process.pid && isAlive(lock.pid)) {
    session.elsewhere = lock.port ?? null;
    return false;
  }
  writeJson(lockFile(session), { pid: process.pid, port, at: nowIso() });
  return true;
}

function releaseLock(session) {
  const lock = readJson(lockFile(session), null);
  if (lock?.pid === process.pid) fs.rmSync(lockFile(session), { force: true });
}

/** What the page is told: the connection, the code to scan, and how much is waiting. */
export function statusOf(session) {
  return {
    state: session.state,
    ...(session.qr ? { qr: session.qr } : {}),
    ...(session.me ? { me: session.me } : {}),
    ...(session.problem ? { problem: session.problem } : {}),
    ...(session.since ? { since: session.since } : {}),
    ...(session.state === 'elsewhere' && session.elsewhere ? { elsewhere: session.elsewhere } : {}),
    mode: session.mode,
    pending: session.inbox.length,
    strangers: session.strangers.length,
    allowKnown: session.allowReady,
    ...(session.allowReady ? { allowFingerprint: listFingerprint([...session.allow].sort()) } : {}),
  };
}

// ---- Keeping what arrives -----------------------------------------------------------------

const kindOf = (item) => (item.removed ? 'removed' : item.edited ? 'edited' : 'message');
let refs = 0;

/** Puts a message where it belongs: waiting for the CRM, with the strangers (work numbers), or nowhere. */
function keep(session, item) {
  if (!item?.number) return false;
  if (session.allow.has(item.number)) {
    // The same message twice is one (an edit can come more than once: each is kept, the last one wins).
    if (kindOf(item) !== 'edited' && session.inbox.some((i) => i.id === item.id && i.number === item.number && kindOf(i) === kindOf(item))) return false;
    // Its own reference, so the page can say exactly what it has dealt with.
    session.inbox.push({ ...item, ref: `${Date.now().toString(36)}-${(refs += 1)}` });
    if (session.inbox.length > INBOX_LIMIT) session.inbox.splice(0, session.inbox.length - INBOX_LIMIT);
    rememberMedia(session, item);
    saveLists(session);
    return true;
  }
  if (session.mode === 'work' && !item.history && !item.removed && !item.edited) {
    if (session.strangers.some((i) => i.id === item.id)) return false;
    const cutoff = Date.now() - STRANGERS_MS;
    session.strangers = [...session.strangers.filter((i) => Date.parse(i.at) > cutoff), item].slice(-STRANGERS_LIMIT);
    rememberMedia(session, item);
    saveLists(session);
    return true;
  }
  return false;
}

// ---- Files ------------------------------------------------------------------------------------

function readMediaIndex(dir) {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(dir, 'media.json'), 'utf8'), BufferJSON.reviver)));
  } catch {
    return new Map();
  }
}

const mediaTimers = new Map();
/** Writes the files' index a moment after it changes. */
function saveMedia(session) {
  if (mediaTimers.has(session.person)) return;
  mediaTimers.set(
    session.person,
    setTimeout(() => {
      mediaTimers.delete(session.person);
      if (!fs.existsSync(session.dir)) return;
      const file = path.join(session.dir, 'media.json');
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(session.media), BufferJSON.replacer));
      fs.renameSync(temp, file);
    }, 500),
  );
}

/** A kept message with a file: LiferOS remembers how to fetch the file when it's opened. */
function rememberMedia(session, item) {
  if (!item?.held) return;
  session.media.delete(item.id);
  session.media.set(item.id, item.held);
  while (session.media.size > MEDIA_INDEX_LIMIT) session.media.delete(session.media.keys().next().value);
  saveMedia(session);
}

const EXTENSIONS = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/3gpp': '.3gp',
  'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/aac': '.aac', 'audio/amr': '.amr', 'application/pdf': '.pdf', 'text/plain': '.txt',
};
const extensionOf = (entry) => EXTENSIONS[entry.type] ?? (/\.[a-z0-9]{1,6}$/i.exec(entry.name ?? '')?.[0].toLowerCase() || '.bin');
const mediaPath = (session, id, entry) => path.join(session.dir, 'media', `${crypto.createHash('sha1').update(String(id)).digest('hex')}${extensionOf(entry)}`);

/** The name a file is downloaded under: its own, or what it is and when it came. */
export function fileNameOf(entry) {
  if (entry.name) return entry.name;
  const what = { image: 'Photo', sticker: 'Sticker', video: 'Video', gif: 'GIF', voice: 'Voice message', audio: 'Audio', document: 'Document' }[entry.kind] ?? 'File';
  return `WhatsApp ${what} ${String(entry.at ?? '').slice(0, 10)}${extensionOf(entry)}`;
}

/** A message deleted for everyone: its file goes from this computer too. */
function forgetMedia(session, id) {
  const entry = session.media.get(id);
  if (!entry) return;
  fs.rmSync(mediaPath(session, id, entry), { force: true });
  session.media.delete(id);
  saveMedia(session);
}

/** Past 1 GB, the files opened longest ago go (they can be fetched again from WhatsApp while the phone has them). */
function trimMedia(session) {
  const dir = path.join(session.dir, 'media');
  let files;
  try {
    files = fs.readdirSync(dir).map((name) => {
      const file = path.join(dir, name);
      const stat = fs.statSync(file);
      return { file, size: stat.size, at: stat.mtimeMs };
    });
  } catch {
    return;
  }
  let total = files.reduce((sum, f) => sum + f.size, 0);
  if (total <= MEDIA_CACHE_BYTES) return;
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= MEDIA_CACHE_BYTES * 0.9) break;
    fs.rmSync(f.file, { force: true });
    total -= f.size;
  }
}

function keepFile(session, file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, data);
  fs.renameSync(temp, file);
  trimMedia(session);
}

const fetching = new Map();

/**
 * A message's file on this computer, fetched from WhatsApp the first time it's opened. Answers
 * where it is and what it is.
 */
export async function mediaFileOf(person, id) {
  const key = personKey(person);
  if (!key) throw plain('Which person this is for wasn’t said.');
  const session = sessionFor(key);
  const entry = session.media.get(String(id ?? ''));
  if (!entry) throw plain('LiferOS doesn’t have this file. Open it in WhatsApp on your phone.', 404);
  const file = mediaPath(session, id, entry);
  if (fs.existsSync(file)) {
    const now = new Date();
    fs.utimesSync(file, now, now);
    return { file, entry };
  }
  if ((entry.size ?? 0) > FILE_LIMIT) throw plain('This file is too big to open in LiferOS. Open it in WhatsApp on your phone.', 413);
  let pending = fetching.get(file);
  if (!pending) {
    pending = fetchMedia(session, entry, file).finally(() => fetching.delete(file));
    fetching.set(file, pending);
  }
  await pending;
  return { file, entry };
}

async function fetchMedia(session, entry, file) {
  const sock = session.sock;
  if (!sock || session.state !== 'open') throw plain('WhatsApp isn’t connected right now, so the file can’t be fetched. Check Settings → Phone.', 409);
  let data;
  try {
    // When WhatsApp's own copy has gone, it asks the phone to send the file again.
    data = await downloadMedia({ key: entry.key, message: { [entry.field]: entry.content } }, 'buffer', {}, { logger, reuploadRequest: (message) => sock.updateMediaMessage(message) });
  } catch (error) {
    writeLog('warn', `couldn't fetch a file: ${error?.message ?? error}`);
    throw plain('The file couldn’t be fetched from WhatsApp. It may no longer be on your phone.', 410);
  }
  if (!data?.length) throw plain('The file came back empty from WhatsApp.', 410);
  if (data.length > FILE_LIMIT) throw plain('This file is too big to open in LiferOS. Open it in WhatsApp on your phone.', 413);
  keepFile(session, file, data);
}

/** A file to send: its kind of WhatsApp message (photos and videos within WhatsApp's sizes, everything else as a document). */
function contentFor(data, type, name, words) {
  const caption = words ? { caption: words } : {};
  if (/^image\/(jpeg|png|webp)$/.test(type) && data.length <= PHOTO_LIMIT) return { image: data, mimetype: type, ...caption };
  if (type === 'video/mp4' && data.length <= VIDEO_LIMIT) return { video: data, mimetype: type, ...caption };
  if (/^audio\/(ogg|mpeg|mp4|aac|amr)$/.test(type)) return { audio: data, mimetype: type };
  return { document: data, mimetype: type || 'application/octet-stream', fileName: name || 'file', ...caption };
}

/** Sends a file (with the words as its caption): photos, videos and voice notes as WhatsApp sends them, anything else as a document. */
async function sendFile(session, number, upload) {
  const sock = session.sock;
  if (!sock || session.state !== 'open') throw plain('WhatsApp isn’t connected right now. Check Settings → Phone.', 409);
  if (!session.allow.has(number)) throw plain('LiferOS only sends WhatsApp messages to people in your CRM.', 403);
  const data = upload.data;
  if (!data?.length) throw plain('The file is empty.');
  if (data.length > FILE_LIMIT) throw plain('That file is too big to send through LiferOS (100 MB at most). Send it with WhatsApp on your phone.', 413);
  const words = String(upload.caption ?? '').trim();
  if (words.length > SEND_TEXT_LIMIT) throw plain('That’s too long for one WhatsApp message.');
  const minuteAgo = Date.now() - 60_000;
  session.sendTimes = session.sendTimes.filter((t) => t > minuteAgo);
  if (session.sendTimes.length >= SENDS_PER_MINUTE) throw plain('That’s a lot of messages in a minute. Wait a moment: WhatsApp blocks numbers that send in bulk.', 429);
  const jid = `${number}@s.whatsapp.net`;
  if (!session.onWhatsApp.has(number)) {
    const found = await sock.onWhatsApp(number).catch(() => null);
    if (found) session.onWhatsApp.set(number, found.some((r) => r.exists));
  }
  if (session.onWhatsApp.get(number) === false) throw plain('That number isn’t on WhatsApp.', 404);
  const content = contentFor(data, cleanType(upload.type), cleanName(upload.name), words);
  session.sendTimes.push(Date.now());
  const sent = await sock.sendMessage(jid, content);
  if (sent?.message) {
    session.sent.set(sent.key.id, sent.message);
    if (session.sent.size > 200) session.sent.delete(session.sent.keys().next().value);
  }
  const item = (sent && (await itemOf(session, sock, sent))) || null;
  if (!item?.file) throw plain('WhatsApp didn’t say the file went. Look in WhatsApp on your phone before sending it again.', 502);
  // Kept here, so it opens in LiferOS at once (and can be fetched from WhatsApp again if this copy goes).
  rememberMedia(session, item);
  keepFile(session, mediaPath(session, item.id, item.held), data);
  // A voice note or song can't carry words: they go as their own message.
  if (words && content.audio) await send(session, number, words).catch(() => undefined);
  return item;
}

/** A file sent from LiferOS (the page's upload). */
export async function sendFileFor(person, number, upload) {
  const key = personKey(person);
  if (!key) throw plain('Which person this is for wasn’t said.');
  return sendFile(sessionFor(key), String(number ?? '').replace(/\D/g, ''), upload);
}

async function onMessages(session, sock, messages) {
  let kept = 0;
  for (const message of messages ?? []) {
    const item = await itemOf(session, sock, message);
    if (item && keep(session, item)) kept += 1;
  }
  if (kept) changed(session);
}

/**
 * Linking brings recent history. Only messages with CRM people from the last 30 days are kept
 * (at most 30 each); the rest is dropped as it's read. Before LiferOS has said who's in the CRM,
 * history waits for it a little while.
 */
async function onHistory(session, sock, messages) {
  if (!session.allowReady) {
    session.heldHistory.push({ at: Date.now(), messages });
    return;
  }
  const cutoff = Date.now() - HISTORY_MS;
  const perNumber = new Map();
  const items = [];
  for (const message of messages ?? []) {
    if ((toNumber(message.messageTimestamp) || 0) * 1000 < cutoff) continue;
    const item = await itemOf(session, sock, message, { history: true });
    if (!item || !session.allow.has(item.number)) continue;
    items.push(item);
  }
  // Newest first, so each person's 30 are their latest.
  items.sort((a, b) => b.at.localeCompare(a.at));
  let kept = 0;
  for (const item of items) {
    const count = perNumber.get(item.number) ?? 0;
    if (count >= HISTORY_PER_NUMBER) continue;
    perNumber.set(item.number, count + 1);
    if (keep(session, item)) kept += 1;
  }
  if (kept) changed(session);
}

async function releaseHeldHistory(session) {
  const held = session.heldHistory.filter((h) => Date.now() - h.at < HISTORY_WAIT_MS);
  session.heldHistory = [];
  for (const h of held) await onHistory(session, session.sock, h.messages);
}

/** A message changed afterwards: deleted for everyone, or edited. */
async function onUpdates(session, sock, updates) {
  let kept = 0;
  for (const { key, update } of updates ?? []) {
    if (!key?.remoteJid || !key.id || !update) continue;
    if (!isPersonJid(key.remoteJid) && !isPrivateIdJid(key.remoteJid)) continue;
    const number = await chatNumber(session, sock, key);
    if (!number) continue;
    if (update.messageStubType === WAMessageStubType.REVOKE) {
      // Gone for everyone: anything of it still waiting goes too, and the timeline is told.
      session.inbox = session.inbox.filter((i) => i.id !== key.id);
      session.strangers = session.strangers.filter((i) => i.id !== key.id);
      forgetMedia(session, key.id);
      if (keep(session, { id: key.id, number, direction: key.fromMe ? 'out' : 'in', at: nowIso(), removed: true })) kept += 1;
      saveLists(session);
      continue;
    }
    const edited = update.message?.editedMessage?.message;
    if (edited) {
      const content = normalizeMessageContent(edited);
      const text = content ? textOf(content) : '';
      if (!text) continue;
      // A stranger's message just changes; one waiting for the CRM gets the edit after it (the page may be reading it now).
      const stranger = session.strangers.find((i) => i.id === key.id);
      if (stranger) {
        stranger.text = text;
        saveLists(session);
        kept += 1;
      } else if (keep(session, { id: key.id, number, direction: key.fromMe ? 'out' : 'in', at: nowIso(), text, edited: true })) kept += 1;
    }
  }
  if (kept) changed(session);
}

// ---- Connecting ---------------------------------------------------------------------------

async function connect(session) {
  if (session.sock || session.connecting || session.stopping) return;
  if (!takeLock(session)) {
    setState(session, 'elsewhere', { qr: null, problem: null });
    return;
  }
  session.connecting = true;
  clearTimeout(session.retryTimer);
  const linked = fs.existsSync(path.join(session.authDir, 'creds.json'));
  setState(session, 'connecting', { qr: null });
  try {
    const { state, saveCreds } = await useMultiFileAuthState(session.authDir);
    const version = makeSocket === makeWASocket ? await currentVersion() : [2, 3000, 0];
    if (session.stopping) return;
    const sock = makeSocket({
      version,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      // How LiferOS is named in "Linked devices" on the phone.
      browser: ['LiferOS', 'Chrome', '1.0.0'],
      // Not "online": the phone keeps showing notifications, and nobody sees you online because LiferOS is open.
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      getMessage: async (key) => session.sent.get(key.id),
    });
    session.sock = sock;
    session.linkedBefore = linked;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (update) => void onConnection(session, sock, update));
    sock.ev.on('messages.upsert', ({ messages }) => void onMessages(session, sock, messages));
    sock.ev.on('messaging-history.set', ({ messages }) => void onHistory(session, sock, messages));
    sock.ev.on('messages.update', (updates) => void onUpdates(session, sock, updates));
  } catch (error) {
    session.sock = null;
    writeLog('error', `couldn't connect: ${error?.message ?? error}`);
    retryLater(session, 'WhatsApp couldn’t be reached. LiferOS keeps trying.');
  } finally {
    session.connecting = false;
  }
}

function retryLater(session, problem) {
  if (session.stopping) return;
  const seconds = RETRY_SECONDS[Math.min(session.retries, RETRY_SECONDS.length - 1)];
  session.retries += 1;
  setState(session, 'reconnecting', { qr: null, problem });
  clearTimeout(session.retryTimer);
  session.retryTimer = setTimeout(() => void connect(session), seconds * 1000);
}

/** Forgets the link on this computer (WhatsApp ended it, or the person unlinked). */
function wipeLink(session) {
  fs.rmSync(session.authDir, { recursive: true, force: true });
  session.inbox = [];
  session.strangers = [];
  session.me = null;
  session.since = null;
  saveLists(session);
  saveSettings(session);
  releaseLock(session);
}

async function onConnection(session, sock, update) {
  if (sock !== session.sock) return;
  const { connection, lastDisconnect, qr } = update;
  if (qr) {
    const svg = await QRCode.toString(qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'L', color: { dark: '#000000', light: '#ffffff' } });
    if (sock !== session.sock) return;
    setState(session, 'qr', { qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, problem: null });
  }
  if (connection === 'open') {
    session.retries = 0;
    const number = digitsOf(sock.user?.id);
    session.me = number ? { number, ...(sock.user?.name ? { name: sock.user.name } : {}) } : session.me;
    saveSettings(session);
    setState(session, 'open', { qr: null, problem: null, since: nowIso() });
    return;
  }
  if (connection !== 'close') return;
  session.sock = null;
  if (session.stopping) return;
  const code = lastDisconnect?.error?.output?.statusCode;
  if (code === DisconnectReason.restartRequired) {
    // Normal right after the code is scanned: WhatsApp wants a fresh connection with the new link.
    void connect(session);
    return;
  }
  if (code === DisconnectReason.loggedOut) {
    wipeLink(session);
    setState(session, 'unlinked', { qr: null, problem: 'WhatsApp unlinked LiferOS (from your phone, or after 30 days without use). Link it again to carry on.' });
    return;
  }
  if (code === DisconnectReason.connectionReplaced) {
    releaseLock(session);
    setState(session, 'replaced', { qr: null, problem: 'Another connection with this link took over (another LiferOS?). Reconnect to use it here.' });
    return;
  }
  if (code === DisconnectReason.forbidden) {
    releaseLock(session);
    setState(session, 'closed', { qr: null, problem: 'WhatsApp refused the connection. Check WhatsApp on your phone, then reconnect.' });
    return;
  }
  if (!session.linkedBefore && !fs.existsSync(path.join(session.authDir, 'creds.json'))) {
    // The code was never scanned (it changes a few times, then stops).
    releaseLock(session);
    setState(session, 'unlinked', { qr: null, problem: 'The code wasn’t scanned in time. Try again when your phone is at hand.' });
    return;
  }
  if (!session.linkedBefore && !readJson(path.join(session.authDir, 'creds.json'), {})?.me) {
    fs.rmSync(session.authDir, { recursive: true, force: true });
    releaseLock(session);
    setState(session, 'unlinked', { qr: null, problem: 'The code wasn’t scanned in time. Try again when your phone is at hand.' });
    return;
  }
  retryLater(session, 'The connection to WhatsApp dropped. LiferOS reconnects by itself.');
}

async function disconnect(session) {
  session.stopping = true;
  clearTimeout(session.retryTimer);
  const sock = session.sock;
  session.sock = null;
  if (sock) await Promise.resolve(sock.end(undefined)).catch(() => undefined);
  flushLists(session);
  releaseLock(session);
  session.stopping = false;
}

// ---- What the page asks for -----------------------------------------------------------------

function requirePerson(body) {
  const person = personKey(body?.person);
  if (!person) throw plain('Which person this is for wasn’t said.');
  return sessionFor(person);
}

const cleanNumbers = (list) => (Array.isArray(list) ? [...new Set(list.map((n) => String(n).replace(/\D/g, '')).filter((n) => n.length >= 6 && n.length <= 15))] : []);

/** The numbers of the person's CRM people: only these conversations are kept. */
function setAllowList(session, numbers) {
  const next = new Set(cleanNumbers(numbers));
  const same = next.size === session.allow.size && [...next].every((n) => session.allow.has(n));
  session.allow = next;
  const first = !session.allowReady;
  session.allowReady = true;
  if (!same || first) saveSettings(session);
  if (first) void releaseHeldHistory(session);
  if (!same) changed(session);
}

/** An address on GIPHY or Tenor (https), or null. */
function gifAddress(value) {
  try {
    const url = new URL(String(value ?? ''));
    return url.protocol === 'https:' && GIF_HOSTS.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** The GIF's MP4, fetched here (only from GIPHY or Tenor, and not too big), for WhatsApp to send. */
async function fetchGif(mp4) {
  const url = gifAddress(mp4);
  if (!url) throw plain('LiferOS sends GIFs from GIPHY.');
  const problem = 'The GIF couldn’t be fetched from GIPHY. Try again, or pick another one.';
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw plain(problem, 502);
  }
  if (!response.ok || !gifAddress(response.url) || !/^video\/mp4/i.test(response.headers.get('content-type') ?? '')) throw plain(problem, 502);
  if (Number(response.headers.get('content-length')) > GIF_BYTES) throw plain('That GIF is too big to send. Pick a shorter one.', 413);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > GIF_BYTES) throw plain('That GIF is too big to send. Pick a shorter one.', 413);
  return data;
}

/** Sends a message: words, or a GIF with the words as its caption (`gif`: its MP4, and how it shows on the timeline). */
async function send(session, number, text, gif) {
  const sock = session.sock;
  if (!sock || session.state !== 'open') throw plain('WhatsApp isn’t connected right now. Check Settings → Phone.', 409);
  if (!session.allow.has(number)) throw plain('LiferOS only sends WhatsApp messages to people in your CRM.', 403);
  const words = String(text ?? '').trim();
  const shown = gif ? gifAddress(gif.url)?.href : undefined;
  if (gif && (!shown || !gifAddress(gif.mp4))) throw plain('LiferOS sends GIFs from GIPHY.');
  if (!words && !gif) throw plain('There’s nothing to send.');
  if (words.length > SEND_TEXT_LIMIT) throw plain('That’s too long for one WhatsApp message.');
  const minuteAgo = Date.now() - 60_000;
  session.sendTimes = session.sendTimes.filter((t) => t > minuteAgo);
  if (session.sendTimes.length >= SENDS_PER_MINUTE) throw plain('That’s a lot of messages in a minute. Wait a moment: WhatsApp blocks numbers that send in bulk.', 429);
  const jid = `${number}@s.whatsapp.net`;
  if (!session.onWhatsApp.has(number)) {
    const found = await sock.onWhatsApp(number).catch(() => null);
    if (found) session.onWhatsApp.set(number, found.some((r) => r.exists));
  }
  if (session.onWhatsApp.get(number) === false) throw plain('That number isn’t on WhatsApp.', 404);
  // WhatsApp plays GIFs as short videos, with GIPHY's (or Tenor's) name on them.
  const content = gif
    ? { video: await fetchGif(gif.mp4), gifPlayback: true, gifAttribution: /tenor\.com$/i.test(new URL(shown).hostname) ? 2 : 1, ...(words ? { caption: words } : {}) }
    : { text: words };
  session.sendTimes.push(Date.now());
  const sent = await sock.sendMessage(jid, content);
  if (sent?.message) {
    session.sent.set(sent.key.id, sent.message);
    if (session.sent.size > 200) session.sent.delete(session.sent.keys().next().value);
  }
  if (gif && sent?.key?.id) {
    session.sentGifs.set(sent.key.id, shown);
    if (session.sentGifs.size > 200) session.sentGifs.delete(session.sentGifs.keys().next().value);
  }
  const seconds = toNumber(sent?.messageTimestamp) || Math.floor(Date.now() / 1000);
  return {
    id: sent?.key?.id ?? `sent-${Date.now()}`,
    number,
    direction: 'out',
    at: new Date(seconds * 1000).toISOString(),
    ...(words ? { text: words.length > TEXT_LIMIT ? `${words.slice(0, TEXT_LIMIT)}…` : words } : {}),
    ...(gif ? { media: 'GIF', gif: shown } : {}),
  };
}

function watch(session, since) {
  if (session.seq > since) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      session.waiters.delete(wake);
      resolve();
    }, WATCH_MS);
    const wake = () => {
      clearTimeout(timer);
      resolve();
    };
    session.waiters.add(wake);
  });
}

const snapshot = (session) => ({ seq: session.seq, status: statusOf(session), items: session.inbox.slice(0, 200) });

/** One request from the page. Answers { status, json }. */
export async function handleWhatsAppAction(action, body) {
  try {
    const session = requirePerson(body);
    healStuck(session);
    switch (action) {
      case 'status':
        return { status: 200, json: snapshot(session) };
      case 'watch': {
        await watch(session, Number(body.since) || 0);
        return { status: 200, json: snapshot(session) };
      }
      case 'allow':
        setAllowList(session, body.numbers);
        return { status: 200, json: { ok: true, status: statusOf(session) } };
      case 'start': {
        // Linking (or reconnecting): the page says who's in the CRM first, so history can be sorted.
        if (Array.isArray(body.numbers)) setAllowList(session, body.numbers);
        fs.mkdirSync(session.dir, { recursive: true });
        saveSettings(session);
        if (session.state === 'elsewhere' || session.state === 'replaced' || session.state === 'closed' || session.state === 'unlinked') session.problem = null;
        session.retries = 0;
        // Asked for in so many words: whatever stopped an earlier connection doesn't stop this one.
        if (!session.sock && !session.connecting) session.stopping = false;
        await connect(session);
        return { status: 200, json: snapshot(session) };
      }
      case 'ack': {
        const done = new Set(Array.isArray(body.refs) ? body.refs.map(String) : []);
        const before = session.inbox.length;
        session.inbox = session.inbox.filter((i) => !done.has(i.ref));
        if (session.inbox.length !== before) {
          saveLists(session);
          changed(session);
        }
        return { status: 200, json: { ok: true } };
      }
      case 'send': {
        const gif = body.gif && typeof body.gif === 'object' ? { mp4: String(body.gif.mp4 ?? ''), url: String(body.gif.url ?? '') } : undefined;
        const item = await send(session, String(body.number ?? '').replace(/\D/g, ''), body.text, gif);
        return { status: 200, json: { item } };
      }
      case 'settings': {
        if (body.mode === 'work' || body.mode === 'personal') {
          session.mode = body.mode;
          // Personal: nothing from anyone outside the CRM is kept, so what a work number kept goes.
          if (body.mode === 'personal') session.strangers = [];
          saveSettings(session);
          saveLists(session);
          changed(session);
        }
        return { status: 200, json: { status: statusOf(session) } };
      }
      case 'strangers':
        return { status: 200, json: { items: session.strangers } };
      case 'adopt': {
        // Someone who wrote to a work number is in the CRM now: their messages go on their timeline.
        const number = String(body.number ?? '').replace(/\D/g, '');
        if (!session.allow.has(number)) session.allow.add(number);
        saveSettings(session);
        const theirs = session.strangers.filter((i) => i.number === number);
        session.strangers = session.strangers.filter((i) => i.number !== number);
        // Strangers don't get notifications for what they wrote before they were added.
        for (const item of theirs) keep(session, { ...item, history: true });
        saveLists(session);
        changed(session);
        return { status: 200, json: { moved: theirs.length } };
      }
      case 'forget': {
        const number = String(body.number ?? '').replace(/\D/g, '');
        session.strangers = session.strangers.filter((i) => i.number !== number);
        saveLists(session);
        changed(session);
        return { status: 200, json: { ok: true } };
      }
      case 'unlink': {
        // Ends the link on the phone too when it can (it disappears from "Linked devices").
        const sock = session.sock;
        session.stopping = true;
        clearTimeout(session.retryTimer);
        if (sock && session.state === 'open') await Promise.race([sock.logout('LiferOS unlinked'), new Promise((resolve) => setTimeout(resolve, 8000))]).catch(() => undefined);
        session.sock = null;
        if (sock) await Promise.resolve(sock.end(undefined)).catch(() => undefined);
        session.stopping = false;
        const wasOpen = session.state === 'open';
        wipeLink(session);
        fs.rmSync(session.dir, { recursive: true, force: true });
        // Everything goes, the choices too: linking again starts as a personal number.
        session.allow = new Set();
        session.allowReady = false;
        session.mode = 'personal';
        session.heldHistory = [];
        session.media = new Map();
        setState(session, 'unlinked', { qr: null, problem: null, since: null });
        return { status: 200, json: { ok: true, removedFromPhone: wasOpen } };
      }
      default:
        return { status: 404, json: { error: 'LiferOS’s WhatsApp connector doesn’t know that request.' } };
    }
  } catch (error) {
    if (error?.plain) return { status: error.status ?? 400, json: { error: error.message } };
    writeLog('error', `request failed: ${error?.message ?? error}`);
    return { status: 500, json: { error: 'WhatsApp didn’t answer as expected. Try again in a moment.' } };
  }
}

// ---- Starting and stopping with LiferOS -------------------------------------------------------

/**
 * When LiferOS starts: closes what an earlier copy of this module (before an in-place restart) had
 * open, then connects everyone who has linked WhatsApp on this computer.
 */
export async function startWhatsApp(options = {}) {
  port = options.port ?? null;
  makeSocket = options.makeSocket ?? makeWASocket;
  downloadMedia = options.downloadMedia ?? downloadMediaMessage;
  registry.flushAll = () => {
    for (const session of registry.sessions.values()) {
      try {
        flushLists(session);
      } catch {
        // written next time, then
      }
    }
  };
  const previous = [...registry.sessions.values()];
  registry.generation += 1;
  started = registry.generation;
  registry.sessions.clear();
  for (const session of previous) {
    session.stopping = true;
    await disconnect(session).catch(() => undefined);
    session.stopping = true;
    changed(session);
  }
  if (process.env.LIFEROS_WHATSAPP_OFF === '1') return;
  let people = [];
  try {
    people = fs.readdirSync(DATA_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && personKey(d.name)).map((d) => d.name);
  } catch {
    return;
  }
  for (const person of people) {
    if (!fs.existsSync(path.join(folderOf(person), 'auth', 'creds.json'))) continue;
    void connect(sessionFor(person));
  }
}

/** When LiferOS stops: every connection is closed and what's waiting is written down. */
export async function stopWhatsApp() {
  // A dev server restarting in place starts the new copy of this module before it closes the old
  // one: the old copy's stop must leave the new copy's connections alone (it already closed ours).
  if (started === null || started !== registry.generation) return;
  const sessions = [...registry.sessions.values()];
  await Promise.all(
    sessions.map(async (session) => {
      await disconnect(session).catch(() => undefined);
      session.stopping = true;
    }),
  );
}
