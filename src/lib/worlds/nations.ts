import * as M from './maps';
import type { BorderStyle, MapRegion, PoliticalPalette, RealmLevel, WorldMap, XY } from './maps';
import type { Card, PropertyDef } from './model';

/**
 * Borders and nations. Pure: which regions are nations and which are
 * provinces inside them, who neighbours whom (from the borders they share, or edges drawn close together), the
 * political look's colours (no two neighbours alike, provinces in shades of their nation's), the border lines with
 * their styles (coastlines, edges nobody shares, left alone), capitals, a nation's name drawn across it, its ruler
 * from its card, and the legend's nations. Used by the map stage, the picture export, sites, the phone's picture and
 * agents alike.
 */

export const REALM_NAMES: Record<RealmLevel, string> = { nation: 'A nation', province: 'A province' };

export const BORDER_STYLES: readonly { id: BorderStyle; name: string; says: string }[] = [
  { id: 'national', name: 'National border', says: 'Between two nations' },
  { id: 'provincial', name: 'Provincial border', says: 'Between provinces of one nation' },
  { id: 'disputed', name: 'Disputed border', says: 'Claimed by both sides' },
  { id: 'control', name: 'Line of control', says: 'Held, not agreed' },
];
export const borderStyleOf = (id: BorderStyle) => BORDER_STYLES.find((b) => b.id === id) ?? BORDER_STYLES[0]!;

/** The political look's palettes: soft enough to read names over, and many enough that neighbours never match. */
export const POLITICAL_PALETTES: readonly { id: PoliticalPalette; name: string; colors: readonly string[] }[] = [
  { id: 'atlas', name: 'Atlas', colors: ['#e3b27f', '#9fc48a', '#e6cf6f', '#bfa0d2', '#86bcd6', '#e3917f', '#b4c79a', '#d8a0b6', '#93c3b0', '#d4bd92'] },
  { id: 'bold', name: 'Bold', colors: ['#d9822b', '#3f9e57', '#d9b41f', '#8e5bb5', '#2f86c3', '#d1495b', '#5aa891', '#c26fb3', '#7f9c3a', '#e07a5f'] },
  { id: 'parchment', name: 'Old parchment', colors: ['#c79566', '#97a476', '#d0b465', '#a68aa3', '#8ca6ad', '#c18376', '#b1a279', '#bc9ea2', '#90a68e', '#c8ae88'] },
];

export const isNation = (g: Pick<MapRegion, 'realm'>) => g.realm?.level === 'nation';
export const isProvince = (g: Pick<MapRegion, 'realm'>) => g.realm?.level === 'province';

// ---- Colours ----

const toRgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;
const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
/** A colour made lighter (amount above 0) or darker (below 0). */
export function shade(hex: string, amount: number): string {
  const [r, g, b] = toRgb(hex);
  const to = amount > 0 ? 255 : 0;
  const k = Math.abs(amount);
  return toHex(r + (to - r) * k, g + (to - g) * k, b + (to - b) * k);
}
/** A steady number from an id, so a nation keeps its colour when others come and go. */
function hashOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---- Neighbours ----

