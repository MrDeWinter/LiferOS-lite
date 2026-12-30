import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  ArrowUpRight,
  BookOpen,
  Circle,
  Clock,
  Copy,
  Diamond,
  Frame,
  Hand,
  Highlighter,
  ImagePlus,
  LocateFixed,
  Magnet,
  Map as MapIcon,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Network,
  Pencil,
  Plus,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import { LiveHere, LivePointers, SpotComments, useLivePointers } from './SpotComments';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { mapPicture } from '../../lib/images';
import * as K from '../../lib/worlds/canvas';
import * as C from '../../lib/worlds/calendar';
import { layoutGraph } from '../../lib/worlds/graph';
import { mapId } from '../../lib/worlds/maps';
import { typeOf, TYPE_COLOR_VAR, TYPE_COLORS, type TypeColor } from '../../lib/worlds/model';
import { openBeside, openCardPage, openMap, openStory, openTimeline, openTree, openView, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { canvasById, deleteCanvas, putWorldFile, saveCanvas, worldFileUrl } from '../../lib/worlds/store';
import * as T from '../../lib/worlds/trees';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { storyWords } from '../../lib/worlds/writing';
import { eventName } from '../../lib/worlds/timelines';
import { usePanZoom } from './usePanZoom';
import { WhoPicker } from './WhoPicker';
import { CardFace } from './WorldIcon';
import { StoryCover } from './WritingViews';

/**
 * A canvas: an open board for planning. Notes, text, shapes, arrows that follow what they join, pen and
 * highlighter, pictures, frames that carry what's in them, and the world's own cards, maps, timelines, trees,
 * stories and graph placed on it as they are now. Wheel moves the board, Ctrl+wheel zooms; Space or H drags it.
 * Everything is drawn by LiferOS itself (HTML and SVG under one transform).
 */

type Tool = 'select' | 'hand' | 'note' | 'text' | 'shape' | 'arrow' | 'pen' | 'frame' | 'comment';
type Pt = { x: number; y: number };
type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w';

type Live =
  | { kind: 'move'; ids: string[]; dx: number; dy: number; guides: { x?: number; y?: number } }
  | { kind: 'resize'; id: string; box: K.Box }
  | { kind: 'create'; box: K.Box }
  | { kind: 'marquee'; box: K.Box }
  | { kind: 'arrow'; from: K.ArrowEnd; to: Pt; target?: string }
  | { kind: 'pen'; points: [number, number, number][] }
  | { kind: 'end'; id: string; which: 'from' | 'to'; at: Pt; target?: string };

interface Down {
  local: Pt;
  start: Pt;
  mode: 'pan' | 'marquee' | 'move' | 'resize' | 'create' | 'arrow' | 'pen' | 'end' | 'none';
  hitId?: string;
  handle?: Handle;
  which?: 'from' | 'to';
  additive?: boolean;
  moved: boolean;
  ids?: string[];
  box?: K.Box;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const keyTarget = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

/** The first ink and white follow the look (ink reads on dark, white fills are the card colour). */
export const paint = (c: string, as: 'ink' | 'fill' = 'ink') => (c === K.INK_COLORS[0] ? 'var(--text-main)' : c === '#FFFFFF' ? (as === 'fill' ? 'var(--bg-card)' : '#FFFFFF') : c);

const sizeFor = (k: 'note' | 'text' | 'shape' | 'frame') => (k === 'note' ? { w: 200, h: 160 } : k === 'text' ? { w: 260, h: 40 } : k === 'shape' ? { w: 160, h: 104 } : { w: 640, h: 420 });

const EMBED_SIZE: Record<K.CanvasEmbed['of'], { w: number; h: number }> = { card: { w: 260, h: 104 }, map: { w: 360, h: 260 }, timeline: { w: 340, h: 220 }, tree: { w: 300, h: 200 }, story: { w: 240, h: 150 }, graph: { w: 420, h: 320 } };

const DRAG_TYPES: Record<string, K.CanvasEmbed['of']> = {
  'application/x-liferos-world-card': 'card',
  'application/x-liferos-world-map': 'map',
  'application/x-liferos-world-timeline': 'timeline',
  'application/x-liferos-world-tree': 'tree',
  'application/x-liferos-world-story': 'story',
};

const NO_OBJECTS = new Map<string, K.CanvasObject>();
let clipboard: { worldId: string; objects: K.CanvasObject[] } | null = null;

function useWorldFile(worldId: string, fileId: string): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void worldFileUrl(worldId, fileId).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [worldId, fileId]);
  return url;
}

