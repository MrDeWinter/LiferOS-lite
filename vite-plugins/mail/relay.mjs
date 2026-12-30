// LiferOS's mail relay: talks IMAP and SMTP for the Mail sub-page, because a browser can't.
//
// Each request carries the mailbox's settings and password (kept on the person's own device). The
// relay stores nothing: no password, no mail; only a signed-in connection stays open in memory for
// a few idle minutes, so the next click is quick (see Connections). The same module
// runs in the desktop app (vite-plugins/mailRelay.mjs) and, on the website, as a Netlify
// function at the same address (/api/liferos/mail/<action>, netlify/functions/mail.mjs).
//
// It only reaches mail servers on the internet on mail ports, and only ever sends mail with the
// mailbox's own sign-in, so it can't be used to reach inside a network or to relay spam.

import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { simpleParser } from 'mailparser';

const IMAP_PORTS = new Set([993, 143]);
const SMTP_PORTS = new Set([465, 587]);
/** Emails bigger than this are listed but not opened here (their size is shown instead). */
export const MAX_OPEN_BYTES = 25 * 1024 * 1024;
/** Files attached to one email sent from LiferOS, in total. */
export const MAX_SEND_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Pictures inside an email (cid:) are shown up to this size each. */
const MAX_INLINE_BYTES = 1024 * 1024;
const PAGE_SIZE = 40;

// ---- Plain words --------------------------------------------------------------------------

export class MailError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** What went wrong, in words a person can act on (never the password, never a stack). */
export function plainError(error, where = 'the mail server') {
  if (error instanceof MailError) return error;
  const text = `${error?.responseText ?? ''} ${error?.response ?? ''} ${error?.message ?? ''} ${error?.code ?? ''}`;
  if (error?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|535|534|Username and Password not accepted|LOGIN failed|EAUTH/i.test(text)) {
    return new MailError('The mail server didn’t accept that email address and password. Check them; Gmail and some others need an app password instead of your normal one.', 401);
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(text)) return new MailError(`Couldn’t find ${where}. Check its address.`, 502);
  if (/ECONNREFUSED|ETIMEDOUT|ECONNRESET|ESOCKET|timed? ?out|Greeting never received|Connection closed/i.test(text)) {
    return new MailError(`${capital(where)} didn’t answer. Check its address and port, or try again in a moment.`, 504);
  }
  if (/certificate|CERT_|self.signed|UNABLE_TO_VERIFY|ERR_TLS/i.test(text)) return new MailError(`${capital(where)}’s security certificate isn’t valid, so LiferOS won’t connect to it.`, 502);
  if (/Message size exceeds|too large|552/i.test(text)) return new MailError('The mail server says this email is too big to send.', 413);
  if (/Mailbox doesn't exist|NONEXISTENT|does not exist|no such mailbox/i.test(text)) return new MailError('That folder doesn’t exist on the mail server (any more).', 404);
  return new MailError(`${capital(where)} said: ${(error?.responseText || error?.response || error?.message || 'something went wrong').toString().slice(0, 200)}`, 502);
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Where the relay may connect ------------------------------------------------------------

/** Private, local and reserved addresses: the relay never connects to these. */
function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = address.toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v6);
}

/** A mail server on the internet, on a mail port (not this computer or a private network). */
async function checkServer(server, kind) {
  const host = String(server?.host ?? '').trim().toLowerCase();
  const port = Number(server?.port);
  const ports = kind === 'imap' ? IMAP_PORTS : SMTP_PORTS;
  if (!host || !/^[a-z0-9.-]+$/.test(host)) throw new MailError(`The ${kind === 'imap' ? 'incoming' : 'outgoing'} mail server’s address isn’t valid.`);
  if (!ports.has(port)) throw new MailError(`LiferOS only connects to ${kind === 'imap' ? 'incoming mail on ports 993 or 143' : 'outgoing mail on ports 465 or 587'}.`);
  if (process.env.LIFEROS_MAIL_ALLOW_PRIVATE !== '1') {
    let addresses;
    try {
      addresses = await dns.lookup(host, { all: true });
    } catch (error) {
      throw plainError(error, `the mail server “${host}”`);
    }
    if (addresses.some((a) => isPrivateAddress(a.address))) throw new MailError(`“${host}” is on a private network, which LiferOS’s mail relay doesn’t reach.`);
  }
  return { host, port, secure: server.secure !== false && (kind === 'imap' ? port === 993 : port === 465) };
}

function credentials(account) {
  const user = String(account?.username || account?.email || '').trim();
  const pass = String(account?.password ?? '');
  if (!user || !pass) throw new MailError('This mailbox needs its email address and password.');
  return { user, pass };
}

// ---- Connections ------------------------------------------------------------------------------
//
// Connecting and signing in is most of the time an action takes (several trips to the server), so
// a signed-in connection is kept, in memory only, for a few idle minutes and used again. Each
// mailbox has two: one for reading (opening, files, flags, moves) and one for listing (folders,
// lists, searches), so the minute-by-minute check never holds up opening an email; emails fetched
// ahead (the browser guesses what you'll open next) use a third, so a click never waits behind them. They're keyed
// by a fingerprint of the settings and password, so a changed password never uses an old one.

const IDLE_MS = 3 * 60 * 1000;
const MAX_CONNECTIONS = 12;
const pool = new Map(); // fingerprint -> { ready: Promise<ImapFlow>, client, timer }

function fingerprint(server, auth, lane) {
  return createHash('sha256').update(JSON.stringify([server.host, server.port, server.secure, auth.user, auth.pass, lane])).digest('hex');
}

function closeEntry(key) {
  const entry = pool.get(key);
  if (!entry) return;
  pool.delete(key);
  clearTimeout(entry.timer);
  entry.client.logout().catch(() => entry.client.close());
}

/**
 * Closes every kept connection at once. The website's function (netlify/functions/mail.mjs) calls it after each
 * request: a function is frozen between requests, and a connection kept through that is dropped by the server.
 */
export function closeAllConnections() {
  for (const [key, entry] of [...pool]) {
    pool.delete(key);
    clearTimeout(entry.timer);
    entry.client.close();
  }
}

function keepAlive(key) {
  const entry = pool.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => closeEntry(key), IDLE_MS);
  entry.timer.unref?.();
}

