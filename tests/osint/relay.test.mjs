// Investigations' look-ups (vite-plugins/osint/relay.mjs) in plain Node, against stand-in servers: what a public page said
// (with a fingerprint of exactly what came back), redirects followed one stop at a time, a private address refused, a
// big page cut off, a username checked on each site's public address (found, not found, couldn't tell), an email's and a
// domain's public answers, and what a bad question says. No network: the sites are stand-ins on this computer, and
// the well-known ones are answered by a stand-in `fetch`.
// Run: npm run test:osint
import crypto from 'node:crypto';
import http from 'node:http';
import { check, finish } from '../helpers.mjs';

const { handleOsintAction, OsintError, wordsOf } = await import('../../vite-plugins/osint/relay.mjs');

const page = '<!doctype html><html><head><title>Harbour &amp; Co</title><meta name="description" content="Ships and cargo."><script>var secret = 1;</script><style>p{color:red}</style></head><body><h1>Harbour</h1><p>We move cargo.</p><p>Since 1998.</p></body></html>';
const big = 'x'.repeat(11 * 1024 * 1024);
const server = http.createServer((req, res) => {
  if (req.url === '/page') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Last-Modified', 'Tue, 01 Sep 2026 10:00:00 GMT');
    return res.end(page);
  }
  if (req.url === '/moved') {
    res.statusCode = 301;
    res.setHeader('Location', '/page');
    return res.end();
  }
  if (req.url === '/loop') {
    res.statusCode = 302;
    res.setHeader('Location', '/loop');
    return res.end();
  }
  if (req.url === '/big') {
    res.setHeader('Content-Type', 'text/plain');
    return res.end(big);
  }
  res.statusCode = 404;
  res.end('nope');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const refused = async (fn) => {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof OsintError ? error.message : `other: ${error}`;
  }
};

// ---- Private addresses are refused unless a test allows its own stand-in -----------------------------------
delete process.env.LIFEROS_OSINT_ALLOW_PRIVATE;
for (const address of ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.1.1/', 'http://[::1]/']) {
  check(/private network/.test((await refused(() => handleOsintAction('capture', { url: address }))) ?? ''), `${address} (this computer, a home network or a cloud’s own address) is refused`);
}
check(/port/.test((await refused(() => handleOsintAction('capture', { url: 'http://example.com:9999/' }))) ?? ''), 'a strange port is refused');
check(/Only web addresses/.test((await refused(() => handleOsintAction('capture', { url: 'file:///etc/passwd' }))) ?? ''), 'and only web addresses');
process.env.LIFEROS_OSINT_ALLOW_PRIVATE = '1';

// ---- A page as it was ------------------------------------------------------------------------------------
{
  const got = await handleOsintAction('capture', { url: `${base}/page` });
  check(got.title === 'Harbour & Co' && got.description === 'Ships and cargo.' && got.status === 200, 'a page’s title and description are read', JSON.stringify({ t: got.title, d: got.description }));
  check(got.text.includes('We move cargo.') && !got.text.includes('secret') && !got.text.includes('color:red'), 'its words come without scripts and styles', got.text);
  check(got.sha256 === crypto.createHash('sha256').update(page).digest('hex'), 'the fingerprint is the SHA-256 of exactly what came back');
  check(!Number.isNaN(Date.parse(got.fetchedAt)) && got.headers['last-modified'] === 'Tue, 01 Sep 2026 10:00:00 GMT', 'it says when it looked, and what the site says about the page');
  const moved = await handleOsintAction('capture', { url: `${base}/moved` });
  check(moved.finalUrl === `${base}/page` && moved.sha256 === got.sha256, 'a redirect is followed and the final address said');
  check(/round in circles/.test((await refused(() => handleOsintAction('capture', { url: `${base}/loop` }))) ?? ''), 'a redirect that never ends is stopped');
  const cut = await handleOsintAction('capture', { url: `${base}/big` });
  check(cut.truncated === true && cut.bytes <= 10 * 1024 * 1024, 'a very big page is cut off and said to be', `${cut.bytes} bytes`);
  const missing = await handleOsintAction('capture', { url: `${base}/gone` });
  check(missing.status === 404, 'a missing page is reported as the site answered it');
  check(wordsOf('<p>a&nbsp;&amp;&nbsp;b</p><script>x()</script><p>c</p>') === 'a & b\nc', 'words are read from html');
}