export const CanvasStage: React.FC<{ ow: OpenWorld; canvas: K.WorldCanvas }> = ({ ow, canvas }) => {
  const nav = useWorldsNav();
  const editable = ow.canEdit;
  const boxRef = useRef<HTMLDivElement>(null);
  const pz = usePanZoom(boxRef, { min: 0.05, max: 4, wheelNeedsCtrl: true });
  const { view } = pz;
  const [tool, setTool] = useState<Tool>('select');
  const [shape, setShape] = useState<K.ShapeKind>('rect');
  const [noteColor, setNoteColor] = useState<string>(K.NOTE_COLORS[0]);
  const [pen, setPen] = useState<{ tool: 'pen' | 'highlighter'; color: string; size: number; dash: K.CanvasStroke['dash'] }>({ tool: 'pen', color: K.INK_COLORS[0], size: 4, dash: 'solid' });
  const [sel, setSel] = useState<string[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const liveRef = useRef<Live | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ at: Pt; units: Pt; menu: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [space, setSpace] = useState(false);
  const history = useRef<{ past: K.WorldCanvas[]; future: K.WorldCanvas[] }>({ past: [], future: [] });
  const [, bump] = useState(0);
  const down = useRef<Down | null>(null);
  const lastClick = useRef<{ t: number; x: number; y: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Comments pinned to spots on the board, and the others' pointers while the world is shared.
  const [commentDraft, setCommentDraft] = useState<Pt | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const pointers = useLivePointers(ow, `canvas:${canvas.id}`, true);
  const onBoard = (p: Pt) => ({ x: p.x * view.scale + view.tx, y: p.y * view.scale + view.ty });

  const byId = useMemo(() => new Map(canvas.objects.map((o) => [o.id, o])), [canvas.objects]);
  const setLiveBoth = (l: Live | null) => {
    liveRef.current = l;
    setLive(l);
  };

  // ---- Changing it ----
  const commit = useCallback(
    (change: (c: K.WorldCanvas) => K.WorldCanvas, options: { quiet?: boolean } = {}) => {
      const before = canvasById(canvas.id);
      if (!before) return;
      let after: K.WorldCanvas;
      try {
        after = change(before);
      } catch (e) {
        setProblem(errorText(e));
        return;
      }
      if (after === before) return;
      setProblem('');
      if (!options.quiet) {
        history.current = { past: [...history.current.past.slice(-79), before], future: [] };
        bump((n) => n + 1);
      }
      saveCanvas(after).catch((e) => setProblem(errorText(e)));
    },
    [canvas.id],
  );
  const undo = () => {
    const prev = history.current.past.pop();
    const now = canvasById(canvas.id);
    if (!prev || !now) return;
    history.current.future.push(now);
    bump((n) => n + 1);
    setSel((s) => s.filter((id) => prev.objects.some((o) => o.id === id)));
    void saveCanvas(prev).catch((e) => setProblem(errorText(e)));
  };
  const redo = () => {
    const next = history.current.future.pop();
    const now = canvasById(canvas.id);
    if (!next || !now) return;
    history.current.past.push(now);
    bump((n) => n + 1);
    void saveCanvas(next).catch((e) => setProblem(errorText(e)));
  };
  const add = (objects: K.CanvasObject[], select = true) => {
    if (!objects.length) return;
    if (canvas.objects.length + objects.length > K.CANVAS_LIMITS.objects) return setProblem(`A canvas holds ${K.CANVAS_LIMITS.objects} things at most: start another canvas for the rest.`);
    commit((c) => ({ ...c, objects: [...c.objects, ...objects] }));
    if (select) setSel(objects.map((o) => o.id));
  };
  const change = (ids: string[], fn: (o: K.CanvasObject) => K.CanvasObject) => commit((c) => K.changeObjects(c, ids, fn));
  const remove = (ids: string[]) => {
    if (!ids.length) return;
    commit((c) => K.removeObjects(c, ids));
    setSel([]);
    setEditing(null);
  };

  // ---- Opening and fitting ----
  const fitAll = useCallback(() => {
    const box = K.unionOf(canvas.objects.map((o) => K.boundsOf(byId, o)));
    if (box) pz.fit(box, 60, 1);
    else pz.setView({ scale: 1, tx: pz.size.w / 2, ty: pz.size.h / 2 });
  }, [canvas.objects, byId, pz]);
  const placed = useRef<string | null>(null);
  useEffect(() => {
    if (!pz.size.w || placed.current === canvas.id) return;
    placed.current = canvas.id;
    fitAll();
  }, [pz.size.w, canvas.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!nav.focusId || nav.view !== 'canvas' || !pz.size.w) return;
    const o = byId.get(nav.focusId);
    if (o) {
      pz.fit(K.boundsOf(byId, o), 120, 1);
      setSel([o.id]);
    }
    setWorldsNav({ focusId: null });
  }, [nav.focusId, pz.size.w]); // eslint-disable-line react-hooks/exhaustive-deps

  // The wheel moves the board (Ctrl+wheel zooms, in usePanZoom).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest('.world-canvas__scroll')) return;
      e.preventDefault();
      const k = e.deltaMode === 1 ? 20 : 1;
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
      const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
      pz.setView((v) => ({ ...v, tx: v.tx - dx, ty: v.ty - dy }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pz]);

  // ---- Finding things ----
  /** The topmost boxed thing at a point (frames only when nothing else is there), leaving some out. */
  const objectAt = (p: Pt, except?: Set<string>): K.CanvasObject | undefined => {
    const order = K.drawOrder(canvas.objects);
    let frame: K.CanvasObject | undefined;
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const o = order[i]!;
      if (except?.has(o.id) || !K.isBoxed(o)) continue;
      if (p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h) {
        if (o.kind === 'frame') frame ??= o;
        else return o;
      }
    }
    return frame;
  };

  // ---- Pointer ----
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (keyTarget(e.target)) return;
    setAsk(null);
    const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-hit]');
    const hit = el ? { kind: el.dataset.hit ?? '', id: el.dataset.id ?? '', handle: el.dataset.handle as Handle | undefined, which: el.dataset.end as 'from' | 'to' | undefined } : null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const start = pz.toUnits(e);
    const d: Down = { local: pz.local(e), start, mode: 'none', moved: false };
    down.current = d;
    if (editing && hit?.id !== editing) {
      // Its words are saved by its own blur, before it goes.
      const active = document.activeElement as HTMLElement | null;
      if (active && boxRef.current?.contains(active)) active.blur();
      setEditing(null);
    }
    // A comment where it was clicked.
    if (tool === 'comment' && editable && e.button === 0 && !space) {
      setCommentDraft(start);
      return;
    }
    if (e.button === 1 || space || tool === 'hand' || !editable) {
      d.mode = 'pan';
      pz.panHandlers.start(e);
      if (!editable && hit?.kind === 'obj') d.hitId = hit.id;
      return;
    }
    if (tool === 'select') {
      if (hit?.kind === 'handle' && sel.length === 1) {
        const o = byId.get(sel[0]!);
        if (o && K.isBoxed(o)) Object.assign(d, { mode: 'resize', hitId: o.id, handle: hit.handle, box: { x: o.x, y: o.y, w: o.w, h: o.h } });
        return;
      }
      if (hit?.kind === 'end') {
        Object.assign(d, { mode: 'end', hitId: hit.id, which: hit.which });
        return;
      }
      if (hit?.kind === 'obj') {
        let ids = sel;
        if (e.shiftKey) {
          ids = sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id];
          setSel(ids);
          d.mode = 'none';
          return;
        }
        if (!sel.includes(hit.id)) {
          ids = [hit.id];
          setSel(ids);
        }
        Object.assign(d, { mode: 'move', hitId: hit.id, ids });
        return;
      }
      Object.assign(d, { mode: 'marquee', additive: e.shiftKey });
      if (!e.shiftKey) setSel([]);
      return;
    }
    if (tool === 'note' || tool === 'text' || tool === 'shape' || tool === 'frame') {
      d.mode = 'create';
      return;
    }
    if (tool === 'arrow') {
      const from = objectAt(start);
      d.mode = 'arrow';
      const end: K.ArrowEnd = from && from.kind !== 'frame' ? { id: from.id, x: start.x, y: start.y } : { x: K.GRID * Math.round(start.x / K.GRID), y: K.GRID * Math.round(start.y / K.GRID) };
      setLiveBoth({ kind: 'arrow', from: end, to: start });
      return;
    }
    if (tool === 'pen') {
      d.mode = 'pen';
      setLiveBoth({ kind: 'pen', points: [[start.x, start.y, e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5]] });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) return;
    if (d.mode === 'pan') {
      if (pz.panHandlers.move(e)) d.moved = true;
      return;
    }
    const p = pz.local(e);
    if (!d.moved && Math.hypot(p.x - d.local.x, p.y - d.local.y) < 3) return;
    d.moved = true;
    const u = pz.toUnits(e);
    const dx = u.x - d.start.x;
    const dy = u.y - d.start.y;
    const reach = 6 / view.scale;
    if (d.mode === 'move' && d.ids) {
      const moving = new Set(d.ids);
      for (const id of d.ids) for (const held of K.inFrame(canvas, id)) moving.add(held);
      const box = K.unionOf([...moving].map((id) => byId.get(id)).filter((o): o is K.CanvasObject => !!o && o.kind !== 'arrow').map((o) => K.boundsOf(byId, o)));
      let off = { dx, dy, guides: {} as { x?: number; y?: number } };
      if (box && canvas.snap && !e.altKey) {
        const others = canvas.objects.filter((o) => !moving.has(o.id) && K.isBoxed(o)).map((o) => K.boundsOf(byId, o)).filter((b) => Math.abs(b.x - box.x - dx) < 1500 / view.scale && Math.abs(b.y - box.y - dy) < 1500 / view.scale);
        const s = K.snapOffset({ ...box, x: box.x + dx, y: box.y + dy }, others.slice(0, 400), reach);
        off = { dx: dx + s.dx, dy: dy + s.dy, guides: s.guides };
      }
      setLiveBoth({ kind: 'move', ids: d.ids, ...off });
    } else if (d.mode === 'resize' && d.box && d.hitId) {
      const o = byId.get(d.hitId);
      const b = { ...d.box };
      const h = d.handle ?? 'se';
      if (h.includes('e')) b.w = Math.max(24, d.box.w + dx);
      if (h.includes('w')) {
        b.w = Math.max(24, d.box.w - dx);
        b.x = d.box.x + d.box.w - b.w;
      }
      if (h.includes('s')) b.h = Math.max(24, d.box.h + dy);
      if (h === 'nw' || h === 'ne') {
        b.h = Math.max(24, d.box.h - dy);
        b.y = d.box.y + d.box.h - b.h;
      }
      if (o && (o.kind === 'image' || (o.kind === 'embed' && o.of !== 'graph')) && !e.shiftKey && h !== 'e' && h !== 'w') {
        const k = d.box.w / d.box.h;
        b.h = b.w / k;
        if (h === 'nw' || h === 'ne') b.y = d.box.y + d.box.h - b.h;
      }
      if (canvas.snap && !e.altKey) {
        const g = (n: number) => Math.round(n / K.GRID) * K.GRID;
        if (h.includes('e')) b.w = g(b.x + b.w) - b.x;
        if (h.includes('s') && !(o?.kind === 'image')) b.h = g(b.y + b.h) - b.y;
      }
      setLiveBoth({ kind: 'resize', id: d.hitId, box: b });
    } else if (d.mode === 'create' || d.mode === 'marquee') {
      const snapTo = (n: number) => (canvas.snap && d.mode === 'create' && !e.altKey ? Math.round(n / K.GRID) * K.GRID : n);
      const x1 = snapTo(Math.min(d.start.x, u.x));
      const y1 = snapTo(Math.min(d.start.y, u.y));
      const box = { x: x1, y: y1, w: snapTo(Math.max(d.start.x, u.x)) - x1, h: snapTo(Math.max(d.start.y, u.y)) - y1 };
      setLiveBoth(d.mode === 'create' ? { kind: 'create', box } : { kind: 'marquee', box });
    } else if (d.mode === 'arrow') {
      const l = liveRef.current;
      if (l?.kind !== 'arrow') return;
      const target = objectAt(u, new Set(l.from.id ? [l.from.id] : []));
      setLiveBoth({ ...l, to: u, target: target && target.kind !== 'frame' ? target.id : undefined });
    } else if (d.mode === 'end' && d.hitId) {
      const a = byId.get(d.hitId);
      if (a?.kind !== 'arrow') return;
      const other = a[d.which === 'from' ? 'to' : 'from'].id;
      const target = objectAt(u, new Set(other ? [other] : []));
      setLiveBoth({ kind: 'end', id: a.id, which: d.which ?? 'to', at: u, target: target && target.kind !== 'frame' ? target.id : undefined });
    } else if (d.mode === 'pen') {
      const l = liveRef.current;
      if (l?.kind !== 'pen') return;
      const events = 'getCoalescedEvents' in e.nativeEvent ? (e.nativeEvent as PointerEvent).getCoalescedEvents() : [];
      const pts = (events.length ? events : [e.nativeEvent]).map((ev): [number, number, number] => {
        const q = pz.toUnits(ev);
        return [q.x, q.y, ev.pointerType === 'pen' ? ev.pressure || 0.5 : 0.5];
      });
      if (l.points.length + pts.length > K.CANVAS_LIMITS.points * 4) return;
      setLiveBoth({ kind: 'pen', points: [...l.points, ...pts] });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    const l = liveRef.current;
    setLiveBoth(null);
    if (!d) return;
    if (d.mode === 'pan') {
      pz.panHandlers.end();
      if (!d.moved && d.hitId) clickedObject(d.hitId, e);
      return;
    }
    const u = pz.toUnits(e);
    if (!d.moved) {
      const was = lastClick.current;
      const double = !!was && e.timeStamp - was.t < 450 && Math.hypot(d.local.x - was.x, d.local.y - was.y) < 8;
      lastClick.current = double ? null : { t: e.timeStamp, x: d.local.x, y: d.local.y };
      if (d.mode === 'create') return createAt({ x: d.start.x, y: d.start.y, w: 0, h: 0 });
      if (d.mode === 'pen' && l?.kind === 'pen') return finishStroke(l.points);
      if (d.mode === 'arrow') return;
      if (double) {
        if (d.hitId) return doubleClicked(d.hitId);
        if (d.mode === 'marquee' && editable) setAsk({ at: d.local, units: d.start, menu: true });
      }
      return;
    }
    if (d.mode === 'move' && l?.kind === 'move' && (l.dx || l.dy)) {
      commit((c) => {
        let next = K.moveObjects(c, l.ids, l.dx, l.dy);
        // Something dropped into a frame goes in front of it; a frame keeps what's in it.
        next = K.reorder(next, l.ids.filter((id) => byId.get(id)?.kind !== 'frame'), 'front');
        return next;
      });
    } else if (d.mode === 'resize' && l?.kind === 'resize') {
      change([l.id], (o) => (K.isBoxed(o) ? { ...o, ...round(l.box) } : o));
    } else if (d.mode === 'create' && l?.kind === 'create') {
      createAt(l.box);
    } else if (d.mode === 'marquee' && l?.kind === 'marquee') {
      const box = l.box;
      const inside = canvas.objects.filter((o) => {
        const b = K.boundsOf(byId, o);
        return o.kind === 'frame' ? K.inside(b, box) : K.overlaps(b, box);
      });
      setSel((s) => [...new Set([...(d.additive ? s : []), ...inside.map((o) => o.id)])]);
    } else if (d.mode === 'arrow' && l?.kind === 'arrow') {
      const to: K.ArrowEnd = l.target ? { id: l.target, x: u.x, y: u.y } : { x: Math.round(u.x), y: Math.round(u.y) };
      const fromPt = K.endPoint(byId, l.from);
      if (!l.target && Math.hypot(fromPt.x - to.x, fromPt.y - to.y) < 12) return;
      const arrow: K.CanvasArrow = { id: mapId('arrow'), kind: 'arrow', from: l.from, to, route: 'straight', dash: 'solid', color: K.INK_COLORS[0] };
      add([arrow]);
    } else if (d.mode === 'end' && l?.kind === 'end') {
      change([l.id], (o) => (o.kind === 'arrow' ? { ...o, [l.which]: l.target ? { id: l.target, x: l.at.x, y: l.at.y } : { x: Math.round(l.at.x), y: Math.round(l.at.y) } } : o));
    } else if (d.mode === 'pen' && l?.kind === 'pen') {
      finishStroke(l.points);
    }
  };

  const round = (b: K.Box) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });

  const createAt = (box: K.Box) => {
    if (tool !== 'note' && tool !== 'text' && tool !== 'shape' && tool !== 'frame') return;
    const size = sizeFor(tool);
    const small = box.w < 16 || box.h < 16;
    const g = (n: number) => (canvas.snap ? Math.round(n / K.GRID) * K.GRID : Math.round(n));
    // A text starts where it's clicked (its words run from there); everything else is centred on the click.
    const b = small ? (tool === 'text' ? { x: g(box.x), y: g(box.y - 16), ...size } : { x: g(box.x - size.w / 2), y: g(box.y - size.h / 2), ...size }) : round(box);
    const id = mapId(tool);
    let o: K.CanvasObject;
    if (tool === 'note') o = { id, kind: 'note', ...b, text: '', color: noteColor };
    else if (tool === 'text') o = { id, kind: 'text', ...b, h: small ? 40 : b.h, html: '', color: K.INK_COLORS[0] };
    else if (tool === 'shape') o = { id, kind: 'shape', ...b, shape, fill: '#FFFFFF', stroke: K.INK_COLORS[0], text: '' };
    else o = { id, kind: 'frame', ...b, title: `Frame ${canvas.objects.filter((x) => x.kind === 'frame').length + 1}`, tint: TYPE_COLORS[canvas.objects.filter((x) => x.kind === 'frame').length % 6]! };
    add([o]);
    setTool('select');
    if (o.kind !== 'frame') setEditing(o.id);
  };

  const finishStroke = (raw: [number, number, number][]) => {
    const pts = raw.length === 1 ? [raw[0]!, [raw[0]![0] + 0.5, raw[0]![1] + 0.5, raw[0]![2]] as [number, number, number]] : K.thin(raw, 0.6 / view.scale);
    const stroke = K.cleanObject({ id: mapId('stroke'), kind: 'stroke', points: pts.slice(0, K.CANVAS_LIMITS.points), color: pen.color, size: pen.tool === 'highlighter' ? Math.max(12, pen.size * 3) : pen.size, tool: pen.tool, dash: pen.dash });
    if (stroke) add([stroke], false);
  };

  const clickedObject = (id: string, e: React.PointerEvent) => {
    const was = lastClick.current;
    const double = !!was && e.timeStamp - was.t < 450;
    lastClick.current = double ? null : { t: e.timeStamp, x: 0, y: 0 };
    if (double) doubleClicked(id);
  };

  const doubleClicked = (id: string) => {
    const o = byId.get(id);
    if (!o) return;
    if (o.kind === 'embed') return openEmbed(o);
    if (editable && (o.kind === 'note' || o.kind === 'text' || o.kind === 'shape' || o.kind === 'frame')) {
      setSel([id]);
      setEditing(id);
    }
  };

  const openEmbed = (o: K.CanvasEmbed) => {
    if (o.of === 'card' && o.refId) return ow.byId.has(o.refId) && openBeside(o.refId);
    if (o.of === 'map' && o.refId) return ow.mapsById.has(o.refId) && openMap(o.refId);
    if (o.of === 'timeline' && o.refId) return ow.timelinesById.has(o.refId) && openTimeline(o.refId);
    if (o.of === 'tree' && o.refId) return ow.treesById.has(o.refId) && openTree(o.refId);
    if (o.of === 'story' && o.refId) return ow.storiesById.has(o.refId) && openStory(o.refId);
    if (o.of === 'graph') openView('home');
  };

  // ---- Putting things on it ----
  const embed = (of: K.CanvasEmbed['of'], refId: string | undefined, at: Pt) => {
    const size = EMBED_SIZE[of];
    const g = (n: number) => Math.round(n / K.GRID) * K.GRID;
    return { id: mapId('embed'), kind: 'embed' as const, of, ...(refId ? { refId } : {}), x: g(at.x - size.w / 2), y: g(at.y - size.h / 2), ...size };
  };
  const addPictures = async (files: File[], at: Pt) => {
    const made: K.CanvasObject[] = [];
    let x = at.x;
    for (const file of files.filter((f) => f.type.startsWith('image/')).slice(0, 12)) {
      try {
        const pic = await mapPicture(file, 2400, 64);
        const fileId = await putWorldFile(ow.world.id, pic.blob);
        const w = Math.min(480, pic.width);
        const h = Math.round((w * pic.height) / pic.width);
        made.push({ id: mapId('image'), kind: 'image', x: Math.round(x - w / 2), y: Math.round(at.y - h / 2), w, h, fileId });
        x += w + 24;
      } catch (e) {
        setProblem(errorText(e));
      }
    }
    add(made);
  };
  const onDrop = (e: React.DragEvent) => {
    if (!editable) return;
    const u = pz.toUnits(e);
    const files = [...e.dataTransfer.files];
    if (files.length) {
      e.preventDefault();
      void addPictures(files, u);
      return;
    }
    for (const [type, of] of Object.entries(DRAG_TYPES)) {
      const id = e.dataTransfer.getData(type);
      if (!id) continue;
      e.preventDefault();
      add([embed(of, id, u)]);
      return;
    }
  };
  const middle = () => ({ x: (pz.size.w / 2 - view.tx) / view.scale, y: (pz.size.h / 2 - view.ty) / view.scale });

  // ---- Keys ----
  const keys = useRef({ sel, editing, ask });
  keys.current = { sel, editing, ask };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!boxRef.current?.isConnected || keyTarget(e.target) || document.querySelector('[role="dialog"][aria-modal="true"], .crm-dialog, .confirm-dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const s = keys.current.sel;
      if (e.key === ' ' && !mod) {
        e.preventDefault();
        setSpace(true);
        return;
      }
      if (e.key === 'Escape') {
        if (keys.current.ask) return setAsk(null);
        setEditing(null);
        setTool('select');
        return setSel([]);
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        return setSel(canvas.objects.map((o) => o.id));
      }
      if (mod && e.key.toLowerCase() === 'c' && s.length) {
        clipboard = { worldId: ow.world.id, objects: canvas.objects.filter((o) => s.includes(o.id)) };
        return;
      }
      if (e.key === '0' && !mod) return fitAll();
      if (e.key === '1' && e.shiftKey) return fitAll();
      if (!editable) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return redo();
      }
      if (mod && e.key.toLowerCase() === 'x' && s.length) {
        clipboard = { worldId: ow.world.id, objects: canvas.objects.filter((o) => s.includes(o.id)) };
        return remove(s);
      }
      if (mod && e.key.toLowerCase() === 'v' && clipboard) {
        e.preventDefault();
        const objects = clipboard.objects.filter((o) => clipboard!.worldId === ow.world.id || o.kind !== 'image');
        return add(K.copiesOf(objects, mapId, 24, 24));
      }
      if (mod && e.key.toLowerCase() === 'd' && s.length) {
        e.preventDefault();
        return add(K.copiesOf(canvas.objects.filter((o) => s.includes(o.id)), mapId, 24, 24));
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.length) {
        e.preventDefault();
        return remove(s);
      }
      if (e.key === 'Enter' && s.length === 1) {
        e.preventDefault();
        return doubleClicked(s[0]!);
      }
      if (e.key.startsWith('Arrow') && s.length) {
        e.preventDefault();
        const step = e.shiftKey ? K.GRID * 4 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        return commit((c) => K.moveObjects(c, s, dx, dy));
      }
      if (mod || e.altKey) return;
      const tools: Record<string, Tool> = { v: 'select', h: 'hand', n: 'note', t: 'text', r: 'shape', a: 'arrow', d: 'pen', f: 'frame', c: 'comment' };
      const t = tools[e.key.toLowerCase()];
      if (t) {
        if (t === 'pen') setPen((p) => ({ ...p, tool: e.shiftKey ? 'highlighter' : 'pen' }));
        setTool(t);
      }
    };
    const onUp = (e: KeyboardEvent) => e.key === ' ' && setSpace(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  });
  // Paste pictures from the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!editable || !boxRef.current?.isConnected || keyTarget(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      void addPictures(files, middle());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // ---- What's drawn ----
  const shown = useMemo(() => {
    let objects = canvas.objects;
    if (live?.kind === 'move') objects = K.moveObjects(canvas, live.ids, live.dx, live.dy).objects;
    else if (live?.kind === 'resize') objects = objects.map((o) => (o.id === live.id && K.isBoxed(o) ? { ...o, ...live.box } : o));
    else if (live?.kind === 'end') objects = objects.map((o) => (o.id === live.id && o.kind === 'arrow' ? { ...o, [live.which]: live.target ? { id: live.target, x: live.at.x, y: live.at.y } : { x: live.at.x, y: live.at.y } } : o));
    return objects;
  }, [canvas, live]);
  const shownById = useMemo(() => new Map(shown.map((o) => [o.id, o])), [shown]);
  const viewport = { x: -view.tx / view.scale - 200, y: -view.ty / view.scale - 200, w: pz.size.w / view.scale + 400, h: pz.size.h / view.scale + 400 };
  const selected = new Set(sel);
  const visible = K.drawOrder(shown).filter((o) => selected.has(o.id) || K.overlaps(K.boundsOf(shownById, o), viewport));
  const far = view.scale < 0.3;
  const one = sel.length === 1 ? shownById.get(sel[0]!) : undefined;
  const selBox = sel.length > 1 ? K.unionOf(sel.map((id) => shownById.get(id)).filter((o): o is K.CanvasObject => !!o).map((o) => K.boundsOf(shownById, o))) : null;
  const target = live?.kind === 'arrow' || live?.kind === 'end' ? live.target : undefined;
  const cursor = space || tool === 'hand' || !editable ? 'grab' : tool === 'select' ? 'default' : 'crosshair';

  const textChange = useCallback((id: string, patch: Partial<K.CanvasObject>) => commit((c) => K.changeObjects(c, [id], (x) => ({ ...x, ...patch }) as K.CanvasObject)), [commit]);
  const doneEditing = useCallback(() => setEditing(null), []);
  const measureText = useCallback((id: string, h: number) => editable && commit((c) => K.changeObjects(c, [id], (o) => (o.kind === 'text' ? { ...o, h } : o)), { quiet: true }), [editable, commit]);

  return (
    <div className="world-canvas" data-tool={tool}>
      <div
        ref={boxRef}
        className="world-canvas__surface"
        role="application"
        aria-label={`${canvas.name}, a canvas`}
        style={{ cursor, ['--grid' as string]: `${K.GRID * view.scale * 3}px`, ['--grid-x' as string]: `${view.tx}px`, ['--grid-y' as string]: `${view.ty}px` }}
        data-grid={view.scale > 0.25 ? '' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          pointers.say(pz.toUnits(e));
          onPointerMove(e);
        }}
        onPointerLeave={() => pointers.say(null)}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          down.current = null;
          pz.panHandlers.end();
          setLiveBoth(null);
        }}
        onDragOver={(e) => {
          if (editable && (e.dataTransfer.types.includes('Files') || Object.keys(DRAG_TYPES).some((t) => e.dataTransfer.types.includes(t)))) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={onDrop}
      >
        <div className="world-canvas__layer" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})` }}>
          {visible.map((o) => (
            <CanvasThing key={o.id} ow={ow} o={o} byId={o.kind === 'arrow' ? shownById : NO_OBJECTS} selected={selected.has(o.id)} target={target === o.id} far={far} editing={editing === o.id} editable={editable} onText={textChange} onDoneEditing={doneEditing} onMeasure={measureText} scale={view.scale} />
          ))}
          {live?.kind === 'arrow' && <ArrowLine byId={shownById} a={{ id: 'live', kind: 'arrow', from: live.from, to: live.target ? { id: live.target, x: live.to.x, y: live.to.y } : { x: live.to.x, y: live.to.y }, route: 'straight', dash: 'solid', color: K.INK_COLORS[0] }} selected={false} />}
          {live?.kind === 'pen' && live.points.length > 1 && <StrokeLine s={{ points: live.points, color: pen.color, size: pen.tool === 'highlighter' ? Math.max(12, pen.size * 3) : pen.size, tool: pen.tool, dash: pen.dash }} />}
          {live?.kind === 'create' && <div className="world-canvas__ghost" style={{ left: live.box.x, top: live.box.y, width: live.box.w, height: live.box.h }} />}
          {live?.kind === 'marquee' && <div className="world-canvas__marquee" style={{ left: live.box.x, top: live.box.y, width: live.box.w, height: live.box.h, borderWidth: 1 / view.scale }} />}
          {live?.kind === 'move' && live.guides.x !== undefined && <div className="world-canvas__guide world-canvas__guide--x" style={{ left: live.guides.x, top: viewport.y, height: viewport.h, width: 1 / view.scale }} />}
          {live?.kind === 'move' && live.guides.y !== undefined && <div className="world-canvas__guide world-canvas__guide--y" style={{ top: live.guides.y, left: viewport.x, width: viewport.w, height: 1 / view.scale }} />}
          {selBox && <div className="world-canvas__selbox" style={{ left: selBox.x - 6 / view.scale, top: selBox.y - 6 / view.scale, width: selBox.w + 12 / view.scale, height: selBox.h + 12 / view.scale, borderWidth: 1 / view.scale }} />}
          {editable && one && K.isBoxed(one) && !editing && tool === 'select' && (
            <>
              {(one.kind === 'text' ? (['e', 'w'] as Handle[]) : (['nw', 'ne', 'sw', 'se'] as Handle[])).map((h) => (
                <span
                  key={h}
                  className={`world-canvas__handle world-canvas__handle--${h}`}
                  data-hit="handle"
                  data-handle={h}
                  style={{ left: (h.includes('w') ? one.x : h.includes('e') ? one.x + one.w : one.x + one.w / 2) - 5 / view.scale, top: (h === 'e' || h === 'w' ? one.y + one.h / 2 : h.includes('n') ? one.y : one.y + one.h) - 5 / view.scale, width: 10 / view.scale, height: 10 / view.scale, borderWidth: 1.5 / view.scale }}
                />
              ))}
            </>
          )}
          {editable && one?.kind === 'arrow' && tool === 'select' && (
            <>
              {(['from', 'to'] as const).map((which) => {
                const p = K.arrowPath(shownById, one)[which === 'from' ? 'start' : 'end'];
                return <span key={which} className="world-canvas__end" data-hit="end" data-id={one.id} data-end={which} style={{ left: p.x - 6 / view.scale, top: p.y - 6 / view.scale, width: 12 / view.scale, height: 12 / view.scale, borderWidth: 2 / view.scale }} />;
              })}
            </>
          )}
        </div>
        <SpotComments
          ow={ow}
          comments={canvas.comments ?? []}
          toScreen={onBoard}
          canWrite={editable}
          draft={commentDraft}
          onDraftDone={() => setCommentDraft(null)}
          showResolved={showResolved || tool === 'comment'}
          change={(fn) => commit((c) => { const comments = fn(c.comments ?? []); const { comments: _x, ...rest } = c; return comments.length ? { ...rest, comments } : (rest as K.WorldCanvas); })}
        />
        {pointers.peers.length > 0 && <LivePointers peers={pointers.peers} toScreen={onBoard} />}
        <LiveHere peers={pointers.peers} />
      </div>

      {tool === 'comment' && editable && (
        <div className="world-map__hint glass world-canvas__commenthint" onPointerDown={(e) => e.stopPropagation()}>
          <span>{commentDraft ? 'Write your comment, then Comment (Ctrl+Enter).' : 'Click where your comment goes. Click a comment to read it, reply, or resolve it.'}</span>
          <label className="world-site__check">
            <input type="checkbox" checked={showResolved} onChange={() => setShowResolved(!showResolved)} /> Keep resolved ones showing
          </label>
        </div>
      )}

      {!canvas.objects.length && (
        <div className="world-tree__empty" onPointerDown={(e) => e.stopPropagation()}>
          <Frame size={22} aria-hidden="true" />
          <p className="t-callout">{editable ? 'Double-click anywhere to add a note, a text, a frame or a card. Drag cards, maps, timelines, trees and stories here from the sidebar, or drop pictures.' : 'Nothing on this canvas yet.'}</p>
        </div>
      )}

      {ask?.menu && (
        <div className="menu-surface world-canvas__quick" style={{ left: ask.at.x, top: ask.at.y }} role="menu" aria-label="Add here" onPointerDown={(e) => e.stopPropagation()}>
          {([
            ['note', <StickyNote key="i" size={14} />, 'Note'],
            ['text', <Type key="i" size={14} />, 'Text'],
            ['frame', <Frame key="i" size={14} />, 'Frame'],
          ] as const).map(([k, icon, label]) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                const size = sizeFor(k);
                const id = mapId(k);
                const g = (n: number) => Math.round(n / K.GRID) * K.GRID;
                const b = { x: g(ask.units.x - size.w / 2), y: g(ask.units.y - size.h / 2), ...size };
                const o: K.CanvasObject = k === 'note' ? { id, kind: 'note', ...b, text: '', color: noteColor } : k === 'text' ? { id, kind: 'text', ...b, html: '', color: K.INK_COLORS[0] } : { id, kind: 'frame', ...b, title: `Frame ${canvas.objects.filter((x) => x.kind === 'frame').length + 1}`, tint: 'blue' };
                setAsk(null);
                add([o]);
                if (k !== 'frame') setEditing(id);
              }}
            >
              {icon} {label}
            </button>
          ))}
          <button type="button" role="menuitem" className="menu-item" onClick={() => setAsk({ ...ask, menu: false })}>
            <UserPlus size={14} /> A card…
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => { setAsk(null); add([embed('graph', undefined, ask.units)]); }}>
            <Network size={14} /> The world graph
          </button>
        </div>
      )}
      {ask && !ask.menu && (
        <WhoPicker
          ow={ow}
          at={ask.at}
          placeholder="Which card?"
          nameLabel="Just a note"
          already={new Set(canvas.objects.flatMap((o) => (o.kind === 'embed' && o.of === 'card' && o.refId ? [o.refId] : [])))}
          alreadyLabel="on this canvas"
          onClose={() => setAsk(null)}
          onChoose={(who) => {
            const at = ask.units;
            setAsk(null);
            if ('cardId' in who) add([embed('card', who.cardId, at)]);
            else add([{ id: mapId('note'), kind: 'note', x: Math.round(at.x - 100), y: Math.round(at.y - 80), w: 200, h: 160, text: who.name, color: noteColor }]);
          }}
        />
      )}

      <div className="world-map__topright">
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="icon-btn world-map__btn" aria-label="More for this canvas" />}>
            <MoreHorizontal size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{canvas.name}</DropdownMenuLabel>
              {editable && (
                <>
                  <DropdownMenuItem onClick={() => setRenaming(true)}>
                    <Pencil size={13} /> Rename…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => commit((c) => ({ ...c, snap: !c.snap }), { quiet: true })}>
                    <Magnet size={13} /> {canvas.snap ? 'Stop snapping to the grid and edges' : 'Snap to the grid and edges'}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onClick={() => setSel(canvas.objects.map((o) => o.id))}>
                <MousePointer2 size={13} /> Select everything (Ctrl+A)
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {editable && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Delete ${canvas.name}?`, description: 'The canvas, its notes, drawings and pictures go, for everyone in this world. The cards, maps and stories placed on it stay.', confirmLabel: 'Delete canvas' }))) return;
                    await deleteCanvas(canvas.id).catch((e) => setProblem(errorText(e)));
                    setWorldsNav({ view: 'canvases', canvasId: null });
                  }}
                >
                  <Trash2 size={13} /> Delete canvas…
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {editable && sel.length > 0 && !live && (
        <CanvasInspector ow={ow} objects={sel.map((id) => byId.get(id)).filter((o): o is K.CanvasObject => !!o)} change={change} onFront={(where) => commit((c) => K.reorder(c, sel, where))} onDuplicate={() => add(K.copiesOf(canvas.objects.filter((o) => sel.includes(o.id)), mapId, 24, 24))} onRemove={() => remove(sel)} onClose={() => setSel([])} onOpen={openEmbed} />
      )}

      {editable && (tool === 'pen' || tool === 'shape' || tool === 'note') && (
        <div className="world-canvas__options glass" role="toolbar" aria-label={tool === 'pen' ? 'Pen' : tool === 'shape' ? 'Shape' : 'Note colour'} onPointerDown={(e) => e.stopPropagation()}>
          {tool === 'pen' && (
            <>
              <button type="button" className="world-map__tool" aria-pressed={pen.tool === 'pen'} aria-label="Pen" title="Pen (D)" onClick={() => setPen({ ...pen, tool: 'pen' })}>
                <Pencil size={15} />
              </button>
              <button type="button" className="world-map__tool" aria-pressed={pen.tool === 'highlighter'} aria-label="Highlighter" title="Highlighter (Shift+D)" onClick={() => setPen({ ...pen, tool: 'highlighter', color: pen.color === K.INK_COLORS[0] ? '#E67E22' : pen.color })}>
                <Highlighter size={15} />
              </button>
              <span className="world-map__tools-sep" aria-hidden="true" />
              {K.INK_COLORS.map((c) => (
                <button key={c} type="button" className="world-canvas__swatch" aria-pressed={pen.color === c} aria-label={`Colour ${c}`} style={{ background: paint(c) }} onClick={() => setPen({ ...pen, color: c })} />
              ))}
              <span className="world-map__tools-sep" aria-hidden="true" />
              {[2, 4, 8, 16].map((s) => (
                <button key={s} type="button" className="world-map__tool" aria-pressed={pen.size === s} aria-label={`Size ${s}`} onClick={() => setPen({ ...pen, size: s })}>
                  <span className="world-canvas__dot" style={{ width: Math.min(16, s + 2), height: Math.min(16, s + 2) }} />
                </button>
              ))}
              <span className="world-map__tools-sep" aria-hidden="true" />
              <select className="world-plain-select" aria-label="Line" value={pen.dash} onChange={(e) => setPen({ ...pen, dash: e.target.value as K.CanvasStroke['dash'] })}>
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="sketch">Sketched</option>
              </select>
            </>
          )}
          {tool === 'shape' &&
            ([['rect', <Square key="i" size={15} />, 'Box'], ['ellipse', <Circle key="i" size={15} />, 'Oval'], ['diamond', <Diamond key="i" size={15} />, 'Diamond']] as const).map(([k, icon, label]) => (
              <button key={k} type="button" className="world-map__tool" aria-pressed={shape === k} aria-label={label} title={label} onClick={() => setShape(k)}>
                {icon}
              </button>
            ))}
          {tool === 'note' && K.NOTE_COLORS.map((c) => <button key={c} type="button" className="world-canvas__swatch" aria-pressed={noteColor === c} aria-label={`Note colour ${c}`} style={{ background: c }} onClick={() => setNoteColor(c)} />)}
        </div>
      )}

      <div className="world-map__tools glass" role="toolbar" aria-label="Canvas tools" onPointerDown={(e) => e.stopPropagation()}>
        {(
          [
            ['select', <MousePointer2 key="i" size={16} />, 'Select (V)'],
            ['hand', <Hand key="i" size={16} />, 'Move the board (H, or hold Space)'],
            ...(editable
              ? ([
                  ['note', <StickyNote key="i" size={16} />, 'Note (N)'],
                  ['text', <Type key="i" size={16} />, 'Text (T)'],
                  ['shape', <Square key="i" size={16} />, 'Shape (R)'],
                  ['arrow', <ArrowUpRight key="i" size={16} />, 'Arrow (A): drag from one thing to another'],
                  ['pen', <Pencil key="i" size={16} />, 'Pen (D), highlighter (Shift+D)'],
                  ['frame', <Frame key="i" size={16} />, 'Frame (F)'],
                  ['comment', <MessageSquare key="i" size={16} />, 'Comment on a spot (C)'],
                ] as const)
              : []),
          ] as [Tool, React.ReactNode, string][]
        ).map(([t, icon, label]) => (
          <button key={t} type="button" className="world-map__tool" aria-pressed={tool === t} aria-label={label.split(' (')[0]} title={label} onClick={() => setTool(t)}>
            {icon}
          </button>
        ))}
        {editable && (
          <>
            <button type="button" className="world-map__tool" aria-label="Add pictures" title="Add pictures (or drop or paste them)" onClick={() => fileInput.current?.click()}>
              <ImagePlus size={16} />
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                void addPictures(files, middle());
              }}
            />
            <span className="world-map__tools-sep" aria-hidden="true" />
            <button type="button" className="world-map__tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.past.length} onClick={undo}>
              <Undo2 size={16} />
            </button>
            <button type="button" className="world-map__tool" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redo}>
              <Redo2 size={16} />
            </button>
          </>
        )}
        <span className="world-map__tools-sep" aria-hidden="true" />
        <button type="button" className="world-map__tool" aria-label="Zoom out" onClick={() => pz.zoomAt(1 / 1.3, pz.size.w / 2, pz.size.h / 2)}>
          <Minus size={16} />
        </button>
        <span className="world-map__zoom">{Math.round(view.scale * 100)}%</span>
        <button type="button" className="world-map__tool" aria-label="Zoom in" onClick={() => pz.zoomAt(1.3, pz.size.w / 2, pz.size.h / 2)}>
          <Plus size={16} />
        </button>
        <button type="button" className="world-map__tool" aria-label="Show everything" title="Show everything (0)" onClick={fitAll}>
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

      <RenameDialog open={renaming} initial={canvas.name} onOpenChange={setRenaming} onSave={(name) => commit((c) => ({ ...c, name }))} />
    </div>
  );
};

