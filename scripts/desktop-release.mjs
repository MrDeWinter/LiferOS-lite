// Builds the desktop app's installer (docs/going-live.md, Part 5).
//
//   npm run desktop:release                 the installer, for the online project the website uses (Netlify's
//                                           settings), into release/dist, without publishing it
//   npm run desktop:release -- --publish    the same, then published as a new release on GitHub (VITE_LIFEROS_RELEASES,
//                                           with a token in GH_TOKEN), where the website and installed apps find it
//   npm run desktop:release -- --local      a test installer for this computer's own (development) project; never
//                                           published
//
// What goes in is copied into release/app: the built LiferOS (dist-desktop), the app (desktop/), LiferOS's server parts,
// Odin's server and LiferOS's skills, with production dependencies only: the packages the server
// parts import, installed fresh from npm. Never a .env file, Odin's keys, or anything from ~/.liferos: the copy leaves
// them out, and the same secrets check as the website's (web-check.mjs) stops the release if anything slipped in.
// Each release has its own version, from the time it's made (1.0.<minutes since 2026>), so updates always go forward.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { envValues, filesUnder, scanForSecrets } from './web-check.mjs';
import { SetupProblem, netlifySettings, linkedSiteUrl } from './netlify-settings.mjs';
import { buildAutomation, buildBusiness } from './desktop-parts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGE = path.join(ROOT, 'release', 'app');
const OUTPUT = path.join(ROOT, 'release', 'dist');
const OUTPUT_EXTRA = path.join(ROOT, 'release', 'assets'); // published beside the installer (the phone app)
const local = process.argv.includes('--local');
const publish = process.argv.includes('--publish');
const require = createRequire(import.meta.url);

function stop(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}
const step = (text) => console.log(`\n— ${text}`);

if (local && publish) stop('A --local installer is for this computer’s development project and is never published.');

// ---- 1. Which online project, and where releases go ------------------------------------------------------------

let settings;
if (local) {
  const own = envValues(ROOT);
  settings = Object.fromEntries(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LIFEROS_RELEASES', 'VITE_LIFEROS_WEBSITE'].filter((n) => own.get(n)).map((n) => [n, own.get(n)]));
} else {
  try {
    settings = netlifySettings();
  } catch (error) {
    if (error instanceof SetupProblem) stop(error.message);
    throw error;
  }
}
const releases = String(settings.VITE_LIFEROS_RELEASES ?? '').trim();
if (publish && !/^[\w.-]+\/[\w.-]+$/.test(releases)) stop('Where releases go isn’t set. Set it on Netlify (your GitHub name and the releases repository):\n\n    netlify env:set VITE_LIFEROS_RELEASES <your GitHub name>/liferos-releases');
if (publish && !process.env.GH_TOKEN) stop('Publishing needs a GitHub token for the releases repository in this terminal only:\n\n    $env:GH_TOKEN = "github_pat_…"\n\n(docs/going-live.md, Part 5). Never put it in a file.');

const minutes = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60000);
const version = `1.0.${minutes}`;
console.log(`LiferOS ${version}${local ? ' (a test installer for this computer’s own project)' : ''}`);

// ---- 2. The built LiferOS ------------------------------------------------------------------------------------------

step('Building LiferOS for the desktop app');
const env = { ...process.env };
for (const name of Object.keys(env)) if (name.startsWith('VITE_')) delete env[name];
const build = spawnSync('npm', ['run', 'build:desktop'], { cwd: ROOT, env: { ...env, ...settings }, stdio: 'inherit', shell: process.platform === 'win32' });
if (build.status !== 0) stop('The build failed (above).');

// ---- 3. What goes in -------------------------------------------------------------------------------------------------

step('Copying what the app needs');
fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });

// Never copied, wherever they are.
const NEVER = new Set(['node_modules', '.git', '.github', '.gev-cache', '.gev-logs', '.venv', '__pycache__', '.agents', '.claude', 'tests', 'docs']);
const neverFile = (name) => /^\.env(\..+)?$/.test(name) && !name.endsWith('.example');
const neverAt = (name) => /\.(log|odin)$/.test(name) || /^unit\.log/.test(name);

function copy(from, to = from, { only } = {}) {
  const source = path.join(ROOT, from);
  if (!fs.existsSync(source)) stop(`${from} is missing.`);
  fs.cpSync(source, path.join(STAGE, to), {
    recursive: true,
    filter: (file) => {
      const name = path.basename(file);
      if (NEVER.has(name) || neverFile(name) || neverAt(name)) return false;
      if (only && fs.statSync(file).isFile()) return only(path.relative(source, file));
      return true;
    },
  });
}

