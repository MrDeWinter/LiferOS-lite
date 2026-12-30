import { createHash } from 'node:crypto';
import { listen, refused, send, type Network } from './_networks';

/**
 * Stand-ins for X, LinkedIn and Facebook: the sign-in page (which sends the person straight back with a code), the token
 * door, and just enough of each network's API for the relay to be tested against. Each checks what it is sent the way the
 * real one does where it matters (X's PKCE, the tokens' use, LinkedIn's version header) and keeps a log of the calls.
 */

const form = (text: string) => Object.fromEntries(new URLSearchParams(text));
const body = (raw: Buffer, type: string | undefined): Record<string, any> => {
  const text = raw.toString('utf8');
  if (type?.includes('json')) return JSON.parse(text || '{}');
  if (type?.includes('x-www-form-urlencoded')) return form(text);
  // A form with files: its plain fields are read out, the files are only counted.
  const fields: Record<string, any> = { multipart: true, size: raw.length };
  for (const m of text.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) fields[m[1]!] = m[2];
  return fields;
};

export interface OAuthNetwork extends Network {
  /** What the sign-in page was last asked for. */
  lastAuth: Record<string, string>;
  /** The token requests that came: form fields and the Authorization header. */
  tokenCalls: { fields: Record<string, string>; authorization?: string }[];
  /** Calls to the API, in order: "METHOD path". */
  calls: string[];
  /** The tokens the API accepts now. */
  valid: Set<string>;
}

const base = (net: OAuthNetwork) => {
  net.lastAuth = {};
  net.tokenCalls = [];
  net.calls = [];
  net.valid = new Set();
};

/** Sends the person straight back to LiferOS with a code, as the network does once they say yes. */
function approve(res: any, redirect: string, code: string, state: string) {
  res.writeHead(302, { location: `${redirect}${redirect.includes('?') ? '&' : '?'}code=${code}&state=${encodeURIComponent(state)}` });
  res.end();
}

// ---- X ----

export async function startX(): Promise<OAuthNetwork & { tweets: { id: string; text: string; body: any }[]; counts: Record<string, { likes: number; reposts: number; replies: number; quotes?: number }> }> {
  let n = 0;
  let uploads = 0;
  const tweets: { id: string; text: string; body: any }[] = [];
  const counts: Record<string, { likes: number; reposts: number; replies: number; quotes?: number }> = {};
  const net = (await listen((req, res, net, raw) => {
    const x = net as any as OAuthNetwork;
    const url = new URL(req.url ?? '', 'http://x');
    if (url.pathname === '/i/oauth2/authorize') {
      x.lastAuth = Object.fromEntries(url.searchParams);
      return approve(res, url.searchParams.get('redirect_uri')!, 'xcode', url.searchParams.get('state')!);
    }
    if (url.pathname === '/2/oauth2/token') {
      const fields = body(raw, req.headers['content-type']) as Record<string, string>;
      x.tokenCalls.push({ fields, authorization: req.headers.authorization });
      if (fields.grant_type === 'authorization_code') {
        const challenge = createHash('sha256').update(fields.code_verifier ?? '').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        if (fields.code !== 'xcode' || challenge !== x.lastAuth.code_challenge) return send(res, 400, { error: 'invalid_request', error_description: 'Value passed for the authorization code was invalid.' });
        x.valid.add('xat1');
        return send(res, 200, { token_type: 'bearer', expires_in: 7200, access_token: 'xat1', scope: 'tweet.read tweet.write users.read offline.access', refresh_token: 'xrt1' });
      }
      if (fields.grant_type === 'refresh_token' && fields.refresh_token === 'xrt1') {
        x.valid.add('xat2');
        return send(res, 200, { token_type: 'bearer', expires_in: 7200, access_token: 'xat2', refresh_token: 'xrt2' });
      }
      return send(res, 400, { error: 'invalid_request', error_description: 'Value passed for the refresh token was invalid.' });
    }
    const token = /^Bearer (.+)$/.exec(String(req.headers.authorization))?.[1];
    if (!token || !x.valid.has(token)) return send(res, 401, { title: 'Unauthorized', type: 'about:blank', status: 401, detail: 'Unauthorized' });
    x.calls.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/2/users/me') return send(res, 200, { data: { id: '42', name: 'Ana X', username: 'ana_x', profile_image_url: 'https://img.example/x.png', public_metrics: { followers_count: 900, following_count: 80, tweet_count: 1234 } } });
    if (url.pathname === '/2/media/upload') {
      uploads += 1;
      net.uploads = uploads;
      return send(res, 200, { data: { id: `media${uploads}`, media_key: `3_${uploads}` } });
    }
    if (url.pathname === '/2/media/metadata') return send(res, 200, { data: {} });
    if (url.pathname === '/2/tweets' && req.method === 'POST') {
      const parsed = body(raw, req.headers['content-type']);
      net.posts.push({ body: parsed, headers: req.headers });
      if (net.loseAnswer) {
        net.loseAnswer = false;
        n += 1;
        tweets.push({ id: `t${n}`, text: parsed.text, body: parsed });
        return void res.socket?.destroy();
      }
      if (refused(net, res)) return;
      n += 1;
      tweets.push({ id: `t${n}`, text: parsed.text, body: parsed });
      return send(res, 201, { data: { id: `t${n}`, text: parsed.text } });
    }
    if (url.pathname === '/2/users/42/tweets') return send(res, 200, { data: tweets.map((t) => ({ id: t.id, text: t.text, created_at: new Date().toISOString() })).reverse() });
    if (url.pathname === '/2/tweets' && req.method === 'GET') {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
      return send(res, 200, { data: ids.filter((id) => counts[id]).map((id) => ({ id, public_metrics: { like_count: counts[id]!.likes, retweet_count: counts[id]!.reposts, reply_count: counts[id]!.replies, quote_count: counts[id]!.quotes ?? 0 } })) });
    }
    send(res, 404, { title: 'Not Found' });
  })) as any as OAuthNetwork;
  base(net);
  Object.assign(net, { tweets, counts });
  return net as any;
}

