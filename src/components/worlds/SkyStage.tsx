import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Brush, Check, Dices, Eraser, Hand, Maximize, Minus, Orbit, Plus, Redo2, Sparkles, Star, Trash2, Undo2, Waypoints, X } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import * as M from '../../lib/worlds/maps';
import * as S from '../../lib/worlds/space';
import * as R from '../../lib/worlds/routes';
import { renderSky } from '../../lib/worlds/spaceRender';
import { saveSky, skyScale } from '../../lib/worlds/spaceSave';
import { assetTile } from './MapDecor';

/**
 * A space map's sky, on the painting screen's frame. A galaxy map: its
 * galaxy (spiral, barred, elliptical, irregular, many galaxies, or stars only) from a seed, what it spans (its scale in
 * light-years), its star field and background, nebulae painted as soft clouds and rubbed out, and star systems put down
 * one by one or scattered where the galaxy's stars are and joined by hyperlanes. A star system map: its star (or two),
 * its worlds, moons, belts, stations, gates and comets with how far out they go round and where, drawn to scale or
 * neatly spaced, generated from a star and a seed or set out by hand; a body is dragged round its orbit. Save draws the
 * picture; star systems and bodies are the map's pins, so cards, maps inside, journeys and measuring carry on.
 */

type Tool = 'nebula' | 'erase' | 'system' | 'move' | 'pan';
type View = { k: number; tx: number; ty: number };
type Draft = { sky: S.Sky; pins: M.MapPin[]; lanes: M.MapLane[] };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const SKY_NOW = 'liferos.worlds.sky-now';
const PREVIEW_SIDE = 1800;
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const NEBULA_COLOURS = ['#8a5cff', '#ff5ca8', '#3fb6ff', '#43e0b0', '#ff9b4a', '#e8e1ff'];

export const skyNext = (mapId: string) => sessionStorage.setItem(SKY_NOW, mapId);
export const skyOpensNow = (mapId: string) => sessionStorage.getItem(SKY_NOW) === mapId;
export const skyOpened = (mapId: string) => {
  if (sessionStorage.getItem(SKY_NOW) === mapId) sessionStorage.removeItem(SKY_NOW);
};

