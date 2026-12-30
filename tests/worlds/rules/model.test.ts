import assert from 'node:assert/strict';
import { accessOf, canEditWorld, canShareWorld, cleanCard, cleanWorld, initialsOf, propertiesOf, topTypeOf, typeAndBelow } from 'WORLDS/model';
import { GENRES, starterTypes } from 'WORLDS/starters';

// Every starter genre gives clean types whose references point at types that exist.
for (const g of GENRES) {
  const types = starterTypes(g.id);
  const world = cleanWorld({ id: `w-${g.id}`, name: g.label, ownerId: 'a', types });
  assert.ok(world, g.id);
  assert.equal(world.types.length, types.length, `${g.id}: every starter type survives cleaning`);
  for (const t of world.types) for (const p of t.properties) if (p.kind === 'reference') assert.ok(world.types.some((x) => x.id === p.refType), `${g.id}: ${t.name}.${p.name} points at a type`);
}

// Subtypes inherit their parents' properties; a loop or a missing parent is dropped.
const world = cleanWorld({
  id: 'w1',
  name: 'Coast',
  ownerId: 'a',
  members: [{ personId: 'b', role: 'editor' }, { personId: 'c', role: 'boss' }, { personId: 'a', role: 'admin' }, { personId: 'b', role: 'admin' }],
  types: [
    { id: 't-place', name: 'Place', properties: [{ id: 'p-kind', name: 'Kind', kind: 'text' }] },
    { id: 't-city', name: 'City', parentId: 't-place', properties: [{ id: 'p-pop', name: 'People', kind: 'number' }] },
    { id: 't-x', name: 'X', parentId: 't-y', properties: [] },
    { id: 't-y', name: 'Y', parentId: 't-x', properties: [] },
    { id: 't-z', name: 'Z', parentId: 'nowhere', properties: [] },
  ],
})!;
assert.deepEqual(world.members, [{ personId: 'b', role: 'editor' }, { personId: 'c', role: 'viewer' }], 'the owner isn’t a member; unknown roles view; one row per person');
assert.deepEqual(propertiesOf(world.types, 't-city').map((p) => p.id), ['p-kind', 'p-pop']);
assert.equal(topTypeOf(world.types, 't-city')?.id, 't-place');
assert.deepEqual([...typeAndBelow(world.types, 't-place')].sort(), ['t-city', 't-place']);
assert.equal(world.types.find((t) => t.id === 't-z')?.parentId, undefined, 'a missing parent is dropped');
assert.ok(!(world.types.find((t) => t.id === 't-x')?.parentId && world.types.find((t) => t.id === 't-y')?.parentId), 'a loop is broken');
assert.equal(world.types.find((t) => t.id === 't-place')?.plural, 'Places');

// Who may do what.
assert.equal(accessOf(world, 'a'), 'owner');
assert.equal(canEditWorld(world, 'b'), true);
assert.equal(canEditWorld(world, 'c'), false);
assert.equal(canShareWorld(world, 'b'), false);
assert.equal(accessOf(world, 'z'), null);

// Cards: values by their property's kind, aliases without the name itself, pictures only as small data URLs.
const c = cleanCard(
  { id: 'c1', worldId: 'w1', name: '  Saltmarch ', aliases: ['saltmarch', 'The Marsh', 'The Marsh', ''], typeId: 't-city', values: { 'p-pop': '12,5', 'p-kind': '  City ', 'bad key!': 'x', empty: '' }, picture: 'javascript:alert(1)', html: '<p>x\u0000</p>', parentId: 'c1' },
  world.types,
)!;
assert.equal(c.name, 'Saltmarch');
assert.deepEqual(c.aliases, ['The Marsh']);
assert.deepEqual(c.values, { 'p-pop': 12.5, 'p-kind': 'City' });
assert.equal(c.picture, undefined);
assert.equal(c.html, '<p>x</p>');
assert.equal(c.parentId, undefined, 'a card isn’t part of itself');
assert.equal(cleanCard({ id: 'c2', worldId: 'w1', name: '', typeId: 't' }), null);

assert.equal(initialsOf('Mira Vell'), 'MV');
assert.equal(initialsOf('The Salt Ledger'), 'SL');
assert.equal(initialsOf('Saltmarch'), 'S');

console.log('worlds, types, members, cards cleaned; starters for every genre');
