// freehire (https://freehire.me), the job search's source: a free, keyless public API that sends no CORS headers,
// so a browser page can't call it directly. This forwards only its public read endpoints, names LiferOS in the
// User-Agent (freehire asks callers to say who they are), and keeps answers for a few minutes so the same search
// isn't sent twice. The desktop app serves it through vite-plugins/jobSources.mjs, the website through
// netlify/functions/jobs.mjs, both at /api/liferos/jobs/freehire/<path>.

export const FREEHIRE_PREFIX = '/api/liferos/jobs/freehire/';
const UPSTREAM = 'https://freehire.me/api/v1/';
const USER_AGENT = 'liferos/job-search';
const CACHE_MS = 5 * 60 * 1000;
const CACHE_MAX = 200;

// Public, read-only endpoints only (see freehire.me/openapi.yaml).
const ALLOWED = [/^jobs\/search$/, /^jobs\/facets$/, /^jobs\/[a-z0-9-]+$/, /^jobs\/[a-z0-9-]+\/similar$/, /^agent\/jobs\/search$/, /^suggest$/, /^geo\/cities$/, /^companies$/, /^companies\/[a-z0-9-]+$/];

const cache = new Map(); // url -> { at, status, body, headers }

function remember(url, entry) {
  cache.set(url, entry);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

const json = (status, value) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

/** One request to freehire: `rest` is what follows the prefix (`jobs/search?q=…`). Answers { status, headers, body }. */
export async function freehireRequest(rest) {
  const [path, query = ''] = rest.split('?');
  if (!ALLOWED.some((pattern) => pattern.test(path))) return json(404, { error: 'Not a public job-search endpoint.' });
  const url = `${UPSTREAM}${path}${query ? `?${query}` : ''}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return { status: hit.status, headers: { ...hit.headers, 'x-liferos-cache': 'hit' }, body: hit.body };
  try {
    const upstream = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const body = await upstream.text();
    const headers = { 'content-type': upstream.headers.get('content-type') ?? 'application/json' };
    for (const h of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after']) {
      const v = upstream.headers.get(h);
      if (v) headers[h] = v;
    }
    if (upstream.ok) remember(url, { at: Date.now(), status: upstream.status, body, headers });
    return { status: upstream.status, headers, body };
  } catch (error) {
    return json(502, { error: `freehire couldn’t be reached (${error instanceof Error ? error.message : String(error)}).` });
  }
}