async function signedIn(account, lane) {
  const server = await checkServer(account?.imap, 'imap');
  const auth = credentials(account);
  const key = fingerprint(server, auth, lane);
  let entry = pool.get(key);
  if (entry && entry.client.usable === false && entry.connected) {
    closeEntry(key);
    entry = null;
  }
  if (!entry) {
    if (pool.size >= MAX_CONNECTIONS) closeEntry(pool.keys().next().value);
    const client = new ImapFlow({
      host: server.host,
      port: server.port,
      secure: server.secure,
      auth,
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 5 * 60_000,
      tls: { servername: server.host, minVersion: 'TLSv1.2' },
    });
    // A dropped connection reports here as well as on the command; this keeps it from going unhandled.
    client.on('error', () => {});
    const fresh = { client, connected: false, timer: null, ready: null };
    fresh.ready = client.connect().then(() => {
      fresh.connected = true;
      return client;
    });
    client.on('close', () => {
      if (pool.get(key) === fresh) {
        clearTimeout(fresh.timer);
        pool.delete(key);
      }
    });
    pool.set(key, fresh);
    entry = fresh;
  }
  try {
    const client = await entry.ready;
    keepAlive(key);
    return { client, key, host: server.host };
  } catch (error) {
    if (pool.get(key) === entry) pool.delete(key);
    throw plainError(error, `the incoming mail server “${server.host}”`);
  }
}

