import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Copy, LocateFixed, Minus, MoreHorizontal, Network, Pencil, Plus, Redo2, Trash2, Undo2, Unlink, UserPlus, Wand2, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { newId, typeOf, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { openBeside, openCardPage, openTree, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { deleteWorldItem, saveCard, saveTree, treeById } from '../../lib/worlds/store';
import * as T from '../../lib/worlds/trees';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { mapId } from '../../lib/worlds/maps';
import { usePanZoom } from './usePanZoom';
import { WhoPicker } from './WhoPicker';
import { CardFace, TypeGlyph } from './WorldIcon';

/**
 * A relation tree: people as portrait chips, ties as lines named on them, versions as tabs. Pointing at a
 * person shows a + on each side: above adds their parent (boss, liege), below their child (report), beside their
 * partner, each with one name. A partnership has a dot in its line and children hang from it. Clicking a person opens
 * their card beside; dragging moves them (on a 20-unit grid). `mode="block"` is the same tree inside a card's text.
 */

type Sel = { kind: 'node' | 'tie'; id: string } | null;
const W = T.NODE_W;
const H = T.NODE_H;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DASH: Record<T.TieStyle, string | undefined> = { solid: undefined, dashed: '7 5', dotted: '1.5 5' };

function boxOf(v: T.TreeVersion) {
  if (!v.nodes.length) return { x: -300, y: -200, w: 600, h: 400 };
  const xs = v.nodes.map((n) => n.x);
  const ys = v.nodes.map((n) => n.y);
  const x = Math.min(...xs) - W / 2;
  const y = Math.min(...ys) - H / 2;
  return { x, y, w: Math.max(...xs) + W / 2 - x, h: Math.max(...ys) + H / 2 - y };
}

/** A tie as a path, where its name goes, and where its dot is (partnerships). */
function tieGeometry(v: T.TreeVersion, tie: T.Tie, kind: T.TieKind | undefined, at: (id: string) => T.TreeNode | undefined): { d: string; mid: { x: number; y: number }; dot?: { x: number; y: number } } | null {
  const to = at(tie.to);
  if (!to) return null;
  const fromNode = at(tie.from);
  const shape = kind?.shape ?? 'side';
  if (!fromNode) {
    // A child hanging from a pair's dot.
    const pair = v.ties.find((t) => t.id === tie.from);
    const a = pair && at(pair.from);
    const b = pair && at(pair.to);
    if (!a || !b) return null;
    const j = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const top = to.y - H / 2;
    const midY = Math.max(j.y + 20, top - 34);
    return { d: `M${j.x} ${j.y} V${midY} H${to.x} V${top}`, mid: { x: to.x, y: (midY + top) / 2 } };
  }
  if (shape === 'down') {
    const upper = fromNode.y <= to.y ? fromNode : to;
    const lower = upper === fromNode ? to : fromNode;
    const y1 = upper.y + H / 2;
    const y2 = lower.y - H / 2;
    if (y2 - y1 < 16) return { d: `M${fromNode.x} ${fromNode.y} L${to.x} ${to.y}`, mid: { x: (fromNode.x + to.x) / 2, y: (fromNode.y + to.y) / 2 } };
    const midY = Math.max(y1 + 18, y2 - 34);
    return { d: `M${upper.x} ${y1} V${midY} H${lower.x} V${y2}`, mid: { x: lower.x, y: (midY + y2) / 2 } };
  }
  const mid = { x: (fromNode.x + to.x) / 2, y: (fromNode.y + to.y) / 2 };
  return { d: `M${fromNode.x} ${fromNode.y} L${to.x} ${to.y}`, mid, ...(shape === 'partner' ? { dot: mid } : {}) };
}

/** `onCard`: where a click on someone's card goes (a page's world module keeps it in place). */
export const TreeStage: React.FC<{ ow: OpenWorld; tree: T.RelationTree; mode?: 'stage' | 'block'; onCard?: (cardId: string) => void }> = ({ ow, tree, mode = 'stage', onCard }) => {
  const nav = useWorldsNav();
  const block = mode === 'block';
  const editable = ow.canEdit && !block;
  const boxRef = useRef<HTMLDivElement>(null);
  const pz = usePanZoom(boxRef, { min: 0.12, max: 2.5, wheelNeedsCtrl: block });
  const { view } = pz;
  const [blockVersion, setBlockVersion] = useState<string | null>(null);
  const version = T.versionOf(tree, block ? blockVersion : nav.treeId === tree.id ? nav.versionId : null);
  const [sel, setSel] = useState<Sel>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const dragRef = useRef(drag);
  const [hover, setHover] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ at: { x: number; y: number }; fromId?: string; side?: T.Side } | null>(null);
  const [problem, setProblem] = useState('');
  const [dialog, setDialog] = useState<null | 'rename' | 'ties' | 'version'>(null);
  const history = useRef<{ past: T.RelationTree[]; future: T.RelationTree[] }>({ past: [], future: [] });
  const down = useRef<{ x: number; y: number; hit: { kind: string; id: string; side?: string } | null; moved: boolean; start: { x: number; y: number } } | null>(null);
  const lastClick = useRef<{ t: number; x: number; y: number } | null>(null);

  const cardName = (id: string) => ow.byId.get(id)?.name;
  const at = (id: string) => version.nodes.find((n) => n.id === id);
  const shownAt = (id: string) => {
    const n = at(id);
    if (!n || !drag || drag.id !== id) return n;
    return { ...n, x: T.snap(n.x + drag.dx), y: T.snap(n.y + drag.dy) };
  };

  // A tree opens fitted to its people; another version keeps the view.
  const placed = useRef<string | null>(null);
  useEffect(() => {
    if (!pz.size.w || placed.current === tree.id) return;
    placed.current = tree.id;
    pz.fit(boxOf(version), block ? 16 : 60, 1);
  }, [pz.size.w, tree.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Asked to show someone (a card's Relations).
  useEffect(() => {
    if (block || !nav.focusId || nav.view !== 'tree' || !pz.size.w) return;
    const n = version.nodes.find((x) => x.id === nav.focusId);
    if (n) {
      pz.setView({ scale: 1, tx: pz.size.w / 2 - n.x, ty: pz.size.h / 2 - n.y });
      setSel({ kind: 'node', id: n.id });
    }
    setWorldsNav({ focusId: null });
  }, [nav.focusId, pz.size.w]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = useCallback(
    (change: (t: T.RelationTree) => T.RelationTree) => {
      const before = treeById(tree.id);
      if (!before) return;
      let after: T.RelationTree;
      try {
        after = change(before);
      } catch (e) {
        setProblem(errorText(e));
        return;
      }
      if (after === before) return;
      setProblem('');
      history.current = { past: [...history.current.past.slice(-49), before], future: [] };
      saveTree(after).catch((e) => setProblem(errorText(e)));
    },
    [tree.id],
  );
  const changeVersion = (change: (v: T.TreeVersion) => T.TreeVersion) => commit((t) => T.withVersion(t, change(T.versionOf(t, version.id))));
  const undo = () => {
    const prev = history.current.past.pop();
    const now = treeById(tree.id);
    if (!prev || !now) return;
    history.current.future.push(now);
    void saveTree(prev).catch((e) => setProblem(errorText(e)));
  };
  const redo = () => {
    const next = history.current.future.pop();
    const now = treeById(tree.id);
    if (!next || !now) return;
    history.current.past.push(now);
    void saveTree(next).catch((e) => setProblem(errorText(e)));
  };

  const setVersion = (id: string) => (block ? setBlockVersion(id) : setWorldsNav({ treeId: tree.id, versionId: id }));

  // ---- Pointer ----

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const h = (e.target as Element).closest<HTMLElement | SVGElement>('[data-hit]');
    const hit = h ? { kind: h.dataset.hit ?? '', id: h.dataset.id ?? '', side: h.dataset.side } : null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    down.current = { ...pz.local(e), hit, moved: false, start: pz.toUnits(e) };
    if (!hit || hit.kind === 'tie' || !editable) pz.panHandlers.start(e);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) return;
    if (pz.panHandlers.active()) {
      if (pz.panHandlers.move(e)) d.moved = true;
      return;
    }
    const p = pz.local(e);
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < 4) return;
    d.moved = true;
    if (d.hit?.kind === 'node' && editable) {
      const u = pz.toUnits(e);
      const next = { id: d.hit.id, dx: u.x - d.start.x, dy: u.y - d.start.y };
      dragRef.current = next;
      setDrag(next);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    pz.panHandlers.end();
    if (!d) return;
    if (d.moved) {
      const dr = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (dr && d.hit?.kind === 'node') {
        const u = pz.toUnits(e);
        const dx = u.x - d.start.x;
        const dy = u.y - d.start.y;
        changeVersion((v) => ({ ...v, nodes: v.nodes.map((n) => (n.id === dr.id ? { ...n, x: T.snap(n.x + dx), y: T.snap(n.y + dy) } : n)) }));
      }
      return;
    }
    const was = lastClick.current;
    const double = !!was && e.timeStamp - was.t < 450 && Math.hypot(d.x - was.x, d.y - was.y) < 8;
    lastClick.current = double ? null : { t: e.timeStamp, x: d.x, y: d.y };
    const hit = d.hit;
    if (!hit) return setSel(null);
    if (hit.kind === 'handle' && editable) {
      setAsk({ at: pz.local(e), fromId: hit.id, side: hit.side as T.Side });
      return;
    }
    if (hit.kind === 'node') {
      const n = at(hit.id);
      if (double && n?.cardId) return block ? (onCard ?? openBeside)(n.cardId) : openCardPage(n.cardId);
      setSel({ kind: 'node', id: hit.id });
      if (n?.cardId) (onCard ?? openBeside)(n.cardId);
      return;
    }
    if (hit.kind === 'tie') setSel({ kind: 'tie', id: hit.id });
  };

  // ---- Keys ----
  const keys = useRef({ sel, ask });
  keys.current = { sel, ask };
  useEffect(() => {
    if (block) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!boxRef.current?.isConnected || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || document.querySelector('[role="dialog"][aria-modal="true"], .crm-dialog, .confirm-dialog')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && editable) {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && editable) {
        e.preventDefault();
        return redo();
      }
      if (e.key === 'Escape') {
        if (keys.current.ask) return setAsk(null);
        return setSel(null);
      }
      const s = keys.current.sel;
      if ((e.key === 'Delete' || e.key === 'Backspace') && s && editable) {
        e.preventDefault();
        removeSel(s);
      }
      if (e.key === '0') pz.fit(boxOf(version), 60, 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const removeSel = (s: NonNullable<Sel>) => {
    changeVersion((v) => (s.kind === 'node' ? T.removeNode(v, s.id) : T.removeTie(v, s.id)));
    setSel(null);
  };

  const addPerson = (who: { cardId: string } | { name: string }) => {
    const a = ask;
    setAsk(null);
    if (!a) return;
    const ids = { node: mapId('node'), tie: mapId('tie') };
    if (a.fromId && a.side) {
      changeVersion((v) => T.addRelative(tree, v, a.fromId!, a.side!, who, ids).version);
    } else {
      const spot = { x: T.snap((a.at.x - view.tx) / view.scale), y: T.snap((a.at.y - view.ty) / view.scale) };
      changeVersion((v) => {
        const free = T.freeSpot(v, spot.x, spot.y);
        return { ...v, nodes: [...v.nodes, { id: ids.node, x: free.x, y: free.y, ...('cardId' in who ? { cardId: who.cardId } : { name: who.name }) }] };
      });
    }
    setSel({ kind: 'node', id: ids.node });
  };

  // Cards dragged from the sidebar join the tree where they're dropped.
  const onDrop = (e: React.DragEvent) => {
    if (!editable) return;
    const cardId = e.dataTransfer.getData('application/x-liferos-world-card');
    if (!cardId || !ow.byId.has(cardId)) return;
    e.preventDefault();
    const u = pz.toUnits(e);
    const id = mapId('node');
    changeVersion((v) => {
      const free = T.freeSpot(v, u.x, u.y);
      return { ...v, nodes: [...v.nodes, { id, cardId, x: free.x, y: free.y }] };
    });
    setSel({ kind: 'node', id });
  };

  const onCards = new Set(version.nodes.map((n) => n.cardId).filter((x): x is string => !!x));
  const selNode = sel?.kind === 'node' ? at(sel.id) : undefined;
  const selTie = sel?.kind === 'tie' ? version.ties.find((t) => t.id === sel.id) : undefined;
  const geo = version.ties.map((tie) => ({ tie, kind: T.kindOf(tree, tie.kindId), g: tieGeometry(version, tie, T.kindOf(tree, tie.kindId), shownAt) }));

  return (
    <div className={`world-tree${block ? ' world-tree--block' : ''}`}>
      {!block && (
        <div className="world-tree__versions" role="tablist" aria-label="Versions of this tree">
          {tree.versions.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={v.id === version.id} className="world-tree__version" onClick={() => setVersion(v.id)}>
              {v.name}
            </button>
          ))}
          {editable && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="world-tree__version world-tree__version--more" aria-label="Versions" />}>
                <ChevronDown size={13} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => setDialog('version')}>
                  <Copy size={13} /> New version from “{version.name}”…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDialog('rename')}>
                  <Pencil size={13} /> Rename “{version.name}”…
                </DropdownMenuItem>
                {tree.versions.length > 1 && (
                  <DropdownMenuItem
                    onClick={async () => {
                      if (!(await confirmAction({ title: `Delete the version ${version.name}?`, description: 'Its people and ties go; the other versions and the cards stay.', confirmLabel: 'Delete version' }))) return;
                      const rest = tree.versions.filter((v) => v.id !== version.id);
                      commit((t) => ({ ...t, versions: t.versions.filter((v) => v.id !== version.id) }));
                      setVersion(rest[0]!.id);
                    }}
                  >
                    <Trash2 size={13} /> Delete this version…
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}

      <div
        ref={boxRef}
        className="world-tree__surface"
        role="application"
        aria-label={`${tree.name}, a ${T.PRESET_NAMES[tree.preset].name.toLowerCase()} tree`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          down.current = null;
          pz.panHandlers.end();
          setDrag(null);
        }}
        onDragOver={(e) => {
          if (editable && e.dataTransfer.types.includes('application/x-liferos-world-card')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
          }
        }}
        onDrop={onDrop}
      >
        <div className="world-tree__layer" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})` }}>
          <svg className="world-tree__lines" width={1} height={1} aria-hidden="true">
            {geo.map(({ tie, kind, g }) =>
              g ? (
                <g key={tie.id} className="world-tree__tie" data-selected={selTie?.id === tie.id ? '' : undefined}>
                  <path d={g.d} className="world-tree__line" strokeDasharray={DASH[tie.style ?? kind?.style ?? 'solid']} />
                  <path d={g.d} className="world-tree__hitline" data-hit="tie" data-id={tie.id} />
                  {g.dot && <circle cx={g.dot.x} cy={g.dot.y} r={5} className="world-tree__dot" data-hit="tie" data-id={tie.id} />}
                </g>
              ) : null,
            )}
          </svg>
          {geo.map(({ tie, kind, g }) => {
            if (!g) return null;
            const text = tie.label || (kind?.shape === 'side' ? kind.name : '');
            if (!text) return null;
            return (
              <span key={`l-${tie.id}`} className="world-tree__tielabel" data-hit="tie" data-id={tie.id} data-selected={selTie?.id === tie.id ? '' : undefined} style={{ left: g.mid.x, top: g.dot ? g.mid.y - 16 : g.mid.y }}>
                {text}
              </span>
            );
          })}
          {version.nodes.map((raw) => {
            const n = shownAt(raw.id)!;
            const card = n.cardId ? ow.byId.get(n.cardId) : undefined;
            const type = card ? typeOf(ow.world, card.typeId) : undefined;
            const name = T.nodeName(n, cardName);
            return (
              <div
                key={n.id}
                className="world-tree__node"
                data-hit="node"
                data-id={n.id}
                data-selected={selNode?.id === n.id ? '' : undefined}
                data-deceased={n.deceased ? '' : undefined}
                style={{ left: n.x - W / 2, top: n.y - H / 2, width: W, height: H, ['--world-tone' as string]: TYPE_COLOR_VAR[type?.color ?? 'grey'] }}
                onPointerEnter={() => setHover(n.id)}
                onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                title={card ? `${name} · click to open beside, double-click to open` : name}
              >
                {card ? <CardFace card={card} type={type} size={36} /> : <span className="world-face world-face--spot" style={{ width: 36, height: 36 }} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
                <span className="world-tree__who">
                  <strong>{name}</strong>
                  <small>{n.deceased ? 'Died' : type?.name ?? (card ? '' : 'Not a card')}</small>
                </span>
                {editable && hover === n.id && !drag && (
                  <>
                    {(['up', 'down', 'left', 'right'] as const).map((side) => (
                      <button key={side} type="button" className={`world-tree__handle world-tree__handle--${side}`} data-hit="handle" data-id={n.id} data-side={side} aria-label={handleLabel(tree, side, name)} title={handleLabel(tree, side, name)}>
                        <Plus size={11} />
                      </button>
                    ))}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
        {!version.nodes.length && (
          <div className="world-tree__empty" onPointerDown={(e) => e.stopPropagation()}>
            <Network size={22} aria-hidden="true" />
            <p className="t-callout">{editable ? 'Add the first person, or drag a card here from the sidebar. Then point at them for a + on each side.' : 'Nobody in this version yet.'}</p>
            {editable && (
              <button type="button" className="btn-modern-primary" onClick={(e) => setAsk({ at: { x: (boxRef.current?.clientWidth ?? 600) / 2, y: (boxRef.current?.clientHeight ?? 400) / 2 - 40 } })}>
                <UserPlus size={14} /> Add the first person
              </button>
            )}
          </div>
        )}

      {ask && <WhoPicker ow={ow} at={ask.at} placeholder="Who is it?" already={onCards} alreadyLabel="in this tree" preferType={/charac|person|people|member/i} onClose={() => setAsk(null)} onChoose={addPerson} />}

      {block ? (
        <div className="world-map__blockbar">
          {tree.versions.length > 1 && (
            <select className="world-plain-select" aria-label="Version" value={version.id} onChange={(e) => setBlockVersion(e.target.value)}>
              {tree.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => pz.zoomAt(1.4, pz.size.w / 2, pz.size.h / 2)}>
            <Plus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => pz.zoomAt(1 / 1.4, pz.size.w / 2, pz.size.h / 2)}>
            <Minus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Show everyone" onClick={() => pz.fit(boxOf(version), 16, 1)}>
            <LocateFixed size={14} />
          </button>
          <button type="button" className="btn-modern-secondary world-map__open" onClick={() => openTree(tree.id, { versionId: version.id })}>
            <Network size={13} /> Open {tree.name}
          </button>
        </div>
      ) : (
        <>
          <div className="world-map__topright">
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="icon-btn world-map__btn" aria-label="More for this tree" />}>
                <MoreHorizontal size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{tree.name} · {T.PRESET_NAMES[tree.preset].name}</DropdownMenuLabel>
                  {editable && (
                    <DropdownMenuItem onClick={() => setDialog('ties')}>
                      <Network size={13} /> Kinds of tie…
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
                {editable && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => {
                        if (!(await confirmAction({ title: `Delete ${tree.name}?`, description: 'The tree and all its versions go, for everyone in this world. Its cards stay.', confirmLabel: 'Delete tree' }))) return;
                        await deleteWorldItem(tree.id).catch((e) => setProblem(errorText(e)));
                        setWorldsNav({ view: 'trees', treeId: null });
                      }}
                    >
                      <Trash2 size={13} /> Delete tree…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {editable && sel && (selNode || selTie) && (
            <TreeInspector ow={ow} tree={tree} version={version} node={selNode} tie={selTie} changeVersion={changeVersion} onRemove={() => removeSel(sel)} onClose={() => setSel(null)} />
          )}

          <div className="world-map__tools glass" role="toolbar" aria-label="Tree tools">
            {editable && (
              <>
                <button type="button" className="world-map__tool" aria-label="Add someone" title="Add someone (or drag a card in)" onClick={() => setAsk({ at: { x: pz.size.w / 2, y: pz.size.h / 2 - 60 } })}>
                  <UserPlus size={16} />
                </button>
                <span className="world-map__tools-sep" aria-hidden="true" />
                <button type="button" className="world-map__tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.past.length} onClick={undo}>
                  <Undo2 size={16} />
                </button>
                <button type="button" className="world-map__tool" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redo}>
                  <Redo2 size={16} />
                </button>
              </>
            )}
            <button type="button" className="world-map__tool" aria-label="Zoom out" onClick={() => pz.zoomAt(1 / 1.3, pz.size.w / 2, pz.size.h / 2)}>
              <Minus size={16} />
            </button>
            <span className="world-map__zoom">{Math.round(view.scale * 100)}%</span>
            <button type="button" className="world-map__tool" aria-label="Zoom in" onClick={() => pz.zoomAt(1.3, pz.size.w / 2, pz.size.h / 2)}>
              <Plus size={16} />
            </button>
            <button type="button" className="world-map__tool" aria-label="Show everyone" title="Show everyone (0)" onClick={() => pz.fit(boxOf(version), 60, 1)}>
              <LocateFixed size={16} />
            </button>
          </div>

          {problem && (
            <div className="world-map__problem" role="alert">
              {problem}
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setProblem('')}>
                <X size={12} />
              </button>
            </div>
          )}

          <NameDialog
            open={dialog === 'rename' || dialog === 'version'}
            title={dialog === 'version' ? 'A new version' : 'Rename the version'}
            hint={dialog === 'version' ? `It starts as a copy of “${version.name}”: before the war, after the war…` : undefined}
            initial={dialog === 'version' ? '' : version.name}
            submit={dialog === 'version' ? 'Make it' : 'Rename'}
            onOpenChange={(o) => !o && setDialog(null)}
            onSave={(name) => {
              if (dialog === 'version') {
                const id = mapId('version');
                commit((t) => T.copyVersion(t, version.id, name, id));
                setVersion(id);
              } else changeVersion((v) => ({ ...v, name }));
            }}
          />
          <TieKindsDialog open={dialog === 'ties'} onOpenChange={(o) => !o && setDialog(null)} tree={tree} onSave={(tieKinds) => commit((t) => ({ ...t, tieKinds }))} />
        </>
      )}
    </div>
  );
};

function handleLabel(tree: T.RelationTree, side: T.Side, name: string): string {
  const down = tree.tieKinds.find((k) => k.shape === 'down');
  const partner = tree.tieKinds.find((k) => k.shape === 'partner');
  const sideKind = tree.tieKinds.find((k) => k.shape === 'side');
  if (side === 'up') return tree.preset === 'family' ? `Add a parent of ${name}` : down ? `Add someone above ${name}` : `Add someone tied to ${name}`;
  if (side === 'down') return tree.preset === 'family' ? `Add a child of ${name}` : down ? `Add someone under ${name}` : `Add someone tied to ${name}`;
  return partner ? `Add ${name}’s ${partner.name.replace(/ (of|to)$/i, '').toLowerCase()}` : `Add someone ${(sideKind?.name ?? 'tied to').toLowerCase()} ${name}`;
}

// ---- The chosen person or tie -----------------------------------------------------------------------------------------

const TreeInspector: React.FC<{
  ow: OpenWorld;
  tree: T.RelationTree;
  version: T.TreeVersion;
  node?: T.TreeNode;
  tie?: T.Tie;
  changeVersion: (c: (v: T.TreeVersion) => T.TreeVersion) => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ ow, tree, version, node, tie, changeVersion, onRemove, onClose }) => {
  const [connectTo, setConnectTo] = useState('');
  const [connectKind, setConnectKind] = useState(tree.tieKinds[0]?.id ?? '');
  const [label, setLabel] = useState(tie?.label ?? '');
  const [name, setName] = useState(node?.name ?? '');
  useEffect(() => setLabel(tie?.label ?? ''), [tie?.id, tie?.label]);
  useEffect(() => setName(node?.name ?? ''), [node?.id, node?.name]);
  const cardName = (id: string) => ow.byId.get(id)?.name;
  const setNode = (patch: (n: T.TreeNode) => T.TreeNode) => node && changeVersion((v) => ({ ...v, nodes: v.nodes.map((n) => (n.id === node.id ? patch(n) : n)) }));
  const setTie = (patch: (t: T.Tie) => T.Tie) => tie && changeVersion((v) => ({ ...v, ties: v.ties.map((t) => (t.id === tie.id ? patch(t) : t)) }));
  const card = node?.cardId ? ow.byId.get(node.cardId) : undefined;
  const tops = ow.world.types.filter((t) => !t.parentId);
  const kind = tie ? T.kindOf(tree, tie.kindId) : undefined;
  const ends = tie ? T.tieEnds(version, tie) : null;

  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label={node ? 'Person' : 'Tie'} onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>{node ? 'Person' : 'Tie'}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label={node ? 'Take them out of this version' : 'Take this tie away'} title="Remove (Delete)" onClick={onRemove}>
          <Trash2 size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {node && (
        <>
          {card ? (
            <button type="button" className="world-map__card" onClick={() => openBeside(card.id)}>
              <CardFace card={card} type={typeOf(ow.world, card.typeId)} size={28} />
              <span>
                <strong>{card.name}</strong>
                <span className="t-footnote">{typeOf(ow.world, card.typeId)?.name}</span>
              </span>
            </button>
          ) : (
            <>
              <input className="crm-input" aria-label="Their name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== node.name && setNode((n) => ({ ...n, name: name.trim() }))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className="btn-modern-secondary" />}>
                  <Wand2 size={13} /> Make them a card
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Make “{node.name}” a…</DropdownMenuLabel>
                    {tops.map((t) => (
                      <DropdownMenuItem
                        key={t.id}
                        onClick={async () => {
                          const id = newId('card');
                          await saveCard({ id, worldId: ow.world.id, name: node.name ?? 'Someone', typeId: t.id, html: t.template ?? '', aliases: [], values: {} });
                          setNode((n) => ({ id: n.id, x: n.x, y: n.y, cardId: id, ...(n.deceased ? { deceased: true } : {}) }));
                          openBeside(id);
                        }}
                      >
                        <TypeGlyph icon={t.icon} /> {t.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          <label className="world-map__field">
            <span>Alive?</span>
            <SegmentedControl ariaLabel="Alive or dead" size="small" value={node.deceased ? 'dead' : 'alive'} onChange={(v) => setNode((n) => ({ ...n, deceased: v === 'dead' || undefined }))} options={[{ value: 'alive', label: 'Alive' }, { value: 'dead', label: 'Died' }]} />
          </label>
          <div className="world-section__title" style={{ margin: '0.3rem 0 0' }}>Tie them to someone already here</div>
          <div className="world-map__row">
            <select className="world-plain-select" aria-label="Kind of tie" value={connectKind} onChange={(e) => setConnectKind(e.target.value)}>
              {tree.tieKinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
            <select className="world-plain-select" aria-label="Who" value={connectTo} onChange={(e) => setConnectTo(e.target.value)}>
              <option value="">Who…</option>
              {version.nodes
                .filter((n) => n.id !== node.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {T.nodeName(n, cardName)}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn-modern-secondary"
              disabled={!connectTo}
              onClick={() => {
                changeVersion((v) => T.connect(v, node.id, connectTo, connectKind));
                setConnectTo('');
              }}
            >
              Tie
            </button>
          </div>
          <p className="t-footnote" style={{ margin: 0 }}>
            Point at {T.nodeName(node, cardName)} for a + on each side. Drag to move them.
          </p>
        </>
      )}
      {tie && (
        <>
          <p className="t-callout" style={{ margin: 0 }}>
            {ends?.from.map((n) => T.nodeName(n, cardName)).join(' and ')} — <strong>{(tie.label || kind?.name || '').toLowerCase()}</strong> — {ends?.to ? T.nodeName(ends.to, cardName) : ''}
          </p>
          <label className="world-map__field">
            <span>Kind</span>
            <select className="world-plain-select" aria-label="Kind of tie" value={tie.kindId} onChange={(e) => setTie((t) => ({ ...t, kindId: e.target.value }))}>
              {tree.tieKinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          <label className="world-map__field">
            <span>Named</span>
            <input className="crm-input" aria-label="What this tie is called" placeholder={kind?.name} value={label} maxLength={T.TREE_LIMITS.label} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() !== (tie.label ?? '') && setTie((t) => ({ ...t, ...(label.trim() ? { label: label.trim() } : { label: undefined }) }))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          </label>
          <div className="world-map__field">
            <span>Line</span>
            <SegmentedControl ariaLabel="Line" size="small" value={tie.style ?? kind?.style ?? 'solid'} onChange={(style) => setTie((t) => ({ ...t, style }))} options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }]} />
          </div>
          {ends && ends.from.length === 1 && (
            <button type="button" className="btn-modern-ghost" onClick={() => setTie((t) => ({ ...t, from: t.to, to: t.from }))}>
              <Unlink size={13} /> Turn it round
            </button>
          )}
        </>
      )}
    </div>
  );
};

// ---- Dialogs ------------------------------------------------------------------------------------------------------------

const NameDialog: React.FC<{ open: boolean; title: string; hint?: string; initial: string; submit: string; onOpenChange: (o: boolean) => void; onSave: (name: string) => void }> = ({ open, title, hint, initial, submit, onOpenChange, onSave }) => {
  const [draft, setDraft] = useState(initial);
  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);
  return (
    <CrmDialog open={open} onOpenChange={onOpenChange} title={title} width={420} onSubmit={() => {
      if (!draft.trim()) return;
      onSave(draft.trim());
      onOpenChange(false);
    }} footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={submit} disabled={!draft.trim()} />}>
      <FormField label="Name" wide hint={hint}>
        <TextInput autoFocus value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};

const TieKindsDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; tree: T.RelationTree; onSave: (kinds: T.TieKind[]) => void }> = ({ open, onOpenChange, tree, onSave }) => {
  const [kinds, setKinds] = useState(tree.tieKinds);
  useEffect(() => {
    if (open) setKinds(tree.tieKinds);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = (id: string) => tree.versions.some((v) => v.ties.some((t) => t.kindId === id));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= kinds.length) return;
    const next = [...kinds];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setKinds(next);
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Kinds of tie"
      description="How people in this tree are tied, read from the first to the second (“Parent of”). Beside: partners, side by side with a dot children hang from. Above and below: the one above to the one below. Other: any other tie."
      width={600}
      onSubmit={() => {
        const clean = kinds.filter((k) => k.name.trim());
        if (!clean.length) return;
        onSave(clean.map((k) => ({ ...k, name: k.name.trim() })));
        onOpenChange(false);
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" disabled={!kinds.some((k) => k.name.trim())} />}
    >
      <div className="world-tree__kinds" data-wide="">
        {kinds.map((k, i) => (
          <div key={k.id} className="world-map__row">
            <input className="crm-input" aria-label="The tie’s name" value={k.name} maxLength={40} onChange={(e) => setKinds(kinds.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} style={{ flex: 1, minWidth: 120 }} />
            <select className="world-plain-select" aria-label="How it’s drawn" value={k.shape} onChange={(e) => setKinds(kinds.map((x, j) => (j === i ? { ...x, shape: e.target.value as T.TieShape } : x)))}>
              <option value="partner">Beside (partners)</option>
              <option value="down">Above and below</option>
              <option value="side">Other</option>
            </select>
            <select className="world-plain-select" aria-label="Line" value={k.style} onChange={(e) => setKinds(kinds.map((x, j) => (j === i ? { ...x, style: e.target.value as T.TieStyle } : x)))}>
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
            </select>
            <button type="button" className="icon-btn" aria-label={`Move ${k.name} up`} onClick={() => move(i, -1)}>
              <ChevronLeft size={12} style={{ transform: 'rotate(90deg)' }} />
            </button>
            <button type="button" className="icon-btn" aria-label={`Move ${k.name} down`} onClick={() => move(i, 1)}>
              <ChevronRight size={12} style={{ transform: 'rotate(90deg)' }} />
            </button>
            <button type="button" className="icon-btn" aria-label={`Remove ${k.name}`} disabled={used(k.id)} title={used(k.id) ? 'Ties of this kind are in the tree' : undefined} onClick={() => setKinds(kinds.filter((_, j) => j !== i))}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        {kinds.length < T.TREE_LIMITS.kinds && (
          <button type="button" className="btn-modern-ghost" onClick={() => setKinds([...kinds, { id: mapId('kind'), name: '', shape: 'side', style: 'solid' }])}>
            <Plus size={13} /> Another kind of tie
          </button>
        )}
      </div>
    </CrmDialog>
  );
};

