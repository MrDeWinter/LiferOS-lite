// Starting LiferOS's long-running services (The Business, Automation) in the background: they keep running
// when LiferOS's dev server restarts, and they never open a window.
//
// On Windows a detached process has no console, so every console program it starts (Postgres, turbo, git,
// an agent's CLI…) got a visible window of its own, and closing one by mistake stopped the service (its
// database died with "console closed", and the next start found it still holding its memory). Here the
// service runs in one hidden console, which everything it starts shares (background-runner.mjs starts it
// there and keeps its log). Ctrl+C or closing the terminal LiferOS runs in doesn't reach it either.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'background-runner.mjs');

// Start-Process makes the hidden console and answers the runner's id. Values come as environment variables,
// so the only quoting is around the runner's path.
const LAUNCH = [
  "$runner = '\"' + $env:LIFEROS_BG_RUNNER + '\"'",
  '$p = Start-Process -FilePath $env:LIFEROS_BG_NODE -ArgumentList $runner -WorkingDirectory $env:LIFEROS_BG_CWD -WindowStyle Hidden -PassThru',
  '[Console]::Out.Write($p.Id)',
].join('\n');

/** The names a folder's .env files set (as Vite reads them for `mode`), without their values. */
export function envFileNames(dir, mode) {
  const names = new Set();
  for (const file of ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`]) {
    let text = '';
    try {
      text = fs.readFileSync(path.join(dir, file), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const name = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=/.exec(line);
      if (name) names.add(name[1]);
    }
  }
  return [...names];
}

/**
 * A background service's environment: the one given, without Odin's keys (vite.config.ts loads them from
 * core/gods-eye-view/.env for Odin's proxies and names them in LIFEROS_ODIN_ENV_NAMES). No service needs them,
 * and The Business's agents can read their environment, which one printed into its run log.
 */
export function serviceEnv(env) {
  const odin = new Set((process.env.LIFEROS_ODIN_ENV_NAMES ?? '').split(',').filter(Boolean));
  return Object.fromEntries(Object.entries(env ?? {}).filter(([key]) => !odin.has(key) && key !== 'LIFEROS_ODIN_ENV_NAMES'));
}

/**
 * Starts `command args…` in the background, its output appended to `logFile`. Answers the id of a process
 * that lives exactly as long as the service, or throws.
 */
export function startInBackground({ command, args, cwd, env, logFile }) {
  env = serviceEnv(env);
  if (process.platform === 'win32') {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(LAUNCH, 'utf16le').toString('base64')], {
      env: {
        ...env,
        // In the desktop app this Node is Electron's, which runs the runner as Node only with ELECTRON_RUN_AS_NODE
        // (without it, it starts as a second LiferOS app and closes at once). The runner takes it off again unless
        // the service itself was given it (a service started on this same program, like the code runner).
        ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1', LIFEROS_BG_KEEP_ELECTRON_NODE: env?.ELECTRON_RUN_AS_NODE ? '1' : '' } : {}),
        LIFEROS_BG_NODE: process.execPath,
        LIFEROS_BG_RUNNER: RUNNER,
        LIFEROS_BG_CWD: cwd,
        LIFEROS_BG_SPEC: JSON.stringify({ command, args, cwd, logFile }),
      },
      windowsHide: true,
      timeout: 30_000,
      encoding: 'utf8',
    });
    const pid = Number((result.stdout || '').trim());
    if (Number.isInteger(pid) && pid > 0) return pid;
    throw new Error((result.stderr || result.error?.message || 'the hidden start didn’t answer').trim().split(/\r?\n/)[0]);
  }
  const log = fs.openSync(logFile, 'a');
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', log, log] });
  child.unref();
  return child.pid;
}
