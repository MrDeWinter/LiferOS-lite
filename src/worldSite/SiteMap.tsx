import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, DoorOpen, ExternalLink, KeyRound, LogIn, Maximize2, Minus, Package, Plus, X } from 'lucide-react';
import type { SiteSnapshot, SnapInside, SnapMap, SnapSpot, SnapTree } from '../lib/worlds/sites';
import { unseal } from '../lib/worlds/inside';
import DOMPurify from 'dompurify';
import { fileUrl } from './files';
import { assetSvg } from '../lib/worlds/mapAssets';

/** LiferOS's own SVG markup for a map's decorations and furniture, cleaned once more before it's drawn. */
const cleanSvg = (markup?: string) => (markup ? DOMPurify.sanitize(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_ATTR: ['paint-order', 'dominant-baseline', 'text-anchor', 'startOffset', 'href'] }).replace(/^<svg[^>]*>|<\/svg>$/g, '') : '');

/**
 * Maps and family trees on a published site: a picture (or a drawing) that moves with a finger or the mouse, zooms
 * with a pinch, the wheel or the buttons, and starts fitted to the screen. Pins keep their size as it zooms.
 */

interface View {
  k: number;
  x: number;
  y: number;
}

function usePanZoom(width: number, height: number, focus?: { x: number; y: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ view: View; mid: { x: number; y: number }; dist: number } | null>(null);
  const moved = useRef(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitK = size.w && size.h ? Math.min(size.w / width, size.h / height) : 1;
  const fit = useCallback(() => {
    if (!size.w) return;
    const k = Math.min(size.w / width, size.h / height);
    setView({ k, x: (size.w - width * k) / 2, y: (size.h - height * k) / 2 });
  }, [size.w, size.h, width, height]);
  const placed = useRef(false);
  useEffect(() => {
    if (!size.w || placed.current) return;
    placed.current = true;
    if (focus) {
      const k = Math.min(fitK * 3, Math.max(fitK, 1));
      setView({ k, x: size.w / 2 - focus.x * k, y: size.h / 2 - focus.y * k });
    } else fit();
  }, [size.w, fit, focus, fitK]);

  const clampK = (k: number) => Math.min(Math.max(k, fitK * 0.6), Math.max(fitK * 12, 2));
  const zoomAt = useCallback(
    (factor: number, sx: number, sy: number) =>
      setView((v) => {
        const k = clampK(v.k * factor);
        const f = k / v.k;
        return { k, x: sx - (sx - v.x) * f, y: sy - (sy - v.y) * f };
      }),
    [fitK], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const begin = () => {
    const ps = [...pointers.current.values()];
    const mid = ps.length > 1 ? { x: (ps[0]!.x + ps[1]!.x) / 2, y: (ps[0]!.y + ps[1]!.y) / 2 } : ps[0]!;
    const dist = ps.length > 1 ? Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y) : 0;
    start.current = { view, mid, dist };
  };
  const handlers = {
    // The pointer is held only once it really moves (a drag or a pinch): held at once, the browser hands the click
    // to the surface, and nothing drawn on the map (a region, a placed thing, the stairs) ever got it.
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a, .site-inside')) return;
      pointers.current.set(e.pointerId, local(e));
      moved.current = false;
      begin();
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pointers.current.has(e.pointerId) || !start.current) return;
      pointers.current.set(e.pointerId, local(e));
      const ps = [...pointers.current.values()];
      const s = start.current;
      const mid = ps.length > 1 ? { x: (ps[0]!.x + ps[1]!.x) / 2, y: (ps[0]!.y + ps[1]!.y) / 2 } : ps[0]!;
      if (!moved.current && (Math.hypot(mid.x - s.mid.x, mid.y - s.mid.y) > 3 || ps.length > 1)) {
        moved.current = true;
        const el = e.currentTarget as HTMLElement;
        for (const id of pointers.current.keys()) {
          try {
            el.setPointerCapture(id);
          } catch {
            // that pointer has gone
          }
        }
      }
      let k = s.view.k;
      if (ps.length > 1 && s.dist) k = clampK(s.view.k * (Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y) / s.dist));
      const f = k / s.view.k;
      setView({ k, x: mid.x - (s.mid.x - s.view.x) * f, y: mid.y - (s.mid.y - s.view.y) * f });
    },
    onPointerUp: (e: React.PointerEvent) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size) begin();
      else start.current = null;
    },
    onPointerCancel: (e: React.PointerEvent) => {
      pointers.current.delete(e.pointerId);
      start.current = null;
    },
    // Not held yet, a pointer that leaves is let go (it may be released outside).
    onPointerLeave: (e: React.PointerEvent) => {
      if (moved.current) return;
      pointers.current.delete(e.pointerId);
      if (!pointers.current.size) start.current = null;
    },
  };
  return { box, view, size, fit, zoomAt, handlers, moved };
}