/** True when the server had quietly dropped a kept connection (it's then tried once more, fresh). */
const connectionGone = (error, client) => client.usable === false || /NoConnection|EConnectionClosed|Connection not available|closed|ECONNRESET|EPIPE/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`);

async function withImap(account, work, lane = 'read') {
  for (let attempt = 0; ; attempt += 1) {
    const { client, key, host } = await signedIn(account, lane);
    try {
      const result = await work(client);
      keepAlive(key);
      return result;
    } catch (error) {
      if (attempt === 0 && !(error instanceof MailError) && connectionGone(error, client)) {
        closeEntry(key);
        continue;
      }
      throw plainError(error, `the incoming mail server “${host}”`);
    }
  }
}

async function smtpTransport(account) {
  const server = await checkServer(account?.smtp, 'smtp');
  return {
    server,
    transport: nodemailer.createTransport({
      host: server.host,
      port: server.port,
      secure: server.secure,
      requireTLS: !server.secure,
      auth: credentials(account),
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
      tls: { servername: server.host, minVersion: 'TLSv1.2' },
    }),
  };
}

// ---- Shapes sent back to the browser ------------------------------------------------------------

const address = (a) => (a ? { name: a.name || '', address: (a.address || '').toLowerCase() } : null);
const addresses = (list) => (list || []).map(address).filter((a) => a && a.address);
const parsedAddresses = (field) => (field ? (Array.isArray(field) ? field : [field]).flatMap((f) => f.value || []).map(address).filter((a) => a && a.address) : []);

const SPECIAL = { '\\Sent': 'sent', '\\Drafts': 'drafts', '\\Trash': 'trash', '\\Junk': 'junk', '\\Archive': 'archive', '\\All': 'all', '\\Flagged': 'flagged' };

function folderShape(f) {
  const role = f.path.toUpperCase() === 'INBOX' ? 'inbox' : SPECIAL[f.specialUse] || null;
  return {
    path: f.path,
    name: f.name,
    delimiter: f.delimiter || '/',
    role,
    selectable: !(f.flags && (f.flags.has?.('\\Noselect') || f.flags.has?.('\\NonExistent'))),
    total: f.status?.messages ?? null,
    unread: f.status?.unseen ?? null,
  };
}

function hasAttachments(structure) {
  if (!structure) return false;
  if (structure.disposition === 'attachment') return true;
  return (structure.childNodes || []).some(hasAttachments);
}

/** Whether a structure holds a calendar invitation (text/calendar or an .ics file). */
function hasInvite(structure) {
  if (!structure) return false;
  if (/^(text\/calendar|application\/ics)$/i.test(structure.type || '')) return true;
  return (structure.childNodes || []).some(hasInvite);
}

/** LiferOS's own labels (categories) on an email: IMAP keywords it sets, `$LiferOS_<name>`. */
export const KEYWORD = /^\$LiferOS_[A-Za-z0-9_]{1,40}$/;

/**
 * What the headers say about an email without opening it: sent to a list or by a machine (mailing), and how
 * important the sender marked it. The list fetches these few headers with each email.
 */
function headerFacts(raw) {
  const unsubscribe = headerValue(raw, 'list-unsubscribe');
  const listId = headerValue(raw, 'list-id');
  const precedence = (headerValue(raw, 'precedence') || '').toLowerCase();
  const auto = (headerValue(raw, 'auto-submitted') || '').toLowerCase();
  const importance = (headerValue(raw, 'importance') || '').toLowerCase();
  const priority = Number.parseInt(headerValue(raw, 'x-priority') || '', 10);
  return {
    mailing: Boolean(unsubscribe || listId || /bulk|list|junk/.test(precedence) || (auto && auto !== 'no')),
    importance: importance === 'high' || priority === 1 || priority === 2 ? 'high' : importance === 'low' || priority === 4 || priority === 5 ? 'low' : null,
  };
}

function summaryShape(msg) {
  const env = msg.envelope || {};
  const facts = msg.headers ? headerFacts(msg.headers) : { mailing: false, importance: null };
  return {
    uid: msg.uid,
    subject: env.subject || '',
    from: address(env.from?.[0]),
    to: addresses(env.to),
    cc: addresses(env.cc),
    date: (env.date || msg.internalDate || new Date()).toISOString(),
    messageId: env.messageId || null,
    // What it answers: lets the list show a conversation as one row.
    inReplyTo: env.inReplyTo || null,
    seen: msg.flags?.has('\\Seen') ?? false,
    flagged: msg.flags?.has('\\Flagged') ?? false,
    answered: msg.flags?.has('\\Answered') ?? false,
    size: msg.size ?? 0,
    attachments: hasAttachments(msg.bodyStructure),
    invite: hasInvite(msg.bodyStructure),
    mailing: facts.mailing,
    importance: facts.importance,
    keywords: [...(msg.flags ?? [])].filter((f) => KEYWORD.test(f)),
  };
}

/** The few headers each listed email brings (to tell mailings and importance without opening it). */
const SUMMARY_HEADERS = ['list-unsubscribe', 'list-id', 'precedence', 'auto-submitted', 'importance', 'x-priority'];
const SUMMARY_FIELDS = { uid: true, flags: true, envelope: true, internalDate: true, size: true, bodyStructure: true, headers: SUMMARY_HEADERS };

// ---- Finding a mailbox's servers from its address --------------------------------------------

/** Big providers, and the mail hosts behind many own-domain mailboxes (matched on the domain's MX). */
const PROVIDERS = [
  { match: /^(gmail\.com|googlemail\.com)$/, mx: /(^|\.)(google\.com|googlemail\.com)$/, imap: ['imap.gmail.com', 993], smtp: ['smtp.gmail.com', 465], note: 'Gmail needs an app password: turn on 2-Step Verification, then make one at myaccount.google.com/apppasswords.', sentAutomatically: true },
  { match: /^(outlook\.com|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com)$/, mx: /(^|\.)(outlook\.com|protection\.outlook\.com|hotmail\.com)$/, imap: ['outlook.office365.com', 993], smtp: ['smtp.office365.com', 587], note: 'Outlook may need an app password (account.microsoft.com → Security).', sentAutomatically: true },
  { match: /^(yahoo\.[a-z.]+|ymail\.com)$/, mx: /(^|\.)yahoodns\.net$/, imap: ['imap.mail.yahoo.com', 993], smtp: ['smtp.mail.yahoo.com', 465], note: 'Yahoo needs an app password (Account security → Generate app password).' },
  { match: /^(icloud\.com|me\.com|mac\.com)$/, mx: /(^|\.)icloud\.com$/, imap: ['imap.mail.me.com', 993], smtp: ['smtp.mail.me.com', 587], note: 'iCloud needs an app-specific password (appleid.apple.com → Sign-In and Security).', sentAutomatically: true },
  { match: /^(fastmail\.(com|fm))$/, mx: /(^|\.)messagingengine\.com$/, imap: ['imap.fastmail.com', 993], smtp: ['smtp.fastmail.com', 465], note: 'Fastmail needs an app password (Settings → Privacy & Security).' },
  { match: /^zoho(mail)?\.[a-z.]+$/, mx: /(^|\.)zoho\.[a-z.]+$/, imap: ['imap.zoho.com', 993], smtp: ['smtp.zoho.com', 465] },
  { match: /^(gmx\.[a-z.]+)$/, mx: /(^|\.)gmx\.net$/, imap: ['imap.gmx.com', 993], smtp: ['mail.gmx.com', 587] },
  { match: /^mailbox\.org$/, mx: /(^|\.)mailbox\.org$/, imap: ['imap.mailbox.org', 993], smtp: ['smtp.mailbox.org', 465] },
  { match: /^privateemail\.com$/, mx: /(^|\.)privateemail\.com$/, imap: ['mail.privateemail.com', 993], smtp: ['mail.privateemail.com', 465] },
  { match: null, mx: /(^|\.)secureserver\.net$/, imap: ['imap.secureserver.net', 993], smtp: ['smtpout.secureserver.net', 465] },
  { match: null, mx: /(^|\.)(ionos\.[a-z.]+|1and1\.[a-z.]+|kundenserver\.de)$/, imap: ['imap.ionos.com', 993], smtp: ['smtp.ionos.com', 465] },
  { match: null, mx: /(^|\.)hostinger\.com$/, imap: ['imap.hostinger.com', 993], smtp: ['smtp.hostinger.com', 465] },
  { match: null, mx: /(^|\.)ovh\.net$/, imap: ['ssl0.ovh.net', 993], smtp: ['ssl0.ovh.net', 465] },
  { match: /^(proton\.me|protonmail\.(com|ch))$/, mx: /(^|\.)protonmail\.ch$/, unsupported: 'Proton Mail only lets other apps in through Proton Mail Bridge on your computer, which LiferOS can’t use yet.' },
];

const serverOf = ([host, port]) => ({ host, port, secure: port === 993 || port === 465 });

async function fetchText(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'liferos/mail' } });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Reads a Thunderbird-style mail config (autoconfig / ISPDB) for its first IMAP and SMTP servers. */
function readAutoconfig(xml, email) {
  if (!xml) return null;
  const pick = (kind, type) => {
    const block = new RegExp(`<${kind}Server[^>]*type="${type}"[^>]*>([\\s\\S]*?)</${kind}Server>`, 'i').exec(xml)?.[1];
    if (!block) return null;
    const tag = (name) => new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(block)?.[1]?.trim();
    const host = tag('hostname');
    const port = Number(tag('port'));
    if (!host || !port || host.includes('%')) return null;
    return { host, port, secure: /SSL/i.test(tag('socketType') || '') || port === 993 || port === 465, user: tag('username') };
  };
  const imap = pick('incoming', 'imap');
  const smtp = pick('outgoing', 'smtp');
  if (!imap || !smtp) return null;
  const [local] = email.split('@');
  const username = /%EMAILLOCALPART%/.test(imap.user || '') ? local : email;
  return { imap: { host: imap.host, port: imap.port, secure: imap.secure }, smtp: { host: smtp.host, port: smtp.port, secure: smtp.secure }, username };
}

/** Works out a mailbox's servers from its email address: known providers, autoconfig, the domain's MX. */
export async function discover(body) {
  const email = String(body?.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new MailError('That doesn’t look like an email address.');
  const domain = email.split('@')[1];
  const known = PROVIDERS.find((p) => p.match?.test(domain));
  if (known?.unsupported) throw new MailError(known.unsupported);
  if (known) return { found: 'provider', imap: serverOf(known.imap), smtp: serverOf(known.smtp), username: email, note: known.note ?? null, sentAutomatically: Boolean(known.sentAutomatically) };

  const own = readAutoconfig(await fetchText(`https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`), email) || readAutoconfig(await fetchText(`https://autoconfig.thunderbird.net/v1.1/${domain}`), email);
  if (own) return { found: 'autoconfig', ...own, note: null, sentAutomatically: false };

  let mx = [];
  try {
    mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase());
  } catch {
    // no MX: fall back to guesses
  }
  for (const host of mx) {
    const behind = PROVIDERS.find((p) => p.mx.test(host));
    if (behind?.unsupported) throw new MailError(behind.unsupported);
    if (behind) return { found: 'mx', imap: serverOf(behind.imap), smtp: serverOf(behind.smtp), username: email, note: behind.note ?? null, sentAutomatically: Boolean(behind.sentAutomatically) };
  }
  // The mail host's own domain may be in Thunderbird's list (e.g. mx1.example-host.com → example-host.com).
  const mxDomain = mx[0]?.split('.').slice(-2).join('.');
  const viaMx = mxDomain ? readAutoconfig(await fetchText(`https://autoconfig.thunderbird.net/v1.1/${mxDomain}`), email) : null;
  if (viaMx) return { found: 'mx', ...viaMx, note: null, sentAutomatically: false };
  return { found: 'guess', imap: { host: `imap.${domain}`, port: 993, secure: true }, smtp: { host: `smtp.${domain}`, port: 465, secure: true }, username: email, note: null, sentAutomatically: false, alternatives: { imap: [`mail.${domain}`], smtp: [`mail.${domain}`] } };
}

// ---- Actions ----------------------------------------------------------------------------------------

