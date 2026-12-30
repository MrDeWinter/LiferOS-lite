import assert from 'node:assert/strict';
import * as I from 'WORLDS/inside';
import { cleanMap, newMap } from 'WORLDS/maps';

// ---- What's inside, kept ----
const kept = I.cleanInside([
  { id: 'a1', kind: 'letter', title: 'To my brother', text: 'Burn this after reading.', show: 'blurred' },
  { id: 'a1', kind: 'note', title: 'Again' },
  { id: 'a2', kind: 'nope', title: '', text: '' },
  { id: 'a3', kind: 'object', title: '', cardId: 'card-key' },
  { id: 'a4', title: 'Ledger', show: 'secret' },
]);
assert.deepEqual(kept.map((t) => [t.id, t.kind, t.title, t.show]), [['a1', 'letter', 'To my brother', 'blurred'], ['a3', 'object', 'A thing', 'shown'], ['a4', 'note', 'Ledger', 'shown']], 'things are kept once each, with something in them, a kind and who sees them');
assert.equal(I.cleanInside(Array.from({ length: 90 }, (_, i) => ({ id: `t${i}`, title: `T${i}` }))).length, I.INSIDE_LIMITS.things, 'forty things at most');
assert.deepEqual(I.forReaders([...kept, { id: 'h', kind: 'diary', title: 'Secret diary', show: 'hidden' }]).map((t) => t.id), ['a1', 'a3', 'a4'], 'readers never get what’s hidden');
assert.equal(I.cleanLock({ word: '  ', hint: 'x' }), undefined, 'a lock needs a word');
assert.deepEqual(I.cleanLock({ word: ' Ravenloft ', hint: 'The castle’s name', keyCardId: 'card-key' }), { word: 'Ravenloft', hint: 'The castle’s name', keyCardId: 'card-key' });

// ---- Links ----
assert.equal(I.cleanUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
assert.equal(I.cleanUrl('example.com/page'), 'https://example.com/page', 'an address without its https gets it');
assert.equal(I.cleanUrl('http://old.example.org'), 'http://old.example.org/');
for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///C:/secret.txt', 'blob:https://x/1', 'https://user:pass@example.com', 'localhost', 'not a link', 'ftp://example.com']) assert.equal(I.cleanUrl(bad), undefined, `refused: ${bad}`);
assert.match(I.urlProblem('javascript:alert(1)')!, /http or https/, 'said in words');
assert.equal(I.urlProblem('https://example.com'), null);
assert.equal(I.urlSite('https://www.example.com/x'), 'example.com');

// ---- On a map ----
const m = cleanMap({
  ...newMap({ id: 'map-i', worldId: 'w1', name: 'The Study', picture: { fileId: 'file-1', width: 800, height: 600, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }),
  pins: [{ id: 'p1', layerId: 'layer-1', x: 1, y: 1, name: 'The Archive', size: 'm', url: 'archive.example.com' }, { id: 'p2', layerId: 'layer-1', x: 1, y: 1, name: 'Bad', size: 'm', url: 'javascript:alert(1)' }],
  labels: [{ id: 'l1', layerId: 'layer-1', x: 1, y: 1, text: 'Map shop', style: { font: 'serif', size: 20, color: '#000000', outline: '#ffffff', outlineWidth: 2, rotation: 0 }, url: 'https://maps.example.com' }],
  decorations: [{ id: 'd1', layerId: 'layer-1', asset: 'writing-desk', x: 100, y: 100, size: 60, rotation: 0, opacity: 1, inside: kept, lock: { word: 'Ravenloft' }, url: 'https://example.com/desk' }],
})!;
assert.equal(m.pins[0]!.url, 'https://archive.example.com/', 'a pin keeps its link');
assert.equal(m.pins[1]!.url, undefined, 'never a script');
assert.equal(m.labels[0]!.url, 'https://maps.example.com/', 'a label keeps its link');
assert.equal(m.decorations![0]!.inside!.length, 3, 'a desk keeps what’s inside it');
assert.equal(m.decorations![0]!.lock!.word, 'Ravenloft', 'and its lock');

// ---- Locked: sealed with its word ----
const sealed = await I.seal(I.forReaders(kept), 'Ravenloft');
assert.ok(!JSON.stringify(sealed).includes('Burn this'), 'sealed, the words can’t be read');
assert.deepEqual(await I.unseal(sealed, '  ravenloft '), I.forReaders(kept), 'the word opens it, whatever its case and spaces');
assert.equal(await I.unseal(sealed, 'wrong'), null, 'another word doesn’t');
const again = await I.seal(I.forReaders(kept), 'Ravenloft');
assert.notEqual(again.data, sealed.data, 'sealed afresh each time (a new salt and nonce)');

console.log('what’s inside: kept, links refused unless websites, sealed with a word');
