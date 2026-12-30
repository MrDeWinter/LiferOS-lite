import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import { canEditWorld, cleanSpeeds, DEFAULT_SPEEDS, typeOf, type Card, type World } from '../worlds/model';
import { cardById, cardsOf, changeMap, mapById, mapsOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';
import { cleanUrl, urlProblem } from '../worlds/inside';
import { decorSummary } from './worldDecor';

/**
 * Worlds' maps for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs): read a map's pins, regions and
 * labels, put new ones on it, change and remove them, set its scale and measure journeys, through the same map rules
 * the person's map uses (maps.ts) and saved through the store's changeMap, so nothing someone else just did is undone.
 * The picture is never given out, and agents don't delete maps.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const MAP_TOOLS = new Set(['worlds_list_maps', 'worlds_get_map', 'worlds_add_pin', 'worlds_add_region', 'worlds_add_label', 'worlds_change_map_item', 'worlds_remove_map_item', 'worlds_update_map', 'worlds_measure']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}

function mapOf(id: unknown): { map: M.WorldMap; world: World } {
  ready();
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  return { map, world };
}

function mustEdit(world: World, personId: PersonId): void {
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
}

function cardIn(world: World, given: unknown): Card {
  const g = clean(given, 120);
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const c = cards.find((x) => x.id === g) ?? cards.find((x) => x.name.toLowerCase() === g.toLowerCase()) ?? cards.find((x) => x.aliases.some((a) => a.toLowerCase() === g.toLowerCase()));
  if (!c) throw new Refused(`There’s no card called “${g}” in ${world.name}. Make it first (worlds_create_card), or check worlds_list_cards.`);
  return c;
}

function otherMap(world: World, map: M.WorldMap, given: unknown): M.WorldMap {
  const g = clean(given, 120);
  const maps = mapsOf(world.id).filter((m) => m.id !== map.id);
  const m = maps.find((x) => x.id === g) ?? maps.find((x) => x.name.toLowerCase() === g.toLowerCase());
  if (!m) throw new Refused(`There’s no other map called “${g}” in ${world.name}. Its maps: ${maps.map((x) => x.name).join(', ') || 'none'}.`);
  return m;
}

const cardName = (id: string) => cardById(id)?.name;
const mapName = (id: string) => mapById(id)?.name;

/** A pin or region by its id or the name it shows. */
function placeOn(map: M.WorldMap, given: unknown): { kind: 'pin' | 'region'; id: string; at: M.XY; name: string } {
  const g = clean(given, 120);
  const lower = g.toLowerCase();
  for (const p of map.pins) {
    const name = M.nameOf(p, cardName, mapName);
    if (p.id === g || name.toLowerCase() === lower) return { kind: 'pin', id: p.id, at: p, name };
  }
  for (const r of map.regions) {
    const name = M.nameOf(r, cardName, mapName);
    if (r.id === g || name.toLowerCase() === lower) return { kind: 'region', id: r.id, at: M.ringCentre(M.ringOf(map, r)), name };
  }
  throw new Refused(`Nothing on ${map.name} is called “${g}”. worlds_get_map lists its pins and regions.`);
}

function within(map: M.WorldMap, x: unknown, y: unknown): M.XY {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) throw new Refused('Give x and y (the picture’s pixels), or near: a pin’s or region’s name.');
  if (x < 0 || y < 0 || x > map.picture.width || y > map.picture.height) throw new Refused(`That’s off the map: its picture is ${map.picture.width} by ${map.picture.height} pixels.`);
  return { x, y };
}

/** A layer by name, made when the map hasn't got it (and the agent may add to the map). */
function layerFor(map: M.WorldMap, given: unknown): { map: M.WorldMap; layerId: string } {
  const g = clean(given, 60);
  if (!g) return { map, layerId: map.layers[0]!.id };
  const found = map.layers.find((l) => l.id === g || l.name.toLowerCase() === g.toLowerCase());
  if (found) return { map, layerId: found.id };
  const id = M.mapId('layer');
  return { map: M.addLayer(map, g, id), layerId: id };
}

const speedsOf = (world: World) => (world.travel ? cleanSpeeds(world.travel) : DEFAULT_SPEEDS);
const hexOrUndefined = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : undefined);

function scaleWords(map: M.WorldMap): string | null {
  return map.scale ? `The whole picture is about ${M.lengthInWords(map.picture.width, map.scale)} across` : null;
}

