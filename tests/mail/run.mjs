// Mail's and the calendar's logic in plain Node (2026-11-04): rules, Focused and Other, flags' days, repeats across a
// clock change, invitations written and read back (iCalendar), free times, the outbox never sending an email twice,
// and the mail relay refusing invitations it doesn't send. Each tests/mail/cases/*.test.ts is bundled with LiferOS's
// own modules (esbuild), with the region, the sign-in and heavy neighbours stood in for, and run in Copenhagen's time
// zone (so the clock change of 25 October 2026 is in range). No network, no mailbox, nothing sent.
// Run: npm run test:mail
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { ROOT, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const cases = path.join(ROOT, 'tests', 'mail', 'cases');
const out = outDir('mail');

const standIns = {
  name: 'stand-ins',
  setup(build) {
    build.onResolve({ filter: /\/region$/ }, () => ({ path: 'region', namespace: 'stub' }));
    build.onResolve({ filter: /\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    build.onResolve({ filter: /\/leader$/ }, () => ({ path: 'leader', namespace: 'stub' }));
    // The outbox's neighbours: what it calls after sending is recorded, not done.
    build.onResolve({ filter: /^\.\/(assistant|crmMail|contacts|relay)$/ }, (args) => (args.importer.endsWith(path.join('mail', 'outbox.ts')) ? { path: path.join(cases, '_outboxStubs.ts') } : undefined));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
      if (args.path === 'region') {
        return {
          contents: `export const weekStartDay = () => 1;
            export const dateLocale = () => 'en-GB';
            export const activeRegion = () => ({ country: 'DK', currency: 'EUR' });
            export const daysIntoWeek = (d) => (d.getDay() - 1 + 7) % 7;
            export const weekdayNames = () => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            export function startOfWeek(date) { const s = new Date(date.getFullYear(), date.getMonth(), date.getDate()); s.setDate(s.getDate() - daysIntoWeek(s)); return s; }`,
          loader: 'js',
        };
      }
      if (args.path === 'supabase') return { contents: 'export const signedInHeaders = async () => ({}); export const supabaseClient = () => null; export const currentOnlinePeople = () => [];', loader: 'js' };
      return { contents: 'export const useLeader = () => true;', loader: 'js' };
    });
  },
};

let failed = 0;
const only = process.argv.slice(2);
for (const file of fs.readdirSync(cases).filter((f) => f.endsWith('.test.ts') && (!only.length || only.some((o) => f.includes(o)))).sort()) {
  const bundle = path.join(out, file.replace(/\.ts$/, '.mjs'));
  try {
    await esbuild.build({ entryPoints: [path.join(cases, file)], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning', define: { 'import.meta.env': '{"MODE":"test"}' }, nodePaths: [path.join(ROOT, 'node_modules')], plugins: [standIns], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
    const said = execFileSync(process.execPath, [bundle], { encoding: 'utf8', env: { ...process.env, TZ: 'Europe/Copenhagen' }, timeout: 60_000 }).trim();
    console.log(`✓ ${file}${said ? ` — ${said}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${file}\n${String(error.stderr || error.stdout || error.message).trim().split('\n').slice(0, 30).join('\n')}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
