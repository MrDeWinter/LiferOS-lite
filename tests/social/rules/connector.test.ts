import assert from 'node:assert/strict';
import { installBrowser, installClock, installRelayFetch } from './_fakes';
import { startBluesky, startMastodon } from './_networks';
// @ts-expect-error plain JavaScript
import { normalizeAccess, presetArea, areaOf, accessFromLevels, allows } from '../../../src/lib/connector/areas.mjs';
// @ts-expect-error plain JavaScript
import { TOOLS, toolsFor, mayUse, instructionsFor } from '../../../src/lib/connector/tools.mjs';

installBrowser();
const clock = installClock('2026-10-24T12:00:00.000Z');
const relay = installRelayFetch();

const { addAccount, deletePosts, ensureSocial, saveMedia, storeOf } = await import('../../../src/lib/social/store');
const { runSocialTool, approveSocialRequest } = await import('../../../src/lib/connector/social');
const { asked } = await import('./_crmStub');

const mastodon = await startMastodon();
const bluesky = await startBluesky();
const ME = 'tester';
await ensureSocial(ME);
const ana = addAccount(ME, { provider: 'mastodon', handle: '@ana@social.test', name: 'Ana', server: mastodon.url, secret: { token: 'good-token' } });
const sky = addAccount(ME, { provider: 'bluesky', handle: 'ana.test', name: 'Ana B', server: bluesky.url, secret: { appPassword: 'good-pass' } });

// ---- What each setting gives ----
const names = (level: string) => (toolsFor({ access: normalizeAccess({ social: { level } }) }) as { name: string }[]).filter((t) => t.name.startsWith('social_')).map((t) => t.name);
assert.deepEqual(names('off'), []);
assert.deepEqual([...names('read')].sort(), ['social_get_post', 'social_list_accounts', 'social_list_library', 'social_list_pictures', 'social_list_posts', 'social_list_tags', 'social_next_slot', 'social_report']);
const change = names('change');
for (const t of ['social_create_post', 'social_update_post', 'social_schedule_post', 'social_publish_now', 'social_unschedule_post', 'social_duplicate_post', 'social_create_tag', 'social_update_tag', 'social_describe_picture', 'social_save_template', 'social_save_hashtag_group']) assert.ok(change.includes(t), t);
for (const t of ['social_delete_post', 'social_delete_tag', 'social_delete_template', 'social_delete_hashtag_group']) assert.ok(!change.includes(t), `${t} only with Full`);
assert.ok(names('full').includes('social_delete_post'));
assert.equal(presetArea(areaOf('social'), 'change').outward.publishing, 'ask', 'Change asks before anything becomes public');
assert.equal(presetArea(areaOf('social'), 'full').outward.publishing, 'allowed');
assert.equal(presetArea(areaOf('social'), 'read').outward.publishing, 'never');
assert.equal(allows(normalizeAccess({ social: { level: 'read' } }), 'social', 'accounts.read'), true);
assert.equal(allows(normalizeAccess({ social: { level: 'read' } }), 'social', 'posts.create'), false);
for (const t of TOOLS.filter((x: any) => x.area === 'social')) {
  const [area] = [areaOf('social')];
  for (const need of t.needs ?? []) {
    const [part, right] = need.split('.');
    const p = area.parts.find((x: any) => x.id === part);
    assert.ok(p, `${t.name} needs a part (${part}) that exists`);
    assert.ok((p.rights ?? ['read', 'create', 'edit', 'delete']).includes(right), `${t.name} needs ${need}`);
  }
}
assert.match(instructionsFor({ access: normalizeAccess({ social: { level: 'change' } }) }, 'Sam'), /Social: the person’s posts/);
assert.ok(accessFromLevels({ social: 'read' }, null, normalizeAccess({ social: { level: 'full' } })).social.level === 'read', 'a lead agent can set Social like any area');

