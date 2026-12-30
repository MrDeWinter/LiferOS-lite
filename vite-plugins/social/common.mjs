// What the social relay's networks have in common: talking to a server and what its answers mean, the rules for which
// servers may be reached, and reading a message's pictures. Shared by relay.mjs (Mastodon and Bluesky) and the
// networks that sign in with OAuth (x.mjs, linkedin.mjs, facebook.mjs).

import { createHash, randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export const TIMEOUT_MS = 25_000;
export const MAX_PICTURES = 10;
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export class SocialError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// ---- Where the relay may connect ---------------------------------------------------------------------

/** Private, local and reserved addresses: the relay never connects to these. */
export function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = address.toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v6);
}

/** A server's address as https://host, and only if it is on the internet. Tests may allow their own stand-in. */
export async function serverOf(value, fallback) {
  const given = text(value, 300).trim() || fallback || '';
  if (!given) throw new SocialError('Which server is this account on? Add its address, like mastodon.social.');
  const allowLocal = process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE === '1';
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(given) ? given : `https://${given}`);
  } catch {
    throw new SocialError(`“${given}” isn’t a server address.`);
  }
  if (url.protocol !== 'https:' && !(allowLocal && url.protocol === 'http:')) throw new SocialError('Servers are reached over https only.');
  if (url.username || url.password) throw new SocialError('A server’s address has no name or password in it.');
  const host = url.hostname.toLowerCase();
  if (!host || (!/^[a-z0-9.-]+$/.test(host) && !net.isIP(host.replace(/^\[|\]$/g, '')))) throw new SocialError(`“${host}” isn’t a server address.`);
  if (!allowLocal) {
    let addresses;
    try {
      addresses = await dns.lookup(host, { all: true });
    } catch {
      throw new SocialError(`LiferOS couldn’t find “${host}”. Check the address.`);
    }
    if (addresses.some((a) => isPrivateAddress(a.address))) throw new SocialError(`“${host}” is on a private network, which LiferOS’s social relay doesn’t reach.`);
  }
  return `${url.protocol}//${url.host}`;
}

// ---- Talking to a server -----------------------------------------------------------------------------

/** Calls a server. Never throws for a server's answer; throws a `temporary` outcome for a network failure. */
export async function call(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(init.timeout ?? TIMEOUT_MS) });
  } catch (error) {
    throw outcome('temporary', error?.name === 'TimeoutError' ? 'The server took too long to answer.' : 'The server couldn’t be reached. Are you online?');
  }
  let json = null;
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('json')) json = await response.json().catch(() => null);
  // Bluesky says an out-of-date sign-in with a 400: it is a sign-in problem all the same.
  const stale = json?.error === 'ExpiredToken' || json?.error === 'InvalidToken';
  return { response, status: stale ? 401 : response.status, json };
}

/** A failed outcome, thrown inside and returned to the page as data. */
export function outcome(kind, message, retryAfter) {
  return Object.assign(new Error(message), { outcome: { ok: false, kind, message, ...(retryAfter ? { retryAfter } : {}) } });
}

export const secondsUntil = (header, now = Date.now()) => {
  const value = Number(header);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  // Either "seconds to wait" or an epoch time in seconds.
  return Math.max(1, Math.min(3600, Math.round(value > 1e9 ? value - now / 1000 : value)));
};

/**
 * What a server's refusal means for LiferOS: sign in again, wait, try later, or this can't be posted. `signIn` lists
 * the statuses that mean the sign-in is no good (a network that uses 403 for its own rules says so with [401]).
 */
export function refusal(status, response, said, who, { signIn = [401, 403] } = {}) {
  if (signIn.includes(status)) return outcome('sign-in', `${who} no longer accepts this sign-in. Sign the account in again.`);
  if (status === 429) return outcome('rate-limit', `${who} says to slow down.`, secondsUntil(response.headers.get('retry-after')) ?? secondsUntil(response.headers.get('ratelimit-reset')) ?? secondsUntil(response.headers.get('x-ratelimit-reset')) ?? secondsUntil(response.headers.get('x-rate-limit-reset')) ?? 300);
  if (status >= 500 || status === 408) return outcome('temporary', `${who} had a problem. LiferOS tries again shortly.`);
  return outcome('rejected', `${who} refused it${said ? `: ${text(said, 300)}` : ` (${status})`}.`);
}

export const bytesOf = (base64) => Buffer.from(String(base64 ?? ''), 'base64');

