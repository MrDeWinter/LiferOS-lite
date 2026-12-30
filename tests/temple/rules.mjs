// The Temple's rules in plain Node: each tests/temple/rules/*.test.ts is bundled with LiferOS's own modules (esbuild),
// with region.ts, the online store and the device id stood in for, and run. Needs nothing running.
// Run: npm run test:temple
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { ROOT, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const lib = path.join(ROOT, 'src', 'lib');
const rules = path.join(ROOT, 'tests', 'temple', 'rules');
const out = outDir('rules');

const standIns = {
  name: 'stand-ins',
  setup(build) {
    build.onResolve({ filter: /^LIB\// }, (args) => ({ path: path.join(lib, `${args.path.slice('LIB/'.length)}.ts`) }));
    build.onResolve({ filter: /^TEMPLE\// }, (args) => {
      const name = args.path.slice('TEMPLE/'.length);
      return { path: path.join(lib, 'temple', /\.m?js$/.test(name) ? name : `${name}.ts`) };
    });
    build.onResolve({ filter: /\/region$/ }, () => ({ path: 'region', namespace: 'stub' }));
    build.onResolve({ filter: /supabaseBackend$/ }, () => ({ path: 'supabaseBackend', namespace: 'stub' }));
    build.onResolve({ filter: /^\.\/sources$/ }, () => ({ path: 'sources', namespace: 'stub' }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) =>
      args.path === 'region'
        ? {
            contents: `export const weekStartDay = () => 1;
              export const dateLocale = () => 'en-GB';
              export const daysIntoWeek = (d) => (d.getDay() - 1 + 7) % 7;
              export function startOfWeek(date) { const s = new Date(date.getFullYear(), date.getMonth(), date.getDate()); s.setDate(s.getDate() - daysIntoWeek(s)); return s; }`,
            loader: 'js',
          }
        : args.path === 'sources'
          ? { contents: 'export const deviceId = () => "test";', loader: 'js' }
          : { contents: 'export class SupabaseTempleBackend {}', loader: 'js' },
    );
  },
};

let failed = 0;
// npm run test:temple -- training runs only the files whose names have that in them.
const only = process.argv[2] ?? '';
for (const file of fs.readdirSync(rules).filter((f) => f.endsWith('.test.ts') && f.includes(only)).sort()) {
  const bundle = path.join(out, file.replace(/\.ts$/, '.mjs'));
  try {
    await esbuild.build({ entryPoints: [path.join(rules, file)], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning', define: { 'import.meta.env': '{"MODE":"test"}' }, nodePaths: [path.join(ROOT, 'node_modules')], plugins: [standIns] });
    const said = execFileSync(process.execPath, [bundle], { encoding: 'utf8' }).trim();
    console.log(`✓ ${file}${said ? ` — ${said}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${file}\n${String(error.stderr || error.message).trim().split('\n').slice(0, 12).join('\n')}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
