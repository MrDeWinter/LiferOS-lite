import assert from 'node:assert/strict';
import { cardInEra, cleanCard, cleanWorld, hasEraVersion, withChangeIn, withoutEra, withPatchIn, type Card } from 'WORLDS/model';
import { buildWordIndex, cleanLanguage, findWords, inLetters, searchWords } from 'WORLDS/dictionary';
import { convertLinks, noteName, planNotes, readCsv, readFrontmatter, typeForFolder, typeOfNote } from 'WORLDS/importNotes';
import { answersAsSections, guidedBrief, guideFor, isEmptyCard, sectionsFrom, sectionsHtml } from 'WORLDS/guided';
import { blankGrid, brush, brushStroke, cleanPainted, landShare, nearestLine, seeded, smoothLine, terrainIndex, thinLine } from 'WORLDS/paint';
import { cleanMap } from 'WORLDS/maps';
import { remapIds } from 'WORLDS/worldZip';
import { starterTypes } from 'WORLDS/starters';

// ---- Eras and the world's look ----
const world = cleanWorld({
  id: 'w1',
  name: 'Coast',
  ownerId: 'a',
  types: starterTypes('fantasy'),
  eras: [
    { id: 'era-old', name: 'The Old Kingdom', start: { y: -300 }, hue: 400, theme: { dim: 2, headingFont: 'Bad Font!', grain: true } },
    { id: 'era-old', name: 'A second with the same id' },
    { id: 'era-none', name: '   ' },
    { id: 'era-new', name: 'After the Flood', note: 'Everything changed.' },
  ],
  theme: { background: 'file-abc123', dim: 0.1, bodyFont: 'satoshi', grain: 'yes' },
})!;
assert.deepEqual(world.eras?.map((e) => e.id), ['era-old', 'era-new'], 'eras keep one per id, and need a name');
assert.equal(world.eras?.[0]?.hue, 40, 'a hue wraps round the circle');
assert.deepEqual(world.eras?.[0]?.theme, { dim: 0.95, grain: true }, 'an era’s look is cleaned: dim within 0.3–0.95, a font slug or nothing');
assert.deepEqual(world.theme, { background: 'file-abc123', dim: 0.3, bodyFont: 'satoshi' }, 'the world’s look: only true turns grain on');

const type = world.types[0]!;
const card = cleanCard(
  {
    id: 'card-mira',
    worldId: 'w1',
    name: 'Mira',
    typeId: type.id,
    html: '<p>A sailor.</p>',
    values: {},
    eras: { 'era-old': { name: 'Young Mira', html: '<p>A child of the docks.</p>', gone: false, picture: 'javascript:no' }, 'bad id!': { name: 'x' }, 'era-new': { gone: true } },
  },
  world.types,
)!;
assert.deepEqual(Object.keys(card.eras ?? {}).sort(), ['era-new', 'era-old'], 'a version needs an era id');
assert.equal(card.eras?.['era-old']?.picture, undefined, 'only a picture as data is kept');
assert.equal(cardInEra(card, 'era-old').name, 'Young Mira', 'in an era, its version’s name');
assert.equal(cardInEra(card, 'era-old').html, '<p>A child of the docks.</p>');
assert.equal(cardInEra(card, null).name, 'Mira', 'with no era open, the card as it always is');
assert.equal(cardInEra(card, 'era-unknown'), card, 'an era without a version shows the card as it always is');
assert.equal(card.eras?.['era-new']?.gone, true, 'a card can be gone in an era');
assert.ok(hasEraVersion(card, 'era-old') && !hasEraVersion(card, 'era-x') && !hasEraVersion(card, null));

const plain = withChangeIn(card, 'era-x', { name: 'Mira Vell' });
assert.equal(plain.name, 'Mira Vell', 'a change in an era without a version is the card’s own');
const started = withChangeIn(card, 'era-x', { html: '<p>Then.</p>' }, { start: true });
assert.equal(started.eras?.['era-x']?.html, '<p>Then.</p>', 'start: true makes the era’s version');
assert.equal(started.html, card.html, '…and leaves the card as it always is alone');
const back = withChangeIn(card, 'era-new', { gone: false });
assert.equal(back.eras?.['era-new']?.gone, undefined, 'gone: false brings the card back in that era');

