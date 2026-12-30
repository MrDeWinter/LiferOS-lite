import assert from 'node:assert/strict';
import { buildNameIndex, findNames, firstMentions, htmlToText, linkedIds, sentenceAround, spotNames, suggestedAliases } from 'WORLDS/names';
import { mentionsOf, linksBetween } from 'WORLDS/backlinks';
import { cleanCard, type Card, type CardType } from 'WORLDS/model';
import { starterTypes } from 'WORLDS/starters';

const at = (n: number) => new Date(Date.UTC(2026, 10, 23, 10, n)).toISOString();
const card = (id: string, name: string, aliases: string[] = [], extra: Partial<Card> = {}, n = 0): Card =>
  cleanCard({ id, worldId: 'w1', name, aliases, typeId: 't-character', html: '', values: {}, createdAt: at(n), updatedAt: at(n), createdBy: 'a', updatedBy: 'a', ...extra })!;

const cards = [
  card('mira', 'Mira Vell', ['Mira'], {}, 1),
  card('harrow', 'Old Harrow', ['Harrow'], {}, 2),
  card('watch', 'The Harbour Watch', ['the Watch', 'Harbour Watch'], { typeId: 't-group' }, 3),
  card('dragon', 'Dragon', [], { typeId: 't-idea' }, 4),
  card('the', 'The', [], {}, 5),
];
const index = buildNameIndex(cards);

// Whole words, the longest name first, capitals kept.
const text = 'Old Harrow met Mira at the gate. mira was not there. The Watch saw Harrow, and the watch did not.';
const found = findNames(text, index);
assert.deepEqual(found.map((m) => `${m.cardId}:${m.text}`), ['harrow:Old Harrow', 'mira:Mira', 'watch:The Watch', 'harrow:Harrow']);
assert.deepEqual(firstMentions(found), [true, true, true, false], 'only each card’s first mention is underlined');
assert.deepEqual(firstMentions(found, new Set(['mira'])), [true, false, true, false], 'a link made by hand counts as the first');

// Plurals and possessives; no names inside other words; common words never link.
assert.deepEqual(findNames('Dragons and a Dragon’s egg; Mirabel; Dragonfly.', index).map((m) => m.text), ['Dragons', 'Dragon’s']);
assert.equal(index.byLower.has('the'), false, 'a card called "The" doesn’t link every "the"');
assert.deepEqual(findNames('Mira Vell and Mira', index).map((m) => m.cardId), ['mira', 'mira'], 'the full name, then the alias');
assert.deepEqual(findNames('Old   Harrow', index).map((m) => m.cardId), ['harrow'], 'any run of spaces');
assert.deepEqual(findNames('Mira and Harrow', index, { terms: new Set(['mira']) }).map((m) => m.cardId), ['harrow'], 'Don’t link here keeps a name plain');

// Two cards with one name: the first one made wins.
const twins = buildNameIndex([card('b', 'Ash', [], {}, 9), card('a', 'Ash', [], {}, 1)]);
assert.equal(findNames('Ash', twins)[0]?.cardId, 'a');

// Text out of the editor's HTML, and links made by hand.
const html = '<p>She saw <span data-card="harrow" class="world-link">the keeper</span> &amp; ran.</p><h3>Later</h3><p>Rain.</p>';
assert.equal(htmlToText(html), 'She saw the keeper & ran.\nLater\nRain.');
assert.deepEqual(linkedIds(html), ['harrow']);
assert.equal(sentenceAround('One. Two is here. Three.', 6), 'Two is here.');

// Name spotting: capitals not at a sentence's start, twice or more, not a card or a common word.
const spotted = spotNames(['They sailed with Ilsa past Tarside. Then Ilsa slept.', 'Monday came. “Ilsa,” said Mira. They burned Tarside for Ilsa. Tarside burned.'], index);
assert.deepEqual(spotted.map((s) => `${s.name}×${s.count}`), ['Ilsa×3', 'Tarside×2']);

// Suggested aliases.
assert.deepEqual(suggestedAliases('Mira Vell', true), ['Mira']);
assert.deepEqual(suggestedAliases('The Sword Coast', false), ['Sword Coast']);

// Mentioned in: by name, by a link made by hand, by a reference property; archived cards don't count.
const types: CardType[] = starterTypes('fantasy');
const world = [
  card('mira', 'Mira Vell', ['Mira'], { html: '<p>Mira grew up in Saltmarch. Mira left.</p>' }, 1),
  card('salt', 'Saltmarch', [], { typeId: 't-place', html: '<p>A stilt city.</p>' }, 2),
  card('tam', 'Tamsin Vell', ['Tamsin'], { html: '<p>Her sister <span data-card="mira">the elder</span> left. <span data-card="salt">Saltmarch</span> stayed.</p>', values: { 'p-from': 'salt' } }, 3),
  card('gone', 'Gone', [], { html: '<p>Saltmarch, Saltmarch.</p>', archived: true }, 4),
];
const wIndex = buildNameIndex(world);
const intoSalt = mentionsOf('salt', world, types, wIndex);
assert.deepEqual(intoSalt.map((m) => `${m.fromId}/${m.via}/${m.times}`), ['mira/text/1', 'tam/text/1', 'tam/property/1'], 'a name linked by hand counts once');
assert.equal(intoSalt[0]?.context, 'Mira grew up in Saltmarch.');
const intoMira = mentionsOf('mira', world, types, wIndex);
assert.deepEqual(intoMira.map((m) => `${m.fromId}/${m.via}/${m.context}`), ['tam/text/Her sister the elder left.']);
assert.deepEqual(linksBetween(world, types, wIndex).map((l) => `${l.from}-${l.to}`).sort(), ['mira-salt', 'tam-mira', 'tam-salt']);

console.log('names, plurals, first mentions, spotting, Mentioned in');