// ---- Calls ----
type Job = { tool: string; args: Record<string, unknown> };
const connection = (level: string, publishing?: 'never' | 'ask' | 'allowed', extra: Record<string, unknown> = {}) => ({
  id: 'conn-1',
  name: 'Marketing agent',
  app: 'other',
  actsFor: 'Sam',
  access: normalizeAccess({ social: { level, ...(publishing ? { outward: { publishing } } : {}), ...extra } }),
});
const call = async (level: string, tool: string, args: Record<string, unknown> = {}, publishing?: 'never' | 'ask' | 'allowed', extra: Record<string, unknown> = {}) => {
  const job = { id: 'job', tool, args, at: clock.iso(), agent: { name: 'Marketer' }, connection: connection(level, publishing, extra) } as unknown as Parameters<typeof runSocialTool>[2];
  return (await runSocialTool(ME, {}, job)) as { result: any; summary: string };
};
const refused = async (promise: Promise<unknown>, match: RegExp) => {
  try {
    await promise;
  } catch (error) {
    assert.match((error as Error).message, match);
    return;
  }
  assert.fail(`expected a refusal like ${match}`);
};

// Accounts never show a sign-in
const accounts = (await call('read', 'social_list_accounts')).result.accounts;
assert.equal(accounts.length, 2);
assert.deepEqual(accounts.map((a: any) => a.network), ['Mastodon', 'Bluesky']);
assert.equal(accounts[1].accepts.characters, 300);
assert.ok(!JSON.stringify(accounts).includes('good-token') && !JSON.stringify(accounts).includes('good-pass') && !('secret' in accounts[0]));

// A draft
const made = (await call('change', 'social_create_post', { accountIds: [ana.id, sky.id], parts: [{ text: 'Hello from an agent' }], tags: ['launch'], note: 'check the tone' })).result;
assert.equal(made.status, 'draft');
assert.deepEqual(made.problems, []);
assert.equal(made.madeBy, 'Marketer');
assert.deepEqual(made.tags, ['launch'], 'a tag that doesn’t exist is made, when the connection may add tags');
const postId = made.id;
const stored = storeOf(ME).data.posts.find((p) => p.id === postId)!;
assert.equal(stored.madeBy?.agent, 'Marketer');
assert.equal(stored.note, 'check the tone');

// Problems are said, in words, so the agent can fix them
const tooLong = (await call('change', 'social_create_post', { accountIds: [sky.id], parts: [{ text: 'x'.repeat(320) }] })).result;
assert.match(tooLong.problems[0], /20 characters too long \(300 at most\)/);
assert.match(tooLong.next, /Fix the problems/);
// A poll is for LinkedIn: it is kept on the draft, and a network without polls says so
const polled = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'Settle it', poll: { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'], days: 7 } }] })).result;
assert.match(polled.problems[0], /Mastodon.*doesn’t do polls/);
assert.deepEqual(storeOf(ME).data.posts.find((p) => p.id === polled.id)!.original.parts[0]!.poll, { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'], days: 7 });
await deletePosts(ME, [polled.id]);
await refused(call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'x', poll: { question: 'Q?' } }] }), /options are a list/);
await refused(call('change', 'social_create_post', { accountIds: ['nope'], parts: [{ text: 'x' }] }), /no account with the id/);
await refused(call('change', 'social_create_post', { accountIds: [ana.id], parts: [] }), /list of messages/);
await refused(call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'x', pictureIds: ['ghost'] }] }), /no picture with the id/);
await refused(call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'x' }], versions: { [sky.id]: [{ text: 'y' }] } }), /doesn’t go to/);

// Tags: a connection that may only read them can't make new ones, and says which it skipped
const readOnlyTags = { rights: { tags: { read: true, create: false, edit: false, delete: false } } };
const skipped = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'no tag rights' }], tags: ['brand-new', 'launch'] }, undefined, readOnlyTags)).result;
assert.deepEqual(skipped.skippedTags, ['brand-new']);
assert.deepEqual(skipped.tags, ['launch'], 'tags that exist are still put on');
assert.equal((await call('read', 'social_list_tags')).result.tags.length, 1);
const again = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'tagged' }], tags: ['LAUNCH'] })).result;
assert.deepEqual(again.tags, ['launch'], 'tag names match without caring about case');
assert.equal((await call('change', 'social_create_tag', { name: 'LAUNCH', color: '2bb673' })).result.alreadyThere, true);
assert.equal((await call('change', 'social_create_tag', { name: 'Brand', color: '#2bb673' })).result.color, '2BB673');
await refused(call('change', 'social_create_tag', { name: 'x', color: 'red' }), /six hex digits/);
await call('change', 'social_update_tag', { tag: 'launch', name: 'Launches' });
await refused(call('change', 'social_update_tag', { tag: 'Brand', name: 'launches' }), /already a tag called/);
assert.deepEqual((await call('read', 'social_list_tags')).result.tags.map((t: any) => [t.name, t.posts]), [['Brand', 0], ['Launches', 3]]);