copy('dist-desktop');
copy('desktop');
copy('vite-plugins');
copy('src'); // the server parts share some of LiferOS's own code (rules, kinds of time, tools)
copy('core/gods-eye-view', 'core/gods-eye-view', { only: (rel) => !/^(pinokio|tools)[\\/]/.test(rel) && !/\.(md|log)$/.test(rel) || /^(LICENSE|README\.md|LIFEROS\.md)$/.test(rel) });
copy('skills/liferos-business');
copy('skills/career-ops');
copy('skills/timesfm', 'skills/timesfm', { only: (rel) => /\.(py|md|txt)$/.test(rel) });
copy('desktop/installer/license.txt', 'LICENSE.txt');

// ---- 3b. LiferCompanion and Python --------------------------------------------------------------------------------------

step('LiferCompanion, built and signed here with your key');
// Built into the release's own folder, never ~/.liferos/relay: the LiferOS running on this computer offers what's there to
// phones at once, and a phone updated before its computer is asked for things that computer doesn't know yet (reading
// sessions were lost that way on 2026-12-08). The new app copies its own LiferCompanion there when it starts.
const RELAY_DIR = path.join(ROOT, 'release', 'companion');
// The website's address, so LiferCompanion can work with the online account while the computer is off.
// The website a phone with no computer opens: VITE_LIFEROS_WEBSITE, else the linked Netlify site's own address.
const website = String(settings.VITE_LIFEROS_WEBSITE ?? '').trim() || linkedSiteUrl();
if (!website) console.log('  (VITE_LIFEROS_WEBSITE isn’t set and the Netlify site couldn’t be asked, so testers type the website’s address in LiferCompanion: docs/going-live.md, Part 3)');
else console.log(`  LiferCompanion opens ${website}`);
const relayBuild = spawnSync('npm', ['run', 'relay:build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, LIFEROS_WEBSITE: website, LIFEROS_RELAY_DIR: RELAY_DIR } });
if (relayBuild.status !== 0 || !fs.existsSync(path.join(RELAY_DIR, 'LiferOS-Relay.apk'))) stop('Building LiferCompanion failed (above). Its tools are set up with npm run relay:setup.');
const apk = JSON.parse(fs.readFileSync(path.join(RELAY_DIR, 'apk.json'), 'utf8'));
fs.mkdirSync(path.join(STAGE, 'desktop', 'companion'), { recursive: true });
fs.copyFileSync(path.join(RELAY_DIR, 'LiferOS-Relay.apk'), path.join(STAGE, 'desktop', 'companion', 'LiferOS-Relay.apk'));
fs.copyFileSync(path.join(RELAY_DIR, 'apk.json'), path.join(STAGE, 'desktop', 'companion', 'apk.json'));
// The same file, by its own name, for the Download page.
const companionAsset = path.join(OUTPUT_EXTRA, `LiferCompanion-${apk.versionName}.apk`);
fs.mkdirSync(OUTPUT_EXTRA, { recursive: true });
fs.copyFileSync(path.join(RELAY_DIR, 'LiferOS-Relay.apk'), companionAsset);
console.log(`  LiferCompanion ${apk.versionName}`);

step('Python, which Odin’s forecasting is set up from');
const PYTHON_VERSION = '3.12.10';
const pythonZip = path.join(ROOT, 'release', 'cache', `python-${PYTHON_VERSION}-embed-amd64.zip`);
if (!fs.existsSync(pythonZip)) {
  fs.mkdirSync(path.dirname(pythonZip), { recursive: true });
  const response = await fetch(`https://www.python.org/ftp/python/${PYTHON_VERSION}/python-${PYTHON_VERSION}-embed-amd64.zip`);
  if (!response.ok) stop(`python.org answered ${response.status}.`);
  fs.writeFileSync(pythonZip, Buffer.from(await response.arrayBuffer()));
}
fs.mkdirSync(path.join(STAGE, 'desktop', 'python'), { recursive: true });
const unpackPython = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', pythonZip, '-C', path.join(STAGE, 'desktop', 'python')], { stdio: 'inherit' });
if (unpackPython.status !== 0) stop('Unpacking Python failed.');
console.log(`  Python ${PYTHON_VERSION} (the official embeddable build)`);

// ---- 4. Production dependencies --------------------------------------------------------------------------------------

step('Installing the server’s dependencies (production only)');
// What the server parts import, found by following their imports from desktop/server.mjs.
const esbuild = require('esbuild');
const graph = await esbuild.build({ entryPoints: [path.join(ROOT, 'desktop', 'server.mjs')], bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, write: false, logLevel: 'silent' });
const packages = new Set(['electron-updater']);
for (const input of Object.values(graph.metafile.inputs)) {
  for (const imported of input.imports) {
    if (!imported.external || imported.path.startsWith('node:') || require('node:module').builtinModules.includes(imported.path)) continue;
    packages.add(imported.path.startsWith('@') ? imported.path.split('/').slice(0, 2).join('/') : imported.path.split('/')[0]);
  }
}
const versionOf = (name) => {
  for (const dir of [ROOT, path.join(ROOT, 'core', 'gods-eye-view')]) {
    const file = path.join(dir, 'node_modules', name, 'package.json');
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')).version;
  }
  stop(`The server imports ${name}, which isn’t installed here (npm install).`);
};
const dependencies = Object.fromEntries([...packages].sort().map((name) => [name, versionOf(name)]));
const rootPackage = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
fs.writeFileSync(
  path.join(STAGE, 'package.json'),
  JSON.stringify(
    {
      name: 'liferos',
      productName: 'LiferOS',
      version,
      description: 'LiferOS: your personal operating system',
      author: 'LiferOS',
      license: 'MIT',
      type: 'module',
      main: 'desktop/main.cjs',
      dependencies,
      ...(rootPackage.overrides ? { overrides: rootPackage.overrides } : {}),
    },
    null,
    2,
  ),
);
console.log(`  ${Object.keys(dependencies).join(', ')}`);
const install = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: STAGE, stdio: 'inherit', shell: process.platform === 'win32' });
if (install.status !== 0) stop('Installing the dependencies failed (above).');

