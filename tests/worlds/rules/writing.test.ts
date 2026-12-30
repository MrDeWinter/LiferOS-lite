import assert from 'node:assert/strict';
import { cleanBook, cleanJacket, DEFAULT_BOOK, isSceneBreakText, jacketLayout, jacketPixels, pagesFor } from 'WORLDS/writing';
import { addDraft, chapterHeads, chaptersOf, cleanChapter, cleanStory, countWords, draftOf, HISTORY_EVERY_MS, newChapter, newStory, readingTime, removeDraft, restoreDraft, storyWords, withinSize, writeDraft, WRITING_LIMITS, cardsInOrder } from 'WORLDS/writing';
import { cleanItem } from 'WORLDS/items';

// ---- Words, counted the way a word processor counts them ----
assert.equal(countWords('Mira had not meant to come back.'), 7);
assert.equal(countWords('A well-known smuggler didn’t care — not once.'), 7, 'hyphens and apostrophes keep a word one; a dash alone isn’t a word');
assert.equal(countWords('salt/tar/rope'), 3);
assert.equal(countWords('It was 412 SA… or so.'), 6);
assert.equal(countWords('   '), 0);
assert.equal(readingTime(2500), '10 minutes');
assert.equal(readingTime(30_000), '2 hours');

// ---- A story and its chapters ----
const at = (m: number) => new Date(Date.UTC(2026, 10, 25, 9, m)).toISOString();
const story = newStory({ id: 's1', worldId: 'w1', name: 'The Salt Road', by: 'a', at: at(0) });
const pro = newChapter({ id: 'c0', worldId: 'w1', storyId: 's1', title: 'Before', label: 'Prologue', html: '<p>Rain on the marsh.</p>', by: 'a', at: at(0) });
const one = newChapter({ id: 'c1', worldId: 'w1', storyId: 's1', title: 'Low Tide', html: '<p>Mira had not meant to come back to Saltmarch.</p>', by: 'a', at: at(1) });
const two = newChapter({ id: 'c2', worldId: 'w1', storyId: 's1', title: 'The Ledger', by: 'a', at: at(2) });
const loose = newChapter({ id: 'c3', worldId: 'w1', storyId: 's1', title: 'Unlisted', by: 'a', at: at(3) });
const ordered = chaptersOf({ ...story, chapterIds: ['c0', 'c2', 'c1'] }, [one, two, pro, loose]);
assert.deepEqual(ordered.map((c) => c.id), ['c0', 'c2', 'c1', 'c3'], 'the story’s order, with ones it doesn’t list yet at the end');
const heads = chapterHeads(ordered);
assert.deepEqual([...heads.values()], ['Prologue', 'Chapter 1', 'Chapter 2', 'Chapter 3'], 'a labelled chapter is outside the count');
assert.equal(storyWords([pro, one]), 4 + 9);

// ---- Drafts and their history ----
let c = writeDraft(one, 'draft-1', '<p>Mira came back.</p>', at(5));
assert.equal(draftOf(c).words, 3);
assert.equal(draftOf(c).history.length, 1, 'the text before goes into the history the first time');
c = writeDraft(c, 'draft-1', '<p>Mira came back at dusk.</p>', at(6));
assert.equal(draftOf(c).history.length, 1, 'not again within ten minutes');
c = writeDraft(c, 'draft-1', '<p>Mira came back at dusk, alone.</p>', new Date(Date.parse(at(6)) + HISTORY_EVERY_MS + 1000).toISOString());
assert.equal(draftOf(c).history.length, 2, 'but again after ten minutes');
const kept = draftOf(c).history[1]!;
c = restoreDraft(c, 'draft-1', kept.at, at(30));
assert.equal(draftOf(c).html, kept.html, 'an earlier state put back');
assert.ok(draftOf(c).history.some((h) => h.html === '<p>Mira came back at dusk, alone.</p>'), 'what it said goes among the earlier states');
c = addDraft(c, { id: 'd2', name: 'Draft 2', from: 'draft-1', at: at(31) });
assert.equal(c.draftId, 'd2', 'a new draft is the one being written');
assert.equal(draftOf(c).html, draftOf(c, 'draft-1').html, 'starting as a copy');
assert.equal(c.readerDraftId, 'draft-1', 'readers still see the first');
const fewer = removeDraft(c, 'draft-1');
assert.equal(fewer.readerDraftId, 'd2', 'deleting the readers’ draft hands it to the one being written');
assert.throws(() => removeDraft(fewer, 'd2'), /at least one draft/);
assert.throws(() => Array.from({ length: WRITING_LIMITS.drafts + 1 }).reduce<typeof c>((x, _v, i) => addDraft(x, { id: `x${i}`, name: 'x', at: at(40) }), c), /drafts at most/);

