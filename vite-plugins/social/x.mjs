// X (Twitter) for LiferOS's social relay: sign-in with OAuth 2.0 and PKCE (the person's own X developer app), then posts,
// pictures, replies and numbers through X's v2 API. Written from X's public API documentation. Everything here is
// given the account's sign-in with each request and keeps nothing.
//
// What the person needs: an app at developer.x.com with "User authentication" on (OAuth 2.0), the redirect address LiferOS
// shows registered, and the app's Client ID (and Client Secret when it is a confidential app). X's free access allows
// a small number of posts a day; when X says to slow down, LiferOS waits as X says.

import { SocialError, basicAuth, call, endpointOf, formBody, outcome, reasonOf, refusal, text } from './common.mjs';

const API = () => endpointOf('x', 'api', 'https://api.x.com');
const AUTH = () => endpointOf('x', 'auth', 'https://x.com');
const SCOPES = 'tweet.read tweet.write users.read media.write offline.access';
const WHO = 'X';
const REFUSAL = { signIn: [401] };
/** A token is renewed when it has this little time left. */
const RENEW_MS = 2 * 60 * 1000;

const bearer = (secret) => ({ Authorization: `Bearer ${secret.accessToken}` });

function tokenRequest(fields, secret) {
  const clientId = text(secret.clientId, 200);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', ...(secret.clientSecret ? { Authorization: basicAuth(clientId, secret.clientSecret) } : {}) };
  return call(`${API()}/2/oauth2/token`, { method: 'POST', headers, body: formBody({ ...fields, client_id: clientId }) });
}

function tokensFrom(json, now = Date.now()) {
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: json.expires_in ? now + Number(json.expires_in) * 1000 : undefined };
}

