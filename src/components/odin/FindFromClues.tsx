import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, Crosshair, Loader2, Plus, X } from 'lucide-react';
import type { Notebook } from '../../types';
import { FindProblem, KINDS, MAX_CLUES, findPlaces, type Clue, type FoundPlaces, type Place, type PlaceKind } from '../../lib/odin/findPlaces';
import { placesSource, type SourcePage } from '../../lib/osint/cases';
import { runSteps, viewAroundNow } from '../../lib/odin/globeActions';
import { SegmentedControl } from '../ui/SegmentedControl';

/** A place's point through Odin's geocoder (Google with the server's key, else OpenStreetMap). */
async function pointOfPlace(place: string): Promise<{ lat: number; lon: number } | null> {
  const coordinates = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(place);
  if (coordinates) return { lat: Number(coordinates[1]), lon: Number(coordinates[2]) };
  try {
    const response = await fetch(`/api/geocode?q=${encodeURIComponent(place)}`, { signal: AbortSignal.timeout(8000) });
    const got = (await response.json()) as { results?: { geometry?: { location?: { lat: number; lng: number } } }[] };
    const at = got.results?.[0]?.geometry?.location;
    return at && Number.isFinite(at.lat) && Number.isFinite(at.lng) ? { lat: at.lat, lon: at.lng } : null;
  } catch {
    return null;
  }
}

