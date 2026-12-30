import assert from 'node:assert/strict';
import {
  MAX_ATTEMPTS,
  MISSED_AFTER_MS,
  accountsToDo,
  dayKey,
  duplicateOf,
  graphemes,
  headline,
  isBlank,
  isDue,
  isEditable,
  isTooLate,
  hashtagLine,
  keepDone,
  limitsOf,
  parseHashtags,
  nextTagColor,
  parseWhen,
  TAG_COLORS,
  lengthOn,
  momentOf,
  monthWeeks,
  moveToDay,
  newPostFields,
  partsOfMoment,
  postsByDay,
  problemsWith,
  readyToPublish,
  retryDelayMs,
  searchText,
  statusFromResults,
  emptyPoll,
  tidy,
  tidyPoll,
  versionFor,
  weekOf,
} from '../../../src/lib/social/rules';
import { richText } from '../../../src/lib/social/richText';
import { BUILTIN_NAMES, isVariableName, resolveText, unknownVariables, variableNameFrom, variablesIn } from '../../../src/lib/social/variables';
import { ENOUGH_POSTS, audienceSeries, bestTimes, daysOf, engagementOf, followerChange, postRows, postedIn } from '../../../src/lib/social/reports';
import { freeSlotsOn, nextFreeSlot, slotsOn, sortSlots } from '../../../src/lib/social/rules';
import type { AudiencePoint, PostStats, PostingSlot, SocialAccount, SocialMedia, SocialPost } from '../../../src/lib/social/types';

const account = (id: string, provider: SocialAccount['provider'], extra: Partial<SocialAccount> = {}): SocialAccount => ({ id, provider, handle: `${id}@x`, name: id, addedAt: '2026-01-01T00:00:00Z', secret: {}, ...extra });
const accounts = [account('m', 'mastodon'), account('b', 'bluesky')];
const noMedia = new Map<string, SocialMedia>();
const post = (over: Partial<SocialPost> = {}): SocialPost => ({ id: 'p', ...newPostFields(['m', 'b'], '2026-10-24T09:00:00Z'), ...over });
const say = (text: string, mediaIds: string[] = []) => ({ parts: [{ text, mediaIds }] });

// ---- Counting ----
assert.equal(graphemes('hello'), 5);
assert.equal(graphemes('👨‍👩‍👧‍👦'), 1, 'a family emoji is one');
assert.equal(graphemes('café'), 4);
assert.equal(lengthOn('mastodon', 'see https://example.com/a/very/long/path/that/goes/on/and/on/forever?x=1 now'), 'see '.length + 23 + ' now'.length, 'Mastodon counts an address as 23');
assert.ok(lengthOn('bluesky', 'see https://example.com/a/very/long/path/that/goes/on/and/on/forever?x=1 now') > 40, 'Bluesky counts the address as written');

// X counts an address as 23, and an emoji or a Chinese, Japanese or Korean character as 2
assert.equal(lengthOn('x', 'hello'), 5);
assert.equal(lengthOn('x', 'see https://example.com/a/very/long/path/that/goes/on/and/on?x=1 ok'), 'see '.length + 23 + ' ok'.length);
assert.equal(lengthOn('x', '日本語'), 6);
assert.equal(lengthOn('x', 'hi 🎉'), 5, 'an emoji is two');
assert.equal(lengthOn('x', 'café'), 4);
assert.equal(lengthOn('linkedin', 'hi 🎉'), 4, 'the others count characters as people do');
const xAccount = account('x1', 'x');
assert.deepEqual(problemsWith(post({ accountIds: ['x1'], original: say('a'.repeat(280)) }), [xAccount], noMedia), []);
assert.match(problemsWith(post({ accountIds: ['x1'], original: say('日'.repeat(141)) }), [xAccount], noMedia)[0]!.message, /2 characters too long \(280 at most\)/, 'Chinese characters count double on X');
// a later message on LinkedIn or Facebook is a comment, and a comment can't carry a picture
const li = account('li', 'linkedin');
const twoMessages = (mediaIds: string[]) => post({ accountIds: ['li'], original: { parts: [{ text: 'first', mediaIds: [] }, { text: 'second', mediaIds }] } });
assert.deepEqual(problemsWith(twoMessages([]), [li], noMedia), []);
assert.match(problemsWith(twoMessages(['a']), [li], new Map([['a', { id: 'a', name: 'a.png', type: 'image/png', size: 1, createdAt: '' }]]))[0]!.message, /Message 2 on LinkedIn.*a comment can’t carry pictures/);
assert.deepEqual(problemsWith(post({ accountIds: ['li'], original: say('first', ['a']) }), [li], new Map([['a', { id: 'a', name: 'a.png', type: 'image/png', size: 1, createdAt: '' }]])), [], 'the first message can');

// ---- Tidy ----
assert.deepEqual(tidy({ parts: [{ text: '  hi \r\n', mediaIds: ['a', 'a'] }, { text: '  ', mediaIds: [] }] }), { parts: [{ text: 'hi', mediaIds: ['a'] }] }, 'trims, joins CRLF, drops repeats and empty tail parts');
assert.equal(tidy({ parts: [] }).parts.length, 1);
assert.ok(isBlank({ parts: [{ text: ' ', mediaIds: [] }] }));

