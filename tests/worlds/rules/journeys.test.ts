import assert from 'node:assert/strict';
import { CALENDAR_PRESETS, toHours } from 'WORLDS/calendar';
import { DEFAULT_SPEEDS } from 'WORLDS/model';
import { newMap, type WorldMap } from 'WORLDS/maps';
import {
  addStop,
  alongLine,
  cleanJourney,
  journeyTimes,
  legWay,
  moveStop,
  newJourney,
  playSegments,
  pointAlong,
  positionAt,
  removeStop,
  stopName,
  stopStarts,
  type Journey,
  type JourneyWorld,
} from 'WORLDS/journeys';

const at = '2026-11-26T10:00:00.000Z';
const cal = CALENDAR_PRESETS.earth;
const realm: WorldMap = {
  ...newMap({ id: 'realm', worldId: 'w1', name: 'The Realm', picture: { fileId: 'f1', width: 1000, height: 800, type: 'image/webp' }, by: 'a', at }),
  scale: { kmPerPx: 1, unit: 'km' },
};
realm.pins = [
  { id: 'p-ash', layerId: realm.layers[0]!.id, x: 100, y: 100, cardId: 'c-ash', size: 'm' },
  { id: 'p-city', layerId: realm.layers[0]!.id, x: 400, y: 500, name: 'Harbour gate', mapId: 'city', size: 'm' },
];
// A painted road from (100,100) along x to (700,100), in painting pixels (4 per cell): the picture is 1000 wide, the painting 250 cells.
realm.painted = { gridFile: 'g', cols: 250, rows: 200, around: 'sea', lines: [{ id: 'road1', kind: 'road', points: [[100, 100], [400, 100], [700, 100]], width: 3 }], seed: 1, roughness: 'smooth', relief: false, contours: false, peaks: false } as WorldMap['painted'];
const city: WorldMap = { ...newMap({ id: 'city', worldId: 'w1', name: 'Port City', picture: { fileId: 'f2', width: 500, height: 500, type: 'image/webp' }, by: 'a', at }), scale: { kmPerPx: 0.01, unit: 'km' } };
const lonely: WorldMap = newMap({ id: 'moon', worldId: 'w1', name: 'The Moon', picture: { fileId: 'f3', width: 200, height: 200, type: 'image/webp' }, by: 'a', at });

const maps = [realm, city, lonely];
const w: JourneyWorld = {
  maps,
  mapsById: new Map(maps.map((m) => [m.id, m])),
  cardName: (id) => ({ 'c-ash': 'Ashford' })[id],
  calendar: cal,
  speeds: DEFAULT_SPEEDS,
  timelinesById: new Map([['t1', { id: 't1', worldId: 'w1', kind: 'timeline', name: 'Main', precision: 'day', lanes: [], ages: [], events: [{ id: 'e1', laneId: 'l', at: { y: 1200, m: 3, d: 20 }, cardIds: [] }], createdAt: at, createdBy: 'a', updatedAt: at, updatedBy: 'a' }]]) as JourneyWorld['timelinesById'],
};

// ---- Cleaning ----
assert.equal(cleanJourney({ id: 'x' }), null, 'a journey needs its world');
const messy = cleanJourney({
  id: 'j1',
  worldId: 'w1',
  name: '  The road east  ',
  color: 'neon',
  stops: [
    { id: 's1', mapId: 'realm', x: 100, y: 100, pinId: 'p-ash', when: { y: 1200, m: 3, d: 1 } },
    { id: 's1', mapId: 'realm', x: 1, y: 1 },
    { id: 's2', mapId: 'realm', x: 'far', y: 1 },
    { id: 's3', mapId: 'realm', x: 700, y: 100, waitHours: -5, event: { timelineId: 't1', eventId: 'e1' }, when: { y: 9 } },
  ],
  legs: [{ way: 'horse', lineId: 'road1' }, { way: 'ship' }],
});
assert.ok(messy);
assert.equal(messy.name, 'The road east');
assert.equal(messy.color, 'rose', 'an unknown colour becomes the default');
assert.deepEqual(messy.stops.map((s) => s.id), ['s1', 's3'], 'a repeated id and a stop without a place are dropped');
assert.equal(messy.stops[1]!.waitHours, undefined, 'no negative waits');
assert.deepEqual(messy.stops[1]!.event, { timelineId: 't1', eventId: 'e1' });
assert.equal(messy.stops[1]!.when, undefined, 'an event’s date wins over a written one');
assert.equal(messy.legs.length, 1, 'one leg fewer than stops');
assert.deepEqual(messy.legs[0], { way: 'horse', lineId: 'road1' });

