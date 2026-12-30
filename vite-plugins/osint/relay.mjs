// Investigations' look-ups (Pages → a case → Look something up): what a public page said and when, where a username
// has a profile, what is public about an email address or a domain. Every look-up asks only places anyone can ask
// without signing in, one request at a time per site and with LiferOS's name on it, and says where each answer came
// from. Nothing is signed in as anyone, nothing is guessed or tried against a login or a password reset.
//
// Served at /api/liferos/osint/<action> by vite-plugins/osintRelay.mjs in the desktop suite and by
// netlify/functions/osint.mjs on the website (the same module). It reaches only the internet: never a private
// network (LIFEROS_OSINT_ALLOW_PRIVATE=1 lets a test reach its own stand-in).

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { isPrivateAddress } from '../social/common.mjs';

export class OsintError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const USER_AGENT = 'LiferOS-Investigations/1.0 (public sources only)';
const PAGE_BYTES = 10 * 1024 * 1024;
const PROBE_BYTES = 64 * 1024;
const TEXT_CHARS = 20_000;
const PORTS = new Set(['', '80', '443', '8080', '8443']);
const allowPrivate = () => process.env.LIFEROS_OSINT_ALLOW_PRIVATE === '1';
const clip = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

// ---- Reaching a public address -----------------------------------------------------------------------

async function assertPublic(url) {
  if (!/^https?:$/.test(url.protocol)) throw new OsintError('Only web addresses (http and https) can be looked at.');
  if (!allowPrivate() && !PORTS.has(url.port)) throw new OsintError('That address uses a port LiferOS doesn’t look at.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (allowPrivate()) return;
  let addresses;
  try {
    addresses = /^[\d.]+$|:/.test(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new OsintError(`“${host}” isn’t an address that can be found.`);
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw new OsintError(`“${host}” is on a private network, which Investigations doesn’t reach.`);
}

/** One web request to a public address, following redirects by hand (each stop is checked too), reading at most `maxBytes`. */
async function reach(address, { maxBytes = PAGE_BYTES, timeout = 12_000, headers = {} } = {}) {
  let url;
  try {
    url = new URL(address);
  } catch {
    throw new OsintError('That isn’t a web address. Start it with https://.');
  }
  for (let hops = 0; hops <= 5; hops++) {
    await assertPublic(url);
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers } });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      await response.body?.cancel().catch(() => undefined);
      url = new URL(response.headers.get('location'), url);
      continue;
    }
    const chunks = [];
    let size = 0;
    let truncated = false;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          truncated = true;
          chunks.push(value.subarray(0, value.length - (size - maxBytes)));
          await reader.cancel().catch(() => undefined);
          break;
        }
        chunks.push(value);
      }
    }
    return { response, finalUrl: url.toString(), bytes: Buffer.concat(chunks), truncated };
  }
  throw new OsintError('That address sent the request round in circles.');
}

const get = async (url, options) => {
  try {
    return await reach(url, options);
  } catch (error) {
    if (error instanceof OsintError) throw error;
    if (error?.name === 'TimeoutError') throw new OsintError('The site took too long to answer.', 504);
    throw new OsintError('The site couldn’t be reached.', 502);
  }
};

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// ---- A page, as it was when it was looked at ---------------------------------------------------------

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)));

