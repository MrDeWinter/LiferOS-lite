// Checks the website's build (dist/) and its functions for keys, passwords and other secrets before anything is
// uploaded to Netlify. Run by `npm run build:web` (so every website build is checked) and by `npm run web:deploy`.
//
// It fails when it finds:
// - a value from this computer's .env files (the project's own and Odin's, core/gods-eye-view), other than the
//   online project's address and publishable key, which the website is meant to carry;
// - anything shaped like a secret: Supabase's secret or service-role key, private keys, OpenRouter, Anthropic,
//   OpenAI, GitHub, AWS, Slack or Google keys;
// - a .env file among the files to upload.
// Values are never printed: only which file, what kind, and where.
//
// `--project` prints which online project the build talks to; web-deploy.mjs uses it to refuse a production deploy
// that would talk to the development project.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// LIFEROS_WEB_DIST: another build folder (the tests check planted secrets in one of their own).
const DIST = process.env.LIFEROS_WEB_DIST ? path.resolve(process.env.LIFEROS_WEB_DIST) : path.join(ROOT, 'dist');
// The functions and the desktop modules they bundle (netlify/functions/*.mjs).
const SOURCES = ['netlify', 'vite-plugins/mail', 'vite-plugins/mailjet', 'vite-plugins/social', 'vite-plugins/jobs', 'vite-plugins/calendar'].map((dir) => path.join(ROOT, dir));
const PUBLIC_NAMES = new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LIFEROS_RELEASES', 'VITE_LIFEROS_EDITION']);
const TEXT = /\.(js|mjs|cjs|css|html|json|map|txt|svg|xml|md|webmanifest|toml)$/i;

/** name -> value from a folder's .env files (as Vite reads them). */
export function envValues(dir) {
  const values = new Map();
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!/^\.env(\..+)?$/.test(file) || file.endsWith('.example')) continue;
    for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, '$2').trim();
      if (value) values.set(match[1], value);
    }
  }
  return values;
}

const SHAPES = [
  ['a Supabase secret key', /sb_secret_[A-Za-z0-9_-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['an OpenRouter key', /sk-or-v1-[a-f0-9]{20,}/],
  ['an Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['an OpenAI key', /sk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ['a GitHub token', /\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{30,})/],
  ['an AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
];

/** JSON web tokens in the text whose role is service_role (Supabase's old secret key). */
function serviceRoleTokens(text) {
  const found = [];
  for (const match of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)) {
    try {
      const payload = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
      if (payload?.role === 'service_role') found.push(match.index);
    } catch {
      // not a token
    }
  }
  return found;
}

function* files(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else yield full;
  }
}

/** Which Supabase project a build talks to: its reference (the address's first part), or null. */
export function builtProject(dir = DIST) {
  for (const file of files(path.join(dir, 'assets'))) {
    if (file.includes(`${path.sep}cesium${path.sep}`)) continue;
    if (!file.endsWith('.js')) continue;
    const match = /https:\/\/([a-z0-9]{20})\.supabase\.co/.exec(fs.readFileSync(file, 'utf8'));
    if (match) return match[1];
  }
  return null;
}

/** The development project's reference (from this computer's .env files), or null. */
export function developmentProject() {
  const url = envValues(ROOT).get('VITE_SUPABASE_URL') ?? '';
  return /https:\/\/([a-z0-9]{20})\.supabase\.co/.exec(url)?.[1] ?? null;
}

/** This computer's .env values that must never travel (the online project's address and publishable key may). */
function secretValues() {
  const own = envValues(ROOT);
  const odin = envValues(path.join(ROOT, 'core', 'gods-eye-view'));
  const secrets = [];
  for (const [name, value] of [...own, ...odin]) {
    if (PUBLIC_NAMES.has(name) || value.length < 12) continue;
    secrets.push({ name, value });
  }
  return secrets;
}

/**
 * What in these files must never leave this computer, in words (never the values). `skip(file)`: files to pass over
 * (the desktop app's installed dependencies, which are npm's, not ours). Each problem says where and what kind.
 */
export function scanForSecrets(paths, { skip = () => false } = {}) {
  const problems = [];
  const secrets = secretValues();
  for (const file of paths) {
    if (skip(file)) continue;
    const where = path.relative(ROOT, file);
    if (/^\.env(\..+)?$/.test(path.basename(file)) && !file.endsWith('.example')) {
      problems.push(`${where}: a .env file would be uploaded`);
      continue;
    }
    if (!TEXT.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const { name, value } of secrets) if (text.includes(value)) problems.push(`${where}: the value of ${name} from a .env file`);
    for (const [kind, shape] of SHAPES) if (shape.test(text)) problems.push(`${where}: something shaped like ${kind}`);
    if (serviceRoleTokens(text).length) problems.push(`${where}: a Supabase service-role key`);
  }
  return problems;
}

export { files as filesUnder };

export function checkWebsite() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) return ['dist/ has no index.html: build the website first (npm run build:web).'];
  return scanForSecrets([...files(DIST), ...SOURCES.flatMap((dir) => [...files(dir)])]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkWebsite();
  if (problems.length) {
    console.error('\n✗ The website build has something that must never be uploaded:\n');
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('\nNothing was uploaded. Remove it (keys belong in Settings on each device, never in the code), build again, and run the check again.\n');
    process.exit(1);
  }
  const project = builtProject();
  const dev = developmentProject();
  console.log('✓ No keys or secrets in the website build.');
  if (!project) console.log('! It isn’t connected to an online project: it will show “This LiferOS isn’t set up yet”. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY on Netlify.');
  else console.log(`  It talks to the online project ${project}${project === dev ? ' (the same project as LiferOS on this computer, from its .env.local)' : ''}.`);
}