// ---- Stops in and out ----
let j: Journey = newJourney({ id: 'j2', worldId: 'w1', name: 'Ashford’s ride', cardId: 'c-hero', by: 'a', at });
j = addStop(j, { id: 'a', mapId: 'realm', x: 100, y: 100, pinId: 'p-ash' });
assert.equal(j.legs.length, 0);
j = addStop(j, { id: 'b', mapId: 'realm', x: 700, y: 100, name: 'East Ford' }, undefined, 'horse');
j = addStop(j, { id: 'c', mapId: 'realm', x: 700, y: 400, name: 'Cliffs' });
assert.deepEqual(j.legs.map((l) => l.way), ['horse', 'horse'], 'a new leg goes the way the last one went');
j = addStop(j, { id: 'm', mapId: 'realm', x: 400, y: 100, name: 'Midway' }, 1);
assert.deepEqual(j.stops.map((s) => s.id), ['a', 'm', 'b', 'c']);
assert.equal(j.legs.length, 3);
assert.deepEqual(removeStop(j, 1).stops.map((s) => s.id), ['a', 'b', 'c']);
assert.equal(removeStop(j, 1).legs.length, 2);
assert.equal(removeStop(j, 0).legs.length, 2);
assert.deepEqual(moveStop(j, 3, -1).stops.map((s) => s.id), ['a', 'm', 'c', 'b']);
assert.equal(moveStop(j, 0, -1), j, 'the first can’t go earlier');
assert.equal(stopName(j.stops[0]!, w, 0), 'Ashford', 'a stop at a card’s pin is the card');
assert.equal(stopName({ id: 'z', mapId: 'realm', x: 1, y: 1 }, w, 4), 'Stop 5');
j = removeStop(j, 1);

// ---- Ways ----
assert.deepEqual(alongLine([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], { x: 2, y: 1 }, { x: 11, y: 8 }), [{ x: 2, y: 1 }, { x: 2, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 11, y: 8 }], 'along the line from where it’s nearest');
const back = alongLine([{ x: 0, y: 0 }, { x: 10, y: 0 }], { x: 8, y: 0 }, { x: 2, y: 0 });
assert.deepEqual(back.map((p) => p.x), [8, 8, 2, 2], 'backwards along a line too');
const straight = legWay(j, 0, w);
assert.equal(Math.round(straight.km!), 600, 'a straight leg on a map with a scale');
const roadJ = { ...j, legs: [{ way: 'horse', lineId: 'road1' }, j.legs[1]!] };
const road = legWay(roadJ, 0, w);
assert.ok(road.parts[0]!.points.length > 2, 'a leg along a painted road follows it');
assert.ok(Math.abs(road.km! - 600) < 30, `the road is as long as the way along it (${road.km})`);
// Into the city: measured on the realm, to the city's way in.
const intoCity = addStop(j, { id: 'd', mapId: 'city', x: 250, y: 250, name: 'Docks' });
const cross = legWay(intoCity, 2, w);
assert.equal(cross.crosses, 'city');
assert.equal(cross.parts[0]!.mapId, 'realm');
assert.deepEqual(cross.parts[0]!.points[1], { x: 400, y: 500 }, 'drawn to the pin that leads into the city');
assert.equal(Math.round(cross.km!), Math.round(Math.hypot(300, 100)));
const toMoon = addStop(j, { id: 'e', mapId: 'moon', x: 1, y: 1 });
assert.equal(legWay(toMoon, 2, w).km, undefined, 'between maps that don’t lead into each other, the length isn’t known');