function listMaps(args: Args): Answer {
  ready();
  const world = worldById(clean(args.worldId, 80));
  if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  const maps = mapsOf(world.id);
  return {
    result: maps.map((m) => ({
      id: m.id,
      name: m.name,
      picture: `${m.picture.width} by ${m.picture.height} pixels`,
      pins: m.pins.length,
      regions: m.regions.length,
      labels: m.labels.length,
      layers: m.layers.map((l) => l.name),
      ...(scaleWords(m) ? { scale: scaleWords(m) } : {}),
      ...(M.mapsLeadingTo(maps, m.id).length ? { inside: M.mapsLeadingTo(maps, m.id).map((x) => x.name) } : {}),
      ...((() => {
        const into = [...new Set([...m.pins, ...m.regions].map((x) => x.mapId).filter((x): x is string => !!x))].map((id) => mapName(id) ?? id);
        return into.length ? { leadsInto: into } : {};
      })()),
    })),
    summary: `Listed ${maps.length} map${maps.length === 1 ? '' : 's'} in ${world.name}`,
  };
}

function getMap(args: Args): Answer {
  const { map, world } = mapOf(args.mapId);
  const layerName = (id: string) => map.layers.find((l) => l.id === id)?.name ?? id;
  const points = M.pointMap(map);
  return {
    result: {
      id: map.id,
      name: map.name,
      picture: { width: map.picture.width, height: map.picture.height, note: 'Positions are the picture’s pixels: x to the right, y down from the top-left corner. The picture itself is the person’s.' },
      layers: map.layers.map((l) => ({ name: l.name, ...(l.hidden ? { hidden: true } : {}) })),
      pins: map.pins.map((p) => ({
        id: p.id,
        name: M.nameOf(p, cardName, mapName),
        ...(p.cardId ? { card: cardName(p.cardId) ?? p.cardId, cardId: p.cardId, type: typeOf(world, cardById(p.cardId)?.typeId ?? '')?.name } : {}),
        x: Math.round(p.x),
        y: Math.round(p.y),
        ...(p.mapId ? { leadsInto: mapName(p.mapId) ?? p.mapId } : {}),
        ...(map.layers.length > 1 ? { layer: layerName(p.layerId) } : {}),
      })),
      regions: map.regions.map((g) => {
        const ring = M.ringOf(map, g, points);
        const neighbours = map.regions.filter((o) => o.id !== g.id && o.points.some((id) => g.points.includes(id))).map((o) => M.nameOf(o, cardName, mapName) || o.id);
        const area = M.areaInWords(M.ringArea(ring), map.scale);
        return {
          id: g.id,
          name: M.nameOf(g, cardName, mapName),
          ...(g.cardId ? { card: cardName(g.cardId) ?? g.cardId } : {}),
          ...(g.mapId ? { leadsInto: mapName(g.mapId) ?? g.mapId } : {}),
          colour: g.fill,
          centre: (({ x, y }) => [Math.round(x), Math.round(y)])(M.ringCentre(ring)),
          corners: ring.slice(0, 200).map((p) => [Math.round(p.x), Math.round(p.y)]),
          ...(ring.length > 200 ? { moreCorners: ring.length - 200 } : {}),
          ...(neighbours.length ? { sharesBordersWith: neighbours } : {}),
          ...(area ? { area } : {}),
          ...(map.layers.length > 1 ? { layer: layerName(g.layerId) } : {}),
        };
      }),
      labels: map.labels.map((l) => ({ id: l.id, text: l.text, x: Math.round(l.x), y: Math.round(l.y), size: l.style.size, ...(l.style.rotation ? { rotation: l.style.rotation } : {}), ...(l.curve ? { bend: l.curve } : {}), ...(l.path ? { followsAPath: true } : {}), ...(map.layers.length > 1 ? { layer: layerName(l.layerId) } : {}) })),
      ...decorSummary(map),
      ...(map.scale ? { scale: { kmPerPixel: Number(map.scale.kmPerPx.toPrecision(4)), shownIn: map.scale.unit, across: scaleWords(map) } } : { scale: null }),
      travelSpeeds: speedsOf(world).map((s) => ({ way: s.name, kmPerDay: s.kmPerDay })),
      ...(map.painted ? { painted: 'Painted in LiferOS: worlds_get_painting has its terrain, surroundings and lines, and the painting tools change them.' } : {}),
      ...(map.lanes?.length ? { routes: `${map.lanes.length} route${map.lanes.length === 1 ? '' : 's'}: worlds_list_routes has them, worlds_add_route adds one.` } : {}),
      ...(map.sky ? { space: map.sky.kind === 'system' ? 'A star system map drawn by LiferOS: worlds_get_space has its bodies on their orbits; worlds_add_bodies and worlds_change_space change them. Bodies are pins placed by their orbits.' : 'A galaxy map drawn by LiferOS: worlds_get_space has its star systems (pins with a star) and lanes; worlds_add_star_systems and worlds_add_lanes add them.' } : {}),
      ...(map.city ? { city: 'A city map drawn by LiferOS from its plan: worlds_get_city has its districts, streets, walls, water and landmarks, and worlds_change_city names them and places landmarks. Lengths here are metres.' } : {}),
    },
    summary: `Read the map ${map.name}`,
  };
}

