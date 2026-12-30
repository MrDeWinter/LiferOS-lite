import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { BookOpen, ChevronRight, Clock, Lock, Map as MapIcon, Menu, Network, Search, X } from 'lucide-react';
import { isSnapshot, readingMinutes, searchSite, type SiteSnapshot, type SnapCard, type SnapMap } from '../lib/worlds/sites';
import { buildingOf, groupBuildings, storeyLabel } from '../lib/worlds/buildings';
import { MapView, TreeView } from './SiteMap';
import { ChapterReader } from './SiteStory';
import { fileUrl, ONLINE } from './files';

/**
 * A published world, as readers see it. Everything comes from the snapshot the author published, read
 * through the online project's one door for readers (world_site_open), or from the author's own LiferOS on this
 * computer for a preview. Pages are addresses after the # (#/card/<id>, #/map/<id>, #/story/<id>/<chapter>…), so
 * the back button and shared links work.
 */

type Load =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'password'; name: string; wrong: boolean }
  | { state: 'ok'; snap: SiteSnapshot; preview: boolean }
  | { state: 'error'; text: string };

const params = new URLSearchParams(window.location.search);
const PREVIEW = params.get('preview');
const ADDRESS = (/^\/w\/([a-z0-9-]{3,48})\/?$/.exec(window.location.pathname)?.[1] ?? params.get('w') ?? '').toLowerCase();
const KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
const PASS_KEY = `liferos.site.pass.${ADDRESS}`;

async function openOnline(password: string | null): Promise<Load> {
  if (!ONLINE || !KEY) return { state: 'error', text: 'This website isn’t connected to its online project yet.' };
  const r = await fetch(`${ONLINE}/rest/v1/rpc/world_site_open`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ addr: ADDRESS, pass: password }),
  });
  if (!r.ok) return { state: 'error', text: r.status === 404 ? 'There’s no site here.' : 'The site couldn’t be opened just now. Try again in a moment.' };
  const answer = (await r.json()) as { status: string; name?: string; snapshot?: unknown };
  if (answer.status === 'ok' && isSnapshot(answer.snapshot)) return { state: 'ok', snap: answer.snapshot, preview: false };
  if (answer.status === 'password' || answer.status === 'wrong') return { state: 'password', name: answer.name ?? 'This site', wrong: answer.status === 'wrong' };
  return { state: 'missing' };
}


// ---- Where the reader is -------------------------------------------------------------------------------------------

type Route = { page: 'home' } | { page: 'card' | 'map' | 'timeline' | 'tree' | 'story' | 'type'; id: string; sub?: string } | { page: 'search'; q: string } | { page: 'contents' };

function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').map((p) => decodeURIComponent(p));
  const [page, id, sub] = parts;
  if (page === 'search') return { page: 'search', q: parts.slice(1).join('/') };
  if (page === 'contents') return { page: 'contents' };
  if ((page === 'card' || page === 'map' || page === 'timeline' || page === 'tree' || page === 'story' || page === 'type') && id) return { page, id, ...(sub ? { sub } : {}) };
  return { page: 'home' };
}
const go = (to: string) => {
  window.location.hash = to;
};

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** The look the reader's screen asks for, unless the site sets one. */
function useScheme(scheme: SiteSnapshot['site']['scheme'] | undefined): 'light' | 'dark' {
  const [dark, setDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return scheme === 'light' ? 'light' : scheme === 'dark' ? 'dark' : dark ? 'dark' : 'light';
}

// ---- The app ---------------------------------------------------------------------------------------------------------

export const SiteApp: React.FC = () => {
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    if (PREVIEW) {
      // A preview: the author's LiferOS on this computer answers with the site as it would be published.
      if (typeof BroadcastChannel === 'undefined') return setLoad({ state: 'error', text: 'This browser can’t show previews.' });
      const ch = new BroadcastChannel('liferos-world-preview');
      // It keeps sending the site as it changes; asking again only until the first answer.
      let again = 0;
      ch.onmessage = (e: MessageEvent<{ key?: string; snapshot?: unknown }>) => {
        if (e.data?.key !== PREVIEW || !isSnapshot(e.data.snapshot)) return;
        window.clearInterval(again);
        setLoad({ state: 'ok', snap: e.data.snapshot, preview: true });
      };
      ch.postMessage({ ask: PREVIEW });
      again = window.setInterval(() => ch.postMessage({ ask: PREVIEW }), 1500);
      const gone = window.setTimeout(() => setLoad((l) => (l.state === 'loading' ? { state: 'error', text: 'The preview has closed. Open it again from LiferOS.' } : l)), 8000);
      return () => {
        window.clearInterval(again);
        window.clearTimeout(gone);
        ch.close();
      };
    }
    if (!ADDRESS) return setLoad({ state: 'missing' });
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(PASS_KEY);
    } catch {
      // private browsing
    }
    void openOnline(saved).then(setLoad, () => setLoad({ state: 'error', text: 'The site couldn’t be opened just now. Check the connection and try again.' }));
  }, []);

  if (load.state === 'ok') return <Site snap={load.snap} preview={load.preview} />;
  return (
    <div className="site site--plain" data-scheme={window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}>
      <main className="site-door">
        {load.state === 'loading' && <p className="site-muted">Opening…</p>}
        {load.state === 'missing' && (
          <>
            <h1>There’s no site here</h1>
            <p className="site-muted">Its address may have changed, or it’s been taken down. Ask whoever sent you the link.</p>
          </>
        )}
        {load.state === 'error' && (
          <>
            <h1>It didn’t open</h1>
            <p className="site-muted">{load.text}</p>
          </>
        )}
        {load.state === 'password' && <PasswordDoor name={load.name} wrong={load.wrong} onOpen={setLoad} />}
      </main>
    </div>
  );
};