// ---- One thing on the board -------------------------------------------------------------------------------------------

const CanvasThing: React.FC<{
  ow: OpenWorld;
  o: K.CanvasObject;
  byId: Map<string, K.CanvasObject>;
  selected: boolean;
  target: boolean;
  far: boolean;
  editing: boolean;
  editable: boolean;
  scale: number;
  onText: (id: string, patch: Partial<K.CanvasObject>) => void;
  onDoneEditing: () => void;
  onMeasure: (id: string, h: number) => void;
}> = React.memo(({ ow, o, byId, selected, target, far, editing, editable, scale, onText: onTextFor, onDoneEditing, onMeasure }) => {
  const onText = (patch: Partial<K.CanvasObject>) => onTextFor(o.id, patch);
  const style: React.CSSProperties = K.isBoxed(o) ? { left: o.x, top: o.y, width: o.w, height: o.kind === 'text' ? undefined : o.h, opacity: o.opacity } : {};
  const flags = { 'data-selected': selected ? '' : undefined, 'data-target': target ? '' : undefined };
  const outline = selected ? { outlineWidth: 2 / scale, outlineOffset: 2 / scale } : target ? { outlineWidth: 3 / scale, outlineOffset: 3 / scale } : {};
  if (o.kind === 'arrow') return <ArrowLine byId={byId} a={o} selected={selected} />;
  if (o.kind === 'stroke') return <StrokeLine s={o} id={o.id} selected={selected} />;
  if (o.kind === 'frame') {
    return (
      <div className="world-canvas__frame" {...flags} style={{ ...style, ['--world-tone' as string]: TYPE_COLOR_VAR[o.tint], ...outline }}>
        {editing ? (
          <input
            className="world-canvas__frametitle world-canvas__frametitle--edit"
            autoFocus
            defaultValue={o.title}
            aria-label="Frame title"
            maxLength={120}
            style={{ fontSize: Math.max(13, 13 / scale) }}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && (e.target as HTMLInputElement).blur()}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (title && title !== o.title) onText({ title });
              onDoneEditing();
            }}
          />
        ) : (
          <span className="world-canvas__frametitle" data-hit="obj" data-id={o.id} style={{ fontSize: Math.max(13, 13 / scale) }}>
            {o.title}
          </span>
        )}
        {(['n', 's', 'e', 'w'] as const).map((side) => (
          <span key={side} className={`world-canvas__frameedge world-canvas__frameedge--${side}`} data-hit="obj" data-id={o.id} style={{ ['--edge' as string]: `${Math.max(8, 8 / scale)}px` }} />
        ))}
      </div>
    );
  }
  if (o.kind === 'note') {
    return (
      <div className="world-canvas__note" data-hit="obj" data-id={o.id} {...flags} style={{ ...style, background: o.color, ...outline }}>
        {editing ? <TextBox value={o.text} onDone={(text) => { if (text !== o.text) onText({ text }); onDoneEditing(); }} /> : !far && <span className="world-canvas__notetext" style={{ fontSize: noteSize(o.text, o.w, o.h) }}>{o.text}</span>}
      </div>
    );
  }
  if (o.kind === 'shape') {
    return (
      <div className={`world-canvas__shape world-canvas__shape--${o.shape}`} data-hit="obj" data-id={o.id} {...flags} style={{ ...style, ...outline }}>
        <svg width="100%" height="100%" viewBox={`0 0 ${o.w} ${o.h}`} preserveAspectRatio="none" aria-hidden="true">
          {o.shape === 'rect' && <rect x={1} y={1} width={o.w - 2} height={o.h - 2} rx={10} fill={paint(o.fill, 'fill')} stroke={paint(o.stroke)} strokeWidth={2} />}
          {o.shape === 'ellipse' && <ellipse cx={o.w / 2} cy={o.h / 2} rx={o.w / 2 - 1} ry={o.h / 2 - 1} fill={paint(o.fill, 'fill')} stroke={paint(o.stroke)} strokeWidth={2} />}
          {o.shape === 'diamond' && <polygon points={`${o.w / 2},1 ${o.w - 1},${o.h / 2} ${o.w / 2},${o.h - 1} 1,${o.h / 2}`} fill={paint(o.fill, 'fill')} stroke={paint(o.stroke)} strokeWidth={2} />}
        </svg>
        {editing ? <TextBox value={o.text} center onDone={(text) => { if (text !== o.text) onText({ text }); onDoneEditing(); }} /> : !far && o.text && <span className="world-canvas__shapetext" style={{ color: paint(o.stroke) }}>{o.text}</span>}
      </div>
    );
  }
  if (o.kind === 'text') return <TextThing o={o} selected={selected} flags={flags} style={style} outline={outline} editing={editing} editable={editable} far={far} onText={onText} onDoneEditing={onDoneEditing} onMeasure={onMeasure} />;
  if (o.kind === 'image') return <ImageThing worldId={ow.world.id} o={o} flags={flags} style={style} outline={outline} />;
  return (
    <div className={`world-canvas__embed world-canvas__embed--${o.of}`} data-hit="obj" data-id={o.id} {...flags} style={{ ...style, ...outline }}>
      <EmbedFace ow={ow} o={o} far={far} />
    </div>
  );
});
CanvasThing.displayName = 'CanvasThing';

