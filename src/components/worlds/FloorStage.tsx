import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, DoorOpen, Hand, Home, LayoutGrid, Maximize, Minus, MousePointer2, PaintBucket, Plus, Redo2, Square, Trash2, Undo2, X } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { SegmentedControl } from '../ui/SegmentedControl';
import * as F from '../../lib/worlds/floor';
import { generateFloor, newFloorSeed } from '../../lib/worlds/floorGen';
import { drawFloorPlan } from '../../lib/worlds/floorRender';
import { floorPlanOf, regenerateStorey, saveFloor } from '../../lib/worlds/floorSave';
import type * as M from '../../lib/worlds/maps';
import { decorationMarkup, svgDocument } from '../../lib/worlds/mapOverlay';
import { ownHref } from '../../lib/worlds/mapAssets';

/**
 * The floor-plan editor: one storey of a building, on a stage that zooms and pans. Walls are drawn by
 * clicking along them (snapped to half a metre and to other walls' ends), rooms by dragging a rectangle (walls go
 * round it where there aren't any), doors and windows dropped onto walls, floors given by a click. Everything chosen
 * is changed in the panel, and the whole storey can be generated again for a theme, a kind of building and a class.
 * Furniture is the map's own placed assets: arranged on the map itself (Assets, A). Saving draws the picture.
 */

type Tool = 'select' | 'wall' | 'room' | 'door' | 'floor' | 'pan';
type Sel = { kind: 'room' | 'wall' | 'opening'; id: string } | null;
interface View {
  k: number;
  tx: number;
  ty: number;
}

const FLOOR_NOW = 'liferos.worlds.floor-now';
/** Opens a map in the floor-plan editor next time it's shown (New map → Draw a building, by hand). */
export const floorNext = (mapId: string) => sessionStorage.setItem(FLOOR_NOW, mapId);
export const floorOpensNow = (mapId: string) => sessionStorage.getItem(FLOOR_NOW) === mapId;
export const floorOpened = (mapId: string) => {
  if (sessionStorage.getItem(FLOOR_NOW) === mapId) sessionStorage.removeItem(FLOOR_NOW);
};

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: <MousePointer2 size={14} />, hint: 'Choose a room, a wall, a door or a window to change it; drag a wall’s end to move it' },
  { id: 'wall', label: 'Wall', key: 'W', icon: <LayoutGrid size={14} />, hint: 'Draw walls: click along them, double-click or Enter to finish' },
  { id: 'room', label: 'Room', key: 'R', icon: <Square size={14} />, hint: 'Drag out a room: walls go round it where there aren’t any' },
  { id: 'door', label: 'Door or window', key: 'D', icon: <DoorOpen size={14} />, hint: 'Click on a wall to put a door, an arch or a window in it' },
  { id: 'floor', label: 'Floor', key: 'F', icon: <PaintBucket size={14} />, hint: 'Click a room to give it a floor' },
  { id: 'pan', label: 'Move', key: 'H', icon: <Hand size={14} />, hint: 'Move round the plan (or hold Space)' },
];
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const same = (a: M.XY, b: M.XY) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

