// Facebook Pages for LiferOS's social relay: sign-in with Facebook Login (the person's own Meta app; in development mode it
// works for the app's own admins and testers, with no review), the person's Pages to choose from, then posts, pictures,
// and a thread as comments on the post. Written from Meta's public Graph API documentation. A Page's access token,
// made from a long-lived sign-in, doesn't expire, so nothing needs renewing. Posting to personal profiles isn't offered
// by Facebook; Instagram needs pictures at public addresses, so it isn't here yet.

import { SocialError, call, endpointOf, formBody, outcome, reasonOf, refusal, text } from './common.mjs';

const GRAPH = () => endpointOf('facebook', 'api', 'https://graph.facebook.com');
const AUTH = () => endpointOf('facebook', 'auth', 'https://www.facebook.com');
const VERSION = 'v23.0';
const SCOPES = 'pages_show_list,pages_manage_posts,pages_read_engagement,public_profile';
const WHO = 'Facebook';

/** Graph's own error codes: 190 is a sign-in that no longer works; 4, 17, 32 and 613 are "slow down". */
function graphRefusal(status, response, json) {
  const code = json?.error?.code;
  const said = reasonOf(json);
  if (code === 190 || status === 401) return outcome('sign-in', `${WHO} no longer accepts this sign-in. Sign the account in again.`);
  if ([4, 17, 32, 613].includes(code) || status === 429) return outcome('rate-limit', `${WHO} says to slow down.`, 600);
  if (status >= 500 || [1, 2].includes(code)) return outcome('temporary', `${WHO} had a problem. LiferOS tries again shortly.`);
  return refusal(status, response, said, WHO, { signIn: [] });
}

const url = (path, fields) => `${GRAPH()}/${VERSION}/${path}?${formBody(fields)}`;

export const facebook = {
  label: WHO,

  authorize({ clientId, redirectUri, state }) {
    return `${AUTH()}/${VERSION}/dialog/oauth?${formBody({ client_id: clientId, redirect_uri: redirectUri, state, scope: SCOPES, response_type: 'code' })}`;
  },

  /** The code becomes a long-lived sign-in, which gives the person's Pages, each with its own token. */
  async exchange({ clientId, clientSecret, redirectUri, code }) {
    if (!clientSecret) throw new SocialError('Facebook needs the app’s App Secret too.', 400);
    const short = await call(url('oauth/access_token', { client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code }));
    if (short.status !== 200 || !short.json?.access_token) throw new SocialError(`Facebook didn’t accept the sign-in${reasonOf(short.json) ? `: ${reasonOf(short.json)}` : ''}. Check the App ID and Secret, and that the redirect address is registered in your Meta app.`, 400);
    const long = await call(url('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: clientId, client_secret: clientSecret, fb_exchange_token: short.json.access_token }));
    const user = long.json?.access_token ?? short.json.access_token;
    const pages = await call(url('me/accounts', { fields: 'id,name,access_token,link,picture{url}', limit: 100, access_token: user }));
    if (pages.status !== 200) throw new SocialError(`Facebook wouldn’t list your Pages${reasonOf(pages.json) ? `: ${reasonOf(pages.json)}` : ''}.`, 502);
    const accounts = (pages.json?.data ?? []).filter((p) => p.access_token).map((p) => ({
      handle: handleOf(p),
      name: text(p.name, 100) || handleOf(p),
      picture: text(p.picture?.data?.url, 500) || undefined,
      profileUrl: text(p.link, 500) || `https://www.facebook.com/${p.id}`,
      secret: { clientId, clientSecret, pageId: String(p.id), accessToken: p.access_token },
      limits: { maxChars: 5000 },
    }));
    if (!accounts.length) throw new SocialError('Facebook gave no Pages. Sign in with an account that manages a Page, and say yes to the Pages when Facebook asks.', 400);
    return { accounts };
  },

  async fresh(secret) {
    if (!text(secret?.accessToken, 4000) || !secret?.pageId) throw outcome('sign-in', 'Facebook doesn’t have a sign-in for this Page. Sign it in again.');
    return { secret, renewed: false };
  },

  async check({ secret }) {
    const got = await call(url(secret.pageId, { fields: 'id,name,link,picture{url}', access_token: secret.accessToken }));
    if (got.status !== 200 || !got.json?.id) throw graphRefusal(got.status, got.response, got.json);
    return { ok: true, handle: handleOf(got.json), name: text(got.json.name, 100), picture: text(got.json.picture?.data?.url, 500) || undefined, profileUrl: text(got.json.link, 500) || undefined, limits: { maxChars: 5000 } };
  },

  async publish({ secret, text: words, pictures, replyTo }) {
    const token = secret.accessToken;
    // A reply is a comment on the first message.
    if (replyTo?.root?.id) {
      const done = await call(`${GRAPH()}/${VERSION}/${encodeURIComponent(replyTo.root.id)}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: formBody({ message: words, access_token: token }) });
      if (done.status !== 200 || !done.json?.id) throw graphRefusal(done.status, done.response, done.json);
      return { ok: true, posted: { id: String(done.json.id), url: `https://www.facebook.com/${done.json.id}` } };
    }
    const attached = [];
    for (const picture of pictures) {
      const form = new FormData();
      form.append('source', new Blob([picture.data], { type: picture.type }), `picture.${picture.type.split('/')[1]}`);
      form.append('published', 'false');
      if (picture.alt) form.append('alt_text_custom', picture.alt.slice(0, 1000));
      form.append('access_token', token);
      const up = await call(`${GRAPH()}/${VERSION}/${secret.pageId}/photos`, { method: 'POST', body: form, timeout: 60_000 });
      if (up.status !== 200 || !up.json?.id) throw graphRefusal(up.status, up.response, up.json);
      attached.push({ media_fbid: String(up.json.id) });
    }
    const sent = await call(`${GRAPH()}/${VERSION}/${secret.pageId}/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ message: words, access_token: token, ...(attached.length ? { attached_media: JSON.stringify(attached) } : {}) }),
    });
    if (sent.status !== 200 || !sent.json?.id) throw graphRefusal(sent.status, sent.response, sent.json);
    return { ok: true, posted: { id: String(sent.json.id), url: `https://www.facebook.com/${sent.json.id}` } };
  },

  async metrics({ secret, ids }) {
    const page = await call(url(secret.pageId, { fields: 'followers_count,fan_count', access_token: secret.accessToken }));
    if (page.status !== 200) throw graphRefusal(page.status, page.response, page.json);
    const stats = {};
    for (let i = 0; i < ids.length; i += 40) {
      const group = ids.slice(i, i + 40);
      const got = await call(url('', { ids: group.join(','), fields: 'likes.summary(true).limit(0),comments.summary(true).limit(0),shares', access_token: secret.accessToken })).catch(() => null);
      for (const [id, post] of Object.entries(got?.json ?? {})) {
        if (post && typeof post === 'object') stats[id] = { likes: Number(post.likes?.summary?.total_count) || 0, reposts: Number(post.shares?.count) || 0, replies: Number(post.comments?.summary?.total_count) || 0 };
      }
    }
    return { ok: true, followers: Number(page.json?.followers_count ?? page.json?.fan_count) || 0, following: null, posts: null, stats };
  },
};

/** What to call a Page: its web address's last part when it has one, else its name. */
function handleOf(page) {
  let last = '';
  try {
    last = new URL(String(page.link ?? '')).pathname.replace(/\/$/, '').split('/').pop() ?? '';
  } catch {
    last = '';
  }
  return text(last && !/^\d+$/.test(last) && last !== 'profile.php' ? last : page.name, 100) || String(page.id);
}
