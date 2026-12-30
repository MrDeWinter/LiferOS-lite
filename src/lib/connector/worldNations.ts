import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import { canEditWorld, propertiesOf, type World } from '../worlds/model';
import * as N from '../worlds/nations';
import { cardById, cardsOf, changeMap, mapById, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Nations and provinces for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 17): a map's
 * nations with their provinces, capitals, colours as drawn, rulers (from their cards), neighbours and borders;
 * a region made a nation or a province (or a new one drawn from corners, sharing its neighbours' borders); changed;
 * a border given a style; the political look switched on or off.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const NATION_TOOLS = new Set(['worlds_list_nations', 'worlds_make_nation', 'worlds_change_nation', 'worlds_set_border', 'worlds_set_political_colours']);

function mapFor(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world };
}

const regionName = (g: M.MapRegion) => (g.cardId ? cardById(g.cardId)?.name : undefined) ?? g.label?.text ?? '';
const pinName = (p: M.MapPin) => (p.cardId ? cardById(p.cardId)?.name : undefined) ?? p.name ?? '';

function regionNamed(map: M.WorldMap, given: unknown, what = 'region'): M.MapRegion {
  const g = clean(given, 120);
  const r = map.regions.find((x) => x.id === g) ?? map.regions.find((x) => regionName(x).toLowerCase() === g.toLowerCase());
  if (!r) throw new Refused(`${map.name} has no ${what} “${g}”. worlds_list_nations lists its nations and provinces; worlds_get_map its regions.`);
  return r;
}
function pinNamed(map: M.WorldMap, given: unknown): M.MapPin {
  const g = clean(given, 120);
  const p = map.pins.find((x) => x.id === g) ?? map.pins.find((x) => pinName(x).toLowerCase() === g.toLowerCase());
  if (!p) throw new Refused(`${map.name} has no pin “${g}”. A capital is a pin on the map: worlds_add_pin puts one there.`);
  return p;
}
function styleNamed(given: unknown): M.BorderStyle | null {
  const g = clean(given, 40).toLowerCase();
  if (!g || g === 'usual' || g === 'as usual' || g === 'default') return null;
  const s = N.BORDER_STYLES.find((b) => b.id === g || b.name.toLowerCase() === g || b.name.toLowerCase().startsWith(g));
  if (!s) throw new Refused(`“${clean(given, 40)}” isn’t a kind of border. Kinds: ${N.BORDER_STYLES.map((b) => `${b.name} (${b.says.toLowerCase()})`).join(', ')}, or usual.`);
  return s.id;
}
const hexOf = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : undefined);

function describe(map: M.WorldMap, world: World) {
  const drawn = new Map(N.regionsAsDrawn(map).map((g) => [g.id, g.fill]));
  const byId = new Map(map.regions.map((g) => [g.id, g]));
  const name = (id: string) => (byId.get(id) ? regionName(byId.get(id)!) || id : id);
  const one = (g: M.MapRegion) => {
    const card = g.cardId ? cardById(g.cardId) : undefined;
    const ruler = N.rulerOf(card, card ? propertiesOf(world.types, card.typeId) : [], (id) => cardById(id)?.name);
    const capital = g.realm?.capital ? map.pins.find((p) => p.id === g.realm!.capital) : undefined;
    return {
      id: g.id,
      name: regionName(g) || null,
      ...(card ? { card: card.name } : {}),
      ...(capital ? { capital: pinName(capital) } : {}),
      colour: drawn.get(g.id),
      ...(ruler ? { [ruler.label.toLowerCase()]: ruler.value } : {}),
      neighbours: N.neighboursOf(map, g.id).map(name),
      ...(() => {
        const styled = N.neighboursOf(map, g.id).map((id) => ({ with: name(id), style: N.borderBetween(map, g.id, id) })).filter((b) => b.style);
        return styled.length ? { borders: styled.map((b) => ({ with: b.with, style: N.borderStyleOf(b.style!).name })) } : {};
      })(),
    };
  };
  const nations = map.regions.filter(N.isNation).map((g) => ({ ...one(g), provinces: N.provincesOf(map, g.id).map(one) }));
  const loose = map.regions.filter((g) => N.isProvince(g) && !N.nationOfRegion(map, g.id)).map(one);
  return { nations, ...(loose.length ? { provincesWithoutANation: loose } : {}) };
}

