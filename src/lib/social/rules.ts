import { startOfWeek } from '../region';
import { isDocumentType } from './documents';
import { PROVIDERS, MAX_DOCUMENT_BYTES, type ProviderInfo } from './providers';
import { BUILTIN_NAMES, resolveText, unknownVariables, type VariableContext } from './variables';
import type { AccountResult, PostingSlot, PostPart, PostPoll, PostProblem, PostStatus, PostVersion, SocialAccount, SocialMedia, SocialPost } from './types';

/**
 * Social's rules in plain functions (no storage, no screen): what a post may say on each network, when it is due,
 * what became of it, when to try again, and the calendar's days. Tested by `npm run test:social`.
 */

// ---- Words -----------------------------------------------------------------------------------------------

// Intl.Segmenter is in every current browser and in Node, but older TypeScript libraries don't know it.
type Segmenter = { segment(text: string): Iterable<unknown> };
const SegmenterClass = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => Segmenter }).Segmenter;
const segmenter = SegmenterClass ? new SegmenterClass(undefined, { granularity: 'grapheme' }) : null;

/** Characters as people count them: an emoji or an accented letter is one. */
export function graphemes(text: string): number {
  if (!segmenter) return Array.from(text).length;
  let n = 0;
  for (const _ of segmenter.segment(text)) n += 1;
  return n;
}

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
/** Mastodon counts every web address as this many characters, however long it is. */
const MASTODON_ADDRESS_CHARS = 23;

