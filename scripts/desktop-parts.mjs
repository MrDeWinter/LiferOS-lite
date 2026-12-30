// The desktop app's downloadable parts (Stage B): The Business (Paperclip) and Automation
// (Activepieces), each a .zip the app downloads when the person switches it on (vite-plugins/parts.mjs) and keeps in
// %LOCALAPPDATA%\LiferOS\parts\<part>. Each part brings its own Node.js (the official build), so the computer needs
// nothing installed, and agents that start `node`, `npm` or `npx` find them.
//
//   node scripts/desktop-parts.mjs business      build release/parts/LiferOS-Business-<key>.zip
//
// A part's key is a fingerprint of what's in it (its fork's commit and changed files, LiferOS's code that shapes it,
// the Node.js version), so a release only rebuilds and re-uploads a part that changed.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PARTS_OUT = path.join(ROOT, 'release', 'parts');
const CACHE = path.join(ROOT, 'release', 'cache');
const NODE_VERSION = process.version; // the Node.js LiferOS is developed on

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
  return result;
}

// Windows' own tar (bsdtar), which reads and writes .zip; Git's tar, often first on the PATH, can't.
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function folderBytes(dir) {
  let total = 0;
  for (const file of walk(dir)) total += fs.statSync(file).size;
  return total;
}

/** The official Node.js for Windows, checked against nodejs.org's own checksums, unpacked into `into`. */
async function nodeRuntime(into) {
  fs.mkdirSync(CACHE, { recursive: true });
  const name = `node-${NODE_VERSION}-win-x64`;
  const zip = path.join(CACHE, `${name}.zip`);
  if (!fs.existsSync(zip)) {
    console.log(`  downloading Node.js ${NODE_VERSION}…`);
    const response = await fetch(`https://nodejs.org/dist/${NODE_VERSION}/${name}.zip`);
    if (!response.ok) throw new Error(`nodejs.org answered ${response.status}`);
    fs.writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
  }
  const sums = await (await fetch(`https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt`)).text();
  const expected = sums.split('\n').find((line) => line.endsWith(`  ${name}.zip`))?.split(/\s+/)[0];
  if (!expected || expected !== sha256(zip)) {
    fs.rmSync(zip);
    throw new Error('The Node.js download didn’t match nodejs.org’s checksum; it was deleted. Try again.');
  }
  const unpack = path.join(CACHE, name);
  if (!fs.existsSync(unpack)) run(TAR, ['-xf', zip, '-C', CACHE]);
  fs.cpSync(unpack, into, { recursive: true });
}