/** Signs in to both servers; with `tryAlternatives`, also tries the usual other port for sending. Returns the folders. */
async function test(body) {
  const account = body?.account;
  const folders = await withImap(account, async (client) => (await client.list()).map(folderShape), 'list');
  const tries = [account.smtp];
  if (body?.tryAlternatives) {
    const other = account.smtp.port === 465 ? { ...account.smtp, port: 587, secure: false } : { ...account.smtp, port: 465, secure: true };
    tries.push(other);
  }
  let lastError = null;
  for (const smtp of tries) {
    try {
      const { transport } = await smtpTransport({ ...account, smtp });
      await transport.verify();
      transport.close();
      return { folders, smtp: { host: smtp.host, port: smtp.port, secure: smtp.port === 465 } };
    } catch (error) {
      lastError = error;
    }
  }
  throw plainError(lastError, `the outgoing mail server “${account.smtp?.host}”`);
}

async function folders(body) {
  return withImap(
    body?.account,
    async (client) => ({
      folders: (await client.list({ statusQuery: { messages: true, unseen: true } })).map(folderShape),
    }),
    'list',
  );
}

/**
 * A folder, ready to work in. A kept-open connection reuses the folder it has
 * open, and since it isn't idling it doesn't hear about mail that came in (or
 * went) in the meantime. `fresh` asks the server what's new first (a NOOP) when
 * the folder was already open: for lists, searches and changes to emails that
 * may have only just arrived.
 */
async function openFolder(client, folder, { readOnly = false, fresh = false } = {}) {
  const open = client.mailbox && client.mailbox.path === folder && Boolean(client.mailbox.readOnly) === readOnly;
  const lock = await client.getMailboxLock(folder, readOnly ? { readOnly: true } : undefined);
  if (open && fresh) {
    try {
      await client.noop();
    } catch (error) {
      lock.release();
      throw error;
    }
  }
  return lock;
}

/** One email's details; one that came in after this connection last looked is asked for again once it has caught up. */
async function fetchFresh(client, uid, query) {
  const found = await client.fetchOne(uid, query, { uid: true });
  if (found) return found;
  await client.noop();
  return client.fetchOne(uid, query, { uid: true });
}

async function list(body) {
  const folder = String(body?.folder || 'INBOX');
  const page = Math.max(0, Number(body?.page) || 0);
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder, { readOnly: true, fresh: true });
    try {
      const total = client.mailbox.exists;
      // Whether this folder keeps LiferOS's labels on the server (its own keywords are allowed).
      const keywords = Boolean(client.mailbox.permanentFlags?.has?.('\\*'));
      const end = total - page * PAGE_SIZE;
      if (end < 1) return { total, messages: [], more: false, keywords };
      const start = Math.max(1, end - PAGE_SIZE + 1);
      const messages = [];
      for await (const msg of client.fetch(`${start}:${end}`, SUMMARY_FIELDS)) messages.push(summaryShape(msg));
      messages.sort((a, b) => b.uid - a.uid);
      return { total, messages, more: start > 1, keywords };
    } finally {
      lock.release();
    }
  }, 'list');
}

/** A day written YYYY-MM-DD as a Date (IMAP searches by day), or null. */
function dayOf(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const date = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * A search's filters as IMAP criteria (all must hold): who it's from or to, words in the subject or anywhere,
 * unread, flagged, since or before a day, bigger than a size, carrying one of LiferOS's labels. "Has files" isn't
 * something IMAP can ask; it's checked on what comes back.
 */
function filterCriteria(filters) {
  const f = filters && typeof filters === 'object' ? filters : {};
  const words = (v) => String(v ?? '').trim().slice(0, 200);
  const criteria = {};
  if (words(f.from)) criteria.from = words(f.from);
  if (words(f.to)) criteria.to = words(f.to);
  if (words(f.subject)) criteria.subject = words(f.subject);
  if (words(f.text)) criteria.body = words(f.text);
  if (f.unread === true) criteria.seen = false;
  if (f.flagged === true) criteria.flagged = true;
  const since = dayOf(f.since);
  const before = dayOf(f.before);
  if (since) criteria.since = since;
  if (before) criteria.before = before;
  const larger = Number(f.larger);
  if (Number.isFinite(larger) && larger > 0) criteria.larger = Math.floor(larger);
  if (typeof f.keyword === 'string' && KEYWORD.test(f.keyword)) criteria.keyword = f.keyword;
  return { criteria, hasFiles: f.hasFiles === true };
}

async function search(body) {
  const folder = String(body?.folder || 'INBOX');
  // An address: emails from, to or copied to it (the CRM looking for emails with someone).
  const address = String(body?.address ?? '').trim();
  const query = String(body?.query ?? '').trim();
  const { criteria: filtered, hasFiles } = filterCriteria(body?.filters);
  if (!query && !address && !Object.keys(filtered).length && !hasFiles) return { messages: [] };
  if (address && !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(address)) throw new MailError('That isn’t an email address.');
  const words = address ? { or: [{ from: address }, { to: address }, { cc: address }] } : query ? { or: [{ from: query }, { to: query }, { subject: query }, { body: query }] } : null;
  const criteria = words ? { ...filtered, ...words } : Object.keys(filtered).length ? filtered : { all: true };
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder, { readOnly: true, fresh: true });
    try {
      const uids = (await client.search(criteria, { uid: true })) || [];
      // With "has files" the newest few hundred are looked through, since IMAP can't ask for it.
      const newest = uids.sort((a, b) => b - a).slice(0, hasFiles ? PAGE_SIZE * 8 : PAGE_SIZE);
      if (!newest.length) return { messages: [] };
      let messages = [];
      for await (const msg of client.fetch(newest.join(','), SUMMARY_FIELDS, { uid: true })) messages.push(summaryShape(msg));
      if (hasFiles) messages = messages.filter((m) => m.attachments);
      return { messages: messages.sort((a, b) => b.uid - a.uid).slice(0, PAGE_SIZE) };
    } finally {
      lock.release();
    }
  }, 'list');
}

/** Up to this size an email is read whole (most are); bigger ones part by part, leaving their files for later. */
const WHOLE_BYTES = 256 * 1024;

/** The leaf parts of an email's structure (text, HTML, pictures, files). */
function leaves(node, out = []) {
  if (!node) return out;
  if (node.childNodes?.length) for (const child of node.childNodes) leaves(child, out);
  else out.push(node);
  return out;
}

const partOf = (node) => node.part || '1';
const partName = (node) => node.dispositionParameters?.filename || node.parameters?.name || null;
/** The size a part will have once decoded (base64 is about a third bigger on the wire). */
const decodedSize = (node) => Math.round((node.size || 0) * (/base64/i.test(node.encoding || '') ? 0.75 : 1));

