// Stops the background services started from this folder by `npm run dev`: The Business (core/paperclip) and
// Automation (core/activepieces). They keep running after the dev server stops, by
// design; before switching to the installed desktop app (docs/going-live.md, Part 6) they should stop, or the app
// would use these copies instead of its own. Their data stays where it is, and the desktop app uses the same.
//
//   npm run services:stop

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVICES = [
  ['The Business', path.join(ROOT, 'core', 'paperclip')],
  ['Automation', path.join(ROOT, 'core', 'activepieces')],
];

// Each service's runner (vite-plugins/background-runner.mjs) and everything under it; the database processes they
// leave are ended by The Business's own start next time.
const script = (folder) => `
$folder = '${folder.replace(/'/g, "''")}'
$all = Get-CimInstance Win32_Process
$roots = $all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($folder) -and $_.Name -eq 'node.exe' }
$stopped = 0
foreach ($p in $roots) {
  $top = $p
  $up = $all | Where-Object { $_.ProcessId -eq $top.ParentProcessId }
  if ($up -and $up.CommandLine -like '*background-runner.mjs*') { $top = $up }
  taskkill /PID $top.ProcessId /T /F 2>$null | Out-Null
  $stopped++
}
$stopped`;

for (const [name, folder] of SERVICES) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script(folder)], { encoding: 'utf8', windowsHide: true });
  const count = Number(result.stdout.trim().split(/\r?\n/).pop()) || 0;
  console.log(`${count ? '✓ stopped' : '· not running:'} ${name}`);
}
