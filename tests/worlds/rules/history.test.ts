import assert from 'node:assert/strict';
import { CALENDAR_PRESETS, cleanCalendar, dateName, fromHours, parseDate, spanName, ticksFor, toHours, toPrecision, yearName, type WorldCalendar } from 'WORLDS/calendar';
import { cleanTimeline, eventName, momentsOf, newTimeline, stackRows, timelineSpan } from 'WORLDS/timelines';
import { addRelative, cleanTree, connect, copyVersion, junctionOf, newTree, relationsOf, removeNode, removeTie, treeLinks, versionOf, withVersion } from 'WORLDS/trees';
import { layoutGraph, mergeLinks, neighboursOf } from 'WORLDS/graph';
import { cleanWorld } from 'WORLDS/model';

// ---- Calendars ----
const earth = CALENDAR_PRESETS.earth;
assert.equal(yearName(earth, 0), '1 AD', 'Earth has no year zero: index 0 is 1 AD');
assert.equal(yearName(earth, -1), '1 BC');
assert.deepEqual(parseDate(earth, '44 BC'), { y: -44 });
assert.deepEqual(parseDate(earth, '15 March 44 BC'), { y: -44, m: 2, d: 14 });
assert.equal(dateName(earth, { y: 1999, m: 11, d: 30, h: 23 }), '31 December 2000 AD, 23:00');
assert.deepEqual(parseDate(earth, 'Dec 2000'), { y: 1999, m: 11 }, 'a month by the start of its name');

const coast: WorldCalendar = cleanCalendar({
  preset: 'own',
  months: [{ name: 'Frostmoon', days: 40 }, { name: 'Thaw', days: 30 }, { name: 'Highsun', days: 50 }],
  hoursPerDay: 20,
  yearZero: false,
  after: '',
  before: 'BS',
  eras: [{ id: 'e2', name: 'Second Age', suffix: 'SA', start: 1000 }, { id: 'e1', name: 'First Age', suffix: 'FA', start: 0 }],
});
assert.deepEqual(coast.eras.map((e) => e.id), ['e1', 'e2'], 'eras earliest first');
assert.equal(yearName(coast, 1411), '412 SA', 'each era counts its own years');
assert.equal(yearName(coast, 5), '6 FA');
assert.equal(yearName(coast, -20), '20 BS', 'before the first era, the “before” suffix');
assert.deepEqual(parseDate(coast, '412 SA'), { y: 1411 });
assert.deepEqual(parseDate(coast, 'Year 412 of the Second Age'), { y: 1411 });
assert.deepEqual(parseDate(coast, '3 Thaw 412 SA, hour 5'), { y: 1411, m: 1, d: 2, h: 4 });
assert.equal(parseDate(coast, 'Thursday'), null);
assert.equal(parseDate(coast, '12 XY'), null, 'a suffix the calendar doesn’t know isn’t a date');
assert.equal(dateName(coast, { y: 1411, m: 2, d: 4, h: 3 }), '5 Highsun 412 SA, hour 4', 'a day that isn’t 24 hours long counts its hours');
const at = { y: 1411, m: 1, d: 29, h: 19 };
assert.deepEqual(fromHours(coast, toHours(coast, at)), at, 'hours and back');
assert.deepEqual(fromHours(coast, toHours(coast, { y: -3, m: 2, d: 0 }), 'day'), { y: -3, m: 2, d: 0 }, 'before year zero too');
assert.equal(toHours(coast, { y: 1, m: 0 }) - toHours(coast, { y: 0, m: 0 }), 120 * 20, 'a year is its months’ days');
assert.deepEqual(toPrecision({ y: 3, m: 2, d: 1, h: 1 }, 'month'), { y: 3, m: 2 });
const yearTicks = ticksFor(coast, toHours(coast, { y: 0 }), toHours(coast, { y: 2000 }), 1000 / toHours(coast, { y: 2000 }));
assert.ok(yearTicks.length > 3 && yearTicks.length < 30 && yearTicks.every((t) => /\d/.test(t.label)), 'zoomed out, the marks are years, spaced apart');
const monthTicks = ticksFor(coast, toHours(coast, { y: 10 }), toHours(coast, { y: 12 }), 1600 / (2 * 120 * 20));
assert.ok(monthTicks.some((t) => t.label === 'Thaw'), 'zoomed in, months by name');
const hourTicks = ticksFor(coast, toHours(coast, { y: 10, m: 0, d: 0 }), toHours(coast, { y: 10, m: 0, d: 2 }), 1200 / 40);
assert.ok(hourTicks.some((t) => /hour/.test(t.label)), 'further in, hours');
assert.equal(spanName(coast, toHours(coast, { y: 340 })), 'about 340 years');
assert.equal(cleanWorld({ id: 'w', name: 'W', ownerId: 'a', calendar: { months: [] } })!.calendar!.months.length, 12, 'a calendar without months gets the simple twelve');