// ---- Checking a post ----
assert.deepEqual(problemsWith(post({ accountIds: [], original: say('hi') }), accounts, noMedia).map((p) => p.message), ['Pick at least one account to post to.']);
assert.deepEqual(problemsWith(post({ original: say('Good morning') }), accounts, noMedia), []);
const tooLongForBluesky = 'a'.repeat(301);
const longProblems = problemsWith(post({ original: say(tooLongForBluesky) }), accounts, noMedia);
assert.equal(longProblems.length, 1, 'fits Mastodon (500), not Bluesky (300)');
assert.equal(longProblems[0]!.accountId, 'b');
assert.match(longProblems[0]!.message, /1 character too long \(300 at most\)/);
assert.match(problemsWith(post({ original: say('x'.repeat(303)) }), accounts, noMedia)[0]!.message, /3 characters too long/);
assert.match(problemsWith(post({ original: say('') }), accounts, noMedia)[0]!.message, /nothing to say/);
// its own version for one account replaces the original for that account only
const own = post({ original: say('x'.repeat(400)), versions: { b: say('short for bluesky') } });
assert.deepEqual(problemsWith(own, accounts, noMedia), []);
assert.equal(versionFor(own, 'b').parts[0]!.text, 'short for bluesky');
assert.equal(versionFor(own, 'm').parts[0]!.text.length, 400);
// a removed account and one that must be signed in again
assert.match(problemsWith(post({ accountIds: ['gone'], original: say('hi') }), accounts, noMedia)[0]!.message, /removed/);
assert.match(problemsWith(post({ original: say('hi') }), [account('m', 'mastodon', { needsSignIn: true }), accounts[1]!], noMedia)[0]!.message, /signed in again/);
// a server that sets its own limit is believed
const roomy = [account('m', 'mastodon', { limits: { maxChars: 5000 } }), accounts[1]!];
assert.deepEqual(problemsWith(post({ accountIds: ['m'], original: say('y'.repeat(900)) }), roomy, noMedia), [], 'this server takes 5,000');
assert.match(problemsWith(post({ accountIds: ['m'], original: say('y'.repeat(301)) }), [account('m', 'mastodon', { limits: { maxChars: 300 } })], noMedia)[0]!.message, /1 character too long \(300 at most\)/);
assert.deepEqual(limitsOf(account('m', 'mastodon')), { maxChars: 500, maxImages: 4 });
assert.deepEqual(limitsOf(account('m', 'mastodon', { limits: { maxImages: 8 } })), { maxChars: 500, maxImages: 4 }, 'no more than four pictures, whatever a server says');
// pictures: how many, which kinds, and that they exist
const media = new Map<string, SocialMedia>([
  ['a', { id: 'a', name: 'a.png', type: 'image/png', size: 10, createdAt: '' }],
  ['g', { id: 'g', name: 'g.gif', type: 'image/gif', size: 10, createdAt: '' }],
]);
assert.deepEqual(problemsWith(post({ original: say('hi', ['a']) }), accounts, media), []);
assert.match(problemsWith(post({ original: say('hi', ['g']) }), accounts, media)[0]!.message, /Bluesky doesn’t take GIF pictures/);
assert.match(problemsWith(post({ original: say('hi', ['a', 'a2', 'a3', 'a4', 'a5']) }), accounts, media).map((p) => p.message).join(' '), /5 pictures; Mastodon takes 4/);
assert.match(problemsWith(post({ original: say('hi', ['nope']) }), accounts, media)[0]!.message, /no longer in the library/);
assert.deepEqual(problemsWith(post({ original: say('', ['a']) }), accounts, media), [], 'a picture alone is a post');
// threads: each message is checked and named
const thread = post({ accountIds: ['b'], original: { parts: [{ text: 'one', mediaIds: [] }, { text: 'y'.repeat(310), mediaIds: [] }] } });
assert.match(problemsWith(thread, accounts, media)[0]!.message, /^Message 2 on Bluesky/);

// ---- When ----
const T = Date.parse('2026-10-24T12:00:00Z');
const sched = (iso: string, extra: Partial<SocialPost> = {}) => post({ status: 'scheduled', scheduledAt: iso, ...extra });
assert.equal(isDue(sched('2026-10-24T12:00:00Z'), T), true);
assert.equal(isDue(sched('2026-10-24T12:00:01Z'), T), false);
assert.equal(isDue(post({ status: 'draft', scheduledAt: '2026-10-24T11:00:00Z' }), T), false, 'a draft is never due');
assert.equal(isTooLate(sched(new Date(T - MISSED_AFTER_MS - 1).toISOString()), T), true);
assert.equal(isTooLate(sched(new Date(T - MISSED_AFTER_MS + 60_000).toISOString()), T), false);
assert.equal(readyToPublish(sched(new Date(T - 60_000).toISOString()), T), true);
assert.equal(readyToPublish(sched(new Date(T - MISSED_AFTER_MS * 2).toISOString()), T), false, 'too late: asked about, not posted by surprise');
assert.equal(readyToPublish(sched(new Date(T - 60_000).toISOString(), { lease: { by: 'other', until: new Date(T + 60_000).toISOString() } }), T), false, 'another window is on it');
assert.equal(readyToPublish(sched(new Date(T - 60_000).toISOString(), { lease: { by: 'other', until: new Date(T - 1).toISOString() } }), T), true, 'its lease ran out');
assert.equal(readyToPublish(post({ status: 'publishing' }), T), true, 'a post left half-way is carried on');
assert.equal(readyToPublish(post({ status: 'published' }), T), false);

