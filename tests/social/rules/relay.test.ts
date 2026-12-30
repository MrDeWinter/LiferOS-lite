import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript
import { handleSocialAction, facetsFor, SocialError } from '../../../vite-plugins/social/relay.mjs';
import { startBluesky, startMastodon } from './_networks';

const mastodon = await startMastodon();
const bluesky = await startBluesky();
const png = { type: 'image/png', data: Buffer.from('not really a png').toString('base64'), alt: 'A cat' };

const rejects = async (action: string, body: unknown, status: number, match: RegExp) => {
  try {
    await handleSocialAction(action, body);
  } catch (error) {
    assert.ok(error instanceof SocialError, `${error}`);
    assert.equal((error as { status: number }).status, status, (error as Error).message);
    assert.match((error as Error).message, match);
    return;
  }
  assert.fail(`expected ${action} to be refused`);
};

// ---- Signing in ----
const m = (await handleSocialAction('check', { provider: 'mastodon', server: mastodon.url, secret: { token: 'good-token' } })) as any;
assert.equal(m.ok, true);
assert.equal(m.handle, `@ana@${new URL(mastodon.url).host}`);
assert.equal(m.name, 'Ana');
assert.deepEqual(m.limits, { maxChars: 300, maxImages: 4 }, 'the server’s own limits are read');
await rejects('check', { provider: 'mastodon', server: mastodon.url, secret: { token: 'wrong' } }, 401, /doesn’t accept this access token/);
await rejects('check', { provider: 'mastodon', server: mastodon.url, secret: {} }, 400, /Add the access token/);
const b = (await handleSocialAction('check', { provider: 'bluesky', server: bluesky.url, secret: { identifier: '@ana.test', appPassword: 'good-pass' } })) as any;
assert.equal(b.handle, 'ana.test');
assert.equal(b.name, 'Ana B');
assert.equal(b.profileUrl, 'https://bsky.app/profile/ana.test');
await rejects('check', { provider: 'bluesky', server: bluesky.url, secret: { identifier: 'ana.test', appPassword: 'nope' } }, 401, /didn’t accept that handle and app password/);

// ---- Which servers it will talk to ----
process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE = '0';
await rejects('check', { provider: 'mastodon', server: 'http://mastodon.example', secret: { token: 'x' } }, 400, /https only/);
await rejects('check', { provider: 'mastodon', server: 'https://127.0.0.1', secret: { token: 'x' } }, 400, /private network/);
await rejects('check', { provider: 'mastodon', server: 'https://localhost', secret: { token: 'x' } }, 400, /private network/);
await rejects('check', { provider: 'mastodon', server: 'https://me:pw@mastodon.example', secret: { token: 'x' } }, 400, /no name or password/);
await rejects('check', { provider: 'mastodon', server: 'https://exa mple.com', secret: { token: 'x' } }, 400, /isn’t a server address/);
await rejects('check', { provider: 'mastodon', secret: { token: 'x' } }, 400, /Which server/);
process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE = '1';
await rejects('publish', { provider: 'twitter', text: 'hi' }, 400, /Mastodon, Bluesky, X, LinkedIn, Facebook Pages, Threads, Instagram, Telegram and Discord/);
await rejects('delete', { provider: 'mastodon', server: mastodon.url }, 404, /doesn’t know that social request/);

// ---- Mastodon: posting ----
const mast = { provider: 'mastodon', server: mastodon.url, secret: { token: 'good-token' } };
const first = (await handleSocialAction('publish', { ...mast, text: 'Hello Mastodon', pictures: [], key: 'post1:a:0' })) as any;
assert.equal(first.ok, true);
assert.match(first.posted.id, /^status-/);
assert.equal(mastodon.posts[0]!.body.status, 'Hello Mastodon');
assert.equal(mastodon.posts[0]!.body.visibility, 'public');
assert.equal(mastodon.posts[0]!.headers['idempotency-key'], 'post1:a:0');
const again = (await handleSocialAction('publish', { ...mast, text: 'Hello Mastodon', pictures: [], key: 'post1:a:0' })) as any;
assert.equal(again.posted.id, first.posted.id, 'the same key is the same post, however often it is asked');
const reply = (await handleSocialAction('publish', { ...mast, text: 'And more', pictures: [png, png], replyTo: { parent: first.posted, root: first.posted }, key: 'post1:a:1' })) as any;
assert.equal(reply.ok, true);
const replyBody = mastodon.posts.at(-1)!.body;
assert.equal(replyBody.in_reply_to_id, first.posted.id, 'a thread replies to the message before');
assert.deepEqual(replyBody.media_ids, ['media-1', 'media-2'], 'pictures are uploaded first');
assert.equal(mastodon.uploads, 2);