export const FloorStage: React.FC<{ map: M.WorldMap; genre?: string; onDone: () => void }> = ({ map, genre, onDone }) => {
  const [plan, setPlanState] = useState<F.FloorPlan | null>(null);
  const planRef = useRef<F.FloorPlan | null>(null);
  const setPlan = (p: F.FloorPlan) => {
    planRef.current = p;
    setPlanState(p);
  };
  const [tool, setTool] = useState<Tool>('select');
  const [sel, setSel] = useState<Sel>(null);
  const [chain, setChain] = useState<M.XY[]>([]);
  const [rect, setRect] = useState<[M.XY, M.XY] | null>(null);
  const [cursor, setCursor] = useState<M.XY | null>(null);
  const [wallThick, setWallThick] = useState(false);
  // A room drawn by its corners, or dragged out as a rectangle.
  const [roomMode, setRoomMode] = useState<'drag' | 'corners'>('drag');
  // The storey's furniture (its map's placed assets), shown faded while the walls are edited.
  const [showFurniture, setShowFurniture] = useState(true);
  const furniture = useRef<{ key: unknown; img: HTMLImageElement | null }>({ key: null, img: null });
  const [, setFurnitureTurn] = useState(0);
  const [wallMaterial, setWallMaterial] = useState<F.WallMaterial>('plaster');
  const [roomKind, setRoomKind] = useState<F.RoomKind>('living');
  const [floorKind, setFloorKind] = useState<F.FloorKind>('planks');
  const [openingKind, setOpeningKind] = useState<F.OpeningKind>('door');
  const [choices, setChoices] = useState<F.FloorChoices>(() => ({ ...F.DEFAULT_FLOOR_CHOICES, theme: F.floorThemeOfGenre(genre) }));
  const [seed, setSeed] = useState(() => newFloorSeed());
  const [generated, setGenerated] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [view, setViewState] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  const setView = (v: View) => {
    viewRef.current = v;
    setViewState(v);
  };
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const history = useRef<{ past: F.FloorPlan[]; future: F.FloorPlan[] }>({ past: [], future: [] });
  const [, setTurn] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ mode: 'pan' | 'end' | 'room'; sx: number; sy: number; tx: number; ty: number; wall?: string; end?: 'a' | 'b'; from?: M.XY; base?: F.FloorPlan } | null>(null);

  // ---- Opening ----
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const p = await floorPlanOf(map);
        if (!live) return;
        setPlan(p);
        setChoices(p.choices);
        setSeed(p.seed);
        const inner = p.walls.find((w) => !w.thick);
        if (inner) setWallMaterial(inner.material);
      } catch (e) {
        if (!live) return;
        setProblem(`${errorText(e)} It starts empty; saving replaces the picture.`);
        setPlan(F.emptyFloor());
      }
    })();
    return () => {
      live = false;
    };
  }, [map.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const W = plan?.width ?? 1200;
  const H = plan?.height ?? 900;

  // ---- The stage's size and view ----
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.max(100, Math.floor(r.width)), h: Math.max(80, Math.floor(r.height)) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitK = () => Math.min((box.w - 32) / W, (box.h - 32) / H);
  const fit = useCallback(() => {
    if (!box.w) return;
    const k = Math.min((box.w - 32) / W, (box.h - 32) / H);
    setView({ k, tx: (box.w - W * k) / 2, ty: (box.h - H * k) / 2 });
  }, [box.w, box.h, W, H]);
  useEffect(() => {
    if (box.w && !viewRef.current && plan) fit();
  }, [box.w, fit, plan]);
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const v = viewRef.current;
    if (!v) return;
    const k = Math.min(8, Math.max(fitK() * 0.5, v.k * factor));
    const px = (sx - v.tx) / v.k;
    const py = (sy - v.ty) / v.k;
    setView({ k, tx: sx - px * k, ty: sy - py * k });
  };

  // ---- Changing the plan (each change a step to undo) ----
  const change = (next: F.FloorPlan, keepFuture = false) => {
    const was = planRef.current;
    if (was) history.current.past = [...history.current.past.slice(-60), was];
    if (!keepFuture) history.current.future = [];
    setPlan(next);
    setChanged(true);
  };
  const undo = () => {
    const was = history.current.past.pop();
    if (!was || !planRef.current) return;
    history.current.future.push(planRef.current);
    setPlan(was);
    setSel(null);
    setTurn((n) => n + 1);
  };
  const redo = () => {
    const next = history.current.future.pop();
    if (!next || !planRef.current) return;
    history.current.past.push(planRef.current);
    setPlan(next);
    setTurn((n) => n + 1);
  };

  // ---- Drawing ----
  const draw = useCallback(() => {
    const c = canvasRef.current;
    const v = viewRef.current;
    const p = planRef.current;
    if (!c || !v || !p) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) {
      c.width = Math.round(box.w * dpr);
      c.height = Math.round(box.h * dpr);
    }
    const x = c.getContext('2d');
    if (!x) return;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#1b1d22';
    x.fillRect(0, 0, c.width, c.height);
    x.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.tx * dpr, v.ty * dpr);
    drawFloorPlan(x, p, { scale: v.k, selected: sel, names: true });
    const px = 1 / v.k;
    // The furniture, as it stands on the map, faded under what's being edited.
    if (showFurniture && map.decorations?.length) {
      if (furniture.current.key !== map.decorations) {
        const key = map.decorations;
        furniture.current = { key, img: null };
        const img = new Image();
        img.onload = () => {
          if (furniture.current.key === key) {
            furniture.current.img = img;
            setFurnitureTurn((n) => n + 1);
          }
        };
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgDocument(map, map.decorations.map((d) => decorationMarkup(d, (id) => ownHref(id, 'inline'))).join('')))}`;
      }
      if (furniture.current.img) {
        x.globalAlpha = 0.55;
        x.drawImage(furniture.current.img, 0, 0, p.width, p.height);
        x.globalAlpha = 1;
      }
    }
    // The selected wall's ends, to drag.
    if (sel?.kind === 'wall') {
      const w = p.walls.find((q) => q.id === sel.id);
      for (const e of w ? [w.a, w.b] : []) {
        x.beginPath();
        x.arc(e.x, e.y, 6 * px, 0, Math.PI * 2);
        x.fillStyle = '#ffffff';
        x.fill();
        x.strokeStyle = '#2a5fd0';
        x.lineWidth = 2 * px;
        x.stroke();
      }
    }
    // The wall being drawn, and where the next corner would go.
    if (chain.length) {
      x.strokeStyle = 'rgba(80,140,255,0.95)';
      x.lineWidth = (wallThick ? F.WALL_PX.thick : F.WALL_PX.thin) * 0.8;
      x.setLineDash([8 * px, 5 * px]);
      x.beginPath();
      chain.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)));
      if (cursor) x.lineTo(cursor.x, cursor.y);
      x.stroke();
      x.setLineDash([]);
    }
    if (rect) {
      const [a, b] = rect;
      x.fillStyle = 'rgba(80,140,255,0.18)';
      x.strokeStyle = 'rgba(80,140,255,0.95)';
      x.lineWidth = 2 * px;
      x.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      x.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      const words = `${(Math.abs(a.x - b.x) / F.PX_PER_M).toFixed(1)} × ${(Math.abs(a.y - b.y) / F.PX_PER_M).toFixed(1)} m`;
      x.font = `${12 * px}px sans-serif`;
      x.fillStyle = '#ffffff';
      x.fillText(words, Math.max(a.x, b.x) + 6 * px, Math.max(a.y, b.y));
    }
    if (cursor && (tool === 'wall' || tool === 'room')) {
      x.beginPath();
      x.arc(cursor.x, cursor.y, 4 * px, 0, Math.PI * 2);
      x.fillStyle = 'rgba(80,140,255,0.95)';
      x.fill();
    }
  }, [box.w, box.h, sel, chain, rect, cursor, tool, wallThick, showFurniture, map.decorations]);
  useEffect(() => {
    const f = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(f);
  });

  // The wheel zooms.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  });

  // ---- The pointer ----
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toPlan = (s: { x: number; y: number }): M.XY => {
    const v = viewRef.current!;
    return { x: (s.x - v.tx) / v.k, y: (s.y - v.ty) / v.k };
  };
  /** A point snapped to another wall's end (close by), else to the half-metre grid. */
  const snapped = (p: M.XY): M.XY => {
    const near = 10 / (viewRef.current?.k ?? 1);
    for (const w of planRef.current?.walls ?? []) for (const e of [w.a, w.b]) if (Math.hypot(e.x - p.x, e.y - p.y) < near) return e;
    return F.snapXY(p);
  };
  const addWalls = (base: F.FloorPlan, pts: M.XY[]): F.FloorPlan => {
    const walls = [...base.walls];
    for (let i = 0; i + 1 < pts.length; i += 1) if (!same(pts[i]!, pts[i + 1]!)) walls.push({ id: F.floorId('wall'), a: pts[i]!, b: pts[i + 1]!, thick: wallThick, material: wallMaterial });
    return { ...base, walls: walls.slice(0, F.FLOOR_LIMITS.walls) };
  };
  /** A room of any shape from its corners, with walls round it where there aren't any along an edge. */
  const makeRoom = (corners: M.XY[]): boolean => {
    const p = planRef.current;
    if (!p) return false;
    if (corners.length < 3 || F.roomArea(corners) < F.PX_PER_M * F.PX_PER_M) {
      setProblem('A room needs three corners at least, and a square metre of floor.');
      return false;
    }
    const id = F.floorId('room');
    let next: F.FloorPlan = { ...p, rooms: [...p.rooms, { id, kind: roomKind, points: corners, floor: floorKind }].slice(0, F.FLOOR_LIMITS.rooms) };
    for (let i = 0; i < corners.length; i += 1) {
      const e1 = corners[i]!;
      const e2 = corners[(i + 1) % corners.length]!;
      const mid = { x: (e1.x + e2.x) / 2, y: (e1.y + e2.y) / 2 };
      if (!F.wallNear(next, mid, 2)) next = addWalls(next, [e1, e2]);
    }
    change(next);
    setSel({ kind: 'room', id });
    setProblem('');
    return true;
  };
  const finishChain = () => {
    const p = planRef.current;
    if (tool === 'room') {
      // A room by its corners: the corners clicked (the last one again doesn't count twice).
      if (chain.length >= 3) makeRoom(chain);
      setChain([]);
      return;
    }
    if (p && chain.length >= 2) change(addWalls(p, chain));
    setChain([]);
  };

  const onDown = (e: React.PointerEvent) => {
    const p = planRef.current;
    const v = viewRef.current;
    if (!p || !v) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const s = local(e);
    const at = toPlan(s);
    if (e.button === 1 || spaceHeld || tool === 'pan') {
      drag.current = { mode: 'pan', sx: s.x, sy: s.y, tx: v.tx, ty: v.ty };
      return;
    }
    if (tool === 'wall') {
      const q = snapped(at);
      if (chain.length && same(chain[chain.length - 1]!, q)) return finishChain();
      setChain([...chain, q]);
      return;
    }
    if (tool === 'room' && roomMode === 'corners') {
      const q = snapped(at);
      // The first corner again, or the last one again, closes the room.
      if (chain.length >= 3 && (same(chain[0]!, q) || same(chain[chain.length - 1]!, q))) return finishChain();
      if (chain.length && same(chain[chain.length - 1]!, q)) return;
      setChain([...chain, q]);
      return;
    }
    if (tool === 'room') {
      const q = F.snapXY(at);
      drag.current = { mode: 'room', sx: s.x, sy: s.y, tx: v.tx, ty: v.ty, from: q };
      setRect([q, q]);
      return;
    }
    if (tool === 'door') {
      const hit = F.wallNear(p, at, 14 / v.k);
      if (!hit) return setProblem('Click on a wall to put it there.');
      const kind = F.openingKindOf(openingKind);
      const len = F.wallLength(hit.wall) / F.PX_PER_M;
      if (len < kind.width + 0.2) return setProblem(`That wall is ${len.toFixed(1)} m: too short for a ${kind.name.toLowerCase()} of ${kind.width} m.`);
      const half = kind.width / 2 / len;
      const t = Math.max(half, Math.min(1 - half, hit.t));
      const id = F.floorId('open');
      change({ ...p, openings: [...p.openings, { id, wallId: hit.wall.id, t: Math.round(t * 1000) / 1000, width: kind.width, kind: kind.id }] });
      setSel({ kind: 'opening', id });
      setProblem('');
      return;
    }
    if (tool === 'floor') {
      const r = F.roomAt(p, at);
      if (r) change({ ...p, rooms: p.rooms.map((x) => (x.id === r.id ? { ...x, floor: floorKind } : x)) });
      return;
    }
    // Select: a selected wall's end to drag, else an opening, a wall or a room.
    if (sel?.kind === 'wall') {
      const w = p.walls.find((q) => q.id === sel.id);
      const end = w ? (Math.hypot(w.a.x - at.x, w.a.y - at.y) < 9 / v.k ? 'a' : Math.hypot(w.b.x - at.x, w.b.y - at.y) < 9 / v.k ? 'b' : null) : null;
      if (w && end) {
        drag.current = { mode: 'end', sx: s.x, sy: s.y, tx: v.tx, ty: v.ty, wall: w.id, end, from: w[end], base: p };
        return;
      }
    }
    const opening = p.openings.find((o) => {
      const w = p.walls.find((q) => q.id === o.wallId);
      if (!w) return false;
      const c = F.wallPoint(w, o.t);
      return Math.hypot(c.x - at.x, c.y - at.y) < Math.max(12 / v.k, (o.width * F.PX_PER_M) / 2);
    });
    const wall = F.wallNear(p, at, 8 / v.k);
    const room = F.roomAt(p, at);
    setSel(opening ? { kind: 'opening', id: opening.id } : wall ? { kind: 'wall', id: wall.wall.id } : room ? { kind: 'room', id: room.id } : null);
    drag.current = { mode: 'pan', sx: s.x, sy: s.y, tx: v.tx, ty: v.ty };
  };
  const onMove = (e: React.PointerEvent) => {
    const s = local(e);
    const at = toPlan(s);
    const d = drag.current;
    if (!d) {
      if (tool === 'wall' || (tool === 'room' && roomMode === 'corners')) setCursor(snapped(at));
      else if (tool === 'room') setCursor(F.snapXY(at));
      return;
    }
    if (d.mode === 'pan') return setView({ k: viewRef.current!.k, tx: d.tx + (s.x - d.sx), ty: d.ty + (s.y - d.sy) });
    if (d.mode === 'room') return setRect([d.from!, F.snapXY(at)]);
    if (d.mode === 'end' && d.base) {
      // The end moves, and every wall that met it there goes with it.
      const to = snapped(at);
      const from = d.from!;
      const moved = d.base.walls.map((w) => ({ ...w, a: same(w.a, from) ? to : w.a, b: same(w.b, from) ? to : w.b }));
      const rooms = d.base.rooms.map((r) => ({ ...r, points: r.points.map((q) => (same(q, from) ? to : q)) }));
      setPlan({ ...d.base, walls: moved, rooms });
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    const p = planRef.current;
    if (!d || !p) return;
    if (d.mode === 'end' && d.base) {
      const now = planRef.current!;
      setPlan(d.base);
      change(now);
      return;
    }
    if (d.mode === 'room' && rect) {
      const [a, b] = rect;
      setRect(null);
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y);
      const y1 = Math.max(a.y, b.y);
      if (x1 - x0 < F.PX_PER_M || y1 - y0 < F.PX_PER_M) return setProblem('A room is a metre across at least: drag it out bigger.');
      makeRoom([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    }
  };

  // ---- Keys ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if (e.key === ' ') {
        setSpaceHeld(true);
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return redo();
      }
      if (e.key === 'Escape') {
        setChain([]);
        setRect(null);
        return setSel(null);
      }
      if (e.key === 'Enter' && chain.length) return finishChain();
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
        e.preventDefault();
        return removeSelected();
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (t && !e.ctrlKey && !e.metaKey) {
        setChain([]);
        setTool(t.id);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => e.key === ' ' && setSpaceHeld(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  const removeSelected = () => {
    const p = planRef.current;
    if (!p || !sel) return;
    if (sel.kind === 'room') change({ ...p, rooms: p.rooms.filter((r) => r.id !== sel.id) });
    if (sel.kind === 'wall') change({ ...p, walls: p.walls.filter((w) => w.id !== sel.id), openings: p.openings.filter((o) => o.wallId !== sel.id) });
    if (sel.kind === 'opening') change({ ...p, openings: p.openings.filter((o) => o.id !== sel.id) });
    setSel(null);
  };

  // ---- Generating, saving, leaving ----
  const generate = (s: number) => {
    const p = planRef.current;
    if (!p) return;
    const next = generateFloor(choices, s, p.storey);
    change({ ...next, style: p.style, outside: next.outside, grid: p.grid });
    setSeed(s);
    setGenerated(true);
    setSel(null);
  };
  const save = async () => {
    const p = planRef.current;
    if (!p) return;
    setSaving(true);
    setProblem('');
    try {
      if (generated) {
        if (p.choices.furnish && (map.decorations ?? []).some((d) => d.fromPlan)) {
          const ok = await confirmAction({ title: 'Furnish it again?', description: 'The building was generated again: the furniture LiferOS put in is taken out and put in again for the new rooms. Furniture you placed yourself stays.', confirmLabel: 'Save and furnish' });
          if (!ok) {
            setSaving(false);
            return;
          }
        }
        await regenerateStorey(map, p);
      } else await saveFloor(map, p);
      onDone();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  const leave = async () => {
    if (changed && !(await confirmAction({ title: 'Leave without saving?', description: 'What you changed in the plan since it was last saved goes.', confirmLabel: 'Leave' }))) return;
    onDone();
  };

  const p = plan;
  const room = sel?.kind === 'room' ? p?.rooms.find((r) => r.id === sel.id) : undefined;
  const wall = sel?.kind === 'wall' ? p?.walls.find((w) => w.id === sel.id) : undefined;
  const opening = sel?.kind === 'opening' ? p?.openings.find((o) => o.id === sel.id) : undefined;
  const set = (patch: Partial<F.FloorPlan>) => p && change({ ...p, ...patch });
  const doors = p?.openings.filter((o) => o.kind !== 'window').length ?? 0;
  const windows = p ? p.openings.length - doors : 0;
  const area = p ? Math.round(p.rooms.reduce((s, r) => s + F.roomAreaM2(r.points), 0)) : 0;
  const kinds = F.BUILDING_KINDS.filter((b) => (b.themes as readonly string[]).includes(choices.theme));

  return (
    <div className="world-paint world-floor" aria-label={`Drawing ${map.name}`}>
      <div className="world-paint__bar glass" role="toolbar" aria-label="Floor plan tools">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="world-paint__tool" data-on={tool === t.id ? '' : undefined} aria-pressed={tool === t.id} title={`${t.hint} (${t.key})`} onClick={() => { setChain([]); setTool(t.id); }}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
        <span className="world-paint__sep" aria-hidden="true" />
        <button type="button" className="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.past.length} onClick={undo}>
          <Undo2 size={14} />
        </button>
        <button type="button" className="icon-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redo}>
          <Redo2 size={14} />
        </button>
      </div>

      <div className="world-paint__body">
        <aside className="world-paint__side" aria-label="Floor plan options">
          {(tool === 'wall' || tool === 'room') && (
            <section className="world-paint__group">
              <h4>{tool === 'wall' ? 'Walls' : 'A room'}</h4>
              {tool === 'room' && (
                <>
                  <SegmentedControl ariaLabel="How to draw the room" size="small" value={roomMode} onChange={(m) => { setRoomMode(m); setChain([]); }} options={[{ value: 'drag', label: 'Drag it out' }, { value: 'corners', label: 'By its corners' }]} />
                  <select className="world-plain-select" aria-label="Kind of room" value={roomKind} onChange={(e) => setRoomKind(e.target.value as F.RoomKind)}>
                    {F.ROOM_KINDS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select className="world-plain-select" aria-label="Its floor" value={floorKind} onChange={(e) => setFloorKind(e.target.value as F.FloorKind)}>
                    {F.FLOOR_KINDS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <select className="world-plain-select" aria-label="Walls made of" value={wallMaterial} onChange={(e) => setWallMaterial(e.target.value as F.WallMaterial)}>
                {F.WALL_MATERIALS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <label className="world-site__check">
                <input type="checkbox" checked={wallThick} onChange={() => setWallThick(!wallThick)} /> Thick (an outside wall)
              </label>
              <p className="t-footnote">{tool === 'wall' ? 'Click along it; double-click, Enter or the last corner again finishes. Corners snap to half a metre and to other walls’ ends.' : roomMode === 'corners' ? 'Click its corners, any shape (an L, a round tower’s sides); the first corner again, Enter or a double-click finishes. Walls go round it where there aren’t any.' : 'Drag out the room. It snaps to half a metre; walls go round it where there aren’t any.'}</p>
              <label className="world-site__check">
                <input type="checkbox" checked={showFurniture} onChange={() => setShowFurniture(!showFurniture)} /> Show the furniture (moved on the map itself)
              </label>
            </section>
          )}
          {tool === 'door' && (
            <section className="world-paint__group">
              <h4>Put in a</h4>
              <select className="world-plain-select" aria-label="Kind of opening" value={openingKind} onChange={(e) => setOpeningKind(e.target.value as F.OpeningKind)}>
                {F.OPENING_KINDS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.width} m)
                  </option>
                ))}
              </select>
              <p className="t-footnote">Click on a wall where it goes.</p>
            </section>
          )}
          {tool === 'floor' && (
            <section className="world-paint__group">
              <h4>Floor</h4>
              <select className="world-plain-select" aria-label="The floor to give" value={floorKind} onChange={(e) => setFloorKind(e.target.value as F.FloorKind)}>
                {F.FLOOR_KINDS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <p className="t-footnote">Click the rooms to give it to.</p>
            </section>
          )}

          {p && room && (
            <section className="world-paint__group" aria-label="The chosen room">
              <h4>{F.roomName(room)}</h4>
              <Kept value={room.name ?? ''} label="The room’s name" placeholder={F.roomKindOf(room.kind).name} onSave={(name) => set({ rooms: p.rooms.map((r) => (r.id === room.id ? (name ? { ...r, name } : (({ name: _n, ...rest }) => rest)(r)) : r)) })} />
              <select className="world-plain-select" aria-label="The room’s kind" value={room.kind} onChange={(e) => set({ rooms: p.rooms.map((r) => (r.id === room.id ? { ...r, kind: e.target.value as F.RoomKind } : r)) })}>
                {F.ROOM_KINDS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select className="world-plain-select" aria-label="The room’s floor" value={room.floor} onChange={(e) => set({ rooms: p.rooms.map((r) => (r.id === room.id ? { ...r, floor: e.target.value as F.FloorKind } : r)) })}>
                {F.FLOOR_KINDS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <p className="t-footnote">About {Math.round(F.roomAreaM2(room.points))} m².</p>
              <button type="button" className="btn-modern-ghost" onClick={removeSelected}>
                <Trash2 size={13} /> Take the room away
              </button>
            </section>
          )}
          {p && wall && (
            <section className="world-paint__group" aria-label="The chosen wall">
              <h4>A wall, {(F.wallLength(wall) / F.PX_PER_M).toFixed(1)} m</h4>
              <select className="world-plain-select" aria-label="The wall’s material" value={wall.material} onChange={(e) => set({ walls: p.walls.map((w) => (w.id === wall.id ? { ...w, material: e.target.value as F.WallMaterial } : w)) })}>
                {F.WALL_MATERIALS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <label className="world-site__check">
                <input type="checkbox" checked={wall.thick} onChange={() => set({ walls: p.walls.map((w) => (w.id === wall.id ? { ...w, thick: !w.thick } : w)) })} /> Thick (an outside wall)
              </label>
              <p className="t-footnote">Drag its ends to move it; walls that meet it there go with it.</p>
              <button type="button" className="btn-modern-ghost" onClick={removeSelected}>
                <Trash2 size={13} /> Take the wall away
              </button>
            </section>
          )}
          {p && opening && (
            <section className="world-paint__group" aria-label="The chosen opening">
              <h4>{F.openingKindOf(opening.kind).name}</h4>
              <select className="world-plain-select" aria-label="Kind of opening" value={opening.kind} onChange={(e) => set({ openings: p.openings.map((o) => (o.id === opening.id ? { ...o, kind: e.target.value as F.OpeningKind } : o)) })}>
                {F.OPENING_KINDS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <label className="world-paint__row">
                <span>Width</span>
                <input type="range" min={5} max={40} value={Math.round(opening.width * 10)} aria-label="How wide it is" onChange={(e) => set({ openings: p.openings.map((o) => (o.id === opening.id ? { ...o, width: Number(e.target.value) / 10 } : o)) })} />
                <output>{opening.width.toFixed(1)} m</output>
              </label>
              <label className="world-paint__row">
                <span>Along</span>
                <input type="range" min={0} max={1000} value={Math.round(opening.t * 1000)} aria-label="Where along the wall" onChange={(e) => set({ openings: p.openings.map((o) => (o.id === opening.id ? { ...o, t: Number(e.target.value) / 1000 } : o)) })} />
              </label>
              {opening.kind !== 'window' && (
                <label className="world-site__check">
                  <input type="checkbox" checked={!!opening.flip} onChange={() => set({ openings: p.openings.map((o) => (o.id === opening.id ? (o.flip ? (({ flip: _f, ...rest }) => rest)(o) : { ...o, flip: true }) : o)) })} /> Opens the other way
                </label>
              )}
              <button type="button" className="btn-modern-ghost" onClick={removeSelected}>
                <Trash2 size={13} /> Take it out
              </button>
            </section>
          )}

          {p && (
            <section className="world-paint__group">
              <h4>The look</h4>
              <select className="world-plain-select" aria-label="How the plan looks" value={p.style} onChange={(e) => set({ style: e.target.value as F.FloorStyle })}>
                {F.FLOOR_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select className="world-plain-select" aria-label="What’s outside" value={p.outside} onChange={(e) => set({ outside: e.target.value as F.Outside })}>
                {F.OUTSIDES.map((o) => (
                  <option key={o.id} value={o.id}>
                    Outside: {o.name}
                  </option>
                ))}
              </select>
              <select className="world-plain-select" aria-label="Rooms’ names" value={p.names} onChange={(e) => set({ names: e.target.value as F.RoomNames })}>
                {F.ROOM_NAMES.map((o) => (
                  <option key={o.id} value={o.id}>
                    Names: {o.name}
                  </option>
                ))}
              </select>
              <label className="world-site__check">
                <input type="checkbox" checked={p.grid} onChange={() => set({ grid: !p.grid })} /> A metre grid
              </label>
            </section>
          )}

          <details className="world-paint__group world-city__generate" open={!!p && !p.rooms.length}>
            <summary>
              <h4>
                <Home size={13} aria-hidden="true" /> Generate the building
              </h4>
            </summary>
            <select className="world-plain-select" aria-label="Its theme" value={choices.theme} onChange={(e) => {
              const theme = e.target.value as F.FloorTheme;
              const fits = F.BUILDING_KINDS.find((b) => b.id === choices.kind)?.themes.includes(theme as never);
              setChoices({ ...choices, theme, ...(fits ? {} : { kind: F.BUILDING_KINDS.find((b) => (b.themes as readonly string[]).includes(theme))!.id }) });
            }}>
              {F.FLOOR_THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select className="world-plain-select" aria-label="Kind of building" value={choices.kind} onChange={(e) => setChoices({ ...choices, kind: e.target.value as F.BuildingKind })}>
              {kinds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select className="world-plain-select" aria-label="Who lives there" value={choices.class} onChange={(e) => setChoices({ ...choices, class: e.target.value as F.SocialClass })}>
              {F.SOCIAL_CLASSES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}: {c.says}
                </option>
              ))}
            </select>
            <select className="world-plain-select" aria-label="How big" value={choices.size} onChange={(e) => setChoices({ ...choices, size: e.target.value as F.BuildingSize })}>
              {F.BUILDING_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <label className="world-site__check">
              <input type="checkbox" checked={choices.furnish} onChange={() => setChoices({ ...choices, furnish: !choices.furnish })} /> Furnished
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={choices.people} onChange={() => setChoices({ ...choices, people: !choices.people })} /> People in the rooms
            </label>
            <div className="world-paint__row">
              <button type="button" className="btn-modern-secondary" onClick={() => generate(seed)} title="The same seed and choices give the same building">
                Generate
              </button>
              <button type="button" className="btn-modern-primary" onClick={() => generate(newFloorSeed())}>
                Again
              </button>
              <span className="t-footnote">Seed {seed}</span>
            </div>
            <p className="t-footnote">This storey ({F.storeyName(p?.storey ?? 0).toLowerCase()}) is laid out again, with the rooms its kind of building has for who lives there; Undo brings back the last one. Saving furnishes it again; furniture you placed yourself stays.</p>
          </details>
        </aside>

        <div ref={boxRef} className="world-paint__stage" data-tool={spaceHeld ? 'pan' : tool} onContextMenu={(e) => e.preventDefault()}>
          {!p ? (
            <p className="t-subheadline">Opening the floor plan…</p>
          ) : (
            <canvas
              ref={canvasRef}
              className="world-paint__canvas world-floor__canvas"
              style={{ width: box.w, height: box.h }}
              aria-label={`${map.name}: ${p.rooms.length} rooms. The wheel zooms.`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={() => setCursor(null)}
              onDoubleClick={() => (tool === 'wall' || (tool === 'room' && roomMode === 'corners')) && finishChain()}
            />
          )}
          <div className="world-paint__zoom glass" role="group" aria-label="Zoom">
            <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomAt(box.w / 2, box.h / 2, 1 / 1.4)}>
              <Minus size={13} />
            </button>
            <output>{Math.round(((view?.k ?? 1) / (fitK() || 1)) * 100)}%</output>
            <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomAt(box.w / 2, box.h / 2, 1.4)}>
              <Plus size={13} />
            </button>
            <button type="button" className="icon-btn" aria-label="Fit the plan" title="Fit" onClick={fit}>
              <Maximize size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="world-paint__foot">
        <span className="t-footnote world-city__counts">
          <Home size={12} aria-hidden="true" /> {p ? `${F.storeyName(p.storey)} · ${p.rooms.length} rooms, about ${area} m² · ${p.walls.length} walls · ${doors} doors · ${windows} windows.` : ''} Furniture is arranged on the map (Assets).
        </span>
        {problem && <span className="world-problem">{problem}</span>}
        <button type="button" className="btn-modern-ghost" disabled={saving} onClick={() => void leave()}>
          <X size={13} /> Leave
        </button>
        <button type="button" className="btn-modern-primary" disabled={saving || !p} onClick={() => void save()}>
          <Check size={13} /> {saving ? 'Drawing the plan…' : 'Save the plan'}
        </button>
      </div>
    </div>
  );
};

/** A text box saved when it's left or Enter is pressed. */
const Kept: React.FC<{ value: string; label: string; placeholder?: string; onSave: (v: string) => void }> = ({ value, label, placeholder, onSave }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <input className="crm-input" aria-label={label} value={draft} placeholder={placeholder} maxLength={80} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onSave(draft.trim())} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
};