/** X counts every address as 23, and an emoji or a Chinese, Japanese or Korean character as 2. */
const X_ADDRESS_CHARS = 23;
const DOUBLE = /\p{Extended_Pictographic}|[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u;

/** How long a message is on a network, by that network's way of counting. */
export function lengthOn(provider: SocialAccount['provider'], text: string): number {
  if (provider === 'mastodon') return graphemes(text.replace(URL_PATTERN, 'x'.repeat(MASTODON_ADDRESS_CHARS)));
  if (provider === 'x') {
    let n = 0;
    const words = text.replace(URL_PATTERN, 'x'.repeat(X_ADDRESS_CHARS));
    if (!segmenter) return Array.from(words).reduce((total, c) => total + (DOUBLE.test(c) ? 2 : 1), 0);
    for (const piece of segmenter.segment(words) as Iterable<{ segment: string }>) n += DOUBLE.test(piece.segment) ? 2 : 1;
    return n;
  }
  if (provider === 'threads') {
    // Threads counts an emoji by its bytes.
    let n = 0;
    if (!segmenter) return Array.from(text).reduce((total, c) => total + (/\p{Extended_Pictographic}/u.test(c) ? utf8(c) : 1), 0);
    for (const piece of segmenter.segment(text) as Iterable<{ segment: string }>) n += /\p{Extended_Pictographic}/u.test(piece.segment) ? utf8(piece.segment) : 1;
    return n;
  }
  return graphemes(text);
}

/** What an account accepts: its server's own limits where it said, else the network's usual ones. */
export function limitsOf(account: Pick<SocialAccount, 'provider' | 'limits'>): Pick<ProviderInfo, 'maxChars' | 'maxImages'> {
  const info = PROVIDERS[account.provider];
  return { maxChars: account.limits?.maxChars || info.maxChars, maxImages: Math.min(account.limits?.maxImages ?? info.maxImages, Math.max(4, info.maxImages)) };
}

/** Bluesky also refuses a message over 3,000 bytes. */
const BLUESKY_BYTES = 3000;
const utf8 = (text: string) => new TextEncoder().encode(text).length;

/** A poll on LinkedIn: what its fields may hold. */
export const POLL_QUESTION_MAX = 140;
export const POLL_OPTION_MAX = 30;
export const POLL_OPTIONS = { min: 2, max: 4 };
export const POLL_DAYS = [1, 3, 7, 14] as const;

export const emptyPoll = (): PostPoll => ({ question: '', options: ['', ''], days: 3 });

/**
 * A poll written in the editor, trimmed, with the empty answers dropped. A poll that was added stays one even while it is
 * empty: it is then a problem to fix ("needs a question"), never quietly left out of a post that goes out without it.
 */
export function tidyPoll(poll: PostPoll | undefined): PostPoll | undefined {
  if (!poll) return undefined;
  return { question: poll.question.replace(/\s+/g, ' ').trim(), options: poll.options.map((o) => o.replace(/\s+/g, ' ').trim()).filter(Boolean), days: poll.days };
}

/** What a part is made of besides words: pictures, a poll or a document. */
const hasMore = (p: Pick<PostPart, 'mediaIds' | 'poll' | 'documentId'>) => p.mediaIds.length > 0 || Boolean(p.poll) || Boolean(p.documentId);

/** What a version says, whitespace trimmed at both ends of every part, and empty trailing parts dropped. */
export function tidy(version: PostVersion): PostVersion {
  const parts = version.parts.map((p): PostPart => {
    const poll = tidyPoll(p.poll);
    return { text: p.text.replace(/\r\n/g, '\n').trim(), mediaIds: [...new Set(p.mediaIds)], ...(poll ? { poll } : {}), ...(p.documentId ? { documentId: p.documentId } : {}) };
  });
  while (parts.length > 1 && !parts[parts.length - 1]!.text && !hasMore(parts[parts.length - 1]!)) parts.pop();
  return { parts: parts.length ? parts : [{ text: '', mediaIds: [] }] };
}

export const emptyVersion = (): PostVersion => ({ parts: [{ text: '', mediaIds: [] }] });

export const isBlank = (version: PostVersion) => version.parts.every((p) => !p.text.trim() && !hasMore(p));

/** What this account will say: its own version if it has one, else the original. */
export const versionFor = (post: Pick<SocialPost, 'original' | 'versions'>, accountId: string): PostVersion => post.versions[accountId] ?? post.original;

/** What this account will say, tidied: its own version or the original. */
export const resolveVersionFor = (post: Pick<SocialPost, 'original' | 'versions'>, accountId: string): PostVersion => tidy(versionFor(post, accountId));

// ---- Checking a post -------------------------------------------------------------------------------------

/**
 * The reasons a post can't go out as written, one sentence each, naming the account. Nothing here is a guess: a
 * network's published limits and the sign-in LiferOS holds. With `context` (the person's variables and the time it
 * goes out), the words are counted as they will be posted, with their variables filled in, and a variable nobody
 * knows is a problem.
 */
export function problemsWith(post: Pick<SocialPost, 'accountIds' | 'original' | 'versions'>, accounts: SocialAccount[], media: Map<string, SocialMedia>, context?: VariableContext): PostProblem[] {
  const found: PostProblem[] = [];
  if (!post.accountIds.length) return [{ message: 'Pick at least one account to post to.' }];
  for (const accountId of post.accountIds) {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) {
      found.push({ accountId, message: 'An account on this post has been removed. Take it off the post or add it again.' });
      continue;
    }
    const who = `${PROVIDERS[account.provider].name} (${account.handle})`;
    const info = { ...PROVIDERS[account.provider], ...limitsOf(account) };
    if (account.needsSignIn) found.push({ accountId, message: `${who} needs to be signed in again before it can post.` });
    const version = tidy(versionFor(post, accountId));
    if (isBlank(version)) {
      found.push({ accountId, message: `${who} has nothing to say yet: add some words, a picture${info.polls ? ', a poll' : ''}${info.documents ? ' or a document' : ''}.` });
      continue;
    }
    if (version.parts.length > 1 && !info.threads) found.push({ accountId, message: `${info.name} doesn’t do threads: keep it to one message.` });
    if (context) {
      const unknown = [...new Set(version.parts.flatMap((p) => unknownVariables(p.text, context.custom)))];
      for (const name of unknown) found.push({ accountId, message: `“{{${name}}}” on ${who} isn’t a variable. LiferOS knows ${BUILTIN_NAMES.map((n) => `{{${n}}}`).join(', ')}, and the ones you add in Social → Library.` });
    }
    version.parts.forEach((part, i) => {
      const where = version.parts.length > 1 ? `Message ${i + 1} on ${who}` : who;
      if (!part.text && !hasMore(part)) {
        found.push({ accountId, message: `${where} is empty.` });
        return;
      }
      for (const message of extrasProblems(part, i, where, info, media)) found.push({ accountId, message });
      if (i === 0 && info.needsPicture && !part.mediaIds.length) found.push({ accountId, message: `${where} needs a picture: ${info.name} can’t post words alone.` });
      if (!part.text && !info.pictureAlone && !part.poll && !part.documentId) found.push({ accountId, message: `${where} needs some words with its picture.` });
      if (i > 0 && part.mediaIds.length && !info.laterMessagesTakePictures) found.push({ accountId, message: `${where}: on ${info.name} a later message is a comment, and a comment can’t carry pictures.` });
      const said = context ? resolveText(part.text, account, context) : part.text;
      const length = lengthOn(account.provider, said);
      if (length > info.maxChars) found.push({ accountId, message: `${where} is ${length - info.maxChars} character${length - info.maxChars === 1 ? '' : 's'} too long (${info.maxChars} at most).` });
      else if (account.provider === 'bluesky' && utf8(said) > BLUESKY_BYTES) found.push({ accountId, message: `${where} is too long for Bluesky.` });
      if (info.maxHashtags) {
        const tags = (said.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
        if (tags > info.maxHashtags) found.push({ accountId, message: `${where} has ${tags} hashtags; ${info.name} takes ${info.maxHashtags} at most.` });
      }
      if (part.mediaIds.length && info.maxImages === 0) found.push({ accountId, message: `${where}: ${info.noPictures ?? `${info.name} doesn’t take pictures`}. Take them off, or write that account its own version.` });
      else if (part.mediaIds.length > info.maxImages) found.push({ accountId, message: `${where} has ${part.mediaIds.length} pictures; ${info.name} takes ${info.maxImages}.` });
      for (const id of part.mediaIds) {
        const file = media.get(id);
        if (!file) found.push({ accountId, message: `${where} uses a picture that is no longer in the library.` });
        else if (info.pictureRatio && file.width && file.height && (file.width / file.height < info.pictureRatio.min - 0.005 || file.width / file.height > info.pictureRatio.max + 0.005)) found.push({ accountId, message: `${where}: “${file.name}” is ${file.width}×${file.height}, and ${info.name} takes pictures ${info.pictureRatio.words}.` });
        else if (!info.imageTypes.includes(file.type)) found.push({ accountId, message: `${where}: ${info.name} doesn’t take ${file.type.replace('image/', '').toUpperCase() || 'that kind of'} pictures.` });
      }
    });
  }
  return found;
}

/** What's wrong with a poll or a document on a message, one sentence each. Pictures are checked separately. */
function extrasProblems(part: PostPart, i: number, where: string, info: ProviderInfo, media: Map<string, SocialMedia>): string[] {
  const found: string[] = [];
  const kinds = [part.mediaIds.length ? 'pictures' : '', part.poll ? 'a poll' : '', part.documentId ? 'a document' : ''].filter(Boolean);
  if (kinds.length > 1) found.push(`${where} has ${kinds.join(' and ')}: a message carries only one of these.`);
  if (part.poll) {
    const poll = part.poll;
    if (!info.polls) found.push(`${where}: ${info.name} doesn’t do polls. Take the poll off, or write that account its own version.`);
    else {
      if (i > 0) found.push(`${where}: a poll has to be the first message.`);
      if (!part.text) found.push(`${where} needs some words to go with the poll.`);
      if (!poll.question) found.push(`${where}: the poll needs a question.`);
      else if (graphemes(poll.question) > POLL_QUESTION_MAX) found.push(`${where}: the poll’s question is ${graphemes(poll.question) - POLL_QUESTION_MAX} characters too long (${POLL_QUESTION_MAX} at most).`);
      if (poll.options.length < POLL_OPTIONS.min) found.push(`${where}: a poll needs at least ${POLL_OPTIONS.min} answers.`);
      if (poll.options.length > POLL_OPTIONS.max) found.push(`${where}: a poll has ${POLL_OPTIONS.max} answers at most.`);
      for (const option of poll.options) if (graphemes(option) > POLL_OPTION_MAX) found.push(`${where}: the answer “${option.slice(0, 20)}…” is over ${POLL_OPTION_MAX} characters.`);
      if (!(POLL_DAYS as readonly number[]).includes(poll.days)) found.push(`${where}: a poll stays open 1, 3, 7 or 14 days.`);
    }
  }
  if (part.documentId) {
    if (!info.documents) found.push(`${where}: ${info.name} doesn’t do documents. Take it off, or write that account its own version.`);
    else {
      if (i > 0) found.push(`${where}: a document has to be on the first message.`);
      if (!part.text) found.push(`${where} needs some words to go with the document.`);
      const file = media.get(part.documentId);
      if (!file) found.push(`${where} uses a document that is no longer in the library.`);
      else if (!isDocumentType(file.type)) found.push(`${where}: “${file.name}” isn’t a PDF, Word or PowerPoint file.`);
      else if (file.size > MAX_DOCUMENT_BYTES) found.push(`${where}: “${file.name}” is bigger than ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB.`);
    }
  }
  return found;
}

// ---- When ------------------------------------------------------------------------------------------------

/** A post whose time came this long ago while LiferOS was closed isn't posted by surprise: it waits to be asked about. */
export const MISSED_AFTER_MS = 3 * 60 * 60 * 1000;
/** A window that is publishing a post holds it this long; if it vanishes, another may take over. */
export const LEASE_MS = 3 * 60 * 1000;
export const MAX_ATTEMPTS = 3;

const at = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

export const isDue = (post: SocialPost, now: number): boolean => post.status === 'scheduled' && Number.isFinite(at(post.scheduledAt)) && at(post.scheduledAt) <= now;

/** A scheduled post that is too late to post without asking. */
export const isTooLate = (post: SocialPost, now: number): boolean => isDue(post, now) && now - at(post.scheduledAt) > MISSED_AFTER_MS;

/** A post a window may publish now: due, or being retried after a pause, and not held by another window. */
export function readyToPublish(post: SocialPost, now: number): boolean {
  if (post.lease && at(post.lease.until) > now) return false;
  if (post.status === 'scheduled') return isDue(post, now) && !isTooLate(post, now);
  if (post.status === 'publishing') return true; // a lease that ran out: the window that had it is gone
  return false;
}

/** The accounts of a post still to be done, and not waiting out a pause. */
export function accountsToDo(post: SocialPost, now: number, accounts: SocialAccount[]): string[] {
  return post.accountIds.filter((id) => {
    const result = post.results[id];
    if (result?.state === 'done') return false;
    if (result?.state === 'failed' && (result.attempts >= MAX_ATTEMPTS || result.needsSignIn)) return false;
    if (result?.retryAt && at(result.retryAt) > now) return false;
    const account = accounts.find((a) => a.id === id);
    return Boolean(account) && !account!.needsSignIn && !account!.paused;
  });
}

/** How long to wait before trying an account again after its `attempts`-th try failed for a reason that may pass. */
export function retryDelayMs(attempts: number): number {
  return [60_000, 5 * 60_000, 20 * 60_000][Math.min(Math.max(attempts, 1), 3) - 1]!;
}

/** Whether any account of the post is waiting to be tried again. */
export const waitingToRetry = (post: SocialPost): boolean => post.accountIds.some((id) => post.results[id]?.retryAt && post.results[id]!.state !== 'done');

/** What a post's status is, given what became of each account. */
export function statusFromResults(post: Pick<SocialPost, 'accountIds' | 'results'>, accounts: SocialAccount[]): PostStatus {
  const results = post.accountIds.map((id): AccountResult | undefined => post.results[id]);
  const done = results.filter((r) => r?.state === 'done').length;
  const failed = results.filter((r) => r?.state === 'failed' && (r.attempts >= MAX_ATTEMPTS || r.needsSignIn || !r.retryAt)).length;
  const missing = post.accountIds.filter((id) => !accounts.some((a) => a.id === id)).length;
  if (done === post.accountIds.length && post.accountIds.length) return 'published';
  if (done + failed + missing >= post.accountIds.length) return done ? 'partly' : 'failed';
  return 'publishing';
}

// ---- Dates (what the person types is their own clock) ----------------------------------------------------

const two = (n: number) => String(n).padStart(2, '0');

/**
 * A time somebody wrote: "2026-11-03 09:30" is on the person's own clock; an ISO time with a zone ("…T09:30:00Z",
 * "…+01:00") is that exact moment. Anything else (no zone and no clock, a day that doesn't exist) is undefined.
 */
export function parseWhen(value: unknown): string | undefined {
  const given = String(value ?? '').trim();
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::00(?:\.0+)?)?$/.exec(given);
  if (local) return momentOf(local[1]!, local[2]!);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(given)) {
    const parsed = Date.parse(given);
    return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
  }
  return undefined;
}

