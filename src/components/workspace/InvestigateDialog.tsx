import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import type { DocumentNote, Notebook } from '../../types';
import { Sheet } from '../ui/Sheet';
import { SegmentedControl } from '../ui/SegmentedControl';
import { LookupProblem, lookUp, type CompanyResult, type DomainResult, type DossierResult, type EmailResult, type Hit, type PageCapture, type UsernameResult, type WikidataFacts } from '../../lib/osint/relay';
import { companySource, domainSource, dossierSource, emailSource, pageSource, phoneSource, saveToCase, usernameSource, whenWords, type PhoneReading, type SourcePage } from '../../lib/osint/cases';
import { activeRegion } from '../../lib/region';

export const INVESTIGATE_EVENT = 'liferos:investigate';
/** Opens "Look something up" for a case (a notebook that is an investigation). */
export function openInvestigation(notebookId: string) {
  window.dispatchEvent(new CustomEvent<string>(INVESTIGATE_EVENT, { detail: notebookId }));
}

type Tab = 'page' | 'username' | 'email' | 'domain' | 'phone' | 'dossier' | 'company';
type Result =
  | { kind: 'page'; data: PageCapture }
  | { kind: 'username'; data: UsernameResult }
  | { kind: 'email'; data: EmailResult }
  | { kind: 'domain'; data: DomainResult }
  | { kind: 'phone'; data: PhoneReading }
  | { kind: 'dossier'; data: DossierResult }
  | { kind: 'company'; data: CompanyResult };

const TABS: { value: Tab; label: string; placeholder: string; what: string }[] = [
  { value: 'page', label: 'Web page', placeholder: 'https://example.com/article', what: 'Saves what a public page says, when you looked, and a fingerprint of exactly what came back.' },
  { value: 'username', label: 'Username', placeholder: 'a username, like janedoe', what: 'Checks which sites have a public profile with that name.' },
  { value: 'email', label: 'Email', placeholder: 'name@example.com', what: 'Looks for what is public about an address: a profile, a published key, accounts that show it.' },
  { value: 'domain', label: 'Domain', placeholder: 'example.com', what: 'Who registered it, where it points, the names it has certificates for, and earlier copies.' },
  { value: 'company', label: 'Company', placeholder: 'a company name or its website', what: 'A public summary, its website’s registration, and its public code — from Wikipedia, Wikidata, the domain registry and GitHub.' },
  { value: 'dossier', label: 'Place / thing', placeholder: 'a place or thing, like Aarhus Domkirke', what: 'A short dossier from public reference sources: Wikipedia, Wikidata and OpenStreetMap, with where to read more.' },
  { value: 'phone', label: 'Phone', placeholder: '+45 12 34 56 78', what: 'Reads where a number is from and how it is written. Nothing is asked of anyone.' },
];

/** Looks like a bare domain (so Company sends it as a website rather than a name). */
const looksLikeDomain = (s: string) => /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i.test(s.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''));

const sourceOf = (r: Result): { source: SourcePage; at: string } => {
  switch (r.kind) {
    case 'page':
      return { source: pageSource(r.data), at: r.data.fetchedAt };
    case 'username':
      return { source: usernameSource(r.data), at: r.data.fetchedAt };
    case 'email':
      return { source: emailSource(r.data), at: r.data.fetchedAt };
    case 'domain':
      return { source: domainSource(r.data), at: r.data.fetchedAt };
    case 'phone':
      return { source: phoneSource(r.data), at: r.data.at };
    case 'dossier':
      return { source: dossierSource(r.data), at: r.data.fetchedAt };
    case 'company':
      return { source: companySource(r.data), at: r.data.fetchedAt };
  }
};

/** Wikidata facts as short lines, for the dossier and company answers. */
const factLines = (wd: WikidataFacts): string[] =>
  [
    wd.instanceOf.length && `What it is: ${wd.instanceOf.join(', ')}`,
    wd.country.length && `Country: ${wd.country.join(', ')}`,
    wd.industry.length && `Industry: ${wd.industry.join(', ')}`,
    wd.headquarters.length && `Headquarters: ${wd.headquarters.join(', ')}`,
    wd.inception && `Since: ${wd.inception}`,
    wd.population != null && `Population: ${wd.population.toLocaleString()}`,
    wd.employees != null && `Employees: ${wd.employees.toLocaleString()}`,
  ].filter(Boolean) as string[];