const Controls: React.FC<{ zoom: (f: number) => void; fit: () => void }> = ({ zoom, fit }) => (
  <div className="site-zoom">
    <button type="button" className="site-iconbtn" aria-label="Zoom in" onClick={() => zoom(1.4)}>
      <Plus size={16} />
    </button>
    <button type="button" className="site-iconbtn" aria-label="Zoom out" onClick={() => zoom(1 / 1.4)}>
      <Minus size={16} />
    </button>
    <button type="button" className="site-iconbtn" aria-label="Show all of it" onClick={fit}>
      <Maximize2 size={15} />
    </button>
  </div>
);

const TONE = (c?: string) => `var(--tone-${c ?? 'rose'})`;
const FONT: Record<string, string> = { serif: 'Georgia, "Times New Roman", serif', sans: 'system-ui, sans-serif', hand: '"Segoe Print", "Comic Sans MS", cursive', mono: 'ui-monospace, monospace' };

/** A building's floors beside its map (`floors`, top floor first), the shown one marked. */
export interface FloorLink {
  id: string;
  label: string;
}

/** What a placed thing holds, for its badge and the screen reader. */
const spotSays = (s: SnapSpot, mapName?: string, cardName?: string) =>
  s.locked ? `${s.name ?? 'Something'}: locked` : s.inside?.length ? `${s.name ?? 'Something'}: ${s.inside.length === 1 ? 'one thing' : `${s.inside.length} things`} inside` : s.mapId ? `${s.name ?? 'A way'} into ${mapName ?? 'another map'}` : s.cardId ? (s.name ?? cardName ?? 'Read about it') : (s.name ?? 'A link');

