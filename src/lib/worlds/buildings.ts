import { storeyName } from './floor';

/**
 * A building's storeys kept together wherever maps are listed (the sidebar, the Maps tab, a published site): each
 * storey is its own map (`WorldMap.floor`), and a building with two or more of them shows as one entry with its
 * floors under it. Pure, and shaped loosely so the site's maps (`SnapMap.floor`) group the same way.
 */

export interface StoreyLike {
  id: string;
  name: string;
  floor?: { building: string; storey: number } | null;
}

export interface BuildingGroup<T extends StoreyLike> {
  kind: 'building';
  /** The building's id (its storeys share it). */
  id: string;
  name: string;
  /** Lowest first. */
  storeys: T[];
  /** The storey it opens on: the ground floor, else the lowest. */
  entry: T;
}

export type MapEntry<T extends StoreyLike> = { kind: 'map'; map: T } | BuildingGroup<T>;

const prefixOf = (name: string) => {
  const at = name.lastIndexOf(': ');
  return at > 0 ? name.slice(0, at) : null;
};

/** The name its storeys share before ": Ground floor" (the most common one), else the entry storey's own name. */
export function buildingName<T extends StoreyLike>(storeys: T[]): string {
  const counts = new Map<string, number>();
  for (const s of storeys) {
    const p = prefixOf(s.name);
    if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  const entry = storeys.find((s) => s.floor?.storey === 0) ?? storeys[0];
  return entry?.name ?? 'A building';
}

/** A storey's name under its building: what follows the building's name, else its own name, else the storey's. */
export function storeyLabel(map: StoreyLike, building: string): string {
  if (map.name.startsWith(`${building}: `)) return map.name.slice(building.length + 2) || storeyName(map.floor?.storey ?? 0);
  return map.name || storeyName(map.floor?.storey ?? 0);
}

/**
 * Maps in their order with each building's storeys gathered where its first storey was; a building with a single
 * storey stays a plain map.
 */
export function groupBuildings<T extends StoreyLike>(maps: T[]): MapEntry<T>[] {
  const byBuilding = new Map<string, T[]>();
  for (const m of maps) {
    if (!m.floor?.building) continue;
    const list = byBuilding.get(m.floor.building) ?? [];
    list.push(m);
    byBuilding.set(m.floor.building, list);
  }
  const out: MapEntry<T>[] = [];
  const done = new Set<string>();
  for (const m of maps) {
    const id = m.floor?.building;
    const storeys = id ? byBuilding.get(id) : undefined;
    if (!id || !storeys || storeys.length < 2) {
      out.push({ kind: 'map', map: m });
      continue;
    }
    if (done.has(id)) continue;
    done.add(id);
    const sorted = [...storeys].sort((a, b) => a.floor!.storey - b.floor!.storey);
    out.push({ kind: 'building', id, name: buildingName(sorted), storeys: sorted, entry: sorted.find((s) => s.floor!.storey === 0) ?? sorted[0]! });
  }
  return out;
}

/** The building a map is a storey of, when it has two or more storeys among `maps`. */
export function buildingOf<T extends StoreyLike>(maps: T[], mapId: string): BuildingGroup<T> | undefined {
  const map = maps.find((m) => m.id === mapId);
  if (!map?.floor?.building) return undefined;
  const g = groupBuildings(maps.filter((m) => m.floor?.building === map.floor!.building));
  return g[0]?.kind === 'building' ? g[0] : undefined;
}