const PasswordDoor: React.FC<{ name: string; wrong: boolean; onOpen: (l: Load) => void }> = ({ name, wrong, onOpen }) => {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="site-door__form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!pass) return;
        setBusy(true);
        const next = await openOnline(pass).catch((): Load => ({ state: 'error', text: 'The site couldn’t be opened just now.' }));
        setBusy(false);
        if (next.state === 'ok') {
          try {
            sessionStorage.setItem(PASS_KEY, pass);
          } catch {
            // private browsing: asked again next time
          }
        }
        onOpen(next);
      }}
    >
      <Lock size={22} aria-hidden="true" />
      <h1>{name}</h1>
      <p className="site-muted">This site is for the people its author gave the password to.</p>
      <label className="site-field">
        <span>Password</span>
        <input type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} aria-invalid={wrong} />
      </label>
      {wrong && <p className="site-problem" role="alert">That isn’t the password.</p>}
      <button type="submit" className="site-button" disabled={busy || !pass}>
        {busy ? 'Opening…' : 'Open'}
      </button>
    </form>
  );
};

// ---- The site --------------------------------------------------------------------------------------------------------

interface Index {
  cards: Map<string, SnapCard>;
  maps: Map<string, SnapMap>;
  byType: Map<string, SnapCard[]>;
  topOf: (typeId: string) => string;
  /** Where each card is mentioned (cards and chapters that link it). */
  mentions: Map<string, { kind: 'card' | 'chapter'; id: string; storyId?: string; title: string }[]>;
  /** Maps a card is on (a pin or a region). */
  onMaps: Map<string, SnapMap[]>;
  /** Timelines that have it. */
  onTimelines: Map<string, { id: string; name: string; when: string; what: string }[]>;
}

function indexOf(s: SiteSnapshot): Index {
  const cards = new Map(s.cards.map((c) => [c.id, c]));
  const parent = new Map(s.types.map((t) => [t.id, t.parentId]));
  const topOf = (typeId: string) => {
    let id = typeId;
    for (let i = 0; i < 10 && parent.get(id); i += 1) id = parent.get(id)!;
    return id;
  };
  const byType = new Map<string, SnapCard[]>();
  for (const c of [...s.cards].sort((a, b) => a.name.localeCompare(b.name))) {
    const top = topOf(c.typeId);
    byType.set(top, [...(byType.get(top) ?? []), c]);
  }
  const mentions: Index['mentions'] = new Map();
  const add = (id: string, m: { kind: 'card' | 'chapter'; id: string; storyId?: string; title: string }) => {
    const list = mentions.get(id) ?? [];
    if (!list.some((x) => x.id === m.id)) mentions.set(id, [...list, m]);
  };
  const linked = (html: string) => [...html.matchAll(/data-card="([^"]+)"/g)].map((m) => m[1]!);
  for (const c of s.cards) for (const id of linked(c.html)) if (id !== c.id) add(id, { kind: 'card', id: c.id, title: c.name });
  for (const st of s.stories) for (const ch of st.chapters) for (const id of linked(ch.html)) add(id, { kind: 'chapter', id: ch.id, storyId: st.id, title: `${st.name}: ${ch.head}${ch.title ? ` · ${ch.title}` : ''}` });
  const onMaps = new Map<string, SnapMap[]>();
  for (const m of s.maps) {
    for (const id of new Set([...m.pins.map((p) => p.cardId), ...m.regions.map((g) => g.cardId)].filter((x): x is string => !!x))) onMaps.set(id, [...(onMaps.get(id) ?? []), m]);
  }
  const onTimelines = new Map<string, { id: string; name: string; when: string; what: string }[]>();
  for (const t of s.timelines) {
    for (const e of t.events) for (const id of e.cardIds) onTimelines.set(id, [...(onTimelines.get(id) ?? []), { id: t.id, name: t.name, when: e.when, what: e.name }]);
    for (const g of t.ages) for (const id of g.cardIds) onTimelines.set(id, [...(onTimelines.get(id) ?? []), { id: t.id, name: t.name, when: `${g.from} – ${g.to}`, what: g.name }]);
  }
  return { cards, maps: new Map(s.maps.map((m) => [m.id, m])), byType, topOf, mentions, onMaps, onTimelines };
}

