import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brush, Check, Dices, Eraser, Globe, Hand, Lasso, Maximize, Minus, Mountain, PaintBucket, Pentagon, Pipette, Plus, Redo2, Scissors, Spline, Trash2, Undo2, X } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import * as M from '../../lib/worlds/maps';
import * as P from '../../lib/worlds/paint';
import { drawLines, pngToGrid, renderPainted, terrainCanvas, type PaintScene } from '../../lib/worlds/paintRender';
import { savePainting } from '../../lib/worlds/paintSave';
import { DEFAULT_LAND, generateLand, LAND_KINDS, type LandChoices } from '../../lib/worlds/paintGen';
import { worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { MapStage } from './MapStage';
import { FloorStage, floorOpened, floorOpensNow } from './FloorStage';
import { CityStage, cityOpened, cityOpensNow } from './CityStage';
import { SkyStage, skyOpened, skyOpensNow } from './SkyStage';

/**
 * Painting a map. On a stage that zooms and pans:
 * terrain painted with a brush the author controls (size, a crisp or ragged edge, strength), filled like a bucket or
 * inside a lasso or polygon, picked from the map; heights raised, lowered, smoothed and flattened for relief shading
 * and contours; what surrounds the land chosen; lines of every kind drawn, then shaped point by point, split, styled
 * or partly taken away. While painting the stage shows the cells; a moment after, the map as it will look. Save
 * renders the picture at full size and keeps it as the map's picture, so pins, regions, labels and measuring carry on
 * (they stay where they are: the picture's size doesn't change).
 */

type Tool = 'brush' | 'fill' | 'lasso' | 'polygon' | 'pick' | 'height' | 'line' | 'shape' | 'erase-line' | 'pan';
type Settings = Pick<PaintScene, 'around' | 'roughness' | 'relief' | 'contours' | 'peaks' | 'ripples' | 'ownColor'>;
type Snapshot = { grid: Uint8Array; heights: Uint8Array; lines: P.PaintLine[]; settings: Settings };
type View = { k: number; tx: number; ty: number };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const PAINT_NOW = 'liferos.worlds.paint-now';
const PREVIEW_SIDE = 2400;
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'brush', label: 'Brush', key: 'B', icon: <Brush size={14} />, hint: 'Paint terrain, land or the surroundings' },
  { id: 'fill', label: 'Fill', key: 'G', icon: <PaintBucket size={14} />, hint: 'Fill an area of one terrain' },
  { id: 'lasso', label: 'Lasso', key: 'L', icon: <Lasso size={14} />, hint: 'Draw round an area to fill it' },
  { id: 'polygon', label: 'Polygon', key: 'P', icon: <Pentagon size={14} />, hint: 'Click corners, then Enter or click the first one, to fill it' },
  { id: 'pick', label: 'Pick', key: 'I', icon: <Pipette size={14} />, hint: 'Take the terrain under the pointer' },
  { id: 'height', label: 'Heights', key: 'E', icon: <Mountain size={14} />, hint: 'Raise, lower, smooth or flatten the land' },
  { id: 'line', label: 'Line', key: 'R', icon: <Spline size={14} />, hint: 'Draw a river, road, path, sea route, wall, border or cliff' },
  { id: 'shape', label: 'Shape', key: 'V', icon: <Spline size={14} style={{ transform: 'scaleX(-1)' }} />, hint: 'Select a line: drag its points, double-click to add one, Delete to take one out' },
  { id: 'erase-line', label: 'Erase lines', key: 'X', icon: <Eraser size={14} />, hint: 'Take away the parts of lines under the brush' },
  { id: 'pan', label: 'Move', key: 'H', icon: <Hand size={14} />, hint: 'Move round the map (or hold Space)' },
];

export { newPaintedMap, savePainting, sceneOf } from '../../lib/worlds/paintSave';

/** Sets a new painted map to open in painting (used by New map → Paint it yourself). */
export const paintNext = (mapId: string) => sessionStorage.setItem(PAINT_NOW, mapId);

/** A map on its stage, or being painted. */
export const MapOrPaint: React.FC<{ ow: OpenWorld; map: M.WorldMap }> = ({ ow, map }) => {
  const [painting, setPainting] = useState(() => !!map.painted && ow.canEdit && sessionStorage.getItem(PAINT_NOW) === map.id);
  const [building, setBuilding] = useState(() => !!map.city && ow.canEdit && cityOpensNow(map.id));
  const [skying, setSkying] = useState(() => !!map.sky && ow.canEdit && skyOpensNow(map.id));
  const [flooring, setFlooring] = useState(() => !!map.floor && ow.canEdit && floorOpensNow(map.id));
  useEffect(() => {
    if (sessionStorage.getItem(PAINT_NOW) === map.id) sessionStorage.removeItem(PAINT_NOW);
    cityOpened(map.id);
    skyOpened(map.id);
    floorOpened(map.id);
  }, [map.id]);
  if (painting && map.painted) return <PaintStage map={map} painted={map.painted} onDone={() => setPainting(false)} />;
  if (building && map.city) return <CityStage map={map} genre={ow.world.genre} onDone={() => setBuilding(false)} />;
  if (skying && map.sky) return <SkyStage map={map} sky={map.sky} onDone={() => setSkying(false)} />;
  if (flooring && map.floor) return <FloorStage map={map} genre={ow.world.genre} onDone={() => setFlooring(false)} />;
  return <MapStage ow={ow} map={map} onPaint={map.painted && ow.canEdit ? () => setPainting(true) : undefined} onCity={map.city && ow.canEdit ? () => setBuilding(true) : undefined} onSky={map.sky && ow.canEdit ? () => setSkying(true) : undefined} onFloor={map.floor && ow.canEdit ? () => setFlooring(true) : undefined} />;
};

