import type { PersonId } from '../../types/crm';
import type * as M from '../worlds/maps';
import * as P from '../worlds/paint';
import { canEditWorld, type World } from '../worlds/model';
import { newPaintedMap, savePainting, sceneOf } from '../worlds/paintSave';
import { generateLand, LAND_KINDS, type LandChoices } from '../worlds/paintGen';
import { mapById, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Painting a painted map for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 9): what a painting
 * holds (its surroundings, terrains, lines), an area painted with a terrain, the surroundings and the coast set, and
 * lines added, shaped and taken away. Each change renders the map's picture again in the person's LiferOS, as Save
 * does. Brush strokes by hand stay the person's.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const PAINT_TOOLS = new Set(['worlds_get_painting', 'worlds_paint_area', 'worlds_set_surroundings', 'worlds_add_line', 'worlds_change_line', 'worlds_remove_line', 'worlds_generate_land', 'worlds_make_painted_map']);

function paintedMap(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  if (!map.painted) throw new Refused(`${map.name} is a picture the person brought, not a painted map: only painted maps can be painted.`);
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world };
}

function pointsFrom(raw: unknown, map: M.WorldMap, least: number, what: string): [number, number][] {
  const pts: [number, number][] = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, P.PAINT_LIMITS.points) : []) {
    if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number') continue;
    pts.push([Math.round(Math.min(map.picture.width, Math.max(0, p[0]))), Math.round(Math.min(map.picture.height, Math.max(0, p[1])))]);
  }
  if (pts.length < least) throw new Refused(`${what} needs ${least} points at least, as [x, y] in the picture’s pixels.`);
  return pts;
}

/** The terrain an agent named: a terrain's id or name, "land", or the surroundings. */
function paintFrom(given: unknown): P.BrushTool {
  const g = clean(given, 60).toLowerCase();
  if (g === 'land') return 'land';
  if (['sea', 'surroundings', 'around', 'water', 'none'].includes(g)) return 'sea';
  const t = P.TERRAINS.find((x) => x.id !== 'sea' && (x.id === g || x.name.toLowerCase() === g));
  if (!t) throw new Refused(`“${g}” isn’t a terrain. Terrains: ${P.TERRAINS.filter((x) => x.id !== 'sea').map((x) => x.name).join(', ')}; or land, or surroundings.`);
  return t.id;
}

const lineOut = (l: P.PaintLine) => ({ id: l.id, kind: P.lineKindOf(l.kind).name, points: l.points.slice(0, 120), ...(l.points.length > 120 ? { morePoints: l.points.length - 120 } : {}), width: l.width, ...(l.color ? { color: l.color } : {}), ...(l.dash ? { dash: l.dash } : {}) });

function lineKindFrom(given: unknown): P.LineKind {
  const g = clean(given, 40).toLowerCase();
  const k = P.LINE_KINDS.find((x) => x.id === g || x.name.toLowerCase() === g);
  if (!k) throw new Refused(`“${g}” isn’t a kind of line. Kinds: ${P.LINE_KINDS.map((x) => x.name).join(', ')}.`);
  return k.id;
}