const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function boxOf(ring: XY[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

/** Whether two rings come within `tol` of each other along their edges (drawn side by side but not snapped). */
function touching(a: XY[], b: XY[], tol: number): boolean {
  const ba = boxOf(a);
  const bb = boxOf(b);
  if (ba.x0 > bb.x1 + tol || bb.x0 > ba.x1 + tol || ba.y0 > bb.y1 + tol || bb.y0 > ba.y1 + tol) return false;
  const near = (p: XY, ring: XY[]) => {
    for (let i = 0; i < ring.length; i += 1) if (M.projectOnSegment(p, ring[i]!, ring[(i + 1) % ring.length]!).d <= tol) return true;
    return false;
  };
  let hits = 0;
  for (const p of a) if (near(p, b) && ++hits >= 2) return true;
  for (const p of b) if (near(p, a) && ++hits >= 2) return true;
  return false;
}

export interface Politics {
  /** Each nation's and province's nation (a nation is its own). */
  nationOf: Map<string, string>;
  /** Regions of the same level next to each other. */
  neighbours: Map<string, string[]>;
  /** Each edge shared by two regions or more: its corners and the regions. */
  edges: Map<string, { a: string; b: string; regions: string[] }>;
  /** The political look's colour of each nation and province (when the map has the look on). */
  colour: Map<string, string>;
  /** The edges of nations whose coast is drawn, by nation. */
  coasts: Map<string, [string, string][]>;
}

const cache = new WeakMap<WorldMap, Politics>();

/** A map's politics, worked out once per version of the map. */
export function politics(map: WorldMap): Politics {
  const known = cache.get(map);
  if (known) return known;
  const points = M.pointMap(map);
  const realm = map.regions.filter((g) => g.realm);
  const rings = new Map(realm.map((g) => [g.id, M.ringOf(map, g, points)]));
  const nations = realm.filter(isNation);

  // Which nation each province is in: its own choice, else the smallest nation round its middle.
  const nationOf = new Map<string, string>();
  for (const n of nations) nationOf.set(n.id, n.id);
  for (const g of realm.filter(isProvince)) {
    if (g.realm!.within && nations.some((n) => n.id === g.realm!.within)) {
      nationOf.set(g.id, g.realm!.within);
      continue;
    }
    const ring = rings.get(g.id)!;
    if (ring.length < 3) continue;
    const c = M.ringCentre(ring);
    let best: string | undefined;
    let bestArea = Infinity;
    for (const n of nations) {
      const nr = rings.get(n.id)!;
      if (nr.length < 3 || !M.insideRing(c, nr)) continue;
      const area = Math.abs(M.ringArea(nr));
      if (area < bestArea) {
        best = n.id;
        bestArea = area;
      }
    }
    if (best) nationOf.set(g.id, best);
  }

  // Shared edges.
  const edges = new Map<string, { a: string; b: string; regions: string[] }>();
  for (const g of realm) {
    const n = g.points.length;
    for (let i = 0; i < n; i += 1) {
      const a = g.points[i]!;
      const b = g.points[(i + 1) % n]!;
      const key = edgeKey(a, b);
      const e = edges.get(key) ?? { a: a < b ? a : b, b: a < b ? b : a, regions: [] };
      if (!e.regions.includes(g.id)) e.regions.push(g.id);
      edges.set(key, e);
    }
  }
  // A nation's edges no other nation shares (its own provinces may), for its coast line.
  const lone = new Map<string, [string, string][]>();
  const byId = new Map(realm.map((g) => [g.id, g]));
  for (const [k, e] of edges) {
    const owners = new Set(e.regions.map((id) => nationOf.get(id) ?? id));
    if (owners.size === 1) {
      const g = byId.get([...owners][0]!);
      if (g && isNation(g) && g.realm?.coast && e.regions.includes(g.id)) lone.set(g.id, [...(lone.get(g.id) ?? []), [e.a, e.b]]);
    }
    if (e.regions.length < 2) edges.delete(k);
  }

  // Neighbours of the same level: a shared edge, or edges drawn within a whisker of each other.
  const neighbours = new Map<string, string[]>(realm.map((g) => [g.id, []]));
  const link = (x: string, y: string) => {
    if (!neighbours.get(x)!.includes(y)) neighbours.get(x)!.push(y);
    if (!neighbours.get(y)!.includes(x)) neighbours.get(y)!.push(x);
  };
  const level = new Map(realm.map((g) => [g.id, g.realm!.level]));
  for (const e of edges.values()) for (const x of e.regions) for (const y of e.regions) if (x < y && level.get(x) === level.get(y)) link(x, y);
  const tol = Math.max(map.picture.width, map.picture.height) * 0.004;
  for (let i = 0; i < realm.length; i += 1)
    for (let j = i + 1; j < realm.length; j += 1) {
      const x = realm[i]!;
      const y = realm[j]!;
      if (x.realm!.level !== y.realm!.level || neighbours.get(x.id)!.includes(y.id)) continue;
      const rx = rings.get(x.id)!;
      const ry = rings.get(y.id)!;
      if (rx.length >= 3 && ry.length >= 3 && touching(rx, ry, tol)) link(x.id, y.id);
    }

  // The political look: each nation the first free colour from its own starting place in the palette, the most
  // crowded first, so no two neighbours share one; provinces in shades of their nation's, neighbours apart.
  const colour = new Map<string, string>();
  const palette = POLITICAL_PALETTES.find((p) => p.id === map.carto?.political?.palette)?.colors ?? POLITICAL_PALETTES[0]!.colors;
  const order = [...nations].sort((a, b) => neighbours.get(b.id)!.length - neighbours.get(a.id)!.length || map.regions.indexOf(a) - map.regions.indexOf(b));
  const slot = new Map<string, number>();
  for (const n of order) {
    const taken = new Set(neighbours.get(n.id)!.map((x) => slot.get(x)).filter((x): x is number => x !== undefined));
    const start = hashOf(n.id) % palette.length;
    let k = -1;
    for (let i = 0; i < palette.length && k < 0; i += 1) if (!taken.has((start + i) % palette.length)) k = (start + i) % palette.length;
    // More neighbours than colours: carry on with shades of the palette.
    for (let i = palette.length; k < 0; i += 1) if (!taken.has(i)) k = i;
    slot.set(n.id, k);
    const base = palette[k % palette.length]!;
    colour.set(n.id, k < palette.length ? base : shade(base, Math.floor(k / palette.length) % 2 ? -0.22 : 0.3));
  }
  const SHADES = [0.2, -0.14, 0.38, -0.26];
  const shadeSlot = new Map<string, number>();
  for (const g of realm.filter(isProvince)) {
    const nation = nationOf.get(g.id);
    const base = nation ? colour.get(nation) : undefined;
    if (!base) continue;
    const taken = new Set(neighbours.get(g.id)!.filter((x) => nationOf.get(x) === nation).map((x) => shadeSlot.get(x)).filter((x): x is number => x !== undefined));
    let k = 0;
    while (taken.has(k) && k < SHADES.length - 1) k += 1;
    shadeSlot.set(g.id, k);
    colour.set(g.id, shade(base, SHADES[k]!));
  }

  const out: Politics = { nationOf, neighbours, edges, colour, coasts: lone };
  cache.set(map, out);
  return out;
}

const drawnCache = new WeakMap<WorldMap, MapRegion[]>();

/**
 * The regions as they're drawn: with the political look on, nations and provinces take its colours; and a province's
 * name that would sit on its nation's is moved off it, above or below.
 */
export function regionsAsDrawn(map: WorldMap): MapRegion[] {
  if (!map.regions.some((g) => g.realm)) return map.regions;
  const known = drawnCache.get(map);
  if (known) return known;
  const p = politics(map);
  const political = !!map.carto?.political;
  const points = M.pointMap(map);
  const box = (g: MapRegion) => {
    if (!g.label) return null;
    const c = M.ringCentre(M.ringOf(map, g, points));
    const s = g.label.style.size;
    return { x: c.x + g.label.dx, y: c.y + g.label.dy, w: g.label.text.length * s * (0.62 + (g.label.style.spacing ?? 0)), h: s * 1.25 };
  };
  const byId = new Map(map.regions.map((g) => [g.id, g]));
  const out = map.regions.map((g) => {
    const c = political && g.realm ? p.colour.get(g.id) : undefined;
    let next = c ? { ...g, fill: c, pattern: 'solid' as const, opacity: isNation(g) ? 0.5 : 0.3 } : g;
    if (isProvince(g) && g.label) {
      const nation = byId.get(p.nationOf.get(g.id) ?? '');
      const a = box(g);
      const b = nation ? box(nation) : null;
      if (a && b && Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) {
        const below = a.y >= b.y;
        const to = below ? b.y + (b.h + a.h) / 2 + a.h * 0.2 : b.y - (b.h + a.h) / 2 - a.h * 0.2;
        next = { ...next, label: { ...g.label, dy: Math.round(g.label.dy + (to - a.y)) } };
      }
    }
    return next;
  });
  // Nothing moved or coloured: the map's own list, as it is.
  const result = out.every((g, i) => g === map.regions[i]) ? map.regions : out;
  drawnCache.set(map, result);
  return result;
}

/** A region's neighbours (of its own level), by id. */
export const neighboursOf = (map: WorldMap, regionId: string) => politics(map).neighbours.get(regionId) ?? [];
/** A province's nation (a nation is its own), or undefined. */
export function nationOfRegion(map: WorldMap, regionId: string): MapRegion | undefined {
  const id = politics(map).nationOf.get(regionId);
  return id ? map.regions.find((g) => g.id === id) : undefined;
}
/** A nation's provinces, in the map's order. */
export const provincesOf = (map: WorldMap, nationId: string) => map.regions.filter((g) => isProvince(g) && politics(map).nationOf.get(g.id) === nationId);

/** The style a border between two regions is drawn in, when it's been given one. */
export function borderBetween(map: WorldMap, x: string, y: string): BorderStyle | undefined {
  const [a, b] = x < y ? [x, y] : [y, x];
  return map.borders?.find((g) => g.a === a && g.b === b)?.style;
}
/** Sets (or, with null, clears) the style of the border between two regions. */
export function setBorder(map: WorldMap, x: string, y: string, style: BorderStyle | null): WorldMap {
  const [a, b] = x < y ? [x, y] : [y, x];
  const rest = (map.borders ?? []).filter((g) => !(g.a === a && g.b === b));
  const borders = style ? [...rest, { a, b, style }] : rest;
  const { borders: _old, ...without } = map;
  return borders.length ? { ...without, borders } : without;
}

// ---- Border lines ----

export interface BorderLine {
  /** `coast`: a nation's own edge drawn as a line. */
  style: BorderStyle | 'coast';
  /** The two nations (or provinces) it runs between. */
  between: [string, string];
  points: XY[];
}

/**
 * The borders to draw: every edge two regions share, by its style. Between nations (or provinces of different
 * nations) a national border unless that pair, or those nations, were given another style; between provinces of one
 * nation a provincial one. An edge nobody else shares (a coast, the edge of the known land) and a nation's edge its
 * own province shares are left alone. Joined into lines, stretch by stretch.
 */
export function borderLines(map: WorldMap, visible: Set<string> = M.visibleLayers(map)): BorderLine[] {
  const p = politics(map);
  const byId = new Map(map.regions.map((g) => [g.id, g]));
  const points = M.pointMap(map);
  const groups = new Map<string, { style: BorderStyle | 'coast'; between: [string, string]; edges: [string, string][] }>();
  // Coasts drawn as lines.
  for (const [id, list] of p.coasts) if (visible.has(byId.get(id)?.layerId ?? '')) groups.set(`coast|${id}`, { style: 'coast', between: [id, id], edges: list });
  for (const e of p.edges.values()) {
    const regions = e.regions.filter((id) => visible.has(byId.get(id)!.layerId));
    if (regions.length < 2) continue;
    const nationsHere = [...new Set(regions.map((id) => p.nationOf.get(id) ?? id))];
    let style: BorderStyle | undefined;
    let between: [string, string] | undefined;
    if (nationsHere.length >= 2) {
      // The most particular style given wins: between these two regions, else between their nations.
      for (const x of regions) for (const y of regions) if (!style && x < y && (p.nationOf.get(x) ?? x) !== (p.nationOf.get(y) ?? y)) style = borderBetween(map, x, y);
      const [n1, n2] = nationsHere.sort();
      style ??= borderBetween(map, n1!, n2!) ?? 'national';
      between = [n1!, n2!];
    } else {
      const provinces = regions.filter((id) => isProvince(byId.get(id)!)).sort();
      if (provinces.length < 2) continue;
      style = borderBetween(map, provinces[0]!, provinces[1]!) ?? 'provincial';
      between = [provinces[0]!, provinces[1]!];
    }
    const key = `${style}|${between.join('|')}`;
    const g = groups.get(key) ?? { style, between, edges: [] };
    g.edges.push([e.a, e.b]);
    groups.set(key, g);
  }
  const out: BorderLine[] = [];
  for (const g of groups.values()) {
    // Join the edges into lines.
    const next = new Map<string, string[]>();
    for (const [a, b] of g.edges) {
      next.set(a, [...(next.get(a) ?? []), b]);
      next.set(b, [...(next.get(b) ?? []), a]);
    }
    const used = new Set<string>();
    const walk = (from: string) => {
      const line = [from];
      let at = from;
      for (;;) {
        const step = (next.get(at) ?? []).find((x) => !used.has(edgeKey(at, x)));
        if (!step) break;
        used.add(edgeKey(at, step));
        line.push(step);
        at = step;
      }
      return line;
    };
    // Ends first (a stretch with two ends), then what's left (a ring all round, like an enclave).
    const starts = [...next.keys()].filter((k) => next.get(k)!.length !== 2);
    for (const s of [...starts, ...next.keys()]) {
      while ((next.get(s) ?? []).some((x) => !used.has(edgeKey(s, x)))) {
        const ids = walk(s);
        const pts = ids.map((id) => points.get(id)).filter((q): q is M.MapPoint => !!q);
        if (pts.length >= 2) out.push({ style: g.style, between: g.between, points: pts });
      }
    }
  }
  return out;
}

const BORDER_INK = { national: '#3a2e28', provincial: '#4a3e36', disputed: '#9b2c2c', control: '#9b2c2c', coast: '#3a2e28' } as const;
const f = (n: number) => (Math.round(n * 100) / 100).toString();
const lineD = (pts: XY[]) => pts.map((q, i) => `${i ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`).join('');

/** How a border style is drawn at a unit `u` (a screen pixel on the stage, a share of the picture elsewhere). */
export function borderStroke(style: BorderStyle | 'coast', u: number, night = false): { color: string; width: number; dash?: string; halo?: number } {
  const ink = night ? (style === 'disputed' || style === 'control' ? '#f08a7e' : '#ece6d6') : BORDER_INK[style];
  if (style === 'coast') return { color: ink, width: 1.6 * u };
  if (style === 'national') return { color: ink, width: 2.2 * u, halo: 5 * u };
  if (style === 'provincial') return { color: ink, width: 1.1 * u, dash: `${f(4 * u)} ${f(3 * u)}` };
  if (style === 'disputed') return { color: ink, width: 2 * u, dash: `${f(8 * u)} ${f(5 * u)}`, halo: 4.5 * u };
  return { color: ink, width: 2 * u, dash: `${f(10 * u)} ${f(3 * u)} ${f(2 * u)} ${f(3 * u)}`, halo: 4.5 * u };
}

/** The borders and capitals as SVG, at unit `u`. */
export function bordersMarkup(map: WorldMap, u: number, visible: Set<string> = M.visibleLayers(map)): string {
  if (!map.regions.some((g) => g.realm)) return '';
  const night = map.carto?.style === 'night';
  const paper = night ? '#1d2433' : '#f5efe2';
  let halos = '';
  let lines = '';
  for (const b of borderLines(map, visible)) {
    const s = borderStroke(b.style, u, night);
    const d = lineD(b.points);
    if (s.halo) halos += `<path d="${d}" fill="none" stroke="${paper}" stroke-opacity="0.55" stroke-width="${f(s.halo)}" stroke-linejoin="round" stroke-linecap="round"/>`;
    lines += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${f(s.width)}" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ' stroke-linecap="round"'}/>`;
  }
  return halos + lines + capitalsMarkup(map, u, visible);
}

/** The capitals' marks, under their pins: a star for a nation's, a dot for a province's. */
export function capitalsMarkup(map: WorldMap, u: number, visible: Set<string> = M.visibleLayers(map)): string {
  const night = map.carto?.style === 'night';
  const ink = night ? '#ece6d6' : '#3a2e28';
  const paper = night ? '#1d2433' : '#f5efe2';
  let s = '';
  for (const g of map.regions) {
    if (!g.realm?.capital || !visible.has(g.layerId)) continue;
    const pin = map.pins.find((p) => p.id === g.realm!.capital);
    if (!pin || !visible.has(pin.layerId)) continue;
    if (isNation(g)) {
      const r = 8 * u;
      const star = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.27 : r * 0.62;
        return `${f(pin.x + Math.cos(a) * rr)},${f(pin.y + Math.sin(a) * rr)}`;
      }).join(' ');
      s += `<g class="world-capital" data-pin="${pin.id}"><circle cx="${f(pin.x)}" cy="${f(pin.y)}" r="${f(r)}" fill="${paper}" stroke="${ink}" stroke-width="${f(1.6 * u)}"/><polygon points="${star}" fill="${ink}"/></g>`;
    } else {
      s += `<g class="world-capital" data-pin="${pin.id}"><circle cx="${f(pin.x)}" cy="${f(pin.y)}" r="${f(5.5 * u)}" fill="${paper}" stroke="${ink}" stroke-width="${f(1.3 * u)}"/><circle cx="${f(pin.x)}" cy="${f(pin.y)}" r="${f(2.2 * u)}" fill="${ink}"/></g>`;
    }
  }
  return s;
}