async function setRealm(map: M.WorldMap, id: string, args: Args, by: string, made: boolean): Promise<M.MapRegion> {
  const level = args.level === undefined ? undefined : args.level === 'province' ? 'province' : args.level === 'nation' ? 'nation' : args.level === 'none' ? null : (() => { throw new Refused('level is nation, province or none.'); })();
  const capital = args.capital !== undefined ? (clean(args.capital, 120) ? pinNamed(map, args.capital).id : null) : undefined;
  const within = args.within !== undefined ? (clean(args.within, 120) ? regionNamed(map, args.within, 'nation') : null) : undefined;
  if (within && !N.isNation(within)) throw new Refused(`${regionName(within) || within.id} isn’t a nation. Make it one first (worlds_make_nation).`);
  const color = hexOf(args.color);
  const name = args.name !== undefined ? clean(args.name, M.MAP_LIMITS.text) : undefined;
  await changeMap(
    map.id,
    (m) => ({
      ...m,
      regions: m.regions.map((g) => {
        if (g.id !== id) return g;
        let next: M.MapRegion = { ...g };
        if (level === null) {
          const { realm: _r, ...rest } = next;
          next = rest;
        } else if (level || made) {
          const lv = level ?? g.realm?.level ?? 'nation';
          next.realm = { level: lv, ...(g.realm?.capital ? { capital: g.realm.capital } : {}), ...(lv === 'province' && g.realm?.within ? { within: g.realm.within } : {}), ...(lv === 'nation' && g.realm?.coast ? { coast: true as const } : {}) };
        }
        // Its coast drawn as a line.
        if (next.realm?.level === 'nation' && typeof args.coastLine === 'boolean') {
          const { coast: _c, ...realm } = next.realm;
          next.realm = args.coastLine ? { ...realm, coast: true } : realm;
        }
        if (next.realm && capital !== undefined) {
          const { capital: _c, ...realm } = next.realm;
          next.realm = capital ? { ...realm, capital } : realm;
        }
        if (next.realm?.level === 'province' && within !== undefined) {
          const { within: _w, ...realm } = next.realm;
          next.realm = within ? { ...realm, within: within.id } : realm;
        }
        if (color) next.fill = color;
        const words = name || regionName(next);
        if (name !== undefined && !name) {
          const { label: _l, ...rest } = next;
          next = rest;
        } else if (words && (args.nameAcross === true || (name && !next.label) || (made && !next.label && next.realm?.level === 'nation'))) next.label = N.nameAcross(m, next, words);
        else if (name && next.label) next.label = { ...next.label, text: name };
        return next;
      }),
    }),
    { by },
  );
  return mapById(map.id)!.regions.find((g) => g.id === id)!;
}

