import type { AssetColors, AssetSet, MapAsset } from './mapAssets';

/**
 * LiferOS's indoor assets: furniture, fittings, light,
 * rugs, stairs and people seen from above, as a floor plan shows them, for every theme and every class (the poor,
 * common folk, the well-off, the grand). Each knows its real width in metres (`indoor.metres`, the 100-unit box), the
 * part it plays (`role`: a bed, a table, a seat, storage…), the rooms it belongs in and the classes it suits, so a
 * floor plan can be furnished by itself (floorFurnish.ts); storage can hold things. Things set against a
 * wall are drawn with their back along the top of the box. In the same ink as the others; drawn in code, LiferOS's
 * own. Pure. Imported by mapAssets.ts, never the other way round.
 */

const W = 2;
const f = (n: number) => Math.round(n * 10) / 10;
const rect = (x: number, y: number, w: number, h: number, fill: string, ink: string, sw = W, r = 0) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${r ? ` rx="${f(r)}"` : ''} fill="${fill}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
const circ = (x: number, y: number, r: number, fill: string, ink: string, sw = W) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${ink}" stroke-width="${sw}"/>`;
const ell = (x: number, y: number, rx: number, ry: number, fill: string, ink: string, sw = W) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" stroke="${ink}" stroke-width="${sw}"/>`;
const pathEl = (d: string, fill: string, ink: string, sw = W) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
const line = (d: string, ink: string, sw = W) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
const g = (transform: string, inner: string) => `<g transform="${transform}">${inner}</g>`;