export const TAG_COLORS = ['5E81F4', '2BB673', 'E5A526', 'E5484D', '9B6BF2', '14B8A6', 'EC6BA8', '8B93A7'];
export const nextTagColor = (tags: { length: number }) => TAG_COLORS[tags.length % TAG_COLORS.length]!;
export const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{6}$/i.test(value.replace(/^#/, ''));

/** A day on the person's clock as YYYY-MM-DD. */
export const dayKey = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** The moment at a day and time on the person's clock, as an ISO string (an exact moment). */
export function momentOf(day: string, time: string): string | undefined {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return undefined;
  const date = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), 0, 0);
  // new Date rolls 31 February over into March: refuse what isn't a real day or time.
  if (date.getFullYear() !== Number(d[1]) || date.getMonth() !== Number(d[2]) - 1 || date.getDate() !== Number(d[3]) || date.getHours() !== Number(t[1])) return undefined;
  return date.toISOString();
}

/** The day and time of a moment on the person's clock. */
export function partsOfMoment(iso: string): { day: string; time: string } {
  const date = new Date(iso);
  return { day: dayKey(date), time: `${two(date.getHours())}:${two(date.getMinutes())}` };
}

/** Moves a moment to another day, keeping its time of day. */
export function moveToDay(iso: string, day: string): string | undefined {
  return momentOf(day, partsOfMoment(iso).time);
}

