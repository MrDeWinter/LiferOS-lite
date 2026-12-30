import assert from 'node:assert/strict';
import { installBrowser, installClock, installRelayFetch } from './_fakes';
import { startFacebook, startLinkedIn, startX } from './_oauthNetworks';

installBrowser();
const clock = installClock('2026-10-24T12:00:00.000Z');
const relay = installRelayFetch();

const xnet = await startX();
const li = await startLinkedIn();
const fb = await startFacebook();
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ x: { api: xnet.url, auth: xnet.url }, linkedin: { api: li.url, auth: li.url }, facebook: { api: fb.url, auth: fb.url } });

const { addAccount, ensureSocial, savePost, socialDevice, storeOf, updateAccount } = await import('../../../src/lib/social/store');
const { publishPost, runSchedule } = await import('../../../src/lib/social/publisher');
const { collectMetrics } = await import('../../../src/lib/social/metrics');
const { newPostFields } = await import('../../../src/lib/social/rules');
// @ts-expect-error plain JavaScript
const { handleSocialAction } = await import('../../../vite-plugins/social/relay.mjs');
type Post = import('../../../src/lib/social/types').SocialPost;

const ME = 'tester';
await ensureSocial(ME);
const REDIRECT = 'http://localhost:5175/';

/** Signs an account in the way the page does: the sign-in page, the code, the relay's answer. */
async function signIn(provider: 'x' | 'linkedin' | 'facebook', app: { clientId: string; clientSecret?: string }, go: string) {
  const start = (await handleSocialAction('oauth-start', { provider, clientId: app.clientId, redirectUri: REDIRECT })) as any;
  const back = new URL((await fetch(start.url, { redirect: 'manual' })).headers.get('location')!);
  const done = (await handleSocialAction('oauth-finish', { provider, ...app, redirectUri: REDIRECT, code: back.searchParams.get('code'), verifier: start.verifier })) as any;
  return done.accounts.map((a: any) => addAccount(ME, { provider, handle: a.handle, name: a.name, picture: a.picture, profileUrl: a.profileUrl, limits: a.limits, secret: a.secret })).filter(Boolean)[go === 'first' ? 0 : 0];
}

const xa = await signIn('x', { clientId: 'xid', clientSecret: 'xsec' }, 'first');
const la = await signIn('linkedin', { clientId: 'liid', clientSecret: 'li-secret' }, 'first');
const fa = await signIn('facebook', { clientId: 'fbid', clientSecret: 'fb-secret' }, 'first');
assert.equal(socialDevice(ME).accounts.length, 4, 'X, LinkedIn and both Facebook Pages (the Page chosen first is used here)');

let n = 0;
const make = (words: string[], accountIds: string[], extra: Partial<Post> = {}): Post => ({
  id: `post-${(n += 1)}`,
  ...newPostFields(accountIds, clock.iso(), new Date(Date.parse(clock.iso()) - 60_000).toISOString()),
  status: 'scheduled',
  original: { parts: words.map((text) => ({ text, mediaIds: [] })) },
  ...extra,
});
const stored = (id: string) => storeOf(ME).data.posts.find((p) => p.id === id)!;
const account = (id: string) => socialDevice(ME).accounts.find((a) => a.id === id)!;

// ---- A thread: replies on X, comments on LinkedIn and Facebook ----
const thread = make(['First message #books', 'Second message', 'Third message'], [xa.id, la.id, fa.id]);
await savePost(ME, thread);
await runSchedule(ME);
let after = stored(thread.id);
assert.equal(after.status, 'published');
assert.deepEqual(xnet.tweets.map((t) => t.text), ['First message #books', 'Second message', 'Third message']);
assert.equal(xnet.tweets[1]!.body.reply.in_reply_to_tweet_id, 't1');
assert.equal(xnet.tweets[2]!.body.reply.in_reply_to_tweet_id, 't2', 'on X each message answers the one before');
assert.equal(li.shares.length, 1, 'LinkedIn has one post…');
assert.deepEqual(li.comments.map((c) => [c.object, c.text]), [['urn:li:share:1', 'Second message'], ['urn:li:share:1', 'Third message']], '…and the rest are comments on it');
assert.equal(li.shares[0]!.body.commentary, 'First message {hashtag|\\#|books}');
assert.deepEqual(fb.comments.map((c) => [c.on, c.message]), [['111_1', 'Second message'], ['111_1', 'Third message']]);
assert.match(after.results[xa.id]!.posted[0]!.url!, /^https:\/\/x\.com\/ana_x\/status\/t1$/);
assert.equal(after.results[la.id]!.posted.length, 3);

// ---- A rate limit on LinkedIn waits; the others are done ----
const limited = make(['Rate limited on LinkedIn'], [xa.id, la.id]);
await savePost(ME, limited);
li.fail.push({ status: 429, headers: { 'retry-after': '30' } });
await runSchedule(ME);
after = stored(limited.id);
assert.equal(after.status, 'publishing');
assert.equal(after.results[xa.id]!.state, 'done');
assert.equal(after.results[la.id]!.state, 'waiting');
clock.advance(61_000);
await runSchedule(ME);
assert.equal(stored(limited.id).status, 'published');
assert.equal(li.shares.length, 2, 'one more after the wait; the refused try posted nothing');