/** One part of an email, decoded (text arrives as UTF-8). */
async function readPart(client, uid, part) {
  const { content } = await client.download(uid, part, { uid: true });
  const chunks = [];
  for await (const chunk of content) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function headerValue(raw, name) {
  if (!raw) return null;
  const unfolded = raw.toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  const line = unfolded.split(/\r?\n/).find((l) => l.toLowerCase().startsWith(`${name}:`));
  return line ? line.slice(name.length + 1).trim() : null;
}

/** A bigger email: its text and HTML (with its small inline pictures), and its files listed but not fetched. */
async function readInParts(client, uid, meta) {
  const nodes = leaves(meta.bodyStructure);
  const htmlNode = nodes.find((n) => n.type === 'text/html' && n.disposition !== 'attachment');
  const textNode = nodes.find((n) => n.type === 'text/plain' && n.disposition !== 'attachment');
  let html = htmlNode ? (await readPart(client, uid, partOf(htmlNode))).toString('utf8') : null;
  const text = textNode ? (await readPart(client, uid, partOf(textNode))).toString('utf8') : null;
  const calendarNode = nodes.find((n) => /^(text\/calendar|application\/ics)$/i.test(n.type || '') && decodedSize(n) <= MAX_INVITE_BYTES);
  const calendar = calendarNode ? inviteOf((await readPart(client, uid, partOf(calendarNode))).toString('utf8'), calendarNode.parameters?.method) : null;
  const fileNodes = [];
  for (const node of nodes) {
    if (node === htmlNode || node === textNode || node === calendarNode) continue;
    const cid = node.id ? node.id.replace(/^<|>$/g, '') : null;
    if (html && cid && /^image\//.test(node.type) && node.disposition !== 'attachment' && decodedSize(node) <= MAX_INLINE_BYTES && html.includes(`cid:${cid}`)) {
      const bytes = await readPart(client, uid, partOf(node));
      html = html.split(`cid:${cid}`).join(`data:${node.type};base64,${bytes.toString('base64')}`);
      continue;
    }
    fileNodes.push(node);
  }
  const files = fileNodes.map((node, index) => ({
    index,
    part: partOf(node),
    name: partName(node) || (node.type === 'message/rfc822' ? `email-${index + 1}.eml` : `attachment-${index + 1}`),
    type: node.type || 'application/octet-stream',
    size: decodedSize(node),
  }));
  const references = headerValue(meta.headers, 'references');
  return {
    replyTo: addresses(meta.envelope?.replyTo),
    inReplyTo: meta.envelope?.inReplyTo || null,
    references: references ? references.split(/\s+/).filter(Boolean) : [],
    html,
    text,
    files,
    calendar,
    listUnsubscribe: headerValue(meta.headers, 'list-unsubscribe'),
  };
}

/** A calendar invitation carried by an email: at most this big. */
const MAX_INVITE_BYTES = 256 * 1024;

/** An email's calendar part as the page reads it: what it asks (REQUEST, REPLY, CANCEL…) and the iCalendar text. */
function inviteOf(ics, methodParam) {
  const text = String(ics || '');
  if (!/BEGIN:VCALENDAR/i.test(text)) return null;
  const method = (/^METHOD:([A-Z-]+)/im.exec(text)?.[1] || String(methodParam || 'PUBLISH')).toUpperCase();
  return { method, ics: text.slice(0, MAX_INVITE_BYTES) };
}

/** A smaller email, read whole and parsed (the most faithful way to show it). */
async function readWhole(client, uid) {
  const { content } = await client.download(uid, undefined, { uid: true });
  const parsed = await simpleParser(content);
  let html = parsed.html || null;
  // Pictures inside the email: shown in place (small ones), the rest listed as files.
  const files = [];
  let calendar = null;
  parsed.attachments.forEach((file, index) => {
    // An invitation's calendar part is shown as the invitation, not as a file.
    if (!calendar && /^(text\/calendar|application\/ics)$/i.test(file.contentType || '') && file.size <= MAX_INVITE_BYTES) {
      calendar = inviteOf(file.content.toString('utf8'));
      if (calendar) return;
    }
    if (html && file.contentId && file.size <= MAX_INLINE_BYTES && /^image\//.test(file.contentType)) {
      const cid = file.contentId.replace(/^<|>$/g, '');
      html = html.split(`cid:${cid}`).join(`data:${file.contentType};base64,${file.content.toString('base64')}`);
      if (file.related) return;
    }
    files.push({ index, name: file.filename || `attachment-${index + 1}`, type: file.contentType || 'application/octet-stream', size: file.size });
  });
  return {
    replyTo: parsedAddresses(parsed.replyTo),
    inReplyTo: parsed.inReplyTo || null,
    references: Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [],
    html,
    text: parsed.text || null,
    files,
    calendar,
    listUnsubscribe: parsed.headers.get('list-unsubscribe') ? String(parsed.headers.get('list-unsubscribe')?.url || parsed.headers.get('list-unsubscribe')?.mail || '') : null,
  };
}

/**
 * One email to read: its text, its HTML (cleaned in the browser) and what's attached. It doesn't
 * mark the email read (reading never does, so emails can be fetched ahead); the browser marks it
 * read once it's on screen.
 */
async function message(body) {
  const folder = String(body?.folder || 'INBOX');
  const uid = Number(body?.uid);
  if (!uid) throw new MailError('Which email?');
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder);
    try {
      const meta = await fetchFresh(client, uid, { uid: true, flags: true, size: true, envelope: true, internalDate: true, bodyStructure: true, headers: ['references', ...SUMMARY_HEADERS] });
      if (!meta) throw new MailError('That email isn’t there any more.', 404);
      if (meta.size > MAX_OPEN_BYTES) return { ...summaryShape(meta), tooBig: true, html: null, text: null, files: [], calendar: null, replyTo: [], inReplyTo: null, references: [], listUnsubscribe: null };
      const content = meta.size <= WHOLE_BYTES ? await readWhole(client, uid) : await readInParts(client, uid, meta);
      return { ...summaryShape(meta), ...content };
    } finally {
      lock.release();
    }
  }, body?.ahead ? 'ahead' : 'read');
}

/**
 * Signs in the reading connection before the first click needs it (when Mail or a CRM Emails tab
 * opens), and keeps it signed in while LiferOS is open (the minute-by-minute check calls it). The
 * NOOP finds out whether the server quietly dropped a kept connection; if so it's signed in again.
 */
async function warm(body) {
  return withImap(
    body?.account,
    async (client) => {
      await client.noop();
      return { ok: true };
    },
    'read',
  );
}

