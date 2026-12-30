// Checks that a part of LiferOS written clean-room shares no code with the products it was written from: Social
// (docs/social/behaviour-spec.md: Mixpost, GrowChief) or, with --area=training, the Temple's Training
// (docs/training/behaviour-spec.md: openGym). Every file of the part is compared with every source file of the
// reference repositories, for
//   - runs of seven consecutive lines (whitespace, case, quotes and trailing punctuation ignored) that appear in both, and
//   - long text in quotes (40 characters or more) that appears in both.
// It does nothing without the repositories' folders: they aren't kept in LiferOS.
//
//   git clone --depth 1 https://github.com/inovector/mixpost.git  <somewhere>/mixpost
//   git clone --depth 1 https://github.com/growchief/growchief.git <somewhere>/growchief
//   node scripts/social-clean-room-check.mjs <somewhere>/mixpost <somewhere>/growchief
//
//   git clone --depth 1 https://github.com/DuarteSantos8/openGym.git <somewhere>/opengym
//   node scripts/social-clean-room-check.mjs --area=training <somewhere>/opengym
//
// Exits 1 when anything is shared, and prints where.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = 7;
const LONG_TEXT = 40;
const SOURCE = /\.(php|ts|tsx|js|jsx|mjs|cjs|vue|prisma|css|scss|json|md|yml|yaml|sql|java|kt|swift)$/i;
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'dist', 'build', '.next', 'coverage']);
const SKIP_FILES = /(^|[\\/])(package-lock\.json|pnpm-lock\.yaml|composer\.lock|CHANGELOG\.md|LICENSE.*)$/i;

/** What each part is made of, relative to LiferOS's root. */
const AREAS = {
  social: [
  'src/lib/social',
  'src/components/social',
  'src/lib/connector/social.ts',
  'src/lib/connector/tools/social.mjs',
  'vite-plugins/social',
  'vite-plugins/socialRelay.mjs',
  'netlify/functions/social.mjs',
  'tests/social',
  'skills/liferos-business/team/social-media-manager',
  ],
  training: [
    'src/lib/training',
    'src/components/temple/TrainingView.tsx',
    'src/components/temple/RoutineDialog.tsx',
    'src/components/temple/trainingWords.ts',
    'src/components/temple/training.css',
    'tests/temple/rules/training.test.ts',
    'tests/temple/training.e2e.mjs',
    'supabase/migrations/20261118000000_liferos_training.sql',
  ],
};
const area = (process.argv.find((a) => a.startsWith('--area=')) ?? '--area=social').slice('--area='.length);
const OURS = AREAS[area];
if (!OURS) {
  console.log(`No part called ${area}: ${Object.keys(AREAS).join(' or ')}.`);
  process.exit(2);
}
const NAME = area === 'training' ? 'Training' : 'Social';

function* walk(target) {
  if (!fs.existsSync(target)) return;
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    if (SOURCE.test(target) && !SKIP_FILES.test(target)) yield target;
    return;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    yield* walk(path.join(target, entry.name));
  }
}

/** A line with what doesn't matter taken out, or '' for a line that says too little to count (braces, imports, blank). */
function normal(line) {
  const text = line
    .toLowerCase()
    .replace(/["'`]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/[;,]+$/, '')
    .trim();
  if (text.length < 12) return '';
  if (/^(import |export \* |use |namespace |<\?php|\/\/|\/\*|\*)/.test(text)) return '';
  return text;
}

function runsOf(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(normal);
  const runs = [];
  const kept = lines.map((text, i) => ({ text, line: i + 1 })).filter((l) => l.text);
  for (let i = 0; i + RUN <= kept.length; i += 1) runs.push({ key: kept.slice(i, i + RUN).map((l) => l.text).join('\n'), line: kept[i].line });
  return runs;
}

function longTexts(file) {
  const out = [];
  const source = fs.readFileSync(file, 'utf8');
  for (const m of source.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n]){40,})\1/g)) out.push({ key: m[2].toLowerCase().replace(/\s+/g, ' ').trim(), line: source.slice(0, m.index).split('\n').length });
  return out;
}

const references = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!references.length) {
  console.log('Give the folders of the reference repositories (see the top of this file). Nothing was checked.');
  process.exit(0);
}

const seenRuns = new Map(); // run -> "repo/path:line"
const seenText = new Map();
let referenceFiles = 0;
for (const repo of references) {
  for (const file of walk(path.resolve(repo))) {
    referenceFiles += 1;
    const label = `${path.basename(path.resolve(repo))}/${path.relative(path.resolve(repo), file).replace(/\\/g, '/')}`;
    for (const r of runsOf(file)) if (!seenRuns.has(r.key)) seenRuns.set(r.key, `${label}:${r.line}`);
    for (const t of longTexts(file)) if (!seenText.has(t.key)) seenText.set(t.key, `${label}:${t.line}`);
  }
}

let ours = 0;
const found = [];
for (const target of OURS) {
  for (const file of walk(path.join(ROOT, target))) {
    ours += 1;
    const label = path.relative(ROOT, file).replace(/\\/g, '/');
    for (const r of runsOf(file)) if (seenRuns.has(r.key)) found.push(`${label}:${r.line} shares ${RUN} lines with ${seenRuns.get(r.key)}`);
    for (const t of longTexts(file)) if (seenText.has(t.key)) found.push(`${label}:${t.line} shares a long text with ${seenText.get(t.key)}: “${t.key.slice(0, 70)}…”`);
  }
}

console.log(`Compared ${ours} ${NAME} files with ${referenceFiles} files from ${references.length} repositor${references.length === 1 ? 'y' : 'ies'}.`);
if (found.length) {
  console.log(`\n${found.length} thing${found.length === 1 ? '' : 's'} shared:\n${found.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('Nothing is shared: no run of seven lines and no long text appears in both.');
