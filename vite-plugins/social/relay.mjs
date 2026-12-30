// LiferOS's social relay: Social posts go out to Mastodon and Bluesky through it, because those servers don't take
// calls from a web page. Each request carries the account's own sign-in (kept in the person's browser, never
// stored here) and it is only ever sent to that account's own server. Nothing is stored; a Bluesky sign-in is
// remembered in memory for twenty minutes so a thread isn't a sign-in per message. Written from
// docs/social/behaviour-spec.md and the two networks' public API documentation.
//
// The actions (networks that sign in with OAuth, X, LinkedIn and Facebook Pages, are in x.mjs, linkedin.mjs and
// facebook.mjs, with oauth-start and oauth-finish for signing in):
//   check    the sign-in works: who the account is (name, picture, the server's limits)
//   metrics  how many follow the account, and what people did with some of its posts (likes, reposts, replies)
//   publish  one message of a post: text, pictures, and what it replies to. Answers { ok: true, posted } or
//            { ok: false, kind, message, retryAfter } with kind sign-in | rate-limit | temporary | rejected.

import { createHash } from 'node:crypto';
import { MAX_PICTURES, MAX_PICTURE_BYTES, SocialError, TIMEOUT_MS, bytesOf, call, chunks, documentOf, outcome, picturesOf, pkcePair, pollOf, refusal, secondsUntil, serverOf, stateFor, text, urlsOf } from './common.mjs';
import { facebook } from './facebook.mjs';
import { instagram } from './instagram.mjs';
import { linkedin } from './linkedin.mjs';
import { telegram } from './telegram.mjs';
import { threads } from './threads.mjs';
import { x } from './x.mjs';
import { discord } from './discord.mjs';

export { MAX_PICTURES, MAX_PICTURE_BYTES, SocialError };

const MEDIA_WAIT_MS = 30_000;
const SESSION_MS = 20 * 60 * 1000;

// ---- Mastodon ----------------------------------------------------------------------------------------

const mastodon = {
  async who(server, secret) {
    const token = text(secret?.token, 500).trim();
    if (!token) throw new SocialError('Add the access token from your server (Preferences → Development).');
    const me = await call(`${server}/api/v1/accounts/verify_credentials`, { headers: { Authorization: `Bearer ${token}` } });
    if (me.status === 401 || me.status === 403) throw new SocialError('That server doesn’t accept this access token. Check it was made on this server, with permission to write posts.', 401);
    if (me.status !== 200 || !me.json?.username) throw new SocialError(`The server answered ${me.status} when asked who this is. Is “${new URL(server).host}” a Mastodon server?`, 502);
    return { token, me: me.json };
  },

  async check({ server, secret }) {
    const { me } = await this.who(server, secret);
    const host = new URL(server).host;
    // The server's own limits (it may allow more or less than the default).
    const info = (await call(`${server}/api/v2/instance`)).json ?? (await call(`${server}/api/v1/instance`)).json ?? {};
    const statuses = info.configuration?.statuses ?? {};
    return {
      ok: true,
      handle: `@${me.username}@${host}`,
      name: text(me.display_name, 100) || me.username,
      picture: text(me.avatar, 500) || undefined,
      profileUrl: text(me.url, 500) || undefined,
      server,
      limits: {
        maxChars: Number(statuses.max_characters ?? info.max_toot_chars) || undefined,
        maxImages: Number(statuses.max_media_attachments) || undefined,
      },
    };
  },

  async publish({ server, secret, text: words, pictures, replyTo, key }) {
    const token = text(secret?.token, 500).trim();
    const headers = { Authorization: `Bearer ${token}` };
    const who = new URL(server).host;
    const media = [];
    for (const picture of pictures) {
      const form = new FormData();
      form.append('file', new Blob([picture.data], { type: picture.type }), `picture.${picture.type.split('/')[1]}`);
      if (picture.alt) form.append('description', picture.alt);
      const up = await call(`${server}/api/v2/media`, { method: 'POST', headers, body: form, timeout: 60_000 });
      if (up.status !== 200 && up.status !== 202) throw refusal(up.status, up.response, up.json?.error, who);
      let ready = up.status === 200;
      const until = Date.now() + MEDIA_WAIT_MS;
      while (!ready) {
        if (Date.now() > until) throw outcome('temporary', `${who} is still processing a picture.`);
        await new Promise((r) => setTimeout(r, 1000));
        const again = await call(`${server}/api/v1/media/${encodeURIComponent(up.json.id)}`, { headers });
        if (again.status === 200) ready = true;
        else if (again.status !== 206) throw refusal(again.status, again.response, again.json?.error, who);
      }
      media.push(String(up.json.id));
    }
    const sent = await call(`${server}/api/v1/statuses`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': text(key, 200) || createHash('sha256').update(words + media.join()).digest('hex') },
      body: JSON.stringify({ status: words, media_ids: media, visibility: 'public', ...(replyTo?.parent?.id ? { in_reply_to_id: String(replyTo.parent.id) } : {}) }),
    });
    if (sent.status !== 200 || !sent.json?.id) throw refusal(sent.status, sent.response, sent.json?.error, who);
    return { ok: true, posted: { id: String(sent.json.id), url: text(sent.json.url, 500) || undefined } };
  },
};