export function picturesOf(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > MAX_PICTURES) throw new SocialError(`A message takes ${MAX_PICTURES} pictures at most.`);
  return list.map((p) => {
    const data = bytesOf(p?.data);
    if (!data.length) throw new SocialError('A picture came through empty.');
    if (data.length > MAX_PICTURE_BYTES) throw new SocialError('A picture is too big to send.', 413);
    const type = text(p?.type, 60);
    if (!/^image\/(jpeg|png|gif|webp)$/.test(type)) throw new SocialError('Only JPEG, PNG, GIF and WebP pictures go out.');
    return { data, type, alt: text(p?.alt, 1500) };
  });
}


/** The public addresses a network is to fetch a message's pictures from (Instagram): https only, as many as a carousel holds. */
export function urlsOf(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > MAX_PICTURES) throw new SocialError(`A message takes ${MAX_PICTURES} pictures at most.`);
  const allowLocal = process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE === '1';
  return list.map((value) => {
    let url;
    try {
      url = new URL(text(value, 800));
    } catch {
      throw new SocialError('A picture’s address isn’t a web address.');
    }
    if (url.protocol !== 'https:' && !(allowLocal && url.protocol === 'http:')) throw new SocialError('A picture’s address has to be a secure (https) web address.');
    if (url.username || url.password) throw new SocialError('A picture’s address has no name or password in it.');
    return url.href;
  });
}

const DOCUMENT_TYPES = [
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

/** A message's document (PDF, Word or PowerPoint) as the page sent it, checked; undefined when there is none. */
export function documentOf(value) {
  if (value === undefined || value === null) return undefined;
  const data = bytesOf(value?.data);
  if (!data.length) throw new SocialError('The document came through empty.');
  if (data.length > MAX_DOCUMENT_BYTES) throw new SocialError('The document is too big to send.', 413);
  const type = text(value?.type, 120);
  if (!DOCUMENT_TYPES.includes(type)) throw new SocialError('Only PDF, Word and PowerPoint documents go out.');
  return { data, type, title: text(value?.title, 400).trim() || 'Document' };
}

const POLL_DAYS = { 1: 'ONE_DAY', 3: 'THREE_DAYS', 7: 'SEVEN_DAYS', 14: 'FOURTEEN_DAYS' };

/** A message's poll as the page sent it, checked against LinkedIn's limits; undefined when there is none. */
export function pollOf(value) {
  if (value === undefined || value === null) return undefined;
  const question = text(value?.question, 400).replace(/\s+/g, ' ').trim();
  const options = (Array.isArray(value?.options) ? value.options : []).map((o) => text(o, 200).replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!question) throw new SocialError('The poll needs a question.');
  if (Array.from(question).length > 140) throw new SocialError('The poll’s question is over 140 characters.');
  if (options.length < 2 || options.length > 4) throw new SocialError('A poll has two to four answers.');
  if (options.some((o) => Array.from(o).length > 30)) throw new SocialError('A poll’s answers are 30 characters at most.');
  const duration = POLL_DAYS[Number(value?.days)];
  if (!duration) throw new SocialError('A poll stays open 1, 3, 7 or 14 days.');
  return { question, options, duration };
}

export const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// ---- Signing in with OAuth ---------------------------------------------------------------------------

/**
 * The address of a network's API, its sign-in page or its token door. Tests (LIFEROS_SOCIAL_ALLOW_PRIVATE=1) point
 * them at stand-ins with LIFEROS_SOCIAL_ENDPOINTS, a JSON like {"x":{"api":"http://127.0.0.1:1234"}}; otherwise the
 * network's own address is always used, whatever a request says.
 */
export function endpointOf(network, key, fallback) {
  if (process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE === '1' && process.env.LIFEROS_SOCIAL_ENDPOINTS) {
    try {
      const found = JSON.parse(process.env.LIFEROS_SOCIAL_ENDPOINTS)?.[network]?.[key];
      if (typeof found === 'string' && found) return found.replace(/\/$/, '');
    } catch {
      // not JSON: ignored
    }
  }
  return fallback;
}

const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A PKCE pair (RFC 7636): a secret only the page keeps, and its SHA-256 for the sign-in address. */
export function pkcePair() {
  const verifier = base64url(randomBytes(48));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}

/** A state that says it is LiferOS's social sign-in coming back, and for which network. */
export const stateFor = (network) => `liferos-social.${network}.${base64url(randomBytes(18))}`;

/** A form body. */
export const formBody = (fields) => new URLSearchParams(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();

export const basicAuth = (id, secret) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;

/** The reason a network gave in its own JSON, in a few words. */
export const reasonOf = (json) => text(json?.detail ?? json?.error_description ?? json?.message ?? json?.title ?? json?.error?.message ?? json?.errors?.[0]?.message ?? (typeof json?.error === 'string' ? json.error : ''), 300);
