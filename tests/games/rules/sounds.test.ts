// The games' sounds (src/lib/games/sounds.ts): every sound has its file in public/games/sounds (made by
// scripts/games-sounds.mjs, or your own), and what happens in a game says which one it is.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_SOUND_FILES, SOUNDS, actionSound, feedSound, raceSound, soundFiles, togetherSound } from 'LIB/games/sounds';

const dir = path.join(process.cwd(), 'public', 'games', 'sounds');
for (const file of ALL_SOUND_FILES) {
  const at = path.join(dir, `${file}.ogg`);
  assert.ok(fs.existsSync(at), `${file}.ogg is there`);
  const size = fs.statSync(at).size;
  assert.ok(size > 1000 && size < 200_000, `${file}.ogg is a short sound (${size} bytes)`);
}
assert.deepEqual(soundFiles('hit'), ['hit-1', 'hit-2', 'hit-3'], 'hits come in three takes');
assert.equal(ALL_SOUND_FILES.length, SOUNDS.length + 2);

// What happens says which sound.
const known = new Set<string>(SOUNDS);
const feed = (kind: string, critical = false) => feedSound({ kind: kind as never, critical });
assert.equal(feed('hit'), 'hit');
assert.equal(feed('hit', true), 'critical');
assert.equal(feed('rally'), 'rally');
assert.equal(feed('won'), 'victory');
assert.equal(feed('note'), null, 'a plain note is quiet');
for (const kind of ['hit', 'won', 'rally', 'escaped', 'drop', 'broke']) assert.ok(known.has(feed(kind) as string), `${kind} makes a sound`);
assert.equal(raceSound({ kind: 'ghost' }), null, 'the ghost runs quietly');
assert.equal(raceSound({ kind: 'stumble' }), 'stumble');
assert.equal(togetherSound('snared'), 'stumble');
assert.equal(actionSound('gear-sell'), 'coin');
assert.equal(actionSound('gear-mend'), 'mend');
assert.equal(actionSound('raid-start'), null);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ogg'));
assert.deepEqual(files.map((f) => f.replace(/\.ogg$/, '')).sort(), [...ALL_SOUND_FILES].sort(), 'no sound file is left over');
console.log(`${ALL_SOUND_FILES.length} sound files, and what each moment sounds like`);
