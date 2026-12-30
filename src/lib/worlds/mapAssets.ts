import { GENRE_ASSETS } from './mapAssetsGenre';
import { WAR_ASSETS, ALSO_WARTIME } from './mapAssetsWar';
import { INDOOR_ASSETS } from './mapAssetsIndoor';
/**
 * LiferOS's own map assets: settlements, nature, the sea, strange places,
 * space, markers and the map maker's furniture, drawn in code in one ink style so every asset fits every map. Each is
 * SVG markup in a 100 by 100 box, its middle at (50, 50), drawn with two colours the author can change: the ink (its
 * lines) and its main colour (shades of it are worked out); a few colours that make the thing what it is (water's
 * blue, fire's orange) stay. Pure: no browser, so the stage, saved pictures, published sites and agents share it.
 */

export interface AssetColors {
  ink: string;
  fill: string;
}

export type AssetGroup = 'own' | 'settlements' | 'nature' | 'sea' | 'strange' | 'space' | 'markers' | 'indoors' | 'furniture';

export interface MapAsset {
  id: string;
  name: string;
  group: AssetGroup;
  /** Search words besides its name. */
  words: string;
  /** Its main colour when the author hasn't chosen one. */
  fill: string;
  /** The genres it belongs to; unset, it suits every world (trees, boats, markers). */
  sets?: AssetSet[];
  /** One the author brought in: a picture, drawn as it is (its colours can't be changed). */
  own?: true;
  /**
   * An indoor asset, seen from above: its real width in metres (the box), the part it plays in a room
   * (a bed, a table, storage…), the rooms it belongs in, the classes it suits, and whether it can hold things.
   */
  indoor?: { role: string; rooms: string[]; classes: ('poor' | 'common' | 'wealthy' | 'grand')[]; metres: number; storage?: true };
  draw: (c: AssetColors, href?: (id: string) => string | undefined) => string;
}

/** The genres assets belong to, matched to a world's genre by `setOfGenre`. */
export type AssetSet = 'modern' | 'medieval' | 'fantasy' | 'scifi' | 'wartime';
export const ASSET_SETS: { id: AssetSet; name: string }[] = [
  { id: 'medieval', name: 'Medieval and historical' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'wartime', name: 'The world wars, 1914–1945' },
  { id: 'modern', name: 'Contemporary' },
  { id: 'scifi', name: 'Science fiction' },
];
/** The set a world's genre puts first (none for a world started blank). */
export function setOfGenre(genre: string | undefined): AssetSet | null {
  if (genre === 'fantasy') return 'fantasy';
  if (genre === 'historical') return 'medieval';
  if (genre === 'contemporary') return 'modern';
  if (genre === 'science-fiction') return 'scifi';
  if (genre === 'world-wars') return 'wartime';
  return null;
}
/** Whether an asset suits a set (an asset without sets suits every one). */
export const assetSuits = (a: Pick<MapAsset, 'sets'>, set: AssetSet | null) => !set || !a.sets || a.sets.includes(set);

export const ASSET_GROUPS: { id: AssetGroup; name: string }[] = [
  { id: 'own', name: 'Your own' },
  { id: 'settlements', name: 'Settlements' },
  { id: 'nature', name: 'Nature' },
  { id: 'sea', name: 'The sea' },
  { id: 'strange', name: 'The strange' },
  { id: 'space', name: 'Space' },
  { id: 'markers', name: 'Markers' },
  { id: 'indoors', name: 'Indoors' },
  { id: 'furniture', name: 'The map maker’s' },
];

export const DEFAULT_INK = '#3b3428';

// ---- Colour helpers ----

const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
function rgbOf(c: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** A colour made darker (amount < 0) or lighter (amount > 0), −1 to 1. */
export function shade(c: string, amount: number): string {
  const [r, g, b] = rgbOf(c);
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  return `#${hex(r + (t - r) * k)}${hex(g + (t - g) * k)}${hex(b + (t - b) * k)}`;
}

// ---- Drawing helpers (strings in the 100 × 100 box) ----

const W = 2.4;
const f = (n: number) => Math.round(n * 10) / 10;
const pts = (p: [number, number][]) => p.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
const poly = (p: [number, number][], fill: string, ink: string, w = W) => `<polygon points="${pts(p)}" fill="${fill}" stroke="${ink}" stroke-width="${w}" stroke-linejoin="round"/>`;
const pathEl = (d: string, fill: string, ink: string, w = W) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, ink: string, sw = W) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
const circ = (x: number, y: number, r: number, fill: string, ink: string, sw = W) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${ink}" stroke-width="${sw}"/>`;
const ell = (x: number, y: number, rx: number, ry: number, fill: string, ink: string, sw = W) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" stroke="${ink}" stroke-width="${sw}"/>`;
const line = (d: string, ink: string, w = W) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const ground = (y: number, x1: number, x2: number, ink: string) => line(`M${x1} ${y} Q${(x1 + x2) / 2} ${y + 2} ${x2} ${y}`, ink, 1.6);

const WATER = '#6f9cbf';
const FIRE = '#e2631c';
const GLOW = '#ffcf5a';
const ROOF = '#a8553a';
const STONE = '#c9bfae';
const WOOD = '#8a6440';
const LEAF = '#5e8a4e';

/** A house: walls, a pitched roof, a door. (x, y) is its bottom left. */
function house(x: number, y: number, w: number, h: number, wall: string, roof: string, ink: string, door = true): string {
  const rh = h * 0.7;
  return (
    rect(x, y - h, w, h, wall, ink) +
    poly([[x - w * 0.08, y - h], [x + w / 2, y - h - rh], [x + w * 1.08, y - h]], roof, ink) +
    (door ? rect(x + w * 0.38, y - h * 0.55, w * 0.24, h * 0.55, shade(wall, -0.45), ink, 1.4) : '')
  );
}

/** A round tower with a cone or battlements. (x, y) is its bottom left. */
function tower(x: number, y: number, w: number, h: number, wall: string, cap: 'cone' | 'crenel' | 'flat', roof: string, ink: string): string {
  let top = '';
  if (cap === 'cone') top = poly([[x - w * 0.15, y - h], [x + w / 2, y - h - w * 1.3], [x + w * 1.15, y - h]], roof, ink);
  else if (cap === 'crenel') {
    const s = w / 5;
    top = rect(x - s * 0.4, y - h - s, w + s * 0.8, s, wall, ink) + line(`M${x + s * 0.8} ${y - h - s} v${s} M${x + s * 2.2} ${y - h - s} v${s} M${x + s * 3.6} ${y - h - s} v${s}`, ink, 1.4);
  }
  return rect(x, y - h, w, h, wall, ink) + top + rect(x + w * 0.36, y - h * 0.62, w * 0.28, w * 0.36, '#2d2620', ink, 1.2);
}

/** A crenellated wall from x1 to x2 standing on y. */
function wall(x1: number, x2: number, y: number, h: number, fill: string, ink: string): string {
  let d = `M${x1} ${y} V${y - h}`;
  const s = (x2 - x1) / 9;
  for (let i = 0; i < 9; i += 1) d += i % 2 ? ` h${s}` : ` v${-s * 0.6} h${s} v${s * 0.6}`;
  d += ` V${y} Z`;
  return pathEl(d, fill, ink);
}