// ---- What is left to do ----
const half = post({ status: 'publishing', results: { m: { state: 'done', posted: [{ id: '1' }], attempts: 0 }, b: { state: 'waiting', posted: [], attempts: 1, retryAt: new Date(T + 60_000).toISOString() } } });
assert.deepEqual(accountsToDo(half, T, accounts), [], 'one is done, one is waiting out its pause');
assert.deepEqual(accountsToDo(half, T + 61_000, accounts), ['b'], 'the pause is over');
assert.deepEqual(accountsToDo(post({ results: { m: { state: 'failed', posted: [], attempts: MAX_ATTEMPTS } } }), T, accounts), ['b'], 'gave up on one');
assert.deepEqual(accountsToDo(post({ results: { m: { state: 'failed', posted: [], attempts: 1, needsSignIn: true } } }), T, accounts), ['b']);
assert.deepEqual(accountsToDo(post(), T, [account('m', 'mastodon', { paused: true }), accounts[1]!]), ['b'], 'a paused account is skipped');
assert.deepEqual(accountsToDo(post(), T, [account('m', 'mastodon', { needsSignIn: true }), accounts[1]!]), ['b']);

// ---- Retrying and settling ----
assert.deepEqual([1, 2, 3, 9].map(retryDelayMs), [60_000, 300_000, 1_200_000, 1_200_000]);
const results = (m: AccountResultLike, b: AccountResultLike) => ({ accountIds: ['m', 'b'], results: { m, b } }) as Pick<SocialPost, 'accountIds' | 'results'>;
type AccountResultLike = SocialPost['results'][string];
const done: AccountResultLike = { state: 'done', posted: [{ id: '1' }], attempts: 0 };
const gaveUp: AccountResultLike = { state: 'failed', posted: [], attempts: MAX_ATTEMPTS, error: 'no' };
const waiting: AccountResultLike = { state: 'waiting', posted: [], attempts: 1, retryAt: '2026-10-24T13:00:00Z' };
assert.equal(statusFromResults(results(done, done), accounts), 'published');
assert.equal(statusFromResults(results(done, gaveUp), accounts), 'partly');
assert.equal(statusFromResults(results(gaveUp, gaveUp), accounts), 'failed');
assert.equal(statusFromResults(results(done, waiting), accounts), 'publishing', 'a retry is coming');
assert.equal(statusFromResults(results(gaveUp, { state: 'failed', posted: [], attempts: 1, needsSignIn: true }), accounts), 'failed');
assert.equal(statusFromResults({ accountIds: ['m', 'gone'], results: { m: done } }, accounts), 'partly', 'an account taken away does not hold the post up');

