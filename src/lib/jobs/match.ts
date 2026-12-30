import type { DealBreakerRule, JobProfile, Money } from '../../types/crm';
import { formatMoney } from '../crm/format';
import { REGIONS, countryName, regionOfCountry, skillLabel, type FreehireJob } from './freehire';

/**
 * A quick, free match between a posting and someone's job-search profile:
 * rules only, no AI (the Career coach in The Business does the full
 * evaluation). Every point comes with a reason in plain words, so the number
 * is never a mystery.
 *
 * Weights: skills 40, role title 25, place and way of working 15, level 10,
 * pay 10. Old or always-open postings lose a little; a deal-breaker caps the
 * match at 15.
 */

export interface MatchResult {
  /** 0–100. */
  score: number;
  /** Reasons, most important first. */
  notes: string[];
  matchedSkills: string[];
  missingSkills: string[];
  dealBreaker?: string;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9+#.]+/g, '-')
    .replace(/^-+|-+$/g, '');

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length > 2 && !['and', 'the', 'for', 'senior', 'junior', 'lead', 'head'].includes(w));

/** Whether two skill names mean the same thing ("salesforce" and "salesforce-crm"). */
function sameSkill(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 3 && (long.startsWith(`${short}-`) || long.endsWith(`-${short}`));
}

const SENIORITY_ORDER = ['intern', 'junior', 'middle', 'senior', 'lead', 'staff', 'principal', 'c_level'];
const PER_YEAR: Record<string, number> = { year: 1, month: 12, day: 220, hour: 1760 };

export function yearly(amount: number | undefined, period: string | undefined): number | undefined {
  if (amount === undefined) return undefined;
  return amount * (PER_YEAR[period ?? 'year'] ?? 1);
}

export function salaryText(job: FreehireJob): string | undefined {
  const e = job.enrichment;
  if (!e?.salary_currency || (e.salary_min === undefined && e.salary_max === undefined)) return undefined;
  const money = (n: number) => formatMoney({ amount: n, currency: e.salary_currency! });
  const range = e.salary_min !== undefined && e.salary_max !== undefined && e.salary_max !== e.salary_min ? `${money(e.salary_min)}–${money(e.salary_max)}` : money((e.salary_max ?? e.salary_min)!);
  const per = { year: 'a year', month: 'a month', day: 'a day', hour: 'an hour' }[e.salary_period ?? 'year'] ?? '';
  return `${range} ${per}`.trim();
}

