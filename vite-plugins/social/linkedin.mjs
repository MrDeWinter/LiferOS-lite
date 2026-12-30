// LinkedIn for LiferOS's social relay: sign-in with OAuth 2.0 (the person's own LinkedIn app with "Share on LinkedIn" and
// "Sign In with LinkedIn using OpenID Connect"), then posts: words, a picture or several, a poll, a document (PDF, Word
// or PowerPoint), and a thread as comments on the post. Celebrations, events and jobs can't be made through LinkedIn's API
// for an ordinary app (celebrations are refused with a 400; events are for Pages with their own approval; the Job Posting
// API is for approved partners), so LiferOS doesn't pretend to.
// Written from LinkedIn's public API documentation. LinkedIn gives ordinary apps no refresh token: the sign-in lasts
// about 60 days and the person signs in again when it runs out (LiferOS says when). Followers and post numbers are not
// available to ordinary apps, so Reports has none for LinkedIn.

import { SocialError, call, endpointOf, formBody, outcome, reasonOf, refusal, text } from './common.mjs';

const API = () => endpointOf('linkedin', 'api', 'https://api.linkedin.com');
const AUTH = () => endpointOf('linkedin', 'auth', 'https://www.linkedin.com');
const SCOPES = 'openid profile w_member_social';
const WHO = 'LinkedIn';
/** LinkedIn's API is versioned by month and retires old ones: the newest known first, then older ones. */
const VERSIONS = ['202601', '202510', '202506'];

