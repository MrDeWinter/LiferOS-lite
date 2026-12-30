import type { PersonId } from '../../types';
import { fetchMetrics, SocialProblem } from './relay';
import { KEEP_DAYS } from './reports';
import { dayKey } from './rules';
import { ensureSocial, removeAudience, removeStats, saveAudience, saveStats, socialDevice, storeOf, updateAccount } from './store';
import type { AudiencePoint, PostStats } from './types';

/**
 * Asks each account's network for its numbers (followers, and what people did with the posts LiferOS made) and keeps
 * them for Social's reports. Runs while LiferOS is open, at most every six hours, from the window that runs the
 * schedule; Reports has a button for now. Only accounts that are signed in and not paused are asked, and only about
 * posts from the last 30 days. Numbers older than 95 days are dropped.
 */

const EVERY_MS = 6 * 60 * 60 * 1000;
const RECENT_DAYS = 30;
const key = (personId: PersonId) => `liferos.social.metrics.v1.${personId}`;

function lastAsked(personId: PersonId): number {
  try {
    return Number(localStorage.getItem(key(personId))) || 0;
  } catch {
    return 0;
  }
}

function markAsked(personId: PersonId, at: number) {
  try {
    localStorage.setItem(key(personId), String(at));
  } catch {
    // storage blocked: asked again next time
  }
}

export const metricsAskedAt = (personId: PersonId): number | null => lastAsked(personId) || null;

export interface MetricsOutcome {
  asked: number;
  problems: { account: string; message: string }[];
}

/** Asks every account that can be asked, and saves what they say. Never throws: what went wrong is in the answer. */
export async function collectMetrics(personId: PersonId): Promise<MetricsOutcome> {
  const data = await ensureSocial(personId);
  const now = Date.now();
  const today = dayKey(new Date(now));
  const since = now - RECENT_DAYS * 86_400_000;
  const outcome: MetricsOutcome = { asked: 0, problems: [] };
  const audience: AudiencePoint[] = [];
  const stats: PostStats[] = [];

  for (const account of socialDevice(personId).accounts) {
    if (account.needsSignIn || account.paused) continue;
    // The messages this account put out recently: each post's first message is the post.
    const mine = data.posts.filter((p) => p.results[account.id]?.state === 'done' && p.publishedAt && Date.parse(p.publishedAt) >= since);
    const ids = mine.flatMap((p) => (p.results[account.id]!.posted[0] ? [p.results[account.id]!.posted[0]!.id] : []));
    try {
      const got = await fetchMetrics(account, ids);
      outcome.asked += 1;
      if (got.renewedSecret) updateAccount(personId, account.id, { secret: got.renewedSecret });
      // A network that doesn't say (LinkedIn) leaves the followers out of the report rather than showing a made-up zero.
      if (got.followers !== null) audience.push({ id: `${account.id}:${today}`, accountId: account.id, day: today, followers: got.followers, ...(got.following !== null ? { following: got.following } : {}), ...(got.posts !== null ? { posts: got.posts } : {}) });
      for (const post of mine) {
        const posted = post.results[account.id]!.posted[0];
        const got1 = posted && got.stats[posted.id];
        if (got1) stats.push({ id: `${account.id}:${post.id}`, accountId: account.id, postId: post.id, ...got1, at: new Date(now).toISOString() });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      outcome.problems.push({ account: account.name, message });
      if (error instanceof SocialProblem && error.renewedSecret) updateAccount(personId, account.id, { secret: error.renewedSecret });
      // A network that no longer takes the sign-in says so here too.
      if (error instanceof SocialProblem && error.status === 401) updateAccount(personId, account.id, { needsSignIn: true });
    }
  }

  await saveAudience(personId, audience);
  await saveStats(personId, stats);
  // What a report never looks at is let go.
  const cutoff = dayKey(new Date(now - KEEP_DAYS * 86_400_000));
  const store = storeOf(personId).data;
  await removeAudience(personId, store.audience.filter((p) => p.day < cutoff).map((p) => p.id));
  await removeStats(personId, store.stats.filter((s) => s.at.slice(0, 10) < cutoff).map((s) => s.id));
  if (outcome.asked > 0) markAsked(personId, now);
  return outcome;
}

/** Asks only when it is time (the schedule's window calls this now and then). */
export async function maybeCollectMetrics(personId: PersonId): Promise<void> {
  if (Date.now() - lastAsked(personId) < EVERY_MS) return;
  if (!socialDevice(personId).accounts.some((a) => !a.needsSignIn && !a.paused)) return;
  await collectMetrics(personId);
}
