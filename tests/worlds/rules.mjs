// Worlds' rules in plain Node: each tests/worlds/rules/*.test.ts is bundled with LiferOS's own modules (esbuild) and
// run. Needs nothing running. Run: npm run test:worlds (npm run test:worlds -- names runs only matching files).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { ROOT, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const lib = path.join(ROOT, 'src', 'lib');
const rules = path.join(ROOT, 'tests', 'worlds', 'rules');
const out = outDir('worlds-rules');

const aliases = {
  name: 'aliases',
  setup(build) {
    build.onResolve({ filter: /^WORLDS\// }, (args) => ({ path: path.join(lib, 'worlds', `${args.path.slice('WORLDS/'.length)}.ts`) }));
    build.onResolve({ filter: /^LIB\// }, (args) => {
      const name = args.path.slice('LIB/'.length);
      return { path: path.join(lib, /\.m?js$/.test(name) ? name : `${name}.ts`) };
    });
  },
};

let failed = 0;
const only = process.argv[2] ?? '';
for (const file of fs.readdirSync(rules).filter((f) => f.endsWith('.test.ts') && f.includes(only)).sort()) {
  const bundle = path.join(out, file.replace(/\.ts$/, '.mjs'));
  try {
    await esbuild.build({ entryPoints: [path.join(rules, file)], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning', define: { 'import.meta.env': '{"MODE":"test"}' }, nodePaths: [path.join(ROOT, 'node_modules')], plugins: [aliases] });
    const said = execFileSync(process.execPath, [bundle], { encoding: 'utf8' }).trim();
    console.log(`✓ ${file}${said ? ` — ${said}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${file}\n${String(error.stderr || error.message).trim().split('\n').slice(0, 14).join('\n')}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
