import type { PersonId } from '../../types/crm';
import * as C from '../worlds/calendar';
import * as J from '../worlds/journeys';
import * as M from '../worlds/maps';
import { canEditWorld, cleanSpeeds, DEFAULT_SPEEDS, newId, TYPE_COLORS, type Card, type TypeColor, type World } from '../worlds/model';
import { lineKindOf } from '../worlds/paint';
import { eventName } from '../worlds/timelines';
import { cardById, cardsOf, changeJourney, journeyById, journeysOfWorld, mapById, mapsOf, saveJourney, timelinesOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * A world's journeys for AI apps (area `worlds`, part `journeys`; tools in tools/worlds.mjs, Stage 11): a card's way
 * across the world's maps, read with its lengths, times and what doesn't add up; a new journey; stops added, changed
 * and taken out. Places are named as the map shows them (a pin's or region's name), dates are written in the world's
 * calendar. Deleting a journey stays the person's.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const JOURNEY_TOOLS = new Set(['worlds_list_journeys', 'worlds_get_journey', 'worlds_create_journey', 'worlds_change_journey']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}

const calOf = (world: World) => (world.calendar ? C.cleanCalendar(world.calendar) : C.DEFAULT_CALENDAR);
const speedsOf = (world: World) => (world.travel ? cleanSpeeds(world.travel) : DEFAULT_SPEEDS);
const cardName = (id: string) => cardById(id)?.name;
const mapName = (id: string) => mapById(id)?.name;

function worldOf(id: unknown): World {
  ready();
  const world = worldById(clean(id, 80));
  if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  return world;
}

function journeyOf(id: unknown): { journey: J.Journey; world: World } {
  ready();
  const journey = journeyById(clean(id, 80));
  if (!journey) throw new Refused('There’s no journey with that id here. worlds_list_journeys lists a world’s.');
  const world = worldById(journey.worldId);
  if (!world) throw new Refused('That journey’s world isn’t here any more.');
  return { journey, world };
}

function mustEdit(world: World, personId: PersonId): void {
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its journeys can’t be changed.`);
}

function worldFor(world: World): J.JourneyWorld {
  const maps = mapsOf(world.id);
  return { maps, mapsById: new Map(maps.map((m) => [m.id, m])), cardName, timelinesById: new Map(timelinesOf(world.id).map((t) => [t.id, t])), calendar: calOf(world), speeds: speedsOf(world), routeKinds: world.routeKinds ?? [] };
}

function cardIn(world: World, given: unknown): Card {
  const g = clean(given, 120);
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const c = cards.find((x) => x.id === g) ?? cards.find((x) => x.name.toLowerCase() === g.toLowerCase()) ?? cards.find((x) => x.aliases.some((a) => a.toLowerCase() === g.toLowerCase()));
  if (!c) throw new Refused(`There’s no card called “${g}” in ${world.name}. Make it first (worlds_create_card), or check worlds_list_cards.`);
  return c;
}

function mapIn(world: World, given: unknown): M.WorldMap {
  const g = clean(given, 120);
  const maps = mapsOf(world.id);
  const m = maps.find((x) => x.id === g) ?? maps.find((x) => x.name.toLowerCase() === g.toLowerCase());
  if (!m) throw new Refused(`There’s no map called “${g}” in ${world.name}. Its maps: ${maps.map((x) => x.name).join(', ') || 'none yet'}.`);
  return m;
}

function colorOf(given: unknown): TypeColor | undefined {
  const g = clean(given, 20).toLowerCase();
  if (!g) return undefined;
  if (!(TYPE_COLORS as readonly string[]).includes(g)) throw new Refused(`color: one of ${TYPE_COLORS.join(', ')}.`);
  return g as TypeColor;
}

function wayOf(world: World, given: unknown): string | undefined {
  const g = clean(given, 60).toLowerCase();
  if (!g) return undefined;
  const speeds = speedsOf(world);
  const s = speeds.find((x) => x.id === g || x.name.toLowerCase() === g) ?? speeds.find((x) => x.name.toLowerCase().includes(g));
  if (!s) throw new Refused(`“${g}” isn’t one of ${world.name}’s ways of travelling: ${speeds.map((x) => x.name).join(', ')}.`);
  return s.id;
}

/** The painted lines of a map, named as the Journeys panel names them ("Road 1", "River 2"). */
function lineNames(map: M.WorldMap | undefined): { id: string; name: string }[] {
  const counted = new Map<string, number>();
  return (map?.painted?.lines ?? []).map((l) => {
    const n = (counted.get(l.kind) ?? 0) + 1;
    counted.set(l.kind, n);
    return { id: l.id, name: `${lineKindOf(l.kind).name} ${n}` };
  });
}

function lineOn(map: M.WorldMap | undefined, given: unknown): string | undefined | null {
  const g = clean(given, 60).toLowerCase();
  if (!g) return undefined;
  if (g === 'straight' || g === 'none') return null;
  const lines = lineNames(map);
  const l = lines.find((x) => x.id === g || x.name.toLowerCase() === g);
  if (!l) throw new Refused(`${map?.name ?? 'That map'} has no painted line “${g}”. ${lines.length ? `Its lines: ${lines.map((x) => x.name).join(', ')}.` : 'It has no painted rivers or roads.'}`);
  return l.id;
}

/** A stop from what an agent gives: a map, and a place on it by name (or x and y), with a date written in the calendar. */
function stopFrom(world: World, raw: unknown, mapsBefore: M.WorldMap | undefined): J.JourneyStop {
  const r = (raw ?? {}) as Args;
  const map = r.map !== undefined ? mapIn(world, r.map) : mapsBefore;
  if (!map) throw new Refused('Each stop needs map: the name of the map it’s on (later stops on the same map may leave it out).');
  const stop: J.JourneyStop = { id: J.journeyPartId('stop'), mapId: map.id, x: 0, y: 0 };
  const place = clean(r.place, 120);
  if (place) {
    const lower = place.toLowerCase();
    const pin = map.pins.find((p) => p.id === place || M.nameOf(p, cardName, mapName).toLowerCase() === lower);
    const region = pin ? undefined : map.regions.find((g) => g.id === place || M.nameOf(g, cardName, mapName).toLowerCase() === lower);
    if (pin) Object.assign(stop, { x: pin.x, y: pin.y, pinId: pin.id });
    else if (region) Object.assign(stop, M.ringCentre(M.ringOf(map, region)), { name: M.nameOf(region, cardName, mapName) });
    else throw new Refused(`Nothing on ${map.name} is called “${place}”. worlds_get_map lists its pins and regions; or give x and y.`);
  } else {
    if (typeof r.x !== 'number' || typeof r.y !== 'number' || !Number.isFinite(r.x) || !Number.isFinite(r.y)) throw new Refused('Each stop needs place (a pin’s or region’s name on its map), or x and y in the picture’s pixels.');
    if (r.x < 0 || r.y < 0 || r.x > map.picture.width || r.y > map.picture.height) throw new Refused(`That’s off ${map.name}: its picture is ${map.picture.width} by ${map.picture.height} pixels.`);
    Object.assign(stop, { x: r.x, y: r.y });
  }
  return withDetails(world, stop, r);
}

/** Name, date, stay and note from what's given (only what's given changes). */
function withDetails(world: World, stop: J.JourneyStop, r: Args): J.JourneyStop {
  let s = { ...stop };
  if (r.name !== undefined) {
    const { name: _n, ...rest } = s;
    s = clean(r.name, 120) ? { ...rest, name: clean(r.name, 120) } : rest;
  }
  if (r.when !== undefined) {
    const { when: _w, event: _e, ...rest } = s;
    const text = clean(r.when, 120);
    if (!text) s = rest;
    else {
      const cal = calOf(world);
      const p = C.parseDate(cal, text);
      if (!p) throw new Refused(`“${text}” isn’t a date in ${world.name}’s calendar. Write it as the world does, like “${C.dateName(cal, { y: 3, m: 0, d: 0 })}”.`);
      s = { ...rest, when: p };
    }
  }
  if (r.event !== undefined) {
    const { when: _w, event: _e, ...rest } = s;
    const g = clean(r.event, 200).toLowerCase();
    if (!g) s = rest;
    else {
      const found = timelinesOf(world.id)
        .flatMap((t) => t.events.map((e) => ({ t, e, name: eventName(e, cardName) })))
        .find((x) => x.e.id === g || x.name.toLowerCase() === g || `${x.t.name} › ${x.name}`.toLowerCase() === g);
      if (!found) throw new Refused(`No timeline of ${world.name} has an event “${clean(r.event, 200)}”. worlds_get_timeline lists them.`);
      s = { ...rest, event: { timelineId: found.t.id, eventId: found.e.id } };
    }
  }
  if (r.stayDays !== undefined) {
    const { waitHours: _w, ...rest } = s;
    const n = Number(r.stayDays);
    s = n > 0 && Number.isFinite(n) ? { ...rest, waitHours: n * calOf(world).hoursPerDay } : rest;
  }
  if (r.note !== undefined) {
    const { note: _n, ...rest } = s;
    s = clean(r.note, J.JOURNEY_LIMITS.note) ? { ...rest, note: clean(r.note, J.JOURNEY_LIMITS.note) } : rest;
  }
  return s;
}

/** The leg from stop i on: how it's travelled and what it follows. */
function withLeg(world: World, j: J.Journey, i: number, r: Args): J.Journey {
  if (i < 0 || i >= j.legs.length || (r.then === undefined && r.along === undefined)) return j;
  const legs = [...j.legs];
  let leg = { ...legs[i]! };
  const way = wayOf(world, r.then);
  if (way) leg = { ...leg, way };
  if (r.along !== undefined) {
    const a = j.stops[i]!;
    const b = j.stops[i + 1]!;
    if (a.mapId !== b.mapId) throw new Refused(`Stop ${i + 1} and stop ${i + 2} are on different maps, so the way between them can’t follow a painted line.`);
    const id = lineOn(mapById(a.mapId), r.along);
    const { lineId: _l, ...rest } = leg;
    leg = id ? { ...rest, lineId: id } : rest;
  }
  legs[i] = leg;
  return { ...j, legs };
}

function described(j: J.Journey, world: World) {
  const w = worldFor(world);
  const cal = w.calendar;
  const times = J.journeyTimes(j, w);
  const unit = w.mapsById.get(j.stops[0]?.mapId ?? '')?.scale?.unit ?? 'km';
  const dist = (km: number) => (M.isSpaceUnit(unit) ? M.shortLength(km, unit) : unit === 'mi' ? `${Math.round((km / M.KM_PER_MILE) * 10) / 10} miles` : km < 1 ? `${Math.round(km * 1000)} m` : `${Math.round(km * 10) / 10} km`);
  const at = (h: number | undefined) => (h === undefined ? undefined : C.dateName(cal, C.fromHours(cal, h, Number.isInteger(h / cal.hoursPerDay) ? 'day' : 'hour')));
  return {
    id: j.id,
    name: j.name,
    ...(j.cardId ? { whose: cardName(j.cardId) ?? j.cardId } : {}),
    color: j.color,
    ...(j.hidden ? { hidden: true } : {}),
    ...(j.timelineId ? { timeline: timelinesOf(world.id).find((t) => t.id === j.timelineId)?.name } : {}),
    stops: j.stops.map((s, i) => {
      const t = times.stops[i]!;
      const leg = times.legs[i];
      const way = i < j.legs.length ? J.legWay(j, i, w) : null;
      const pin = s.pinId ? w.mapsById.get(s.mapId)?.pins.find((p) => p.id === s.pinId) : undefined;
      return {
        stop: i + 1,
        name: J.stopName(s, w, i),
        map: w.mapsById.get(s.mapId)?.name ?? 'a map that’s gone',
        ...(pin ? { place: M.nameOf(pin, cardName, mapName) } : { x: Math.round(s.x), y: Math.round(s.y) }),
        ...(t.given !== undefined ? { when: at(t.given) } : t.expected !== undefined ? { expected: at(t.expected) } : {}),
        ...(s.event ? { datedBy: 'a timeline event' } : {}),
        ...(s.waitHours ? { stayDays: Math.round((s.waitHours / cal.hoursPerDay) * 100) / 100 } : {}),
        ...(s.note ? { note: s.note } : {}),
        ...(i < j.legs.length
          ? {
              then: {
                by: leg?.way?.name ?? j.legs[i]!.way,
                ...(j.legs[i]!.lineId ? { along: lineNames(w.mapsById.get(s.mapId)).find((l) => l.id === j.legs[i]!.lineId)?.name ?? 'a line that’s gone' } : {}),
                ...(leg?.km !== undefined ? { distance: dist(leg.km), days: Math.round((leg.days ?? 0) * 10) / 10 } : { distance: 'not known' }),
                ...(way?.crosses ? { into: w.mapsById.get(way.crosses)?.name } : {}),
              },
            }
          : {}),
      };
    }),
    total: { distance: dist(times.km), travelDays: Math.round(times.travelDays * 10) / 10, stayDays: Math.round(times.waitDays * 10) / 10, ...(times.unmeasured ? { legsNotMeasured: times.unmeasured } : {}) },
    problems: times.problems.map((p) => p.says),
  };
}

export async function runJourneyTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  ready();
  switch (tool) {
    case 'worlds_list_journeys': {
      const world = worldOf(args.worldId);
      const card = args.card !== undefined && clean(args.card, 120) ? cardIn(world, args.card) : undefined;
      const w = worldFor(world);
      const list = journeysOfWorld(world.id)
        .filter((j) => !card || j.cardId === card.id)
        .map((j) => {
          const t = J.journeyTimes(j, w);
          return { id: j.id, name: j.name, ...(j.cardId ? { whose: cardName(j.cardId) } : {}), stops: j.stops.length, maps: [...new Set(j.stops.map((s) => w.mapsById.get(s.mapId)?.name).filter(Boolean))], km: Math.round(t.km), days: Math.round((t.travelDays + t.waitDays) * 10) / 10, ...(t.problems.length ? { problems: t.problems.length } : {}) };
        });
      return { result: { journeys: list }, summary: `Listed ${list.length} journey${list.length === 1 ? '' : 's'}${card ? ` of ${card.name}` : ''} in ${world.name}` };
    }
    case 'worlds_get_journey': {
      const { journey, world } = journeyOf(args.journeyId);
      return { result: described(journey, world), summary: `Read the journey ${journey.name}` };
    }
    case 'worlds_create_journey': {
      const world = worldOf(args.worldId);
      mustEdit(world, personId);
      if (journeysOfWorld(world.id).length >= J.JOURNEY_LIMITS.journeys) throw new Refused(`${world.name} has ${J.JOURNEY_LIMITS.journeys} journeys, the most it can hold.`);
      const card = clean(args.card, 120) ? cardIn(world, args.card) : undefined;
      const name = clean(args.name, J.JOURNEY_LIMITS.name) || (card ? `${card.name}’s journey` : '');
      if (!name) throw new Refused('A journey needs a name, or card: whose journey it is.');
      let j = J.newJourney({ id: newId('journey'), worldId: world.id, name, ...(card ? { cardId: card.id } : {}), color: colorOf(args.color) ?? 'rose', by: personId, at: new Date().toISOString() });
      const timeline = clean(args.timeline, 120);
      if (timeline) {
        const t = timelinesOf(world.id).find((x) => x.id === timeline || x.name.toLowerCase() === timeline.toLowerCase());
        if (!t) throw new Refused(`${world.name} has no timeline “${timeline}”.`);
        j = { ...j, timelineId: t.id };
      }
      const given = Array.isArray(args.stops) ? args.stops.slice(0, J.JOURNEY_LIMITS.stops) : [];
      let last: M.WorldMap | undefined;
      for (const raw of given) {
        const stop = stopFrom(world, raw, last);
        last = mapById(stop.mapId);
        j = J.addStop(j, stop);
      }
      // Each stop's then and along are the way on from it, so they're set once every stop is in.
      given.forEach((raw, i) => (j = withLeg(world, j, i, (raw ?? {}) as Args)));
      const made = await saveJourney(j, { by });
      return { result: described(made, world), summary: `Made the journey ${made.name} in ${world.name}${made.stops.length ? ` with ${made.stops.length} stops` : ''}` };
    }
    case 'worlds_change_journey': {
      const { journey, world } = journeyOf(args.journeyId);
      mustEdit(world, personId);
      const changed = await changeJourney(
        journey.id,
        (now) => {
          let j = now;
          if (args.name !== undefined && clean(args.name, J.JOURNEY_LIMITS.name)) j = { ...j, name: clean(args.name, J.JOURNEY_LIMITS.name) };
          if (args.card !== undefined) {
            const { cardId: _c, ...rest } = j;
            j = clean(args.card, 120) ? { ...rest, cardId: cardIn(world, args.card).id } : rest;
          }
          const color = colorOf(args.color);
          if (color) j = { ...j, color };
          if (typeof args.hidden === 'boolean') j = { ...j, hidden: args.hidden || undefined } as J.Journey;
          if (args.timeline !== undefined) {
            const { timelineId: _t, ...rest } = j;
            const g = clean(args.timeline, 120);
            const t = g ? timelinesOf(world.id).find((x) => x.id === g || x.name.toLowerCase() === g.toLowerCase()) : undefined;
            if (g && !t) throw new Refused(`${world.name} has no timeline “${g}”.`);
            j = t ? { ...rest, timelineId: t.id } : rest;
          }
          // Taken out first (by number, as it was), then changed, then added.
          const removing = (Array.isArray(args.removeStops) ? args.removeStops : []).map(Number).filter((n) => n >= 1 && n <= j.stops.length);
          for (const n of [...new Set(removing)].sort((a, b) => b - a)) j = J.removeStop(j, n - 1);
          for (const raw of Array.isArray(args.changeStops) ? args.changeStops.slice(0, 100) : []) {
            const r = raw as Args;
            const n = Number(r.stop);
            if (!(n >= 1 && n <= j.stops.length)) throw new Refused(`changeStops: stop ${clean(r.stop, 10) || '?'} isn’t one of the journey’s ${j.stops.length} (they’re numbered from 1).`);
            let s = j.stops[n - 1]!;
            if (r.map !== undefined || r.place !== undefined || r.x !== undefined) {
              const moved = stopFrom(world, { map: r.map ?? mapById(s.mapId)?.id, place: r.place, x: r.x, y: r.y }, mapById(s.mapId));
              const { pinId: _p, ...rest } = s;
              s = { ...rest, mapId: moved.mapId, x: moved.x, y: moved.y, ...(moved.pinId ? { pinId: moved.pinId } : {}) };
            }
            s = withDetails(world, s, r);
            j = { ...j, stops: j.stops.map((x, k) => (k === n - 1 ? s : x)) };
            j = withLeg(world, j, n - 1, r);
          }
          const adding = Array.isArray(args.addStops) ? args.addStops.slice(0, J.JOURNEY_LIMITS.stops) : [];
          const added: { id: string; r: Args }[] = [];
          for (const raw of adding) {
            const r = (raw ?? {}) as Args;
            const before = Number(r.before);
            const index = before >= 1 && before <= j.stops.length ? before - 1 : j.stops.length;
            const stop = stopFrom(world, r, mapById(j.stops[Math.max(0, index - 1)]?.mapId ?? ''));
            j = J.addStop(j, stop, index);
            added.push({ id: stop.id, r });
          }
          for (const a of added) j = withLeg(world, j, j.stops.findIndex((x) => x.id === a.id), a.r);
          if (j.stops.length > J.JOURNEY_LIMITS.stops) throw new Refused(`A journey has ${J.JOURNEY_LIMITS.stops} stops at most.`);
          return j;
        },
        { by },
      );
      return { result: described(changed, world), summary: `Changed the journey ${changed.name}` };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
