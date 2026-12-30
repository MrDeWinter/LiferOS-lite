import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Newspaper, RefreshCw, ExternalLink, Search } from 'lucide-react';
// Same plain-English wording the globe's event detail card uses, so an event
// reads identically in both places.
import {
  eventTitle,
  describeEvent,
  cleanPlace,
  timeAgo,
  countryName,
  onePerArticle,
  storyKey,
  atStoryPlaces,
  outletCount,
  KIND_SHORT,
  TIME_FRAME_OPTIONS,
  timeFrameLabel,
  loadingProgress,
} from '../../core/gods-eye-view/src/layers/worldEvents/describe.js';

interface GdeltEvent {
  id: string;
  actor1: string | null;
  actor2: string | null;
  category: string | null;
  eventRootCode: string | null;
  quadClass: number | null;
  goldstein: number;
  avgTone: number;
  numMentions: number;
  numSources: number;
  place: string | null;
  placeLevel: 'country' | 'region' | 'place';
  country: string | null;
  dateAdded: string | null;
  sourceUrl: string | null;
}

/** Server response for one time frame (core/gods-eye-view/server/providers/space/gdelt.js). */
interface EventsSnapshot {
  range: string;
  complete: boolean;
  loadedSlots: number;
  totalSlots: number;
  totalEvents: number;
  events: GdeltEvent[];
}

type SortKey = 'newest' | 'reported' | 'hostile' | 'friendly';

interface FeedFilters {
  timeFrame: string;
  query: string;
  country: string; // '' = all
  type: string; // '' = all, 'kind:<1-4>' = broad kind, 'cat:<name>' = specific type
  sort: SortKey;
}

const QUAD_BADGE: Record<number, string> = {
  1: 'badge-cyan',
  2: 'badge-emerald',
  3: 'badge-amber',
  4: 'badge-rose',
};

const SORT_LABELS: Record<SortKey, string> = {
  newest: 'Newest first',
  reported: 'Most reported',
  hostile: 'Most hostile first',
  friendly: 'Most friendly first',
};

const REFRESH_MS = 120_000; // server itself only refreshes every 15 min; this just re-reads that cache
const PROGRESS_POLL_MS = 3000; // while older files for a long time frame are still loading server-side
const PAGE_SIZE = 40;
const TIME_FRAME_IDS: string[] = TIME_FRAME_OPTIONS.map((o: { id: string }) => o.id);
const DEFAULT_FILTERS: FeedFilters = { timeFrame: '15m', query: '', country: '', type: '', sort: 'newest' };
const STORAGE_KEY = 'liferos.newsFeed.filters.v1';

// Filters are a per-viewer convenience, so browser storage is fine — but it
// can be unavailable (private windows, blocked site data), so never rely on it.
function loadSavedFilters(): FeedFilters {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      return {
        timeFrame: TIME_FRAME_IDS.includes(saved.timeFrame) ? saved.timeFrame : '15m',
        query: '',
        country: typeof saved.country === 'string' ? saved.country : '',
        type: typeof saved.type === 'string' ? saved.type : '',
        sort: saved.sort in SORT_LABELS ? saved.sort : 'newest',
      };
    }
  } catch {
    // storage unavailable or malformed — fall back to defaults
  }
  return DEFAULT_FILTERS;
}

function saveFilters(filters: FeedFilters) {
  try {
    const { timeFrame, country, type, sort } = filters;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ timeFrame, country, type, sort }));
  } catch {
    // storage unavailable — filters just won't be remembered
  }
}

function matchesType(ev: GdeltEvent, type: string): boolean {
  if (!type) return true;
  if (type.startsWith('kind:')) return String(ev.quadClass) === type.slice(5);
  if (type.startsWith('cat:')) return (ev.category || 'Other') === type.slice(4);
  return true;
}

