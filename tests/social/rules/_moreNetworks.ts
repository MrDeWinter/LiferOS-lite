import { listen, refused, send, type Network } from './_networks';

/**
 * Stand-ins for Threads, Telegram and Discord: just enough of each one's API for the relay to be tested against, with a
 * log of what was asked. They check what they are sent the way the real ones do where it matters (the bot's token in the
 * address, the webhook's id and token, Threads' two-step publishing), and `fail` queues a refusal for the next publish.
 */

const form = (text: string) => Object.fromEntries(new URLSearchParams(text));
const fieldsOf = (raw: Buffer, type: string | undefined): Record<string, any> => {
  const text = raw.toString('utf8');
  if (type?.includes('json')) return JSON.parse(text || '{}');
  if (type?.includes('x-www-form-urlencoded')) return form(text);
  // A form with files: its plain fields are read out, the files are only counted.
  const fields: Record<string, any> = { multipart: true, files: (text.match(/filename="/g) ?? []).length };
  for (const m of text.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) fields[m[1]!] = m[2];
  return fields;
};

// ---- Threads ----

export interface ThreadsNet extends Network {
  authCalls: Record<string, string>[];
  tokenCalls: Record<string, string>[];
  /** The tokens the API accepts now. */
  valid: Set<string>;
  containers: Record<string, string>[];
  published: { id: string; creation: string }[];
  refreshes: number;
}

export async function startThreads(): Promise<ThreadsNet> {
  const containers: Record<string, string>[] = [];
  const published: { id: string; creation: string }[] = [];
  const net = (await listen((req, res, net, raw) => {
    const t = net as any as ThreadsNet;
    const url = new URL(req.url ?? '', 'http://x');
    const fields = req.method === 'POST' ? (fieldsOf(raw, req.headers['content-type']) as Record<string, string>) : Object.fromEntries(url.searchParams);
    if (url.pathname === '/oauth/authorize') {
      t.authCalls.push(Object.fromEntries(url.searchParams));
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'thcode');
      back.searchParams.set('state', url.searchParams.get('state')!);
      res.writeHead(302, { location: back.href });
      return void res.end();
    }
    if (url.pathname === '/oauth/access_token') {
      t.tokenCalls.push(fields);
      if (fields.code !== 'thcode' || fields.client_secret !== 'th-secret' || fields.grant_type !== 'authorization_code') return send(res, 400, { error_type: 'OAuthException', code: 400, error_message: 'Matching code was not found or was already used' });
      t.valid.add('thshort');
      return send(res, 200, { access_token: 'thshort', token_type: 'bearer', user_id: 5551234 });
    }
    if (url.pathname === '/access_token') {
      t.tokenCalls.push(fields);
      if (fields.grant_type !== 'th_exchange_token' || fields.client_secret !== 'th-secret' || fields.access_token !== 'thshort') return send(res, 400, { error: { message: 'Invalid OAuth access token', code: 190 } });
      t.valid.add('thlong');
      return send(res, 200, { access_token: 'thlong', token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.pathname === '/refresh_access_token') {
      t.tokenCalls.push(fields);
      if (fields.grant_type !== 'th_refresh_token' || !t.valid.has(fields.access_token ?? '')) return send(res, 400, { error: { message: 'Invalid OAuth access token', code: 190 } });
      t.refreshes += 1;
      t.valid.add('thlong2');
      return send(res, 200, { access_token: 'thlong2', token_type: 'bearer', expires_in: 5183944 });
    }
    const token = fields.access_token ?? '';
    if (!t.valid.has(token)) return send(res, 400, { error: { message: 'Error validating access token', type: 'OAuthException', code: 190 } });
    t.calls.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/v1.0/5551234' && req.method === 'GET') return send(res, 200, { id: '5551234', username: 'ana_t', name: 'Ana T', threads_profile_picture_url: 'https://img.example/t.png' });
    if (url.pathname === '/v1.0/5551234/threads' && req.method === 'POST') {
      if (refused(net, res)) return;
      containers.push(fields);
      return send(res, 200, { id: `container${containers.length}` });
    }
    const container = /^\/v1\.0\/(container\d+)$/.exec(url.pathname);
    if (container) return send(res, 200, { id: container[1], status: t.containerStatus.shift() ?? 'FINISHED' });
    if (url.pathname === '/v1.0/5551234/threads_publish' && req.method === 'POST') {
      if (refused(net, res)) return;
      const id = `media${published.length + 1}`;
      published.push({ id, creation: fields.creation_id! });
      return send(res, 200, { id });
    }
    const media = /^\/v1\.0\/(media\d+)$/.exec(url.pathname);
    if (media) return send(res, 200, { id: media[1], permalink: `https://www.threads.com/@ana_t/post/${media[1]}` });
    send(res, 404, { error: { message: 'Unsupported get request', code: 100 } });
  })) as any as ThreadsNet & { containerStatus: string[]; calls: string[] };
  Object.assign(net, { authCalls: [], tokenCalls: [], valid: new Set<string>(), containers, published, refreshes: 0, containerStatus: [], calls: [] });
  return net;
}

// ---- Telegram ----

export const TELEGRAM_TOKEN = '123456789:AAH-bot_token_for_the_tests_0001';

export interface TelegramNet extends Network {
  /** Calls to the bot API in order: the method, and the fields it was sent. */
  sent: { method: string; fields: Record<string, any> }[];
  /** Whether the bot is an admin of the channel (it can post). */
  admin: boolean;
}

export async function startTelegram(): Promise<TelegramNet> {
  let id = 0;
  const sent: { method: string; fields: Record<string, any> }[] = [];
  const net = (await listen((req, res, net, raw) => {
    const t = net as any as TelegramNet;
    const url = new URL(req.url ?? '', 'http://x');
    const call = /^\/bot([^/]+)\/(\w+)$/.exec(url.pathname);
    if (!call) return send(res, 404, { ok: false, error_code: 404, description: 'Not Found' });
    if (call[1] !== TELEGRAM_TOKEN) return send(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' });
    const method = call[2]!;
    const fields = fieldsOf(raw, req.headers['content-type']);
    sent.push({ method, fields });
    const known = ['@mychannel', '-1001234567890'];
    if (method === 'getMe') return send(res, 200, { ok: true, result: { id: 777, is_bot: true, username: 'liferos_bot' } });
    if (method === 'getChat') {
      if (!known.includes(fields.chat_id)) return send(res, 400, { ok: false, error_code: 400, description: 'Bad Request: chat not found' });
      return send(res, 200, { ok: true, result: { id: -1001234567890, type: 'channel', title: 'My Channel', username: fields.chat_id === '@mychannel' ? 'mychannel' : undefined } });
    }
    if (method === 'getChatMember') return send(res, 200, { ok: true, result: t.admin ? { status: 'administrator', can_post_messages: true } : { status: 'member' } });
    if (method === 'getChatMemberCount') return send(res, 200, { ok: true, result: 321 });
    if (['sendMessage', 'sendPhoto', 'sendMediaGroup'].includes(method)) {
      if (refused(net, res)) return;
      if (!known.includes(fields.chat_id)) return send(res, 400, { ok: false, error_code: 400, description: 'Bad Request: chat not found' });
      if (method === 'sendMediaGroup') {
        const count = (JSON.parse(fields.media) as unknown[]).length;
        return send(res, 200, { ok: true, result: Array.from({ length: count }, () => ({ message_id: (id += 1) })) });
      }
      return send(res, 200, { ok: true, result: { message_id: (id += 1) } });
    }
    send(res, 404, { ok: false, error_code: 404, description: 'Not Found' });
  })) as any as TelegramNet;
  Object.assign(net, { sent, admin: true });
  return net;
}

// ---- Discord ----

export const DISCORD_ID = '123456789012345678';
export const DISCORD_TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789ABCD';

export interface DiscordNet extends Network {
  messages: { query: string; fields: Record<string, any> }[];
  /** Every address that came, so a test can say nothing was asked. */
  addresses: string[];
}

export async function startDiscord(): Promise<DiscordNet> {
  let n = 0;
  const messages: { query: string; fields: Record<string, any> }[] = [];
  const addresses: string[] = [];
  const net = (await listen((req, res, net, raw) => {
    const url = new URL(req.url ?? '', 'http://x');
    addresses.push(`${req.method} ${url.pathname}`);
    const hook = /^\/api\/webhooks\/(\d+)\/([\w-]+)$/.exec(url.pathname);
    if (!hook || hook[1] !== DISCORD_ID || hook[2] !== DISCORD_TOKEN) return send(res, 404, { message: 'Unknown Webhook', code: 10015 });
    if (req.method === 'GET') return send(res, 200, { id: DISCORD_ID, type: 1, name: 'LiferOS', avatar: 'av1', channel_id: '222', guild_id: '111', token: DISCORD_TOKEN });
    if (req.method === 'POST') {
      if (refused(net, res)) return;
      const fields = fieldsOf(raw, req.headers['content-type']);
      messages.push({ query: url.search, fields });
      const content = fields.payload_json ? JSON.parse(fields.payload_json).content : fields.content;
      if (!content && !fields.files) return send(res, 400, { message: 'Cannot send an empty message', code: 50006 });
      n += 1;
      return send(res, 200, { id: `9${n}`, channel_id: '222', guild_id: '111', content });
    }
    send(res, 405, {});
  })) as any as DiscordNet;
  Object.assign(net, { messages, addresses });
  return net;
}

// ---- Instagram (Instagram API with Instagram Login) ----

export interface InstagramNet extends Network {
  authCalls: Record<string, string>[];
  tokenCalls: Record<string, string>[];
  valid: Set<string>;
  /** Every container asked for, in order (a picture, a carousel item or a carousel). */
  containers: Record<string, string>[];
  published: { id: string; creation: string }[];
  /** What the next container status answers say (then FINISHED). */
  statuses: string[];
  refreshes: number;
  accountType: string;
  /** The code exchange answers a list of one (Meta's newer shape) when true, the sign-in itself when false. */
  listAnswer: boolean;
  likes: Record<string, { like_count: number; comments_count: number }>;
}

export async function startInstagram(): Promise<InstagramNet> {
  const containers: Record<string, string>[] = [];
  const published: { id: string; creation: string }[] = [];
  const net = (await listen((req, res, net, raw) => {
    const t = net as any as InstagramNet;
    const url = new URL(req.url ?? '', 'http://x');
    const fields = req.method === 'POST' ? (fieldsOf(raw, req.headers['content-type']) as Record<string, string>) : Object.fromEntries(url.searchParams);
    if (url.pathname === '/oauth/authorize') {
      t.authCalls.push(Object.fromEntries(url.searchParams));
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'igcode');
      back.searchParams.set('state', url.searchParams.get('state')!);
      res.writeHead(302, { location: back.href });
      return void res.end();
    }
    if (url.pathname === '/oauth/access_token') {
      t.tokenCalls.push(fields);
      if (fields.code !== 'igcode' || fields.client_secret !== 'ig-secret' || fields.grant_type !== 'authorization_code') return send(res, 400, { error_type: 'OAuthException', code: 400, error_message: 'Matching code was not found or was already used' });
      t.valid.add('igshort');
      const sign = { access_token: 'igshort', user_id: 99999, permissions: 'instagram_business_basic,instagram_business_content_publish' };
      return send(res, 200, t.listAnswer ? { data: [sign] } : sign);
    }
    if (url.pathname === '/access_token') {
      t.tokenCalls.push(fields);
      if (fields.grant_type !== 'ig_exchange_token' || fields.client_secret !== 'ig-secret' || fields.access_token !== 'igshort') return send(res, 400, { error: { message: 'Invalid OAuth access token', code: 190 } });
      t.valid.add('iglong');
      return send(res, 200, { access_token: 'iglong', token_type: 'bearer', expires_in: 5183944 });
    }
    if (url.pathname === '/refresh_access_token') {
      t.tokenCalls.push(fields);
      if (fields.grant_type !== 'ig_refresh_token' || !t.valid.has(fields.access_token ?? '')) return send(res, 400, { error: { message: 'Invalid OAuth access token', code: 190 } });
      t.refreshes += 1;
      t.valid.add('iglong2');
      return send(res, 200, { access_token: 'iglong2', token_type: 'bearer', expires_in: 5183944 });
    }
    if (!t.valid.has(fields.access_token ?? '')) return send(res, 400, { error: { message: 'Invalid OAuth access token - Cannot parse access token', type: 'OAuthException', code: 190 } });
    const path = url.pathname.replace(/^\/v\d+\.\d+/, '');
    t.calls = t.calls ?? [];
    (t as any).calls.push(`${req.method} ${path}`);
    if (path === '/me') {
      if ((fields.fields ?? '').includes('followers_count')) return send(res, 200, { followers_count: 777, follows_count: 12, media_count: 40 });
      return send(res, 200, { user_id: '17841400000', username: 'ana_ig', name: 'Ana IG', account_type: t.accountType, profile_picture_url: 'https://img.example/ig.png' });
    }
    if (path === '/17841400000/media' && req.method === 'POST') {
      if (refused(net, res)) return;
      containers.push(fields);
      return send(res, 200, { id: `c${containers.length}` });
    }
    const container = /^\/(c\d+)$/.exec(path);
    if (container) return send(res, 200, { id: container[1], status_code: t.statuses.shift() ?? 'FINISHED' });
    if (path === '/17841400000/media_publish' && req.method === 'POST') {
      if (refused(net, res)) return;
      const id = `m${published.length + 1}`;
      published.push({ id, creation: fields.creation_id! });
      return send(res, 200, { id });
    }
    const media = /^\/(m\d+)$/.exec(path);
    if (media) {
      if ((fields.fields ?? '').includes('like_count')) return send(res, 200, { id: media[1], ...(t.likes[media[1]!] ?? { like_count: 0, comments_count: 0 }) });
      return send(res, 200, { id: media[1], permalink: `https://www.instagram.com/p/${media[1]}/` });
    }
    send(res, 404, { error: { message: 'Unsupported get request', code: 100 } });
  })) as any as InstagramNet;
  Object.assign(net, { authCalls: [], tokenCalls: [], valid: new Set<string>(), containers, published, statuses: [], refreshes: 0, accountType: 'BUSINESS', listAnswer: true, likes: {} });
  return net;
}