/** One attached file, as bytes (the browser opens it safely or downloads it). With `part`, only that part is fetched. */
async function attachment(body) {
  const folder = String(body?.folder || 'INBOX');
  const uid = Number(body?.uid);
  const index = Number(body?.index);
  const part = body?.part ? String(body.part) : null;
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder);
    try {
      if (part) {
        const meta = await fetchFresh(client, uid, { uid: true, bodyStructure: true });
        const node = leaves(meta?.bodyStructure).find((n) => partOf(n) === part);
        if (!node) throw new MailError('That file isn’t in the email any more.', 404);
        return { binary: await readPart(client, uid, part), name: partName(node) || 'attachment', type: node.type || 'application/octet-stream' };
      }
      const { content } = await client.download(uid, undefined, { uid: true });
      const parsed = await simpleParser(content);
      const file = parsed.attachments[index];
      if (!file) throw new MailError('That file isn’t in the email any more.', 404);
      return { binary: file.content, name: file.filename || `attachment-${index + 1}`, type: file.contentType || 'application/octet-stream' };
    } finally {
      lock.release();
    }
  });
}

/** Read, unread, flagged, answered, and LiferOS's own labels (where the folder keeps them). */
const SETTABLE = (f) => ['\\Seen', '\\Flagged', '\\Answered'].includes(f) || KEYWORD.test(f);

async function flags(body) {
  const folder = String(body?.folder || 'INBOX');
  const uids = (body?.uids || []).map(Number).filter(Boolean);
  const add = (body?.add || []).filter(SETTABLE);
  const remove = (body?.remove || []).filter(SETTABLE);
  if (!uids.length) return { ok: true };
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder, { fresh: true });
    try {
      if (add.length) await client.messageFlagsAdd(uids, add, { uid: true });
      if (remove.length) await client.messageFlagsRemove(uids, remove, { uid: true });
      return { ok: true };
    } finally {
      lock.release();
    }
  });
}

/** Moves emails to another folder (Archive, Trash, Junk…). Nothing is ever deleted for good here except from Trash, on request. */
async function move(body) {
  const folder = String(body?.folder || 'INBOX');
  const to = String(body?.to || '');
  const uids = (body?.uids || []).map(Number).filter(Boolean);
  if (!uids.length) return { ok: true };
  return withImap(body?.account, async (client) => {
    const lock = await openFolder(client, folder, { fresh: true });
    try {
      if (body?.deleteForever) {
        await client.messageDelete(uids, { uid: true });
      } else {
        if (!to) throw new MailError('Move it where?');
        // `create`: a folder LiferOS sorts into (e.g. "Newsletters") is made the first time it's needed.
        if (body?.create && !(await client.list()).some((f) => f.path === to || f.name === to)) {
          try {
            await client.mailboxCreate(to);
          } catch (error) {
            // Made meanwhile (or it was there under another spelling): move into it all the same.
            if (!/exist/i.test(`${error?.responseText ?? ''} ${error?.message ?? ''}`)) throw error;
          }
        }
        await client.messageMove(uids, to, { uid: true });
      }
      return { ok: true };
    } finally {
      lock.release();
    }
  });
}

/** Sends an email from the mailbox, then keeps a copy in its Sent folder (unless the provider does). */
async function send(body) {
  const account = body?.account;
  const mail = body?.mail || {};
  const to = addressList(mail.to);
  if (!to.length) throw new MailError('Who is it to?');
  const files = (mail.files || []).map((f) => ({ filename: String(f.name || 'attachment'), contentType: String(f.type || 'application/octet-stream'), content: Buffer.from(String(f.data || ''), 'base64') }));
  const fileBytes = files.reduce((sum, f) => sum + f.content.length, 0);
  if (fileBytes > MAX_SEND_ATTACHMENT_BYTES) throw new MailError(`Attached files can be ${MAX_SEND_ATTACHMENT_BYTES / 1024 / 1024} MB in all.`, 413);
  // A calendar invitation (or an answer to one, or a cancellation): the email carries it the way mail apps
  // expect, so Outlook, Gmail and Apple Mail show Accept, Tentative and Decline.
  let icalEvent;
  if (mail.icalEvent) {
    const method = String(mail.icalEvent.method || '').toUpperCase();
    const content = String(mail.icalEvent.content || '');
    if (!['REQUEST', 'REPLY', 'CANCEL', 'COUNTER', 'PUBLISH'].includes(method)) throw new MailError('That isn’t a kind of calendar invitation LiferOS sends.');
    if (!/^BEGIN:VCALENDAR/.test(content) || Buffer.byteLength(content) > MAX_INVITE_BYTES) throw new MailError('The calendar invitation isn’t one LiferOS can send.');
    icalEvent = { method: method.toLowerCase(), content, filename: method === 'CANCEL' ? 'cancel.ics' : method === 'REPLY' ? 'reply.ics' : 'invite.ics' };
  }
  const message = {
    from: { name: String(account?.name || ''), address: String(account?.email || '') },
    to,
    cc: addressList(mail.cc),
    bcc: addressList(mail.bcc),
    subject: String(mail.subject || ''),
    html: mail.html ? String(mail.html) : undefined,
    text: String(mail.text || ''),
    inReplyTo: mail.inReplyTo || undefined,
    references: mail.references?.length ? mail.references : undefined,
    attachments: files,
    ...(icalEvent ? { icalEvent } : {}),
    // An automatic reply (a rule's "away" answer) says so, so other mail apps' automatic replies don't answer it back.
    ...(mail.autoReply ? { headers: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } } : {}),
  };
  const { transport, server } = await smtpTransport(account);
  let info;
  try {
    info = await transport.sendMail(message);
  } catch (error) {
    throw plainError(error, `the outgoing mail server “${server.host}”`);
  } finally {
    transport.close();
  }
  let savedTo = null;
  if (!account.sentAutomatically) {
    // Most servers don't keep what's sent over SMTP: put a copy in Sent, so it looks the same everywhere.
    try {
      const raw = await new MailComposer({ ...message, messageId: info.messageId, date: new Date() }).compile().build();
      savedTo = await withImap(account, async (client) => {
        const sent = (await client.list()).find((f) => f.specialUse === '\\Sent')?.path || body?.sentFolder;
        if (!sent) return null;
        await client.append(sent, raw, ['\\Seen']);
        return sent;
      });
    } catch {
      // Sent anyway; only the copy is missing.
    }
  }
  // The email answered is marked answered and read: in Mail (its uid is known) and from the CRM (found by its Message-ID).
  if (mail.answeredUid && mail.answeredFolder) {
    await flags({ account, folder: mail.answeredFolder, uids: [mail.answeredUid], add: ['\\Answered', '\\Seen'] }).catch(() => {});
  } else if (mail.inReplyTo) {
    await withImap(
      account,
      async (client) => {
        const found = await findById(client, mail.inReplyTo, ['INBOX']);
        if (!found) return;
        const lock = await openFolder(client, found.folder, { fresh: true });
        try {
          await client.messageFlagsAdd([found.uid], ['\\Answered', '\\Seen'], { uid: true });
        } finally {
          lock.release();
        }
      },
      'list',
    ).catch(() => {});
  }
  return { ok: true, messageId: info.messageId, savedTo };
}