const noteSize = (text: string, w: number, h: number) => {
  const area = w * h;
  const n = Math.max(1, text.length);
  return Math.round(Math.min(22, Math.max(11, Math.sqrt(area / n) * 0.62)));
};

const TextBox: React.FC<{ value: string; center?: boolean; onDone: (text: string) => void }> = ({ value, center, onDone }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      className={`world-canvas__textbox${center ? ' world-canvas__textbox--center' : ''}`}
      defaultValue={value}
      aria-label="Text"
      maxLength={K.CANVAS_LIMITS.text}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur();
      }}
      onBlur={(e) => onDone(e.target.value)}
    />
  );
};

const TextThing: React.FC<{
  o: K.CanvasText;
  selected: boolean;
  flags: Record<string, string | undefined>;
  style: React.CSSProperties;
  outline: React.CSSProperties;
  editing: boolean;
  editable: boolean;
  far: boolean;
  onText: (patch: Partial<K.CanvasObject>) => void;
  onDoneEditing: () => void;
  onMeasure: (id: string, h: number) => void;
}> = ({ o, selected, flags, style, outline, editing, editable, far, onText, onDoneEditing, onMeasure }) => {
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing || !ref.current) return;
    ref.current.focus();
    const r = document.createRange();
    r.selectNodeContents(ref.current);
    r.collapse(false);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
  }, [editing]);
  // Its height follows its words, measured only in the window where it's being worked on (so a window that's only
  // showing it never saves over a newer change).
  useLayoutEffect(() => {
    if (!editable || !selected || editing || far || !box.current) return;
    const h = Math.round(box.current.offsetHeight);
    if (h && Math.abs(h - o.h) > 2) onMeasure(o.id, h);
  });
  return (
    <div ref={box} className="world-canvas__text" data-hit="obj" data-id={o.id} {...flags} style={{ ...style, color: paint(o.color), ...outline }}>
      {editing ? (
        <div
          ref={ref}
          className="world-canvas__richtext"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label="Text"
          aria-multiline="true"
          dangerouslySetInnerHTML={{ __html: o.html }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            const mod = e.ctrlKey || e.metaKey;
            if (mod && (e.key === 'b' || e.key === 'i')) {
              e.preventDefault();
              document.execCommand(e.key === 'b' ? 'bold' : 'italic');
            }
            // Ctrl+Shift+8 bullets; Ctrl+Alt+1 a title, Ctrl+Alt+0 plain text again.
            if (mod && e.shiftKey && (e.key === '8' || e.key === '*')) {
              e.preventDefault();
              document.execCommand('insertUnorderedList');
            }
            if (mod && e.altKey && (e.key === '1' || e.key === '0')) {
              e.preventDefault();
              document.execCommand('formatBlock', false, e.key === '1' ? 'h3' : 'p');
            }
            if (e.key === 'Escape') (e.target as HTMLElement).blur();
          }}
          onBlur={(e) => {
            const html = K.cleanCanvasHtml(e.currentTarget.innerHTML);
            const h = Math.round(box.current?.offsetHeight ?? o.h);
            if (html !== o.html || Math.abs(h - o.h) > 2) onText({ html, h });
            onDoneEditing();
          }}
        />
      ) : far ? (
        <div className="world-canvas__richtext world-canvas__richtext--far" style={{ minHeight: o.h }} />
      ) : o.html ? (
        <div className="world-canvas__richtext" dangerouslySetInnerHTML={{ __html: o.html }} />
      ) : (
        <div className="world-canvas__richtext world-canvas__richtext--empty">Text</div>
      )}
    </div>
  );
};

