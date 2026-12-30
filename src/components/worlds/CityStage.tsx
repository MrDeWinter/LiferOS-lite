import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Castle, Check, Dices, Hand, Home, Landmark, LayoutGrid, Maximize, Minus, MousePointer2, Plus, Redo2, Route, Search, Shapes, Trash2, Trees, Undo2, Waves, X } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import * as M from '../../lib/worlds/maps';
import * as C from '../../lib/worlds/city';
import * as G from '../../lib/worlds/cityGeom';
import { divideBlock, generateCity, newSeed } from '../../lib/worlds/cityGen';
import { drawCity, landmarkImages } from '../../lib/worlds/cityRender';
import { planOf, saveCity } from '../../lib/worlds/citySave';
import { assetById, findAssets, ownAssetsKnown, setOfGenre, type AssetGroup, type AssetSet } from '../../lib/worlds/mapAssets';
import { paintMask, rasterRing, traceGridFor, traceMask } from '../../lib/worlds/regionTrace';
import { assetTile, GenreSelect } from './MapDecor';

/**
 * Building a city map. Generate a city from a few choices and a seed (Again
 * gives another from the same choices), or build one from nothing; then every part is the author's: streets of three
 * kinds and country roads, walls with towers and gates, rivers, canals, lakes and the sea, blocks divided into
 * buildings, buildings stamped or drawn, landmarks from LiferOS's assets, districts drawn round with their kind (which
 * colours and names them), squares, parks, fields and woods. Select a part to name it, change its kind, move it or its
 * corners, or take it away; Shift-drag selects many buildings. Drawn in ink, colour or blueprint. Save draws the map's
 * picture from the plan, so pins, regions, labels, measuring and journeys carry on.
 */

type Tool = 'select' | 'street' | 'wall' | 'water' | 'block' | 'building' | 'landmark' | 'district' | 'area' | 'pan';
type View = { k: number; tx: number; ty: number };
type P2 = G.P2;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const CITY_NOW = 'liferos.worlds.city-now';
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: <MousePointer2 size={14} />, hint: 'Choose a part to change, move or take away; Shift-drag to choose many buildings' },
  { id: 'street', label: 'Street', key: 'S', icon: <Route size={14} />, hint: 'Draw a street, an alley or a road: click along it, double-click or Enter to finish' },
  { id: 'wall', label: 'Wall', key: 'W', icon: <Castle size={14} />, hint: 'Draw a wall (click the first corner again to close it), or put a gate in one' },
  { id: 'water', label: 'Water', key: 'R', icon: <Waves size={14} />, hint: 'Draw a river or canal, or round a lake or the sea' },
  { id: 'block', label: 'Block', key: 'K', icon: <LayoutGrid size={14} />, hint: 'Draw round a block; it can be filled with buildings' },
  { id: 'building', label: 'Building', key: 'B', icon: <Home size={14} />, hint: 'Stamp a building, or draw its outline' },
  { id: 'landmark', label: 'Landmark', key: 'L', icon: <Landmark size={14} />, hint: 'Put down a landmark: a castle, a temple, a well…' },
  { id: 'district', label: 'District', key: 'D', icon: <Shapes size={14} />, hint: 'Draw round a district and say what kind it is' },
  { id: 'area', label: 'Square or park', key: 'Q', icon: <Trees size={14} />, hint: 'Draw a square, park, graveyard, field or woods' },
  { id: 'pan', label: 'Move', key: 'H', icon: <Hand size={14} />, hint: 'Move round the city (or hold Space)' },
];

/** Opens a new city map in the city editor (New map → Build a city). */
export const cityNext = (mapId: string) => sessionStorage.setItem(CITY_NOW, mapId);
export const cityOpensNow = (mapId: string) => sessionStorage.getItem(CITY_NOW) === mapId;
export const cityOpened = (mapId: string) => {
  if (sessionStorage.getItem(CITY_NOW) === mapId) sessionStorage.removeItem(CITY_NOW);
};

const SIDE_NAMES: Record<C.Side, string> = { north: 'North', east: 'East', south: 'South', west: 'West' };