function compareEvents(sort: SortKey) {
  // Outlets first: one article repeating a story counts as many mentions.
  const byReports = (a: GdeltEvent, b: GdeltEvent) => b.numSources - a.numSources || b.numMentions - a.numMentions;
  switch (sort) {
    case 'reported':
      return byReports;
    case 'hostile':
      return (a: GdeltEvent, b: GdeltEvent) => a.goldstein - b.goldstein || byReports(a, b);
    case 'friendly':
      return (a: GdeltEvent, b: GdeltEvent) => b.goldstein - a.goldstein || byReports(a, b);
    case 'newest':
    default:
      return (a: GdeltEvent, b: GdeltEvent) =>
        (b.dateAdded || '').localeCompare(a.dateAdded || '') || byReports(a, b);
  }
}

/** Distinct articles per value — so the counts in the dropdowns match the
 * number of cards you'll actually see after picking that option. */
function countArticles(events: GdeltEvent[], keyOf: (ev: GdeltEvent) => string | null) {
  const perKey = new Map<string, Set<string>>();
  for (const ev of events) {
    const key = keyOf(ev);
    if (!key) continue;
    if (!perKey.has(key)) perKey.set(key, new Set());
    perKey.get(key)!.add(storyKey(ev));
  }
  return new Map([...perKey].map(([key, articles]) => [key, articles.size]));
}

// Solid background, not a translucent one: Chrome paints a <select>'s open
// list with the control's own background, so a see-through one gave
// white-on-white options that only showed up when hovered.
const controlStyle: React.CSSProperties = {
  background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-xs)',
  color: 'var(--text-main)',
  fontSize: '0.75rem',
  padding: '0.35rem 0.5rem',
  outline: 'none',
  minWidth: 0,
};

/**
 * A real news feed of the same GDELT world-events data the God's Eye View
 * globe renders as map layers — reads the same server-cached endpoint
 * (`/api/gdelt-events`), so this costs nothing extra to show. Search, country,
 * event-type and sort all run in the browser over the already-loaded pool.
 * Rendered by LiferOS's own React tree (not inside the Cesium-mounted app), so
 * it only ever shows in the embedded wing layout — God's Eye View's own
 * fullscreen mode covers this column like everything else on the page.
 */