export function matchJob(job: FreehireJob, profile: JobProfile, text = ''): MatchResult {
  const notes: string[] = [];
  const haystack = `${job.title}\n${text}`.toLowerCase();

  // Skills (40): the ones on the profile, plus the ones found in the CVs.
  const fromProfile = profile.skills.map(slug).filter(Boolean);
  const fromCvs = profile.cvs.flatMap((cv) => cv.skills ?? []).filter((s) => !fromProfile.includes(s));
  const mine = [...fromProfile, ...fromCvs];
  const roles = profile.targetRoles.map(slug).filter(Boolean);
  // freehire tags an account executive posting with the skill "account-executive": that's the role you want, not a gap.
  const asked = (job.skills ?? []).map(slug).filter((s) => !roles.some((r) => sameSkill(r, s)));
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  let skillPart = 0.5;
  if (asked.length && mine.length) {
    for (const s of asked) (mine.some((m) => sameSkill(m, s)) ? matchedSkills : missingSkills).push(s);
    // Your skills the description mentions, beyond its tagged list, count for half.
    const alsoNamed = profile.skills.filter((s) => !matchedSkills.includes(slug(s)) && haystack.includes(s.toLowerCase()));
    // Postings list up to a dozen skills; nobody needs all of them.
    skillPart = Math.min(1, (matchedSkills.length + alsoNamed.length * 0.5) / Math.min(asked.length, 6));
    const viaCv = matchedSkills.filter((s) => fromCvs.some((c) => sameSkill(c, s)) && !fromProfile.some((p) => sameSkill(p, s))).length;
    notes.push(`Has ${matchedSkills.length} of the ${asked.length} skill${asked.length === 1 ? '' : 's'} it asks for${viaCv ? ` (${viaCv} found in your CV)` : ''}`);
    if (alsoNamed.length) notes.push(`Also mentions ${alsoNamed.slice(0, 4).join(', ')}`);
    if (missingSkills.length) notes.push(`Asks for skills you haven’t listed: ${missingSkills.slice(0, 4).map(skillLabel).join(', ')}${missingSkills.length > 4 ? '…' : ''}`);
  } else if (mine.length) {
    const found = profile.skills.filter((s) => haystack.includes(s.toLowerCase()));
    matchedSkills.push(...found.map(slug));
    skillPart = Math.min(1, found.length / 3);
    notes.push(found.length ? `Mentions ${found.slice(0, 4).join(', ')}` : 'Doesn’t mention your skills');
  }

  // Role title (25).
  let titlePart = 0.5;
  if (profile.targetRoles.length) {
    const title = new Set(words(job.title));
    const best = profile.targetRoles
      .map((role) => {
        const want = words(role);
        return { role, share: want.length ? want.filter((w) => title.has(w)).length / want.length : 0 };
      })
      .sort((a, b) => b.share - a.share)[0];
    titlePart = best.share;
    if (best.share === 1) notes.unshift(`The title matches “${best.role}”`);
    else if (best.share > 0) notes.push(`The title is close to “${best.role}”`);
    else notes.push('The title isn’t one of the roles you’re looking for');
  }

  // Place and way of working (15).
  const parts: number[] = [];
  if (profile.workModes.length && job.work_mode) {
    const ok = profile.workModes.includes(job.work_mode);
    parts.push(ok ? 1 : 0);
    const mode = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On site' }[job.work_mode];
    notes.push(ok ? `${mode}, as you prefer` : `${mode}, which isn’t how you want to work`);
  }
  const regions = profile.regions ?? [];
  if ((profile.countries.length || regions.length) && (job.countries?.length || job.regions?.length)) {
    const ok =
      (job.countries ?? []).some((c) => profile.countries.includes(c)) ||
      (job.regions ?? []).some((r) => regions.includes(r)) ||
      (regions.length > 0 && (job.regions ?? []).includes('global'));
    parts.push(ok ? 1 : job.work_mode === 'remote' ? 0.6 : 0);
    if (!ok) notes.push(`Based in ${job.location || (job.countries ?? []).map(countryName).join(', ')}, outside the places you chose`);
  }
  const placePart = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0.5;

  // Level (10).
  let levelPart = 0.6;
  const level = job.enrichment?.seniority;
  if (profile.seniority.length && level) {
    const distance = Math.min(...profile.seniority.map((s) => Math.abs(SENIORITY_ORDER.indexOf(s) - SENIORITY_ORDER.indexOf(level))));
    levelPart = distance === 0 ? 1 : distance === 1 ? 0.5 : 0;
    if (distance > 1) notes.push(`Aimed at a different level (${level.replace('_', ' ')})`);
  }

  // Pay (10). Different currencies aren't converted, so they aren't compared.
  let payPart = 0.5;
  const pay = salaryText(job);
  const min: Money | undefined = profile.minSalary;
  const e = job.enrichment;
  if (pay && min && e?.salary_currency) {
    if (e.salary_currency === min.currency) {
      const top = yearly(e.salary_max ?? e.salary_min, e.salary_period) ?? 0;
      payPart = top >= min.amount ? 1 : Math.max(0, top / min.amount - 0.3);
      notes.push(top >= min.amount ? `Pays ${pay}, within reach of your minimum` : `Pays ${pay}, below your minimum`);
    } else {
      notes.push(`Pays ${pay} (a different currency, so not compared)`);
    }
  } else if (pay) {
    notes.push(`Pays ${pay}`);
  } else {
    notes.push('Pay isn’t stated');
  }

  let score = Math.round(skillPart * 40 + titlePart * 25 + placePart * 15 + levelPart * 10 + payPart * 10);

  const reality = job.reality?.class;
  if (reality === 'stale') {
    score -= 8;
    notes.push(`An older posting${job.reality?.age_days ? ` (listed ${job.reality.age_days} days)` : ''}: it may already be filled`);
  } else if (reality === 'likely-evergreen') {
    score -= 12;
    notes.push('Looks like an always-open ad rather than a real opening');
  }

  const word = profile.dealBreakers.find((d) => d.trim() && haystack.includes(d.trim().toLowerCase()));
  const rule = brokenRule(job, profile);
  const dealBreaker = rule ? DEAL_BREAKER_RULES.find((r) => r.value === rule)!.short : word;
  if (rule) {
    score = Math.min(score, 15);
    notes.unshift(`${ruleReason(rule, job, profile)}, one of your deal-breakers`);
  } else if (word) {
    score = Math.min(score, 15);
    notes.unshift(`Mentions “${word}”, one of your deal-breakers`);
  }

  return { score: Math.max(0, Math.min(100, score)), notes, matchedSkills, missingSkills, dealBreaker };
}