function styleFrom(args: Args): Partial<P.PaintLine> {
  return {
    ...(typeof args.width === 'number' ? { width: Math.min(40, Math.max(1, Math.round(args.width))) } : {}),
    ...(typeof args.color === 'string' && /^#[0-9a-f]{6}$/i.test(args.color) ? { color: args.color.toLowerCase() } : {}),
    ...((P.LINE_DASHES as readonly string[]).includes(args.dash as string) ? { dash: args.dash as P.LineDash } : {}),
  };
}

/** Each map's changes, one after another, so a change never starts from a painting that's still being saved. */
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(mapId: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(mapId) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(work);
  queues.set(mapId, next);
  void next.finally(() => queues.get(mapId) === next && queues.delete(mapId)).catch(() => undefined);
  return next;
}

/** Answers within the time an agent's call has (the map is drawn again in full, which can take a few seconds). */
const ANSWER_MS = 4500;
async function inTime(work: Promise<Answer>, mapName: string): Promise<Answer> {
  const late = new Promise<Answer>((resolve) => window.setTimeout(() => resolve({ result: { saving: true, note: 'The map is still being drawn: it’s on the map in a moment. Further changes wait for it.' }, summary: `Painting ${mapName}` }), ANSWER_MS));
  return Promise.race([work, late]);
}

/** Land choices from an agent: the kind by name, and numbers or words for the rest. */
function landFrom(args: Args): Partial<LandChoices> {
  const out: Partial<LandChoices> = {};
  if (args.land !== undefined) {
    const g = clean(args.land, 40).toLowerCase();
    const k = LAND_KINDS.find((x) => x.id === g || x.name.toLowerCase() === g || x.name.toLowerCase().includes(g));
    if (!k) throw new Refused(`“${g}” isn’t a kind of land. Kinds: ${LAND_KINDS.map((x) => x.name).join(', ')}.`);
    out.kind = k.id;
  }
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  if (num(args.seaShare) !== undefined) out.sea = num(args.seaShare)! > 1 ? num(args.seaShare)! / 100 : num(args.seaShare)!;
  if (num(args.rugged) !== undefined) out.rugged = num(args.rugged)!;
  const words: Record<string, number> = { frozen: -1, cold: -0.6, cool: -0.3, temperate: 0, warm: 0.4, hot: 0.8, scorching: 1, arid: 0.08, dry: 0.25, wet: 0.75, lush: 0.9 };
  if (typeof args.climate === 'string') out.warmth = words[args.climate.toLowerCase()] ?? 0;
  else if (num(args.climate) !== undefined) out.warmth = num(args.climate)!;
  if (typeof args.wetness === 'string') out.wet = words[args.wetness.toLowerCase()] ?? 0.5;
  else if (num(args.wetness) !== undefined) out.wet = num(args.wetness)!;
  if (num(args.rivers) !== undefined) out.rivers = num(args.rivers)!;
  if (typeof args.iceCaps === 'boolean') out.iceCaps = args.iceCaps;
  if (num(args.seed) !== undefined) out.seed = Math.max(1, Math.round(num(args.seed)!));
  return out;
}

export async function runPaintTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  void by;
  if (tool === 'worlds_make_painted_map') {
    if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
    const world = worldById(clean(args.worldId, 80));
    if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
    if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
    const name = clean(args.name, 120);
    if (!name) throw new Refused('A map needs a name.');
    const g = clean(args.size, 40).toLowerCase();
    const size = P.PAINT_SIZES.find((x) => x.id === g || x.name.toLowerCase().includes(g)) ?? (g ? null : P.PAINT_SIZES.find((x) => x.id === 'region')!);
    if (!size) throw new Refused(`“${g}” isn’t a size. Sizes: ${P.PAINT_SIZES.map((x) => `${x.id} (${x.says})`).join('; ')}.`);
    const aroundGiven = clean(args.around, 60).toLowerCase();
    const around = aroundGiven ? P.AROUNDS.find((x) => x.id === aroundGiven || x.name.toLowerCase().startsWith(aroundGiven)) : P.AROUNDS[0];
    if (!around) throw new Refused(`“${aroundGiven}” isn’t a surrounding. Surroundings: ${P.AROUNDS.map((x) => x.name).join(', ')}.`);
    const land = args.generate === false ? null : landFrom(args);
    const work = (async (): Promise<Answer> => {
      const made = await newPaintedMap({ worldId: world.id, name, size: size.id, around: around.id, by: personId, land, ...(size.wrap && typeof args.kmRound === 'number' && args.kmRound > 0 ? { roundKm: args.kmRound } : {}) });
      return { result: { id: made.id, name: made.name, size: size.name, says: size.says, wraps: size.wrap, land: land ? `${Math.round(P.landShare((await sceneOf(made)).grid) * 100)}%` : 'none yet', scale: made.scale ? `${Math.round(made.scale.kmPerPx * made.picture.width).toLocaleString('en-GB')} km across` : null }, summary: `Made the painted map ${name}` };
    })();
    return inTime(work, name);
  }
  if (tool !== 'worlds_get_painting') {
    const { map } = paintedMap(args.mapId, personId, true);
    return inTime(inTurn(map.id, () => change(personId, tool, args)), map.name);
  }
  const { map } = paintedMap(args.mapId, personId, false);
  return inTurn(map.id, () => change(personId, tool, args));
}