mastodon.metrics = async function metrics({ server, secret, ids }) {
  const { token, me } = await this.who(server, secret);
  const stats = {};
  for (const group of chunks(ids, 10)) {
    await Promise.all(
      group.map(async (id) => {
        const got = await call(`${server}/api/v1/statuses/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
        if (got?.status === 200 && got.json) stats[id] = { likes: Number(got.json.favourites_count) || 0, reposts: Number(got.json.reblogs_count) || 0, replies: Number(got.json.replies_count) || 0 };
      }),
    );
  }
  return { ok: true, followers: Number(me.followers_count) || 0, following: Number(me.following_count) || 0, posts: Number(me.statuses_count) || 0, stats };
};

// ---- Bluesky -----------------------------------------------------------------------------------------

const sessions = new Map(); // sha256(server|name|password) -> { session, until }

const bluesky = {
  async session({ server, secret }, fresh = false) {
    const name = text(secret?.identifier, 300).trim().replace(/^@/, '');
    const password = text(secret?.appPassword, 200).trim();
    if (!name || !password) throw new SocialError('Add your Bluesky handle and an app password (Settings → Privacy and security → App passwords).');
    const id = createHash('sha256').update(`${server}|${name}|${password}`).digest('hex');
    const known = sessions.get(id);
    if (!fresh && known && known.until > Date.now()) return known.session;
    const made = await call(`${server}/xrpc/com.atproto.server.createSession`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: name, password }) });
    if (made.status === 401 || made.status === 400) throw Object.assign(new SocialError('Bluesky didn’t accept that handle and app password. Make a new app password and try again.', 401), { signIn: true });
    if (made.status !== 200 || !made.json?.accessJwt) throw refusal(made.status, made.response, made.json?.message, 'Bluesky');
    const session = { did: made.json.did, handle: made.json.handle, token: made.json.accessJwt };
    sessions.set(id, { session, until: Date.now() + SESSION_MS });
    if (sessions.size > 100) sessions.delete(sessions.keys().next().value);
    return session;
  },

  /** Runs `use(session)`, signing in once more if the remembered sign-in has gone stale. */
  async withSession(body, use) {
    let session = await this.session(body);
    try {
      return await use(session);
    } catch (error) {
      if (error?.outcome?.kind !== 'sign-in') throw error;
      session = await this.session(body, true);
      return use(session);
    }
  },

  async check(body) {
    const session = await this.session(body, true);
    const profile = await call(`${body.server}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(session.did)}`, { headers: { Authorization: `Bearer ${session.token}` } });
    return {
      ok: true,
      handle: session.handle,
      name: text(profile.json?.displayName, 100) || session.handle,
      picture: text(profile.json?.avatar, 500) || undefined,
      profileUrl: `https://bsky.app/profile/${session.handle}`,
      server: body.server,
      limits: {},
    };
  },

  async publish(body) {
    const { server, text: words, pictures, replyTo, createdAt, recheck } = body;
    return this.withSession(body, async (session) => {
      const auth = { Authorization: `Bearer ${session.token}` };
      const rest = (nsid) => `${server}/xrpc/${nsid}`;

      // A try that may already have gone through (it timed out): look for the message before posting it again.
      if (recheck && createdAt) {
        const mine = await call(`${rest('com.atproto.repo.listRecords')}?repo=${encodeURIComponent(session.did)}&collection=app.bsky.feed.post&limit=30`, { headers: auth });
        const found = mine.json?.records?.find((r) => r.value?.createdAt === createdAt);
        if (found) return { ok: true, posted: postedFrom(found.uri, found.cid, session.handle) };
      }

      const images = [];
      for (const picture of pictures) {
        const up = await call(rest('com.atproto.repo.uploadBlob'), { method: 'POST', headers: { ...auth, 'Content-Type': picture.type }, body: picture.data, timeout: 60_000 });
        if (up.status !== 200 || !up.json?.blob) throw refusal(up.status, up.response, up.json?.message, 'Bluesky');
        images.push({ alt: picture.alt, image: up.json.blob });
      }

      const facets = await facetsFor(words, async (handle) => {
        const found = await call(`${rest('com.atproto.identity.resolveHandle')}?handle=${encodeURIComponent(handle)}`);
        return found.status === 200 ? found.json?.did : undefined;
      });
      const record = {
        $type: 'app.bsky.feed.post',
        text: words,
        createdAt: createdAt || new Date().toISOString(),
        ...(facets.length ? { facets } : {}),
        ...(images.length ? { embed: { $type: 'app.bsky.embed.images', images } } : {}),
        ...(replyTo?.parent?.uri ? { reply: { root: { uri: replyTo.root.uri, cid: replyTo.root.cid }, parent: { uri: replyTo.parent.uri, cid: replyTo.parent.cid } } } : {}),
      };
      const made = await call(rest('com.atproto.repo.createRecord'), { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: session.did, collection: 'app.bsky.feed.post', record }) });
      if (made.status !== 200 || !made.json?.uri) {
        // The sign-in itself has gone stale: signed in again by withSession.
        if (made.json?.error === 'ExpiredToken' || made.json?.error === 'InvalidToken') throw outcome('sign-in', 'Bluesky wants a fresh sign-in.');
        throw refusal(made.status, made.response, made.json?.message, 'Bluesky');
      }
      return { ok: true, posted: postedFrom(made.json.uri, made.json.cid, session.handle) };
    });
  },
};

