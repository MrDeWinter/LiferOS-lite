import { seeded } from './cityGeom';
import type { XY } from './maps';
import {
  classRank,
  cleanFloorChoices,
  MARGIN_M,
  PX_PER_M,
  type BuildingKind,
  type FloorChoices,
  type FloorKind,
  type FloorOpening,
  type FloorPlan,
  type FloorRoom,
  type FloorTheme,
  type FloorWall,
  type OpeningKind,
  type RoomKind,
  type WallMaterial,
} from './floor';

/**
 * LiferOS's own floor-plan generator: a building of a kind, for a theme and a class, one storey at a time.
 * The footprint is sized by the kind, the class and the size; the storey's rooms (the kind's list for that storey,
 * the grander ones only for the well-off) are laid in by splitting the footprint, with a corridor through bigger
 * buildings; walls are worked out from the rooms' edges (thick outside, thin within, of a material that suits);
 * doors join every room (a tree from the entrance, with a few more in grand houses), windows go along outside walls
 * (more of them the wealthier the house). The same choices, seed and storey give the same plan. Pure.
 */

type Entry = [RoomKind, number, number?];
interface Program {
  /** The ground floor's area, in square metres, for a common household and a medium size. */
  area: number;
  ground: Entry[];
  upper: Entry[];
  cellar: Entry[];
}

/** Each kind's rooms by storey: [kind, weight, the least class (0 poor … 3 grand) that has it]. */
const PROGRAMS: Record<BuildingKind, Program> = {
  cottage: { area: 46, ground: [['living', 4], ['kitchen', 2, 1], ['bedroom', 2, 1], ['storage', 1, 2]], upper: [['bedroom', 2], ['bedroom', 2, 1], ['storage', 1]], cellar: [['cellar', 1]] },
  farmhouse: { area: 110, ground: [['kitchen', 3], ['living', 3], ['pantry', 1], ['stable', 3], ['bedroom', 2, 1], ['storage', 1, 1]], upper: [['bedroom', 2], ['bedroom', 2], ['bedroom', 2, 2], ['storage', 1]], cellar: [['cellar', 2], ['storage', 1]] },
  townhouse: { area: 80, ground: [['shop', 3], ['kitchen', 2], ['parlour', 2, 1], ['storage', 1]], upper: [['bedroom', 2], ['bedroom', 2, 1], ['study', 1, 2], ['bath', 1, 2]], cellar: [['cellar', 2]] },
  manor: { area: 260, ground: [['great-hall', 5], ['kitchen', 3], ['pantry', 1], ['dining', 3, 1], ['library', 2, 2], ['study', 2, 1], ['chapel', 2, 2], ['servants', 2, 2], ['storage', 1]], upper: [['bedroom', 3], ['bedroom', 3], ['bedroom', 2], ['bedroom', 2, 2], ['bath', 1, 1], ['parlour', 2, 2], ['study', 1, 3]], cellar: [['cellar', 3], ['storage', 2], ['treasury', 1, 3]] },
  keep: { area: 520, ground: [['great-hall', 6], ['throne', 4, 3], ['kitchen', 3], ['armoury', 2], ['guard', 2], ['chapel', 2, 1], ['storage', 2], ['pantry', 1]], upper: [['bedroom', 3], ['bedroom', 3], ['parlour', 3, 2], ['bedroom', 2], ['library', 2, 2], ['treasury', 1, 2], ['bath', 1, 2]], cellar: [['prison', 3], ['storage', 3], ['cellar', 2], ['treasury', 1, 3]] },
  inn: { area: 150, ground: [['taproom', 5], ['kitchen', 3], ['storage', 1], ['parlour', 1, 1], ['stable', 2, 1]], upper: [['guest', 2], ['guest', 2], ['guest', 2], ['guest', 2, 1], ['guest', 2, 2], ['bedroom', 2]], cellar: [['cellar', 3], ['storage', 1]] },
  shop: { area: 70, ground: [['shop', 4], ['workshop', 3], ['storage', 1]], upper: [['living', 2], ['bedroom', 2], ['kitchen', 1]], cellar: [['storage', 2]] },
  temple: { area: 220, ground: [['nave', 7], ['altar', 3], ['chapel', 1, 1], ['storage', 1]], upper: [['study', 2], ['bedroom', 2], ['library', 2, 2]], cellar: [['cellar', 2], ['treasury', 1, 2]] },
  office: { area: 220, ground: [['hall', 3], ['office', 2], ['office', 2], ['meeting', 2], ['archive', 2], ['office', 2, 1]], upper: [['office', 2], ['office', 2], ['office', 2], ['meeting', 2, 1], ['study', 2, 2]], cellar: [['archive', 3], ['storage', 1]] },
  barracks: { area: 240, ground: [['dormitory', 4], ['mess', 3], ['armoury', 2], ['command', 2], ['storage', 2], ['bath', 1]], upper: [['dormitory', 4], ['dormitory', 4], ['office', 2], ['bath', 1]], cellar: [['armoury', 2], ['storage', 3], ['prison', 1]] },
  apartment: { area: 64, ground: [['living', 3], ['kitchen', 2], ['bedroom', 2], ['bath', 1], ['hall', 1], ['bedroom', 2, 2], ['study', 1, 3]], upper: [['bedroom', 2], ['bedroom', 2], ['bath', 1]], cellar: [['storage', 2]] },
  hospital: { area: 420, ground: [['hall', 3], ['ward', 4], ['ward', 4], ['surgery', 2], ['office', 1], ['storage', 1], ['lab', 2, 1]], upper: [['ward', 4], ['ward', 4], ['ward', 3], ['surgery', 2], ['office', 1]], cellar: [['storage', 3], ['lab', 2]] },
  starship: { area: 380, ground: [['bridge', 3], ['quarters', 2], ['quarters', 2], ['mess', 2], ['engine', 3], ['cargo', 3], ['airlock', 1], ['lab', 2, 1], ['quarters', 2, 2]], upper: [['quarters', 2], ['quarters', 2], ['quarters', 2], ['lab', 2], ['mess', 2, 2]], cellar: [['engine', 4], ['cargo', 4], ['storage', 1]] },
};