async function change(personId: PersonId, tool: string, args: Args): Promise<Answer> {
  switch (tool) {
    case 'worlds_get_painting': {
      const { map } = paintedMap(args.mapId, personId, false);
      const s = await sceneOf(map);
      return {
        result: {
          id: map.id,
          name: map.name,
          size: { width: map.picture.width, height: map.picture.height, note: 'Positions are the picture’s pixels, x right and y down from the top-left.' },
          around: P.aroundOf(s.around).name,
          coastline: s.roughness,
          land: `${Math.round(P.landShare(s.grid) * 100)}%`,
          terrains: P.terrainsUsed(s.grid).filter((t) => t.id !== 'sea').map((t) => ({ terrain: P.TERRAINS.find((x) => x.id === t.id)?.name, share: `${Math.max(1, Math.round(t.share * 100))}%` })),
          shading: { relief: s.relief, contours: s.contours, mountainsWhereHigh: s.peaks },
          lines: s.lines.map(lineOut),
          canPaint: { terrains: P.TERRAINS.filter((x) => x.id !== 'sea').map((x) => x.name), surroundings: P.AROUNDS.map((a) => a.name), lineKinds: P.LINE_KINDS.map((k) => k.name) },
        },
        summary: `Read the painting of ${map.name}`,
      };
    }
    case 'worlds_paint_area': {
      const { map } = paintedMap(args.mapId, personId, true);
      const paint = paintFrom(args.terrain);
      const area = pointsFrom(args.area, map, 3, 'An area');
      const s = await sceneOf(map);
      // The area is in the map picture's pixels; the grid's cells may be a different size when the picture was made smaller.
      const kx = s.cols / map.picture.width;
      const ky = s.rows / map.picture.height;
      const changed = P.fillPolygon(s.grid, s.cols, s.rows, area.map(([x, y]) => [x * kx, y * ky] as [number, number]), paint);
      if (!changed) return { result: { changed: 0, note: paint === 'land' ? 'That area was land already.' : 'Nothing there changed (a terrain paints land only: paint land first).' }, summary: `Nothing to paint on ${map.name}` };
      await savePainting(map, s);
      return { result: { changed, land: `${Math.round(P.landShare(s.grid) * 100)}%` }, summary: `Painted ${paint === 'sea' ? 'the surroundings' : paint === 'land' ? 'land' : P.TERRAINS.find((t) => t.id === paint)?.name.toLowerCase()} on ${map.name}` };
    }
    case 'worlds_set_surroundings': {
      const { map } = paintedMap(args.mapId, personId, true);
      const s = await sceneOf(map);
      if (args.around !== undefined) {
        const g = clean(args.around, 60).toLowerCase();
        const a = P.AROUNDS.find((x) => x.id === g || x.name.toLowerCase() === g || x.name.toLowerCase().startsWith(g));
        if (!a) throw new Refused(`“${g}” isn’t a surrounding. Surroundings: ${P.AROUNDS.map((x) => x.name).join(', ')}.`);
        s.around = a.id;
      }
      if ((P.ROUGHNESS as readonly string[]).includes(args.coastline as string)) s.roughness = args.coastline as P.Roughness;
      if (typeof args.relief === 'boolean') s.relief = args.relief;
      if (typeof args.contours === 'boolean') s.contours = args.contours;
      if (typeof args.mountainsWhereHigh === 'boolean') s.peaks = args.mountainsWhereHigh;
      await savePainting(map, s);
      return { result: { around: P.aroundOf(s.around).name, coastline: s.roughness }, summary: `Set what surrounds ${map.name}` };
    }
    case 'worlds_add_line': {
      const { map } = paintedMap(args.mapId, personId, true);
      const kind = lineKindFrom(args.kind);
      const s = await sceneOf(map);
      const k = (s.cols * P.CELL) / map.picture.width;
      const points = pointsFrom(args.points, map, 2, 'A line').map(([x, y]) => [Math.round(x * k), Math.round(y * k)] as [number, number]);
      if (s.lines.length >= P.PAINT_LIMITS.lines) throw new Refused(`${map.name} has as many lines as a map keeps (${P.PAINT_LIMITS.lines}).`);
      const line: P.PaintLine = { id: P.lineId(), kind, points, width: P.lineKindOf(kind).width, ...styleFrom(args) };
      s.lines = [...s.lines, line];
      await savePainting(map, s);
      return { result: { id: line.id }, summary: `Drew a ${P.lineKindOf(kind).name.toLowerCase()} on ${map.name}` };
    }
    case 'worlds_change_line': {
      const { map } = paintedMap(args.mapId, personId, true);
      const s = await sceneOf(map);
      const id = clean(args.lineId, 80);
      const at = s.lines.findIndex((l) => l.id === id);
      if (at < 0) throw new Refused('There’s no line with that id on this map. worlds_get_painting lists them.');
      const k = (s.cols * P.CELL) / map.picture.width;
      const was = s.lines[at]!;
      const next: P.PaintLine = {
        ...was,
        ...(args.kind !== undefined ? { kind: lineKindFrom(args.kind) } : {}),
        ...(args.points !== undefined ? { points: pointsFrom(args.points, map, 2, 'A line').map(([x, y]) => [Math.round(x * k), Math.round(y * k)] as [number, number]) } : {}),
        ...styleFrom(args),
      };
      s.lines = s.lines.map((l, i) => (i === at ? next : l));
      await savePainting(map, s);
      return { result: lineOut(next), summary: `Changed a ${P.lineKindOf(next.kind).name.toLowerCase()} on ${map.name}` };
    }
    case 'worlds_remove_line': {
      const { map } = paintedMap(args.mapId, personId, true);
      const s = await sceneOf(map);
      const id = clean(args.lineId, 80);
      if (!s.lines.some((l) => l.id === id)) throw new Refused('There’s no line with that id on this map.');
      s.lines = s.lines.filter((l) => l.id !== id);
      await savePainting(map, s);
      return { result: { removed: id }, summary: `Took a line off ${map.name}` };
    }
    case 'worlds_generate_land': {
      const { map } = paintedMap(args.mapId, personId, true);
      const s = await sceneOf(map);
      const g = generateLand(s.cols, s.rows, !!s.wrap, { seed: Math.floor(Math.random() * 999_999) + 1, iceCaps: !!s.wrap, ...landFrom(args) });
      s.grid = g.grid;
      s.heights = g.heights;
      s.lines = [...s.lines.filter((l) => l.kind !== 'river'), ...g.rivers].slice(0, P.PAINT_LIMITS.lines);
      await savePainting(map, s);
      return { result: { land: `${Math.round(P.landShare(s.grid) * 100)}%`, rivers: g.rivers.length, terrains: P.terrainsUsed(s.grid).filter((t) => t.id !== 'sea').map((t) => P.TERRAINS.find((x) => x.id === t.id)?.name) }, summary: `Generated the land of ${map.name}` };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
