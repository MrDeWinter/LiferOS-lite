import { assetSvg, isOwnAssetId, ownAssetReady } from './mapAssets';
import { alongPolyline, bboxOf, centroid, nearestOnPolyline, pointInPolygon, polylineLength, seeded, type P2 } from './cityGeom';
import { districtAt, districtKindOf, pixels, streetWidth, type CityPlan, type CityStyle, type DistrictKind, type StreetKind } from './city';

/**
 * Drawing a city map on a canvas, in the browser: the ground, fields, meadows and woods outside; districts
 * tinted; blocks; squares, parks and graveyards; the sea, lakes, rivers and canals; streets (a street over water is a
 * bridge); buildings; walls with towers and gatehouses; landmarks (LiferOS's assets); and the names of districts,
 * streets, water and squares. Three looks: ink on parchment, colour, and blueprint. The editor draws it at the screen's
 * zoom as the author works; Save draws it at full size as the map's picture.
 */

interface Look {
  ground: string;
  block: string;
  building: string;
  edge: string;
  shadow: string | null;
  street: string;
  streetEdge: string;
  road: string;
  pier: string;
  water: string;
  waterEdge: string;
  wall: string;
  fields: string[];
  furrow: string;
  meadow: string;
  woods: string;
  tree: string;
  park: string;
  square: string;
  squareEdge: string;
  grave: string;
  label: string;
  halo: string;
  districtTint: number;
  districtLine: string | null;
  grid: string | null;
}

const LOOKS: Record<CityStyle, Look> = {
  ink: { ground: '#eee4cc', block: '#e5d8ba', building: '#d6c5a2', edge: '#3b3428', shadow: 'rgba(59,52,40,0.28)', street: '#f4ecd8', streetEdge: '#8a7a5e', road: '#e8dbb9', pier: '#b89a6e', water: '#a9c2cc', waterEdge: '#3b3428', wall: '#3b3428', fields: ['#e2d5ae', '#dccd9c', '#e6dcbb'], furrow: 'rgba(90,76,52,0.22)', meadow: '#dfdfb3', woods: '#cfd2a2', tree: '#8b9466', park: '#d4daa8', square: '#f2e9d5', squareEdge: '#8a7a5e', grave: '#5d5444', label: '#2b241b', halo: '#eee4cc', districtTint: 0, districtLine: 'rgba(59,52,40,0.35)', grid: null },
  colour: { ground: '#e6dec4', block: '#dbcdab', building: '#c98a5a', edge: '#5a4632', shadow: 'rgba(60,40,20,0.22)', street: '#f3ebd6', streetEdge: '#a69373', road: '#e2d3ae', pier: '#a07c52', water: '#7fb0d0', waterEdge: '#3e6f92', wall: '#6b6156', fields: ['#c8d58e', '#d8cf8a', '#b7cb7d', '#d3c47c'], furrow: 'rgba(80,90,40,0.25)', meadow: '#c1d69a', woods: '#86ad6c', tree: '#5b8a4b', park: '#a8cf89', square: '#efe2c2', squareEdge: '#a69373', grave: '#6e6458', label: '#2b241b', halo: '#f3ebd6', districtTint: 0.16, districtLine: 'rgba(60,45,30,0.4)', grid: null },
  blueprint: { ground: '#1f4a7a', block: '#24548b', building: '#2d63a0', edge: '#dfeaff', shadow: null, street: '#1f4a7a', streetEdge: '#9fc0ea', road: '#1f4a7a', pier: '#2d63a0', water: '#163861', waterEdge: '#dfeaff', wall: '#eef4ff', fields: ['#21507f'], furrow: 'rgba(223,234,255,0.18)', meadow: '#21507f', woods: '#23547f', tree: 'rgba(223,234,255,0.28)', park: '#255a8a', square: '#2a5c92', squareEdge: '#9fc0ea', grave: '#dfeaff', label: '#eef4ff', halo: '#1f4a7a', districtTint: 0, districtLine: 'rgba(223,234,255,0.55)', grid: 'rgba(223,234,255,0.10)' },
};