function addressList(value) {
  const items = Array.isArray(value) ? value : String(value || '').split(/[,;]/);
  return items
    .map((a) => (typeof a === 'string' ? { name: '', address: a.trim() } : { name: String(a?.name || ''), address: String(a?.address || '').trim() }))
    .filter((a) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(a.address));
}

// ---- Finding an email again, and what's new ------------------------------------------------------

/** Where an email may be found again, most likely first: the Inbox, Sent, Archive, then All Mail. */
async function searchableFolders(client) {
  const listed = await client.list();
  const by = (use) => listed.find((f) => f.specialUse === use)?.path;
  return [...new Set(['INBOX', by('\\Sent'), by('\\Archive'), by('\\All')].filter(Boolean))];
}

/** An email's folder and uid, by its Message-ID; null when it's in none of these folders. */
async function findById(client, messageId, folders) {
  const id = String(messageId || '').trim().replace(/^<|>$/g, '');
  if (!id) return null;
  for (const folder of folders) {
    let lock;
    try {
      lock = await openFolder(client, folder, { readOnly: true, fresh: true });
    } catch {
      continue; // a folder that can't be opened is passed over
    }
    try {
      const uids = (await client.search({ header: { 'message-id': id } }, { uid: true })) || [];
      if (uids.length) return { folder, uid: Math.max(...uids) };
    } finally {
      lock.release();
    }
  }
  return null;
}

/** Finds an email by its Message-ID (in `folders`, or the usual ones): how the CRM opens an email on a timeline. */
async function locate(body) {
  return withImap(
    body?.account,
    async (client) => {
      const asked = Array.isArray(body?.folders) ? body.folders.map(String).filter(Boolean).slice(0, 6) : [];
      const found = await findById(client, body?.messageId, asked.length ? asked : await searchableFolders(client));
      if (!found) throw new MailError('That email isn’t in this mailbox any more.', 404);
      return found;
    },
    'list',
  );
}

/** Emails that came in after a uid: what a check for new mail needs, and little more. */
async function newer(body) {
  const folder = String(body?.folder || 'INBOX');
  const after = Math.max(0, Math.floor(Number(body?.after) || 0));
  return withImap(
    body?.account,
    async (client) => {
      const lock = await openFolder(client, folder, { readOnly: true, fresh: true });
      try {
        if (!client.mailbox?.exists) return { messages: [] };
        const messages = [];
        // "n:*" always includes the newest email, even one older than n: hence the check.
        for await (const msg of client.fetch(`${after + 1}:*`, SUMMARY_FIELDS, { uid: true })) if (msg.uid > after) messages.push(summaryShape(msg));
        messages.sort((a, b) => b.uid - a.uid);
        return { messages: messages.slice(0, PAGE_SIZE) };
      } finally {
        lock.release();
      }
    },
    'list',
  );
}

/**
 * Which of these emails (by Message-ID) someone answered: an email in the Inbox or Archive that says it replies to
 * one, or carries it in its References. For Nudges ("nobody has answered this yet"). Only the headers are searched.
 */
async function answers(body) {
  const ids = [...new Set((Array.isArray(body?.messageIds) ? body.messageIds : []).map(bareId).filter(Boolean))].slice(0, 30);
  if (!ids.length) return { answered: [] };
  return withImap(
    body?.account,
    async (client) => {
      const listed = await client.list();
      const archive = listed.find((f) => f.specialUse === '\\Archive')?.path;
      const answered = new Set();
      for (const folder of [...new Set(['INBOX', archive].filter(Boolean))]) {
        let lock;
        try {
          lock = await openFolder(client, folder, { readOnly: true, fresh: true });
        } catch {
          continue;
        }
        try {
          if (!client.mailbox?.exists) continue;
          for (const id of ids) {
            if (answered.has(id)) continue;
            const hits = (await client.search(anyOf([{ header: { 'in-reply-to': id } }, { header: { references: id } }]), { uid: true })) || [];
            if (hits.length) answered.add(id);
          }
        } finally {
          lock.release();
        }
      }
      return { answered: [...answered] };
    },
    'list',
  );
}

// ---- Will emails from this address be trusted? --------------------------------------------------

/** Addresses at these services: the service itself looks after the records below. */
const SERVICE_DOMAINS = /^(gmail\.com|googlemail\.com|outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|yahoo\.[a-z.]+|ymail\.com|icloud\.com|me\.com|mac\.com|aol\.com|gmx\.[a-z.]+|web\.de|proton\.me|protonmail\.com|zoho\.com|zohomail\.[a-z.]+|fastmail\.com|mail\.com)$/;

/** Mail services people use with their own domain: what their records say, and where to set them up. */
const SENDERS = [
  { name: 'Namecheap Private Email', mx: /(^|\.)privateemail\.com$/, spf: 'include:spf.privateemail.com', selectors: ['default'], help: 'At Namecheap: Domain List → Manage → Advanced DNS → Mail Settings → choose “Private Email”, which adds both. If your domain’s DNS is somewhere else, Private Email’s own dashboard shows the signing key to add there.' },
  { name: 'Google Workspace', mx: /(^|\.)(google\.com|googlemail\.com)$/, spf: 'include:_spf.google.com', selectors: ['google'], help: 'Google Admin → Apps → Google Workspace → Gmail → Authenticate email makes the signing key to add.' },
  { name: 'Microsoft 365', mx: /(^|\.)protection\.outlook\.com$/, spf: 'include:spf.protection.outlook.com', selectors: ['selector1', 'selector2'], help: 'Microsoft Defender → Email & collaboration → Policies → Email authentication settings → DKIM turns signing on.' },
  { name: 'Zoho Mail', mx: /(^|\.)zoho\.(com|eu|in|com\.au)$/, spf: 'include:zoho', selectors: ['zmail', 'zoho'], help: 'Zoho Mail Admin → Domains → your domain → Email configuration shows the records to add.' },
  { name: 'Fastmail', mx: /(^|\.)messagingengine\.com$/, spf: 'include:spf.messagingengine.com', selectors: ['fm1', 'fm2', 'fm3'], help: 'Fastmail → Settings → Domains shows the records to add.' },
  { name: 'iCloud Mail', mx: /(^|\.)mail\.icloud\.com$/, spf: 'include:icloud.com', selectors: ['sig1'], help: 'iCloud → Custom Email Domain shows the records to add.' },
];
const COMMON_SELECTORS = ['default', 'dkim', 'mail', 'selector1', 'selector2', 'google', 'k1', 's1', 's2', 'key1'];