// Reading
assert.equal((await call('read', 'social_list_posts', { status: 'draft' })).result.total, 4);
assert.equal((await call('read', 'social_list_posts', { search: 'tone' })).result.total, 0, 'a note is never searched or shown as the post’s words');
assert.equal((await call('read', 'social_list_posts', { tag: 'Launches' })).result.total, 3);
await refused(call('read', 'social_list_posts', { from: '24-10-2026' }), /YYYY-MM-DD/);
const detail = (await call('read', 'social_get_post', { postId })).result;
assert.equal(detail.messages[0].text, 'Hello from an agent');
assert.equal(detail.canGoOut, true);
assert.equal(detail.note, 'check the tone');

// A change to a draft
const updated = (await call('change', 'social_update_post', { postId, parts: [{ text: 'Hello, edited' }], versions: { [sky.id]: [{ text: 'Short for Bluesky' }] } })).result;
assert.equal(updated.status, 'draft');
assert.equal(storeOf(ME).data.posts.find((p) => p.id === postId)!.versions[sky.id]!.parts[0]!.text, 'Short for Bluesky');
await refused(call('change', 'social_update_post', { postId: 'nope' }), /no post with that id/);

// ---- Becoming public follows what the person allowed ----
const at = '2026-10-25 09:30';
await refused(call('change', 'social_schedule_post', { postId, at }, 'never'), /doesn’t schedule or post/);
await refused(call('change', 'social_publish_now', { postId }, 'never'), /doesn’t schedule or post/);
await refused(call('change', 'social_schedule_post', { postId, at: 'tomorrow morning' }, 'allowed'), /YYYY-MM-DD HH:MM/);
await refused(call('change', 'social_schedule_post', { postId, at: '2026-10-24 11:00' }, 'allowed'), /time has passed/);
assert.equal(mastodon.posts.length + bluesky.posts.length, 0, 'nothing went out');

// ask first: a request, not a post
const request = (await call('change', 'social_schedule_post', { postId, at }, 'ask')).result;
assert.equal(request.waitingForApproval, true);
assert.equal(asked.length, 1);
assert.equal(asked[0]!.request.action, 'publish_post');
assert.equal(asked[0]!.request.details.postId, postId);
assert.equal(asked[0]!.request.to, 'Ana (Mastodon), Ana B (Bluesky)');
assert.match(asked[0]!.line!, /wants to schedule a post on Ana \(Mastodon\), Ana B \(Bluesky\) for 2026-10-25 09:30/);
assert.equal(storeOf(ME).data.posts.find((p) => p.id === postId)!.status, 'draft', 'still a draft until the person says yes');
assert.equal(storeOf(ME).data.posts.find((p) => p.id === postId)!.request?.notificationId, asked[0]!.id);
const twice = (await call('change', 'social_schedule_post', { postId, at }, 'ask')).result;
assert.match(twice.message, /already asked/);
assert.equal(asked.length, 1, 'asking again does not ask twice');
// a text edit withdraws the request: the person said yes to other words
await call('change', 'social_update_post', { postId, note: 'still checking' });
assert.equal(storeOf(ME).data.posts.find((p) => p.id === postId)!.request, undefined);

// the person says yes
await call('change', 'social_schedule_post', { postId, at }, 'ask');
const second = asked.at(-1)!;
await approveSocialRequest(ME, second.request.details);
const scheduled = storeOf(ME).data.posts.find((p) => p.id === postId)!;
assert.equal(scheduled.status, 'scheduled');
assert.equal(scheduled.scheduledAt, new Date(2026, 9, 25, 9, 30).toISOString());
assert.equal(scheduled.request, undefined);
assert.equal(mastodon.posts.length, 0, 'scheduled, not posted');
await refused(approveSocialRequest(ME, { postId: 'gone', want: 'schedule' }), /isn’t in LiferOS any more/);