const patched = withPatchIn(card, 'era-old', { html: '<p>Changed then.</p>', aliases: ['M'], secret: true } as Partial<Card>);
assert.equal(patched.eras?.['era-old']?.html, '<p>Changed then.</p>', 'the card page’s text goes into the era’s version');
assert.deepEqual(patched.aliases, ['M'], 'other names are the card’s own');
assert.equal(patched.secret, true);
assert.equal(patched.html, card.html);
assert.equal(withPatchIn(card, null, { html: '<p>x</p>' }).html, '<p>x</p>');
const noPicture = withPatchIn({ ...card, eras: { 'era-old': { picture: 'data:image/webp;base64,AA' } } }, 'era-old', { picture: undefined } as Partial<Card>);
assert.equal(noPicture.eras?.['era-old']?.picture, undefined, 'taking the picture away in an era takes it away there');
const without = withoutEra(withoutEra(card, 'era-old'), 'era-new');
assert.equal(without.eras, undefined, 'the last version gone, no eras are kept');
assert.equal(withoutEra(card, 'era-x'), card);

// ---- Languages ----
const lang = cleanLanguage({
  id: 'lang-1',
  worldId: 'w1',
  name: 'Old Tongue',
  script: { letters: { th: 'ᚦ', a: 'ᚨ', ' ': '' }, fontFileId: 'file-font1' },
  words: [
    { id: 'w1', word: 'Thalor', meaning: 'the sea', kind: 'noun', pronunciation: 'THAH-lor' },
    { id: 'w2', word: 'an', meaning: 'and' },
    { id: 'w2', word: 'duplicate', meaning: 'x' },
    { id: 'w3', word: 'vel ash', meaning: 'safe harbour', kind: 'phrase' },
    { id: 'w4', word: '', meaning: 'nothing' },
    { id: 'w5', word: 'q', meaning: 'too short to point out' },
    { id: 'w6', word: 'mira', meaning: 'star', kind: 'unknown-kind' },
  ],
})!;
assert.deepEqual(lang.words.map((w) => w.id), ['w1', 'w2', 'w3', 'w5', 'w6'], 'one word per id, and a word needs letters');
assert.equal(lang.words.find((w) => w.id === 'w6')?.kind, undefined, 'an unknown kind of word is left out');
assert.deepEqual(lang.script?.letters, { th: 'ᚦ', a: 'ᚨ' }, 'a sign for nothing is left out');
assert.equal(inLetters(lang.script, 'Thata'), 'ᚦᚨtᚨ', 'longest letter groups first, any case');
assert.equal(inLetters(undefined, 'Thata'), 'Thata');
const index = buildWordIndex([lang]);
const found = findWords('Thalor and the vel  ash; Thalorian is not a word, nor is q.', index);
assert.deepEqual(found.map((f) => f.lower), ['thalor', 'vel ash'], 'whole words only, phrases across spaces, one-letter words never');
assert.equal(findWords('anything', buildWordIndex([])).length, 0);
assert.deepEqual(searchWords(lang, 'sea').map((w) => w.word), ['Thalor'], 'searching meanings');
assert.equal(searchWords(lang, 'an')[0]?.word, 'an', 'the word itself first');
assert.equal(cleanLanguage({ id: 'x', worldId: 'w1', name: '' }), null, 'a language needs a name');

