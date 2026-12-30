import type { DealBreakerRule, JobSearchFilters, WorkMode } from '../../types/crm';
import { signedInHeaders } from '../supabase';

/**
 * freehire (https://freehire.me): about 3 million live job postings collected
 * from companies' own careers systems, through a free, keyless public API.
 * LiferOS calls it through its own address (see vite-plugins/jobSources.mjs),
 * because freehire doesn't allow browser pages to call it directly.
 */

export const FREEHIRE_BASE = '/api/liferos/jobs/freehire';
export const FREEHIRE_SITE = 'https://freehire.me';

export type Freshness = 'fresh' | 'stale' | 'likely-evergreen';

export interface FreehireJob {
  public_slug: string;
  title: string;
  company: string;
  company_slug?: string;
  /** The employer's own page for the job, where you apply. */
  url?: string;
  location?: string;
  source?: string;
  /** HTML. A preview in search results; the full text from `getJob`. */
  description?: string;
  regions?: string[];
  countries?: string[];
  cities?: string[];
  work_mode?: WorkMode;
  skills?: string[];
  requires_clearance?: boolean;
  posted_at?: string | null;
  created_at?: string | null;
  last_seen_at?: string | null;
  closed_at?: string | null;
  enrichment?: {
    summary?: string;
    employment_type?: string;
    salary_min?: number;
    salary_max?: number;
    salary_currency?: string;
    salary_period?: string;
    seniority?: string;
    experience_years_min?: number;
    category?: string;
    visa_sponsorship?: boolean;
    relocation?: string;
  };
  reality?: { class?: Freshness; age_days?: number; repost_count?: number; fake_freshness?: boolean };
}

export interface JobSearchPage {
  jobs: FreehireJob[];
  total: number;
  /** Filters freehire didn't understand (they were left out, so the search is wider than it looks). */
  ignored: string[];
}

export interface Suggestion {
  text: string;
  parts: { kind: 'title' | 'skill' | 'category' | 'company' | string; slug?: string; text: string }[];
  jobs: number;
}

export class JobSourceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string, params: URLSearchParams | null, signal?: AbortSignal): Promise<T> {
  const url = `${FREEHIRE_BASE}/${path}${params && params.toString() ? `?${params}` : ''}`;
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { accept: 'application/json', ...(await signedInHeaders()) } });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new JobSourceError('Couldn’t reach the job search. Check your internet connection and try again.', 0);
  }
  const body = (await response.json().catch(() => null)) as { data?: unknown; meta?: unknown; error?: string } | null;
  if (!response.ok) {
    if (response.status === 429) throw new JobSourceError('The job search is busy right now. Try again in a minute.', 429);
    if (response.status === 404 && path.startsWith('jobs/')) throw new JobSourceError('This job is no longer listed.', 404);
    throw new JobSourceError(body?.error ? `The job search answered: ${body.error}` : `The job search couldn’t answer (error ${response.status}).`, response.status);
  }
  return body as T;
}

/** The filters as freehire's query parameters (repeatable facets, one value each). */
/** Deal-breakers freehire can leave out of the results itself (the rest are checked in LiferOS). */
const RULE_EXCLUDES: Partial<Record<DealBreakerRule, [string, string]>> = {
  onsite: ['work_mode_exclude', 'onsite'],
  hybrid: ['work_mode_exclude', 'hybrid'],
  relocation: ['relocation_exclude', 'required'],
  contract: ['employment_type_exclude', 'contract'],
  'part-time': ['employment_type_exclude', 'part_time'],
};

export function searchParams(filters: JobSearchFilters, extra: { limit?: number; offset?: number; openWithinDays?: number; newestFirst?: boolean; exclude?: DealBreakerRule[] } = {}): URLSearchParams {
  const p = new URLSearchParams();
  if (filters.q.trim()) p.set('q', filters.q.trim());
  (filters.regions ?? []).forEach((r) => p.append('regions', r));
  filters.countries.forEach((c) => p.append('countries', c));
  filters.cities.forEach((c) => p.append('cities', c));
  filters.workModes.forEach((m) => p.append('work_mode', m));
  filters.seniority.forEach((s) => p.append('seniority', s));
  const within = extra.openWithinDays ?? filters.postedWithinDays;
  // "First seen by freehire within N days": the date a job board can't restate on every crawl.
  if (within) p.set('open_within_days', String(within));
  if (filters.freshOnly) p.set('reality', 'fresh');
  p.set('limit', String(extra.limit ?? 20));
  if (extra.offset) p.set('offset', String(extra.offset));
  if (extra.newestFirst) {
    p.set('sort', 'created_at');
    p.set('order', 'desc');
  }
  for (const rule of extra.exclude ?? []) {
    const pair = RULE_EXCLUDES[rule];
    if (pair) p.append(pair[0], pair[1]);
  }
  return p;
}