const RADII = [500, 1000, 2000, 5000, 10000, 25000];
const WITHIN = [25, 50, 100, 150, 300, 500, 1000, 2000];
const OTHER = '__tag__';
const words = (m: number) => (m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${m} m`);
/** A typed `key=value` can be committed as a custom OpenStreetMap tag; buildQuery checks it for real. */
const looksLikeTag = (s: string) => s.includes('=');

/**
 * A searchable picker over the place kinds (placeKinds.mjs): type and the list filters by name, section,
 * keyword and the OpenStreetMap tag behind it, so "water", "rail" or "power" finds the right kinds without
 * knowing OSM's words. A typed `key=value` can be used as a custom tag; the query builder has the last word
 * on whether it's allowed. Replaces the old flat dropdown so the 60-odd kinds are easy to find.
 */
const KindCombobox: React.FC<{ value: string; tag: string; onChange: (value: string, tag: string) => void; label: string }> = ({ value, tag, onChange, label }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const blurTimer = useRef<number | undefined>(undefined);

  const display = value === OTHER ? tag : KINDS.find((k) => k.id === value)?.label ?? '';

  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return KINDS;
    return KINDS.filter((k) => {
      const hay = `${k.label} ${k.group ?? ''} ${k.keywords ?? ''} ${k.id} ${k.filter}`.toLowerCase();
      return terms.every((w) => hay.includes(w));
    });
  }, [query]);

  const typedTag = query.trim();
  const offerTag = open && looksLikeTag(typedTag);
  type Opt = { kind: PlaceKind } | { customTag: string };
  const options: Opt[] = useMemo(() => [...(offerTag ? [{ customTag: typedTag } as Opt] : []), ...results.map((k) => ({ kind: k }) as Opt)], [offerTag, typedTag, results]);

  const commit = (opt: Opt | undefined) => {
    if (!opt) return;
    if ('customTag' in opt) onChange(OTHER, opt.customTag);
    else onChange(opt.kind.id, '');
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        commit(options[active]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  // Render the kinds in their sections, but keep one flat index for the keyboard.
  let flat = offerTag ? 1 : 0;
  let lastGroup = '';
  return (
    <span style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <input
        className="settings-input"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-autocomplete="list"
        value={open ? query : display}
        placeholder="Search places (e.g. church, water, power)…"
        spellCheck={false}
        onFocus={() => { window.clearTimeout(blurTimer.current); setOpen(true); setQuery(''); setActive(0); }}
        onBlur={() => { blurTimer.current = window.setTimeout(() => setOpen(false), 150); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKeyDown}
        style={{ width: '100%' }}
      />
      {open && options.length > 0 && (
        <ul role="listbox" aria-label={`${label}: choices`} className="kind-menu" onMouseDown={(e) => e.preventDefault()}>
          {offerTag && (
            <li
              role="option"
              aria-selected={active === 0}
              data-active={active === 0 || undefined}
              className="kind-option kind-option-tag"
              onMouseEnter={() => setActive(0)}
              onClick={() => commit({ customTag: typedTag })}
            >
              Use the tag <code>{typedTag}</code>
            </li>
          )}
          {results.map((k) => {
            const index = flat++;
            const header = k.group && k.group !== lastGroup ? ((lastGroup = k.group), k.group) : null;
            return (
              <React.Fragment key={k.id}>
                {header && <li className="kind-group" aria-hidden="true">{header}</li>}
                <li
                  role="option"
                  aria-selected={active === index}
                  data-active={active === index || undefined}
                  data-kind-id={k.id}
                  className="kind-option"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => commit({ kind: k })}
                >
                  {k.label}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      )}
    </span>
  );
};

interface PanelProps {
  /** The investigations a finding can be saved to. */
  cases: Notebook[];
  onSave: (caseId: string, source: SourcePage, at: string) => void;
}

/**
 * Odin → Find from clues: "a church within 150 m of a river and 300 m of a railway, near Aarhus". The way geolocation
 * investigators use Overpass Turbo and OpenStreetMap, without writing the query: pick what to find and what it is near,
 * near a place or in whatever the globe is showing now. Matches show on the globe, and a search can be saved to an
 * investigation's Findings with the query that found it.
 */
export const FindFromClues: React.FC<PanelProps> = ({ cases, onSave }) => {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState<'place' | 'view'>('place');
  const [where, setWhere] = useState('');
  const [radiusM, setRadiusM] = useState(2000);
  const [target, setTarget] = useState('church');
  const [targetTag, setTargetTag] = useState('');
  const [name, setName] = useState('');
  const [clues, setClues] = useState<{ what: string; tag: string; withinM: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<FoundPlaces | null>(null);
  const [centre, setCentre] = useState<{ lat: number; lon: number } | null>(null);
  const [caseId, setCaseId] = useState('');
  const [saved, setSaved] = useState(false);

  const kindOf = (id: string, tag: string) => (id === OTHER ? tag.trim() : id);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setFound(null);
    setSaved(false);
    try {
      let point: { lat: number; lon: number };
      let radius = radiusM;
      let whereWords: string;
      if (area === 'view') {
        const view = viewAroundNow();
        if (!view) throw new FindProblem('Open Odin’s globe and move it to where you want to look, then try again.');
        point = { lat: view.lat, lon: view.lon };
        radius = view.radiusM;
        whereWords = 'your current view';
      } else {
        if (!where.trim()) throw new FindProblem('Near where? Write a place, or coordinates like 56.16, 10.20.');
        const at = await pointOfPlace(where.trim());
        if (!at) throw new FindProblem(`No place called “${where.trim()}” was found. Try it with its country, or write coordinates.`);
        point = at;
        whereWords = where.trim();
      }
      setCentre(point);
      const spec = { ...point, radiusM: radius, target: kindOf(target, targetTag), name, clues: clues.map((c): Clue => ({ what: kindOf(c.what, c.tag), withinM: c.withinM })) };
      setFound(await findPlaces(spec, whereWords));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const label = (p: Place) => p.name || (found ? found.asked.split(' within ')[0] : 'Match');
  const show = async (places: Place[]) => {
    if (!centre) return;
    const single = places.length === 1;
    try {
      await runSteps(
        [
          { do: 'fly_to_location', query: single ? `${places[0].lat.toFixed(5)}, ${places[0].lon.toFixed(5)}` : `${centre.lat.toFixed(5)}, ${centre.lon.toFixed(5)}`, rangeM: single ? 500 : Math.max(1500, (found?.spec.radiusM ?? radiusM) * 3) },
          { do: 'annotate_map', clearPrevious: true, annotations: places.slice(0, 40).map((p) => ({ type: 'pin', latitude: p.lat, longitude: p.lon, label: label(p) })) },
        ],
        { budgetMs: 8000, by: 'you' },
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const save = () => {
    if (!found || !caseId) return;
    onSave(caseId, placesSource(found), found.fetchedAt);
    setSaved(true);
  };

  return (
    <div className="hud-panel" style={{ padding: '0.6rem 0.9rem', display: 'flex', flexDirection: 'column', gap: '0.55rem', flexShrink: 0 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="btn-modern-ghost" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', justifyContent: 'flex-start', padding: '0.2rem 0.1rem', width: '100%' }}>
        <Crosshair size={14} /> <span className="t-headline">Find a place from clues</span>
        <ChevronDown size={14} style={{ marginLeft: 'auto', transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 160ms' }} />
      </button>
      {open && (
        <>
          <p className="t-footnote">What the investigators do with Overpass Turbo and OpenStreetMap, without writing the query: say what you’re looking for and what it is close to.</p>
          <SegmentedControl
            size="small"
            ariaLabel="Where to look"
            value={area}
            onChange={(v) => { setArea(v); setFound(null); setProblem(null); }}
            options={[
              { value: 'place', label: 'Near a place' },
              { value: 'view', label: 'In my current view' },
            ]}
          />
          {area === 'place' ? (
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              <input className="settings-input" aria-label="Near" value={where} onChange={(e) => setWhere(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void run()} placeholder="Near… (a place, or 56.16, 10.20)" spellCheck={false} style={{ flex: 1, minWidth: 0 }} />
              <select className="settings-input" aria-label="Within" value={radiusM} onChange={(e) => setRadiusM(Number(e.target.value))} style={{ width: 95 }}>
                {RADII.map((r) => (
                  <option key={r} value={r}>
                    within {words(r)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="t-footnote" style={{ margin: 0 }}>Searches whatever Odin’s globe is showing now (up to a 25 km patch of its middle). Move the globe to frame what you want.</p>
          )}
          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            <span className="t-footnote" style={{ width: 62 }}>Looking for</span>
            <KindCombobox label="Looking for" value={target} tag={targetTag} onChange={(v, t) => { setTarget(v); setTargetTag(t); }} />
          </div>
          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            <span className="t-footnote" style={{ width: 62 }}>Named</span>
            <input className="settings-input" aria-label="Part of its name" value={name} onChange={(e) => setName(e.target.value)} placeholder="part of its name (optional)" spellCheck={false} style={{ flex: 1, minWidth: 0 }} />
          </div>
          {clues.map((c, i) => (
            <div key={i} style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <span className="t-footnote" style={{ width: 62 }}>and within</span>
              <select className="settings-input" aria-label={`Clue ${i + 1}: how close`} value={c.withinM} onChange={(e) => setClues((l) => l.map((x, j) => (j === i ? { ...x, withinM: Number(e.target.value) } : x)))} style={{ width: 80 }}>
                {WITHIN.map((w) => (
                  <option key={w} value={w}>
                    {words(w)}
                  </option>
                ))}
              </select>
              <KindCombobox label={`Clue ${i + 1}`} value={c.what} tag={c.tag} onChange={(v, t) => setClues((l) => l.map((x, j) => (j === i ? { ...x, what: v, tag: t } : x)))} />
              <button type="button" className="icon-btn" aria-label={`Remove clue ${i + 1}`} onClick={() => setClues((l) => l.filter((_, j) => j !== i))}>
                <X size={13} />
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {clues.length < MAX_CLUES && (
              <button type="button" className="btn-modern-ghost" onClick={() => setClues((l) => [...l, { what: 'river', tag: '', withinM: 150 }])} style={{ fontSize: '0.75rem' }}>
                <Plus size={12} /> Add a clue
              </button>
            )}
            <button type="button" className="btn-modern-primary" onClick={() => void run()} disabled={busy} style={{ marginLeft: 'auto' }}>
              {busy ? <Loader2 size={14} className="spin" /> : null}
              {busy ? 'Looking…' : 'Find'}
            </button>
          </div>
          {problem && (
            <p className="settings-note" data-tone="error">
              {problem}
            </p>
          )}
          {found && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div className="t-headline">
                {found.places.length === 0 ? 'Nothing matched' : `${found.places.length}${found.more ? '+' : ''} place${found.places.length === 1 ? '' : 's'}`}
              </div>
              <p className="t-footnote">{found.asked}. Map data © OpenStreetMap contributors.</p>
              {found.places.length > 0 && (
                <>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="btn-modern-secondary" onClick={() => void show(found.places)}>
                      Show all on the globe
                    </button>
                    {cases.length > 0 && (
                      <>
                        <select className="settings-input" aria-label="Save to which case" value={caseId} onChange={(e) => { setCaseId(e.target.value); setSaved(false); }} style={{ width: 160 }}>
                          <option value="">Save to a case…</option>
                          {cases.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name}
                            </option>
                          ))}
                        </select>
                        <button type="button" className="btn-modern-secondary" onClick={save} disabled={!caseId || saved}>
                          {saved ? 'Saved to Findings' : 'Save'}
                        </button>
                      </>
                    )}
                  </div>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 180, overflowY: 'auto' }}>
                    {found.places.slice(0, 40).map((p) => (
                      <li key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.25rem 0', borderBottom: '1px solid var(--border-subtle)' }}>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span className="t-subheadline" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {p.name || p.kind || p.id}
                          </span>
                          <span className="t-footnote">
                            {words(p.distanceM)} from the middle ·{' '}
                            <a href={p.osmUrl} target="_blank" rel="noreferrer" className="settings-link">
                              OpenStreetMap
                            </a>
                          </span>
                        </span>
                        <button type="button" className="btn-modern-ghost" onClick={() => void show([p])} style={{ fontSize: '0.75rem' }}>
                          Show
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
