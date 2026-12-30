import type { Application, CrmActivity, CrmSpace, JobProfile } from '../../types/crm';
import type { BarItem, RangeId, TrendPoint } from '../crm/dashboard';
import { RANGES } from '../crm/dashboard';
import { statusesOf } from '../crm/schema';
import { skillLabel } from './freehire';
import { dateLocale, daysIntoWeek } from '../region';

/**
 * The numbers behind a job search's Insights (career-ops' "patterns"): how
 * far applications get, how many hear back and how fast, why they end, which
 * sources work, and which skills employers keep asking for that the profile
 * doesn't list. Everything follows the applications sent in the chosen period.
 */

export interface JobInsights {
  applied: number;
  heardBack: number;
  /** 0–100, or null before anything was sent. */
  replyRate: number | null;
  interviewed: number;
  offers: number;
  openNow: number;
  upcomingInterviews: number;
  /** Median days from applying to the first answer, or null when there are none yet. */
  typicalWait: number | null;
  funnel: BarItem[];
  endReasons: BarItem[];
  sources: BarItem[];
  missingSkills: BarItem[];
  trend: TrendPoint[];
}

const DAY = 86_400_000;
const LATER = ['interviewing', 'offer', 'accepted', 'declined'];
const dayTime = (day: string | undefined) => (day ? new Date(`${day.slice(0, 10)}T12:00:00`).getTime() : NaN);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.]+/g, '-').replace(/^-+|-+$/g, '');

