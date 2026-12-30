#!/usr/bin/env node
/**
 * Resets LiferOS's local Activepieces instance to a clean slate: stops it,
 * then deletes its database, the accounts LiferOS created for each person,
 * and its generated secrets. The next visit to the Automation wing starts a
 * fresh instance and creates the accounts again.
 *
 * Use it to throw away development accounts before the official setup.
 * Everything built in Activepieces (flows, connections, tables) is deleted.
 *
 *   npm run activepieces:reset            # shows what would be deleted
 *   npm run activepieces:reset -- --yes   # deletes it
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'core', 'activepieces');
const DATA_DIR = path.join(os.homedir(), '.liferos', 'activepieces');
// Everything except `cache` (downloaded connector code, nothing personal).
const TARGETS = ['config', 'accounts.json', 'accounts.lock', 'secrets.env', 'launch.lock', 'worker-cache', 'server.log'];

function stopActivepieces() {
  if (process.platform === 'win32') {
    const needle = ROOT.replace(/'/g, "''");
    const script = `$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like '*${needle}*' }; $p | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch {} }; @($p).Count`;
    return Number(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim()) || 0;
  }
  try {
    execFileSync('pkill', ['-f', ROOT]);
    return 1;
  } catch {
    return 0; // nothing was running
  }
}

const present = TARGETS.map((name) => path.join(DATA_DIR, name)).filter((p) => fs.existsSync(p));
if (!process.argv.includes('--yes')) {
  console.log(present.length ? `Would stop Activepieces and delete:\n${present.map((p) => `  ${p}`).join('\n')}` : 'Nothing to reset.');
  console.log('\nRun `npm run activepieces:reset -- --yes` to do it.');
  process.exit(0);
}

const stopped = stopActivepieces();
if (stopped) {
  console.log(`Stopped ${stopped} Activepieces process(es).`);
  await new Promise((resolve) => setTimeout(resolve, 2000)); // let Windows release the database files
}
for (const p of present) {
  fs.rmSync(p, { recursive: true, force: true });
  console.log(`Deleted ${p}`);
}
console.log('Done. Open the Automation wing to start a fresh instance.');
