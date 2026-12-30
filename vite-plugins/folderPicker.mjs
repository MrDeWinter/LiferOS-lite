// "Browse…" for a folder on this computer, at LiferOS's own address: POST /api/liferos/pick-folder
// with { title?, startIn? } opens Windows' own folder window (folder-picker/FolderPicker.cs, through
// PowerShell) and answers { path } (null when it's closed without choosing). A web page can't learn a
// folder's path by itself, so the desktop suite opens the window. Same-origin requests only, one
// window at a time (Browse… again replaces one that got lost), and nothing else: it only reports the
// folder the person chose.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROUTE = '/api/liferos/pick-folder';
const PICKER_CS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'folder-picker', 'FolderPicker.cs');
const WAIT_MS = 15 * 60_000;

// A problem is written as the sentence the picker gave, without PowerShell's "Exception calling …"; no
// progress either (piped, PowerShell sends it as CLIXML on the same stream).
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'try {',
  '  Add-Type -Path $env:LIFEROS_PICKER_CS',
  '  $chosen = [LiferosFolderPicker]::Pick($env:LIFEROS_PICKER_TITLE, $env:LIFEROS_PICKER_START)',
  '} catch {',
  '  $problem = $_.Exception',
  '  while ($problem.InnerException) { $problem = $problem.InnerException }',
  '  [Console]::Error.Write($problem.Message)',
  '  exit 1',
  '}',
  'if ($chosen) { [Console]::Out.Write($chosen) }',
].join('\n');

// The folder window that's open now, if any.
let current = null;

function pickFolder({ title, startIn }) {
  // One at a time: a window from an earlier Browse… (lost behind others, say) makes way for this one.
  if (current) {
    current.replaced = true;
    current.kill();
    current = null;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      {
        windowsHide: true,
        // No input: PowerShell given an input pipe waits for it to close, and never got that far.
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, LIFEROS_PICKER_CS: PICKER_CS, LIFEROS_PICKER_TITLE: title, LIFEROS_PICKER_START: startIn },
      },
    );
    current = child;
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), WAIT_MS);
    child.stdout.on('data', (chunk) => (out += chunk.toString('utf8')));
    child.stderr.on('data', (chunk) => (err += chunk.toString('utf8')));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (current === child) current = null;
      if (code === 0 || child.replaced) resolve(out.trim() || null);
      else {
        const problem = err.replace(/#< CLIXML/g, '').replace(/<Objs[\s\S]*?<\/Objs>/g, '').trim().split(/\r?\n/)[0];
        reject(new Error(problem || `the folder window stopped (${code})`));
      }
    });
  });
}

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 10_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function folderPickerPlugin() {
  return {
    name: 'liferos-folder-picker',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== ROUTE) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'Folders are picked with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can open the folder window.' });
        if (process.platform !== 'win32') return reply(501, { error: 'Type the folder’s full path: the folder window is only on Windows for now.' });
        const body = await readJson(req);
        const title = typeof body.title === 'string' ? body.title.slice(0, 200) : 'Choose a folder';
        const startIn = typeof body.startIn === 'string' ? body.startIn.slice(0, 1000) : '';
        try {
          reply(200, { path: await pickFolder({ title, startIn }) });
        } catch (error) {
          reply(500, { error: `The folder window couldn’t open: ${error instanceof Error ? error.message : String(error)}` });
        }
      });
    },
  };
}