// off the schedule again
assert.equal((await call('change', 'social_unschedule_post', { postId })).result.status, 'draft');
await refused(call('change', 'social_unschedule_post', { postId }), /isn’t on the schedule/);

// allowed: goes ahead
const sched = (await call('full', 'social_schedule_post', { postId, at }, 'allowed')).result;
assert.equal(sched.done, true);
assert.equal(sched.status, 'scheduled');

// post now, allowed: really posts, once
const nowPost = (await call('full', 'social_create_post', { accountIds: [ana.id, sky.id], parts: [{ text: 'Live from the agent' }, { text: 'and a second message' }] })).result;
const out = (await call('full', 'social_publish_now', { postId: nowPost.id }, 'allowed')).result;
assert.equal(out.done, true);
assert.equal(out.status, 'published');
assert.deepEqual(out.results.map((r: any) => r.state), ['done', 'done']);
assert.ok(out.results[0].link?.startsWith('https://social.test/'));
assert.equal(mastodon.posts.length, 2, 'a thread of two messages');
assert.equal(bluesky.records.length, 2);
await refused(call('full', 'social_publish_now', { postId: nowPost.id }, 'allowed'), /posted/);
await refused(call('full', 'social_update_post', { postId: nowPost.id, note: 'x' }), /posted/);

// post now, ask first, then the person says yes: it posts
const later = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'After a yes' }] })).result;
await call('change', 'social_publish_now', { postId: later.id }, 'ask');
const yes = asked.at(-1)!;
assert.equal(yes.request.details.want, 'publish-now');
const before = mastodon.posts.length;
await approveSocialRequest(ME, yes.request.details);
assert.equal(mastodon.posts.length, before + 1);
assert.equal(storeOf(ME).data.posts.find((p) => p.id === later.id)!.status, 'published');
await refused(approveSocialRequest(ME, yes.request.details), /gone out or been changed/);

// …and a yes to something that has gone wrong is said
const bad = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'Refused by the server' }] })).result;
await call('change', 'social_publish_now', { postId: bad.id }, 'ask');
mastodon.fail.push({ status: 422, json: { error: 'Validation failed' } });
await assert.rejects(approveSocialRequest(ME, asked.at(-1)!.request.details), /Validation failed/);

// can't go out as written: the person's yes can't change that
const long = (await call('change', 'social_create_post', { accountIds: [sky.id], parts: [{ text: 'z'.repeat(400) }] })).result;
await refused(call('full', 'social_publish_now', { postId: long.id }, 'allowed'), /can’t go out as written/);
await refused(call('full', 'social_schedule_post', { postId: long.id, at }, 'allowed'), /can’t go out as written/);

// ---- Copies, pictures, deleting ----
const copy = (await call('change', 'social_duplicate_post', { postId: nowPost.id })).result;
assert.equal(copy.status, 'draft');
assert.equal(copy.madeBy, 'Marketer');
await saveMedia(ME, { id: 'pic-1', name: 'cat.png', type: 'image/png', size: 11, createdAt: clock.iso() }, new Blob(['png'], { type: 'image/png' }));
assert.deepEqual((await call('read', 'social_list_pictures')).result.pictures.map((p: any) => [p.id, p.description]), [['pic-1', '(none yet)']]);
await call('change', 'social_describe_picture', { pictureId: 'pic-1', description: 'A grey cat on a sofa' });
assert.equal((await call('read', 'social_list_pictures')).result.pictures[0].description, 'A grey cat on a sofa');
const withPicture = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'a cat', pictureIds: ['pic-1'] }] })).result;
assert.equal((await call('read', 'social_get_post', { postId: withPicture.id })).result.messages[0].pictures[0].description, 'A grey cat on a sofa');
const deleted = (await call('full', 'social_delete_post', { postId: nowPost.id })).result;
assert.match(deleted.note, /stays on the networks/);
assert.equal(storeOf(ME).data.posts.some((p) => p.id === nowPost.id), false);

