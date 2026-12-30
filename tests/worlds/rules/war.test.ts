import assert from 'node:assert/strict';
import * as A from 'WORLDS/mapAssets';
import { ALSO_WARTIME, WAR_ASSETS } from 'WORLDS/mapAssetsWar';
import { choicesForGenre, CITY_ERAS, eraOfGenre } from 'WORLDS/city';
import { generateCity } from 'WORLDS/cityGen';
import { routeKindsFor, ROUTE_KINDS, setForGenre } from 'WORLDS/routes';
import { starterTypes } from 'WORLDS/starters';
import { cleanWorld, propertiesOf } from 'WORLDS/model';
import { cleanMap, mapsLeadingTo, newMap, placesOf, type WorldMap } from 'WORLDS/maps';
import { decorationMarkup, decorationNameMarkup, legendItems, underMarkup } from 'WORLDS/mapOverlay';
import { landForPlanet } from 'WORLDS/space';

// ---- The world wars' assets ----
assert.ok(WAR_ASSETS.length >= 75, `the world wars have their assets (${WAR_ASSETS.length})`);
assert.equal(new Set(A.MAP_ASSETS.map((a) => a.id)).size, A.MAP_ASSETS.length, 'every asset once, the new ones among the others');
for (const a of WAR_ASSETS) {
  const svg = A.assetMarkup(a.id);
  assert.ok(svg.length > 80 && !svg.includes('NaN') && !svg.includes('undefined'), `${a.name} draws`);
  assert.ok(a.sets?.includes('wartime'), `${a.name} suits the world wars`);
  assert.ok(A.assetMarkup(a.id, { fill: '#123456' }).includes('#123456') || !/fill\b/.test(a.draw.toString()), `${a.name} takes its main colour`);
}
for (const id of ['trench', 'barbed-wire', 'pillbox', 'concrete-bunker', 'tank-1916', 'tank', 'airfield', 'bombed-building', 'ruined-house', 'battleship', 'submarine', 'zeppelin', 'grand-hotel', 'art-deco-tower', 'picture-palace', 'cafe', 'jazz-club', 'ocean-liner', 'steam-train', 'vintage-car']) assert.ok(A.ASSETS_BY_ID.has(id), `a ${id}`);
const elegant = WAR_ASSETS.filter((a) => a.sets?.includes('modern'));
assert.ok(elegant.length >= 20, `the elegant side suits contemporary worlds too (${elegant.length})`);
for (const id of ALSO_WARTIME) assert.ok(A.ASSETS_BY_ID.get(id)?.sets?.includes('wartime'), `${id} suits the world wars too`);
assert.equal(A.setOfGenre('world-wars'), 'wartime');
assert.ok(A.ASSET_SETS.some((s) => s.id === 'wartime'));
const found = A.findAssets('', null, 'wartime', true);
assert.ok(found.length >= 100 && found.every((a) => A.assetSuits(a, 'wartime')), `a world-wars world finds its own and the towns, stations and ships that suit it (${found.length})`);
assert.equal(A.findAssets('trench')[0]?.id, 'trench', 'found by name');
assert.equal(A.findAssets('blitz')[0]?.id, 'bombed-building', 'and by what it is');

// ---- The genre, routes and cities ----
const types = starterTypes('world-wars');
assert.ok(types.some((t) => t.name === 'Nation' && t.parentId === 't-place') && types.some((t) => t.name === 'Unit') && types.some((t) => t.plural === 'Battles and events'), 'a world-wars world starts with nations, units and battles');
assert.ok(propertiesOf(types, 't-nation').some((p) => p.name === 'Ruled by'), 'a nation is a place, ruled by someone');
assert.equal(setForGenre('world-wars'), 'war');
assert.equal(routeKindsFor('world-wars')[0]!.set, 'war', 'its route kinds first');
for (const id of ['front-line', 'trench-line', 'supply-road', 'military-rail', 'convoy', 'bombing-run', 'advance', 'retreat']) assert.ok(ROUTE_KINDS.some((k) => k.id === id && k.sets.includes('war')), `a ${id}`);
assert.ok(ROUTE_KINDS.find((k) => k.id === 'railway')!.sets.includes('war'), 'railways too');
assert.equal(eraOfGenre('world-wars'), 'wartime');
assert.ok(CITY_ERAS.some((e) => e.id === 'wartime'));
assert.equal(choicesForGenre('world-wars').walls, false, 'a city of the world wars isn’t walled');
const city = new Set(generateCity({ size: 'city', era: 'wartime', water: 'coast', temple: true, walls: false, citadel: true }, 9).landmarks.map((l) => l.asset));
for (const a of ['grand-terminus', 'barracks', 'munitions-factory', 'aa-gun', 'bombed-building', 'cafe', 'picture-palace', 'headquarters']) assert.ok(city.has(a), `a city of the world wars has ${a} (${[...city].join(', ')})`);
for (const a of city) assert.ok(A.ASSETS_BY_ID.has(a), `${a} is one of LiferOS’s assets`);

