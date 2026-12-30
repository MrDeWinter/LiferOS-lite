import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import { ASSET_GROUPS, ASSETS_BY_ID, assetById, assetNamed, findAssets, type AssetGroup, ASSET_SETS, type AssetSet } from '../worlds/mapAssets';
import { canEditWorld, type World } from '../worlds/model';
import { insidePolygon } from '../worlds/paint';
import { cardById, cardsOf, changeMap, mapById, mapsOf, putWorldFile, worldById, worldsState } from '../worlds/store';
import { addOwnSvg, cleanSvgAsset } from '../worlds/ownAssets';
import { Refused, clean } from './shared';
import * as I from '../worlds/inside';
import { cleanUrl, urlProblem } from '../worlds/inside';

/**
 * Decorating maps for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 10): LiferOS's own assets
 * found by name, put on a map one at a time or scattered over an area, changed and taken off; a label bent or set to
 * follow a path; and the map maker's furniture (style, frame, title, compass, scale bar, legend, grid). Everything goes
 * through the store's changeMap, from the map as it is now, marked as the agent's.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const DECOR_TOOLS = new Set(['worlds_list_assets', 'worlds_add_decorations', 'worlds_change_decorations', 'worlds_remove_decorations', 'worlds_shape_label', 'worlds_set_cartography', 'worlds_get_inside', 'worlds_put_inside', 'worlds_take_out', 'worlds_add_own_asset', 'worlds_set_lock']);

function mapOf(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world };
}

const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const r2 = (x: number) => Math.round(x * 100) / 100;

/** An asset an agent named: one of the world's own by its id or name, else one of LiferOS's. */
function assetFrom(given: unknown, world?: World) {
  const g = clean(given, 60);
  const own = world?.assets?.find((a) => a.id === g || a.name.toLowerCase() === g.toLowerCase());
  if (own) return { id: own.id, name: own.name };
  const a = g ? assetNamed(g) : undefined;
  if (!a || (a.own && !world?.assets?.some((x) => x.id === a.id))) throw new Refused(`“${g}” isn’t one of LiferOS’s assets or the world’s own. worlds_list_assets lists them.`);
  return a;
}

/** A placed asset's name, card and the map it leads into, from an agent: empty takes one away. */
function linksFrom(args: Args, world: World, map: M.WorldMap): Partial<Pick<M.MapDecoration, 'name' | 'cardId' | 'mapId' | 'url'>> & { clear: ('name' | 'cardId' | 'mapId' | 'url')[] } {
  const out: Partial<Pick<M.MapDecoration, 'name' | 'cardId' | 'mapId' | 'url'>> & { clear: ('name' | 'cardId' | 'mapId' | 'url')[] } = { clear: [] };
  if (args.url !== undefined) {
    const u = clean(args.url, 600);
    if (!u) out.clear.push('url');
    else {
      const ok = cleanUrl(u);
      if (!ok) throw new Refused(urlProblem(u) ?? 'That isn’t a website’s address.');
      out.url = ok;
    }
  }
  if (args.name !== undefined) {
    const n = clean(args.name, M.MAP_LIMITS.text);
    if (n) out.name = n;
    else out.clear.push('name');
  }
  if (args.card !== undefined) {
    const g = clean(args.card, 120);
    if (!g) out.clear.push('cardId');
    else {
      const c = cardById(g) ?? cardsOf(world.id).find((x) => x.name.toLowerCase() === g.toLowerCase());
      if (!c || c.worldId !== world.id) throw new Refused(`There’s no card “${g}” in ${world.name}.`);
      out.cardId = c.id;
    }
  }
  if (args.leadsInto !== undefined) {
    const g = clean(args.leadsInto, 120);
    if (!g) out.clear.push('mapId');
    else {
      const m = mapsOf(world.id).find((x) => x.id === g || x.name.toLowerCase() === g.toLowerCase());
      if (!m || m.id === map.id) throw new Refused(`${world.name} has no other map “${g}”. worlds_list_maps lists them (worlds_make_painted_map, worlds_make_space_map or worlds_generate_city make new ones).`);
      out.mapId = m.id;
    }
  }
  return out;
}
const withLinks = (d: M.MapDecoration, l: ReturnType<typeof linksFrom>): M.MapDecoration => {
  const next: M.MapDecoration = { ...d, ...(l.name ? { name: l.name } : {}), ...(l.cardId ? { cardId: l.cardId } : {}), ...(l.mapId ? { mapId: l.mapId } : {}), ...(l.url ? { url: l.url } : {}) };
  for (const k of l.clear) delete next[k];
  return next;
};