export async function runNationTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  const edit = tool !== 'worlds_list_nations';
  const { map, world } = mapFor(args.mapId, personId, edit);
  switch (tool) {
    case 'worlds_list_nations':
      return {
        result: {
          map: map.name,
          ...describe(map, world),
          politicalColours: map.carto?.political ? N.POLITICAL_PALETTES.find((p) => p.id === map.carto!.political!.palette)?.name : 'off',
          kindsOfBorder: N.BORDER_STYLES.map((b) => `${b.name}: ${b.says.toLowerCase()}`),
          note: 'Neighbours share a border (or are drawn edge to edge). A border is drawn only where two regions share their edge; a nation’s coast is drawn only when it has coastLine. A province is in the nation round its middle unless it was given one.',
        },
        summary: `Read the nations of ${map.name}`,
      };
    case 'worlds_make_nation': {
      let id: string;
      if (args.region !== undefined) id = regionNamed(map, args.region).id;
      else {
        const corners = Array.isArray(args.corners) ? args.corners : [];
        const pts = corners.map((c) => (Array.isArray(c) && c.length === 2 && typeof c[0] === 'number' && typeof c[1] === 'number' ? { x: Math.min(map.picture.width, Math.max(0, c[0])), y: Math.min(map.picture.height, Math.max(0, c[1])) } : null));
        if (pts.length < 3 || pts.some((p) => !p)) throw new Refused('Give a region (its name or id) to make a nation, or corners: at least three [x, y] in the picture’s pixels, in order round its edge.');
        id = M.mapId('region');
        const card = args.card ? cardsOf(world.id).find((c) => c.id === clean(args.card, 80) || c.name.toLowerCase() === clean(args.card, 120).toLowerCase()) : undefined;
        if (args.card && !card) throw new Refused(`There’s no card “${clean(args.card, 120)}” in ${world.name}.`);
        const radius = Math.max(map.picture.width, map.picture.height) * 0.004;
        await changeMap(
          map.id,
          (m) => {
            const layerId = m.layers[0]!.id;
            // A corner near a neighbour's corner becomes it; near its edge goes onto that edge, so they share it.
            let next = m;
            const steps: M.RingStep[] = [];
            for (const p of pts as M.XY[]) {
              const snap = M.snapTarget(next, layerId, p, radius);
              if (snap?.kind === 'point') steps.push({ pointId: snap.pointId });
              else if (snap?.kind === 'edge') {
                const done = M.insertOnEdge(next, snap.a, snap.b, snap.at);
                next = done.map;
                steps.push({ pointId: done.pointId });
              } else steps.push({ at: p });
            }
            const made = M.addRegion(next, { id, layerId, steps, ...(card ? { cardId: card.id } : {}) }).map;
            return made;
          },
          { by },
        );
      }
      const g = await setRealm(mapById(map.id)!, id, { ...args, level: args.level ?? 'nation' }, by, true);
      const after = mapById(map.id)!;
      return {
        result: { id, level: g.realm?.level, name: regionName(g) || null, ...(g.realm?.level === 'province' ? { nation: N.nationOfRegion(after, id) ? regionName(N.nationOfRegion(after, id)!) : null } : {}), neighbours: N.neighboursOf(after, id).map((x) => regionName(after.regions.find((r) => r.id === x)!) || x), sharedCorners: M.sharedCorners(after, id).size },
        summary: `Made ${regionName(g) || 'a region'} ${g.realm?.level === 'province' ? 'a province' : 'a nation'} on ${map.name}`,
      };
    }
    case 'worlds_change_nation': {
      const r = regionNamed(map, args.region);
      if (!r.realm && args.level === undefined) throw new Refused(`${regionName(r) || r.id} isn’t a nation or a province yet: worlds_make_nation makes it one.`);
      const g = await setRealm(map, r.id, args, by, false);
      return { result: { id: g.id, level: g.realm?.level ?? 'none', name: regionName(g) || null, capital: g.realm?.capital ? pinName(map.pins.find((p) => p.id === g.realm!.capital)!) : null }, summary: `Changed ${regionName(g) || 'a region'} on ${map.name}` };
    }
    case 'worlds_set_border': {
      const between = Array.isArray(args.between) ? args.between : [];
      if (between.length !== 2) throw new Refused('between is the two regions (names or ids) the border runs between.');
      const a = regionNamed(map, between[0]);
      const b = regionNamed(map, between[1]);
      if (a.id === b.id) throw new Refused('A border runs between two different regions.');
      const style = styleNamed(args.style);
      if (!N.neighboursOf(map, a.id).includes(b.id)) throw new Refused(`${regionName(a) || a.id} and ${regionName(b) || b.id} aren’t neighbours: a border is drawn only between regions that share their edge.`);
      await changeMap(map.id, (m) => N.setBorder(m, a.id, b.id, style), { by });
      return { result: { between: [regionName(a), regionName(b)], style: style ? N.borderStyleOf(style).name : 'as usual' }, summary: `Set the border between ${regionName(a)} and ${regionName(b)}` };
    }
    case 'worlds_set_political_colours': {
      const on = args.on !== false;
      const g = clean(args.palette, 40).toLowerCase();
      const palette = g ? N.POLITICAL_PALETTES.find((p) => p.id === g || p.name.toLowerCase() === g || p.name.toLowerCase().includes(g)) : N.POLITICAL_PALETTES.find((p) => p.id === map.carto?.political?.palette) ?? N.POLITICAL_PALETTES[0];
      if (!palette) throw new Refused(`“${g}” isn’t one of the political colours. They are ${N.POLITICAL_PALETTES.map((p) => p.name).join(', ')}.`);
      await changeMap(
        map.id,
        (m) => {
          const carto: M.MapCartography = { ...(m.carto ?? { style: 'plain', frame: 'none' }) };
          if (on) carto.political = { palette: palette.id };
          else delete carto.political;
          return { ...m, carto };
        },
        { by },
      );
      return { result: { politicalColours: on ? palette.name : 'off', nations: map.regions.filter(N.isNation).length }, summary: `${on ? 'Switched on' : 'Switched off'} the political colours of ${map.name}` };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