async function txt(name) {
  try {
    return (await dns.resolveTxt(name)).map((parts) => parts.join(''));
  } catch {
    return [];
  }
}

/**
 * Whether other mail servers can tell an address's email really comes from it: its domain says who
 * may send for it (SPF), signs what's sent (DKIM), and says what to do with fakes (DMARC). Without
 * the first two, Gmail and others put a new sender's mail in spam. Reads public DNS only.
 */
async function deliverability(body) {
  const email = String(body?.email ?? '').trim().toLowerCase();
  const domain = email.split('@')[1] ?? '';
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new MailError('That doesn’t look like an email address.');
  if (SERVICE_DOMAINS.test(domain)) return { domain, service: null, personal: true };
  let mx = [];
  try {
    mx = (await dns.resolveMx(domain)).map((r) => r.exchange.toLowerCase());
  } catch {
    // no MX: the checks below still say what's there
  }
  const sender = SENDERS.find((s) => mx.some((host) => s.mx.test(host))) ?? null;
  const spf = (await txt(domain)).find((t) => /^v=spf1\b/i.test(t)) ?? null;
  let selector = null;
  for (const name of [...new Set([...(sender?.selectors ?? []), ...COMMON_SELECTORS])]) {
    if ((await txt(`${name}._domainkey.${domain}`)).some((t) => /v=DKIM1|(^|;)\s*p=/i.test(t))) {
      selector = name;
      break;
    }
  }
  const dmarc = (await txt(`_dmarc.${domain}`)).find((t) => /^v=DMARC1\b/i.test(t)) ?? null;
  return {
    domain,
    personal: false,
    service: sender?.name ?? null,
    help: sender?.help ?? null,
    spf: { ok: Boolean(spf), record: spf, coversService: sender && spf ? spf.toLowerCase().includes(sender.spf) : null, suggested: `v=spf1 ${sender?.spf ?? 'include:<your mail service>'} ~all` },
    dkim: { ok: Boolean(selector), selector },
    dmarc: { ok: Boolean(dmarc), record: dmarc, suggested: `v=DMARC1; p=none; rua=mailto:${email}` },
  };
}

// ---- Conversations --------------------------------------------------------------------------------

const bareId = (id) => String(id || '').trim().replace(/^<|>$/g, '');
/** A subject without its "Re:", "Fwd:", "Sv:"… (in any language mail apps use), for comparing. */
const plainSubject = (subject) =>
  String(subject || '')
    .replace(/^\s*((re|fwd?|aw|wg|sv|vs|tr|r|antw|odp|ynt)\s*(\[\d+\])?\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();
/** IMAP's OR takes two at a time; a longer list nests. */
const anyOf = (list) => (list.length === 1 ? list[0] : { or: list });
const THREAD_MAX = 30;

/**
 * The conversation an email belongs to: the emails it answers and the ones answering it, in the
 * Inbox, Sent and Archive (the newest 30). Found by Message-ID, In-Reply-To and References, a few
 * rounds deep (replies to replies), and, for apps that leave those out, by the same subject
 * between the same people.
 */
async function thread(body) {
  const ids = [body?.messageId, body?.inReplyTo, ...(Array.isArray(body?.references) ? body.references : [])].map(bareId).filter(Boolean).slice(-20);
  const subject = plainSubject(body?.subject);
  const people = new Set((Array.isArray(body?.people) ? body.people : []).map((a) => String(a).trim().toLowerCase()).filter(Boolean));
  if (!ids.length && !subject) return { messages: [] };
  return withImap(
    body?.account,
    async (client) => {
      const listed = await client.list();
      const by = (use) => listed.find((f) => f.specialUse === use)?.path;
      const folders = [...new Set(['INBOX', by('\\Sent'), by('\\Archive')].filter(Boolean))];
      const known = new Set(ids);
      const found = new Map();
      const keep = (summary, folder) => {
        const key = bareId(summary.messageId) || `${folder}:${summary.uid}`;
        if (!found.has(key)) found.set(key, { ...summary, folder });
      };
      for (const folder of folders) {
        let lock;
        try {
          lock = await openFolder(client, folder, { readOnly: true, fresh: true });
        } catch {
          continue; // a folder that can't be opened is passed over
        }
        try {
          if (!client.mailbox?.exists) continue;
          const seen = new Set();
          let wanted = [...known];
          for (let round = 0; round < 3 && wanted.length; round += 1) {
            const criteria = wanted.slice(0, 10).flatMap((id) => [{ header: { 'message-id': id } }, { header: { 'in-reply-to': id } }, { header: { references: id } }]);
            const hits = ((await client.search(anyOf(criteria), { uid: true })) || []).filter((uid) => !seen.has(uid));
            if (!hits.length) break;
            hits.forEach((uid) => seen.add(uid));
            wanted = [];
            for await (const msg of client.fetch(hits.slice(-THREAD_MAX).join(','), SUMMARY_FIELDS, { uid: true })) {
              const summary = summaryShape(msg);
              keep(summary, folder);
              const id = bareId(summary.messageId);
              if (id && !known.has(id)) {
                known.add(id);
                wanted.push(id);
              }
            }
          }
          // The same subject between the same people (for apps that don't say what they answer).
          if (subject && people.size) {
            const hits = ((await client.search({ subject }, { uid: true })) || []).filter((uid) => !seen.has(uid)).slice(-THREAD_MAX);
            if (hits.length) {
              for await (const msg of client.fetch(hits.join(','), SUMMARY_FIELDS, { uid: true })) {
                const summary = summaryShape(msg);
                const on = [summary.from, ...summary.to, ...summary.cc].filter(Boolean).map((a) => a.address);
                if (plainSubject(summary.subject) === subject && on.some((a) => people.has(a))) keep(summary, folder);
              }
            }
          }
        } finally {
          lock.release();
        }
      }
      return { messages: [...found.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-THREAD_MAX) };
    },
    'list',
  );
}

export const ACTIONS = { discover, test, warm, folders, list, search, message, attachment, flags, move, send, locate, newer, deliverability, thread, answers };

/** Runs one relay action. Returns { status, json } or, for a file, { status, binary, name, type }. */
export async function handleMailAction(action, body) {
  const run = ACTIONS[action];
  if (!run) return { status: 404, json: { error: 'Unknown mail action.' } };
  try {
    const result = await run(body);
    if (result?.binary) return { status: 200, ...result };
    return { status: 200, json: result };
  } catch (error) {
    const plain = plainError(error);
    return { status: plain.status || 500, json: { error: plain.message } };
  }
}