// ---- The library, slots and variables ----
const libraryRights = { rights: { library: { read: true, create: true, edit: false, delete: false } } };
const lib0 = (await call('read', 'social_list_library')).result;
assert.deepEqual([lib0.templates, lib0.hashtagGroups, lib0.variables, lib0.postingSlots], [[], [], [], []]);
assert.ok(lib0.variablesLiferOSKnows.some((v: any) => v.use === '{{weekday}}'));
const savedTemplate = (await call('change', 'social_save_template', { name: 'Weekly note', parts: [{ text: 'Happy {{weekday}} from {{account}}!' }, { text: 'More on the blog.' }], tags: ['Launches'] })).result;
assert.equal(savedTemplate.changed, false);
await refused(call('change', 'social_save_template', { name: 'x', parts: [{ text: 'y' }], tags: ['no such tag'] }), /no tag called/);
await refused(call('change', 'social_save_template', { name: 'weekly note', parts: [{ text: 'Changed' }] }, undefined, libraryRights), /may add templates but not change them/);
assert.equal((await call('change', 'social_save_template', { name: 'weekly NOTE', parts: [{ text: 'Happy {{weekday}}!' }] })).result.changed, true, 'the same name changes the template');
const group = (await call('change', 'social_save_hashtag_group', { name: 'Books', hashtags: '#books, reading #2026 bookstagram' })).result;
assert.equal(group.hashtags, '#books #reading #bookstagram');
await refused(call('change', 'social_save_hashtag_group', { name: 'Empty', hashtags: ['#1', '??'] }), /no hashtags in that/);
assert.equal((await call('change', 'social_save_hashtag_group', { name: 'Books', hashtags: ['books', 'novels'] })).result.hashtags, '#books #novels');
const lib1 = (await call('read', 'social_list_library')).result;
assert.deepEqual(lib1.templates.map((t: any) => [t.name, t.messages]), [['Weekly note', ['Happy {{weekday}}!']]]);
assert.deepEqual(lib1.templates[0].tags, ['Launches'], 'the template keeps its tags when a change leaves them out… ');

// a post from a template, with the template's tags
const fromTemplate = (await call('change', 'social_create_post', { accountIds: [ana.id], template: 'weekly note' })).result;
assert.equal(fromTemplate.problems.length, 0);
assert.deepEqual(fromTemplate.tags, ['Launches']);
await refused(call('change', 'social_create_post', { accountIds: [ana.id] }), /name of a template/);
await refused(call('change', 'social_create_post', { accountIds: [ana.id], template: 'nope' }), /no template called/);
// variables count as what they say, and an unknown one is a problem the agent is told about
const unknown = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'Hello {{nothing}}' }] })).result;
assert.match(unknown.problems[0], /“\{\{nothing\}\}” on Mastodon .* isn’t a variable/);
await refused(call('full', 'social_publish_now', { postId: unknown.id }, 'allowed'), /isn’t a variable/);
const { setPrefs } = await import('../../../src/lib/social/store');
setPrefs(ME, { variables: [{ name: 'shop', value: 'x'.repeat(300) }] });
const longVar = (await call('change', 'social_create_post', { accountIds: [sky.id], parts: [{ text: 'Visit {{shop}}' }] })).result;
assert.match(longVar.problems[0], /too long \(300 at most\)/, 'a variable that makes it too long is caught before it goes out');
setPrefs(ME, { variables: [{ name: 'shop', value: 'Blue Door Books' }], slots: [{ id: 's1', day: 1, time: '09:00' }, { id: 's2', day: 3, time: '18:00' }] });
const lib2 = (await call('read', 'social_list_library')).result;
assert.deepEqual(lib2.variables, [{ use: '{{shop}}', value: 'Blue Door Books' }]);
assert.deepEqual(lib2.postingSlots, [{ weekday: 'Monday', time: '09:00' }, { weekday: 'Wednesday', time: '18:00' }]);