function shade(c: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1]!, 16) : 0x808080;
  const [r, gg, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v + (t - v) * k))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(gg)}${h(b)}`;
}

// Materials.
const PINE = '#b48a58';
const OAK = '#8e6538';
const WALNUT = '#6b4428';
const EBONY = '#3d2a1e';
const GOLD = '#d1a849';
const STEEL = '#a3adb7';
const DARKSTEEL = '#5f6973';
const CYAN = '#4fd6e0';
const LINEN = '#efe7d6';
const STRAW = '#d9c27a';
const STONE = '#b9b2a6';
const IRON = '#56565a';
const FIRE = '#e8742a';
const GLOW = '#ffd66b';
const GLASS = '#a9d3ea';
const WATER = '#7fb2d6';
const LEAF = '#5f8f4e';
const RED = '#b23a3a';

// ---- Drawing helpers (from above; things against a wall have their back at the top) ----

/** A bed `w` wide and `h` long, its head at the top. */
function bed(w: number, h: number, c: { frame: string; cover: string; ink: string; pillows?: number; posts?: string; canopy?: string; trim?: string; quilt?: boolean }): string {
  const x = (100 - w) / 2;
  const y = 4;
  let s = rect(x, y, w, h, c.frame, c.ink);
  s += rect(x + 3, y + 3, w - 6, h - 6, LINEN, c.ink, 1.2);
  const n = c.pillows ?? 1;
  const pw = (w - 10) / n;
  for (let i = 0; i < n; i += 1) s += rect(x + 5 + i * pw + 1, y + 5, pw - 2, h * 0.14, '#ffffff', c.ink, 1.2, 3);
  s += rect(x + 3, y + h * 0.3, w - 6, h * 0.7 - 3, c.cover, c.ink, 1.4);
  s += line(`M${x + 3} ${y + h * 0.3 + 6} H${x + w - 3}`, shade(c.cover, 0.3), 1.6);
  if (c.quilt) for (let k = 1; k < 4; k += 1) s += line(`M${x + 3 + ((w - 6) * k) / 4} ${y + h * 0.3} V${y + h - 3}`, shade(c.cover, -0.25), 0.8);
  if (c.trim) s += rect(x + 3, y + h * 0.3, w - 6, h * 0.7 - 3, 'none', c.trim, 1.4);
  if (c.posts) for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) s += circ(px!, py!, 3.5, c.posts, c.ink, 1.2);
  if (c.canopy) s += `<rect x="${f(x - 3)}" y="${f(y - 2)}" width="${f(w + 6)}" height="${f(h + 4)}" fill="none" stroke="${c.canopy}" stroke-width="2" stroke-dasharray="6 3"/>`;
  return s;
}
/** A chair seen from above, its back at the top, at (cx, cy), turned by `rot`. */
function chair(cx: number, cy: number, s: number, fill: string, ink: string, rot = 0, cushion?: string): string {
  return g(`rotate(${rot} ${f(cx)} ${f(cy)})`, rect(cx - s / 2, cy - s / 2, s, s, fill, ink, 1.4, 2) + (cushion ? rect(cx - s / 2 + 2, cy - s / 2 + 2, s - 4, s - 4, cushion, 'none', 0, 2) : '') + rect(cx - s / 2, cy - s / 2 - s * 0.22, s, s * 0.26, shade(fill, -0.2), ink, 1.4, 1));
}
/** A table centred in the box, `w` by `h`. */
const table = (w: number, h: number, fill: string, ink: string, cloth?: string) => rect(50 - w / 2, 50 - h / 2, w, h, fill, ink, W, 2) + (cloth ? rect(50 - w / 2 + 3, 50 - h / 2 + 3, w - 6, h - 6, cloth, shade(cloth, -0.2), 1) : '') + line(`M${50 - w / 2 + 2} ${50 - h / 2 + 2} H${50 + w / 2 - 2}`, shade(fill, 0.25), 1);
/** Things on a table: plates, cups, a candle. */
const setting = (x: number, y: number, ink: string) => circ(x, y, 3.2, '#f6f2e8', ink, 0.9) + circ(x + 5, y - 3, 1.4, '#c9b48a', ink, 0.6);
const candle = (x: number, y: number) => circ(x, y, 2.4, '#f2ead6', '#8a7a5a', 0.8) + circ(x, y, 1, GLOW, 'none', 0);
const wood = (x: number, y: number, w: number, h: number, fill: string, ink: string) => rect(x, y, w, h, fill, ink) + line(`M${x + 3} ${y + h * 0.33} H${x + w - 3} M${x + 3} ${y + h * 0.66} H${x + w - 3}`, shade(fill, -0.22), 0.8);
/** Books on a shelf, side by side, in turn of colours. */
function books(x: number, y: number, w: number, h: number): string {
  const cols = ['#7a2f35', '#2f4f7a', '#3f6b45', '#8a6a2a', '#5a3a6a', '#6a6a6a'];
  let s = '';
  const n = Math.max(3, Math.round(w / 4));
  for (let i = 0; i < n; i += 1) s += rect(x + (w / n) * i, y, w / n - 0.4, h, cols[i % cols.length]!, 'none', 0);
  return s;
}
/** A flame in a hearth or brazier. */
const flame = (x: number, y: number, s: number) => pathEl(`M${x} ${y - s} Q${x + s * 0.9} ${y} ${x} ${y + s} Q${x - s * 0.9} ${y} ${x} ${y - s} Z`, FIRE, shade(FIRE, -0.3), 1) + circ(x, y + s * 0.2, s * 0.4, GLOW, 'none', 0);
/** A person from above, facing down: shoulders, head, and what they wear. */
function person(c: { body: string; head?: string; hair?: string; ink: string; hat?: 'crown' | 'helmet' | 'cap' | 'pointy' | 'hood' | 'tophat' | 'veil' | 'none'; cape?: string; trim?: string; carry?: 'spear' | 'staff' | 'rifle' | 'tray' | 'book' | 'none'; small?: boolean; skin?: string }): string {
  const k = c.small ? 0.72 : 1;
  const t = (n: number) => 50 + (n - 50) * k;
  let s = '';
  if (c.cape) s += pathEl(`M${t(22)} ${t(50)} Q${t(50)} ${t(34)} ${t(78)} ${t(50)} L${t(72)} ${t(80)} Q${t(50)} ${t(86)} ${t(28)} ${t(80)} Z`, c.cape, c.ink, 1.4);
  s += ell(50, t(56), 27 * k, 14 * k, c.body, c.ink);
  if (c.trim) s += line(`M${t(30)} ${t(60)} Q${t(50)} ${t(68)} ${t(70)} ${t(60)}`, c.trim, 1.6);
  s += circ(t(25), t(60), 6 * k, c.skin ?? '#e3b996', c.ink, 1.2) + circ(t(75), t(60), 6 * k, c.skin ?? '#e3b996', c.ink, 1.2);
  s += circ(50, t(52), 12 * k, c.hair ?? '#5a3e2b', c.ink);
  s += circ(50, t(56), 7 * k, c.head ?? c.skin ?? '#e3b996', 'none', 0);
  switch (c.hat) {
    case 'crown':
      s += pathEl(`M${t(39)} ${t(48)} L${t(41)} ${t(38)} L${t(45)} ${t(44)} L${t(50)} ${t(36)} L${t(55)} ${t(44)} L${t(59)} ${t(38)} L${t(61)} ${t(48)} Z`, GOLD, c.ink, 1.2);
      break;
    case 'helmet':
      s += circ(50, t(51), 12.5 * k, STEEL, c.ink) + line(`M${t(38)} ${t(54)} H${t(62)}`, DARKSTEEL, 1.6);
      break;
    case 'cap':
      s += pathEl(`M${t(38)} ${t(52)} A${12 * k} ${12 * k} 0 0 1 ${t(62)} ${t(52)} Z`, shade(c.body, -0.2), c.ink, 1.2) + rect(t(40), t(51), 20 * k, 3 * k, shade(c.body, -0.4), 'none', 0);
      break;
    case 'pointy':
      s += circ(50, t(52), 15 * k, shade(c.body, -0.15), c.ink) + pathEl(`M50 ${t(40)} L${t(54)} ${t(52)} L${t(46)} ${t(52)} Z`, GOLD, 'none', 0);
      break;
    case 'hood':
      s += circ(50, t(52), 13.5 * k, shade(c.body, -0.1), c.ink) + circ(50, t(57), 6 * k, c.skin ?? '#e3b996', 'none', 0);
      break;
    case 'tophat':
      s += circ(50, t(51), 14 * k, '#1e1e22', c.ink) + circ(50, t(51), 8 * k, '#2c2c32', 'none', 0);
      break;
    case 'veil':
      s += circ(50, t(52), 13 * k, '#f0eee8', c.ink, 1.2);
      break;
  }
  if (c.carry === 'spear') s += line(`M${t(82)} ${t(30)} V${t(88)}`, WALNUT, 2.4) + pathEl(`M${t(82)} ${t(22)} L${t(85)} ${t(32)} L${t(79)} ${t(32)} Z`, STEEL, c.ink, 1);
  if (c.carry === 'staff') s += line(`M${t(82)} ${t(34)} V${t(86)}`, WALNUT, 2.4) + circ(t(82), t(32), 4 * k, CYAN, c.ink, 1);
  if (c.carry === 'rifle') s += line(`M${t(22)} ${t(40)} L${t(78)} ${t(74)}`, EBONY, 2.6);
  if (c.carry === 'tray') s += ell(t(78), t(70), 9 * k, 6 * k, STEEL, c.ink, 1.2);
  if (c.carry === 'book') s += rect(t(44), t(66), 12 * k, 9 * k, '#7a2f35', c.ink, 1);
  return s;
}

// ---- The catalogue ----

type Info = NonNullable<MapAsset['indoor']>;
const I = (id: string, name: string, sets: AssetSet[] | null, classes: Info['classes'], role: string, rooms: string[], metres: number, fill: string, words: string, draw: (c: AssetColors) => string, extra: Partial<Info> = {}): MapAsset => ({
  id,
  name,
  group: 'indoors',
  fill,
  words: `${words} indoor floor plan furniture`,
  ...(sets ? { sets } : {}),
  indoor: { role, rooms, classes, metres, ...extra },
  draw,
});
const OLD: AssetSet[] = ['medieval', 'fantasy'];
const FAN: AssetSet[] = ['fantasy'];
const WAR: AssetSet[] = ['wartime'];
const MOD: AssetSet[] = ['modern'];
const SF: AssetSet[] = ['scifi'];
const PERIOD: AssetSet[] = ['wartime', 'modern'];
const OLDWAR: AssetSet[] = ['medieval', 'fantasy', 'wartime'];
const P: Info['classes'] = ['poor'];
const C: Info['classes'] = ['common'];
const PC: Info['classes'] = ['poor', 'common'];
const CW: Info['classes'] = ['common', 'wealthy'];
const WG: Info['classes'] = ['wealthy', 'grand'];
const G: Info['classes'] = ['grand'];
const ALL: Info['classes'] = ['poor', 'common', 'wealthy', 'grand'];
const SLEEP = ['bedroom', 'guest', 'quarters', 'servants'];
const SIT = ['hall', 'living', 'parlour', 'great-hall', 'taproom'];
const STORE = ['storage', 'cellar', 'pantry', 'cargo'];
const RACK = ['armoury', 'guard'];
const STORAGE = { storage: true as const };

export const INDOOR_ASSETS: readonly MapAsset[] = [
  // ---- Beds ----
  I('straw-pallet', 'Straw pallet', OLD, P, 'bed', [...SLEEP, 'living', 'stable', 'prison', 'dormitory'], 2.2, STRAW, 'pallet straw mattress poor bed', ({ ink, fill }) => rect(25, 4, 50, 90, fill, ink, W, 6) + Array.from({ length: 9 }, (_, i) => line(`M${30 + (i % 3) * 14} ${12 + i * 9} l8 -3`, shade(fill, -0.3), 1)).join('') + rect(32, 60, 36, 30, '#8b7a5e', ink, 1.2, 4)),
  I('cot', 'Camp cot', PERIOD, P, 'bed', [...SLEEP, 'ward', 'dormitory'], 2.2, '#7d8460', 'cot camp bed army folding', ({ ink, fill }) => rect(32, 4, 36, 90, fill, ink) + line('M32 4 L68 94 M68 4 L32 94', shade(fill, -0.3), 1) + rect(36, 8, 28, 12, LINEN, ink, 1, 3)),
  I('bed-plain', 'Plain bed', OLD, C, 'bed', SLEEP, 2.4, '#7f8fa8', 'bed wooden plain blanket', ({ ink, fill }) => bed(54, 88, { frame: OAK, cover: fill, ink })),
  I('bed-fourposter', 'Four-poster bed', OLD, WG, 'bed', SLEEP, 2.8, '#7a2f35', 'four poster bed canopy noble', ({ ink, fill }) => bed(70, 82, { frame: WALNUT, cover: fill, ink, pillows: 2, posts: WALNUT, canopy: shade(fill, -0.2), trim: GOLD })),
  I('bed-royal', 'Royal bed', OLDWAR, G, 'bed', ['bedroom'], 3.2, '#5a2a7a', 'royal bed canopy king queen golden', ({ ink, fill }) => bed(78, 80, { frame: EBONY, cover: fill, ink, pillows: 3, posts: GOLD, canopy: GOLD, trim: GOLD, quilt: true })),
  I('bed-iron', 'Iron bedstead', WAR, PC, 'bed', [...SLEEP, 'ward', 'dormitory'], 2.3, '#8a8f9c', 'iron bedstead metal bed', ({ ink, fill }) => bed(48, 88, { frame: IRON, cover: fill, ink })),
  I('bed-double-30s', 'Double bed (1930s)', WAR, CW, 'bed', SLEEP, 2.4, '#b58a6a', 'double bed 1930s eiderdown', ({ ink, fill }) => bed(72, 86, { frame: WALNUT, cover: fill, ink, pillows: 2, quilt: true })),
  I('bed-double', 'Double bed', MOD, CW, 'bed', SLEEP, 2.4, '#6f8fa8', 'double bed duvet', ({ ink, fill }) => bed(72, 86, { frame: '#c9c3b8', cover: fill, ink, pillows: 2 })),
  I('bed-king', 'King-size bed', MOD, WG, 'bed', SLEEP, 2.6, '#e6e0d6', 'king size bed luxury hotel', ({ ink, fill }) => bed(80, 84, { frame: '#4a4440', cover: fill, ink, pillows: 4 }) + rect(14, 74, 72, 12, '#8a7a6a', ink, 1)),
  I('bunk-beds', 'Bunk beds', ['wartime', 'modern', 'scifi'], PC, 'bed', ['dormitory', 'quarters', 'servants', 'bedroom'], 2.2, '#6f7a5a', 'bunk beds barracks double decker', ({ ink, fill }) => bed(44, 88, { frame: DARKSTEEL, cover: fill, ink }) + rect(26, 2, 48, 6, DARKSTEEL, ink, 1.2) + line('M28 92 h44', ink, 1.2)),
  I('sleep-pod', 'Sleeping pod', SF, PC, 'bed', ['quarters', 'dormitory'], 2.4, '#9aa6b2', 'sleeping pod bunk capsule', ({ ink, fill }) => rect(28, 4, 44, 90, fill, ink, W, 18) + rect(32, 10, 36, 78, '#26303a', ink, 1.2, 14) + rect(36, 14, 28, 8, CYAN, 'none', 0, 3)),
  I('cabin-bed', 'Cabin bed', SF, CW, 'bed', ['quarters', 'bedroom'], 2.4, '#3f6b8a', 'cabin bed starship quarters', ({ ink, fill }) => bed(62, 86, { frame: '#c6ced6', cover: fill, ink, pillows: 2 }) + line('M22 12 H78', CYAN, 1.6)),
  I('hospital-bed', 'Hospital bed', ['wartime', 'modern', 'scifi'], ALL, 'bed', ['ward', 'surgery'], 2.3, '#e8eef2', 'hospital bed ward patient', ({ ink, fill }) => bed(48, 86, { frame: STEEL, cover: fill, ink }) + rect(24, 30, 4, 30, STEEL, ink, 1)),
  I('cradle', 'Cradle', null, ALL, 'decor', ['bedroom'], 1.1, OAK, 'cradle crib baby', ({ ink, fill }) => rect(25, 10, 50, 80, fill, ink, W, 22) + rect(31, 18, 38, 64, '#f4e6d4', ink, 1.2, 16)),

  // ---- Tables ----
  I('rough-table', 'Rough table', OLD, P, 'table', ['living', 'kitchen', 'hall', 'taproom'], 1.6, PINE, 'rough table plank poor', ({ ink, fill }) => wood(18, 34, 64, 32, fill, ink)),
  I('trestle-table', 'Trestle table', OLD, PC, 'table', ['hall', 'great-hall', 'taproom', 'kitchen', 'mess', 'living'], 3, OAK, 'trestle table long', ({ ink, fill }) => wood(4, 38, 92, 24, fill, ink) + setting(20, 50, ink) + setting(50, 50, ink) + candle(78, 50)),
  I('feast-table', 'Feast table', OLDWAR, WG, 'table', ['great-hall', 'dining', 'throne'], 6.5, WALNUT, 'feast banquet high table long', ({ ink, fill }) => table(96, 16, fill, ink, '#f2ecdc') + [10, 26, 42, 58, 74, 90].map((x) => setting(x, 50, ink)).join('') + candle(34, 50) + candle(66, 50)),
  I('round-table', 'Round table', OLD, CW, 'table', ['hall', 'great-hall', 'study', 'meeting', 'command'], 3, OAK, 'round table council knights', ({ ink, fill }) => circ(50, 50, 40, fill, ink) + circ(50, 50, 30, 'none', shade(fill, -0.2), 1) + [0, 60, 120, 180, 240, 300].map((a) => setting(50 + Math.cos((a * Math.PI) / 180) * 30, 50 + Math.sin((a * Math.PI) / 180) * 30, ink)).join('')),
  I('kitchen-table', 'Kitchen table', PERIOD, PC, 'table', ['kitchen', 'living'], 1.8, '#c9a874', 'kitchen table', ({ ink, fill }) => table(70, 44, fill, ink) + setting(34, 50, ink)),
  I('dining-table-30s', 'Dining table (1930s)', WAR, WG, 'table', ['dining', 'parlour'], 3.2, WALNUT, 'dining table mahogany', ({ ink, fill }) => table(86, 34, fill, ink) + [20, 40, 60, 80].map((x) => setting(x, 42, ink) + setting(x, 58, ink)).join('') + candle(50, 50)),
  I('dining-table', 'Dining table', MOD, CW, 'table', ['dining', 'living', 'kitchen'], 2.6, '#a68a6a', 'dining table', ({ ink, fill }) => table(82, 38, fill, ink) + [28, 50, 72].map((x) => setting(x, 50, ink)).join('')),
  I('banquet-table', 'Banquet table', PERIOD, G, 'table', ['great-hall', 'dining', 'throne'], 7, '#f2ecdc', 'banquet table gala dinner state', ({ ink, fill }) => table(96, 18, WALNUT, ink, fill) + [8, 20, 32, 44, 56, 68, 80, 92].map((x) => setting(x, 50, ink)).join('') + candle(26, 50) + candle(50, 50) + candle(74, 50)),
  I('cafe-table', 'Café table', PERIOD, PC, 'table', ['taproom', 'mess', 'shop'], 1.6, '#e6ddc8', 'cafe table bistro', ({ ink, fill }) => circ(50, 50, 20, fill, ink) + chair(50, 22, 14, '#2f4a3a', ink, 0) + chair(50, 78, 14, '#2f4a3a', ink, 180) + setting(46, 50, ink)),
  I('mess-table', 'Mess table', ['wartime', 'modern', 'scifi'], PC, 'table', ['mess', 'dormitory', 'kitchen'], 3, STEEL, 'mess table canteen', ({ ink, fill }) => rect(6, 40, 88, 20, fill, ink, W, 2) + rect(6, 28, 88, 8, shade(fill, -0.15), ink, 1.2) + rect(6, 64, 88, 8, shade(fill, -0.15), ink, 1.2)),
  I('holo-table', 'Holo-table', SF, CW, 'table', ['meeting', 'command', 'bridge', 'lab'], 2.6, '#3a4654', 'holo table hologram tactical display', ({ ink, fill }) => circ(50, 50, 38, fill, ink) + circ(50, 50, 28, '#16212c', ink, 1) + circ(50, 50, 18, 'none', CYAN, 1.4) + circ(50, 50, 8, CYAN, 'none', 0) + line('M30 50 H70 M50 30 V70', CYAN, 0.8)),
  I('map-table', 'Map table', OLDWAR, CW, 'table', ['command', 'guard', 'study', 'meeting'], 2.8, OAK, 'map table war room plan campaign', ({ ink, fill }) => table(84, 56, fill, ink) + rect(18, 28, 64, 44, '#e9dcbc', ink, 1) + line('M24 50 Q40 36 52 48 T76 44', '#7a5a3a', 1.2) + circ(40, 46, 2.2, RED, 'none', 0) + circ(62, 54, 2.2, '#2f4f7a', 'none', 0)),

  // ---- Seats ----
  I('stool', 'Stool', OLDWAR, PC, 'seat', [...SIT, 'kitchen', 'workshop', 'shop'], 0.5, PINE, 'stool seat', ({ ink, fill }) => circ(50, 50, 34, fill, ink) + circ(50, 50, 22, 'none', shade(fill, -0.2), 1)),
  I('bench', 'Bench', OLD, PC, 'seat', [...SIT, 'kitchen', 'mess', 'stable'], 2, OAK, 'bench seat', ({ ink, fill }) => wood(4, 40, 92, 20, fill, ink)),
  I('wooden-chair', 'Wooden chair', OLDWAR, C, 'seat', [...SIT, 'kitchen', 'study', 'dining', 'office', 'bedroom'], 0.6, OAK, 'wooden chair', ({ ink, fill }) => chair(50, 54, 60, fill, ink)),
  I('carved-chair', 'Carved chair', OLD, WG, 'seat', ['great-hall', 'dining', 'study', 'parlour', 'bedroom'], 0.8, WALNUT, 'carved chair high back', ({ ink, fill }) => chair(50, 56, 60, fill, ink, 0, '#7a2f35') + circ(20, 22, 4, GOLD, ink, 1) + circ(80, 22, 4, GOLD, ink, 1)),
  I('throne', 'Throne', OLDWAR, G, 'throne', ['throne', 'great-hall'], 2, GOLD, 'throne seat king queen royal', ({ ink, fill }) => rect(14, 70, 72, 26, '#7a2f35', ink, 1.6) + rect(24, 8, 52, 18, fill, ink) + rect(24, 22, 52, 52, fill, ink, W, 4) + rect(32, 28, 36, 40, '#5a2a7a', ink, 1.2, 4) + circ(24, 14, 5, '#c0392b', ink, 1) + circ(76, 14, 5, '#c0392b', ink, 1) + circ(50, 12, 5, '#2f7ab0', ink, 1)),
  I('settle', 'Settle by the fire', OLD, C, 'seat', ['hall', 'living', 'taproom', 'parlour'], 1.8, OAK, 'settle high backed bench fireside', ({ ink, fill }) => rect(6, 30, 88, 36, fill, ink) + rect(6, 26, 88, 10, shade(fill, -0.25), ink, 1.4) + rect(10, 38, 80, 24, '#7a5a3a', ink, 1)),
  I('pew', 'Pew', ['medieval', 'fantasy', 'wartime', 'modern'], ALL, 'pew', ['nave', 'chapel'], 3.5, OAK, 'pew church bench', ({ ink, fill }) => rect(4, 36, 92, 22, fill, ink) + rect(4, 30, 92, 8, shade(fill, -0.25), ink, 1.4)),
  I('armchair-30s', 'Armchair (1930s)', WAR, CW, 'seat', ['living', 'parlour', 'study', 'library', 'bedroom'], 0.9, '#7a4a3a', 'armchair wingback leather club chair', ({ ink, fill }) => rect(12, 16, 76, 72, fill, ink, W, 10) + rect(24, 30, 52, 52, shade(fill, 0.15), ink, 1.2, 6) + rect(12, 12, 76, 16, shade(fill, -0.2), ink, 1.4, 6)),
  I('chesterfield', 'Chesterfield sofa', WAR, WG, 'seat', ['living', 'parlour', 'study', 'library'], 2.2, '#5a3328', 'chesterfield sofa leather buttoned', ({ ink, fill }) => rect(4, 22, 92, 54, fill, ink, W, 8) + rect(4, 18, 92, 14, shade(fill, -0.2), ink, 1.4, 6) + rect(14, 34, 34, 36, shade(fill, 0.12), ink, 1, 4) + rect(52, 34, 34, 36, shade(fill, 0.12), ink, 1, 4) + Array.from({ length: 8 }, (_, i) => circ(12 + i * 11, 24, 1.2, shade(fill, -0.4), 'none', 0)).join('')),
  I('armchair', 'Armchair', MOD, CW, 'seat', ['living', 'parlour', 'study', 'bedroom', 'office'], 0.9, '#6f8a9a', 'armchair seat', ({ ink, fill }) => rect(12, 14, 76, 74, fill, ink, W, 12) + rect(24, 30, 52, 50, shade(fill, 0.2), ink, 1.2, 8)),
  I('sofa', 'Sofa', MOD, CW, 'seat', ['living', 'parlour', 'office'], 2.2, '#8a8f99', 'sofa couch settee', ({ ink, fill }) => rect(4, 24, 92, 50, fill, ink, W, 10) + rect(4, 20, 92, 12, shade(fill, -0.15), ink, 1.4, 6) + rect(14, 34, 24, 34, shade(fill, 0.15), ink, 1, 5) + rect(38, 34, 24, 34, shade(fill, 0.15), ink, 1, 5) + rect(62, 34, 24, 34, shade(fill, 0.15), ink, 1, 5)),
  I('office-chair', 'Office chair', ['modern', 'scifi'], C, 'seat', ['office', 'study', 'meeting', 'command', 'lab'], 0.7, '#3a3f46', 'office chair swivel', ({ ink, fill }) => circ(50, 54, 30, fill, ink) + rect(26, 18, 48, 14, shade(fill, -0.2), ink, 1.4, 6)),
  I('plastic-chair', 'Plastic chair', MOD, PC, 'seat', [...SIT, 'kitchen', 'mess', 'office', 'bedroom', 'ward'], 0.5, '#e6e1d8', 'plastic chair cheap', ({ ink, fill }) => chair(50, 54, 60, fill, ink)),
  I('folding-chair', 'Folding chair', ['wartime', 'modern', 'scifi'], PC, 'seat', [...SIT, 'mess', 'command', 'dormitory', 'meeting', 'ward', 'guard'], 0.5, '#6f7a5a', 'folding chair camp chair', ({ ink, fill }) => chair(50, 54, 56, fill, ink) + line('M24 34 L76 80 M76 34 L24 80', shade(fill, -0.3), 1)),
  I('cast-iron-stove', 'Cast-iron stove', WAR, PC, 'hearth', ['living', 'kitchen', 'dormitory', 'office', 'guard', 'mess', 'workshop'], 1, '#2f2f33', 'cast iron stove pot belly', ({ ink, fill }) => circ(50, 50, 30, fill, ink) + circ(50, 50, 18, '#5a5a60', ink, 1.2) + flame(50, 50, 8) + line('M50 20 V6', ink, 3)),
  I('wood-burner', 'Wood-burning stove', MOD, ALL, 'hearth', ['living', 'parlour', 'kitchen', 'study'], 1.1, '#26262a', 'wood burning stove log burner', ({ ink, fill }) => rect(20, 6, 60, 46, fill, ink, W, 4) + rect(30, 16, 40, 26, '#3a2a22', ink, 1) + flame(50, 30, 9) + rect(14, 52, 72, 10, '#8a8a8a', ink, 1)),
  I('holo-fire', 'Holo-fire', SF, WG, 'hearth', ['quarters', 'living', 'parlour', 'mess', 'bridge'], 2, '#2f3a46', 'holo fire hologram fireplace', ({ ink, fill }) => rect(8, 4, 84, 22, fill, ink, W, 4) + pathEl('M30 26 Q50 46 70 26', 'rgba(232,116,42,0.45)', 'none', 0) + flame(50, 18, 7) + line('M14 10 H86', CYAN, 1)),
  I('designer-sofa', 'Designer sofa', MOD, WG, 'seat', ['living', 'parlour', 'office', 'study'], 2.6, '#e6e1d8', 'designer sofa luxury corner sofa', ({ ink, fill }) => pathEl('M4 20 H96 V80 H70 V44 H4 Z', fill, ink) + pathEl('M10 26 H90 V74 H76 V38 H10 Z', shade(fill, -0.08), 'none', 0) + rect(20, 22, 18, 14, '#c9a874', ink, 1, 4)),
  I('pendant-lights', 'Pendant lights', MOD, WG, 'light', ['dining', 'kitchen', 'living', 'hall', 'office', 'parlour'], 1.2, '#d1a849', 'pendant lights designer lamps', ({ ink, fill }) => [30, 50, 70].map((x) => circ(x, 50, 10, 'rgba(255,214,107,0.4)', 'none', 0) + circ(x, 50, 6, fill, ink, 1.2)).join('')),
  I('copper-bath', 'Copper bath', OLDWAR, WG, 'bath', ['bath', 'bedroom'], 1.9, '#b8733a', 'copper bath tub roll top', ({ ink, fill }) => rect(20, 4, 60, 92, fill, ink, W, 26) + rect(28, 12, 44, 76, WATER, ink, 1.2, 20) + circ(50, 16, 2.5, GOLD, 'none', 0)),
  I('lounge-seat', 'Lounge seat', SF, WG, 'seat', ['quarters', 'mess', 'bridge', 'meeting', 'living', 'parlour'], 1.4, '#7a2f35', 'lounge seat sofa starship', ({ ink, fill }) => rect(6, 20, 88, 56, '#c6ced6', ink, W, 18) + rect(14, 28, 72, 40, fill, ink, 1.2, 14) + line('M14 34 H86', CYAN, 1)),
  I('wall-light', 'Wall light', SF, ALL, 'light', ['quarters', 'corridor', 'mess', 'bridge', 'lab', 'engine', 'cargo', 'airlock', 'command', 'bath'], 0.8, '#dff6ff', 'wall light sconce strip', ({ ink, fill }) => rect(14, 4, 72, 12, fill, ink, 1.2, 4) + rect(20, 8, 60, 4, CYAN, 'none', 0, 2) + pathEl('M20 16 L10 40 H90 L80 16 Z', 'rgba(79,214,224,0.2)', 'none', 0)),
  I('wall-cabinet', 'Wall cabinet', SF, ALL, 'storage', ['quarters', 'lab', 'mess', 'command', 'bridge', 'surgery', 'kitchen'], 1.6, '#c6ced6', 'wall cabinet storage unit', ({ ink, fill }) => rect(6, 4, 88, 28, fill, ink, W, 4) + line('M36 4 V32 M64 4 V32', shade(fill, -0.3), 1) + [21, 50, 79].map((x) => rect(x - 4, 22, 8, 3, CYAN, 'none', 0, 1)).join(''), STORAGE),
  I('workstation', 'Workstation', SF, ALL, 'desk', ['quarters', 'lab', 'office', 'command', 'study', 'archive'], 1.6, '#3a4654', 'workstation terminal desk', ({ ink, fill }) => rect(6, 4, 88, 40, fill, ink, W, 4) + rect(26, 8, 48, 16, '#16212c', ink, 1, 3) + line('M30 16 H62', CYAN, 1.2) + rect(36, 30, 28, 8, '#5f6973', ink, 0.8)),
  I('wash-unit', 'Wash unit', SF, ALL, 'sink', ['bath', 'quarters', 'surgery', 'lab', 'kitchen', 'mess'], 1, '#c6ced6', 'wash unit basin sink', ({ ink, fill }) => rect(10, 4, 80, 34, fill, ink, W, 6) + ell(50, 20, 22, 10, '#9ac6dc', ink, 1) + circ(50, 8, 2.5, CYAN, 'none', 0)),
  I('crew-seat', 'Crew seat', SF, C, 'seat', ['bridge', 'mess', 'command', 'quarters', 'airlock'], 0.8, '#4a5866', 'crew seat acceleration couch', ({ ink, fill }) => rect(18, 14, 64, 74, fill, ink, W, 14) + rect(28, 26, 44, 52, shade(fill, 0.2), ink, 1.2, 10) + line('M32 40 H68', CYAN, 1.2)),
  I('captains-chair', 'Captain’s chair', SF, WG, 'throne', ['bridge', 'command'], 1.4, '#2f3a46', 'captain chair command seat', ({ ink, fill }) => rect(12, 10, 76, 80, fill, ink, W, 16) + rect(24, 24, 52, 56, '#7a2f35', ink, 1.2, 10) + rect(4, 40, 10, 34, STEEL, ink, 1.2, 3) + rect(86, 40, 10, 34, STEEL, ink, 1.2, 3) + circ(9, 46, 2, CYAN, 'none', 0) + circ(91, 46, 2, RED, 'none', 0)),

  // ---- Storage (it can hold things) ----
  I('storage-chest', 'Chest', OLD, PC, 'storage', [...SLEEP, ...STORE, 'living', 'hall'], 1.1, OAK, 'chest trunk coffer storage', ({ ink, fill }) => wood(10, 22, 80, 56, fill, ink) + rect(10, 22, 80, 10, shade(fill, -0.15), ink, 1.4) + rect(44, 44, 12, 10, IRON, ink, 1.2), STORAGE),
  I('strongbox', 'Iron-bound strongbox', OLDWAR, WG, 'storage', ['treasury', 'study', 'bedroom', 'office'], 1, WALNUT, 'strongbox iron bound lockbox', ({ ink, fill }) => rect(10, 20, 80, 60, fill, ink) + line('M10 34 H90 M10 66 H90 M30 20 V80 M70 20 V80', IRON, 3) + rect(42, 42, 16, 16, GOLD, ink, 1.2), STORAGE),
  I('oak-wardrobe', 'Oak wardrobe', OLD, CW, 'storage', SLEEP, 1.6, OAK, 'wardrobe press armoire clothes', ({ ink, fill }) => rect(6, 4, 88, 40, fill, ink) + line('M50 4 V44', shade(fill, -0.3), 1.4) + circ(46, 34, 1.6, IRON, 'none', 0) + circ(54, 34, 1.6, IRON, 'none', 0), STORAGE),
  I('dresser', 'Dresser', OLDWAR, PC, 'storage', ['kitchen', 'living', 'hall'], 1.8, PINE, 'dresser plates kitchen cupboard', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink) + [16, 34, 52, 70, 84].map((x) => ell(x, 14, 6, 3, '#e9eef0', ink, 0.8)).join('') + line('M4 24 H96', shade(fill, -0.3), 1), STORAGE),
  I('cupboard', 'Cupboard', null, PC, 'storage', ['kitchen', 'pantry', 'storage', 'living', 'servants'], 1.2, '#a2835a', 'cupboard larder storage', ({ ink, fill }) => rect(8, 4, 84, 46, fill, ink) + line('M50 4 V50', shade(fill, -0.3), 1.2) + circ(45, 40, 1.6, IRON, 'none', 0) + circ(55, 40, 1.6, IRON, 'none', 0), STORAGE),
  I('walnut-wardrobe', 'Walnut wardrobe', WAR, CW, 'storage', SLEEP, 1.6, WALNUT, 'wardrobe 1930s walnut veneer', ({ ink, fill }) => rect(6, 4, 88, 38, fill, ink) + rect(10, 8, 38, 30, shade(fill, 0.12), ink, 1) + rect(52, 8, 38, 30, shade(fill, 0.12), ink, 1) + circ(48, 26, 1.4, GOLD, 'none', 0) + circ(52, 26, 1.4, GOLD, 'none', 0), STORAGE),
  I('chest-of-drawers', 'Chest of drawers', PERIOD, CW, 'storage', [...SLEEP, 'study'], 1.1, '#9a7350', 'chest of drawers bureau', ({ ink, fill }) => rect(8, 4, 84, 44, fill, ink) + [16, 28, 40].map((y) => line(`M8 ${y} H92`, shade(fill, -0.3), 1) + circ(50, y - 6, 1.5, GOLD, 'none', 0)).join(''), STORAGE),
  I('wardrobe', 'Wardrobe', MOD, C, 'storage', SLEEP, 1.8, '#e6e1d8', 'wardrobe closet', ({ ink, fill }) => rect(4, 4, 92, 34, fill, ink) + line('M35 4 V38 M65 4 V38', shade(fill, -0.3), 1.2), STORAGE),
  I('filing-cabinet', 'Filing cabinet', PERIOD, C, 'storage', ['office', 'archive', 'command', 'study'], 0.6, '#7d8a7d', 'filing cabinet files records drawers', ({ ink, fill }) => rect(12, 4, 76, 62, fill, ink) + [20, 36, 52].map((y) => rect(36, y, 28, 5, shade(fill, -0.25), ink, 0.8)).join(''), STORAGE),
  I('safe', 'Safe', PERIOD, WG, 'storage', ['office', 'study', 'treasury', 'bedroom', 'shop'], 0.8, '#3f4a46', 'safe strongroom vault', ({ ink, fill }) => rect(12, 6, 76, 76, fill, ink) + rect(20, 14, 60, 60, shade(fill, 0.1), ink, 1.2) + circ(50, 44, 12, STEEL, ink, 1.4) + line('M50 34 V54 M40 44 H60', ink, 1.2), STORAGE),
  I('lockers', 'Lockers', ['wartime', 'modern', 'scifi'], PC, 'storage', ['dormitory', 'quarters', 'airlock', 'servants', 'armoury'], 2, '#7d8a6a', 'lockers barracks changing', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink) + [22, 40, 58, 76].map((x) => line(`M${x} 4 V34`, shade(fill, -0.3), 1.2)).join('') + [13, 31, 49, 67, 85].map((x) => line(`M${x - 3} 12 h6`, shade(fill, -0.4), 0.8)).join(''), STORAGE),
  I('storage-locker', 'Storage locker', SF, PC, 'storage', ['cargo', 'quarters', 'lab', 'engine', 'storage'], 1.4, '#8a96a2', 'storage locker crate bin', ({ ink, fill }) => rect(8, 4, 84, 40, fill, ink, W, 4) + rect(16, 12, 68, 24, shade(fill, -0.2), ink, 1, 3) + rect(44, 20, 12, 8, CYAN, 'none', 0, 2), STORAGE),
  I('crate', 'Crate', null, PC, 'storage', [...STORE, 'workshop', 'shop', 'stable', 'armoury'], 1, PINE, 'crate box wooden', ({ ink, fill }) => rect(12, 12, 76, 76, fill, ink) + line('M12 12 L88 88 M88 12 L12 88', shade(fill, -0.25), 2) + rect(12, 12, 76, 76, 'none', shade(fill, -0.3), 3), STORAGE),
  I('barrels', 'Barrels', OLDWAR, PC, 'storage', ['cellar', 'storage', 'taproom', 'kitchen', 'pantry', 'cargo'], 1.6, '#8a6038', 'barrels casks ale wine', ({ ink, fill }) => [[30, 32], [70, 32], [50, 68]].map(([x, y]) => circ(x!, y!, 19, fill, ink) + circ(x!, y!, 14, 'none', IRON, 1.6) + circ(x!, y!, 5, shade(fill, -0.3), 'none', 0)).join(''), STORAGE),
  I('sacks', 'Sacks of grain', OLD, PC, 'storage', ['storage', 'pantry', 'stable', 'cellar', 'kitchen'], 1.4, '#c8b48a', 'sacks grain flour', ({ ink, fill }) => [[30, 34], [68, 30], [48, 68]].map(([x, y]) => ell(x!, y!, 18, 14, fill, ink) + line(`M${x! - 6} ${y! - 12} q6 -4 12 0`, shade(fill, -0.3), 1.2)).join(''), STORAGE),
  I('cargo-container', 'Cargo container', ['modern', 'scifi'], C, 'storage', ['cargo', 'storage'], 4, '#b84a3a', 'cargo container shipping', ({ ink, fill }) => rect(4, 30, 92, 40, fill, ink) + Array.from({ length: 11 }, (_, i) => line(`M${12 + i * 7.5} 32 V68`, shade(fill, -0.25), 1)).join(''), STORAGE),
  I('oak-bookcase', 'Oak bookcase', OLD, CW, 'storage', ['library', 'study', 'archive', 'parlour'], 1.8, OAK, 'bookcase books shelves library', ({ ink, fill }) => rect(4, 4, 92, 24, fill, ink) + books(8, 8, 84, 16), STORAGE),
  I('bookcase', 'Bookcase', PERIOD, C, 'storage', ['library', 'study', 'archive', 'living', 'office'], 1.8, '#9a7350', 'bookcase books shelves', ({ ink, fill }) => rect(4, 4, 92, 22, fill, ink) + books(8, 7, 84, 15), STORAGE),
  I('data-shelves', 'Data shelves', SF, C, 'storage', ['archive', 'lab', 'library', 'command'], 1.8, '#5f6973', 'data shelves server racks archive', ({ ink, fill }) => rect(4, 4, 92, 24, fill, ink) + Array.from({ length: 10 }, (_, i) => rect(8 + i * 8.6, 8, 6, 16, '#26303a', 'none', 0) + circ(11 + i * 8.6, 12, 1, i % 3 ? CYAN : '#7ee07e', 'none', 0)).join(''), STORAGE),
  I('scroll-rack', 'Scroll rack', OLD, WG, 'storage', ['library', 'archive', 'study', 'lab'], 1.8, WALNUT, 'scroll rack scriptorium honeycomb', ({ ink, fill }) => rect(4, 4, 92, 28, fill, ink) + Array.from({ length: 18 }, (_, i) => circ(10 + (i % 9) * 10, 11 + Math.floor(i / 9) * 12, 4, '#efe2c2', ink, 0.8)).join(''), STORAGE),
  I('weapon-rack', 'Weapon rack', OLD, ALL, 'rack', RACK, 2, OAK, 'weapon rack swords spears armoury', ({ ink, fill }) => rect(4, 4, 92, 14, fill, ink) + [14, 30, 46, 62, 78].map((x) => line(`M${x} 18 V60`, STEEL, 2.4) + rect(x - 5, 56, 10, 4, ink, 'none', 0)).join(''), STORAGE),
  I('rifle-rack', 'Rifle rack', WAR, ALL, 'rack', [...RACK, 'dormitory', 'command'], 2, '#6f5a3e', 'rifle rack guns armoury', ({ ink, fill }) => rect(4, 4, 92, 12, fill, ink) + Array.from({ length: 7 }, (_, i) => line(`M${12 + i * 12} 16 V64`, EBONY, 3) + rect(9 + i * 12, 56, 6, 10, WALNUT, ink, 0.8)).join(''), STORAGE),
  I('armour-stand', 'Suit of armour', OLD, WG, 'decor', ['great-hall', 'hall', 'corridor', 'armoury', 'throne'], 0.8, STEEL, 'suit of armour knight stand', ({ ink, fill }) => person({ body: fill, ink, hat: 'helmet', skin: fill, hair: fill, carry: 'spear' })),
  I('weapons-locker', 'Weapons locker', SF, ALL, 'rack', ['armoury', 'guard', 'command', 'airlock'], 2, '#4a5866', 'weapons locker blaster rifles', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink, W, 3) + [20, 40, 60, 80].map((x) => line(`M${x - 8} 12 H${x + 6}`, '#26303a', 4)).join('') + rect(44, 26, 12, 4, RED, 'none', 0), STORAGE),
  I('display-case', 'Display case', ['wartime', 'modern', 'scifi'], WG, 'decor', ['shop', 'treasury', 'library', 'hall'], 1.4, GLASS, 'display case cabinet museum glass', ({ ink, fill }) => rect(8, 20, 84, 50, fill, ink) + rect(14, 26, 72, 38, shade(fill, 0.3), ink, 1) + circ(34, 45, 5, GOLD, ink, 1) + rect(56, 40, 14, 10, '#7a2f35', ink, 1), STORAGE),
  I('sideboard', 'Sideboard', PERIOD, WG, 'storage', ['dining', 'parlour', 'living'], 2, WALNUT, 'sideboard buffet credenza', ({ ink, fill }) => rect(4, 4, 92, 26, fill, ink) + line('M35 4 V30 M65 4 V30', shade(fill, -0.3), 1) + candle(20, 16) + ell(50, 16, 8, 5, STEEL, ink, 1), STORAGE),
  I('gold-coffer', 'Gold coffer', OLDWAR, G, 'storage', ['treasury', 'bedroom', 'throne'], 1, GOLD, 'gold coffer jewels treasure casket', ({ ink, fill }) => rect(12, 22, 76, 56, fill, ink) + rect(12, 22, 76, 12, shade(fill, -0.15), ink, 1.4) + circ(50, 56, 6, '#c0392b', ink, 1) + circ(30, 56, 4, '#2f7ab0', ink, 1) + circ(70, 56, 4, '#3f9a5a', ink, 1), STORAGE),
  I('heap-of-gold', 'Heap of gold', OLD, G, 'decor', ['treasury'], 2, GOLD, 'heap gold coins hoard', ({ ink, fill }) => ell(50, 54, 40, 30, fill, ink) + Array.from({ length: 16 }, (_, i) => circ(26 + (i * 37) % 50, 36 + (i * 23) % 36, 3.6, shade(fill, i % 2 ? 0.2 : -0.1), ink, 0.8)).join('') + circ(56, 46, 5, '#c0392b', ink, 1)),

  // ---- Desks, counters and consoles ----
  I('writing-desk', 'Writing desk', OLD, ALL, 'desk', ['study', 'library', 'bedroom', 'office', 'archive'], 1.5, WALNUT, 'writing desk escritoire quill', ({ ink, fill }) => rect(6, 4, 88, 44, fill, ink) + rect(30, 16, 26, 18, '#efe2c2', ink, 1) + candle(72, 24) + line('M62 14 l6 10', '#2b2320', 1.2), STORAGE),
  I('roll-top-desk', 'Roll-top desk', WAR, ALL, 'desk', ['study', 'office', 'library', 'command'], 1.6, '#7a5232', 'roll top desk bureau', ({ ink, fill }) => rect(6, 4, 88, 46, fill, ink) + rect(10, 4, 80, 16, shade(fill, -0.2), ink, 1.2) + rect(36, 26, 28, 16, '#efe2c2', ink, 1) + rect(72, 26, 12, 10, '#3a3a3a', ink, 1), STORAGE),
  I('office-desk', 'Office desk', MOD, ALL, 'desk', ['office', 'study', 'meeting'], 1.6, '#c9c3b8', 'office desk computer', ({ ink, fill }) => rect(6, 4, 88, 44, fill, ink) + rect(36, 8, 28, 4, '#26303a', ink, 1) + rect(32, 26, 26, 8, '#e8e8e8', ink, 0.8) + circ(70, 30, 3, '#ffffff', ink, 0.8), STORAGE),
  I('executive-desk', 'Executive desk', ['wartime', 'modern'], WG, 'desk', ['study', 'office', 'command'], 2.2, EBONY, 'executive desk partners desk', ({ ink, fill }) => rect(4, 4, 92, 46, fill, ink) + rect(10, 10, 80, 34, '#2f4a3a', ink, 1) + rect(40, 18, 20, 14, '#efe2c2', ink, 0.8) + circ(20, 20, 4, GOLD, ink, 1), STORAGE),
  I('console', 'Console', SF, ALL, 'console', ['bridge', 'command', 'lab', 'engine', 'airlock', 'cargo'], 1.6, '#3a4654', 'console terminal controls panel', ({ ink, fill }) => pathEl('M6 4 H94 L86 40 H14 Z', fill, ink) + rect(18, 10, 64, 16, '#16212c', ink, 1, 2) + line('M22 18 H44 M48 14 H76', CYAN, 1.2) + [26, 38, 50, 62, 74].map((x) => circ(x, 32, 2, x === 50 ? RED : '#7ee07e', 'none', 0)).join('')),
  I('nav-console', 'Navigation console', SF, CW, 'console', ['bridge', 'command'], 2, '#2f3a46', 'navigation helm pilot station', ({ ink, fill }) => pathEl('M10 30 Q50 4 90 30 L80 60 Q50 44 20 60 Z', fill, ink) + pathEl('M24 34 Q50 18 76 34', 'none', CYAN, 1.4) + circ(50, 44, 6, '#16212c', CYAN, 1)),
  I('bar', 'Bar counter', ['wartime', 'modern', 'scifi'], ALL, 'counter', ['taproom', 'mess', 'parlour'], 5, '#6b4428', 'bar counter pub saloon cantina', ({ ink, fill }) => rect(2, 4, 96, 16, '#5a4a3a', ink, 1.2) + Array.from({ length: 12 }, (_, i) => circ(6 + i * 8, 10, 2.2, ['#3f7a4a', '#8a5a2a', '#b0b8c0'][i % 3]!, ink, 0.6)).join('') + rect(2, 32, 96, 14, fill, ink, W, 4) + [12, 30, 48, 66, 84].map((x) => circ(x, 58, 5, '#3a3a3a', ink, 1)).join('')),
  I('counter', 'Counter', OLD, PC, 'counter', ['shop', 'taproom', 'kitchen', 'workshop'], 2.6, OAK, 'counter serving shop', ({ ink, fill }) => wood(4, 6, 92, 26, fill, ink) + rect(14, 12, 10, 8, '#efe2c2', ink, 0.8) + circ(72, 18, 4, '#c9b48a', ink, 0.8)),
  I('shop-counter', 'Shop counter', PERIOD, C, 'counter', ['shop'], 2.6, '#9a7350', 'shop counter till', ({ ink, fill }) => rect(4, 6, 92, 26, fill, ink) + rect(64, 10, 18, 14, '#3a3a3a', ink, 1) + rect(12, 12, 30, 12, GLASS, ink, 1)),
  I('vending-machine', 'Vending machine', ['modern', 'scifi'], PC, 'decor', ['mess', 'hall', 'corridor', 'shop', 'office'], 1, '#c0392b', 'vending machine drinks snacks', ({ ink, fill }) => rect(10, 4, 80, 36, fill, ink, W, 3) + rect(16, 8, 46, 26, GLASS, ink, 1) + rect(68, 12, 14, 6, '#1e1e22', 'none', 0)),
  I('shelves-of-goods', 'Shelves of goods', null, PC, 'storage', ['shop', 'storage', 'pantry', 'cargo'], 2, '#a2835a', 'shelves goods stock shop', ({ ink, fill }) => rect(4, 4, 92, 20, fill, ink) + Array.from({ length: 11 }, (_, i) => rect(7 + i * 8.2, 8, 6, 12, ['#c0392b', '#2f7ab0', '#e0b84a', '#3f9a5a'][i % 4]!, 'none', 0, 1)).join(''), STORAGE),
  I('apothecary-shelves', 'Apothecary shelves', OLD, CW, 'storage', ['shop', 'lab', 'study'], 2, WALNUT, 'apothecary potions jars herbs', ({ ink, fill }) => rect(4, 4, 92, 22, fill, ink) + Array.from({ length: 12 }, (_, i) => circ(9 + i * 7.6, 15, 2.8, ['#7ac08a', '#c07ac0', '#e0b84a', '#7ab0e0'][i % 4]!, ink, 0.6)).join(''), STORAGE),

  // ---- Hearths, kitchens and baths ----
  I('hearth', 'Hearth', OLD, PC, 'hearth', ['living', 'hall', 'kitchen', 'taproom', 'stable', 'great-hall'], 2, STONE, 'hearth fire open fireplace cooking', ({ ink, fill }) => rect(10, 2, 80, 22, fill, ink) + pathEl('M24 24 V44 A26 18 0 0 0 76 44 V24 Z', shade(fill, -0.2), ink) + flame(50, 34, 10) + line('M36 44 L64 30 M36 30 L64 44', '#5a3a22', 2)),
  I('fireplace', 'Fireplace', OLDWAR, WG, 'hearth', ['parlour', 'great-hall', 'bedroom', 'study', 'library', 'dining', 'throne', 'living'], 2.2, '#c9bfae', 'fireplace mantelpiece chimney', ({ ink, fill }) => rect(4, 2, 92, 16, shade(fill, 0.1), ink) + rect(18, 18, 64, 22, fill, ink) + rect(30, 18, 40, 16, '#2b2320', ink, 1) + flame(50, 26, 7) + rect(24, 40, 52, 8, '#7a2f35', ink, 1)),
  I('kitchen-range', 'Kitchen range', WAR, ALL, 'stove', ['kitchen'], 1.6, '#2f2f33', 'kitchen range stove aga cooker', ({ ink, fill }) => rect(6, 4, 88, 40, fill, ink) + circ(30, 20, 9, '#5a5a60', ink, 1.2) + circ(58, 20, 9, '#5a5a60', ink, 1.2) + rect(76, 10, 12, 26, STEEL, ink, 1) + rect(6, 36, 88, 8, STEEL, ink, 1)),
  I('cooker', 'Cooker', MOD, ALL, 'stove', ['kitchen', 'mess'], 0.7, '#e8e8e8', 'cooker oven hob stove', ({ ink, fill }) => rect(8, 4, 84, 84, fill, ink, W, 3) + [[32, 32], [68, 32], [32, 64], [68, 64]].map(([x, y]) => circ(x!, y!, 12, '#3a3a3a', ink, 1.2)).join('')),
  I('food-synthesiser', 'Food synthesiser', SF, ALL, 'stove', ['mess', 'kitchen', 'quarters'], 1, '#9aa6b2', 'food synthesiser replicator galley', ({ ink, fill }) => rect(8, 4, 84, 40, fill, ink, W, 4) + rect(24, 12, 52, 22, '#16212c', ink, 1, 6) + circ(50, 23, 6, CYAN, 'none', 0)),
  I('bread-oven', 'Bread oven', OLD, ALL, 'stove', ['kitchen'], 1.8, STONE, 'bread oven bakehouse', ({ ink, fill }) => pathEl('M10 4 H90 V30 A40 30 0 0 1 10 30 Z', fill, ink) + pathEl('M34 30 A16 12 0 0 1 66 30', '#2b2320', ink, 1.2) + flame(50, 22, 6)),
  I('cooking-pot', 'Cooking pot', OLD, P, 'stove', ['kitchen', 'living', 'hall'], 1.2, IRON, 'cooking pot cauldron stew', ({ ink, fill }) => line('M14 86 L50 14 L86 86', '#5a3a22', 2.4) + circ(50, 56, 22, fill, ink) + circ(50, 56, 16, '#8a6a3a', 'none', 0) + flame(50, 84, 7)),
  I('stone-sink', 'Stone sink', OLD, ALL, 'sink', ['kitchen', 'pantry'], 1.2, STONE, 'stone sink trough', ({ ink, fill }) => rect(10, 4, 80, 36, fill, ink) + rect(20, 10, 60, 24, shade(fill, -0.2), ink, 1, 4) + circ(50, 22, 3, '#5a5a60', 'none', 0)),
  I('kitchen-sink', 'Kitchen sink', PERIOD, ALL, 'sink', ['kitchen', 'bath', 'surgery', 'lab'], 1.2, '#e8ecee', 'kitchen sink taps', ({ ink, fill }) => rect(8, 4, 84, 36, fill, ink) + rect(18, 10, 64, 24, '#cfd6da', ink, 1, 4) + circ(50, 22, 3, '#5a5a60', 'none', 0) + rect(46, 4, 8, 6, STEEL, ink, 1)),
  I('icebox', 'Icebox', WAR, C, 'storage', ['kitchen', 'pantry'], 0.8, '#d9cfb8', 'icebox larder cold', ({ ink, fill }) => rect(14, 4, 72, 60, fill, ink, W, 4) + line('M14 30 H86', shade(fill, -0.3), 1.2) + rect(72, 12, 6, 12, STEEL, ink, 0.8), STORAGE),
  I('fridge', 'Refrigerator', MOD, C, 'storage', ['kitchen'], 0.8, '#f0f0f0', 'fridge refrigerator freezer', ({ ink, fill }) => rect(14, 4, 72, 64, fill, ink, W, 4) + line('M14 26 H86', '#cfd6da', 1.2) + rect(72, 32, 4, 20, STEEL, 'none', 0), STORAGE),
  I('kitchen-units', 'Kitchen units', MOD, CW, 'counter', ['kitchen'], 3, '#d9d4ca', 'kitchen units worktop cabinets', ({ ink, fill }) => rect(2, 4, 96, 24, fill, ink) + [14, 34, 54, 74, 90].map((x) => line(`M${x} 4 V28`, shade(fill, -0.25), 1)).join('') + rect(60, 8, 18, 14, '#cfd6da', ink, 1, 3) + circ(24, 16, 5, '#3a3a3a', ink, 1)),
  I('chopping-block', 'Chopping block', OLD, PC, 'table', ['kitchen', 'workshop'], 0.8, '#9a7350', 'chopping block butcher', ({ ink, fill }) => circ(50, 50, 36, fill, ink) + circ(50, 50, 26, 'none', shade(fill, -0.2), 1) + circ(50, 50, 14, 'none', shade(fill, -0.2), 1) + line('M40 34 L66 52', STEEL, 3)),
  I('washstand', 'Washstand', OLDWAR, ALL, 'sink', ['bedroom', 'bath', 'guest'], 0.9, OAK, 'washstand basin jug ewer', ({ ink, fill }) => rect(10, 4, 80, 50, fill, ink) + circ(46, 28, 16, '#e8ecee', ink, 1.2) + circ(72, 22, 6, '#e8ecee', ink, 1)),
  I('wooden-tub', 'Wooden tub', OLD, PC, 'bath', ['bath', 'kitchen', 'bedroom'], 1.4, OAK, 'wooden tub bath barrel', ({ ink, fill }) => circ(50, 50, 40, fill, ink) + circ(50, 50, 32, WATER, ink, 1.2) + circ(50, 50, 40, 'none', IRON, 2)),
  I('bathtub', 'Bathtub', PERIOD, ALL, 'bath', ['bath'], 1.8, '#f2f2f0', 'bathtub bath claw foot', ({ ink, fill }) => rect(22, 4, 56, 92, fill, ink, W, 24) + rect(30, 12, 40, 76, WATER, ink, 1.2, 18) + circ(50, 18, 2.5, STEEL, 'none', 0)),
  I('toilet', 'Toilet', PERIOD, ALL, 'bath', ['bath'], 0.7, '#f2f2f0', 'toilet lavatory wc', ({ ink, fill }) => rect(24, 4, 52, 22, fill, ink, W, 4) + ell(50, 56, 24, 30, fill, ink) + ell(50, 58, 15, 20, WATER, ink, 1)),
  I('shower', 'Shower', MOD, CW, 'bath', ['bath'], 1, '#cfd6da', 'shower cubicle', ({ ink, fill }) => rect(8, 8, 84, 84, fill, ink, W, 4) + line('M8 8 L92 92 M92 8 L8 92', '#ffffff', 1) + circ(50, 50, 5, STEEL, ink, 1) + circ(20, 20, 5, STEEL, ink, 1)),
  I('sonic-shower', 'Sonic shower', SF, ALL, 'bath', ['bath', 'quarters'], 1, '#9aa6b2', 'sonic shower cleanser', ({ ink, fill }) => circ(50, 50, 42, fill, ink) + circ(50, 50, 32, '#16212c', ink, 1) + circ(50, 50, 22, 'none', CYAN, 1.2) + circ(50, 50, 12, 'none', CYAN, 1.2)),
  I('chamber-pot', 'Chamber pot', OLD, PC, 'decor', ['bedroom', 'guest'], 0.4, '#e8e2d2', 'chamber pot', ({ ink, fill }) => circ(50, 50, 34, fill, ink) + circ(50, 50, 24, '#c9b48a', 'none', 0) + rect(82, 44, 12, 12, fill, ink, 1.4, 4)),
  I('bathing-pool', 'Bathing pool', OLD, G, 'bath', ['bath'], 4, '#9ac6dc', 'bathing pool baths roman', ({ ink, fill }) => rect(4, 14, 92, 72, STONE, ink, W, 8) + rect(12, 22, 76, 56, fill, ink, 1.4, 6) + line('M20 40 q8 -4 16 0 t16 0 t16 0 M24 60 q8 -4 16 0 t16 0', '#ffffff', 1)),

  // ---- Light ----
  I('candle-stand', 'Candle', OLD, ALL, 'light', ['bedroom', 'study', 'chapel', 'library', 'guest', 'prison', 'cellar'], 0.4, '#f2ead6', 'candle light', ({ ink, fill }) => circ(50, 50, 22, '#8a7a5a', ink) + circ(50, 50, 12, fill, ink, 1) + circ(50, 50, 30, 'none', 'rgba(255,214,107,0.6)', 3) + circ(50, 50, 5, GLOW, 'none', 0)),
  I('candelabra', 'Candelabra', OLDWAR, WG, 'light', ['dining', 'great-hall', 'chapel', 'altar', 'nave', 'throne', 'parlour'], 0.8, GOLD, 'candelabra candles', ({ ink, fill }) => circ(50, 50, 30, fill, ink, 1.4) + [0, 72, 144, 216, 288].map((a) => candle(50 + Math.cos((a * Math.PI) / 180) * 22, 50 + Math.sin((a * Math.PI) / 180) * 22)).join('') + candle(50, 50)),
  I('chandelier', 'Chandelier', OLDWAR, G, 'light-centre', ['great-hall', 'dining', 'throne', 'hall', 'parlour', 'nave'], 2, GOLD, 'chandelier crystal ceiling light', ({ ink, fill }) => circ(50, 50, 42, 'none', fill, 2.4) + circ(50, 50, 26, 'none', fill, 1.6) + Array.from({ length: 10 }, (_, i) => circ(50 + Math.cos((i * Math.PI) / 5) * 42, 50 + Math.sin((i * Math.PI) / 5) * 42, 3, GLOW, ink, 0.8)).join('') + circ(50, 50, 8, '#e6f2ff', ink, 1.2)),
  I('oil-lamp', 'Oil lamp', OLDWAR, PC, 'light', ['living', 'kitchen', 'bedroom', 'taproom', 'stable', 'workshop', 'dormitory', 'guest'], 0.4, '#b0884a', 'oil lamp lantern', ({ ink, fill }) => circ(50, 50, 30, 'rgba(255,214,107,0.35)', 'none', 0) + circ(50, 50, 16, fill, ink) + circ(50, 50, 8, GLOW, ink, 1)),
  I('standard-lamp', 'Standard lamp', PERIOD, CW, 'light', ['living', 'parlour', 'study', 'bedroom', 'library', 'office'], 0.6, '#e6d6b0', 'standard lamp floor lamp shade', ({ ink, fill }) => circ(50, 50, 40, 'rgba(255,214,107,0.3)', 'none', 0) + circ(50, 50, 26, fill, ink) + circ(50, 50, 6, '#5a4a3a', ink, 1)),
  I('bare-bulb', 'Bare bulb', ['wartime', 'modern'], PC, 'light', ['living', 'kitchen', 'bedroom', 'cellar', 'storage', 'workshop', 'dormitory', 'prison', 'bath', 'hall', 'office'], 0.4, '#f6e7a8', 'bare bulb light ceiling', ({ ink, fill }) => circ(50, 50, 30, 'rgba(255,214,107,0.3)', 'none', 0) + circ(50, 50, 11, fill, ink, 1.2) + line('M50 39 V30', ink, 1.4)),
  I('floor-lamp', 'Floor lamp', MOD, CW, 'light', ['living', 'bedroom', 'study', 'office', 'parlour'], 0.5, '#d9d4ca', 'floor lamp reading light', ({ ink, fill }) => circ(50, 50, 36, 'rgba(255,214,107,0.28)', 'none', 0) + circ(50, 50, 20, fill, ink) + circ(50, 50, 6, '#3a3a3a', 'none', 0)),
  I('light-panel', 'Light panel', SF, ALL, 'light-centre', ['bridge', 'quarters', 'mess', 'lab', 'corridor', 'cargo', 'engine', 'command'], 1.4, '#dff6ff', 'light panel ceiling strip', ({ ink, fill }) => rect(10, 40, 80, 20, fill, ink, 1.4, 6) + rect(16, 46, 68, 8, CYAN, 'none', 0, 3)),
  I('brazier', 'Brazier', OLD, CW, 'light', ['guard', 'throne', 'great-hall', 'hall', 'altar', 'armoury', 'prison'], 0.8, IRON, 'brazier fire bowl', ({ ink, fill }) => circ(50, 50, 34, fill, ink) + circ(50, 50, 26, '#3a2a22', ink, 1) + flame(50, 50, 14)),
  I('glowing-orb', 'Glowing orb', FAN, WG, 'light', ['study', 'library', 'lab', 'bedroom', 'throne', 'chapel'], 0.6, '#9fd8ff', 'glowing orb magic light', ({ ink, fill }) => circ(50, 50, 40, 'rgba(159,216,255,0.35)', 'none', 0) + circ(50, 50, 22, fill, ink) + circ(44, 44, 7, '#ffffff', 'none', 0)),

  // ---- Rugs (laid under things) ----
  I('rag-rug', 'Rag rug', OLDWAR, PC, 'rug', ['living', 'bedroom', 'kitchen', 'hall', 'guest'], 1.8, '#8b7a5e', 'rag rug mat', ({ ink, fill }) => ell(50, 50, 46, 30, fill, ink, 1.4) + ell(50, 50, 36, 22, 'none', shade(fill, 0.25), 2) + ell(50, 50, 24, 14, 'none', shade(fill, -0.2), 2)),
  I('woven-rug', 'Woven rug', OLD, CW, 'rug', ['hall', 'great-hall', 'bedroom', 'parlour', 'study', 'living'], 3, '#8e3b3b', 'woven rug carpet', ({ ink, fill }) => rect(4, 18, 92, 64, fill, ink, 1.4) + rect(10, 24, 80, 52, 'none', GOLD, 1.6) + line('M20 50 H80 M50 30 V70', shade(fill, 0.25), 3)),
  I('persian-carpet', 'Persian carpet', ['wartime', 'modern'], WG, 'rug', ['living', 'parlour', 'study', 'library', 'dining', 'great-hall', 'bedroom'], 3.2, '#7a2430', 'persian carpet oriental rug', ({ ink, fill }) => rect(4, 16, 92, 68, fill, ink, 1.4) + rect(9, 21, 82, 58, 'none', '#d4b25a', 2) + rect(15, 27, 70, 46, '#1f3a5a', 'none', 0) + pathEl('M50 32 L70 50 L50 68 L30 50 Z', fill, '#d4b25a', 1.6) + circ(50, 50, 5, '#d4b25a', 'none', 0)),
  I('bearskin', 'Bearskin', OLD, WG, 'rug', ['great-hall', 'parlour', 'bedroom', 'study', 'hall'], 2.4, '#5a3e2b', 'bearskin fur rug', ({ ink, fill }) => pathEl('M50 10 Q62 12 64 24 L84 30 Q80 44 70 46 L74 70 Q90 76 86 88 Q70 84 62 76 L50 82 L38 76 Q30 84 14 88 Q10 76 26 70 L30 46 Q20 44 16 30 L36 24 Q38 12 50 10 Z', fill, ink, 1.4) + circ(50, 20, 4, '#2b2320', 'none', 0)),
  I('rug', 'Rug', MOD, ALL, 'rug', ['living', 'bedroom', 'office', 'study', 'parlour'], 2.4, '#a8b8c0', 'rug modern', ({ ink, fill }) => rect(6, 20, 88, 60, fill, ink, 1.4, 4) + line('M6 40 H94 M6 60 H94', shade(fill, -0.15), 3)),
  I('runner', 'Long runner', ['medieval', 'fantasy', 'wartime', 'modern'], WG, 'runner', ['corridor', 'hall', 'throne', 'great-hall', 'nave'], 6, '#8e2a30', 'runner red carpet long', ({ ink, fill }) => rect(2, 40, 96, 20, fill, ink, 1.2) + line('M2 43 H98 M2 57 H98', GOLD, 1.2)),
  I('floor-mat', 'Floor mat', SF, ALL, 'rug', ['quarters', 'mess', 'airlock', 'bridge'], 2, '#4a5866', 'floor mat deck mat', ({ ink, fill }) => rect(6, 24, 88, 52, fill, ink, 1.2, 6) + Array.from({ length: 5 }, (_, i) => line(`M${18 + i * 16} 30 V70`, shade(fill, 0.2), 1.6)).join('')),
  I('summoning-circle', 'Summoning circle', FAN, CW, 'rug', ['lab', 'cellar', 'chapel', 'study'], 3, '#8a3ad8', 'summoning circle magic runes pentagram', ({ ink, fill }) => circ(50, 50, 44, 'none', fill, 2) + circ(50, 50, 36, 'none', fill, 1.2) + pathEl(Array.from({ length: 5 }, (_, i) => { const a = -Math.PI / 2 + ((i * 2) % 5) * ((Math.PI * 2) / 5); return `${i ? 'L' : 'M'}${f(50 + Math.cos(a) * 36)} ${f(50 + Math.sin(a) * 36)}`; }).join(' ') + ' Z', 'none', fill, 1.4) + [0, 1, 2, 3, 4].map((i) => candle(50 + Math.cos(-Math.PI / 2 + i * 1.2566) * 44, 50 + Math.sin(-Math.PI / 2 + i * 1.2566) * 44)).join('')),

  // ---- Decor and things of life ----
  I('tapestry', 'Tapestry', OLD, WG, 'decor', ['great-hall', 'throne', 'bedroom', 'hall', 'parlour', 'corridor', 'chapel'], 3, '#7a2f35', 'tapestry wall hanging arras', ({ ink, fill }) => rect(4, 2, 92, 8, fill, ink, 1.2) + rect(4, 2, 92, 8, 'none', GOLD, 0.8) + line('M10 10 V14 M30 10 V14 M50 10 V14 M70 10 V14 M90 10 V14', GOLD, 1)),
  I('painting', 'Painting', ['medieval', 'fantasy', 'wartime', 'modern'], WG, 'decor', ['parlour', 'dining', 'study', 'library', 'corridor', 'hall', 'great-hall', 'living', 'bedroom'], 1.5, GOLD, 'painting portrait picture frame', ({ ink, fill }) => rect(10, 2, 80, 8, fill, ink, 1.2) + rect(16, 3, 68, 5, '#3f5a6a', 'none', 0)),
  I('mirror', 'Mirror', PERIOD, CW, 'decor', ['bedroom', 'bath', 'hall', 'parlour'], 1, '#c9d6de', 'mirror looking glass', ({ ink, fill }) => rect(20, 2, 60, 7, GOLD, ink, 1.2) + rect(24, 3, 52, 4, fill, 'none', 0)),
  I('potted-plant', 'Potted plant', ['wartime', 'modern', 'scifi'], ALL, 'plant', ['living', 'hall', 'office', 'parlour', 'corridor', 'meeting', 'bridge', 'mess', 'lab'], 0.8, LEAF, 'potted plant palm aspidistra', ({ ink, fill }) => circ(50, 50, 18, '#b0603a', ink) + Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * Math.PI * 2; return ell(50 + Math.cos(a) * 22, 50 + Math.sin(a) * 22, 14, 6, fill, ink, 1); }).join('') + circ(50, 50, 8, shade(fill, -0.2), 'none', 0)),
  I('herbs', 'Herbs drying', OLD, PC, 'decor', ['kitchen', 'pantry', 'lab', 'shop'], 1.2, '#7a9a5a', 'herbs drying bunches', ({ ink, fill }) => line('M6 8 H94', WALNUT, 2) + [16, 32, 48, 64, 80].map((x) => ell(x, 16, 5, 9, fill, ink, 1)).join('')),
  I('grandfather-clock', 'Grandfather clock', OLDWAR, WG, 'decor', ['hall', 'parlour', 'study', 'corridor', 'library'], 0.6, WALNUT, 'grandfather clock long case', ({ ink, fill }) => rect(18, 4, 64, 40, fill, ink) + circ(50, 22, 12, '#f2ead6', ink, 1.2) + line('M50 22 V14 M50 22 H56', ink, 1)),
  I('grand-piano', 'Grand piano', PERIOD, WG, 'music', ['parlour', 'living', 'great-hall', 'throne', 'taproom', 'dining'], 2.6, '#1e1b18', 'grand piano concert', ({ ink, fill }) => pathEl('M8 8 H62 Q94 10 94 44 Q94 80 70 90 Q58 94 56 80 Q54 66 30 64 H8 Z', fill, ink) + rect(8, 8, 50, 10, '#f2f2f0', ink, 1) + Array.from({ length: 9 }, (_, i) => rect(11 + i * 5.2, 8, 2.4, 6, '#1e1b18', 'none', 0)).join('')),
  I('upright-piano', 'Upright piano', PERIOD, CW, 'music', ['parlour', 'living', 'taproom', 'mess'], 1.5, '#4a2e1e', 'upright piano', ({ ink, fill }) => rect(6, 4, 88, 26, fill, ink) + rect(10, 26, 80, 8, '#f2f2f0', ink, 1) + Array.from({ length: 13 }, (_, i) => rect(13 + i * 5.8, 26, 2.4, 5, '#1e1b18', 'none', 0)).join('')),
  I('harp', 'Harp', OLD, G, 'music', ['great-hall', 'parlour', 'throne', 'chapel'], 1, GOLD, 'harp music bard', ({ ink, fill }) => pathEl('M30 86 L30 20 Q60 10 72 40 Q74 70 30 86 Z', 'none', fill, 4) + Array.from({ length: 6 }, (_, i) => line(`M30 ${30 + i * 9} L${44 + i * 4} ${30 + i * 9 - 4}`, '#efe2c2', 0.8)).join('')),
  I('gramophone', 'Gramophone', WAR, CW, 'music', ['parlour', 'living', 'study', 'taproom', 'bedroom'], 0.8, '#6b4428', 'gramophone record player', ({ ink, fill }) => rect(18, 30, 64, 50, fill, ink, W, 3) + circ(50, 55, 18, '#1e1b18', ink, 1) + circ(50, 55, 5, '#c0392b', 'none', 0) + pathEl('M60 40 L86 14 Q96 26 84 34 Z', GOLD, ink, 1.2)),
  I('wireless', 'Wireless set', WAR, PC, 'decor', ['living', 'kitchen', 'command', 'parlour', 'mess'], 0.6, WALNUT, 'wireless radio set', ({ ink, fill }) => rect(12, 4, 76, 34, fill, ink, W, 8) + circ(36, 21, 10, '#c9b48a', ink, 1) + circ(66, 16, 3, GOLD, ink, 0.8) + circ(66, 28, 3, GOLD, ink, 0.8)),
  I('television', 'Television', MOD, ALL, 'decor', ['living', 'bedroom', 'mess', 'office'], 1.4, '#26303a', 'television tv screen', ({ ink, fill }) => rect(10, 4, 80, 12, fill, ink, 1.4, 2) + rect(30, 16, 40, 10, '#8a8f99', ink, 1)),
  I('computer', 'Computer desk', MOD, C, 'desk', ['office', 'study', 'bedroom', 'lab'], 1.4, '#c9c3b8', 'computer desk monitor keyboard', ({ ink, fill }) => rect(6, 4, 88, 40, fill, ink) + rect(30, 8, 40, 6, '#26303a', ink, 1) + rect(34, 24, 30, 8, '#e8e8e8', ink, 0.8)),
  I('globe', 'Globe', OLDWAR, WG, 'decor', ['study', 'library', 'parlour', 'command'], 0.8, '#6f9cbf', 'globe world terrestrial', ({ ink, fill }) => circ(50, 50, 30, fill, ink) + pathEl('M38 30 Q48 40 40 52 Q34 62 44 70 M58 26 Q66 36 62 48', 'none', '#6f8a4a', 4) + circ(50, 50, 38, 'none', GOLD, 2)),
  I('crystal-ball', 'Crystal ball', FAN, WG, 'decor', ['study', 'library', 'lab', 'parlour'], 0.6, '#c8a8ff', 'crystal ball scrying', ({ ink, fill }) => circ(50, 50, 26, fill, ink) + circ(42, 42, 7, '#ffffff', 'none', 0) + circ(50, 50, 36, 'none', GOLD, 3)),
  I('spellbook-stand', 'Spellbook on a stand', FAN, CW, 'decor', ['study', 'library', 'lab', 'chapel'], 0.8, '#5a2a7a', 'spellbook grimoire lectern', ({ ink, fill }) => rect(14, 30, 72, 44, WALNUT, ink) + rect(20, 34, 60, 34, fill, ink, 1.2) + line('M50 34 V68', GOLD, 1.4) + circ(36, 50, 4, CYAN, 'none', 0)),
  I('dragon-egg', 'Dragon egg', FAN, G, 'decor', ['treasury', 'lab', 'throne', 'bedroom'], 0.8, '#6a2a2a', 'dragon egg', ({ ink, fill }) => ell(50, 52, 24, 32, fill, ink) + pathEl('M34 40 L44 46 L36 54 M62 36 L56 48 L66 54', 'none', '#e8742a', 1.4) + circ(50, 52, 40, 'none', 'rgba(232,116,42,0.4)', 4)),

  // ---- Places of worship ----
  I('church-altar', 'Altar', ['medieval', 'fantasy', 'wartime', 'modern'], ALL, 'altar', ['altar', 'nave', 'chapel'], 2.2, '#f2ecdc', 'altar communion table holy', ({ ink, fill }) => rect(8, 4, 84, 30, STONE, ink) + rect(12, 8, 76, 22, fill, ink, 1) + line('M50 10 V26 M44 16 H56', GOLD, 2) + candle(24, 18) + candle(76, 18)),
  I('font', 'Font', ['medieval', 'fantasy', 'wartime', 'modern'], ALL, 'decor', ['nave', 'chapel'], 1.2, STONE, 'font baptismal font', ({ ink, fill }) => pathEl('M50 8 L82 22 L92 56 L70 88 H30 L8 56 L18 22 Z', fill, ink) + circ(50, 50, 22, WATER, ink, 1.2)),
  I('lectern', 'Lectern', OLDWAR, ALL, 'decor', ['nave', 'library', 'chapel', 'altar', 'study'], 0.8, OAK, 'lectern reading stand eagle', ({ ink, fill }) => rect(18, 26, 64, 40, fill, ink) + rect(24, 30, 52, 30, '#efe2c2', ink, 1) + line('M50 30 V60', ink, 1)),
  I('pulpit', 'Pulpit', ['medieval', 'wartime', 'modern'], ALL, 'decor', ['nave', 'chapel'], 1.6, OAK, 'pulpit preaching', ({ ink, fill }) => pathEl('M20 30 L50 10 L80 30 L80 70 L20 70 Z', fill, ink) + rect(38, 70, 24, 22, shade(fill, -0.2), ink, 1.2)),
  I('idol-shrine', 'Shrine', FAN, ALL, 'altar', ['chapel', 'altar', 'nave', 'hall'], 1.6, '#7a6a9a', 'shrine idol statue offering', ({ ink, fill }) => rect(14, 10, 72, 40, STONE, ink) + circ(50, 28, 14, fill, ink) + circ(50, 22, 5, GOLD, 'none', 0) + [30, 50, 70].map((x) => candle(x, 60)).join('')),
  I('meditation-circle', 'Meditation circle', SF, ALL, 'altar', ['chapel', 'quarters', 'lab'], 2.6, '#3a6a8a', 'meditation circle zen', ({ ink, fill }) => circ(50, 50, 44, 'none', fill, 2) + Array.from({ length: 6 }, (_, i) => circ(50 + Math.cos((i * Math.PI) / 3) * 30, 50 + Math.sin((i * Math.PI) / 3) * 30, 7, shade(fill, 0.3), ink, 1)).join('') + circ(50, 50, 10, CYAN, 'none', 0)),

  // ---- Work ----
  I('workbench', 'Workbench', ['medieval', 'fantasy', 'wartime', 'modern'], PC, 'bench', ['workshop', 'stable', 'cellar', 'engine'], 2, PINE, 'workbench tools carpentry', ({ ink, fill }) => wood(4, 4, 92, 30, fill, ink) + line('M20 14 L34 22 M60 12 h14', STEEL, 2) + rect(80, 8, 10, 8, IRON, ink, 1)),
  I('anvil-forge', 'Anvil and forge', OLD, C, 'machine', ['workshop'], 2.4, IRON, 'anvil forge smithy blacksmith', ({ ink, fill }) => rect(4, 4, 46, 40, STONE, ink) + flame(27, 24, 10) + pathEl('M58 54 H90 L84 64 H70 L72 76 H62 L64 64 Z', fill, ink) + circ(30, 74, 12, WALNUT, ink, 1.2)),
  I('loom', 'Loom', OLD, PC, 'machine', ['workshop', 'living'], 1.8, OAK, 'loom weaving cloth', ({ ink, fill }) => rect(8, 20, 84, 60, 'none', fill, 4) + Array.from({ length: 12 }, (_, i) => line(`M${14 + i * 6.4} 24 V76`, '#c9b48a', 0.8)).join('') + rect(14, 44, 72, 14, '#8e3b3b', 'none', 0)),
  I('spinning-wheel', 'Spinning wheel', OLD, PC, 'machine', ['living', 'workshop', 'bedroom'], 1, OAK, 'spinning wheel', ({ ink, fill }) => circ(44, 46, 30, 'none', fill, 3) + line('M44 16 V76 M14 46 H74', fill, 1.4) + rect(70, 60, 22, 10, fill, ink, 1.2)),
  I('lathe', 'Lathe', PERIOD, C, 'machine', ['workshop', 'engine'], 2, '#5f6a5a', 'lathe machine tool', ({ ink, fill }) => rect(4, 30, 92, 24, fill, ink) + rect(10, 22, 22, 40, shade(fill, -0.2), ink) + rect(70, 26, 16, 32, shade(fill, -0.2), ink) + line('M32 42 H70', STEEL, 3)),
  I('sewing-machine', 'Sewing machine', WAR, PC, 'machine', ['workshop', 'living', 'bedroom'], 0.9, '#1e1e22', 'sewing machine singer', ({ ink, fill }) => rect(10, 30, 80, 40, WALNUT, ink) + pathEl('M24 40 H70 V60 H60 V50 H34 V60 H24 Z', fill, ink, 1.2) + circ(72, 50, 8, GOLD, ink, 1)),
  I('printing-press', 'Printing press', OLDWAR, C, 'machine', ['workshop', 'office'], 2, '#4a4440', 'printing press type', ({ ink, fill }) => rect(10, 10, 80, 80, fill, ink) + rect(26, 26, 48, 48, '#efe2c2', ink, 1.2) + line('M50 10 V26 M10 50 H26', ink, 2) + circ(50, 50, 8, IRON, ink, 1)),
  I('typewriter-desk', 'Typewriter desk', WAR, C, 'desk', ['office', 'command', 'study'], 1.4, '#9a7350', 'typewriter desk typist', ({ ink, fill }) => rect(6, 4, 88, 40, fill, ink) + rect(34, 14, 30, 18, '#26262a', ink, 1, 2) + rect(36, 8, 26, 6, '#efe2c2', ink, 0.8), STORAGE),
  I('alchemy-bench', 'Alchemy bench', FAN, CW, 'bench', ['lab', 'workshop', 'study', 'cellar'], 2.2, WALNUT, 'alchemy bench alembic potions', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink) + circ(24, 18, 7, '#7ac08a', ink, 1) + circ(44, 16, 5, '#c07ac0', ink, 1) + pathEl('M62 10 L72 22 L84 14', 'none', GLASS, 2) + flame(24, 26, 4)),
  I('lab-bench', 'Laboratory bench', ['wartime', 'modern', 'scifi'], C, 'bench', ['lab', 'surgery', 'workshop'], 2.4, '#d9dde0', 'laboratory bench test tubes microscope', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink) + [20, 28, 36].map((x) => rect(x, 10, 4, 14, GLASS, ink, 0.8)).join('') + circ(62, 18, 6, '#3a3a3a', ink, 1) + rect(76, 10, 12, 14, '#e8742a', ink, 0.8)),
  I('fabricator-unit', 'Fabricator unit', SF, ALL, 'machine', ['lab', 'workshop', 'engine', 'cargo'], 2, '#5f6973', 'fabricator 3d printer replicator', ({ ink, fill }) => rect(8, 8, 84, 84, fill, ink, W, 6) + rect(22, 22, 56, 56, '#16212c', ink, 1, 4) + rect(38, 38, 24, 24, 'none', CYAN, 1.4)),

  // ---- War, command and engines ----
  I('radio-station', 'Radio station', WAR, C, 'console', ['command', 'office', 'guard'], 1.6, '#5f6440', 'radio station field telephone set', ({ ink, fill }) => rect(4, 4, 92, 34, fill, ink, W, 3) + circ(24, 20, 7, '#c9b48a', ink, 1) + [44, 56, 68, 80].map((x) => circ(x, 20, 3, '#26262a', ink, 0.8)).join('') + line('M88 8 V2', ink, 1.4)),
  I('switchboard', 'Switchboard', WAR, C, 'console', ['command', 'office'], 2, '#6b4428', 'switchboard telephone exchange operator', ({ ink, fill }) => rect(4, 4, 92, 30, fill, ink) + Array.from({ length: 20 }, (_, i) => circ(10 + (i % 10) * 9, 12 + Math.floor(i / 10) * 9, 1.8, '#1e1e22', 'none', 0)).join('') + line('M20 30 Q40 44 60 30', '#c0392b', 1.2)),
  I('reactor-core', 'Reactor core', SF, ALL, 'engine', ['engine'], 4, '#3a4654', 'reactor core fusion warp', ({ ink, fill }) => circ(50, 50, 44, fill, ink) + circ(50, 50, 32, '#16212c', ink, 1.4) + circ(50, 50, 20, CYAN, ink, 1.2) + circ(50, 50, 10, '#ffffff', 'none', 0) + [0, 90, 180, 270].map((a) => rect(50 + Math.cos((a * Math.PI) / 180) * 38 - 4, 50 + Math.sin((a * Math.PI) / 180) * 38 - 4, 8, 8, STEEL, ink, 1)).join('')),
  I('engine-machinery', 'Engine', ['wartime', 'modern', 'scifi'], ALL, 'engine', ['engine', 'workshop'], 4, '#5f6973', 'engine machinery boiler turbine', ({ ink, fill }) => rect(6, 20, 88, 60, fill, ink, W, 6) + [24, 50, 76].map((x) => circ(x, 50, 14, shade(fill, -0.2), ink, 1.2) + circ(x, 50, 5, STEEL, 'none', 0)).join('') + line('M6 30 H94 M6 70 H94', DARKSTEEL, 2)),
  I('cryo-pod', 'Cryo pod', SF, CW, 'bed', ['lab', 'quarters', 'surgery', 'cargo'], 2.4, '#bfe9f2', 'cryo pod stasis hibernation', ({ ink, fill }) => rect(28, 4, 44, 92, '#9aa6b2', ink, W, 20) + rect(32, 10, 36, 80, fill, ink, 1.2, 16) + ell(50, 24, 9, 8, '#e3b996', 'none', 0)),
  I('medical-bed', 'Medical bed', SF, ALL, 'bed', ['ward', 'surgery', 'lab'], 2.4, '#e8eef2', 'medical bed medbay', ({ ink, fill }) => bed(50, 86, { frame: '#9aa6b2', cover: fill, ink }) + rect(76, 10, 14, 20, '#16212c', ink, 1, 3) + line('M78 20 l3 -4 l3 8 l3 -6 l3 2', '#7ee07e', 1)),
  I('operating-table', 'Operating table', ['wartime', 'modern', 'scifi'], ALL, 'table', ['surgery'], 2.4, '#cfd6da', 'operating table surgery theatre', ({ ink, fill }) => rect(32, 8, 36, 84, fill, ink, W, 6) + circ(50, 50, 40, 'none', 'rgba(255,240,180,0.5)', 6) + rect(76, 30, 14, 30, STEEL, ink, 1)),

  // ---- Prisons, stables and the rest ----
  I('cell-bunk', 'Cell bunk', OLDWAR, P, 'bed', ['prison'], 2.2, '#6f6a62', 'cell bunk prison bench', ({ ink, fill }) => rect(30, 4, 40, 88, fill, ink, W, 2) + rect(34, 8, 32, 14, '#8b7a5e', ink, 1, 3)),
  I('chains', 'Chains', OLD, ALL, 'decor', ['prison', 'cellar'], 1.2, IRON, 'chains manacles shackles dungeon', ({ ink, fill }) => Array.from({ length: 7 }, (_, i) => ell(18 + i * 11, 30 + Math.sin(i) * 6, 6, 4, 'none', fill, 2.4)).join('') + circ(84, 34, 8, 'none', fill, 3)),
  I('stocks', 'Stocks', OLD, P, 'decor', ['prison', 'guard'], 1.6, OAK, 'stocks pillory punishment', ({ ink, fill }) => wood(6, 40, 88, 22, fill, ink) + [30, 50, 70].map((x) => circ(x, 51, 5, '#2b2320', 'none', 0)).join('')),
  I('hay', 'Hay', OLD, PC, 'storage', ['stable', 'storage'], 1.6, STRAW, 'hay bales straw', ({ ink, fill }) => [[30, 34], [70, 34], [50, 68]].map(([x, y]) => rect(x! - 18, y! - 13, 36, 26, fill, ink, 1.4, 3) + line(`M${x! - 18} ${y! - 4} H${x! + 18} M${x! - 18} ${y! + 4} H${x! + 18}`, shade(fill, -0.3), 1)).join('')),
  I('trough', 'Trough', OLD, PC, 'decor', ['stable'], 2, WALNUT, 'trough water feed manger', ({ ink, fill }) => rect(4, 36, 92, 28, fill, ink) + rect(10, 41, 80, 18, WATER, ink, 1)),
  I('horse', 'Horse', OLDWAR, ALL, 'animal', ['stable'], 2.8, '#7a5232', 'horse steed mount', ({ ink, fill }) => ell(50, 54, 16, 32, fill, ink) + ell(50, 16, 7, 12, fill, ink) + line('M50 82 V96', '#3a2a1e', 3) + line('M42 14 L40 6 M58 14 L60 6', ink, 1.4) + line('M46 26 Q50 40 54 26', '#3a2a1e', 2)),
  I('cow', 'Cow', OLD, PC, 'animal', ['stable'], 2.6, '#efe7d6', 'cow cattle ox', ({ ink, fill }) => ell(50, 56, 20, 32, fill, ink) + ell(50, 18, 9, 10, fill, ink) + ell(42, 48, 7, 9, '#2b2320', 'none', 0) + ell(58, 66, 6, 8, '#2b2320', 'none', 0) + line('M40 14 L32 10 M60 14 L68 10', ink, 1.6)),
  I('motor-car', 'Motor car (from above)', PERIOD, CW, 'vehicle', ['stable'], 4.6, '#2f3a5a', 'car garage motor', ({ ink, fill }) => rect(32, 6, 36, 88, fill, ink, W, 12) + rect(36, 26, 28, 16, GLASS, ink, 1, 4) + rect(36, 64, 28, 14, GLASS, ink, 1, 4) + [[30, 18], [70, 18], [30, 80], [70, 80]].map(([x, y]) => rect(x! - 3, y! - 6, 6, 12, '#1e1e22', 'none', 0, 2)).join('')),

  // ---- Stairs, ladders, lifts ----
  I('stairs', 'Stairs', null, ALL, 'stairs', ['corridor', 'hall', 'living', 'great-hall', 'taproom', 'shop'], 2.6, '#a2835a', 'stairs staircase steps up down', ({ ink, fill }) => rect(30, 4, 40, 92, fill, ink) + Array.from({ length: 11 }, (_, i) => line(`M30 ${12 + i * 8} H70`, shade(fill, -0.3), 1.2)).join('') + line('M50 82 V20 M44 28 L50 18 L56 28', ink, 1.6)),
  I('spiral-stairs', 'Spiral stairs', OLD, ALL, 'stairs', ['corridor', 'hall', 'great-hall', 'guard', 'study'], 2.4, STONE, 'spiral stairs tower turret', ({ ink, fill }) => circ(50, 50, 44, fill, ink) + Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return line(`M${f(50 + Math.cos(a) * 8)} ${f(50 + Math.sin(a) * 8)} L${f(50 + Math.cos(a) * 44)} ${f(50 + Math.sin(a) * 44)}`, shade(fill, -0.3), 1.2); }).join('') + circ(50, 50, 8, shade(fill, -0.2), ink, 1.2)),
  I('ladder', 'Ladder', null, ALL, 'stairs', ['storage', 'cellar', 'stable', 'cargo', 'engine', 'workshop', 'hall', 'living'], 2.2, WALNUT, 'ladder', ({ ink, fill }) => line('M38 4 V96 M62 4 V96', fill, 4) + Array.from({ length: 9 }, (_, i) => line(`M38 ${12 + i * 10} H62`, fill, 2.4)).join('') + line('M38 4 V96 M62 4 V96', ink, 0.8)),
  I('lift', 'Lift', ['wartime', 'modern', 'scifi'], ALL, 'stairs', ['corridor', 'hall', 'office', 'ward'], 2.2, '#8a96a2', 'lift elevator turbolift', ({ ink, fill }) => rect(8, 8, 84, 84, fill, ink, W, 4) + line('M8 8 L92 92 M92 8 L8 92', shade(fill, -0.3), 1.2) + rect(36, 88, 28, 6, '#16212c', ink, 1) + pathEl('M50 30 L58 42 H42 Z', '#ffffff', 'none', 0) + pathEl('M50 70 L58 58 H42 Z', '#ffffff', 'none', 0)),
  I('trapdoor', 'Trapdoor', OLDWAR, ALL, 'stairs', ['storage', 'kitchen', 'taproom', 'cellar', 'stable', 'pantry'], 1.2, OAK, 'trapdoor hatch cellar', ({ ink, fill }) => wood(14, 14, 72, 72, fill, ink) + circ(70, 50, 6, 'none', IRON, 2)),

  // ---- People ----
  I('peasant', 'Peasant', OLD, P, 'person', ['living', 'kitchen', 'stable', 'taproom', 'hall'], 0.8, '#8b7a5e', 'peasant serf villager farmer person', ({ ink, fill }) => person({ body: fill, ink, hat: 'hood' })),
  I('servant', 'Servant', OLDWAR, C, 'person', ['kitchen', 'dining', 'servants', 'hall', 'great-hall', 'corridor'], 0.8, '#6f6a6a', 'servant maid butler footman person', ({ ink, fill }) => person({ body: fill, ink, trim: '#ffffff', carry: 'tray' })),
  I('noble', 'Noble', OLD, WG, 'person', ['great-hall', 'parlour', 'dining', 'bedroom', 'study', 'throne'], 0.9, '#7a2f35', 'noble lord lady aristocrat person', ({ ink, fill }) => person({ body: fill, ink, cape: shade(fill, -0.3), trim: GOLD, hair: '#a07a3a' })),
  I('monarch', 'Monarch', OLDWAR, G, 'person', ['throne', 'great-hall', 'bedroom'], 1, '#5a2a7a', 'king queen monarch royal person', ({ ink, fill }) => person({ body: fill, ink, hat: 'crown', cape: '#8e2a30', trim: GOLD })),
  I('knight', 'Knight', OLD, WG, 'person', ['great-hall', 'guard', 'armoury', 'throne', 'hall'], 0.9, STEEL, 'knight armour person', ({ ink, fill }) => person({ body: fill, ink, hat: 'helmet', cape: '#2f4f7a', carry: 'spear' })),
  I('guard', 'Guard', OLD, C, 'person', ['guard', 'throne', 'corridor', 'prison', 'armoury', 'hall'], 0.8, '#6b5a3e', 'guard sentry watchman person', ({ ink, fill }) => person({ body: fill, ink, hat: 'helmet', carry: 'spear' })),
  I('priest', 'Priest', ['medieval', 'fantasy', 'wartime', 'modern'], C, 'person', ['nave', 'chapel', 'altar'], 0.8, '#1e1e22', 'priest monk cleric vicar person', ({ ink, fill }) => person({ body: fill, ink, hat: 'hood', trim: '#ffffff', carry: 'book' })),
  I('wizard', 'Wizard', FAN, CW, 'person', ['study', 'library', 'lab'], 0.9, '#3a4a8a', 'wizard mage sorcerer witch person', ({ ink, fill }) => person({ body: fill, ink, hat: 'pointy', carry: 'staff' })),
  I('merchant', 'Merchant', OLD, CW, 'person', ['shop', 'taproom', 'office', 'hall'], 0.8, '#2f6b4f', 'merchant trader shopkeeper person', ({ ink, fill }) => person({ body: fill, ink, hat: 'cap', trim: GOLD })),
  I('soldier', 'Soldier', WAR, C, 'person', ['dormitory', 'mess', 'armoury', 'command', 'guard', 'corridor'], 0.8, '#6b7045', 'soldier tommy infantry person', ({ ink, fill }) => person({ body: fill, ink, hat: 'helmet', carry: 'rifle' })),
  I('officer', 'Officer', WAR, WG, 'person', ['command', 'office', 'mess', 'study'], 0.8, '#5f6440', 'officer general commander person', ({ ink, fill }) => person({ body: fill, ink, hat: 'cap', trim: GOLD })),
  I('gentleman', 'Gentleman (1930s)', WAR, WG, 'person', ['parlour', 'dining', 'living', 'study', 'taproom', 'hall'], 0.8, '#2c2c32', 'gentleman suit top hat 1930s person', ({ ink, fill }) => person({ body: fill, ink, hat: 'tophat', trim: '#ffffff' })),
  I('lady', 'Lady (1930s)', WAR, WG, 'person', ['parlour', 'dining', 'living', 'bedroom', 'taproom', 'hall'], 0.8, '#8a2a4a', 'lady evening dress 1930s person', ({ ink, fill }) => person({ body: fill, ink, hair: '#d9b46a', cape: shade(fill, 0.2), trim: '#f2ead6' })),
  I('worker', 'Worker', PERIOD, PC, 'person', ['workshop', 'engine', 'kitchen', 'storage', 'shop'], 0.8, '#3f5a7a', 'worker labourer overalls person', ({ ink, fill }) => person({ body: fill, ink, hat: 'cap' })),
  I('office-worker', 'Office worker', MOD, C, 'person', ['office', 'meeting', 'hall'], 0.8, '#4a5a6a', 'office worker clerk person', ({ ink, fill }) => person({ body: fill, ink, trim: '#ffffff' })),
  I('doctor', 'Doctor', ['wartime', 'modern', 'scifi'], C, 'person', ['ward', 'surgery', 'lab'], 0.8, '#f2f2f0', 'doctor nurse medic person', ({ ink, fill }) => person({ body: fill, ink, hat: 'cap', trim: '#c0392b' })),
  I('pilot', 'Pilot', SF, C, 'person', ['bridge', 'mess', 'quarters', 'airlock'], 0.8, '#4a5866', 'pilot crew spacer person', ({ ink, fill }) => person({ body: fill, ink, hat: 'helmet', trim: CYAN })),
  I('captain', 'Captain', SF, WG, 'person', ['bridge', 'command', 'quarters'], 0.9, '#2f3a46', 'captain commander starship person', ({ ink, fill }) => person({ body: fill, ink, trim: GOLD, cape: '#7a2f35' })),
  I('android', 'Android', SF, ALL, 'person', ['lab', 'engine', 'bridge', 'mess', 'corridor', 'cargo'], 0.8, '#c6ced6', 'android robot synthetic person', ({ ink, fill }) => person({ body: fill, ink, skin: '#9aa6b2', hair: '#9aa6b2', head: '#c6ced6', trim: CYAN })),
  I('alien', 'Alien', ['scifi', 'fantasy'], ALL, 'person', ['mess', 'taproom', 'bridge', 'quarters', 'lab', 'shop'], 0.9, '#5a9a6a', 'alien creature visitor person', ({ ink, fill }) => person({ body: fill, ink, skin: '#7ac08a', hair: '#3f7a4a', head: '#7ac08a' })),
  I('elf', 'Elf', FAN, CW, 'person', ['library', 'great-hall', 'study', 'bedroom', 'hall'], 0.8, '#3f7a5a', 'elf elven person', ({ ink, fill }) => person({ body: fill, ink, hair: '#e6d6a0', cape: '#2f5a4a' })),
  I('child', 'Child', null, ALL, 'person', ['living', 'bedroom', 'kitchen', 'hall'], 0.6, '#c08a4a', 'child kid person', ({ ink, fill }) => person({ body: fill, ink, small: true })),
];
