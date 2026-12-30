// Starts Activepieces as its production image does (docker-entrypoint.sh, WORKER_AND_APP): its API (which also serves
// the builder) and its worker, together, from the Automation part's folder (the working directory). Run by
// vite-plugins/activepieces.mjs with the part's own Node.js; when either ends, so does the other, and this.

import { spawn } from 'node:child_process';

const APP = 'packages/server/api/dist/src/bootstrap.js';
const WORKER = 'packages/server/worker/dist/src/bootstrap.js';

const start = (script, extra) => spawn(process.execPath, ['--enable-source-maps', script], { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...extra } });

const app = start(APP, { AP_CONTAINER_TYPE: 'APP' });
const worker = start(WORKER, {});
let ending = false;
const end = (code) => {
  if (ending) return;
  ending = true;
  app.kill();
  worker.kill();
  setTimeout(() => process.exit(code ?? 1), 1000);
};
app.on('exit', end);
worker.on('exit', end);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => end(0));