const ROOFS: Record<DistrictKind, string> = { market: '#d39a55', noble: '#8f7397', homes: '#c98a5a', crafts: '#a7834f', docks: '#8c8778', temple: '#d9c58f', slums: '#9d8a6e', citadel: '#9a9690', gardens: '#b39466', farms: '#b5935e' };

export const SERIF = 'Georgia, "Times New Roman", serif';

// ---- Pictures of landmarks ----

const images = new Map<string, Promise<HTMLImageElement | null>>();
const loaded = new Map<string, HTMLImageElement>();
const imageKey = (asset: string, ink?: string, fill?: string) => `${asset}|${ink ?? ''}|${fill ?? ''}`;

/** The landmarks' pictures, loaded once each (asset and colours). */
export function landmarkImages(plan: CityPlan): Promise<void> {
  const want = new Set(plan.landmarks.map((l) => imageKey(l.asset, l.ink, l.fill)));
  return Promise.all(
    [...want].map((key) => {
      let p = images.get(key);
      // An own asset whose picture isn't read yet isn't kept as a question mark.
      const [assetId] = key.split('|');
      if (p && isOwnAssetId(assetId) && !loaded.has(key) && ownAssetReady(assetId!)) p = undefined;
      if (!p) {
        const [asset, ink, fill] = key.split('|');
        p = new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (!isOwnAssetId(asset) || ownAssetReady(asset!)) loaded.set(key, img);
            resolve(img);
          };
          img.onerror = () => resolve(null);
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(assetSvg(asset!, { ...(ink ? { ink } : {}), ...(fill ? { fill } : {}) }, 256))}`;
        });
        images.set(key, p);
      }
      return p;
    }),
  ).then(() => undefined);
}

// ---- Worked out once per plan ----

interface Prepared {
  /** Where a district's name goes: among its buildings (its outline can reach into the sea). */
  districtLabel: (d: CityPlan['districts'][number]) => [number, number];
  roofs: string[];
  shades: number[];
  boxes: { x0: number; y0: number; x1: number; y1: number }[];
}
const prepared = new WeakMap<CityPlan, Prepared>();
function prepare(plan: CityPlan): Prepared {
  const had = prepared.get(plan);
  if (had) return had;
  const rnd = seeded(plan.seed + 3);
  // Roofs by district only in colour (finding each building's district takes a moment in a big city).
  const roofs = plan.style === 'colour' && plan.districts.length ? plan.buildings.map((b) => ROOFS[(districtAt(plan, centroid(b.points))?.kind ?? 'homes') as DistrictKind]) : [];
  const shades = plan.buildings.map(() => rnd() * 0.16 - 0.08);
  const boxes = plan.buildings.map((b) => bboxOf(b.points));
  const labels = new Map<string, [number, number]>();
  const districtLabel = (d: CityPlan['districts'][number]): [number, number] => {
    const had = labels.get(d.id);
    if (had) return had;
    let x = 0;
    let y = 0;
    let n = 0;
    const bb = bboxOf(d.points);
    plan.buildings.forEach((b, i) => {
      const c = boxes[i]!;
      const m: P2 = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2];
      if (m[0] < bb.x0 || m[0] > bb.x1 || m[1] < bb.y0 || m[1] > bb.y1 || !pointInPolygon(m, d.points)) return;
      x += m[0];
      y += m[1];
      n += 1;
    });
    const at: [number, number] = n ? [x / n, y / n] : (centroid(d.points) as [number, number]);
    labels.set(d.id, at);
    return at;
  };
  const p = { roofs, shades, boxes, districtLabel };
  prepared.set(plan, p);
  return p;
}

function tint(c: string, k: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return c;
  const n = parseInt(m[1]!, 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

const path = (ctx: CanvasRenderingContext2D, pts: P2[], close: boolean) => {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
};

export interface DrawOptions {
  /** Picture pixels to canvas pixels. */
  k: number;
  tx: number;
  ty: number;
  /** The canvas's own size, to leave out what's off it. */
  width: number;
  height: number;
  labels?: boolean;
  /** Parts not drawn (being dragged in the editor). */
  hide?: ReadonlySet<string>;
}

/** Draws a plan onto a canvas. */
export function drawCity(ctx: CanvasRenderingContext2D, plan: CityPlan, o: DrawOptions): void {
  const L = LOOKS[plan.style];
  const P = prepare(plan);
  const hide = o.hide ?? new Set<string>();
  const px = (m: number) => pixels(m, plan);
  const line = (w: number) => Math.max(w, 0.8 / o.k);
  // What's on screen, in the picture's pixels.
  const view = { x0: -o.tx / o.k, y0: -o.ty / o.k, x1: (o.width - o.tx) / o.k, y1: (o.height - o.ty) / o.k };
  const seen = (b: { x0: number; y0: number; x1: number; y1: number }) => b.x1 >= view.x0 && b.x0 <= view.x1 && b.y1 >= view.y0 && b.y0 <= view.y1;
  ctx.save();
  ctx.setTransform(o.k, 0, 0, o.k, o.tx, o.ty);
  // Nothing past the picture's edge (roads and rivers run off it).
  ctx.beginPath();
  ctx.rect(0, 0, plan.width, plan.height);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // The ground, and a blueprint's squares.
  ctx.fillStyle = L.ground;
  ctx.fillRect(0, 0, plan.width, plan.height);
  if (L.grid) {
    ctx.strokeStyle = L.grid;
    ctx.lineWidth = line(1.2);
    const step = px(50);
    ctx.beginPath();
    for (let x = 0; x <= plan.width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plan.height);
    }
    for (let y = 0; y <= plan.height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(plan.width, y);
    }
    ctx.stroke();
  } else if (plan.style === 'ink') {
    const rnd = seeded(plan.seed);
    ctx.fillStyle = 'rgba(120,96,60,0.07)';
    for (let i = 0; i < 900; i += 1) ctx.fillRect(rnd() * plan.width, rnd() * plan.height, 2 + rnd() * 5, 1 + rnd() * 2);
  }

  // Fields, meadows and woods.
  for (const a of plan.areas) {
    if (hide.has(a.id) || (a.kind !== 'field' && a.kind !== 'meadow' && a.kind !== 'woods')) continue;
    const bb = bboxOf(a.points);
    if (!seen(bb)) continue;
    const rnd = seeded([...a.id].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7) >>> 0);
    path(ctx, a.points, true);
    ctx.fillStyle = a.kind === 'field' ? L.fields[Math.floor(rnd() * L.fields.length)]! : a.kind === 'meadow' ? L.meadow : L.woods;
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (a.kind === 'field') {
      const t = ((a.turn ?? 0) * Math.PI) / 180;
      const d: P2 = [Math.cos(t), Math.sin(t)];
      const n: P2 = [-d[1], d[0]];
      const c = centroid(a.points);
      const r = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0);
      ctx.strokeStyle = L.furrow;
      ctx.lineWidth = line(1.4);
      ctx.beginPath();
      for (let s = -r; s <= r; s += Math.max(6, px(4))) {
        ctx.moveTo(c[0] + n[0] * s - d[0] * r, c[1] + n[1] * s - d[1] * r);
        ctx.lineTo(c[0] + n[0] * s + d[0] * r, c[1] + n[1] * s + d[1] * r);
      }
      ctx.stroke();
    } else if (a.kind === 'woods') {
      const tr = Math.max(5, px(5));
      ctx.fillStyle = L.tree;
      const area = (bb.x1 - bb.x0) * (bb.y1 - bb.y0);
      for (let i = 0; i < Math.min(500, area / (tr * tr * 5)); i += 1) {
        ctx.beginPath();
        ctx.arc(bb.x0 + rnd() * (bb.x1 - bb.x0), bb.y0 + rnd() * (bb.y1 - bb.y0), tr * (0.7 + rnd() * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.strokeStyle = L.furrow;
    ctx.lineWidth = line(1.6);
    path(ctx, a.points, true);
    ctx.stroke();
  }

  // Districts, tinted (colour) or outlined.
  if (L.districtTint > 0)
    for (const d of plan.districts) {
      if (hide.has(d.id)) continue;
      path(ctx, d.points, true);
      ctx.globalAlpha = L.districtTint;
      ctx.fillStyle = districtKindOf(d.kind).color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

  // Blocks.
  ctx.fillStyle = L.block;
  for (const b of plan.blocks) {
    if (hide.has(b.id)) continue;
    path(ctx, b.points, true);
    ctx.fill();
  }

  // Squares, parks and graveyards.
  for (const a of plan.areas) {
    if (hide.has(a.id) || a.kind === 'field' || a.kind === 'meadow' || a.kind === 'woods') continue;
    path(ctx, a.points, true);
    ctx.fillStyle = a.kind === 'square' ? L.square : L.park;
    ctx.fill();
    ctx.strokeStyle = L.squareEdge;
    ctx.lineWidth = line(1.4);
    ctx.stroke();
    if (a.kind === 'park' || a.kind === 'graveyard') {
      const bb = bboxOf(a.points);
      const rnd = seeded([...a.id].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 11) >>> 0);
      ctx.save();
      path(ctx, a.points, true);
      ctx.clip();
      const r = Math.max(4, px(a.kind === 'park' ? 4 : 1.2));
      const n = Math.min(260, ((bb.x1 - bb.x0) * (bb.y1 - bb.y0)) / (r * r * (a.kind === 'park' ? 40 : 14)));
      for (let i = 0; i < n; i += 1) {
        const x = bb.x0 + rnd() * (bb.x1 - bb.x0);
        const y = bb.y0 + rnd() * (bb.y1 - bb.y0);
        if (a.kind === 'park') {
          ctx.fillStyle = L.tree;
          ctx.beginPath();
          ctx.arc(x, y, r * (0.7 + rnd() * 0.6), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = L.grave;
          ctx.lineWidth = line(r * 0.4);
          ctx.beginPath();
          ctx.moveTo(x, y - r);
          ctx.lineTo(x, y + r);
          ctx.moveTo(x - r * 0.6, y - r * 0.3);
          ctx.lineTo(x + r * 0.6, y - r * 0.3);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // Water.
  for (const w of plan.water) {
    if (hide.has(w.id)) continue;
    if (w.kind === 'sea' || w.kind === 'lake') {
      path(ctx, w.points, true);
      ctx.fillStyle = L.water;
      ctx.fill();
      ctx.strokeStyle = L.waterEdge;
      ctx.lineWidth = line(2.2);
      ctx.stroke();
      if (plan.style !== 'blueprint') {
        // A ripple line inside the shore.
        ctx.save();
        path(ctx, w.points, true);
        ctx.clip();
        ctx.strokeStyle = L.waterEdge;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = line(1.2);
        ctx.setLineDash([px(6), px(5)]);
        path(ctx, w.points, true);
        ctx.lineWidth = Math.max(line(1.2), px(12));
        ctx.globalAlpha = 0.12;
        ctx.stroke();
        ctx.restore();
      }
    } else {
      const width = w.width ?? px(20);
      path(ctx, w.points, false);
      ctx.lineCap = w.kind === 'canal' ? 'butt' : 'round';
      ctx.strokeStyle = L.waterEdge;
      ctx.lineWidth = width + line(4);
      ctx.stroke();
      ctx.strokeStyle = L.water;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.lineCap = 'round';
    }
  }

  // Streets: country roads first, then side streets, main streets, alleys and piers; over water they're bridges.
  const order: StreetKind[] = ['road', 'side', 'main', 'alley', 'pier'];
  for (const kind of order) {
    const list = plan.streets.filter((s) => s.kind === kind && !hide.has(s.id));
    if (!list.length) continue;
    const w = streetWidth(kind, plan);
    const edge = line(plan.style === 'blueprint' ? 1.6 : 2);
    ctx.strokeStyle = L.streetEdge;
    ctx.lineWidth = w + edge * 2;
    ctx.lineCap = kind === 'pier' ? 'butt' : 'round';
    for (const s of list) {
      path(ctx, s.points, false);
      ctx.stroke();
    }
    ctx.strokeStyle = kind === 'road' ? L.road : kind === 'pier' ? L.pier : L.street;
    ctx.lineWidth = w;
    for (const s of list) {
      path(ctx, s.points, false);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
  }

  // Buildings.
  const ed = line(plan.style === 'blueprint' ? 1.2 : 1.4);
  if (L.shadow) {
    ctx.fillStyle = L.shadow;
    const off = Math.max(1.2, px(1.2));
    plan.buildings.forEach((b, i) => {
      if (hide.has(b.id) || !seen(P.boxes[i]!)) return;
      ctx.beginPath();
      b.points.forEach(([x, y], j) => (j ? ctx.lineTo(x + off, y + off) : ctx.moveTo(x + off, y + off)));
      ctx.closePath();
      ctx.fill();
    });
  }
  ctx.strokeStyle = L.edge;
  ctx.lineWidth = ed;
  plan.buildings.forEach((b, i) => {
    if (hide.has(b.id) || !seen(P.boxes[i]!)) return;
    path(ctx, b.points, true);
    const base = plan.style === 'colour' ? (P.roofs[i] ?? ROOFS.homes) : L.building;
    ctx.fillStyle = plan.style === 'blueprint' ? base : tint(base, P.shades[i]! + (b.large ? -0.1 : 0));
    ctx.fill();
    ctx.stroke();
  });

  // Walls, towers and gatehouses.
  for (const w of plan.walls) {
    if (hide.has(w.id)) continue;
    const ww = Math.max(3, px(4.5));
    path(ctx, w.points, w.closed);
    ctx.strokeStyle = L.wall;
    ctx.lineWidth = ww;
    ctx.stroke();
    const towerAt = (p: P2, r: number) => {
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fillStyle = plan.style === 'blueprint' ? L.ground : L.block;
      ctx.fill();
      ctx.strokeStyle = L.wall;
      ctx.lineWidth = Math.max(1.4, ww * 0.45);
      ctx.stroke();
    };
    const ring = w.closed ? [...w.points, w.points[0]!] : w.points;
    if (w.towers) {
      const r = ww * 1.25;
      for (const p of w.points) if (!w.gates.some((g) => Math.hypot(g[0] - p[0], g[1] - p[1]) < ww * 3)) towerAt(p, r);
    }
    for (const g of w.gates) {
      const near = nearestOnPolyline(g, ring);
      const a = ring[near.seg]!;
      const b = ring[near.seg + 1] ?? a;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const dir: P2 = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
      const half = Math.max(ww * 1.6, px(5));
      ctx.strokeStyle = L.street;
      ctx.lineWidth = ww + line(2);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(g[0] - dir[0] * half * 0.7, g[1] - dir[1] * half * 0.7);
      ctx.lineTo(g[0] + dir[0] * half * 0.7, g[1] + dir[1] * half * 0.7);
      ctx.stroke();
      ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        const c: P2 = [g[0] + dir[0] * half * s, g[1] + dir[1] * half * s];
        ctx.fillStyle = plan.style === 'blueprint' ? L.ground : L.building;
        ctx.strokeStyle = L.wall;
        ctx.lineWidth = Math.max(1.4, ww * 0.45);
        const t = ww * 1.35;
        ctx.beginPath();
        ctx.rect(c[0] - t, c[1] - t, t * 2, t * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // Landmarks.
  for (const l of plan.landmarks) {
    if (hide.has(l.id)) continue;
    const img = loaded.get(imageKey(l.asset, l.ink, l.fill));
    if (!img) continue;
    const s = l.size;
    if (!seen({ x0: l.x - s, y0: l.y - s, x1: l.x + s, y1: l.y + s })) continue;
    ctx.save();
    ctx.translate(l.x, l.y);
    if (l.rotation) ctx.rotate((l.rotation * Math.PI) / 180);
    ctx.drawImage(img, -s / 2, -s / 2, s, s);
    ctx.restore();
  }

  if (o.labels !== false) drawNames(ctx, plan, L, o.k, P);
  ctx.restore();
}

function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, L: Look, size: number) {
  ctx.lineWidth = Math.max(2, size * 0.22);
  ctx.strokeStyle = L.halo;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = L.label;
  ctx.fillText(text, x, y);
}

/** Words along a line, centred on it, read left to right. Leaves them out when the line is too short. */
function textAlong(ctx: CanvasRenderingContext2D, text: string, line: P2[], size: number, L: Look, spacing = 0) {
  let pts = line;
  if (pts[0]![0] > pts[pts.length - 1]![0]) pts = [...pts].reverse();
  const total = polylineLength(pts);
  const widths = [...text].map((ch) => ctx.measureText(ch).width + spacing);
  const w = widths.reduce((a, b) => a + b, 0);
  if (w > total * 0.9) return;
  let s = (total - w) / 2;
  const glyphs = [...text].map((ch, i) => {
    const at = alongPolyline(pts, s + widths[i]! / 2);
    s += widths[i]!;
    return { ch, at };
  });
  for (const pass of ['halo', 'ink'] as const)
    for (const g of glyphs) {
      ctx.save();
      ctx.translate(g.at.at[0], g.at.at[1]);
      ctx.rotate(Math.atan2(g.at.dir[1], g.at.dir[0]));
      if (pass === 'halo') {
        ctx.lineWidth = Math.max(2, size * 0.24);
        ctx.strokeStyle = L.halo;
        ctx.strokeText(g.ch, 0, 0);
      } else {
        ctx.fillStyle = L.label;
        ctx.fillText(g.ch, 0, 0);
      }
      ctx.restore();
    }
}

function drawNames(ctx: CanvasRenderingContext2D, plan: CityPlan, L: Look, k: number, P: Prepared) {
  const base = plan.height / 60;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Names smaller than about 7 screen pixels can't be read: left out until zoomed in.
  const readable = (size: number) => size * k >= 7;
  for (const w of plan.water) {
    if (!w.name) continue;
    const size = w.kind === 'sea' ? base * 1.3 : Math.max(base * 0.55, Math.min(base, (w.width ?? 20) * 0.7));
    if (!readable(size)) continue;
    ctx.font = `italic ${size}px ${SERIF}`;
    if (w.kind === 'river' || w.kind === 'canal') textAlong(ctx, w.name, w.points, size, L, size * 0.15);
    else haloText(ctx, w.name, ...centroidInside(w.points, plan), L, size);
  }
  for (const a of plan.areas) {
    if (!a.name) continue;
    const size = base * 0.5;
    if (!readable(size)) continue;
    ctx.font = `italic ${size}px ${SERIF}`;
    haloText(ctx, a.name, ...centroid(a.points), L, size);
  }
  if (plan.showStreetNames)
    for (const s of plan.streets) {
      if (!s.name) continue;
      const size = Math.max(base * 0.34, Math.min(base * 0.55, streetWidth(s.kind, plan) * 1.05));
      if (!readable(size)) continue;
      ctx.font = `${size}px ${SERIF}`;
      textAlong(ctx, s.name, s.points, size, L);
    }
  if (plan.showDistrictNames)
    for (const d of plan.districts) {
      const size = base * 0.85;
      if (!readable(size)) continue;
      ctx.font = `600 ${size}px ${SERIF}`;
      const text = d.name.toUpperCase().split('').join(' ');
      const at = P.districtLabel(d);
      ctx.save();
      ctx.globalAlpha = 0.85;
      haloText(ctx, text, at[0], at[1], L, size);
      ctx.restore();
    }
}

function centroidInside(points: P2[], plan: CityPlan): [number, number] {
  // The sea's outline runs far off the picture: its name goes in the middle of the part that's on it.
  const bb = bboxOf(points);
  const x0 = Math.max(bb.x0, 0);
  const y0 = Math.max(bb.y0, 0);
  const x1 = Math.min(bb.x1, plan.width);
  const y1 = Math.min(bb.y1, plan.height);
  const c = centroid(points);
  return [x1 - x0 < plan.width * 0.9 && c[0] > x0 && c[0] < x1 ? c[0] : (x0 + x1) / 2, y1 - y0 < plan.height * 0.9 && c[1] > y0 && c[1] < y1 ? c[1] : (y0 + y1) / 2];
}

/** The plan drawn at `scale` times its size, as a new canvas (landmarks loaded first). */
export async function renderCity(plan: CityPlan, scale = 1): Promise<HTMLCanvasElement> {
  await landmarkImages(plan);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(plan.width * scale));
  canvas.height = Math.max(1, Math.round(plan.height * scale));
  const ctx = canvas.getContext('2d')!;
  drawCity(ctx, plan, { k: scale, tx: 0, ty: 0, width: canvas.width, height: canvas.height });
  return canvas;
}
