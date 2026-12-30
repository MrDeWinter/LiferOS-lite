import React, { useState, type CSSProperties } from 'react';
import { BookOpen, Building2, ChevronRight, Clock, Frame, Map as MapIcon, Network, Plus } from 'lucide-react';
import { groupBuildings, storeyLabel } from '../../lib/worlds/buildings';
import '../BranchedMenu.css';
import './worlds.css';
import { usePeople } from '../../lib/people';
import { typeAndBelow, type Card } from '../../lib/worlds/model';
import { openCanvas, openCardPage, openMap, openStory, openTimeline, openTree, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { useOpenWorld } from '../../lib/worlds/useWorld';
import { CardFace } from './WorldIcon';

/**
 * The open world's cards in LiferOS's sidebar, where Pages shows its notebooks: a section per type (its subtypes'
 * cards with it), cards inside cards one step further out, drawn with the notebooks tree's own branch lines and the
 * accent line to the open card.
 */

const ROW_HEIGHT = 36;
const PAD = 6;
const TRUNK = 14;
const RADIUS = 10;
const INDENT = 40;
const STEP = 16;
const r = Math.min(RADIUS, ROW_HEIGHT / 2 - 2);
const endX = INDENT - 8;
const rowY = (k: number) => PAD + k * ROW_HEIGHT + ROW_HEIGHT / 2;
const branchPath = (k: number, x: number) => `M ${TRUNK} ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${x}`;
const reachPath = (k: number, x: number) => `M ${TRUNK} 0 V ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${x}`;
const pathLength = (k: number, x: number) => rowY(k) - r + (Math.PI * r) / 2 + (x - TRUNK - r);

const OPEN_KEY = (worldId: string) => `liferos.worlds.sidebar.${worldId}`;
const readOpen = (worldId: string): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY(worldId)) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
};

interface ItemRow {
  id: string;
  name: string;
  thumb?: string;
  icon: React.ReactNode;
  drag?: string;
  open: () => void;
  depth?: number;
  /** A building's row: whether its floors show, and folding them. */
  kids?: { open: boolean; toggle: () => void };
  /** The rows it folds away, so it's reached while one of them is open. */
  holds?: string[];
}

interface Row {
  card: Card;
  depth: number;
  hasKids: boolean;
}