/** Whether a painting has no land yet. */
const landShareZero = (g: Uint8Array | null) => !!g && P.landShare(g) === 0;

export const PaintStage: React.FC<{ map: M.WorldMap; painted: P.PaintedMap; onDone: () => void }> = ({ map, painted, onDone }) => {
  const { cols, rows } = painted;
  const W = cols * P.CELL;
  const H = rows * P.CELL;
  const grid = useRef<Uint8Array | null>(null);
  const heights = useRef<Uint8Array | null>(null);
  const [lines, setLinesState] = useState<P.PaintLine[]>(painted.lines);
  const linesRef = useRef(lines);
  const setLines = (next: P.PaintLine[]) => {
    linesRef.current = next;
    setLinesState(next);
  };
  const [settings, setSettingsState] = useState<Settings>({ around: painted.around, roughness: painted.roughness, relief: painted.relief, contours: painted.contours, peaks: painted.peaks, ...(painted.ripples ? { ripples: true } : {}), ...(painted.ownColor ? { ownColor: painted.ownColor } : {}) });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [loaded, setLoaded] = useState(false);
  const [tool, setTool] = useState<Tool>('brush');
  const [paint, setPaint] = useState<P.BrushTool>('land');
  const [heightTool, setHeightTool] = useState<P.HeightTool>('raise');
  const [size, setSize] = useState(8);
  const [edge, setEdge] = useState<'hard' | 'ragged'>('ragged');
  const [strength, setStrength] = useState(1);
  const [lineKind, setLineKind] = useState<P.LineKind>('river');
  const [selected, setSelected] = useState<{ id: string; point: number | null } | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [land, setLand] = useState(0);
  const [turn, setTurn] = useState(0);
  const [view, setViewState] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  const setView = (v: View) => {
    viewRef.current = v;
    setViewState(v);
  };
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [shape, setShape] = useState<[number, number][]>([]);
  const history = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] });
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const pretty = useRef<{ canvas: HTMLCanvasElement; fresh: boolean } | null>(null);
  const flat = useRef<HTMLCanvasElement | null>(null);
  const prettyTimer = useRef(0);
  const stroke = useRef<{ last: [number, number]; mode: 'paint' | 'height' | 'line' | 'lasso' | 'erase' | 'pan' | 'point'; points?: [number, number][]; level?: number; from?: { x: number; y: number; tx: number; ty: number } } | null>(null);
  const [drawing, setDrawing] = useState<[number, number][] | null>(null);
  const seed = painted.seed;
  const wrap = painted.wrap === true;
  const [landGen, setLandChoices] = useState<LandChoices>(() => ({ ...DEFAULT_LAND, seed: painted.seed, iceCaps: wrap }));

  // ---- Loading ----
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const url = await worldFileUrl(map.worldId, painted.gridFile);
        const got = url ? await pngToGrid(url, cols, rows) : { grid: P.blankGrid(cols, rows), heights: P.blankHeights(cols, rows) };
        grid.current = got.grid;
        heights.current = got.heights;
        land0.current = got.grid;
        if (!url) setProblem('The painting’s cells couldn’t be had here, so it starts empty. Saving replaces the picture.');
      } catch (e) {
        grid.current = P.blankGrid(cols, rows);
        heights.current = P.blankHeights(cols, rows);
        setProblem(errorText(e));
      }
      if (!live) return;
      setLand(P.landShare(grid.current!));
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
  }, [map.worldId, painted.gridFile, cols, rows]);

  const scene = useCallback((): PaintScene => ({ grid: grid.current!, heights: heights.current!, cols, rows, lines: linesRef.current, seed, ...settingsRef.current, ...(wrap ? { wrap: true } : {}) }), [cols, rows, seed, wrap]);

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
  }, [loaded]);
  const fit = useCallback(() => {
    if (!box.w) return;
    const k = Math.min((box.w - 32) / W, (box.h - 32) / H);
    setView({ k, tx: (box.w - W * k) / 2, ty: (box.h - H * k) / 2 });
  }, [box.w, box.h, W, H]);
  useEffect(() => {
    if (box.w && !viewRef.current) fit();
  }, [box.w, fit]);
  const minK = () => Math.min((box.w - 32) / W, (box.h - 32) / H) * 0.5;
  const MAX_K = 10;
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const v = viewRef.current;
    if (!v) return;
    const k = Math.min(MAX_K, Math.max(minK(), v.k * factor));
    const px = (sx - v.tx) / v.k;
    const py = (sy - v.ty) / v.k;
    setView({ k, tx: sx - px * k, ty: sy - py * k });
  };

  // ---- Drawing the stage ----
  const draw = useCallback(() => {
    const c = canvasRef.current;
    const v = viewRef.current;
    if (!c || !v || !grid.current) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) {
      c.width = Math.round(box.w * dpr);
      c.height = Math.round(box.h * dpr);
    }
    const x = c.getContext('2d');
    if (!x) return;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, box.w, box.h);
    x.save();
    x.translate(v.tx, v.ty);
    x.scale(v.k, v.k);
    const p = pretty.current;
    // A planet goes on round past its edges, a little faded.
    const copies = wrap ? [-W, 0, W] : [0];
    for (const ox of copies) {
      x.save();
      x.translate(ox, 0);
      if (ox) x.globalAlpha = 0.55;
      if (p?.fresh) {
        x.imageSmoothingEnabled = true;
        x.imageSmoothingQuality = 'high';
        x.drawImage(p.canvas, 0, 0, W, H);
      } else {
        flat.current ??= terrainCanvas({ grid: grid.current, cols, rows, ownColor: settingsRef.current.ownColor }, true, P.aroundOf(settingsRef.current.around).light);
        x.imageSmoothingEnabled = false;
        x.drawImage(flat.current, 0, 0, W, H);
        drawLines(x, linesRef.current, 1, P.CELL);
      }
      x.restore();
    }
    // The line being drawn, the selected line's points, and a shape in progress.
    const px = 1 / v.k;
    if (stroke.current?.mode === 'line' && stroke.current.points) {
      x.strokeStyle = P.lineKindOf(lineKind).color;
      x.lineWidth = Math.max(2 * px, P.lineKindOf(lineKind).width);
      x.lineCap = 'round';
      x.beginPath();
      stroke.current.points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.stroke();
    }
    const sel = selected && linesRef.current.find((l) => l.id === selected.id);
    if (sel) {
      x.strokeStyle = 'rgba(80,140,255,0.9)';
      x.lineWidth = 2 * px;
      x.setLineDash([5 * px, 4 * px]);
      x.beginPath();
      sel.points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.stroke();
      x.setLineDash([]);
      sel.points.forEach(([a, b], i) => {
        x.beginPath();
        x.arc(a, b, (i === selected?.point ? 6 : 4) * px, 0, Math.PI * 2);
        x.fillStyle = i === selected?.point ? '#508cff' : '#ffffff';
        x.fill();
        x.strokeStyle = '#2a5fd0';
        x.lineWidth = 1.5 * px;
        x.stroke();
      });
    }
    const outline = drawing ?? (shape.length ? shape : null);
    if (outline?.length) {
      x.strokeStyle = 'rgba(255,255,255,0.95)';
      x.lineWidth = 2 * px;
      x.setLineDash([6 * px, 4 * px]);
      x.beginPath();
      outline.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      if (tool === 'polygon' && cursor) {
        const v2 = viewRef.current!;
        x.lineTo((cursor.x - v2.tx) / v2.k, (cursor.y - v2.ty) / v2.k);
      }
      x.stroke();
      x.setLineDash([]);
      for (const [a, b] of tool === 'polygon' ? outline : []) {
        x.beginPath();
        x.arc(a, b, 4 * px, 0, Math.PI * 2);
        x.fillStyle = '#ffffff';
        x.fill();
      }
    }
    x.restore();
  }, [box.w, box.h, W, H, cols, rows, lineKind, selected, drawing, shape, tool, cursor]);

  const frame = useRef(0);
  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => schedule(), [schedule, view, turn, lines, settings, loaded]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** The map as it will look, a moment after painting stops. */
  const renderSoon = useCallback(() => {
    if (pretty.current) pretty.current.fresh = false;
    window.clearTimeout(prettyTimer.current);
    prettyTimer.current = window.setTimeout(() => {
      if (!grid.current || stroke.current) return renderSoon();
      try {
        pretty.current = { canvas: renderPainted(scene(), Math.min(1, PREVIEW_SIDE / Math.max(W, H))), fresh: true };
      } catch (e) {
        setProblem(errorText(e));
      }
      schedule();
    }, 350);
  }, [scene, W, H, schedule]);
  /** The cells changed: the quick view is made again, and the finished look a moment later. */
  const cellsChanged = () => {
    flat.current = null;
    renderSoon();
    schedule();
  };
  useEffect(() => {
    if (!loaded) return;
    flat.current = null;
    renderSoon();
  }, [loaded, settings, lines, renderSoon]);
  useEffect(() => () => window.clearTimeout(prettyTimer.current), []);

  // ---- Undo ----
  const snapshot = (): Snapshot => ({ grid: grid.current!.slice(), heights: heights.current!.slice(), lines: linesRef.current, settings: settingsRef.current });
  const remember = () => {
    history.current.past.push(snapshot());
    if (history.current.past.length > 40) history.current.past.shift();
    history.current.future = [];
    setChanged(true);
  };
  const restore = (s: Snapshot) => {
    grid.current = s.grid;
    heights.current = s.heights;
    setLines(s.lines);
    setSettingsState(s.settings);
    settingsRef.current = s.settings;
    setSelected(null);
    setLand(P.landShare(s.grid));
    setTurn((n) => n + 1);
    cellsChanged();
  };
  const undo = () => {
    const s = history.current.past.pop();
    if (!s) return;
    history.current.future.push(snapshot());
    restore(s);
  };
  const redo = () => {
    const s = history.current.future.pop();
    if (!s) return;
    history.current.past.push(snapshot());
    restore(s);
  };
  const setSettings = (patch: Partial<Settings>) => {
    remember();
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    cellsChanged();
  };
  const changeLine = (id: string, change: (l: P.PaintLine) => P.PaintLine | null, keep = true) => {
    if (keep) remember();
    const next: P.PaintLine[] = [];
    for (const l of linesRef.current) {
      if (l.id !== id) next.push(l);
      else {
        const c = change(l);
        if (c) next.push(c);
      }
    }
    setLines(next);
  };

  // ---- Generating the land ----
  const land0 = useRef<Uint8Array | null>(null);
  const makeLand = (choices: LandChoices) => {
    if (!grid.current || !heights.current) return;
    remember();
    const g = generateLand(cols, rows, wrap, choices);
    grid.current.set(g.grid);
    heights.current.set(g.heights);
    setLines([...linesRef.current.filter((l) => l.kind !== 'river'), ...g.rivers].slice(0, P.PAINT_LIMITS.lines));
    setLand(P.landShare(grid.current));
    setTurn((n) => n + 1);
    cellsChanged();
  };

  // ---- Finishing a shape ----
  const fillShape = (points: [number, number][]) => {
    if (points.length < 3 || !grid.current) return;
    remember();
    P.fillPolygon(grid.current, cols, rows, points.map(([a, b]) => [a / P.CELL, b / P.CELL] as [number, number]), paint);
    setLand(P.landShare(grid.current));
    setShape([]);
    cellsChanged();
  };

  // ---- Keys ----
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (e.key === '[') return setSize((s) => Math.max(1, s - (s > 10 ? 2 : 1)));
      if (e.key === ']') return setSize((s) => Math.min(60, s + (s >= 10 ? 2 : 1)));
      if (e.key === 'Escape') {
        if (shape.length) return setShape([]);
        return setSelected(null);
      }
      if (e.key === 'Enter' && tool === 'polygon' && shape.length >= 3) return fillShape(shape);
      if ((e.key === 'Backspace' || e.key === 'Delete') && tool === 'polygon' && shape.length) return setShape((s) => s.slice(0, -1));
      if ((e.key === 'Backspace' || e.key === 'Delete') && selected) {
        e.preventDefault();
        if (selected.point !== null) changeLine(selected.id, (l) => P.removePoint(l, selected.point!));
        else changeLine(selected.id, () => null);
        setSelected(null);
        return;
      }
      if (k === 'f') return fit();
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) setTool(t.id);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  // ---- The pointer ----
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toPicture = (s: { x: number; y: number }): [number, number] => {
    const v = viewRef.current!;
    return [(s.x - v.tx) / v.k, (s.y - v.ty) / v.k];
  };
  const brushOptions = (): P.BrushOptions => ({ edge, strength, seed, wrap });
  const radiusPx = size * P.CELL;
  const near = () => 10 / (viewRef.current?.k ?? 1);

  const onDown = (e: React.PointerEvent) => {
    if (!loaded || saving || !viewRef.current) return;
    const s = local(e);
    const at = toPicture(s);
    const cell: [number, number] = [at[0] / P.CELL, at[1] / P.CELL];
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      stroke.current = { last: at, mode: 'pan', from: { x: s.x, y: s.y, tx: viewRef.current.tx, ty: viewRef.current.ty } };
      return;
    }
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    switch (tool) {
      case 'brush': {
        remember();
        P.brushStroke(grid.current!, cols, rows, cell, cell, size, paint, brushOptions());
        stroke.current = { last: cell, mode: 'paint' };
        cellsChanged();
        return;
      }
      case 'height': {
        remember();
        const level = heights.current![Math.min(rows - 1, Math.max(0, Math.floor(cell[1]))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(cell[0])))]!;
        P.heightBrush(heights.current!, cols, rows, cell[0], cell[1], size, heightTool, strength, level, wrap);
        stroke.current = { last: cell, mode: 'height', level };
        renderSoon();
        return;
      }
      case 'fill': {
        remember();
        if (P.fillArea(grid.current!, cols, rows, wrap ? ((Math.floor(cell[0]) % cols) + cols) % cols : cell[0], cell[1], paint, wrap)) {
          setLand(P.landShare(grid.current!));
          cellsChanged();
        } else history.current.past.pop();
        return;
      }
      case 'pick': {
        const id = P.terrainAt(grid.current!, cols, rows, cell[0], cell[1]);
        if (id) {
          setPaint(id === 'sea' ? 'sea' : id);
          setTool('brush');
        }
        return;
      }
      case 'lasso':
        stroke.current = { last: at, mode: 'lasso', points: [at] };
        setDrawing([at]);
        return;
      case 'polygon': {
        if (shape.length >= 3 && Math.hypot(at[0] - shape[0]![0], at[1] - shape[0]![1]) < near()) return fillShape(shape);
        setShape((p) => [...p, at]);
        return;
      }
      case 'line':
        stroke.current = { last: at, mode: 'line', points: [at] };
        schedule();
        return;
      case 'erase-line':
        remember();
        setLines(P.eraseLines(linesRef.current, at[0], at[1], radiusPx));
        stroke.current = { last: at, mode: 'erase' };
        return;
      case 'shape': {
        const sel = selected && linesRef.current.find((l) => l.id === selected.id);
        if (sel) {
          const pi = P.nearestPoint(sel, at[0], at[1], near());
          if (pi >= 0) {
            remember();
            setSelected({ id: sel.id, point: pi });
            stroke.current = { last: at, mode: 'point' };
            return;
          }
        }
        const li = P.nearestLine(linesRef.current, at[0], at[1], near());
        setSelected(li >= 0 ? { id: linesRef.current[li]!.id, point: null } : null);
        return;
      }
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const s = local(e);
    setCursor(s);
    const st = stroke.current;
    if (!st) return;
    const at = toPicture(s);
    const cell: [number, number] = [at[0] / P.CELL, at[1] / P.CELL];
    if (st.mode === 'pan' && st.from) {
      setView({ k: viewRef.current!.k, tx: st.from.tx + (s.x - st.from.x), ty: st.from.ty + (s.y - st.from.y) });
      return;
    }
    if (st.mode === 'paint') {
      if (P.brushStroke(grid.current!, cols, rows, st.last, cell, size, paint, brushOptions())) cellsChanged();
      st.last = cell;
      return;
    }
    if (st.mode === 'height') {
      const d = Math.hypot(cell[0] - st.last[0], cell[1] - st.last[1]);
      if (d < Math.max(0.5, size / 3)) return;
      P.heightBrush(heights.current!, cols, rows, cell[0], cell[1], size, heightTool, strength, st.level, wrap);
      st.last = cell;
      renderSoon();
      return;
    }
    if (st.mode === 'line' || st.mode === 'lasso') {
      st.points!.push(at);
      if (st.mode === 'lasso') setDrawing([...st.points!]);
      schedule();
      return;
    }
    if (st.mode === 'erase') {
      setLines(P.eraseLines(linesRef.current, at[0], at[1], radiusPx));
      return;
    }
    if (st.mode === 'point' && selected?.point !== null && selected) {
      changeLine(selected.id, (l) => P.movePoint(l, selected.point!, at), false);
    }
  };

  const onUp = () => {
    const st = stroke.current;
    stroke.current = null;
    if (!st) return;
    if (st.mode === 'paint') setLand(P.landShare(grid.current!));
    if (st.mode === 'lasso') {
      setDrawing(null);
      fillShape(P.thinLine(st.points!, 4));
    }
    if (st.mode === 'line') {
      const points = P.thinLine(st.points!.map(([a, b]) => [Math.round(a), Math.round(b)] as [number, number]), 8);
      if (points.length >= 2 && Math.hypot(points[points.length - 1]![0] - points[0]![0], points[points.length - 1]![1] - points[0]![1]) > 6) {
        remember();
        const kind = P.lineKindOf(lineKind);
        const line: P.PaintLine = { id: P.lineId(), kind: kind.id, points, width: kind.width };
        setLines([...linesRef.current, line]);
        setSelected({ id: line.id, point: null });
      }
      schedule();
    }
    if (st.mode === 'height' || st.mode === 'paint' || st.mode === 'point') renderSoon();
  };

  const onDouble = (e: React.MouseEvent) => {
    if (tool === 'polygon' && shape.length >= 3) return fillShape(shape);
    if (tool !== 'shape' || !selected) return;
    const at = toPicture(local(e));
    const sel = linesRef.current.find((l) => l.id === selected.id);
    if (!sel) return;
    remember();
    const added = P.insertPoint(sel, at[0], at[1]);
    changeLine(sel.id, () => added.line, false);
    setSelected({ id: sel.id, point: added.index });
  };

  // The wheel zooms towards the pointer (it needs a listener that may prevent scrolling).
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = local(e);
      zoomAt(s.x, s.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  });

  // ---- Saving and leaving ----
  const save = async () => {
    if (!grid.current) return;
    setSaving(true);
    setProblem('');
    try {
      await savePainting(map, scene());
      onDone();
    } catch (e) {
      setProblem(errorText(e));
      setSaving(false);
    }
  };
  const leave = async () => {
    if (changed && !(await confirmAction({ title: 'Leave without saving?', description: 'What you painted since you last saved goes; the map stays as it was.', confirmLabel: 'Leave without saving' }))) return;
    onDone();
  };

  const selectedLine = selected ? lines.find((l) => l.id === selected.id) : undefined;
  const k = view?.k ?? 1;
  const usesBrush = tool === 'brush' || tool === 'height' || tool === 'erase-line';
  const usesPaint = tool === 'brush' || tool === 'fill' || tool === 'lasso' || tool === 'polygon';
  const around = P.aroundOf(settings.around);
  const swatch = (color: string) => <span className="world-paint__dot" style={{ background: color }} aria-hidden="true" />;

  return (
    <div className="world-paint" aria-label={`Painting ${map.name}`}>
      <div className="world-paint__bar glass" role="toolbar" aria-label="Painting tools">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="world-paint__tool" data-on={tool === t.id ? '' : undefined} aria-pressed={tool === t.id} title={`${t.hint} (${t.key})`} onClick={() => setTool(t.id)}>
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
        <aside className="world-paint__side" aria-label="Painting options">
          {usesPaint && (
            <section className="world-paint__group">
              <h4>Paint with</h4>
              <div className="world-paint__swatches" role="radiogroup" aria-label="Paint with">
                <button type="button" role="radio" aria-checked={paint === 'land'} className="world-paint__swatch" data-on={paint === 'land' ? '' : undefined} title="Land: raises grassland out of the surroundings, leaves painted land alone" onClick={() => setPaint('land')}>
                  {swatch(P.TERRAINS[1]!.color)} Land
                </button>
                <button type="button" role="radio" aria-checked={paint === 'sea'} className="world-paint__swatch" data-on={paint === 'sea' ? '' : undefined} title={`${around.name}: takes the land away`} onClick={() => setPaint('sea')}>
                  {swatch(around.light)} {around.name.replace(/ \(.*\)$/, '')}
                </button>
              </div>
              {P.TERRAIN_GROUPS.map((g) => (
                <div key={g.id} className="world-paint__terrains">
                  <span className="t-footnote">{g.name}</span>
                  <div className="world-paint__swatches" role="radiogroup" aria-label={g.name}>
                    {P.TERRAINS.filter((t) => t.group === g.id).map((t) => (
                      <button key={t.id} type="button" role="radio" aria-checked={paint === t.id} className="world-paint__swatch" data-on={paint === t.id ? '' : undefined} title={`${t.name}: paints land only`} onClick={() => setPaint(t.id)}>
                        {swatch(t.id === 'own' && settings.ownColor ? settings.ownColor : t.color)} {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {paint === 'own' && (
                <label className="world-paint__row">
                  <span>Your colour</span>
                  <input type="color" value={settings.ownColor ?? P.TERRAINS[P.OWN]!.color} aria-label="Your own terrain’s colour" onChange={(e) => setSettings({ ownColor: e.target.value })} />
                </label>
              )}
            </section>
          )}

          {tool === 'height' && (
            <section className="world-paint__group">
              <h4>Heights</h4>
              <SegmentedControl ariaLabel="What the brush does to the heights" size="small" value={heightTool} onChange={setHeightTool} options={[{ value: 'raise', label: 'Raise' }, { value: 'lower', label: 'Lower' }, { value: 'smooth', label: 'Smooth' }, { value: 'flatten', label: 'Flatten' }]} />
              <p className="t-footnote">Heights shade the land as if lit from the north-west. Flatten levels the ground to where the stroke began.</p>
            </section>
          )}

          {(tool === 'line' || (tool === 'shape' && selectedLine)) && (
            <section className="world-paint__group">
              <h4>{selectedLine ? 'This line' : 'Draw a'}</h4>
              <select
                className="world-plain-select"
                aria-label="Kind of line"
                value={selectedLine?.kind ?? lineKind}
                onChange={(e) => {
                  const kind = e.target.value as P.LineKind;
                  if (selectedLine) changeLine(selectedLine.id, (l) => ({ ...l, kind, width: P.lineKindOf(kind).width }));
                  else setLineKind(kind);
                }}
              >
                {P.LINE_KINDS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {selectedLine && (
                <>
                  <label className="world-paint__row">
                    <span>Colour</span>
                    <input type="color" aria-label="The line’s colour" value={selectedLine.color ?? P.lineKindOf(selectedLine.kind).color} onChange={(e) => changeLine(selectedLine.id, (l) => ({ ...l, color: e.target.value }))} />
                  </label>
                  <label className="world-paint__row">
                    <span>Width</span>
                    <input type="range" min={1} max={40} value={selectedLine.width} aria-label="The line’s width" onChange={(e) => changeLine(selectedLine.id, (l) => ({ ...l, width: Number(e.target.value) }), false)} />
                  </label>
                  <SegmentedControl
                    ariaLabel="The line’s dash"
                    size="small"
                    value={selectedLine.dash ?? P.lineKindOf(selectedLine.kind).dash}
                    onChange={(dash) => changeLine(selectedLine.id, (l) => ({ ...l, dash }))}
                    options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashes' }, { value: 'dotted', label: 'Dots' }, { value: 'dashdot', label: 'Dash-dot' }]}
                  />
                  <div className="world-paint__row">
                    <button
                      type="button"
                      className="btn-modern-ghost"
                      disabled={selected?.point === null || selected?.point === undefined}
                      title="Split the line in two at the selected point"
                      onClick={() => {
                        const parts = selected?.point != null ? P.splitLine(selectedLine, selected.point) : null;
                        if (!parts) return;
                        remember();
                        setLines(linesRef.current.flatMap((l) => (l.id === selectedLine.id ? parts : [l])));
                        setSelected({ id: parts[1].id, point: null });
                      }}
                    >
                      <Scissors size={13} /> Split here
                    </button>
                    <button
                      type="button"
                      className="btn-modern-ghost"
                      onClick={() => {
                        changeLine(selectedLine.id, () => null);
                        setSelected(null);
                      }}
                    >
                      <Trash2 size={13} /> Delete the line
                    </button>
                  </div>
                  <p className="t-footnote">Drag a point to move it, double-click the line to add one, Delete to take the selected point out.</p>
                </>
              )}
            </section>
          )}
          {tool === 'shape' && !selectedLine && <p className="t-footnote world-paint__group">Click a line to shape it.</p>}
          {tool === 'polygon' && <p className="t-footnote world-paint__group">Click the corners; click the first one, double-click or press Enter to fill it. Backspace takes the last corner back, Escape lets it go.</p>}

          {usesBrush && (
            <section className="world-paint__group">
              <h4>Brush</h4>
              <label className="world-paint__row">
                <span>Size</span>
                <input type="range" min={1} max={60} value={size} aria-label="Brush size" onChange={(e) => setSize(Number(e.target.value))} />
                <output>{size}</output>
              </label>
              {tool === 'brush' && <SegmentedControl ariaLabel="The brush’s edge" size="small" value={edge} onChange={setEdge} options={[{ value: 'hard', label: 'Crisp edge' }, { value: 'ragged', label: 'Ragged edge' }]} />}
              {(tool === 'brush' || tool === 'height') && (
                <label className="world-paint__row">
                  <span>Strength</span>
                  <input type="range" min={5} max={100} value={Math.round(strength * 100)} aria-label="Brush strength" onChange={(e) => setStrength(Number(e.target.value) / 100)} />
                  <output>{Math.round(strength * 100)}%</output>
                </label>
              )}
              <p className="t-footnote">[ and ] change the size.{tool === 'brush' ? ' Less strength leaves a speckled mix with what’s there.' : ''}</p>
            </section>
          )}

          <details className="world-paint__group world-city__generate" open={landShareZero(land0.current)}>
            <summary>
              <h4>
                <Globe size={13} aria-hidden="true" /> Generate the land
              </h4>
            </summary>
            <label className="world-paint__row">
              <span>Kind</span>
              <select className="world-plain-select" aria-label="Kind of land" value={landGen.kind} onChange={(e) => setLandChoices({ ...landGen, kind: e.target.value as LandChoices['kind'] })}>
                {LAND_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="world-paint__row">
              <span>Sea</span>
              <input type="range" min={15} max={90} value={Math.round(landGen.sea * 100)} aria-label="How much is sea" onChange={(e) => setLandChoices({ ...landGen, sea: Number(e.target.value) / 100 })} />
              <output>{Math.round(landGen.sea * 100)}%</output>
            </label>
            <label className="world-paint__row">
              <span>Rugged</span>
              <input type="range" min={0} max={100} value={Math.round(landGen.rugged * 100)} aria-label="How rugged" onChange={(e) => setLandChoices({ ...landGen, rugged: Number(e.target.value) / 100 })} />
            </label>
            <label className="world-paint__row">
              <span>Cold – hot</span>
              <input type="range" min={-100} max={100} value={Math.round(landGen.warmth * 100)} aria-label="How warm" onChange={(e) => setLandChoices({ ...landGen, warmth: Number(e.target.value) / 100 })} />
            </label>
            <label className="world-paint__row">
              <span>Dry – wet</span>
              <input type="range" min={0} max={100} value={Math.round(landGen.wet * 100)} aria-label="How wet" onChange={(e) => setLandChoices({ ...landGen, wet: Number(e.target.value) / 100 })} />
            </label>
            <label className="world-paint__row">
              <span>Rivers</span>
              <input type="range" min={0} max={100} value={Math.round(landGen.rivers * 100)} aria-label="How many rivers" onChange={(e) => setLandChoices({ ...landGen, rivers: Number(e.target.value) / 100 })} />
            </label>
            {wrap && (
              <label className="world-site__check">
                <input type="checkbox" checked={landGen.iceCaps} onChange={() => setLandChoices({ ...landGen, iceCaps: !landGen.iceCaps })} /> Ice caps at the poles
              </label>
            )}
            <div className="world-paint__row">
              <button type="button" className="btn-modern-secondary" onClick={() => makeLand(landGen)} title="The same seed and choices give the same land">
                Generate
              </button>
              <button type="button" className="btn-modern-primary" onClick={() => { const next = { ...landGen, seed: Math.floor(Math.random() * 999_999) + 1 }; setLandChoices(next); makeLand(next); }}>
                <Dices size={13} /> Again
              </button>
              <span className="t-footnote">Seed {landGen.seed}</span>
            </div>
            <p className="t-footnote">Land, heights, terrains by height, warmth and wetness{wrap ? ' (colder towards the poles)' : ''}, and rivers running to the sea. It replaces the painting’s land and rivers (Undo brings them back); roads and other lines stay. Then paint over it as you like.</p>
          </details>

          <section className="world-paint__group">
            <h4>The map</h4>
            <label className="world-paint__row">
              <span>Around the land</span>
              <select className="world-plain-select" aria-label="What surrounds the land" value={settings.around} onChange={(e) => setSettings({ around: e.target.value })}>
                {P.AROUNDS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="t-footnote">The coastline</span>
            <SegmentedControl ariaLabel="The coastline" size="small" value={settings.roughness} onChange={(roughness) => setSettings({ roughness })} options={[{ value: 'smooth', label: 'Smooth' }, { value: 'natural', label: 'Natural' }, { value: 'jagged', label: 'Jagged' }]} />
            <label className="world-site__check">
              <input type="checkbox" checked={settings.relief} onChange={() => setSettings({ relief: !settings.relief })} /> Shade the heights
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={settings.contours} onChange={() => setSettings({ contours: !settings.contours })} /> Contour lines
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={settings.peaks} onChange={() => setSettings({ peaks: !settings.peaks })} /> Mountains where the land is high
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={!!settings.ripples} onChange={() => setSettings({ ripples: !settings.ripples })} /> Ripple lines along the coast
            </label>
          </section>
        </aside>

        <div
          ref={boxRef}
          className="world-paint__stage"
          data-tool={spaceHeld ? 'pan' : tool}
          onContextMenu={(e) => e.preventDefault()}
        >
          {!loaded ? (
            <p className="t-subheadline">Opening the painting…</p>
          ) : (
            <canvas
              ref={canvasRef}
              className="world-paint__canvas"
              style={{ width: box.w, height: box.h }}
              aria-label={`${map.name}: ${Math.round(land * 100)}% land. Paint with the pointer; the wheel zooms.`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={() => setCursor(null)}
              onDoubleClick={onDouble}
            />
          )}
          {cursor && usesBrush && !spaceHeld && (
            <span className="world-paint__cursor" data-ragged={tool === 'brush' && edge === 'ragged' ? '' : undefined} style={{ left: cursor.x, top: cursor.y, width: radiusPx * 2 * k, height: radiusPx * 2 * k }} aria-hidden="true" />
          )}
          <div className="world-paint__zoom glass" role="group" aria-label="Zoom">
            <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomAt(box.w / 2, box.h / 2, 1 / 1.4)}>
              <Minus size={13} />
            </button>
            <output>{Math.round((k / Math.min((box.w - 32) / W, (box.h - 32) / H || 1)) * 100)}%</output>
            <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomAt(box.w / 2, box.h / 2, 1.4)}>
              <Plus size={13} />
            </button>
            <button type="button" className="icon-btn" aria-label="Fit the map" title="Fit (F)" onClick={fit}>
              <Maximize size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="world-paint__foot">
        <span className="t-footnote">
          <Mountain size={12} aria-hidden="true" /> {Math.round(land * 100)}% land · {lines.length} {lines.length === 1 ? 'line' : 'lines'} · around it: {around.name.toLowerCase()}. Pins, regions and labels stay where they are.
        </span>
        {problem && <span className="world-problem">{problem}</span>}
        <button type="button" className="btn-modern-ghost" disabled={saving} onClick={() => void leave()}>
          <X size={13} /> Leave
        </button>
        <button type="button" className="btn-modern-primary" disabled={saving || !loaded} onClick={() => void save()}>
          <Check size={13} /> {saving ? 'Drawing the map…' : 'Save the map'}
        </button>
      </div>
    </div>
  );
};
