// What every LiferOS function on the website checks before it does anything (netlify/functions/*.mjs).
//
// The functions reach mail servers, Mailjet and freehire for the browser, so without these checks anyone on the
// internet could use them, for example to send spam through someone's mailbox. A request must come from the
// LiferOS website itself, carry the sign-in of a person in this LiferOS (their Supabase session, checked with
// Supabase and against liferos_people), and stay within a per-person rate. The online project is the one the website
// was built for: Netlify's VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, which functions read at run time too. No
// other key is needed, and none is ever sent back.

import { createHash } from 'node:crypto';

const MEMBER_FRESH_MS = 5 * 60 * 1000;
const members = new Map(); // sha256(token) -> { id, until }
const recent = new Map(); // `${what}|${person}` -> { at, count }
const WINDOW_MS = 60_000;

/** A JSON answer, never cached. */
export function reply(status, value, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

/** Only LiferOS's own pages: a page on another site can't make a signed-in browser call these. */
function fromThisSite(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return request.method === 'GET';
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function tooMany(key, perMinute) {
  const now = Date.now();
  const entry = recent.get(key);
  if (!entry || now - entry.at > WINDOW_MS) {
    recent.set(key, { at: now, count: 1 });
    if (recent.size > 500) recent.delete(recent.keys().next().value);
    return false;
  }
  entry.count += 1;
  return entry.count > perMinute;
}

/** The person in this LiferOS whose sign-in the request carries, or null. */
async function memberOf(token) {
  const url = (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !key) throw Object.assign(new Error('This LiferOS isn’t set up yet: its online project is missing from the site’s settings.'), { status: 503 });

  const hash = createHash('sha256').update(token).digest('hex');
  const known = members.get(hash);
  if (known && known.until > Date.now()) return known.id;

  const headers = { apikey: key, authorization: `Bearer ${token}` };
  const user = await fetch(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(8000) });
  if (!user.ok) return null;
  const { id } = await user.json();
  if (typeof id !== 'string' || !id) return null;
  // Everyone who can sign in is invited, but only people in this LiferOS may use its functions.
  const row = await fetch(`${url}/rest/v1/liferos_people?select=id&id=eq.${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(8000) });
  const rows = row.ok ? await row.json() : [];
  if (!Array.isArray(rows) || rows.length === 0) return null;

  members.set(hash, { id, until: Date.now() + MEMBER_FRESH_MS });
  if (members.size > 200) members.delete(members.keys().next().value);
  return id;
}

/**
 * Lets a request in, or answers why not. `what` names the function in messages and rate counts.
 * Answers { person } or { response }.
 */
export async function admit(request, { what, perMinute }) {
  if (!fromThisSite(request)) return { response: reply(403, { error: `Only LiferOS itself can use its ${what}.` }) };
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return { response: reply(401, { error: 'Sign in to LiferOS again, then try once more.' }) };
  let person;
  try {
    person = await memberOf(token);
  } catch (error) {
    return { response: reply(error?.status ?? 502, { error: error?.status ? error.message : 'LiferOS couldn’t check your sign-in just now. Try again in a moment.' }) };
  }
  if (!person) return { response: reply(401, { error: 'Your sign-in has run out or isn’t part of this LiferOS. Sign in again.' }) };
  if (tooMany(`${what}|${person}`, perMinute)) return { response: reply(429, { error: `Too many requests to the ${what} in a minute. Wait a moment and try again.` }) };
  return { person };
}
