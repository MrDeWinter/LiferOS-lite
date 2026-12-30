import assert from 'node:assert/strict';
import { installBrowser, installClock, installRelayFetch } from './_fakes';
import { startInstagram } from './_moreNetworks';

installBrowser();
const clock = installClock('2026-10-26T12:00:00.000Z');
const relay = installRelayFetch();
const ig = await startInstagram();
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ instagram: { api: ig.url, token: ig.url, auth: ig.url } });

const { addAccount, ensureSocial, saveMedia, savePost, storeOf } = await import('../../../src/lib/social/store');
const { publishPost, runSchedule } = await import('../../../src/lib/social/publisher');
const { setOutboxForTests } = await import('../../../src/lib/social/outbox');
const { newPostFields } = await import('../../../src/lib/social/rules');
// @ts-expect-error plain JavaScript
const { handleSocialAction } = await import('../../../vite-plugins/social/relay.mjs');
type Post = import('../../../src/lib/social/types').SocialPost;

const ME = 'tester';
await ensureSocial(ME);
const REDIRECT = 'http://localhost:5175/';

// Signs the account in the way the page does.
const start = (await handleSocialAction('oauth-start', { provider: 'instagram', clientId: 'igid', redirectUri: REDIRECT })) as any;
const back = new URL((await fetch(start.url, { redirect: 'manual' })).headers.get('location')!);
const done = (await handleSocialAction('oauth-finish', { provider: 'instagram', clientId: 'igid', clientSecret: 'ig-secret', redirectUri: REDIRECT, code: back.searchParams.get('code') })) as any;
const a = done.accounts[0];
const account = addAccount(ME, { provider: 'instagram', handle: a.handle, name: a.name, picture: a.picture, profileUrl: a.profileUrl, limits: a.limits, secret: a.secret })!;

// The online outbox, stood in for: it hands out addresses and remembers what was put up and taken down.
const up: { id: number; size: number }[] = [];
const down: string[] = [];
let handed = 0;
let failUpload: string | null = null;
setOutboxForTests({
  async handOver(pictures) {
    if (failUpload) throw new Error(failUpload);
    const paths = pictures.map((p) => {
      handed += 1;
      up.push({ id: handed, size: p.size });
      return `me/${handed}.jpg`;
    });
    return { urls: paths.map((p) => `https://outbox.test/${p}`), paths };
  },
  async remove(paths) {
    down.push(...paths);
  },
  async sweep() {},
});

const jpeg = (name: string) => saveMedia(ME, { id: name, name: `${name}.jpg`, type: 'image/jpeg', size: 20, width: 1080, height: 1080, createdAt: clock.iso() }, new Blob([`jpeg bytes of ${name}`], { type: 'image/jpeg' }));
let n = 0;
const make = (text: string, mediaIds: string[]): Post => ({
  id: `post-${(n += 1)}`,
  ...newPostFields([account.id], clock.iso(), new Date(Date.parse(clock.iso()) - 60_000).toISOString()),
  status: 'scheduled',
  original: { parts: [{ text, mediaIds }] },
});
const stored = (id: string) => storeOf(ME).data.posts.find((p) => p.id === id)!;

// ---- One picture: handed over, used, taken down ----
await jpeg('one');
await savePost(ME, make('A picture #books', ['one']));
await runSchedule(ME);
assert.equal(stored('post-1').status, 'published', JSON.stringify(stored('post-1').results));
assert.equal(ig.containers[0]!.image_url, 'https://outbox.test/me/1.jpg', 'Instagram was given the outbox address, not the picture');
assert.equal(ig.containers[0]!.caption, 'A picture #books');
assert.deepEqual(down, ['me/1.jpg'], 'the picture came down again once the post was out');
assert.equal(stored('post-1').results[account.id]!.posted[0]!.url, 'https://www.instagram.com/p/m1/');
// the picture's own bytes never went through the relay
assert.ok(!relay.log.some((r) => r.action === 'publish' && r.body.pictures?.length), 'nothing was sent through the relay as a picture');

// ---- A carousel keeps its order ----
await Promise.all(['a', 'b', 'c'].map(jpeg));
await savePost(ME, make('Three', ['a', 'b', 'c']));
await runSchedule(ME);
assert.equal(stored('post-2').status, 'published');
const items = ig.containers.filter((c) => c.is_carousel_item === 'true').map((c) => c.image_url);
assert.deepEqual(items, ['https://outbox.test/me/2.jpg', 'https://outbox.test/me/3.jpg', 'https://outbox.test/me/4.jpg']);
assert.deepEqual(down.slice(1), ['me/2.jpg', 'me/3.jpg', 'me/4.jpg']);

// ---- A refusal: the pictures still come down, and the post says why ----
await jpeg('x');
ig.fail.push({ status: 400, json: { error: { message: 'Invalid parameter', code: 100, error_user_msg: 'The image aspect ratio is not supported.' } } });
await savePost(ME, make('Refused', ['x']));
await runSchedule(ME);
assert.equal(stored('post-3').status, 'failed');
assert.match(stored('post-3').results[account.id]!.error!, /aspect ratio is not supported/);
assert.ok(down.includes('me/5.jpg'), 'the refused post’s picture was taken down too');

// ---- The outbox can't be used (no online account, or its setup is old): said in words, nothing posted ----
failUpload = 'Instagram needs LiferOS’s online account: your pictures are handed to Instagram through a temporary public address.';
const posted = ig.published.length;
await jpeg('y');
await savePost(ME, make('No outbox', ['y']));
await runSchedule(ME);
assert.equal(stored('post-4').status, 'failed');
assert.match(stored('post-4').results[account.id]!.error!, /online account/);
assert.equal(ig.published.length, posted, 'nothing reached Instagram');
failUpload = null;

// ---- With no online account at all, the real outbox says so ----
setOutboxForTests(null);
await jpeg('z');
await savePost(ME, make('Signed out', ['z']));
await runSchedule(ME);
assert.equal(stored('post-5').status, 'failed');
assert.match(stored('post-5').results[account.id]!.error!, /Instagram needs LiferOS’s online account.*Settings → Online setup/);

// ---- A post can be tried again by hand once the person has fixed it ----
setOutboxForTests({ async handOver(p) { const paths = p.map((_, i) => `again/${i}.jpg`); return { urls: paths.map((x) => `https://outbox.test/${x}`), paths }; }, async remove() {}, async sweep() {} });
const again = await publishPost(ME, 'post-5', { manual: true });
assert.equal(again?.status, 'published');

await ig.close();
relay.restore();
clock.restore();
console.log('publisher-instagram ok');
process.exit(0);