/** A round-crowned tree with its trunk; (x, y) is where it meets the ground. */
function roundTree(x: number, y: number, r: number, leaf: string, ink: string): string {
  return line(`M${x} ${y} V${y - r}`, ink, W) + circ(x, y - r * 1.55, r, leaf, ink) + pathEl(`M${x - r * 0.5} ${y - r * 1.6} q${r * 0.3} ${-r * 0.5} ${r * 0.7} ${-r * 0.4}`, 'none', shade(leaf, 0.35), 1.4);
}
function pineTree(x: number, y: number, h: number, leaf: string, ink: string): string {
  const w = h * 0.36;
  return line(`M${x} ${y} V${y - h * 0.18}`, ink, W) + poly([[x - w, y - h * 0.18], [x, y - h], [x + w, y - h * 0.18]], leaf, ink) + line(`M${x - w * 0.55} ${y - h * 0.45} L${x} ${y - h * 0.6} L${x + w * 0.55} ${y - h * 0.45}`, ink, 1.3);
}
function mountain(x: number, y: number, w: number, h: number, rock: string, ink: string, snow = false): string {
  const peak: [number, number] = [x - w * 0.05, y - h];
  return (
    poly([[x - w / 2, y], peak, [x + w / 2, y]], rock, ink) +
    poly([peak, [x + w / 2, y], [x + w * 0.08, y]], shade(rock, -0.3), 'none', 0) +
    (snow ? poly([peak, [x - w * 0.2, y - h * 0.62], [x - w * 0.06, y - h * 0.7], [x + w * 0.1, y - h * 0.6]], '#ffffff', ink, 1.6) : '') +
    line(`M${x - w / 2} ${y} L${peak[0]} ${peak[1]} L${x + w / 2} ${y}`, ink)
  );
}
function hull(x: number, y: number, w: number, h: number, wood: string, ink: string): string {
  return pathEl(`M${x - w / 2} ${y - h} L${x + w / 2} ${y - h} Q${x + w * 0.42} ${y} ${x + w * 0.2} ${y} L${x - w * 0.3} ${y} Q${x - w * 0.46} ${y} ${x - w / 2} ${y - h} Z`, wood, ink);
}
function waves(y: number, x1: number, x2: number, ink: string, n = 3): string {
  const s = (x2 - x1) / n;
  let d = `M${x1} ${y}`;
  for (let i = 0; i < n; i += 1) d += ` q${s / 4} ${-s / 4} ${s / 2} 0 t${s / 2} 0`;
  return line(d, ink, 1.6);
}
function planet(r: number, body: string, ink: string, extra = ''): string {
  // Lit from the upper left: a paler patch inside the disc, a shadow along its lower right.
  return (
    circ(50, 50, r, body, ink) +
    `<circle cx="${f(50 - r * 0.32)}" cy="${f(50 - r * 0.32)}" r="${f(r * 0.5)}" fill="${shade(body, 0.35)}" opacity="0.45"/>` +
    extra +
    `<path d="M${f(50 - r * 0.85)} ${f(50 + r * 0.38)} A${f(r * 0.93)} ${f(r * 0.93)} 0 0 0 ${f(50 + r * 0.38)} ${f(50 + r * 0.85)}" fill="none" stroke="${shade(body, -0.35)}" stroke-width="${f(r * 0.16)}" opacity="0.5" stroke-linecap="round"/>` +
    circ(50, 50, r, 'none', ink)
  );
}
function star(cx: number, cy: number, r1: number, r2: number, n: number, rot = -Math.PI / 2): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n * 2; i += 1) {
    const a = rot + (i * Math.PI) / n;
    const r = i % 2 ? r2 : r1;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

// ---- The library ----

const A = (id: string, name: string, group: AssetGroup, fill: string, words: string, draw: (c: AssetColors) => string): MapAsset => ({ id, name, group, fill, words, draw });

const FIRST_ASSETS: readonly MapAsset[] = [
  // Settlements
  A('hamlet', 'Hamlet', 'settlements', '#e8dcc0', 'cottage houses small', ({ ink, fill }) => house(22, 72, 24, 18, fill, ROOF, ink) + house(54, 76, 22, 16, shade(fill, -0.08), ROOF, ink) + ground(77, 14, 86, ink)),
  A('village', 'Village', 'settlements', '#e8dcc0', 'houses', ({ ink, fill }) => house(12, 70, 20, 16, fill, ROOF, ink) + house(38, 64, 24, 20, shade(fill, -0.06), ROOF, ink) + house(66, 72, 20, 15, fill, shade(ROOF, -0.15), ink) + house(30, 84, 18, 12, fill, ROOF, ink, false) + ground(85, 8, 92, ink)),
  A('town', 'Town', 'settlements', '#e8dcc0', 'houses walls', ({ ink, fill }) => wall(8, 92, 86, 14, STONE, ink) + house(16, 64, 18, 18, fill, ROOF, ink) + tower(40, 66, 16, 34, shade(fill, -0.1), 'cone', ROOF, ink) + house(62, 64, 22, 16, fill, ROOF, ink)),
  A('city', 'City', 'settlements', '#e8dcc0', 'walls towers houses large', ({ ink, fill }) => wall(4, 96, 90, 14, STONE, ink) + tower(8, 76, 12, 34, STONE, 'cone', ROOF, ink) + tower(80, 76, 12, 34, STONE, 'cone', ROOF, ink) + house(24, 70, 16, 20, fill, ROOF, ink) + tower(42, 70, 16, 44, shade(fill, -0.08), 'cone', ROOF, ink) + house(60, 72, 16, 18, fill, ROOF, ink)),
  A('capital', 'Capital', 'settlements', '#e8dcc0', 'crown royal palace walls', ({ ink, fill }) => wall(4, 96, 90, 14, STONE, ink) + house(10, 76, 16, 16, fill, ROOF, ink) + house(74, 76, 16, 16, fill, ROOF, ink) + tower(30, 76, 14, 40, fill, 'cone', '#4a6aa8', ink) + tower(56, 76, 14, 40, fill, 'cone', '#4a6aa8', ink) + tower(42, 68, 16, 46, shade(fill, -0.06), 'cone', '#4a6aa8', ink) + line('M50 4 V-0', ink) + poly([[50, 4], [62, 8], [50, 12]], '#c9383a', ink, 1.4)),
  A('castle', 'Castle', 'settlements', STONE, 'keep stronghold', ({ ink, fill }) => tower(14, 84, 18, 46, fill, 'crenel', ROOF, ink) + tower(68, 84, 18, 46, fill, 'crenel', ROOF, ink) + rect(30, 50, 40, 34, shade(fill, -0.06), ink) + pathEl('M44 84 V70 Q50 62 56 70 V84 Z', '#2d2620', ink, 1.6) + tower(40, 50, 20, 24, fill, 'crenel', ROOF, ink) + line('M50 12 V2', ink) + poly([[50, 2], [61, 6], [50, 10]], '#c9383a', ink, 1.4)),
  A('fort', 'Fort', 'settlements', WOOD, 'palisade stockade camp', ({ ink, fill }) => {
    let s = '';
    for (let i = 0; i < 11; i += 1) s += poly([[10 + i * 7.3, 82], [10 + i * 7.3, 52], [13.6 + i * 7.3, 46], [17.2 + i * 7.3, 52], [17.2 + i * 7.3, 82]], i % 2 ? fill : shade(fill, -0.12), ink, 1.6);
    return s + tower(40, 52, 20, 22, shade(fill, -0.05), 'flat', ROOF, ink) + poly([[38, 30], [50, 20], [62, 30]], ROOF, ink);
  }),
  A('tower', 'Tower', 'settlements', STONE, 'watchtower', ({ ink, fill }) => tower(38, 90, 24, 62, fill, 'crenel', ROOF, ink) + rect(46, 46, 8, 10, '#2d2620', ink, 1.2) + ground(91, 28, 72, ink)),
  A('wizard-tower', 'Wizard’s tower', 'settlements', '#b9a7d8', 'mage magic spire', ({ ink, fill }) => tower(40, 92, 20, 60, fill, 'cone', '#4a3f7a', ink) + poly(star(66, 18, 6, 2.6, 5), GLOW, ink, 1.2) + circ(28, 26, 2.2, GLOW, ink, 1)),
  A('ruin', 'Ruin', 'settlements', STONE, 'ruins broken old', ({ ink, fill }) => pathEl('M14 84 V44 L20 40 L24 48 L28 38 V84 Z', fill, ink) + pathEl('M40 84 V56 L46 52 L50 60 V84 Z', shade(fill, -0.08), ink) + pathEl('M62 84 V36 L68 32 L72 44 L78 40 V84 Z', fill, ink) + rect(30, 76, 10, 8, shade(fill, -0.15), ink, 1.6) + ground(85, 8, 92, ink)),
  A('temple', 'Temple', 'settlements', '#ece4d0', 'shrine church columns', ({ ink, fill }) => poly([[14, 40], [50, 18], [86, 40]], fill, ink) + rect(18, 40, 64, 6, shade(fill, -0.08), ink) + [24, 38, 52, 66].map((x) => rect(x, 46, 8, 32, fill, ink, 1.8)).join('') + rect(14, 78, 72, 7, shade(fill, -0.1), ink)),
  A('monastery', 'Monastery', 'settlements', '#e8dcc0', 'abbey bell', ({ ink, fill }) => house(14, 82, 40, 26, fill, ROOF, ink) + tower(58, 82, 18, 52, shade(fill, -0.05), 'cone', ROOF, ink) + circ(67, 44, 3, GLOW, ink, 1.2)),
  A('port', 'Port', 'settlements', '#e8dcc0', 'harbour docks pier', ({ ink, fill }) => house(14, 58, 22, 18, fill, ROOF, ink) + house(42, 54, 22, 20, shade(fill, -0.06), ROOF, ink) + rect(10, 60, 80, 6, WOOD, ink) + [16, 40, 64, 84].map((x) => line(`M${x} 66 V80`, ink, 2)).join('') + waves(84, 6, 94, WATER, 4) + line('M78 60 V36 M70 52 L86 52', ink, 1.8)),
  A('mine', 'Mine', 'settlements', '#8a8274', 'cave dig quarry', ({ ink, fill }) => mountain(50, 82, 84, 56, fill, ink) + pathEl('M38 82 V66 Q50 56 62 66 V82 Z', '#2d2620', ink) + line('M38 66 L62 66 M42 66 V82 M58 66 V82', WOOD, 2) + line('M70 86 L84 72 M80 70 L88 78', ink, 2)),
  A('farm', 'Farm', 'settlements', '#c94b38', 'barn fields', ({ ink, fill }) => pathEl('M14 78 V54 L30 42 L46 54 V78 Z', fill, ink) + rect(24, 62, 12, 16, shade(fill, -0.35), ink, 1.4) + [54, 62, 70, 78, 86].map((x) => line(`M${x} 80 L${x - 6} 50`, '#c9a24a', 2.4)).join('') + ground(80, 8, 92, ink)),
  A('inn', 'Inn', 'settlements', '#e8dcc0', 'tavern pub', ({ ink, fill }) => house(16, 82, 50, 32, fill, ROOF, ink) + line('M74 82 V40 M74 44 H86', ink, 2) + rect(78, 46, 14, 10, '#c9a24a', ink, 1.4) + rect(24, 60, 9, 8, GLOW, ink, 1.2) + rect(50, 60, 9, 8, GLOW, ink, 1.2)),
  A('windmill', 'Windmill', 'settlements', '#e8dcc0', 'mill', ({ ink, fill }) => poly([[38, 88], [44, 44], [56, 44], [62, 88]], fill, ink) + poly([[40, 46], [50, 34], [60, 46]], ROOF, ink) + line('M50 40 L20 14 M50 40 L80 14 M50 40 L20 66 M50 40 L80 66', ink, 2.2) + circ(50, 40, 3, WOOD, ink, 1.4)),
  A('camp', 'Camp', 'settlements', '#c9b27a', 'tents', ({ ink, fill }) => poly([[10, 80], [30, 50], [50, 80]], fill, ink) + line('M30 50 V80', ink, 1.6) + poly([[46, 82], [64, 56], [82, 82]], shade(fill, -0.1), ink) + line('M64 56 V82', ink, 1.6) + circ(40, 88, 3, FIRE, ink, 1)),
  A('bridge', 'Bridge', 'settlements', STONE, 'crossing span arch', ({ ink, fill }) => pathEl('M8 56 H92 V66 H84 Q70 44 56 66 H44 Q30 44 16 66 H8 Z', fill, ink) + line('M8 56 H92', ink) + waves(78, 10, 90, WATER, 4)),
  A('lighthouse', 'Lighthouse', 'settlements', '#f2ece0', 'beacon light coast', ({ ink, fill }) => poly([[40, 90], [44, 34], [56, 34], [60, 90]], fill, ink) + rect(42, 52, 16, 8, '#c9383a', ink, 1.4) + rect(42, 70, 16, 8, '#c9383a', ink, 1.4) + rect(42, 24, 16, 10, GLOW, ink, 1.6) + poly([[40, 24], [50, 14], [60, 24]], '#c9383a', ink) + line('M30 22 L18 18 M70 22 L82 18', GLOW, 2)),
  // Landmarks for city maps, drawn as seen from a little above.
  A('market', 'Market stalls', 'settlements', '#d9a441', 'market stalls trade fair square bazaar', ({ ink, fill }) => [[14, 30], [52, 30], [14, 62], [52, 62]].map(([x, y]) => rect(x!, y! + 10, 34, 14, shade(fill, -0.1), ink, 1.8) + pathEl(`M${x! - 2} ${y! + 10} L${x! + 4} ${y!} H${x! + 30} L${x! + 36} ${y! + 10} Z`, [fill, '#c9383a', '#4a6aa8', '#5e8a4e'][(x! + y!) % 4]!, ink, 1.8)).join('') + circ(50, 50, 4, WATER, ink, 1.4)),
  A('well', 'Well', 'settlements', STONE, 'well water village green', ({ ink, fill }) => ell(50, 66, 26, 12, shade(fill, -0.1), ink) + ell(50, 60, 26, 12, fill, ink) + ell(50, 60, 17, 7, WATER, ink, 1.6) + line('M26 60 V26 M74 60 V26', ink, 3) + poly([[20, 28], [50, 10], [80, 28]], ROOF, ink) + line('M50 28 V48', ink, 1.4)),
  A('fountain', 'Fountain', 'settlements', STONE, 'fountain square water plaza', ({ ink, fill }) => ell(50, 70, 38, 14, shade(fill, -0.08), ink) + ell(50, 66, 34, 12, WATER, ink) + rect(44, 34, 12, 32, fill, ink) + ell(50, 34, 16, 6, fill, ink) + line('M50 30 Q38 14 26 40 M50 30 Q62 14 74 40', WATER, 2.6)),
  A('cathedral', 'Cathedral', 'settlements', '#ece4d0', 'cathedral church minster abbey great temple', ({ ink, fill }) => rect(18, 52, 64, 36, fill, ink) + poly([[14, 52], [50, 36], [86, 52]], ROOF, ink) + tower(22, 60, 14, 46, shade(fill, -0.05), 'cone', ROOF, ink) + tower(64, 60, 14, 46, shade(fill, -0.05), 'cone', ROOF, ink) + circ(50, 64, 7, '#4a6aa8', ink, 1.6) + pathEl('M44 88 V76 Q50 68 56 76 V88 Z', '#2d2620', ink, 1.6)),
  A('palace', 'Palace', 'settlements', '#ece4d0', 'palace royal court manor hall', ({ ink, fill }) => rect(8, 56, 84, 30, fill, ink) + poly([[4, 56], [50, 40], [96, 56]], '#4a6aa8', ink) + [14, 30, 62, 78].map((x) => rect(x, 64, 8, 12, '#2d2620', ink, 1.2)).join('') + tower(42, 56, 16, 30, shade(fill, -0.06), 'cone', '#4a6aa8', ink) + pathEl('M44 86 V74 H56 V86 Z', '#2d2620', ink, 1.6) + line('M50 4 V-0', ink) + poly([[50, 2], [60, 6], [50, 10]], '#c9a24a', ink, 1.4)),
  A('guildhall', 'Guildhall', 'settlements', '#e8dcc0', 'guild hall town hall council exchange', ({ ink, fill }) => rect(16, 46, 68, 40, fill, ink) + poly([[10, 46], [50, 20], [90, 46]], ROOF, ink) + [24, 40, 56, 72].map((x) => line(`M${x} 50 V86`, ink, 1.8)).join('') + circ(50, 34, 5, '#f4f0e6', ink, 1.4) + line('M50 31 V34 L52 35', ink, 1.2) + rect(16, 82, 68, 5, shade(fill, -0.12), ink)),

  // Nature
  A('oak', 'Oak tree', 'nature', LEAF, 'tree broadleaf deciduous', ({ ink, fill }) => roundTree(50, 90, 24, fill, ink)),
  A('pine', 'Pine tree', 'nature', '#3e6241', 'tree conifer fir spruce', ({ ink, fill }) => pineTree(50, 92, 82, fill, ink)),
  A('birch', 'Birch tree', 'nature', '#8bb05a', 'tree white', ({ ink, fill }) => line('M50 92 V40', ink, 4) + line('M50 92 V40', '#f2f2ee', 2.2) + ell(50, 34, 16, 24, fill, ink)),
  A('palm', 'Palm tree', 'nature', '#4f8a3c', 'tree tropical coconut', ({ ink, fill }) => pathEl('M50 92 Q46 64 54 34', 'none', WOOD, 4) + ['M54 34 Q34 22 20 36', 'M54 34 Q72 18 86 32', 'M54 34 Q40 40 34 56', 'M54 34 Q68 42 72 58', 'M54 34 Q52 16 44 10'].map((d) => pathEl(d, 'none', fill, 5)).join('') + circ(54, 36, 3, WOOD, ink, 1.2)),
  A('willow', 'Willow', 'nature', '#7aa05a', 'tree weeping', ({ ink, fill }) => line('M50 92 V44', ink, 3) + pathEl('M24 70 Q22 30 50 24 Q78 30 76 70 Q70 52 64 70 Q58 52 50 70 Q42 52 36 70 Q30 52 24 70 Z', fill, ink)),
  A('dead-tree', 'Dead tree', 'nature', WOOD, 'bare withered', ({ ink }) => line('M50 92 V40 M50 60 L34 44 L28 30 M50 52 L66 36 L72 24 M34 44 L22 44 M66 36 L78 38 M50 40 L46 24', ink, 2.6)),
  A('cypress', 'Cypress', 'nature', '#3f5e3a', 'tree tall thin', ({ ink, fill }) => line('M50 92 V82', ink) + pathEl('M50 8 Q66 40 58 82 H42 Q34 40 50 8 Z', fill, ink)),
  A('blossom', 'Blossom tree', 'nature', '#e8a6c0', 'cherry pink flowers', ({ ink, fill }) => roundTree(50, 90, 22, fill, ink) + [[40, 40], [58, 34], [52, 52], [64, 50], [38, 56]].map(([x, y]) => circ(x!, y!, 2.6, '#ffffff', ink, 0.8)).join('')),
  A('giant-tree', 'Giant tree', 'nature', '#4a7a40', 'world tree ancient huge', ({ ink, fill }) => pathEl('M42 94 Q44 70 40 50 L60 50 Q56 70 58 94 Q66 96 72 92 L28 92 Q34 96 42 94 Z', WOOD, ink) + ell(50, 34, 40, 26, fill, ink) + ell(32, 26, 16, 12, shade(fill, 0.15), ink, 1.6) + ell(66, 22, 16, 12, shade(fill, 0.1), ink, 1.6)),
  A('forest', 'Forest', 'nature', '#4b6f4a', 'woods trees grove', ({ ink, fill }) => pineTree(30, 82, 56, fill, ink) + roundTree(66, 80, 14, shade(fill, 0.12), ink) + pineTree(48, 92, 64, shade(fill, -0.06), ink)),
  A('bush', 'Bush', 'nature', LEAF, 'shrub hedge', ({ ink, fill }) => pathEl('M18 80 Q16 60 32 60 Q36 46 52 52 Q66 44 72 60 Q86 62 82 80 Z', fill, ink)),
  A('mushroom', 'Giant mushroom', 'nature', '#c9383a', 'fungus toadstool', ({ ink, fill }) => rect(44, 50, 12, 40, '#f2ece0', ink) + pathEl('M14 54 Q20 16 50 14 Q80 16 86 54 Z', fill, ink) + [[34, 36], [56, 28], [68, 44], [44, 48]].map(([x, y]) => circ(x!, y!, 4, '#ffffff', ink, 1)).join('')),
  A('peak', 'Mountain', 'nature', '#9a8f82', 'mountain peak', ({ ink, fill }) => mountain(50, 88, 84, 74, fill, ink)),
  A('snow-peak', 'Snowy mountain', 'nature', '#a9a39b', 'mountain snow peak', ({ ink, fill }) => mountain(50, 90, 86, 80, fill, ink, true)),
  A('range', 'Mountain range', 'nature', '#9a8f82', 'mountains peaks', ({ ink, fill }) => mountain(28, 86, 48, 46, shade(fill, 0.1), ink) + mountain(72, 86, 50, 50, shade(fill, 0.05), ink) + mountain(50, 90, 60, 76, fill, ink, true)),
  A('volcano', 'Volcano', 'nature', '#6f5a52', 'eruption lava fire', ({ ink, fill }) => pathEl('M8 90 L38 34 H62 L92 90 Z', fill, ink) + ell(50, 34, 12, 3.4, FIRE, ink) + pathEl('M44 36 Q40 56 46 72 M56 36 Q60 54 54 66', 'none', FIRE, 3) + pathEl('M48 28 Q40 14 50 6 Q60 -2 66 8', 'none', '#7d7670', 4)),
  A('hill', 'Hills', 'nature', '#b3a26d', 'hill mound downs', ({ ink, fill }) => pathEl('M6 84 Q30 40 54 84 Z', fill, ink) + pathEl('M38 86 Q64 50 94 86 Z', shade(fill, -0.08), ink)),
  A('mesa', 'Mesa', 'nature', '#c48a5e', 'badlands plateau butte', ({ ink, fill }) => pathEl('M8 86 L24 46 H76 L92 86 Z', fill, ink) + line('M26 58 H74 M20 70 H80', shade(fill, -0.3), 1.8)),
  A('rocks', 'Rocks', 'nature', '#8a8274', 'stones boulders', ({ ink, fill }) => pathEl('M12 84 L18 62 L36 54 L46 66 L44 84 Z', fill, ink) + pathEl('M42 84 L50 56 L70 48 L86 62 L88 84 Z', shade(fill, -0.06), ink) + line('M56 60 L62 72 M24 64 L30 74', ink, 1.4)),
  A('cave', 'Cave', 'nature', '#8a8274', 'cavern entrance', ({ ink, fill }) => pathEl('M8 88 Q12 30 50 24 Q88 30 92 88 Z', fill, ink) + pathEl('M30 88 Q30 52 50 50 Q70 52 70 88 Z', '#221c18', ink)),
  A('waterfall', 'Waterfall', 'nature', '#8a8274', 'falls cascade', ({ ink, fill }) => pathEl('M8 50 L30 30 L40 50 V88 H8 Z', fill, ink) + pathEl('M92 50 L70 28 L60 50 V88 H92 Z', shade(fill, -0.06), ink) + rect(40, 32, 20, 54, WATER, ink) + line('M45 36 V80 M50 38 V84 M55 36 V80', '#ffffff', 1.4) + ell(50, 88, 24, 5, WATER, ink)),
  A('oasis', 'Oasis', 'nature', '#e0c98f', 'desert water palms', ({ ink, fill }) => ell(50, 76, 40, 14, fill, ink) + ell(50, 76, 22, 7, WATER, ink) + pathEl('M30 74 Q28 56 34 40', 'none', WOOD, 3) + pathEl('M34 40 Q22 34 14 42 M34 40 Q46 32 54 38 M34 40 Q30 50 24 54', 'none', '#4f8a3c', 4)),
  A('lake', 'Lake', 'nature', WATER, 'pond pool water', ({ ink, fill }) => pathEl('M12 56 Q16 30 46 32 Q80 28 88 50 Q92 74 60 76 Q20 82 12 56 Z', fill, ink) + waves(52, 30, 70, '#ffffff', 2)),
  A('geyser', 'Geyser', 'nature', '#a49a8a', 'spring steam hot', ({ ink, fill }) => ell(50, 84, 30, 8, fill, ink) + pathEl('M44 82 Q40 50 50 20 Q60 50 56 82 Z', '#d9ecf4', ink, 1.8) + circ(38, 22, 6, '#eef4f6', ink, 1.2) + circ(62, 16, 7, '#eef4f6', ink, 1.2)),
  A('reeds', 'Reeds', 'nature', '#7f9a72', 'marsh swamp bulrush', ({ ink, fill }) => [30, 42, 54, 66].map((x, i) => line(`M${x} 88 Q${x - 4} 60 ${x + (i % 2 ? 6 : -6)} 30`, fill, 3) + rect(x - 3 + (i % 2 ? 4 : -4), 34, 6, 14, WOOD, ink, 1.2)).join('') + line('M20 88 H80', WATER, 3)),
  A('flowers', 'Flowers', 'nature', '#e9d36a', 'meadow field blossom', ({ ink, fill }) => [[28, 70], [48, 60], [70, 68], [38, 84], [62, 84]].map(([x, y], i) => line(`M${x} ${y} V92`, LEAF, 2) + poly(star(x!, y!, 8, 3.4, 5), i % 2 ? fill : '#e8a6c0', ink, 1.2)).join('')),
  A('cactus', 'Cactus', 'nature', '#5e8a4e', 'desert saguaro', ({ ink, fill }) => pathEl('M42 90 V24 Q50 14 58 24 V90 Z M42 58 H30 V40 Q34 34 38 40 V50 H42 M58 50 H70 V32 Q66 26 62 32 V42 H58', fill, ink)),
  A('crater', 'Crater', 'nature', '#a49a8a', 'impact hole', ({ ink, fill }) => ell(50, 56, 42, 24, fill, ink) + ell(50, 58, 28, 14, shade(fill, -0.35), ink) + line('M30 50 Q50 40 70 50', shade(fill, 0.3), 2)),
  A('iceberg', 'Iceberg', 'nature', '#eef6fa', 'ice floe glacier', ({ ink, fill }) => poly([[14, 70], [30, 36], [46, 46], [58, 22], [84, 70]], fill, ink) + poly([[58, 22], [84, 70], [62, 70]], shade(fill, -0.12), 'none', 0) + waves(76, 8, 92, WATER, 4)),

  // The sea
  A('rowboat', 'Rowing boat', 'sea', WOOD, 'boat small dinghy', ({ ink, fill }) => hull(50, 62, 60, 14, fill, ink) + line('M30 54 L14 70 M70 54 L86 70', ink, 2) + waves(74, 10, 90, WATER, 4)),
  A('sloop', 'Sailing boat', 'sea', WOOD, 'ship sail boat', ({ ink, fill }) => hull(50, 76, 56, 14, fill, ink) + line('M50 62 V14', ink) + poly([[52, 16], [52, 58], [80, 58]], '#f2ece0', ink) + poly([[48, 22], [48, 58], [24, 58]], '#e8dcc0', ink) + waves(84, 10, 90, WATER, 4)),
  A('galleon', 'Galleon', 'sea', WOOD, 'ship tall warship merchant', ({ ink, fill }) => hull(50, 76, 76, 18, fill, ink) + line('M34 60 V14 M58 60 V8 M76 60 V24', ink) + [[34, 18, 16], [58, 12, 18], [76, 28, 12]].map(([x, y, w]) => pathEl(`M${x! - w!} ${y} Q${x} ${y! - 4} ${x! + w!} ${y} L${x! + w! * 0.85} ${y! + 22} Q${x} ${y! + 26} ${x! - w! * 0.85} ${y! + 22} Z`, '#f2ece0', ink, 1.8)).join('') + poly([[58, 8], [70, 4], [58, 0]], '#c9383a', ink, 1.2) + waves(86, 6, 94, WATER, 5)),
  A('longship', 'Longship', 'sea', WOOD, 'viking ship oars', ({ ink, fill }) => pathEl('M8 56 Q14 74 30 76 H70 Q86 74 92 56 Q84 66 70 64 H30 Q16 66 8 56 Z', fill, ink) + line('M50 64 V16', ink) + rect(30, 18, 40, 34, '#c9383a', ink) + line('M30 30 H70 M30 42 H70', '#f2ece0', 3) + [26, 38, 50, 62, 74].map((x) => line(`M${x} 70 L${x - 6} 86`, ink, 1.6)).join('')),
  A('steamship', 'Steamship', 'sea', '#4a4640', 'ship steamer liner', ({ ink, fill }) => hull(50, 76, 80, 16, fill, ink) + rect(24, 46, 50, 14, '#f2ece0', ink) + rect(36, 26, 10, 20, '#c9383a', ink) + rect(54, 26, 10, 20, '#c9383a', ink) + circ(30, 14, 6, '#a9a39b', 'none', 0) + circ(42, 8, 5, '#c2bdb6', 'none', 0) + waves(86, 6, 94, WATER, 5)),
  A('sea-serpent', 'Sea serpent', 'sea', '#4f8a6a', 'monster dragon snake', ({ ink, fill }) => pathEl('M6 72 Q14 54 24 72 Q34 50 46 72 Q58 46 70 66 Q78 52 82 40 Q84 30 94 32 Q90 40 86 46 Q80 62 70 74', 'none', ink, 9) + pathEl('M6 72 Q14 54 24 72 Q34 50 46 72 Q58 46 70 66 Q78 52 82 40 Q84 30 94 32 Q90 40 86 46 Q80 62 70 74', 'none', fill, 6) + circ(88, 34, 1.6, '#ffffff', ink, 0.8) + waves(80, 6, 94, WATER, 5)),
  A('kraken', 'Kraken', 'sea', '#9a4a6a', 'octopus squid tentacles monster', ({ ink, fill }) => ['M30 80 Q16 60 24 40 Q30 30 26 22', 'M42 80 Q36 54 44 32', 'M58 80 Q66 56 58 34', 'M70 80 Q86 62 78 42 Q74 32 80 24'].map((d) => pathEl(d, 'none', ink, 8) + pathEl(d, 'none', fill, 5)).join('') + waves(82, 6, 94, WATER, 5)),
  A('whale', 'Whale', 'sea', '#5a7088', 'sea creature', ({ ink, fill }) => pathEl('M10 60 Q14 36 46 38 Q74 40 82 56 L94 44 L92 66 L82 62 Q68 74 40 72 Q12 72 10 60 Z', fill, ink) + circ(26, 52, 1.8, '#ffffff', ink, 0.8) + line('M40 34 Q38 22 32 18 M40 34 Q44 22 50 20', WATER, 2) + waves(80, 6, 94, WATER, 5)),
  A('whirlpool', 'Whirlpool', 'sea', WATER, 'maelstrom vortex', ({ ink, fill }) => ell(50, 54, 42, 22, fill, ink) + line('M50 54 m-6 0 a6 3 0 1 1 12 0 a12 6 0 1 1 -24 0 a20 10 0 1 1 40 0 a28 14 0 1 1 -56 0', '#ffffff', 1.8)),
  A('reef', 'Reef', 'sea', '#d98a7a', 'coral rocks shallow', ({ ink, fill }) => pathEl('M20 76 V54 Q14 44 20 40 M20 56 Q28 46 26 38 M44 76 V44 Q36 34 44 28 M44 50 Q54 40 52 30 M68 76 V58 Q76 48 72 40', 'none', fill, 5) + waves(80, 8, 92, WATER, 4)),
  A('wreck', 'Shipwreck', 'sea', WOOD, 'wreck sunken ship', ({ ink, fill }) => pathEl('M14 66 L60 48 L74 62 L28 82 Z', fill, ink) + line('M38 58 L30 22 M54 52 L64 26', ink, 2.4) + pathEl('M30 22 L48 28 L36 40 Z', '#e8dcc0', ink, 1.4) + waves(84, 6, 94, WATER, 5)),
  A('buoy', 'Buoy', 'sea', '#c9383a', 'marker float', ({ ink, fill }) => poly([[38, 74], [44, 36], [56, 36], [62, 74]], fill, ink) + rect(42, 50, 16, 8, '#f2ece0', ink, 1.4) + line('M50 36 V24', ink) + circ(50, 20, 4, GLOW, ink, 1.2) + waves(80, 16, 84, WATER, 3)),
  A('waves', 'Waves', 'sea', WATER, 'sea water swell', ({ fill }) => waves(36, 10, 90, fill, 4) + waves(54, 20, 80, fill, 3) + waves(72, 6, 94, fill, 4)),
  A('island', 'Small island', 'sea', '#e0c98f', 'islet isle', ({ ink, fill }) => ell(50, 70, 40, 14, fill, ink) + pathEl('M46 66 Q42 46 50 30', 'none', WOOD, 3) + pathEl('M50 30 Q36 24 28 34 M50 30 Q64 22 72 30 M50 30 Q46 40 40 46', 'none', '#4f8a3c', 4) + waves(88, 10, 90, WATER, 4)),
  A('fish', 'Fish', 'sea', '#c9a24a', 'school fishing', ({ ink, fill }) => pathEl('M18 50 Q40 30 64 46 L82 34 L80 66 L64 54 Q40 70 18 50 Z', fill, ink) + circ(30, 47, 2, '#2d2620', 'none', 0)),

  // The strange
  A('portal', 'Portal', 'strange', '#7a5ac8', 'gate rift magic door', ({ ink, fill }) => pathEl('M26 90 V40 Q26 12 50 12 Q74 12 74 40 V90', STONE, ink) + ell(50, 52, 17, 30, fill, ink) + ell(50, 52, 9, 18, shade(fill, 0.45), 'none', 0) + line('M50 34 Q44 52 50 70', '#ffffff', 1.4)),
  A('standing-stones', 'Standing stones', 'strange', STONE, 'circle henge megaliths druid', ({ ink, fill }) => ell(50, 76, 40, 10, '#a9bf78', ink, 1.6) + [[16, 72], [30, 62], [50, 58], [70, 62], [84, 72]].map(([x, y]) => rect(x! - 5, y! - 30, 10, 30, fill, ink)).join('') + rect(26, 30, 28, 6, shade(fill, -0.08), ink)),
  A('monolith', 'Monolith', 'strange', '#4a4640', 'obelisk slab black', ({ ink, fill }) => poly([[38, 90], [42, 12], [58, 12], [62, 90]], fill, ink) + line('M46 30 H54 M46 44 H54', shade(fill, 0.4), 1.6) + ground(91, 24, 76, ink)),
  A('obelisk', 'Obelisk', 'strange', '#e0d4b8', 'needle pillar', ({ ink, fill }) => poly([[40, 88], [44, 20], [50, 10], [56, 20], [60, 88]], fill, ink) + rect(34, 88, 32, 4, shade(fill, -0.1), ink, 1.6)),
  A('dragon', 'Dragon', 'strange', '#8a3a2a', 'wyrm beast monster flying', ({ ink, fill }) => pathEl('M20 66 Q34 54 52 58 Q70 62 80 50 L92 46 L86 56 Q74 72 52 70 Q36 70 24 78 L12 84 Q16 74 20 66 Z', fill, ink) + pathEl('M40 58 Q30 30 12 26 Q28 40 26 50 Q36 40 40 58 Z', shade(fill, 0.2), ink, 1.8) + pathEl('M56 60 Q62 26 82 18 Q72 34 74 44 Q62 40 56 60 Z', shade(fill, 0.15), ink, 1.8) + circ(86, 49, 1.4, GLOW, ink, 0.6)),
  A('skull', 'Giant skull', 'strange', '#ece4d0', 'bones death danger', ({ ink, fill }) => pathEl('M22 54 Q20 22 50 20 Q80 22 78 54 Q78 66 68 68 V80 H32 V68 Q22 66 22 54 Z', fill, ink) + ell(38, 50, 7, 8, '#2d2620', ink, 1.2) + ell(62, 50, 7, 8, '#2d2620', ink, 1.2) + line('M42 72 V80 M50 72 V80 M58 72 V80', ink, 1.6)),
  A('crystals', 'Crystals', 'strange', '#a9c8d8', 'gems shards', ({ ink, fill }) => poly([[30, 88], [36, 40], [44, 30], [48, 88]], fill, ink) + poly([[46, 88], [52, 20], [60, 12], [66, 88]], shade(fill, 0.15), ink) + poly([[62, 88], [68, 50], [76, 44], [80, 88]], shade(fill, -0.1), ink)),
  A('rift', 'Rift', 'strange', '#c94bd8', 'tear crack void', ({ ink, fill }) => pathEl('M50 8 L58 30 L46 44 L60 62 L48 92 L42 64 L54 48 L40 30 Z', '#120c1c', ink) + pathEl('M50 8 L58 30 L46 44 L60 62 L48 92', 'none', fill, 2)),
  A('statue', 'Statue', 'strange', STONE, 'colossus figure monument', ({ ink, fill }) => rect(30, 76, 40, 14, shade(fill, -0.1), ink) + circ(50, 22, 8, fill, ink) + pathEl('M40 76 L42 36 Q50 30 58 36 L60 76 Z', fill, ink) + line('M58 42 L72 24', ink, 4) + line('M58 42 L72 24', fill, 2)),
  A('altar', 'Altar', 'strange', STONE, 'shrine sacrifice', ({ ink, fill }) => rect(24, 56, 52, 30, fill, ink) + rect(18, 50, 64, 8, shade(fill, -0.08), ink) + pathEl('M44 50 Q40 38 50 26 Q60 38 56 50 Z', FIRE, ink, 1.6)),
  A('tentacles', 'Tentacles', 'strange', '#6a4a7a', 'eldritch horror', ({ ink, fill }) => ['M24 88 Q16 60 30 46 Q40 36 32 22', 'M50 88 Q44 56 56 34 Q62 24 56 14', 'M76 88 Q86 64 72 48'].map((d) => pathEl(d, 'none', ink, 9) + pathEl(d, 'none', fill, 6)).join('')),
  A('haunted', 'Haunted ruin', 'strange', '#8a8a9a', 'ghost spirits cursed', ({ ink, fill }) => pathEl('M18 86 V44 L26 40 L30 50 L36 40 V86 Z', fill, ink) + pathEl('M60 86 V30 L68 26 L74 38 V86 Z', fill, ink) + pathEl('M44 60 Q42 36 52 34 Q62 36 60 60 L56 56 L52 62 L48 56 Z', '#eef0f6', ink, 1.6) + circ(49, 44, 1.6, '#2d2620', 'none', 0) + circ(55, 44, 1.6, '#2d2620', 'none', 0)),

  // Space
  A('rocky-planet', 'Rocky planet', 'space', '#a89070', 'planet world moon', ({ ink, fill }) => planet(36, fill, ink, circ(38, 40, 5, shade(fill, -0.2), 'none', 0) + circ(62, 62, 7, shade(fill, -0.2), 'none', 0) + circ(56, 34, 3, shade(fill, -0.2), 'none', 0))),
  A('earthlike', 'Living world', 'space', '#3f7aaa', 'planet earth garden ocean continents', ({ ink, fill }) => planet(36, fill, ink, pathEl('M30 40 Q38 30 48 36 Q52 46 44 52 Q34 56 30 40 Z M54 58 Q64 50 72 58 Q70 70 60 72 Q52 68 54 58 Z', '#6aa05a', 'none', 0))),
  A('gas-giant', 'Gas giant', 'space', '#d9a86a', 'planet jupiter bands', ({ ink, fill }) => planet(38, fill, ink, line('M14 40 Q50 34 86 40 M12 54 Q50 48 88 54 M18 66 Q50 62 82 66', shade(fill, -0.25), 4) + ell(62, 58, 7, 4, shade(fill, -0.35), 'none', 0))),
  A('ringed-planet', 'Ringed planet', 'space', '#e0c98f', 'planet saturn rings', ({ ink, fill }) => `<ellipse cx="50" cy="52" rx="46" ry="12" fill="none" stroke="${shade(fill, -0.2)}" stroke-width="5" transform="rotate(-14 50 52)"/>` + planet(28, fill, ink) + `<path d="M6 62 Q50 72 94 40" fill="none" stroke="${shade(fill, -0.2)}" stroke-width="5" stroke-linecap="round"/><path d="M6 62 Q50 72 94 40" fill="none" stroke="${ink}" stroke-width="1"/>`),
  A('ice-planet', 'Ice world', 'space', '#d4e8f2', 'planet frozen snow', ({ ink, fill }) => planet(34, fill, ink, line('M28 44 L40 50 L36 62 M60 34 L66 46 L76 48', '#8ab0c8', 1.8))),
  A('lava-planet', 'Lava world', 'space', '#4a2a22', 'planet volcanic molten hell', ({ ink, fill }) => planet(34, fill, ink, line('M24 46 Q36 40 44 50 Q52 60 64 54 M38 70 Q48 64 58 72 M56 30 Q62 40 72 38', FIRE, 3))),
  A('desert-planet', 'Desert world', 'space', '#d8b878', 'planet arid dune sand', ({ ink, fill }) => planet(34, fill, ink, line('M24 50 Q40 44 52 50 Q64 56 76 50 M30 64 Q46 58 60 64', shade(fill, -0.25), 2.2))),
  A('ocean-planet', 'Ocean world', 'space', '#2f6a9a', 'planet water', ({ ink, fill }) => planet(34, fill, ink, line('M28 42 Q40 38 52 42 M46 60 Q58 56 70 60', '#ffffff', 1.6) + circ(62, 40, 3, '#e0c98f', 'none', 0))),
  A('moon', 'Moon', 'space', '#c8c4bc', 'satellite crescent', ({ ink, fill }) => planet(24, fill, ink, circ(44, 46, 4, shade(fill, -0.2), 'none', 0) + circ(56, 58, 3, shade(fill, -0.2), 'none', 0))),
  A('sun', 'Star', 'space', '#ffcf5a', 'sun star', ({ ink, fill }) => poly(star(50, 50, 46, 30, 12), shade(fill, 0.3), 'none', 0) + circ(50, 50, 28, fill, ink) + circ(42, 42, 8, shade(fill, 0.5), 'none', 0)),
  A('binary-star', 'Twin stars', 'space', '#ffcf5a', 'binary double star', ({ ink, fill }) => poly(star(34, 46, 30, 20, 10), shade(fill, 0.3), 'none', 0) + circ(34, 46, 18, fill, ink) + circ(70, 62, 12, '#8ab8ff', ink) + `<ellipse cx="52" cy="54" rx="40" ry="14" fill="none" stroke="${ink}" stroke-width="1" stroke-dasharray="3 4" transform="rotate(20 52 54)"/>`),
  A('black-hole', 'Black hole', 'space', '#e2631c', 'singularity void', ({ ink, fill }) => `<ellipse cx="50" cy="50" rx="46" ry="14" fill="none" stroke="${fill}" stroke-width="6" transform="rotate(-10 50 50)"/><ellipse cx="50" cy="50" rx="46" ry="14" fill="none" stroke="${GLOW}" stroke-width="2" transform="rotate(-10 50 50)"/>` + circ(50, 50, 18, '#000000', ink)),
  A('nebula', 'Nebula', 'space', '#b05ab8', 'cloud gas dust', ({ fill }) => circ(38, 46, 26, fill, 'none', 0).replace('/>', ' opacity="0.45"/>') + circ(62, 56, 24, shade(fill, 0.25), 'none', 0).replace('/>', ' opacity="0.45"/>') + circ(50, 38, 16, '#5ab0d8', 'none', 0).replace('/>', ' opacity="0.4"/>') + [[30, 30], [70, 40], [44, 64], [60, 30]].map(([x, y]) => circ(x!, y!, 1.4, '#ffffff', 'none', 0)).join('')),
  A('asteroid', 'Asteroid', 'space', '#8a8274', 'rock meteor', ({ ink, fill }) => pathEl('M20 52 L30 28 L56 20 L78 34 L82 60 L64 80 L34 78 Z', fill, ink) + circ(46, 44, 6, shade(fill, -0.2), 'none', 0) + circ(64, 60, 4, shade(fill, -0.2), 'none', 0)),
  A('asteroid-field', 'Asteroid field', 'space', '#8a8274', 'rocks belt debris', ({ ink, fill }) => [[22, 30, 10], [56, 22, 7], [78, 44, 9], [38, 58, 12], [66, 74, 8], [20, 78, 6]].map(([x, y, r]) => pathEl(`M${x! - r!} ${y} L${x! - r! * 0.4} ${y! - r!} L${x! + r!} ${y! - r! * 0.5} L${x! + r! * 0.8} ${y! + r! * 0.7} L${x} ${y! + r!} Z`, fill, ink, 1.6)).join('')),
  A('comet', 'Comet', 'space', '#d4e8f2', 'tail shooting star', ({ ink, fill }) => pathEl('M70 30 Q40 40 6 80 Q46 54 76 40 Z', fill, 'none', 0).replace('/>', ' opacity="0.7"/>') + circ(74, 34, 9, '#ffffff', ink)),
  A('station', 'Space station', 'space', '#c8ccd4', 'orbital ring outpost base', ({ ink, fill }) => `<circle cx="50" cy="50" r="34" fill="none" stroke="${ink}" stroke-width="9"/><circle cx="50" cy="50" r="34" fill="none" stroke="${fill}" stroke-width="6"/>` + line('M50 16 V84 M16 50 H84', ink, 3) + circ(50, 50, 10, fill, ink)),
  A('outpost', 'Modular station', 'space', '#c8ccd4', 'station base modules solar', ({ ink, fill }) => rect(36, 40, 28, 20, fill, ink) + rect(44, 22, 12, 18, shade(fill, -0.1), ink) + rect(44, 60, 12, 18, shade(fill, -0.1), ink) + rect(6, 44, 26, 12, '#3a5a9a', ink) + rect(68, 44, 26, 12, '#3a5a9a', ink) + line('M32 50 H36 M64 50 H68', ink)),
  A('jump-gate', 'Jump gate', 'space', '#8ab8ff', 'gate warp portal hyperspace', ({ ink, fill }) => `<path d="M14 50 a36 36 0 1 1 72 0 a36 36 0 1 1 -72 0 M26 50 a24 24 0 1 0 48 0 a24 24 0 1 0 -48 0" fill="#5a6070" fill-rule="evenodd" stroke="${ink}" stroke-width="${W}"/>` + circ(50, 50, 22, fill, 'none', 0).replace('/>', ' opacity="0.55"/>') + [0, 90, 180, 270].map((a) => { const r = (a * Math.PI) / 180; return circ(50 + Math.cos(r) * 30, 50 + Math.sin(r) * 30, 3, GLOW, ink, 1); }).join('')),
  A('starship', 'Starship', 'space', '#c8ccd4', 'ship spaceship fighter', ({ ink, fill }) => pathEl('M86 50 L40 30 L20 34 L28 50 L20 66 L40 70 Z', fill, ink) + pathEl('M56 40 L70 46 V54 L56 60 Z', '#5ab0d8', ink, 1.4) + pathEl('M20 40 L8 42 L8 58 L20 60', FIRE, ink, 1.4)),
  A('cruiser', 'Cruiser', 'space', '#a8acb4', 'battleship capital ship warship', ({ ink, fill }) => pathEl('M94 50 L70 38 H20 L8 44 V56 L20 62 H70 Z', fill, ink) + rect(34, 30, 22, 8, shade(fill, -0.1), ink) + line('M24 50 H74', ink, 1.4) + rect(4, 46, 6, 8, FIRE, ink, 1.2)),
  A('satellite', 'Satellite', 'space', '#c8ccd4', 'probe dish', ({ ink, fill }) => rect(42, 42, 16, 16, fill, ink) + rect(12, 44, 26, 12, '#3a5a9a', ink) + rect(62, 44, 26, 12, '#3a5a9a', ink) + pathEl('M50 42 L50 30 M42 24 Q50 34 58 24', 'none', ink, 2)),

  // Markers
  A('battle', 'Battle', 'markers', '#c9383a', 'swords war fight clash', ({ ink, fill }) => line('M22 22 L78 78 M78 22 L22 78', ink, 7) + line('M22 22 L78 78 M78 22 L22 78', '#d8dce2', 4) + line('M30 62 L38 70 M62 70 L70 62', fill, 6)),
  A('treasure', 'Treasure', 'markers', '#c9383a', 'x marks the spot gold', ({ fill }) => line('M24 24 L76 76 M76 24 L24 76', fill, 10)),
  A('chest', 'Treasure chest', 'markers', WOOD, 'gold loot', ({ ink, fill }) => rect(18, 46, 64, 36, fill, ink) + pathEl('M18 46 Q18 22 50 22 Q82 22 82 46 Z', shade(fill, 0.1), ink) + rect(44, 42, 12, 14, '#c9a24a', ink, 1.6) + line('M18 60 H82', ink, 1.6)),
  A('campfire', 'Campfire', 'markers', FIRE, 'fire camp rest', ({ ink, fill }) => line('M26 82 L74 66 M26 66 L74 82', WOOD, 6) + pathEl('M50 70 Q32 56 44 34 Q46 48 52 46 Q50 30 60 20 Q72 46 60 70 Z', fill, ink, 1.8) + pathEl('M50 68 Q44 58 50 48 Q56 58 50 68 Z', GLOW, 'none', 0)),
  A('flag', 'Flag', 'markers', '#c9383a', 'banner claim territory', ({ ink, fill }) => line('M30 92 V10', ink, 3) + pathEl('M30 12 Q50 6 66 14 Q80 20 86 14 V46 Q80 52 66 46 Q50 38 30 44 Z', fill, ink)),
  A('danger', 'Danger', 'markers', '#e6a817', 'warning caution', ({ ink, fill }) => poly([[50, 10], [92, 86], [8, 86]], fill, ink, 3) + line('M50 36 V62', ink, 7) + circ(50, 74, 4, ink, 'none', 0)),
  A('star-marker', 'Star', 'markers', '#e9c14a', 'important highlight', ({ ink, fill }) => poly(star(50, 52, 42, 18, 5), fill, ink, 2.6)),
  A('question', 'Unknown', 'markers', '#7a8aa0', 'question mystery unexplored', ({ ink, fill }) => circ(50, 50, 40, fill, ink) + pathEl('M36 38 Q36 22 50 22 Q66 22 66 36 Q66 46 54 50 V60', 'none', '#ffffff', 7) + circ(54, 74, 5, '#ffffff', 'none', 0)),
  A('anchor', 'Anchorage', 'markers', '#3a4a5a', 'anchor harbour dock', ({ fill }) => line('M50 18 V84 M30 32 H70 M18 58 Q22 84 50 84 Q78 84 82 58', fill, 7) + circ(50, 14, 6, 'none', fill, 4)),
  A('capital-star', 'Capital mark', 'markers', '#c9383a', 'capital seat of power', ({ ink, fill }) => circ(50, 50, 36, '#ffffff', ink, 3) + poly(star(50, 50, 28, 11, 5), fill, ink, 1.8)),
  A('dungeon', 'Dungeon', 'markers', '#4a4640', 'lair entrance underground', ({ ink, fill }) => pathEl('M14 86 V40 Q14 14 50 14 Q86 14 86 40 V86 Z', fill, ink) + pathEl('M30 86 V48 Q30 30 50 30 Q70 30 70 48 V86 Z', '#120c0a', ink) + line('M38 86 V44 M50 86 V32 M62 86 V44', '#8a8274', 2)),
  A('grave', 'Graveyard', 'markers', '#a9a39b', 'cemetery tomb grave', ({ ink, fill }) => pathEl('M24 84 V44 Q24 32 36 32 Q48 32 48 44 V84 Z', fill, ink) + pathEl('M56 84 V54 Q56 44 66 44 Q76 44 76 54 V84 Z', shade(fill, -0.08), ink) + line('M36 44 V62 M30 50 H42', ink, 2) + ground(86, 14, 86, ink)),

  // The map maker's
  A('compass-simple', 'Compass (simple)', 'furniture', '#c9383a', 'compass rose north arrow', ({ ink, fill }) => circ(50, 50, 30, 'none', ink, 1.6) + poly([[50, 8], [57, 50], [43, 50]], fill, ink, 1.6) + poly([[50, 92], [57, 50], [43, 50]], '#f2ece0', ink, 1.6) + `<text x="50" y="5" font-family="Georgia, serif" font-size="11" font-weight="700" text-anchor="middle" fill="${ink}">N</text>`),
  A('compass-star', 'Compass rose', 'furniture', '#c9383a', 'compass rose eight points wind', ({ ink, fill }) => circ(50, 50, 32, 'none', ink, 1.4) + circ(50, 50, 26, 'none', ink, 0.8) + poly(star(50, 50, 40, 9, 4, -Math.PI / 4), '#f2ece0', ink, 1.4) + poly(star(50, 50, 46, 9, 4), fill, ink, 1.4) + circ(50, 50, 4, '#f2ece0', ink, 1.2)),
  A('compass-ornate', 'Compass rose (ornate)', 'furniture', '#c9a24a', 'compass rose sixteen points ornate old', ({ ink, fill }) => circ(50, 50, 36, '#f5efe2', ink, 1.6) + circ(50, 50, 30, 'none', ink, 0.8) + poly(star(50, 50, 34, 8, 8, -Math.PI / 2 + Math.PI / 8), shade(fill, 0.3), ink, 1) + poly(star(50, 50, 47, 9, 4), fill, ink, 1.4) + circ(50, 50, 6, '#c9383a', ink, 1.2) + `<text x="50" y="4" font-family="Georgia, serif" font-size="9" font-weight="700" text-anchor="middle" fill="${ink}">N</text>`),
  A('compass-modern', 'Compass (modern)', 'furniture', '#2f3a48', 'north arrow modern clean', ({ ink, fill }) => pathEl('M50 10 L70 82 L50 68 L30 82 Z', fill, ink, 1.6) + pathEl('M50 10 L50 68 L30 82 Z', '#ffffff', 'none', 0).replace('/>', ' opacity="0.35"/>') + `<text x="50" y="98" font-family="system-ui, sans-serif" font-size="12" font-weight="700" text-anchor="middle" fill="${ink}">N</text>`),
  A('compass-scifi', 'Compass (stars)', 'furniture', '#5ab0d8', 'navigation scifi sector galactic north', ({ ink, fill }) => circ(50, 50, 34, 'none', fill, 1.4) + circ(50, 50, 22, 'none', fill, 0.8).replace('/>', ' stroke-dasharray="3 3"/>') + line('M50 6 V94 M6 50 H94', fill, 1) + poly([[50, 10], [55, 46], [45, 46]], fill, ink, 1) + circ(50, 50, 3, fill, 'none', 0)),
  A('corner-leaf', 'Corner (leaves)', 'furniture', '#5e8a4e', 'corner ornament border flourish', ({ ink, fill }) => line('M6 6 H70 M6 6 V70', ink, 2.4) + pathEl('M14 14 Q40 16 56 30 Q34 30 14 14 Z', fill, ink, 1.2) + pathEl('M14 14 Q16 40 30 56 Q30 34 14 14 Z', shade(fill, 0.15), ink, 1.2) + circ(14, 14, 4, '#c9a24a', ink, 1)),
  A('corner-scroll', 'Corner (scroll)', 'furniture', '#3b3428', 'corner ornament scroll curl', ({ ink }) => line('M8 8 H80 M8 8 V80 M8 8 Q40 12 44 40 Q46 52 34 50 Q26 48 30 40', ink, 2.4)),
  A('corner-knot', 'Corner (knot)', 'furniture', '#3b3428', 'corner celtic knot', ({ ink }) => line('M8 8 H76 M8 8 V76', ink, 2.4) + `<path d="M20 20 h24 v24 h-24 z M14 32 h36 M32 14 v36" fill="none" stroke="${ink}" stroke-width="2"/>`),
  A('cloud', 'Cloud', 'furniture', '#f4f6fb', 'cloud weather wind sky', ({ ink, fill }) => pathEl('M18 66 Q6 64 10 52 Q14 42 26 46 Q28 30 44 32 Q54 20 66 32 Q82 30 84 46 Q96 50 90 62 Q86 70 74 66 Z', fill, ink)),
  A('wind', 'Wind', 'furniture', '#3b3428', 'wind breeze gust', ({ ink }) => line('M10 38 H62 Q76 38 74 26 Q72 18 64 22 M10 52 H80 Q92 52 90 64 Q88 72 80 68 M22 66 H54', ink, 2.6)),
  A('ship-route', 'Sea lane arrow', 'furniture', '#2f4e6e', 'arrow route direction', ({ ink, fill }) => pathEl('M10 60 Q40 40 76 50', 'none', fill, 3).replace('/>', ' stroke-dasharray="6 5"/>') + poly([[72, 40], [90, 52], [70, 60]], fill, ink, 1.4)),
  A('seal', 'Wax seal', 'furniture', '#a8302a', 'stamp seal mark', ({ ink, fill }) => pathEl('M50 10 Q62 14 70 12 Q76 22 86 26 Q86 38 90 50 Q86 62 86 74 Q76 78 70 88 Q60 86 50 90 Q40 86 30 88 Q24 78 14 74 Q14 62 10 50 Q14 38 14 26 Q24 22 30 12 Q38 14 50 10 Z', fill, ink, 1.6) + circ(50, 50, 24, shade(fill, -0.15), shade(fill, 0.25), 1.6) + poly(star(50, 50, 14, 6, 5), shade(fill, 0.3), 'none', 0)),
];

/** Which genres the first 128 belong to; those not named suit every world. */
const FIRST_SETS: Record<string, AssetSet[]> = {
  ...Object.fromEntries(['hamlet', 'village', 'town', 'city', 'capital', 'castle', 'fort', 'tower', 'ruin', 'temple', 'monastery', 'port', 'mine', 'inn', 'windmill', 'camp', 'market', 'cathedral', 'palace', 'guildhall', 'galleon', 'longship'].map((id) => [id, ['medieval', 'fantasy'] as AssetSet[]])),
  ...Object.fromEntries(['wizard-tower', 'portal', 'dragon', 'skull', 'crystals', 'rift', 'altar', 'tentacles', 'haunted', 'sea-serpent', 'kraken', 'giant-tree', 'mushroom', 'dungeon'].map((id) => [id, ['fantasy'] as AssetSet[]])),
  ...Object.fromEntries(['standing-stones', 'monolith', 'obelisk'].map((id) => [id, ['fantasy', 'medieval', 'scifi'] as AssetSet[]])),
  steamship: ['modern'],
  'compass-modern': ['modern', 'scifi'],
  'compass-scifi': ['scifi'],
};

// Assets of the world wars join them, and some of the others suit those years too.
const withWartime = (a: MapAsset): MapAsset => (ALSO_WARTIME.has(a.id) ? { ...a, sets: [...(a.sets ?? []), 'wartime'] } : a);

export const MAP_ASSETS: readonly MapAsset[] = [
  ...FIRST_ASSETS.map((x) => (x.group === 'space' ? { ...x, sets: ['scifi'] as AssetSet[] } : FIRST_SETS[x.id] ? { ...x, sets: FIRST_SETS[x.id] } : x)),
  ...GENRE_ASSETS,
  ...WAR_ASSETS,
  ...INDOOR_ASSETS,
].map(withWartime);

/** LiferOS's own assets by id (an author's own are in `assetById`). */
export const ASSETS_BY_ID: ReadonlyMap<string, MapAsset> = new Map(MAP_ASSETS.map((a) => [a.id, a]));

// ---- The author's own assets ----

/** One of a world's own assets, as the world keeps it: a picture (SVG, PNG, WebP or JPEG) in its files. */
export interface OwnAsset {
  id: string;
  name: string;
  group: AssetGroup;
  /** Search words besides its name. */
  words?: string;
  sets?: AssetSet[];
  fileId: string;
  type: string;
  width: number;
  height: number;
}
export const OWN_ASSET_TYPES = ['image/svg+xml', 'image/png', 'image/webp', 'image/jpeg'] as const;
export const MAX_OWN_ASSETS = 300;
export const isOwnAssetId = (id: unknown): id is string => typeof id === 'string' && /^own-[a-z0-9-]{4,60}$/.test(id);

/** A world's own assets as kept: each once, with a name, a group and a file. */
export function cleanOwnAssets(raw: unknown): OwnAsset[] {
  const out: OwnAsset[] = [];
  for (const x of Array.isArray(raw) ? raw.slice(0, MAX_OWN_ASSETS * 2) : []) {
    const r = x as Record<string, unknown>;
    const name = typeof r?.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!isOwnAssetId(r?.id) || !name || out.some((a) => a.id === r.id) || typeof r.fileId !== 'string' || !/^file-[a-z0-9-]{4,}$/.test(r.fileId)) continue;
    const type = OWN_ASSET_TYPES.includes(r.type as never) ? (r.type as string) : 'image/png';
    const group = ASSET_GROUPS.some((g) => g.id === r.group) && r.group !== 'furniture' ? (r.group as AssetGroup) : 'own';
    const sets = Array.isArray(r.sets) ? (r.sets.filter((s) => ASSET_SETS.some((x) => x.id === s)) as AssetSet[]) : [];
    const words = typeof r.words === 'string' ? r.words.trim().slice(0, 200) : '';
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(4096, Math.max(1, v))) : 100);
    out.push({ id: r.id, name, group, ...(words ? { words } : {}), ...(sets.length ? { sets } : {}), fileId: r.fileId, type, width: n(r.width), height: n(r.height) });
  }
  return out.slice(0, MAX_OWN_ASSETS);
}

