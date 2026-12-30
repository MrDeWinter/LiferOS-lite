import { signedInHeaders } from '../supabase';

/**
 * Calls LiferOS's look-ups (/api/liferos/osint/<action>, vite-plugins/osint/relay.mjs): what a public page said and when,
 * where a username has a profile, what is public about an email address or a domain. Each answer says where it came from.
 * They ask only places anyone can ask without signing in. Every message it can fail with is already plain words.
 */

const BASE = '/api/liferos/osint/';

export class LookupProblem extends Error {}

async function ask<T>(action: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify(body) });
  } catch {
    throw new LookupProblem('Couldn’t reach LiferOS’s look-ups. Check your internet connection.');
  }
  let json: { error?: string } | null = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) throw new LookupProblem(json?.error ?? (res.status === 404 ? 'Look-ups are part of the desktop app and the website, and this LiferOS doesn’t have them yet.' : `The look-up failed (${res.status}).`));
  return json as T;
}

/** A web page as it was when it was looked at. */
export interface PageCapture {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  fetchedAt: string;
  bytes: number;
  truncated: boolean;
  /** A fingerprint of exactly what came back: another one later shows the page changed. */
  sha256: string;
  title: string;
  description: string;
  text: string;
  headers: Record<string, string>;
}

export interface Hit {
  site: string;
  url?: string;
  state: 'found' | 'none' | 'unsure';
  note?: string;
  details?: string;
}

export interface UsernameResult {
  username: string;
  fetchedAt: string;
  found: Hit[];
  none: string[];
  unsure: Hit[];
  byHand: { site: string; url: string }[];
  checked: number;
}

export interface EmailResult {
  email: string;
  domain: string;
  fetchedAt: string;
  sources: Hit[];
  mail: string[];
  byHand: { site: string; url: string }[];
}

export interface DomainResult {
  domain: string;
  fetchedAt: string;
  dns: Record<string, string[] | null>;
  registration: { registrar: string; registered: string; changed: string; expires: string; status: string[]; nameservers: string[] } | null;
  names: string[];
  archive: { url: string; at: string } | null;
  sources: { site: string; url: string }[];
}

export interface WikiArticle {
  title: string;
  extract: string;
  url: string;
  coordinates: { lat: number; lon: number } | null;
  wikidata: string | null;
}

export interface WikidataFacts {
  id: string;
  url: string;
  instanceOf: string[];
  country: string[];
  industry: string[];
  headquarters: string[];
  website: string;
  inception: string;
  population: number | null;
  employees: number | null;
}

export interface OsmPlace {
  name: string;
  kind: string;
  lat: number;
  lon: number;
  address: Record<string, string> | null;
  osmUrl: string;
}

export interface DossierResult {
  subject: string;
  fetchedAt: string;
  wikipedia: WikiArticle | null;
  wikidata: WikidataFacts | null;
  osm: OsmPlace | null;
  coordinates: { lat: number; lon: number } | null;
  links: { site: string; url: string }[];
}

export interface CompanyResult {
  company: string;
  domain: string | null;
  fetchedAt: string;
  wikipedia: WikiArticle | null;
  wikidata: WikidataFacts | null;
  github: { login: string; url: string } | null;
  registration: DomainResult | null;
  links: { site: string; url: string }[];
}

export const lookUp = {
  page: (url: string) => ask<PageCapture>('capture', { url }),
  username: (username: string) => ask<UsernameResult>('username', { username }),
  email: (email: string) => ask<EmailResult>('email', { email }),
  domain: (domain: string) => ask<DomainResult>('domain', { domain }),
  dossier: (q: { q?: string; lat?: number; lon?: number }) => ask<DossierResult>('dossier', q),
  company: (q: { name?: string; domain?: string }) => ask<CompanyResult>('company', q),
};