const Site: React.FC<{ snap: SiteSnapshot; preview: boolean }> = ({ snap, preview }) => {
  const route = useRoute();
  const scheme = useScheme(snap.site.scheme);
  const idx = useMemo(() => indexOf(snap), [snap]);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState(route.page === 'search' ? route.q : '');
  const layout = snap.site.layout;
  useEffect(() => {
    document.title = route.page === 'card' ? `${idx.cards.get(route.id)?.name ?? 'Not here'} · ${snap.site.name}` : snap.site.name;
    setMenu(false);
  }, [route, snap.site.name, idx]);
  useEffect(() => {
    document.documentElement.lang = 'en';
  }, []);

  const style = { ['--site-hue' as string]: String(snap.site.hue) } as React.CSSProperties;
  const contents = <Contents snap={snap} idx={idx} route={route} />;
  const withContents = layout === 'encyclopedia';

  return (
    <div className={`site site--${layout} site--font-${snap.site.font}`} data-scheme={scheme} style={style}>
      <a className="site-skip" href="#site-main">
        Skip to the page
      </a>
      {preview && <div className="site-preview-bar">A preview from LiferOS: this is how readers will see it once it’s published.</div>}
      <header className="site-header">
        <button type="button" className="site-iconbtn site-menu-btn" aria-label="Contents" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          {menu ? <X size={18} /> : <Menu size={18} />}
        </button>
        <a className="site-title" href="#/">
          {layout === 'terminal' && <span aria-hidden="true">&gt;_ </span>}
          {snap.site.name}
        </a>
        <form
          className="site-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) go(`/search/${encodeURIComponent(query.trim())}`);
          }}
        >
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label={`Search ${snap.site.name}`}
            placeholder="Search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim()) window.location.replace(`#/search/${encodeURIComponent(e.target.value.trim())}`);
            }}
          />
        </form>
      </header>
      {menu && (
        <div className="site-drawer" role="dialog" aria-label="Contents">
          {contents}
        </div>
      )}
      <div className={`site-body${withContents ? ' site-body--aside' : ''}`}>
        {withContents && <aside className="site-aside" aria-label="Contents">{contents}</aside>}
        <main id="site-main" className="site-main" tabIndex={-1}>
          <Page snap={snap} idx={idx} route={route} />
        </main>
      </div>
      <footer className="site-footer">
        <span>
          {snap.world.name} · published {new Date(snap.publishedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
        </span>
        <span className="site-muted">Made with LiferOS</span>
      </footer>
    </div>
  );
};

const Contents: React.FC<{ snap: SiteSnapshot; idx: Index; route: Route }> = ({ snap, idx, route }) => {
  const here = (page: string, id: string) => route.page === page && 'id' in route && route.id === id;
  return (
    <nav className="site-contents">
      <a href="#/" aria-current={route.page === 'home' ? 'page' : undefined}>
        Front page
      </a>
      {snap.types
        .filter((t) => !t.parentId && idx.byType.get(t.id)?.length)
        .map((t) => (
          <details key={t.id} open={snap.site.layout === 'encyclopedia' ? undefined : false}>
            <summary>
              {t.plural} <span className="site-count">{idx.byType.get(t.id)!.length}</span>
            </summary>
            {idx.byType.get(t.id)!.map((c) => (
              <a key={c.id} href={`#/card/${c.id}`} aria-current={here('card', c.id) ? 'page' : undefined}>
                {c.name}
              </a>
            ))}
          </details>
        ))}
      {snap.maps.length > 0 && (
        <details open={snap.site.layout === 'atlas' ? true : undefined}>
          <summary>
            Maps <span className="site-count">{snap.maps.length}</span>
          </summary>
          {groupBuildings(snap.maps).map((e) =>
            e.kind === 'map' ? (
              <a key={e.map.id} href={`#/map/${e.map.id}`} aria-current={here('map', e.map.id) ? 'page' : undefined}>
                {e.map.name}
              </a>
            ) : (
              <React.Fragment key={e.id}>
                <a href={`#/map/${e.entry.id}`} className="site-nav__building">
                  {e.name}
                </a>
                {[...e.storeys].reverse().map((s) => (
                  <a key={s.id} href={`#/map/${s.id}`} className="site-nav__floor" aria-current={here('map', s.id) ? 'page' : undefined}>
                    {storeyLabel(s, e.name)}
                  </a>
                ))}
              </React.Fragment>
            ),
          )}
        </details>
      )}
      {snap.timelines.length > 0 && (
        <details>
          <summary>
            Timelines <span className="site-count">{snap.timelines.length}</span>
          </summary>
          {snap.timelines.map((t) => (
            <a key={t.id} href={`#/timeline/${t.id}`} aria-current={here('timeline', t.id) ? 'page' : undefined}>
              {t.name}
            </a>
          ))}
        </details>
      )}
      {snap.trees.length > 0 && (
        <details>
          <summary>
            Families and groups <span className="site-count">{snap.trees.length}</span>
          </summary>
          {snap.trees.map((t) => (
            <a key={t.id} href={`#/tree/${t.id}`} aria-current={here('tree', t.id) ? 'page' : undefined}>
              {t.name}
            </a>
          ))}
        </details>
      )}
      {snap.stories.length > 0 && (
        <details open>
          <summary>
            Stories <span className="site-count">{snap.stories.length}</span>
          </summary>
          {snap.stories.map((s) => (
            <a key={s.id} href={`#/story/${s.id}`} aria-current={here('story', s.id) ? 'page' : undefined}>
              {s.name}
            </a>
          ))}
        </details>
      )}
    </nav>
  );
};

