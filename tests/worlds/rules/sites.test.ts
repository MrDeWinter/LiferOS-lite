import assert from 'node:assert/strict';
import { unseal } from 'WORLDS/inside';
import { addressOk, buildSnapshot, sealLocked, cleanAddress, cleanSite, editDistance, isSnapshot, newSite, readerHtml, searchSite, siteCards, spoilersIn, type WorldContent } from 'WORLDS/sites';
import { buildNameIndex } from 'WORLDS/names';
import { cleanCard, cleanWorld, type Card } from 'WORLDS/model';
import { cleanItem } from 'WORLDS/items';

const at = '2026-11-25T10:00:00.000Z';
const world = cleanWorld({
  id: 'w1',
  name: 'The Shattered Coast',
  description: 'Salt, storms and smugglers.',
  genre: 'fantasy',
  hue: 200,
  ownerId: 'me',
  members: [{ personId: 'tam', role: 'editor' }],
  types: [
    { id: 't-char', name: 'Character', plural: 'Characters', icon: 'user', color: 'rose', properties: [{ id: 'p-born', name: 'Born', kind: 'text' }, { id: 'p-home', name: 'Home', kind: 'reference' }] },
    { id: 't-place', name: 'Place', plural: 'Places', icon: 'map-pin', color: 'emerald', properties: [] },
    { id: 't-city', name: 'City', plural: 'Cities', icon: 'castle', color: 'emerald', parentId: 't-place', properties: [] },
  ],
  createdAt: at,
  updatedAt: at,
})!;
const card = (r: Partial<Card> & { id: string; name: string; typeId: string }): Card => cleanCard({ worldId: 'w1', aliases: [], values: {}, html: '', createdAt: at, updatedAt: at, ...r }, world.types)!;
const mira = card({ id: 'mira', name: 'Mira Vell', aliases: ['Mira'], typeId: 't-char', values: { 'p-born': '399 AS', 'p-home': ['salt'] }, html: '<p>A smuggler from Saltmarch. She is <span data-spoiler="hide">secretly the heir</span> and <span data-spoiler="blur">dies in the end</span>. Her father is <span data-card="harrow">the old keeper</span>; her friend is <span data-card="ghost">Ghost</span>.</p><div data-world-map="map1"></div><div data-world-map="map-secret"></div><script>alert(1)</script><p onclick="x()">Mira again, and Saltmarch again.</p>' });
const salt = card({ id: 'salt', name: 'Saltmarch', typeId: 't-city', html: '<p>A stilt city where <strong>Mira Vell</strong> grew up.</p>', picture: 'data:image/webp;base64,UklGRg==' });
const harrow = card({ id: 'harrow', name: 'Old Harrow', typeId: 't-char', html: '<p>Keeps the light.</p>' });
const ghost = card({ id: 'ghost', name: 'The Ghost', typeId: 't-char', html: '<p>Nobody knows.</p>', secret: true });
const gone = card({ id: 'gone', name: 'Archived One', typeId: 't-char', archived: true });
assert.equal(ghost.secret, true, 'a card keeps being kept out of sites');
assert.equal(cleanCard({ ...harrow, secret: 'yes' }, world.types)!.secret, undefined, 'only true keeps it out');