export const CityStage: React.FC<{ map: M.WorldMap; genre?: string; onDone: () => void }> = ({ map, genre, onDone }) => {
  const [plan, setPlanState] = useState<C.CityPlan | null>(null);
  const planRef = useRef<C.CityPlan | null>(null);
  const setPlan = (p: C.CityPlan) => {
    planRef.current = p;
    setPlanState(p);
  };
  const [tool, setTool] = useState<Tool>('select');
  const [sel, setSel] = useState<C.CityRef[]>([]);
  const [handle, setHandle] = useState<number | null>(null);
  const [shape, setShape] = useState<P2[]>([]);
  const [streetKind, setStreetKind] = useState<C.StreetKind>('side');
  const [wallMode, setWallMode] = useState<'wall' | 'gate'>('wall');
  const [waterKind, setWaterKind] = useState<C.CityWaterKind>('river');
  const [riverM, setRiverM] = useState(24);
  const [fillBlock, setFillBlock] = useState(true);
  const [lotM, setLotM] = useState(16);
  const [buildMode, setBuildMode] = useState<'stamp' | 'draw'>('stamp');
  const [buildW, setBuildW] = useState(14);
  const [buildD, setBuildD] = useState(10);
  const [buildTurn, setBuildTurn] = useState(0);
  const [asset, setAsset] = useState('castle');
  const [assetM, setAssetM] = useState(40);
  const [assetQ, setAssetQ] = useState('');
  const [assetGroup, setAssetGroup] = useState<AssetGroup | null>('settlements');
  const [districtKind, setDistrictKind] = useState<C.DistrictKind>('homes');
  // The district brush: painted round, traced into the district's outline, kept off the others.
  const [districtMode, setDistrictMode] = useState<'draw' | 'brush'>('draw');
  const [brushM, setBrushM] = useState(40);
  const [brushErase, setBrushErase] = useState(false);
  const brushPts = useRef<P2[] | null>(null);
  const [areaKind, setAreaKind] = useState<C.CityAreaKind>('square');
  const [choices, setChoices] = useState<C.CityChoices>(() => C.choicesForGenre(genre));
  const [assetSet, setAssetSet] = useState<AssetSet | 'all'>(() => setOfGenre(genre) ?? 'all');
  const [seedText, setSeedText] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [, setTurn] = useState(0);
  const [view, setViewState] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  const setView = (v: View) => {
    viewRef.current = v;
    setViewState(v);
  };
  const [cursor, setCursor] = useState<P2 | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [box, setBoxSize] = useState({ w: 0, h: 0 });
  const [boxSel, setBoxSel] = useState<[P2, P2] | null>(null);
  const history = useRef<{ past: C.CityPlan[]; future: C.CityPlan[] }>({ past: [], future: [] });
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ mode: 'pan' | 'move' | 'handle' | 'box' | 'brush'; from: P2; screen?: { x: number; y: number; tx: number; ty: number }; base?: C.CityPlan; hits?: C.CityRef[] } | null>(null);

  // ---- Opening ----
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const p = await planOf(map);
        if (!live) return;
        await landmarkImages(p);
        setPlan(p);
        if (p.choices) setChoices(p.choices);
        setSeedText(String(p.seed));
      } catch (e) {
        if (!live) return;
        setProblem(`${errorText(e)} It starts empty; saving replaces the picture.`);
        setPlan(C.emptyPlan('town', newSeed()));
      }
    })();
    return () => {
      live = false;
    };
  }, [map.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const W = plan?.width ?? C.CITY_LIMITS.width;
  const H = plan?.height ?? C.CITY_LIMITS.height;

  // ---- The stage's size and view ----
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBoxSize({ w: Math.max(100, Math.floor(r.width)), h: Math.max(80, Math.floor(r.height)) });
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
    if (box.w && !viewRef.current) fit();
  }, [box.w, fit]);
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const v = viewRef.current;
    if (!v) return;
    const k = Math.min(12, Math.max(fitK() * 0.5, v.k * factor));
    const px = (sx - v.tx) / v.k;
    const py = (sy - v.ty) / v.k;
    setView({ k, tx: sx - px * k, ty: sy - py * k });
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
    x.clearRect(0, 0, c.width, c.height);
    drawCity(x, p, { k: v.k * dpr, tx: v.tx * dpr, ty: v.ty * dpr, width: c.width, height: c.height });
    // What's chosen, its corners, the shape being drawn, the box being dragged.
    x.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.tx * dpr, v.ty * dpr);
    const px = 1 / v.k;
    x.lineJoin = 'round';
    for (const ref of sel) {
      const part = C.partOf(p, ref) as unknown as { points?: P2[]; x?: number; y?: number; size?: number; closed?: boolean } | undefined;
      if (!part) continue;
      x.strokeStyle = 'rgba(80,140,255,0.95)';
      x.lineWidth = 2.4 * px;
      x.setLineDash([6 * px, 4 * px]);
      x.beginPath();
      if (part.points) {
        const closed = ref.in !== 'streets' && !(ref.in === 'water' && part.points && ['river', 'canal'].includes((part as { kind?: string }).kind ?? '')) && !(ref.in === 'walls' && !part.closed);
        part.points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
        if (closed) x.closePath();
      } else if (part.x !== undefined) {
        const s = (part.size ?? 40) / 2;
        x.rect(part.x - s, part.y! - s, s * 2, s * 2);
      }
      x.stroke();
      x.setLineDash([]);
      if (sel.length === 1 && part.points && part.points.length <= 400 && cornersOn(part.points)) {
        part.points.forEach(([a, b], i) => {
          x.beginPath();
          x.arc(a, b, (i === handle ? 6 : 4) * px, 0, Math.PI * 2);
          x.fillStyle = i === handle ? '#508cff' : '#ffffff';
          x.fill();
          x.strokeStyle = '#2a5fd0';
          x.lineWidth = 1.5 * px;
          x.stroke();
        });
      }
    }
    if (shape.length) {
      x.strokeStyle = 'rgba(255,255,255,0.95)';
      x.lineWidth = 2 * px;
      x.setLineDash([6 * px, 4 * px]);
      x.beginPath();
      shape.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      if (cursor) x.lineTo(cursor[0], cursor[1]);
      x.stroke();
      x.strokeStyle = 'rgba(20,30,60,0.6)';
      x.setLineDash([6 * px, 4 * px]);
      x.lineDashOffset = 6 * px;
      x.stroke();
      x.setLineDash([]);
      x.lineDashOffset = 0;
      for (const [a, b] of shape) {
        x.beginPath();
        x.arc(a, b, 4 * px, 0, Math.PI * 2);
        x.fillStyle = '#ffffff';
        x.fill();
      }
    }
    // The district brush's stroke as it's painted, and its size at the pointer.
    if (tool === 'district' && districtMode === 'brush') {
      const r = C.pixels(brushM, p);
      const tint = brushErase ? 'rgba(220,60,60,0.35)' : `${C.districtKindOf(districtKind).color}66`;
      const pts = brushPts.current;
      if (pts?.length) {
        x.strokeStyle = tint;
        x.lineWidth = r * 2;
        x.lineCap = 'round';
        x.lineJoin = 'round';
        x.beginPath();
        pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
        if (pts.length === 1) x.lineTo(pts[0]![0] + 0.01, pts[0]![1]);
        x.stroke();
        x.lineCap = 'butt';
      }
      if (cursor) {
        x.beginPath();
        x.arc(cursor[0], cursor[1], r, 0, Math.PI * 2);
        x.strokeStyle = 'rgba(255,255,255,0.9)';
        x.lineWidth = 1.5 * px;
        x.stroke();
      }
    }
    if (tool === 'building' && buildMode === 'stamp' && cursor) {
      const r = G.rectAt(cursor[0], cursor[1], C.pixels(buildW, p), C.pixels(buildD, p), buildTurn);
      x.fillStyle = 'rgba(80,140,255,0.3)';
      x.beginPath();
      r.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.closePath();
      x.fill();
    }
    if (boxSel) {
      const [a, b] = boxSel;
      x.fillStyle = 'rgba(80,140,255,0.12)';
      x.strokeStyle = 'rgba(80,140,255,0.9)';
      x.lineWidth = 1.5 * px;
      x.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
      x.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    }
  }, [box.w, box.h, sel, handle, shape, cursor, tool, buildMode, buildW, buildD, buildTurn, boxSel, districtMode, brushM, brushErase, districtKind]);
  const frame = useRef(0);
  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => schedule(), [schedule, view, plan]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // ---- Changing the plan, with undo ----
  const remember = () => {
    if (!planRef.current) return;
    history.current.past.push(planRef.current);
    if (history.current.past.length > 40) history.current.past.shift();
    history.current.future = [];
    setChanged(true);
  };
  const change = (next: C.CityPlan, keep = true) => {
    if (keep) remember();
    setPlan(next);
    if (next.landmarks.length) void landmarkImages(next).then(schedule);
  };
  const undo = () => {
    const p = history.current.past.pop();
    if (!p || !planRef.current) return;
    history.current.future.push(planRef.current);
    setPlan(p);
    setSel([]);
    setHandle(null);
    setTurn((n) => n + 1);
  };
  const redo = () => {
    const p = history.current.future.pop();
    if (!p || !planRef.current) return;
    history.current.past.push(planRef.current);
    setPlan(p);
    setSel([]);
    setTurn((n) => n + 1);
  };
  const setPart = (ref: C.CityRef, patch: Record<string, unknown> | null, keep = true) => {
    const p = planRef.current;
    if (!p) return;
    change(C.withPart(p, ref, ((x: Record<string, unknown>) => (patch === null ? null : { ...x, ...patch })) as never), keep);
  };
  const removeSelected = () => {
    const p = planRef.current;
    if (!p || !sel.length) return;
    change(C.withoutParts(p, sel));
    setSel([]);
    setHandle(null);
  };

  // ---- Generating ----
  const generate = async (again: boolean) => {
    const seed = again ? newSeed() : Math.max(1, Math.round(Number(seedText) || newSeed()));
    const next = generateCity(choices, seed);
    await landmarkImages(next);
    change(next);
    setSeedText(String(seed));
    setSel([]);
    setHandle(null);
  };

  // ---- Finishing what's drawn ----
  const px = (m: number) => (planRef.current ? C.pixels(m, planRef.current) : m);
  const nearTol = () => 10 / (viewRef.current?.k ?? 1);
  /** Corners are shown and grabbed only when the part is big enough on screen to tell them from the part itself. */
  const cornersOn = (points: P2[] | undefined) => {
    if (!points) return false;
    const b = G.bboxOf(points);
    return Math.max(b.x1 - b.x0, b.y1 - b.y0) * (viewRef.current?.k ?? 1) > 44;
  };
  const blockedByWater = (p: C.CityPlan) => (q: P2) => p.water.some((w) => (w.kind === 'river' || w.kind === 'canal' ? G.distToPolyline(q, w.points) < (w.width ?? 20) / 2 + 1 : G.pointInPolygon(q, w.points)));
  const finish = (points: P2[], closeIt: boolean) => {
    const p = planRef.current;
    if (!p) return;
    const pts = G.roundPoints(points.filter((q, i) => i === 0 || G.dist(q, points[i - 1]!) > 0.5));
    const line = tool === 'street' || (tool === 'wall' && !closeIt) || (tool === 'water' && (waterKind === 'river' || waterKind === 'canal'));
    if (pts.length < (line ? 2 : 3)) return setShape([]);
    let next = p;
    let made: C.CityRef | null = null;
    if (tool === 'street') {
      const s: C.CityStreet = { id: C.cityPartId('s'), kind: streetKind, points: pts };
      next = { ...p, streets: [...p.streets, s] };
      made = { in: 'streets', id: s.id };
    } else if (tool === 'wall') {
      const w: C.CityWall = { id: C.cityPartId('m'), points: pts, closed: closeIt && pts.length >= 3, towers: true, gates: [] };
      next = { ...p, walls: [...p.walls, w] };
      made = { in: 'walls', id: w.id };
    } else if (tool === 'water') {
      const w: C.CityWater = { id: C.cityPartId('w'), kind: waterKind, points: pts, ...(line ? { width: G.r1(px(riverM)) } : {}) };
      next = { ...p, water: [...p.water, w] };
      made = { in: 'water', id: w.id };
    } else if (tool === 'block') {
      const b: C.CityBlock = { id: C.cityPartId('k'), points: pts };
      const houses = fillBlock ? divideBlock(pts, { lot: px(lotM), keep: 0.9, seed: Math.floor(Math.random() * 1e9), blocked: blockedByWater(p) }, () => C.cityPartId('b')) : [];
      next = { ...p, blocks: [...p.blocks, b], buildings: [...p.buildings, ...houses].slice(0, C.CITY_LIMITS.buildings) };
      made = { in: 'blocks', id: b.id };
    } else if (tool === 'building') {
      const b: C.CityBuilding = { id: C.cityPartId('b'), points: pts };
      next = { ...p, buildings: [...p.buildings, b].slice(0, C.CITY_LIMITS.buildings) };
      made = { in: 'buildings', id: b.id };
    } else if (tool === 'district') {
      const same = p.districts.filter((d) => d.kind === districtKind).length;
      const d: C.CityDistrict = { id: C.cityPartId('d'), kind: districtKind, name: `${C.districtKindOf(districtKind).name}${same ? ` ${same + 1}` : ''}`, points: pts };
      next = { ...p, districts: [...p.districts, d] };
      made = { in: 'districts', id: d.id };
    } else if (tool === 'area') {
      const a: C.CityArea = { id: C.cityPartId('a'), kind: areaKind, points: pts, ...(areaKind === 'field' ? { turn: Math.round(Math.random() * 180 - 90) } : {}) };
      next = { ...p, areas: [...p.areas, a] };
      made = { in: 'areas', id: a.id };
    }
    change(next);
    setShape([]);
    if (made) setSel([made]);
  };
  const polygonTool = () => tool === 'block' || tool === 'district' || tool === 'area' || (tool === 'building' && buildMode === 'draw') || (tool === 'water' && (waterKind === 'lake' || waterKind === 'sea'));
  const lineTool = () => tool === 'street' || (tool === 'wall' && wallMode === 'wall') || (tool === 'water' && (waterKind === 'river' || waterKind === 'canal'));
  const finishShape = () => {
    if (lineTool()) finish(shape, false);
    else if (polygonTool()) finish(shape, true);
  };

  // ---- What's under the pointer ----
  const hitsAt = (p: C.CityPlan, at: P2): C.CityRef[] => {
    const tol = nearTol();
    const out: C.CityRef[] = [];
    for (let i = p.landmarks.length - 1; i >= 0; i -= 1) {
      const l = p.landmarks[i]!;
      if (Math.abs(at[0] - l.x) < l.size / 2 && Math.abs(at[1] - l.y) < l.size / 2) out.push({ in: 'landmarks', id: l.id });
    }
    const b = buildingAt(at);
    if (b) out.push({ in: 'buildings', id: b.id });
    for (const w of p.walls) if (G.distToPolyline(at, w.closed ? [...w.points, w.points[0]!] : w.points) < Math.max(3, px(4.5)) / 2 + tol) out.push({ in: 'walls', id: w.id });
    for (const s of p.streets) if (G.distToPolyline(at, s.points) < C.streetWidth(s.kind, p) / 2 + tol) out.push({ in: 'streets', id: s.id });
    for (const w of p.water) if ((w.kind === 'river' || w.kind === 'canal') && G.distToPolyline(at, w.points) < (w.width ?? 20) / 2 + tol) out.push({ in: 'water', id: w.id });
    for (const a of p.areas) if ((a.kind === 'square' || a.kind === 'park' || a.kind === 'graveyard') && G.pointInPolygon(at, a.points)) out.push({ in: 'areas', id: a.id });
    for (const k of p.blocks) if (G.pointInPolygon(at, k.points)) out.push({ in: 'blocks', id: k.id });
    for (let i = p.districts.length - 1; i >= 0; i -= 1) if (G.pointInPolygon(at, p.districts[i]!.points)) out.push({ in: 'districts', id: p.districts[i]!.id });
    for (const a of p.areas) if ((a.kind === 'field' || a.kind === 'meadow' || a.kind === 'woods') && G.pointInPolygon(at, a.points)) out.push({ in: 'areas', id: a.id });
    for (const w of p.water) if ((w.kind === 'sea' || w.kind === 'lake') && G.pointInPolygon(at, w.points)) out.push({ in: 'water', id: w.id });
    return out;
  };
  const buildingAt = useMemo(() => (plan ? C.buildingIndex(plan) : () => undefined), [plan?.buildings]); // eslint-disable-line react-hooks/exhaustive-deps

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
      if (e.key === 'Escape') {
        if (shape.length) return setShape([]);
        setHandle(null);
        return setSel([]);
      }
      if (e.key === 'Enter' && shape.length) return finishShape();
      if ((e.key === 'Backspace' || e.key === 'Delete') && shape.length) return setShape((s) => s.slice(0, -1));
      if ((e.key === 'Backspace' || e.key === 'Delete') && sel.length) {
        e.preventDefault();
        const p = planRef.current!;
        const part = sel.length === 1 ? (C.partOf(p, sel[0]!) as unknown as { points?: P2[]; closed?: boolean } | undefined) : undefined;
        if (handle !== null && part?.points) {
          const least = sel[0]!.in === 'streets' || (sel[0]!.in === 'walls' && !part.closed) || (sel[0]!.in === 'water' && ['river', 'canal'].includes((part as { kind?: string }).kind ?? '')) ? 2 : 3;
          if (part.points.length > least) {
            setPart(sel[0]!, { points: part.points.filter((_, i) => i !== handle) });
            setHandle(null);
            return;
          }
        }
        return removeSelected();
      }
      if (k === 'f') return fit();
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) {
        setShape([]);
        setTool(t.id);
      }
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
  const toPicture = (s: { x: number; y: number }): P2 => {
    const v = viewRef.current!;
    return [(s.x - v.tx) / v.k, (s.y - v.ty) / v.k];
  };

  const onDown = (e: React.PointerEvent) => {
    const p = planRef.current;
    if (!p || saving || !viewRef.current) return;
    const s = local(e);
    const at = toPicture(s);
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { mode: 'pan', from: at, screen: { x: s.x, y: s.y, tx: viewRef.current.tx, ty: viewRef.current.ty } };
      return;
    }
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'select') {
      // A corner of the chosen part.
      if (sel.length === 1) {
        const part = C.partOf(p, sel[0]!) as unknown as { points?: P2[] } | undefined;
        const i = part?.points && cornersOn(part.points) ? part.points.findIndex((q) => G.dist(q, at) < nearTol()) : -1;
        if (i >= 0) {
          setHandle(i);
          drag.current = { mode: 'handle', from: at, base: p };
          return;
        }
      }
      if (e.shiftKey) {
        drag.current = { mode: 'box', from: at };
        setBoxSel([at, at]);
        return;
      }
      const hits = hitsAt(p, at);
      setHandle(null);
      // Pressing what's chosen moves it (all of what's chosen); a click on it without moving goes down to what's under it.
      if (hits.some((h) => sel.some((r) => r.in === h.in && r.id === h.id))) {
        drag.current = { mode: 'move', from: at, base: p, hits };
        return;
      }
      const hit = hits[0];
      if (!hit) return setSel([]);
      setSel([hit]);
      drag.current = { mode: 'move', from: at, base: p };
      return;
    }
    if (tool === 'district' && districtMode === 'brush') {
      brushPts.current = [at];
      drag.current = { mode: 'brush', from: at };
      schedule();
      return;
    }
    if (tool === 'landmark') {
      const l: C.CityLandmark = { id: C.cityPartId('l'), asset, x: G.r1(at[0]), y: G.r1(at[1]), size: G.r1(Math.max(12, px(assetM))) };
      change({ ...p, landmarks: [...p.landmarks, l] });
      setSel([{ in: 'landmarks', id: l.id }]);
      return;
    }
    if (tool === 'building' && buildMode === 'stamp') {
      const b: C.CityBuilding = { id: C.cityPartId('b'), points: G.roundPoints(G.rectAt(at[0], at[1], px(buildW), px(buildD), buildTurn)) };
      change({ ...p, buildings: [...p.buildings, b] });
      setSel([{ in: 'buildings', id: b.id }]);
      return;
    }
    if (tool === 'wall' && wallMode === 'gate') {
      let best: { w: C.CityWall; at: P2; d: number } | null = null;
      for (const w of p.walls) {
        const n = G.nearestOnPolyline(at, w.closed ? [...w.points, w.points[0]!] : w.points);
        if (!best || n.d < best.d) best = { w, at: n.at, d: n.d };
      }
      if (!best || best.d > nearTol() * 3) return setProblem('Click on a wall to put a gate in it.');
      setProblem('');
      setPart({ in: 'walls', id: best.w.id }, { gates: [...best.w.gates, G.roundPoints([best.at])[0]!] });
      return;
    }
    if (lineTool() || polygonTool()) {
      // Clicking the first corner again closes a shape (a wall becomes a ring).
      if (shape.length >= 3 && G.dist(at, shape[0]!) < nearTol() && (polygonTool() || tool === 'wall')) return finish(shape, true);
      setShape((sh) => [...sh, at]);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const s = local(e);
    if (!viewRef.current) return;
    const at = toPicture(s);
    setCursor(at);
    const d = drag.current;
    if (!d) {
      if (shape.length || (tool === 'building' && buildMode === 'stamp')) schedule();
      return;
    }
    const p = planRef.current!;
    if (d.mode === 'pan' && d.screen) {
      setView({ k: viewRef.current.k, tx: d.screen.tx + (s.x - d.screen.x), ty: d.screen.ty + (s.y - d.screen.y) });
      return;
    }
    if (d.mode === 'box') {
      setBoxSel([d.from, at]);
      return;
    }
    if (d.mode === 'brush') {
      const pts = brushPts.current;
      if (pts && G.dist(pts[pts.length - 1]!, at) > Math.max(1, C.pixels(brushM, p) / 4)) pts.push(at);
      schedule();
      return;
    }
    if (d.mode === 'move' && d.base) {
      const dx = at[0] - d.from[0];
      const dy = at[1] - d.from[1];
      if (Math.hypot(dx, dy) < 0.5) return;
      let next = d.base;
      for (const ref of sel) next = C.withPart(next, ref, ((x: never) => C.movedPart(x, dx, dy)) as never);
      setPlan(next);
      return;
    }
    if (d.mode === 'handle' && d.base && handle !== null && sel.length === 1) {
      setPlan(C.withPart(d.base, sel[0]!, ((x: { points: P2[] }) => ({ ...x, points: x.points.map((q, i) => (i === handle ? G.roundPoints([at])[0]! : q)) })) as never));
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === 'brush') {
      const pts = brushPts.current;
      brushPts.current = null;
      if (pts) paintDistrict(pts);
      schedule();
      return;
    }
    if (d.mode === 'move' && d.hits && planRef.current === d.base && sel.length === 1) {
      const i = d.hits.findIndex((h) => h.in === sel[0]!.in && h.id === sel[0]!.id);
      const next = d.hits[(i + 1) % d.hits.length];
      if (next) setSel([next]);
      return;
    }
    if ((d.mode === 'move' || d.mode === 'handle') && d.base && planRef.current !== d.base) {
      history.current.past.push(d.base);
      if (history.current.past.length > 40) history.current.past.shift();
      history.current.future = [];
      setChanged(true);
    }
    if (d.mode === 'box' && boxSel && planRef.current) {
      const [a, b] = boxSel;
      const refs = C.partsInBox(planRef.current, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
      setSel(refs);
      setBoxSel(null);
    }
  };

  /**
   * A brush stroke made into a district: with a district chosen it grows that one (or, with Take away, takes from it);
   * otherwise it makes a new one of the kind picked. Kept off the other districts, so they meet edge to edge.
   */
  const paintDistrict = (stroke: P2[]) => {
    const p = planRef.current;
    if (!p) return;
    const g = traceGridFor(p.width, p.height, 640);
    const chosen = sel.length === 1 && sel[0]!.in === 'districts' ? p.districts.find((x) => x.id === sel[0]!.id) : undefined;
    const xy = (pts: P2[]) => pts.map(([x, y]) => ({ x, y }));
    const mask = chosen ? rasterRing(xy(chosen.points), g) : new Uint8Array(g.cols * g.rows);
    paintMask([{ points: xy(stroke), radius: Math.max(2, C.pixels(brushM, p)), erase: brushErase && !!chosen }], g, mask);
    for (const o of p.districts) if (o.id !== chosen?.id) rasterRing(xy(o.points), g, mask, 0);
    const ring = traceMask(mask, g, 1.2);
    if (!ring || ring.length < 3) {
      if (chosen) {
        change({ ...p, districts: p.districts.filter((x) => x.id !== chosen.id) });
        setSel([]);
      } else setProblem('Paint a little more: that was too small, or all of it was in other districts.');
      return;
    }
    const points = G.roundPoints(ring.map((q) => [q.x, q.y] as P2));
    setProblem('');
    if (chosen) {
      change({ ...p, districts: p.districts.map((x) => (x.id === chosen.id ? { ...x, points } : x)) });
      return;
    }
    const same = p.districts.filter((x) => x.kind === districtKind).length;
    const made: C.CityDistrict = { id: C.cityPartId('d'), kind: districtKind, name: `${C.districtKindOf(districtKind).name}${same ? ` ${same + 1}` : ''}`, points };
    change({ ...p, districts: [...p.districts, made] });
    setSel([{ in: 'districts', id: made.id }]);
  };

  const onDouble = (e: React.MouseEvent) => {
    if (shape.length) {
      // The double-click's second click added a corner where the first did.
      const sh = shape.length >= 2 && G.dist(shape[shape.length - 1]!, shape[shape.length - 2]!) < nearTol() ? shape.slice(0, -1) : shape;
      if (lineTool()) finish(sh, false);
      else if (polygonTool()) finish(sh, true);
      return;
    }
    if (tool !== 'select' || sel.length !== 1 || !planRef.current) return;
    const at = toPicture(local(e));
    const part = C.partOf(planRef.current, sel[0]!) as unknown as { points?: P2[]; closed?: boolean } | undefined;
    if (!part?.points) return;
    const line = sel[0]!.in === 'streets' || (sel[0]!.in === 'water' && ['river', 'canal'].includes((part as { kind?: string }).kind ?? '')) || (sel[0]!.in === 'walls' && !part.closed);
    const near = G.nearestOnPolyline(at, line ? part.points : [...part.points, part.points[0]!]);
    if (near.d > nearTol() * 2) return;
    const points = [...part.points.slice(0, near.seg + 1), G.roundPoints([near.at])[0]!, ...part.points.slice(near.seg + 1)];
    setPart(sel[0]!, { points });
    setHandle(near.seg + 1);
  };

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
    if (!planRef.current) return;
    setSaving(true);
    setProblem('');
    try {
      await saveCity(map, planRef.current);
      onDone();
    } catch (e) {
      setProblem(errorText(e));
      setSaving(false);
    }
  };
  const leave = async () => {
    if (changed && !(await confirmAction({ title: 'Leave without saving?', description: 'What you changed in the city since you last saved goes; the map stays as it was.', confirmLabel: 'Leave without saving' }))) return;
    onDone();
  };

  const k = view?.k ?? 1;
  // A city's landmarks: LiferOS's assets and, since Stage 22, the author's own.
  const found = useMemo(() => findAssets(assetQ, assetQ ? null : assetGroup, assetSet === 'all' ? null : assetSet, assetSet !== 'all'), [assetQ, assetGroup, assetSet]);
  const counts = plan ? C.cityCounts(plan) : null;
  const across = plan ? C.metresWords(plan.width * plan.metresPerPx) : '';
  const one = sel.length === 1 && plan ? (C.partOf(plan, sel[0]!) as unknown as Record<string, unknown> | undefined) : undefined;
  const ref = sel[0];

  return (
    <div className="world-paint world-city" aria-label={`Building ${map.name}`}>
      <div className="world-paint__bar glass" role="toolbar" aria-label="City tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="world-paint__tool"
            data-on={tool === t.id ? '' : undefined}
            aria-pressed={tool === t.id}
            title={`${t.hint} (${t.key})`}
            onClick={() => {
              setShape([]);
              setTool(t.id);
            }}
          >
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
        <aside className="world-paint__side" aria-label="City options">
          {tool === 'street' && (
            <section className="world-paint__group">
              <h4>Draw a</h4>
              <select className="world-plain-select" aria-label="Kind of street" value={streetKind} onChange={(e) => setStreetKind(e.target.value as C.StreetKind)}>
                {C.STREET_KINDS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <p className="t-footnote">Click along it; double-click or press Enter to finish. Backspace takes the last point back, Escape lets it go. A street over water is a bridge.</p>
            </section>
          )}
          {tool === 'wall' && (
            <section className="world-paint__group">
              <h4>Walls</h4>
              <SegmentedControl ariaLabel="Walls or gates" size="small" value={wallMode} onChange={(v) => { setShape([]); setWallMode(v); }} options={[{ value: 'wall', label: 'Draw a wall' }, { value: 'gate', label: 'Put a gate in' }]} />
              <p className="t-footnote">{wallMode === 'wall' ? 'Click along it; click the first corner again to close it round, or double-click to leave it open. Towers go at its corners.' : 'Click on a wall to put a gate there.'}</p>
            </section>
          )}
          {tool === 'water' && (
            <section className="world-paint__group">
              <h4>Water</h4>
              <SegmentedControl ariaLabel="Kind of water" size="small" value={waterKind} onChange={(v) => { setShape([]); setWaterKind(v); }} options={C.WATER_KINDS.map((w) => ({ value: w.id, label: w.name.replace(' or pond', '') }))} />
              {(waterKind === 'river' || waterKind === 'canal') && (
                <label className="world-paint__row">
                  <span>Width</span>
                  <input type="range" min={3} max={120} value={riverM} aria-label="Its width in metres" onChange={(e) => setRiverM(Number(e.target.value))} />
                  <output>{riverM} m</output>
                </label>
              )}
              <p className="t-footnote">{waterKind === 'river' || waterKind === 'canal' ? 'Click along its course; double-click or Enter to finish.' : 'Click round its shore; click the first corner, double-click or Enter to finish.'}</p>
            </section>
          )}
          {tool === 'block' && (
            <section className="world-paint__group">
              <h4>A block</h4>
              <label className="world-site__check">
                <input type="checkbox" checked={fillBlock} onChange={() => setFillBlock((f) => !f)} /> Fill it with buildings
              </label>
              <label className="world-paint__row">
                <span>Plots</span>
                <input type="range" min={6} max={60} value={lotM} aria-label="How wide a plot is, in metres" onChange={(e) => setLotM(Number(e.target.value))} />
                <output>{lotM} m</output>
              </label>
              <p className="t-footnote">Click round it; click the first corner, double-click or Enter to finish.</p>
            </section>
          )}
          {tool === 'building' && (
            <section className="world-paint__group">
              <h4>A building</h4>
              <SegmentedControl ariaLabel="Stamp or draw" size="small" value={buildMode} onChange={(v) => { setShape([]); setBuildMode(v); }} options={[{ value: 'stamp', label: 'Stamp' }, { value: 'draw', label: 'Draw its outline' }]} />
              {buildMode === 'stamp' && (
                <>
                  <label className="world-paint__row">
                    <span>Wide</span>
                    <input type="range" min={3} max={80} value={buildW} aria-label="How wide, in metres" onChange={(e) => setBuildW(Number(e.target.value))} />
                    <output>{buildW} m</output>
                  </label>
                  <label className="world-paint__row">
                    <span>Deep</span>
                    <input type="range" min={3} max={80} value={buildD} aria-label="How deep, in metres" onChange={(e) => setBuildD(Number(e.target.value))} />
                    <output>{buildD} m</output>
                  </label>
                  <label className="world-paint__row">
                    <span>Turn</span>
                    <input type="range" min={-90} max={90} value={buildTurn} aria-label="Its turn" onChange={(e) => setBuildTurn(Number(e.target.value))} />
                    <output>{buildTurn}°</output>
                  </label>
                </>
              )}
            </section>
          )}
          {tool === 'landmark' && (
            <section className="world-paint__group">
              <h4>A landmark</h4>
              <label className="search-field world-decor__search">
                <Search size={13} aria-hidden="true" />
                <input type="search" placeholder="Castle, temple, well…" aria-label="Find a landmark" value={assetQ} onChange={(e) => setAssetQ(e.target.value)} />
              </label>
              <GenreSelect value={assetSet} genre={genre} onChange={setAssetSet} />
              {!assetQ && (
                <SegmentedControl ariaLabel="Kind of landmark" size="small" value={assetGroup ?? 'settlements'} onChange={(v) => setAssetGroup(v as AssetGroup)} options={[{ value: 'settlements', label: 'Buildings' }, { value: 'nature', label: 'Nature' }, { value: 'strange', label: 'Strange' }, { value: 'markers', label: 'Markers' }, { value: 'sea', label: 'Boats' }, ...(ownAssetsKnown().length ? [{ value: 'own', label: 'Your own' }] : [])]} />
              )}
              <div className="world-decor__grid world-city__assets" role="radiogroup" aria-label="Landmark">
                {found.slice(0, 60).map((a) => (
                  <button key={a.id} type="button" role="radio" aria-checked={asset === a.id} data-on={asset === a.id ? '' : undefined} className="world-decor__tile" title={a.name} onClick={() => setAsset(a.id)}>
                    <img src={assetTile(a.id)} alt="" width={36} height={36} draggable={false} />
                    <span>{a.name}</span>
                  </button>
                ))}
              </div>
              <label className="world-paint__row">
                <span>Size</span>
                <input type="range" min={4} max={200} value={assetM} aria-label="Its size in metres" onChange={(e) => setAssetM(Number(e.target.value))} />
                <output>{assetM} m</output>
              </label>
              <p className="t-footnote">Click the city to put {assetById(asset)?.name.toLowerCase() ?? 'it'} down.</p>
            </section>
          )}
          {tool === 'district' && (
            <section className="world-paint__group">
              <h4>A district</h4>
              <div className="world-paint__swatches" role="radiogroup" aria-label="Kind of district">
                {C.DISTRICT_KINDS.map((d) => (
                  <button key={d.id} type="button" role="radio" aria-checked={districtKind === d.id} className="world-paint__swatch" data-on={districtKind === d.id ? '' : undefined} onClick={() => setDistrictKind(d.id)}>
                    <span className="world-paint__dot" style={{ background: d.color }} aria-hidden="true" /> {d.name}
                  </button>
                ))}
              </div>
              <SegmentedControl ariaLabel="How to make it" size="small" value={districtMode} onChange={(m) => { setDistrictMode(m); setShape([]); }} options={[{ value: 'draw', label: 'Draw round it' }, { value: 'brush', label: 'Paint it' }]} />
              {districtMode === 'brush' ? (
                <>
                  <label className="world-map__field">
                    <span>Brush</span>
                    <input type="range" min={10} max={300} step={5} value={brushM} aria-label="The brush’s size, in metres" onChange={(e) => setBrushM(Number(e.target.value))} />
                    <span className="t-footnote">{brushM} m</span>
                  </label>
                  {sel.length === 1 && sel[0]!.in === 'districts' && (
                    <SegmentedControl ariaLabel="What the brush does to the chosen district" size="small" value={brushErase ? 'take' : 'add'} onChange={(v) => setBrushErase(v === 'take')} options={[{ value: 'add', label: 'Add to it' }, { value: 'take', label: 'Take away' }]} />
                  )}
                  <p className="t-footnote">
                    {sel.length === 1 && sel[0]!.in === 'districts' ? 'Painting grows the chosen district, or takes from it. Press Escape to paint a new one.' : 'Paint over the streets it covers; it stops where other districts begin. Paint again to grow it.'}
                  </p>
                </>
              ) : (
                <p className="t-footnote">Click round it; click the first corner, double-click or Enter to finish. Its kind colours its roofs in the colour look; its name goes on the map.</p>
              )}
            </section>
          )}
          {tool === 'area' && (
            <section className="world-paint__group">
              <h4>Draw a</h4>
              <SegmentedControl ariaLabel="Kind of place" size="small" value={areaKind} onChange={setAreaKind} options={C.AREA_KINDS.map((a) => ({ value: a.id, label: a.name.replace(' or green', '') }))} />
              <p className="t-footnote">Click round it; click the first corner, double-click or Enter to finish.</p>
            </section>
          )}

          {plan && tool === 'select' && sel.length > 1 && (
            <section className="world-paint__group">
              <h4>{sel.length} chosen</h4>
              <p className="t-footnote">Drag one of them to move them all.</p>
              <button type="button" className="btn-modern-ghost" onClick={removeSelected}>
                <Trash2 size={13} /> Take them away
              </button>
            </section>
          )}
          {plan && ref && one && sel.length === 1 && (
            <PartInspector
              plan={plan}
              ref_={ref}
              part={one}
              onChange={(patch, keep) => setPart(ref, patch, keep)}
              onRemove={removeSelected}
              onRefill={(lot) => {
                const pts = one.points as P2[];
                const inside = plan.buildings.filter((b) => G.pointInPolygon(G.centroid(b.points), pts)).map((b) => ({ in: 'buildings' as const, id: b.id }));
                const kept = C.withoutParts(plan, inside);
                const houses = lot ? divideBlock(pts, { lot: C.pixels(lot, plan), keep: 0.9, seed: Math.floor(Math.random() * 1e9), blocked: blockedByWater(plan) }, () => C.cityPartId('b')) : [];
                change({ ...kept, buildings: [...kept.buildings, ...houses].slice(0, C.CITY_LIMITS.buildings) });
              }}
            />
          )}
          {tool === 'select' && !sel.length && <p className="t-footnote world-paint__group">Click a part of the city to change it; click the same place again for what's under it. Shift-drag chooses many buildings and landmarks. Double-click a chosen line or outline to add a corner; Delete takes the chosen corner or part away.</p>}

          {plan && (
            <section className="world-paint__group">
              <h4>The city</h4>
              <SegmentedControl ariaLabel="The city’s look" size="small" value={plan.style} onChange={(style) => change({ ...plan, style })} options={C.CITY_STYLES.map((s) => ({ value: s.id, label: s.name }))} />
              <label className="world-site__check">
                <input type="checkbox" checked={plan.showDistrictNames} onChange={() => change({ ...plan, showDistrictNames: !plan.showDistrictNames })} /> Districts’ names
              </label>
              <label className="world-site__check">
                <input type="checkbox" checked={plan.showStreetNames} onChange={() => change({ ...plan, showStreetNames: !plan.showStreetNames })} /> Streets’ names
              </label>
            </section>
          )}

          <details className="world-paint__group world-city__generate" open={!!plan && C.isEmptyPlan(plan)}>
            <summary>
              <h4>
                <Dices size={13} aria-hidden="true" /> Generate a city
              </h4>
            </summary>
            <label className="world-paint__row">
              <span>Size</span>
              <select className="world-plain-select" aria-label="How big" value={choices.size} onChange={(e) => setChoices({ ...choices, size: e.target.value as C.CitySize })}>
                {C.CITY_SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="t-footnote">{C.citySizeOf(choices.size).says}</span>
            <label className="world-paint__row">
              <span>Water</span>
              <select className="world-plain-select" aria-label="Water" value={choices.water} onChange={(e) => setChoices({ ...choices, water: e.target.value as C.CityWaterChoice, ...(e.target.value === 'none' ? { harbour: false } : {}) })}>
                {C.CITY_WATERS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {(choices.water === 'coast' || choices.water === 'both') && (
              <label className="world-paint__row">
                <span>The sea</span>
                <select className="world-plain-select" aria-label="Which side the sea is on" value={choices.side} onChange={(e) => setChoices({ ...choices, side: e.target.value as C.Side })}>
                  {C.SIDES.map((s) => (
                    <option key={s} value={s}>
                      To the {SIDE_NAMES[s].toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="world-paint__row">
              <span>Its age</span>
              <select className="world-plain-select" aria-label="Its age" value={choices.era} onChange={(e) => setChoices({ ...choices, era: e.target.value as C.CityEra })}>
                {C.CITY_ERAS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="t-footnote">Its shape</span>
            <SegmentedControl ariaLabel="Its shape" size="small" value={choices.shape} onChange={(shape) => setChoices({ ...choices, shape })} options={C.CITY_SHAPES.map((s) => ({ value: s.id, label: s.name }))} />
            <span className="t-footnote">Its streets</span>
            <SegmentedControl ariaLabel="Its streets" size="small" value={choices.layout} onChange={(layout) => setChoices({ ...choices, layout })} options={C.CITY_LAYOUTS.map((s) => ({ value: s.id, label: s.name }))} />
            <label className="world-site__check">
              <input type="checkbox" checked={choices.walls} onChange={() => setChoices({ ...choices, walls: !choices.walls })} /> Walls
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={choices.citadel} onChange={() => setChoices({ ...choices, citadel: !choices.citadel })} /> A citadel
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={choices.temple} onChange={() => setChoices({ ...choices, temple: !choices.temple })} /> A temple quarter
            </label>
            <label className="world-site__check">
              <input type="checkbox" disabled={choices.water === 'none'} checked={choices.harbour} onChange={() => setChoices({ ...choices, harbour: !choices.harbour })} /> A harbour
            </label>
            <label className="world-site__check">
              <input type="checkbox" checked={choices.fields} onChange={() => setChoices({ ...choices, fields: !choices.fields })} /> Fields and woods outside
            </label>
            <label className="world-paint__row">
              <span>Seed</span>
              <input className="crm-input world-map__num" inputMode="numeric" aria-label="The seed" value={seedText} onChange={(e) => setSeedText(e.target.value.replace(/\D/g, '').slice(0, 9))} />
            </label>
            <div className="world-paint__row">
              <button type="button" className="btn-modern-secondary" disabled={!plan} onClick={() => void generate(false)} title="The same seed and choices give the same city">
                Generate
              </button>
              <button type="button" className="btn-modern-primary" disabled={!plan} onClick={() => void generate(true)} title="Another city from the same choices">
                <Dices size={13} /> Again
              </button>
            </div>
            <p className="t-footnote">Generating replaces the plan with a new city (Undo brings the last one back). Then every part is yours to change.</p>
          </details>
        </aside>

        <div ref={boxRef} className="world-paint__stage" data-tool={spaceHeld ? 'pan' : tool} onContextMenu={(e) => e.preventDefault()}>
          {!plan ? (
            <p className="t-subheadline">Opening the city…</p>
          ) : (
            <canvas
              ref={canvasRef}
              className="world-paint__canvas world-city__canvas"
              style={{ width: box.w, height: box.h }}
              aria-label={`${map.name}: ${counts?.buildings ?? 0} buildings. The wheel zooms.`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={() => setCursor(null)}
              onDoubleClick={onDouble}
            />
          )}
          <div className="world-paint__zoom glass" role="group" aria-label="Zoom">
            <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomAt(box.w / 2, box.h / 2, 1 / 1.4)}>
              <Minus size={13} />
            </button>
            <output>{Math.round((k / (fitK() || 1)) * 100)}%</output>
            <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomAt(box.w / 2, box.h / 2, 1.4)}>
              <Plus size={13} />
            </button>
            <button type="button" className="icon-btn" aria-label="Fit the city" title="Fit (F)" onClick={fit}>
              <Maximize size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="world-paint__foot">
        <span className="t-footnote world-city__counts">
          <Home size={12} aria-hidden="true" /> {counts ? `${counts.buildings} buildings · ${counts.streets} streets · ${counts.districts} districts · ${counts.gates} gates · ${counts.landmarks} landmarks · about ${across} across.` : ''} Pins, regions and labels stay where they are.
        </span>
        {problem && <span className="world-problem">{problem}</span>}
        <button type="button" className="btn-modern-ghost" disabled={saving} onClick={() => void leave()}>
          <X size={13} /> Leave
        </button>
        <button type="button" className="btn-modern-primary" disabled={saving || !plan} onClick={() => void save()}>
          <Check size={13} /> {saving ? 'Drawing the city…' : 'Save the city'}
        </button>
      </div>
    </div>
  );
};

/** A text box saved when it's left or Enter is pressed. */
const Kept: React.FC<{ value: string; label: string; placeholder?: string; onSave: (v: string) => void }> = ({ value, label, placeholder, onSave }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="crm-input"
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      maxLength={C.CITY_LIMITS.name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
};

const PartInspector: React.FC<{ plan: C.CityPlan; ref_: C.CityRef; part: Record<string, unknown>; onChange: (patch: Record<string, unknown>, keep?: boolean) => void; onRemove: () => void; onRefill: (lotM: number | null) => void }> = ({ plan, ref_, part, onChange, onRemove, onRefill }) => {
  const [lot, setLot] = useState(16);
  const points = part.points as P2[] | undefined;
  const named = ref_.in !== 'blocks' && ref_.in !== 'buildings' && ref_.in !== 'walls';
  const kind = String(part.kind ?? '');
  const setName = (name: string) => onChange(name ? { name } : { name: undefined });
  return (
    <section className="world-paint__group world-city__inspector" aria-label="The chosen part">
      <h4>{C.partWords(plan, ref_)}</h4>
      {named && <Kept value={String(part.name ?? '')} label="Its name" placeholder={ref_.in === 'districts' ? 'Its name' : 'Its name (shown on the map)'} onSave={(n) => (ref_.in === 'districts' ? n && onChange({ name: n }) : setName(n))} />}
      {ref_.in === 'streets' && (
        <select className="world-plain-select" aria-label="Kind of street" value={kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {C.STREET_KINDS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {ref_.in === 'districts' && (
        <select className="world-plain-select" aria-label="Kind of district" value={kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {C.DISTRICT_KINDS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      )}
      {ref_.in === 'areas' && (
        <select className="world-plain-select" aria-label="Kind of place" value={kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {C.AREA_KINDS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      )}
      {ref_.in === 'water' && (kind === 'river' || kind === 'canal') && (
        <>
          <SegmentedControl ariaLabel="River or canal" size="small" value={kind as 'river' | 'canal'} onChange={(v) => onChange({ kind: v })} options={[{ value: 'river', label: 'River' }, { value: 'canal', label: 'Canal' }]} />
          <label className="world-paint__row">
            <span>Width</span>
            <input type="range" min={3} max={120} defaultValue={Math.round(C.metres(Number(part.width ?? 20), plan))} key={String(part.id)} aria-label="Its width in metres" onPointerUp={(e) => onChange({ width: G.r1(C.pixels(Number((e.target as HTMLInputElement).value), plan)) })} onKeyUp={(e) => onChange({ width: G.r1(C.pixels(Number((e.target as HTMLInputElement).value), plan)) })} />
          </label>
        </>
      )}
      {ref_.in === 'walls' && (
        <>
          <label className="world-site__check">
            <input type="checkbox" checked={part.towers !== false} onChange={() => onChange({ towers: part.towers === false })} /> Towers at its corners
          </label>
          <label className="world-site__check">
            <input type="checkbox" checked={part.closed === true} disabled={(points?.length ?? 0) < 3} onChange={() => onChange({ closed: part.closed !== true })} /> All the way round
          </label>
          <p className="t-footnote">{(part.gates as P2[]).length} {(part.gates as P2[]).length === 1 ? 'gate' : 'gates'}. Wall → Put a gate in adds one.</p>
          {(part.gates as P2[]).length > 0 && (
            <button type="button" className="btn-modern-ghost" onClick={() => onChange({ gates: [] })}>
              Take its gates out
            </button>
          )}
        </>
      )}
      {ref_.in === 'buildings' && (
        <label className="world-site__check">
          <input type="checkbox" checked={part.large === true} onChange={() => onChange({ large: part.large !== true })} /> A large building (a hall, a warehouse)
        </label>
      )}
      {ref_.in === 'landmarks' && (
        <>
          <label className="world-paint__row">
            <span>Size</span>
            <input type="range" min={4} max={250} defaultValue={Math.round(C.metres(Number(part.size), plan))} key={`${String(part.id)}-s`} aria-label="Its size in metres" onPointerUp={(e) => onChange({ size: G.r1(Math.max(8, C.pixels(Number((e.target as HTMLInputElement).value), plan))) })} />
          </label>
          <label className="world-paint__row">
            <span>Turn</span>
            <input type="range" min={-180} max={180} defaultValue={Number(part.rotation ?? 0)} key={`${String(part.id)}-t`} aria-label="Its turn" onPointerUp={(e) => onChange({ rotation: Number((e.target as HTMLInputElement).value) })} />
          </label>
        </>
      )}
      {ref_.in === 'blocks' && (
        <>
          <label className="world-paint__row">
            <span>Plots</span>
            <input type="range" min={6} max={60} value={lot} aria-label="How wide a plot is, in metres" onChange={(e) => setLot(Number(e.target.value))} />
            <output>{lot} m</output>
          </label>
          <div className="world-paint__row">
            <button type="button" className="btn-modern-secondary" onClick={() => onRefill(lot)}>
              Fill it with buildings again
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => onRefill(null)}>
              Clear it
            </button>
          </div>
        </>
      )}
      {points && (
        <p className="t-footnote">
          {ref_.in === 'streets' || ref_.in === 'walls' || (ref_.in === 'water' && (kind === 'river' || kind === 'canal')) ? `About ${C.metresWords(C.lineMetres(points, plan))} long.` : `About ${C.metresWords(Math.sqrt(C.areaMetres(points, plan)))} across.`} Drag it to move it, or its corners to shape it.
        </p>
      )}
      <button type="button" className="btn-modern-ghost" onClick={onRemove}>
        <Trash2 size={13} /> Take it away
      </button>
    </section>
  );
};