const Page: React.FC<{ snap: SiteSnapshot; idx: Index; route: Route }> = ({ snap, idx, route }) => {
  switch (route.page) {
    case 'home':
      return <Home snap={snap} idx={idx} />;
    case 'contents':
      return <Contents snap={snap} idx={idx} route={route} />;
    case 'card': {
      const c = idx.cards.get(route.id);
      return c ? <CardView snap={snap} idx={idx} card={c} /> : <NotHere snap={snap} />;
    }
    case 'type': {
      const t = snap.types.find((x) => x.id === route.id);
      return t ? <TypeView snap={snap} idx={idx} typeId={t.id} /> : <NotHere snap={snap} />;
    }
    case 'map': {
      const m = idx.maps.get(route.id);
      return m ? <MapPage snap={snap} idx={idx} map={m} focus={route.sub} /> : <NotHere snap={snap} />;
    }
    case 'timeline': {
      const t = snap.timelines.find((x) => x.id === route.id);
      return t ? <TimelineView snap={snap} idx={idx} timeline={t} /> : <NotHere snap={snap} />;
    }
    case 'tree': {
      const t = snap.trees.find((x) => x.id === route.id);
      return t ? <TreePage snap={snap} idx={idx} tree={t} /> : <NotHere snap={snap} />;
    }
    case 'story': {
      const s = snap.stories.find((x) => x.id === route.id);
      if (!s) return <NotHere snap={snap} />;
      if (route.sub) {
        const at = s.chapters.findIndex((c) => c.id === route.sub);
        return at >= 0 ? <ChapterReader key={route.sub} snap={snap} story={s} at={at} render={(html) => <Rich snap={snap} idx={idx} html={html} />} /> : <NotHere snap={snap} />;
      }
      return <StoryView snap={snap} story={s} />;
    }
    case 'search':
      return <SearchView snap={snap} q={route.q} />;
  }
};

const NotHere: React.FC<{ snap: SiteSnapshot }> = ({ snap }) => (
  <section className="site-nothere">
    <h1>That page isn’t here</h1>
    <p className="site-muted">It may have been left out of {snap.site.name}, or the link has changed.</p>
    <a className="site-button" href="#/">
      Back to the front page
    </a>
  </section>
);

// ---- Text ------------------------------------------------------------------------------------------------------------

const PURIFY = {
  ALLOWED_TAGS: ['p', 'h2', 'h3', 'h4', 'strong', 'em', 'u', 's', 'blockquote', 'ul', 'ol', 'li', 'br', 'hr', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'span', 'a', 'img', 'div', 'sup', 'sub', 'mark'],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'class', 'style', 'colspan', 'data-card', 'data-checked', 'tabindex', 'role', 'aria-label', 'target', 'rel', 'loading', 'referrerpolicy'],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#\/|blob:|data:image\/(?:png|jpeg|webp|gif);base64,)/i,
};