const ImageThing: React.FC<{ worldId: string; o: K.CanvasImage; flags: Record<string, string | undefined>; style: React.CSSProperties; outline: React.CSSProperties }> = ({ worldId, o, flags, style, outline }) => {
  const url = useWorldFile(worldId, o.fileId);
  return (
    <div className="world-canvas__image" data-hit="obj" data-id={o.id} {...flags} style={{ ...style, ...outline }}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="t-footnote">{url === null ? 'This picture isn’t here' : 'Loading…'}</span>}
    </div>
  );
};

// ---- Lines ---------------------------------------------------------------------------------------------------------------

const ArrowLine: React.FC<{ byId: Map<string, K.CanvasObject>; a: K.CanvasArrow; selected: boolean }> = ({ byId, a, selected }) => {
  const g = K.arrowPath(byId, a);
  const color = paint(a.color);
  const head = 12;
  const p1 = { x: g.end.x - Math.cos(g.angle - 0.45) * head, y: g.end.y - Math.sin(g.angle - 0.45) * head };
  const p2 = { x: g.end.x - Math.cos(g.angle + 0.45) * head, y: g.end.y - Math.sin(g.angle + 0.45) * head };
  return (
    <>
      <svg className="world-canvas__svg" width={1} height={1} aria-hidden="true" style={{ opacity: a.opacity }}>
        <path d={g.d} className="world-canvas__arrowline" stroke={color} strokeDasharray={a.dash === 'dashed' ? '8 6' : undefined} data-selected={selected ? '' : undefined} />
        <polygon points={`${g.end.x},${g.end.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`} fill={color} />
        {a.id !== 'live' && <path d={g.d} className="world-canvas__hitline" data-hit="obj" data-id={a.id} />}
      </svg>
      {a.label && (
        <span className="world-canvas__arrowlabel" data-hit="obj" data-id={a.id} data-selected={selected ? '' : undefined} style={{ left: g.mid.x, top: g.mid.y }}>
          {a.label}
        </span>
      )}
    </>
  );
};

