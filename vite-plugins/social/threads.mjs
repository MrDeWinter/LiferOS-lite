// Threads for LiferOS's social relay: sign-in with Threads' own OAuth (the person's own Meta app with the Threads use case;
// until the app is reviewed it works for the app's own account and the Threads testers added to it, which is enough for
// posting to your own account), then text posts and a thread as replies. Written from Meta's public Threads API
// documentation. Threads only takes a picture from a public web address, which LiferOS can't give it, so no pictures go
// (the composer says so). A sign-in lasts 60 days and renews itself: the first day after it is made, and from then on
// whenever less than a month is left, each time the relay is used. Followers and numbers need a further permission
// (threads_manage_insights) that LiferOS doesn't ask for, so Reports has none for Threads.

import { SocialError, call, endpointOf, formBody, outcome, reasonOf, refusal, text } from './common.mjs';

const GRAPH = () => endpointOf('threads', 'api', 'https://graph.threads.com');
const AUTH = () => endpointOf('threads', 'auth', 'https://threads.com');
const SCOPES = 'threads_basic,threads_content_publish';
const WHO = 'Threads';
const DAY = 86_400_000;
const READY_WAIT_MS = 30_000;

const said = (json) => reasonOf(json) || text(json?.error_message, 300);

/** Meta's own error codes: 190 is a sign-in that no longer works; 4, 17, 32 and 613 are "slow down". */
function failure(res) {
  const code = res.json?.error?.code ?? res.json?.code;
  if (code === 190 || res.status === 401) return outcome('sign-in', `${WHO} no longer accepts this sign-in. Sign the account in again.`);
  if ([4, 17, 32, 613].includes(code) || res.status === 429) return outcome('rate-limit', `${WHO} says to slow down.`, 600);
  if (res.status >= 500 || [1, 2].includes(code)) return outcome('temporary', `${WHO} had a problem. LiferOS tries again shortly.`);
  return refusal(res.status, res.response, said(res.json), WHO, { signIn: [] });
}

const at = (path, fields) => `${GRAPH()}/v1.0/${path}?${formBody(fields)}`;
const post = (path, fields) => call(`${GRAPH()}/v1.0/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: formBody(fields) });

async function profile(userId, token) {
  const got = await call(at(userId, { fields: 'id,username,name,threads_profile_picture_url', access_token: token }));
  if (got.status !== 200 || !got.json?.id) throw failure(got);
  return got.json;
}

const shown = (who) => {
  const username = text(who.username, 100);
  return { handle: username ? `@${username}` : text(who.name, 100) || 'Threads', name: text(who.name, 100) || username || 'Threads', picture: text(who.threads_profile_picture_url, 500) || undefined, profileUrl: username ? `https://www.threads.com/@${username}` : undefined, limits: { maxChars: 500, maxImages: 0 } };
};

export const threads = {
  label: WHO,
  /** The relay refuses a picture for this network rather than leaving it out of a post. */
  takesNoPictures: true,

  authorize({ clientId, redirectUri, state }) {
    return `${AUTH()}/oauth/authorize?${formBody({ client_id: clientId, redirect_uri: redirectUri, scope: SCOPES, response_type: 'code', state })}`;
  },

  /** The code becomes a short sign-in (an hour), which is made a long one (60 days) at once. */
  async exchange({ clientId, clientSecret, redirectUri, code }) {
    if (!clientSecret) throw new SocialError('Threads needs the app’s Threads App Secret too.', 400);
    const short = await call(`${GRAPH()}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }),
    });
    if (short.status !== 200 || !short.json?.access_token || !short.json?.user_id) {
      throw new SocialError(`Threads didn’t accept the sign-in${said(short.json) ? `: ${said(short.json)}` : ''}. Check the Threads App ID and Secret (not the Facebook ones), and that the redirect address is registered in your Meta app.`, 400);
    }
    const long = await call(`${GRAPH()}/access_token?${formBody({ grant_type: 'th_exchange_token', client_secret: clientSecret, access_token: short.json.access_token })}`);
    const token = long.json?.access_token ?? short.json.access_token;
    const lasts = Number(long.json?.expires_in) || 3600;
    const userId = String(short.json.user_id);
    const who = await profile(userId, token);
    return { accounts: [{ ...shown(who), secret: { clientId, clientSecret, accessToken: token, userId, username: text(who.username, 100), expiresAt: Date.now() + lasts * 1000, issuedAt: Date.now() } }] };
  },

  /** A long sign-in is renewed (after its first day) once less than a month is left; the new one is handed back. */
  async fresh(secret) {
    if (!text(secret?.accessToken, 2000) || !secret?.userId) throw outcome('sign-in', 'Threads doesn’t have a sign-in for this account. Sign it in again.');
    const left = (secret.expiresAt ?? 0) - Date.now();
    if (secret.expiresAt && left <= 0) throw outcome('sign-in', 'Threads’ sign-in has run out (it lasts 60 days). Sign the account in again.');
    const old = Date.now() - (secret.issuedAt ?? 0) > DAY + 3_600_000;
    if (secret.expiresAt && left < 30 * DAY && old) {
      const got = await call(`${GRAPH()}/refresh_access_token?${formBody({ grant_type: 'th_refresh_token', access_token: secret.accessToken })}`);
      if (got.status === 200 && got.json?.access_token) {
        return { renewed: true, secret: { ...secret, accessToken: got.json.access_token, expiresAt: Date.now() + (Number(got.json.expires_in) || 5_184_000) * 1000, issuedAt: Date.now() } };
      }
      // A refusal here isn't final while the sign-in still works: it is tried again next time.
    }
    return { secret, renewed: false };
  },

  async check({ secret }) {
    return { ok: true, ...shown(await profile(secret.userId, secret.accessToken)) };
  },

  async publish({ secret, text: words, replyTo }) {
    const made = await post(`${secret.userId}/threads`, { media_type: 'TEXT', text: words, access_token: secret.accessToken, ...(replyTo?.parent?.id ? { reply_to_id: replyTo.parent.id } : {}) });
    if (made.status !== 200 || !made.json?.id) throw failure(made);
    const container = String(made.json.id);
    // The container is made into a post once Threads says it is ready (a text takes a moment, if that).
    const until = Date.now() + READY_WAIT_MS;
    for (;;) {
      const state = await call(at(container, { fields: 'status,error_message', access_token: secret.accessToken }));
      const status = state.json?.status;
      if (state.status === 200 && status === 'ERROR') throw outcome('rejected', `Threads refused it${state.json?.error_message ? `: ${text(state.json.error_message, 300)}` : ''}.`);
      if (state.status !== 200 || !status || status === 'FINISHED' || status === 'PUBLISHED') break;
      if (Date.now() > until) throw outcome('temporary', 'Threads is still preparing the post. LiferOS tries again shortly.');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const sent = await post(`${secret.userId}/threads_publish`, { creation_id: container, access_token: secret.accessToken });
    if (sent.status !== 200 || !sent.json?.id) throw failure(sent);
    const id = String(sent.json.id);
    const link = await call(at(id, { fields: 'permalink', access_token: secret.accessToken })).catch(() => null);
    return { ok: true, posted: { id, url: text(link?.json?.permalink, 500) || (secret.username ? `https://www.threads.com/@${secret.username}` : undefined) } };
  },

  /** Numbers need threads_manage_insights, which LiferOS doesn't ask for: the sign-in is checked, and there are none. */
  async metrics({ secret }) {
    await profile(secret.userId, secret.accessToken);
    return { ok: true, followers: null, following: null, posts: null, stats: {} };
  },
};