// ---- Bringing notes in ----
assert.equal(noteName('Places/Saltmarch 0123456789abcdef0123456789abcdef.md'), 'Saltmarch', 'Notion’s id comes off a name');
const fm = readFrontmatter('---\naliases: [Mira V, Vell]\nborn: 399 AS\ntags:\n  - captain\n  - sailor\n---\n# Mira\nText');
assert.deepEqual(fm.fields, [['aliases', ['Mira V', 'Vell']], ['born', '399 AS'], ['tags', ['captain', 'sailor']]]);
assert.equal(fm.rest, '# Mira\nText');
assert.deepEqual(readCsv('Name,Born\n"Vell, Mira",399\nOlek,401\n'), [{ Name: 'Vell, Mira', Born: '399' }, { Name: 'Olek', Born: '401' }], 'quoted commas stay in their column');
const all = new Set(['Places/Saltmarch.md', 'Pictures/coast.png', 'People/Mira.md']);
const byName = new Map([...all].map((p) => [(p.split('/').pop() ?? '').toLowerCase(), p]));
const conv = convertLinks('Born in [[Saltmarch|the marsh town]], friend of [[Mira#Early]].\n![[coast.png|300]]\n![alt](https://x.test/a.png)', 'People/Olek.md', all, byName);
assert.equal(conv.body, `Born in the marsh town, friend of Mira.\n![](picture:${encodeURIComponent('Pictures/coast.png')})\n![alt](https://x.test/a.png)`, 'links become their words; pictures in the vault become picture: links; web pictures stay');
assert.deepEqual(conv.pictures, ['Pictures/coast.png']);
const types = world.types;
const peopleType = typeForFolder('People', types);
assert.ok(peopleType && /charac|person|people/i.test(types.find((t) => t.id === peopleType)!.name), 'a People folder is the world’s characters');
assert.equal(typeForFolder('Recipes', types), null, 'a folder like nothing in the world has no type yet');
const vault = planNotes(
  [
    { path: 'Vault/.obsidian/app.json', text: '{}' },
    { path: 'Vault/People/Mira.md', text: '---\naliases: [Captain Vell]\ntype: Character\nborn: 399 AS\n---\n# Mira\nSails [[Saltmarch]].' },
    { path: 'Vault/Places/Saltmarch.md', text: 'A town.' },
    { path: 'Vault/Places/Saltmarch/Old Docks.md', text: 'Rotting piers.' },
    { path: 'Vault/Pictures/coast.png' },
    { path: 'Vault/notes.pdf' },
  ],
  world,
);
assert.equal(vault.source, 'obsidian');
const mira = vault.notes.find((n) => n.name === 'Mira')!;
assert.deepEqual(mira.aliases, ['Captain Vell']);
assert.deepEqual(mira.fields, [['born', '399 AS']]);
assert.equal(mira.body, 'Sails Saltmarch.', 'its title isn’t repeated as a heading');
assert.equal(mira.folder, 'People', 'a zip of one folder: that folder is the vault');
assert.equal(vault.notes.find((n) => n.name === 'Old Docks')?.parentPath, 'Places/Saltmarch.md', 'a note in a note’s folder is part of it');
assert.equal(vault.ignored, 2, 'the picture nobody shows and the PDF are left out');
const folderTypes = Object.fromEntries(vault.folders.map((f) => [f.folder, f.typeId]));
assert.ok(typeOfNote(mira, folderTypes, types), 'a note’s type field picks its type');
const notion = planNotes([{ path: 'Export/People 0123456789abcdef0123456789abcdef.csv', text: 'Name,Role\nMira,Captain\nOlek,Cook\n' }, { path: 'Export/People 0123456789abcdef0123456789abcdef/Mira 0123456789abcdef0123456789abcdee.md', text: '# Mira\nRole: Captain\n\nShe sails.' }], world);
assert.equal(notion.source, 'notion');
assert.equal(notion.notes.length, 2, 'a database row without a page becomes a note of its own');
assert.ok(notion.notes.find((n) => n.name === 'Mira')?.fields.some(([k, v]) => k === 'Role' && v === 'Captain'), 'Notion’s property lines and columns become fields');

// ---- A guided card ----
const g = guideFor(['Character']);
assert.equal(g.kind, 'character');
assert.equal(guideFor(['Spaceship drive']).kind, 'any');
assert.ok(isEmptyCard('<p></p>') && isEmptyCard('<h2>Looks</h2><p></p>', '<h2>Looks</h2><p></p>') && !isEmptyCard('<p>Hi</p>'));
const q0 = g.questions[0]!;
const asIs = answersAsSections(g, { [q0.id]: '  Tall, with salt in her hair.  ', nope: 'ignored' });
assert.deepEqual(asIs, [{ heading: q0.section, text: 'Tall, with salt in her hair.' }], 'without a helper, answers go under their sections as written');
assert.equal(sectionsHtml([{ heading: 'Looks <b>', text: 'One.\n\nTwo & three' }, { heading: 'Empty', text: '  ' }]), '<h2>Looks &lt;b&gt;</h2><p>One.</p><p>Two &amp; three</p>', 'escaped, empty sections left out');
const brief = guidedBrief({ card: 'Mira', type: 'Character', world: 'Coast', guide: g, answers: { [q0.id]: 'Tall.' } });
assert.match(brief.description, /never add a fact/, 'the rules go with every task');
assert.match(brief.description, /They said: Tall\./);
assert.deepEqual(sectionsFrom({ sections: [{ heading: 'Looks', text: 'Tall.' }, { heading: '', text: 'x' }, { heading: 'Odd', text: 5 }], extra: 'ignored' }), [{ heading: 'Looks', text: 'Tall.' }], 'only headings with text');

