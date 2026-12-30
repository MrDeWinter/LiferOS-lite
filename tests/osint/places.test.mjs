// "Find a place from clues" (src/lib/odin/findPlaces.ts) in plain Node: the Overpass query it writes is accepted by Odin's
// own proxy rules (every statement bounded in space), a kind or a tag is all that can be asked for (nothing else
// reaches the query), the limits are said in words, and Overpass's answer is read into places (named ones first, then
// the nearest). Nothing is sent anywhere. Run: npm run test:osint:places
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ROOT, check, finish, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const file = path.join(outDir('places'), 'findPlaces.mjs');
esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src', 'lib', 'odin', 'findPlaces.ts')], bundle: true, platform: 'node', format: 'esm', outfile: file });
const { buildQuery, placesFrom, askedWords, FindProblem, KINDS, MAX_RADIUS_M } = await import(`${pathToFileURL(file).href}?${Date.now()}`);
const { sanitizeOverpassBody } = await import(pathToFileURL(path.join(ROOT, 'core', 'gods-eye-view', 'server', 'providers', 'overpass', 'query.js')).href);

const here = { lat: 56.1629, lon: 10.2039 };
const accepted = (q) => sanitizeOverpassBody(`data=${encodeURIComponent(q)}`);
const refused = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof FindProblem ? e.message : `other: ${e}`;
  }
};

// ---- The query -------------------------------------------------------------------------------------------
const q = buildQuery({ ...here, radiusM: 5000, target: 'church', clues: [{ what: 'river', withinM: 150 }, { what: 'railway', withinM: 300 }] });
check(q.includes('["amenity"="place_of_worship"]["religion"="christian"](around:5000,56.16290,10.20390)->.t0;') && q.includes('nwr.t0(around.c1:150)->.t1;') && q.includes('nwr.t1(around.c2:300)->.t2;') && /\.t2 out center 101;$/.test(q), 'a church within 150 m of a river and 300 m of a railway becomes a chain of sets', q);
check(accepted(q).ok === true, 'and Odin’s own Overpass rules accept it (every statement bounded in space)', accepted(q).error ?? '');
check(accepted(buildQuery({ ...here, radiusM: MAX_RADIUS_M, target: 'water_tower' })).ok, 'the biggest area is accepted too');
const every = KINDS.map((k) => ({ id: k.id, ok: accepted(buildQuery({ ...here, radiusM: 2000, target: k.id, clues: [{ what: 'road', withinM: 50 }].slice(0, 0) })).ok }));
check(every.every((k) => k.ok), `every one of the ${KINDS.length} kinds makes an accepted query`, every.filter((k) => !k.ok).map((k) => k.id).join(', '));
check(accepted(buildQuery({ ...here, radiusM: 1000, target: 'amenity=bench', name: 'Café Ø', clues: [{ what: 'man_made=surveillance', withinM: 25 }] })).ok, 'a tag, a part of a name and a tag clue are accepted too');
check(new Set(KINDS.map((k) => k.id)).size === KINDS.length && KINDS.every((k) => /^\[".+"\]/.test(k.filter) && !k.filter.includes(';') && !/[();]/.test(k.filter.replace(/"[^"]*"/g, ''))), 'every kind is one plain filter');

// ---- What can't be asked ---------------------------------------------------------------------------------
check(/isn’t something to look for/.test(refused(() => buildQuery({ ...here, radiusM: 1000, target: 'church"](around:99999999);node[x' })) ?? ''), 'a made-up target can’t smuggle query text in');
check(/isn’t something to look for/.test(refused(() => buildQuery({ ...here, radiusM: 1000, target: 'church', clues: [{ what: 'amenity=x;out;', withinM: 100 }] })) ?? ''), 'nor can a clue');
check(/letters, numbers/.test(refused(() => buildQuery({ ...here, radiusM: 1000, target: 'church', name: 'a"];node' })) ?? ''), 'nor a name');
check(/within 100 m to 25 km/.test(refused(() => buildQuery({ ...here, radiusM: 80000, target: 'church' })) ?? ''), 'a search area that is too big is said in words');
check(/within 5 m to 2000 m/.test(refused(() => buildQuery({ ...here, radiusM: 1000, target: 'church', clues: [{ what: 'river', withinM: 9000 }] })) ?? ''), 'a clue that is too far is too');
check(/At most 4 clues/.test(refused(() => buildQuery({ ...here, radiusM: 1000, target: 'church', clues: Array.from({ length: 5 }, () => ({ what: 'river', withinM: 100 })) })) ?? ''), 'and more than four clues');
check(/Where\?/.test(refused(() => buildQuery({ lat: NaN, lon: 0, radiusM: 1000, target: 'church' })) ?? ''), 'no place is asked for');

// ---- The answer ------------------------------------------------------------------------------------------
const spec = { ...here, radiusM: 5000, target: 'church' };
const { places, more } = placesFrom(
  {
    elements: [
      { type: 'node', id: 1, lat: 56.17, lon: 10.2, tags: { amenity: 'place_of_worship' } },
      { type: 'way', id: 2, center: { lat: 56.1631, lon: 10.2041 }, tags: { amenity: 'place_of_worship', name: 'Aarhus Domkirke' } },
      { type: 'node', id: 3, lat: 56.2, lon: 10.3, tags: { amenity: 'place_of_worship', name: 'Far Church' } },
      { type: 'relation', id: 4, tags: { amenity: 'place_of_worship' } },
    ],
  },
  spec,
);
check(places.length === 3 && places[0].name === 'Aarhus Domkirke' && places[1].name === 'Far Church' && places[2].name === '', 'named places first, then the nearest', places.map((p) => p.name || p.id).join(' | '));
check(places[0].id === 'way/2' && places[0].distanceM < 30 && places[0].kind === 'amenity=place_of_worship' && places[0].osmUrl === 'https://www.openstreetmap.org/way/2', 'each has its distance, kind and its OpenStreetMap page', JSON.stringify(places[0]).slice(0, 160));
check(more === false && placesFrom({ elements: Array.from({ length: 130 }, (_, i) => ({ type: 'node', id: i, lat: 56.16, lon: 10.2, tags: {} })) }, spec).more === true, 'more than fit are said to be more');
check(askedWords({ ...spec, target: 'church', clues: [{ what: 'river', withinM: 150 }] }, 'Aarhus') === 'a church within 150 m of a river, within 5 km of Aarhus', 'what was asked is said in words', askedWords({ ...spec, clues: [{ what: 'river', withinM: 150 }] }, 'Aarhus'));

finish();
