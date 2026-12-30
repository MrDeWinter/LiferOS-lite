import assert from 'node:assert/strict';
import { ASSET_SETS, ASSETS_BY_ID, assetMarkup, assetSuits, findAssets, MAP_ASSETS, setOfGenre } from 'WORLDS/mapAssets';
import { GENRE_ASSETS } from 'WORLDS/mapAssetsGenre';
import { choicesForGenre, cleanChoices, eraOfGenre } from 'WORLDS/city';
import { generateCity } from 'WORLDS/cityGen';

// ---- The new sets ----
assert.ok(MAP_ASSETS.length >= 280, `about 290 assets (${MAP_ASSETS.length})`);
assert.equal(new Set(MAP_ASSETS.map((a) => a.id)).size, MAP_ASSETS.length, 'each asset once');
// The world wars' are in their own file, tested in war.test.ts.
for (const set of ASSET_SETS.filter((s) => s.id !== 'wartime')) {
  const own = GENRE_ASSETS.filter((a) => a.sets?.[0] === set.id);
  assert.ok(own.length >= 38, `${set.name}: about 40 of its own (${own.length})`);
}
for (const a of GENRE_ASSETS) {
  const svg = assetMarkup(a.id, { ink: '#112233', fill: '#445566' });
  assert.ok(svg.length > 80 && !svg.includes('NaN') && !svg.includes('undefined'), `${a.name} draws`);
  assert.ok(a.sets && a.sets.length, `${a.name} says its genres`);
}
assert.ok(assetMarkup('skyscraper', { fill: '#445566' }).includes('#445566'), 'their main colour can be changed');
assert.deepEqual(ASSETS_BY_ID.get('castle')!.sets, ['medieval', 'fantasy', 'wartime'], 'the first assets have their genres (a castle suits the world wars too, Stage 18)');
assert.deepEqual(ASSETS_BY_ID.get('gas-giant')!.sets, ['scifi'], 'space is science fiction');
assert.equal(ASSETS_BY_ID.get('oak')!.sets, undefined, 'a tree suits every world');

// ---- Genres ----
assert.equal(setOfGenre('fantasy'), 'fantasy');
assert.equal(setOfGenre('historical'), 'medieval');
assert.equal(setOfGenre('contemporary'), 'modern');
assert.equal(setOfGenre('science-fiction'), 'scifi');
assert.equal(setOfGenre('blank'), null);
assert.ok(assetSuits(ASSETS_BY_ID.get('oak')!, 'modern') && !assetSuits(ASSETS_BY_ID.get('castle')!, 'modern'));
const modern = findAssets('', 'settlements', 'modern', true);
assert.ok(modern.some((a) => a.id === 'skyscraper') && !modern.some((a) => a.id === 'castle'), 'a contemporary world’s settlements, without castles');
assert.equal(modern[0]!.sets?.includes('modern'), true, 'its own first');
const all = findAssets('', 'settlements', 'modern');
assert.ok(all.some((a) => a.id === 'castle') && all.findIndex((a) => a.id === 'skyscraper') < all.findIndex((a) => a.id === 'castle'), 'every genre, its own first');
assert.equal(findAssets('dwarf')[0]!.id, 'dwarf-hold', 'found by name and words');
assert.equal(findAssets('spaceport')[0]!.id, 'spaceport');

// ---- Cities by their age ----
assert.equal(eraOfGenre('contemporary'), 'modern');
assert.equal(eraOfGenre('historical'), 'medieval');
assert.equal(choicesForGenre('contemporary').walls, false, 'a contemporary city has no walls to start with');
assert.equal(choicesForGenre('fantasy').walls, true);
assert.equal(cleanChoices({}).era, 'medieval', 'a city from before Stage 15 is medieval');
assert.equal(cleanChoices({ era: 'scifi' }).era, 'scifi');
const assetsOf = (era: string) => new Set(generateCity({ size: 'city', era: era as 'modern', water: 'river', temple: true, walls: era === 'medieval', citadel: true }, 9).landmarks.map((l) => l.asset));
const m = assetsOf('modern');
assert.ok(m.has('skyscraper') && m.has('rail-station') && m.has('hospital') && m.has('stadium') && m.has('memorial'), `a contemporary city: towers, a station, a hospital, a stadium, a memorial (${[...m].join(', ')})`);
assert.ok(!m.has('market') && !m.has('castle'), 'and no market stalls or castle');
const s = assetsOf('scifi');
assert.ok(s.has('spaceport') && s.has('reactor') && s.has('arcology'), `a science fiction city: a spaceport, a reactor, an arcology (${[...s].join(', ')})`);
const f = assetsOf('fantasy');
assert.ok(f.has('wizard-spire') && f.has('moon-temple'), `a fantasy city: a wizard’s spire and a moon temple (${[...f].join(', ')})`);
const md = assetsOf('medieval');
assert.ok(md.has('manor') && md.has('cathedral') && md.has('castle'), `a medieval city: a manor, a cathedral, a keep (${[...md].join(', ')})`);
for (const era of ['medieval', 'fantasy', 'modern', 'scifi']) for (const a of assetsOf(era)) assert.ok(ASSETS_BY_ID.has(a), `${era}: ${a} is one of LiferOS’s assets`);

console.log('assets: ok');