// ---- Timelines ----
let t = newTimeline({ id: 't1', worldId: 'w1', name: 'The Long Count', by: 'a', at: '2026-11-24T10:00:00.000Z' });
t = {
  ...t,
  lanes: [...t.lanes, { id: 'lane-2', name: 'The Vells' }],
  events: [
    { id: 'e1', laneId: 'lane-1', at: { y: 1411 }, cardIds: ['salt', 'mira'], starId: 'mira' },
    { id: 'e2', laneId: 'nope', at: { y: 1300 }, name: 'The Drowning', cardIds: [] },
    { id: 'e3', laneId: 'lane-2', at: { y: 1, m: 1 }, cardIds: [] },
  ],
  ages: [{ id: 'a1', name: 'The Salt Years', start: { y: 1200 }, end: { y: 1500 }, color: 'amber', cardIds: ['salt'] }],
};
const cleaned = cleanTimeline(t)!;
assert.deepEqual(cleaned.events.map((e) => e.id), ['e1', 'e2'], 'an event with neither a name nor a card goes');
assert.equal(cleaned.events[1]!.laneId, 'lane-1', 'an unknown lane becomes the first');
const names = (id: string) => ({ mira: 'Mira Vell', salt: 'Saltmarch' })[id];
assert.equal(eventName(cleaned.events[0]!, names), 'Mira Vell', 'an event is named by its starred card');
assert.equal(eventName(cleaned.events[1]!, names), 'The Drowning');
const span = timelineSpan(coast, cleaned)!;
assert.ok(span.from < toHours(coast, { y: 1200 }) && span.to > toHours(coast, { y: 1500 }));
assert.deepEqual(momentsOf(coast, [cleaned], 'salt').map((m) => `${m.kind}:${m.id}`), ['age:a1', 'event:e1'], 'a card’s moments, earliest first');
assert.deepEqual(stackRows([{ x: 0, w: 100 }, { x: 50, w: 40 }, { x: 120, w: 10 }]).map((r) => r.row), [0, 1, 0], 'names that would overlap go to the next row');