function spotFrom(v: unknown): M.Spot | undefined {
  const g = clean(v, 20).toLowerCase().replace(/\s+/g, '-');
  return (M.SPOTS as readonly string[]).includes(g) ? (g as M.Spot) : undefined;
}

export async function runDecorTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_add_own_asset': {
      // An SVG the agent wrote, as the world's own asset, cleaned as the person's are.
      if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
      const name = clean(args.name, 60);
      if (!name) throw new Refused('Give the asset a name.');
      if (typeof args.svg !== 'string' || !args.svg.trim()) throw new Refused('svg is the SVG’s own text, starting with <svg.');
      const g = clean(args.group, 30).toLowerCase();
      const group = (ASSET_GROUPS.find((x) => x.id === g || x.name.toLowerCase() === g)?.id ?? 'own') as AssetGroup;
      try {
        const a = await addOwnSvg(world.id, { name, svg: args.svg.slice(0, 400_000), group, ...(typeof args.words === 'string' ? { words: clean(args.words, 200) } : {}) });
        void by;
        return { result: { id: a.id, name: a.name, group: ASSET_GROUPS.find((x) => x.id === a.group)?.name, size: [a.width, a.height], note: 'Use its id or name with worlds_add_decorations or as a pin’s look.' }, summary: `Brought ${a.name} into ${world.name}` };
      } catch (e) {
        throw new Refused(e instanceof Error ? e.message : String(e));
      }
    }
    case 'worlds_list_assets': {
      const g = clean(args.group, 30).toLowerCase();
      const group = ASSET_GROUPS.find((x) => x.id === g || x.name.toLowerCase() === g)?.id as AssetGroup | undefined;
      const gn = clean(args.genre, 30).toLowerCase();
      const set = (ASSET_SETS.find((x) => x.id === gn || x.name.toLowerCase().startsWith(gn))?.id ?? (gn === 'contemporary' ? 'modern' : gn === 'historical' ? 'medieval' : gn === 'science fiction' ? 'scifi' : /war/.test(gn) ? 'wartime' : null)) as AssetSet | null;
      const list = findAssets(clean(args.search, 60), group ?? null, gn ? set : null, !!gn && !!set).filter((a) => !a.own);
      // The world's own, when a world is given: the person brings them in, agents use them.
      const world = args.worldId !== undefined ? worldById(clean(args.worldId, 80)) : undefined;
      const q = clean(args.search, 60).toLowerCase();
      const own = (world?.assets ?? []).filter((a) => (!group || group === 'own') && (!q || a.name.toLowerCase().includes(q) || (a.words ?? '').includes(q)));
      return {
        result: {
          ...(world ? { theWorldsOwn: own.map((a) => ({ id: a.id, name: a.name })) } : {}),
          assets: (group === 'own' ? [] : list).map((a) => ({ id: a.id, name: a.name, group: ASSET_GROUPS.find((x) => x.id === a.group)?.name, ...(a.sets ? { genres: a.sets.map((s) => ASSET_SETS.find((x) => x.id === s)?.name) } : {}) })),
          groups: ASSET_GROUPS.map((x) => x.name),
          genres: ASSET_SETS.map((x) => x.name),
          ...(world ? {} : { note: 'Give worldId to list the world’s own assets too (pictures the person brought in).' }),
        },
        summary: `Listed ${list.length + own.length} map assets`,
      };
    }
    case 'worlds_add_decorations': {
      const { map, world } = mapOf(args.mapId, personId, true);
      const asset = assetFrom(args.asset, world);
      const links = linksFrom(args, world, map);
      const size = n(args.size, 4, Math.max(map.picture.width, map.picture.height)) ?? Math.round(Math.min(map.picture.width, map.picture.height) / 18);
      const layerId = map.layers.find((l) => l.id === args.layerId || l.name.toLowerCase() === clean(args.layer, 60).toLowerCase())?.id ?? map.layers[map.layers.length - 1]!.id;
      const base = { layerId, asset: asset.id, ...(colour(args.ink) ? { ink: colour(args.ink) } : {}), ...(colour(args.color) ? { fill: colour(args.color) } : {}), opacity: n(args.opacity, 0.1, 1) ?? 1 };
      const made: M.MapDecoration[] = [];
      const area = Array.isArray(args.area) ? (args.area as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') : [];
      if (area.length >= 3) {
        // Scattered over an area: as many as asked, apart from each other, sizes and turns a little varied.
        const count = Math.round(n(args.count, 1, 400) ?? 12);
        const xs = area.map((p) => p[0]);
        const ys = area.map((p) => p[1]);
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        for (let tries = 0; made.length < count && tries < count * 60; tries += 1) {
          const x = x0 + Math.random() * (x1 - x0);
          const y = y0 + Math.random() * (y1 - y0);
          if (!insidePolygon(area, x, y) || made.some((d) => Math.hypot(d.x - x, d.y - y) < size * 0.55)) continue;
          made.push({ ...base, id: M.mapId('deco'), x: r2(x), y: r2(y), size: r2(size * (0.8 + Math.random() * 0.4)), rotation: Math.round((Math.random() - 0.5) * 16), ...(Math.random() < 0.4 ? { flip: true } : {}) });
        }
      } else {
        if (typeof args.x !== 'number' || typeof args.y !== 'number') throw new Refused('Give x and y (the picture’s pixels) for one, or an area (corners as [x, y]) with a count to scatter many.');
        made.push(withLinks({ ...base, id: M.mapId('deco'), x: r2(args.x), y: r2(args.y), size: r2(size), rotation: Math.round(n(args.rotation, -180, 180) ?? 0), ...(args.flip === true ? { flip: true } : {}) }, links));
      }
      if ((map.decorations?.length ?? 0) + made.length > M.MAP_LIMITS.decorations) throw new Refused(`A map keeps ${M.MAP_LIMITS.decorations} decorations at most.`);
      await changeMap(map.id, (m) => ({ ...m, decorations: [...(m.decorations ?? []), ...made] }), { by });
      return { result: { added: made.length, ids: made.map((d) => d.id) }, summary: `Put ${made.length} ${made.length === 1 ? asset.name.toLowerCase() : `× ${asset.name.toLowerCase()}`} on ${map.name}` };
    }
    case 'worlds_change_decorations': {
      const { map, world } = mapOf(args.mapId, personId, true);
      const links = linksFrom(args, world, map);
      const ids = new Set((Array.isArray(args.decorationIds) ? args.decorationIds : [args.decorationId]).map((x) => clean(x, 80)).filter(Boolean));
      const found = (map.decorations ?? []).filter((d) => ids.has(d.id));
      if (!found.length) throw new Refused('None of those decorations is on this map. worlds_get_map lists them.');
      const asset = args.asset !== undefined ? assetFrom(args.asset, world) : undefined;
      await changeMap(
        map.id,
        (m) => ({
          ...m,
          decorations: (m.decorations ?? []).map((d) => {
            if (!ids.has(d.id)) return d;
            return withLinks({
              ...d,
              ...(asset ? { asset: asset.id } : {}),
              ...(typeof args.x === 'number' ? { x: r2(args.x) } : {}),
              ...(typeof args.y === 'number' ? { y: r2(args.y) } : {}),
              ...(typeof args.dx === 'number' ? { x: r2(d.x + args.dx) } : {}),
              ...(typeof args.dy === 'number' ? { y: r2(d.y + args.dy) } : {}),
              ...(n(args.size, 4, 20000) ? { size: r2(n(args.size, 4, 20000)!) } : {}),
              ...(n(args.rotation, -180, 180) !== undefined ? { rotation: Math.round(n(args.rotation, -180, 180)!) } : {}),
              ...(typeof args.flip === 'boolean' ? { flip: args.flip || undefined } : {}),
              ...(colour(args.ink) ? { ink: colour(args.ink) } : {}),
              ...(colour(args.color) ? { fill: colour(args.color) } : {}),
              ...(n(args.opacity, 0.1, 1) !== undefined ? { opacity: n(args.opacity, 0.1, 1)! } : {}),
            }, links);
          }),
        }),
        { by },
      );
      return { result: { changed: found.length }, summary: `Changed ${found.length} decoration${found.length === 1 ? '' : 's'} on ${map.name}` };
    }
    case 'worlds_remove_decorations': {
      const { map, world } = mapOf(args.mapId, personId, true);
      const ids = new Set((Array.isArray(args.decorationIds) ? args.decorationIds : [args.decorationId]).map((x) => clean(x, 80)).filter(Boolean));
      const asset = args.asset !== undefined ? assetFrom(args.asset, world) : undefined;
      const gone = (map.decorations ?? []).filter((d) => ids.has(d.id) || (asset && d.asset === asset.id));
      if (!gone.length) throw new Refused('None of those decorations is on this map.');
      const out = new Set(gone.map((d) => d.id));
      await changeMap(map.id, (m) => ({ ...m, decorations: (m.decorations ?? []).filter((d) => !out.has(d.id)) }), { by });
      return { result: { removed: gone.length }, summary: `Took ${gone.length} decoration${gone.length === 1 ? '' : 's'} off ${map.name}` };
    }
    case 'worlds_shape_label': {
      const { map } = mapOf(args.mapId, personId, true);
      const id = clean(args.labelId, 80);
      const label = map.labels.find((l) => l.id === id);
      if (!label) throw new Refused('There’s no label with that id on this map. worlds_get_map lists them.');
      const path = Array.isArray(args.path) ? (args.path as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number').slice(0, 200) : [];
      await changeMap(
        map.id,
        (m) => ({
          ...m,
          labels: m.labels.map((l) => {
            if (l.id !== id) return l;
            const { curve: _c, path: _p, ...rest } = l;
            const style = n(args.spacing, 0, 1.5) !== undefined ? (({ spaced: _s, ...st }) => ({ ...st, spacing: n(args.spacing, 0, 1.5)! }))(l.style) : l.style;
            if (args.straight === true) return { ...rest, style };
            if (path.length >= 2) return { ...rest, style, path: path.map(([x, y]) => ({ x: r2(x), y: r2(y) })) };
            const bend = n(args.bend, -100, 100);
            if (bend !== undefined) return bend ? { ...rest, style, curve: Math.round(bend) } : { ...rest, style };
            return { ...l, style };
          }),
        }),
        { by },
      );
      return { result: { labelId: id }, summary: `Shaped the label “${label.text}” on ${map.name}` };
    }
    case 'worlds_set_cartography': {
      const { map } = mapOf(args.mapId, personId, true);
      const was: M.MapCartography = map.carto ?? { style: 'plain', frame: 'none' };
      const next: Record<string, unknown> = { ...was };
      const pick = <T extends string>(v: unknown, list: readonly { id: T; name: string }[]) => {
        const g = clean(v, 40).toLowerCase();
        return list.find((x) => x.id === g || x.name.toLowerCase() === g || x.name.toLowerCase().startsWith(g))?.id;
      };
      if (args.style !== undefined) next.style = pick(args.style, M.CARTO_STYLES) ?? was.style;
      if (args.frame !== undefined) next.frame = pick(args.frame, M.FRAME_STYLES) ?? was.frame;
      if (colour(args.ink)) next.frameColor = colour(args.ink);
      const part = (key: 'title' | 'compass' | 'scaleBar' | 'legend' | 'grid', make: (o: Record<string, unknown>, old: Record<string, unknown>) => Record<string, unknown>) => {
        const v = args[key];
        if (v === undefined) return;
        if (v === false || v === null) delete next[key];
        else next[key] = make(v && typeof v === 'object' ? (v as Record<string, unknown>) : {}, (was[key] as unknown as Record<string, unknown>) ?? {});
      };
      part('title', (o, old) => ({ ...old, ...(typeof o.text === 'string' ? { text: clean(o.text, 120) } : {}), look: pick(o.look, M.TITLE_LOOKS) ?? old.look ?? 'banner', spot: spotFrom(o.spot) ?? old.spot ?? 'top', size: n(o.size, 0.4, 3) ?? old.size ?? 1 }));
      part('compass', (o, old) => {
        const g = clean(o.style, 30).toLowerCase().replace(/^compass\s*/, '');
        const named: Record<string, string> = { simple: 'compass-simple', star: 'compass-star', rose: 'compass-star', ornate: 'compass-ornate', modern: 'compass-modern', scifi: 'compass-scifi', 'sci-fi': 'compass-scifi', stars: 'compass-scifi' };
        const asset = named[g] ?? (ASSETS_BY_ID.get(g)?.id.startsWith('compass') ? g : undefined);
        return { ...old, asset: asset ?? old.asset ?? 'compass-star', spot: spotFrom(o.spot) ?? old.spot ?? 'top-right', size: n(o.size, 0.4, 3) ?? old.size ?? 1 };
      });
      part('scaleBar', (o, old) => ({ spot: spotFrom(o.spot) ?? old.spot ?? 'bottom-left' }));
      part('legend', (o, old) => ({ ...old, spot: spotFrom(o.spot) ?? old.spot ?? 'bottom-right', ...(typeof o.heading === 'string' ? { heading: clean(o.heading, 60) } : {}) }));
      part('grid', (o, old) => ({ kind: o.kind === 'hex' ? 'hex' : o.kind === 'square' ? 'square' : old.kind ?? 'square', size: n(o.size, 0.01, 1e6) ?? old.size ?? M.niceGrid(map), color: colour(o.color) ?? old.color ?? '#3b3428', opacity: n(o.opacity, 0.05, 1) ?? old.opacity ?? 0.35 }));
      const carto = M.cleanCarto(next);
      await changeMap(map.id, (m) => {
        const { carto: _was, ...rest } = m;
        return carto ? { ...rest, carto } : (rest as M.WorldMap);
      }, { by });
      return { result: { carto: carto ?? null, ...(carto?.scaleBar && !map.scale ? { note: 'The scale bar shows once the map has a scale (worlds_update_map).' } : {}) }, summary: `Set the map maker’s furniture on ${map.name}` };
    }
    case 'worlds_get_inside': {
      const { map, world } = mapOf(args.mapId, personId, false);
      const d = (map.decorations ?? []).find((x) => x.id === clean(args.decorationId, 80));
      if (!d) throw new Refused('That placed asset isn’t on this map. worlds_get_map (or worlds_get_floor_plan) lists them.');
      const card = (id?: string) => (id ? cardById(id)?.name ?? null : null);
      return {
        result: {
          what: d.name || card(d.cardId) || assetName(map, d.asset),
          canHold: !!assetById(d.asset)?.indoor?.storage,
          inside: (d.inside ?? []).map((t) => ({ id: t.id, kind: I.INSIDE_KINDS.find((k) => k.id === t.kind)!.name, title: t.title, ...(t.text ? { text: t.text } : {}), ...(t.cardId ? { card: card(t.cardId) } : {}), ...(t.picture ? { picture: true } : {}), readers: I.SHOW_TO_READERS.find((s) => s.id === t.show)!.name })),
          ...(d.lock ? { locked: true, ...(d.lock.hint ? { hint: d.lock.hint } : {}), ...(d.lock.keyCardId ? { key: card(d.lock.keyCardId) } : {}) } : {}),
          ...(d.url ? { url: d.url } : {}),
          note: `${world.name}’s readers see what’s shown, a blurred thing once they open it, and nothing that’s hidden. A locked one opens on a published site with its word (worlds_set_lock sets it; it is never read back).`,
        },
        summary: `Read what’s inside on ${map.name}`,
      };
    }
    case 'worlds_put_inside': {
      const { map, world } = mapOf(args.mapId, personId, true);
      const id = clean(args.decorationId, 80);
      const d = (map.decorations ?? []).find((x) => x.id === id);
      if (!d) throw new Refused('That placed asset isn’t on this map.');
      if ((d.inside?.length ?? 0) >= I.INSIDE_LIMITS.things) throw new Refused(`It holds ${I.INSIDE_LIMITS.things} things at most.`);
      const kindG = clean(args.kind, 20).toLowerCase();
      const kind = I.INSIDE_KINDS.find((k) => k.id === kindG || k.name.toLowerCase().endsWith(kindG))?.id ?? 'note';
      const showG = clean(args.readers, 30).toLowerCase();
      const show = I.SHOW_TO_READERS.find((s) => s.id === showG || s.name.toLowerCase().startsWith(showG))?.id ?? 'shown';
      const cardG = clean(args.card, 120);
      const c = cardG ? cardById(cardG) ?? cardsOf(world.id).find((x) => x.name.toLowerCase() === cardG.toLowerCase()) : undefined;
      if (cardG && (!c || c.worldId !== world.id)) throw new Refused(`There’s no card “${cardG}” in ${world.name}.`);
      // A picture: an SVG the agent drew, made safe as the person's own assets are, kept as a world file.
      let picture: string | undefined;
      if (typeof args.pictureSvg === 'string' && args.pictureSvg.trim()) {
        let svg: string;
        try {
          svg = cleanSvgAsset(args.pictureSvg.slice(0, 400_000)).svg;
        } catch (e) {
          throw new Refused(e instanceof Error ? e.message : String(e));
        }
        picture = await putWorldFile(world.id, new Blob([svg], { type: 'image/svg+xml' }));
      }
      const thing = I.cleanInside([{ id: I.insideId(), kind, title: clean(args.title, I.INSIDE_LIMITS.title), text: typeof args.text === 'string' ? args.text.slice(0, I.INSIDE_LIMITS.text) : '', ...(c ? { cardId: c.id } : {}), ...(picture ? { picture } : {}), show }])[0];
      if (!thing) throw new Refused('Give it a title, words or a card.');
      await changeMap(map.id, (m) => ({ ...m, decorations: (m.decorations ?? []).map((x) => (x.id === id ? { ...x, inside: [...(x.inside ?? []), thing] } : x)) }), { by });
      return { result: { id: thing.id, title: thing.title, readers: I.SHOW_TO_READERS.find((s) => s.id === thing.show)!.name }, summary: `Put ${thing.title} into ${d.name || assetName(map, d.asset)} on ${map.name}` };
    }
    case 'worlds_set_lock': {
      // A lock with its word. The word is never answered, here or in worlds_get_inside.
      const { map } = mapOf(args.mapId, personId, true);
      const id = clean(args.decorationId, 80);
      const d = (map.decorations ?? []).find((x) => x.id === id);
      if (!d) throw new Refused('That placed asset isn’t on this map.');
      if (args.unlock === true) {
        await changeMap(map.id, (m) => ({ ...m, decorations: (m.decorations ?? []).map((x) => (x.id === id ? (({ lock: _l, ...rest }) => rest as M.MapDecoration)(x) : x)) }), { by });
        return { result: { locked: false }, summary: `Took the lock off ${d.name || assetName(map, d.asset)}` };
      }
      const keyG = clean(args.keyCard, 120);
      const world = worldById(map.worldId)!;
      const key = keyG ? cardById(keyG) ?? cardsOf(world.id).find((x) => x.name.toLowerCase() === keyG.toLowerCase()) : undefined;
      if (keyG && (!key || key.worldId !== world.id)) throw new Refused(`There’s no card “${keyG}” in ${world.name}.`);
      const word = typeof args.word === 'string' ? args.word : d.lock?.word ?? '';
      const lock = I.cleanLock({ word, ...(args.hint !== undefined ? { hint: clean(args.hint, 200) } : d.lock?.hint ? { hint: d.lock.hint } : {}), ...(key ? { keyCardId: key.id } : d.lock?.keyCardId ? { keyCardId: d.lock.keyCardId } : {}) });
      if (!lock) throw new Refused('A lock needs its word: what a reader types to open it.');
      await changeMap(map.id, (m) => ({ ...m, decorations: (m.decorations ?? []).map((x) => (x.id === id ? { ...x, lock } : x)) }), { by });
      return { result: { locked: true, ...(lock.hint ? { hint: lock.hint } : {}), ...(key ? { key: key.name } : {}), note: 'The word is kept and never answered back.' }, summary: `Locked ${d.name || assetName(map, d.asset)} on ${map.name}` };
    }
    case 'worlds_take_out': {
      const { map } = mapOf(args.mapId, personId, true);
      const id = clean(args.decorationId, 80);
      const d = (map.decorations ?? []).find((x) => x.id === id);
      if (!d) throw new Refused('That placed asset isn’t on this map.');
      const g = clean(args.thing, 120).toLowerCase();
      const t = (d.inside ?? []).find((x) => x.id === g || x.title.toLowerCase() === g);
      if (!t) throw new Refused(`There’s no “${clean(args.thing, 120)}” inside it. worlds_get_inside lists what is.`);
      await changeMap(map.id, (m) => ({ ...m, decorations: (m.decorations ?? []).map((x) => {
        if (x.id !== id) return x;
        const rest = (x.inside ?? []).filter((y) => y.id !== t.id);
        const { inside: _i, ...others } = x;
        return rest.length ? { ...others, inside: rest } : others;
      }) }), { by });
      return { result: { took: t.title }, summary: `Took ${t.title} out of ${d.name || assetName(map, d.asset)}` };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}

/** An asset's name: LiferOS's, or the map's world's own. */
const assetName = (map: M.WorldMap, id: string) => ASSETS_BY_ID.get(id)?.name ?? worldById(map.worldId)?.assets?.find((a) => a.id === id)?.name ?? assetById(id)?.name ?? id;

/** What a map's decorations and furniture are, for worlds_get_map. */
export function decorSummary(map: M.WorldMap) {
  const counts = new Map<string, number>();
  for (const d of map.decorations ?? []) counts.set(d.asset, (counts.get(d.asset) ?? 0) + 1);
  return {
    decorations: (map.decorations ?? []).slice(0, 300).map((d) => ({ id: d.id, asset: assetName(map, d.asset), x: Math.round(d.x), y: Math.round(d.y), size: Math.round(d.size), ...(d.rotation ? { rotation: d.rotation } : {}), ...(d.name ? { name: d.name } : {}), ...(d.cardId ? { card: cardById(d.cardId)?.name ?? d.cardId } : {}), ...(d.mapId ? { leadsInto: mapById(d.mapId)?.name ?? d.mapId } : {}), ...(d.url ? { url: d.url } : {}), ...(d.inside?.length ? { holds: d.inside.length } : {}), ...(d.lock ? { locked: true } : {}) })),
    ...((map.decorations?.length ?? 0) > 300 ? { moreDecorations: map.decorations!.length - 300 } : {}),
    decorationsByAsset: Object.fromEntries([...counts].map(([id, c]) => [assetName(map, id), c])),
    cartography: map.carto ?? null,
  };
}
