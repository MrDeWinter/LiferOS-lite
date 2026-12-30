import { assetById, assetMarkup, DEFAULT_INK, type AssetHref } from './mapAssets';
import { unitOf, type CartoAt, type CartoPiece, type LabelStyle, type MapCartography, type MapDecoration, type MapLabel, type Spot, type WorldMap, type XY } from './maps';
import { districtKindOf } from './city';
import { lineKindOf, smoothLine } from './paint';
import { routeKindsUsed, routesMarkup, type RouteKind } from './routes';
import { borderLines, borderStroke, borderStyleOf, isProvince, regionsAsDrawn } from './nations';
import type { JourneyDrawn } from './journeys';
import type { TypeColor } from './model';

/**
 * What LiferOS draws over a map's picture, as SVG markup in the picture's
 * own pixels: its decorations (LiferOS's assets), labels that follow a curve, and the map maker's furniture (the style
 * over the whole map, a grid, a frame, a title, a compass, a scale bar and a legend). Pure: the stage, a saved
 * picture, a published site and the phone all draw from it, so a map looks the same everywhere.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n: number) => Math.round(n * 10) / 10;
const idSafe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '');

export const LABEL_FONT: Record<LabelStyle['font'], string> = {
  serif: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
  sans: "'Avenir Next', 'Segoe UI', system-ui, sans-serif",
  hand: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
  mono: "'SF Mono', Consolas, monospace",
};

// ---- Decorations ----

/** One decoration as SVG markup, centred on its place. */
export function decorationMarkup(d: MapDecoration, href?: AssetHref): string {
  const k = d.size / 100;
  return `<g transform="translate(${f(d.x)} ${f(d.y)})${d.rotation ? ` rotate(${d.rotation})` : ''} scale(${d.flip ? -k : k} ${k})"${d.opacity < 1 ? ` opacity="${d.opacity}"` : ''}><g transform="translate(-50 -50)">${assetMarkup(d.asset, { ...(d.ink ? { ink: d.ink } : {}), ...(d.fill ? { fill: d.fill } : {}) }, href)}</g></g>`;
}

/** A placed asset's name under it: its own name, else its card's. Sized to the asset, 12 px at least. */
export function decorationNameMarkup(d: MapDecoration, name: string, night = false): string {
  if (!name) return '';
  const size = Math.max(12, Math.min(64, d.size * 0.2));
  const y = d.y + d.size / 2 + size * 0.95;
  return `<text x="${f(d.x)}" y="${f(y)}" text-anchor="middle" font-family="${esc(LABEL_FONT.serif)}" font-size="${f(size)}" font-weight="600" fill="${night ? '#ece6d6' : '#2b2320'}" stroke="${night ? '#1d2433' : '#f5efe2'}" stroke-width="${f(size * 0.16)}" paint-order="stroke" stroke-linejoin="round">${esc(name)}</text>`;
}

// ---- Labels along a curve ----

/** How far apart a label's letters are, in pixels. */
export const letterSpacing = (st: LabelStyle) => (st.spacing !== undefined ? st.spacing * st.size : st.spaced ? st.size * 0.28 : 0);
/** About how wide a label's words are (no measuring in pure code: a serif's average letter is about 0.55 of its size). */
export const labelWidth = (text: string, st: LabelStyle) => text.length * (st.size * 0.55 + letterSpacing(st));

/** The path a curved label's words follow, or null for a straight one. Words read left to right whichever way it was drawn. */
export function labelPathD(l: Pick<MapLabel, 'x' | 'y' | 'text' | 'style' | 'curve' | 'path'>): string | null {
  if (l.path && l.path.length >= 2) {
    let pts: [number, number][] = l.path.map((p) => [p.x, p.y]);
    if (pts[0]![0] > pts[pts.length - 1]![0]) pts = [...pts].reverse();
    const smooth = smoothLine(pts, 3);
    return `M${smooth.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')}`;
  }
  if (!l.curve) return null;
  const w = Math.max(l.style.size * 2, labelWidth(l.text, l.style)) * 1.1;
  const h = (l.curve / 100) * w * 0.55;
  // Rising from both ends to the middle (or sinking), centred on the label's place; the words sit on it.
  return `M${f(l.x - w / 2)} ${f(l.y + h / 2)} Q${f(l.x)} ${f(l.y - h * 1.5)} ${f(l.x + w / 2)} ${f(l.y + h / 2)}`;
}