// ---- 5. The parts, downloaded when switched on ---------------------------------------------------------------------------

step('The parts: The Business and Automation (built again only when they changed)');
const PUBLISHED = path.join(ROOT, 'release', 'published-parts.json'); // part key -> its address on GitHub
const published = fs.existsSync(PUBLISHED) ? JSON.parse(fs.readFileSync(PUBLISHED, 'utf8')) : {};
const fileHash = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    fs.createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
const releaseUrl = (file) => `https://github.com/${releases}/releases/download/v${version}/${path.basename(file)}`;
const stillThere = async (url) => {
  try {
    return (await fetch(url, { method: 'HEAD', redirect: 'follow' })).ok;
  } catch {
    return false;
  }
};

const parts = {};
const partsToUpload = [];
for (const built of [await buildBusiness(), await buildAutomation()]) {
  const entry = { key: built.key, sha256: await fileHash(built.zip), size: fs.statSync(built.zip).size };
  if (local) entry.url = pathToFileURL(built.zip).href;
  else if (published[built.key] && (await stillThere(published[built.key]))) entry.url = published[built.key];
  else {
    entry.url = releaseUrl(built.zip);
    partsToUpload.push({ key: built.key, file: built.zip, url: entry.url });
  }
  parts[built.name] = entry;
  console.log(`  ${built.name}: ${Math.round(entry.size / 1024 / 1024)} MB, ${partsToUpload.some((p) => p.key === built.key) ? 'uploaded with this release' : local ? 'from this computer' : 'already published'}`);
}
fs.writeFileSync(path.join(STAGE, 'desktop', 'parts.json'), JSON.stringify({ version, parts }, null, 2));

// ---- 6. Nothing secret -----------------------------------------------------------------------------------------------

step('Checking for keys and secrets');
const inDeps = (file) => file.split(path.sep).includes('node_modules');
const problems = scanForSecrets([...filesUnder(STAGE)], { skip: inDeps });
// npm's packages aren't scanned for shapes (their tests carry sample keys), but a .env file there is still refused.
for (const file of filesUnder(STAGE)) if (inDeps(file) && /^\.env(\..+)?$/.test(path.basename(file)) && !file.endsWith('.example')) problems.push(`${path.relative(ROOT, file)}: a .env file`);
if (problems.length) {
  console.error('\n✗ The app has something that must never leave this computer:\n');
  for (const problem of problems) console.error(`  - ${problem}`);
  stop('Nothing was built or published.');
}
console.log('  ✓ no keys or secrets');

// ---- 7. The installer --------------------------------------------------------------------------------------------------