// ---- LinkedIn ----

export async function startLinkedIn(): Promise<OAuthNetwork & { shares: { urn: string; headers: any; body: any }[]; comments: { object: string; text: string }[]; uploaded: string[]; retireNewest: boolean; docStates: string[] }> {
  let n = 0;
  let images = 0;
  let docs = 0;
  const shares: { urn: string; headers: any; body: any }[] = [];
  const comments: { object: string; text: string }[] = [];
  const uploaded: string[] = [];
  const net = (await listen((req, res, net, raw) => {
    const li = net as any as OAuthNetwork & { retireNewest: boolean; docStates: string[] };
    const url = new URL(req.url ?? '', 'http://x');
    if (url.pathname === '/oauth/v2/authorization') {
      li.lastAuth = Object.fromEntries(url.searchParams);
      return approve(res, url.searchParams.get('redirect_uri')!, 'licode', url.searchParams.get('state')!);
    }
    if (url.pathname === '/oauth/v2/accessToken') {
      const fields = body(raw, req.headers['content-type']) as Record<string, string>;
      li.tokenCalls.push({ fields });
      if (fields.code !== 'licode' || fields.client_secret !== 'li-secret') return send(res, 400, { error: 'invalid_request', error_description: 'Unable to retrieve access token: authorization code was invalid' });
      li.valid.add('liat');
      return send(res, 200, { access_token: 'liat', expires_in: 5184000, scope: 'openid,profile,w_member_social' });
    }
    if (req.method === 'PUT' && url.pathname.startsWith('/upload/')) {
      uploaded.push(`${url.pathname} ${raw.length} ${req.headers['content-type']}`);
      return send(res, 201);
    }
    const token = /^Bearer (.+)$/.exec(String(req.headers.authorization))?.[1];
    if (!token || !li.valid.has(token)) return send(res, 401, { status: 401, serviceErrorCode: 65601, code: 'REVOKED_ACCESS_TOKEN', message: 'The token used in the request has been revoked by the user' });
    li.calls.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/v2/userinfo') return send(res, 200, { sub: 'abc123', name: 'Ana L', picture: 'https://img.example/li.png' });
    if (url.pathname.startsWith('/rest/')) {
      const version = String(req.headers['linkedin-version']);
      if (li.retireNewest && version === '202601') return send(res, 426, { status: 426, code: 'NONEXISTENT_VERSION', message: 'Requested version 20260101 is not active' });
      if (req.headers['x-restli-protocol-version'] !== '2.0.0') return send(res, 400, { message: 'Missing protocol version' });
    }
    if (url.pathname === '/rest/images' && url.searchParams.get('action') === 'initializeUpload') {
      images += 1;
      return send(res, 200, { value: { uploadUrl: `${net.url}/upload/img${images}`, image: `urn:li:image:${images}`, uploadUrlExpiresAt: Date.now() + 3600_000 } });
    }
    if (url.pathname === '/rest/documents' && url.searchParams.get('action') === 'initializeUpload') {
      docs += 1;
      const owner = body(raw, req.headers['content-type'])?.initializeUploadRequest?.owner;
      uploaded.push(`document owner ${owner}`);
      return send(res, 200, { value: { uploadUrl: `${net.url}/upload/doc${docs}`, document: `urn:li:document:${docs}`, uploadUrlExpiresAt: Date.now() + 3600_000 } });
    }
    const document = /^\/rest\/documents\/(.+)$/.exec(decodeURIComponent(url.pathname));
    if (document && req.method === 'GET') return send(res, 200, { id: document[1], status: li.docStates.shift() ?? 'AVAILABLE' });
    if (url.pathname === '/rest/posts' && req.method === 'POST') {
      const parsed = body(raw, req.headers['content-type']);
      net.posts.push({ body: parsed, headers: req.headers });
      if (net.loseAnswer) {
        net.loseAnswer = false;
        return void res.socket?.destroy();
      }
      if (refused(net, res)) return;
      n += 1;
      const urn = `urn:li:share:${n}`;
      shares.push({ urn, headers: req.headers, body: parsed });
      res.writeHead(201, { 'x-restli-id': urn });
      return void res.end();
    }
    const comment = /^\/rest\/socialActions\/(.+)\/comments$/.exec(decodeURIComponent(url.pathname));
    if (comment && req.method === 'POST') {
      const parsed = body(raw, req.headers['content-type']);
      if (refused(net, res)) return;
      comments.push({ object: parsed.object, text: parsed.message?.text });
      res.writeHead(201, { 'x-restli-id': `urn:li:comment:(${comment[1]},${comments.length})` });
      return void res.end();
    }
    send(res, 404, { message: 'Not Found' });
  })) as any as OAuthNetwork & { retireNewest: boolean };
  base(net);
  Object.assign(net, { shares, comments, uploaded, retireNewest: false, docStates: [] });
  return net as any;
}

