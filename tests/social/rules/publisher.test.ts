import assert from 'node:assert/strict';
import { installBrowser, installClock, installRelayFetch } from './_fakes';
import { startBluesky, startMastodon } from './_networks';

installBrowser();
const clock = installClock('2026-10-24T12:00:00.000Z');
const relay = installRelayFetch();

const { addAccount, changePost, ensureSocial, saveMedia, savePost, setPrefs, socialDevice, storeOf, updateAccount } = await import('../../../src/lib/social/store');
const { collectMetrics, maybeCollectMetrics, metricsAskedAt } = await import('../../../src/lib/social/metrics');
const { publishPost, runSchedule } = await import('../../../src/lib/social/publisher');
const { MISSED_AFTER_MS, newPostFields } = await import('../../../src/lib/social/rules');
type Post = import('../../../src/lib/social/types').SocialPost;

const mastodon = await startMastodon();
const bluesky = await startBluesky();
const ME = 'tester';
await ensureSocial(ME);

const ana = addAccount(ME, { provider: 'mastodon', handle: '@ana@social.test', name: 'Ana', server: mastodon.url, secret: { token: 'good-token' } });
const sky = addAccount(ME, { provider: 'bluesky', handle: 'ana.test', name: 'Ana B', server: bluesky.url, secret: { appPassword: 'good-pass' } });
assert.equal(socialDevice(ME).accounts.length, 2);

let n = 0;
const make = (words: string[], extra: Partial<Post> = {}, accounts = [ana.id, sky.id]): Post => ({
  id: `post-${(n += 1)}`,
  ...newPostFields(accounts, clock.iso(), new Date(Date.parse(clock.iso()) - 60_000).toISOString()),
  status: 'scheduled',
  original: { parts: words.map((text) => ({ text, mediaIds: [] })) },
  ...extra,
});
const stored = (id: string) => storeOf(ME).data.posts.find((p) => p.id === id)!;
const sent = (net: { posts: unknown[] }) => net.posts.length;

// ---- A due post goes out to every account, once ----
const one = make(['Good morning everyone']);
await savePost(ME, one);
await runSchedule(ME);
let after = stored(one.id);
assert.equal(after.status, 'published');
assert.equal(after.results[ana.id]!.state, 'done');
assert.equal(after.results[sky.id]!.state, 'done');
assert.ok(after.publishedAt);
assert.equal(after.lease, undefined, 'the post is let go when it is done');
assert.equal(sent(mastodon), 1);
assert.equal(sent(bluesky), 1);
assert.match(after.results[ana.id]!.posted[0]!.url!, /social\.test/);
await runSchedule(ME);
assert.equal(sent(mastodon) + sent(bluesky), 2, 'a post that has gone is not posted again');

// ---- It waits for its time ----
const later = make(['Not yet'], { scheduledAt: new Date(Date.parse(clock.iso()) + 3600_000).toISOString() });
await savePost(ME, later);
await runSchedule(ME);
assert.equal(stored(later.id).status, 'scheduled');
clock.advance(3600_000 + 1000);
await runSchedule(ME);
assert.equal(stored(later.id).status, 'published');
assert.equal(sent(mastodon), 2);

// ---- A thread: each message answers the one before ----
const thread = make(['First message', 'Second message', 'Third message']);
await savePost(ME, thread);
await runSchedule(ME);
const mastodonThread = mastodon.posts.slice(-3).map((p) => p.body);
assert.deepEqual(mastodonThread.map((b) => b.status), ['First message', 'Second message', 'Third message']);
assert.equal(mastodonThread[0].in_reply_to_id, undefined);
const ids = stored(thread.id).results[ana.id]!.posted.map((p) => p.id);
assert.equal(mastodonThread[1].in_reply_to_id, ids[0]);
assert.equal(mastodonThread[2].in_reply_to_id, ids[1]);
const skyThread = bluesky.records.slice(-3);
assert.equal(skyThread[2]!.value.reply.root.uri, skyThread[0]!.uri, 'every reply names the first message as the root');
assert.equal(skyThread[2]!.value.reply.parent.uri, skyThread[1]!.uri);
assert.equal(stored(thread.id).status, 'published');