/** The regions whose capital a pin is. */
export const capitalOf = (map: WorldMap, pinId: string) => map.regions.filter((g) => g.realm?.capital === pinId);

// ---- A nation's name across it ----

/** A label that runs across a region along its length, sized to fit: how maps letter nations. */
export function nameAcross(map: WorldMap, region: MapRegion, text: string): M.RegionLabel {
  const ring = M.ringOf(map, region);
  const c = M.ringCentre(ring);
  // The region's long axis, from how its corners spread.
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of ring) {
    sxx += (p.x - c.x) ** 2;
    syy += (p.y - c.y) ** 2;
    sxy += (p.x - c.x) * (p.y - c.y);
  }
  let angle = (0.5 * Math.atan2(2 * sxy, sxx - syy) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  angle = Math.max(-35, Math.min(35, angle));
  const rad = (angle * Math.PI) / 180;
  const along = ring.map((p) => (p.x - c.x) * Math.cos(rad) + (p.y - c.y) * Math.sin(rad));
  const across = ring.map((p) => -(p.x - c.x) * Math.sin(rad) + (p.y - c.y) * Math.cos(rad));
  const length = Math.max(...along) - Math.min(...along);
  const depth = Math.max(...across) - Math.min(...across);
  const spacing = 0.45;
  const letters = Math.max(3, text.length);
  const size = Math.round(Math.max(10, Math.min(depth * 0.35, (length * 0.72) / (letters * (0.62 + spacing)))));
  return {
    text,
    dx: 0,
    dy: 0,
    style: { font: 'serif', size, color: '#2b2320', outline: '#f5efe2', outlineWidth: 3, rotation: Math.round(angle), spacing },
  };
}