/** The readable words of a web page, without its scripts, styles and tags. */
export function wordsOf(html) {
  return decode(
    html
      .replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const meta = (html, name) => {
  const tag = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i').exec(html)?.[0] ?? '';
  return decode(/content=["']([^"']*)["']/i.exec(tag)?.[1] ?? '').trim();
};

async function capture(body) {
  const address = clip(body.url, 2000).trim();
  if (!address) throw new OsintError('Which web address?');
  const fetchedAt = new Date().toISOString();
  const { response, finalUrl, bytes, truncated } = await get(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`);
  const contentType = response.headers.get('content-type') ?? '';
  const isText = /html|text|json|xml/i.test(contentType) || contentType === '';
  const html = isText ? bytes.toString('utf8') : '';
  const isHtml = /html/i.test(contentType) || /^\s*<(!doctype|html)/i.test(html);
  return {
    url: address,
    finalUrl,
    status: response.status,
    contentType,
    fetchedAt,
    bytes: bytes.length,
    truncated,
    // A fingerprint of exactly what came back: looking again later and getting another one shows the page changed.
    sha256: sha256(bytes),
    title: isHtml ? decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) : '',
    description: isHtml ? meta(html, 'description') || meta(html, 'og:description') : '',
    text: isHtml ? wordsOf(html).slice(0, TEXT_CHARS) : isText ? html.slice(0, TEXT_CHARS) : '',
    headers: Object.fromEntries(['server', 'last-modified', 'date', 'content-length'].flatMap((h) => (response.headers.get(h) ? [[h, response.headers.get(h)]] : []))),
  };
}

// ---- A username, on the sites that answer for it -----------------------------------------------------

/**
 * Sites that tell, without signing in, whether a profile exists: by the status of its public address, or by words
 * their page says when there isn't one. LiferOS's own list, short on purpose (each is one polite request). Sites that
 * block programs or only answer to a browser are given as addresses to open by hand.
 */
const SITES = [
  { name: 'GitHub', url: 'https://github.com/{u}' },
  { name: 'GitLab', url: 'https://gitlab.com/{u}' },
  { name: 'Codeberg', url: 'https://codeberg.org/{u}' },
  { name: 'Keybase', url: 'https://keybase.io/{u}' },
  { name: 'Dev.to', url: 'https://dev.to/{u}' },
  { name: 'Medium', url: 'https://medium.com/@{u}' },
  { name: 'Mastodon (mastodon.social)', url: 'https://mastodon.social/@{u}' },
  { name: 'Bluesky', url: 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={u}.bsky.social', profile: 'https://bsky.app/profile/{u}.bsky.social' },
  { name: 'Hacker News', url: 'https://hacker-news.firebaseio.com/v0/user/{u}.json', profile: 'https://news.ycombinator.com/user?id={u}', missingBody: /^null\s*$/ },
  { name: 'Docker Hub', url: 'https://hub.docker.com/v2/users/{u}/', profile: 'https://hub.docker.com/u/{u}' },
  { name: 'npm', url: 'https://registry.npmjs.org/-/user/org.couchdb.user:{u}', profile: 'https://www.npmjs.com/~{u}' },
  { name: 'PyPI', url: 'https://pypi.org/user/{u}/' },
  { name: 'Chess.com', url: 'https://api.chess.com/pub/player/{u}', profile: 'https://www.chess.com/member/{u}' },
  { name: 'Lichess', url: 'https://lichess.org/api/user/{u}', profile: 'https://lichess.org/@/{u}' },
  { name: 'Wikipedia (user page)', url: 'https://en.wikipedia.org/wiki/User:{u}' },
  { name: 'Gravatar', url: 'https://gravatar.com/{u}' },
  { name: 'SoundCloud', url: 'https://soundcloud.com/{u}' },
  { name: 'Vimeo', url: 'https://vimeo.com/{u}' },
  { name: 'Flickr', url: 'https://www.flickr.com/people/{u}/' },
  { name: 'About.me', url: 'https://about.me/{u}' },
  { name: 'Pastebin', url: 'https://pastebin.com/u/{u}' },
  { name: 'Steam', url: 'https://steamcommunity.com/id/{u}', missingText: 'The specified profile could not be found' },
  { name: 'Replit', url: 'https://replit.com/@{u}' },
  { name: 'Linktree', url: 'https://linktr.ee/{u}' },
  { name: 'Itch.io', url: 'https://{u}.itch.io/' },
];
/** Sites that don't answer a program: addresses to open by hand. */
const BY_HAND = [
  { name: 'Instagram', url: 'https://www.instagram.com/{u}/' },
  { name: 'X', url: 'https://x.com/{u}' },
  { name: 'TikTok', url: 'https://www.tiktok.com/@{u}' },
  { name: 'Facebook', url: 'https://www.facebook.com/{u}' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/{u}' },
  { name: 'YouTube', url: 'https://www.youtube.com/@{u}' },
  { name: 'Reddit', url: 'https://www.reddit.com/user/{u}' },
  { name: 'Telegram', url: 'https://t.me/{u}' },
  { name: 'Pinterest', url: 'https://www.pinterest.com/{u}/' },
  { name: 'Threads', url: 'https://www.threads.net/@{u}' },
  { name: 'Twitch', url: 'https://www.twitch.tv/{u}' },
  { name: 'Snapchat', url: 'https://www.snapchat.com/add/{u}' },
];
const fill = (template, user) => template.replace(/\{u\}/g, encodeURIComponent(user));

async function inPool(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        out[at] = await work(items[at]);
      }
    }),
  );
  return out;
}

async function username(body) {
  const name = clip(body.username, 60).trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(name)) throw new OsintError('A username is 2 to 40 letters, numbers, dots, dashes or underscores.');
  const fetchedAt = new Date().toISOString();
  const answers = await inPool(SITES, 6, async (site) => {
    const address = fill(site.url, name);
    const profile = fill(site.profile ?? site.url, name);
    try {
      const { response, bytes } = await reach(address, { maxBytes: PROBE_BYTES, timeout: 8000 });
      const said = bytes.toString('utf8');
      if (response.status === 404 || response.status === 410) return { site: site.name, url: profile, state: 'none' };
      if (response.status === 200) {
        if (site.missingText && said.includes(site.missingText)) return { site: site.name, url: profile, state: 'none' };
        if (site.missingBody && site.missingBody.test(said)) return { site: site.name, url: profile, state: 'none' };
        return { site: site.name, url: profile, state: 'found' };
      }
      return { site: site.name, url: profile, state: 'unsure', note: `It answered ${response.status}.` };
    } catch {
      return { site: site.name, url: profile, state: 'unsure', note: 'It didn’t answer.' };
    }
  });
  return {
    username: name,
    fetchedAt,
    found: answers.filter((a) => a.state === 'found'),
    none: answers.filter((a) => a.state === 'none').map((a) => a.site),
    unsure: answers.filter((a) => a.state === 'unsure'),
    byHand: BY_HAND.map((s) => ({ site: s.name, url: fill(s.url, name) })),
    checked: answers.length,
  };
}

// ---- An email address: what is public about it --------------------------------------------------------

const json = async (address, options) => {
  const { response, bytes } = await get(address, { maxBytes: 2 * 1024 * 1024, timeout: 12_000, ...options });
  let parsed = null;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    parsed = null;
  }
  return { status: response.status, data: parsed, text: bytes.toString('utf8') };
};

const DNS_TYPES = ['A', 'AAAA', 'MX', 'NS', 'TXT'];
async function records(domain) {
  const out = {};
  await Promise.all(
    DNS_TYPES.map(async (type) => {
      try {
        const { data } = await json(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, { headers: { Accept: 'application/dns-json' } });
        out[type] = (data?.Answer ?? []).filter((a) => a.type === { A: 1, AAAA: 28, MX: 15, NS: 2, TXT: 16 }[type]).map((a) => String(a.data).replace(/^"|"$/g, '')).slice(0, 20);
      } catch {
        out[type] = null;
      }
    }),
  );
  return out;
}

async function email(body) {
  const address = clip(body.email, 200).trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(address)) throw new OsintError('That doesn’t look like an email address.');
  const domain = address.split('@')[1];
  const fetchedAt = new Date().toISOString();
  const sources = [];
  await Promise.all([
    (async () => {
      // Gravatar: a public profile, if the person made one with this address.
      try {
        const { status, data } = await json(`https://api.gravatar.com/v3/profiles/${sha256(Buffer.from(address))}`);
        sources.push({ site: 'Gravatar', url: data?.profile_url ?? `https://gravatar.com/${sha256(Buffer.from(address))}`, state: status === 200 ? 'found' : status === 404 ? 'none' : 'unsure', details: status === 200 ? [data.display_name, data.location, data.job_title, data.company].filter(Boolean).join(' · ') : '' });
      } catch {
        sources.push({ site: 'Gravatar', state: 'unsure', details: 'It didn’t answer.' });
      }
    })(),
    (async () => {
      // keys.openpgp.org: a public encryption key published for this address (verified by the owner).
      try {
        const { response } = await get(`https://keys.openpgp.org/vks/v1/by-email/${encodeURIComponent(address)}`, { maxBytes: PROBE_BYTES });
        sources.push({ site: 'keys.openpgp.org', url: `https://keys.openpgp.org/search?q=${encodeURIComponent(address)}`, state: response.status === 200 ? 'found' : response.status === 404 ? 'none' : 'unsure', details: response.status === 200 ? 'A public encryption key is published for it.' : '' });
      } catch {
        sources.push({ site: 'keys.openpgp.org', state: 'unsure', details: 'It didn’t answer.' });
      }
    })(),
    (async () => {
      // GitHub: accounts that show this address on their public profile.
      try {
        const { status, data } = await json(`https://api.github.com/search/users?q=${encodeURIComponent(`${address} in:email`)}`, { headers: { Accept: 'application/vnd.github+json' } });
        const users = (data?.items ?? []).slice(0, 5);
        sources.push({ site: 'GitHub', url: users[0]?.html_url ?? 'https://github.com/search?type=users', state: status === 200 ? (users.length ? 'found' : 'none') : 'unsure', details: users.map((u) => u.login).join(', ') || (status === 403 || status === 429 ? 'GitHub asked LiferOS to slow down.' : '') });
      } catch {
        sources.push({ site: 'GitHub', state: 'unsure', details: 'It didn’t answer.' });
      }
    })(),
  ]);
  const dnsRecords = await records(domain);
  return {
    email: address,
    domain,
    fetchedAt,
    sources: ['Gravatar', 'keys.openpgp.org', 'GitHub'].map((s) => sources.find((x) => x.site === s)).filter(Boolean),
    mail: dnsRecords.MX ?? [],
    byHand: [
      { site: 'Search engines', url: `https://duckduckgo.com/?q=${encodeURIComponent(`"${address}"`)}` },
      { site: 'Have I Been Pwned (breaches)', url: `https://haveibeenpwned.com/account/${encodeURIComponent(address)}` },
    ],
  };
}