// ---- An author's own assets ----
const kept = A.cleanOwnAssets([
  { id: 'own-abc123', name: '  My crest ', group: 'own', fileId: 'file-xyz123', type: 'image/svg+xml', width: 200, height: 100 },
  { id: 'own-abc123', name: 'Again', fileId: 'file-xyz123' },
  { id: 'bad', name: 'No', fileId: 'file-xyz123' },
  { id: 'own-def456', name: 'Tree', fileId: 'nope' },
  { id: 'own-ghi789', name: 'Ship', group: 'furniture', fileId: 'file-qqq111', type: 'text/html', width: 99999 },
]);
assert.deepEqual(kept.map((a) => [a.id, a.name, a.group, a.type, a.width]), [['own-abc123', 'My crest', 'own', 'image/svg+xml', 200], ['own-ghi789', 'Ship', 'own', 'image/png', 4096]], 'own assets are kept once each, with a name, a file, a kind of picture and a size');
const w = cleanWorld({ id: 'world-1', name: 'Albion 1940', genre: 'world-wars', ownerId: 'me', members: [], types: [], assets: kept });
assert.equal(w?.assets?.length, 2, 'a world keeps its own assets');
const crest = kept[0]!;
assert.equal(A.assetById(crest.id), undefined, 'not known until the world opens');
assert.ok(A.assetMarkup(crest.id).includes('?') || A.assetMarkup(crest.id).length > 20, 'an unknown one draws as a question mark');
A.registerOwnAsset(crest);
assert.equal(A.assetById(crest.id)?.name, 'My crest', 'known once the world opens');
assert.ok(!A.assetMarkup(crest.id).includes('<image'), 'its picture not read yet: still a question mark');
A.registerOwnAsset(crest, { live: 'blob:http://x/1', inline: 'data:image/svg+xml;base64,AAAA' });
assert.ok(A.assetMarkup(crest.id).includes('href="blob:http://x/1"'), 'on screen, its short address');
assert.ok(A.assetMarkup(crest.id, {}, (id) => A.ownHref(id, 'inline')).includes('data:image/svg+xml;base64,AAAA'), 'in a picture, the copy that travels with it');
assert.ok(A.assetMarkup(crest.id, {}, () => 'site-file:picture-3').includes('site-file:picture-3'), 'on a site, its published file');
assert.ok(/width="96" height="48"/.test(A.assetMarkup(crest.id)), 'drawn at its own shape inside the box');
assert.ok(A.findAssets('crest').some((a) => a.id === crest.id), 'found like LiferOS’s own');
assert.ok(A.assetSvg(crest.id).includes('data:image/svg+xml;base64,AAAA'), 'a tile carries its copy');

// ---- Placed assets: names, cards, the map they lead into ----
const map = (): WorldMap => ({ ...newMap({ id: 'map-a', worldId: 'world-1', name: 'The Channel', picture: { fileId: 'file-1', width: 2000, height: 1200, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }) });
const m = cleanMap({
  ...map(),
  decorations: [
    { id: 'deco-1', layerId: 'layer-1', asset: 'earthlike', x: 400, y: 300, size: 120, rotation: 0, opacity: 1, name: 'Gaia', mapId: 'map-gaia' },
    { id: 'deco-2', layerId: 'layer-1', asset: 'own-unknown99', x: 800, y: 300, size: 80, rotation: 0, opacity: 1, cardId: 'card-crest' },
    { id: 'deco-3', layerId: 'layer-1', asset: 'grand-hotel', x: 900, y: 600, size: 80, rotation: 0, opacity: 1, mapId: 'map-a' },
    { id: 'deco-4', layerId: 'layer-1', asset: 'not-an-asset', x: 9, y: 9, size: 80, rotation: 0, opacity: 1 },
  ],
})!;
assert.deepEqual(m.decorations!.map((d) => d.id), ['deco-1', 'deco-2', 'deco-3'], 'an own asset is kept before its picture is read; an unknown one isn’t');
assert.equal(m.decorations![0]!.name, 'Gaia', 'a placed asset keeps its name');
assert.equal(m.decorations![0]!.mapId, 'map-gaia', 'and the map it leads into');
assert.equal(m.decorations![1]!.cardId, 'card-crest', 'and its card');
assert.equal(m.decorations![2]!.mapId, undefined, 'not into its own map');
assert.deepEqual(mapsLeadingTo([m, { ...map(), id: 'map-gaia' }], 'map-gaia').map((x) => x.id), ['map-a'], 'the way up from a planet’s own map');
assert.deepEqual(placesOf([m], 'card-crest').map((p) => p.kind), ['decoration'], 'a card’s places on maps count placed assets');
const label = decorationNameMarkup(m.decorations![0]!, 'Gaia');
assert.ok(label.includes('>Gaia<') && label.includes('text-anchor="middle"'), 'its name is drawn under it');
assert.equal(decorationNameMarkup(m.decorations![0]!, ''), '', 'nothing without a name');
assert.ok(underMarkup(m, undefined, (d) => d.name ?? '').includes('>Gaia<'), 'with the other decorations');
assert.ok(decorationMarkup(m.decorations![0]!).includes('<g'), 'drawn as before');
A.registerOwnAsset({ ...crest, id: 'own-unknown99', name: 'Our crest' });
assert.ok(legendItems(m, () => undefined).some((i) => i.label === 'Our crest'), 'the legend names an own asset by its name');

// ---- A planet asset's own world ----
assert.equal(landForPlanet('gas-giant'), null, 'a gas giant has no land');
assert.equal(landForPlanet('ocean-planet')?.kind, 'archipelago', 'an ocean world, islands');
assert.equal(landForPlanet('earthlike')?.kind, 'continents');
assert.ok((landForPlanet('desert-planet')?.warmth ?? 0) > 0.5, 'a desert world is hot');

console.log('the world wars, own assets and named assets: ok');
