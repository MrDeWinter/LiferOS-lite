// Runs the desktop app from this folder:  npm run desktop  (add `-- --build` to build it again first).
//
// Builds the desktop edition (dist-desktop) when LiferOS's code is newer than the last build, with this computer's
// online project from its .env files (the development one, here), then opens the Electron app. Stop `npm run dev`
// first: both use the same address (port 5175) and the same services.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValues } from './web-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILT = path.join(ROOT, 'dist-desktop', 'index.html');

function newest(dir) {
  let time = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const t = entry.isDirectory() ? newest(full) : fs.statSync(full).mtimeMs;
    if (t > time) time = t;
  }
  return time;
}

const stale = !fs.existsSync(BUILT) || Math.max(newest(path.join(ROOT, 'src')), newest(path.join(ROOT, 'public')), fs.statSync(path.join(ROOT, 'index.html')).mtimeMs) > fs.statSync(BUILT).mtimeMs;
if (stale || process.argv.includes('--build')) {
  console.log('Building the desktop app’s LiferOS…');
  const own = envValues(ROOT);
  const env = { ...process.env };
  for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LIFEROS_RELEASES']) if (own.get(name)) env[name] = own.get(name);
  const build = spawnSync('npm', ['run', 'build:desktop'], { cwd: ROOT, env, stdio: 'inherit', shell: process.platform === 'win32' });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
// Editors built on Electron (VS Code, Antigravity) set ELECTRON_RUN_AS_NODE for what they start, which would make
// the app start as plain Node.
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(electron, [path.join(ROOT, 'desktop', 'main.cjs'), ...process.argv.slice(2).filter((a) => a !== '--build')], { cwd: ROOT, env, stdio: 'inherit' });
app.on('exit', (code) => process.exit(code ?? 0));