/** Deal-breakers checked against the posting's details, in plain words. */
export const DEAL_BREAKER_RULES: { value: DealBreakerRule; label: string; short: string }[] = [
  { value: 'onsite', label: 'The job has to be done on site', short: 'On site' },
  { value: 'hybrid', label: 'It needs office days (hybrid)', short: 'Office days' },
  { value: 'not-open-to-me', label: 'It’s remote, but only for people in other countries', short: 'Not open to where you live' },
  { value: 'relocation', label: 'It requires moving', short: 'Requires moving' },
  { value: 'no-visa', label: 'I need a visa, and they say they don’t sponsor one', short: 'No visa sponsorship' },
  { value: 'clearance', label: 'It needs a security clearance', short: 'Security clearance' },
  { value: 'no-pay', label: 'It doesn’t say what it pays', short: 'Pay not stated' },
  { value: 'contract', label: 'It’s a contract or freelance job', short: 'Contract' },
  { value: 'part-time', label: 'It’s part-time', short: 'Part-time' },
];

/** The first deal-breaker rule a posting breaks. Unknown details never count against it. */
export function brokenRule(job: FreehireJob, profile: JobProfile): DealBreakerRule | undefined {
  const e = job.enrichment;
  for (const rule of profile.dealBreakerRules ?? []) {
    switch (rule) {
      case 'onsite':
        if (job.work_mode === 'onsite') return rule;
        break;
      case 'hybrid':
        if (job.work_mode === 'hybrid') return rule;
        break;
      case 'not-open-to-me': {
        const home = profile.homeCountry;
        if (!home || job.work_mode !== 'remote' || !(job.countries?.length || job.regions?.length)) break;
        const region = regionOfCountry(home);
        const open = (job.countries ?? []).includes(home) || (job.regions ?? []).includes('global') || (region !== undefined && (job.regions ?? []).includes(region));
        if (!open) return rule;
        break;
      }
      case 'relocation':
        if (e?.relocation === 'required') return rule;
        break;
      case 'no-visa':
        if (e?.visa_sponsorship === false) return rule;
        break;
      case 'clearance':
        if (job.requires_clearance) return rule;
        break;
      case 'no-pay':
        if (!salaryText(job)) return rule;
        break;
      case 'contract':
        if (e?.employment_type === 'contract') return rule;
        break;
      case 'part-time':
        if (e?.employment_type === 'part_time') return rule;
        break;
    }
  }
  return undefined;
}

function ruleReason(rule: DealBreakerRule, job: FreehireJob, profile: JobProfile): string {
  if (rule === 'not-open-to-me') {
    const places = [...(job.regions ?? []).map((r) => REGIONS.find((x) => x.value === r)?.label ?? r), ...(job.countries ?? []).map(countryName)];
    return `Remote, but only for people in ${places.slice(0, 3).join(', ') || 'other countries'} (you live in ${countryName(profile.homeCountry ?? '')})`;
  }
  return RULE_REASON[rule];
}

const RULE_REASON: Record<DealBreakerRule, string> = {
  onsite: 'Has to be done on site',
  hybrid: 'Needs office days',
  'not-open-to-me': 'Only open to people in other countries',
  relocation: 'Requires moving',
  'no-visa': 'Doesn’t sponsor visas',
  clearance: 'Needs a security clearance',
  'no-pay': 'Doesn’t say what it pays',
  contract: 'A contract or freelance job',
  'part-time': 'A part-time job',
};

/** Whether the profile has enough in it for a match to mean anything. */
export const profileIsUsable = (profile: JobProfile | undefined) => Boolean(profile && (profile.targetRoles.length || profile.skills.length));