function readPhone(input: string): PhoneReading {
  const country = (activeRegion().country || '').toUpperCase();
  const parsed = parsePhoneNumberFromString(input.trim(), (country || undefined) as CountryCode | undefined);
  if (!parsed) throw new LookupProblem('That doesn’t read as a phone number. Write it with its country code, like +45 12 34 56 78.');
  let countryName = '';
  try {
    countryName = parsed.country ? (new Intl.DisplayNames(undefined, { type: 'region' }).of(parsed.country) ?? parsed.country) : '';
  } catch {
    countryName = parsed.country ?? '';
  }
  return { input: input.trim(), valid: parsed.isValid(), international: parsed.formatInternational(), national: parsed.formatNational(), country: countryName, kind: '', at: new Date().toISOString() };
}

const Links: React.FC<{ hits: { site: string; url?: string; note?: string; details?: string }[] }> = ({ hits }) => (
  <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
    {hits.map((h) => (
      <li key={`${h.site}${h.url ?? ''}`} className="t-footnote" style={{ margin: '0.15rem 0' }}>
        {h.url ? (
          <a href={h.url} target="_blank" rel="noreferrer" className="settings-link">
            {h.site} <ExternalLink size={10} />
          </a>
        ) : (
          h.site
        )}
        {h.details ? ` — ${h.details}` : ''}
        {h.note ? ` (${h.note})` : ''}
      </li>
    ))}
  </ul>
);

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="t-headline" style={{ marginTop: '0.8rem' }}>
    {children}
  </div>
);

