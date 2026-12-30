// The job search's rules in plain Node: each tests/jobs/rules/*.test.ts is bundled with LiferOS's own modules (esbuild)
// and run. Needs nothing running.
// Run: npm run test:jobs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { ROOT, outDir } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const lib = path.join(ROOT, 'src', 'lib');
const rules = path.join(ROOT, 'tests', 'jobs', 'rules');
const out = outDir('jobs-rules');

const paths = {
  name: 'paths',
  setup(build) {
    build.onResolve({ filter: /^LIB\// }, (args) => ({ path: path.join(lib, `${args.path.slice('LIB/'.length)}.ts`) }));
  },
};

let failed = 0;
const only = process.argv[2] ?? '';
for (const file of fs.readdirSync(rules).filter((f) => f.endsWith('.test.ts') && f.includes(only)).sort()) {
  const bundle = path.join(out, file.replace(/\.ts$/, '.mjs'));
  try {
    await esbuild.build({ entryPoints: [path.join(rules, file)], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning', external: ['mammoth'], define: { 'import.meta.env': '{"MODE":"test"}' }, nodePaths: [path.join(ROOT, 'node_modules')], plugins: [paths] });
    const said = execFileSync(process.execPath, [bundle], { encoding: 'utf8' }).trim();
    console.log(`✓ ${file}${said ? ` — ${said}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${file}\n${String(error.stderr || error.stdout || error.message).trim().split('\n').slice(0, 16).join('\n')}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
