import { seeded } from './cityGeom';
import * as F from './floor';
import { MAP_ASSETS, type MapAsset } from './mapAssets';
import type { MapDecoration, XY } from './maps';

/**
 * Furnishing a floor plan: every room gets what a room of its kind has, for the building's theme and
 * class (a straw pallet for the poor, a four-poster for the well-off), chosen from the indoor assets and placed the
 * way a room is laid out: beds, storage and hearths against the walls with their backs to them, tables in the middle
 * with seats round them facing in, pews in rows down the nave leaving an aisle, a rug under the table, a runner down a
 * corridor, light in the corners, and the doorways kept clear. Each is a placed asset (`fromPlan`), so it's moved,
 * named, linked and filled as any is. The same plan and seed furnish the same way. Pure.
 */

type Where = 'wall' | 'centre' | 'corner' | 'around' | 'under' | 'runner' | 'top' | 'rows' | 'scatter' | 'tables';
interface Need {
  roles: string[];
  where: Where;
  /** How many, for the poor, common folk, the well-off and the grand. */
  n: [number, number, number, number];
}
const need = (roles: string | string[], where: Where, n: Need['n']): Need => ({ roles: Array.isArray(roles) ? roles : [roles], where, n });

const RECIPES: Partial<Record<F.RoomKind, Need[]>> = {
  bedroom: [need('bed', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [1, 1, 2, 2]), need('sink', 'wall', [0, 1, 1, 0]), need(['seat', 'desk'], 'wall', [0, 1, 1, 2]), need('light', 'corner', [1, 1, 1, 2]), need('rug', 'under', [0, 1, 1, 1]), need(['decor', 'music', 'hearth'], 'wall', [0, 0, 1, 2])],
  guest: [need('bed', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [0, 1, 1, 1]), need('sink', 'wall', [0, 1, 1, 1]), need('light', 'corner', [1, 1, 1, 1])],
  quarters: [need('bed', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [1, 1, 1, 2]), need(['console', 'desk'], 'wall', [0, 1, 1, 1]), need('seat', 'wall', [0, 1, 1, 1]), need('light-centre', 'centre', [1, 1, 1, 1])],
  servants: [need('bed', 'wall', [2, 3, 3, 3]), need('storage', 'wall', [1, 1, 1, 1]), need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [2, 3, 4, 4])],
  dormitory: [need('bed', 'wall', [4, 5, 6, 6]), need('storage', 'wall', [1, 2, 2, 2]), need('table', 'centre', [0, 1, 1, 1]), need('seat', 'around', [0, 2, 2, 4]), need('rack', 'wall', [0, 1, 1, 1])],
  living: [need('hearth', 'wall', [1, 1, 1, 1]), need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [2, 3, 4, 4]), need('storage', 'wall', [1, 1, 1, 2]), need('light', 'corner', [1, 1, 2, 2]), need('rug', 'under', [0, 1, 1, 1]), need(['music', 'decor', 'plant'], 'wall', [0, 0, 1, 2])],
  parlour: [need('hearth', 'wall', [1, 1, 1, 1]), need('seat', 'wall', [2, 2, 3, 4]), need('table', 'centre', [0, 1, 1, 1]), need('rug', 'under', [0, 1, 1, 1]), need(['music', 'decor'], 'wall', [0, 1, 2, 3]), need('light', 'corner', [1, 1, 2, 2])],
  hall: [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [2, 4, 6, 6]), need('hearth', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [0, 1, 1, 2]), need('decor', 'wall', [0, 0, 1, 2]), need('light', 'corner', [1, 1, 2, 2]), need('rug', 'under', [0, 0, 1, 1])],
  'great-hall': [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [6, 8, 10, 12]), need('hearth', 'wall', [1, 1, 1, 1]), need('decor', 'wall', [1, 2, 3, 4]), need('light-centre', 'centre', [0, 0, 1, 1]), need('light', 'corner', [2, 2, 2, 4]), need('music', 'wall', [0, 0, 1, 1])],
  throne: [need('throne', 'top', [1, 1, 1, 1]), need('runner', 'runner', [1, 1, 1, 1]), need('light', 'corner', [2, 2, 4, 4]), need('decor', 'wall', [2, 2, 3, 4]), need('light-centre', 'centre', [0, 0, 1, 1])],
  dining: [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [4, 6, 8, 12]), need('storage', 'wall', [1, 1, 1, 1]), need('light-centre', 'centre', [0, 0, 1, 1]), need('decor', 'wall', [0, 1, 2, 3]), need('hearth', 'wall', [0, 0, 1, 1]), need('rug', 'under', [0, 0, 1, 1])],
  kitchen: [need(['stove', 'hearth'], 'wall', [1, 1, 1, 2]), need('sink', 'wall', [1, 1, 1, 1]), need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [1, 2, 2, 2]), need('storage', 'wall', [1, 2, 2, 3]), need('counter', 'wall', [0, 0, 1, 1]), need('decor', 'wall', [0, 1, 1, 1])],
  pantry: [need('storage', 'wall', [2, 3, 4, 5]), need('storage', 'corner', [1, 1, 2, 2])],
  storage: [need('storage', 'wall', [2, 3, 4, 5]), need('storage', 'scatter', [1, 2, 2, 3]), need('stairs', 'corner', [0, 0, 0, 0])],
  cellar: [need('storage', 'wall', [3, 4, 5, 6]), need('storage', 'scatter', [1, 2, 3, 3]), need('light', 'corner', [1, 1, 1, 1])],
  cargo: [need('storage', 'wall', [3, 4, 5, 6]), need('storage', 'scatter', [2, 3, 3, 4]), need('light-centre', 'centre', [1, 1, 1, 1])],
  bath: [need('bath', 'wall', [1, 1, 2, 2]), need('sink', 'wall', [1, 1, 1, 1]), need('decor', 'wall', [0, 0, 1, 1]), need('light', 'corner', [0, 1, 1, 1])],
  study: [need('desk', 'wall', [1, 1, 1, 1]), need('seat', 'wall', [1, 1, 2, 2]), need('storage', 'wall', [1, 1, 2, 3]), need('decor', 'wall', [0, 1, 1, 2]), need('light', 'corner', [1, 1, 1, 2]), need('rug', 'under', [0, 0, 1, 1])],
  library: [need('storage', 'wall', [2, 3, 4, 6]), need('table', 'centre', [0, 1, 1, 1]), need('seat', 'around', [0, 2, 2, 4]), need('desk', 'wall', [0, 1, 1, 1]), need('decor', 'wall', [0, 1, 1, 2]), need('light', 'corner', [1, 1, 2, 2])],
  archive: [need('storage', 'wall', [3, 4, 5, 6]), need('desk', 'wall', [1, 1, 1, 1]), need('light', 'corner', [1, 1, 1, 1])],
  office: [need('desk', 'wall', [1, 2, 2, 2]), need('seat', 'wall', [1, 2, 2, 3]), need('storage', 'wall', [1, 1, 2, 2]), need(['plant', 'decor'], 'corner', [0, 1, 1, 2]), need('light', 'corner', [1, 1, 1, 1])],
  meeting: [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [4, 6, 8, 10]), need(['plant', 'decor'], 'corner', [0, 1, 2, 2])],
  command: [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [2, 4, 4, 6]), need(['console', 'desk'], 'wall', [1, 2, 2, 3]), need(['storage', 'rack'], 'wall', [1, 1, 1, 2]), need('light', 'corner', [1, 1, 1, 1])],
  bridge: [need('throne', 'centre', [1, 1, 1, 1]), need('console', 'wall', [2, 3, 4, 5]), need('seat', 'scatter', [1, 2, 2, 3]), need('light-centre', 'corner', [1, 1, 1, 1])],
  engine: [need('engine', 'centre', [1, 1, 1, 1]), need('console', 'wall', [1, 2, 2, 2]), need(['storage', 'machine'], 'wall', [1, 2, 2, 3]), need('light-centre', 'corner', [1, 1, 1, 1])],
  lab: [need(['bench', 'machine'], 'wall', [1, 2, 2, 3]), need('storage', 'wall', [1, 1, 2, 2]), need(['decor', 'bed'], 'scatter', [0, 1, 1, 1]), need('light', 'corner', [1, 1, 1, 2])],
  workshop: [need('bench', 'wall', [1, 2, 2, 2]), need('machine', 'wall', [1, 1, 2, 2]), need('storage', 'wall', [1, 1, 1, 2]), need('seat', 'scatter', [1, 1, 1, 1]), need('light', 'corner', [1, 1, 1, 1])],
  shop: [need('counter', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [2, 2, 3, 4]), need(['decor', 'storage'], 'scatter', [0, 1, 1, 2]), need('light', 'corner', [1, 1, 1, 2])],
  taproom: [need('counter', 'wall', [1, 1, 1, 1]), need('tables', 'tables', [2, 3, 4, 5]), need('hearth', 'wall', [1, 1, 1, 1]), need('storage', 'wall', [1, 2, 2, 2]), need('music', 'wall', [0, 0, 1, 1]), need('light', 'corner', [1, 1, 2, 2])],
  mess: [need('tables', 'tables', [2, 2, 3, 4]), need(['stove', 'counter'], 'wall', [1, 1, 1, 1]), need(['decor', 'plant'], 'corner', [0, 1, 1, 1])],
  armoury: [need('rack', 'wall', [2, 3, 3, 4]), need('storage', 'wall', [1, 1, 2, 2]), need('decor', 'wall', [0, 0, 1, 2]), need('table', 'centre', [0, 1, 1, 1])],
  guard: [need('table', 'centre', [1, 1, 1, 1]), need('seat', 'around', [2, 2, 4, 4]), need('rack', 'wall', [1, 1, 1, 2]), need('light', 'corner', [1, 1, 2, 2])],
  ward: [need('bed', 'wall', [3, 4, 5, 6]), need('storage', 'wall', [1, 1, 1, 2]), need('light-centre', 'centre', [0, 1, 1, 1])],
  surgery: [need('table', 'centre', [1, 1, 1, 1]), need(['bench', 'sink'], 'wall', [1, 2, 2, 2]), need('storage', 'wall', [1, 1, 1, 2])],
  airlock: [need('storage', 'wall', [1, 1, 1, 1]), need('seat', 'wall', [0, 1, 1, 1])],
  stable: [need('animal', 'scatter', [1, 2, 2, 3]), need('storage', 'wall', [1, 1, 2, 2]), need('decor', 'wall', [1, 1, 1, 1]), need('vehicle', 'scatter', [0, 0, 1, 1])],
  prison: [need('bed', 'wall', [1, 2, 2, 3]), need('decor', 'wall', [1, 1, 2, 2]), need('light', 'corner', [0, 1, 1, 1])],
  treasury: [need('storage', 'wall', [2, 3, 4, 5]), need('decor', 'scatter', [0, 1, 2, 3])],
  chapel: [need('altar', 'top', [1, 1, 1, 1]), need('pew', 'rows', [1, 2, 3, 4]), need('light', 'corner', [1, 1, 2, 2]), need('decor', 'wall', [0, 0, 1, 1])],
  nave: [need('pew', 'rows', [4, 6, 8, 10]), need('decor', 'scatter', [1, 1, 2, 2]), need('light', 'corner', [1, 2, 2, 4]), need('runner', 'runner', [0, 0, 1, 1])],
  altar: [need('altar', 'top', [1, 1, 1, 1]), need('light', 'corner', [1, 2, 2, 2]), need('decor', 'scatter', [1, 1, 1, 2])],
  corridor: [need('runner', 'runner', [0, 0, 1, 1]), need('light', 'corner', [0, 1, 1, 2]), need(['decor', 'plant'], 'wall', [0, 0, 1, 2])],
};

