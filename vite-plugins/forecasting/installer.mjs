// Sets up Odin's price forecasts (Google's TimesFM, skills/timesfm) on this computer, from inside LiferOS.
//
// The forecaster is a Python program that needs PyTorch and the timesfm package (about 2 GB). The desktop app brings
// Python (desktop/python) but not those, so this makes its own copy of
// that Python in LiferOS's data folder, adds pip, and installs them there: PyTorch's CPU build from pytorch.org and
// timesfm from PyPI. Nothing is changed in the installed app, so an update never takes it away, and the model's own
// weights (about 800 MB) are fetched from Hugging Face by the first forecast, into the same folder.
//
//   where        %LOCALAPPDATA%\LiferOS\forecasting  (LIFEROS_FORECAST_DIR for tests)
//   python from  LIFEROS_PYTHON, or <app>/desktop/python (a copy is made; the app's own is never touched)
//
// Used by the server part forecasting.mjs (its status and install addresses) and by Odin's forecast.js (which Python to run).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const isWindows = process.platform === 'win32';

export const forecastDir = () =>
  process.env.LIFEROS_FORECAST_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.liferos'), isWindows ? 'LiferOS' : '', 'forecasting');

const pythonIn = (dir) => path.join(dir, 'python', isWindows ? 'python.exe' : 'bin/python3');
const readyFile = (dir) => path.join(dir, 'ready.json');

/** The Python LiferOS brought (or was pointed at): what the copy is made from. Undefined when there isn't one. */
export function basePython() {
  const given = process.env.LIFEROS_PYTHON;
  if (given && fs.existsSync(given)) return given;
  const bundled = path.join(ROOT, 'desktop', 'python', isWindows ? 'python.exe' : 'bin/python3');
  return fs.existsSync(bundled) ? bundled : undefined;
}

/** The set-up Python's program and where its downloads go, when forecasting is ready; null otherwise. */
export function readyPython() {
  const dir = forecastDir();
  return fs.existsSync(readyFile(dir)) && fs.existsSync(pythonIn(dir)) ? { python: pythonIn(dir), home: path.join(dir, 'huggingface') } : null;
}

/** A Python's `._pth` file makes site-packages and `import site` work (an embeddable Python ignores both until it says so). */
export function pathFileText(existing) {
  const lines = existing.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  const keep = lines.filter((l) => l.trim() !== 'import site' && l.trim() !== 'Lib\\site-packages' && l.trim() !== 'Lib/site-packages');
  return [...keep, 'Lib\\site-packages', 'import site', ''].join('\r\n');
}

// ---- The job ---------------------------------------------------------------------------------------------------

const STEPS = [
  { id: 'copy', label: 'Making a copy of LiferOS’s Python' },
  { id: 'pip', label: 'Adding Python’s package installer' },
  { id: 'torch', label: 'Downloading PyTorch (about 200 MB)' },
  { id: 'timesfm', label: 'Downloading TimesFM and what it needs' },
  { id: 'check', label: 'Checking that it starts' },
];

let job = null; // { step, detail, error, running, startedAt, lines }

const tail = (lines) => lines.slice(-6).join('\n');

