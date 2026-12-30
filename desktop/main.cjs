// LiferOS's desktop app (Electron, Windows): LiferOS in its own window, with its server (desktop/server.mjs) running
// alongside, and a tray icon that keeps it running when the window is closed, so the phone, WhatsApp and agents keep
// working. One LiferOS per computer: opening it again brings the open one to the front.
//
// Started from the repository with `npm run desktop` (scripts/desktop.mjs), or as the installed app.
// `--hidden` (how Windows starts it at sign-in, when the person chose that) starts it in the tray.

const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, session, shell } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.LIFEROS_PORT) || 5175;
const ORIGIN = `http://localhost:${PORT}`;
const ICONS = path.join(__dirname, 'icons');
const SERVER = path.join(__dirname, 'server.mjs');
const RESTART_CODE = 75;
const PORT_IN_USE = 98;
// Tests: links that would open in the person's browser are written to this file instead.
const EXTERNAL_LOG = process.env.LIFEROS_EXTERNAL_LOG;
function openOutside(url) {
  if (EXTERNAL_LOG) return fs.appendFileSync(EXTERNAL_LOG, `${url}\n`);
  shell.openExternal(url);
}

app.setName('LiferOS');
app.setAppUserModelId('app.liferos.desktop');
// LIFEROS_USER_DATA: another folder for the app's own state and browser data (tests; one LiferOS per such folder).
if (process.env.LIFEROS_USER_DATA) app.setPath('userData', process.env.LIFEROS_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

let win = null;
let tray = null;
let server = null;
let quitting = false;
let serverReady = false;
const startedHidden = process.argv.includes('--hidden');

// ---- Remembered: the window's place, and whether the tray note was shown ---------------------------------------

const STATE_FILE = path.join(app.getPath('userData'), 'window.json');
function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function writeState(patch) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...patch }));
  } catch {
    // only a convenience
  }
}

// ---- The server ------------------------------------------------------------------------------------------------------

const LOG_DIR = path.join(app.getPath('userData'), 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

function startServer() {
  serverReady = false;
  const log = fs.createWriteStream(path.join(LOG_DIR, 'server.log'), { flags: 'a' });
  log.write(`\n---- ${new Date().toISOString()} LiferOS ${app.getVersion()} ----\n`);
  server = fork(SERVER, [], {
    // Electron's own Node runs it, so nothing else needs installing.
    execPath: process.execPath,
    // From LiferOS's own folder, as `npm run dev` is: some parts find their files from there (skills/timesfm).
    cwd: path.join(__dirname, '..'),
    // LIFEROS_DESKTOP: the installed app, whose The Business and Automation are downloaded parts. Run from the
    // repository (npm run desktop), it uses the repository's own, as development does.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', LIFEROS_PORT: String(PORT), ...(app.isPackaged ? { LIFEROS_DESKTOP: app.getVersion() } : {}) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  server.on('message', (message) => {
    if (message?.type !== 'ready') return;
    serverReady = true;
    // From the starting page to LiferOS (a server started again for new settings leaves LiferOS where it was).
    if (win && !win.webContents.getURL().startsWith(ORIGIN)) win.loadURL(ORIGIN);
  });
  server.on('exit', (code) => {
    server = null;
    if (quitting) return;
    if (code === RESTART_CODE) return startServer();
    if (code === PORT_IN_USE) {
      dialog.showErrorBox('LiferOS is already running', `Something else is using LiferOS’s address (port ${PORT}): most likely the development server (npm run dev) or another copy of LiferOS. Close it, then open LiferOS again.`);
      quitting = true;
      return app.quit();
    }
    // Anything else: start it again, after a breath (what happened is in the log folder).
    setTimeout(startServer, 2000);
  });
}

function stopServer() {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    const s = server;
    s.once('exit', resolve);
    s.send({ type: 'stop' });
    setTimeout(() => {
      s.kill();
      resolve();
    }, 5000);
  });
}

// ---- The window --------------------------------------------------------------------------------------------------------

const STARTING_PAGE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{height:100%;margin:0;background:#0b0b0c;color:#a1a1a6;font:15px system-ui,'Segoe UI',sans-serif;display:grid;place-items:center}
  img{width:72px;height:72px;display:block;margin:0 auto 14px}
</style></head><body><div><img src="${ORIGIN}/liferos-logo.svg" onerror="this.remove()"><div>Opening LiferOS…</div></div></body></html>`)}`;

function createWindow() {
  const state = readState();
  win = new BrowserWindow({
    width: state.width ?? 1440,
    height: state.height ?? 900,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'LiferOS',
    icon: path.join(ICONS, 'icon.ico'),
    backgroundColor: '#0b0b0c',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  if (state.maximized) win.maximize();
  win.loadURL(serverReady ? ORIGIN : STARTING_PAGE);
  win.once('ready-to-show', () => {
    if (!startedHidden) win.show();
  });

  const remember = () => {
    if (!win || win.isMinimized()) return;
    writeState({ ...(win.isMaximized() ? {} : win.getBounds()), maximized: win.isMaximized() });
  };
  win.on('resize', remember);
  win.on('move', remember);

  // Closing the window keeps LiferOS running in the tray; Quit (tray) ends it.
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (!readState().trayNoteShown && tray) {
      tray.displayBalloon({ title: 'LiferOS is still running', content: 'Your phone, WhatsApp and agents keep working. Open it again here, or Quit from this icon.', iconType: 'none' });
      writeState({ trayNoteShown: true });
    }
  });

  // LiferOS's own tabs (a file opened in a tab) stay in LiferOS; everything else opens in the person's browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(ORIGIN) || url.startsWith('blob:') || url === 'about:blank') {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(ICONS, 'icon.ico'), backgroundColor: '#0b0b0c' } };
    }
    if (/^(https?|mailto|tel):/i.test(url)) openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(ORIGIN)) return;
    event.preventDefault();
    if (/^(https?|mailto|tel):/i.test(url)) openOutside(url);
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---- The tray ----------------------------------------------------------------------------------------------------------

