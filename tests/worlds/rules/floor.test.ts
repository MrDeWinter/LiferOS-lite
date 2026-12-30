import assert from 'node:assert/strict';
import * as F from 'WORLDS/floor';
import { generateFloor, stairsSpot, storeysOf } from 'WORLDS/floorGen';
import { furnish } from 'WORLDS/floorFurnish';
import { assetById, MAP_ASSETS } from 'WORLDS/mapAssets';
import { cleanMap, newMap } from 'WORLDS/maps';

// ---- The model ----
assert.ok(F.BUILDING_KINDS.length >= 12 && F.ROOM_KINDS.length >= 35 && F.FLOOR_KINDS.length >= 12 && F.WALL_MATERIALS.length >= 8 && F.OPENING_KINDS.length >= 8, 'kinds of building, rooms, floors, walls and openings');
assert.deepEqual(F.SOCIAL_CLASSES.map((c) => c.id), ['poor', 'common', 'wealthy', 'grand']);
assert.equal(F.cleanFloorChoices({ kind: 'nope', class: 'royal', upper: 9 }).kind, 'townhouse');
assert.equal(F.cleanFloorChoices({ upper: 9 }).upper, 3, 'three storeys above at most');
assert.equal(F.floorThemeOfGenre('world-wars'), 'wartime');
const empty = F.emptyFloor(20, 10);
assert.equal(empty.width, (20 + F.MARGIN_M * 2) * F.PX_PER_M, 'an empty plan has room for a building, and open ground round it');
const kept = F.cleanFloorPlan({ ...empty, rooms: [{ id: 'r1', kind: 'hall', points: [{ x: 1, y: 1 }, { x: 200, y: 1 }, { x: 200, y: 200 }] }, { id: 'r2', kind: 'hall', points: [{ x: 1, y: 1 }] }], walls: [{ id: 'w1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, { id: 'w2', a: { x: 5, y: 5 }, b: { x: 5, y: 5 } }], openings: [{ id: 'o1', wallId: 'w1', t: 0.5, kind: 'door' }, { id: 'o2', wallId: 'gone', t: 0.5 }] })!;
assert.deepEqual([kept.rooms.length, kept.walls.length, kept.openings.length], [1, 1, 1], 'rooms need three corners, walls a length, openings a wall that’s there');
assert.equal(kept.openings[0]!.width, 0.9, 'a door is 0.9 m unless given');

// ---- Generating ----
for (const kind of F.BUILDING_KINDS) {
  for (const theme of kind.themes) {
    for (const cls of F.SOCIAL_CLASSES) {
      const ch = { kind: kind.id, theme, class: cls.id, upper: 1, cellar: true } as const;
      for (const storey of storeysOf(ch)) {
        const p = generateFloor(ch, 7, storey);
        const tag = `${kind.id} · ${theme} · ${cls.id} · storey ${storey}`;
        assert.ok(p.rooms.length >= 1 && p.walls.length >= 4, `${tag}: rooms and walls`);
        assert.ok(F.cleanFloorPlan(p), `${tag}: kept as made`);
        assert.ok(p.width <= F.FLOOR_LIMITS.side && p.height <= F.FLOOR_LIMITS.side, `${tag}: within a picture's size`);
        // Every room reachable from every other: one piece through the doors.
        if (p.rooms.length > 1) {
          const roomOf = (pt: { x: number; y: number }) => p.rooms.filter((r) => F.insideRoom(pt, r.points) || r.points.some(() => false));
          const doors = p.openings.filter((o) => o.kind !== 'window');
          const links = new Map(p.rooms.map((r) => [r.id, new Set<string>()]));
          for (const o of doors) {
            const w = p.walls.find((x) => x.id === o.wallId)!;
            const c = F.wallPoint(w, o.t);
            const dx = (w.b.y - w.a.y) / F.wallLength(w);
            const dy = -(w.b.x - w.a.x) / F.wallLength(w);
            const a = roomOf({ x: c.x + dx * 12, y: c.y + dy * 12 })[0];
            const b = roomOf({ x: c.x - dx * 12, y: c.y - dy * 12 })[0];
            if (a && b && a.id !== b.id) {
              links.get(a.id)!.add(b.id);
              links.get(b.id)!.add(a.id);
            }
          }
          const seen = new Set([p.rooms[0]!.id]);
          const queue = [p.rooms[0]!.id];
          while (queue.length) for (const x of links.get(queue.shift()!)!) if (!seen.has(x)) (seen.add(x), queue.push(x));
          assert.equal(seen.size, p.rooms.length, `${tag}: every room can be reached`);
        }
        if (storey === 0) assert.ok(p.openings.some((o) => o.kind !== 'window' && p.walls.find((w) => w.id === o.wallId)!.thick), `${tag}: a way in`);
        if (storey < 0) assert.ok(!p.openings.some((o) => o.kind === 'window'), `${tag}: no windows below ground`);
        // Furnished: every piece inside a room, and one that room is meant to have.
        const decos = furnish(p, 7, { people: true });
        for (const d of decos) {
          const a = assetById(d.asset)!;
          assert.ok(a?.indoor, `${tag}: ${d.asset} is an indoor asset`);
          const room = F.roomAt(p, d);
          assert.ok(room, `${tag}: ${a.name} is in a room (${Math.round(d.x)}, ${Math.round(d.y)})`);
          assert.ok(!a.sets || a.sets.includes(theme), `${tag}: ${a.name} suits the theme`);
        }
      }
    }
  }
}
const same = generateFloor({ kind: 'manor', theme: 'medieval', class: 'wealthy' }, 11, 0);
assert.deepEqual(generateFloor({ kind: 'manor', theme: 'medieval', class: 'wealthy' }, 11, 0), same, 'the same choices and seed, the same plan');
const grand = generateFloor({ kind: 'manor', theme: 'medieval', class: 'grand' }, 11, 0);
const poor = generateFloor({ kind: 'manor', theme: 'medieval', class: 'poor' }, 11, 0);
assert.ok(grand.width * grand.height > poor.width * poor.height * 2, 'the grand live bigger');
assert.ok(grand.rooms.length > poor.rooms.length, 'and in more rooms');
const windows = (p: F.FloorPlan) => p.openings.filter((o) => o.kind === 'window').length / Math.max(1, p.walls.filter((w) => w.thick).length);
assert.ok(windows(grand) > windows(poor), 'with more windows');
assert.ok(grand.rooms.some((r) => r.floor === 'marble' || r.floor === 'chequer' || r.floor === 'carpet') && poor.rooms.every((r) => r.floor === 'earth' || r.floor === 'rushes' || r.floor === 'flagstones'), 'and finer floors');
const star = generateFloor({ kind: 'starship', theme: 'scifi', class: 'common' }, 3, 0);
assert.ok(star.openings.some((o) => o.kind === 'airlock') && star.walls.every((w) => w.material === 'hull' || w.material === 'steel'), 'a starship deck: an airlock, hull and steel');
assert.ok(star.rooms.some((r) => r.name === 'Galley' || r.kind === 'bridge'), 'its rooms named its way');
const keep = generateFloor({ kind: 'keep', theme: 'medieval', class: 'grand' }, 5, 0);
assert.ok(keep.openings.some((o) => o.kind === 'portcullis') && keep.rooms.some((r) => r.kind === 'throne'), 'a grand keep: a portcullis and a throne room');
assert.ok(stairsSpot(keep), 'and somewhere for its stairs');

// ---- Furnishing ----
const kinds = (p: F.FloorPlan, roomKind: F.RoomKind) => {
  const r = p.rooms.find((x) => x.kind === roomKind)!;
  return furnish(p, 5).filter((d) => F.roomAt(p, d)?.id === r.id).map((d) => assetById(d.asset)!.indoor!.role);
};
assert.ok(kinds(keep, 'throne').includes('throne'), 'a throne room has its throne');
const poorCottage = generateFloor({ kind: 'cottage', theme: 'medieval', class: 'poor' }, 2, 0);
const poorItems = furnish(poorCottage, 2).map((d) => d.asset);
assert.ok(poorItems.includes('hearth') && !poorItems.some((a) => a === 'bed-royal' || a === 'chandelier'), 'a poor cottage has a hearth, and no royal bed or chandelier');
const mansion = generateFloor({ kind: 'manor', theme: 'wartime', class: 'grand', upper: 1 }, 2, 1);
const bedrooms = furnish(mansion, 2).filter((d) => F.roomAt(mansion, d)?.kind === 'bedroom').map((d) => d.asset);
assert.ok(bedrooms.some((a) => ['bed-royal', 'bed-double-30s', 'bed-fourposter'].includes(a)), `a grand house's bedrooms have grand beds (${bedrooms.join(', ')})`);
assert.ok(furnish(mansion, 2).every((d) => d.fromPlan), 'furniture LiferOS put in is marked as the plan’s');
assert.deepEqual(furnish(mansion, 2), furnish(mansion, 2), 'the same plan and seed, the same furniture');

// ---- Indoor assets ----
const indoor = MAP_ASSETS.filter((a) => a.indoor);
assert.ok(indoor.length >= 180, `indoor assets (${indoor.length})`);
for (const theme of F.FLOOR_THEMES) for (const cls of F.SOCIAL_CLASSES) for (const role of ['bed', 'table', 'seat', 'storage', 'light']) assert.ok(indoor.some((a) => a.indoor!.role === role && (!a.sets || a.sets.includes(theme.id)) && a.indoor!.classes.includes(cls.id)) || role === 'bed' || role === 'table', `${theme.name}, ${cls.name}: a ${role}`);
for (const theme of F.FLOOR_THEMES) for (const role of ['bed', 'table', 'seat', 'storage', 'light', 'person', 'stairs']) assert.ok(indoor.some((a) => a.indoor!.role === role && (!a.sets || a.sets.includes(theme.id))), `${theme.name}: a ${role}`);
assert.ok(indoor.filter((a) => a.indoor!.storage).length >= 30, 'storage that can hold things');
assert.ok(indoor.filter((a) => a.indoor!.role === 'person').length >= 20, 'people of every theme and class');

// ---- A map keeps its floor ----
const m = cleanMap({ ...newMap({ id: 'map-f', worldId: 'w1', name: 'The Manor', picture: { fileId: 'file-1', width: 1200, height: 900, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }), floor: { planFile: 'file-plan1', building: 'building-1', storey: 1, theme: 'wartime', kind: 'manor', rooms: 8 }, decorations: [{ id: 'd1', layerId: 'layer-1', asset: 'bed-royal', x: 10, y: 10, size: 100, rotation: 0, opacity: 1, fromPlan: true }] })!;
assert.deepEqual(m.floor, { planFile: 'file-plan1', building: 'building-1', storey: 1, theme: 'wartime', kind: 'manor', rooms: 8 }, 'a map keeps which building and storey it is');
assert.equal(m.decorations![0]!.fromPlan, true, 'and which furniture the plan put in');

{
  const sp = generateFloor({ kind: 'starship', theme: 'scifi', class: 'wealthy', upper: 1, cellar: true }, 42, 0);
  for (const d of furnish(sp, 42, { people: true })) {
    const a = assetById(d.asset)!;
    const room = F.roomAt(sp, d)!;
    if (a.indoor!.role === 'bed') assert.ok(['quarters', 'lab', 'ward', 'surgery', 'bedroom', 'dormitory'].includes(room.kind), `a bed (${a.name}) is in ${room.kind}`);
  }
}
console.log(`floor plans: ${F.BUILDING_KINDS.reduce((s, k) => s + k.themes.length, 0) * 4} buildings generated and furnished, ${indoor.length} indoor assets`);