// ---- The ruler, from the nation's card ----

const RULES = /ruler|leader|led by|govern|head of|king|queen|monarch|president|sovereign|emperor|empress|chief|council|regime|ruled|ruling|lord|sultan|tsar|khan|chancellor|prime minister/i;

/**
 * Who rules a nation, from its card's fields whose names say so (Ruler, Government, Ruled by, Led by…), or null.
 * `properties` are the card's type's, its parent types' included (propertiesOf).
 */
export function rulerOf(card: Card | undefined, properties: readonly PropertyDef[], cardName: (id: string) => string | undefined): { label: string; value: string } | null {
  if (!card) return null;
  for (const prop of properties) {
    if (!RULES.test(prop.name)) continue;
    const v = card.values[prop.id];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    const words = (Array.isArray(v) ? v : [v]).map((x) => (prop.kind === 'reference' ? cardName(String(x)) ?? '' : String(x))).filter(Boolean);
    if (words.length) return { label: prop.name, value: words.join(', ') };
  }
  return null;
}

// ---- The legend ----

export interface NationLegend {
  nations: { id: string; name: string; color: string }[];
  borders: BorderStyle[];
}

/** The legend's nations (as drawn) and the kinds of border on the map. */
export function nationLegend(map: WorldMap, name: (g: MapRegion) => string | undefined): NationLegend {
  const drawn = regionsAsDrawn(map);
  const visible = M.visibleLayers(map);
  const nations = drawn.filter((g) => isNation(g) && visible.has(g.layerId)).map((g) => ({ id: g.id, name: name(g) ?? '', color: g.fill })).filter((n) => n.name);
  const styles = new Set(borderLines(map, visible).map((b) => b.style));
  return { nations, borders: BORDER_STYLES.map((b) => b.id).filter((id) => styles.has(id)) };
}