// ---- What a refusal means ----
mastodon.fail.push({ status: 429, headers: { 'retry-after': '120' } });
assert.deepEqual(await handleSocialAction('publish', { ...mast, text: 'x', key: 'k1' }), { ok: false, kind: 'rate-limit', message: `${new URL(mastodon.url).host} says to slow down.`, retryAfter: 120 });
mastodon.fail.push({ status: 401, json: { error: 'The access token is invalid' } });
assert.equal(((await handleSocialAction('publish', { ...mast, text: 'x', key: 'k2' })) as any).kind, 'sign-in');
mastodon.fail.push({ status: 503 });
assert.equal(((await handleSocialAction('publish', { ...mast, text: 'x', key: 'k3' })) as any).kind, 'temporary');
mastodon.fail.push({ status: 422, json: { error: 'Validation failed: Text character limit of 300 exceeded' } });
const rejected = (await handleSocialAction('publish', { ...mast, text: 'x', key: 'k4' })) as any;
assert.equal(rejected.kind, 'rejected');
assert.match(rejected.message, /character limit of 300 exceeded/, 'the server’s own reason is passed on');
mastodon.loseAnswer = true;
const lost = (await handleSocialAction('publish', { ...mast, text: 'lost answer', key: 'k5' })) as any;
assert.equal(lost.kind, 'temporary', 'a cut connection is worth trying again');
const found = (await handleSocialAction('publish', { ...mast, text: 'lost answer', key: 'k5' })) as any;
assert.equal(found.ok, true);
assert.equal(mastodon.posts.filter((p) => p.headers['idempotency-key'] === 'k5').length, 2, 'asked twice');
const sameAgain = (await handleSocialAction('publish', { ...mast, text: 'lost answer', key: 'k5' })) as any;
assert.equal(sameAgain.posted.id, found.posted.id, 'but the server made it once');

// ---- Bluesky: posting ----
const sky = { provider: 'bluesky', server: bluesky.url, secret: { identifier: 'ana.test', appPassword: 'good-pass' } };
const one = (await handleSocialAction('publish', { ...sky, text: 'Hi 👋 https://example.com/page. #launch @bob.test', pictures: [], createdAt: '2026-10-24T10:00:00.000Z' })) as any;
assert.equal(one.ok, true);
assert.match(one.posted.url, /^https:\/\/bsky\.app\/profile\/ana\.test\/post\/r\d+$/);
const rec = bluesky.records.at(-1)!.value;
assert.equal(rec.createdAt, '2026-10-24T10:00:00.000Z', 'stamped with the time LiferOS gave');
const kinds = rec.facets.map((f: any) => f.features[0].$type.split('#')[1]);
assert.deepEqual(kinds, ['link', 'tag', 'mention']);
const bytes = new TextEncoder().encode(rec.text);
const slice = (f: any) => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
assert.equal(slice(rec.facets[0]), 'https://example.com/page', 'the full stop after an address is not part of it, and an emoji before it is counted in bytes');
assert.equal(slice(rec.facets[1]), '#launch');
assert.equal(rec.facets[1].features[0].tag, 'launch');
assert.equal(slice(rec.facets[2]), '@bob.test');
assert.equal(rec.facets[2].features[0].did, 'did:plc:bob');
await handleSocialAction('publish', { ...sky, text: 'second', createdAt: '2026-10-24T10:00:01.000Z' });
assert.equal(bluesky.signIns, 2, 'one sign-in for the check, one for the posts, kept for the next');
const withPictures = (await handleSocialAction('publish', { ...sky, text: 'with pictures', pictures: [png], createdAt: '2026-10-24T10:00:02.000Z' })) as any;
const pictured = bluesky.records.at(-1)!.value;
assert.equal(pictured.embed.$type, 'app.bsky.embed.images');
assert.equal(pictured.embed.images[0].alt, 'A cat');
assert.equal(pictured.embed.images[0].image.$type, 'blob');
const threaded = (await handleSocialAction('publish', { ...sky, text: 'in reply', replyTo: { parent: withPictures.posted, root: one.posted }, createdAt: '2026-10-24T10:00:03.000Z' })) as any;
const reply2 = bluesky.records.at(-1)!.value;
assert.equal(reply2.reply.parent.uri, withPictures.posted.uri);
assert.equal(reply2.reply.root.uri, one.posted.uri, 'every reply points at the first message and the one before');
assert.equal(threaded.ok, true);