/** A card's or chapter's text, cleaned again here (the snapshot came over the network), with its blocks as links. */
export function readerText(snap: SiteSnapshot, idx: Index, html: string): string {
  const withFiles = html.replace(/src="file:([^"]+)"/g, (_all, ref: string) => `src="${fileUrl(snap, ref)}"`);
  const withBlocks = withFiles.replace(/<div data-site-block="(map|timeline|tree)" data-id="([^"]+)"><\/div>/g, (_all, kind: string, id: string) => {
    const name = kind === 'map' ? idx.maps.get(id)?.name : kind === 'timeline' ? snap.timelines.find((t) => t.id === id)?.name : snap.trees.find((t) => t.id === id)?.name;
    if (!name) return '';
    const what = kind === 'map' ? 'Map' : kind === 'timeline' ? 'Timeline' : 'Family or group';
    return `<p><a class="site-block" href="#/${kind}/${id}"><span class="site-block__kind">${what}</span> ${name.replace(/[<&]/g, '')}</a></p>`;
  });
  return String(DOMPurify.sanitize(withBlocks, PURIFY));
}

export const Rich: React.FC<{ snap: SiteSnapshot; idx: Index; html: string; className?: string }> = ({ snap, idx, html, className }) => {
  const clean = useMemo(() => readerText(snap, idx, html), [snap, idx, html]);
  const reveal = useCallback((e: React.MouseEvent | React.KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest('.spoiler');
    if (!el) return;
    if ('key' in e && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    el.classList.toggle('is-shown');
    el.setAttribute('aria-label', el.classList.contains('is-shown') ? 'A spoiler: hide it again' : 'A spoiler: show it');
  }, []);
  return <div className={`site-rich${className ? ` ${className}` : ''}`} onClick={reveal} onKeyDown={reveal} dangerouslySetInnerHTML={{ __html: clean }} />;
};

// ---- The front page --------------------------------------------------------------------------------------------------

const Tile: React.FC<{ snap: SiteSnapshot; card: SnapCard; big?: boolean }> = ({ snap, card, big }) => {
  const type = snap.types.find((t) => t.id === card.typeId);
  const pic = fileUrl(snap, card.picture);
  return (
    <a className={`site-tile${big ? ' site-tile--big' : ''}`} href={`#/card/${card.id}`} style={{ ['--tone' as string]: `var(--tone-${type?.color ?? 'grey'})` }}>
      <span className="site-tile__pic">{pic ? <img src={pic} alt="" loading="lazy" /> : <span aria-hidden="true">{card.name.slice(0, 1)}</span>}</span>
      <span className="site-tile__text">
        <strong>{card.name}</strong>
        <small>{type?.name}</small>
        {card.summary && <span className="site-tile__line">{card.summary}</span>}
      </span>
    </a>
  );
};

const Home: React.FC<{ snap: SiteSnapshot; idx: Index }> = ({ snap, idx }) => {
  const featured = snap.site.featured.map((id) => idx.cards.get(id)).filter((c): c is SnapCard => !!c);
  const atlas = snap.site.layout === 'atlas' ? idx.maps.get(snap.site.atlasMapId ?? '') ?? snap.maps[0] : undefined;
  return (
    <>
      {atlas ? (
        <section className="site-atlas" aria-label={atlas.name}>
          <MapView snap={snap} map={atlas} cardName={(id) => idx.cards.get(id)?.name} tall />
          <div className="site-atlas__caption">
            <h1>{snap.site.name}</h1>
            {snap.site.tagline && <p>{snap.site.tagline}</p>}
          </div>
        </section>
      ) : (
        <section className="site-hero">
          <h1>{snap.site.name}</h1>
          {snap.site.tagline && <p className="site-hero__tagline">{snap.site.tagline}</p>}
        </section>
      )}
      {snap.site.intro && (
        <section className="site-intro">
          {snap.site.intro.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </section>
      )}
      {featured.length > 0 && (
        <section className="site-section">
          <h2>Start here</h2>
          <div className="site-featured">
            {featured.map((c) => (
              <Tile key={c.id} snap={snap} card={c} big />
            ))}
          </div>
        </section>
      )}
      {snap.stories.length > 0 && (
        <section className="site-section">
          <h2>Stories</h2>
          <div className="site-shelf">
            {snap.stories.map((s) => (
              <a key={s.id} className="site-book" href={`#/story/${s.id}`}>
                <span className="site-book__cover">{s.cover ? <img src={fileUrl(snap, s.cover)} alt="" /> : <span>{s.name}</span>}</span>
                <strong>{s.name}</strong>
                <small>
                  {s.chapters.length} {s.chapters.length === 1 ? 'chapter' : 'chapters'}
                </small>
              </a>
            ))}
          </div>
        </section>
      )}
      {snap.types
        .filter((t) => !t.parentId && idx.byType.get(t.id)?.length)
        .map((t) => {
          const list = idx.byType.get(t.id)!;
          return (
            <section key={t.id} className="site-section">
              <h2>
                <a href={`#/type/${t.id}`}>{t.plural}</a> <span className="site-count">{list.length}</span>
              </h2>
              <div className="site-grid">
                {list.slice(0, 12).map((c) => (
                  <Tile key={c.id} snap={snap} card={c} />
                ))}
              </div>
              {list.length > 12 && (
                <a className="site-more" href={`#/type/${t.id}`}>
                  All {list.length} {t.plural.toLowerCase()} <ChevronRight size={14} />
                </a>
              )}
            </section>
          );
        })}
      {(snap.maps.length > 0 || snap.timelines.length > 0 || snap.trees.length > 0) && (
        <section className="site-section">
          <h2>Maps, timelines and families</h2>
          <div className="site-links">
            {groupBuildings(snap.maps).map((e) => {
              const m = e.kind === 'map' ? e.map : e.entry;
              return (
                <a key={m.id} className="site-linkcard" href={`#/map/${m.id}`}>
                  <span className="site-linkcard__pic">{fileUrl(snap, m.picture) ? <img src={fileUrl(snap, m.picture)} alt="" loading="lazy" /> : <MapIcon size={20} />}</span>
                  <span>
                    <strong>{e.kind === 'map' ? m.name : e.name}</strong>
                    <small>{e.kind === 'map' ? `A map · ${m.pins.length} ${m.pins.length === 1 ? 'place' : 'places'}` : `A building · ${e.storeys.length} floors`}</small>
                  </span>
                </a>
              );
            })}
            {snap.timelines.map((t) => (
              <a key={t.id} className="site-linkcard" href={`#/timeline/${t.id}`}>
                <span className="site-linkcard__pic">
                  <Clock size={20} />
                </span>
                <span>
                  <strong>{t.name}</strong>
                  <small>
                    A timeline · {t.events.length} {t.events.length === 1 ? 'event' : 'events'}
                  </small>
                </span>
              </a>
            ))}
            {snap.trees.map((t) => (
              <a key={t.id} className="site-linkcard" href={`#/tree/${t.id}`}>
                <span className="site-linkcard__pic">
                  <Network size={20} />
                </span>
                <span>
                  <strong>{t.name}</strong>
                  <small>{t.versions[0]?.nodes.length ?? 0} people</small>
                </span>
              </a>
            ))}
          </div>
        </section>
      )}
      {!snap.cards.length && !snap.stories.length && !snap.maps.length && <p className="site-muted">Nothing has been published here yet.</p>}
    </>
  );
};

const TypeView: React.FC<{ snap: SiteSnapshot; idx: Index; typeId: string }> = ({ snap, idx, typeId }) => {
  const t = snap.types.find((x) => x.id === typeId)!;
  const list = idx.byType.get(idx.topOf(typeId)) ?? [];
  return (
    <section className="site-section">
      <h1>{t.plural}</h1>
      <div className="site-grid">
        {list.map((c) => (
          <Tile key={c.id} snap={snap} card={c} />
        ))}
      </div>
    </section>
  );
};

// ---- A card ----------------------------------------------------------------------------------------------------------

const CardView: React.FC<{ snap: SiteSnapshot; idx: Index; card: SnapCard }> = ({ snap, idx, card }) => {
  const type = snap.types.find((t) => t.id === card.typeId);
  const top = snap.types.find((t) => t.id === idx.topOf(card.typeId));
  const parent = card.parentId ? idx.cards.get(card.parentId) : undefined;
  const pic = fileUrl(snap, card.picture);
  const mentions = idx.mentions.get(card.id) ?? [];
  const maps = idx.onMaps.get(card.id) ?? [];
  const moments = idx.onTimelines.get(card.id) ?? [];
  const children = card.childIds.map((id) => idx.cards.get(id)).filter((c): c is SnapCard => !!c);
  const box = (pic || card.facts.length || parent || type) && (
    <aside className="site-infobox" style={{ ['--tone' as string]: `var(--tone-${type?.color ?? 'grey'})` }}>
      {pic && <img src={pic} alt={card.name} className="site-infobox__pic" />}
      <dl>
        {type && (
          <>
            <dt>Kind</dt>
            <dd>
              <a href={`#/type/${top?.id ?? type.id}`}>{type.name}</a>
            </dd>
          </>
        )}
        {parent && (
          <>
            <dt>Part of</dt>
            <dd>
              <a href={`#/card/${parent.id}`}>{parent.name}</a>
            </dd>
          </>
        )}
        {card.facts.map((f, i) => (
          <React.Fragment key={i}>
            <dt>{f.label}</dt>
            <dd>
              {f.links
                ? f.links.map((l, j) => (
                    <React.Fragment key={l.id}>
                      {j > 0 && ', '}
                      <a href={`#/card/${l.id}`}>{l.name}</a>
                    </React.Fragment>
                  ))
                : f.text}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </aside>
  );
  return (
    <article className="site-card">
      <nav className="site-crumbs" aria-label="Where this is">
        <a href="#/">Front page</a>
        <ChevronRight size={12} aria-hidden="true" />
        {top && <a href={`#/type/${top.id}`}>{top.plural}</a>}
        {parent && (
          <>
            <ChevronRight size={12} aria-hidden="true" />
            <a href={`#/card/${parent.id}`}>{parent.name}</a>
          </>
        )}
      </nav>
      <h1>{card.name}</h1>
      {card.aliases.length > 0 && <p className="site-muted site-aliases">Also called {card.aliases.join(', ')}</p>}
      <div className="site-card__body">
        {box}
        <Rich snap={snap} idx={idx} html={card.html} />
      </div>
      {children.length > 0 && (
        <section className="site-section">
          <h2>In {card.name}</h2>
          <div className="site-chips">
            {children.map((c) => (
              <a key={c.id} className="site-chip" href={`#/card/${c.id}`}>
                {c.name}
              </a>
            ))}
          </div>
        </section>
      )}
      {maps.length > 0 && (
        <section className="site-section">
          <h2>On the map</h2>
          <div className="site-chips">
            {maps.map((m) => (
              <a key={m.id} className="site-chip" href={`#/map/${m.id}/${card.id}`}>
                <MapIcon size={13} /> {m.name}
              </a>
            ))}
          </div>
        </section>
      )}
      {moments.length > 0 && (
        <section className="site-section">
          <h2>In history</h2>
          <ul className="site-moments">
            {moments.map((m, i) => (
              <li key={i}>
                <span className="site-muted">{m.when}</span> <a href={`#/timeline/${m.id}`}>{m.what}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mentions.length > 0 && (
        <section className="site-section">
          <h2>Mentioned in</h2>
          <div className="site-chips">
            {mentions.map((m) => (
              <a key={m.id} className="site-chip" href={m.kind === 'card' ? `#/card/${m.id}` : `#/story/${m.storyId}/${m.id}`}>
                {m.kind === 'chapter' && <BookOpen size={13} />} {m.title}
              </a>
            ))}
          </div>
        </section>
      )}
    </article>
  );
};

// ---- Maps, timelines, families ----------------------------------------------------------------------------------------

const MapPage: React.FC<{ snap: SiteSnapshot; idx: Index; map: SnapMap; focus?: string }> = ({ snap, idx, map, focus }) => {
  // A building's floors go together: the way back is to where the building is, not the floor below.
  const building = buildingOf(snap.maps, map.id);
  const inBuilding = new Set(building?.storeys.map((s) => s.id) ?? [map.id]);
  const leadsIn = (m: SnapMap) => [...inBuilding].some((id) => m.pins.some((p) => p.mapId === id) || m.regions.some((g) => g.mapId === id) || (m.spots ?? []).some((s) => s.mapId === id));
  // The maps that lead into this one, for the way back.
  const from = snap.maps.find((m) => !inBuilding.has(m.id) && leadsIn(m));
  return (
    <section className="site-mappage">
      <nav className="site-crumbs" aria-label="Where this is">
        <a href="#/">Front page</a>
        {from && (
          <>
            <ChevronRight size={12} aria-hidden="true" />
            <a href={`#/map/${from.id}`}>{from.name}</a>
          </>
        )}
        {building && (
          <>
            <ChevronRight size={12} aria-hidden="true" />
            <a href={`#/map/${building.entry.id}`}>{building.name}</a>
          </>
        )}
        <ChevronRight size={12} aria-hidden="true" />
        <span>{building ? storeyLabel(map, building.name) : map.name}</span>
      </nav>
      <h1>{map.name}</h1>
      <MapView key={map.id} snap={snap} map={map} cardName={(id) => idx.cards.get(id)?.name} focus={focus} floors={building ? [...building.storeys].reverse().map((s) => ({ id: s.id, label: storeyLabel(s, building.name) })) : undefined} />
      <p className="site-muted site-hint">Drag to move, pinch or scroll to zoom. Tap a place to read about it, or a marked thing to see what's inside or go in.</p>
    </section>
  );
};

const TimelineView: React.FC<{ snap: SiteSnapshot; idx: Index; timeline: SiteSnapshot['timelines'][number] }> = ({ idx, timeline }) => {
  const lanes = new Map(timeline.lanes.map((l) => [l.id, l.name]));
  const rows = [
    ...timeline.ages.map((g) => ({ kind: 'age' as const, at: g.start, g })),
    ...timeline.events.map((e) => ({ kind: 'event' as const, at: e.order, e })),
  ].sort((a, b) => a.at - b.at || (a.kind === 'age' ? -1 : 1));
  return (
    <section className="site-timeline">
      <h1>{timeline.name}</h1>
      {!rows.length && <p className="site-muted">Nothing on it yet.</p>}
      <ol className="site-timeline__list">
        {rows.map((r) =>
          r.kind === 'age' ? (
            <li key={r.g.id} className="site-age" style={{ ['--tone' as string]: `var(--tone-${r.g.color})` }}>
              <span className="site-timeline__when">
                {r.g.from} – {r.g.to}
              </span>
              <strong>{r.g.name}</strong>
              {r.g.description && <p>{r.g.description}</p>}
              {r.g.cardIds.length > 0 && <CardChips idx={idx} ids={r.g.cardIds} />}
            </li>
          ) : (
            <li key={r.e.id} className="site-event" style={r.e.color ? { ['--tone' as string]: `var(--tone-${r.e.color})` } : undefined}>
              <span className="site-timeline__when">{r.e.when}</span>
              <strong>{r.e.name}</strong>
              {timeline.lanes.length > 1 && <span className="site-lane">{lanes.get(r.e.laneId)}</span>}
              {r.e.description && <p>{r.e.description}</p>}
              {r.e.cardIds.length > 0 && <CardChips idx={idx} ids={r.e.cardIds} />}
            </li>
          ),
        )}
      </ol>
    </section>
  );
};

const CardChips: React.FC<{ idx: Index; ids: string[] }> = ({ idx, ids }) => (
  <span className="site-chips">
    {ids.map((id) => {
      const c = idx.cards.get(id);
      return c ? (
        <a key={id} className="site-chip" href={`#/card/${id}`}>
          {c.name}
        </a>
      ) : null;
    })}
  </span>
);

const TreePage: React.FC<{ snap: SiteSnapshot; idx: Index; tree: SiteSnapshot['trees'][number] }> = ({ snap, tree }) => {
  const [version, setVersion] = useState(0);
  const v = tree.versions[Math.min(version, tree.versions.length - 1)];
  return (
    <section className="site-treepage">
      <h1>{tree.name}</h1>
      {tree.versions.length > 1 && (
        <div className="site-tabs" role="tablist" aria-label="Versions">
          {tree.versions.map((x, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === version} onClick={() => setVersion(i)}>
              {x.name}
            </button>
          ))}
        </div>
      )}
      {v && <TreeView snap={snap} version={v} />}
    </section>
  );
};

// ---- Stories ---------------------------------------------------------------------------------------------------------

const StoryView: React.FC<{ snap: SiteSnapshot; story: SiteSnapshot['stories'][number] }> = ({ snap, story }) => {
  const words = story.chapters.reduce((s, c) => s + c.words, 0);
  return (
    <article className="site-story">
      <div className="site-story__head">
        {story.cover && <img className="site-story__cover" src={fileUrl(snap, story.cover)} alt="" />}
        <div>
          <h1>{story.name}</h1>
          {story.blurb && <p className="site-story__blurb">{story.blurb}</p>}
          <p className="site-muted">
            {story.chapters.length} {story.chapters.length === 1 ? 'chapter' : 'chapters'} · {words.toLocaleString()} words · about {readingMinutes(words)} minutes
          </p>
          {story.chapters[0] && (
            <a className="site-button" href={`#/story/${story.id}/${story.chapters[0].id}`}>
              Start reading
            </a>
          )}
        </div>
      </div>
      <ol className="site-chapters">
        {story.chapters.map((c) => (
          <li key={c.id}>
            <a href={`#/story/${story.id}/${c.id}`}>
              <span className="site-muted">{c.head}</span>
              <strong>{c.title}</strong>
              <small className="site-muted">{readingMinutes(c.words)} min</small>
            </a>
          </li>
        ))}
      </ol>
    </article>
  );
};

// ---- Search ----------------------------------------------------------------------------------------------------------

const SearchView: React.FC<{ snap: SiteSnapshot; q: string }> = ({ snap, q }) => {
  const hits = useMemo(() => searchSite(snap, q, 40), [snap, q]);
  const first = useRef<HTMLAnchorElement>(null);
  const href = (h: (typeof hits)[number]) => (h.kind === 'card' ? `#/card/${h.id}` : h.kind === 'chapter' ? `#/story/${h.storyId}/${h.id}` : `#/${h.kind}/${h.id}`);
  return (
    <section className="site-section">
      <h1>{q ? `“${q}”` : 'Search'}</h1>
      {!hits.length && <p className="site-muted">Nothing in {snap.site.name} matches that.</p>}
      <ul className="site-results">
        {hits.map((h, i) => (
          <li key={`${h.kind}-${h.id}`}>
            <a ref={i === 0 ? first : undefined} href={href(h)}>
              <strong>{h.title}</strong>
              <span className="site-muted">{h.sub}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};