/** The weeks of a month on the calendar, each starting on the person's first day of the week. */
export function monthWeeks(year: number, month: number): Date[][] {
  const first = startOfWeek(new Date(year, month, 1));
  const weeks: Date[][] = [];
  const cursor = new Date(first);
  for (let w = 0; w < 6; w += 1) {
    const week: Date[] = [];
    for (let d = 0; d < 7; d += 1) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
    // Stop at the week that ends the month rather than always drawing six.
    if (cursor.getMonth() !== month && cursor.getFullYear() * 12 + cursor.getMonth() > year * 12 + month) break;
  }
  return weeks;
}

/** The seven days of the week a date is in. */
export function weekOf(date: Date): Date[] {
  const first = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return d;
  });
}

/** When a post sits on the calendar: its time if it has one, else when it went out. */
export const calendarMoment = (post: SocialPost): string | undefined => post.scheduledAt ?? post.publishedAt;

/** Posts by the day they sit on, each day's earliest first. */
export function postsByDay(posts: SocialPost[]): Map<string, SocialPost[]> {
  const days = new Map<string, SocialPost[]>();
  for (const post of posts) {
    const when = calendarMoment(post);
    if (!when) continue;
    const key = dayKey(new Date(when));
    days.set(key, [...(days.get(key) ?? []), post]);
  }
  for (const list of days.values()) list.sort((a, b) => Date.parse(calendarMoment(a)!) - Date.parse(calendarMoment(b)!));
  return days;
}

