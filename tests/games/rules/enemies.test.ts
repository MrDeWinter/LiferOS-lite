// The raid's bosses in their poses (enemies.ts' enemyPicture, brought in by scripts/games-enemies.mjs): every
// enemy has each pose moving and still in public/games/pictures (idle looping, a hit or strike played once, the stills
// not moving), and the replay's moments say which pose each lands in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ENEMIES, ENEMY_POSES, enemyPicture, poseForMoment, type EnemyId } from 'LIB/games/enemies';

const pub = path.join(process.cwd(), 'public');

/** A WebP's loop count, or null when it doesn't move (no ANIM chunk). */
function loopsOf(bytes: Buffer): number | null {
  assert.equal(bytes.toString('latin1', 0, 4), 'RIFF');
  assert.equal(bytes.toString('latin1', 8, 12), 'WEBP');
  const at = bytes.indexOf('ANIM', 12, 'latin1');
  return at < 0 ? null : bytes.readUInt16LE(at + 12);
}

let files = 0;
for (const id of Object.keys(ENEMIES) as EnemyId[]) {
  assert.equal(enemyPicture(id), ENEMIES[id].picture, `${id}: standing still is its picture`);
  for (const pose of ENEMY_POSES) {
    for (const moving of [false, true]) {
      const name = enemyPicture(id, pose, moving);
      const at = path.join(pub, name);
      assert.ok(fs.existsSync(at), `${id}: ${name} is there`);
      const bytes = fs.readFileSync(at);
      const loops = loopsOf(bytes);
      if (moving) {
        assert.ok(bytes.length > 100_000 && bytes.length < 3_000_000, `${name} is a moving picture of a sensible size (${bytes.length} bytes)`);
        assert.equal(loops, pose === 'idle' ? 0 : 1, `${name} ${pose === 'idle' ? 'loops' : 'plays once'}`);
      } else {
        assert.ok(bytes.length > 10_000 && bytes.length < 400_000, `${name} is a still of a sensible size (${bytes.length} bytes)`);
        assert.equal(loops, null, `${name} doesn't move`);
      }
      files += 1;
    }
  }
}
assert.equal(enemyPicture('wolf-rider', 'hit', true), '/games/pictures/goblin-wolf-rider-hit.webp');
assert.equal(enemyPicture('wolf-rider', 'hit'), '/games/pictures/goblin-wolf-rider-hit-still.webp');
assert.equal(enemyPicture('goblin-king', 'strike', true), '/games/pictures/goblin-warlord-strike.webp');
assert.equal(enemyPicture('goblin-king', 'idle', true), '/games/pictures/goblin-warlord-idle.webp');

// What the person did lands as a hit; a rally as a strike; the rest as it stands.
for (const kind of ['hit', 'good']) assert.equal(poseForMoment(kind), 'hit', kind);
for (const kind of ['rally']) assert.equal(poseForMoment(kind), 'strike', kind);
for (const kind of ['won', 'note', 'escaped', 'drop', 'broke']) assert.equal(poseForMoment(kind), 'idle', kind);

console.log(`${files} enemy pictures, moving and still, and which pose each moment lands in`);
