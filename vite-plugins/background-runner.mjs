// Runs one LiferOS service inside the hidden console background.mjs made for it: opens its log and starts
// it there (everything it starts shares the same windowless console), and ends when it ends. What to run
// comes as JSON in LIFEROS_BG_SPEC: { command, args, cwd, logFile }.

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const spec = JSON.parse(process.env.LIFEROS_BG_SPEC || '{}');
delete process.env.LIFEROS_BG_SPEC;
// Started on the desktop app's own program (background.mjs): the switch that made it Node goes no further, unless
// the service was given it too.
if (process.versions.electron && !process.env.LIFEROS_BG_KEEP_ELECTRON_NODE) delete process.env.ELECTRON_RUN_AS_NODE;
delete process.env.LIFEROS_BG_KEEP_ELECTRON_NODE;
const log = fs.openSync(spec.logFile, 'a');
// Hidden: in the desktop app this runner is the app's own program, which has no console, so the service would get a
// window of its own; hidden, it and everything it starts share one console nobody sees.
const child = spawn(spec.command, spec.args ?? [], { cwd: spec.cwd, env: process.env, stdio: ['ignore', log, log], windowsHide: true });
child.on('error', (error) => {
  fs.appendFileSync(spec.logFile, `[LiferOS] The service couldn't be started: ${error.message}\n`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));