// ---- A chapter stays within a row ----
const big = '<p>' + 'word '.repeat(20_000) + '</p>';
let heavy = newChapter({ id: 'c9', worldId: 'w1', storyId: 's1', title: 'Long', html: big, by: 'a', at: at(0) });
for (let i = 0; i < 8; i += 1) heavy = writeDraft(heavy, 'draft-1', big + `<p>${i}</p>`, new Date(Date.parse(at(0)) + (i + 1) * HISTORY_EVERY_MS * 2).toISOString());
const trimmed = withinSize(heavy);
assert.ok(JSON.stringify(trimmed).length * 2 <= WRITING_LIMITS.chapterBytes && draftOf(trimmed).history.length < draftOf(heavy).history.length, 'the oldest history gives way first');
assert.equal(draftOf(trimmed).html, draftOf(heavy).html, 'never the text itself');

// ---- Cleaning ----
const cleaned = cleanChapter({ ...one, draftId: 'nope', readerDraftId: 'nope', when: { y: 411, m: 2 }, notes: [{ id: 'n1', text: 'Too fast?', quote: 'came back' }, { id: 'n2', text: '' }], sound: { fileId: 'file-1', volume: 9 } })!;
assert.equal(cleaned.draftId, 'draft-1');
assert.deepEqual(cleaned.when, { y: 411, m: 2 });
assert.equal(cleaned.notes.length, 1);
assert.equal(cleaned.sound?.volume, 1);
assert.equal(cleanChapter({ id: 'x', worldId: 'w', storyId: 's' })!.drafts.length, 1, 'a chapter always has a draft');
assert.equal(cleanStory({ ...story, cover: 'javascript:x', font: 'Comic Sans!' })!.cover, undefined);
assert.equal(cleanItem({ ...story })?.kind, 'story');
assert.equal(cleanItem({ ...one })?.kind, 'chapter');

// ---- Cards in the order a chapter names them ----
assert.deepEqual(cardsInOrder([{ cardId: 'b', from: 40 }, { cardId: 'a', from: 10 }, { cardId: 'b', from: 5 }], [{ cardId: 'c', at: 20 }]), ['b', 'a', 'c']);

// ---- The book ----
const book = cleanBook({ trim: 'royal', fontSize: 40, lineHeight: 0.5, sceneBreak: 'fleuron', author: '  Sam Carter ', dedication: 'For R.' });
assert.equal(book.trim, 'royal');
assert.equal(book.fontSize, 16, 'type kept between 8 and 16 pt');
assert.equal(book.lineHeight, 1.1);
assert.equal(book.author, 'Sam Carter');
assert.equal(cleanBook({ trim: 'scroll' }).trim, DEFAULT_BOOK.trim);
assert.ok(isSceneBreakText('* * *') && isSceneBreakText('#') && isSceneBreakText(' ~ ') && isSceneBreakText('⁂'), 'scene breaks as authors write them');
assert.ok(!isSceneBreakText('Then she left.') && !isSceneBreakText('') && !isSceneBreakText('3'), 'and not ordinary lines');
const pages300 = pagesFor(90_000, cleanBook({ trim: 'trade' }));
assert.ok(pages300 > 250 && pages300 < 450, `a 90,000-word novel is about 300 trade pages (${pages300})`);
assert.ok(pagesFor(90_000, cleanBook({ trim: 'pocket' })) > pages300, 'more pages in a smaller book');
const paper = jacketLayout(cleanBook({ trim: 'royal' }), cleanJacket({ kind: 'paperback' }), 320);
assert.equal(paper.front, 6);
assert.ok(Math.abs(paper.spine - 0.8) < 0.001, 'the spine: 320 pages at about 0.0025 in');
assert.ok(Math.abs(paper.total - (0.125 * 2 + 12 + 0.8)) < 0.001, 'a paperback’s jacket: bleed, back, spine, front');
const hard = jacketLayout(cleanBook({ trim: 'royal' }), cleanJacket({ kind: 'hardcover' }), 320);
assert.ok(hard.total > paper.total && hard.wrap === 0.75, 'a hardcover wraps round its boards');
assert.deepEqual(jacketPixels(cleanBook({ trim: 'royal' }), cleanJacket({ kind: 'paperback' }), 320), { width: Math.round(paper.total * 300), height: Math.round(paper.height * 300) });
const jacket = cleanJacket({ zoom: 9, x: -4, color: 'red', texture: 'velvet', picture: { fileId: 'file-1', width: 4000, height: 2800 } });
assert.deepEqual([jacket.zoom, jacket.x, jacket.color, jacket.texture, jacket.picture?.fileId], [3, -1, '#2E3B4E', 'none', 'file-1']);
assert.equal(cleanStory({ ...story, book: { trim: 'a5' }, jacket: { kind: 'hardcover' } })!.book?.trim, 'a5');

console.log('words, chapters and labels, drafts and their history, size, cleaning, the book and its jacket');