// ---- Days ----
assert.equal(momentOf('2026-10-24', '09:30'), new Date(2026, 9, 24, 9, 30).toISOString());
assert.equal(momentOf('2026-02-31', '09:30'), undefined, 'there is no 31 February');
assert.equal(momentOf('2026-10-24', '25:00'), undefined);
assert.equal(momentOf('24/10/2026', '09:30'), undefined);
const when = momentOf('2026-10-24', '18:05')!;
assert.deepEqual(partsOfMoment(when), { day: '2026-10-24', time: '18:05' });
assert.deepEqual(partsOfMoment(moveToDay(when, '2026-11-02')!), { day: '2026-11-02', time: '18:05' }, 'moving a post to another day keeps its time');
const weeks = monthWeeks(2026, 9); // October 2026, weeks start on Monday in the test
assert.equal(weeks[0]![0]!.getDay(), 1);
assert.equal(dayKey(weeks[0]![0]!), '2026-09-28');
assert.equal(weeks.length, 5);
assert.equal(dayKey(weeks.at(-1)!.at(-1)!), '2026-11-01');
assert.equal(monthWeeks(2027, 1).length, 4, 'February 2027 starts on a Monday and fits four weeks');
assert.equal(monthWeeks(2026, 1).length, 5, 'February 2026 starts on a Sunday, so it needs five');
assert.deepEqual(weekOf(new Date(2026, 9, 24)).map(dayKey), ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
const a = sched(momentOf('2026-10-24', '15:00')!, { id: 'a' });
const b = sched(momentOf('2026-10-24', '08:00')!, { id: 'b' });
const c = post({ id: 'c', status: 'published', publishedAt: momentOf('2026-10-25', '10:00')! });
const byDay = postsByDay([a, b, c, post({ id: 'd' })]);
assert.deepEqual(byDay.get('2026-10-24')!.map((p) => p.id), ['b', 'a'], 'earliest first');
assert.deepEqual(byDay.get('2026-10-25')!.map((p) => p.id), ['c'], 'a published post sits on the day it went out');
assert.equal(byDay.size, 2, 'a draft with no time is not on the calendar');

// ---- Copies and lists ----
const original = post({ id: 'o', status: 'published', original: say('Launch day!'), versions: { b: say('Launch!') }, tagIds: ['t'], results: { m: done }, note: 'for the team' });
const copy = duplicateOf(original, 'copy', '2026-10-25T00:00:00Z');
assert.equal(copy.status, 'draft');
assert.deepEqual(copy.results, {});
assert.deepEqual(copy.tagIds, ['t']);
copy.versions.b!.parts[0]!.text = 'changed';
assert.equal(original.versions.b!.parts[0]!.text, 'Launch!', 'a copy shares nothing with the post it came from');
assert.equal(headline(post({ original: say('x'.repeat(200)) }), 20).length, 20);
assert.equal(headline(post({ original: say('', ['a']) })), 'Pictures');
assert.equal(headline(post({ original: say('') })), 'Empty post');
assert.ok(searchText(original).includes('launch!'));
assert.equal(isEditable(original), false);
assert.equal(isEditable(post({ status: 'missed' })), true);
assert.equal(isEditable(post({ status: 'publishing' })), false);

// ---- Times written by people or agents ----
assert.equal(parseWhen('2026-11-03 09:30'), new Date(2026, 10, 3, 9, 30).toISOString(), 'no zone: the person’s own clock');
assert.equal(parseWhen('2026-11-03T09:30'), new Date(2026, 10, 3, 9, 30).toISOString());
assert.equal(parseWhen('2026-11-03T09:30:00Z'), '2026-11-03T09:30:00.000Z', 'with a zone: that exact moment');
assert.equal(parseWhen('2026-11-03T09:30:00+01:00'), '2026-11-03T08:30:00.000Z');
for (const bad of ['tomorrow', '', '2026-11-03', '2026-02-30 10:00', '2026-11-03 25:00', '03/11/2026 09:30', undefined]) assert.equal(parseWhen(bad), undefined, String(bad));

// ---- A changed post keeps what is already out ----
const kept = keepDone({ m: { state: 'done', posted: [{ id: '1' }], attempts: 0 }, b: { state: 'failed', posted: [], attempts: 3 }, x: { state: 'done', posted: [{ id: '2' }], attempts: 0 } }, ['m', 'b']);
assert.deepEqual(Object.keys(kept), ['m'], 'done stays, failed starts afresh, a removed account is forgotten');

assert.equal(nextTagColor([]), TAG_COLORS[0]);
assert.equal(nextTagColor(new Array(9)), TAG_COLORS[1], 'colours go round');

// ---- Variables ----
const tuesday = { custom: [{ name: 'shop', value: 'Blue Door Books' }], when: new Date(2026, 10, 3, 9, 30), locale: 'en-GB' };
const ana = account('m', 'mastodon', { name: 'Ana', handle: '@ana@social.test' });
assert.equal(resolveText('Happy {{weekday}}, {{ Date }} {{year}} at {{time}} from {{shop}}!', ana, tuesday), 'Happy Tuesday, 3 November 2026 at 09:30 from Blue Door Books!');
assert.equal(resolveText('{{account}} {{handle}} on {{network}} in {{MONTH}}', ana, tuesday), 'Ana @ana@social.test on Mastodon in November');
assert.equal(resolveText('keeps {{what}} and {single} braces', ana, tuesday), 'keeps {{what}} and {single} braces', 'a variable nobody knows stays as written');
assert.equal(resolveText('no variables here', ana, tuesday), 'no variables here');
assert.equal(resolveText('{{shop}}', ana, { ...tuesday, custom: [{ name: 'shop', value: '{{year}}' }] }), '{{year}}', 'values are not filled in again');
assert.deepEqual(variablesIn('{{Shop}} and {{shop}} and {{ day_one }}'), ['shop', 'day_one']);
assert.deepEqual(unknownVariables('{{weekday}} {{shop}} {{nope}}', [{ name: 'shop' }]), ['nope']);
assert.ok(BUILTIN_NAMES.includes('weekday') && !isVariableName('weekday'), 'the person can’t reuse a name LiferOS has');
assert.ok(isVariableName('shop') && isVariableName('a_1') && !isVariableName('Shop') && !isVariableName('1a') && !isVariableName(''));
assert.equal(variableNameFrom('My Shop!'), 'my_shop');
assert.equal(variableNameFrom('  2nd-store '), 'nd_store');
// a variable counts as what it says: this fits only if the value is short
const ctxLong = { custom: [{ name: 'shop', value: 'x'.repeat(30) }], when: new Date(2026, 10, 3, 9, 30), locale: 'en-GB' };
const nearly = post({ accountIds: ['b'], original: say('y'.repeat(280) + '{{shop}}') });
assert.deepEqual(problemsWith(nearly, accounts, noMedia), [], 'without the person’s variables, only the raw text is counted');
assert.match(problemsWith(nearly, accounts, noMedia, ctxLong)[0]!.message, /10 characters too long \(300 at most\)/, 'with them, the words as they will be posted');
assert.deepEqual(problemsWith(post({ accountIds: ['b'], original: say('Hello {{shop}} on {{weekday}}') }), accounts, noMedia, ctxLong), []);
assert.match(problemsWith(post({ accountIds: ['b'], original: say('Hello {{nope}}') }), accounts, noMedia, ctxLong)[0]!.message, /“\{\{nope\}\}” on Bluesky .* isn’t a variable\. LiferOS knows \{\{date\}\}/);

// ---- Posting slots ----
const slots: PostingSlot[] = [
  { id: 'a', day: 3, time: '18:00' },
  { id: 'b', day: 1, time: '09:00' },
  { id: 'c', day: 1, time: '17:30' },
];
assert.deepEqual(sortSlots(slots).map((x) => x.id), ['b', 'c', 'a'], 'Monday morning, Monday evening, Wednesday');
const saturday = new Date(2026, 9, 24, 12, 0).getTime();
assert.deepEqual(slotsOn(slots, new Date(2026, 9, 26)), [new Date(2026, 9, 26, 9, 0).toISOString(), new Date(2026, 9, 26, 17, 30).toISOString()]);
assert.deepEqual(slotsOn(slots, new Date(2026, 9, 27)), [], 'nothing on Tuesday');
assert.equal(nextFreeSlot(slots, [], ['m'], saturday), new Date(2026, 9, 26, 9, 0).toISOString(), 'the next slot, Monday at nine');
assert.equal(nextFreeSlot([], [], ['m'], saturday), undefined, 'no slots, no answer');
const taken = (iso: string, ids: string[], status: SocialPost['status'] = 'scheduled') => post({ id: iso, accountIds: ids, status, scheduledAt: iso });
const nine = new Date(2026, 9, 26, 9, 0).toISOString();
assert.equal(nextFreeSlot(slots, [taken(nine, ['m'])], ['m'], saturday), new Date(2026, 9, 26, 17, 30).toISOString(), 'a slot a scheduled post of the same account has is skipped');
assert.equal(nextFreeSlot(slots, [taken(nine, ['m'])], ['b'], saturday), nine, 'another account can use it');
assert.equal(nextFreeSlot(slots, [taken(nine, ['m'], 'draft')], ['m'], saturday), nine, 'a draft doesn’t hold a slot');
assert.equal(nextFreeSlot(slots, [taken(nine, ['m']), taken(new Date(2026, 9, 26, 17, 30).toISOString(), ['m'])], ['m'], saturday), new Date(2026, 9, 28, 18, 0).toISOString(), 'on to Wednesday');
assert.equal(nextFreeSlot(slots, [], ['m'], new Date(2026, 9, 26, 8, 59, 30).getTime()), new Date(2026, 9, 26, 17, 30).toISOString(), 'a slot less than a minute away is too late');
assert.deepEqual(freeSlotsOn(slots, [taken(nine, ['m'])], new Date(2026, 9, 26), saturday), [new Date(2026, 9, 26, 17, 30).toISOString()], 'the calendar offers what is free');
assert.deepEqual(freeSlotsOn(slots, [], new Date(2026, 9, 19), saturday), [], 'and nothing that has passed');

// ---- Reports ----
const today = new Date(2026, 9, 24);
assert.equal(daysOf(7, today).length, 7);
assert.equal(daysOf(7, today)[6], '2026-10-24');
assert.equal(daysOf(7, today)[0], '2026-10-18');
const pt = (accountId: string, day: string, followers: number): AudiencePoint => ({ id: accountId + ':' + day, accountId, day, followers });
const series = audienceSeries([pt('m', '2026-10-10', 100), pt('m', '2026-10-20', 110), pt('m', '2026-10-23', 118), pt('b', '2026-10-22', 5)], ['m', 'b'], 7, today);
assert.deepEqual(series.series[0]!.values, [100, 100, 110, 110, 110, 118, 118], 'a day nobody asked repeats the last number known');
assert.deepEqual(series.series[0]!.measured, [false, false, true, false, false, true, false]);
assert.deepEqual(series.series[1]!.values, [null, null, null, null, 5, 5, 5], 'nothing before LiferOS first asked');
assert.deepEqual(followerChange(series.series[0]!.values), { now: 118, change: 18 });
assert.equal(followerChange([null, null]), null);
const posted = (id: string, day: string, hour: number, extra: Partial<SocialPost> = {}): SocialPost => post({ id, status: 'published', publishedAt: new Date(2026, 9, day.length ? Number(day) : 1, hour, 0).toISOString(), results: { m: { state: 'done', posted: [{ id }], attempts: 0 } }, ...extra });
const stat = (postId: string, likes: number, reposts = 0, replies = 0, accountId = 'm'): PostStats => ({ id: accountId + ':' + postId, accountId, postId, likes, reposts, replies, at: '2026-10-24T10:00:00Z' });
const made = [posted('p1', '23', 9), posted('p2', '22', 18), posted('p3', '5', 9)];
const rows = postRows(made, [stat('p1', 3, 1, 1), stat('p2', 10), stat('p3', 99), stat('ghost', 5)], accounts, 7, today);
assert.deepEqual(rows.map((r) => r.post.id), ['p2', 'p1'], 'best first; one older than the period and one with no post are left out');
assert.equal(engagementOf(stat('x', 2, 3, 4)), 9);
assert.equal(postedIn(made, 7, today), 2);
assert.equal(postedIn(made, 30, today), 3);
assert.equal(postedIn(made, 30, today, 'b'), 0, 'posts to one account only');
// when posts do best: nothing said about too few posts, plain words from enough
assert.deepEqual(bestTimes(rows, () => 'x'), { sentences: [], enough: false });
const many: SocialPost[] = [];
const manyStats: PostStats[] = [];
for (let i = 0; i < ENOUGH_POSTS + 4; i += 1) {
  const day = 5 + i; // Oct 5 …
  const evening = i % 2 === 0;
  many.push(posted('q' + i, String(day), evening ? 19 : 8));
  manyStats.push(stat('q' + i, evening ? 12 : 2));
}
const best = bestTimes(postRows(many, manyStats, accounts, 30, today), (d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]!);
assert.equal(best.enough, true);
assert.ok(best.sentences.some((t) => /in the evening did best/.test(t)), best.sentences.join(' | '));

// ---- Polls and documents (LinkedIn) ----
const deck: SocialMedia = { id: 'd1', name: 'deck.pdf', type: 'application/pdf', size: 2_000_000, createdAt: '' };
const withDocs = new Map<string, SocialMedia>([['d1', deck], ['a', { id: 'a', name: 'a.png', type: 'image/png', size: 1, createdAt: '' }]]);
const polled = (extra: object, text = 'Settle it') => post({ accountIds: ['li'], original: { parts: [{ text, mediaIds: [], poll: { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'], days: 3 }, ...extra }] } });
const said = (p: SocialPost, on: SocialAccount[] = [li]) => problemsWith(p, on, withDocs).map((x) => x.message);
assert.deepEqual(said(polled({})), [], 'a poll with words, a question and two answers can go out');
assert.deepEqual(said(polled({ poll: { question: 'Q?', options: ['a', 'b', 'c', 'd'], days: 14 } })), [], 'four answers, fourteen days');
assert.match(said(polled({}, ''))[0]!, /needs some words to go with the poll/);
assert.match(said(polled({ poll: { question: '', options: ['a', 'b'], days: 3 } }))[0]!, /needs a question/);
assert.match(said(polled({ poll: { question: 'Q'.repeat(142), options: ['a', 'b'], days: 3 } }))[0]!, /2 characters too long \(140 at most\)/);
assert.match(said(polled({ poll: { question: 'Q?', options: ['only one'], days: 3 } }))[0]!, /at least 2 answers/);
assert.match(said(polled({ poll: { question: 'Q?', options: ['a', 'b', 'c', 'd', 'e'], days: 3 } }))[0]!, /4 answers at most/);
assert.match(said(polled({ poll: { question: 'Q?', options: ['x'.repeat(31), 'b'], days: 3 } }))[0]!, /over 30 characters/);
assert.match(said(polled({ poll: { question: 'Q?', options: ['a', 'b'], days: 5 } }))[0]!, /1, 3, 7 or 14 days/);
assert.match(said(polled({ mediaIds: ['a'] }))[0]!, /pictures and a poll: a message carries only one of these/);
assert.match(said({ ...polled({}), accountIds: ['m'] }, [accounts[0]!]).join(' '), /Mastodon doesn’t do polls/, 'a network without polls says so');
assert.match(said(post({ accountIds: ['li'], original: { parts: [{ text: 'one', mediaIds: [] }, { text: 'two', mediaIds: [], poll: { question: 'Q?', options: ['a', 'b'], days: 3 } }] } }))[0]!, /a poll has to be the first message/);
assert.deepEqual(tidyPoll({ question: '  Tabs   or spaces? ', options: ['Tabs ', '', ' Spaces', '  '], days: 7 }), { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'], days: 7 }, 'trimmed, with the empty answers dropped');
assert.deepEqual(tidyPoll(emptyPoll()), { question: '', options: [], days: 3 }, 'a poll that was added stays one while it is empty…');
assert.deepEqual(said(polled({ poll: emptyPoll() })), ['LinkedIn (li@x): the poll needs a question.', 'LinkedIn (li@x): a poll needs at least 2 answers.'], '…so it is a problem to fix, never quietly left out of a post that goes without it');
assert.equal(tidyPoll(undefined), undefined);
assert.deepEqual(tidy({ parts: [{ text: ' hi ', mediaIds: [], poll: { question: 'Q?', options: ['a', 'b', ''], days: 1 }, documentId: 'd1' }] }).parts[0], { text: 'hi', mediaIds: [], poll: { question: 'Q?', options: ['a', 'b'], days: 1 }, documentId: 'd1' }, 'tidying keeps the poll and the document');
assert.equal(isBlank({ parts: [{ text: '', mediaIds: [], poll: { question: 'Q?', options: ['a', 'b'], days: 3 } }] }), false, 'a poll is something to post');
assert.equal(isBlank({ parts: [{ text: '', mediaIds: [], documentId: 'd1' }] }), false);
assert.equal(headline({ original: { parts: [{ text: '', mediaIds: [], poll: { question: 'Tabs or spaces?', options: ['a', 'b'], days: 3 } }] } }), 'Poll: Tabs or spaces?');
assert.equal(headline({ original: { parts: [{ text: '', mediaIds: [], documentId: 'd1' }] } }), 'Document');

const docPost = (extra: object, text = 'Our deck') => post({ accountIds: ['li'], original: { parts: [{ text, mediaIds: [], documentId: 'd1', ...extra }] } });
assert.deepEqual(said(docPost({})), [], 'a PDF with words can go out');
assert.match(said(docPost({}, ''))[0]!, /needs some words to go with the document/);
assert.match(said(docPost({ mediaIds: ['a'] }))[0]!, /pictures and a document: a message carries only one of these/);
assert.match(said(docPost({ poll: { question: 'Q?', options: ['a', 'b'], days: 3 } })).join(' '), /a poll and a document/);
assert.match(said(docPost({ documentId: 'gone' }))[0]!, /no longer in the library/);
assert.match(problemsWith(docPost({}), [li], new Map([['d1', { ...deck, type: 'image/png' }]]))[0]!.message, /isn’t a PDF, Word or PowerPoint file/);
assert.match(problemsWith(docPost({}), [li], new Map([['d1', { ...deck, size: 30 * 1024 * 1024 }]]))[0]!.message, /bigger than 25 MB/);
assert.match(said({ ...docPost({}), accountIds: ['b'] }, [accounts[1]!]).join(' '), /Bluesky doesn’t do documents/);
for (const type of ['application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) {
  assert.deepEqual(problemsWith(docPost({}), [li], new Map([['d1', { ...deck, type }]])), [], `${type} is a document LinkedIn takes`);
}

// ---- Threads, Telegram and Discord ----
{
  const th = account('th', 'threads');
  const tgm = account('tg', 'telegram');
  const dsc = account('dc', 'discord');
  const all = [th, tgm, dsc];
  const pics = new Map<string, SocialMedia>([['a', { id: 'a', name: 'a.png', type: 'image/png', size: 1, createdAt: '' }]]);
  assert.equal(lengthOn('threads', 'hi 😀'), 3 + 4, 'Threads counts an emoji by its bytes');
  assert.equal(lengthOn('threads', 'plain words'), 11);
  assert.deepEqual(problemsWith(post({ accountIds: ['th'], original: say('a'.repeat(500)) }), all, noMedia), []);
  assert.match(problemsWith(post({ accountIds: ['th'], original: say('a'.repeat(503)) }), all, noMedia)[0]!.message, /3 characters too long \(500 at most\)/);
  assert.match(problemsWith(post({ accountIds: ['th'], original: say('hi', ['a']) }), all, pics)[0]!.message, /Threads only takes a picture from a public web address.*write that account its own version|Take them off, or write that account its own version/, 'Threads says why it takes no picture');
  assert.deepEqual(problemsWith(post({ accountIds: ['th'], original: say('a text-only thought') }), all, noMedia), [], 'words alone are fine');
  assert.match(problemsWith(post({ accountIds: ['th'], original: say('', ['a']) }), all, pics).map((p) => p.message).join(' '), /Threads only takes a picture/, 'a picture alone is no post on Threads');
  assert.deepEqual(problemsWith(post({ accountIds: ['tg'], original: say('a'.repeat(4096), ['a']) }), all, pics), [], 'Telegram takes 4,096 characters and pictures');
  assert.match(problemsWith(post({ accountIds: ['tg'], original: say('a'.repeat(4097)) }), all, noMedia)[0]!.message, /1 character too long \(4096 at most\)/);
  assert.match(problemsWith(post({ accountIds: ['dc'], original: say('a'.repeat(2001)) }), all, noMedia)[0]!.message, /1 character too long \(2000 at most\)/);
  assert.match(problemsWith(post({ accountIds: ['dc'], original: { parts: [{ text: 'one', mediaIds: [] }, { text: 'two', mediaIds: [] }] } }), all, noMedia)[0]!.message, /Discord doesn’t do threads/, 'a webhook can’t answer an earlier message');
  assert.deepEqual(limitsOf(th), { maxChars: 500, maxImages: 0 });

  // Instagram: a post needs a picture, of a shape it takes, and thirty hashtags at most
  const ig = account('ig', 'instagram');
  const shaped = (id: string, width: number, height: number, type = 'image/jpeg'): SocialMedia => ({ id, name: `${id}.jpg`, type, size: 1, width, height, createdAt: '' });
  const igMedia = new Map<string, SocialMedia>([['sq', shaped('sq', 1080, 1080)], ['tall', shaped('tall', 1080, 1350)], ['wide', shaped('wide', 1910, 1000)], ['story', shaped('story', 1080, 1920)], ['pano', shaped('pano', 3000, 1000)], ['png', shaped('png', 1000, 1000, 'image/png')], ['gif', shaped('gif', 1000, 1000, 'image/gif')], ['unknown', { id: 'unknown', name: 'u.jpg', type: 'image/jpeg', size: 1, createdAt: '' }]]);
  const igProblems = (text: string, ids: string[]) => problemsWith(post({ accountIds: ['ig'], original: say(text, ids) }), [ig], igMedia).map((p) => p.message);
  assert.deepEqual(igProblems('A caption', ['sq']), [], 'a square picture with a caption');
  assert.deepEqual(igProblems('', ['sq']), [], 'a picture alone is a post');
  assert.match(igProblems('Words only', [])[0]!, /needs a picture: Instagram can’t post words alone/);
  assert.deepEqual(igProblems('Fine', ['tall']), [], '4:5 is the tallest');
  assert.deepEqual(igProblems('Fine', ['wide']), [], '1.91:1 is the widest');
  assert.match(igProblems('Too tall', ['story'])[0]!, /1080×1920, and Instagram takes pictures between 4:5 \(tall\) and 1\.91:1 \(wide\)/);
  assert.match(igProblems('Too wide', ['pano'])[0]!, /3000×1000/);
  assert.deepEqual(igProblems('Size unknown', ['unknown']), [], 'a picture whose shape isn’t known is left to Instagram');
  assert.deepEqual(igProblems('A png is made a JPEG', ['png']), [], 'a PNG goes out as a JPEG');
  assert.match(igProblems('A gif would lose its movement', ['gif'])[0]!, /doesn’t take GIF pictures/);
  assert.deepEqual(igProblems('x', Array.from({ length: 10 }, () => 'sq')).length, 0, 'ten pictures is a full carousel');
  assert.deepEqual(igProblems('#a '.repeat(30), ['sq']), [], 'thirty hashtags');
  assert.match(igProblems('#a '.repeat(31), ['sq'])[0]!, /31 hashtags; Instagram takes 30 at most/);
  assert.match(igProblems('x'.repeat(2201), ['sq'])[0]!, /1 character too long \(2200 at most\)/);
  assert.match(problemsWith(post({ accountIds: ['ig'], original: { parts: [{ text: 'one', mediaIds: ['sq'] }, { text: 'two', mediaIds: [] }] } }), [ig], igMedia)[0]!.message, /Instagram doesn’t do threads/);
  assert.deepEqual(limitsOf(ig), { maxChars: 2200, maxImages: 10 });
  assert.equal(limitsOf(account('m2', 'mastodon', { limits: { maxImages: 8 } })).maxImages, 4, 'a server still can’t raise the usual four');
}

// ---- Text the online database accepts (a NUL character made "unsupported Unicode escape sequence") ----
{
  const { withoutNul, withoutNulChars } = await import('../../../src/lib/jsonText');
  const sent = (value: unknown) => withoutNul(JSON.stringify(value));
  assert.equal(JSON.stringify(JSON.parse(sent({ a: 'x\u0000y\u0000\u0000z' }))), JSON.stringify({ a: 'xyz' }), 'every NUL is taken out of what is sent');
  assert.deepEqual(JSON.parse(sent({ data: { parts: ['a\u0000b'], n: 3, text: 'café 😀' } })), { data: { parts: ['ab'], n: 3, text: 'café 😀' } }, 'in nested values, and nothing else changes');
  assert.deepEqual(JSON.parse(sent({ a: 'the text \\u0000 typed out' })), { a: 'the text \\u0000 typed out' }, 'a typed backslash and "u0000" is text, not a NUL');
  assert.deepEqual(JSON.parse(sent({ a: 'back\\\u0000slash' })), { a: 'back\\slash' }, 'a NUL after a typed backslash still goes');
  assert.equal(sent({ a: 'plain' }), '{"a":"plain"}');
  assert.equal(withoutNulChars('a\u0000b'), 'ab');
}

// ---- Hashtags ----
assert.deepEqual(parseHashtags('#launch #Books, reading\n#launch  #2026 #été'), ['launch', 'Books', 'reading', 'été'], 'any way of writing them; each once; a number alone isn’t one');
assert.deepEqual(parseHashtags('#a-b #c!d'), [], 'no punctuation inside');
assert.equal(hashtagLine(['a', 'b']), '#a #b');
assert.equal(parseHashtags(Array.from({ length: 40 }, (_, i) => 't' + i).join(' ')).length, 30, 'thirty at most');

// ---- Rich text (the preview) ----
const rich = richText('See https://example.com/a, #books and @ana@social.test. Cost: #2026!');
assert.deepEqual(rich.map((r) => [r.kind, r.text]), [['plain', 'See '], ['link', 'https://example.com/a'], ['plain', ', '], ['tag', '#books'], ['plain', ' and '], ['mention', '@ana@social.test'], ['plain', '. Cost: #2026!']], 'links, tags and mentions are cut out; the punctuation after them is not part of them; a number is no tag');
assert.equal(rich.map((r) => r.text).join(''), 'See https://example.com/a, #books and @ana@social.test. Cost: #2026!', 'put back together it is the same text');
assert.deepEqual(richText('plain words'), [{ kind: 'plain', text: 'plain words' }]);
assert.deepEqual(richText(''), []);

console.log('rules ok');