const StrokeLine: React.FC<{ s: Pick<K.CanvasStroke, 'points' | 'color' | 'size' | 'tool' | 'dash'> & { opacity?: number }; id?: string; selected?: boolean }> = ({ s, id, selected }) => {
  const color = paint(s.color);
  const hit = id ? { 'data-hit': 'obj', 'data-id': id } : {};
  const cls = `world-canvas__stroke${s.tool === 'highlighter' ? ' world-canvas__stroke--highlighter' : ''}`;
  return (
    <svg className="world-canvas__svg" width={1} height={1} aria-hidden="true" style={{ opacity: s.opacity }} data-selected={selected ? '' : undefined}>
      {s.dash === 'solid' || s.tool === 'highlighter' ? (
        <path d={K.strokeOutline(s)} fill={color} className={cls} {...hit} />
      ) : s.dash === 'dashed' ? (
        <path d={K.strokeLine(s)} fill="none" stroke={color} strokeWidth={s.size * 0.7} strokeLinecap="round" strokeDasharray={`${s.size * 2.2} ${s.size * 2}`} className={cls} {...hit} />
      ) : (
        <>
          <path d={K.strokeLine(s)} fill="none" stroke={color} strokeWidth={s.size * 0.55} strokeLinecap="round" className={cls} {...hit} />
          <path d={K.strokeLine({ points: s.points.map(([x, y, p], i) => [x + Math.sin(i * 1.7) * s.size * 0.5, y + Math.cos(i * 2.3) * s.size * 0.5, p] as [number, number, number]) })} fill="none" stroke={color} strokeOpacity={0.55} strokeWidth={s.size * 0.35} strokeLinecap="round" className={cls} />
        </>
      )}
      {selected && <path d={K.strokeLine(s)} fill="none" className="world-canvas__strokesel" />}
    </svg>
  );
};