// ---- Hashtags --------------------------------------------------------------------------------------------

/** Hashtags written any way (#a #b, a, b, one per line): the words alone, each once. Numbers alone aren't hashtags. */
export function parseHashtags(text: string): string[] {
  const tags = text
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, ''))
    .filter((t) => /^[\p{L}\p{N}_]{1,60}$/u.test(t) && /\D/.test(t));
  return [...new Set(tags)].slice(0, 30);
}

/** Hashtags as they go in a post: "#a #b". */
export const hashtagLine = (tags: string[]): string => tags.map((t) => '#' + t).join(' ');

// ---- Posting slots ---------------------------------------------------------------------------------------

/** The moments the slots fall on a day (on the person's clock), earliest first. */
export function slotsOn(slots: PostingSlot[], date: Date): string[] {
  return slots
    .filter((slot) => slot.day === date.getDay())
    .map((slot) => momentOf(dayKey(date), slot.time))
    .filter((iso): iso is string => Boolean(iso))
    .sort();
}

const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / 60_000);

/** Whether a scheduled post already sits at that moment on one of these accounts (any account when none are named). */
function slotTaken(posts: SocialPost[], iso: string, accountIds?: string[]): boolean {
  return posts.some(
    (p) => (p.status === 'scheduled' || p.status === 'publishing') && p.scheduledAt !== undefined && minuteOf(p.scheduledAt) === minuteOf(iso) && (!accountIds || p.accountIds.some((id) => accountIds.includes(id))),
  );
}

