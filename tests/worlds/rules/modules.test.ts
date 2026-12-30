import assert from 'node:assert/strict';
import { buildingName, buildingOf, groupBuildings, storeyLabel } from 'WORLDS/buildings';
import { cleanModule, moduleFromAttributes, moduleHref, moduleHtml, moduleLabel, moduleWords, parseModuleHref, SHOWS, MODULE_SHOWS } from 'WORLDS/modules';
import { markdownToHtml } from 'LIB/connector/markdown';

// ---- A building's floors kept together ----
{
  const maps = [
    { id: 'm-city', name: 'Malmö', floor: null },
    { id: 'm-1', name: 'Andyverse HQ: First floor', floor: { building: 'b-hq', storey: 1 } },
    { id: 'm-sea', name: 'The sea' },
    { id: 'm-0', name: 'Andyverse HQ: Ground floor', floor: { building: 'b-hq', storey: 0 } },
    { id: 'm-c', name: 'Andyverse HQ: Cellar', floor: { building: 'b-hq', storey: -1 } },
    { id: 'm-shed', name: 'The shed', floor: { building: 'b-shed', storey: 0 } },
  ];
  const g = groupBuildings(maps);
  assert.deepEqual(g.map((e) => (e.kind === 'map' ? e.map.id : `building:${e.id}`)), ['m-city', 'building:b-hq', 'm-sea', 'm-shed'], 'a building where its first floor was; a one-storey building stays a map');
  const hq = g[1]!;
  assert.ok(hq.kind === 'building');
  if (hq.kind === 'building') {
    assert.equal(hq.name, 'Andyverse HQ', 'the name its floors share');
    assert.deepEqual(hq.storeys.map((s) => s.id), ['m-c', 'm-0', 'm-1'], 'lowest first');
    assert.equal(hq.entry.id, 'm-0', 'it opens on the ground floor');
    assert.equal(storeyLabel(hq.storeys[2]!, hq.name), 'First floor');
  }
  assert.equal(buildingOf(maps, 'm-1')?.id, 'b-hq');
  assert.equal(buildingOf(maps, 'm-sea'), undefined);
  assert.equal(buildingOf(maps, 'm-shed'), undefined, 'one storey is no building to show');
  // Renamed floors: the name most share wins, and a floor named otherwise keeps its own name.
  const renamed = [
    { id: 'a', name: 'Tower: Ground floor', floor: { building: 'b', storey: 0 } },
    { id: 'b', name: 'Tower: First floor', floor: { building: 'b', storey: 1 } },
    { id: 'c', name: 'The lookout', floor: { building: 'b', storey: 2 } },
  ];
  assert.equal(buildingName(renamed), 'Tower');
  assert.equal(storeyLabel(renamed[2]!, 'Tower'), 'The lookout');
  assert.equal(buildingName([{ id: 'x', name: 'Keep', floor: { building: 'k', storey: 0 } }, { id: 'y', name: 'Upstairs', floor: { building: 'k', storey: 1 } }]), 'Keep', 'no shared name: the ground floor’s');
}

// ---- A world as a module in a page ----
{
  assert.equal(MODULE_SHOWS.length, 8, 'eight ways to show a world');
  for (const s of MODULE_SHOWS) assert.ok(SHOWS[s].name && SHOWS[s].says, `${s} is said in words`);

  const m = cleanModule({ world: 'w1', show: 'map', item: 'map-1', size: 'tall', label: 'Test: the map Malmö' })!;
  assert.deepEqual(m, { world: 'w1', show: 'map', item: 'map-1', size: 'tall', label: 'Test: the map Malmö' });
  assert.equal(cleanModule({ world: 'w1', show: 'nonsense', item: 'x', size: 'huge', label: 'A' })?.show, 'overview', 'an unknown way is the overview');
  assert.equal(cleanModule({ world: 'w1', show: 'nonsense', item: 'x', size: 'huge', label: 'A' })?.item, undefined, 'the overview takes no item');
  assert.equal(cleanModule({ world: 'w1', show: 'map', size: 'huge', label: '' })?.size, 'medium');
  assert.equal(cleanModule({ world: '<script>', show: 'map', label: '' }), null, 'a world is an id');
  assert.equal(cleanModule({ world: 'w1', show: 'card', item: 'a b', label: '' })?.item, undefined, 'an item is an id');
  assert.equal(cleanModule({ world: 'w1', show: 'cards', type: 't-people', item: 'c1', label: '' })?.type, 't-people');
  assert.equal(cleanModule({ world: 'w1', show: 'cards', type: 't-people', item: 'c1', label: '' })?.item, undefined, 'the gallery has a type, not an item');
  assert.equal(cleanModule({ world: 'w1', show: 'overview', label: 'x'.repeat(400) })!.label.length, 160);

  assert.equal(moduleLabel({ show: 'map' }, { world: 'Test', item: 'Malmö' }), 'Test: the map Malmö');
  assert.equal(moduleLabel({ show: 'cards' }, { world: 'Test', type: 'Characters' }), 'Test: its Characters');
  assert.equal(moduleLabel({ show: 'overview' }, { world: 'Test' }), 'Test at a glance');

  // Agents' Markdown: the address there and back.
  assert.equal(moduleHref(m), 'worldmodule:w1/map/map-1?size=tall');
  assert.deepEqual(parseModuleHref('worldmodule:w1/map/map-1?size=tall', 'Test: the map Malmö'), m);
  assert.equal(parseModuleHref('worldmodule:w1/cards?type=t-people', 'x')?.type, 't-people');
  assert.equal(parseModuleHref('worldmodule:w1/teleport/x'), null, 'only the eight ways');
  assert.equal(parseModuleHref('https://example.com'), null);

  // The page's HTML carries the words (exports, search, the phone) and its attributes read back.
  const html = moduleHtml({ ...m, label: 'Test: <the> "map"' });
  assert.ok(html.startsWith('<div data-world-module="w1" data-show="map" data-item="map-1" data-size="tall"'), html);
  assert.ok(html.includes('&lt;the&gt;') && !html.includes('<the>'), 'its words are escaped');
  assert.ok(html.includes(moduleWords({ label: '' }).slice(0, 2)), 'the globe leads its words');
  const attrs = Object.fromEntries([...html.matchAll(/([a-z-]+)="([^"]*)"/g)].map((x) => [x[1]!, x[2]!.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]));
  assert.deepEqual(moduleFromAttributes((n) => attrs[n] ?? null), { ...m, label: 'Test: <the> "map"' });

  // An agent's line becomes the block; inside a sentence it isn't one.
  assert.equal(markdownToHtml('Intro.\n\n![Test: the map Malmö](worldmodule:w1/map/map-1?size=tall)\n\nAfter.'), `<p>Intro.</p>${moduleHtml(m)}<p>After.</p>`);
  assert.ok(!markdownToHtml('See ![x](worldmodule:w1/map/map-1) here.').includes('data-world-module'), 'only on a line of its own');
  assert.ok(!markdownToHtml('![x](worldmodule:w1/<b>/map)').includes('data-world-module'));
}

console.log('modules: all passed');
