// Fetches the open-source projects LiferOS is built on and puts LiferOS's changes on them. Each project is taken from its
// own repository at the exact commit in forks/forks.json, then forks/<name>.patch is applied. They stay out of LiferOS's
// repository (.gitignore), so each keeps its own licence and history.
//
//   npm run forks                    every project that isn't here yet
//   npm run forks -- gods-eye-view   only the named ones
//   npm run forks -- --into=<dir>    into another folder (to check the patches)
//
// A folder that's already there is left alone: delete it first to fetch it again.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'forks', 'forks.json'), 'utf8'));
const args = process.argv.slice(2);
const into = args.find((a) => a.startsWith('--into='))?.slice('--into='.length);
const target = into ? path.resolve(into) : ROOT;
const wanted = args.filter((a) => !a.startsWith('--'));

const unknown = wanted.filter((name) => !FORKS.some((f) => f.name === name));
if (unknown.length) {
  console.error(`Not a project LiferOS uses: ${unknown.join(', ')}. There are: ${FORKS.map((f) => f.name).join(', ')}.`);
  process.exit(1);
}

function git(cwd, ...argv) {
  // Files as the project has them (no line-ending changes, or the patch wouldn't fit), and Windows' long paths.
  const done = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', ...argv], { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
  if (done.error) throw new Error(`Git couldn't be started (${done.error.message}). Install it from https://git-scm.com.`);
  if (done.status !== 0) throw new Error(`git ${argv[0]} didn't work (above).`);
}

let failed = 0;
for (const fork of FORKS.filter((f) => !wanted.length || wanted.includes(f.name))) {
  const dir = path.join(target, fork.path);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    console.log(`${fork.path} is already here.`);
    continue;
  }
  console.log(`\n${fork.name}: ${fork.repository} at ${fork.commit.slice(0, 9)}…`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    git(dir, 'init', '--quiet', '--initial-branch=liferos');
    git(dir, 'config', 'core.autocrlf', 'false');
    git(dir, 'config', 'core.longpaths', 'true');
    git(dir, 'remote', 'add', 'upstream', fork.repository);
    git(dir, 'fetch', '--quiet', '--depth', '1', 'upstream', fork.commit);
    git(dir, 'checkout', '--quiet', '-B', 'liferos', 'FETCH_HEAD');
    git(dir, 'apply', '--index', '--whitespace=nowarn', path.join(ROOT, 'forks', `${fork.name}.patch`));
    console.log(`${fork.path} is ready, with LiferOS's changes staged on top.${fork.install ? ` Next: ${fork.install}` : ''}`);
  } catch (error) {
    failed += 1;
    // Only what this run made: nothing was in the folder before.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    console.error(`${fork.name}: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