/**
 * The next slot that no scheduled post of these accounts already has, at least a minute from now, looking up to
 * `horizonDays` ahead. Undefined when there are no slots or all of them are taken.
 */
export function nextFreeSlot(slots: PostingSlot[], posts: SocialPost[], accountIds: string[], now: number, horizonDays = 120): string | undefined {
  if (!slots.length) return undefined;
  for (let i = 0; i <= horizonDays; i += 1) {
    const date = new Date(now);
    date.setDate(date.getDate() + i);
    for (const iso of slotsOn(slots, date)) {
      if (Date.parse(iso) <= now + 60_000) continue;
      if (!slotTaken(posts, iso, accountIds)) return iso;
    }
  }
  return undefined;
}

/** The slots on a day that nothing is scheduled at yet and that haven't passed: what the calendar offers. */
export const freeSlotsOn = (slots: PostingSlot[], posts: SocialPost[], date: Date, now: number): string[] => slotsOn(slots, date).filter((iso) => Date.parse(iso) > now && !slotTaken(posts, iso));

/** A new slot's id, and slots kept in week order. */
export const sortSlots = (slots: PostingSlot[]): PostingSlot[] => [...slots].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));

// ---- Making and changing posts ---------------------------------------------------------------------------

export function newPostFields(accountIds: string[], now: string, scheduledAt?: string): Pick<SocialPost, 'status' | 'createdAt' | 'updatedAt' | 'accountIds' | 'original' | 'versions' | 'tagIds' | 'results' | 'scheduledAt'> {
  return { status: 'draft', createdAt: now, updatedAt: now, accountIds, original: emptyVersion(), versions: {}, tagIds: [], results: {}, ...(scheduledAt ? { scheduledAt } : {}) };
}

/**
 * What a changed post keeps of what happened before: the accounts it is already on the network for stay done (they are
 * never posted to twice), the others start afresh, and accounts taken off the post are forgotten.
 */
export function keepDone(results: SocialPost['results'], accountIds: string[]): SocialPost['results'] {
  const kept: SocialPost['results'] = {};
  for (const id of accountIds) if (results[id]?.state === 'done') kept[id] = results[id]!;
  return kept;
}

/** Can the person still change what a post says? Not once it's going out or has gone. */
export const isEditable = (post: SocialPost): boolean => post.status === 'draft' || post.status === 'scheduled' || post.status === 'missed' || post.status === 'failed' || post.status === 'partly';

/** A copy to work on again: same words, accounts and tags, a draft with nothing done. */
export function duplicateOf(post: SocialPost, id: string, now: string): SocialPost {
  return {
    id,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    accountIds: [...post.accountIds],
    original: structuredCloneSafe(post.original),
    versions: structuredCloneSafe(post.versions),
    tagIds: [...post.tagIds],
    results: {},
    ...(post.note ? { note: post.note } : {}),
  };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The first line of a post for lists. */
export function headline(post: Pick<SocialPost, 'original'>, max = 140): string {
  const text = post.original.parts.map((p) => p.text).join(' ').replace(/\s+/g, ' ').trim();
  if (text) return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  const first = post.original.parts[0];
  if (first?.poll?.question) return `Poll: ${first.poll.question}`;
  if (post.original.parts.some((p) => p.documentId)) return 'Document';
  return post.original.parts.some((p) => p.mediaIds.length) ? 'Pictures' : 'Empty post';
}

/** Everything a post says, for searching. */
export function searchText(post: SocialPost): string {
  const parts = [post.original, ...Object.values(post.versions)].flatMap((v) => v.parts.map((p) => p.text));
  return parts.join('\n').toLowerCase();
}