step('Making the installer');
const { build: electronBuild } = require('electron-builder');
const [owner, repo] = releases.split('/');
const electronVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
fs.rmSync(OUTPUT, { recursive: true, force: true });
await electronBuild({
  projectDir: STAGE,
  // Published below, with the parts, through GitHub's own API.
  publish: 'never',
  config: {
    appId: 'app.liferos.desktop',
    productName: 'LiferOS',
    copyright: `© ${new Date().getFullYear()} LiferOS`,
    electronVersion,
    asar: false, // the server and its helpers (PowerShell, C#) read their own files from disk
    npmRebuild: false, // the dependencies were installed for this Node above; none is built for Electron
    directories: { app: STAGE, output: OUTPUT, buildResources: path.join(ROOT, 'desktop', 'installer') },
    files: ['**/*'],
    win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: path.join(ROOT, 'desktop', 'icons', 'icon.ico'), artifactName: 'LiferOS-Setup-${version}.${ext}' },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowElevation: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: 'LiferOS',
      runAfterFinish: true,
      deleteAppDataOnUninstall: false,
      installerIcon: path.join(ROOT, 'desktop', 'icons', 'icon.ico'),
      uninstallerIcon: path.join(ROOT, 'desktop', 'icons', 'icon.ico'),
      license: path.join(ROOT, 'desktop', 'installer', 'license.txt'),
      include: path.join(ROOT, 'desktop', 'installer', 'installer.nsh'),
    },
    // A --local installer on a computer with no releases address still gets update info written (electron-builder stops
    // with a null error without it, after the installer is made); a stand-in address nothing answers at, so it never updates.
    ...(releases ? { publish: [{ provider: 'github', owner, repo, releaseType: 'release' }] } : { publish: [{ provider: 'generic', url: 'http://127.0.0.1:9/' }] }),
  },
});

const installer = path.join(OUTPUT, `LiferOS-Setup-${version}.exe`);
const size = fs.existsSync(installer) ? Math.round(fs.statSync(installer).size / 1024 / 1024) : 0;
if (!fs.existsSync(installer)) stop('The installer wasn’t made (above).');

// ---- 8. Publishing ---------------------------------------------------------------------------------------------------
//
// A draft release first, every file uploaded to it, and only then made public: the website's Download page and the
// installed apps (which read latest.yml from the newest release) never see one half uploaded.

async function github(method, url, body, headers = {}) {
  const response = await fetch(url.startsWith('https:') ? url : `https://api.github.com/repos/${releases}${url}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...headers },
    body,
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${url.split('?')[0]}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

if (publish) {
  step(`Publishing LiferOS ${version} to github.com/${releases}`);
  const notes = process.argv.find((a) => a.startsWith('--notes='))?.slice('--notes='.length) ?? '';
  let release;
  try {
    release = await github('POST', '/releases', JSON.stringify({ tag_name: `v${version}`, name: `LiferOS ${version}`, body: notes, draft: true }), { 'content-type': 'application/json' });
  } catch (error) {
    stop(`${error.message}\nCheck the token can write to ${releases} (Contents: Read and write).`);
  }
  const files = [installer, `${installer}.blockmap`, path.join(OUTPUT, 'latest.yml'), companionAsset, ...partsToUpload.map((p) => p.file)];
  try {
    for (const file of files) {
      const megabytes = Math.round(fs.statSync(file).size / 1024 / 1024);
      console.log(`  uploading ${path.basename(file)} (${megabytes} MB)…`);
      const uploadUrl = release.upload_url.replace(/\{.*\}$/, `?name=${encodeURIComponent(path.basename(file))}`);
      await github('POST', uploadUrl, Readable.toWeb(fs.createReadStream(file)), { 'content-type': 'application/octet-stream', 'content-length': String(fs.statSync(file).size) });
    }
    await github('PATCH', `/releases/${release.id}`, JSON.stringify({ draft: false, make_latest: 'true' }), { 'content-type': 'application/json' });
  } catch (error) {
    // The draft is left for a look on GitHub; nothing was made public.
    stop(`${error.message}\nThe release stays a draft on GitHub (not visible to anyone); delete it there and try again.`);
  }
  for (const part of partsToUpload) published[part.key] = part.url;
  fs.writeFileSync(PUBLISHED, JSON.stringify(published, null, 2));
}

console.log(`\n✓ ${path.relative(ROOT, installer)} (${size} MB)${publish ? `, published to github.com/${releases}/releases` : ''}`);
if (!publish && !local) console.log('  To publish it: $env:GH_TOKEN = "github_pat_…" then npm run desktop:release -- --publish');
