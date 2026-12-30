// Makes the Training muscle map's drawings from MuscleMap's body diagrams
// (github.com/Jsplice/MuscleMap, MIT: its muscle paths are original traced vector work, ASSET_PROVENANCE.md). Only the
// path data is taken (never its body photographs), rounded to whole units (the drawings are shown a few hundred pixels
// tall), with MuscleMap's copyright and licence carried in both files it writes:
//   src/lib/training/muscleMapData.ts                       (the computer and the website)
//   apps/relay/app/src/main/res/raw/muscle_map.json         (LiferCompanion)
// Run: node scripts/training-musclemap.mjs <a clone of MuscleMap> [--preview <folder>]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');

const source = process.argv[2];
const previewAt = process.argv.indexOf('--preview');
const preview = previewAt > 0 ? process.argv[previewAt + 1] : null;
if (!source || !fs.existsSync(path.join(source, 'packages', 'assets', 'src', 'index.ts'))) {
  console.error('Give a clone of github.com/Jsplice/MuscleMap: node scripts/training-musclemap.mjs <folder>');
  process.exit(1);
}

const licence = fs.readFileSync(path.join(source, 'LICENSE'), 'utf8').split('\n---')[0].trim();
if (!/^MIT License/.test(licence)) throw new Error('MuscleMap’s LICENSE no longer starts “MIT License”: read it again before using its drawings.');
const commit = (() => {
  try {
    const head = fs.readFileSync(path.join(source, '.git', 'HEAD'), 'utf8').trim();
    return head.startsWith('ref:') ? fs.readFileSync(path.join(source, '.git', head.slice(5)), 'utf8').trim() : head;
  } catch {
    return 'unknown';
  }
})();

