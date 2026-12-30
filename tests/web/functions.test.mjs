// The website's functions (netlify/functions) and its secrets check (scripts/web-check.mjs), in plain Node:
// - only LiferOS's own pages, with the sign-in of a person in this LiferOS, get in (another site, no sign-in, a
//   sign-in that ran out, an account that isn't part of this LiferOS: refused), and a person's rate is limited;
// - a sign-in is checked with Supabase once, then remembered for a few minutes;
// - each function answers as the desktop app's module does (the mail relay still refuses private networks, an
//   unknown Mailjet request, a job-search path that isn't public), and too big a request is refused in words;
// - the secrets check finds keys planted in a build and passes a clean one.
// A stand-in Supabase answers (tests/web/standins.mjs); nothing reaches the internet or a real project.
//
// Run: npm run test:web

import fs from 'node:fs';
import path from 'node:path';
import { check, finish, outDir } from '../helpers.mjs';
import { MEMBER, OUTSIDER, startSupabase } from './standins.mjs';

const supabase = await startSupabase(54391);
process.env.VITE_SUPABASE_URL = supabase.url;
process.env.VITE_SUPABASE_ANON_KEY = 'standin-anon-key';

const mail = (await import('../../netlify/functions/mail.mjs')).default;
const mailjet = (await import('../../netlify/functions/mailjet.mjs')).default;
const social = (await import('../../netlify/functions/social.mjs')).default;
const jobs = (await import('../../netlify/functions/jobs.mjs')).default;