/** Rooms called otherwise in a theme. */
const NAMES: Partial<Record<FloorTheme, Partial<Record<RoomKind, string>>>> = {
  scifi: { taproom: 'Cantina', hall: 'Concourse', 'great-hall': 'Atrium', throne: 'Council chamber', chapel: 'Meditation room', nave: 'Hall of worship', stable: 'Hangar bay', bedroom: 'Cabin', living: 'Common room', kitchen: 'Galley', pantry: 'Stores', guest: 'Berth', servants: 'Crew lounge', cellar: 'Lower deck' },
  modern: { taproom: 'Bar', 'great-hall': 'Reception hall', throne: 'Ballroom', stable: 'Garage', servants: 'Staff room', guard: 'Security', pantry: 'Utility room' },
  wartime: { taproom: 'Saloon bar', 'great-hall': 'Reception hall', throne: 'Ballroom', stable: 'Garage', servants: 'Servants’ hall', command: 'Operations room' },
  fantasy: { lab: 'Alchemist’s room', archive: 'Scriptorium', command: 'War room' },
  medieval: { living: 'Hall', lab: 'Stillroom', archive: 'Muniment room', command: 'Captain’s room', office: 'Counting house' },
};

const AREA_BY_CLASS = [0.55, 1, 1.7, 2.8];
const SIZE_K: Record<string, number> = { small: 0.7, medium: 1, large: 1.45 };