// ---- A rate limit: that account waits and tries again; the other is done ----
const limited = make(['Rate limited once']);
await savePost(ME, limited);
mastodon.fail.push({ status: 429, headers: { 'retry-after': '30' } });
const mBefore = sent(mastodon);
await runSchedule(ME);
after = stored(limited.id);
assert.equal(after.status, 'publishing', 'one account still to go');
assert.equal(after.results[sky.id]!.state, 'done');
assert.equal(after.results[ana.id]!.state, 'waiting');
assert.equal(after.results[ana.id]!.attempts, 1);
assert.equal(Date.parse(after.results[ana.id]!.retryAt!) - Date.now(), 60_000, 'a minute, as the first pause is');
await runSchedule(ME);
assert.equal(sent(mastodon), mBefore + 1, 'nothing is sent before the pause is over');
const bBefore = sent(bluesky);
clock.advance(61_000);
await runSchedule(ME);
after = stored(limited.id);
assert.equal(after.status, 'published');
assert.equal(sent(bluesky), bBefore, 'the account that was done is not asked again');
const keys = mastodon.posts.slice(mBefore).map((p) => p.headers['idempotency-key']);
assert.equal(keys.length, 2);
assert.equal(keys[0], keys[1], 'a retry carries the same key');

// ---- A thread stopped half-way carries on after what is already out ----
const half = make(['Part one', 'Part two']);
await savePost(ME, half);
const countBefore = sent(mastodon);
mastodon.posts.length; // (the log keeps every call)
// the first message goes; the second hits a server error
let calls = 0;
const realFail = mastodon.fail;
Object.defineProperty(mastodon, 'fail', { value: { shift: () => (calls++ === 1 ? { status: 503 } : undefined), push: realFail.push.bind(realFail), length: 0 }, configurable: true });
await runSchedule(ME);
Object.defineProperty(mastodon, 'fail', { value: realFail, configurable: true });
after = stored(half.id);
assert.equal(after.results[ana.id]!.posted.length, 1, 'the first message is out and remembered');
assert.equal(after.results[ana.id]!.state, 'waiting');
assert.equal(sent(mastodon) - countBefore, 2);
clock.advance(61_000);
await runSchedule(ME);
after = stored(half.id);
assert.equal(after.status, 'published');
const mastodonHalf = mastodon.posts.slice(countBefore).map((p) => p.body.status);
assert.deepEqual(mastodonHalf, ['Part one', 'Part two', 'Part two'], 'the first message is never sent again');
assert.equal(mastodon.posts.at(-1)!.body.in_reply_to_id, after.results[ana.id]!.posted[0]!.id);

// ---- A sign-in the network refuses: that account stops, the person is told, the rest goes ----
const refused = make(['Signed out']);
await savePost(ME, refused);
mastodon.fail.push({ status: 401, json: { error: 'The access token is invalid' } });
await runSchedule(ME);
after = stored(refused.id);
assert.equal(after.status, 'partly');
assert.equal(after.results[ana.id]!.needsSignIn, true);
assert.match(after.results[ana.id]!.error!, /no longer accepts this sign-in/);
assert.equal(socialDevice(ME).accounts.find((a) => a.id === ana.id)!.needsSignIn, true);
// signing the account in again and trying again posts only to it
addAccount(ME, { provider: 'mastodon', handle: '@ana@social.test', name: 'Ana', server: mastodon.url, secret: { token: 'good-token' } });
assert.equal(socialDevice(ME).accounts.length, 2, 'the same account added again is the same account');
assert.equal(socialDevice(ME).accounts.find((a) => a.id === ana.id)!.needsSignIn, false);
const bluesky1 = sent(bluesky);
await publishPost(ME, refused.id, { manual: true });
after = stored(refused.id);
assert.equal(after.status, 'published');
assert.equal(sent(bluesky), bluesky1, 'Bluesky already had it');

// ---- A refusal that can't be mended is final ----
const rejected = make(['Too long, says the server'], {}, [ana.id]);
await savePost(ME, rejected);
mastodon.fail.push({ status: 422, json: { error: 'Validation failed: Text character limit of 300 exceeded' } });
await runSchedule(ME);
after = stored(rejected.id);
assert.equal(after.status, 'failed');
assert.match(after.results[ana.id]!.error!, /character limit of 300 exceeded/);
const mRejected = sent(mastodon);
clock.advance(3600_000);
await runSchedule(ME);
assert.equal(sent(mastodon), mRejected, 'it is not tried again by itself');
await publishPost(ME, rejected.id, { manual: true });
assert.equal(stored(rejected.id).status, 'published', 'but the person can try again');

// ---- Gives up after three tries ----
const stubborn = make(['Always busy'], {}, [ana.id]);
await savePost(ME, stubborn);
for (let i = 0; i < 3; i += 1) mastodon.fail.push({ status: 503 });
for (let i = 0; i < 3; i += 1) {
  await runSchedule(ME);
  clock.advance(21 * 60_000);
}
after = stored(stubborn.id);
assert.equal(after.status, 'failed');
assert.equal(after.results[ana.id]!.attempts, 3);
assert.match(after.results[ana.id]!.error!, /tried 3 times/);