function postedFrom(uri, cid, handle) {
  const key = String(uri).split('/').pop();
  return { id: String(uri), uri: String(uri), cid: String(cid), url: `https://bsky.app/profile/${handle}/post/${key}` };
}

/** Where, in bytes, each web address, #tag and @mention in a message starts and ends, as Bluesky wants them. */
export async function facetsFor(words, resolveHandle) {
  const encoder = new TextEncoder();
  const byteAt = (index) => encoder.encode(words.slice(0, index)).length;
  const facets = [];
  const taken = [];
  const overlaps = (a, b) => taken.some(([s, e]) => a < e && b > s);
  const add = (start, end, feature) => {
    if (overlaps(start, end)) return;
    taken.push([start, end]);
    facets.push({ index: { byteStart: byteAt(start), byteEnd: byteAt(end) }, features: [feature] });
  };
  for (const m of words.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const link = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (link.length > 8) add(m.index, m.index + link.length, { $type: 'app.bsky.richtext.facet#link', uri: link });
  }
  for (const m of words.matchAll(/(^|\s)(#[^\d\s#][^\s#]*)/g)) {
    const raw = m[2].replace(/[.,;:!?)\]]+$/, '');
    const tag = raw.slice(1);
    if (tag && tag.length <= 64) add(m.index + m[1].length, m.index + m[1].length + raw.length, { $type: 'app.bsky.richtext.facet#tag', tag });
  }
  for (const m of words.matchAll(/(^|\s)@([a-z0-9][a-z0-9.-]*\.[a-z]{2,})/gi)) {
    const handle = m[2].replace(/[.-]+$/, '');
    const did = await resolveHandle(handle).catch(() => undefined);
    if (did) add(m.index + m[1].length, m.index + m[1].length + handle.length + 1, { $type: 'app.bsky.richtext.facet#mention', did });
  }
  return facets.sort((a, b) => a.index.byteStart - b.index.byteStart);
}