/** How deep a table is drawn in its box (its long side is the box). */
const TABLE_DEPTH: Record<string, number> = { 'trestle-table': 0.24, 'feast-table': 0.16, 'round-table': 0.8, 'kitchen-table': 0.44, 'dining-table-30s': 0.34, 'dining-table': 0.38, 'banquet-table': 0.18, 'mess-table': 0.44, 'holo-table': 0.76, 'map-table': 0.56, 'rough-table': 0.32, 'cafe-table': 0.4, 'operating-table': 0.36, 'chopping-block': 0.72 };
const ROUND = new Set(['round-table', 'holo-table', 'chopping-block', 'cafe-table']);
/** Things that may lie under or over others. */
const OVERLAYS = new Set(['rug', 'runner', 'light-centre']);

const CLASS_ORDER: F.SocialClass[] = ['poor', 'common', 'wealthy', 'grand'];

interface Placed {
  x: number;
  y: number;
  r: number;
  role: string;
}

/** The furniture for a plan, as placed assets in the plan's pixels. */
export function furnish(plan: F.FloorPlan, seed: number, options: { people?: boolean } = {}): MapDecoration[] {
  const rnd = seeded(seed * 53 + (plan.storey + 7) * 211);
  const theme = plan.choices.theme;
  const rank = F.classRank(plan.choices.class);
  const P = F.PX_PER_M;
  const out: MapDecoration[] = [];
  let n = 0;
  const indoor = MAP_ASSETS.filter((a) => a.indoor);

  /** The best asset for a role here: the theme's, the class's (or the nearest class), one meant for this room. */
  const pick = (roles: string[], room: F.RoomKind): MapAsset | null => {
    const fits = indoor.filter((a) => roles.includes(a.indoor!.role) && (!a.sets || a.sets.includes(theme)));
    if (!fits.length) return null;
    const score = (a: MapAsset) => {
      const cls = Math.min(...a.indoor!.classes.map((c) => Math.abs(CLASS_ORDER.indexOf(c) - rank)));
      return cls * 3 + (a.indoor!.rooms.includes(room) ? 0 : 2) + (a.sets ? 0 : 0.5);
    };
    const best = Math.min(...fits.map(score));
    const top = fits.filter((a) => score(a) <= best + 0.01);
    return top[Math.floor(rnd() * top.length)] ?? null;
  };

  for (const room of plan.rooms) {
    const recipe = RECIPES[room.kind];
    if (!recipe) continue;
    const xs = room.points.map((p) => p.x);
    const ys = room.points.map((p) => p.y);
    const inset = 0.32 * P;
    const box = { x0: Math.min(...xs) + inset, x1: Math.max(...xs) - inset, y0: Math.min(...ys) + inset, y1: Math.max(...ys) - inset };
    const rw = box.x1 - box.x0;
    const rh = box.y1 - box.y0;
    if (rw < 0.8 * P || rh < 0.8 * P) continue;
    const wide = rw >= rh;
    const placed: Placed[] = [];
    // Doorways are kept clear.
    const doors: XY[] = plan.openings
      .filter((o) => o.kind !== 'window')
      .map((o) => {
        const w = plan.walls.find((x) => x.id === o.wallId);
        return w ? F.wallPoint(w, o.t) : null;
      })
      .filter((p): p is XY => !!p && p.x >= box.x0 - inset * 2 && p.x <= box.x1 + inset * 2 && p.y >= box.y0 - inset * 2 && p.y <= box.y1 + inset * 2);
    const inRoom = (p: XY) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1 && F.insideRoom(p, room.points);
    const free = (p: XY, r: number, role: string) => {
      if (doors.some((d) => Math.hypot(d.x - p.x, d.y - p.y) < 1.1 * P + r * 0.4)) return false;
      if (OVERLAYS.has(role)) return true;
      return placed.every((q) => OVERLAYS.has(q.role) || Math.hypot(q.x - p.x, q.y - p.y) > (q.r + r) * 0.82);
    };
    const put = (a: MapAsset, at: XY, rotation: number, size: number, role: string) => {
      n += 1;
      out.push({ id: `deco-plan-${plan.storey + 5}-${n}`, layerId: 'layer-1', asset: a.id, x: Math.round(at.x), y: Math.round(at.y), size: Math.round(size), rotation: Math.round(((rotation + 540) % 360) - 180), opacity: 1, fromPlan: true });
      placed.push({ x: at.x, y: at.y, r: (size / 2) * (role === 'decor' ? 0.4 : 0.75), role });
    };
    let lastTable: { x: number; y: number; size: number; rot: number; id: string } | null = null;

    // Along the walls: each side, with the back against it (top 0°, right 90°, bottom 180°, left −90°).
    const sides = [
      { rot: 0, along: (t: number, d: number) => ({ x: box.x0 + t * rw, y: box.y0 + d }), len: rw },
      { rot: 90, along: (t: number, d: number) => ({ x: box.x1 - d, y: box.y0 + t * rh }), len: rh },
      { rot: 180, along: (t: number, d: number) => ({ x: box.x0 + t * rw, y: box.y1 - d }), len: rw },
      { rot: -90, along: (t: number, d: number) => ({ x: box.x0 + d, y: box.y0 + t * rh }), len: rh },
    ];
    const atWall = (a: MapAsset, role: string) => {
      const size = a.indoor!.metres * P;
      const tries: { at: XY; rot: number }[] = [];
      for (const s of sides) {
        if (s.len < size * 0.95) continue;
        const half = size / 2 / s.len;
        for (let k = 0; k < 6; k += 1) {
          const t = half + rnd() * Math.max(0, 1 - half * 2);
          tries.push({ at: s.along(t, size * 0.46), rot: s.rot });
        }
      }
      for (let i = tries.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rnd() * (i + 1));
        [tries[i], tries[j]] = [tries[j]!, tries[i]!];
      }
      const ok = tries.find((t) => inRoom(t.at) && free(t.at, size / 2, role));
      if (ok) put(a, ok.at, ok.rot, size, role);
    };

    for (const nd of recipe) {
      const count = nd.n[rank] ?? 0;
      for (let i = 0; i < count; i += 1) {
        const a = pick(nd.roles, room.kind);
        if (!a) break;
        const role = a.indoor!.role;
        const size = a.indoor!.metres * P;
        switch (nd.where) {
          case 'wall':
            atWall(a, role);
            break;
          case 'top': {
            // At the far wall's middle (the top of the plan), facing in.
            const at = { x: (box.x0 + box.x1) / 2, y: box.y0 + size * 0.46 };
            if (inRoom(at)) put(a, at, 0, size, role);
            break;
          }
          case 'centre': {
            // A table runs along the room's length; others sit in the middle.
            const scale = role === 'table' ? Math.min(1, ((wide ? rw : rh) * 0.8) / size) : role === 'light-centre' ? 1 : Math.min(1, (Math.min(rw, rh) * 0.8) / size);
            const s = size * Math.max(0.45, scale);
            const at = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 + (role === 'throne' ? rh * 0.15 : 0) };
            const rot = role === 'table' && !wide ? 90 : role === 'throne' ? 180 : 0;
            if (free(at, s / 2, role) || OVERLAYS.has(role)) {
              put(a, at, rot, s, role);
              if (role === 'table') lastTable = { x: at.x, y: at.y, size: s, rot, id: a.id };
            }
            break;
          }
          case 'around': {
            // Seats round the last table, facing it.
            const t = lastTable as { x: number; y: number; size: number; rot: number; id: string } | null;
            if (!t) break;
            const seat = a.indoor!.metres * P;
            if (ROUND.has(t.id)) {
              const k = Math.min(count, 8);
              for (let s = 0; s < k; s += 1) {
                const ang = (s / k) * Math.PI * 2 - Math.PI / 2;
                const rad = t.size * 0.42 + seat * 0.55;
                const at = { x: t.x + Math.cos(ang) * rad, y: t.y + Math.sin(ang) * rad };
                if (inRoom(at)) put(a, at, (ang * 180) / Math.PI - 90, seat, role);
              }
            } else {
              const depth = (TABLE_DEPTH[t.id] ?? 0.4) * t.size;
              const long = t.size * 0.86;
              const perSide = Math.ceil(count / 2);
              for (let s = 0; s < count; s += 1) {
                const side = s % 2 ? 1 : -1;
                const k = Math.floor(s / 2);
                const along = -long / 2 + ((k + 0.5) / perSide) * long;
                const off = depth / 2 + seat * 0.5;
                const at = t.rot === 90 ? { x: t.x + side * off, y: t.y + along } : { x: t.x + along, y: t.y + side * off };
                const rot = t.rot === 90 ? (side < 0 ? -90 : 90) : side < 0 ? 0 : 180;
                if (inRoom(at)) put(a, at, rot, seat, role);
              }
            }
            i = count;
            break;
          }
          case 'tables': {
            // Tables about the room, each with its seats.
            const tbl = pick(['table'], room.kind);
            const chairA = pick(['seat'], room.kind);
            if (!tbl) break;
            const ts = Math.min(tbl.indoor!.metres, 1.8) * P;
            for (let tries = 0; tries < 24; tries += 1) {
              const at = { x: box.x0 + ts * 0.8 + rnd() * Math.max(0, rw - ts * 1.6), y: box.y0 + ts * 0.8 + rnd() * Math.max(0, rh - ts * 1.6) };
              if (!inRoom(at) || !free(at, ts * 0.75, 'table')) continue;
              put(tbl, at, 0, ts, 'table');
              if (chairA && !ROUND.has(tbl.id)) {
                const seat = chairA.indoor!.metres * P;
                for (const side of [-1, 1]) put(chairA, { x: at.x, y: at.y + side * (ts * (TABLE_DEPTH[tbl.id] ?? 0.4) * 0.5 + seat * 0.5) }, side < 0 ? 0 : 180, seat, 'seat');
              }
              break;
            }
            break;
          }
          case 'corner': {
            const s = size;
            const corners = [{ x: box.x0 + s / 2, y: box.y0 + s / 2 }, { x: box.x1 - s / 2, y: box.y0 + s / 2 }, { x: box.x1 - s / 2, y: box.y1 - s / 2 }, { x: box.x0 + s / 2, y: box.y1 - s / 2 }];
            const c = corners.filter((p) => inRoom(p) && free(p, s / 2, role));
            if (c.length) put(a, c[Math.floor(rnd() * c.length)]!, 0, s, role);
            break;
          }
          case 'under': {
            const t = lastTable as { x: number; y: number } | null;
            const s = Math.min(size * 1.4, Math.min(rw, rh) * 0.72);
            if (s < 1 * P) break;
            const at = t ?? { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
            // Under everything else: first in the room's list.
            n += 1;
            out.splice(out.length - placed.length, 0, { id: `deco-plan-${plan.storey + 5}-${n}`, layerId: 'layer-1', asset: a.id, x: Math.round(at.x), y: Math.round(at.y), size: Math.round(s), rotation: wide ? 0 : 90, opacity: 1, fromPlan: true });
            placed.push({ ...at, r: s / 2, role: 'rug' });
            break;
          }
          case 'runner': {
            // As long as the room, but no wider than half of it (a runner is drawn a fifth as deep as it's long).
            const s = Math.min((wide ? rw : rh) * 0.92, ((wide ? rh : rw) * 0.5) / 0.2);
            if (s < 2 * P) break;
            n += 1;
            out.splice(out.length - placed.length, 0, { id: `deco-plan-${plan.storey + 5}-${n}`, layerId: 'layer-1', asset: a.id, x: Math.round((box.x0 + box.x1) / 2), y: Math.round((box.y0 + box.y1) / 2), size: Math.round(s), rotation: wide ? 0 : 90, opacity: 1, fromPlan: true });
            placed.push({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, r: s / 2, role: 'runner' });
            break;
          }
          case 'rows': {
            // Pews down the room in rows, an aisle up the middle, the altar's end kept clear.
            const pw = size;
            const cols = rw >= pw * 2 + 1.4 * P ? 2 : 1;
            const rows = Math.max(1, Math.min(count, Math.floor((rh - 3 * P) / (1.1 * P))));
            for (let r = 0; r < rows; r += 1) {
              const y = box.y0 + 3 * P + r * 1.1 * P;
              for (let c = 0; c < cols; c += 1) {
                const x = cols === 1 ? (box.x0 + box.x1) / 2 : c === 0 ? (box.x0 + box.x1) / 2 - 0.7 * P - pw / 2 : (box.x0 + box.x1) / 2 + 0.7 * P + pw / 2;
                const at = { x, y };
                if (inRoom(at) && free(at, pw * 0.3, 'pew')) put(a, at, 0, pw, 'pew');
              }
            }
            i = count;
            break;
          }
          case 'scatter': {
            for (let tries = 0; tries < 20; tries += 1) {
              const at = { x: box.x0 + size / 2 + rnd() * Math.max(0, rw - size), y: box.y0 + size / 2 + rnd() * Math.max(0, rh - size) };
              if (inRoom(at) && free(at, size / 2, role)) {
                put(a, at, Math.round(rnd() * 4) * 90, size, role);
                break;
              }
            }
            break;
          }
        }
      }
    }
    // People, when asked: one or two in rooms where people are.
    if (options.people) {
      const k = room.kind === 'great-hall' || room.kind === 'taproom' || room.kind === 'mess' || room.kind === 'nave' ? 2 : rnd() < 0.5 ? 1 : 0;
      for (let i = 0; i < k; i += 1) {
        const a = pick(['person'], room.kind);
        if (!a) break;
        const size = a.indoor!.metres * P;
        for (let tries = 0; tries < 16; tries += 1) {
          const at = { x: box.x0 + size + rnd() * Math.max(0, rw - size * 2), y: box.y0 + size + rnd() * Math.max(0, rh - size * 2) };
          if (inRoom(at) && free(at, size / 2, 'person')) {
            put(a, at, Math.round((rnd() - 0.5) * 120), size, 'person');
            break;
          }
        }
      }
    }
  }
  return out.slice(0, 2500);
}