/** A curved label as SVG markup (its path in the markup's own defs). */
export function curvedLabelMarkup(l: MapLabel, mapId: string): string {
  const d = labelPathD(l);
  if (!d) return '';
  const id = `lp-${idSafe(mapId)}-${idSafe(l.id)}`;
  const st = l.style;
  const spacing = letterSpacing(st);
  const rot = st.rotation && !l.path ? ` transform="rotate(${st.rotation} ${f(l.x)} ${f(l.y)})"` : '';
  return `<g${rot}><defs><path id="${id}" d="${d}"/></defs><text font-family="${esc(LABEL_FONT[st.font])}" font-size="${st.size}"${st.italic ? ' font-style="italic"' : ''} font-weight="${st.bold ? 700 : 500}"${spacing ? ` letter-spacing="${f(spacing)}"` : ''} fill="${st.color}" stroke="${st.outline}" stroke-width="${f((st.outlineWidth * st.size) / 14)}" stroke-linejoin="round" paint-order="stroke" dominant-baseline="central"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(l.text)}</textPath></text></g>`;
}

// ---- The style over the whole map ----

export const STYLE_FILTER: Record<MapCartography['style'], string> = {
  plain: '',
  parchment: 'sepia(0.55) saturate(0.8) contrast(1.04)',
  atlas: 'saturate(1.35) contrast(1.06)',
  modern: 'saturate(0.55) contrast(1.12) brightness(1.05)',
  night: 'brightness(0.55) saturate(0.6)',
};

/** What a style lays over the picture (a tint and a vignette), as markup. */
export function styleMarkup(map: Pick<WorldMap, 'id' | 'picture'>, style: MapCartography['style']): string {
  const { width: w, height: h } = map.picture;
  const id = `vg-${idSafe(map.id)}`;
  const vignette = (color: string, strength: number) =>
    `<defs><radialGradient id="${id}" cx="50%" cy="50%" r="72%"><stop offset="55%" stop-color="${color}" stop-opacity="0"/><stop offset="100%" stop-color="${color}" stop-opacity="${strength}"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`;
  if (style === 'parchment') return `<rect width="${w}" height="${h}" fill="#e9d6a4" opacity="0.28" style="mix-blend-mode:multiply"/>${vignette('#5a3a18', 0.45)}`;
  if (style === 'night') return `<rect width="${w}" height="${h}" fill="#1b2a5a" opacity="0.5" style="mix-blend-mode:multiply"/>${vignette('#000000', 0.5)}`;
  if (style === 'modern') return vignette('#000000', 0.08);
  return '';
}

// ---- Lanes ----

/** A map's routes (roads, railways, trade routes, hyperlanes…), in its picture's pixels. Only pins on `shown` layers. */
export function laneMarkup(map: Pick<WorldMap, 'pins' | 'lanes' | 'picture'>, shown?: ReadonlySet<string>, own: readonly RouteKind[] = []): string {
  return routesMarkup(map, own, shown);
}

// ---- A grid ----