// ---- Painting a map ----
const cols = 40;
const rows = 30;
const grid = blankGrid(cols, rows);
assert.equal(landShare(grid), 0, 'a new painting is all sea');
assert.equal(brush(grid, cols, rows, 10, 10, 3, 'forest'), 0, 'a terrain paints land only');
const raised = brush(grid, cols, rows, 10, 10, 3, 'land');
assert.ok(raised > 20 && raised < 40, `land raises a round patch (${raised} cells)`);
assert.equal(grid[10 * cols + 10], terrainIndex('grass'), 'raised land is grassland');
brush(grid, cols, rows, 10, 10, 1, 'mountains');
assert.equal(grid[10 * cols + 10], terrainIndex('mountains'));
assert.equal(brush(grid, cols, rows, 10, 10, 3, 'land'), 0, 'land leaves painted land alone');
brushStroke(grid, cols, rows, [0, 25], [39, 25], 1, 'land');
assert.ok(grid[25 * cols + 20]! > 0 && grid[25 * cols + 39]! > 0, 'a stroke paints all along its way');
assert.equal(brush(grid, cols, rows, -5, -5, 2, 'land'), 0, 'off the edge, nothing');
brush(grid, cols, rows, 10, 10, 5, 'sea');
assert.equal(grid[10 * cols + 10], 0, 'sea floods whatever is under it');
assert.ok(landShare(grid) > 0 && landShare(grid) < 0.2);
assert.equal(nearestLine([{ points: [[0, 0], [100, 0]], width: 4 }], 50, 6, 10), 0);
assert.equal(nearestLine([{ points: [[0, 0], [100, 0]], width: 4 }], 50, 30, 10), -1);
assert.deepEqual(thinLine([[0, 0], [1, 0], [2, 0], [9, 0], [10, 0]], 6), [[0, 0], [9, 0], [10, 0]]);
assert.equal(smoothLine([[0, 0], [10, 0], [10, 10]], 1).length, 6, 'Chaikin cuts each corner');
const r1 = seeded(42);
const r2 = seeded(42);
assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()], 'the same seed scatters the same way');
const painted = cleanPainted({ gridFile: 'file-grid1', cols: 400.4, rows: 300, rivers: [{ points: [[1.4, 2], [3, 4], ['x', 5]], width: 99 }, { points: [[1, 1]] }], roads: 'no', seed: -12.6 })!;
const { lines: oldLines, ...rest } = painted;
assert.deepEqual(rest, { gridFile: 'file-grid1', cols: 400, rows: 300, around: 'sea', seed: 13, roughness: 'natural', relief: true, contours: false, peaks: false }, 'a Stage 8 painting is read with Stage 9’s settings');
assert.deepEqual(oldLines.map((l) => ({ kind: l.kind, points: l.points, width: l.width })), [{ kind: 'river', points: [[1, 2], [3, 4]], width: 40 }], 'its rivers become lines: a line needs two points, widths within 1–40');
assert.ok(/^line-/.test(oldLines[0]!.id), 'and each gets an id');
assert.equal(cleanPainted({ gridFile: 'file-1', cols: 5, rows: 300 }), undefined, 'too small a grid isn’t a painting');
const map = cleanMap({ id: 'map-1', worldId: 'w1', kind: 'map', name: 'Coast', picture: { fileId: 'file-pic', width: 1600, height: 1200, type: 'image/webp' }, layers: [{ id: 'layer-1', name: 'Places' }], pins: [], regions: [], points: [], labels: [], painted: { gridFile: 'file-grid1', cols: 400, rows: 300, rivers: [], roads: [], seed: 7 } });
assert.equal(map?.painted?.seed, 7, 'a map keeps its painting');

// ---- A world's zip: new ids everywhere ----
const json = JSON.stringify({ id: 'card-1', worldId: 'world-1', html: '<span data-card="card-12">x</span><div data-world-memo="file-abc123"></div>', parentId: 'card-12' });
const remapped = remapIds(json, new Map([['card-1', 'card-NEW'], ['card-12', 'card-TWELVE'], ['world-1', 'world-X'], ['file-abc123', 'file-zzz999']]));
assert.equal(remapped, JSON.stringify({ id: 'card-NEW', worldId: 'world-X', html: '<span data-card="card-TWELVE">x</span><div data-world-memo="file-zzz999"></div>', parentId: 'card-TWELVE' }), 'whole ids only (card-1 isn’t inside card-12), in fields and in saved text');

console.log('eras, languages, notes, guided cards, painting and zips');