// ---- A domain -----------------------------------------------------------------------------------------

async function domain(body) {
  const name = clip(body.domain, 253).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!/^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(name)) throw new OsintError('That doesn’t look like a domain name, like example.com.');
  const fetchedAt = new Date().toISOString();
  const out = { domain: name, fetchedAt, dns: {}, registration: null, names: [], archive: null, sources: [] };
  await Promise.all([
    (async () => {
      out.dns = await records(name);
      out.sources.push({ site: 'Cloudflare DNS (public)', url: `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}` });
    })(),
    (async () => {
      // RDAP: who the registry says registered it (often hidden for privacy).
      try {
        const { status, data } = await json(`https://rdap.org/domain/${encodeURIComponent(name)}`);
        if (status === 200 && data) {
          const event = (action) => data.events?.find((e) => e.eventAction === action)?.eventDate;
          out.registration = {
            registrar: data.entities?.find((e) => e.roles?.includes('registrar'))?.vcardArray?.[1]?.find((f) => f[0] === 'fn')?.[3] ?? '',
            registered: event('registration') ?? '',
            changed: event('last changed') ?? '',
            expires: event('expiration') ?? '',
            status: (data.status ?? []).slice(0, 6),
            nameservers: (data.nameservers ?? []).map((n) => n.ldhName).filter(Boolean).slice(0, 8),
          };
        }
        out.sources.push({ site: 'RDAP', url: `https://rdap.org/domain/${encodeURIComponent(name)}` });
      } catch {
        out.registration = null;
      }
    })(),
    (async () => {
      // Certificate transparency: every name a certificate was issued for, which shows subdomains.
      try {
        const { status, data } = await json(`https://crt.sh/?q=${encodeURIComponent(`%.${name}`)}&output=json`, { timeout: 25_000 });
        if (status === 200 && Array.isArray(data)) {
          const seen = new Set();
          for (const row of data) for (const n of String(row.name_value ?? '').split('\n')) if (n && !n.startsWith('*')) seen.add(n.toLowerCase());
          out.names = [...seen].sort().slice(0, 200);
        }
        out.sources.push({ site: 'crt.sh (certificate transparency)', url: `https://crt.sh/?q=${encodeURIComponent(`%.${name}`)}` });
      } catch {
        out.names = [];
      }
    })(),
    (async () => {
      // The Internet Archive's newest copy of the home page.
      try {
        const { data } = await json(`https://archive.org/wayback/available?url=${encodeURIComponent(name)}`);
        const closest = data?.archived_snapshots?.closest;
        out.archive = closest?.available ? { url: closest.url, at: closest.timestamp } : null;
        out.sources.push({ site: 'Internet Archive', url: `https://web.archive.org/web/*/${name}` });
      } catch {
        out.archive = null;
      }
    })(),
  ]);
  return out;
}