/** A square or hex grid over the map, in its scale's units (or pixels without one). Nothing when the cells would be too small to see. */
export function gridMarkup(map: Pick<WorldMap, 'picture' | 'scale'>, grid: NonNullable<MapCartography['grid']>): string {
  const { width: w, height: h } = map.picture;
  if (grid.kind === 'latlong') {
    // A whole planet drawn as a world map (equirectangular): the picture is 360° by 180°. The equator and the first
    // meridian a little stronger.
    const deg = Math.min(90, Math.max(5, grid.size));
    const sw0 = Math.max(1, Math.min(w, h) / 900);
    let d = '';
    let strong = '';
    for (let lon = -180 + deg; lon < 180; lon += deg) (Math.abs(lon) < 0.01 ? (s: string) => (strong += s) : (s: string) => (d += s))(`M${f(((lon + 180) / 360) * w)} 0V${h}`);
    for (let lat = -90 + deg; lat < 90; lat += deg) (Math.abs(lat) < 0.01 ? (s: string) => (strong += s) : (s: string) => (d += s))(`M0 ${f(((90 - lat) / 180) * h)}H${w}`);
    if (180 % deg) strong += `M0 ${f(h / 2)}H${w}M${f(w / 2)} 0V${h}`;
    return `<svg x="0" y="0" width="${w}" height="${h}" overflow="hidden"><path d="${d}" fill="none" stroke="${grid.color}" stroke-width="${f(sw0)}" opacity="${grid.opacity}"/><path d="${strong}" fill="none" stroke="${grid.color}" stroke-width="${f(sw0 * 2)}" opacity="${grid.opacity}"/></svg>`;
  }
  const km = map.scale ? grid.size * unitOf(map.scale.unit).km : 0;
  const cell = map.scale ? km / map.scale.kmPerPx : grid.size;
  if (!(cell >= 6) || (w / cell) * (h / cell) > 20_000) return '';
  const sw = f(Math.max(1, Math.min(w, h) / 900));
  let d = '';
  if (grid.kind === 'square') {
    for (let x = cell; x < w; x += cell) d += `M${f(x)} 0V${h}`;
    for (let y = cell; y < h; y += cell) d += `M0 ${f(y)}H${w}`;
  } else {
    // Flat-topped hexes `cell` across their flats.
    const r = cell / Math.sqrt(3);
    const dx = r * 1.5;
    const dy = cell;
    for (let col = 0, x = 0; x < w + r; col += 1, x = col * dx) {
      for (let y = col % 2 ? dy / 2 : 0; y < h + dy; y += dy) {
        d += `M${f(x + r)} ${f(y)}L${f(x + r / 2)} ${f(y - dy / 2)}L${f(x - r / 2)} ${f(y - dy / 2)}L${f(x - r)} ${f(y)}`;
      }
    }
  }
  // A nested viewport keeps the grid inside the picture.
  return `<svg x="0" y="0" width="${w}" height="${h}" overflow="hidden"><path d="${d}" fill="none" stroke="${grid.color}" stroke-width="${sw}" opacity="${grid.opacity}"/></svg>`;
}

// ---- Frame, title, compass, scale bar, legend ----

/**
 * Where something `bw` by `bh` goes: its top-left corner. At a spot along the edges, or, once dragged, with
 * its middle where it was let go, kept wholly on the picture.
 */
function spotAt(spot: Spot, w: number, h: number, bw: number, bh: number, m: number, at?: CartoAt): XY {
  if (at) {
    const clamp = (n: number, hi: number) => Math.min(Math.max(0, hi), Math.max(0, n));
    return { x: clamp(at.x * w - bw / 2, w - bw), y: clamp(at.y * h - bh / 2, h - bh) };
  }
  const x = spot.endsWith('left') ? m : spot.endsWith('right') ? w - m - bw : (w - bw) / 2;
  const y = spot.startsWith('top') ? m : spot.startsWith('bottom') ? h - m - bh : (h - bh) / 2;
  return { x, y };
}

/** A piece of furniture, marked so the map stage can drag it. */
const piece = (id: CartoPiece, inner: string) => (inner ? `<g data-hit="carto" data-id="${id}">${inner}</g>` : '');