// ---- Relation trees ----
let tree = newTree({ id: 'tr', worldId: 'w1', name: 'The Vells', preset: 'family', by: 'a', at: '2026-11-24T10:00:00.000Z' });
let v = versionOf(tree);
v = { ...v, nodes: [{ id: 'n-mira', cardId: 'mira', x: 0, y: 0 }] };
const withPartner = addRelative(tree, v, 'n-mira', 'right', { name: 'Oren' }, { node: 'n-oren', tie: 't-p' });
v = withPartner.version;
assert.equal(v.ties[0]!.kindId, 'partner', 'beside someone: a partner');
assert.ok(v.nodes.find((n) => n.id === 'n-oren')!.x > 0);
v = addRelative(tree, v, 'n-mira', 'down', { cardId: 'tam' }, { node: 'n-tam', tie: 't-c' }).version;
assert.equal(v.ties.find((x) => x.id === 't-c')!.from, 't-p', 'a child of someone with one partner hangs from the pair');
const j = junctionOf(v, 't-p')!;
assert.equal(v.nodes.find((n) => n.id === 'n-tam')!.x, Math.round(j.x / 20) * 20, 'under the pair’s dot');
v = addRelative(tree, v, 'n-mira', 'up', { name: 'Old Vell' }, { node: 'n-old', tie: 't-u' }).version;
assert.equal(v.ties.find((x) => x.id === 't-u')!.to, 'n-mira', 'above someone: their parent');
v = addRelative(tree, v, 'n-mira', 'down', { name: 'Ash' }, { node: 'n-ash', tie: 't-a' }).version;
assert.ok(new Set(v.nodes.map((n) => `${n.x},${n.y}`)).size === v.nodes.length, 'nobody is put on top of someone');
tree = withVersion(tree, v);
const rel = relationsOf([tree], 'mira').map((r) => `${r.says}:${r.other.cardId ?? r.other.name}`);
assert.ok(rel.includes('Partner of:Oren') && rel.includes('Parent of:tam') && rel.includes('Child of:Old Vell'), rel.join(', '));
assert.ok(relationsOf([tree], 'tam').some((r) => r.says === 'Child of' && r.other.cardId === 'mira'), 'the child sees both parents');
assert.deepEqual(treeLinks([tree]), [{ from: 'mira', to: 'tam' }], 'ties between cards are links');
const without = removeNode(v, 'n-oren');
assert.equal(without.ties.find((x) => x.id === 't-c')!.from, 'n-mira', 'a child of a pair that’s gone stays tied to the parent still there');
assert.equal(removeTie(v, 't-p').ties.find((x) => x.id === 't-c')!.from, 'n-mira', 'the same when the partnership is taken away');
assert.equal(connect(v, 'n-ash', 'n-tam', 'sibling', 't-s').ties.length, v.ties.length + 1);
assert.equal(connect(connect(v, 'n-ash', 'n-tam', 'sibling', 't-s'), 'n-tam', 'n-ash', 'sibling').ties.length, v.ties.length + 1, 'the same tie twice is once');
const two = copyVersion(tree, tree.versions[0]!.id, 'After the war', 'v2');
assert.equal(two.versions.length, 2);
assert.equal(two.versions[1]!.nodes.length, v.nodes.length, 'a new version starts as a copy');
const dirty = cleanTree({ ...tree, versions: [{ id: 'v', nodes: [{ id: 'a', name: 'A', x: 0, y: 0 }], ties: [{ id: 'x', kindId: 'partner', from: 'a', to: 'gone' }, { id: 'y', kindId: 'nope', from: 'a', to: 'a' }] }] })!;
assert.equal(dirty.versions[0]!.ties.length, 0, 'ties to nobody, or of a kind the tree hasn’t got, go');
assert.deepEqual(newTree({ id: 'o', worldId: 'w', name: 'Guild', preset: 'organisation', by: 'a', at: '' }).tieKinds.map((k) => k.shape), ['down', 'side']);

// ---- The world graph ----
const links = mergeLinks([{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }], [{ from: 'a', to: 'c' }]);
assert.deepEqual(links.map((l) => `${l.from}-${l.to}:${l.weight}`), ['a-b:2', 'a-c:1']);
assert.deepEqual([...neighboursOf(links, 'a')].sort(), ['b', 'c']);
const cards = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, typeId: i < 3 ? 'person' : 'place' }));
const one = layoutGraph(cards, links);
const again = layoutGraph(cards, links);
assert.deepEqual(one.map((n) => [Math.round(n.x), Math.round(n.y)]), again.map((n) => [Math.round(n.x), Math.round(n.y)]), 'the same world lays out the same way every time');
const d = (p: string, q: string) => Math.hypot(one.find((n) => n.id === p)!.x - one.find((n) => n.id === q)!.x, one.find((n) => n.id === p)!.y - one.find((n) => n.id === q)!.y);
assert.ok(d('a', 'b') < d('d', 'e') + 400 && one.every((n) => Number.isFinite(n.x)), 'linked cards sit near each other');
const pinned = layoutGraph(cards, links, { pins: { a: [500, 500] } });
assert.deepEqual([pinned[0]!.x, pinned[0]!.y], [500, 500], 'a pinned card stays where it was put');

console.log('calendars (eras, parsing, marks), timelines, relation trees, the world graph');