// ---- Times and what doesn't add up ----
const dated: Journey = {
  ...j,
  stops: [
    { ...j.stops[0]!, when: { y: 1200, m: 3, d: 1 }, waitHours: 24 },
    { ...j.stops[1]!, when: { y: 1200, m: 3, d: 3 } },
    { ...j.stops[2]! },
  ],
};
const times = journeyTimes(dated, w);
assert.equal(Math.round(times.km), 900);
assert.equal(times.legs[0]!.days, 10, 'horse: 600 km at 60 a day');
assert.equal(times.stops[1]!.expected, toHours(cal, { y: 1200, m: 3, d: 1 }) + 24 + 240, 'expected: setting off after a day, ten days riding');
const fast = times.problems.find((p) => p.kind === 'fast');
assert.ok(fast, 'a ride too fast for its dates is said');
assert.match(fast.says, /Ashford to East Ford is about 600 km: on horseback, that’s 10 days, but the dates leave 1 day\./);
assert.equal(times.stops[2]!.expected! - times.stops[1]!.given!, 5 * 24, 'the next stop counts on from the given date');
const earlier = journeyTimes({ ...dated, stops: [dated.stops[0]!, { ...dated.stops[1]!, when: { y: 1199 } }, dated.stops[2]!] }, w);
assert.ok(earlier.problems.some((p) => p.kind === 'before' && /East Ford is dated before Ashford/.test(p.says)));
const evJourney: Journey = { ...dated, stops: [dated.stops[0]!, { ...dated.stops[1]!, when: undefined, event: { timelineId: 't1', eventId: 'e1' } }, dated.stops[2]!] };
const evDated = journeyTimes(evJourney, w);
assert.equal(evDated.stops[1]!.given, toHours(cal, { y: 1200, m: 3, d: 20 }), 'a stop dated by its event');
assert.equal(evDated.problems.filter((p) => p.kind !== 'distance').length, 0, 'nineteen days are enough for ten of riding');
const unmeasured = journeyTimes(toMoon, w);
assert.equal(unmeasured.unmeasured, 1);
assert.ok(unmeasured.problems.some((p) => p.kind === 'distance'));
assert.equal(journeyTimes({ ...j, legs: j.legs.map(() => ({ way: 'foot' })) }, { ...w, mapsById: new Map([['realm', { ...realm, scale: undefined }]]) }).problems.filter((p) => /no scale/.test(p.says)).length, 2);

// ---- Playing it back ----
const run = playSegments(evJourney, w);
assert.equal(run.segments.length, 5, 'stay, leg, stay, leg, stay');
assert.equal(run.segments[1]!.hours, toHours(cal, { y: 1200, m: 3, d: 20 }) - toHours(cal, { y: 1200, m: 3, d: 1 }) - 24, 'a leg between two dates takes the time between them');
assert.equal(run.startsAt, toHours(cal, { y: 1200, m: 3, d: 1 }));
const half = positionAt(run, run.segments[1]!.start + run.segments[1]!.hours / 2)!;
assert.equal(half.mapId, 'realm');
assert.deepEqual(half.at, { x: 400, y: 100 }, 'halfway there, halfway along');
assert.deepEqual(positionAt(run, 0)!.at, { x: 100, y: 100 });
assert.deepEqual(positionAt(run, run.total + 50)!.at, { x: 700, y: 400 }, 'past the end, at the last stop');
assert.equal(stopStarts(run).length, 3);
assert.deepEqual(pointAlong([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 0.75), { x: 10, y: 5 });

console.log('journeys: ok');