function frameMarkup(style: MapCartography['frame'], color: string, w: number, h: number, u: number): string {
  const r = (inset: number, sw: number, extra = '') => `<rect x="${f(inset)}" y="${f(inset)}" width="${f(w - inset * 2)}" height="${f(h - inset * 2)}" fill="none" stroke="${color}" stroke-width="${f(sw)}"${extra}/>`;
  if (style === 'line') return r(u * 6, u * 2);
  if (style === 'double') return r(u * 5, u * 3) + r(u * 11, u * 1.2);
  if (style === 'rope') return r(u * 7, u * 4, ` stroke-dasharray="${f(u * 5)} ${f(u * 3)}"`) + r(u * 7, u * 4, ` stroke-dasharray="${f(u * 5)} ${f(u * 3)}" stroke-dashoffset="${f(u * 4)}" opacity="0.45"`);
  if (style === 'ornate') {
    const c = u * 110;
    const corner = (x: number, y: number, rot: number) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${rot}) scale(${f(c / 100)})">${assetMarkup('corner-leaf', { ink: color })}</g>`;
    return r(u * 5, u * 3) + r(u * 12, u * 1.4) + corner(u * 8, u * 8, 0) + corner(w - u * 8, u * 8, 90) + corner(w - u * 8, h - u * 8, 180) + corner(u * 8, h - u * 8, 270);
  }
  if (style === 'chequer') {
    // An old atlas's neat-line: a band of alternating blocks.
    const band = u * 10;
    const step = Math.max(band * 3, Math.min(w, h) / 24);
    let blocks = '';
    for (let x = band, i = 0; x < w - band; x += step, i += 1) if (i % 2 === 0) blocks += `<rect x="${f(x)}" y="${f(u * 4)}" width="${f(Math.min(step, w - band - x))}" height="${f(band - u * 4)}"/><rect x="${f(x)}" y="${f(h - band)}" width="${f(Math.min(step, w - band - x))}" height="${f(band - u * 4)}"/>`;
    for (let y = band, i = 0; y < h - band; y += step, i += 1) if (i % 2 === 0) blocks += `<rect x="${f(u * 4)}" y="${f(y)}" width="${f(band - u * 4)}" height="${f(Math.min(step, h - band - y))}"/><rect x="${f(w - band)}" y="${f(y)}" width="${f(band - u * 4)}" height="${f(Math.min(step, h - band - y))}"/>`;
    return `<g fill="${color}">${blocks}</g>` + r(u * 4, u * 1.4) + r(band, u * 1.4);
  }
  if (style === 'scifi') {
    const s = u * 60;
    const m = u * 8;
    const br = (x: number, y: number, dx: number, dy: number) => `<path d="M${f(x)} ${f(y + dy * s)}V${f(y)}H${f(x + dx * s)}" fill="none" stroke="${color}" stroke-width="${f(u * 4)}"/>`;
    let ticks = '';
    for (let x = m + s * 1.5; x < w - m - s; x += s / 2) ticks += `M${f(x)} ${f(m)}v${f(u * 8)}M${f(x)} ${f(h - m)}v${f(-u * 8)}`;
    return r(m, u * 1.2, ' opacity="0.6"') + br(m, m, 1, 1) + br(w - m, m, -1, 1) + br(m, h - m, 1, -1) + br(w - m, h - m, -1, -1) + `<path d="${ticks}" stroke="${color}" stroke-width="${f(u)}" opacity="0.6"/>`;
  }
  return '';
}