bluesky.metrics = async function metrics(body) {
  const { server, ids } = body;
  const session = await this.session(body);
  const auth = { Authorization: `Bearer ${session.token}` };
  const profile = await call(`${server}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(session.did)}`, { headers: auth });
  if (profile.status !== 200) throw refusal(profile.status, profile.response, profile.json?.message, 'Bluesky');
  const stats = {};
  for (const group of chunks(ids, 25)) {
    const query = group.map((uri) => `uris=${encodeURIComponent(uri)}`).join('&');
    const got = await call(`${server}/xrpc/app.bsky.feed.getPosts?${query}`, { headers: auth }).catch(() => null);
    for (const post of got?.json?.posts ?? []) stats[post.uri] = { likes: Number(post.likeCount) || 0, reposts: (Number(post.repostCount) || 0) + (Number(post.quoteCount) || 0), replies: Number(post.replyCount) || 0 };
  }
  return { ok: true, followers: Number(profile.json?.followersCount) || 0, following: Number(profile.json?.followsCount) || 0, posts: Number(profile.json?.postsCount) || 0, stats };
};

// ---- The actions -------------------------------------------------------------------------------------

const PROVIDERS = { mastodon, bluesky };
/**
 * Networks served with a whole sign-in the page keeps and sends each time: X, LinkedIn, Facebook and Threads sign in with OAuth
 * (the person's own developer app; the relay renews a sign-in when it runs out), and Telegram's bot and Discord's webhook are
 * pasted by the person (they have no `authorize` or `exchange`).
 */
const OAUTH = { x, linkedin, facebook, threads, telegram, discord, instagram };
const KNOWN = 'LiferOS posts to Mastodon, Bluesky, X, LinkedIn, Facebook Pages, Threads, Instagram, Telegram and Discord.';

async function prepare(body) {
  const provider = text(body?.provider, 20);
  if (!PROVIDERS[provider] && !OAUTH[provider]) throw new SocialError(KNOWN);
  if (OAUTH[provider]) return { provider, server: undefined, secret: body?.secret ?? {} };
  const server = provider === 'bluesky' ? await serverOf(body?.server, 'https://bsky.social') : await serverOf(body?.server);
  return { provider, server, secret: body?.secret ?? {} };
}

/** A sign-in's start: where to send the person, and the secret the page keeps until the code comes back. */
function oauthStart(body) {
  const provider = text(body?.provider, 20);
  if (!OAUTH[provider]?.authorize) throw new SocialError(`${provider || 'That network'} doesn’t sign in this way.`);
  const clientId = text(body?.clientId, 200).trim();
  if (!clientId) throw new SocialError('Add the app’s Client ID first.');
  let redirect;
  try {
    redirect = new URL(text(body?.redirectUri, 500));
  } catch {
    throw new SocialError('LiferOS’s own address isn’t known to the relay.');
  }
  if (!/^https?:$/.test(redirect.protocol)) throw new SocialError('The redirect address has to be a web address.');
  const state = stateFor(provider);
  const { verifier, challenge } = pkcePair();
  return { ok: true, url: OAUTH[provider].authorize({ clientId, redirectUri: redirect.href, state, challenge }), state, verifier };
}

async function oauthFinish(body) {
  const provider = text(body?.provider, 20);
  if (!OAUTH[provider]?.exchange) throw new SocialError(`${provider || 'That network'} doesn’t sign in this way.`);
  const code = text(body?.code, 2000).trim();
  if (!code) throw new SocialError('The network sent no code back. Try signing in again.');
  const clientId = text(body?.clientId, 200).trim();
  const clientSecret = text(body?.clientSecret, 400).trim() || undefined;
  if (!clientId) throw new SocialError('Add the app’s Client ID first.');
  try {
    const got = await OAUTH[provider].exchange({ clientId, clientSecret, redirectUri: text(body?.redirectUri, 500), code, verifier: text(body?.verifier, 200) });
    return { ok: true, accounts: got.accounts };
  } catch (error) {
    if (error?.outcome) throw new SocialError(error.outcome.message, error.outcome.kind === 'sign-in' ? 401 : 502);
    throw error;
  }
}

/**
 * One request for an OAuth network: renews the sign-in first when it is about to run out, and hands the renewed one back
 * with the answer (and with a refusal too: a renewed sign-in that isn't kept can't be used again).
 */