// ---- Sites that answer for a username (stand-in `fetch`) --------------------------------------------------
const realFetch = globalThis.fetch;
function standIn(rules) {
  globalThis.fetch = async (input) => {
    const url = String(input);
    const rule = rules.find((r) => r.match.test(url));
    if (!rule) return new Response('', { status: 404 });
    if (rule.fail) throw new Error('down');
    return new Response(rule.body ?? '', { status: rule.status ?? 200, headers: rule.headers ?? {} });
  };
}
{
  standIn([
    { match: /github\.com\/jdoe/, status: 200 },
    { match: /gitlab\.com\/jdoe/, status: 404 },
    { match: /hacker-news\.firebaseio\.com/, status: 200, body: 'null' },
    { match: /steamcommunity\.com/, status: 200, body: '<h3>The specified profile could not be found.</h3>' },
    { match: /keybase\.io/, status: 503 },
    { match: /codeberg\.org/, fail: true },
    { match: /dev\.to\/jdoe/, status: 200 },
  ]);
  const r = await handleOsintAction('username', { username: '@jdoe' });
  const found = r.found.map((h) => h.site);
  check(found.includes('GitHub') && found.includes('Dev.to') && !found.includes('GitLab'), 'a username is found where a profile answers', found.join(', '));
  check(r.none.includes('GitLab') && r.none.includes('Hacker News') && r.none.includes('Steam'), 'and not found by a 404, an empty answer or the site’s own “not found” words', r.none.join(', '));
  check(r.unsure.some((h) => h.site === 'Keybase') && r.unsure.some((h) => h.site === 'Codeberg'), 'a site that errors or doesn’t answer is “couldn’t tell”, never “not found”', JSON.stringify(r.unsure.map((h) => h.site)));
  check(r.checked >= 20 && r.byHand.length >= 8 && r.byHand.every((s) => s.url.includes('jdoe')), 'sites that don’t answer a program are given as addresses to open by hand');
  check(r.found.find((h) => h.site === 'GitHub')?.url === 'https://github.com/jdoe', 'each hit carries the profile’s address');
  check(/2 to 40/.test((await refused(() => handleOsintAction('username', { username: 'a b' }))) ?? ''), 'a username with spaces is refused in words');
}