export async function searchJobs(
  filters: JobSearchFilters,
  options: { limit?: number; offset?: number; openWithinDays?: number; newestFirst?: boolean; exclude?: DealBreakerRule[]; signal?: AbortSignal } = {},
): Promise<JobSearchPage> {
  const body = await get<{ data: FreehireJob[]; meta?: { total?: number; ignored_params?: { param: string }[] } }>('jobs/search', searchParams(filters, options), options.signal);
  return { jobs: body.data ?? [], total: body.meta?.total ?? body.data?.length ?? 0, ignored: (body.meta?.ignored_params ?? []).map((i) => i.param) };
}

/** One posting with its full description (also closed ones). */
export async function getJob(slug: string, signal?: AbortSignal): Promise<FreehireJob> {
  return (await get<{ data: FreehireJob }>(`jobs/${encodeURIComponent(slug)}`, null, signal)).data;
}

/** Completes what's being typed: job titles, skills, role categories and companies. */
export async function suggest(q: string, signal?: AbortSignal): Promise<Suggestion[]> {
  if (!q.trim()) return [];
  const p = new URLSearchParams({ q: q.trim(), limit: '8' });
  return (await get<{ data: Suggestion[] }>('suggest', p, signal)).data ?? [];
}

export const postingPage = (job: FreehireJob) => `${FREEHIRE_SITE}/jobs/${job.public_slug}`;
export const sourceKeyOf = (job: FreehireJob) => `freehire:${job.public_slug}`;

/**
 * A posting's HTML as plain text with paragraph breaks. Parsed without ever
 * being put on the page, so nothing in it can run.
 */
