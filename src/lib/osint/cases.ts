import type { Chapter, DocumentNote, Notebook } from '../../types';
import { createNewDocument } from '../documents';
import { htmlToMarkdown } from '../connector/markdown';
import { newChapter } from '../notebooks';
import type { CompanyResult, DomainResult, DossierResult, EmailResult, Hit, PageCapture, UsernameResult } from './relay';
import type { FoundPlaces } from '../odin/findPlaces';

/**
 * Investigations: a case is a notebook with three chapters (Sources, Findings, Timeline). Every look-up saved to it is
 * a page in Sources that says what was asked, where each answer came from and when (and, for a web page, a fingerprint
 * of exactly what came back); a log page in the Timeline records each one in order. A case exports as one document.
 */

export const CASE_CHAPTERS = ['Sources', 'Findings', 'Timeline'] as const;
export const LOG_TITLE = 'Case log';
export const SUMMARY_TITLE = 'Case summary';

export const isCase = (notebook: Notebook | undefined): notebook is Notebook & { case: NonNullable<Notebook['case']> } => Boolean(notebook?.case);

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const link = (url: string, label = url) => (/^https?:\/\//i.test(url) ? `<a href="${esc(url)}">${esc(label)}</a>` : esc(label));

/** A moment as people read it, with the exact UTC time beside it (the record that matters later). */
export function whenWords(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return `${at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} (${at.toISOString().replace(/\.\d+Z$/, 'Z')})`;
}

export function chapterNamed(notebook: Notebook, name: string): Chapter | undefined {
  return notebook.chapters?.find((c) => c.name === name);
}

/** A new case: the notebook, its summary page and its log. */
export function newCase(subject: string, ownerId?: string): { notebook: Notebook; pages: DocumentNote[] } {
  const chapters = CASE_CHAPTERS.map((name) => newChapter(name));
  const notebook: Notebook = {
    id: `nb-case-${Date.now()}`,
    name: subject.trim() || 'New investigation',
    icon: '🔎',
    chapters,
    case: { subject: subject.trim(), openedAt: new Date().toISOString() },
    ...(ownerId ? { ownerId } : {}),
  };
  const summary = createNewDocument('doc', notebook.id);
  summary.id = `doc-${Date.now()}-s`;
  summary.title = SUMMARY_TITLE;
  summary.icon = '🧭';
  summary.tags = ['Case'];
  summary.content = `<h1>${esc(SUMMARY_TITLE)}</h1><p>Opened ${esc(whenWords(notebook.case!.openedAt))}.</p><h2>What this is about</h2><p></p><h2>What I know so far</h2><p></p><h2>Open questions</h2><p></p>`;
  const log = createNewDocument('doc', notebook.id, chapters[2].id);
  log.id = `doc-${Date.now()}-l`;
  log.title = LOG_TITLE;
  log.icon = '🕒';
  log.tags = ['Case'];
  log.content = `<h1>${esc(LOG_TITLE)}</h1><p>Each look-up saved to this case, in the order it was made.</p>`;
  for (const page of [summary, log]) if (ownerId) page.ownerId = ownerId;
  return { notebook, pages: [summary, log] };
}

// ---- Pages for what was found --------------------------------------------------------------------------

export interface SourcePage {
  title: string;
  icon: string;
  html: string;
  /** One line for the case log. */
  log: string;
  /** Where in the case it goes: what was looked up is a Source (the default); what was worked out is a Finding. */
  chapter?: 'Sources' | 'Findings';
}

const hitLine = (hit: Hit) => `<li><p>${hit.url ? link(hit.url, hit.site) : esc(hit.site)}${hit.details ? ` — ${esc(hit.details)}` : ''}${hit.note ? ` (${esc(hit.note)})` : ''}</p></li>`;
const list = (items: string[]) => (items.length ? `<ul>${items.join('')}</ul>` : '<p>None.</p>');
const how = (what: string, at: string, sources: string) => `<h2>How this was found</h2><p>${what} Looked up ${esc(whenWords(at))}, from public places anyone can ask without signing in. ${sources}</p>`;

export function pageSource(c: PageCapture): SourcePage {
  const host = (() => {
    try {
      return new URL(c.finalUrl).hostname;
    } catch {
      return c.finalUrl;
    }
  })();
  const excerpt = c.text.length > 4000 ? `${c.text.slice(0, 4000)}…` : c.text;
  const html =
    `<h1>${esc(c.title || host)}</h1>` +
    `<p>${link(c.finalUrl)}${c.finalUrl !== c.url && /^https?:/.test(c.url) ? ` (asked for ${esc(c.url)})` : ''}</p>` +
    (c.description ? `<p>${esc(c.description)}</p>` : '') +
    `<h2>What the page said</h2>${excerpt ? excerpt.split(/\n{2,}/).slice(0, 40).map((p) => `<blockquote><p>${esc(p.replace(/\n/g, ' '))}</p></blockquote>`).join('') : '<p>No readable text (it may be a picture or a file).</p>'}` +
    `<h2>Evidence</h2><ul>` +
    `<li><p>Looked at: ${esc(whenWords(c.fetchedAt))}</p></li>` +
    `<li><p>The site answered: ${c.status}${c.contentType ? `, ${esc(c.contentType)}` : ''}, ${c.bytes.toLocaleString()} bytes${c.truncated ? ' (only the first part was read)' : ''}</p></li>` +
    `<li><p>Fingerprint (SHA-256 of what came back): <code>${esc(c.sha256)}</code></p></li>` +
    (c.headers['last-modified'] ? `<li><p>The site says it was last changed: ${esc(c.headers['last-modified'])}</p></li>` : '') +
    `</ul><p>Looking at the same address later and getting another fingerprint means the page has changed.</p>`;
  return { title: `Page: ${c.title || host}`.slice(0, 120), icon: '🌐', html, log: `Looked at the page ${c.finalUrl} (SHA-256 ${c.sha256.slice(0, 12)}…)` };
}

export function usernameSource(r: UsernameResult): SourcePage {
  const html =
    `<h1>Username: ${esc(r.username)}</h1><p>A profile with this name exists on ${r.found.length} of the ${r.checked} sites checked. A profile with the same name isn’t proof it is the same person: names are shared and reused.</p>` +
    `<h2>Found</h2>${list(r.found.map(hitLine))}` +
    `<h2>Not found on</h2><p>${r.none.length ? esc(r.none.join(', ')) : 'None.'}</p>` +
    (r.unsure.length ? `<h2>Couldn’t tell</h2>${list(r.unsure.map(hitLine))}` : '') +
    `<h2>To open by hand</h2><p>These sites don’t answer a program, so check them yourself.</p>${list(r.byHand.map((s) => `<li><p>${link(s.url, s.site)}</p></li>`))}` +
    how('Each site’s public profile address was asked for, once.', r.fetchedAt, '');
  return { title: `Username: ${r.username}`, icon: '👤', html, log: `Looked for the username ${r.username}: found on ${r.found.length} of ${r.checked} sites` };
}

export function emailSource(r: EmailResult): SourcePage {
  const html =
    `<h1>Email: ${esc(r.email)}</h1><p>What is public about this address on the places that tell without signing in.</p>` +
    `<h2>What turned up</h2>${list(r.sources.map((s) => `<li><p>${s.url ? link(s.url, s.site) : esc(s.site)}: ${s.state === 'found' ? 'yes' : s.state === 'none' ? 'nothing' : 'couldn’t tell'}${s.details ? ` — ${esc(s.details)}` : ''}</p></li>`))}` +
    `<h2>Its mail domain</h2><p>${esc(r.domain)}${r.mail.length ? `, mail handled by ${esc(r.mail.join(', '))}` : ', no mail records found'}.</p>` +
    `<h2>To open by hand</h2>${list(r.byHand.map((s) => `<li><p>${link(s.url, s.site)}</p></li>`))}` +
    how('Public profile and key look-ups for the address, and its domain’s mail records.', r.fetchedAt, '');
  return { title: `Email: ${r.email}`, icon: '✉️', html, log: `Looked up the email ${r.email}: ${r.sources.filter((s) => s.state === 'found').length} place${r.sources.filter((s) => s.state === 'found').length === 1 ? '' : 's'} had something` };
}

export function domainSource(r: DomainResult): SourcePage {
  const dns = Object.entries(r.dns).filter(([, v]) => v && v.length);
  const reg = r.registration;
  const html =
    `<h1>Domain: ${esc(r.domain)}</h1>` +
    `<h2>Registration</h2>${reg ? list([reg.registrar && `Registrar: ${reg.registrar}`, reg.registered && `Registered: ${reg.registered}`, reg.changed && `Last changed: ${reg.changed}`, reg.expires && `Expires: ${reg.expires}`, reg.nameservers.length && `Name servers: ${reg.nameservers.join(', ')}`].filter(Boolean).map((t) => `<li><p>${esc(String(t))}</p></li>`)) : '<p>The registry didn’t answer.</p>'}` +
    `<h2>Where it points (DNS)</h2>${dns.length ? list(dns.map(([type, values]) => `<li><p>${esc(type)}: ${esc((values ?? []).join(' · '))}</p></li>`)) : '<p>No records found.</p>'}` +
    `<h2>Names it has certificates for</h2>${r.names.length ? `<p>${r.names.length} name${r.names.length === 1 ? '' : 's'}, which shows subdomains.</p>${list(r.names.slice(0, 60).map((n) => `<li><p>${esc(n)}</p></li>`))}` : '<p>None found.</p>'}` +
    `<h2>Earlier copies</h2><p>${r.archive ? link(r.archive.url, `The Internet Archive’s copy from ${r.archive.at.slice(0, 4)}-${r.archive.at.slice(4, 6)}-${r.archive.at.slice(6, 8)}`) : 'The Internet Archive has no copy.'}</p>` +
    how('Public DNS, the registry, certificate transparency logs and the Internet Archive.', r.fetchedAt, r.sources.map((s) => link(s.url, s.site)).join(' · '));
  return { title: `Domain: ${r.domain}`, icon: '🏷️', html, log: `Looked up the domain ${r.domain}: ${r.names.length} certificate name${r.names.length === 1 ? '' : 's'}${reg?.registered ? `, registered ${reg.registered.slice(0, 10)}` : ''}` };
}

const facts = (wd: NonNullable<DossierResult['wikidata']>): string[] =>
  [
    wd.instanceOf.length && `What it is: ${wd.instanceOf.join(', ')}`,
    wd.country.length && `Country: ${wd.country.join(', ')}`,
    wd.industry.length && `Industry: ${wd.industry.join(', ')}`,
    wd.headquarters.length && `Headquarters: ${wd.headquarters.join(', ')}`,
    wd.inception && `Since: ${wd.inception}`,
    wd.population != null && `Population: ${wd.population.toLocaleString()}`,
    wd.employees != null && `Employees: ${wd.employees.toLocaleString()}`,
    wd.website && `Official site: ${wd.website}`,
  ].filter(Boolean) as string[];

/** A dossier on a place or thing (Odin, or an agent): what Wikipedia, Wikidata and OpenStreetMap say, with links on. */
export function dossierSource(r: DossierResult): SourcePage {
  const addr = r.osm?.address ? Object.values(r.osm.address).slice(0, 8).join(', ') : '';
  const html =
    `<h1>Dossier: ${esc(r.subject)}</h1>` +
    (r.coordinates ? `<p>${r.coordinates.lat.toFixed(5)}, ${r.coordinates.lon.toFixed(5)}</p>` : '') +
    (r.wikipedia ? `<h2>Wikipedia</h2><p>${esc(r.wikipedia.extract || 'No summary.')}</p><p>${link(r.wikipedia.url, 'Read on Wikipedia')}</p>` : '<h2>Wikipedia</h2><p>No article matched.</p>') +
    (r.wikidata ? `<h2>Facts (Wikidata)</h2>${list(facts(r.wikidata).map((t) => `<li><p>${esc(t)}</p></li>`))}<p>${link(r.wikidata.url, 'On Wikidata')}</p>` : '') +
    (r.osm ? `<h2>OpenStreetMap</h2><p>${esc(r.osm.name)}${r.osm.kind ? ` — ${esc(r.osm.kind)}` : ''}</p>${addr ? `<p>${esc(addr)}</p>` : ''}${r.osm.osmUrl ? `<p>${link(r.osm.osmUrl, 'On OpenStreetMap')}</p>` : ''}` : '') +
    `<h2>Read more</h2>${list(r.links.map((l) => `<li><p>${link(l.url, l.site)}</p></li>`))}` +
    how('Public reference sources: Wikipedia, Wikidata and OpenStreetMap.', r.fetchedAt, '');
  return { title: `Dossier: ${r.subject}`.slice(0, 120), icon: '📘', html, log: `Put together a dossier on ${r.subject}`, chapter: 'Findings' };
}

/** A company's public footprint (CRM, or an agent): summary, its domain's registration, and public code org. */
export function companySource(r: CompanyResult): SourcePage {
  const reg = r.registration;
  const html =
    `<h1>Company: ${esc(r.company)}</h1>` +
    (r.domain ? `<p>${esc(r.domain)}</p>` : '') +
    (r.wikipedia ? `<h2>What it is</h2><p>${esc(r.wikipedia.extract || 'No summary.')}</p><p>${link(r.wikipedia.url, 'Wikipedia')}</p>` : '') +
    (r.wikidata ? `<h2>Facts (Wikidata)</h2>${list(facts(r.wikidata).map((t) => `<li><p>${esc(t)}</p></li>`))}` : '') +
    (r.github ? `<h2>Public code</h2><p>${link(r.github.url, `@${r.github.login} on GitHub`)}</p>` : '') +
    (reg
      ? `<h2>Its website’s registration</h2>${list([reg.registration?.registrar && `Registrar: ${reg.registration.registrar}`, reg.registration?.registered && `Registered: ${reg.registration.registered}`, reg.registration?.expires && `Expires: ${reg.registration.expires}`, (reg.dns?.MX?.length ?? 0) > 0 && `Mail: ${(reg.dns?.MX ?? []).join(', ')}`, reg.names.length && `${reg.names.length} name${reg.names.length === 1 ? '' : 's'} on its certificates (subdomains)`, reg.archive && `Archived copy from ${reg.archive.at.slice(0, 4)}`].filter(Boolean).map((t) => `<li><p>${esc(String(t))}</p></li>`))}`
      : '') +
    `<h2>Read more</h2>${list(r.links.map((l) => `<li><p>${link(l.url, l.site)}</p></li>`))}` +
    how('Public reference sources, the domain registry, certificate transparency and GitHub.', r.fetchedAt, '');
  return { title: `Company: ${r.company}`.slice(0, 120), icon: '🏢', html, log: `Looked up the company ${r.company}${r.domain ? ` (${r.domain})` : ''}`, chapter: 'Findings' };
}

/** Places found from clues (Odin → Find from clues): what was asked, the matches, and the exact query that found them. */
export function placesSource(f: FoundPlaces): SourcePage {
  const shown = f.places.slice(0, 50);
  const html =
    `<h1>${esc(`Places: ${f.asked}`.slice(0, 150))}</h1>` +
    `<p>${f.places.length}${f.more ? ' or more' : ''} place${f.places.length === 1 ? '' : 's'} matched${f.more ? ' (the first 100 are kept, named ones first)' : ''}.</p>` +
    `<h2>The matches</h2>${shown.length ? `<ul>${shown.map((p) => `<li><p>${esc(p.name || p.kind || p.id)} — ${p.distanceM.toLocaleString()} m from the middle — ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} — ${link(p.osmUrl, 'OpenStreetMap')}</p></li>`).join('')}</ul>` : '<p>None.</p>'}` +
    `<h2>How this was found</h2><p>${esc(whenWords(f.fetchedAt))}: OpenStreetMap’s own search (Overpass) was asked this, around ${f.spec.lat.toFixed(5)}, ${f.spec.lon.toFixed(5)}. Map data © OpenStreetMap contributors (ODbL).</p>` +
    `<pre><code>${esc(f.query)}</code></pre>`;
  return { title: `Places: ${f.asked}`.slice(0, 120), icon: '📍', html, log: `Searched the map for ${f.asked}: ${f.places.length}${f.more ? '+' : ''} match${f.places.length === 1 ? '' : 'es'}`, chapter: 'Findings' };
}

/** A phone number read on this computer (nothing is asked of anyone): where it's from and how it's written. */
export interface PhoneReading {
  input: string;
  valid: boolean;
  international: string;
  national: string;
  country: string;
  kind: string;
  at: string;
}

export function phoneSource(r: PhoneReading): SourcePage {
  const html =
    `<h1>Phone: ${esc(r.international || r.input)}</h1>` +
    list([`Written as typed: ${r.input}`, r.valid ? 'It is a possible, valid number.' : 'It doesn’t read as a valid number.', r.country && `Country: ${r.country}`, r.kind && `Kind: ${r.kind}`, r.international && `International: ${r.international}`, r.national && `National: ${r.national}`].filter(Boolean).map((t) => `<li><p>${esc(String(t))}</p></li>`)) +
    `<h2>How this was found</h2><p>Read by LiferOS itself from the number’s format (${esc(whenWords(r.at))}). Nobody was asked. It says where a number is from and what kind it is, not whose it is.</p>`;
  return { title: `Phone: ${r.international || r.input}`, icon: '📞', html, log: `Read the phone number ${r.international || r.input} (${r.country || 'country unknown'})` };
}

/** Saves a look-up into the case: its page in Sources, and a line in the log. Answers what to add and change. */
export function saveToCase(notebook: Notebook, docs: DocumentNote[], source: SourcePage, at: string): { add: DocumentNote; logId?: string; logContent?: string } {
  const chapter = chapterNamed(notebook, source.chapter ?? 'Sources');
  const page = createNewDocument('doc', notebook.id, chapter?.id);
  page.id = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  page.title = source.title;
  page.icon = source.icon;
  page.tags = [source.chapter === 'Findings' ? 'Finding' : 'Source'];
  page.content = source.html;
  if (notebook.ownerId) page.ownerId = notebook.ownerId;
  const log = docs.find((d) => d.notebookId === notebook.id && d.title === LOG_TITLE);
  return { add: page, logId: log?.id, logContent: log ? `${log.content}<p><strong>${esc(whenWords(at))}</strong> — ${esc(source.log)}</p>` : undefined };
}

// ---- Exporting a case ----------------------------------------------------------------------------------

/** The whole case as one Markdown document: its summary, then each chapter's pages in order, then the log. */
export function caseDocument(notebook: Notebook, docs: DocumentNote[]): string {
  const mine = docs.filter((d) => d.notebookId === notebook.id);
  const order = (title: string) => (title === SUMMARY_TITLE ? 0 : 1);
  const out: string[] = [`# ${notebook.name}`, '', `Investigation opened ${whenWords(notebook.case?.openedAt ?? new Date().toISOString())}. Exported ${whenWords(new Date().toISOString())}.`, ''];
  // A page's own headings go two levels down, under the case's sections.
  const demote = (md: string) => md.replace(/^(#{1,4})\s/gm, (_, hashes: string) => `${hashes}## `);
  const section = (heading: string, pages: DocumentNote[]) => {
    if (!pages.length) return;
    out.push(`## ${heading}`, '');
    for (const page of pages) out.push(demote(htmlToMarkdown(page.content)), '');
  };
  section('Summary', mine.filter((d) => !d.chapterId && order(d.title) === 0));
  for (const chapter of notebook.chapters ?? []) {
    const pages = mine.filter((d) => d.chapterId === chapter.id && d.title !== LOG_TITLE);
    section(chapter.name, pages);
  }
  section('Other pages', mine.filter((d) => !d.chapterId && order(d.title) !== 0));
  const log = mine.find((d) => d.title === LOG_TITLE);
  if (log) out.push('## Log', '', htmlToMarkdown(log.content).replace(/^#\s+.*\n+/, ''), '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
