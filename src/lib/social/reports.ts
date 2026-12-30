import { dayKey } from './rules';
import type { AudiencePoint, PostStats, SocialAccount, SocialPost } from './types';

/**
 * Social's reports, worked out from what LiferOS asked the networks and saved: followers by day, and what people did
 * with the posts LiferOS made. Plain functions; the screen only draws them. Numbers are the network's, as of the
 * last time LiferOS asked while it was open, and the report says so.
 */

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

/** Old numbers are dropped after this many days, as a report never looks further back. */
export const KEEP_DAYS = 95;

export interface AudienceSeries {
  accountId: string;
  /** One value per day of the period; null before LiferOS first asked. A day it didn't ask repeats the last one it knew. */
  values: (number | null)[];
  /** Whether the day's number was asked that day (false: repeated from an earlier day). */
  measured: boolean[];
}

/** The days of the period ending on `today`, oldest first, as YYYY-MM-DD. */
export function daysOf(period: number, today: Date): string[] {
  return Array.from({ length: period }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (period - 1 - i));
    return dayKey(d);
  });
}

export function audienceSeries(points: AudiencePoint[], accountIds: string[], period: number, today: Date): { days: string[]; series: AudienceSeries[] } {
  const days = daysOf(period, today);
  const series = accountIds.map((accountId) => {
    const mine = points.filter((p) => p.accountId === accountId).sort((a, b) => a.day.localeCompare(b.day));
    // What it was on the first day of the period, if LiferOS had asked before then.
    let last: number | null = [...mine].reverse().find((p) => p.day < days[0]!)?.followers ?? null;
    const values: (number | null)[] = [];
    const measured: boolean[] = [];
    for (const day of days) {
      const point = mine.find((p) => p.day === day);
      if (point) last = point.followers;
      values.push(last);
      measured.push(Boolean(point));
    }
    return { accountId, values, measured };
  });
  return { days, series };
}

/** The newest number and how it changed over the period, for one account's series. */
export function followerChange(values: (number | null)[]): { now: number; change: number } | null {
  const known = values.filter((v): v is number => v !== null);
  if (!known.length) return null;
  return { now: known[known.length - 1]!, change: known[known.length - 1]! - known[0]! };
}

export const engagementOf = (stats: Pick<PostStats, 'likes' | 'reposts' | 'replies'>) => stats.likes + stats.reposts + stats.replies;

export interface PostRow {
  post: SocialPost;
  account: SocialAccount | undefined;
  stats: PostStats;
  total: number;
  at: string;
}

/** The posts that went out in the period with what people did with them, best first. */
export function postRows(posts: SocialPost[], stats: PostStats[], accounts: SocialAccount[], period: number, today: Date, accountId?: string): PostRow[] {
  const since = daysOf(period, today)[0]!;
  const rows: PostRow[] = [];
  for (const stat of stats) {
    if (accountId && stat.accountId !== accountId) continue;
    const post = posts.find((p) => p.id === stat.postId);
    const at = post?.publishedAt ?? post?.scheduledAt;
    if (!post || !at || dayKey(new Date(at)) < since) continue;
    rows.push({ post, account: accounts.find((a) => a.id === stat.accountId), stats: stat, total: engagementOf(stat), at });
  }
  return rows.sort((a, b) => b.total - a.total || b.at.localeCompare(a.at));
}

/** How many posts went out in the period, by the day they went out (every post that was posted, with or without numbers). */
export function postedIn(posts: SocialPost[], period: number, today: Date, accountId?: string): number {
  const since = daysOf(period, today)[0]!;
  return posts.filter((p) => (p.status === 'published' || p.status === 'partly') && p.publishedAt && dayKey(new Date(p.publishedAt)) >= since && (!accountId || p.results[accountId]?.state === 'done')).length;
}

const PARTS_OF_DAY = [
  { id: 'night', label: 'at night', from: 0, to: 5 },
  { id: 'morning', label: 'in the morning', from: 5, to: 11 },
  { id: 'midday', label: 'around midday', from: 11, to: 14 },
  { id: 'afternoon', label: 'in the afternoon', from: 14, to: 18 },
  { id: 'evening', label: 'in the evening', from: 18, to: 24 },
] as const;

/** At least this many posts with numbers before anything is said about when they do best: fewer is chance. */
export const ENOUGH_POSTS = 8;

const average = (rows: PostRow[]) => rows.reduce((n, r) => n + r.total, 0) / rows.length;

/**
 * When posts did best, in a sentence or two, from the posts' own numbers; nothing until there are enough of them to mean
 * anything. Each part (a weekday, a part of the day) needs at least two posts to be named.
 */
export function bestTimes(rows: PostRow[], weekdayName: (day: number) => string): { sentences: string[]; enough: boolean } {
  if (rows.length < ENOUGH_POSTS) return { sentences: [], enough: false };
  const sentences: string[] = [];
  const byDay = new Map<number, PostRow[]>();
  const byPart = new Map<string, PostRow[]>();
  for (const row of rows) {
    const when = new Date(row.at);
    byDay.set(when.getDay(), [...(byDay.get(when.getDay()) ?? []), row]);
    const part = PARTS_OF_DAY.find((p) => when.getHours() >= p.from && when.getHours() < p.to)!;
    byPart.set(part.id, [...(byPart.get(part.id) ?? []), row]);
  }
  const overall = average(rows);
  const bestDay = [...byDay.entries()].filter(([, r]) => r.length >= 2).sort((a, b) => average(b[1]) - average(a[1]))[0];
  if (bestDay && average(bestDay[1]) > overall) sentences.push(`Posts on ${weekdayName(bestDay[0])} got the most: ${average(bestDay[1]).toFixed(1)} likes, reposts and replies on average, against ${overall.toFixed(1)} for all posts.`);
  const bestPart = [...byPart.entries()].filter(([, r]) => r.length >= 2).sort((a, b) => average(b[1]) - average(a[1]))[0];
  if (bestPart && average(bestPart[1]) > overall) sentences.push(`Posts ${PARTS_OF_DAY.find((p) => p.id === bestPart[0])!.label} did best (${average(bestPart[1]).toFixed(1)} on average).`);
  return { sentences, enough: true };
}