export function htmlToText(html: string | undefined, maxLength = Infinity): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|BR|TR|SECTION|ARTICLE|BLOCKQUOTE|PRE)$/;
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    if (el.tagName === 'LI') out.push('\n• ');
    node.childNodes.forEach(walk);
    if (BLOCK.test(el.tagName)) out.push('\n');
  };
  doc.body.childNodes.forEach(walk);
  const text = out
    .join('')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength).trimEnd()}…` : text;
}

export { skillLabel, skillsInText } from './skills';

export const SENIORITY: { value: string; label: string }[] = [
  { value: 'intern', label: 'Intern' },
  { value: 'junior', label: 'Junior' },
  { value: 'middle', label: 'Mid-level' },
  { value: 'senior', label: 'Senior' },
  { value: 'lead', label: 'Lead' },
  { value: 'staff', label: 'Staff' },
  { value: 'principal', label: 'Principal' },
  { value: 'c_level', label: 'Executive' },
];

/** freehire's regions. "Anywhere in the world" is for remote jobs open to people everywhere. */
export const REGIONS: { value: string; label: string }[] = [
  { value: 'global', label: 'Anywhere in the world' },
  { value: 'eu', label: 'Europe' },
  { value: 'uk', label: 'United Kingdom' },
  { value: 'north_america', label: 'North America' },
  { value: 'latam', label: 'Latin America' },
  { value: 'mena', label: 'Middle East and North Africa' },
  { value: 'africa', label: 'Africa' },
  { value: 'apac', label: 'Asia and Pacific' },
];

const REGION_OF: Record<string, string[]> = {
  eu: ['at', 'be', 'bg', 'hr', 'cy', 'cz', 'dk', 'ee', 'fi', 'fr', 'de', 'gr', 'hu', 'ie', 'it', 'lv', 'lt', 'lu', 'mt', 'nl', 'pl', 'pt', 'ro', 'sk', 'si', 'es', 'se', 'no', 'is', 'ch', 'li', 'rs', 'al', 'ba', 'me', 'mk', 'md', 'ua'],
  uk: ['gb'],
  north_america: ['us', 'ca'],
  latam: ['mx', 'br', 'ar', 'cl', 'co', 'pe', 'uy', 'py', 'bo', 'ec', 've', 'cr', 'pa', 'gt', 'hn', 'sv', 'ni', 'do', 'cu', 'pr'],
  mena: ['ae', 'sa', 'qa', 'kw', 'bh', 'om', 'eg', 'ma', 'dz', 'tn', 'jo', 'lb', 'il', 'tr', 'iq'],
  apac: ['in', 'sg', 'au', 'nz', 'jp', 'kr', 'cn', 'hk', 'tw', 'ph', 'id', 'my', 'th', 'vn', 'pk', 'bd', 'lk'],
};

/** The region a country belongs to (for "remote, but only in some places" checks). */
export const regionOfCountry = (code: string | undefined) => (code ? Object.entries(REGION_OF).find(([, list]) => list.includes(code.toLowerCase()))?.[0] : undefined);

export interface CountryOption {
  value: string;
  label: string;
  /** Open jobs freehire has there (when known). */
  jobs?: number;
}

let countriesLoading: Promise<CountryOption[]> | null = null;

/** Every country freehire has jobs in, with how many, by name. Falls back to a short list offline. */
export function loadCountries(): Promise<CountryOption[]> {
  if (!countriesLoading) {
    countriesLoading = get<{ data: { facets: { countries?: Record<string, number> } } }>('jobs/facets', new URLSearchParams({ facets: 'countries' }))
      .then((body) => {
        // One entry per country: freehire has a few odd codes ("uk" beside "gb"); keep the one with most jobs.
        const byName = new Map<string, CountryOption>();
        for (const [code, jobs] of Object.entries(body.data.facets.countries ?? {})) {
          if (!/^[a-z]{2}$/.test(code)) continue;
          const label = countryName(code);
          if (label === code.toUpperCase()) continue;
          const seen = byName.get(label);
          if (!seen || (seen.jobs ?? 0) < jobs) byName.set(label, { value: code, label, jobs });
        }
        return [...byName.values()].sort((a, b) => a.label.localeCompare(b.label));
      })
      .catch(() => {
        countriesLoading = null;
        return [...COUNTRIES].sort((a, b) => a.label.localeCompare(b.label));
      });
  }
  return countriesLoading;
}

let skillsLoading: Promise<string[]> | null = null;

/** The skills employers name in postings (freehire's vocabulary, most common first). */
export function loadSkillVocabulary(): Promise<string[]> {
  if (!skillsLoading) {
    skillsLoading = get<{ data: { facets: { skills?: Record<string, number> } } }>('jobs/facets', new URLSearchParams({ facets: 'skills' }))
      .then((body) => Object.entries(body.data.facets.skills ?? {}).sort((a, b) => b[1] - a[1]).map(([slug]) => slug))
      .catch(() => {
        skillsLoading = null;
        return [];
      });
  }
  return skillsLoading;
}

/** Countries offered in the filters (ISO codes, as freehire uses them). Europe first. */
export const COUNTRIES: { value: string; label: string }[] = [
  { value: 'nl', label: 'Netherlands' },
  { value: 'be', label: 'Belgium' },
  { value: 'de', label: 'Germany' },
  { value: 'fr', label: 'France' },
  { value: 'gb', label: 'United Kingdom' },
  { value: 'ie', label: 'Ireland' },
  { value: 'es', label: 'Spain' },
  { value: 'pt', label: 'Portugal' },
  { value: 'it', label: 'Italy' },
  { value: 'ch', label: 'Switzerland' },
  { value: 'at', label: 'Austria' },
  { value: 'lu', label: 'Luxembourg' },
  { value: 'dk', label: 'Denmark' },
  { value: 'se', label: 'Sweden' },
  { value: 'no', label: 'Norway' },
  { value: 'fi', label: 'Finland' },
  { value: 'pl', label: 'Poland' },
  { value: 'cz', label: 'Czechia' },
  { value: 'us', label: 'United States' },
  { value: 'ca', label: 'Canada' },
  { value: 'au', label: 'Australia' },
  { value: 'ae', label: 'United Arab Emirates' },
  { value: 'sg', label: 'Singapore' },
  { value: 'za', label: 'South Africa' },
];

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

export const countryName = (code: string) => {
  const known = COUNTRIES.find((c) => c.value === code.toLowerCase())?.label;
  if (known) return known;
  try {
    return regionNames?.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};

/** A posting's own place text, with repeated parts said once ("Netherlands, Netherlands" → "Netherlands"). */
export const tidyPlace = (place: string | undefined) =>
  place
    ?.split(/\s*,\s*/)
    .filter((part, i, all) => part && all.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === i)
    .join(', ');