function trayMenu() {
  const login = app.getLoginItemSettings({ args: ['--hidden'] });
  return Menu.buildFromTemplate([
    { label: 'Open LiferOS', click: showWindow },
    ...(updateReady && restartToUpdate ? [{ label: `Restart to update (${updateReady})`, click: () => void restartToUpdate() }] : []),
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: login.openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
        tray.setContextMenu(trayMenu());
      },
    },
    { label: 'Show the log folder', click: () => shell.openPath(LOG_DIR) },
    { type: 'separator' },
    { label: 'Quit LiferOS', click: quit },
  ]);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ICONS, 'icon-32.png')));
  tray.setToolTip('LiferOS');
  tray.setContextMenu(trayMenu());
  tray.on('click', showWindow);
}

async function quit() {
  quitting = true;
  await stopServer();
  app.quit();
}

// ---- Updates -----------------------------------------------------------------------------------------------------------
//
// The installed app looks for a newer release (GitHub, where the website's Download page finds it too) when it starts
// and every four hours, downloads it in the background, and offers Restart to update in the tray; otherwise it's put in
// the next time LiferOS quits. Not when run from the repository.

let updateReady = null; // the version downloaded and waiting

function watchForUpdates() {
  if (!app.isPackaged) return;
  // An installer built for this computer only (desktop:release --local, with no releases address) has nowhere to look:
  // its update address is a placeholder that can't answer, and asking it logged net::ERR_UNSAFE_PORT every 4 hours.
  try {
    const where = fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    if (/url:\s*https?:\/\/127\.0\.0\.1:9\b/.test(where)) return;
  } catch {
    // no update settings: electron-updater says so itself
  }
  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info() {}, warn() {}, error: (e) => fs.appendFileSync(path.join(LOG_DIR, 'updates.log'), `${new Date().toISOString()} ${e}\n`), debug() {} };
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info.version;
    tray?.setContextMenu(trayMenu());
    tray?.displayBalloon({ title: 'A new LiferOS is ready', content: `Version ${info.version}. Restart to update from this icon, or it’s put in the next time LiferOS quits.`, iconType: 'none' });
  });
  autoUpdater.on('error', () => {}); // offline, or no release yet: tried again later
  const look = () => autoUpdater.checkForUpdates().catch(() => {});
  look();
  setInterval(look, 4 * 60 * 60 * 1000).unref?.();
  restartToUpdate = async () => {
    quitting = true;
    await stopServer();
    autoUpdater.quitAndInstall(true, true);
  };
}
let restartToUpdate = null;

// ---- Permissions -------------------------------------------------------------------------------------------------------

function allowWhatLiferOSUses() {
  // The microphone (voice), notifications, the clipboard, full screen (Odin) and where this computer is (only
  // when it's asked for), from LiferOS's own pages only.
  const allowed = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'window-management', 'geolocation']);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const fromLiferOS = (details.requestingUrl ?? contents.getURL()).startsWith(ORIGIN);
    if (permission === 'media') return callback(fromLiferOS && (details.mediaTypes ?? []).every((t) => t === 'audio'));
    callback(fromLiferOS && allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => origin.startsWith(ORIGIN) && allowed.has(permission));
}

// ---- Start ---------------------------------------------------------------------------------------------------------

app.on('second-instance', showWindow);
app.on('window-all-closed', () => {
  // Stays in the tray.
});
app.on('before-quit', () => {
  quitting = true;
});

/**
 * A PDF from a page LiferOS drew (a CV or a letter: src/lib/jobs/cvDesign.ts; a world's story as a book:
 * src/lib/worlds/book.ts), with real text, made in a hidden window that runs no scripts, opens nothing and goes
 * nowhere. Only LiferOS's own pages may ask (preload.cjs). A page too long for an address (a book) is read from a
 * file of its own in the temporary folder, deleted straight after.
 */
function answerPdfRequests() {
  ipcMain.handle('liferos:print-pdf', async (event, html, options) => {
    const from = event.senderFrame ? event.senderFrame.url : '';
    if (!from.startsWith(ORIGIN)) throw new Error('Only LiferOS’s own pages can make a PDF.');
    if (typeof html !== 'string' || !html.startsWith('<!DOCTYPE html>') || html.length > 40_000_000) throw new Error('That page can’t be made into a PDF.');
    const page = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const big = html.length > 1_400_000 ? path.join(require('node:os').tmpdir(), `liferos-print-${process.pid}-${Date.now()}.html`) : null;
    try {
      page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      page.webContents.on('will-navigate', (e) => e.preventDefault());
      if (big) {
        fs.writeFileSync(big, html, 'utf8');
        await page.loadFile(big);
      } else await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      // Web fonts finish arriving just after the page has loaded.
      await new Promise((resolve) => setTimeout(resolve, 700));
      const pdf = await page.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: options && options.paper === 'letter' ? 'Letter' : 'A4' });
      return new Uint8Array(pdf);
    } finally {
      page.destroy();
      if (big) fs.rm(big, { force: true }, () => {});
    }
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  answerPdfRequests();
  allowWhatLiferOSUses();
  createTray();
  startServer();
  createWindow();
  watchForUpdates();
});

app.on('will-quit', (event) => {
  if (!server) return;
  event.preventDefault();
  stopServer().then(() => app.exit(0));
});
