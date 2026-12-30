// Puts the website on Netlify (docs/going-live.md, Part 3).
//
//   npm run web:deploy              a draft: built, checked, uploaded to a draft address to look at first
//   npm run web:deploy -- --prod    the real site, once the draft looks right
//
// The website is built here, with the settings from the Netlify site this folder is linked to (never this computer's
// .env files), checked for secrets (scripts/web-check.mjs), and uploaded with its functions through Netlify's command
// line. A production deploy that talks to the same project as this computer's .env.local is said, not refused.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtProject, developmentProject } from './web-check.mjs';
import { SetupProblem, netlify, netlifySettings } from './netlify-settings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prod = process.argv.includes('--prod');

function stop(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

// 1. The site's settings: only the website's own VITE_ ones are used.
let website;
try {
  website = netlifySettings();
} catch (error) {
  if (error instanceof SetupProblem) stop(error.message);
  throw error;
}

// 2. Build and check. The build reads no .env file (vite.config.ts, web mode): only these.
console.log('Building the website…');
const env = { ...process.env };
for (const name of Object.keys(env)) if (name.startsWith('VITE_')) delete env[name];
const build = spawnSync('npm', ['run', 'build:web'], { cwd: ROOT, shell: process.platform === 'win32', stdio: 'inherit', env: { ...env, ...website } });
if (build.status !== 0) stop('The build or its check failed (above). Nothing was uploaded.');

// One online project for development and the real site is allowed, and said.
const project = builtProject();
if (prod && project && project === developmentProject()) {
  console.log(`\n! The real site uses ${project}, the same online project as LiferOS on this computer (npm run dev): what you do there changes everyone's real data.`);
}

// LiferCompanion beside the website (the newest built by `npm run desktop:release`, release/companion), so a phone with
// no computer gets it from the Download page and its updates from lifercompanion.json. Never in the repository.
const companion = path.join(ROOT, 'release', 'companion');
const apkFile = path.join(companion, 'LiferOS-Relay.apk');
if (fs.existsSync(apkFile) && fs.existsSync(path.join(companion, 'apk.json'))) {
  const apk = JSON.parse(fs.readFileSync(path.join(companion, 'apk.json'), 'utf8'));
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(apkFile)).digest('hex');
  if (apk.sha256 && apk.sha256 !== sha256) stop('release/companion/LiferOS-Relay.apk isn’t the build apk.json describes. Build it again (npm run desktop:release).');
  const out = path.join(ROOT, 'dist', 'download');
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(apkFile, path.join(out, 'LiferCompanion.apk'));
  const size = fs.statSync(apkFile).size;
  fs.writeFileSync(path.join(out, 'lifercompanion.json'), JSON.stringify({ versionCode: apk.versionCode, versionName: apk.versionName, builtAt: apk.builtAt, size, sha256, url: '/download/LiferCompanion.apk' }));
  console.log(`\nLiferCompanion ${apk.versionName} goes with the website (/download/LiferCompanion.apk).`);
} else {
  console.log('\n! No LiferCompanion built here yet (npm run desktop:release makes one): the website offers none.');
}

// 3. Upload, with the functions (netlify.toml). --no-build: the site was built and checked above; Netlify's CLI would
// otherwise build it again into dist, without LiferCompanion's files (and without web:check).
console.log(prod ? '\nUploading to the real site…' : '\nUploading a draft…');
const deployed = netlify(['deploy', '--no-build', '--dir', 'dist', ...(prod ? ['--prod'] : []), '--message', `LiferOS ${new Date().toISOString().slice(0, 16).replace('T', ' ')}${prod ? '' : ' (draft)'}`]);
if (deployed.status !== 0) stop('Netlify didn’t take the upload (above).');
console.log(prod ? '\n✓ The website is updated.' : '\n✓ The draft is up: open the Website draft URL above and check it. When it looks right: npm run web:deploy -- --prod');