// ---- Reference look-ups: Wikipedia, Wikidata, OpenStreetMap (all keyless) ----------------------------

const WIKI_LANG = 'en';

/** The best Wikipedia article for a text query (or the nearest to a point): its intro, coordinates and Wikidata id. */
async function wikipediaArticle({ q, lat, lon }) {
  const api = `https://${WIKI_LANG}.wikipedia.org/w/api.php`;
  const common = 'prop=extracts|coordinates|pageprops|info&exintro=1&explaintext=1&inprop=url&redirects=1&format=json&origin=*';
  let url;
  if (q) url = `${api}?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=1&${common}`;
  else if (Number.isFinite(lat) && Number.isFinite(lon)) url = `${api}?action=query&generator=geosearch&ggscoord=${lat}%7C${lon}&ggsradius=2000&ggslimit=1&${common}`;
  else return null;
  const { data } = await json(url, { maxBytes: 512 * 1024, timeout: 12_000 });
  const pages = data?.query?.pages;
  const page = pages && typeof pages === 'object' ? Object.values(pages)[0] : null;
  if (!page || page.missing !== undefined) return null;
  const coord = Array.isArray(page.coordinates) ? page.coordinates[0] : null;
  return {
    title: clip(page.title ?? '', 300),
    extract: clip(String(page.extract ?? '').trim(), 2000),
    url: clip(page.fullurl ?? `https://${WIKI_LANG}.wikipedia.org/wiki/${encodeURIComponent(page.title ?? '')}`, 500),
    coordinates: coord && Number.isFinite(coord.lat) && Number.isFinite(coord.lon) ? { lat: coord.lat, lon: coord.lon } : null,
    wikidata: /^Q\d+$/.test(page.pageprops?.wikibase_item ?? '') ? page.pageprops.wikibase_item : null,
  };
}