function run(command, args, { cwd, onLine, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1', PIP_NO_INPUT: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let buffer = '';
    const read = (chunk) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split(/\r?\n|\r/);
      buffer = parts.pop() ?? '';
      for (const line of parts) if (line.trim()) onLine?.(line.trim());
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} ${args.slice(0, 3).join(' ')} stopped with code ${code}.`))));
  });
}

/** pip's own lines made short and plain: what it is downloading, and how big. */
export function plainPipLine(line) {
  const got = /^Downloading ([\w.\-]+?)(?:-[\d][^\s]*)?\.(?:whl|tar\.gz)\s*(?:\(([^)]+)\))?/.exec(line) ?? /^Collecting ([\w.\-\[\]]+)/.exec(line);
  if (!got) return undefined;
  return line.startsWith('Collecting') ? `Looking up ${got[1]}` : `Downloading ${got[1]}${got[2] ? ` (${got[2]})` : ''}`;
}

async function install() {
  const base = basePython();
  const dir = forecastDir();
  const lines = [];
  const note = (text) => {
    if (text) job.detail = text;
  };
  const log = (line) => {
    lines.push(line);
    if (lines.length > 400) lines.shift();
    note(plainPipLine(line));
    job.lines = tail(lines);
  };
  const set = (id) => {
    job.step = id;
    job.detail = '';
  };
  try {
    // PyTorch has very deep folders, and Windows stops at 260 characters in a path: a long folder name would fail half-way.
    if (isWindows && dir.length > 100) throw new Error(`The folder for forecasting (${dir}) is too long for PyTorch’s files on Windows. Use a shorter one (LIFEROS_FORECAST_DIR).`);
    fs.mkdirSync(dir, { recursive: true });
    fs.rmSync(readyFile(dir), { force: true });

    set('copy');
    const target = path.join(dir, 'python');
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.dirname(base), target, { recursive: true });
    const pth = fs.readdirSync(target).find((f) => /^python\d+\._pth$/.test(f));
    if (pth) fs.writeFileSync(path.join(target, pth), pathFileText(fs.readFileSync(path.join(target, pth), 'utf8')));
    fs.mkdirSync(path.join(target, 'Lib', 'site-packages'), { recursive: true });
    const python = pythonIn(dir);

    set('pip');
    const getPip = path.join(dir, 'get-pip.py');
    const response = await fetch('https://bootstrap.pypa.io/get-pip.py', { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`pypa.io answered ${response.status} for the package installer.`);
    fs.writeFileSync(getPip, Buffer.from(await response.arrayBuffer()));
    await run(python, [getPip, '--no-warn-script-location'], { cwd: dir, onLine: log });

    set('torch');
    await run(python, ['-m', 'pip', 'install', '--no-warn-script-location', 'torch', '--index-url', 'https://download.pytorch.org/whl/cpu'], { cwd: dir, onLine: log });

    set('timesfm');
    await run(python, ['-m', 'pip', 'install', '--no-warn-script-location', 'timesfm[torch]'], { cwd: dir, onLine: log });

    set('check');
    await run(python, ['-c', 'import torch, timesfm; print("ok")'], { cwd: dir, onLine: log });

    fs.writeFileSync(readyFile(dir), JSON.stringify({ at: new Date().toISOString(), python: 'copy of ' + path.basename(path.dirname(base)) }));
    job = { ...job, running: false, step: 'done', detail: '', error: undefined };
  } catch (error) {
    job = { ...job, running: false, error: `${error instanceof Error ? error.message : String(error)}${job.lines ? `\n${job.lines}` : ''}` };
  }
}

/** Where forecasting stands, in words a screen can show. */
export function forecastStatus() {
  if (job?.running) return { state: 'installing', steps: STEPS, step: job.step, detail: job.detail, startedAt: job.startedAt };
  if (readyPython()) return { state: 'ready' };
  if (job?.error) return { state: 'failed', error: job.error, steps: STEPS, step: job.step };
  // A development copy set up by hand (skills/timesfm/README.md) counts too.
  const venv = path.join(ROOT, 'skills', 'timesfm', '.venv', isWindows ? 'Scripts/python.exe' : 'bin/python');
  if (fs.existsSync(venv)) return { state: 'ready', by: 'a copy set up by hand' };
  if (!basePython()) return { state: 'unavailable', note: 'LiferOS brings its own Python in the desktop app, which sets this up for you. From the source, follow skills/timesfm/README.md.' };
  return { state: 'missing', steps: STEPS };
}

/** Starts the set-up (once; asking again while it runs does nothing). */
export function startForecastInstall() {
  if (job?.running) return forecastStatus();
  if (!basePython()) return forecastStatus();
  job = { running: true, step: 'copy', detail: '', startedAt: new Date().toISOString(), lines: '' };
  void install();
  return forecastStatus();
}