const content: WorldContent = {
  world,
  cards: [mira, salt, harrow, ghost, gone],
  maps: [
    {
      id: 'map1', worldId: 'w1', kind: 'map', name: 'The Coast', picture: { fileId: 'file-map1', width: 1000, height: 600, type: 'image/webp' },
      layers: [{ id: 'l1', name: 'Places' }, { id: 'l2', name: 'Secret', hidden: true }],
      points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 100, y: 100 }],
      pins: [
        { id: 'p1', layerId: 'l1', x: 200, y: 300, cardId: 'salt', size: 'm' },
        { id: 'p2', layerId: 'l1', x: 10, y: 10, cardId: 'ghost', size: 'm' },
        { id: 'p3', layerId: 'l2', x: 20, y: 20, name: 'Hidden cove', size: 'm' },
        { id: 'p4', layerId: 'l1', x: 30, y: 30, name: 'A rock', size: 's' },
      ],
      regions: [{ id: 'r1', layerId: 'l1', points: ['a', 'b', 'c'], fill: '#0072B2', pattern: 'solid', opacity: 0.4, cardId: 'ghost', label: { text: 'The Wastes', dx: 0, dy: 0, style: { font: 'serif', size: 20, color: '#000000', outline: '#FFFFFF', outlineWidth: 3, rotation: 0 } } }],
      labels: [{ id: 'lb', layerId: 'l1', x: 5, y: 5, text: 'Sea', style: { font: 'serif', size: 30, color: '#000000', outline: '#FFFFFF', outlineWidth: 3, rotation: 10 } }],
      createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me',
    },
  ] as never,
  timelines: [
    {
      id: 'tl1', worldId: 'w1', kind: 'timeline', name: 'The Long Count', precision: 'year', lanes: [{ id: 'ln', name: 'History' }],
      ages: [{ id: 'age', name: 'The Drowning Years', start: { y: 400 }, end: { y: 410 }, color: 'amber', cardIds: ['mira', 'ghost'] }],
      events: [{ id: 'e2', laneId: 'ln', at: { y: 411 }, cardIds: ['ghost'] }, { id: 'e1', laneId: 'ln', at: { y: 405 }, cardIds: ['mira'], starId: 'mira' }],
      createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me',
    },
  ] as never,
  trees: [
    {
      id: 'tr1', worldId: 'w1', kind: 'tree', name: 'The Vells', preset: 'family',
      tieKinds: [{ id: 'k-partner', name: 'Partner of', shape: 'partner', style: 'solid' }, { id: 'k-parent', name: 'Parent of', shape: 'down', style: 'solid' }],
      versions: [{ id: 'v1', name: 'Now', nodes: [{ id: 'n1', cardId: 'harrow', x: 0, y: 0 }, { id: 'n2', name: 'Ada', x: 200, y: 0 }, { id: 'n3', cardId: 'mira', x: 100, y: 160 }, { id: 'n4', cardId: 'ghost', x: 300, y: 160 }], ties: [{ id: 'pair', kindId: 'k-partner', from: 'n1', to: 'n2' }, { id: 'kid', kindId: 'k-parent', from: 'pair', to: 'n3' }, { id: 'kid2', kindId: 'k-parent', from: 'pair', to: 'n4' }] }],
      createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me',
    },
  ] as never,
  stories: [{ id: 'st1', worldId: 'w1', kind: 'story', name: 'Salt and Ash', blurb: 'Mira runs.', chapterIds: ['c1', 'c2', 'c3'], notes: [{ id: 'nn', text: 'Private note', at }], createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me' }] as never,
  chapters: [
    { id: 'c1', worldId: 'w1', kind: 'chapter', storyId: 'st1', title: 'The Tide', label: 'Prologue', drafts: [{ id: 'd1', name: 'Mine', html: '<p>Draft I keep to myself.</p>', words: 5, updatedAt: at, history: [] }, { id: 'd2', name: 'For readers', html: '<p>Mira Vell watched the tide. <span data-spoiler="hide">The ghost watched her.</span></p>', words: 8, updatedAt: at, history: [] }], draftId: 'd1', readerDraftId: 'd2', notes: [{ id: 'n', text: 'Fix this', at }], sound: { fileId: 'file-sea', name: 'Sea', type: 'audio/mpeg', loop: true, volume: 0.5 }, createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me' },
    { id: 'c2', worldId: 'w1', kind: 'chapter', storyId: 'st1', title: 'Smoke', drafts: [{ id: 'x', name: 'Draft', html: '<p>Saltmarch burned.</p>', words: 2, updatedAt: at, history: [] }], draftId: 'x', readerDraftId: 'x', notes: [], createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me' },
    { id: 'c3', worldId: 'w1', kind: 'chapter', storyId: 'st1', title: 'Unwritten', drafts: [{ id: 'y', name: 'Draft', html: '<p>Not yet.</p>', words: 2, updatedAt: at, history: [] }], draftId: 'y', readerDraftId: 'y', notes: [], createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me' },
  ] as never,
};

// ---- Addresses and settings ----
assert.equal(cleanAddress('The Shattered Coast’s Wiki!'), 'the-shattered-coasts-wiki');
assert.equal(cleanAddress('  Ærø — Øst  '), 'r-st', 'letters outside a–z become dashes (accents come off first)');
assert.equal(cleanAddress('Café Noir'), 'cafe-noir');
assert.ok(addressOk('the-coast') && !addressOk('ab') && !addressOk('-coast') && !addressOk('coast-') && !addressOk('Coast'));
const site = { ...newSite({ id: 'site1', world, maps: ['map1'], timelines: ['tl1'], trees: ['tr1'], by: 'me', at }), stories: [{ storyId: 'st1', chapters: ['c1', 'c2'] }], featured: ['mira', 'ghost'] };
assert.equal(site.address, 'the-shattered-coast');
assert.equal(site.tagline, 'Salt, storms and smugglers.', 'a new site starts with the world’s description');
assert.deepEqual(cleanSite({ ...site, layout: 'synthwave', types: 'all', stories: [{ storyId: 'st1', chapters: 'all' }, { nope: 1 }] }), { ...site, layout: 'clean', types: null, stories: [{ storyId: 'st1', chapters: 'all' }] }, 'a site cleans to what it may hold');
assert.equal(cleanItem({ ...site })?.kind, 'site', 'a site is one of a world’s items');
assert.equal(cleanSite({ ...site, name: '' }), null);
assert.deepEqual(siteCards(site, world, content.cards).map((c) => c.id), ['mira', 'salt', 'harrow'], 'archived and secret cards are never in a site');
assert.deepEqual(siteCards({ ...site, types: ['t-place'] }, world, content.cards).map((c) => c.id), ['salt'], 'a type takes its subtypes’ cards');
assert.deepEqual(siteCards({ ...site, leaveOut: ['harrow'] }, world, content.cards).map((c) => c.id), ['mira', 'salt'], 'a card can be left out of one site');

// ---- Text for readers ----
const ctx = { cards: new Set(['mira', 'salt', 'harrow']), index: buildNameIndex([mira, salt, harrow]), selfId: 'mira', blocks: { map: new Set(['map1']), timeline: new Set<string>(), tree: new Set<string>() } };
const html = readerHtml(mira.html, ctx);
assert.ok(!html.includes('secretly the heir'), 'a hidden spoiler never reaches readers');
assert.ok(html.includes('<span class="spoiler" tabindex="0" role="button" aria-label="A spoiler: show it">dies in the end</span>'), 'a blurred one is marked for readers to reveal');
assert.ok(html.includes('<a href="#/card/harrow" data-card="harrow">the old keeper</a>'), 'a hand link to a card in the site stays a link');
assert.ok(html.includes('her friend is Ghost.') && !html.includes('ghost'), 'a link to a card not in the site becomes plain words');
assert.ok(html.includes('<a href="#/card/salt" data-card="salt">Saltmarch</a>. She'), 'a card named in the text is linked at its first mention');
assert.equal((html.match(/data-card="salt"/g) ?? []).length, 1, '…and only there');
assert.ok(!html.includes('data-card="mira"'), 'a card never links itself');
assert.ok(html.includes('<div data-site-block="map" data-id="map1"></div>') && !html.includes('map-secret'), 'a map block stays only when the site has the map');
assert.ok(!/script|onclick|alert/.test(html), 'scripts and handlers go');
assert.deepEqual(spoilersIn(mira.html), { blur: 1, hide: 1 });
assert.equal(readerHtml('<p>She is <span data-spoiler="hide">the heir</span>, and kind.</p>', ctx), '<p>She is, and kind.</p>', 'the words around a hidden spoiler close up before punctuation');
assert.equal(readerHtml('<p>A <span data-spoiler="hide">secret</span> door.</p>', ctx), '<p>A door.</p>', '…and keep one space between words');
assert.equal(readerHtml('<p><span data-spoiler="hide">a <strong>b</strong> <span data-card="salt">c</span></span>d</p>', ctx), '<p>d</p>', 'nothing inside a hidden spoiler survives, however nested');
assert.equal(readerHtml('<p>x<img src="data:image/png;base64,AAAA" alt="a">y</p>', { ...ctx, onPicture: () => 'picture-9' }), '<p>x<img src="file:picture-9" alt="a">y</p>', 'a picture in the text becomes a file of the snapshot');
assert.equal(readerHtml('<p><a href="javascript:alert(1)">bad</a> <a href="https://example.com">good</a></p>', ctx), '<p>bad <a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">good</a></p>');
assert.equal(readerHtml('<p data-book="letter" style="text-align: center; color: red">Dear</p>', ctx), '<p style="text-align:center" class="book-letter">Dear</p>', 'alignment and a passage set apart are kept, nothing else');
assert.equal(readerHtml('<p>Fish &amp; Saltmarch</p>', { ...ctx, selfId: 'x' }), '<p>Fish &amp; <a href="#/card/salt" data-card="salt">Saltmarch</a></p>', 'names are found around entities');

// ---- The snapshot ----
const { snapshot, files, report } = buildSnapshot(site, content, at);
assert.ok(isSnapshot(snapshot));
const text = JSON.stringify(snapshot);
for (const never of ['secretly the heir', 'The Ghost', 'Nobody knows', 'Archived One', 'Draft I keep to myself', 'Private note', 'Fix this', 'The ghost watched her', 'Unwritten', 'Hidden cove', '"me"', 'tam', 'ownerId', 'members']) assert.ok(!text.includes(never), `“${never}” never reaches readers`);
assert.deepEqual(snapshot.cards.map((c) => c.id), ['mira', 'salt', 'harrow']);
assert.deepEqual(snapshot.cards[0]!.facts, [{ label: 'Born', text: '399 AS' }, { label: 'Home', text: 'Saltmarch', links: [{ id: 'salt', name: 'Saltmarch' }] }], 'properties become facts, references links');
assert.ok(snapshot.cards[1]!.picture && files.find((f) => f.ref === snapshot.cards[1]!.picture)?.kind === 'picture', 'a card’s picture is a file of the snapshot, not kept in it');
assert.deepEqual(snapshot.types.map((t) => t.id), ['t-char', 't-place', 't-city'], 'a subtype brings its parent type');
assert.deepEqual(snapshot.site.featured, ['mira'], 'a secret card isn’t featured');
const m = snapshot.maps[0]!;
assert.deepEqual(m.pins.map((p) => p.cardId ?? p.name), ['salt', 'A rock'], 'pins of cards kept out, and pins on hidden layers, go');
assert.equal(m.regions[0]!.cardId, undefined, 'a region of a secret card keeps its shape but not the card');
assert.deepEqual(m.regions[0]!.ring, [[0, 0], [100, 0], [100, 100]]);
assert.equal(files.find((f) => f.ref === m.picture)?.kind, 'map');
const tl = snapshot.timelines[0]!;
assert.deepEqual(tl.events.map((e) => [e.name, e.cardIds]), [['Mira Vell', ['mira']], ['An event', []]], 'events in order, cards kept out leave them nameless');
assert.equal(tl.ages[0]!.from, '401', 'dates are written the world’s way');
const tree = snapshot.trees[0]!.versions[0]!;
assert.deepEqual(tree.nodes.map((n) => n.name), ['Old Harrow', 'Ada', 'Mira Vell'], 'someone kept out of the site leaves the tree');
assert.deepEqual(tree.ties.map((t) => `${t.from}>${t.to}:${t.says}`), ['n1>n2:Partner of', 'n1+n2>n3:Parent of'], 'a child of a pair hangs from both, and ties to someone gone go');
const story = snapshot.stories[0]!;
assert.deepEqual(story.chapters.map((c) => [c.head, c.title]), [['Prologue', 'The Tide'], ['Chapter 1', 'Smoke']], 'only the chosen chapters, with their headings as the story counts them');
assert.ok(story.chapters[0]!.html.includes('<a href="#/card/mira" data-card="mira">Mira Vell</a> watched the tide.'), 'readers get the readers’ draft, its names linked');
assert.equal(story.chapters[0]!.words, 5, 'words counted after hidden spoilers go');
assert.ok(story.chapters[0]!.sound && files.find((f) => f.ref === story.chapters[0]!.sound!.file)?.kind === 'sound');
assert.deepEqual(report, { cards: 3, leftOut: 0, secret: 1, maps: 1, timelines: 1, trees: 1, chapters: 2, words: 7, spoilersBlurred: 1, spoilersHidden: 2, chars: text.length });
const all = buildSnapshot({ ...site, stories: [{ storyId: 'st1', chapters: 'all' }] }, content, at);
assert.equal(all.snapshot.stories[0]!.chapters.length, 3, '“every chapter” follows the story as it grows');
const plain = buildSnapshot({ ...site, maps: [] }, content, at).snapshot;
assert.ok(!plain.cards[0]!.html.includes('data-site-block'), 'without its map, a card’s map block goes');

// ---- Search ----
assert.equal(searchSite(snapshot, 'mira')[0]?.id, 'mira');
assert.equal(searchSite(snapshot, 'SALTMÄRCH')[0]?.id, 'salt', 'capitals and accents are forgiven');
assert.equal(searchSite(snapshot, 'saltmrach')[0]?.id, 'salt', 'a slip of the keys is forgiven');
assert.equal(searchSite(snapshot, 'harrow')[0]?.id, 'harrow');
assert.ok(searchSite(snapshot, 'keeps the light').some((h) => h.id === 'harrow'), 'words in a card’s text are found');
assert.ok(searchSite(snapshot, 'burned').some((h) => h.kind === 'chapter' && h.id === 'c2'), 'words in a chapter are found');
assert.ok(!searchSite(snapshot, 'the ghost').some((h) => h.id === 'ghost') && !searchSite(snapshot, 'nobody knows').length, 'a card kept out can’t be found (words others wrote about it stay theirs)');
assert.equal(editDistance('saltmrach', 'saltmarch'), 2);
assert.equal(editDistance('abc', 'abcdef', 1), 2, 'stops counting past the most');

// Stage 10: a map's decorations, curved labels, style and furniture reach readers; hidden layers' and kept-out cards' don't.
{
  const m0 = (content.maps as never as { layers: { id: string }[] }[])[0]!;
  const layer = m0.layers[0]!.id;
  const decorated = {
    ...content,
    maps: (content.maps as never[]).map((m: Record<string, unknown>) => ({
      ...m,
      layers: [...(m.layers as object[]), { id: 'secret-layer', name: 'Notes', hidden: true }],
      decorations: [{ id: 'd1', layerId: layer, asset: 'castle', x: 50, y: 50, size: 40, rotation: 0, opacity: 1 }, { id: 'd2', layerId: 'secret-layer', asset: 'skull', x: 60, y: 60, size: 40, rotation: 0, opacity: 1 }],
      labels: [...(m.labels as object[]), { id: 'arc', layerId: layer, x: 100, y: 100, text: 'The Arc Hills', style: { font: 'serif', size: 20, color: '#000000', outline: '#ffffff', outlineWidth: 2, rotation: 0 }, curve: 40 }],
      carto: { style: 'night', frame: 'double', title: { spot: 'top', look: 'banner', size: 1 }, legend: { spot: 'bottom-right' } },
    })),
  } as never;
  const snapMap = buildSnapshot(site, decorated, at).snapshot.maps[0]!;
  assert.equal(snapMap.filter, 'brightness(0.55) saturate(0.6)', 'the map’s style');
  assert.ok(snapMap.back?.includes('#1b2a5a'), 'its tint');
  assert.ok(snapMap.under?.includes('translate(50 50)') && !snapMap.under.includes('translate(60 60)'), 'its decorations, but not a hidden layer’s');
  assert.ok(snapMap.under?.includes('The Arc Hills') && !snapMap.labels.some((l) => l.text === 'The Arc Hills'), 'a curved label goes with the decorations, not twice');
  assert.ok(snapMap.over?.includes('<text') && snapMap.over.includes('Castle') && !snapMap.over.includes('Giant skull'), 'its title and legend, the legend without what’s hidden');
}

// Stage 21: what's inside reaches readers as they may have it; a locked one only sealed, its word never published.
{
  const m0 = (content.maps as never as { layers: { id: string }[] }[])[0]!;
  const layer = m0.layers[0]!.id;
  const inside = [
    { id: 't1', kind: 'letter', title: 'To Mira', text: 'The key is under the stair.', show: 'shown' },
    { id: 't2', kind: 'diary', title: 'Her diary', text: 'Nobody must know.', show: 'hidden' },
    { id: 't3', kind: 'note', title: 'A riddle', text: 'Three crows.', show: 'blurred' },
  ];
  const furnished = {
    ...content,
    maps: (content.maps as never[]).map((m: Record<string, unknown>) => ({
      ...m,
      decorations: [
        { id: 'chest', layerId: layer, asset: 'storage-chest', x: 50, y: 50, size: 40, rotation: 0, opacity: 1, inside, url: 'https://example.com/lore' },
        { id: 'safe', layerId: layer, asset: 'safe', x: 90, y: 90, size: 40, rotation: 0, opacity: 1, inside, lock: { word: 'Corvid', hint: 'The birds' } },
      ],
    })),
  } as never;
  const built = buildSnapshot(site, furnished, at);
  const spots = built.snapshot.maps[0]!.spots!;
  const chest = spots.find((s) => s.x === 50)!;
  assert.deepEqual(chest.inside!.map((t) => t.title), ['To Mira', 'A riddle'], 'readers get what’s shown and blurred, not what’s hidden');
  assert.equal(chest.inside![1]!.blurred, true, 'a blurred thing stays blurred until opened');
  assert.equal(chest.url, 'https://example.com/lore', 'and its link');
  assert.ok(!JSON.stringify(built.snapshot).includes('Nobody must know'), 'a hidden thing’s words are nowhere in the site');
  const sealedSite = await sealLocked(built);
  const safe = sealedSite.snapshot.maps[0]!.spots!.find((s) => s.x === 90)!;
  const json = JSON.stringify(sealedSite.snapshot);
  assert.ok(safe.locked?.sealed.data && safe.locked.hint === 'The birds' && !safe.inside && !safe.toSeal, 'a locked one is sealed, with its hint');
  assert.ok(!json.includes('Corvid') && !json.includes('under the stair.","show') && json.split('The key is under the stair').length === 2, 'its word is never published, and its words only where they’re open');
  assert.deepEqual(((await unseal(safe.locked!.sealed, 'corvid')) as { title: string }[]).map((t) => t.title), ['To Mira', 'A riddle'], 'the word opens it');
}

// Stage 22: journeys on a site's maps, a planet repeated, a locked thing's pictures sealed, an own asset as a pin's look.
{
  const m0 = (content.maps as never as Record<string, unknown>[])[0]!;
  const journey = (id: string, cardId?: string) => ({ id, worldId: 'w1', kind: 'journey', name: id, ...(cardId ? { cardId } : {}), color: 'rose', stops: [{ id: `${id}-a`, mapId: 'map1', x: 100, y: 100 }, { id: `${id}-b`, mapId: 'map1', x: 600, y: 300 }], legs: [{ way: 'walk' }], createdAt: at, createdBy: 'me', updatedAt: at, updatedBy: 'me' });
  const withJourneys = { ...content, journeys: [journey('j-mira', 'mira'), journey('j-ghost', 'ghost')] } as never as WorldContent;
  const over = buildSnapshot(site, withJourneys, at).snapshot.maps[0]!.over ?? '';
  assert.equal(over.split('<polyline').length - 1, 2, 'a journey of a card in the site is drawn on its map (trail and its light edge), one of a card kept out isn’t');
  assert.ok(!(buildSnapshot(cleanSite({ ...site, noJourneys: true })!, withJourneys, at).snapshot.maps[0]!.over ?? '').includes('<polyline'), 'a site can leave journeys off');
  const planet = { ...withJourneys, maps: [{ ...m0, painted: { cols: 10, rows: 6, gridFile: 'file-g', seed: 1, around: 'sea', roughness: 'natural', lines: [], wrap: true } }] } as never as WorldContent;
  const pm = buildSnapshot(site, planet, at).snapshot.maps[0]!;
  assert.equal(pm.wrap, true, 'a planet says so, for the reader to draw it on round');
  assert.ok((pm.over ?? '').includes('translate(-1000 0)'), 'its trails are repeated east and west');
  const layer = (m0.layers as { id: string }[])[0]!.id;
  const locked = {
    ...content,
    world: { ...world, assets: [{ id: 'own-lamp1234', name: 'Lamp', group: 'own', fileId: 'file-lamp', type: 'image/png', width: 64, height: 64 }] },
    maps: [{
      ...m0,
      pins: [...(m0.pins as object[]), { id: 'p-own', layerId: layer, x: 400, y: 400, name: 'The Lamp', size: 'm', asset: 'own-lamp1234' }],
      decorations: [
        { id: 'box', layerId: layer, asset: 'storage-chest', x: 70, y: 70, size: 40, rotation: 0, opacity: 1, inside: [{ id: 'pic', kind: 'object', title: 'A portrait', picture: 'file-secret-portrait', show: 'shown' }], lock: { word: 'Wren' } },
        { id: 'open', layerId: layer, asset: 'storage-chest', x: 120, y: 120, size: 40, rotation: 0, opacity: 1, inside: [{ id: 'pic2', kind: 'object', title: 'A map', picture: 'file-open-map', show: 'shown' }] },
      ],
    }],
  } as never as WorldContent;
  const built = buildSnapshot(site, locked, at);
  const own = built.snapshot.maps[0]!.pins.find((p) => p.name === 'The Lamp')!;
  assert.ok(own.ownAsset && !own.asset && built.files.some((f) => f.ref === own.ownAsset && 'fileId' in f.from && f.from.fileId === 'file-lamp'), 'a pin that looks like an own asset carries its picture as a site file');
  assert.ok(built.files.some((f) => 'fileId' in f.from && f.from.fileId === 'file-open-map'), 'an open thing’s picture is a site file');
  assert.ok(!built.files.some((f) => 'fileId' in f.from && f.from.fileId === 'file-secret-portrait'), 'a locked thing’s picture is never one of the site’s files');
  const sealed = await sealLocked(built, async (fileId) => (fileId === 'file-secret-portrait' ? 'data:image/webp;base64,UklGRlNFQ1JFVA==' : null));
  const box = sealed.snapshot.maps[0]!.spots!.find((s) => s.x === 70)!;
  assert.ok(!JSON.stringify(sealed.snapshot).includes('UklGRlNFQ1JFVA') && !JSON.stringify(sealed.snapshot).includes('file-secret-portrait'), 'its picture is only inside what’s sealed');
  const opened = (await unseal(box.locked!.sealed, 'wren')) as { pictureData?: string; pictureFile?: string }[];
  assert.equal(opened[0]!.pictureData, 'data:image/webp;base64,UklGRlNFQ1JFVA==', 'and the word opens it');
  assert.equal(opened[0]!.pictureFile, undefined);
}

console.log('sites: settings, addresses, readers’ text, the snapshot, search');
