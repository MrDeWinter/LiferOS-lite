import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, LocateFixed, Maximize, Minimize, Minus, Pin, PinOff, Plus, Search, Share2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { initialsOf, typeOf, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { layoutGraph, neighboursOf, relax } from '../../lib/worlds/graph';
import { openBeside, openCardPage } from '../../lib/worlds/nav';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { usePanZoom } from './usePanZoom';

/**
 * The world graph (Stage 3, on a world's Home): every card as its portrait, linked by what names it, its reference
 * properties and its relation trees. Grouped by type; names show as you zoom in. Pointing at a card brings it and its
 * links forward and fades the rest; a click opens it beside, a double-click opens it. Dragging a card pins it there
 * (its neighbours follow); cards can be hidden. What's pinned, hidden and filtered is kept for this world on this
 * device. Nothing moves by itself.
 */

interface GraphPrefs {
  pins: Record<string, [number, number]>;
  hidden: string[];
  lonely: boolean;
  types: string[];
  strength: number;
}
const KEY = (personId: string, worldId: string) => `liferos.worlds.graph.v1.${personId}.${worldId}`;
const readPrefs = (key: string): GraphPrefs => {
  const base: GraphPrefs = { pins: {}, hidden: [], lonely: false, types: [], strength: 0.5 };
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<GraphPrefs> | null;
    return raw ? { ...base, ...raw } : base;
  } catch {
    return base;
  }
};
const R = 18;