/** The floor a room has, for its theme and class. */
function floorFor(kind: RoomKind, theme: FloorTheme, rank: number, storey: number, rnd: () => number): FloorKind {
  if (kind === 'stable') return theme === 'scifi' ? 'grating' : rank >= 2 ? 'cobbles' : 'earth';
  if (storey < 0 || kind === 'cellar' || kind === 'prison') return theme === 'scifi' ? 'grating' : theme === 'modern' || theme === 'wartime' ? 'concrete' : 'flagstones';
  if (theme === 'scifi') {
    if (kind === 'engine' || kind === 'cargo') return 'grating';
    if (rank >= 3 && (kind === 'bridge' || kind === 'quarters' || kind === 'throne' || kind === 'great-hall')) return 'carpet';
    return rank >= 2 && (kind === 'quarters' || kind === 'mess') ? 'linoleum' : 'deck';
  }
  if (kind === 'kitchen' || kind === 'bath' || kind === 'pantry') return theme === 'medieval' || theme === 'fantasy' ? (rank >= 1 ? 'flagstones' : 'earth') : 'tiles';
  if (theme === 'medieval' || theme === 'fantasy') {
    if (rank === 0) return rnd() < 0.5 ? 'earth' : 'rushes';
    if (kind === 'throne' || (rank >= 3 && kind === 'great-hall')) return 'marble';
    if (kind === 'great-hall' || kind === 'nave' || kind === 'altar' || kind === 'hall' || kind === 'guard' || kind === 'armoury') return rank >= 3 ? 'chequer' : 'flagstones';
    if (rank >= 2 && (kind === 'bedroom' || kind === 'parlour' || kind === 'library')) return rank >= 3 ? 'carpet' : 'parquet';
    return kind === 'taproom' && rank === 1 ? 'rushes' : 'planks';
  }
  // The world wars and today.
  if (kind === 'ward' || kind === 'surgery' || kind === 'lab' || kind === 'office' || kind === 'archive') return 'linoleum';
  if (kind === 'dormitory' || kind === 'mess' || kind === 'armoury' || kind === 'command' || kind === 'storage') return kind === 'command' && rank >= 2 ? 'linoleum' : 'concrete';
  if (kind === 'throne' || kind === 'great-hall' || kind === 'nave' || kind === 'hall') return rank >= 2 ? 'marble' : rank >= 1 ? 'chequer' : 'linoleum';
  if (rank === 0) return 'linoleum';
  if (kind === 'bedroom' || kind === 'living' || kind === 'parlour' || kind === 'study' || kind === 'library' || kind === 'guest') return rank >= 2 ? (rnd() < 0.5 ? 'carpet' : 'parquet') : 'planks';
  return 'planks';
}

/** Walls' materials: outside, and within. */
function wallsFor(kind: BuildingKind, theme: FloorTheme, rank: number, storey: number): { outer: WallMaterial; inner: WallMaterial } {
  if (theme === 'scifi') return { outer: 'hull', inner: 'steel' };
  if (storey < 0) return { outer: theme === 'modern' || theme === 'wartime' ? 'concrete' : 'stone', inner: theme === 'modern' || theme === 'wartime' ? 'concrete' : 'stone' };
  if (theme === 'medieval' || theme === 'fantasy') {
    if (kind === 'keep' || kind === 'temple') return { outer: 'stone', inner: rank >= 2 ? 'stone' : 'timber' };
    return rank === 0 ? { outer: 'wattle', inner: 'wattle' } : rank === 1 ? { outer: 'timber', inner: 'timber' } : { outer: 'stone', inner: 'plaster' };
  }
  if (kind === 'barracks') return { outer: 'concrete', inner: 'concrete' };
  if (theme === 'wartime') return { outer: rank >= 3 ? 'stone' : 'brick', inner: 'plaster' };
  return { outer: rank >= 2 ? 'stone' : 'brick', inner: 'plaster' };
}

const NO_WINDOWS = new Set<RoomKind>(['storage', 'cellar', 'prison', 'treasury', 'armoury', 'engine', 'cargo', 'airlock', 'archive', 'pantry']);
const FRONT_ROOMS: RoomKind[] = ['hall', 'great-hall', 'taproom', 'shop', 'living', 'nave', 'airlock', 'mess', 'dormitory', 'kitchen'];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Half-metre units: every edge lies on the snap grid, so walls are found exactly. */
const U = 2;
const toU = (m: number) => Math.round(m * U);