/**
 * Own assets known to this window: each its asset, and once its picture has been read, its address on the screen
 * (`live`, a short blob: address) and a copy that travels inside a picture (`inline`, a data: address: an SVG drawn
 * as a picture can't load anything else). Filled by ownAssets.ts as a world opens.
 */
const OWN = new Map<string, { asset: MapAsset; live?: string; inline?: string }>();
let ownVersion = 0;
const ownListeners = new Set<() => void>();
const ownChanged = () => {
  ownVersion += 1;
  for (const l of ownListeners) l();
};
export const ownAssetsVersion = () => ownVersion;
export function onOwnAssets(listener: () => void): () => void {
  ownListeners.add(listener);
  return () => ownListeners.delete(listener);
}
/** Where an own asset's picture is: on screen (`live`) or inside a picture (`inline`). */
export const ownHref = (id: string, how: 'live' | 'inline' = 'live') => (how === 'live' ? OWN.get(id)?.live ?? OWN.get(id)?.inline : OWN.get(id)?.inline);

/** An own asset's fill when it's drawn as it is (no tint). */
export const OWN_UNTINTED = '#999999';

function ownAssetOf(meta: OwnAsset): MapAsset {
  const w = meta.width >= meta.height ? 96 : (96 * meta.width) / meta.height;
  const h = meta.height >= meta.width ? 96 : (96 * meta.height) / meta.width;
  return {
    id: meta.id,
    name: meta.name,
    group: meta.group,
    words: `${meta.words ?? ''} own`,
    fill: OWN_UNTINTED,
    ...(meta.sets?.length ? { sets: meta.sets } : {}),
    own: true,
    draw: (c, href) => {
      const url = (href ?? ((id) => ownHref(id)))(meta.id);
      if (!url) return ASSETS_BY_ID.get('question')!.draw({ ink: DEFAULT_INK, fill: '#cccccc' });
      // A tint: its fill laid over the picture, multiplied, so the picture's own shading stays.
      const tint = c.fill && c.fill.toLowerCase() !== OWN_UNTINTED ? c.fill.toLowerCase() : '';
      const fid = tint ? `own-tint-${tint.slice(1)}` : '';
      const filter = tint ? `<filter id="${fid}" color-interpolation-filters="sRGB"><feFlood flood-color="${tint}"/><feComposite in2="SourceAlpha" operator="in"/><feBlend in2="SourceGraphic" mode="multiply"/><feComposite in2="SourceAlpha" operator="in"/></filter>` : '';
      return `${filter}<image href="${url.replace(/"/g, '%22')}" x="${Math.round((100 - w) / 2)}" y="${Math.round((100 - h) / 2)}" width="${Math.round(w)}" height="${Math.round(h)}" preserveAspectRatio="xMidYMid meet"${fid ? ` filter="url(#${fid})"` : ''}/>`;
    },
  };
}
/** Makes an own asset known (or its name, group or picture new). */
export function registerOwnAsset(meta: OwnAsset, urls?: { live?: string; inline?: string }): void {
  const was = OWN.get(meta.id);
  OWN.set(meta.id, { asset: ownAssetOf(meta), live: urls?.live ?? was?.live, inline: urls?.inline ?? was?.inline });
  ownChanged();
}
export function forgetOwnAsset(id: string): void {
  const was = OWN.get(id);
  if (!was) return;
  if (was.live?.startsWith('blob:')) URL.revokeObjectURL(was.live);
  OWN.delete(id);
  ownChanged();
}
/** Whether an own asset's picture has been read in this window. */
export const ownAssetReady = (id: string) => !!OWN.get(id)?.inline;
/** The own assets known here, in the order they came. */
export const ownAssetsKnown = (): MapAsset[] => [...OWN.values()].map((x) => x.asset);