// ---- The world's things on the board ------------------------------------------------------------------------------------

const EmbedFace: React.FC<{ ow: OpenWorld; o: K.CanvasEmbed; far: boolean }> = ({ ow, o, far }) => {
  const gone = (what: string) => <div className="world-canvas__gone">{`A ${what} that isn’t in this world any more.`}</div>;
  if (o.of === 'card') {
    const card = o.refId ? ow.byId.get(o.refId) : undefined;
    if (!card) return gone('card');
    const type = typeOf(ow.world, card.typeId);
    const text = ow.texts.get(card.id)?.text ?? '';
    return (
      <div className="world-canvas__cardface" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[type?.color ?? 'grey'] }}>
        <CardFace card={card} type={type} size={Math.min(64, o.h - 24)} shape="portrait" />
        <span className="world-canvas__cardtext">
          <strong>{card.name}</strong>
          {!far && <small>{type?.name}{card.archived ? ' · archived' : ''}</small>}
          {!far && text && <span className="world-canvas__cardline">{text.slice(0, 220)}</span>}
        </span>
      </div>
    );
  }
  if (o.of === 'map') {
    const map = o.refId ? ow.mapsById.get(o.refId) : undefined;
    if (!map) return gone('map');
    return (
      <div className="world-canvas__mapface">
        <div className="world-canvas__mappic">
          {map.thumb && <img src={map.thumb} alt="" draggable={false} />}
          {!far &&
            map.pins.slice(0, 60).map((p) => (
              <span key={p.id} className="world-canvas__mappin" style={{ left: `${(p.x / map.picture.width) * 100}%`, top: `${(p.y / map.picture.height) * 100}%`, background: TYPE_COLOR_VAR[(p.cardId ? typeOf(ow.world, ow.byId.get(p.cardId)?.typeId ?? '')?.color : p.color) ?? 'rose'] }} title={p.cardId ? ow.byId.get(p.cardId)?.name : p.name} />
            ))}
        </div>
        <span className="world-canvas__embedname">
          <MapIcon size={12} /> {map.name}
        </span>
      </div>
    );
  }
  if (o.of === 'timeline') {
    const t = o.refId ? ow.timelinesById.get(o.refId) : undefined;
    if (!t) return gone('timeline');
    const events = [...t.events].sort((a, b) => C.toHours(ow.calendar, a.at) - C.toHours(ow.calendar, b.at)).slice(0, Math.max(1, Math.floor((o.h - 44) / 26)));
    return (
      <div className="world-canvas__listface">
        <span className="world-canvas__embedname">
          <Clock size={12} /> {t.name}
        </span>
        {!far && (
          <ol className="world-canvas__events">
            {events.map((e) => (
              <li key={e.id}>
                <span className="t-footnote">{C.dateName(ow.calendar, e.at)}</span> {eventName(e, (id) => ow.byId.get(id)?.name)}
              </li>
            ))}
            {!t.events.length && <li className="t-footnote">No events yet.</li>}
          </ol>
        )}
      </div>
    );
  }
  if (o.of === 'tree') {
    const t = o.refId ? ow.treesById.get(o.refId) : undefined;
    if (!t) return gone('relation tree');
    const v = t.versions[0]!;
    return (
      <div className="world-canvas__listface">
        <span className="world-canvas__embedname">
          <Network size={12} /> {t.name} · {T.PRESET_NAMES[t.preset].name}
        </span>
        {!far && (
          <div className="world-canvas__faces">
            {v.nodes.slice(0, 18).map((n) => {
              const card = n.cardId ? ow.byId.get(n.cardId) : undefined;
              return card ? <CardFace key={n.id} card={card} type={typeOf(ow.world, card.typeId)} size={34} /> : <span key={n.id} className="world-face world-face--spot" style={{ width: 34, height: 34 }} title={n.name}>{(n.name ?? '?').slice(0, 1).toUpperCase()}</span>;
            })}
            {!v.nodes.length && <span className="t-footnote">Nobody in it yet.</span>}
          </div>
        )}
      </div>
    );
  }
  if (o.of === 'story') {
    const s = o.refId ? ow.storiesById.get(o.refId) : undefined;
    if (!s) return gone('story');
    const chapters = ow.chaptersOf(s.id);
    return (
      <div className="world-canvas__storyface">
        <StoryCover story={s} hue={ow.world.hue} size={Math.min(100, o.h - 24)} />
        <span className="world-canvas__cardtext">
          <strong>
            <BookOpen size={12} /> {s.name}
          </strong>
          {!far && (
            <small>
              {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} · {storyWords(chapters).toLocaleString()} words
            </small>
          )}
          {!far && s.blurb && <span className="world-canvas__cardline">{s.blurb}</span>}
        </span>
      </div>
    );
  }
  return <GraphFace ow={ow} far={far} />;
};