async function withOAuth(provider, secret, run) {
  const network = OAUTH[provider];
  let renewedSecret;
  try {
    const fresh = await network.fresh(secret);
    if (fresh.renewed) renewedSecret = fresh.secret;
    const result = await run(network, fresh.secret);
    return renewedSecret ? { ...result, renewedSecret } : result;
  } catch (error) {
    if (error?.outcome) return { ...error.outcome, ...(renewedSecret ? { renewedSecret } : {}) };
    throw error;
  }
}

export async function handleSocialAction(action, body) {
  if (action === 'oauth-start') return oauthStart(body);
  if (action === 'oauth-finish') return oauthFinish(body);
  if (action !== 'check' && action !== 'publish' && action !== 'metrics') throw new SocialError('LiferOS doesn’t know that social request.', 404);
  const { provider, server, secret } = await prepare(body);
  const ids = (Array.isArray(body?.ids) ? body.ids : []).map((id) => text(id, 300)).filter(Boolean).slice(0, 100);

  if (OAUTH[provider]) {
    if (action === 'check') return withOAuth(provider, secret, (net, current) => net.check({ secret: current }));
    if (action === 'metrics') return withOAuth(provider, secret, (net, current) => net.metrics({ secret: current, ids }));
    const words = text(body?.text, 6000);
    const pictures = picturesOf(body?.pictures);
    const poll = pollOf(body?.poll);
    const document = documentOf(body?.document);
    const pictureUrls = urlsOf(body?.pictureUrls);
    if (!words.trim() && !pictures.length && !pictureUrls.length && !poll && !document) throw new SocialError('There’s nothing to post: no words, no picture, no poll and no document.');
    const network = OAUTH[provider];
    if (pictureUrls.length && !network.takesPictureUrls) throw new SocialError(`${network.label} doesn’t take pictures by address.`);
    if (network.needsPicture && !pictureUrls.length) throw new SocialError(`${network.label} needs a picture: it can’t post words alone.`);
    if (pictures.length && network.takesNoPictures) throw new SocialError(`${network.label} only takes a picture from a public web address, which LiferOS can’t give it yet.`);
    if ((poll || document) && !network.canPublishExtras) throw new SocialError(`${network.label} doesn’t do ${poll ? 'polls' : 'documents'} through LiferOS.`);
    if ([pictures.length > 0, Boolean(poll), Boolean(document)].filter(Boolean).length > 1) throw new SocialError('A message carries pictures, a poll or a document, not two of them.');
    return withOAuth(provider, secret, (net, current) =>
      net.publish({ secret: current, text: words, pictures, pictureUrls, poll, document, replyTo: body?.replyTo ?? undefined, key: text(body?.key, 200), createdAt: text(body?.createdAt, 40) || undefined, recheck: body?.recheck === true }),
    );
  }

  try {
    if (action === 'check') return await PROVIDERS[provider].check({ server, secret, provider });
    if (action === 'metrics') return await PROVIDERS[provider].metrics({ server, secret, provider, ids });
    const words = text(body?.text, 6000);
    const pictures = picturesOf(body?.pictures);
    if (body?.poll || body?.document) throw new SocialError(`${provider === 'bluesky' ? 'Bluesky' : 'Mastodon'} doesn’t do ${body?.poll ? 'polls' : 'documents'} through LiferOS.`);
    if (body?.pictureUrls?.length) throw new SocialError(`${provider === 'bluesky' ? 'Bluesky' : 'Mastodon'} doesn’t take pictures by address.`);
    if (!words.trim() && !pictures.length) throw new SocialError('There’s nothing to post: no words and no picture.');
    return await PROVIDERS[provider].publish({
      provider,
      server,
      secret,
      text: words,
      pictures,
      replyTo: body?.replyTo ?? undefined,
      key: text(body?.key, 200),
      createdAt: text(body?.createdAt, 40) || undefined,
      recheck: body?.recheck === true,
    });
  } catch (error) {
    // A network's answer is data the page acts on; only a bad request is an error.
    if (action === 'publish' && error?.outcome) return error.outcome;
    if (action === 'publish' && error instanceof SocialError && error.signIn) return { ok: false, kind: 'sign-in', message: error.message };
    // Adding an account that doesn't sign in is an error to say, not an outcome to act on.
    if (error?.outcome) throw new SocialError(error.outcome.message, error.outcome.kind === 'sign-in' ? 401 : 502);
    throw error;
  }
}