const SITE = 'https://liferos.example.com';
const request = (route, { method = 'POST', token = MEMBER.token, site = 'same-origin', body } = {}) =>
  new Request(`${SITE}${route}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(site ? { 'sec-fetch-site': site } : {}) },
    body: method === 'GET' ? undefined : (body ?? '{}'),
  });
const answer = async (response) => ({ status: response.status, json: await response.json().catch(() => null) });

// ---- Who gets in -------------------------------------------------------------------------------------------------
{
  const cross = await answer(await jobs(request('/api/liferos/jobs/freehire/jobs/search', { method: 'GET', site: 'cross-site' })));
  check(cross.status === 403, 'another site is refused', JSON.stringify(cross));
  const none = await answer(await jobs(request('/api/liferos/jobs/freehire/jobs/search', { method: 'GET', token: null })));
  check(none.status === 401 && /Sign in/.test(none.json?.error ?? ''), 'no sign-in is refused, in words', JSON.stringify(none));
  const forged = await answer(await jobs(request('/api/liferos/jobs/freehire/jobs/search', { method: 'GET', token: 'not-a-real-token' })));
  check(forged.status === 401, 'a sign-in Supabase doesn’t know is refused', JSON.stringify(forged));
  const outsider = await answer(await mail(request('/api/liferos/mail/folders', { token: OUTSIDER.token })));
  check(outsider.status === 401 && /isn’t part of this LiferOS/.test(outsider.json?.error ?? ''), 'an account outside this LiferOS is refused', JSON.stringify(outsider));

  const before = supabase.calls.get('/auth/v1/user') ?? 0;
  const member = await answer(await jobs(request('/api/liferos/jobs/freehire/not/public', { method: 'GET' })));
  check(member.status === 404 && /Not a public job-search endpoint/.test(member.json?.error ?? ''), 'a member gets through to the job search (a path that isn’t public is still refused)', JSON.stringify(member));
  await jobs(request('/api/liferos/jobs/freehire/not/public', { method: 'GET' }));
  check((supabase.calls.get('/auth/v1/user') ?? 0) === before + 1, 'the sign-in is checked with Supabase once, then remembered');

  const wrongMethod = await answer(await mail(request('/api/liferos/mail/folders', { method: 'GET' })));
  check(wrongMethod.status === 405, 'mail takes POST only', JSON.stringify(wrongMethod));
}

// ---- Each function answers as the desktop's module does --------------------------------------------------------
{
  const unknown = await answer(await mail(request('/api/liferos/mail/nothing-like-this')));
  check(unknown.status === 404 && unknown.json?.error === 'Unknown mail action.', 'mail: an unknown action', JSON.stringify(unknown));

  const inside = await answer(
    await mail(request('/api/liferos/mail/folders', { body: JSON.stringify({ account: { email: 'me@example.com', password: 'x', imap: { host: 'localhost', port: 993 } } }) })),
  );
  check(inside.status === 400 && /private network/.test(inside.json?.error ?? ''), 'mail: a mail server on a private network is refused (no relaying inside a network)', JSON.stringify(inside));

  const tooBig = await answer(await mail(request('/api/liferos/mail/send', { body: JSON.stringify({ pad: 'x'.repeat(6 * 1024 * 1024) }) })));
  check(tooBig.status === 413 && /too much/.test(tooBig.json?.error ?? ''), 'mail: too big a request is refused in words', JSON.stringify(tooBig).slice(0, 200));

  const mj = await answer(await mailjet(request('/api/liferos/mailjet/nothing-like-this')));
  check(mj.status === 404 && /doesn’t know that request/.test(mj.json?.error ?? ''), 'Mailjet: an unknown request', JSON.stringify(mj));

  const sc = await answer(await social(request('/api/liferos/social/nothing-like-this', { body: JSON.stringify({ provider: 'mastodon', server: 'mastodon.example', secret: { token: 'x' } }) })));
  check(sc.status === 404 && /doesn’t know that social request/.test(sc.json?.error ?? ''), 'Social: an unknown request', JSON.stringify(sc));
  const scInside = await answer(await social(request('/api/liferos/social/check', { body: JSON.stringify({ provider: 'mastodon', server: 'https://127.0.0.1', secret: { token: 'x' } }) })));
  check(scInside.status === 400 && /private network/.test(scInside.json?.error ?? ''), 'Social: a server on a private network is refused (no relaying inside a network)', JSON.stringify(scInside));
  const scPlain = await answer(await social(request('/api/liferos/social/check', { body: JSON.stringify({ provider: 'mastodon', server: 'http://mastodon.example', secret: { token: 'x' } }) })));
  check(scPlain.status === 400 && /https only/.test(scPlain.json?.error ?? ''), 'Social: servers are reached over https only', JSON.stringify(scPlain));
  const scBig = await answer(await social(request('/api/liferos/social/publish', { body: JSON.stringify({ pad: 'x'.repeat(6 * 1024 * 1024) }) })));
  check(scBig.status === 413 && /too much/.test(scBig.json?.error ?? ''), 'Social: too big a request is refused in words', JSON.stringify(scBig).slice(0, 200));
}

// ---- A person's rate ---------------------------------------------------------------------------------------------
{
  let limited = null;
  for (let i = 0; i < 130 && !limited; i++) {
    const r = await jobs(request('/api/liferos/jobs/freehire/not/public', { method: 'GET' }));
    if (r.status === 429) limited = await answer(r);
  }
  check(limited && /Too many requests/.test(limited.json?.error ?? ''), 'the job search stops a person at 120 requests a minute', JSON.stringify(limited));
}

// ---- The secrets check ---------------------------------------------------------------------------------------------
{
  const { checkWebsite } = await import('../../scripts/web-check.mjs');
  const dir = outDir('web', 'check-dist');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><script src="/assets/main.js"></script>');
  fs.writeFileSync(path.join(dir, 'assets', 'main.js'), 'const url = "https://abcdefghijklmnopqrst.supabase.co"; const ok = "sb_publishable_abc";');
  process.env.LIFEROS_WEB_DIST = dir;
  // The module reads the folder when it's loaded: load it again for this folder.
  const fresh = await import(`../../scripts/web-check.mjs?dist=${Date.now()}`);
  check(fresh.checkWebsite().length === 0, 'a clean build passes', JSON.stringify(fresh.checkWebsite()));
  check(fresh.builtProject() === 'abcdefghijklmnopqrst', 'the check says which online project a build talks to');

  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const serviceRole = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ iss: 'supabase', role: 'service_role', iat: 1 })}.${'s'.repeat(43)}`;
  fs.writeFileSync(path.join(dir, 'assets', 'leak.js'), `const a = "${serviceRole}"; const b = "sk-or-v1-${'a1'.repeat(32)}"; const c = "sb_secret_${'Z'.repeat(30)}";`);
  fs.writeFileSync(path.join(dir, '.env.local'), 'X=1');
  const found = fresh.checkWebsite().join('\n');
  check(/service-role key/.test(found), 'a service-role key is found', found);
  check(/OpenRouter key/.test(found), 'an OpenRouter key is found', found);
  check(/Supabase secret key/.test(found), 'a Supabase secret key is found', found);
  check(/a \.env file would be uploaded/.test(found), 'a .env file among the files is found', found);
  check(!found.includes('sk-or-v1-a1a1'), 'the check never prints a value it found');
  void checkWebsite;
}

supabase.server.close();
finish();
