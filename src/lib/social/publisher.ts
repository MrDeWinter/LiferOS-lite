import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types';
import { isWebEdition } from '../edition';
import { useLeader } from '../leader';
import { PROVIDERS } from './providers';
import { documentTitleOf, documentTypeOf } from './documents';
import { handOverPictures, maybeSweepOutbox, removeHandedOver } from './outbox';
import { pictureWithin, toBase64 } from './pictures';
import { maybeCollectMetrics } from './metrics';
import { publishMessage, type PublishOutcome } from './relay';
import { LEASE_MS, MAX_ATTEMPTS, accountsToDo, isTooLate, readyToPublish, retryDelayMs, statusFromResults, tidy, versionFor } from './rules';
import { contextFor, resolveText, unknownVariables } from './variables';
import { changePost, ensureSocial, mediaBlob, socialDevice, storeOf, updateAccount } from './store';
import type { AccountResult, SocialAccount, SocialMedia, SocialPost } from './types';

/**
 * Social's publisher. A post goes out at its time from the sender's open LiferOS (like CRM campaigns: no server
 * queue), one window per person (the leader). It posts one message at a time per account and saves what is on the
 * network the moment each message is confirmed, so a retry or a second window carries on after it and never posts a
 * message twice. A rate limit or a network hiccup is tried again after a growing pause; a sign-in the network
 * refuses stops that account and says so. A post whose time came long ago while LiferOS was closed is not posted
 * by surprise: it becomes Missed and waits to be asked about (docs/social/behaviour-spec.md §1).
 */