/** The rooms a storey has, for a class. */
function roomsFor(p: Program, storey: number, rank: number): { kind: RoomKind; w: number }[] {
  const list = storey < 0 ? p.cellar : storey > 0 ? p.upper : p.ground;
  const kept = list.filter(([, , min]) => (min ?? 0) <= rank).map(([kind, w]) => ({ kind, w }));
  // The poorest live in fewer rooms.
  if (rank === 0 && kept.length > 2) return kept.slice(0, Math.max(1, Math.ceil(kept.length / 2)));
  return kept;
}

/** Rooms laid into a rectangle (half-metre units) by splitting it along its longer side, by weight. */
function split(r: Rect, rooms: { kind: RoomKind; w: number }[], rnd: () => number, out: { kind: RoomKind; r: Rect }[]): void {
  if (rooms.length === 1) {
    out.push({ kind: rooms[0]!.kind, r });
    return;
  }
  const total = rooms.reduce((s, x) => s + x.w, 0);
  // Keep the list's order (rooms that belong together stay together), cut where the weight is about half.
  let acc = 0;
  let cut = 1;
  for (let i = 0; i < rooms.length - 1; i += 1) {
    acc += rooms[i]!.w;
    cut = i + 1;
    if (acc >= total / 2) break;
  }
  const a = rooms.slice(0, cut);
  const b = rooms.slice(cut);
  const share = a.reduce((s, x) => s + x.w, 0) / total;
  const across = r.w >= r.h;
  const side = across ? r.w : r.h;
  const least = Math.min(4 * U, Math.floor(side / 2));
  const at = Math.max(least, Math.min(side - least, Math.round(side * (share + (rnd() - 0.5) * 0.08))));
  if (across) {
    split({ x: r.x, y: r.y, w: at, h: r.h }, a, rnd, out);
    split({ x: r.x + at, y: r.y, w: r.w - at, h: r.h }, b, rnd, out);
  } else {
    split({ x: r.x, y: r.y, w: r.w, h: at }, a, rnd, out);
    split({ x: r.x, y: r.y + at, w: r.w, h: r.h - at }, b, rnd, out);
  }
}