async function addPin(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const card = args.card ? cardIn(world, args.card) : undefined;
  const into = args.leadsInto ? otherMap(world, map, args.leadsInto) : undefined;
  const name = clean(args.name, M.MAP_LIMITS.text);
  if (!card && !into && !name) throw new Refused('A pin stands for a card (card), leads into a map (leadsInto), or has a name (name).');
  let at: M.XY;
  if (args.near) {
    const near = placeOn(map, args.near);
    // Beside it, a little to the right, within the picture.
    const step = Math.max(map.picture.width, map.picture.height) * 0.02;
    at = { x: Math.min(map.picture.width, near.at.x + step), y: near.at.y };
  } else at = within(map, args.x, args.y);
  const id = M.mapId('pin');
  const size = (['s', 'm', 'l'] as const).find((s) => s === args.size) ?? 'm';
  const saved = await changeMap(
    map.id,
    (m) => {
      const { map: next, layerId } = layerFor(m, args.layer);
      return { ...next, pins: [...next.pins, { id, layerId, x: at.x, y: at.y, size, ...(card ? { cardId: card.id } : {}), ...(name && !card ? { name } : {}), ...(into ? { mapId: into.id, ...(card || name ? {} : { icon: 'globe' as const }) } : {}) }] };
    },
    { by },
  );
  const shown = M.nameOf(saved.pins.find((p) => p.id === id)!, cardName, mapName);
  return { result: { id, name: shown, x: Math.round(at.x), y: Math.round(at.y) }, summary: `Put ${shown} on ${map.name}` };
}

async function addRegion(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const corners = Array.isArray(args.corners) ? args.corners : [];
  const pts = corners.map((c) => (Array.isArray(c) && c.length === 2 ? within(map, c[0], c[1]) : null));
  if (pts.length < 3 || pts.some((p) => !p)) throw new Refused('A region needs at least three corners, each [x, y] in the picture’s pixels.');
  const card = args.card ? cardIn(world, args.card) : undefined;
  const into = args.leadsInto ? otherMap(world, map, args.leadsInto) : undefined;
  const name = clean(args.name, M.MAP_LIMITS.text);
  const fill = hexOrUndefined(args.color);
  const id = M.mapId('region');
  // Corners close to a neighbour's become its corners: a few pixels on a screen showing the whole map.
  const radius = Math.max(map.picture.width, map.picture.height) * 0.004;
  await changeMap(
    map.id,
    (m) => {
      const { map: next, layerId } = layerFor(m, args.layer);
      const steps: M.RingStep[] = (pts as M.XY[]).map((p) => {
        const snap = M.snapTarget(next, layerId, p, radius);
        return snap?.kind === 'point' ? { pointId: snap.pointId } : { at: p };
      });
      const made = M.addRegion(next, { id, layerId, steps, ...(fill ? { fill } : {}), ...(card ? { cardId: card.id } : {}), ...(name ? { label: { text: name, dx: 0, dy: 0, style: next.lastStyle ?? M.DEFAULT_LABEL } } : {}) }).map;
      return into ? { ...made, regions: made.regions.map((g) => (g.id === id ? { ...g, mapId: into.id } : g)) } : made;
    },
    { by },
  );
  const after = mapById(map.id)!;
  const shared = M.sharedCorners(after, id).size;
  return { result: { id, ...(shared ? { sharedCorners: shared } : {}) }, summary: `Drew ${name || card?.name || 'a region'} on ${map.name}` };
}

