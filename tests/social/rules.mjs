// Social's rules, its relay and its publisher in plain Node: each tests/social/rules/*.test.ts is bundled with LiferOS's
// own modules (esbuild), with the region, the sign-in header and the edition stood in for, and run. The relay and the
// publisher talk to stand-in Mastodon and Bluesky servers on this computer (tests/social/rules/_networks.ts) and the
// publisher keeps its posts in a small stand-in for IndexedDB (_fakes.ts). No network, no keys, nothing is posted.
// Run: npm run test:social
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { ROOT, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const rules = path.join(ROOT, 'tests', 'social', 'rules');
const out = outDir('social');

const standIns = {
  name: 'stand-ins',
  setup(build) {
    build.onResolve({ filter: /\/region$/ }, () => ({ path: 'region', namespace: 'stub' }));
    build.onResolve({ filter: /\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    build.onResolve({ filter: /\/leader$/ }, () => ({ path: 'leader', namespace: 'stub' }));
    // The CRM's store, which holds the approvals an agent's request waits in, is a small recorder here.
    build.onResolve({ filter: /\/crm\/store$/ }, () => ({ path: path.join(rules, '_crmStub.ts') }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
      if (args.path === 'region') {
        return {
          contents: `export const weekStartDay = () => 1;
            export const dateLocale = () => 'en-GB';
            export const daysIntoWeek = (d) => (d.getDay() - 1 + 7) % 7;
            export function startOfWeek(date) { const s = new Date(date.getFullYear(), date.getMonth(), date.getDate()); s.setDate(s.getDate() - daysIntoWeek(s)); return s; }`,
          loader: 'js',
        };
      }
      if (args.path === 'supabase') return { contents: 'export const signedInHeaders = async () => ({}); export const supabaseClient = () => null;', loader: 'js' };
      return { contents: 'export const useLeader = () => true;', loader: 'js' };
    });
  },
};

let failed = 0;
const only = process.argv.slice(2);
for (const file of fs.readdirSync(rules).filter((f) => f.endsWith('.test.ts') && (!only.length || only.some((o) => f.includes(o)))).sort()) {
  const bundle = path.join(out, file.replace(/\.ts$/, '.mjs'));
  try {
    await esbuild.build({ entryPoints: [path.join(rules, file)], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning', define: { 'import.meta.env': '{"MODE":"test"}' }, nodePaths: [path.join(ROOT, 'node_modules')], plugins: [standIns], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
    const said = execFileSync(process.execPath, [bundle], { encoding: 'utf8', env: { ...process.env, LIFEROS_SOCIAL_ALLOW_PRIVATE: '1' }, timeout: 60_000 }).trim();
    console.log(`✓ ${file}${said ? ` — ${said}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${file}\n${String(error.stderr || error.stdout || error.message).trim().split('\n').slice(0, 20).join('\n')}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
