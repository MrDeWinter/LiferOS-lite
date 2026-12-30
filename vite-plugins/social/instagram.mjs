// Instagram for LiferOS's social relay: "Instagram API with Instagram Login" (Business Login for Instagram), through the
// person's own Meta app, for a professional (Business or Creator) Instagram account. Written from Meta's public Instagram
// Platform documentation. A post is a picture (or up to ten, a carousel) with a caption; words alone aren't a post here.
// Instagram fetches each picture itself from a public address, so the page hands the addresses over (outbox.ts: the pictures
// wait in the person's online outbox for about a minute and are deleted after) and this module never sees the picture's bytes.
// A sign-in lasts 60 days and renews itself, as Threads' does. Videos (Reels) and stories are not offered yet.

import { SocialError, call, endpointOf, formBody, outcome, reasonOf, refusal, text } from './common.mjs';

const GRAPH = () => endpointOf('instagram', 'api', 'https://graph.instagram.com');
const TOKEN = () => endpointOf('instagram', 'token', 'https://api.instagram.com');
const AUTH = () => endpointOf('instagram', 'auth', 'https://www.instagram.com');
const VERSION = 'v26.0';
const SCOPES = 'instagram_business_basic,instagram_business_content_publish';
const WHO = 'Instagram';
const DAY = 86_400_000;
const READY_WAIT_MS = 60_000;

/** Meta's own words where they help ("error_user_msg" is written for the person), else the usual reason. */
const said = (json) => text(json?.error?.error_user_msg, 300) || reasonOf(json) || text(json?.error_message, 300);

/** 190 is a sign-in that no longer works; 4, 17, 32, 613 and 9 are "slow down"; 1 and 2 are Meta's own hiccups. */
function failure(res) {
  const code = res.json?.error?.code ?? res.json?.code;
  if (code === 190 || res.status === 401) return outcome('sign-in', `${WHO} no longer accepts this sign-in. Sign the account in again.`);
  if ([4, 9, 17, 32, 613].includes(code) || res.status === 429) return outcome('rate-limit', `${WHO} says to slow down.`, 900);
  if (res.status >= 500 || [1, 2].includes(code)) return outcome('temporary', `${WHO} had a problem. LiferOS tries again shortly.`);
  return refusal(res.status, res.response, said(res.json), WHO, { signIn: [] });
}

const at = (path, fields) => `${GRAPH()}/${VERSION}/${path}?${formBody(fields)}`;
const post = (path, fields) => call(`${GRAPH()}/${VERSION}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: formBody(fields) });

async function profile(token) {
  const got = await call(at('me', { fields: 'user_id,username,name,account_type,profile_picture_url', access_token: token }));
  if (got.status !== 200 || !(got.json?.user_id || got.json?.id)) throw failure(got);
  return got.json;
}

const shown = (who) => {
  const username = text(who.username, 100);
  return {
    handle: username ? `@${username}` : text(who.name, 100) || 'Instagram',
    name: text(who.name, 100) || username || 'Instagram',
    picture: text(who.profile_picture_url, 500) || undefined,
    profileUrl: username ? `https://www.instagram.com/${username}/` : undefined,
    limits: { maxChars: 2200, maxImages: 10 },
  };
};