async function addLabel(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const text = clean(args.text, M.MAP_LIMITS.text);
  if (!text) throw new Refused('A label needs its words.');
  const at = within(map, args.x, args.y);
  const id = M.mapId('label');
  await changeMap(
    map.id,
    (m) => {
      const { map: next, layerId } = layerFor(m, args.layer);
      const base = next.lastStyle ?? M.DEFAULT_LABEL;
      const style = M.cleanLabelStyle({ ...base, ...(typeof args.size === 'number' ? { size: args.size } : { size: Math.round(Math.max(next.picture.width, next.picture.height) / 60) }), ...(typeof args.rotation === 'number' ? { rotation: args.rotation } : {}), ...(args.font ? { font: args.font } : {}), ...(hexOrUndefined(args.color) ? { color: hexOrUndefined(args.color) } : {}) });
      return { ...next, labels: [...next.labels, { id, layerId, x: at.x, y: at.y, text, style }] };
    },
    { by },
  );
  return { result: { id, text }, summary: `Lettered “${text}” on ${map.name}` };
}

async function changeItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const itemId = clean(args.itemId, 80);
  const pin = map.pins.find((p) => p.id === itemId);
  const region = map.regions.find((g) => g.id === itemId);
  const label = map.labels.find((l) => l.id === itemId);
  if (!pin && !region && !label) throw new Refused(`Nothing on ${map.name} has that id. worlds_get_map lists its pins, regions and labels.`);
  const card = args.card === '' ? null : args.card ? cardIn(world, args.card) : undefined;
  const into = args.leadsInto === '' ? null : args.leadsInto ? otherMap(world, map, args.leadsInto) : undefined;
  const name = args.name === undefined ? undefined : clean(args.name, M.MAP_LIMITS.text);
  const colour = hexOrUndefined(args.color);
  // A link to a website: empty takes it away; anything but a website is refused in words.
  const url = args.url === undefined ? undefined : clean(args.url, 600) ? cleanUrl(clean(args.url, 600)) ?? (() => { throw new Refused(urlProblem(clean(args.url, 600)) ?? 'That isn’t a website’s address.'); })() : null;
  const withUrl = <T extends { url?: string }>(x: T): T => {
    if (url === undefined) return x;
    const { url: _u, ...rest } = x;
    return (url ? { ...rest, url } : rest) as T;
  };
  await changeMap(
    map.id,
    (m) => {
      let next = m;
      let layerId: string | undefined;
      if (args.layer !== undefined) ({ map: next, layerId } = layerFor(next, args.layer));
      const links = <T extends { cardId?: string; mapId?: string; layerId: string; url?: string }>(x: T): T => {
        const out = withUrl({ ...x, ...(layerId ? { layerId } : {}) });
        if (card === null) delete out.cardId;
        else if (card) out.cardId = card.id;
        if (into === null) delete out.mapId;
        else if (into) out.mapId = into.id;
        return out;
      };
      if (pin) {
        const at = args.x !== undefined || args.y !== undefined ? within(next, args.x ?? pin.x, args.y ?? pin.y) : null;
        next = { ...next, pins: next.pins.map((p) => (p.id === pin.id ? (() => {
          const out = links({ ...p, ...(at ? at : {}) });
          if (name !== undefined) {
            if (name) out.name = name;
            else delete out.name;
          }
          if (!out.cardId && !out.mapId && !out.name) throw new Refused('A pin needs a card, a map it leads into, or a name.');
          return out;
        })() : p)) };
      } else if (region) {
        if (typeof args.dx === 'number' || typeof args.dy === 'number') next = M.moveBy(next, { regions: [region.id] }, Number(args.dx) || 0, Number(args.dy) || 0);
        next = {
          ...next,
          regions: next.regions.map((g) => {
            if (g.id !== region.id) return g;
            const out = links({ ...g, ...(colour ? { fill: colour } : {}) });
            if (name !== undefined) {
              if (name) out.label = { text: name, dx: g.label?.dx ?? 0, dy: g.label?.dy ?? 0, style: g.label?.style ?? next.lastStyle ?? M.DEFAULT_LABEL };
              else delete out.label;
            }
            return out;
          }),
        };
      } else if (label) {
        const at = args.x !== undefined || args.y !== undefined ? within(next, args.x ?? label.x, args.y ?? label.y) : null;
        next = { ...next, labels: next.labels.map((l) => (l.id === label.id ? withUrl({ ...l, ...(at ? at : {}), ...(layerId ? { layerId } : {}), ...(name ? { text: name } : {}), ...(colour ? { style: { ...l.style, color: colour } } : {}) }) : l)) };
      }
      return next;
    },
    { by },
  );
  return { result: { id: itemId, changed: true }, summary: `Changed ${pin ? 'a pin' : region ? 'a region' : 'a label'} on ${map.name}` };
}