// posting slots
const slotNow = (await call('read', 'social_next_slot', { accountIds: [ana.id] })).result;
assert.equal(slotNow.found, true);
assert.equal(slotNow.at, '2026-10-26 09:00');
assert.equal(slotNow.weekday, 'Monday');
const slotted = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'In the queue' }] })).result;
const queued = (await call('full', 'social_schedule_post', { postId: slotted.id, at: 'next slot' }, 'allowed')).result;
assert.equal(queued.done, true);
assert.equal(storeOf(ME).data.posts.find((p) => p.id === slotted.id)!.scheduledAt, new Date(2026, 9, 26, 9, 0).toISOString());
const slotted2 = (await call('change', 'social_create_post', { accountIds: [ana.id], parts: [{ text: 'Second in the queue' }] })).result;
await call('full', 'social_schedule_post', { postId: slotted2.id, at: 'Next-Slot' }, 'allowed');
assert.equal(storeOf(ME).data.posts.find((p) => p.id === slotted2.id)!.scheduledAt, new Date(2026, 9, 28, 18, 0).toISOString(), 'the next one after the first is taken');
assert.equal((await call('read', 'social_next_slot', { accountIds: [sky.id] })).result.at, '2026-10-26 09:00', 'another account’s slot is still free');
setPrefs(ME, { slots: [] });
const noSlots = (await call('read', 'social_next_slot')).result;
assert.equal(noSlots.found, false);
await refused(call('full', 'social_schedule_post', { postId: slotted.id, at: 'next slot' }, 'allowed'), /no posting slots yet/);

// the report: from what LiferOS saved
const { saveAudience, saveStats } = await import('../../../src/lib/social/store');
const asOf = clock.iso();
await saveAudience(ME, [
  { id: ana.id + ':2026-10-10', accountId: ana.id, day: '2026-10-10', followers: 100 },
  { id: ana.id + ':2026-10-24', accountId: ana.id, day: '2026-10-24', followers: 130 },
]);
const goneOut = storeOf(ME).data.posts.find((p) => p.status === 'published')!;
await saveStats(ME, [{ id: ana.id + ':' + goneOut.id, accountId: ana.id, postId: goneOut.id, likes: 8, reposts: 3, replies: 2, at: asOf }]);
const report = (await call('read', 'social_report', { period: 30 })).result;
assert.equal(report.periodDays, 30);
assert.deepEqual(report.followers.find((f: any) => f.account === 'Ana'), { account: 'Ana', network: 'Mastodon', now: 130, change: 30 });
assert.deepEqual(report.followers.find((f: any) => f.account === 'Ana B'), { account: 'Ana B', network: 'Bluesky', now: 'no number yet' });
assert.equal(report.totals.likes, 8);
assert.equal(report.bestPosts[0].id, goneOut.id);
assert.match(report.numbersAsOf, /not asked the networks yet/);
assert.deepEqual(report.whenPostsDoBest, ['Not enough posts with numbers yet to say.']);
assert.equal((await call('read', 'social_report', { period: 7, accountId: sky.id })).result.followers.length, 1);
await refused(call('read', 'social_report', { accountId: 'ghost' }), /no account with that id/);
await call('full', 'social_delete_template', { name: 'weekly note' });
await call('full', 'social_delete_hashtag_group', { name: 'books' });
await refused(call('full', 'social_delete_template', { name: 'weekly note' }), /no template called/);

// ---- Nothing an agent is shown carries a sign-in ----
const everything = JSON.stringify(await Promise.all(['social_list_accounts', 'social_list_posts', 'social_list_tags', 'social_list_pictures'].map((t) => call('read', t))));
assert.ok(!everything.includes('good-token') && !everything.includes('good-pass'));

// The agent can't make a mailbox of its own up: the tools only touch Social
for (const t of TOOLS.filter((x: any) => x.area === 'social')) assert.ok(!/password|token|secret/i.test(JSON.stringify(t.inputSchema)), `${t.name} asks for no sign-in`);
assert.equal(mayUse({ access: normalizeAccess({ social: { level: 'read' } }) }, TOOLS.find((t: any) => t.name === 'social_publish_now')), false);

await mastodon.close();
await bluesky.close();
relay.restore();
clock.restore();
console.log('connector ok');
process.exit(0);