const Answer: React.FC<{ result: Result }> = ({ result }) => {
  switch (result.kind) {
    case 'page': {
      const c = result.data;
      return (
        <>
          <Heading>{c.title || c.finalUrl}</Heading>
          <p className="t-footnote">
            The site answered {c.status} · {c.bytes.toLocaleString()} bytes · looked at {whenWords(c.fetchedAt)}
          </p>
          <p className="t-footnote" style={{ wordBreak: 'break-all' }}>
            Fingerprint (SHA-256): {c.sha256}
          </p>
          {c.description && <p className="t-subheadline">{c.description}</p>}
          {c.text && (
            <p className="t-footnote" style={{ maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>
              {c.text.slice(0, 1200)}
              {c.text.length > 1200 ? '…' : ''}
            </p>
          )}
        </>
      );
    }
    case 'username': {
      const r = result.data;
      return (
        <>
          <Heading>
            A profile named “{r.username}” exists on {r.found.length} of {r.checked} sites
          </Heading>
          <p className="t-footnote">The same name on two sites doesn’t prove it is the same person: names are shared and reused.</p>
          {r.found.length > 0 && <Links hits={r.found} />}
          {r.none.length > 0 && <p className="t-footnote">Not found on {r.none.join(', ')}.</p>}
          {r.unsure.length > 0 && (
            <>
              <p className="t-footnote">Couldn’t tell:</p>
              <Links hits={r.unsure as Hit[]} />
            </>
          )}
          <p className="t-footnote" style={{ marginTop: '0.5rem' }}>To open by hand (these sites don’t answer a program):</p>
          <Links hits={r.byHand} />
        </>
      );
    }
    case 'email': {
      const r = result.data;
      return (
        <>
          <Heading>{r.email}</Heading>
          <Links hits={r.sources.map((s) => ({ site: `${s.site}: ${s.state === 'found' ? 'yes' : s.state === 'none' ? 'nothing' : 'couldn’t tell'}`, url: s.url, details: s.details }))} />
          <p className="t-footnote" style={{ marginTop: '0.4rem' }}>
            Its domain {r.domain}: {r.mail.length ? `mail handled by ${r.mail.join(', ')}` : 'no mail records found'}.
          </p>
          <Links hits={r.byHand} />
        </>
      );
    }
    case 'domain': {
      const r = result.data;
      const dns = Object.entries(r.dns).filter(([, v]) => v && v.length);
      return (
        <>
          <Heading>{r.domain}</Heading>
          {r.registration ? (
            <p className="t-footnote">
              {[r.registration.registrar && `Registrar ${r.registration.registrar}`, r.registration.registered && `registered ${r.registration.registered.slice(0, 10)}`, r.registration.expires && `expires ${r.registration.expires.slice(0, 10)}`].filter(Boolean).join(' · ') || 'The registry says little.'}
            </p>
          ) : (
            <p className="t-footnote">The registry didn’t answer.</p>
          )}
          {dns.length > 0 && (
            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
              {dns.map(([type, values]) => (
                <li key={type} className="t-footnote" style={{ wordBreak: 'break-all' }}>
                  {type}: {(values ?? []).join(' · ')}
                </li>
              ))}
            </ul>
          )}
          <p className="t-footnote" style={{ marginTop: '0.4rem' }}>
            {r.names.length} name{r.names.length === 1 ? '' : 's'} with certificates{r.names.length ? `, like ${r.names.slice(0, 4).join(', ')}` : ''}.
            {r.archive ? ' The Internet Archive has a copy.' : ''}
          </p>
        </>
      );
    }
    case 'phone': {
      const r = result.data;
      return (
        <>
          <Heading>{r.international}</Heading>
          <p className="t-footnote">
            {r.valid ? 'A valid number' : 'Doesn’t read as a valid number'}
            {r.country ? ` · ${r.country}` : ''} · national {r.national}
          </p>
        </>
      );
    }
    case 'dossier': {
      const r = result.data;
      return (
        <>
          <Heading>{r.subject}</Heading>
          {r.coordinates && (
            <p className="t-footnote">
              {r.coordinates.lat.toFixed(5)}, {r.coordinates.lon.toFixed(5)}
            </p>
          )}
          {r.wikipedia?.extract && <p className="t-subheadline" style={{ maxHeight: 160, overflow: 'auto' }}>{r.wikipedia.extract}</p>}
          {r.wikidata && factLines(r.wikidata).length > 0 && (
            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
              {factLines(r.wikidata).map((t) => (
                <li key={t} className="t-footnote">{t}</li>
              ))}
            </ul>
          )}
          {r.osm && <p className="t-footnote" style={{ marginTop: '0.4rem' }}>OpenStreetMap: {r.osm.name}{r.osm.kind ? ` — ${r.osm.kind}` : ''}</p>}
          {!r.wikipedia && !r.osm && <p className="t-footnote">Nothing matched in the reference sources. Try the full name.</p>}
          <Links hits={[...(r.wikipedia ? [{ site: 'Wikipedia', url: r.wikipedia.url }] : []), ...(r.wikidata ? [{ site: 'Wikidata', url: r.wikidata.url }] : []), ...(r.osm?.osmUrl ? [{ site: 'OpenStreetMap', url: r.osm.osmUrl }] : []), ...r.links]} />
        </>
      );
    }
    case 'company': {
      const r = result.data;
      return (
        <>
          <Heading>{r.company}</Heading>
          {r.domain && <p className="t-footnote">{r.domain}</p>}
          {r.wikipedia?.extract && <p className="t-subheadline" style={{ maxHeight: 140, overflow: 'auto' }}>{r.wikipedia.extract}</p>}
          {r.wikidata && factLines(r.wikidata).length > 0 && (
            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
              {factLines(r.wikidata).map((t) => (
                <li key={t} className="t-footnote">{t}</li>
              ))}
            </ul>
          )}
          {r.registration && (
            <p className="t-footnote" style={{ marginTop: '0.4rem' }}>
              {[r.registration.registration?.registrar && `Registrar ${r.registration.registration.registrar}`, r.registration.registration?.registered && `registered ${r.registration.registration.registered.slice(0, 10)}`, r.registration.names.length && `${r.registration.names.length} certificate name${r.registration.names.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || 'Website registration looked up.'}
            </p>
          )}
          <Links hits={[...(r.wikipedia ? [{ site: 'Wikipedia', url: r.wikipedia.url }] : []), ...(r.github ? [{ site: `@${r.github.login} on GitHub`, url: r.github.url }] : []), ...r.links]} />
          {!r.wikipedia && !r.registration && !r.github && <p className="t-footnote">Nothing public turned up. Try the exact name or its website.</p>}
        </>
      );
    }
  }
};

interface DialogProps {
  notebook: Notebook;
  documents: DocumentNote[];
  onAddDoc: (doc: DocumentNote) => void;
  onUpdateDoc: (docId: string, patch: Partial<DocumentNote>) => void;
  onOpenDoc: (docId: string) => void;
  onClose: () => void;
}

/** Look something up for a case: ask, read the answer, and save it to the case's Sources with where it came from and when. */
export const InvestigateDialog: React.FC<DialogProps> = ({ notebook, documents, onAddDoc, onUpdateDoc, onOpenDoc, onClose }) => {
  const [tab, setTab] = useState<Tab>('page');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [saved, setSaved] = useState<{ id: string; title: string }[]>([]);
  const meta = TABS.find((t) => t.value === tab)!;

  const run = async () => {
    const asked = input.trim();
    if (!asked || busy) return;
    setBusy(true);
    setProblem(null);
    setResult(null);
    try {
      if (tab === 'phone') setResult({ kind: 'phone', data: readPhone(asked) });
      else if (tab === 'page') setResult({ kind: 'page', data: await lookUp.page(asked) });
      else if (tab === 'username') setResult({ kind: 'username', data: await lookUp.username(asked) });
      else if (tab === 'email') setResult({ kind: 'email', data: await lookUp.email(asked) });
      else if (tab === 'dossier') setResult({ kind: 'dossier', data: await lookUp.dossier({ q: asked }) });
      else if (tab === 'company') setResult({ kind: 'company', data: await lookUp.company(looksLikeDomain(asked) ? { domain: asked } : { name: asked }) });
      else setResult({ kind: 'domain', data: await lookUp.domain(asked) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!result) return;
    const { source, at } = sourceOf(result);
    const made = saveToCase(notebook, documents, source, at);
    onAddDoc(made.add);
    if (made.logId && made.logContent) onUpdateDoc(made.logId, { content: made.logContent });
    setSaved((list) => [...list, { id: made.add.id, title: source.title }]);
    setResult(null);
    setInput('');
  };

  // Escape is the sheet's own; Enter in the field asks.
  useEffect(() => setProblem(null), [tab]);

  return (
    <Sheet open onClose={onClose} title="Look something up" subtitle={`For the case “${notebook.name}”`} width={640}>
      <div style={{ padding: '0.5rem 1.25rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
        <SegmentedControl ariaLabel="What to look up" value={tab} onChange={(t) => { setTab(t); setResult(null); }} options={TABS.map((t) => ({ value: t.value, label: t.label }))} />
        <p className="t-footnote">{meta.what}</p>
        <div className="settings-input-row">
          <input
            className="settings-input"
            aria-label={meta.label}
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void run()}
            placeholder={meta.placeholder}
            spellCheck={false}
            autoComplete="off"
          />
          <button type="button" className="btn-modern-primary" onClick={() => void run()} disabled={busy || !input.trim()}>
            {busy ? <Loader2 size={14} className="spin" /> : null}
            {busy ? 'Looking…' : 'Look up'}
          </button>
        </div>
        {problem && (
          <p className="settings-note" data-tone="error">
            {problem}
          </p>
        )}
        {result && (
          <div className="settings-card" style={{ margin: 0 }}>
            <Answer result={result} />
            <div style={{ marginTop: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <button type="button" className="btn-modern-primary" onClick={save}>
                Save to the case
              </button>
              <span className="t-footnote">It goes in Sources, with where it came from and when, and a line in the log.</span>
            </div>
          </div>
        )}
        {saved.length > 0 && (
          <div>
            {saved.map((s) => (
              <p key={s.id} className="t-footnote" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', margin: '0.15rem 0' }}>
                <CheckCircle2 size={13} style={{ color: 'var(--accent-emerald, #30a46c)' }} /> Saved “{s.title}”.{' '}
                <button type="button" className="settings-link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => { onOpenDoc(s.id); onClose(); }}>
                  Open it
                </button>
              </p>
            ))}
          </div>
        )}
        <p className="t-footnote" style={{ color: 'var(--text-faint)' }}>
          Public sources only: each look-up asks places anyone can ask without signing in, one request at a time. Nothing is signed in as anyone.
        </p>
      </div>
    </Sheet>
  );
};

/** Listens for openInvestigation() and shows the dialog for that case. */
export const InvestigateHost: React.FC<{
  documents: DocumentNote[];
  notebooks: Notebook[];
  onAddDoc: (doc: DocumentNote) => void;
  onUpdateDoc: (docId: string, patch: Partial<DocumentNote>) => void;
  onOpenDoc: (docId: string) => void;
}> = ({ documents, notebooks, onAddDoc, onUpdateDoc, onOpenDoc }) => {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => setId((e as CustomEvent<string>).detail);
    window.addEventListener(INVESTIGATE_EVENT, onOpen);
    return () => window.removeEventListener(INVESTIGATE_EVENT, onOpen);
  }, []);
  const notebook = id ? notebooks.find((n) => n.id === id) : undefined;
  if (!notebook) return null;
  return <InvestigateDialog notebook={notebook} documents={documents} onAddDoc={onAddDoc} onUpdateDoc={onUpdateDoc} onOpenDoc={onOpenDoc} onClose={() => setId(null)} />;
};