// ---- Facebook ----

export async function startFacebook(): Promise<OAuthNetwork & { feed: { id: string; body: Record<string, string> }[]; photos: number; comments: { on: string; message: string }[]; counts: Record<string, { likes: number; shares: number; comments: number }>; followers: number }> {
  let n = 0;
  const feed: { id: string; body: Record<string, string> }[] = [];
  const comments: { on: string; message: string }[] = [];
  const pages = [
    { id: '111', name: 'Blue Door Books', access_token: 'ptok111', link: 'https://www.facebook.com/bluedoorbooks', picture: { data: { url: 'https://img.example/p111.png' } } },
    { id: '222', name: 'Second Page', access_token: 'ptok222', link: 'https://www.facebook.com/profile.php?id=222' },
  ];
  const net = (await listen((req, res, net, raw) => {
    const fb = net as any as OAuthNetwork & { followers: number; counts: Record<string, any>; photos: number };
    const url = new URL(req.url ?? '', 'http://x');
    const path = url.pathname.replace(/^\/v\d+\.\d+/, '');
    if (path === '/dialog/oauth') {
      fb.lastAuth = Object.fromEntries(url.searchParams);
      return approve(res, url.searchParams.get('redirect_uri')!, 'fbcode', url.searchParams.get('state')!);
    }
    if (path === '/oauth/access_token') {
      fb.tokenCalls.push({ fields: Object.fromEntries(url.searchParams) });
      if (url.searchParams.get('grant_type') === 'fb_exchange_token') return url.searchParams.get('fb_exchange_token') === 'fbshort' ? send(res, 200, { access_token: 'fblong', token_type: 'bearer', expires_in: 5184000 }) : send(res, 400, { error: { message: 'Invalid OAuth access token.', code: 190 } });
      return url.searchParams.get('code') === 'fbcode' && url.searchParams.get('client_secret') === 'fb-secret' ? send(res, 200, { access_token: 'fbshort', token_type: 'bearer', expires_in: 3600 }) : send(res, 400, { error: { message: 'This authorization code has been used.', code: 100 } });
    }
    fb.calls.push(`${req.method} ${path}`);
    const token = url.searchParams.get('access_token') ?? (body(raw, req.headers['content-type']) as any).access_token;
    const sent = body(raw, req.headers['content-type']) as Record<string, string>;
    if (path === '/me/accounts') return token === 'fblong' ? send(res, 200, { data: pages }) : send(res, 400, { error: { message: 'Invalid OAuth access token.', code: 190 } });
    const page = pages.find((p) => path === `/${p.id}` || path.startsWith(`/${p.id}/`) || path.startsWith(`/${p.id}_`));
    if (path === '/' || path === '') {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
      return send(res, 200, Object.fromEntries(ids.filter((id) => fb.counts[id]).map((id) => [id, { likes: { summary: { total_count: fb.counts[id].likes } }, comments: { summary: { total_count: fb.counts[id].comments } }, shares: { count: fb.counts[id].shares } }])));
    }
    if (!page || token !== page.access_token) return send(res, 400, { error: { message: 'Error validating access token: The session has been invalidated.', type: 'OAuthException', code: 190 } });
    if (path === `/${page.id}` && req.method === 'GET') return send(res, 200, { id: page.id, name: page.name, link: page.link, picture: page.picture, followers_count: fb.followers, fan_count: fb.followers + 5 });
    if (path === `/${page.id}/photos`) {
      fb.photos += 1;
      return send(res, 200, { id: `photo${fb.photos}` });
    }
    if (path === `/${page.id}/feed`) {
      net.posts.push({ body: sent, headers: req.headers });
      if (net.loseAnswer) {
        net.loseAnswer = false;
        return void res.socket?.destroy();
      }
      if (refused(net, res)) return;
      n += 1;
      const id = `${page.id}_${n}`;
      feed.push({ id, body: sent });
      return send(res, 200, { id });
    }
    const comment = /\/(.+)\/comments$/.exec(path);
    if (comment) {
      if (refused(net, res)) return;
      comments.push({ on: comment[1]!, message: sent.message ?? '' });
      return send(res, 200, { id: `${comment[1]}_c${comments.length}` });
    }
    send(res, 404, { error: { message: 'Unsupported request', code: 100 } });
  })) as any as OAuthNetwork;
  base(net);
  Object.assign(net, { feed, comments, photos: 0, counts: {}, followers: 4321 });
  return net as any;
}