// ---- An email and a domain (stand-in `fetch`) -------------------------------------------------------------
{
  standIn([
    { match: /api\.gravatar\.com\/v3\/profiles/, status: 200, body: JSON.stringify({ display_name: 'Jane Doe', location: 'Aarhus', profile_url: 'https://gravatar.com/janedoe' }) },
    { match: /keys\.openpgp\.org/, status: 404 },
    { match: /api\.github\.com\/search\/users/, status: 200, body: JSON.stringify({ items: [{ login: 'janedoe', html_url: 'https://github.com/janedoe' }] }) },
    { match: /cloudflare-dns\.com.*type=MX/, status: 200, body: JSON.stringify({ Answer: [{ type: 15, data: '10 mail.example.com.' }] }) },
    { match: /cloudflare-dns\.com.*type=A(&|$)/, status: 200, body: JSON.stringify({ Answer: [{ type: 1, data: '93.184.216.34' }] }) },
    { match: /cloudflare-dns\.com/, status: 200, body: JSON.stringify({}) },
    { match: /rdap\.org/, status: 200, body: JSON.stringify({ events: [{ eventAction: 'registration', eventDate: '2001-05-04T00:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Example Registrar']]] }], nameservers: [{ ldhName: 'ns1.example.com' }], status: ['active'] }) },
    { match: /crt\.sh/, status: 200, body: JSON.stringify([{ name_value: 'example.com\nwww.example.com' }, { name_value: '*.example.com\nmail.example.com' }]) },
    { match: /archive\.org\/wayback/, status: 200, body: JSON.stringify({ archived_snapshots: { closest: { available: true, url: 'http://web.archive.org/web/2020/http://example.com/', timestamp: '20200102030405' } } }) },
  ]);
  const e = await handleOsintAction('email', { email: 'Jane@Example.com ' });
  const by = Object.fromEntries(e.sources.map((s) => [s.site, s]));
  check(e.email === 'jane@example.com' && by.Gravatar.state === 'found' && /Jane Doe/.test(by.Gravatar.details) && by['keys.openpgp.org'].state === 'none' && by.GitHub.state === 'found' && /janedoe/.test(by.GitHub.details), 'an email’s public answers: a profile, no published key, an account that shows it', JSON.stringify(e.sources));
  check(e.mail[0] === '10 mail.example.com.' && e.byHand.length >= 1, 'with its domain’s mail, and places to look by hand');
  check(/email address/.test((await refused(() => handleOsintAction('email', { email: 'not-an-email' }))) ?? ''), 'something that isn’t an address is refused');
  const d = await handleOsintAction('domain', { domain: 'https://www.Example.com/path' });
  check(d.domain === 'example.com' && d.dns.A[0] === '93.184.216.34', 'a domain is cleaned to its name and its DNS read');
  check(d.registration?.registrar === 'Example Registrar' && d.registration.registered.startsWith('2001') && d.registration.nameservers[0] === 'ns1.example.com', 'with its registration from the registry');
  check(d.names.join() === 'example.com,mail.example.com,www.example.com', 'the names it has certificates for, wildcards left out', d.names.join());
  check(d.archive?.at === '20200102030405' && d.sources.length >= 3, 'an earlier copy, and where each answer came from');
  check(/domain name/.test((await refused(() => handleOsintAction('domain', { domain: 'nodot' }))) ?? ''), 'a made-up domain is refused');
  check(/doesn’t know/.test((await refused(() => handleOsintAction('breach', {}))) ?? ''), 'an unknown look-up is refused');
}