const GraphFace: React.FC<{ ow: OpenWorld; far: boolean }> = ({ ow, far }) => {
  const links = ow.graphLinks();
  const nodes = useMemo(() => layoutGraph(ow.cards.map((c) => ({ id: c.id, typeId: c.typeId })), links, { typeOrder: ow.world.types.map((t) => t.id), rounds: 120 }), [ow.cards, links, ow.world.types]);
  const box = K.unionOf(nodes.map((n) => ({ x: n.x - 20, y: n.y - 20, w: 40, h: 40 }))) ?? { x: -100, y: -100, w: 200, h: 200 };
  const at = new Map(nodes.map((n) => [n.id, n]));
  return (
    <div className="world-canvas__graphface">
      <span className="world-canvas__embedname">
        <Network size={12} /> {ow.world.name}’s graph
      </span>
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {links.map((l) => {
          const a = at.get(l.from);
          const b = at.get(l.to);
          return a && b ? <line key={`${l.from}-${l.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="world-canvas__graphline" /> : null;
        })}
        {nodes.map((n) => (
          <g key={n.id}>
            <circle cx={n.x} cy={n.y} r={6 + Math.min(10, n.degree * 1.5)} fill={ow.colorOf(n.id)} />
            {!far && (
              <text x={n.x} y={n.y + 22 + Math.min(10, n.degree * 1.5)} textAnchor="middle" className="world-canvas__graphname">
                {ow.byId.get(n.id)?.name}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

// ---- The chosen things ---------------------------------------------------------------------------------------------------

const CanvasInspector: React.FC<{
  ow: OpenWorld;
  objects: K.CanvasObject[];
  change: (ids: string[], fn: (o: K.CanvasObject) => K.CanvasObject) => void;
  onFront: (where: 'front' | 'back') => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onClose: () => void;
  onOpen: (o: K.CanvasEmbed) => void;
}> = ({ ow, objects, change, onFront, onDuplicate, onRemove, onClose, onOpen }) => {
  const kinds = new Set(objects.map((o) => o.kind));
  const only = kinds.size === 1 ? [...kinds][0] : null;
  const ids = objects.map((o) => o.id);
  const first = objects[0];
  const [label, setLabel] = useState(first?.kind === 'arrow' ? first.label ?? '' : '');
  useEffect(() => setLabel(first?.kind === 'arrow' ? first.label ?? '' : ''), [first?.id, first?.kind === 'arrow' ? first.label : '']); // eslint-disable-line react-hooks/exhaustive-deps
  if (!first) return null;
  const set = (patch: Record<string, unknown>) => change(ids, (o) => ({ ...o, ...patch }) as K.CanvasObject);
  const title = objects.length > 1 ? `${objects.length} things` : first.kind === 'note' ? 'Note' : first.kind === 'text' ? 'Text' : first.kind === 'shape' ? 'Shape' : first.kind === 'arrow' ? 'Arrow' : first.kind === 'stroke' ? 'Drawing' : first.kind === 'image' ? 'Picture' : first.kind === 'frame' ? 'Frame' : first.of === 'card' ? 'Card' : first.of === 'map' ? 'Map' : first.of === 'timeline' ? 'Timeline' : first.of === 'tree' ? 'Relation tree' : first.of === 'story' ? 'Story' : 'World graph';
  const swatches = (colors: readonly string[], value: string | undefined, key: string, as: 'ink' | 'fill' = 'ink') => (
    <div className="world-map__swatches">
      {colors.map((c) => (
        <button key={c} type="button" className="world-canvas__swatch" aria-pressed={value === c} aria-label={`Colour ${c}`} style={{ background: key === 'color' && only === 'note' ? c : paint(c, as) }} onClick={() => set({ [key]: c })} />
      ))}
    </div>
  );
  const opacity = first.opacity ?? 1;
  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>{title}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate (Ctrl+D)" onClick={onDuplicate}>
          <Copy size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Remove" title="Remove (Delete)" onClick={onRemove}>
          <Trash2 size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {only === 'embed' && objects.length === 1 && first.kind === 'embed' && (
        <div className="world-map__row">
          {first.of === 'card' && first.refId && ow.byId.has(first.refId) && (
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => openBeside(first.refId!)}>
                Open beside
              </button>
              <button type="button" className="btn-modern-ghost" onClick={() => openCardPage(first.refId!)}>
                Open the card
              </button>
            </>
          )}
          {first.of !== 'card' && (
            <button type="button" className="btn-modern-secondary" onClick={() => onOpen(first)}>
              Open {first.of === 'graph' ? 'the world’s home' : `the ${first.of === 'tree' ? 'tree' : first.of}`}
            </button>
          )}
        </div>
      )}
      {only === 'note' && <label className="world-map__field world-map__field--wrap"><span>Colour</span>{swatches(K.NOTE_COLORS, (first as K.CanvasNote).color, 'color')}</label>}
      {(only === 'text' || only === 'arrow' || only === 'stroke') && <label className="world-map__field world-map__field--wrap"><span>Colour</span>{swatches(K.INK_COLORS, (first as K.CanvasText).color, 'color')}</label>}
      {only === 'shape' && first.kind === 'shape' && (
        <>
          <div className="world-map__field">
            <span>Shape</span>
            <SegmentedControl ariaLabel="Shape" size="small" value={first.shape} onChange={(shape) => set({ shape })} options={[{ value: 'rect', label: 'Box' }, { value: 'ellipse', label: 'Oval' }, { value: 'diamond', label: 'Diamond' }]} />
          </div>
          <label className="world-map__field world-map__field--wrap"><span>Fill</span>{swatches(['#FFFFFF', ...K.NOTE_COLORS], first.fill, 'fill', 'fill')}</label>
          <label className="world-map__field world-map__field--wrap"><span>Line</span>{swatches(K.INK_COLORS, first.stroke, 'stroke')}</label>
        </>
      )}
      {only === 'frame' && first.kind === 'frame' && (
        <label className="world-map__field world-map__field--wrap">
          <span>Tint</span>
          <div className="world-map__swatches">
            {TYPE_COLORS.map((c: TypeColor) => (
              <button key={c} type="button" className="world-canvas__swatch" aria-pressed={first.tint === c} aria-label={c} style={{ background: TYPE_COLOR_VAR[c] }} onClick={() => set({ tint: c })} />
            ))}
          </div>
        </label>
      )}
      {only === 'arrow' && first.kind === 'arrow' && (
        <>
          <div className="world-map__field">
            <span>Route</span>
            <SegmentedControl ariaLabel="Route" size="small" value={first.route} onChange={(route) => set({ route })} options={[{ value: 'straight', label: 'Straight' }, { value: 'elbow', label: 'Elbow' }, { value: 'curved', label: 'Curved' }]} />
          </div>
          <div className="world-map__field">
            <span>Line</span>
            <SegmentedControl ariaLabel="Line" size="small" value={first.dash} onChange={(dash) => set({ dash })} options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }]} />
          </div>
          {objects.length === 1 && (
            <label className="world-map__field">
              <span>Says</span>
              <input className="crm-input" aria-label="What the arrow says" placeholder="Causes, loves, betrays…" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() !== (first.label ?? '') && set({ label: label.trim() || undefined })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
            </label>
          )}
          {objects.length === 1 && (
            <button type="button" className="btn-modern-ghost" onClick={() => set({ from: first.to, to: first.from })}>
              Turn it round
            </button>
          )}
        </>
      )}
      {first.kind !== 'frame' && (
        <label className="world-map__field">
          <span>Solid</span>
          <input type="range" min={10} max={100} step={5} value={Math.round(opacity * 100)} aria-label="How solid" onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} />
        </label>
      )}
      <div className="world-map__row">
        <button type="button" className="btn-modern-ghost" onClick={() => onFront('front')}>
          To the front
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => onFront('back')}>
          To the back
        </button>
      </div>
      <p className="t-footnote" style={{ margin: 0 }}>
        {objects.length > 1 ? 'Drag any of them to move them all. Shift+click adds or takes one away.' : first.kind === 'frame' ? 'Drag its title to move it with everything inside. Double-click the title to rename it.' : first.kind === 'arrow' ? 'Drag an end onto something to join it there.' : first.kind === 'embed' ? 'Double-click to open it. It shows the world’s own, as it is now.' : 'Double-click to write in it. Hold Alt while dragging to place it freely.'}
      </p>
    </div>
  );
};

// ---- Dialogs ------------------------------------------------------------------------------------------------------------

const RenameDialog: React.FC<{ open: boolean; initial: string; onOpenChange: (o: boolean) => void; onSave: (name: string) => void }> = ({ open, initial, onOpenChange, onSave }) => {
  const [draft, setDraft] = useState(initial);
  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Rename the canvas"
      width={420}
      onSubmit={() => {
        if (!draft.trim()) return;
        onSave(draft.trim());
        onOpenChange(false);
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Rename" disabled={!draft.trim()} />}
    >
      <FormField label="Name" wide>
        <TextInput autoFocus value={draft} maxLength={K.CANVAS_LIMITS.name} onChange={(e) => setDraft(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};
