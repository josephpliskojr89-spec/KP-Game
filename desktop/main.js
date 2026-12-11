/* K-Pop Agency Manager as a desktop app (v0.12.1, BIBLE §147).

   One window serves the same game the browser build runs, from
   desktop/game (staged by stage.js) under its own address, app://game/.
   Only files inside that folder are served, and the ?v= cache-busters the
   page carries are ignored. The page cannot reach Node or the disk: the
   preload hands it its saves, and nothing else. Saves are files in the
   app's own folder, with no cap; the folder is shown in the System menu.

   The window opens at 1440 by 900 or the screen, whichever is smaller,
   and never smaller than 1280 by 720. It remembers its size, place and
   whether it was maximised or full screen. F11 toggles full screen. One
   copy of the app runs at a time, so two windows never write one save. */
'use strict';
const { app, BrowserWindow, Menu, ipcMain, protocol, screen, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { createStore } = require('./store');
const { resolveGameFile, mimeOf } = require('./serve');

const ROOT = path.join(__dirname, 'game');
const HOME = 'app://game/index.html';
const MIN = { width: 1280, height: 720 };

// a test run keeps its saves and window apart from a player's
if (process.env.KPAM_USER_DATA) app.setPath('userData', process.env.KPAM_USER_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win = null;
let store = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}

function serve(request) {
  const file = resolveGameFile(ROOT, request.url);
  if (!file) return new Response('not found', { status: 404 });
  return fs.promises.readFile(file).then(
    data => new Response(data, { headers: { 'content-type': mimeOf(file) } }),
    () => new Response('not found', { status: 404 }));
}

// the window's size and place, as it was left
const BOUNDS = () => path.join(app.getPath('userData'), 'window.json');
function readBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(BOUNDS(), 'utf8'));
    if (![b.width, b.height].every(Number.isFinite)) return null;
    // a place on a screen that is no longer there is forgotten
    if (Number.isFinite(b.x) && Number.isFinite(b.y)) {
      const area = screen.getDisplayMatching({ x: b.x, y: b.y, width: b.width, height: b.height }).workArea;
      const seen = Math.min(b.x + b.width, area.x + area.width) - Math.max(b.x, area.x) >= 200 &&
        Math.min(b.y + b.height, area.y + area.height) - Math.max(b.y, area.y) >= 120;
      if (!seen) { delete b.x; delete b.y; }
    }
    return b;
  } catch (e) { return null; }
}
function keepBounds() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(BOUNDS(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height,
      maximized: win.isMaximized(), fullscreen: win.isFullScreen() }));
  } catch (e) { /* a window that forgets its place is no harm */ }
}

function fromGame(event) {
  const url = event.senderFrame ? event.senderFrame.url : '';
  return typeof url === 'string' && url.startsWith('app://game/');
}

function start() {
  store = createStore(path.join(app.getPath('userData'), 'saves'));
  protocol.handle('app', serve);

  // the page asks for nothing: no camera, no notifications, no location
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(false));
  // and the app calls nobody: no spell-check dictionaries fetched from the web
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);

  ipcMain.on('store:get', (e, key) => { e.returnValue = fromGame(e) ? store.get(key) : null; });
  ipcMain.on('store:set', (e, key, value) => { e.returnValue = fromGame(e) ? store.set(key, value) : false; });
  ipcMain.on('store:remove', (e, key) => { e.returnValue = fromGame(e) ? store.remove(key) : false; });
  ipcMain.on('store:where', e => { e.returnValue = fromGame(e) ? store.dir : null; });
  ipcMain.handle('store:open', e => {
    if (!fromGame(e)) return false;
    fs.mkdirSync(store.dir, { recursive: true });
    return shell.openPath(store.dir).then(err => !err);
  });

  // a menu only where the system expects one: on a Mac, for quitting, copying and pasting
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }

  const area = screen.getPrimaryDisplay().workAreaSize;
  const was = readBounds();
  const size = {
    width: Math.max(MIN.width, (was && was.width) || Math.min(1440, area.width)),
    height: Math.max(MIN.height, (was && was.height) || Math.min(900, area.height)),
  };
  win = new BrowserWindow(Object.assign({
    minWidth: MIN.width, minHeight: MIN.height,
    show: false, backgroundColor: '#0b0b0f', title: 'K-Pop Agency Manager',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
    },
  }, size, was && Number.isFinite(was.x) ? { x: was.x, y: was.y } : {}));

  // the window keeps to the game: no other page, no new windows; a web link opens in the browser
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://game/')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && !input.control && !input.alt && !input.meta) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });

  win.once('ready-to-show', () => {
    if (was && was.maximized) win.maximize();
    if (was && was.fullscreen) win.setFullScreen(true);
    win.show();
  });
  ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']
    .forEach(ev => win.on(ev, () => { clearTimeout(win._keep); win._keep = setTimeout(keepBounds, 400); }));
  win.on('close', keepBounds);
  win.on('closed', () => { win = null; });

  win.loadURL(HOME);
}