/** LinkedIn's post text has reserved characters; each is written with a backslash in front so it shows as itself. */
const RESERVED = /[\\|{}@[\]()<>#*_~]/g;
const escapeText = (words) => words.replace(RESERVED, (c) => `\\${c}`);

/** A message as LinkedIn wants it: reserved characters escaped, #hashtags written as LinkedIn's own hashtag marks. */
export function commentaryFor(words) {
  let out = '';
  let last = 0;
  for (const m of words.matchAll(/(^|[\s(])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) {
    const start = (m.index ?? 0) + m[1].length;
    out += escapeText(words.slice(last, start)) + `{hashtag|\\#|${m[2]}}`;
    last = start + 1 + m[2].length;
  }
  return out + escapeText(words.slice(last));
}

function headers(secret, version) {
  return { Authorization: `Bearer ${secret.accessToken}`, 'Linkedin-Version': version, 'X-Restli-Protocol-Version': '2.0.0' };
}

/** Calls a versioned LinkedIn address, trying older versions when LinkedIn says the one asked for is gone. */
async function versioned(secret, url, init = {}) {
  let last;
  for (const version of VERSIONS) {
    last = await call(url, { ...init, headers: { ...headers(secret, version), ...(init.headers ?? {}) } });
    const gone = last.status === 426 || (last.status === 400 && /VERSION/.test(JSON.stringify(last.json ?? {})));
    if (!gone) return last;
  }
  return last;
}

export const linkedin = {
  label: WHO,
  /** Polls and documents go out through this network. */
  canPublishExtras: true,

  authorize({ clientId, redirectUri, state }) {
    return `${AUTH()}/oauth/v2/authorization?${formBody({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: SCOPES })}`;
  },

  async exchange({ clientId, clientSecret, redirectUri, code }) {
    if (!clientSecret) throw new SocialError('LinkedIn needs the app’s Client Secret too.', 400);
    const got = await call(`${AUTH()}/oauth/v2/accessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri }),
    });
    if (got.status !== 200 || !got.json?.access_token) throw new SocialError(`LinkedIn didn’t accept the sign-in${reasonOf(got.json) ? `: ${reasonOf(got.json)}` : ''}. Check the Client ID and Secret, and that the redirect address is registered in your LinkedIn app.`, 400);
    const signedIn = { clientId, clientSecret, accessToken: got.json.access_token, expiresAt: got.json.expires_in ? Date.now() + Number(got.json.expires_in) * 1000 : undefined };
    const who = await this.who(signedIn);
    return { accounts: [{ ...profile(who), secret: { ...signedIn, userId: who.sub } }] };
  },

  async fresh(secret) {
    if (!text(secret?.accessToken, 4000)) throw outcome('sign-in', 'LinkedIn doesn’t have a sign-in for this account. Sign it in again.');
    if (secret.expiresAt && secret.expiresAt <= Date.now()) throw outcome('sign-in', 'LinkedIn’s sign-in has run out (it lasts about 60 days). Sign the account in again.');
    return { secret, renewed: false };
  },

  async who(secret) {
    const me = await call(`${API()}/v2/userinfo`, { headers: { Authorization: `Bearer ${secret.accessToken}` } });
    if (me.status !== 200 || !me.json?.sub) throw refusal(me.status, me.response, reasonOf(me.json), WHO);
    return me.json;
  },

  async check({ secret }) {
    return { ok: true, ...profile(await this.who(secret)), limits: { maxChars: 3000 } };
  },

  async publish({ secret, text: words, pictures, poll, document, replyTo }) {
    const author = `urn:li:person:${secret.userId}`;
    // A reply is a comment on the first message.
    if (replyTo?.root?.id) {
      const done = await versioned(secret, `${API()}/rest/socialActions/${encodeURIComponent(replyTo.root.id)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: author, object: replyTo.root.id, message: { text: words } }),
      });
      if (done.status !== 201 && done.status !== 200) throw refusal(done.status, done.response, reasonOf(done.json), WHO);
      return { ok: true, posted: { id: done.response.headers.get('x-restli-id') ?? `${replyTo.root.id}:comment`, url: urlOf(replyTo.root.id) } };
    }
    const images = [];
    for (const picture of pictures) {
      const start = await versioned(secret, `${API()}/rest/images?action=initializeUpload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initializeUploadRequest: { owner: author } }) });
      const target = start.json?.value;
      if (start.status !== 200 || !target?.uploadUrl) throw refusal(start.status, start.response, reasonOf(start.json), WHO);
      const put = await call(target.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${secret.accessToken}`, 'Content-Type': picture.type }, body: picture.data, timeout: 60_000 });
      if (put.status !== 200 && put.status !== 201) throw refusal(put.status, put.response, reasonOf(put.json), WHO);
      images.push({ id: target.image, altText: picture.alt || undefined });
    }
    // A document: LinkedIn is given the file, makes it into pages, and only then can a post show it.
    let media;
    if (document) {
      const start = await versioned(secret, `${API()}/rest/documents?action=initializeUpload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initializeUploadRequest: { owner: author } }) });
      const target = start.json?.value;
      if (start.status !== 200 || !target?.uploadUrl || !target?.document) throw refusal(start.status, start.response, reasonOf(start.json), WHO);
      const put = await call(target.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${secret.accessToken}`, 'Content-Type': document.type }, body: document.data, timeout: 120_000 });
      if (put.status !== 200 && put.status !== 201) throw refusal(put.status, put.response, reasonOf(put.json), WHO);
      await waitForDocument(secret, target.document);
      media = { id: target.document, title: document.title };
    }
    const body = {
      author,
      commentary: commentaryFor(words),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
      ...(poll
        ? { content: { poll: { question: poll.question, options: poll.options.map((option) => ({ text: option })), settings: { duration: poll.duration } } } }
        : media
          ? { content: { media } }
          : images.length === 1 ? { content: { media: { id: images[0].id, altText: images[0].altText } } } : images.length > 1 ? { content: { multiImage: { images } } } : {}),
    };
    const sent = await versioned(secret, `${API()}/rest/posts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const id = sent.response.headers.get('x-restli-id') ?? sent.response.headers.get('x-linkedin-id');
    if (sent.status !== 201 || !id) throw refusal(sent.status, sent.response, reasonOf(sent.json), WHO);
    return { ok: true, posted: { id, url: urlOf(id) } };
  },

  /** LinkedIn gives ordinary apps neither follower counts nor post numbers. */
  async metrics({ secret }) {
    await this.who(secret);
    return { ok: true, followers: null, following: null, posts: null, stats: {} };
  },
};

const DOCUMENT_WAIT_MS = 45_000;

/** LinkedIn turns an uploaded document into pages: a post may only use it once its status says AVAILABLE. */
async function waitForDocument(secret, urn) {
  const until = Date.now() + DOCUMENT_WAIT_MS;
  for (;;) {
    const got = await versioned(secret, `${API()}/rest/documents/${encodeURIComponent(urn)}`);
    const state = got.json?.status;
    if (got.status === 200 && state === 'AVAILABLE') return;
    if (got.status === 200 && state === 'PROCESSING_FAILED') throw outcome('rejected', 'LinkedIn couldn’t make that file into a document (it may be damaged, protected or too many pages: 300 at most).');
    if (got.status !== 200 && got.status !== 404) throw refusal(got.status, got.response, reasonOf(got.json), WHO);
    if (Date.now() > until) throw outcome('temporary', 'LinkedIn is still preparing the document. LiferOS tries again shortly.');
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

const urlOf = (urn) => `https://www.linkedin.com/feed/update/${urn}/`;

function profile(who) {
  return { handle: text(who.name, 100) || 'LinkedIn member', name: text(who.name, 100) || 'LinkedIn member', picture: text(who.picture, 500) || undefined, profileUrl: 'https://www.linkedin.com/feed/' };
}