// ---- A post that is far too late is asked about, not posted by surprise ----
const missed = make(['Slept through it'], { scheduledAt: new Date(Date.now() - MISSED_AFTER_MS - 60_000).toISOString() });
await savePost(ME, missed);
const mMissed = sent(mastodon);
await runSchedule(ME);
assert.equal(stored(missed.id).status, 'missed');
assert.equal(sent(mastodon), mMissed);
await publishPost(ME, missed.id, { manual: true });
assert.equal(stored(missed.id).status, 'published');

// ---- Two windows never post the same thing ----
const shared = make(['Only once please']);
await savePost(ME, shared);
await changePost(ME, shared.id, (p) => ({ ...p, lease: { by: 'another-window', until: new Date(Date.now() + 60_000).toISOString() } }));
const mShared = sent(mastodon);
await runSchedule(ME);
assert.equal(sent(mastodon), mShared, 'the other window has it');
assert.equal(await publishPost(ME, shared.id, { manual: true }), null, 'even if the person asks, while the other window is on it');
clock.advance(4 * 60_000);
await runSchedule(ME);
assert.equal(stored(shared.id).status, 'published', 'its lease ran out, so another window takes over');
assert.equal(sent(mastodon), mShared + 1);

// ---- A try that was lost on the way is found again, not posted twice ----
const lost = make(['Answer lost on the way']);
await savePost(ME, lost);
mastodon.loseAnswer = true;
bluesky.loseAnswer = true;
const mLost = sent(mastodon);
const skyRecords = bluesky.records.length;
await runSchedule(ME);
assert.equal(stored(lost.id).status, 'publishing', 'both are waiting to try again');
assert.equal(bluesky.records.length, skyRecords + 1, 'Bluesky took it');
clock.advance(61_000);
await runSchedule(ME);
assert.equal(stored(lost.id).status, 'published');
assert.equal(bluesky.records.length, skyRecords + 1, 'Bluesky was asked whether it had it, and had it');
assert.equal(sent(mastodon) - mLost, 2, 'Mastodon was asked twice, with one key');
assert.equal(new Set(mastodon.posts.slice(mLost).map((p) => p.headers['idempotency-key'])).size, 1);