/** A fingerprint of a git checkout: its commit and every changed or new file's content. */
function checkoutKey(dir, hash) {
  const head = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  hash.update(head);
  const changed = spawnSync('git', ['-C', dir, 'status', '--porcelain', '-uall'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout;
  for (const line of changed.split('\n').filter(Boolean).sort()) {
    const file = path.join(dir, line.slice(3).replace(/^"|"$/g, ''));
    hash.update(line);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) hash.update(fs.readFileSync(file));
  }
}

/**
 * Zips `dir` (its contents at the top) into `zip` with 7-Zip (7zip-bin), on every core. Windows' own tar made the
 * first parts but crashed (an access violation) partway through Automation's. The app unpacks them with Windows' tar.
 */
function zipFolder(dir, zip) {
  fs.rmSync(zip, { force: true });
  const sevenZip = createRequire(import.meta.url)('7zip-bin').path7za;
  run(sevenZip, ['a', '-tzip', '-mx=6', '-mmt=on', '-bso0', '-bsp0', zip, '.'], { cwd: dir });
}

// ---- The Business (Paperclip) ------------------------------------------------------------------------------------------

const PAPERCLIP = path.join(ROOT, 'core', 'paperclip');
// Only what runs: Paperclip's server and the packages it uses, its prebuilt board for LiferOS (ui/dist-liferos) and the
// files the board asks for (ui/public), its skills and the LiferOS helpers agents use (.liferos-bin).
const BUSINESS_NEVER = new Set(['node_modules', '.git', '.github', '.agents', '.claude', '.codex', '.devin', '.paperclip', 'tests', '__tests__', 'docs', 'doc', 'design', 'screenshots', 'report', 'evals', 'releases', 'skills-releases', 'announcements', '.turbo', 'coverage']);

// Raise when what goes into the part changes (not for other edits to this script).
const BUSINESS_RECIPE = '2'; // 2: every link replaced by a copy (workspace packages link each other)

export function businessKey() {
  const hash = createHash('sha256');
  checkoutKey(PAPERCLIP, hash);
  hash.update(BUSINESS_RECIPE);
  hash.update(NODE_VERSION);
  return hash.digest('hex').slice(0, 16);
}

export async function buildBusiness() {
  const key = businessKey();
  const zip = path.join(PARTS_OUT, `LiferOS-Business-${key}.zip`);
  if (fs.existsSync(zip)) {
    console.log(`  The Business is unchanged (${key}): ${path.relative(ROOT, zip)}`);
    return { name: 'business', key, zip };
  }
  if (!fs.existsSync(path.join(PAPERCLIP, 'ui', 'dist-liferos', 'paperclip-embed.js'))) throw new Error('The Business’s board isn’t built: open The Company once in `npm run dev`, which builds it.');

  const stage = path.join(PARTS_OUT, 'business');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  const app = path.join(stage, 'paperclip');

  console.log('  copying Paperclip');
  fs.cpSync(PAPERCLIP, app, {
    recursive: true,
    filter: (file) => {
      const rel = path.relative(PAPERCLIP, file);
      const name = path.basename(file);
      if (BUSINESS_NEVER.has(name) || /\.log$/.test(name) || (/^\.env/.test(name) && !name.endsWith('.example'))) return false;
      // The board is prebuilt; its sources and build tools stay here.
      if (/^ui[\\/](src|storybook|\.storybook|e2e)([\\/]|$)/.test(rel)) return false;
      return true;
    },
  });

  console.log('  installing its production dependencies (from its own lockfile)');
  const pnpmShim = path.join(PAPERCLIP, '.liferos-bin');
  run('corepack', ['pnpm', 'install', '--prod', '--frozen-lockfile', '--filter', '@paperclipai/server...', '--config.node-linker=hoisted', '--ignore-scripts'], {
    cwd: app,
    shell: true, // corepack is a .cmd on Windows (no argument here has a space)
    env: { ...process.env, PATH: `${pnpmShim}${path.delimiter}${process.env.PATH}`, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' },
  });

  // tsx runs Paperclip's server from its TypeScript, as LiferOS does in development (it's a development dependency,
  // so the production install leaves it out): copied in with what it needs.
  const fromServer = createRequire(path.join(PAPERCLIP, 'server', 'package.json'));
  // A package's folder as Node would find it from `from` (not through require.resolve: some don't export package.json).
  const packageDir = (name, from = fromServer) => {
    const found = from.resolve.paths(name)?.map((dir) => path.join(dir, name)).find((dir) => fs.existsSync(path.join(dir, 'package.json')));
    if (!found) throw new Error(`${name} isn’t installed in Paperclip (pnpm install in core/paperclip).`);
    return fs.realpathSync(found);
  };
  const tsxDir = packageDir('tsx');
  const fromTsx = createRequire(path.join(tsxDir, 'package.json'));
  const esbuildDir = packageDir('esbuild', fromTsx);
  const fromEsbuild = createRequire(path.join(esbuildDir, 'package.json'));
  for (const [name, dir] of [
    ['tsx', tsxDir],
    ['get-tsconfig', packageDir('get-tsconfig', fromTsx)],
    ['resolve-pkg-maps', packageDir('resolve-pkg-maps', createRequire(path.join(packageDir('get-tsconfig', fromTsx), 'package.json')))],
    ['esbuild', esbuildDir],
    ['@esbuild/win32-x64', packageDir('@esbuild/win32-x64', fromEsbuild)],
  ]) {
    const to = path.join(app, 'node_modules', name);
    if (!fs.existsSync(to)) fs.cpSync(dir, to, { recursive: true, dereference: true });
  }

  // pnpm links Paperclip's own packages (@paperclipai/*) into node_modules: real copies, so the part works wherever
  // it's unpacked.
  realiseAllLinks(app);
  const links = [...walkLinks(app)];
  if (links.length) throw new Error(`Links are left in The Business’s part (${links.length}, e.g. ${path.relative(app, links[0])}); they’d break once it’s unpacked elsewhere.`);

  console.log('  adding Node.js');
  await nodeRuntime(path.join(stage, 'node'));

  fs.writeFileSync(path.join(stage, 'part.json'), JSON.stringify({ name: 'business', key, node: NODE_VERSION, builtAt: new Date().toISOString() }, null, 2));
  console.log(`  ${Math.round(folderBytes(stage) / 1024 / 1024)} MB unpacked; zipping…`);
  fs.mkdirSync(PARTS_OUT, { recursive: true });
  zipFolder(stage, zip);
  console.log(`  ✓ ${path.relative(ROOT, zip)} (${Math.round(fs.statSync(zip).size / 1024 / 1024)} MB)`);
  return { name: 'business', key, zip };
}

// ---- Automation (Activepieces) ---------------------------------------------------------------------------------------
//
// Built as Activepieces' own production image is (its Dockerfile): a clean copy of the sources, every dependency, the
// builder, engine, API and worker built (the builder with VITE_LIFEROS, so it leaves out paid features and what LiferOS
// does itself), then trimmed to what runs (no paid folders, no builder sources, only the pieces the API imports) and
// installed again for production. Pieces people use are downloaded as bundles at run time, without a package manager.

const ACTIVEPIECES = path.join(ROOT, 'core', 'activepieces');
const AP_NEVER = new Set(['node_modules', '.git', '.github', 'dist', '.turbo', '.agents', '.claude', '.cursor', '.devcontainer', '.husky', '.verdaccio', '.vscode', '.zap', 'docs', 'benchmark', 'smoke-test', 'coverage']);
// The pieces Activepieces' API imports itself (its Dockerfile keeps these five).
const AP_KEEP_PIECES = new Set(['slack', 'square', 'facebook-leads', 'intercom', 'microsoft-teams-bot']);

// Raise when what goes into the part changes (not for other edits to this script).
const AUTOMATION_RECIPE = '2'; // 2: the builder built with VITE_LIFEROS

export function automationKey() {
  const hash = createHash('sha256');
  checkoutKey(ACTIVEPIECES, hash);
  hash.update(AUTOMATION_RECIPE);
  hash.update(NODE_VERSION);
  return hash.digest('hex').slice(0, 16);
}

/** Every link (symlink or junction) under `dir`, without following them. */
function* walkLinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) yield full;
    else if (stat.isDirectory()) yield* walkLinks(full);
  }
}