/** One storey of a building. `seed` is the building's: its storeys share it. */
export function generateFloor(given: Partial<FloorChoices>, seed: number, storey = 0): FloorPlan {
  const ch = cleanFloorChoices(given);
  const rank = classRank(ch.class);
  const prog = PROGRAMS[ch.kind];
  // The footprint is the building's (every storey alike); the rooms are the storey's.
  const shape = seeded(seed * 31 + 7);
  const area = Math.min(9000, prog.area * AREA_BY_CLASS[rank]! * (SIZE_K[ch.size] ?? 1));
  const aspect = 1.15 + shape() * 0.6;
  const maxM = 4096 / PX_PER_M - MARGIN_M * 2 - 1;
  const wM = Math.max(5, Math.min(maxM, Math.sqrt(area * aspect)));
  const hM = Math.max(4, Math.min(maxM, area / wM));
  const W = toU(wM);
  const H = toU(hM);
  const rnd = seeded(seed * 97 + (storey + 5) * 1013);
  const rooms = roomsFor(prog, storey, rank);
  const placed: { kind: RoomKind; r: Rect }[] = [];
  // A corridor along the building's length when it has many rooms.
  const corridorW = toU(rank >= 3 ? 2.5 : rank >= 2 ? 2 : 1.5);
  const wantsCorridor = rooms.length >= 5 && wM * hM >= 120 && H >= toU(9) && ch.kind !== 'temple';
  if (wantsCorridor) {
    const cy = Math.round((H - corridorW) / 2);
    placed.push({ kind: 'corridor', r: { x: 0, y: cy, w: W, h: corridorW } });
    // Rooms to the two sides, balanced by weight.
    const top: typeof rooms = [];
    const bottom: typeof rooms = [];
    let tw = 0;
    let bw = 0;
    for (const room of rooms) {
      if (tw <= bw) {
        top.push(room);
        tw += room.w;
      } else {
        bottom.push(room);
        bw += room.w;
      }
    }
    if (top.length) split({ x: 0, y: 0, w: W, h: cy }, top, rnd, placed);
    if (bottom.length) split({ x: 0, y: cy + corridorW, w: W, h: H - cy - corridorW }, bottom, rnd, placed);
  } else split({ x: 0, y: 0, w: W, h: H }, rooms.length ? rooms : [{ kind: 'hall', w: 1 }], rnd, placed);

  // Into the plan's pixels.
  const off = MARGIN_M * PX_PER_M;
  const px = (u: number) => (u / U) * PX_PER_M;
  const toP = (x: number, y: number): XY => ({ x: off + px(x), y: off + px(y) });
  const names = NAMES[ch.theme] ?? {};
  const floorRooms: FloorRoom[] = placed.map((p, i) => ({
    id: `room-${i + 1}`,
    kind: p.kind,
    ...(names[p.kind] ? { name: names[p.kind] } : {}),
    points: [toP(p.r.x, p.r.y), toP(p.r.x + p.r.w, p.r.y), toP(p.r.x + p.r.w, p.r.y + p.r.h), toP(p.r.x, p.r.y + p.r.h)],
    floor: p.kind === 'corridor' ? floorFor('hall', ch.theme, rank, storey, rnd) : floorFor(p.kind, ch.theme, rank, storey, rnd),
  }));

  // ---- Walls, from the rooms' edges: a stretch with one room is outside, with two between them ----
  const mats = wallsFor(ch.kind, ch.theme, rank, storey);
  type Piece = { from: number; to: number; rooms: number[] };
  const lines = new Map<string, { horizontal: boolean; at: number; spans: { from: number; to: number; room: number }[] }>();
  const addSpan = (horizontal: boolean, at: number, from: number, to: number, room: number) => {
    const key = `${horizontal ? 'h' : 'v'}${at}`;
    const l = lines.get(key) ?? { horizontal, at, spans: [] };
    l.spans.push({ from: Math.min(from, to), to: Math.max(from, to), room });
    lines.set(key, l);
  };
  placed.forEach((p, i) => {
    addSpan(true, p.r.y, p.r.x, p.r.x + p.r.w, i);
    addSpan(true, p.r.y + p.r.h, p.r.x, p.r.x + p.r.w, i);
    addSpan(false, p.r.x, p.r.y, p.r.y + p.r.h, i);
    addSpan(false, p.r.x + p.r.w, p.r.y, p.r.y + p.r.h, i);
  });
  const walls: FloorWall[] = [];
  const wallRooms = new Map<string, number[]>();
  for (const l of lines.values()) {
    const cuts = [...new Set(l.spans.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
    const pieces: Piece[] = [];
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const from = cuts[i]!;
      const to = cuts[i + 1]!;
      const by = l.spans.filter((s) => s.from <= from && s.to >= to).map((s) => s.room);
      if (by.length) pieces.push({ from, to, rooms: [...new Set(by)].sort((a, b) => a - b) });
    }
    // Pieces next to each other between the same rooms are one wall.
    const merged: Piece[] = [];
    for (const piece of pieces) {
      const last = merged[merged.length - 1];
      if (last && last.to === piece.from && last.rooms.join() === piece.rooms.join()) last.to = piece.to;
      else merged.push({ ...piece });
    }
    for (const m of merged) {
      const id = `wall-${walls.length + 1}`;
      const outer = m.rooms.length === 1;
      walls.push({ id, a: l.horizontal ? toP(m.from, l.at) : toP(l.at, m.from), b: l.horizontal ? toP(m.to, l.at) : toP(l.at, m.to), thick: outer, material: outer ? mats.outer : mats.inner });
      wallRooms.set(id, m.rooms);
    }
  }

  // ---- Doors: a tree from the entrance through every room, a few more in grand houses ----
  const openings: FloorOpening[] = [];
  const lengthM = (w: FloorWall) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / PX_PER_M;
  const door = (w: FloorWall, kind: OpeningKind, width: number, t = 0.5) => {
    const len = lengthM(w);
    if (len < width + 0.3) {
      if (len < 1.2) return false;
      width = Math.max(0.8, len - 0.4);
    }
    const half = width / 2 / len;
    openings.push({ id: `open-${openings.length + 1}`, wallId: w.id, t: Math.round(Math.max(half + 0.02, Math.min(1 - half - 0.02, t)) * 1000) / 1000, width: Math.round(width * 10) / 10, kind, ...(rnd() < 0.5 ? { flip: true } : {}) });
    return true;
  };
  const inner: OpeningKind = ch.theme === 'scifi' ? 'sliding' : 'door';
  const pairs = new Map<string, FloorWall[]>();
  for (const w of walls) {
    const rs = wallRooms.get(w.id)!;
    if (rs.length !== 2) continue;
    const key = rs.join('|');
    pairs.set(key, [...(pairs.get(key) ?? []), w]);
  }
  const corridor = placed.findIndex((p) => p.kind === 'corridor');
  const root = corridor >= 0 ? corridor : Math.max(0, placed.findIndex((p) => FRONT_ROOMS.includes(p.kind)));
  const seen = new Set([root]);
  const queue = [root];
  const treeKeys = new Set<string>();
  while (queue.length) {
    const at = queue.shift()!;
    const next = [...pairs.entries()]
      .map(([key, ws]) => ({ key, ws, other: key.split('|').map(Number).find((x) => x !== at)!, has: key.split('|').map(Number).includes(at) }))
      .filter((e) => e.has && !seen.has(e.other))
      .sort((a, b) => Math.max(...b.ws.map(lengthM)) - Math.max(...a.ws.map(lengthM)));
    for (const e of next) {
      if (seen.has(e.other)) continue;
      const w = [...e.ws].sort((a, b) => lengthM(b) - lengthM(a))[0]!;
      const big = [placed[at]!.kind, placed[e.other]!.kind].some((k) => k === 'great-hall' || k === 'throne' || k === 'nave');
      const kind: OpeningKind = big && rank >= 2 && ch.theme !== 'scifi' ? (rnd() < 0.5 ? 'arch' : 'double') : inner;
      if (door(w, kind, kind === 'double' ? 1.8 : kind === 'arch' ? 1.6 : kind === 'sliding' ? 1.2 : 0.9, 0.35 + rnd() * 0.3)) {
        seen.add(e.other);
        queue.push(e.other);
        treeKeys.add(e.key);
      }
    }
  }
  // Rooms the tree didn't reach get a door to any neighbour.
  for (const [key, ws] of pairs) {
    const [x, y] = key.split('|').map(Number) as [number, number];
    if (seen.has(x) !== seen.has(y) && door(ws[0]!, inner, inner === 'sliding' ? 1.2 : 0.9)) {
      seen.add(x);
      seen.add(y);
      treeKeys.add(key);
    }
  }
  if (rank >= 2) {
    for (const [key, ws] of pairs) {
      if (treeKeys.has(key) || rnd() > 0.18) continue;
      const kinds = key.split('|').map((i) => placed[Number(i)]!.kind);
      if (kinds.some((k) => NO_WINDOWS.has(k) && k !== 'pantry')) continue;
      door(ws[0]!, inner, 0.9);
    }
  }
  // A secret way into a grand house's treasury or cells.
  if (rank >= 3) {
    const hidden = openings.find((o) => (wallRooms.get(o.wallId) ?? []).some((i) => placed[i]!.kind === 'treasury' || placed[i]!.kind === 'prison'));
    if (hidden && ch.theme !== 'scifi') hidden.kind = 'secret';
  }
  // The way in, on the ground floor: at the front (the bottom of the plan), or at the corridor's end.
  if (storey === 0) {
    const outerOf = (room: number) => walls.filter((w) => wallRooms.get(w.id)!.length === 1 && wallRooms.get(w.id)![0] === room);
    const front = outerOf(root).sort((a, b) => (corridor >= 0 ? Math.abs(b.a.y - b.b.y) - Math.abs(a.a.y - a.b.y) : Math.max(b.a.y, b.b.y) - Math.max(a.a.y, a.b.y) || lengthM(b) - lengthM(a)))[0];
    const kind: OpeningKind = ch.kind === 'starship' ? 'airlock' : ch.theme === 'scifi' ? 'sliding' : ch.kind === 'keep' && rank >= 2 && ch.theme !== 'modern' ? 'portcullis' : rank >= 2 || ch.kind === 'temple' ? 'double' : 'door';
    if (front) door(front, kind, kind === 'portcullis' ? 2.6 : kind === 'airlock' ? 1.6 : kind === 'double' ? 1.8 : 1);
    // A back door in a bigger building.
    if (corridor >= 0 && rank >= 1) {
      const back = outerOf(root).filter((w) => w !== front).sort((a, b) => lengthM(a) - lengthM(b))[0];
      if (back) door(back, ch.theme === 'scifi' ? 'sliding' : 'door', 1);
    }
  }

  // ---- Windows along outside walls: more of them the wealthier the house; none below ground ----
  if (storey >= 0) {
    const every = [4.5, 3.4, 2.7, 2.3][rank]!;
    for (const w of walls) {
      const rs = wallRooms.get(w.id)!;
      if (rs.length !== 1) continue;
      const kind = placed[rs[0]!]!.kind;
      if (NO_WINDOWS.has(kind) || kind === 'stable') continue;
      if (ch.theme === 'scifi' && !['bridge', 'quarters', 'mess', 'great-hall', 'throne', 'living'].includes(kind)) continue;
      const len = lengthM(w);
      const n = Math.floor(len / every);
      if (!n) continue;
      for (let i = 0; i < n; i += 1) {
        const t = (i + 0.5) / n;
        const clash = openings.some((o) => o.wallId === w.id && Math.abs(o.t - t) * len < o.width / 2 + 0.9);
        if (!clash) openings.push({ id: `open-${openings.length + 1}`, wallId: w.id, t: Math.round(t * 1000) / 1000, width: rank >= 2 ? 1.4 : 1, kind: 'window' });
      }
    }
  }

  return {
    v: 1,
    width: Math.round((wM + MARGIN_M * 2) * PX_PER_M),
    height: Math.round((hM + MARGIN_M * 2) * PX_PER_M),
    seed,
    choices: ch,
    storey,
    style: 'drawn',
    outside: ch.theme === 'scifi' ? (ch.kind === 'starship' ? 'space' : 'rock') : storey < 0 ? 'rock' : ch.kind === 'townhouse' || ch.kind === 'shop' || ch.kind === 'apartment' || ch.kind === 'office' ? 'street' : 'grass',
    grid: false,
    // A furnished plan's names are labels on the map, above the furniture.
    names: ch.furnish ? 'labels' : 'picture',
    rooms: floorRooms,
    walls,
    openings,
  };
}

/** The storeys a building has, lowest first. */
export const storeysOf = (ch: Pick<FloorChoices, 'upper' | 'cellar'>) => [...(ch.cellar ? [-1] : []), 0, ...Array.from({ length: ch.upper }, (_, i) => i + 1)];

/** Where a storey's stairs go: in the corridor, else the room by the entrance (the stairs asset is placed there). */
export function stairsSpot(plan: FloorPlan): XY | null {
  const room = plan.rooms.find((r) => r.kind === 'corridor') ?? plan.rooms.find((r) => FRONT_ROOMS.includes(r.kind)) ?? plan.rooms[0];
  if (!room) return null;
  const xs = room.points.map((p) => p.x);
  const ys = room.points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Near one end of a corridor, else a corner of the room, clear of the walls.
  const m = PX_PER_M * 1.4;
  return room.kind === 'corridor' ? { x: x1 - m * 1.2, y: (y0 + y1) / 2 } : { x: x1 - m, y: y0 + m };
}

export const newFloorSeed = () => Math.floor(Math.random() * 999_999) + 1;