function titleMarkup(text: string, t: NonNullable<MapCartography['title']>, w: number, h: number, u: number, ink: string, paper = '#f5efe2'): string {
  const size = u * 46 * t.size;
  const tw = text.length * size * 0.58 + size * 1.6;
  const th = size * 1.9;
  const pad = t.look === 'scroll' || t.look === 'banner' ? size * 1.2 : 0;
  const at = spotAt(t.spot, w, h, tw + pad * 2, th, u * 24, t.at);
  const x = at.x + pad;
  const y = at.y;
  const cx = x + tw / 2;
  const cy = y + th / 2;
  let back = '';
  if (t.look === 'banner') {
    const fold = size * 0.9;
    back =
      `<path d="M${f(x - pad)} ${f(y + th * 0.25)}H${f(x + fold)}V${f(y + th * 1.05)}H${f(x - pad)}L${f(x - pad + fold * 0.6)} ${f(y + th * 0.65)}Z" fill="#c9a07a" stroke="${ink}" stroke-width="${f(u * 2)}" stroke-linejoin="round"/>` +
      `<path d="M${f(x + tw + pad)} ${f(y + th * 0.25)}H${f(x + tw - fold)}V${f(y + th * 1.05)}H${f(x + tw + pad)}L${f(x + tw + pad - fold * 0.6)} ${f(y + th * 0.65)}Z" fill="#c9a07a" stroke="${ink}" stroke-width="${f(u * 2)}" stroke-linejoin="round"/>` +
      `<rect x="${f(x)}" y="${f(y)}" width="${f(tw)}" height="${f(th)}" fill="#f3e6c8" stroke="${ink}" stroke-width="${f(u * 2.4)}"/>`;
  } else if (t.look === 'scroll') {
    const rr = th * 0.36;
    back =
      `<rect x="${f(x)}" y="${f(y)}" width="${f(tw)}" height="${f(th)}" fill="#f3e6c8" stroke="${ink}" stroke-width="${f(u * 2.4)}"/>` +
      [x, x + tw].map((sx) => `<ellipse cx="${f(sx)}" cy="${f(cy)}" rx="${f(rr * 0.7)}" ry="${f(th / 2 + u * 6)}" fill="#e2cfa4" stroke="${ink}" stroke-width="${f(u * 2.4)}"/><ellipse cx="${f(sx)}" cy="${f(cy)}" rx="${f(rr * 0.25)}" ry="${f(th / 2 - u * 4)}" fill="none" stroke="${ink}" stroke-width="${f(u * 1.2)}"/>`).join('');
  } else if (t.look === 'plaque') {
    back = `<rect x="${f(x)}" y="${f(y)}" width="${f(tw)}" height="${f(th)}" rx="${f(size * 0.4)}" fill="#f7f1e3" stroke="${ink}" stroke-width="${f(u * 3)}"/><rect x="${f(x + u * 8)}" y="${f(y + u * 8)}" width="${f(tw - u * 16)}" height="${f(th - u * 16)}" rx="${f(size * 0.3)}" fill="none" stroke="${ink}" stroke-width="${f(u * 1.2)}"/>`;
  }
  const halo = t.look === 'plain' ? ` stroke="${paper}" stroke-width="${f(size * 0.18)}" paint-order="stroke" stroke-linejoin="round"` : '';
  return `${back}<text x="${f(cx)}" y="${f(cy)}" text-anchor="middle" dominant-baseline="central" font-family="${esc(LABEL_FONT.serif)}" font-size="${f(size)}" font-weight="600" letter-spacing="${f(size * 0.08)}" fill="${ink}"${halo}>${esc(text)}</text>`;
}