/**
 * Replaces every link (symlink or junction) under `dir` with a real copy of what it points to, so the zip carries
 * files, not links: workspace packages link each other from their own node_modules too. In rounds, since a copied
 * folder can bring links of its own.
 */
function realiseAllLinks(dir) {
  for (let round = 0; round < 5; round++) {
    const links = [...walkLinks(dir)];
    if (!links.length) return;
    for (const link of links) {
      const target = fs.realpathSync(link);
      fs.rmSync(link, { recursive: true, force: true });
      fs.cpSync(target, link, { recursive: true, dereference: true });
    }
  }
}

/** Replaces links (junctions) in node_modules with real copies, so the zip carries files, not links. */
function realiseLinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      const target = fs.realpathSync(full);
      fs.rmSync(full, { recursive: true, force: true });
      fs.cpSync(target, full, { recursive: true, dereference: true });
    } else if (stat.isDirectory() && (entry.name === 'node_modules' || entry.name.startsWith('@') || dir.endsWith('node_modules'))) {
      realiseLinks(full);
    }
  }
}

export async function buildAutomation() {
  const key = automationKey();
  const zip = path.join(PARTS_OUT, `LiferOS-Automation-${key}.zip`);
  if (fs.existsSync(zip)) {
    console.log(`  Automation is unchanged (${key}): ${path.relative(ROOT, zip)}`);
    return { name: 'automation', key, zip };
  }
  const work = path.join(PARTS_OUT, 'automation-build');
  const stage = path.join(PARTS_OUT, 'automation');
  const app = path.join(stage, 'activepieces');

  console.log('  copying Activepieces');
  fs.rmSync(work, { recursive: true, force: true });
  fs.cpSync(ACTIVEPIECES, work, {
    recursive: true,
    filter: (file) => {
      const name = path.basename(file);
      return !AP_NEVER.has(name) && !/\.log$/.test(name) && !(/^\.env/.test(name) && !/\.(example|dev)$/.test(name));
    },
  });

  console.log('  installing everything to build it');
  run('bun', ['install', '--frozen-lockfile'], { cwd: work, shell: true });
  console.log('  building the builder, engine, API and worker (several minutes)');
  // --env-mode=loose: turbo passes only the variables upstream's turbo.json declares to its tasks, so VITE_LIFEROS
  // never reached the builder's build (its Projects, Users and paid features showed). Development serves it the same way.
  run('npx', ['turbo', 'run', 'build', '--filter=web', '--filter=@activepieces/engine', '--filter=api', '--filter=worker', '--env-mode=loose'], {
    cwd: work,
    shell: true,
    env: { ...process.env, VITE_LIFEROS: 'true', NODE_OPTIONS: '--max-old-space-size=6144' },
  });
  for (const file of walk(path.join(work, 'dist', 'packages', 'web'))) if (file.endsWith('.map')) fs.rmSync(file);

  console.log('  keeping what runs');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(app, { recursive: true });
  for (const file of ['package.json', '.npmrc', 'bunfig.toml', 'bun.lock', 'LICENSE']) if (fs.existsSync(path.join(work, file))) fs.copyFileSync(path.join(work, file), path.join(app, file));
  fs.cpSync(path.join(work, 'packages'), path.join(app, 'packages'), {
    recursive: true,
    filter: (file) => {
      const rel = path.relative(path.join(work, 'packages'), file).split(path.sep);
      if (rel.includes('node_modules')) return false;
      if (['web', 'cli', 'tests-e2e', 'ee'].includes(rel[0])) return false; // the builder is built; no paid folders
      if (rel[0] === 'pieces' && ['core', 'custom'].includes(rel[1])) return false;
      if (rel[0] === 'pieces' && rel[1] === 'community' && rel[2] && !AP_KEEP_PIECES.has(rel[2])) return false;
      return true;
    },
  });
  for (const built of ['engine', 'web']) fs.cpSync(path.join(work, 'dist', 'packages', built), path.join(app, 'dist', 'packages', built), { recursive: true });
  // The workspaces that are left, and the engine without its test-only piece dependencies (as the Dockerfile does).
  const rootPackage = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
  rootPackage.workspaces = rootPackage.workspaces.filter((w) => fs.existsSync(path.join(app, w.replace('/*', ''))));
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(rootPackage, null, 2));
  const enginePackageFile = path.join(app, 'packages', 'server', 'engine', 'package.json');
  const enginePackage = JSON.parse(fs.readFileSync(enginePackageFile, 'utf8'));
  enginePackage.devDependencies = Object.fromEntries(Object.entries(enginePackage.devDependencies ?? {}).filter(([n]) => !n.startsWith('@activepieces/piece-')));
  fs.writeFileSync(enginePackageFile, JSON.stringify(enginePackage, null, 2));
  fs.rmSync(path.join(app, 'bun.lock'), { force: true });

  console.log('  installing its production dependencies');
  // Hoisted: one flat node_modules of real files. bun's default (isolated) keeps a store linked by junctions to this
  // build folder's absolute paths, which break once the part is unpacked anywhere else.
  run('bun', ['install', '--production', '--linker', 'hoisted'], { cwd: app, shell: true });
  realiseAllLinks(app);
  const links = [...walkLinks(app)];
  if (links.length) throw new Error(`Links are left in Automation’s part (${links.length}, e.g. ${path.relative(app, links[0])}); they’d break once it’s unpacked elsewhere.`);

  console.log('  adding Node.js and Deno');
  await nodeRuntime(path.join(stage, 'node'));
  const deno = spawnSync('where', ['deno.exe'], { encoding: 'utf8' }).stdout.split(/\r?\n/).find((p) => p.toLowerCase().endsWith('deno.exe')) ?? path.join(spawnSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).stdout.trim(), 'deno', 'deno.exe');
  if (!fs.existsSync(deno)) throw new Error('Deno isn’t installed here (npm install -g deno): Automation’s code steps need it.');
  fs.mkdirSync(path.join(stage, 'deno'), { recursive: true });
  fs.copyFileSync(deno, path.join(stage, 'deno', 'deno.exe'));

  fs.writeFileSync(path.join(stage, 'part.json'), JSON.stringify({ name: 'automation', key, node: NODE_VERSION, builtAt: new Date().toISOString() }, null, 2));
  console.log(`  ${Math.round(folderBytes(stage) / 1024 / 1024)} MB unpacked; zipping…`);
  zipFolder(stage, zip);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`  ✓ ${path.relative(ROOT, zip)} (${Math.round(fs.statSync(zip).size / 1024 / 1024)} MB)`);
  return { name: 'automation', key, zip };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const which = process.argv[2];
  if (which === 'business') await buildBusiness();
  else if (which === 'automation') await buildAutomation();
  else {
    console.error('Which part? node scripts/desktop-parts.mjs business|automation');
    process.exit(1);
  }
}
