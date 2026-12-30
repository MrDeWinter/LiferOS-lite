import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brush, Eraser, Flag, Trash2 } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import * as M from '../../lib/worlds/maps';
import * as N from '../../lib/worlds/nations';
import * as P from '../../lib/worlds/paint';
import * as T from '../../lib/worlds/regionTrace';
import { sceneOf } from '../../lib/worlds/paintSave';

/**
 * Painting a nation or a province: the map stage's Paint a nation tool (B). On a painted map strokes stay on
 * the land; on a picture map there's no land to keep to, so anywhere counts. Either way they stay off the
 * nations (or, for a province, the other provinces) already there; Make it traces what was painted into a region that
 * shares the borders it was painted up to (regionTrace.ts).
 */

export interface TerritorySettings {
  level: M.RealmLevel;
  /** The brush's radius, in the picture's pixels. */
  radius: number;
  erase: boolean;
}

export function useTerritory(map: M.WorldMap, on: boolean, layerId: string) {
  const { width, height } = map.picture;
  const g = useMemo(() => T.traceGridFor(width, height), [width, height]);
  const [settings, setSettings] = useState<TerritorySettings>(() => ({ level: 'nation', radius: Math.round(Math.max(width, height) * 0.025), erase: false }));
  const [strokes, setStrokes] = useState<T.PaintStroke[]>([]);
  const [live, setLive] = useState<T.PaintStroke | null>(null);
  const liveRef = useRef<T.PaintStroke | null>(null);
  const land = useRef<{ grid: Uint8Array; cols: number; rows: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState('');

  const gridFile = map.painted?.gridFile;
  useEffect(() => {
    if (!on) return;
    // A picture map: no land to read.
    if (!gridFile) {
      land.current = null;
      setReady(true);
      return;
    }
    let gone = false;
    setReady(false);
    sceneOf(map)
      .then((s) => {
        if (gone) return;
        land.current = { grid: s.grid, cols: s.cols, rows: s.rows };
        setReady(true);
      })
      .catch(() => !gone && setProblem('LiferOS couldn’t read the painting’s land.'));
    return () => {
      gone = true;
    };
    // The land is read again only when the painting itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, gridFile]);

  /** The nation a province is painted in: the one under the first stroke. */
  const nationUnder = useCallback(
    (list: T.PaintStroke[]) => {
      const first = list.find((s) => !s.erase)?.points[0];
      if (!first) return undefined;
      return map.regions.find((r) => r.layerId === layerId && N.isNation(r) && M.insideRing(first, M.ringOf(map, r)));
    },
    [map, layerId],
  );

  /** Where painting counts: land (anywhere on a picture map), not lakes, not held by another region of the same level on this layer. */
  const allowedFor = useCallback(
    (level: M.RealmLevel, list: T.PaintStroke[]): Uint8Array | null => {
      const L = land.current;
      if (!L && gridFile) return null;
      const a = new Uint8Array(g.cols * g.rows);
      if (!L) a.fill(1);
      else for (let y = 0; y < g.rows; y += 1) {
        const gy = Math.min(L.rows - 1, Math.floor((((y + 0.5) * g.cell) / height) * L.rows));
        for (let x = 0; x < g.cols; x += 1) {
          const gx = Math.min(L.cols - 1, Math.floor((((x + 0.5) * g.cell) / width) * L.cols));
          const t = L.grid[gy * L.cols + gx]!;
          if (t > 0 && t !== P.LAKE) a[y * g.cols + x] = 1;
        }
      }
      if (level === 'province') {
        const nation = nationUnder(list);
        if (!nation) return new Uint8Array(g.cols * g.rows);
        const inside = T.rasterRing(M.ringOf(map, nation), g);
        for (let i = 0; i < a.length; i += 1) if (!inside[i]) a[i] = 0;
      }
      for (const r of map.regions) if (r.layerId === layerId && r.realm?.level === level) T.rasterRing(M.ringOf(map, r), g, a, 0);
      return a;
    },
    [g, map, layerId, width, height, nationUnder, gridFile],
  );

  // What will be made, as a picture over the map.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !ready || !strokes.length) return setPreview(null);
    const allowed = allowedFor(settings.level, strokes);
    if (!allowed) return;
    const mask = T.paintMask(strokes, g);
    const canvas = document.createElement('canvas');
    canvas.width = g.cols;
    canvas.height = g.rows;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(g.cols, g.rows);
    for (let i = 0; i < mask.length; i += 1) {
      if (!mask[i]) continue;
      const ok = allowed[i] === 1;
      img.data.set(ok ? [94, 106, 210, 150] : [140, 140, 140, 70], i * 4);
    }
    ctx.putImageData(img, 0, 0);
    setPreview(canvas.toDataURL('image/png'));
  }, [on, ready, strokes, settings.level, g, allowedFor]);

  const begin = (at: M.XY) => {
    setProblem('');
    liveRef.current = { points: [at], radius: settings.radius, ...(settings.erase ? { erase: true } : {}) };
    setLive(liveRef.current);
  };
  const extend = (at: M.XY) => {
    const s = liveRef.current;
    if (!s) return;
    const last = s.points[s.points.length - 1]!;
    if (Math.hypot(at.x - last.x, at.y - last.y) < settings.radius / 4) return;
    liveRef.current = { ...s, points: [...s.points, at] };
    setLive(liveRef.current);
  };
  const end = () => {
    const s = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (s) setStrokes((list) => [...list, s].slice(-400));
  };
  const clear = () => {
    setStrokes([]);
    setProblem('');
  };

  /** Traces what was painted into a region of the chosen level and puts it on the map; answers its id. */
  const make = (commit: (c: (m: M.WorldMap) => M.WorldMap) => void): string | null => {
    const allowed = allowedFor(settings.level, strokes);
    if (!allowed) {
      setProblem('The painting’s land is still being read. Try again in a moment.');
      return null;
    }
    const nation = settings.level === 'province' ? nationUnder(strokes) : undefined;
    if (settings.level === 'province' && !nation) {
      setProblem('Start painting a province inside a nation: it stays inside the one you start in.');
      return null;
    }
    const ring = T.tracePainted(strokes, g, allowed);
    if (!ring) {
      setProblem(settings.level === 'nation' ? (gridFile ? 'Nothing to make: paint over land that isn’t another nation’s.' : 'Nothing to make: paint more of it, over what isn’t another nation’s.') : 'Nothing to make: paint over the nation’s land that isn’t another province’s.');
      return null;
    }
    const id = M.mapId('region');
    commit((m) => {
      const added = T.addTraced(m, { layerId, ring, radius: g.cell * 1.6, id });
      return { ...added.map, regions: added.map.regions.map((r) => (r.id === id ? { ...r, realm: { level: settings.level, ...(nation ? { within: nation.id } : {}) } } : r)) };
    });
    setStrokes([]);
    setProblem('');
    return id;
  };

  return { settings, setSettings, strokes, live, preview, ready, problem, begin, extend, end, clear, make, g };
}

export type Territory = ReturnType<typeof useTerritory>;

const strokeD = (s: T.PaintStroke) => s.points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('') + (s.points.length === 1 ? 'l0.01 0' : '');

/** Over the map, in the picture's pixels: what's been painted (where it counts, and where it doesn't), and the brush. */
export const TerritoryOverlay: React.FC<{ terr: Territory; map: M.WorldMap; hover: M.XY | null }> = ({ terr, map, hover }) => (
  <g pointerEvents="none" className="world-territory">
    {terr.preview && <image href={terr.preview} x={0} y={0} width={map.picture.width} height={map.picture.height} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} />}
    {terr.live && <path d={strokeD(terr.live)} fill="none" stroke={terr.live.erase ? 'rgba(40,40,40,0.45)' : 'rgba(94,106,210,0.45)'} strokeWidth={terr.live.radius * 2} strokeLinecap="round" strokeLinejoin="round" />}
    {hover && <circle cx={hover.x} cy={hover.y} r={terr.settings.radius} fill="none" stroke="var(--accent-primary)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray={terr.settings.erase ? '4 3' : undefined} />}
  </g>
);

/** The tool's panel: a nation or a province, the brush, Make it. */
export const TerritoryPanel: React.FC<{ terr: Territory; map: M.WorldMap; onMake: () => void }> = ({ terr, map, onMake }) => {
  const { settings: s, setSettings } = terr;
  const most = Math.round(Math.max(map.picture.width, map.picture.height) * 0.12);
  const least = Math.max(4, Math.round(Math.max(map.picture.width, map.picture.height) * 0.004));
  return (
    <div className="world-map__hint world-territory__panel glass" role="group" aria-label="Paint a nation" onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__row">
        <SegmentedControl ariaLabel="Paint a" size="small" value={s.level} onChange={(level) => setSettings({ ...s, level })} options={[{ value: 'nation', label: 'A nation' }, { value: 'province', label: 'A province' }]} />
        <SegmentedControl ariaLabel="Brush" size="small" value={s.erase ? 'erase' : 'paint'} onChange={(v) => setSettings({ ...s, erase: v === 'erase' })} options={[{ value: 'paint', label: 'Paint' }, { value: 'erase', label: 'Rub out' }]} />
        <label className="world-map__field world-territory__size">
          <span>{s.erase ? <Eraser size={13} aria-hidden="true" /> : <Brush size={13} aria-hidden="true" />} Size</span>
          <input type="range" min={least} max={most} value={s.radius} aria-label="Brush size" onChange={(e) => setSettings({ ...s, radius: Number(e.target.value) })} />
        </label>
        <button type="button" className="btn-modern-primary" disabled={!terr.strokes.some((x) => !x.erase) || !terr.ready} onClick={onMake}>
          <Flag size={13} /> Make it
        </button>
        <button type="button" className="btn-modern-ghost" disabled={!terr.strokes.length} onClick={terr.clear}>
          <Trash2 size={13} /> Clear
        </button>
      </div>
      <p className="t-footnote" style={{ margin: 0 }}>
        {terr.problem ||
          (!terr.ready
            ? 'Reading the painting’s land…'
            : s.level === 'nation'
              ? map.painted
                ? 'Paint over the land: it stays off the sea, lakes and the nations already there, shown grey. Make it traces it into a nation that shares the borders it was painted up to.'
                : 'Paint over what the nation holds: it stays off the nations already there, shown grey. This map is a picture, so it doesn’t know the sea from the land: paint only where the land is. Make it traces it into a nation that shares the borders it was painted up to.'
              : 'Start inside a nation and paint over its land: a province stays inside it and off its other provinces.')}
      </p>
    </div>
  );
};