export function computeJobInsights({ space, applications, activities, profile, range, today = new Date() }: { space: CrmSpace; applications: Application[]; activities: CrmActivity[]; profile: JobProfile; range: RangeId; today?: Date }): JobInsights {
  const days = RANGES.find((r) => r.id === range)?.days ?? null;
  const from = days === null ? -Infinity : today.getTime() - days * DAY;
  const inRange = (t: number) => Number.isFinite(t) && t >= from && t <= today.getTime() + DAY;
  const outcome = (a: Application) => statusesOf(space, 'application').find((s) => s.id === a.status)?.outcome ?? 'open';

  const sent = applications.filter((a) => a.appliedAt && inRange(dayTime(a.appliedAt)));
  const heard = sent.filter((a) => LATER.includes(a.status) || (a.status === 'rejected' && a.lostReason !== 'No reply') || (a.interviews?.length ?? 0) > 0);
  const interviewed = sent.filter((a) => (a.interviews?.length ?? 0) > 0 || LATER.includes(a.status));
  const offered = sent.filter((a) => ['offer', 'accepted', 'declined'].includes(a.status) || Boolean(a.offer?.salary));
  const accepted = sent.filter((a) => a.status === 'accepted');

  // How long the first answer took: from the day applied to the first stage change away from Applied.
  const appliedLabel = statusesOf(space, 'application').find((s) => s.id === 'applied')?.label ?? 'Applied';
  const waits: number[] = [];
  for (const a of heard) {
    const first = activities
      .filter((act) => act.recordId === a.id && act.kind === 'changed' && act.changes?.some((c) => c.field === 'status' && c.from === appliedLabel))
      .sort((x, y) => x.at.localeCompare(y.at))[0];
    if (first) waits.push(Math.max(0, Math.round((new Date(first.at).getTime() - dayTime(a.appliedAt)) / DAY)));
  }
  waits.sort((x, y) => x - y);

  const funnel: BarItem[] = [
    { key: 'applied', label: 'Applied', value: sent.length },
    { key: 'heard', label: 'Heard back', value: heard.length },
    { key: 'interviewed', label: 'Interviewed', value: interviewed.length },
    { key: 'offer', label: 'Got an offer', value: offered.length },
    { key: 'accepted', label: 'Accepted', value: accepted.length },
  ];

  const count = (list: string[]) => {
    const map = new Map<string, number>();
    list.forEach((v) => map.set(v, (map.get(v) ?? 0) + 1));
    return [...map.entries()].map(([label, value]) => ({ key: label, label, value })).sort((a, b) => b.value - a.value);
  };

  const ended = applications.filter((a) => outcome(a) === 'lost' && a.closedAt && inRange(new Date(a.closedAt).getTime()));
  const endReasons = count(ended.map((a) => a.lostReason || 'No reason given'));

  // Sources: how many were sent from each, and how many of those reached an interview.
  const sources = count(sent.map((a) => a.source || 'Not recorded')).map((s) => ({
    ...s,
    count: sent.filter((a) => (a.source || 'Not recorded') === s.key && interviewed.includes(a)).length,
  }));

  // Skills asked for by the jobs you took seriously (saved or further), that your profile doesn't list.
  const mine = profile.skills.map(slug);
  const serious = applications.filter((a) => a.status !== 'suggested' && inRange(new Date(a.createdAt).getTime()));
  const missing = serious.flatMap((a) => (a.skills ?? []).map(slug).filter((s) => s && !mine.some((m) => m === s || s.startsWith(`${m}-`) || s.endsWith(`-${m}`))));
  const missingSkills = count(missing)
    .filter((s) => s.value >= 2 || serious.length < 4)
    .slice(0, 8)
    .map((s) => ({ ...s, label: skillLabel(s.key) }));

  // Weekly for short periods, monthly for long ones.
  const weekly = days !== null && days <= 90;
  const firstTime = days !== null ? from : Math.min(today.getTime(), ...applications.map((a) => new Date(a.createdAt).getTime()));
  const buckets: { start: Date; end: Date }[] = [];
  if (weekly) {
    const start = new Date(firstTime);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - daysIntoWeek(start));
    for (let s = start; s.getTime() <= today.getTime(); s = new Date(s.getTime() + 7 * DAY)) buckets.push({ start: s, end: new Date(s.getTime() + 7 * DAY) });
  } else {
    const first = new Date(firstTime);
    for (let s = new Date(first.getFullYear(), first.getMonth(), 1); s.getTime() <= today.getTime(); s = new Date(s.getFullYear(), s.getMonth() + 1, 1)) {
      buckets.push({ start: s, end: new Date(s.getFullYear(), s.getMonth() + 1, 1) });
    }
  }
  const within = (t: number, b: { start: Date; end: Date }) => Number.isFinite(t) && t >= b.start.getTime() && t < b.end.getTime();
  const rounds = applications.flatMap((a) => (a.interviews ?? []).map((r) => (r.at ? new Date(r.at).getTime() : NaN)));
  const label = (d: Date) => d.toLocaleDateString(dateLocale(), weekly ? { day: 'numeric', month: 'short' } : d.getFullYear() === today.getFullYear() ? { month: 'short' } : { month: 'short', year: 'numeric' });
  const trend: TrendPoint[] = buckets.slice(-26).map((b) => ({
    start: b.start.toISOString().slice(0, 10),
    label: label(b.start),
    // The chart's three series: jobs saved, applications sent, interviews held.
    leads: applications.filter((a) => a.status !== 'suggested' && within(new Date(a.createdAt).getTime(), b)).length,
    deals: applications.filter((a) => within(dayTime(a.appliedAt), b)).length,
    won: rounds.filter((t) => within(t, b)).length,
  }));

  const soon = today.getTime() + 14 * DAY;
  return {
    applied: sent.length,
    heardBack: heard.length,
    replyRate: sent.length ? Math.round((heard.length / sent.length) * 100) : null,
    interviewed: interviewed.length,
    offers: offered.length,
    openNow: applications.filter((a) => outcome(a) === 'open' && a.status !== 'suggested').length,
    upcomingInterviews: rounds.filter((t) => Number.isFinite(t) && t >= today.getTime() && t <= soon).length,
    typicalWait: waits.length ? waits[Math.floor(waits.length / 2)] : null,
    funnel,
    endReasons,
    sources,
    missingSkills,
    trend,
  };
}
