import assert from 'node:assert/strict';
import { compareTexts, paragraphsOf } from 'WORLDS/compare';
import * as S from 'WORLDS/spotComments';
import { findWorldCards, parseWorldRef } from 'WORLDS/pageCards';
import { cleanMap, newMap } from 'WORLDS/maps';
import { cleanCanvas, newCanvas } from 'WORLDS/canvas';
import { cleanCard, cleanWorld } from 'WORLDS/model';
import { markdownToHtml } from 'LIB/connector/markdown';

const at = '2026-11-28T10:00:00.000Z';

// ---- Comparing two versions ----
{
  const before = '<p>The tide came in at dusk.</p><p>Mira waited by the old lighthouse.</p><p>Nobody came.</p>';
  const after = '<p>The tide came in at dusk.</p><p>Mira waited, cold, by the broken lighthouse.</p><p>A boat rounded the point.</p><p>Nobody came.</p>';
  assert.deepEqual(paragraphsOf(before), ['The tide came in at dusk.', 'Mira waited by the old lighthouse.', 'Nobody came.']);
  const c = compareTexts(before, after);
  assert.deepEqual(c.rows.map((r) => r.kind), ['same', 'changed', 'new', 'same'], 'paragraphs kept, changed and put in, in order');
  const changed = c.rows[1]!;
  assert.deepEqual(changed.left!.filter((p) => p.mark === 'gone').map((p) => p.text), ['waited', 'old'], 'words taken out are marked on the left');
  assert.deepEqual(changed.right!.filter((p) => p.mark === 'new').map((p) => p.text), ['waited, cold,', 'broken'], 'words put in on the right');
  assert.equal(c.same, 2);
  assert.ok(c.added >= 7 && c.gone === 2, `${c.gone} taken out, ${c.added} put in`);
  const gone = compareTexts('<p>One.</p><p>A paragraph that went entirely away from the story.</p>', '<p>One.</p>');
  assert.deepEqual(gone.rows.map((r) => r.kind), ['same', 'gone'], 'a paragraph taken out shows on the left only');
  assert.equal(compareTexts(before, before).rows.every((r) => r.kind === 'same'), true, 'the same text is the same all through');
  // A long chapter is compared quickly.
  const long = Array.from({ length: 900 }, (_, i) => `<p>Paragraph ${i} says ${'word '.repeat(40)}and ends.</p>`).join('');
  const t0 = Date.now();
  const big = compareTexts(long, long.replace('Paragraph 450 says', 'Paragraph 450 now says'));
  assert.ok(Date.now() - t0 < 3000 && big.rows.filter((r) => r.kind === 'changed').length === 1, 'a chapter of 900 paragraphs is compared in good time');
}

// ---- Comments on spots ----
{
  let list = S.addSpotComment([], { x: 120, y: 80, by: 'me', text: '  Is this the harbour?  ', at });
  assert.equal(list[0]!.text, 'Is this the harbour?');
  assert.throws(() => S.addSpotComment(list, { x: 1, y: 1, by: 'me', text: '   ', at }), /Write something/);
  const id = list[0]!.id;
  list = S.replyToSpot(list, id, { by: 'tam', text: 'Yes, the old one.', at });
  list = S.resolveSpot(list, id, 'me', at);
  assert.ok(list[0]!.resolved, 'resolved');
  list = S.replyToSpot(list, id, { by: 'tam', agent: 'Writer', text: 'One more thing.', at });
  assert.equal(list[0]!.resolved, undefined, 'a new reply opens it again');
  assert.deepEqual(S.maySpot(list[0]!.replies[1]!, 'tam', false), { edit: false, remove: false }, 'nobody changes what an agent wrote but the owner, who may delete it');
  assert.deepEqual(S.maySpot(list[0]!.replies[1]!, 'me', true).remove, true);
  assert.deepEqual(S.maySpot(list[0]!, 'me', false), { edit: true, remove: true }, 'the writer changes and deletes their own');
  list = S.editSpot(list, id, null, 'Is this the old harbour?', at);
  assert.equal(list[0]!.text, 'Is this the old harbour?');
  assert.equal(S.removeSpot(list, id, list[0]!.replies[0]!.id)[0]!.replies.length, 1, 'a reply taken away');
  const kept = S.cleanSpotComments([...list, { id: 'bad', x: 'no', y: 1, by: 'me', text: 'x', at }, { id, x: 1, y: 1, by: 'me', text: 'twice', at }]);
  assert.equal(kept.length, 1, 'comments kept once each, at a point');
  const map = cleanMap({ ...newMap({ id: 'map-c', worldId: 'w1', name: 'Coast', picture: { fileId: 'file-1', width: 1000, height: 800, type: 'image/webp' }, by: 'me', at }), comments: list })!;
  assert.equal(map.comments?.[0]?.replies.length, 2, 'a map keeps its comments');
  const canvas = cleanCanvas({ ...newCanvas({ id: 'canvas-c', worldId: 'w1', name: 'Plot', by: 'me', at }), comments: list })!;
  assert.equal(canvas.comments?.length, 1, 'and a canvas');
}

// ---- A world's cards from Pages ----
{
  const world = cleanWorld({ id: 'w1', name: 'The Shattered Coast', genre: 'fantasy', ownerId: 'me', types: [{ id: 't-char', name: 'Character', plural: 'Characters', icon: 'user', color: 'rose', properties: [] }], createdAt: at, updatedAt: at })!;
  const other = cleanWorld({ id: 'w2', name: 'Albion 1940', genre: 'world-wars', ownerId: 'me', types: [{ id: 't-char', name: 'Character', plural: 'Characters', icon: 'user', color: 'rose', properties: [] }], createdAt: at, updatedAt: at })!;
  const card = (id: string, worldId: string, name: string, aliases: string[] = [], archived = false) => cleanCard({ id, worldId, name, aliases, typeId: 't-char', values: {}, html: '', createdAt: at, updatedAt: at, ...(archived ? { archived: true } : {}) }, world.types)!;
  const cards = [card('mira', 'w1', 'Mira Vell', ['Mira']), card('marcus', 'w2', 'Marcus Hale'), card('old', 'w1', 'Mira the Elder', [], true), card('harrow', 'w1', 'Old Harrow')];
  const found = findWorldCards('mi', [world, other], cards, 'w2');
  assert.deepEqual(found.map((c) => c.cardId), ['mira'], 'cards whose name or alias starts with it, archived ones left out');
  assert.equal(found[0]!.hint, 'Character in The Shattered Coast', 'each says its world');
  assert.deepEqual(findWorldCards('ha', [world, other], cards, 'w2').map((c) => c.cardId), ['marcus', 'harrow'], 'a word in the name counts, the world last open first');
  assert.deepEqual(findWorldCards('', [world, other], cards, 'w2').map((c) => c.cardId), ['marcus'], 'an empty query lists the world last open');
  assert.deepEqual(findWorldCards('mira', [other], cards).length, 0, 'only worlds the person can open');
  assert.deepEqual(parseWorldRef('w1/mira'), { worldId: 'w1', cardId: 'mira' });
  assert.equal(parseWorldRef('javascript:alert(1)'), null);
  // Agents write a link back the way they read it.
  assert.equal(markdownToHtml('See [Mira](worldcard:w1/mira) at the light.'), '<p>See <span data-world-ref="w1/mira">Mira</span> at the light.</p>', 'an agent’s world-card link becomes the page’s link');
  assert.ok(!markdownToHtml('[x](worldcard:w1/<b>)').includes('data-world-ref'), 'only a world and a card');
}

console.log('beyond maps: versions compared side by side, comments on spots, world cards from Pages');