/** A few plain facts from a Wikidata item (what it is, country, when, website…), referenced items resolved to names. */
async function wikidataFacts(qid) {
  if (!/^Q\d+$/.test(qid)) return null;
  const { data } = await json(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`, { maxBytes: 3 * 1024 * 1024, timeout: 12_000 });
  const entity = data?.entities?.[qid];
  if (!entity) return null;
  const claims = entity.claims ?? {};
  const take = (prop) => (claims[prop] ?? []).map((c) => c?.mainsnak?.datavalue?.value).filter((v) => v != null);
  const refs = new Set();
  const itemIds = (prop) => take(prop).map((v) => v?.id).filter((id) => /^Q\d+$/.test(id ?? '')).map((id) => (refs.add(id), id));
  const instanceOf = itemIds('P31');
  const country = itemIds('P17');
  const industry = itemIds('P452');
  const headquarters = itemIds('P159');
  const website = take('P856').find((v) => typeof v === 'string') ?? '';
  const inception = take('P571').map((v) => v?.time).find(Boolean) ?? '';
  const population = take('P1082').map((v) => v?.amount).find(Boolean) ?? null;
  const employees = take('P1128').map((v) => v?.amount).find(Boolean) ?? null;
  let labels = {};
  if (refs.size) {
    try {
      const { data: l } = await json(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${[...refs].slice(0, 50).join('|')}&props=labels&languages=en&format=json&origin=*`, { maxBytes: 1024 * 1024 });
      for (const [id, e] of Object.entries(l?.entities ?? {})) labels[id] = e?.labels?.en?.value ?? id;
    } catch {
      labels = {};
    }
  }
  const named = (ids) => ids.map((id) => labels[id] ?? id).slice(0, 6);
  const amount = (v) => (v == null ? null : Number(String(v).replace(/^\+/, '')) || null);
  return {
    id: qid,
    url: `https://www.wikidata.org/wiki/${qid}`,
    instanceOf: named(instanceOf),
    country: named(country),
    industry: named(industry),
    headquarters: named(headquarters),
    website: typeof website === 'string' ? website : '',
    inception: inception ? String(inception).replace(/^\+/, '').slice(0, 10) : '',
    population: amount(population),
    employees: amount(employees),
  };
}

/** What OpenStreetMap (Nominatim) knows about a place: its full name, kind, point and postal address. */
async function nominatim({ q, lat, lon }) {
  let url;
  if (q) url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&q=${encodeURIComponent(q)}`;
  else if (Number.isFinite(lat) && Number.isFinite(lon)) url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${lat}&lon=${lon}`;
  else return null;
  const { data } = await json(url, { maxBytes: 512 * 1024, timeout: 12_000 });
  const place = Array.isArray(data) ? data[0] : data;
  if (!place || place.error) return null;
  return {
    name: clip(place.display_name ?? '', 400),
    kind: [place.category ?? place.class, place.type].filter(Boolean).join('='),
    lat: Number(place.lat),
    lon: Number(place.lon),
    address: place.address && typeof place.address === 'object' ? place.address : null,
    osmUrl: place.osm_type && place.osm_id ? `https://www.openstreetmap.org/${place.osm_type}/${place.osm_id}` : '',
  };
}