// ---- A dossier: Wikipedia + Wikidata + OpenStreetMap (stand-in `fetch`) -----------------------------------
{
  standIn([
    { match: /en\.wikipedia\.org\/w\/api\.php/, status: 200, body: JSON.stringify({ query: { pages: { '42': { title: 'Aarhus Cathedral', extract: 'Aarhus Cathedral is a cathedral in Aarhus, Denmark.', fullurl: 'https://en.wikipedia.org/wiki/Aarhus_Cathedral', coordinates: [{ lat: 56.157, lon: 10.211 }], pageprops: { wikibase_item: 'Q1399' } } } } }) },
    { match: /Special:EntityData\/Q1399\.json/, status: 200, body: JSON.stringify({ entities: { Q1399: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q2977' } } } }], P17: [{ mainsnak: { datavalue: { value: { id: 'Q35' } } } }], P571: [{ mainsnak: { datavalue: { value: { time: '+1300-01-01T00:00:00Z' } } } }], P856: [{ mainsnak: { datavalue: { value: 'https://www.aarhusdomkirke.dk' } } }] } } } }) },
    { match: /wbgetentities/, status: 200, body: JSON.stringify({ entities: { Q2977: { labels: { en: { value: 'cathedral' } } }, Q35: { labels: { en: { value: 'Denmark' } } } } }) },
    { match: /nominatim\.openstreetmap\.org/, status: 200, body: JSON.stringify([{ display_name: 'Aarhus Domkirke, Store Torv, Aarhus, Denmark', class: 'amenity', type: 'place_of_worship', lat: '56.157', lon: '10.211', osm_type: 'way', osm_id: 123, address: { city: 'Aarhus', country: 'Denmark' } }]) },
  ]);
  const d = await handleOsintAction('dossier', { q: 'Aarhus Cathedral' });
  check(d.subject === 'Aarhus Cathedral' && /cathedral in Aarhus/.test(d.wikipedia.extract) && d.wikipedia.url.includes('Aarhus_Cathedral'), 'a dossier reads Wikipedia’s summary', JSON.stringify(d.wikipedia));
  check(d.wikidata && d.wikidata.instanceOf.includes('cathedral') && d.wikidata.country.includes('Denmark') && d.wikidata.inception === '1300-01-01' && d.wikidata.website.includes('aarhusdomkirke'), 'and Wikidata’s facts with referenced items named', JSON.stringify(d.wikidata));
  check(d.osm && /Aarhus Domkirke/.test(d.osm.name) && d.osm.kind === 'amenity=place_of_worship' && d.osm.osmUrl === 'https://www.openstreetmap.org/way/123', 'and OpenStreetMap’s name, kind and page', JSON.stringify(d.osm));
  check(d.coordinates && Math.abs(d.coordinates.lat - 56.157) < 0.01 && d.links.some((l) => /news\.google/.test(l.url)), 'with a point and where to read more');
  check(/place or thing/.test((await refused(() => handleOsintAction('dossier', {}))) ?? ''), 'a dossier with nothing to look up is refused in words');
}

// ---- A company: a summary, its domain, and its public code (stand-in `fetch`) -----------------------------
{
  standIn([
    { match: /en\.wikipedia\.org\/w\/api\.php/, status: 200, body: JSON.stringify({ query: { pages: { '7': { title: 'Nordlys', extract: 'Nordlys AB is a Swedish lighting company.', fullurl: 'https://en.wikipedia.org/wiki/Nordlys', pageprops: { wikibase_item: 'Q889912' } } } } }) },
    { match: /Special:EntityData\/Q889912\.json/, status: 200, body: JSON.stringify({ entities: { Q889912: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q4830453' } } } }], P856: [{ mainsnak: { datavalue: { value: 'https://www.nordlys.example' } } }], P1128: [{ mainsnak: { datavalue: { value: { amount: '+2000' } } } }] } } } }) },
    { match: /wbgetentities/, status: 200, body: JSON.stringify({ entities: { Q4830453: { labels: { en: { value: 'business' } } } } }) },
    { match: /api\.github\.com\/search\/users/, status: 200, body: JSON.stringify({ items: [{ login: 'nordlys-group', html_url: 'https://github.com/nordlys-group' }] }) },
    { match: /cloudflare-dns\.com/, status: 200, body: JSON.stringify({ Answer: [{ type: 15, data: '10 mx.nordlys.example.' }] }) },
    { match: /rdap\.org/, status: 200, body: JSON.stringify({ events: [{ eventAction: 'registration', eventDate: '2003-01-01T00:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Reg Inc']]] }] }) },
    { match: /crt\.sh/, status: 200, body: JSON.stringify([{ name_value: 'nordlys.example\nwww.nordlys.example' }]) },
    { match: /archive\.org\/wayback/, status: 200, body: JSON.stringify({ archived_snapshots: {} }) },
  ]);
  const c = await handleOsintAction('company', { name: 'Nordlys', domain: 'nordlys.example' });
  check(c.company === 'Nordlys' && c.domain === 'nordlys.example' && /Swedish lighting/.test(c.wikipedia.extract), 'a company reads its summary');
  check(c.wikidata.employees === 2000 && c.wikidata.website.includes('nordlys.example'), 'its facts (employees, official site)', JSON.stringify(c.wikidata));
  check(c.github?.login === 'nordlys-group' && c.github.url.includes('nordlys-group'), 'its public code organisation');
  check(c.registration?.registration?.registrar === 'Reg Inc' && c.registration.names.includes('nordlys.example'), 'and its website’s registration and certificate names');
  check(/Which company/.test((await refused(() => handleOsintAction('company', {}))) ?? ''), 'a company with nothing to look up is refused in words');
}

globalThis.fetch = realFetch;
server.close();
finish();