/** This window, for the lease a post is held under while it is going out. */
const WINDOW = `win-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
/** The website's functions take about 6 MB a request. */
const WEB_PICTURE_BYTES = 1.2 * 1024 * 1024;
const TICK_MS = 20_000;

const nowIso = () => new Date(Date.now()).toISOString();
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

/** Holds the post for this window, or says it can't (another window has it, or it has gone). */
async function claim(personId: PersonId, id: string, manual: boolean): Promise<SocialPost | null> {
  const now = Date.now();
  const claimed = await changePost(personId, id, (post) => {
    if (post.status === 'published') return null;
    if (post.lease && Date.parse(post.lease.until) > now && post.lease.by !== WINDOW) return null;
    if (!manual && !readyToPublish({ ...post, lease: undefined }, now)) return null;
    // Trying again by hand begins afresh for the accounts that gave up; what is already on the network stays.
    const results = { ...post.results };
    if (manual) {
      for (const [accountId, result] of Object.entries(results)) {
        if (result.state !== 'done') results[accountId] = { ...result, state: 'waiting', attempts: 0, retryAt: undefined, error: undefined, needsSignIn: undefined };
      }
    }
    // Posting a post ahead of its time takes it off that time: the calendar then shows when it really went out.
    const early = manual && post.scheduledAt !== undefined && Date.parse(post.scheduledAt) > now;
    return { ...post, results, status: 'publishing', request: undefined, ...(early ? { scheduledAt: undefined } : {}), lease: { by: WINDOW, until: later(LEASE_MS) }, updatedAt: nowIso() };
  });
  return claimed?.lease?.by === WINDOW && claimed.status === 'publishing' ? claimed : null;
}

/** Changes one account's result on the stored post, and keeps the lease alive. */
const record = (personId: PersonId, id: string, accountId: string, make: (current: AccountResult | undefined) => AccountResult) =>
  changePost(personId, id, (post) => ({ ...post, results: { ...post.results, [accountId]: make(post.results[accountId]) }, lease: post.lease?.by === WINDOW ? { by: WINDOW, until: later(LEASE_MS) } : post.lease, updatedAt: nowIso() }));

/** The picture as this network will take it (made smaller, or into a JPEG, where it has to be). */
const fittedPicture = async (personId: PersonId, id: string, account: SocialAccount) => {
  const blob = await mediaBlob(personId, id);
  if (!blob) throw new Error('A picture on this post is no longer in the library.');
  const info = PROVIDERS[account.provider];
  // A network that fetches pictures itself gets them as JPEGs through the online outbox, not through the relay.
  if (info.pictureUrls) return pictureWithin(blob, info.maxImageBytes, ['image/jpeg'], info.maxPictureSide);
  return pictureWithin(blob, Math.min(info.maxImageBytes, isWebEdition ? WEB_PICTURE_BYTES : Infinity), info.imageTypes);
};

const pictureFrom = async (personId: PersonId, id: string, meta: SocialMedia | undefined, account: SocialAccount) => {
  const fitted = await fittedPicture(personId, id, account);
  return { type: fitted.type, data: await toBase64(fitted.blob), alt: meta?.alt };
};

const documentFrom = async (personId: PersonId, id: string, meta: SocialMedia | undefined) => {
  const blob = await mediaBlob(personId, id);
  if (!blob || !meta) throw new Error('The document on this post is no longer in the library.');
  const type = documentTypeOf({ name: meta.name, type: meta.type });
  if (!type) throw new Error(`“${meta.name}” isn’t a PDF, Word or PowerPoint file.`);
  return { type, data: await toBase64(blob), title: meta.alt?.trim() || documentTitleOf(meta.name) };
};

/** Sends the rest of one account's messages. Never throws: what happened is written on the post. */
async function sendToAccount(personId: PersonId, post: SocialPost, given: SocialAccount): Promise<void> {
  let account = given;
  const media = new Map(storeOf(personId).data.media.map((m) => [m.id, m]));
  const version = tidy(versionFor(post, account.id));
  // Variables are filled in for this account, as of the time the post was to go out.
  const context = contextFor(socialDevice(personId).prefs.variables, post.scheduledAt);
  let result: AccountResult = post.results[account.id] ?? { state: 'waiting', posted: [], attempts: 0 };
  const startedAt = result.startedAt ?? nowIso();
  // A first try that began and never finished (this window closed): its message may be on the network already.
  const resumed = Boolean(result.startedAt);
  if (!result.startedAt) {
    result = { ...result, startedAt };
    await record(personId, post.id, account.id, (c) => ({ ...(c ?? result), startedAt }));
  }

  for (let i = result.posted.length; i < version.parts.length; i += 1) {
    const part = version.parts[i]!;
    let outcome: PublishOutcome;
    // Pictures waiting in the online outbox for a network that fetches them itself: taken down once the try is over.
    let waiting: string[] = [];
    try {
      // A variable nobody knows is never posted as it stands.
      const unknown = unknownVariables(part.text, context.custom);
      if (unknown.length) throw new Error(`“{{${unknown[0]}}}” isn’t a variable, so the post wasn’t sent. Fix it in the post, or add it in Social → Library.`);
      const pictures = [];
      let pictureUrls: string[] | undefined;
      if (PROVIDERS[account.provider].pictureUrls) {
        const fitted = [];
        for (const id of part.mediaIds) fitted.push((await fittedPicture(personId, id, account)).blob);
        const handed = await handOverPictures(fitted);
        waiting = handed.paths;
        pictureUrls = handed.urls;
      } else for (const id of part.mediaIds) pictures.push(await pictureFrom(personId, id, media.get(id), account));
      outcome = await publishMessage(account, {
        text: resolveText(part.text, account, context),
        pictures,
        ...(pictureUrls ? { pictureUrls } : {}),
        ...(part.poll ? { poll: part.poll } : {}),
        ...(part.documentId ? { document: await documentFrom(personId, part.documentId, media.get(part.documentId)) } : {}),
        ...(i > 0 ? { replyTo: { parent: result.posted[i - 1]!, root: result.posted[0]! } } : {}),
        key: `${post.id}:${account.id}:${i}`,
        createdAt: new Date(Date.parse(startedAt) + i).toISOString(),
        recheck: resumed || result.attempts > 0,
      });
    } catch (error) {
      outcome = { ok: false, kind: 'rejected', message: error instanceof Error ? error.message : String(error) };
    }

    if (waiting.length) await removeHandedOver(waiting);

    // A sign-in the relay renewed on the way (X's refresh tokens work once) is kept before anything else is done.
    if (outcome.renewedSecret) {
      updateAccount(personId, account.id, { secret: outcome.renewedSecret });
      account = { ...account, secret: outcome.renewedSecret };
    }

    if (outcome.ok) {
      const posted = [...result.posted, outcome.posted];
      result = { ...result, posted, state: posted.length === version.parts.length ? 'done' : 'waiting', error: undefined, retryAt: undefined, at: nowIso() };
      await record(personId, post.id, account.id, () => result);
      continue;
    }

    const attempts = result.attempts + 1;
    if (outcome.kind === 'sign-in') {
      result = { ...result, state: 'failed', attempts, error: outcome.message, needsSignIn: true, retryAt: undefined, at: nowIso() };
      updateAccount(personId, account.id, { needsSignIn: true });
    } else if (outcome.kind === 'rejected') {
      result = { ...result, state: 'failed', attempts: MAX_ATTEMPTS, error: outcome.message, retryAt: undefined, at: nowIso() };
    } else if (attempts >= MAX_ATTEMPTS) {
      result = { ...result, state: 'failed', attempts, error: `${outcome.message} LiferOS tried ${MAX_ATTEMPTS} times.`, retryAt: undefined, at: nowIso() };
    } else {
      const wait = Math.max(retryDelayMs(attempts), (outcome.kind === 'rate-limit' ? (outcome.retryAfter ?? 0) : 0) * 1000);
      result = { ...result, state: 'waiting', attempts, error: outcome.message, retryAt: later(wait), at: nowIso() };
    }
    await record(personId, post.id, account.id, () => result);
    return;
  }
}

/**
 * Posts a post now, or carries on with it: its accounts that aren't done and aren't waiting out a pause. `manual` is the
 * person asking (Post now, Try again): it also takes a draft, a failed or a missed post, and starts failed accounts afresh.
 */
export async function publishPost(personId: PersonId, id: string, options: { manual?: boolean } = {}): Promise<SocialPost | null> {
  await ensureSocial(personId);
  const held = await claim(personId, id, Boolean(options.manual));
  if (!held) return null;
  const accounts = socialDevice(personId).accounts;
  try {
    for (const accountId of accountsToDo(held, Date.now(), accounts)) {
      const account = accounts.find((a) => a.id === accountId);
      const fresh = storeOf(personId).data.posts.find((p) => p.id === id) ?? held;
      if (account) await sendToAccount(personId, fresh, socialDevice(personId).accounts.find((a) => a.id === accountId) ?? account);
    }
  } finally {
    await changePost(personId, id, (post) => {
      const status = statusFromResults(post, socialDevice(personId).accounts);
      const anyDone = post.accountIds.some((a) => post.results[a]?.state === 'done');
      return { ...post, status, lease: undefined, ...(anyDone && status !== 'publishing' && !post.publishedAt ? { publishedAt: nowIso() } : {}), updatedAt: nowIso() };
    });
  }
  return storeOf(personId).data.posts.find((p) => p.id === id) ?? null;
}

/** What one pass of the schedule does: marks the posts that are too late as Missed, and posts the ones that are due. */
export async function runSchedule(personId: PersonId): Promise<void> {
  const data = await ensureSocial(personId);
  if (data.status !== 'ready') return;
  void maybeSweepOutbox();
  const now = Date.now();
  for (const post of data.posts) {
    if (isTooLate(post, now)) await changePost(personId, post.id, (p) => (isTooLate(p, Date.now()) ? { ...p, status: 'missed', updatedAt: nowIso() } : null));
  }
  const accounts = socialDevice(personId).accounts;
  for (const post of storeOf(personId).data.posts) {
    if (!readyToPublish(post, Date.now())) continue;
    if (!accountsToDo(post, Date.now(), accounts).length) continue;
    await publishPost(personId, post.id);
  }
}

/** Mounted once in the app: the schedule, run by one window per person while LiferOS is open. */
export function useSocialPublisher(personId: PersonId, enabled: boolean): void {
  const leader = useLeader(`liferos-social-publisher-${personId}`);
  const busy = useRef(false);
  useEffect(() => {
    if (!enabled || !leader) return;
    const tick = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        await runSchedule(personId);
      } catch (error) {
        console.warn('[social] the schedule couldn’t run:', error);
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), TICK_MS);
    // The reports' numbers: asked a little after LiferOS opens, then whenever six hours have passed.
    const asking = () => void maybeCollectMetrics(personId).catch((error) => console.warn('[social] the reports’ numbers couldn’t be asked for:', error));
    const first = window.setTimeout(asking, 20_000);
    const metrics = window.setInterval(asking, 30 * 60_000);
    const back = () => document.visibilityState === 'visible' && void tick();
    document.addEventListener('visibilitychange', back);
    // A post scheduled or changed in any window is looked at at once.
    const store = storeOf(personId);
    const stop = store.subscribe(() => void tick());
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(first);
      window.clearInterval(metrics);
      document.removeEventListener('visibilitychange', back);
      stop();
    };
  }, [enabled, leader, personId]);
}
