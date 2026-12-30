#!/usr/bin/env node
// The games' gear pictures: brings art in as WebP for LiferOS and LiferCompanion.
//
//   node scripts/games-gear.mjs --from <folder>
//
// Every piece in docs/games/gear-art.md (its `id` column) is looked for in <folder> as either
//   - <id>.png, or
//   - anything ending in _<id with underscores>.png (the export's own names, such as
//     the_keeper_s_lamp_keeper_lamp.png), as a file or as a folder holding one PNG (screen.png).
// Each is checked (square, at least 512 px, a transparent background) and written as
//   public/games/gear/<id>.webp      512 px: a piece's own sheet (240 px on the computer, 160 dp on the phone)
//   public/games/gear/<id>-256.webp  256 px: stash tiles and the worn grid (48 dp)
// The pictures are MIT with LiferOS. Running it again replaces what's there; pieces
// missing from <folder> are listed and the ones already in public/games/gear are left alone.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'public', 'games', 'gear');
const BRIEF = path.join(root, 'docs', 'games', 'gear-art.md');
const SIZES = [
  { px: 512, name: (id) => `${id}.webp` },
  { px: 256, name: (id) => `${id}-256.webp` },
];

/** Every piece's id, in the brief's order: the first column of its tables. */
const IDS = [...readFileSync(BRIEF, 'utf8').matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);

const underscored = (id) => `_${id.replace(/-/g, '_')}.png`;

/** Pieces renamed after the art was drawn (2026-12-07): the new id, and the old one its file may still carry. */
const FORMERLY = { 'keeper-helm': 'keeper-lamp', 'keeper-ring': 'keeper-circlet' };

/** The entry in the folder for this id (or the name it had before), or undefined. */
function entryFor(entries, id) {
  return entryNamed(entries, id) ?? (FORMERLY[id] ? entryNamed(entries, FORMERLY[id]) : undefined);
}

/** The entry for exactly this name. A longer name wins (`night-lantern` over `lantern`). */
function entryNamed(entries, id) {
  const exact = entries.find((e) => e.toLowerCase() === `${id}.png`);
  if (exact) return exact;
  const longer = [...IDS, ...Object.values(FORMERLY)].filter((other) => other !== id && other.endsWith(id));
  return entries.find((e) => {
    const name = e.toLowerCase();
    return name.endsWith(underscored(id)) && !longer.some((other) => name.endsWith(underscored(other)));
  });
}

/** The PNG itself: the entry, or the one PNG in the entry's folder. */
function pngOf(from, entry) {
  const full = path.join(from, entry);
  if (!statSync(full).isDirectory()) return full;
  const pngs = readdirSync(full).filter((f) => f.toLowerCase().endsWith('.png'));
  if (pngs.length !== 1) throw new Error(`${entry} holds ${pngs.length} PNG files; it should hold one.`);
  return path.join(full, pngs[0]);
}

/** What's wrong with a picture, in words (empty when it's fine). */
async function problemsWith(file) {
  const problems = [];
  const meta = await sharp(file).metadata();
  if (meta.width !== meta.height) problems.push(`it's ${meta.width} × ${meta.height}, not square`);
  if (Math.min(meta.width, meta.height) < 512) problems.push(`it's ${meta.width} px, smaller than 512`);
  if (!meta.hasAlpha) problems.push('it has no transparent background');
  else {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const corners = [0, info.width - 1, (info.height - 1) * info.width, info.height * info.width - 1];
    if (corners.some((p) => data[p * 4 + 3] > 8)) problems.push('its corners are not transparent');
  }
  return problems;
}

async function bringIn(file, id) {
  for (const size of SIZES) {
    await sharp(file)
      .resize(size.px, size.px, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
      .webp({ quality: 84, alphaQuality: 90, effort: 6, smartSubsample: true })
      .toFile(path.join(OUT, size.name(id)));
  }
}

const argv = process.argv.slice(2);
const fromAt = argv.indexOf('--from');
if (fromAt < 0) {
  console.log('Usage: node scripts/games-gear.mjs --from <folder>');
  process.exit(1);
}
const from = path.resolve(argv[fromAt + 1] ?? '');
if (!existsSync(from)) throw new Error(`No folder at ${from}.`);
mkdirSync(OUT, { recursive: true });

const entries = readdirSync(from);
const used = new Set();
const missing = [];
const refused = [];
let brought = 0;
for (const id of IDS) {
  const entry = entryFor(entries, id);
  if (!entry) {
    missing.push(id);
    continue;
  }
  used.add(entry);
  const file = pngOf(from, entry);
  const problems = await problemsWith(file);
  if (problems.some((p) => !p.startsWith('its corners'))) {
    refused.push(`${id}: ${problems.join(', ')}`);
    continue;
  }
  if (problems.length) console.log(`! ${id}: ${problems.join(', ')} (brought in anyway)`);
  await bringIn(file, id);
  brought++;
}

console.log(`Brought in ${brought} of ${IDS.length} pieces into public/games/gear.`);
if (missing.length) console.log(`Not in the folder (${missing.length}): ${missing.join(', ')}`);
if (refused.length) console.log(`Not brought in:\n  ${refused.join('\n  ')}`);
const unknown = entries.filter((e) => !used.has(e) && (e.toLowerCase().endsWith('.png') || statSync(path.join(from, e)).isDirectory()));
if (unknown.length) console.log(`Not a piece in the brief (left alone): ${unknown.join(', ')}`);