export const x = {
  label: WHO,

  /** The address the person is sent to, to say yes to LiferOS. */
  authorize({ clientId, redirectUri, state, challenge }) {
    const query = formBody({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' });
    return `${AUTH()}/i/oauth2/authorize?${query}`;
  },

  /** What the code from the sign-in becomes: the tokens, and who the account is. */
  async exchange({ clientId, clientSecret, redirectUri, code, verifier }) {
    const secret = { clientId, clientSecret };
    const got = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }, secret);
    if (got.status !== 200 || !got.json?.access_token) throw new SocialError(`X didn’t accept the sign-in${reasonOf(got.json) ? `: ${reasonOf(got.json)}` : ''}. Check the Client ID and Secret, and that the redirect address is registered in your X app.`, 400);
    const signedIn = { ...secret, ...tokensFrom(got.json) };
    const who = await this.who(signedIn);
    return { accounts: [{ ...profile(who), secret: { ...signedIn, userId: who.id, username: who.username } }] };
  },

  /** The sign-in as it should be used now: renewed if it is about to run out. `renewed` is set when it changed. */
  async fresh(secret) {
    if (!text(secret?.accessToken, 2000)) throw outcome('sign-in', 'X doesn’t have a sign-in for this account. Sign it in again.');
    if (!secret.expiresAt || secret.expiresAt - Date.now() > RENEW_MS) return { secret, renewed: false };
    if (!secret.refreshToken) throw outcome('sign-in', 'X’s sign-in has run out. Sign the account in again.');
    const got = await tokenRequest({ grant_type: 'refresh_token', refresh_token: secret.refreshToken }, secret);
    if (got.status !== 200 || !got.json?.access_token) {
      if (got.status >= 500) throw outcome('temporary', 'X had a problem renewing the sign-in. LiferOS tries again shortly.');
      throw outcome('sign-in', 'X wouldn’t renew the sign-in. Sign the account in again.');
    }
    return { secret: { ...secret, ...tokensFrom(got.json), refreshToken: got.json.refresh_token ?? secret.refreshToken }, renewed: true };
  },

  async who(secret) {
    const me = await call(`${API()}/2/users/me?user.fields=profile_image_url,public_metrics`, { headers: bearer(secret) });
    if (me.status !== 200 || !me.json?.data?.id) throw refusal(me.status, me.response, reasonOf(me.json), WHO, REFUSAL);
    return me.json.data;
  },

  async check({ secret }) {
    const who = await this.who(secret);
    return { ok: true, ...profile(who), limits: {} };
  },

  async publish({ secret, text: words, pictures, replyTo, recheck }) {
    const me = secret.userId;
    if (recheck && me) {
      // A try that may already have gone through: look at the account's latest posts for the same words.
      const mine = await call(`${API()}/2/users/${encodeURIComponent(me)}/tweets?max_results=10&tweet.fields=created_at`, { headers: bearer(secret) });
      const same = (mine.json?.data ?? []).find((t) => sameWords(t.text, words) && Date.now() - Date.parse(t.created_at) < 60 * 60 * 1000);
      if (same) return { ok: true, posted: postedFrom(same.id, secret) };
    }
    const media = [];
    for (const picture of pictures) {
      const form = new FormData();
      form.append('media', new Blob([picture.data], { type: picture.type }), `picture.${picture.type.split('/')[1]}`);
      form.append('media_category', picture.type === 'image/gif' ? 'tweet_gif' : 'tweet_image');
      const up = await call(`${API()}/2/media/upload`, { method: 'POST', headers: bearer(secret), body: form, timeout: 60_000 });
      const id = up.json?.data?.id ?? up.json?.media_id_string;
      if (!(up.status === 200 || up.status === 201) || !id) throw refusal(up.status, up.response, reasonOf(up.json), WHO, REFUSAL);
      media.push(String(id));
      if (picture.alt) await call(`${API()}/2/media/metadata`, { method: 'POST', headers: { ...bearer(secret), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: String(id), metadata: { alt_text: { text: picture.alt.slice(0, 1000) } } }) }).catch(() => null);
    }
    const sent = await call(`${API()}/2/tweets`, {
      method: 'POST',
      headers: { ...bearer(secret), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: words, ...(media.length ? { media: { media_ids: media } } : {}), ...(replyTo?.parent?.id ? { reply: { in_reply_to_tweet_id: String(replyTo.parent.id) } } : {}) }),
    });
    if (!(sent.status === 200 || sent.status === 201) || !sent.json?.data?.id) throw refusal(sent.status, sent.response, reasonOf(sent.json), WHO, REFUSAL);
    return { ok: true, posted: postedFrom(sent.json.data.id, secret) };
  },

  async metrics({ secret, ids }) {
    const who = await this.who(secret);
    const stats = {};
    for (let i = 0; i < ids.length; i += 100) {
      const group = ids.slice(i, i + 100);
      const got = await call(`${API()}/2/tweets?ids=${group.map(encodeURIComponent).join(',')}&tweet.fields=public_metrics`, { headers: bearer(secret) }).catch(() => null);
      for (const tweet of got?.json?.data ?? []) {
        const m = tweet.public_metrics ?? {};
        stats[tweet.id] = { likes: Number(m.like_count) || 0, reposts: (Number(m.retweet_count) || 0) + (Number(m.quote_count) || 0), replies: Number(m.reply_count) || 0 };
      }
    }
    const m = who.public_metrics ?? {};
    return { ok: true, followers: Number(m.followers_count) || 0, following: Number(m.following_count) || 0, posts: Number(m.tweet_count) || 0, stats };
  },
};

/** X shortens every address in a post, so two posts match when their words match with addresses taken out. */
const sameWords = (a, b) => String(a).replace(/https?:\/\/\S+/g, 'U').trim() === String(b).replace(/https?:\/\/\S+/g, 'U').trim();

function profile(who) {
  return { handle: `@${who.username}`, name: text(who.name, 100) || who.username, picture: text(who.profile_image_url, 500) || undefined, profileUrl: `https://x.com/${who.username}` };
}

function postedFrom(id, secret) {
  return { id: String(id), url: `https://x.com/${secret.username ?? 'i'}/status/${id}` };
}