/** A place or thing's dossier: what Wikipedia, Wikidata and OpenStreetMap say, with where to read more. Keyless. */
async function dossier(body) {
  const q = clip(body.q ?? body.place ?? body.name, 200).trim();
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lon);
  if (!q && !hasPoint) throw new OsintError('What place or thing? Give a name, or a latitude and longitude.');
  const fetchedAt = new Date().toISOString();
  const [wikipedia, osm] = await Promise.all([wikipediaArticle({ q, lat, lon }).catch(() => null), nominatim({ q, lat, lon }).catch(() => null)]);
  const wikidata = wikipedia?.wikidata ? await wikidataFacts(wikipedia.wikidata).catch(() => null) : null;
  const coordinates = wikipedia?.coordinates ?? (osm && Number.isFinite(osm.lat) ? { lat: osm.lat, lon: osm.lon } : hasPoint ? { lat, lon } : null);
  const subject = q || wikipedia?.title || osm?.name?.split(',')[0] || 'this place';
  return {
    subject,
    fetchedAt,
    wikipedia,
    wikidata,
    osm,
    coordinates,
    links: [
      { site: 'Local news (Google News)', url: `https://news.google.com/search?q=${encodeURIComponent(subject)}` },
      ...(coordinates ? [{ site: 'OpenStreetMap here', url: `https://www.openstreetmap.org/#map=14/${coordinates.lat}/${coordinates.lon}` }] : []),
      { site: 'Web search', url: `https://duckduckgo.com/?q=${encodeURIComponent(subject)}` },
    ],
  };
}

/** A company's public footprint: a Wikipedia/Wikidata summary, its domain's registration (reusing the domain look-up),
 *  and its public code organisation, with where to read more. Keyless, passive. */
async function githubOrg(name) {
  try {
    const { status, data } = await json(`https://api.github.com/search/users?q=${encodeURIComponent(`${name} type:org`)}&per_page=3`, { headers: { Accept: 'application/vnd.github+json' } });
    if (status !== 200) return null;
    const org = (data?.items ?? [])[0];
    return org ? { login: org.login, url: org.html_url } : null;
  } catch {
    return null;
  }
}

const isDomain = (name) => /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(name);

async function company(body) {
  const name = clip(body.name ?? body.company, 200).trim();
  let dom = clip(body.domain ?? '', 253).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!name && !dom) throw new OsintError('Which company? Give its name, its website, or both.');
  const fetchedAt = new Date().toISOString();
  const [wikipedia, registration, github] = await Promise.all([
    name ? wikipediaArticle({ q: name }).catch(() => null) : Promise.resolve(null),
    dom && isDomain(dom) ? domain({ domain: dom }).catch(() => null) : Promise.resolve(null),
    name ? githubOrg(name) : Promise.resolve(null),
  ]);
  const wikidata = wikipedia?.wikidata ? await wikidataFacts(wikipedia.wikidata).catch(() => null) : null;
  // No domain given but Wikidata knows the official site: look it up too, so the CRM always gets the technical picture.
  let extra = null;
  if (!dom && wikidata?.website) {
    try {
      dom = new URL(wikidata.website).hostname.replace(/^www\./, '');
      if (isDomain(dom)) extra = await domain({ domain: dom }).catch(() => null);
    } catch {
      dom = '';
    }
  }
  return {
    company: name || dom,
    domain: dom || null,
    fetchedAt,
    wikipedia,
    wikidata,
    github,
    registration: registration ?? extra,
    links: [
      { site: 'OpenCorporates', url: `https://opencorporates.com/companies?q=${encodeURIComponent(name || dom)}` },
      { site: 'LinkedIn', url: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(name || dom)}` },
      { site: 'News (Google News)', url: `https://news.google.com/search?q=${encodeURIComponent(name || dom)}` },
    ],
  };
}

// ---- The door -----------------------------------------------------------------------------------------

const ACTIONS = { capture, username, email, domain, dossier, company };

export async function handleOsintAction(action, body) {
  const run = ACTIONS[action];
  if (!run) throw new OsintError('Investigations doesn’t know that look-up.', 404);
  return run(body ?? {});
}
