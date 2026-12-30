import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, StarOff, Link2, Copy, ExternalLink, X, Plus, Loader2, KeyRound, Check, Clock, Library, Sparkles, Clapperboard } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { searchGifs, trendingGifs, GiphyError, type GifItem, type GifPage } from '../../lib/giphy';
import { gifFromLink, libraryTags, markUsed, normalizeTag, removeGif, saveGif, updateTags, useGifLibrary, type SavedGif } from '../../lib/gifLibrary';
import { openSettings, useSettings } from '../../lib/settings';
import { EVERYDAY_TOPICS, FILM_TECHNIQUES } from '../../data/gifTopics';
import { revealElements } from '../../lib/motion';
import '../ui/overlays.css';

type Tab = 'giphy' | 'library' | 'recent';

interface GifLibraryProps {
  /** browse: the library page (click shows details). pick: choosing a GIF for a document or cover. */
  mode: 'browse' | 'pick';
  onPick?: (gif: GifItem) => void;
  currentUserId?: string;
}

// ---- Tag editor ---------------------------------------------------------------

const TagEditor: React.FC<{ tags: string[]; onChange: (tags: string[]) => void; suggestions?: string[] }> = ({ tags, onChange, suggestions = [] }) => {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const parts = raw.split(',').map(normalizeTag).filter(Boolean);
    if (parts.length) onChange([...new Set([...tags, ...parts])]);
    setDraft('');
  };
  const offered = suggestions.map(normalizeTag).filter((s) => s && !tags.includes(s)).slice(0, 6);
  return (
    <div>
      <div className="gif-tags">
        {tags.map((t) => (
          <span key={t} className="gif-tag">
            {t}
            <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`}>
              <X size={10} />
            </button>
          </span>
        ))}
        <input
          className="gif-tag-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(draft);
            } else if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={tags.length ? 'Add tag' : 'Add tags, e.g. celebrate'}
          aria-label="Add a tag"
        />
      </div>
      {offered.length > 0 && (
        <div className="gif-tag-suggest">
          {offered.map((s) => (
            <button key={s} type="button" onClick={() => onChange([...tags, s])}>
              <Plus size={10} /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ---- Grid ---------------------------------------------------------------------

const GifTile: React.FC<{
  gif: GifItem;
  saved: boolean;
  selected: boolean;
  mode: 'browse' | 'pick';
  onOpen: () => void;
  onToggleSave: () => void;
}> = ({ gif, saved, selected, mode, onOpen, onToggleSave }) => (
  <div className="gif-tile" data-selected={selected || undefined} style={{ aspectRatio: `${gif.width} / ${gif.height}` }}>
    <button type="button" className="gif-tile__main" onClick={onOpen} title={mode === 'pick' ? `Use “${gif.title}”` : gif.title} aria-label={mode === 'pick' ? `Use ${gif.title}` : gif.title}>
      <img src={gif.previewUrl} alt={gif.title} loading="lazy" draggable={false} />
    </button>
    <button
      type="button"
      className="gif-tile__save"
      data-saved={saved || undefined}
      onClick={onToggleSave}
      title={saved ? 'Saved in your library — click to remove' : 'Save to your library'}
      aria-label={saved ? `Remove ${gif.title} from library` : `Save ${gif.title} to library`}
    >
      <Star size={13} fill={saved ? 'currentColor' : 'none'} />
    </button>
  </div>
);

// ---- Main -----------------------------------------------------------------------

export const GifLibrary: React.FC<GifLibraryProps> = ({ mode, onPick, currentUserId }) => {
  const settings = useSettings();
  const library = useGifLibrary();
  const hasKey = Boolean(settings.giphyApiKey);
  const [tab, setTab] = useState<Tab>(() => (hasKey ? 'giphy' : library.saved.length ? 'library' : 'giphy'));
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [results, setResults] = useState<GifItem[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<GiphyError | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showAllTechniques, setShowAllTechniques] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const shownCount = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const savedIds = useMemo(() => new Set(library.saved.map((g) => g.id)), [library.saved]);

  // ---- GIPHY search ----
  const load = useCallback(
    async (q: string, offset: number) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const page: GifPage = q ? await searchGifs(q, offset, ctrl.signal) : await trendingGifs(offset, ctrl.signal);
        setResults((prev) => {
          const base = offset === 0 ? [] : prev;
          const seen = new Set(base.map((g) => g.id));
          return [...base, ...page.items.filter((g) => !seen.has(g.id))];
        });
        setNextOffset(page.nextOffset);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setError(e instanceof GiphyError ? e : new GiphyError('Something went wrong loading GIFs.', 'other'));
      } finally {
        if (abortRef.current === ctrl) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (tab !== 'giphy' || !hasKey) return;
    shownCount.current = 0;
    load(submitted, 0);
  }, [submitted, tab, hasKey, settings.giphyApiKey, settings.giphyRating, load]);

  // Search as you type (paused briefly so a word isn't searched letter by letter).
  useEffect(() => {
    if (tab !== 'giphy') return;
    const q = query.trim();
    if (q === submitted) return;
    if (q.length === 1) return;
    const t = window.setTimeout(() => setSubmitted(q), 550);
    return () => window.clearTimeout(t);
  }, [query, submitted, tab]);

  const runTopic = (topic: string) => {
    setTab('giphy');
    setQuery(topic);
    setSubmitted(topic);
    setSelectedId(null);
  };

  // ---- What the grid shows ----
  const libraryFiltered = useMemo(() => {
    const q = normalizeTag(query);
    return library.saved.filter((g) => {
      if (tagFilter && !g.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return g.title.toLowerCase().includes(q) || g.tags.some((t) => t.includes(q));
    });
  }, [library.saved, query, tagFilter]);

  const items: GifItem[] = tab === 'giphy' ? results : tab === 'library' ? libraryFiltered : library.recent;
  const selected: GifItem | undefined = items.find((g) => g.id === selectedId) || library.saved.find((g) => g.id === selectedId);
  const selectedSaved: SavedGif | undefined = selected ? library.saved.find((g) => g.id === selected.id) : undefined;

  // New tiles ease in (only the ones just added).
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const tiles = Array.from(grid.children).slice(shownCount.current);
    if (tiles.length) revealElements(tiles.slice(0, 24), { y: 8, stagger: 0.02, duration: 0.3 });
    shownCount.current = grid.children.length;
  }, [items.length, tab]);
  useEffect(() => {
    shownCount.current = 0;
  }, [tab, submitted, tagFilter]);

  // Load more when the end of the grid scrolls into view.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || tab !== 'giphy') return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !loading && nextOffset !== null && results.length) load(submitted, nextOffset);
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [tab, loading, nextOffset, results.length, submitted, load]);

  // What you searched for becomes a GIF's first tag when you save it.
  const suggestedTags = tab === 'giphy' && submitted ? [submitted] : [];

  const toggleSave = (gif: GifItem) => {
    if (savedIds.has(gif.id)) removeGif(gif.id);
    else saveGif(gif, suggestedTags, currentUserId);
  };

  const openTile = (gif: GifItem) => {
    if (mode === 'pick') {
      markUsed(gif);
      onPick?.(gif);
      return;
    }
    setSelectedId(gif.id === selectedId ? null : gif.id);
    setDraftTags(suggestedTags.map(normalizeTag));
    setCopied(false);
  };

  const addLink = () => {
    const url = linkDraft.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setLinkError('Paste a full link that starts with https://');
      return;
    }
    const img = new Image();
    img.onload = () => {
      const gif = { ...gifFromLink(url), width: img.naturalWidth || 480, height: img.naturalHeight || 270 };
      saveGif(gif, tagFilter ? [tagFilter] : [], currentUserId);
      setLinkDraft('');
      setLinkError('');
      setTab('library');
      setSelectedId(gif.id);
    };
    img.onerror = () => setLinkError("That link didn't load as an image. Use a direct link to the GIF itself (it usually ends in .gif or .webp).");
    img.src = url;
  };

  const allTags = useMemo(() => libraryTags(library.saved), [library.saved]);
  const techniques = showAllTechniques ? FILM_TECHNIQUES : FILM_TECHNIQUES.slice(0, 18);

  return (
    <div className="gif-lib" data-mode={mode}>
      {/* Search and source */}
      <div className="gif-lib__bar">
        <label className="gif-search">
          <Search size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && tab === 'giphy' && setSubmitted(query.trim())}
            placeholder={tab === 'giphy' ? 'Search GIPHY…' : tab === 'library' ? 'Search your GIFs by name or tag…' : 'Recently used'}
            disabled={tab === 'recent'}
            aria-label="Search GIFs"
            data-autofocus
          />
          {query && (
            <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => { setQuery(''); setSubmitted(''); }} aria-label="Clear search">
              <X size={12} />
            </button>
          )}
        </label>
        <SegmentedControl
          ariaLabel="GIF source"
          size="small"
          value={tab}
          onChange={(t) => {
            // Each tab has its own search: GIPHY keeps its last search, your
            // saved GIFs and recents start unfiltered.
            setTab(t);
            setQuery(t === 'giphy' ? submitted : '');
            setSelectedId(null);
          }}
          options={[
            { value: 'giphy', label: 'GIPHY', icon: <Sparkles size={13} /> },
            { value: 'library', label: `Saved ${library.saved.length ? library.saved.length : ''}`.trim(), icon: <Library size={13} /> },
            { value: 'recent', label: 'Recent', icon: <Clock size={13} /> },
          ]}
        />
      </div>

      {/* Ways in */}
      {tab === 'giphy' && hasKey && (
        <div className="gif-topics">
          <div className="gif-topics__row">
            <span className="gif-topics__label">Everyday</span>
            {EVERYDAY_TOPICS.map((t) => (
              <button key={t} type="button" className="gif-chip" aria-pressed={submitted === t} onClick={() => runTopic(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="gif-topics__row" data-wrap={showAllTechniques || undefined}>
            <span className="gif-topics__label">
              <Clapperboard size={12} /> Film techniques
            </span>
            <button type="button" className="gif-chip gif-chip--more" aria-expanded={showAllTechniques} onClick={() => setShowAllTechniques((v) => !v)}>
              {showAllTechniques ? 'Show fewer' : `Show all ${FILM_TECHNIQUES.length}`}
            </button>
            {techniques.map((t) => (
              <button key={t} type="button" className="gif-chip" aria-pressed={submitted === t} onClick={() => runTopic(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
      {tab === 'library' && (
        <div className="gif-topics">
          {allTags.length > 0 && (
            <div className="gif-topics__row" data-wrap>
              <span className="gif-topics__label">Tags</span>
              <button type="button" className="gif-chip" aria-pressed={!tagFilter} onClick={() => setTagFilter(null)}>
                All
              </button>
              {allTags.map(({ tag, count }) => (
                <button key={tag} type="button" className="gif-chip" aria-pressed={tagFilter === tag} onClick={() => setTagFilter(tagFilter === tag ? null : tag)}>
                  {tag} <span className="gif-chip__count">{count}</span>
                </button>
              ))}
            </div>
          )}
          <div className="gif-link-row">
            <Link2 size={14} />
            <input
              value={linkDraft}
              onChange={(e) => {
                setLinkDraft(e.target.value);
                setLinkError('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && addLink()}
              placeholder="Add a GIF from a link (https://…/something.gif)"
              aria-label="GIF link"
            />
            <button type="button" className="btn-modern-secondary" onClick={addLink} disabled={!linkDraft.trim()} style={{ padding: '0.3rem 0.8rem' }}>
              Add
            </button>
          </div>
          {linkError && <p className="gif-error-line">{linkError}</p>}
        </div>
      )}

      <div className="gif-lib__main">
        <div className="gif-lib__scroll">
          {tab === 'giphy' && !hasKey ? (
            <div className="gif-empty">
              <KeyRound size={26} />
              <div className="t-headline">Connect GIPHY to search GIFs</div>
              <p>Add a free GIPHY key in Settings → Keys & connections. It takes about a minute.</p>
              <button type="button" className="btn-modern-primary" onClick={() => openSettings('api')}>
                Open Settings
              </button>
            </div>
          ) : tab === 'giphy' && error ? (
            <div className="gif-empty">
              <div className="t-headline">{error.kind === 'bad-key' ? 'GIPHY key not accepted' : "GIFs couldn't load"}</div>
              <p>{error.message}</p>
              {error.kind === 'bad-key' || error.kind === 'no-key' ? (
                <button type="button" className="btn-modern-primary" onClick={() => openSettings('api')}>Open Settings</button>
              ) : (
                <button type="button" className="btn-modern-secondary" onClick={() => load(submitted, 0)}>Try again</button>
              )}
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="gif-empty">
              {tab === 'library' ? (
                <>
                  <Star size={24} />
                  <div className="t-headline">{tagFilter || query ? 'No saved GIFs match' : 'Your library is empty'}</div>
                  <p>{tagFilter || query ? 'Try another tag or word.' : 'Star a GIF in GIPHY search, or add one from a link above. Saved GIFs keep their tags so you can find them again.'}</p>
                </>
              ) : tab === 'recent' ? (
                <>
                  <Clock size={24} />
                  <div className="t-headline">Nothing used yet</div>
                  <p>GIFs you put in documents or covers show up here.</p>
                </>
              ) : (
                <>
                  <div className="t-headline">No GIFs found</div>
                  <p>Try a different word.</p>
                </>
              )}
            </div>
          ) : (
            <>
              {tab === 'giphy' && (
                <div className="gif-lib__caption t-footnote">{submitted ? `GIFs for “${submitted}”` : 'Trending on GIPHY'}</div>
              )}
              <div ref={gridRef} className="gif-grid">
                {items.map((g) => (
                  <GifTile
                    key={g.id}
                    gif={g}
                    mode={mode}
                    saved={savedIds.has(g.id)}
                    selected={g.id === selectedId}
                    onOpen={() => openTile(g)}
                    onToggleSave={() => toggleSave(g)}
                  />
                ))}
              </div>
              <div ref={sentinelRef} />
              {loading && (
                <div className="gif-loading">
                  <Loader2 size={16} className="spin" /> Loading GIFs…
                </div>
              )}
            </>
          )}
        </div>

        {mode === 'browse' && selected && (
          <aside className="gif-detail" aria-label="GIF details">
            <div className="gif-detail__media" style={{ aspectRatio: `${selected.width} / ${selected.height}` }}>
              <img src={selected.url} alt={selected.title} />
            </div>
            <div className="t-headline" style={{ marginTop: '0.6rem' }}>{selected.title}</div>
            <div className="t-footnote">
              {selected.source === 'giphy' ? `From GIPHY${selected.creator ? ` · by ${selected.creator}` : ''}` : 'Added from a link'}
              {' · '}
              {selected.width}×{selected.height}
            </div>

            <div className="gif-detail__label">Tags</div>
            {selectedSaved ? (
              <TagEditor tags={selectedSaved.tags} onChange={(tags) => updateTags(selectedSaved.id, tags)} suggestions={[submitted]} />
            ) : (
              <TagEditor tags={draftTags} onChange={setDraftTags} suggestions={[submitted]} />
            )}

            <div className="gif-detail__actions">
              {selectedSaved ? (
                <button type="button" className="btn-modern-secondary" onClick={() => removeGif(selectedSaved.id)}>
                  <StarOff size={14} /> Remove from library
                </button>
              ) : (
                <button type="button" className="btn-modern-primary" onClick={() => saveGif(selected, draftTags, currentUserId)}>
                  <Star size={14} /> Save to library
                </button>
              )}
              <button
                type="button"
                className="btn-modern-ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(selected.url).then(() => setCopied(true)).catch(() => undefined);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy link'}
              </button>
              {selected.pageUrl && (
                <a className="btn-modern-ghost" href={selected.pageUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} /> {selected.source === 'giphy' ? 'On GIPHY' : 'Open'}
                </a>
              )}
            </div>
            <p className="t-footnote" style={{ marginTop: '0.75rem' }}>
              To use it, open a document and choose Insert → GIF, type /gif, or pick “GIF cover” on the page's cover.
            </p>
          </aside>
        )}
      </div>

      <footer className="gif-lib__foot">
        <span>{mode === 'pick' ? 'Click a GIF to use it · ☆ saves it to your library' : 'Click a GIF for details and tags · ☆ saves it'}</span>
        {tab !== 'library' && <span className="gif-powered">Powered by GIPHY</span>}
      </footer>
    </div>
  );
};
