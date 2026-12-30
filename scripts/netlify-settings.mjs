// The website's settings from the Netlify site this folder is linked to: what the website is built with
// (web-deploy.mjs), and what a desktop release is built with (desktop-release.mjs), so both belong to the same online
// project. Only the VITE_ ones; values are never printed.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REQUIRED = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'];

export class SetupProblem extends Error {}

/** Runs Netlify's command line; `quiet` keeps its output (which may hold values) off the screen. */
export function netlify(args, { quiet = false } = {}) {
  return spawnSync('netlify', args, { cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
}

/** The linked site's VITE_ settings; throws a SetupProblem saying what to do when something is missing. */
export function netlifySettings() {
  if (netlify(['--version'], { quiet: true }).status !== 0) throw new SetupProblem('Netlify’s command line isn’t installed. Run:\n\n    npm install -g netlify-cli\n    netlify login\n\nthen this again.');
  if (!fs.existsSync(path.join(ROOT, '.netlify', 'state.json'))) throw new SetupProblem('This folder isn’t linked to a Netlify site yet. Run:\n\n    netlify link\n\nand choose LiferOS’s site (docs/going-live.md, Part 3).');
  const listed = netlify(['env:list', '--json', '--context', 'production'], { quiet: true });
  if (listed.status !== 0) throw new SetupProblem(`Netlify didn’t give the site’s settings: ${(listed.stderr || listed.stdout || '').trim().split(/\r?\n/)[0]}\nAre you signed in? Run: netlify login`);
  let settings;
  try {
    settings = JSON.parse(listed.stdout);
  } catch {
    throw new SetupProblem('Netlify’s answer about the site’s settings wasn’t readable. Update its command line: npm install -g netlify-cli');
  }
  const missing = REQUIRED.filter((name) => !String(settings[name] ?? '').trim());
  if (missing.length) {
    throw new SetupProblem(`The Netlify site is missing ${missing.join(' and ')}. Set them with the values from Supabase (Project Settings → API Keys; the publishable key, never the secret one):\n\n    netlify env:set VITE_SUPABASE_URL https://<project>.supabase.co\n    netlify env:set VITE_SUPABASE_ANON_KEY <publishable key>`);
  }
  return Object.fromEntries(Object.entries(settings).filter(([name]) => name.startsWith('VITE_')));
}

/**
 * The linked Netlify site's own address (its custom domain when it has one), or '' when Netlify can't be asked. Used
 * as the website LiferCompanion opens when VITE_LIFEROS_WEBSITE isn't set, so a phone with no computer finds it.
 */
export function linkedSiteUrl() {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(ROOT, '.netlify', 'state.json'), 'utf8'));
    if (!state.siteId) return '';
    // Windows' shell drops the quotes inside an argument unless they're escaped and the whole is quoted.
    const data = JSON.stringify({ site_id: state.siteId });
    const asked = netlify(['api', 'getSite', '--data', process.platform === 'win32' ? `"${data.replace(/"/g, '\\"')}"` : data], { quiet: true });
    if (asked.status !== 0) return '';
    const site = JSON.parse(asked.stdout);
    const url = String(site.ssl_url || site.url || '').trim().replace(/\/+$/, '');
    return /^https:\/\//.test(url) ? url : '';
  } catch {
    return '';
  }
}