// a sign-in that went stale is renewed once, by itself
bluesky.fail.push({ status: 400, json: { error: 'ExpiredToken', message: 'Token has expired' } });
const signIns = bluesky.signIns;
const renewed = (await handleSocialAction('publish', { ...sky, text: 'after expiry', createdAt: '2026-10-24T10:00:04.000Z' })) as any;
assert.equal(renewed.ok, true);
assert.equal(bluesky.signIns, signIns + 1);
bluesky.fail.push({ status: 429, headers: { 'ratelimit-reset': String(Math.round(Date.now() / 1000) + 90) } });
const limited = (await handleSocialAction('publish', { ...sky, text: 'x', createdAt: '2026-10-24T10:00:05.000Z' })) as any;
assert.equal(limited.kind, 'rate-limit');
assert.ok(limited.retryAfter >= 85 && limited.retryAfter <= 91, `${limited.retryAfter}`);

// a try whose answer was lost is found again instead of being posted twice
bluesky.loseAnswer = true;
const cut = (await handleSocialAction('publish', { ...sky, text: 'cut off', createdAt: '2026-10-24T10:00:06.000Z' })) as any;
assert.equal(cut.kind, 'temporary');
const before = bluesky.records.length;
const retry = (await handleSocialAction('publish', { ...sky, text: 'cut off', createdAt: '2026-10-24T10:00:06.000Z', recheck: true })) as any;
assert.equal(retry.ok, true);
assert.equal(bluesky.records.length, before, 'nothing was posted a second time');
assert.equal(retry.posted.uri, bluesky.records.at(-1)!.uri);

// ---- Metrics ----
mastodon.counts['status-1'] = { likes: 5, reposts: 2, replies: 1 };
const mm = (await handleSocialAction('metrics', { ...mast, ids: ['status-1', 'status-missing'] })) as any;
assert.deepEqual([mm.followers, mm.following, mm.posts], [120, 30, 55]);
assert.deepEqual(mm.stats, { 'status-1': { likes: 5, reposts: 2, replies: 1 } }, 'a post the server doesn’t know is left out, not an error');
bluesky.counts['at://did:plc:ana/app.bsky.feed.post/r1'] = { likes: 9, reposts: 3, replies: 4 };
bluesky.profile.followers = 77;
const bm = (await handleSocialAction('metrics', { ...sky, ids: ['at://did:plc:ana/app.bsky.feed.post/r1', 'at://did:plc:ana/app.bsky.feed.post/gone'] })) as any;
assert.equal(bm.followers, 77);
assert.deepEqual(bm.stats, { 'at://did:plc:ana/app.bsky.feed.post/r1': { likes: 9, reposts: 3, replies: 4 } });
const noPosts = (await handleSocialAction('metrics', { ...sky })) as any;
assert.deepEqual(noPosts.stats, {}, 'followers alone, when no posts are asked about');
await rejects('metrics', { ...mast, secret: { token: 'wrong' }, ids: [] }, 401, /doesn’t accept this access token/);

// ---- Bad requests ----
await rejects('publish', { ...mast, text: '   ', pictures: [] }, 400, /nothing to post/);
await rejects('publish', { ...mast, text: 'x', pictures: Array.from({ length: 11 }, () => png) }, 400, /10 pictures at most/);
await rejects('publish', { ...mast, text: 'x', pictures: [{ type: 'application/pdf', data: 'AAAA' }] }, 400, /Only JPEG, PNG, GIF and WebP/);
await rejects('publish', { ...mast, text: 'x', pictures: [{ type: 'image/png', data: '' }] }, 400, /came through empty/);

// ---- Facets alone ----
const none = await facetsFor('plain words', async () => undefined);
assert.deepEqual(none, []);
const tricky = await facetsFor('(see https://a.example/x), #tag1 not#atag #123', async () => undefined);
assert.deepEqual(tricky.map((f: any) => f.features[0].$type.split('#')[1]), ['link', 'tag'], 'a number isn’t a tag; a # inside a word isn’t one');

await mastodon.close();
await bluesky.close();
console.log('relay ok');