// ---- A sign-in the relay renewed is kept ----
updateAccount(ME, xa.id, { secret: { ...account(xa.id).secret, expiresAt: Date.now() + 30_000 } });
const renewing = make(['Posted after the sign-in was renewed'], [xa.id]);
await savePost(ME, renewing);
await runSchedule(ME);
assert.equal(stored(renewing.id).status, 'published');
const renewed = account(xa.id).secret;
assert.equal(renewed.accessToken, 'xat2');
assert.equal(renewed.refreshToken, 'xrt2', 'X’s refresh token works once: the new one is what is kept');
assert.ok(renewed.expiresAt! > Date.now() + 3600_000);
assert.equal(xnet.posts.at(-1)!.headers.authorization, 'Bearer xat2');
// …and used next time, with no new refresh
const tokenCalls = xnet.tokenCalls.length;
const again = make(['Next post, same sign-in'], [xa.id]);
await savePost(ME, again);
await runSchedule(ME);
assert.equal(stored(again.id).status, 'published');
assert.equal(xnet.tokenCalls.length, tokenCalls, 'a sign-in with time left is not renewed again');

// ---- A refresh X won't give is a sign-in the person has to do again ----
updateAccount(ME, xa.id, { secret: { ...account(xa.id).secret, expiresAt: Date.now() + 1000, refreshToken: 'used-up' } });
const stuck = make(['Cannot sign in'], [xa.id, la.id]);
await savePost(ME, stuck);
await runSchedule(ME);
after = stored(stuck.id);
assert.equal(after.status, 'partly');
assert.equal(after.results[xa.id]!.needsSignIn, true);
assert.equal(account(xa.id).needsSignIn, true);
assert.match(after.results[xa.id]!.error!, /wouldn’t renew the sign-in/);
assert.equal(after.results[la.id]!.state, 'done');

// ---- Facebook: a revoked token ----
const revoked = make(['Facebook says no'], [fa.id]);
await savePost(ME, revoked);
fb.fail.push({ status: 400, json: { error: { message: 'Session invalidated', code: 190 } } });
await runSchedule(ME);
assert.equal(stored(revoked.id).status, 'failed');
assert.equal(account(fa.id).needsSignIn, true);

// ---- A poll and a document go out on LinkedIn ----
const { saveMedia, saveMediaMeta } = await import('../../../src/lib/social/store');
const pollPost = make(['Settle it'], [la.id], { original: { parts: [{ text: 'Settle it', mediaIds: [], poll: { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'], days: 7 } }] } });
await savePost(ME, pollPost);
await runSchedule(ME);
assert.equal(stored(pollPost.id).status, 'published');
assert.deepEqual(li.shares.at(-1)!.body.content, { poll: { question: 'Tabs or spaces?', options: [{ text: 'Tabs' }, { text: 'Spaces' }], settings: { duration: 'SEVEN_DAYS' } } });

await saveMedia(ME, { id: 'doc-1', name: 'Q3 deck.pdf', type: 'application/pdf', size: 21, createdAt: clock.iso() }, new Blob(['%PDF-1.4 a small deck'], { type: 'application/pdf' }));
const docPost = make(['Our Q3 deck'], [la.id], { original: { parts: [{ text: 'Our Q3 deck', mediaIds: [], documentId: 'doc-1' }] } });
await savePost(ME, docPost);
await runSchedule(ME);
assert.equal(stored(docPost.id).status, 'published', JSON.stringify(stored(docPost.id).results));
assert.deepEqual(li.shares.at(-1)!.body.content, { media: { id: 'urn:li:document:1', title: 'Q3 deck' } }, 'the file name, without its ending, is the title');
assert.ok(li.uploaded.some((u) => /\/upload\/doc1 21 application\/pdf/.test(u)), 'the file from the library is what LinkedIn is given');
// a title the person wrote is the one shown
await saveMediaMeta(ME, { id: 'doc-1', name: 'Q3 deck.pdf', type: 'application/pdf', size: 21, createdAt: clock.iso(), alt: 'Q3 results' });
const titled = make(['Again'], [la.id], { original: { parts: [{ text: 'Again', mediaIds: [], documentId: 'doc-1' }] } });
await savePost(ME, titled);
await runSchedule(ME);
assert.deepEqual(li.shares.at(-1)!.body.content, { media: { id: 'urn:li:document:2', title: 'Q3 results' } });
// a document that has left the library isn't posted without it
const lost = make(['Where did it go'], [la.id], { original: { parts: [{ text: 'Where did it go', mediaIds: [], documentId: 'gone' }] } });
const sharesBefore = li.shares.length;
await savePost(ME, lost);
await runSchedule(ME);
assert.equal(stored(lost.id).status, 'failed');
assert.match(stored(lost.id).results[la.id]!.error!, /no longer in the library/);
assert.equal(li.shares.length, sharesBefore, 'nothing was posted');

// ---- Reports: what each network can tell ----
updateAccount(ME, xa.id, { needsSignIn: false, secret: { ...account(xa.id).secret, expiresAt: Date.now() + 3600_000 * 5, refreshToken: 'xrt2' } });
updateAccount(ME, fa.id, { needsSignIn: false });
xnet.counts['t1'] = { likes: 6, reposts: 1, replies: 0 };
fb.counts['111_1'] = { likes: 9, shares: 2, comments: 1 };
const asked = await collectMetrics(ME);
assert.equal(asked.problems.length, 0, JSON.stringify(asked.problems));
const audience = storeOf(ME).data.audience;
assert.deepEqual(audience.map((a) => [account(a.accountId).handle, a.followers]).sort(), [['@ana_x', 900], ['Second Page', 4321], ['bluedoorbooks', 4321]], 'both Pages and X; LinkedIn gives no followers, so it has no number rather than a made-up zero');
const stats = storeOf(ME).data.stats;
assert.ok(stats.some((s) => s.accountId === xa.id && s.postId === thread.id && s.likes === 6));
assert.ok(stats.some((s) => s.accountId === fa.id && s.postId === thread.id && s.likes === 9 && s.reposts === 2 && s.replies === 1));

for (const net of [xnet, li, fb]) await net.close();
relay.restore();
clock.restore();
console.log('publisher-oauth ok');
process.exit(0);
