import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Stand-ins for a Mastodon server and a Bluesky server on this computer: just enough of each one's API for the
 * relay and the publisher to be tested against, and a log of what each was asked. `fail` queues a refusal for the
 * next publishing call; `down` makes the next call hang up without an answer (a timeout's cousin).
 */
export interface Refusal {
  status: number;
  json?: unknown;
  headers?: Record<string, string>;
}

export interface Network {
  url: string;
  /** Refusals to give the next publishing calls, one each. */
  fail: Refusal[];
  /** The publishing calls that came, in order. */
  posts: { body: any; headers: http.IncomingHttpHeaders }[];
  uploads: number;
  signIns: number;
  /** The next publishing call is accepted and recorded, but its answer never arrives (the connection is cut). */
  loseAnswer: boolean;
  /** What people did with posts, by the post's id (a status id, or a record's address). */
  counts: Record<string, { likes: number; reposts: number; replies: number }>;
  /** What the account says about itself in its profile. */
  profile: { followers: number; following: number; posts: number };
  close(): Promise<void>;
}

export const read = (req: http.IncomingMessage) =>
  new Promise<Buffer>((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });

export const send = (res: http.ServerResponse, status: number, json?: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(json === undefined ? '' : JSON.stringify(json));
};

export async function listen(handler: (req: http.IncomingMessage, res: http.ServerResponse, net: Network, body: Buffer) => void | Promise<void>): Promise<Network> {
  const net: Network = { url: '', fail: [], posts: [], uploads: 0, signIns: 0, loseAnswer: false, counts: {}, profile: { followers: 120, following: 30, posts: 55 }, close: async () => undefined };
  const server = http.createServer(async (req, res) => {
    const body = await read(req);
    try {
      await handler(req, res, net, body);
    } catch (error) {
      send(res, 500, { error: String(error) });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  net.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  net.close = () =>
    new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  return net;
}

/** Gives the next queued refusal, if there is one. */
export function refused(net: Network, res: http.ServerResponse): boolean {
  const next = net.fail.shift();
  if (!next) return false;
  send(res, next.status, next.json, next.headers);
  return true;
}

export async function startMastodon(): Promise<Network> {
  const byKey = new Map<string, unknown>();
  let n = 0;
  return listen((req, res, net, body) => {
    const url = req.url ?? '';
    const authorised = req.headers.authorization === 'Bearer good-token';
    if (url === '/api/v1/accounts/verify_credentials') return authorised ? send(res, 200, { username: 'ana', display_name: 'Ana', avatar: 'https://img.example/ana.png', url: 'https://social.test/@ana', followers_count: net.profile.followers, following_count: net.profile.following, statuses_count: net.profile.posts }) : send(res, 401, { error: 'The access token is invalid' });
    if (url === '/api/v2/instance') return send(res, 200, { configuration: { statuses: { max_characters: 300, max_media_attachments: 4 } } });
    if (!authorised) return send(res, 401, { error: 'The access token is invalid' });
    if (url === '/api/v2/media' && req.method === 'POST') {
      net.uploads += 1;
      return send(res, 200, { id: `media-${net.uploads}` });
    }
    const one = /^\/api\/v1\/statuses\/([^/?]+)$/.exec(url);
    if (one && req.method === 'GET') {
      const c = net.counts[decodeURIComponent(one[1]!)];
      return c ? send(res, 200, { id: one[1], favourites_count: c.likes, reblogs_count: c.reposts, replies_count: c.replies }) : send(res, 404, { error: 'Record not found' });
    }
    if (url === '/api/v1/statuses' && req.method === 'POST') {
      const parsed = JSON.parse(body.toString('utf8'));
      net.posts.push({ body: parsed, headers: req.headers });
      const key = String(req.headers['idempotency-key'] ?? '');
      if (net.loseAnswer) {
        net.loseAnswer = false;
        const made = { id: `status-${(n += 1)}`, url: `https://social.test/@ana/${n}` };
        if (key) byKey.set(key, made);
        return void res.socket?.destroy();
      }
      if (refused(net, res)) return;
      if (key && byKey.has(key)) return send(res, 200, byKey.get(key));
      const made = { id: `status-${(n += 1)}`, url: `https://social.test/@ana/${n}` };
      if (key) byKey.set(key, made);
      return send(res, 200, made);
    }
    send(res, 404, { error: 'not here' });
  });
}

export async function startBluesky(): Promise<Network & { records: { uri: string; cid: string; value: any }[] }> {
  const records: { uri: string; cid: string; value: any }[] = [];
  let n = 0;
  const net = await listen((req, res, net, body) => {
    const url = req.url ?? '';
    const path = url.split('?')[0]!;
    if (path === '/xrpc/com.atproto.server.createSession') {
      net.signIns += 1;
      const sent = JSON.parse(body.toString('utf8'));
      return sent.identifier === 'ana.test' && sent.password === 'good-pass' ? send(res, 200, { did: 'did:plc:ana', handle: 'ana.test', accessJwt: `jwt-${net.signIns}` }) : send(res, 401, { error: 'AuthenticationRequired', message: 'Invalid identifier or password' });
    }
    if (path === '/xrpc/com.atproto.identity.resolveHandle') return /handle=bob\.test/.test(url) ? send(res, 200, { did: 'did:plc:bob' }) : send(res, 400, { error: 'InvalidRequest', message: 'Unable to resolve handle' });
    if (!/^Bearer jwt-\d+$/.test(String(req.headers.authorization))) return send(res, 401, { error: 'AuthenticationRequired' });
    if (path === '/xrpc/app.bsky.actor.getProfile') return send(res, 200, { displayName: 'Ana B', avatar: 'https://img.example/ana-b.png', followersCount: net.profile.followers, followsCount: net.profile.following, postsCount: net.profile.posts });
    if (path === '/xrpc/app.bsky.feed.getPosts') {
      const uris = new URL(url, 'http://x').searchParams.getAll('uris');
      return send(res, 200, { posts: uris.filter((u) => net.counts[u]).map((u) => ({ uri: u, likeCount: net.counts[u]!.likes, repostCount: net.counts[u]!.reposts, replyCount: net.counts[u]!.replies, quoteCount: 0 })) });
    }
    if (path === '/xrpc/com.atproto.repo.uploadBlob') {
      net.uploads += 1;
      return send(res, 200, { blob: { $type: 'blob', ref: { $link: `blob-${net.uploads}` }, mimeType: req.headers['content-type'], size: body.length } });
    }
    if (path === '/xrpc/com.atproto.repo.listRecords') return send(res, 200, { records });
    if (path === '/xrpc/com.atproto.repo.createRecord') {
      const parsed = JSON.parse(body.toString('utf8'));
      net.posts.push({ body: parsed, headers: req.headers });
      if (net.loseAnswer) {
        net.loseAnswer = false;
        n += 1;
        records.push({ uri: `at://did:plc:ana/app.bsky.feed.post/r${n}`, cid: `cid${n}`, value: parsed.record });
        return void res.socket?.destroy();
      }
      if (refused(net, res)) return;
      n += 1;
      const made = { uri: `at://did:plc:ana/app.bsky.feed.post/r${n}`, cid: `cid${n}` };
      records.push({ ...made, value: parsed.record });
      return send(res, 200, made);
    }
    send(res, 404, { error: 'MethodNotImplemented' });
  });
  return Object.assign(net, { records });
}