export const SkyStage: React.FC<{ map: M.WorldMap; sky: S.Sky; onDone: () => void }> = ({ map, sky: initial, onDone }) => {
  const W = map.picture.width;
  const H = map.picture.height;
  const system = initial.kind === 'system';
  const [draft, setDraftState] = useState<Draft>({ sky: initial, pins: map.pins, lanes: map.lanes ?? [] });
  const draftRef = useRef(draft);
  const setDraft = (d: Draft) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const history = useRef<{ past: Draft[]; future: Draft[] }>({ past: [], future: [] });
  const [changed, setChanged] = useState(false);
  const change = (d: Draft) => {
    history.current.past.push(draftRef.current);
    if (history.current.past.length > 40) history.current.past.shift();
    history.current.future = [];
    setChanged(true);
    setDraft(d);
  };
  const setSky = (patch: Partial<S.Sky>) => change({ ...draftRef.current, sky: { ...draftRef.current.sky, ...patch } });
  const setGalaxy = (patch: Partial<S.Galaxy>) => setSky({ galaxy: S.cleanGalaxy({ ...draftRef.current.sky.galaxy, ...patch }) });
  const setSystem = (patch: Partial<S.StarSystem>) => setSky({ system: { ...draftRef.current.sky.system!, ...patch } });
  const undo = () => {
    const d = history.current.past.pop();
    if (!d) return;
    history.current.future.push(draftRef.current);
    setDraft(d);
  };
  const redo = () => {
    const d = history.current.future.pop();
    if (!d) return;
    history.current.past.push(draftRef.current);
    setDraft(d);
  };

  const [tool, setTool] = useState<Tool>(system ? 'move' : 'nebula');
  const [brush, setBrush] = useState(140);
  const [nebColour, setNebColour] = useState(NEBULA_COLOURS[0]!);
  const [nebOpacity, setNebOpacity] = useState(0.5);
  const [scatter, setScatter] = useState(40);
  const [chosen, setChosen] = useState<string | null>(null);
  const [planets, setPlanets] = useState(6);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setViewState] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  const setView = (v: View) => {
    viewRef.current = v;
    setViewState(v);
  };
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pretty = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const stroke = useRef<{ mode: 'nebula' | 'erase' | 'pan' | 'body'; last?: [number, number]; from?: { x: number; y: number; tx: number; ty: number }; nebula?: S.Nebula; body?: string } | null>(null);
  const images = useRef(new Map<string, HTMLImageElement>());

  const { sky, pins, lanes } = draft;
  const placedPins = useMemo(() => (system && sky.system ? S.syncBodyPins({ pins, layers: map.layers, picture: map.picture }, sky.system) : pins), [system, sky.system, pins, map.layers, map.picture]);

  // ---- Size and view ----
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
  }, []);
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
    const k = Math.min(8, Math.max(fitK() * 0.5, v.k * factor));
    const px = (sx - v.tx) / v.k;
    const py = (sy - v.ty) / v.k;
    setView({ k, tx: sx - px * k, ty: sy - py * k });
  };

  // ---- Drawing ----
  const skyKey = JSON.stringify({ ...sky, nebulae: sky.nebulae.map((n) => [n.id, n.puffs.length, n.color, n.opacity]) });
  const [renderTick, setRenderTick] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (stroke.current?.mode === 'nebula' || stroke.current?.mode === 'erase') return setRenderTick((n) => n + 1);
      try {
        pretty.current = { canvas: renderSky(draftRef.current.sky, W, H, Math.min(1, PREVIEW_SIDE / Math.max(W, H))), key: skyKey };
      } catch (e) {
        setProblem(errorText(e));
      }
      setRenderTick((n) => n + 1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [skyKey, W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  const imageOf = (id: string, fill?: string) => {
    const key = `${id}|${fill ?? ''}`;
    let img = images.current.get(key);
    if (!img) {
      img = new Image();
      img.onload = () => setRenderTick((n) => n + 1);
      img.src = assetTile(id, fill ? { fill } : {}, 64);
      images.current.set(key, img);
    }
    return img;
  };

  const draw = useCallback(() => {
    const c = canvasRef.current;
    const v = viewRef.current;
    if (!c || !v) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) {
      c.width = Math.round(box.w * dpr);
      c.height = Math.round(box.h * dpr);
    }
    const x = c.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, box.w, box.h);
    x.save();
    x.translate(v.tx, v.ty);
    x.scale(v.k, v.k);
    x.fillStyle = '#05070f';
    x.fillRect(0, 0, W, H);
    if (pretty.current) {
      x.imageSmoothingEnabled = true;
      x.drawImage(pretty.current.canvas, 0, 0, W, H);
    }
    const px = 1 / v.k;
    // A stroke being painted shows at once, before the sky is drawn again.
    const live = stroke.current?.nebula;
    if (live) {
      x.globalCompositeOperation = 'lighter';
      for (const [a, b, r] of live.puffs) {
        const g = x.createRadialGradient(a, b, 0, a, b, r);
        g.addColorStop(0, `${live.color}${Math.round(live.opacity * 60).toString(16).padStart(2, '0')}`);
        g.addColorStop(1, `${live.color}00`);
        x.fillStyle = g;
        x.fillRect(a - r, b - r, r * 2, r * 2);
      }
      x.globalCompositeOperation = 'source-over';
    }
    // Lanes and star systems (galaxy), bodies (system).
    const byId = new Map(placedPins.map((p) => [p.id, p]));
    for (const l of lanes) {
      if (!byId.has(l.from) || !byId.has(l.to)) continue;
      const line = R.routeLine(l, byId);
      for (const st of R.strokesOf(S.laneKindOf(l.kind), 1.2 * px)) {
        x.strokeStyle = st.color;
        x.globalAlpha = st.opacity * 0.9;
        x.lineWidth = st.width;
        x.lineCap = st.cap;
        x.setLineDash(st.dash ? st.dash.split(' ').map(Number) : []);
        x.beginPath();
        line.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
        x.stroke();
      }
      x.setLineDash([]);
      x.globalAlpha = 1;
    }
    for (const p of placedPins) {
      const look = S.pinAssetOf(p);
      if (!look && !p.body) continue;
      const size = (M.PIN_PX[p.size] ?? 30) * px * (p.star && !system ? 0.7 : 1);
      if (look) x.drawImage(imageOf(look.id, look.fill), p.x - size / 2, p.y - size / 2, size, size);
      if (p.body && p.body === chosen) {
        x.strokeStyle = '#508cff';
        x.lineWidth = 2 * px;
        x.beginPath();
        x.arc(p.x, p.y, size * 0.7, 0, Math.PI * 2);
        x.stroke();
      }
      if (p.name && (system || v.k > fitK() * 1.6)) {
        x.font = `${11 * px}px system-ui, sans-serif`;
        x.textAlign = 'center';
        x.fillStyle = 'rgba(230,236,255,0.9)';
        x.fillText(p.name, p.x, p.y + size * 0.5 + 12 * px);
      }
    }
    x.restore();
  }, [box.w, box.h, W, H, placedPins, lanes, chosen, system]); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useRef(0);
  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => schedule(), [schedule, view, renderTick, draft]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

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
      if (e.key === '[') return setBrush((b) => Math.max(20, b - 20));
      if (e.key === ']') return setBrush((b) => Math.min(800, b + 20));
      if (k === 'f') return fit();
      const keys: Record<string, Tool> = { n: 'nebula', e: 'erase', h: 'pan', ...(system ? { v: 'move' } : { s: 'system' }) } as Record<string, Tool>;
      if (keys[k]) setTool(keys[k]!);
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
  const puffsAt = (n: S.Nebula, at: [number, number]) => {
    const r = brush * (0.7 + Math.random() * 0.5);
    n.puffs.push([Math.round(at[0] + (Math.random() - 0.5) * brush * 0.4), Math.round(at[1] + (Math.random() - 0.5) * brush * 0.4), Math.round(r)]);
  };
  const erase = (at: [number, number]) => {
    const d = draftRef.current;
    const nebulae = d.sky.nebulae.map((n) => ({ ...n, puffs: n.puffs.filter(([a, b]) => Math.hypot(a - at[0], b - at[1]) > brush * 0.6) })).filter((n) => n.puffs.length);
    setDraft({ ...d, sky: { ...d.sky, nebulae } });
  };

  const onDown = (e: React.PointerEvent) => {
    if (!viewRef.current || saving) return;
    const s = local(e);
    const at = toPicture(s);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld) {
      e.preventDefault();
      stroke.current = { mode: 'pan', from: { x: s.x, y: s.y, tx: viewRef.current.tx, ty: viewRef.current.ty } };
      return;
    }
    if (e.button !== 0) return;
    if (tool === 'nebula') {
      const n: S.Nebula = { id: S.spaceId('neb'), color: nebColour, opacity: nebOpacity, puffs: [] };
      puffsAt(n, at);
      stroke.current = { mode: 'nebula', last: at, nebula: n };
      schedule();
      return;
    }
    if (tool === 'erase') {
      history.current.past.push(draftRef.current);
      history.current.future = [];
      setChanged(true);
      erase(at);
      stroke.current = { mode: 'erase', last: at };
      return;
    }
    if (tool === 'system' && !system) {
      const names = S.starNamer(Math.random, draftRef.current.pins.map((p) => p.name ?? ''));
      const pin: M.MapPin = { id: M.mapId('pin'), layerId: map.layers[0]?.id ?? 'layer-1', x: Math.round(at[0]), y: Math.round(at[1]), name: names(), size: 's', star: S.randomStar(Math.random) };
      change({ ...draftRef.current, pins: [...draftRef.current.pins, pin] });
      return;
    }
    if (tool === 'move' && system) {
      const near = placedPins.filter((p) => p.body).map((p) => ({ p, d: Math.hypot(p.x - at[0], p.y - at[1]) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 26 / viewRef.current.k) {
        setChosen(near.p.body!);
        history.current.past.push(draftRef.current);
        history.current.future = [];
        stroke.current = { mode: 'body', body: near.p.body };
      } else setChosen(null);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const s = local(e);
    setCursor(s);
    const st = stroke.current;
    if (!st || !viewRef.current) return;
    const at = toPicture(s);
    if (st.mode === 'pan' && st.from) return setView({ k: viewRef.current.k, tx: st.from.tx + (s.x - st.from.x), ty: st.from.ty + (s.y - st.from.y) });
    if (st.mode === 'nebula' && st.nebula && st.last) {
      if (Math.hypot(at[0] - st.last[0], at[1] - st.last[1]) < brush * 0.35) return;
      if (st.nebula.puffs.length < 400) puffsAt(st.nebula, at);
      st.last = at;
      schedule();
      return;
    }
    if (st.mode === 'erase' && st.last) {
      if (Math.hypot(at[0] - st.last[0], at[1] - st.last[1]) < brush * 0.25) return;
      erase(at);
      st.last = at;
      return;
    }
    if (st.mode === 'body' && st.body) {
      // Round its orbit: its angle from what it goes round; to scale, its distance too.
      const d = draftRef.current;
      const sys = d.sky.system!;
      const { placed, pxPerAu } = S.layoutSystem(sys, W, H);
      const here = placed.get(st.body);
      if (!here) return;
      const angle = Math.round((Math.atan2(at[1] - here.cy, at[0] - here.cx) * 180) / Math.PI);
      const b = sys.bodies.find((x) => x.id === st.body)!;
      const au = pxPerAu && !b.around && b.kind !== 'star' ? Math.max(0.01, Math.round((Math.hypot(at[0] - here.cx, at[1] - here.cy) / pxPerAu) * 100) / 100) : b.au;
      setDraft({ ...d, sky: { ...d.sky, system: { ...sys, bodies: sys.bodies.map((x) => (x.id === st.body ? { ...x, angle: (angle + 360) % 360, au } : x)) } } });
      setChanged(true);
    }
  };
  const onUp = () => {
    const st = stroke.current;
    stroke.current = null;
    if (st?.mode === 'nebula' && st.nebula && st.nebula.puffs.length) {
      const d = draftRef.current;
      change({ ...d, sky: { ...d.sky, nebulae: [...d.sky.nebulae, st.nebula].slice(-S.SKY_LIMITS.nebulae) } });
    }
    schedule();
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

  // ---- Saving ----
  const save = async () => {
    setSaving(true);
    setProblem('');
    try {
      await saveSky(map, draftRef.current.sky, system ? undefined : draftRef.current.pins, draftRef.current.lanes);
      onDone();
    } catch (e) {
      setProblem(errorText(e));
      setSaving(false);
    }
  };
  const leave = async () => {
    if (changed && !(await confirmAction({ title: 'Leave without saving?', description: 'What you changed in the sky since you last saved goes; the map stays as it was.', confirmLabel: 'Leave without saving' }))) return;
    onDone();
  };

  // ---- A system's bodies ----
  const bodies = sky.system?.bodies ?? [];
  const changeBody = (id: string, patch: Partial<S.SystemBody>) => setSystem({ bodies: bodies.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const addBody = (kind: S.BodyKind) => {
    const names = S.starNamer(Math.random, bodies.map((b) => b.name));
    const star = bodies.find((b) => b.kind === 'star');
    const worlds = bodies.filter((b) => !b.around && b.kind !== 'star');
    const parent = chosen && (kind === 'moon' || kind === 'station') ? bodies.find((b) => b.id === chosen && b.kind !== 'star') : undefined;
    const lastAu = Math.max(0.3, ...worlds.map((b) => b.au));
    const body: S.SystemBody = {
      id: S.spaceId('b'),
      kind,
      name: kind === 'planet' && star ? `${star.name} ${S.roman(worlds.filter((b) => b.kind === 'planet').length + 1)}` : kind === 'belt' ? `The ${names()} Belt` : names(),
      ...(kind === 'star' ? { star: 'yellow' as const } : {}),
      ...(kind === 'planet' ? { look: 'rocky-planet' as const } : {}),
      ...(parent ? { around: parent.id } : {}),
      au: kind === 'star' ? 0 : parent ? 300 : Math.round(lastAu * 1.5 * 100) / 100,
      angle: Math.round(Math.random() * 360),
    };
    setSystem({ bodies: [...bodies, body] });
    setChosen(body.id);
  };

  const k = view?.k ?? 1;
  const scale = skyScale(sky, W, H);
  const across = scale ? M.lengthInWords(W, scale) : null;
  const starCount = pins.filter((p) => p.star).length;

  return (
    <div className="world-paint world-sky" aria-label={`The sky of ${map.name}`}>
      <div className="world-paint__bar glass" role="toolbar" aria-label="Sky tools">
        {(
          [
            ...(system ? [['move', 'Move a body', 'V', <Orbit key="o" size={14} />]] : [['system', 'Star system', 'S', <Star key="s" size={14} />]]),
            ['nebula', 'Nebula', 'N', <Brush key="b" size={14} />],
            ['erase', 'Rub out nebulae', 'E', <Eraser key="e" size={14} />],
            ['pan', 'Move round', 'H', <Hand key="h" size={14} />],
          ] as [Tool, string, string, React.ReactNode][]
        ).map(([t, label, key, icon]) => (
          <button key={t} type="button" className="world-paint__tool" data-on={tool === t ? '' : undefined} aria-pressed={tool === t} title={`${label} (${key})`} onClick={() => setTool(t)}>
            {icon}
            <span>{label}</span>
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
        <aside className="world-paint__side" aria-label="Sky options">
          {(tool === 'nebula' || tool === 'erase') && (
            <section className="world-paint__group">
              <h4>{tool === 'nebula' ? 'Paint a nebula' : 'Rub out nebulae'}</h4>
              {tool === 'nebula' && (
                <>
                  <div className="world-paint__row" role="radiogroup" aria-label="The nebula’s colour">
                    {NEBULA_COLOURS.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={nebColour === c} className="world-map__swatch" data-on={nebColour === c ? '' : undefined} style={{ background: c }} aria-label={c} onClick={() => setNebColour(c)} />
                    ))}
                    <input type="color" aria-label="A colour of your own" value={nebColour} onChange={(e) => setNebColour(e.target.value)} />
                  </div>
                  <label className="world-paint__row">
                    <span>Strength</span>
                    <input type="range" min={5} max={100} value={Math.round(nebOpacity * 100)} aria-label="How strong the nebula is" onChange={(e) => setNebOpacity(Number(e.target.value) / 100)} />
                  </label>
                </>
              )}
              <label className="world-paint__row">
                <span>Size</span>
                <input type="range" min={20} max={800} step={10} value={brush} aria-label="Brush size" onChange={(e) => setBrush(Number(e.target.value))} />
                <output>{brush}</output>
              </label>
              <p className="t-footnote">{tool === 'nebula' ? 'Drag across the sky: each stroke is a soft cloud. Strokes over each other glow brighter.' : 'Drag over a nebula to rub it out.'} [ and ] change the size.</p>
              {sky.nebulae.length > 0 && (
                <ul className="world-sky__list" aria-label="Nebulae">
                  {sky.nebulae.map((n, i) => (
                    <li key={n.id}>
                      <span className="world-paint__dot" style={{ background: n.color }} aria-hidden="true" /> Nebula {i + 1}
                      <span style={{ flex: 1 }} />
                      <button type="button" className="icon-btn" aria-label={`Take nebula ${i + 1} away`} onClick={() => setSky({ nebulae: sky.nebulae.filter((x) => x.id !== n.id) })}>
                        <Trash2 size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {!system && sky.galaxy && (
            <>
              <section className="world-paint__group">
                <h4>
                  <Sparkles size={13} aria-hidden="true" /> The galaxy
                </h4>
                <label className="world-paint__row">
                  <span>Shape</span>
                  <select className="world-plain-select" aria-label="The galaxy’s shape" value={sky.galaxy.shape} onChange={(e) => setGalaxy({ shape: e.target.value as S.GalaxyShape })}>
                    {S.GALAXY_SHAPES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
                {(sky.galaxy.shape === 'spiral' || sky.galaxy.shape === 'barred') && (
                  <>
                    <label className="world-paint__row">
                      <span>Arms</span>
                      <input type="range" min={1} max={8} value={sky.galaxy.arms} aria-label="How many arms" onChange={(e) => setGalaxy({ arms: Number(e.target.value) })} />
                      <output>{sky.galaxy.arms}</output>
                    </label>
                    <label className="world-paint__row">
                      <span>Winding</span>
                      <input type="range" min={2} max={25} value={Math.round(sky.galaxy.twist * 10)} aria-label="How tightly the arms wind" onChange={(e) => setGalaxy({ twist: Number(e.target.value) / 10 })} />
                    </label>
                  </>
                )}
                <label className="world-paint__row">
                  <span>Size</span>
                  <input type="range" min={20} max={100} value={Math.round(sky.galaxy.size * 100)} aria-label="How much of the map it fills" onChange={(e) => setGalaxy({ size: Number(e.target.value) / 100 })} />
                </label>
                <label className="world-paint__row">
                  <span>Turn</span>
                  <input type="range" min={-180} max={180} value={sky.galaxy.turn} aria-label="The galaxy’s turn" onChange={(e) => setGalaxy({ turn: Number(e.target.value) })} />
                </label>
                <label className="world-paint__row">
                  <span>Slant</span>
                  <input type="range" min={0} max={75} value={Math.round(sky.galaxy.tilt * 100)} aria-label="Seen at a slant" onChange={(e) => setGalaxy({ tilt: Number(e.target.value) / 100 })} />
                </label>
                <label className="world-paint__row">
                  <span>Glow</span>
                  <input type="range" min={20} max={150} value={Math.round(sky.galaxy.glow * 100)} aria-label="How bright" onChange={(e) => setGalaxy({ glow: Number(e.target.value) / 100 })} />
                </label>
                <label className="world-paint__row">
                  <span>Colours</span>
                  <input type="color" aria-label="The core’s colour" value={sky.galaxy.core} onChange={(e) => setGalaxy({ core: e.target.value })} />
                  <input type="color" aria-label="The arms’ colour" value={sky.galaxy.armColor} onChange={(e) => setGalaxy({ armColor: e.target.value })} />
                </label>
                <div className="world-paint__row">
                  <button type="button" className="btn-modern-primary" onClick={() => setSky({ seed: Math.floor(Math.random() * 999_999) + 1 })}>
                    <Dices size={13} /> Again
                  </button>
                  <span className="t-footnote">Seed {sky.seed}</span>
                </div>
              </section>
              <section className="world-paint__group">
                <h4>What it spans</h4>
                <select
                  className="world-plain-select"
                  aria-label="What the map spans"
                  value={S.SKY_SPANS.find((x) => x.across === sky.span?.across)?.id ?? ''}
                  onChange={(e) => {
                    const s = S.SKY_SPANS.find((x) => x.id === e.target.value);
                    if (s) setSky({ span: { across: s.across, unit: s.unit } });
                  }}
                >
                  {!S.SKY_SPANS.some((x) => x.across === sky.span?.across) && <option value="">Your own</option>}
                  {S.SKY_SPANS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.across.toLocaleString('en-GB')} light-years)
                    </option>
                  ))}
                </select>
                <label className="world-paint__row">
                  <span>Across</span>
                  <input className="crm-input world-map__num" inputMode="decimal" aria-label="How far across the map is" value={String(sky.span?.across ?? '')} onChange={(e) => { const n = Number(e.target.value.replace(/[ ,]/g, '')); if (n > 0) setSky({ span: { across: n, unit: sky.span?.unit ?? 'ly' } }); }} />
                  <select className="world-plain-select" aria-label="In" value={sky.span?.unit ?? 'ly'} onChange={(e) => setSky({ span: { across: sky.span?.across ?? 1000, unit: e.target.value as 'ly' | 'pc' } })}>
                    <option value="ly">light-years</option>
                    <option value="pc">parsecs</option>
                  </select>
                </label>
                <p className="t-footnote">Lengths, measuring and journeys use it, with the world’s speeds (a jump drive, sublight…).</p>
              </section>
              <section className="world-paint__group">
                <h4>
                  <Star size={13} aria-hidden="true" /> Star systems
                </h4>
                <p className="t-footnote">{starCount} on the map. Star system (S) puts one down where you click; each is a pin with its star’s kind, to name, give a card and lead into its own system map.</p>
                <label className="world-paint__row">
                  <span>Scatter</span>
                  <input type="range" min={5} max={300} value={scatter} aria-label="How many to scatter" onChange={(e) => setScatter(Number(e.target.value))} />
                  <output>{scatter}</output>
                </label>
                <div className="world-paint__row">
                  <button type="button" className="btn-modern-secondary" onClick={() => change({ ...draftRef.current, pins: [...draftRef.current.pins, ...S.scatterSystems(sky, W, H, scatter, Math.floor(Math.random() * 1e6) + 1, map.layers[0]?.id ?? 'layer-1', draftRef.current.pins.filter((p) => p.star))] })}>
                    Scatter {scatter} systems
                  </button>
                </div>
                <div className="world-paint__row">
                  <button type="button" className="btn-modern-secondary" disabled={starCount < 2} onClick={() => change({ ...draftRef.current, lanes: [...draftRef.current.lanes, ...S.joinSystems(draftRef.current.pins, draftRef.current.lanes, 0.4, Math.floor(Math.random() * 1e6))] })}>
                    <Waypoints size={13} /> Join them with hyperlanes
                  </button>
                  {lanes.length > 0 && (
                    <button type="button" className="btn-modern-ghost" onClick={() => change({ ...draftRef.current, lanes: [] })}>
                      Take every lane away
                    </button>
                  )}
                </div>
                <p className="t-footnote">Lanes go from system to system; on the map, Lanes (L) draws them by hand. Empires and sectors are regions, drawn on the map.</p>
              </section>
            </>
          )}

          {system && sky.system && (
            <>
              <section className="world-paint__group">
                <h4>
                  <Orbit size={13} aria-hidden="true" /> The star system
                </h4>
                <SegmentedControl ariaLabel="How it’s spaced" size="small" value={sky.system.spacing} onChange={(spacing) => setSystem({ spacing })} options={[{ value: 'neat', label: 'Neatly spaced' }, { value: 'scale', label: 'To scale' }]} />
                <p className="t-footnote">{sky.system.spacing === 'scale' ? `To scale: its orbits are true to their distances${across ? ` (the map is about ${across} across)` : ''}, so inner worlds sit close to the star. Moons go neatly round their worlds (to scale they’d be inside them).` : 'Neatly spaced: easy to read, in order from the star; distances aren’t to scale, so the map has no scale for measuring.'}</p>
                <label className="world-site__check">
                  <input type="checkbox" checked={sky.system.orbits} onChange={() => setSystem({ orbits: !sky.system!.orbits })} /> Show the orbits
                </label>
              </section>
              <section className="world-paint__group">
                <h4>Bodies</h4>
                <div className="world-sky__add" role="group" aria-label="Add a body">
                  {S.BODY_KINDS.map((b) => (
                    <button key={b.id} type="button" className="btn-modern-ghost" onClick={() => addBody(b.id)} title={b.id === 'moon' || b.id === 'station' ? 'Goes round the chosen world (or the star)' : undefined}>
                      <Plus size={12} /> {b.name}
                    </button>
                  ))}
                </div>
                <ul className="world-sky__bodies" aria-label="The system’s bodies">
                  {bodies.map((b) => (
                    <li key={b.id} data-on={chosen === b.id ? '' : undefined} onClick={() => setChosen(b.id)}>
                      <img src={assetTile(b.kind === 'star' ? S.starKindOf(b.star).asset : b.kind === 'planet' ? (b.look ?? 'rocky-planet') : S.bodyKindOf(b.kind).asset, b.kind === 'star' ? { fill: S.starKindOf(b.star).fill } : {}, 40)} alt="" width={24} height={24} />
                      <div className="world-sky__body">
                        <input className="crm-input" aria-label={`${b.name}: its name`} value={b.name} maxLength={S.SKY_LIMITS.name} onChange={(e) => changeBody(b.id, { name: e.target.value })} />
                        <div className="world-paint__row">
                          {b.kind === 'star' && (
                            <select className="world-plain-select" aria-label={`${b.name}: its kind of star`} value={b.star ?? 'yellow'} onChange={(e) => changeBody(b.id, { star: e.target.value as S.StarKind })}>
                              {S.STAR_KINDS.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {b.kind === 'planet' && (
                            <select className="world-plain-select" aria-label={`${b.name}: how it looks`} value={b.look ?? 'rocky-planet'} onChange={(e) => changeBody(b.id, { look: e.target.value as S.PlanetLook })}>
                              {S.PLANET_LOOKS.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {b.kind !== 'star' && b.kind !== 'planet' && <span className="t-footnote">{S.bodyKindOf(b.kind).name}</span>}
                          {b.kind !== 'star' && (
                            <select className="world-plain-select" aria-label={`${b.name}: goes round`} value={b.around ?? ''} onChange={(e) => changeBody(b.id, e.target.value ? { around: e.target.value } : { around: undefined })}>
                              <option value="">Round the star</option>
                              {bodies
                                .filter((x) => x.id !== b.id && x.kind !== 'star' && !x.around)
                                .map((x) => (
                                  <option key={x.id} value={x.id}>
                                    Round {x.name}
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                        {b.kind !== 'star' && (
                          <label className="world-paint__row">
                            <span>{b.around ? 'Thousand km' : 'AU'}</span>
                            <input className="crm-input world-map__num" inputMode="decimal" aria-label={`${b.name}: how far out`} value={String(b.au)} onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); if (n >= 0) changeBody(b.id, { au: n }); }} />
                            <input type="range" min={0} max={359} value={b.angle} aria-label={`${b.name}: where on its orbit`} onChange={(e) => changeBody(b.id, { angle: Number(e.target.value) })} />
                          </label>
                        )}
                        {b.kind !== 'star' && b.kind !== 'belt' && (
                          <label className="world-paint__row" title="0 is a circle; a comet’s orbit is long and thin, with what it goes round near one end">
                            <span>Stretched</span>
                            <input type="range" min={0} max={95} value={Math.round((b.ecc ?? 0) * 100)} aria-label={`${b.name}: how stretched its orbit is`} onChange={(e) => changeBody(b.id, { ecc: Number(e.target.value) / 100, turn: b.turn ?? 0 })} />
                            {!!b.ecc && <input type="range" min={0} max={359} value={b.turn ?? 0} aria-label={`${b.name}: which way its orbit’s far end lies`} onChange={(e) => changeBody(b.id, { turn: Number(e.target.value) })} />}
                          </label>
                        )}
                      </div>
                      <button type="button" className="icon-btn" aria-label={`Take ${b.name} away`} onClick={(e) => { e.stopPropagation(); setSystem({ bodies: bodies.filter((x) => x.id !== b.id).map((x) => (x.around === b.id ? { ...x, around: undefined } : x)) }); }}>
                        <Trash2 size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="t-footnote">Drag a body round its orbit on the map (Move a body). On the map, each is a pin: give it a card, or have a world lead into its own painted map.</p>
              </section>
              <details className="world-paint__group world-city__generate">
                <summary>
                  <h4>
                    <Dices size={13} aria-hidden="true" /> Generate a system
                  </h4>
                </summary>
                <label className="world-paint__row">
                  <span>Worlds</span>
                  <input type="range" min={0} max={12} value={planets} aria-label="How many worlds" onChange={(e) => setPlanets(Number(e.target.value))} />
                  <output>{planets}</output>
                </label>
                <div className="world-paint__row">
                  <button
                    type="button"
                    className="btn-modern-primary"
                    onClick={() => {
                      const star = bodies.find((b) => b.kind === 'star');
                      const seed = Math.floor(Math.random() * 999_999) + 1;
                      setSky({ seed, system: { ...S.generateSystem({ star: star?.star ?? 'yellow', ...(star ? { name: star.name } : {}), planets, seed }), spacing: sky.system!.spacing, orbits: sky.system!.orbits } });
                    }}
                  >
                    <Dices size={13} /> Again
                  </button>
                </div>
                <p className="t-footnote">Worlds by how far they are from the star: hot and rocky close in, temperate in its warm zone, giants and ice farther out, with moons, perhaps a belt, a station and a gate. It replaces the bodies (Undo brings them back); pins’ cards and maps stay with the bodies kept.</p>
              </details>
            </>
          )}

          <section className="world-paint__group">
            <h4>The sky</h4>
            <label className="world-paint__row">
              <span>Stars</span>
              <input type="range" min={0} max={100} value={Math.round(sky.stars * 100)} aria-label="How many background stars" onChange={(e) => setSky({ stars: Number(e.target.value) / 100 })} />
            </label>
            <label className="world-paint__row">
              <span>The dark</span>
              <input type="color" aria-label="The background’s colour" value={sky.background} onChange={(e) => setSky({ background: e.target.value })} />
            </label>
          </section>
        </aside>

        <div ref={boxRef} className="world-paint__stage" data-tool={spaceHeld ? 'pan' : tool} onContextMenu={(e) => e.preventDefault()}>
          <canvas
            ref={canvasRef}
            className="world-paint__canvas world-sky__canvas"
            style={{ width: box.w, height: box.h }}
            aria-label={`${map.name}: the sky. The wheel zooms.`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => setCursor(null)}
          />
          {cursor && (tool === 'nebula' || tool === 'erase') && !spaceHeld && <span className="world-paint__cursor" style={{ left: cursor.x, top: cursor.y, width: brush * 2 * k * (tool === 'erase' ? 0.6 : 1), height: brush * 2 * k * (tool === 'erase' ? 0.6 : 1) }} aria-hidden="true" />}
          <div className="world-paint__zoom glass" role="group" aria-label="Zoom">
            <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomAt(box.w / 2, box.h / 2, 1 / 1.4)}>
              <Minus size={13} />
            </button>
            <output>{Math.round((k / (fitK() || 1)) * 100)}%</output>
            <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomAt(box.w / 2, box.h / 2, 1.4)}>
              <Plus size={13} />
            </button>
            <button type="button" className="icon-btn" aria-label="Fit the sky" title="Fit (F)" onClick={fit}>
              <Maximize size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="world-paint__foot">
        <span className="t-footnote world-sky__counts">
          {system ? `${bodies.length} bodies · ${sky.system?.spacing === 'scale' ? 'to scale' : 'neatly spaced'}` : `${starCount} star systems · ${lanes.length} lanes`} · {sky.nebulae.length} nebulae{across ? ` · about ${across} across` : ''}.
        </span>
        {problem && <span className="world-problem">{problem}</span>}
        <button type="button" className="btn-modern-ghost" disabled={saving} onClick={() => void leave()}>
          <X size={13} /> Leave
        </button>
        <button type="button" className="btn-modern-primary" disabled={saving} onClick={() => void save()}>
          <Check size={13} /> {saving ? 'Drawing the sky…' : 'Save the sky'}
        </button>
      </div>
    </div>
  );
};
