#!/usr/bin/env node
// The raid's bosses, moving, in their three poses: brings animations in as WebP for LiferOS and LiferCompanion.
//
//   node scripts/games-enemies.mjs --from <folder>
//
// Each enemy (ART below, its picture's name in public/games/pictures) is looked for in <folder> in three poses, as a
// file (.webp, .gif, .png, anything sharp reads) or a folder holding one picture:
//   idle    <name>_animated_idle, <name>_idle or <name>-idle             (as it stands)
//   hit     <name>_attacked, <name>_hit or <name>-hit                    (what the person's hit does to it)
//   strike  <name>_attacking, <name>_attack, <name>-attack or _strike    (when it rallies)
// with the name's words joined by - or _ (Stitch's images/<name>-idle.webp and its export's folders both work). Each
// enemy becomes six pictures:
//   <name>.webp               idle's first frame: the enemy everywhere it stands still (cards, lists, older phones)
//   <name>-idle.webp          idle, moving, looping
//   <name>-hit.webp           hit, moving, played once each time a hit lands
//   <name>-strike.webp        strike, moving, played once
//   <name>-hit-still.webp     each pose's strongest frame (the one furthest from the enemy at rest), for Reduce
//                             Motion and Android's "Remove animations"
//   <name>-strike-still.webp
// at their own size (at most 768 px, the games' other pictures' size), moving ones at quality 78, which keeps every
// frame and its timing at about two thirds of Stitch's size. The pictures are MIT with LiferOS.
// Running it again replaces what's there; an enemy or pose missing from <folder> is listed and
// what's already in public/games/pictures is left alone.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'public', 'games', 'pictures');
const MAX = 768;

/** Every enemy's picture name (enemies.ts' ENEMIES, `PICTURE(...)`). */
const ART = ['slime-soldier', 'abyssal-sentinel', 'king-slime', 'goblin-sentry', 'hobgoblin', 'goblin-wolf-rider', 'goblin-warlord'];

/** Each pose and the endings its file may carry (after the name, words joined by _). */
const POSES = [
  { pose: 'idle', endings: ['_animated_idle', '_idle'] },
  { pose: 'hit', endings: ['_attacked', '_hit'] },
  { pose: 'strike', endings: ['_attacking', '_attack', '_strike'] },
];

const args = process.argv.slice(2);
const from = args[args.indexOf('--from') + 1];
if (!args.includes('--from') || !from || !existsSync(from)) {
  console.error('Usage: node scripts/games-enemies.mjs --from <folder with the enemies’ poses>');
  process.exit(1);
}

const entries = readdirSync(from);
const stem = (e) => e.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/-/g, '_');

/** The picture itself: the entry, or the one file in the entry's folder. */
function pictureOf(entry) {
  const full = path.join(from, entry);
  if (!statSync(full).isDirectory()) return full;
  const files = readdirSync(full).filter((f) => statSync(path.join(full, f)).isFile());
  if (files.length !== 1) throw new Error(`${entry} holds ${files.length} files; it should hold one picture.`);
  return path.join(full, files[0]);
}

const fit = (s) => s.resize(MAX, MAX, { fit: 'inside', withoutEnlargement: true });
/** A frame small, as raw pixels, to compare frames by. */
const thumb = (bytes, page) => sharp(bytes, { page }).resize(96, 96, { fit: 'fill' }).removeAlpha().raw().toBuffer();
/** The frame furthest from `rest` (the idle's first frame), where the pose is strongest. */
async function strongest(bytes, frames, rest) {
  if (!rest || frames === 1) return Math.floor(frames / 2);
  let best = 0;
  let most = -1;
  for (let page = 0; page < frames; page++) {
    const px = await thumb(bytes, page);
    let d = 0;
    for (let i = 0; i < px.length; i++) d += Math.abs(px[i] - rest[i]);
    if (d > most) [most, best] = [d, page];
  }
  return best;
}
/** One frame of a picture, as a still WebP. */
const still = (bytes, page, file) => fit(sharp(bytes, { page })).webp({ quality: 84, effort: 6 }).toFile(path.join(OUT, file));

const missing = [];
const same = [];
const stills = [];
let written = 0;
for (const name of ART) {
  const base = name.replace(/-/g, '_');
  const hashes = {};
  let rest = null;
  for (const { pose, endings } of POSES) {
    const entry = entries.find((e) => endings.some((end) => stem(e) === `${base}${end}`));
    if (!entry) {
      missing.push(`${name} (${pose})`);
      continue;
    }
    const bytes = readFileSync(pictureOf(entry));
    hashes[pose] = createHash('sha256').update(bytes).digest('hex');
    const meta = await sharp(bytes).metadata();
    const frames = meta.pages ?? 1;
    if (meta.width !== (meta.pageHeight ?? meta.height)) console.warn(`  ${name} (${pose}) isn't square (${meta.width} × ${meta.pageHeight ?? meta.height}): it's shown whole, with room around it.`);
    if (frames === 1) stills.push(`${name} (${pose})`);
    // Idle loops; a pose plays once each time it lands (the page and the phone start it again from its first frame).
    const moving = `${name}-${pose}.webp`;
    await fit(sharp(bytes, { animated: frames > 1 }))
      .webp({ quality: 78, effort: 4, ...(frames > 1 ? { loop: pose === 'idle' ? 0 : 1 } : {}) })
      .toFile(path.join(OUT, moving));
    const stillFile = pose === 'idle' ? `${name}.webp` : `${name}-${pose}-still.webp`;
    if (pose === 'idle') rest = await thumb(bytes, 0);
    await still(bytes, pose === 'idle' ? 0 : await strongest(bytes, frames, rest), stillFile);
    written += 2;
    const ms = (meta.delay ?? []).reduce((a, b) => a + b, 0);
    console.log(`  ${moving.padEnd(30)} ${meta.width} px, ${frames} frame${frames === 1 ? '' : 's'}${ms ? `, ${(ms / 1000).toFixed(2)} s` : ''}   + ${stillFile}`);
  }
  if (hashes.hit && hashes.hit === hashes.strike) same.push(name);
}

console.log(`\n${written} pictures written to public/games/pictures.`);
if (stills.length) console.log(`Not moving (one frame): ${stills.join(', ')}.`);
if (same.length) console.log(`The same picture for being hit and for striking: ${same.join(', ')}.`);
if (missing.length) console.log(`Not in ${from}: ${missing.join(', ')}.`);