export const MapView: React.FC<{ snap: SiteSnapshot; map: SnapMap; cardName: (id: string) => string | undefined; focus?: string; tall?: boolean; floors?: FloorLink[] }> = ({ snap, map, cardName, focus, tall, floors }) => {
  const mapName = (id?: string) => (id ? snap.maps.find((m) => m.id === id)?.name : undefined);
  const at = focus ? map.pins.find((p) => p.cardId === focus) ?? undefined : undefined;
  const region = focus && !at ? map.regions.find((g) => g.cardId === focus) : undefined;
  const focusPoint = at ? { x: at.x, y: at.y } : region ? { x: region.ring.reduce((s, p) => s + p[0], 0) / region.ring.length, y: region.ring.reduce((s, p) => s + p[1], 0) / region.ring.length } : undefined;
  const pz = usePanZoom(map.width, map.height, focusPoint);
  const pic = fileUrl(snap, map.picture);
  // Own assets' pictures are files of the site, named in the markup as site-file:<ref>.
  const withFiles = (markup: string) => markup.replace(/site-file:([a-z]+-\d+)/g, (_, ref: string) => fileUrl(snap, ref));
  const { view } = pz;
  // A whole planet: drawn again a picture's width east and west, fainter.
  const offsets = map.wrap ? [-map.width, 0, map.width] : [0];
  const moveBy = (ox: number) => (ox ? `translate(${ox} 0)` : undefined);
  const open = (cardId?: string, mapId?: string, url?: string) => {
    if (pz.moved.current) return;
    if (mapId) window.location.hash = `/map/${mapId}`;
    else if (cardId) window.location.hash = `/card/${cardId}`;
    else if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };
  // What's inside a placed asset, opened over the map.
  const [shown, setShown] = useState<SnapSpot | null>(null);
  const openSpot = (s: SnapSpot) => {
    if (pz.moved.current) return;
    if (s.inside?.length || s.locked) setShown(s);
    else open(s.cardId, s.mapId, s.url);
  };
  return (
    <div className={`site-map${tall ? ' site-map--tall' : ''}`}>
      <div ref={pz.box} className="site-map__surface" {...pz.handlers} role="img" aria-label={`${map.name}, a map with ${map.pins.length} places`}>
        <div className="site-map__layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, width: map.width, height: map.height }}>
          {pic && <img src={pic} alt="" width={map.width} height={map.height} draggable={false} style={map.filter ? { filter: map.filter } : undefined} />}
          {pic && map.wrap && [-map.width, map.width].map((ox) => <img key={ox} className="site-map__wrap" src={pic} alt="" width={map.width} height={map.height} draggable={false} style={{ left: ox, ...(map.filter ? { filter: map.filter } : {}) }} />)}
          <svg className="site-map__svg" viewBox={`0 0 ${map.width} ${map.height}`} width={map.width} height={map.height} style={map.wrap ? { overflow: 'visible' } : undefined}>
            {map.back && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: cleanSvg(map.back) }} />}
            {offsets.flatMap((ox) => map.regions.map((g, i) => (
              <polygon
                key={`${ox}-${i}`}
                transform={moveBy(ox)}
                points={g.ring.map((p) => p.join(',')).join(' ')}
                fill={g.pattern === 'none' ? 'transparent' : g.fill}
                fillOpacity={g.pattern === 'none' ? 0 : Math.min(0.6, g.opacity)}
                stroke={g.fill}
                strokeWidth={2 / view.k}
                className={g.cardId || g.mapId || g.url ? 'site-map__region site-map__region--link' : 'site-map__region'}
                onClick={() => open(g.cardId, g.mapId, g.url)}
                {...(g.cardId || g.mapId || g.url ? { role: 'link', tabIndex: ox ? -1 : 0, 'aria-label': (g.cardId && cardName(g.cardId)) || mapName(g.mapId) || g.label?.text || 'A place', onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(g.cardId, g.mapId, g.url); } } } : {})}
              >
                {(g.cardId || g.mapId) && <title>{(g.cardId && cardName(g.cardId)) || mapName(g.mapId)}</title>}
              </polygon>
            )))}
            {map.under && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: cleanSvg(withFiles(map.under)) }} />}
            {offsets.flatMap((ox) => (map.spots ?? []).map((s, i) => (
              <circle
                key={`s${ox}-${i}`}
                transform={moveBy(ox)}
                cx={s.x}
                cy={s.y}
                r={Math.max(s.r, 6)}
                className="site-map__spot"
                vectorEffect="non-scaling-stroke"
                role="button"
                tabIndex={ox ? -1 : 0}
                aria-label={spotSays(s, mapName(s.mapId), s.cardId ? cardName(s.cardId) : undefined)}
                onClick={() => openSpot(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openSpot(s);
                  }
                }}
              >
                <title>{spotSays(s, mapName(s.mapId), s.cardId ? cardName(s.cardId) : undefined)}</title>
              </circle>
            )))}
            {offsets.flatMap((ox) => map.regions.map((g, i) =>
              g.label ? (
                <text key={`l${ox}-${i}`} pointerEvents="none" transform={moveBy(ox)} x={g.label.x} y={g.label.y} textAnchor="middle" dominantBaseline="middle" fontSize={g.label.size} fill={g.label.color} stroke={g.label.outline} strokeWidth={3} paintOrder="stroke" style={{ fontFamily: FONT[g.label.font] ?? FONT.serif }}>
                  {g.label.text}
                </text>
              ) : null,
            ))}
            {offsets.flatMap((ox) => map.labels.map((l, i) => (
              <text key={`t${ox}-${i}`} pointerEvents={l.url ? undefined : 'none'} className={l.url ? 'site-map__region--link' : undefined} onClick={l.url ? () => open(undefined, undefined, l.url) : undefined} x={l.x} y={l.y} textAnchor="middle" dominantBaseline="middle" fontSize={l.size} fill={l.color} stroke={l.outline} strokeWidth={3} paintOrder="stroke" transform={[moveBy(ox), l.rotation ? `rotate(${l.rotation} ${l.x} ${l.y})` : undefined].filter(Boolean).join(' ') || undefined} style={{ fontFamily: FONT[l.font] ?? FONT.serif }}>
                {l.text}
              </text>
            )))}
            {map.over && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: cleanSvg(map.over) }} />}
          </svg>
          {offsets.flatMap((ox) => map.pins.map((p, i) => {
            const name = p.cardId ? cardName(p.cardId) : p.name;
            const link = p.mapId || p.cardId;
            const Tag = link || p.url ? 'a' : 'span';
            return (
              <Tag
                key={`${ox}-${i}`}
                className={`site-pin${focus && p.cardId === focus && !ox ? ' site-pin--here' : ''}`}
                style={{ left: p.x + ox, top: p.y, transform: `translate(-50%, -100%) scale(${1 / view.k})`, ['--tone' as string]: TONE(p.color) }}
                {...(link ? { href: p.mapId ? `#/map/${p.mapId}` : `#/card/${p.cardId}`, onClick: (e: React.MouseEvent) => pz.moved.current && e.preventDefault() } : p.url ? { href: p.url, target: '_blank', rel: 'noopener noreferrer', onClick: (e: React.MouseEvent) => pz.moved.current && e.preventDefault() } : {})}
              >
                {p.ownAsset ? <img className="site-pin__asset" src={fileUrl(snap, p.ownAsset)} alt="" width={32} height={32} draggable={false} /> : p.asset ? <img className="site-pin__asset" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(assetSvg(p.asset, p.assetFill && /^#[0-9a-f]{6}$/i.test(p.assetFill) ? { fill: p.assetFill } : {}, 64))}`} alt="" width={32} height={32} draggable={false} /> : <span className="site-pin__dot" aria-hidden="true" />}
                {name && <span className="site-pin__name">{name}</span>}
              </Tag>
            );
          }))}
          {offsets.flatMap((ox) => (map.spots ?? []).map((s, i) => {
            const Icon = s.locked ? KeyRound : s.inside?.length ? Package : s.mapId ? LogIn : s.cardId ? BookOpen : ExternalLink;
            const k = Math.max(s.r, 6) * 0.72;
            return (
              <button
                key={`b${ox}-${i}`}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                className="site-spot-badge"
                data-kind={s.locked ? 'locked' : s.inside?.length ? 'inside' : s.mapId ? 'map' : 'card'}
                style={{ left: s.x + ox + k, top: s.y - k, transform: `translate(-50%, -50%) scale(${1 / view.k})` }}
                onClick={() => openSpot(s)}
              >
                <Icon size={11} strokeWidth={2.4} />
              </button>
            );
          }))}
        </div>
      </div>
      <Controls zoom={(f) => pz.zoomAt(f, pz.size.w / 2, pz.size.h / 2)} fit={pz.fit} />
      {floors && floors.length > 1 && (
        <nav className="site-floors" aria-label="Floors">
          {floors.map((f) => (
            <a key={f.id} href={`#/map/${f.id}`} aria-current={f.id === map.id ? 'page' : undefined}>
              {f.label}
            </a>
          ))}
        </nav>
      )}
      {shown && <SpotInside snap={snap} spot={shown} cardName={cardName} mapName={mapName(shown.mapId)} onClose={() => setShown(null)} />}
    </div>
  );
};

/** What's inside a placed asset, for a reader: blurred things opened by a click, a locked one opened by its word. */
const SpotInside: React.FC<{ snap: SiteSnapshot; spot: SnapSpot; cardName: (id: string) => string | undefined; mapName?: string; onClose: () => void }> = ({ snap, spot, cardName, mapName, onClose }) => {
  const [things, setThings] = useState<SnapInside[] | null>(spot.locked ? null : spot.inside ?? []);
  const [word, setWord] = useState('');
  const [wrong, setWrong] = useState(false);
  const [opened, setOpened] = useState<Set<number>>(new Set());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const tryWord = async () => {
    if (!spot.locked) return;
    const got = await unseal<SnapInside[]>(spot.locked.sealed, word);
    if (got && Array.isArray(got)) {
      setThings(got);
      setWrong(false);
    } else setWrong(true);
  };
  return (
    <div className="site-inside" role="dialog" aria-label={spot.name ?? 'What’s inside'}>
      <div className="site-inside__head">
        <strong>{spot.name ?? 'What’s inside'}</strong>
        <button type="button" className="site-iconbtn" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      {!things ? (
        <form className="site-inside__lock" onSubmit={(e) => { e.preventDefault(); void tryWord(); }}>
          <p>
            <KeyRound size={14} aria-hidden="true" /> It’s locked.{spot.locked?.hint ? ` ${spot.locked.hint}` : ''}
          </p>
          <input aria-label="The word that opens it" value={word} autoFocus onChange={(e) => setWord(e.target.value)} placeholder="The word" />
          <button type="submit">Open it</button>
          {wrong && <p className="site-inside__wrong">That isn’t the word.</p>}
        </form>
      ) : (
        <div className="site-inside__things">
          {things.map((t, i) => {
            const blurred = t.blurred && !opened.has(i);
            const pic = t.pictureData && /^data:image\/(webp|jpeg|png|svg\+xml);base64,/.test(t.pictureData) ? t.pictureData : t.picture ? fileUrl(snap, t.picture) : '';
            return (
              <article key={i} className="site-inside__thing" data-kind={t.kind}>
                <h4>{t.title}</h4>
                <div data-blurred={blurred ? '' : undefined}>
                  {pic && <img src={pic} alt="" />}
                  {t.text && <p>{t.text}</p>}
                  {t.cardId && cardName(t.cardId) && <a href={`#/card/${t.cardId}`}>{cardName(t.cardId)}</a>}
                </div>
                {blurred && (
                  <button type="button" onClick={() => setOpened(new Set([...opened, i]))}>
                    Read it
                  </button>
                )}
              </article>
            );
          })}
          {!things.length && <p>Nothing inside.</p>}
        </div>
      )}
      {(spot.mapId || (spot.cardId && cardName(spot.cardId))) && (
        <div className="site-inside__ways">
          {spot.mapId && (
            <a href={`#/map/${spot.mapId}`} onClick={onClose}>
              <DoorOpen size={13} /> Go into {mapName ?? 'it'}
            </a>
          )}
          {spot.cardId && cardName(spot.cardId) && (
            <a href={`#/card/${spot.cardId}`} onClick={onClose}>
              <BookOpen size={13} /> Read about {cardName(spot.cardId)}
            </a>
          )}
        </div>
      )}
      {spot.url && (
        <a className="site-inside__link" href={spot.url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={13} /> {(() => { try { return new URL(spot.url).hostname.replace(/^www\./, ''); } catch { return spot.url; } })()}
        </a>
      )}
    </div>
  );
};

const W = 168;
const H = 56;

export const TreeView: React.FC<{ snap: SiteSnapshot; version: SnapTree['versions'][number] }> = ({ snap, version }) => {
  const xs = version.nodes.map((n) => n.x);
  const ys = version.nodes.map((n) => n.y);
  const pad = 80;
  const x0 = (xs.length ? Math.min(...xs) : 0) - W / 2 - pad;
  const y0 = (ys.length ? Math.min(...ys) : 0) - H / 2 - pad;
  const width = (xs.length ? Math.max(...xs) - Math.min(...xs) : 0) + W + pad * 2;
  const height = (ys.length ? Math.max(...ys) - Math.min(...ys) : 0) + H + pad * 2;
  const pz = usePanZoom(width, height);
  const at = new Map(version.nodes.map((n) => [n.id, { ...n, x: n.x - x0, y: n.y - y0 }]));
  const cards = new Map(snap.cards.map((c) => [c.id, c]));
  const { view } = pz;
  const lines = version.ties.map((t, i) => {
    const to = at.get(t.to);
    if (!to) return null;
    const pair = t.from.includes('+') ? t.from.split('+').map((id) => at.get(id)) : null;
    let d = '';
    let mid = { x: 0, y: 0 };
    if (pair && pair[0] && pair[1]) {
      const j = { x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 };
      const top = to.y - H / 2;
      const y = Math.max(j.y + 20, top - 34);
      d = `M${j.x} ${j.y} V${y} H${to.x} V${top}`;
      mid = { x: to.x, y: (y + top) / 2 };
    } else {
      const from = at.get(t.from);
      if (!from) return null;
      if (t.shape === 'down') {
        const upper = from.y <= to.y ? from : to;
        const lower = upper === from ? to : from;
        const y = Math.max(upper.y + H / 2 + 18, lower.y - H / 2 - 34);
        d = `M${upper.x} ${upper.y + H / 2} V${y} H${lower.x} V${lower.y - H / 2}`;
        mid = { x: lower.x, y: (y + lower.y - H / 2) / 2 };
      } else {
        d = `M${from.x} ${from.y} L${to.x} ${to.y}`;
        mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      }
    }
    return { d, mid, t, key: i };
  });
  return (
    <div className="site-map site-tree">
      <div ref={pz.box} className="site-map__surface" {...pz.handlers} role="img" aria-label={`${version.name}: ${version.nodes.length} people`}>
        <div className="site-map__layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, width, height }}>
          <svg className="site-map__svg" viewBox={`0 0 ${width} ${height}`} width={width} height={height}>
            {lines.map((l) =>
              l ? (
                <g key={l.key}>
                  <path d={l.d} fill="none" className="site-tree__line" strokeDasharray={l.t.style === 'dashed' ? '7 5' : l.t.style === 'dotted' ? '1.5 5' : undefined} />
                  {l.t.shape === 'partner' && <circle cx={l.mid.x} cy={l.mid.y} r={5} className="site-tree__dot" />}
                  {l.t.shape === 'side' && l.t.says && (
                    <text x={l.mid.x} y={l.mid.y - 6} textAnchor="middle" className="site-tree__says">
                      {l.t.says}
                    </text>
                  )}
                </g>
              ) : null,
            )}
          </svg>
          {[...at.values()].map((n) => {
            const card = n.cardId ? cards.get(n.cardId) : undefined;
            const pic = card ? fileUrl(snap, card.picture) : '';
            const inner = (
              <>
                <span className="site-tree__face">{pic ? <img src={pic} alt="" /> : n.name.slice(0, 1)}</span>
                <span className="site-tree__who">
                  <strong>{n.name}</strong>
                  {n.deceased && <small>Died</small>}
                </span>
              </>
            );
            const style = { left: n.x - W / 2, top: n.y - H / 2, width: W, height: H };
            return card ? (
              <a key={n.id} href={`#/card/${card.id}`} className="site-tree__node" style={style} data-deceased={n.deceased ? '' : undefined} onClick={(e) => pz.moved.current && e.preventDefault()}>
                {inner}
              </a>
            ) : (
              <span key={n.id} className="site-tree__node" style={style} data-deceased={n.deceased ? '' : undefined}>
                {inner}
              </span>
            );
          })}
        </div>
      </div>
      <Controls zoom={(f) => pz.zoomAt(f, pz.size.w / 2, pz.size.h / 2)} fit={pz.fit} />
    </div>
  );
};