// MuscleMap's assets as a module (its types are only types, so nothing else is needed).
const bundle = await esbuild.build({ entryPoints: [path.join(source, 'packages', 'assets', 'src', 'index.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', external: ['@musclemap/core'] });
const temp = path.join(ROOT, 'tests', '.out', 'musclemap-assets.mjs');
fs.mkdirSync(path.dirname(temp), { recursive: true });
fs.writeFileSync(temp, bundle.outputFiles[0].text);
const assets = await import(pathToFileURL(temp).href);

/** Path data with every number rounded to a whole unit (a 1024 × 1536 drawing shown a few hundred pixels tall). */
const round = (d) =>
  d
    .replace(/-?\d*\.\d+|-?\d+/g, (n) => String(Math.round(Number(n))))
    .replace(/\s+/g, ' ')
    .trim();

/** The head: the outline's points above the neck (where the outline is narrowest under the head), as a circle. */
function headOf(d) {
  const nums = round(d).match(/-?\d+/g).map(Number);
  const points = [];
  for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);
  const top = Math.min(...points.map((p) => p[1]));
  // Width of the outline at each height under the top, near the middle (the arms are far out).
  const rows = [];
  for (let y = top + 40; y < top + 260; y += 4) {
    const near = points.filter((p) => Math.abs(p[1] - y) <= 3 && Math.abs(p[0] - 512) < 120);
    if (near.length < 2) continue;
    rows.push({ y, w: Math.max(...near.map((p) => p[0])) - Math.min(...near.map((p) => p[0])), x0: Math.min(...near.map((p) => p[0])), x1: Math.max(...near.map((p) => p[0])) });
  }
  // The neck: the narrowest row after the widest part of the head.
  const widest = rows.slice(0, Math.ceil(rows.length / 2)).reduce((a, b) => (b.w > a.w ? b : a), rows[0]);
  const neck = rows.filter((r) => r.y > widest.y).reduce((a, b) => (b.w < a.w ? b : a), rows[rows.length - 1]);
  const head = points.filter((p) => p[1] <= neck.y && Math.abs(p[0] - 512) < 120);
  const x0 = Math.min(...head.map((p) => p[0]));
  const x1 = Math.max(...head.map((p) => p[0]));
  const rx = (x1 - x0) / 2;
  // A face is a little taller than wide; where the neck flares slowly (the female drawings) the outline's narrowest
  // point is well down the neck, so the head is held to 1.2 times as tall as wide, from its top.
  const ry = Math.min((neck.y - top) / 2, rx * 1.2);
  return { cx: Math.round((x0 + x1) / 2), cy: Math.round(top + ry), rx: Math.round(rx), ry: Math.round(ry) };
}

const VIEWS = { male: { front: assets.MALE_FRONT, back: assets.MALE_BACK }, female: { front: assets.FEMALE_FRONT, back: assets.FEMALE_BACK } };
const data = {};
for (const [sex, views] of Object.entries(VIEWS)) {
  data[sex] = {};
  for (const [view, diagram] of Object.entries(views)) {
    const body = diagram.outline.map((o) => round(o.d)).join(' ');
    data[sex][view] = {
      viewBox: diagram.viewBox,
      body,
      head: headOf(diagram.outline.find((o) => o.id === 'BODY')?.d ?? diagram.outline[0].d),
      muscles: diagram.muscles.map((m) => [m.group, round(m.d)]),
    };
  }
}

const notice = `Body drawings from MuscleMap (github.com/Jsplice/MuscleMap, commit ${commit}), its muscle path data only, rounded to whole units.\n\n${licence}`;
const ts = `// GENERATED by scripts/training-musclemap.mjs — do not edit by hand.
/*
${notice
  .split('\n')
  .map((l) => ` * ${l}`.trimEnd())
  .join('\n')}
 */

/** [MuscleMap's muscle group, SVG path data] */
export type MusclePathData = [string, string];
export interface BodyDrawing {
  viewBox: string;
  /** The body's outline (one path). */
  body: string;
  /** Where the head is, as an ellipse (for the person's photo). */
  head: { cx: number; cy: number; rx: number; ry: number };
  muscles: MusclePathData[];
}

export const MUSCLE_MAP_SOURCE = { name: 'MuscleMap', url: 'https://github.com/Jsplice/MuscleMap', licence: 'MIT', commit: ${JSON.stringify(commit)} } as const;

export const MUSCLE_MAP: Record<'male' | 'female', Record<'front' | 'back', BodyDrawing>> = ${JSON.stringify(data)};
`;
fs.writeFileSync(path.join(ROOT, 'src', 'lib', 'training', 'muscleMapData.ts'), ts);
const raw = path.join(ROOT, 'apps', 'relay', 'app', 'src', 'main', 'res', 'raw');
fs.mkdirSync(raw, { recursive: true });
fs.writeFileSync(path.join(raw, 'muscle_map.json'), JSON.stringify({ licence: notice, ...data }));
fs.rmSync(temp, { force: true });
console.log(`Written: ${(ts.length / 1024).toFixed(0)} KB of drawings, MuscleMap ${commit.slice(0, 10)}.`);

if (preview) {
  fs.mkdirSync(preview, { recursive: true });
  for (const [sex, views] of Object.entries(data)) {
    for (const [view, d] of Object.entries(views)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${d.viewBox}" width="512" height="768"><rect width="100%" height="100%" fill="#0b0d14"/><path d="${d.body}" fill="#1c2030" stroke="#3a4058" stroke-width="3"/>${d.muscles.map(([g, p], i) => `<path d="${p}" fill="hsl(${(i * 47) % 360} 70% 55%)" fill-opacity="0.75"><title>${g}</title></path>`).join('')}<ellipse cx="${d.head.cx}" cy="${d.head.cy}" rx="${d.head.rx}" ry="${d.head.ry}" fill="none" stroke="#fff" stroke-width="3"/></svg>`;
      fs.writeFileSync(path.join(preview, `${sex}-${view}.svg`), svg);
    }
  }
  console.log(`Previews in ${preview}`);
}