/** A container Instagram is still making ready is waited for; one that failed is said in words. */
async function waitUntilReady(container, token) {
  const until = Date.now() + READY_WAIT_MS;
  for (;;) {
    const state = await call(at(container, { fields: 'status_code', access_token: token }));
    const status = state.json?.status_code;
    if (state.status === 200 && status === 'ERROR') throw outcome('rejected', `Instagram couldn’t use the picture${state.json?.status ? `: ${text(state.json.status, 300)}` : ''}. It takes JPEG pictures between 4:5 and 1.91:1.`);
    if (state.status === 200 && status === 'EXPIRED') throw outcome('temporary', 'Instagram let the picture’s turn run out. LiferOS tries again shortly.');
    if (state.status !== 200 || !status || status === 'FINISHED' || status === 'PUBLISHED') return;
    if (Date.now() > until) throw outcome('temporary', 'Instagram is still preparing the picture. LiferOS tries again shortly.');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

export const instagram = {
  label: WHO,
  /** The page hands over public addresses for the pictures (the online outbox) rather than the pictures themselves. */
  takesPictureUrls: true,
  /** A post without a picture is no post. */
  needsPicture: true,

  authorize({ clientId, redirectUri, state }) {
    return `${AUTH()}/oauth/authorize?${formBody({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, state })}`;
  },

  /** The code becomes a short sign-in (an hour), which is made a long one (60 days) at once. */
  async exchange({ clientId, clientSecret, redirectUri, code }) {
    if (!clientSecret) throw new SocialError('Instagram needs the app’s Instagram App Secret too.', 400);
    const short = await call(`${TOKEN()}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }),
    });
    // Meta answers either with the sign-in itself or with a list of one.
    const first = Array.isArray(short.json?.data) ? short.json.data[0] : short.json;
    if (short.status !== 200 || !first?.access_token) {
      throw new SocialError(`Instagram didn’t accept the sign-in${said(short.json) || text(short.json?.error_message, 300) ? `: ${said(short.json) || text(short.json?.error_message, 300)}` : ''}. Check the Instagram App ID and Secret (not the Facebook ones), that the redirect address is registered, and that this Instagram account is added to your app.`, 400);
    }
    const long = await call(`${GRAPH()}/access_token?${formBody({ grant_type: 'ig_exchange_token', client_secret: clientSecret, access_token: first.access_token })}`);
    const token = long.json?.access_token ?? first.access_token;
    const lasts = Number(long.json?.expires_in) || 3600;
    const who = await profile(token);
    const userId = String(who.user_id ?? who.id);
    return { accounts: [{ ...shown(who), secret: { clientId, clientSecret, accessToken: token, userId, username: text(who.username, 100), expiresAt: Date.now() + lasts * 1000, issuedAt: Date.now() } }] };
  },

  /** A long sign-in is renewed (after its first day) once less than a month is left; the new one is handed back. */
  async fresh(secret) {
    if (!text(secret?.accessToken, 2000) || !secret?.userId) throw outcome('sign-in', 'Instagram doesn’t have a sign-in for this account. Sign it in again.');
    const left = (secret.expiresAt ?? 0) - Date.now();
    if (secret.expiresAt && left <= 0) throw outcome('sign-in', 'Instagram’s sign-in has run out (it lasts 60 days). Sign the account in again.');
    const old = Date.now() - (secret.issuedAt ?? 0) > DAY + 3_600_000;
    if (secret.expiresAt && left < 30 * DAY && old) {
      const got = await call(`${GRAPH()}/refresh_access_token?${formBody({ grant_type: 'ig_refresh_token', access_token: secret.accessToken })}`);
      if (got.status === 200 && got.json?.access_token) {
        return { renewed: true, secret: { ...secret, accessToken: got.json.access_token, expiresAt: Date.now() + (Number(got.json.expires_in) || 5_184_000) * 1000, issuedAt: Date.now() } };
      }
      // A refusal here isn't final while the sign-in still works: it is tried again next time.
    }
    return { secret, renewed: false };
  },

  async check({ secret }) {
    const who = await profile(secret.accessToken);
    // Only professional accounts can post through the API.
    if (who.account_type && !/BUSINESS|MEDIA_CREATOR|CREATOR/i.test(String(who.account_type))) {
      throw outcome('rejected', 'This Instagram account is a personal one. Instagram only lets professional (Business or Creator) accounts post through apps: in the Instagram app, Settings → Account type and tools → Switch to professional account (it’s free).');
    }
    return { ok: true, ...shown(who) };
  },

  async publish({ secret, text: words, pictureUrls }) {
    const token = secret.accessToken;
    const id = secret.userId;
    const caption = words.trim() ? { caption: words } : {};
    let container;
    if (pictureUrls.length === 1) {
      const made = await post(`${id}/media`, { image_url: pictureUrls[0], ...caption, access_token: token });
      if (made.status !== 200 || !made.json?.id) throw failure(made);
      container = String(made.json.id);
    } else {
      // A carousel: each picture is its own item, then one container holds them in order.
      const children = [];
      for (const url of pictureUrls) {
        const item = await post(`${id}/media`, { image_url: url, is_carousel_item: 'true', access_token: token });
        if (item.status !== 200 || !item.json?.id) throw failure(item);
        children.push(String(item.json.id));
      }
      for (const child of children) await waitUntilReady(child, token);
      const made = await post(`${id}/media`, { media_type: 'CAROUSEL', children: children.join(','), ...caption, access_token: token });
      if (made.status !== 200 || !made.json?.id) throw failure(made);
      container = String(made.json.id);
    }
    await waitUntilReady(container, token);
    const sent = await post(`${id}/media_publish`, { creation_id: container, access_token: token });
    if (sent.status !== 200 || !sent.json?.id) throw failure(sent);
    const mediaId = String(sent.json.id);
    const link = await call(at(mediaId, { fields: 'permalink', access_token: token })).catch(() => null);
    return { ok: true, posted: { id: mediaId, url: text(link?.json?.permalink, 500) || (secret.username ? `https://www.instagram.com/${secret.username}/` : undefined) } };
  },

  /** Followers, and the likes and comments of the recent posts LiferOS made. */
  async metrics({ secret, ids }) {
    const token = secret.accessToken;
    const me = await call(at('me', { fields: 'followers_count,follows_count,media_count', access_token: token }));
    if (me.status !== 200) throw failure(me);
    const stats = {};
    for (const id of ids.slice(0, 25)) {
      const got = await call(at(id, { fields: 'like_count,comments_count', access_token: token })).catch(() => null);
      if (got?.status === 200 && got.json) stats[id] = { likes: Number(got.json.like_count) || 0, reposts: 0, replies: Number(got.json.comments_count) || 0 };
    }
    return { ok: true, followers: Number(me.json?.followers_count) || 0, following: Number(me.json?.follows_count) || 0, posts: Number(me.json?.media_count) || 0, stats };
  },
};