export const WorldSidebarTree: React.FC<{ color: string; accentColor: string; lineColor: string; onNewCard?: () => void }> = ({ color, accentColor, lineColor }) => {
  const { me } = usePeople();
  const nav = useWorldsNav();
  const ow = useOpenWorld(me.id);
  const [open, setOpen] = useState<Record<string, boolean>>(() => (ow ? readOpen(ow.world.id) : {}));
  if (!ow) return null;
  const { world, cards } = ow;
  const activeId = nav.view === 'card' ? nav.cardId : null;
  const toggle = (key: string, fallback: boolean) => {
    const next = { ...open, [key]: !(open[key] ?? fallback) };
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY(world.id), JSON.stringify(next));
    } catch {
      // not remembered
    }
  };
  const go = (id: string) => openCardPage(id);

  /**
   * A section of the world's maps, timelines or trees: one row each, the open one reached by the accent line. A row
   * with `kids` folds the rows after it (a building's floors, `depth` 1); folded, it's reached when one of them is open.
   */
  const itemSection = (key: string, title: string, rows: ItemRow[], activeId: string | null) => {
    if (!rows.length) return null;
    const isOpen = open[key] ?? true;
    const isActive = (m: ItemRow) => m.id === activeId || (!!activeId && !!m.kids && !m.kids.open && !!m.holds?.includes(activeId));
    const bodyH = PAD * 2 + rows.length * ROW_HEIGHT;
    return (
      <div className="branched-menu__section" data-open={isOpen ? '' : undefined}>
        <button type="button" className="branched-menu__head" aria-expanded={isOpen} onClick={() => toggle(key, true)} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', width: '100%' }}>
          <ChevronRight size={11} className="tree-chevron" data-open={isOpen ? '' : undefined} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>{title}</span>
          <span style={{ fontSize: '0.625rem', color: 'var(--text-faint)' }}>{rows.length}</span>
        </button>
        <div className="branched-menu__body" {...(isOpen ? {} : ({ inert: '' } as Record<string, string>))}>
          <div className="branched-menu__fold">
            <div className="branched-menu__tree" style={{ height: bodyH }}>
              <svg className="branched-menu__lines" width={INDENT + STEP} height={bodyH} aria-hidden="true">
                <path className="branched-menu__base" d={`M ${TRUNK} 0 V ${rowY(rows.length - 1) - r}`} />
                {rows.map((m, k) => (
                  <path key={m.id} className="branched-menu__base" d={branchPath(k, endX + (m.depth ?? 0) * STEP)} />
                ))}
                {rows.map((m, k) => {
                  const x = endX + (m.depth ?? 0) * STEP;
                  return <path key={`reach-${m.id}`} className="branched-menu__reach" d={reachPath(k, x)} style={{ strokeDasharray: pathLength(k, x), strokeDashoffset: isActive(m) ? 0 : pathLength(k, x) }} />;
                })}
              </svg>
              {rows.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="branched-menu__item"
                  style={m.depth ? { paddingLeft: INDENT + m.depth * STEP } : undefined}
                  data-active={isActive(m) ? '' : undefined}
                  aria-current={m.id === activeId ? 'page' : undefined}
                  tabIndex={isOpen ? 0 : -1}
                  draggable={!!m.drag}
                  onDragStart={(e) => {
                    if (!m.drag) return;
                    e.dataTransfer.setData(m.drag, m.id);
                    e.dataTransfer.setData('text/plain', m.name);
                    e.dataTransfer.effectAllowed = 'copyLink';
                  }}
                  onClick={m.open}
                >
                  <span className="branched-menu__icon">
                    <span className="world-sidebar__mapthumb" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined} aria-hidden="true">
                      {!m.thumb && m.icon}
                    </span>
                  </span>
                  <span className="branched-menu__label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>
                    {m.name}
                  </span>
                  {m.kids && (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={`${m.kids.open ? 'Fold' : 'Show'} ${m.name}’s floors`}
                      className="world-sidebar__kid"
                      onClick={(e) => {
                        e.stopPropagation();
                        m.kids!.toggle();
                      }}
                    >
                      <ChevronRight size={11} className="tree-chevron" data-open={m.kids.open ? '' : undefined} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // A building's floors under one row (folded unless one of them is open), the top floor first, as in the building.
  const openMapId = nav.view === 'map' ? nav.mapId : null;
  const mapRows: ItemRow[] = groupBuildings(ow.maps).flatMap((e): ItemRow[] => {
    if (e.kind === 'map') return [{ id: e.map.id, name: e.map.name, thumb: e.map.thumb, icon: <MapIcon size={11} />, drag: 'application/x-liferos-world-map', open: () => openMap(e.map.id) }];
    const key = `building:${e.id}`;
    const here = !!openMapId && e.storeys.some((s) => s.id === openMapId);
    const unfolded = open[key] ?? here;
    const head: ItemRow = { id: key, name: e.name, thumb: e.entry.thumb, icon: <Building2 size={11} />, open: () => openMap(e.entry.id), kids: { open: unfolded, toggle: () => toggle(key, here) }, holds: e.storeys.map((s) => s.id) };
    if (!unfolded) return [head];
    return [head, ...[...e.storeys].reverse().map((s) => ({ id: s.id, name: storeyLabel(s, e.name), thumb: s.thumb, icon: <MapIcon size={11} />, drag: 'application/x-liferos-world-map', open: () => openMap(s.id), depth: 1 }))];
  });

  const sections = world.types
    .filter((t) => !t.parentId)
    .map((t) => {
      const ids = typeAndBelow(world.types, t.id);
      const inType = cards.filter((c) => ids.has(c.typeId));
      const known = new Set(inType.map((c) => c.id));
      const rows: Row[] = [];
      const add = (c: Card, depth: number) => {
        const kids = inType.filter((k) => k.parentId === c.id);
        rows.push({ card: c, depth, hasKids: kids.length > 0 });
        if (kids.length && (open[`card:${c.id}`] ?? depth === 0) && depth < 3) kids.forEach((k) => add(k, depth + 1));
      };
      // A card whose parent is of another type (a district of a city) sits at the top of its own type.
      inType.filter((c) => !c.parentId || !known.has(c.parentId)).forEach((c) => add(c, 0));
      return { type: t, rows, count: inType.length };
    })
    .filter((s) => s.count > 0);

  return (
    <nav
      className="branched-menu"
      aria-label={`${world.name}’s cards`}
      style={{ '--bm-w': '210px', '--bm-ink': color, '--bm-accent': accentColor, '--bm-line': lineColor, '--bm-indent': `${INDENT}px`, marginTop: '0.4rem' } as CSSProperties}
    >
      <div className="sidebar-tree__header">
        <button type="button" className="sidebar-tree__title world-sidebar__title" onClick={() => setWorldsNav({ view: 'home', side: [] })} title={`${world.name}’s home`}>
          {world.name}
        </button>
        {ow.canEdit && (
          <button type="button" className="btn-modern-ghost" style={{ padding: '0.1rem 0.3rem' }} title="New card" aria-label="New card" onClick={() => setWorldsNav({ tab: 'worlds', ask: 'new-card' })}>
            <Plus size={12} />
          </button>
        )}
      </div>
      {itemSection('stories', 'Writing', ow.stories.map((s) => ({ id: s.id, name: s.name, thumb: s.cover, icon: <BookOpen size={11} />, drag: 'application/x-liferos-world-story', open: () => openStory(s.id) })), nav.view === 'story' ? nav.storyId : null)}
      {itemSection('maps', 'Maps', mapRows, nav.view === 'map' ? nav.mapId : null)}
      {itemSection('timelines', 'Timelines', ow.timelines.map((t) => ({ id: t.id, name: t.name, icon: <Clock size={11} />, drag: 'application/x-liferos-world-timeline', open: () => openTimeline(t.id) })), nav.view === 'timeline' ? nav.timelineId : null)}
      {itemSection('trees', 'Relations', ow.trees.map((t) => ({ id: t.id, name: t.name, icon: <Network size={11} />, drag: 'application/x-liferos-world-tree', open: () => openTree(t.id) })), nav.view === 'tree' ? nav.treeId : null)}
      {itemSection('canvases', 'Canvas', ow.canvases.map((c) => ({ id: c.id, name: c.name, icon: <Frame size={11} />, open: () => openCanvas(c.id) })), nav.view === 'canvas' ? nav.canvasId : null)}
      {sections.length === 0 && <p className="t-footnote" style={{ margin: '0 0 0.5rem' }}>No cards yet.</p>}
      {sections.map(({ type, rows }) => {
        const key = `type:${type.id}`;
        const isOpen = open[key] ?? true;
        const bodyH = PAD * 2 + rows.length * ROW_HEIGHT;
        const reachX = (row: Row) => endX + row.depth * STEP;
        return (
          <div key={type.id} className="branched-menu__section" data-open={isOpen ? '' : undefined}>
            <button type="button" className="branched-menu__head" aria-expanded={isOpen} onClick={() => toggle(key, true)} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', width: '100%' }}>
              <ChevronRight size={11} className="tree-chevron" data-open={isOpen ? '' : undefined} aria-hidden="true" />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{type.plural}</span>
              <span style={{ fontSize: '0.625rem', color: 'var(--text-faint)' }}>{rows.length}</span>
            </button>
            <div className="branched-menu__body" {...(isOpen ? {} : ({ inert: '' } as Record<string, string>))}>
              <div className="branched-menu__fold">
                <div className="branched-menu__tree" style={{ height: bodyH }}>
                  <svg className="branched-menu__lines" width={INDENT + 3 * STEP} height={bodyH} aria-hidden="true">
                    <path className="branched-menu__base" d={`M ${TRUNK} 0 V ${rowY(rows.length - 1) - r}`} />
                    {rows.map((row, k) => (
                      <path key={row.card.id} className="branched-menu__base" d={branchPath(k, reachX(row))} />
                    ))}
                    {rows.map((row, k) => (
                      <path
                        key={`reach-${row.card.id}`}
                        className="branched-menu__reach"
                        d={reachPath(k, reachX(row))}
                        style={{ strokeDasharray: pathLength(k, reachX(row)), strokeDashoffset: row.card.id === activeId ? 0 : pathLength(k, reachX(row)) }}
                      />
                    ))}
                  </svg>
                  {rows.map((row) => (
                    <button
                      key={row.card.id}
                      type="button"
                      className="branched-menu__item"
                      style={row.depth ? { paddingLeft: INDENT + row.depth * STEP } : undefined}
                      data-active={row.card.id === activeId ? '' : undefined}
                      aria-current={row.card.id === activeId ? 'page' : undefined}
                      tabIndex={isOpen ? 0 : -1}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-liferos-world-card', row.card.id);
                        e.dataTransfer.setData('text/plain', row.card.name);
                        e.dataTransfer.effectAllowed = 'copyLink';
                      }}
                      onClick={() => go(row.card.id)}
                    >
                      <span className="branched-menu__icon">
                        <CardFace card={row.card} type={world.types.find((t) => t.id === row.card.typeId)} size={18} />
                      </span>
                      <span className="branched-menu__label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>
                        {row.card.name}
                      </span>
                      {row.hasKids && (
                        <span
                          role="button"
                          tabIndex={-1}
                          aria-label={`${(open[`card:${row.card.id}`] ?? row.depth === 0) ? 'Fold' : 'Show'} what’s inside ${row.card.name}`}
                          className="world-sidebar__kid"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(`card:${row.card.id}`, row.depth === 0);
                          }}
                        >
                          <ChevronRight size={11} className="tree-chevron" data-open={(open[`card:${row.card.id}`] ?? row.depth === 0) ? '' : undefined} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
};