// ---- Posting ahead of the time takes the post off that time ----
const ahead = make(['Early bird'], { scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
await savePost(ME, ahead);
await publishPost(ME, ahead.id, { manual: true });
after = stored(ahead.id);
assert.equal(after.status, 'published');
assert.equal(after.scheduledAt, undefined, 'the calendar shows it where it really went out');
assert.ok(after.publishedAt);

// ---- Variables are filled in for each account, at publish time ----
setPrefs(ME, { variables: [{ name: 'shop', value: 'Blue Door Books' }] });
const withVars = make(['Open at {{shop}} on {{network}}, from {{account}}']);
await savePost(ME, withVars);
await runSchedule(ME);
assert.equal(stored(withVars.id).status, 'published');
assert.equal(mastodon.posts.at(-1)!.body.status, 'Open at Blue Door Books on Mastodon, from Ana');
assert.equal(bluesky.records.at(-1)!.value.text, 'Open at Blue Door Books on Bluesky, from Ana B', 'each account gets its own words');
const unknownVar = make(['Hello {{nope}}'], {}, [ana.id]);
await savePost(ME, unknownVar);
const mUnknown = sent(mastodon);
await publishPost(ME, unknownVar.id, { manual: true });
after = stored(unknownVar.id);
assert.equal(after.status, 'failed');
assert.match(after.results[ana.id]!.error!, /“\{\{nope\}\}” isn’t a variable, so the post wasn’t sent/);
assert.equal(sent(mastodon), mUnknown, 'a variable nobody knows is never posted as it stands');

// ---- The reports' numbers ----
assert.equal(metricsAskedAt(ME), null);
const postedId = stored(withVars.id).results[ana.id]!.posted[0]!.id;
const postedUri = stored(withVars.id).results[sky.id]!.posted[0]!.id;
mastodon.counts[postedId] = { likes: 7, reposts: 2, replies: 1 };
bluesky.counts[postedUri] = { likes: 4, reposts: 0, replies: 2 };
mastodon.profile.followers = 321;
bluesky.profile.followers = 45;
const asked = await collectMetrics(ME);
assert.deepEqual(asked, { asked: 2, problems: [] });
const today = new Date(Date.now()).toISOString().slice(0, 10);
const audience = storeOf(ME).data.audience;
assert.deepEqual(audience.map((a) => [a.accountId, a.day, a.followers]).sort(), [[ana.id, today, 321], [sky.id, today, 45]].sort());
const statsNow = storeOf(ME).data.stats;
assert.deepEqual(statsNow.filter((x) => x.postId === withVars.id).map((x) => [x.accountId, x.likes, x.reposts, x.replies]).sort(), [[ana.id, 7, 2, 1], [sky.id, 4, 0, 2]].sort());
assert.ok(statsNow.every((x) => x.postId !== unknownVar.id), 'a post that never went out has no numbers');
mastodon.profile.followers = 330;
await collectMetrics(ME);
assert.equal(storeOf(ME).data.audience.filter((a) => a.accountId === ana.id).length, 1, 'asking twice in a day is one number for the day');
assert.equal(storeOf(ME).data.audience.find((a) => a.accountId === ana.id)!.followers, 330);
// only every six hours, by itself
const mAsks = relay.log.filter((l) => l.action === 'metrics').length;
await maybeCollectMetrics(ME);
assert.equal(relay.log.filter((l) => l.action === 'metrics').length, mAsks, 'asked a moment ago, so not again');
clock.advance(7 * 3600_000);
await maybeCollectMetrics(ME);
assert.equal(relay.log.filter((l) => l.action === 'metrics').length, mAsks + 2, 'six hours on, both accounts are asked again');
// an account that needs signing in, or is paused, isn't asked
updateAccount(ME, sky.id, { paused: true });
const beforePaused = relay.log.filter((l) => l.action === 'metrics').length;
await collectMetrics(ME);
assert.equal(relay.log.filter((l) => l.action === 'metrics').length, beforePaused + 1);
updateAccount(ME, sky.id, { paused: false });
// a sign-in the network refuses is noticed here too
mastodon.fail.length = 0;
updateAccount(ME, ana.id, { secret: { token: 'revoked' } });
const refusedAsk = await collectMetrics(ME);
assert.equal(refusedAsk.problems.length, 1);
assert.match(refusedAsk.problems[0]!.message, /doesn’t accept this access token/);
assert.equal(socialDevice(ME).accounts.find((a) => a.id === ana.id)!.needsSignIn, true);
updateAccount(ME, ana.id, { secret: { token: 'good-token' }, needsSignIn: false });
// numbers older than 95 days are let go
const old = '2026-01-01';
await storeOf(ME).put('audience', { id: ana.id + ':' + old, accountId: ana.id, day: old, followers: 1 });
await collectMetrics(ME);
assert.ok(!storeOf(ME).data.audience.some((a) => a.day === old), 'a report never looks that far back');

// ---- Pictures ----
const photo = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])], { type: 'image/png' });
await saveMedia(ME, { id: 'pic-1', name: 'cat.png', type: 'image/png', size: photo.size, alt: 'A grey cat', createdAt: clock.iso() }, photo);
const pictured = make([''], {}, [ana.id, sky.id]);
pictured.original = { parts: [{ text: 'Look at this', mediaIds: ['pic-1'] }] };
await savePost(ME, pictured);
const uploads = mastodon.uploads;
await runSchedule(ME);
assert.equal(stored(pictured.id).status, 'published');
assert.equal(mastodon.uploads, uploads + 1);
assert.equal(mastodon.posts.at(-1)!.body.media_ids.length, 1);
assert.equal(bluesky.records.at(-1)!.value.embed.images[0].alt, 'A grey cat');
const picturesSent = relay.log.filter((l) => l.action === 'publish' && l.body.pictures?.length);
assert.equal(picturesSent.length, 2);
assert.ok(picturesSent.every((l) => l.body.pictures[0].type === 'image/png' && l.body.pictures[0].alt === 'A grey cat'));

// ---- A paused account is left alone; a missing one doesn't hold the post up ----
updateAccount(ME, sky.id, { paused: true });
const paused = make(['Only Mastodon today']);
await savePost(ME, paused);
const bPaused = sent(bluesky);
await runSchedule(ME);
assert.equal(sent(bluesky), bPaused);
assert.equal(stored(paused.id).results[ana.id]!.state, 'done');
assert.equal(stored(paused.id).status, 'publishing', 'it is still waiting for the paused account');
updateAccount(ME, sky.id, { paused: false });
await runSchedule(ME);
assert.equal(stored(paused.id).status, 'published');

// ---- Nothing in the relay's traffic is a secret it shouldn't carry ----
for (const l of relay.log) assert.ok(!JSON.stringify(l.body).includes('good-pass') || l.body.provider === 'bluesky', 'sign-ins go only to their own network');

await mastodon.close();
await bluesky.close();
relay.restore();
clock.restore();
console.log('publisher ok');
// The store's BroadcastChannel keeps Node's event loop open; a browser closes it with the page.
process.exit(0);