/** `onCard`: where a click on a card goes (a page's world module keeps it in place). */
export const WorldGraph: React.FC<{ ow: OpenWorld; personId: string; onCard?: (cardId: string) => void }> = ({ ow, personId, onCard }) => {
  const key = KEY(personId, ow.world.id);
  const [prefs, setPrefsState] = useState<GraphPrefs>(() => readPrefs(key));
  useEffect(() => setPrefsState(readPrefs(key)), [key]);
  const setPrefs = (next: GraphPrefs) => {
    setPrefsState(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // not remembered
    }
  };
  const boxRef = useRef<HTMLDivElement>(null);
  const pz = usePanZoom(boxRef, { min: 0.1, max: 3 });
  const [hover, setHover] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [full, setFull] = useState(false);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const down = useRef<{ id: string | null; x: number; y: number; moved: boolean } | null>(null);
  const lastClick = useRef<{ t: number; id: string } | null>(null);

  const allLinks = ow.graphLinks();
  const hidden = new Set(prefs.hidden);
  const cards = ow.cards.filter((c) => !hidden.has(c.id) && (!prefs.types.length || prefs.types.includes(ow.world.types.find((t) => t.id === c.typeId)?.parentId ?? c.typeId) || prefs.types.includes(c.typeId)));
  const shownIds = new Set(cards.map((c) => c.id));
  const links = allLinks.filter((l) => shownIds.has(l.from) && shownIds.has(l.to));
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const visible = prefs.lonely ? cards.filter((c) => linked.has(c.id)) : cards;
  const topOf = (typeId: string) => {
    let t = ow.world.types.find((x) => x.id === typeId);
    while (t?.parentId) t = ow.world.types.find((x) => x.id === t!.parentId);
    return t?.id ?? typeId;
  };

  const nodes = useMemo(
    () => layoutGraph(visible.map((c) => ({ id: c.id, typeId: topOf(c.typeId) })), links, { pins: prefs.pins, typeOrder: ow.world.types.filter((t) => !t.parentId).map((t) => t.id) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible.map((c) => c.id).join(','), links.map((l) => `${l.from}|${l.to}|${l.weight}`).join(','), JSON.stringify(prefs.pins), ow.world.types],
  );
  // While a card is dragged its neighbours follow (a few relaxing rounds with it held).
  const shown = useMemo(() => {
    if (!drag) return nodes;
    const copy = nodes.map((n) => (n.id === drag.id ? { ...n, x: drag.x, y: drag.y } : { ...n }));
    relax(copy, links, { pinned: new Set([drag.id, ...Object.keys(prefs.pins)]), rounds: 12 });
    return copy;
  }, [nodes, drag]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = new Map(shown.map((n) => [n.id, n]));

  useEffect(() => {
    document.documentElement.toggleAttribute('data-worlds-focus', full);
    return () => document.documentElement.removeAttribute('data-worlds-focus');
  }, [full]);

  const fitAll = () => {
    if (!shown.length) return;
    const xs = shown.map((n) => n.x);
    const ys = shown.map((n) => n.y);
    pz.fit({ x: Math.min(...xs) - 60, y: Math.min(...ys) - 60, w: Math.max(...xs) - Math.min(...xs) + 120, h: Math.max(...ys) - Math.min(...ys) + 120 }, 20, 1.4);
  };
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !pz.size.w || !shown.length) return;
    fitted.current = true;
    fitAll();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const focus = hover ?? chosen;
  const near = focus ? neighboursOf(links, focus) : null;
  const q = query.trim().toLowerCase();
  const found = q ? new Set(visible.filter((c) => c.name.toLowerCase().includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q))).map((c) => c.id)) : null;
  const namesShow = pz.view.scale > 0.55;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const id = (e.target as Element).closest<SVGElement>('[data-card]')?.dataset.card ?? null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    down.current = { id, ...pz.local(e), moved: false };
    if (!id) pz.panHandlers.start(e);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) return;
    if (!d.id) {
      if (pz.panHandlers.move(e)) d.moved = true;
      return;
    }
    const p = pz.local(e);
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < 4) return;
    d.moved = true;
    const u = pz.toUnits(e);
    setDrag({ id: d.id, x: u.x, y: u.y });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    pz.panHandlers.end();
    if (!d) return;
    if (d.moved) {
      if (d.id) {
        const u = pz.toUnits(e);
        setDrag(null);
        setPrefs({ ...prefs, pins: { ...prefs.pins, [d.id]: [Math.round(u.x), Math.round(u.y)] } });
      }
      return;
    }
    if (!d.id) return setChosen(null);
    const was = lastClick.current;
    const double = !!was && was.id === d.id && e.timeStamp - was.t < 450;
    lastClick.current = double ? null : { t: e.timeStamp, id: d.id };
    if (double) return onCard ? onCard(d.id) : openCardPage(d.id);
    setChosen(d.id);
    (onCard ?? openBeside)(d.id);
  };

  const topTypes = ow.world.types.filter((t) => !t.parentId && ow.cards.some((c) => topOf(c.typeId) === t.id));
  const hiddenCards = prefs.hidden.map((id) => ow.byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);

  return (
    <section className={`surface-card world-graph${full ? ' world-graph--full' : ''}`} aria-label="The world graph">
      <div className="world-graph__bar">
        <h2 className="world-section__title" style={{ margin: 0 }}>
          <Share2 size={12} /> How it all connects
        </h2>
        <span style={{ flex: 1 }} />
        <label className="search-field world-graph__search">
          <Search size={12} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a card in the graph"
            placeholder="Find a card"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !found?.size) return;
              const n = at.get([...found][0]!);
              if (n) pz.setView({ scale: 1.2, tx: pz.size.w / 2 - n.x * 1.2, ty: pz.size.h / 2 - n.y * 1.2 });
            }}
          />
        </label>
        <div className="world-graph__types" role="group" aria-label="Show these types">
          {topTypes.map((t) => {
            const on = !prefs.types.length || prefs.types.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                className="world-option"
                aria-pressed={on}
                style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color] }}
                onClick={() => {
                  const current = prefs.types.length ? prefs.types : topTypes.map((x) => x.id);
                  const next = on ? current.filter((x) => x !== t.id) : [...current, t.id];
                  setPrefs({ ...prefs, types: next.length === topTypes.length ? [] : next });
                }}
              >
                {t.plural}
              </button>
            );
          })}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost" />}>Show…</DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setPrefs({ ...prefs, lonely: !prefs.lonely })}>{prefs.lonely ? '✓ ' : ''}Only cards with links</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPrefs({ ...prefs, strength: prefs.strength >= 0.8 ? 0.25 : prefs.strength + 0.25 })}>Links: {prefs.strength <= 0.25 ? 'faint' : prefs.strength <= 0.5 ? 'soft' : prefs.strength <= 0.75 ? 'clear' : 'strong'} (click to change)</DropdownMenuItem>
              {Object.keys(prefs.pins).length > 0 && (
                <DropdownMenuItem onClick={() => setPrefs({ ...prefs, pins: {} })}>
                  <PinOff size={13} /> Let every pinned card go ({Object.keys(prefs.pins).length})
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            {hiddenCards.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>Hidden · click to bring back</DropdownMenuLabel>
                {hiddenCards.map((c) => (
                  <DropdownMenuItem key={c.id} onClick={() => setPrefs({ ...prefs, hidden: prefs.hidden.filter((x) => x !== c.id) })}>
                    {c.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onClick={() => setPrefs({ ...prefs, hidden: [] })}>Bring them all back</DropdownMenuItem>
              </DropdownMenuGroup>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" className="icon-btn" aria-label={full ? 'Back to Home' : 'Full screen'} title={full ? 'Back to Home' : 'Full screen'} onClick={() => setFull((f) => !f)}>
          {full ? <Minimize size={14} /> : <Maximize size={14} />}
        </button>
      </div>
      <div
        ref={boxRef}
        className="world-graph__surface"
        role="application"
        aria-label={`${visible.length} cards and ${links.length} links`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          down.current = null;
          pz.panHandlers.end();
          setDrag(null);
        }}
      >
        {!visible.length && <p className="t-callout muted world-graph__empty">{ow.cards.length ? 'Nothing to show with these settings.' : 'Cards show here as you make them, linked by what names what.'}</p>}
        <svg width="100%" height="100%">
          <g transform={`translate(${pz.view.tx} ${pz.view.ty}) scale(${pz.view.scale})`}>
            {links.map((l) => {
              const a = at.get(l.from);
              const b = at.get(l.to);
              if (!a || !b) return null;
              const lit = focus && (l.from === focus || l.to === focus);
              return <line key={`${l.from}|${l.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="world-graph__link" data-lit={lit ? '' : undefined} style={{ opacity: focus ? (lit ? 0.95 : 0.06) : prefs.strength, strokeWidth: Math.min(4, 0.8 + l.weight * 0.6) }} />;
            })}
            {shown.map((n) => {
              const c = ow.byId.get(n.id);
              if (!c) return null;
              const type = typeOf(ow.world, c.typeId);
              const dim = (focus && focus !== n.id && !near?.has(n.id)) || (found && !found.has(n.id));
              const big = focus === n.id || found?.has(n.id);
              const r = R * (big ? 1.3 : 1) + Math.min(8, n.degree);
              return (
                <g key={n.id} transform={`translate(${n.x} ${n.y})`} className="world-graph__node" data-card={n.id} data-dim={dim ? '' : undefined} style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[type?.color ?? 'grey'] }} onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}>
                  <circle r={r} className="world-graph__ring" />
                  {c.picture ? (
                    <>
                      <clipPath id={`world-graph-${n.id}`}>
                        <circle r={r - 2} />
                      </clipPath>
                      <image href={c.picture} x={-(r - 2)} y={-(r - 2)} width={(r - 2) * 2} height={(r - 2) * 2} clipPath={`url(#world-graph-${n.id})`} preserveAspectRatio="xMidYMid slice" />
                    </>
                  ) : (
                    <text className="world-graph__initials" textAnchor="middle" dominantBaseline="central" fontSize={r * 0.7}>
                      {initialsOf(c.name)}
                    </text>
                  )}
                  {prefs.pins[n.id] && <circle r={3.5} cx={r * 0.72} cy={-r * 0.72} className="world-graph__pinmark" />}
                  {(namesShow || big || focus === n.id || near?.has(n.id)) && (
                    <text y={r + 13} textAnchor="middle" className="world-graph__name">
                      {c.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
        {chosen && ow.byId.has(chosen) && (
          <div className="world-graph__chosen glass" onPointerDown={(e) => e.stopPropagation()}>
            <strong>{ow.byId.get(chosen)!.name}</strong>
            <span className="t-footnote">{neighboursOf(links, chosen).size} {neighboursOf(links, chosen).size === 1 ? 'link' : 'links'}</span>
            {prefs.pins[chosen] ? (
              <button type="button" className="btn-modern-ghost" onClick={() => { const { [chosen]: _gone, ...pins } = prefs.pins; setPrefs({ ...prefs, pins }); }}>
                <PinOff size={12} /> Let it go
              </button>
            ) : (
              <span className="t-footnote">
                <Pin size={11} /> Drag to pin it
              </span>
            )}
            <button type="button" className="btn-modern-ghost" onClick={() => { setPrefs({ ...prefs, hidden: [...prefs.hidden, chosen] }); setChosen(null); }}>
              <EyeOff size={12} /> Hide
            </button>
          </div>
        )}
        <div className="world-graph__zoom" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => pz.zoomAt(1.3, pz.size.w / 2, pz.size.h / 2)}>
            <Plus size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => pz.zoomAt(1 / 1.3, pz.size.w / 2, pz.size.h / 2)}>
            <Minus size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Show everything" onClick={fitAll}>
            <LocateFixed size={13} />
          </button>
        </div>
      </div>
    </section>
  );
};