/** A round length for a scale bar about `target` long (1, 2 or 5 times a power of ten). */
export function niceLength(target: number): number {
  if (!(target > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(target));
  const n = target / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}
const numberWords = (n: number) => (n >= 1 ? new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(n) : String(Number(n.toPrecision(2))));

function scaleBarMarkup(map: Pick<WorldMap, 'picture' | 'scale'>, spot: Spot, w: number, h: number, u: number, ink: string, paper = '#f5efe2', dragged?: CartoAt): string {
  if (!map.scale) return '';
  const perPx = map.scale.kmPerPx / unitOf(map.scale.unit).km;
  const length = niceLength(w * 0.2 * perPx);
  const px = length / perPx;
  const bh = u * 10;
  const size = u * 22;
  const at = spotAt(spot, w, h, px, bh + size * 2.4, u * 30, dragged);
  let bar = '';
  for (let i = 0; i < 4; i += 1) bar += `<rect x="${f(at.x + (px / 4) * i)}" y="${f(at.y + size * 1.3)}" width="${f(px / 4)}" height="${f(bh)}" fill="${i % 2 ? paper : ink}" stroke="${ink}" stroke-width="${f(u * 1.4)}"/>`;
  const label = (x: number, text: string) => `<text x="${f(x)}" y="${f(at.y + size * 0.6)}" text-anchor="middle" dominant-baseline="central" font-family="${esc(LABEL_FONT.serif)}" font-size="${f(size)}" fill="${ink}" stroke="${paper}" stroke-width="${f(size * 0.2)}" paint-order="stroke">${esc(text)}</text>`;
  // A city's bar is in metres.
  const inMetres = map.scale.unit === 'km' && length < 1;
  const shown = (n: number) => (inMetres ? numberWords(Math.round(n * 1000)) : numberWords(n));
  return bar + label(at.x, '0') + label(at.x + px / 2, shown(length / 2)) + label(at.x + px, `${shown(length)} ${inMetres ? 'm' : unitOf(map.scale.unit).name}`);
}

export interface LegendItem {
  label: string;
  asset?: string;
  color?: string;
  line?: { color: string; dash: string };
  /** A dot of a colour (a line written by hand, Stage 22). */
  dot?: string;
  /** Written by hand. */
  own?: boolean;
}

/**
 * What a map's legend lists: what it finds by itself, less what the person left out, then the lines they wrote.
 */
export function legendItems(map: WorldMap, regionName: (id: string) => string | undefined, own: readonly RouteKind[] = []): LegendItem[] {
  const hide = new Set(map.carto?.legend?.hide ?? []);
  const found = foundLegendItems(map, regionName, own).filter((i) => !hide.has(i.label)).slice(0, 18);
  const written: LegendItem[] = (map.carto?.legend?.own ?? []).map((l) => ({
    label: l.label,
    own: true,
    ...(l.shape === 'area' ? { color: l.color } : l.shape === 'dot' ? { dot: l.color } : { line: { color: l.color, dash: l.shape === 'line' ? 'solid' : l.shape } }),
  }));
  return [...found, ...written];
}

/** What a map's legend finds by itself: its assets (once each), its named regions, a city's districts and landmarks, its painted lines and routes by kind. */
export function foundLegendItems(map: WorldMap, regionName: (id: string) => string | undefined, own: readonly RouteKind[] = []): LegendItem[] {
  const out: LegendItem[] = [];
  const seen = new Set<string>();
  // A city's districts by kind, and its landmarks, from what the map keeps of its plan.
  for (const k of map.city?.legend?.districts ?? []) {
    const d = districtKindOf(k);
    if (!out.some((x) => x.label === d.name)) out.push({ label: d.name, color: d.color });
  }
  for (const id of map.city?.legend?.landmarks ?? []) {
    const a = assetById(id);
    if (!a || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push({ label: a.name, asset: a.id });
  }
  for (const d of map.decorations ?? []) {
    const a = assetById(d.asset);
    if (!a || a.group === 'furniture' || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push({ label: a.name, asset: a.id });
  }
  for (const p of map.pins) {
    if (!p.asset || seen.has(p.asset)) continue;
    const a = assetById(p.asset);
    if (!a) continue;
    seen.add(a.id);
    out.push({ label: a.name, asset: a.id });
  }
  // Regions as they're drawn (the political look's colours), nations among them; provinces stay off the legend.
  for (const g of regionsAsDrawn(map)) {
    if (isProvince(g)) continue;
    const name = g.label?.text || regionName(g.id);
    if (name && !out.some((x) => x.label === name)) out.push({ label: name, color: g.fill });
  }
  // The kinds of border drawn.
  if (map.regions.some((g) => g.realm)) {
    const styles = new Set(borderLines(map).map((b) => b.style));
    for (const id of ['national', 'provincial', 'disputed', 'control'] as const) {
      if (!styles.has(id)) continue;
      const s = borderStroke(id, 1);
      out.push({ label: borderStyleOf(id).name, line: { color: s.color, dash: id === 'national' ? 'solid' : id === 'control' ? 'dotted' : 'dashed' } });
    }
  }
  const kinds = new Set<string>();
  for (const l of map.painted?.lines ?? []) {
    if (kinds.has(l.kind)) continue;
    kinds.add(l.kind);
    const k = lineKindOf(l.kind);
    out.push({ label: k.name, line: { color: l.color ?? k.color, dash: l.dash ?? k.dash } });
  }
  // Routes, by kind.
  for (const k of routeKindsUsed(map, own)) {
    if (out.some((x) => x.label === k.name)) continue;
    out.push({ label: k.name, line: { color: k.color, dash: k.style === 'dashed' || k.style === 'dashdot' ? 'dashed' : k.style === 'dotted' ? 'dotted' : 'solid' } });
  }
  return out.slice(0, 40);
}

function legendMarkup(items: LegendItem[], spot: Spot, heading: string, w: number, h: number, u: number, ink: string, paper = '#f7f1e3', dragged?: CartoAt): string {
  if (!items.length) return '';
  const size = u * 20;
  const row = size * 1.7;
  const longest = Math.max(heading.length * 1.1, ...items.map((i) => i.label.length));
  const bw = size * 2.4 + longest * size * 0.55 + size;
  const bh = row * (items.length + 1) + size * 0.8;
  const at = spotAt(spot, w, h, bw, bh, u * 30, dragged);
  let s = `<rect x="${f(at.x)}" y="${f(at.y)}" width="${f(bw)}" height="${f(bh)}" rx="${f(size * 0.3)}" fill="${paper}" fill-opacity="0.92" stroke="${ink}" stroke-width="${f(u * 1.6)}"/>`;
  s += `<text x="${f(at.x + size * 0.7)}" y="${f(at.y + row * 0.6)}" dominant-baseline="central" font-family="${esc(LABEL_FONT.serif)}" font-size="${f(size * 1.05)}" font-weight="700" fill="${ink}">${esc(heading)}</text>`;
  items.forEach((it, i) => {
    const y = at.y + row * (i + 1.4);
    const ix = at.x + size * 0.7;
    if (it.asset) s += `<g transform="translate(${f(ix)} ${f(y - size * 0.7)}) scale(${f((size * 1.4) / 100)})">${assetMarkup(it.asset)}</g>`;
    else if (it.dot) s += `<circle cx="${f(ix + size * 0.7)}" cy="${f(y)}" r="${f(size * 0.42)}" fill="${it.dot}" stroke="${ink}" stroke-width="${f(u * 1.2)}"/>`;
    else if (it.color) s += `<rect x="${f(ix)}" y="${f(y - size * 0.5)}" width="${f(size * 1.4)}" height="${f(size)}" fill="${it.color}" fill-opacity="0.5" stroke="${it.color}" stroke-width="${f(u * 1.4)}"/>`;
    else if (it.line) s += `<path d="M${f(ix)} ${f(y)}h${f(size * 1.4)}" stroke="${it.line.color}" stroke-width="${f(u * 3)}"${it.line.dash === 'dashed' ? ` stroke-dasharray="${f(u * 5)} ${f(u * 3)}"` : it.line.dash === 'dotted' ? ` stroke-dasharray="${f(u)} ${f(u * 3)}" stroke-linecap="round"` : ''}/>`;
    s += `<text x="${f(ix + size * 1.9)}" y="${f(y)}" dominant-baseline="central" font-family="${esc(LABEL_FONT.serif)}" font-size="${f(size)}" fill="${ink}">${esc(it.label)}</text>`;
  });
  return s;
}

/** The world's type colours as inks for pictures and sites, where the screen's colour variables don't reach. */
export const TYPE_COLOR_HEX: Record<TypeColor, string> = {
  indigo: '#5A5BD8',
  cyan: '#1C97B0',
  amber: '#D0861B',
  emerald: '#2B9A68',
  rose: '#D2445D',
  purple: '#8C4FC2',
  blue: '#2E6CCB',
  grey: '#6E6E76',
};

/**
 * Journeys drawn into a saved picture or on a published site, as the map stage draws them: a dashed trail
 * over a light one, an arrow along each leg's longest stretch, and each stop numbered. `u` is a screen pixel in the
 * picture's pixels.
 */
export function journeysMarkup(drawn: readonly JourneyDrawn[], u: number): string {
  let s = '';
  for (const j of drawn) {
    const ink = TYPE_COLOR_HEX[j.color] ?? TYPE_COLOR_HEX.amber;
    for (const line of j.lines) {
      const pts = line.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');
      s += `<polyline points="${pts}" fill="none" stroke="#ffffff" stroke-opacity="0.8" stroke-width="${f(u * 5.5)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      s += `<polyline points="${pts}" fill="none" stroke="${ink}" stroke-width="${f(u * 2.5)}" stroke-dasharray="${f(u * 7)} ${f(u * 5)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      let best = 1;
      let bestLen = 0;
      for (let i = 1; i < line.length; i += 1) {
        const d = Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
        if (d > bestLen) [best, bestLen] = [i, d];
      }
      if (bestLen > u * 40) {
        const a = line[best - 1]!;
        const b = line[best]!;
        const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        s += `<path d="M-5 -4L4 0L-5 4Z" fill="${ink}" stroke="#ffffff" stroke-width="1" transform="translate(${f((a.x + b.x) / 2)} ${f((a.y + b.y) / 2)}) rotate(${f(deg)}) scale(${f(u * 1.5)})"/>`;
      }
    }
    for (const st of j.stops) {
      s += `<circle cx="${f(st.at.x)}" cy="${f(st.at.y)}" r="${f(u * 9)}" fill="${ink}" stroke="#ffffff" stroke-width="${f(u * 2)}"/>`;
      s += `<text x="${f(st.at.x)}" y="${f(st.at.y)}" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-size="${f(u * 10)}" font-weight="700" fill="#ffffff">${st.n}</text>`;
    }
  }
  return s;
}

/** The base size of the furniture: one "unit" is a thousandth of the map's shorter side. */
export const cartoUnit = (map: Pick<WorldMap, 'picture'>) => Math.min(map.picture.width, map.picture.height) / 1000;

/** The furniture drawn over everything else: frame, title, compass, scale bar and legend. */
export function furnitureMarkup(map: WorldMap, legend: LegendItem[]): string {
  const c = map.carto;
  if (!c) return '';
  const { width: w, height: h } = map.picture;
  const u = cartoUnit(map);
  // On a night map the furniture is drawn in light ink on dark.
  const night = c.style === 'night';
  const ink = c.frameColor ?? (night ? '#ece6d6' : DEFAULT_INK);
  const paper = night ? '#1d2433' : '#f5efe2';
  let s = frameMarkup(c.frame, ink, w, h, u);
  if (c.title) s += piece('title', titleMarkup(c.title.text || map.name, c.title, w, h, u, night && c.title.look !== 'plain' ? DEFAULT_INK : ink, paper));
  if (c.compass) {
    const size = u * 150 * c.compass.size;
    const at = spotAt(c.compass.spot, w, h, size, size, u * 30, c.compass.at);
    s += piece('compass', `<g transform="translate(${f(at.x)} ${f(at.y)}) scale(${f(size / 100)})">${assetMarkup(c.compass.asset, { ink })}</g>`);
  }
  if (c.scaleBar) s += piece('scaleBar', scaleBarMarkup(map, c.scaleBar.spot, w, h, u, ink, paper, c.scaleBar.at));
  if (c.legend) s += piece('legend', legendMarkup(legend, c.legend.spot, c.legend.heading || 'Legend', w, h, u, ink, night ? paper : '#f7f1e3', c.legend.at));
  return s;
}

/** Everything drawn between the regions and the labels: the grid, then the decorations of visible layers in order. */
export function underMarkup(map: WorldMap, href?: AssetHref, nameOf?: (d: MapDecoration) => string): string {
  const visible = new Set(map.layers.filter((l) => !l.hidden).map((l) => l.id));
  const rank = new Map(map.layers.map((l, i) => [l.id, i]));
  const decos = (map.decorations ?? []).filter((d) => visible.has(d.layerId)).sort((a, b) => (rank.get(a.layerId) ?? 0) - (rank.get(b.layerId) ?? 0));
  const night = map.carto?.style === 'night';
  return (map.carto?.grid ? gridMarkup(map, map.carto.grid) : '') + decos.map((d) => decorationMarkup(d, href)).join('') + (nameOf ? decos.map((d) => decorationNameMarkup(d, nameOf(d), night)).join('') : '');
}

/** Markup repeated a picture's width east and west on a map that wraps (a planet, Stage 22), so what crosses an edge shows on the other side. */
export function wrapCopies(map: Pick<WorldMap, 'picture' | 'painted'>, inner: string): string {
  if (!inner || !map.painted?.wrap) return inner;
  const w = map.picture.width;
  return `<g transform="translate(${-w} 0)">${inner}</g>${inner}<g transform="translate(${w} 0)">${inner}</g>`;
}

/** A whole SVG document of markup over a map's picture size (for drawing onto a canvas). */
export const svgDocument = (map: Pick<WorldMap, 'picture'>, inner: string, scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.round(map.picture.width * scale)}" height="${Math.round(map.picture.height * scale)}" viewBox="0 0 ${map.picture.width} ${map.picture.height}">${inner}</svg>`;