export const NewsFeedPanel: React.FC = () => {
  const [snapshot, setSnapshot] = useState<EventsSnapshot | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [lastFetched, setLastFetched] = useState<number | null>(null);
  const [filters, setFilters] = useState<FeedFilters>(loadSavedFilters);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const abortRef = useRef<AbortController | null>(null);
  const pollRef = useRef<number | null>(null);
  const timeFrameRef = useRef(filters.timeFrame);
  timeFrameRef.current = filters.timeFrame;
  // Each story at its one place, as Odin's map has it, so a story isn't
  // also listed under the countries it only mentions.
  const events = useMemo(() => atStoryPlaces(snapshot?.events ?? []) as GdeltEvent[], [snapshot]);

  const load = () => {
    if (pollRef.current) window.clearTimeout(pollRef.current);
    pollRef.current = null;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const range = timeFrameRef.current;
    setStatus('loading');
    fetch(`/api/gdelt-events?range=${encodeURIComponent(range)}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: EventsSnapshot) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.events)) throw new Error('Malformed events response');
        setSnapshot(data);
        setStatus('ready');
        setLastFetched(Date.now());
        // Older files for this time frame are still arriving on the server —
        // ask again shortly so the feed fills in.
        if (!data.complete) pollRef.current = window.setTimeout(load, PROGRESS_POLL_MS);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.warn('[NewsFeedPanel] fetch failed:', err);
        setStatus('error');
      });
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, REFRESH_MS);
    return () => {
      clearInterval(interval);
      if (pollRef.current) window.clearTimeout(pollRef.current);
      abortRef.current?.abort();
    };
  }, [filters.timeFrame]);

  const updateFilters = (patch: Partial<FeedFilters>) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch };
      saveFilters(next);
      return next;
    });
    setVisibleCount(PAGE_SIZE);
  };

  const countryCounts = useMemo(
    () => [...countArticles(events, countryName)].sort((a, b) => a[0].localeCompare(b[0])),
    [events],
  );
  const typeCounts = useMemo(
    () => [...countArticles(events, (ev) => ev.category || 'Other')].sort((a, b) => b[1] - a[1]),
    [events],
  );
  const kindCounts = useMemo(
    () => countArticles(events, (ev) => (ev.quadClass ? String(ev.quadClass) : null)),
    [events],
  );
  const totalArticles = useMemo(() => (onePerArticle(events) as GdeltEvent[]).length, [events]);

  const stories = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const matching = events.filter((ev) => {
      if (filters.country && countryName(ev) !== filters.country) return false;
      if (!matchesType(ev, filters.type)) return false;
      if (!query) return true;
      const haystack = `${eventTitle(ev)} ${describeEvent(ev)} ${ev.place || ''} ${ev.actor1 || ''} ${ev.actor2 || ''}`.toLowerCase();
      return haystack.includes(query);
    });
    // Filter first, then collapse to one card per article: an article coded
    // as both "Talks" and "Criticism" still shows up under a Criticism filter.
    return onePerArticle([...matching].sort(compareEvents(filters.sort))) as GdeltEvent[];
  }, [events, filters]);

  // A saved country/type that isn't in the current pool still needs an
  // <option>, or the select would silently show the wrong value.
  const savedCountryMissing = filters.country && !countryCounts.some(([name]) => name === filters.country);
  const savedTypeMissing =
    filters.type.startsWith('cat:') && !typeCounts.some(([name]) => `cat:${name}` === filters.type);
  const filtersActive = Boolean(filters.query || filters.country || filters.type);
  const switchingTimeFrame = snapshot?.range !== filters.timeFrame;
  const period = timeFrameLabel(filters.timeFrame);
  const progress = switchingTimeFrame ? null : loadingProgress(snapshot);
  const capped = Boolean(snapshot && snapshot.totalEvents > snapshot.events.length);

  return (
    <div className="hud-panel" style={{ padding: '1.15rem', flex: 1, minHeight: '320px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Newspaper size={16} color="var(--cyan)" />
          <span style={{ fontSize: '0.875rem', fontWeight: 700 }}>World Events Feed</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span className="hud-badge badge-cyan" style={{ fontSize: '0.625rem' }}>GDELT 2.0</span>
          <button onClick={load} className="btn-hud-secondary" style={{ padding: '0.2rem 0.4rem' }} title="Refresh now" aria-label="Refresh feed">
            <RefreshCw size={12} className={status === 'loading' ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Search + filters */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.5rem' }}>
        <label style={{ ...controlStyle, display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.35rem 0.55rem', cursor: 'text' }}>
          <Search size={12} color="var(--text-muted)" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => updateFilters({ query: e.target.value })}
            placeholder="Search headlines, people or places…"
            aria-label="Search the feed"
            style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-main)', fontSize: '0.75rem' }}
          />
        </label>
        {/* Time frame — every option visible at once, one click to switch */}
        <div role="group" aria-label="Time frame" style={{ display: 'grid', gridTemplateColumns: `repeat(${TIME_FRAME_OPTIONS.length}, minmax(0, 1fr))`, gap: '0.3rem' }}>
          {TIME_FRAME_OPTIONS.map((option: { id: string; short: string; long: string }) => {
            const active = option.id === filters.timeFrame;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                title={`Show events from ${option.long}`}
                onClick={() => updateFilters({ timeFrame: option.id })}
                style={{
                  fontSize: '0.6875rem',
                  padding: '0.3rem 0',
                  borderRadius: 'var(--radius-xs)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  border: `1px solid ${active ? 'var(--cyan)' : 'var(--border-subtle)'}`,
                  background: active ? 'rgba(34, 211, 238, 0.12)' : 'var(--bg-input)',
                  color: active ? 'var(--cyan)' : 'var(--text-secondary)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {option.short}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.4rem' }}>
          <select
            value={filters.country}
            onChange={(e) => updateFilters({ country: e.target.value })}
            aria-label="Filter by country"
            style={controlStyle}
          >
            <option value="">All countries</option>
            {savedCountryMissing && <option value={filters.country}>{filters.country} (0)</option>}
            {countryCounts.map(([name, count]) => (
              <option key={name} value={name}>{name} ({count})</option>
            ))}
          </select>
          <select
            value={filters.type}
            onChange={(e) => updateFilters({ type: e.target.value })}
            aria-label="Filter by type of event"
            style={controlStyle}
          >
            <option value="">All event types</option>
            <optgroup label="Broad">
              {Object.entries(KIND_SHORT).map(([kind, label]) => (
                <option key={kind} value={`kind:${kind}`}>{label} ({kindCounts.get(kind) || 0})</option>
              ))}
            </optgroup>
            <optgroup label="Specific">
              {savedTypeMissing && <option value={filters.type}>{filters.type.slice(4)} (0)</option>}
              {typeCounts.map(([name, count]) => (
                <option key={name} value={`cat:${name}`}>{name} ({count})</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', minWidth: 0 }}>
            {switchingTimeFrame
              ? `Loading events from ${period}…`
              : filtersActive
                ? `${stories.length} of ${totalArticles} stories match`
                : capped
                  ? `The ${totalArticles} most-reported stories from ${period}`
                  : `${totalArticles} stories from ${period}`}
            {filtersActive && (
              <button
                onClick={() => updateFilters({ query: '', country: '', type: '' })}
                className="btn-hud-ghost"
                style={{ padding: '0.1rem 0.3rem', fontSize: '0.6875rem', color: 'var(--cyan)' }}
              >
                Clear filters
              </button>
            )}
          </span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
            Sort by
            <select
              value={filters.sort}
              onChange={(e) => updateFilters({ sort: e.target.value as SortKey })}
              aria-label="Sort the feed"
              style={{ ...controlStyle, fontSize: '0.6875rem', padding: '0.2rem 0.35rem' }}
            >
              {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                <option key={key} value={key}>{SORT_LABELS[key]}</option>
              ))}
            </select>
          </label>
        </div>
        {progress && (
          <div role="status" style={{ fontSize: '0.6875rem', color: 'var(--cyan)' }}>{progress}</div>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {status === 'loading' && events.length === 0 && (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Loading real-time events…</div>
        )}
        {status === 'error' && events.length === 0 && (
          <div style={{ fontSize: '0.75rem', color: 'var(--amber)' }}>
            Couldn't reach the news source (GDELT) just now. It will try again automatically in a couple of minutes, or use the refresh button.
          </div>
        )}
        {status === 'ready' && !switchingTimeFrame && stories.length === 0 && (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {filtersActive ? 'No stories match these filters.' : `No stories from ${period}.`}
          </div>
        )}
        {stories.slice(0, visibleCount).map((ev) => {
          const place = cleanPlace(ev.place) || ev.country || '';
          const badgeClass = ev.quadClass ? QUAD_BADGE[ev.quadClass] : 'badge-indigo';
          return (
            <a
              key={ev.id}
              href={ev.sourceUrl || undefined}
              target="_blank"
              rel="noreferrer"
              className="hud-card"
              style={{ padding: '0.6rem 0.7rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', textDecoration: 'none', color: 'inherit' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                <span className={`hud-badge ${badgeClass}`} style={{ fontSize: '0.625rem' }}>{ev.category || 'Event'}</span>
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>{timeAgo(ev.dateAdded) || ''}</span>
              </div>
              <div style={{ fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.3 }}>{eventTitle(ev)}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>{describeEvent(ev)}</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                <span>{place}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', whiteSpace: 'nowrap' }}>
                  {outletCount(ev)} <ExternalLink size={10} />
                </span>
              </div>
            </a>
          );
        })}
        {stories.length > visibleCount && (
          <button
            onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            className="btn-hud-secondary"
            style={{ justifyContent: 'center', fontSize: '0.75rem', padding: '0.35rem' }}
          >
            Show {Math.min(PAGE_SIZE, stories.length - visibleCount)} more
          </button>
        )}
      </div>

      {lastFetched && (
        <div style={{ fontSize: '0.625rem', color: 'var(--text-faint)', marginTop: '0.5rem', textAlign: 'right' }}>
          Refreshed {Math.max(0, Math.round((Date.now() - lastFetched) / 1000))}s ago
        </div>
      )}
    </div>
  );
};