/** Any asset by id: LiferOS's own, or one an author brought in. */
export const assetById = (id: string): MapAsset | undefined => ASSETS_BY_ID.get(id) ?? OWN.get(id)?.asset;

/** Where own assets' pictures are taken from while drawing: on screen by default, or as given. */
export type AssetHref = (id: string) => string | undefined;

/** An asset's SVG markup (inside a 100 × 100 box), in its colours. Unknown assets draw a question mark. */
export function assetMarkup(id: string, colors: Partial<AssetColors> = {}, href?: AssetHref): string {
  const a = assetById(id) ?? ASSETS_BY_ID.get('question')!;
  const ink = colors.ink && /^#[0-9a-f]{6}$/i.test(colors.ink) ? colors.ink : DEFAULT_INK;
  const fill = colors.fill && /^#[0-9a-f]{6}$/i.test(colors.fill) ? colors.fill : a.fill;
  return a.draw({ ink, fill }, href);
}

/** A whole SVG document of one asset (for a picker's tile or a picture). */
export const assetSvg = (id: string, colors: Partial<AssetColors> = {}, px = 64) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108" width="${px}" height="${px}">${assetMarkup(id, colors, (x) => ownHref(x, 'inline'))}</svg>`;

/** Assets that match a search, by name, words and group, best first. */
export function findAssets(query: string, group?: AssetGroup | null, set?: AssetSet | null, only = false): MapAsset[] {
  const q = query.trim().toLowerCase();
  // A genre's own first (made for it), then others that suit it (a castle in the world wars), then what suits every
  // world; with `only`, others are left out.
  const rank = (a: MapAsset) => (set && a.sets?.[0] === set ? 0 : set && a.sets?.includes(set) ? 1 : !a.sets ? 2 : 3);
  const list = [...ownAssetsKnown(), ...MAP_ASSETS].filter((a) => (!group || a.group === group) && (!only || a.own || assetSuits(a, set ?? null)));
  const byGenre = set ? [...list].sort((x, y) => rank(x) - rank(y)) : list;
  if (!q) return byGenre;
  const score = (a: MapAsset) => (a.name.toLowerCase() === q || a.id === q ? 4 : a.name.toLowerCase().startsWith(q) ? 3 : a.name.toLowerCase().includes(q) ? 2 : a.words.includes(q) ? 1 : 0);
  return byGenre.map((a) => ({ a, s: score(a) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s || rank(x.a) - rank(y.a)).map((x) => x.a);
}

/** An asset an agent named: its id or its name, any case. */
export const assetNamed = (given: string): MapAsset | undefined => {
  const g = given.trim().toLowerCase();
  return assetById(given.trim()) ?? ASSETS_BY_ID.get(g) ?? ownAssetsKnown().find((a) => a.name.toLowerCase() === g) ?? MAP_ASSETS.find((a) => a.name.toLowerCase() === g) ?? findAssets(g)[0];
};