async function removeItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const itemId = clean(args.itemId, 80);
  const kind = map.pins.some((p) => p.id === itemId) ? 'pin' : map.regions.some((g) => g.id === itemId) ? 'region' : map.labels.some((l) => l.id === itemId) ? 'label' : null;
  if (!kind) throw new Refused(`Nothing on ${map.name} has that id. worlds_get_map lists its pins, regions and labels.`);
  await changeMap(map.id, (m) => M.removeItem(m, kind, itemId), { by });
  return { result: { id: itemId, removed: kind }, summary: `Took a ${kind} off ${map.name}` };
}

async function updateMap(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { map, world } = mapOf(args.mapId);
  mustEdit(world, personId);
  const name = clean(args.name, M.MAP_LIMITS.name);
  let scale: M.MapScale | undefined;
  if (typeof args.kmAcross === 'number') scale = M.scaleFrom(map.picture.width, args.kmAcross, 'km');
  else if (args.from || args.to || args.km !== undefined) {
    if (!args.from || !args.to || typeof args.km !== 'number') throw new Refused('To set the scale from two places give from, to and km.');
    const a = placeOn(map, args.from);
    const b = placeOn(map, args.to);
    scale = M.scaleFrom(M.distance(a.at, b.at), args.km, 'km');
  }
  if (!name && !scale) throw new Refused('Give a new name, or kmAcross, or from, to and km.');
  const saved = await changeMap(map.id, (m) => ({ ...m, ...(name ? { name } : {}), ...(scale ? { scale: { ...scale, unit: m.scale?.unit ?? 'km' } } : {}) }), { by });
  return { result: { id: map.id, name: saved.name, ...(saved.scale ? { scale: scaleWords(saved) } : {}) }, summary: `${scale ? 'Set the scale of' : 'Renamed'} ${saved.name}` };
}

function measure(args: Args): Answer {
  const { map, world } = mapOf(args.mapId);
  let route: M.XY[];
  let between = '';
  if (Array.isArray(args.route) && args.route.length >= 2) route = args.route.map((c) => (Array.isArray(c) ? within(map, c[0], c[1]) : within(map, undefined, undefined)));
  else {
    if (!args.from || !args.to) throw new Refused('Give from and to (pins’ or regions’ names), or a route of points.');
    const a = placeOn(map, args.from);
    const b = placeOn(map, args.to);
    route = [a.at, b.at];
    between = ` from ${a.name} to ${b.name}`;
  }
  const px = M.routeLength(route);
  const km = map.scale ? px * map.scale.kmPerPx : null;
  return {
    result: {
      length: M.lengthInWords(px, map.scale),
      ...(km !== null ? { km: Math.round(km * 10) / 10, travel: speedsOf(world).map((s) => ({ way: s.name, takes: M.travelInWords(km, s.kmPerDay) })) } : { note: 'The map has no scale, so this is in the picture’s pixels. The person sets it by measuring something whose length they know, or worlds_update_map sets it.' }),
      asTheCrowFlies: true,
    },
    summary: `Measured${between} on ${map.name}`,
  };
}

export async function runMapTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_list_maps':
      return listMaps(args);
    case 'worlds_get_map':
      return getMap(args);
    case 'worlds_add_pin':
      return addPin(personId, args, by);
    case 'worlds_add_region':
      return addRegion(personId, args, by);
    case 'worlds_add_label':
      return addLabel(personId, args, by);
    case 'worlds_change_map_item':
      return changeItem(personId, args, by);
    case 'worlds_remove_map_item':
      return removeItem(personId, args, by);
    case 'worlds_update_map':
      return updateMap(personId, args, by);
    case 'worlds_measure':
      return measure(args);
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
