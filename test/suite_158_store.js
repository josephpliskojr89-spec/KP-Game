/* Suite 158 — the desktop app's saves (v0.12.1, §147; the owner's ruling, §146: the game ships as a downloadable app
   with saves as files on disk and no storage cap, and keeps running in a desktop browser).
   Every save goes through one door, KP.store in save.js. In the app the preload hands the page kpDesktop.store, and a
   save is a file in the app's own folder; in a browser it is the page's own storage; under Node there is neither.
   The app's store (desktop/store.js) and its address check (desktop/serve.js) are plain Node and are tested here
   without Electron; the app itself is tested in a real window by test/e2e_desktop.js.

   Laws (§99): every case is built here; nothing rolls; a missing sentence fails by name; nothing can crash or hang
   under a broken store. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadEngine, makeT } = require('./load_engine');
const dom = require('./dom_stub');
const KP = loadEngine();
const t = makeT('suite_158_store');
const ROOT = path.join(__dirname, '..');
const DESK = path.join(ROOT, 'desktop');
const say = fn => { try { return fn(); } catch (e) { return 'threw: ' + e.message; } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kpam-158-'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---- the app's store: one file per save, whole or not at all ----
{
  const { createStore } = require(path.join(DESK, 'store.js'));
  const base = tmp(), dir = path.join(base, 'saves');
  const st = createStore(dir);
  t.eq(st.dir, dir, 'the store says where it keeps the saves');
  t.eq(say(() => st.get('kpam_save_auto')), null, 'a save that was never written reads as none, and the folder need not exist yet');
  t.eq(say(() => st.set('kpam_save_auto', '{"week":3}')), true, 'a save is written');
  t.ok(fs.existsSync(path.join(dir, 'kpam_save_auto.json')), 'as a file named for its key, in the folder, which is made for it');
  t.eq(say(() => st.get('kpam_save_auto')), '{"week":3}', 'and reads back as it was written');
  t.eq(say(() => st.set('kpam_save_auto', '{"week":4}')), true, 'a save is written over');
  t.eq(say(() => st.get('kpam_save_auto')), '{"week":4}', 'and the newer one is read');
  // no cap: eight megabytes, past the browser's five
  const big = 'x'.repeat(8 * 1024 * 1024);
  t.eq(say(() => st.set('kpam_save_slot1', big)), true, 'a save of 8 MB is written: the browser holds about 5');
  t.ok(say(() => st.get('kpam_save_slot1')) === big, 'and reads back whole');
  t.eq(say(() => st.remove('kpam_save_slot1')), true, 'a save is removed');
  t.ok(!fs.existsSync(path.join(dir, 'kpam_save_slot1.json')), 'and its file is gone');
  t.eq(say(() => st.remove('kpam_save_slot1')), true, 'removing a save that is not there is no fault');
  t.eq(say(() => st.set('kpam_save_auto_meta', 'κ·ㅋ 한국어 "quotes"')), true, 'a save of any letters is written');
  t.eq(say(() => st.get('kpam_save_auto_meta')), 'κ·ㅋ 한국어 "quotes"', 'and reads back in its own letters');

  // a name that would reach outside the folder is refused, in every spelling
  const outside = ['../x', '..', '../../etc/passwd', 'a/b', 'a\\b', '.hidden', '', 'x'.repeat(121), 'a..b', 'C:x', 'x\0y', '/abs'];
  outside.forEach(k => {
    t.eq(say(() => st.set(k, 'y')), false, 'a save named ' + JSON.stringify(k) + ' is refused');
    t.eq(say(() => st.get(k)), null, 'and reads as none');
    t.eq(say(() => st.remove(k)), false, 'and is not removed');
  });
  t.ok(!fs.existsSync(path.join(base, 'x.json')) && !fs.existsSync(path.join(base, 'x')) && fs.readdirSync(base).join() === 'saves',
    'nothing was written beside the folder (' + fs.readdirSync(base).join(', ') + ')');

  // a save never lands on its own name half-written: it is written whole to a temporary file, which then takes the name
  {
    const realW = fs.writeFileSync, realR = fs.renameSync, seen = [];
    fs.writeFileSync = function (f) { seen.push(['write', path.basename(String(f))]); return realW.apply(fs, arguments); };
    fs.renameSync = function (a, b) { seen.push(['rename', path.basename(String(a)), path.basename(String(b))]); return realR.apply(fs, arguments); };
    try { st.set('kpam_save_auto', '{"week":4}'); } finally { fs.writeFileSync = realW; fs.renameSync = realR; }
    t.ok(seen.length === 2 && seen[0][0] === 'write' && /^kpam_save_auto\.json\..+\.tmp$/.test(seen[0][1]) &&
      seen[1][0] === 'rename' && seen[1][1] === seen[0][1] && seen[1][2] === 'kpam_save_auto.json',
      'a save is written whole to a temporary file, which then takes its name, and is never written on its name (' + JSON.stringify(seen) + ')');
  }
  // a write that fails leaves the save before it standing, and nothing half-written
  const realWrite = fs.writeFileSync;
  fs.writeFileSync = function (f) { if (String(f).endsWith('.tmp')) { realWrite.apply(fs, arguments); throw new Error('the disk is full'); } return realWrite.apply(fs, arguments); };
  let r;
  try { r = say(() => st.set('kpam_save_auto', '{"week":5}')); } finally { fs.writeFileSync = realWrite; }
  t.eq(r, false, 'a write the disk refuses says so, and does not throw');
  t.eq(say(() => st.get('kpam_save_auto')), '{"week":4}', 'and the save before it stands');
  t.ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp')), 'and nothing half-written is left (' + fs.readdirSync(dir).join(', ') + ')');
  // a folder that cannot be made
  const blocked = path.join(base, 'a-file');
  fs.writeFileSync(blocked, 'not a folder');
  const st2 = createStore(path.join(blocked, 'saves'));
  t.eq(say(() => st2.set('kpam_save_auto', 'y')), false, 'a save whose folder cannot be made says so, and does not throw');
  t.eq(say(() => st2.get('kpam_save_auto')), null, 'and reads as none');
  for (let i = 0; i < 40; i++) st.set('kpam_save_auto', '{"week":' + i + '}');
  t.ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp')), 'forty writes in a row leave nothing half-written');
  t.eq(fs.readdirSync(dir).sort().join(), 'kpam_save_auto.json,kpam_save_auto_meta.json', 'and the folder holds only the saves');
  fs.rmSync(base, { recursive: true, force: true });
}

// ---- the app's addresses: the game's own files and nothing else ----
{
  const { resolveGameFile, mimeOf } = require(path.join(DESK, 'serve.js'));
  const root = path.join(os.tmpdir(), 'kpam-game');
  const at = f => path.join(root, f);
  const cases = [
    ['app://game/index.html', at('index.html'), 'the page'],
    ['app://game/', at('index.html'), 'the bare address is the page'],
    ['app://game/css/app.css?v=0.12.1', at('css/app.css'), 'a stylesheet, its cache-buster ignored'],
    ['app://game/js/engine/save.js?v=9.9.9#x', at('js/engine/save.js'), 'a script, its buster and fragment ignored'],
    ['app://game/js/../index.html', at('index.html'), 'a path that climbs and comes back is the file it names'],
    ['app://game/../main.js', at('main.js'), 'a climb past the top stays at the top'],
    ['app://game/%2E%2E%2Fmain.js', null, 'a climb spelled in escapes is refused'],
    ['app://game/%5C..%5Cmain.js', null, 'a climb spelled with backslashes is refused'],
    ['app://game/js/%2e%2e%2F%2e%2e%2F%2e%2e%2Fetc/passwd', null, 'a deeper climb is refused'],
    ['app://other/index.html', null, 'another host is refused'],
    ['file:///etc/passwd', null, 'a file address is refused'],
    ['https://game/index.html', null, 'a web address is refused'],
    ['app://game/%00index.html', null, 'a null in the name is refused'],
    ['app://game/%E0%A4%A', null, 'a broken escape is refused'],
    ['not an address', null, 'nonsense is refused'],
  ];
  cases.forEach(([u, want, msg]) => t.eq(say(() => resolveGameFile(root, u)), want, msg + ': ' + u));
  t.eq(mimeOf('a/b.js'), 'text/javascript; charset=utf-8', 'a script is served as one');
  t.eq(mimeOf('a/b.CSS'), 'text/css; charset=utf-8', 'a stylesheet as one, whatever the case of its name');
  t.eq(mimeOf('a/b.html'), 'text/html; charset=utf-8', 'the page as a page');
  t.eq(mimeOf('a/b.svg'), 'image/svg+xml', 'the icon as an image');
  t.eq(mimeOf('a/b.bin'), 'application/octet-stream', 'and anything else as bytes');
}

// ---- the door, under Node: no storage, and every save a no-op ----
{
  t.eq(say(() => KP.store.kind()), 'none', 'under Node the door opens on nothing');
  t.eq(say(() => KP.saveLocal(KP.newGame('s158', null, {}))), false, 'a save is a no-op');
  t.eq(say(() => KP.loadLocal()), null, 'a load finds nothing');
  t.eq(say(() => KP.saveMeta(1)), null, 'a slot has no meta');
  t.eq(say(() => KP.clearAuto()), undefined, 'and walking out does not throw');
  t.eq(say(() => KP.store.where()), null, 'and there is no folder');
}

// ---- the door in a browser: the page's own storage, as before ----
const fakeDesk = (opts) => {
  opts = opts || {};
  const files = new Map(), calls = { set: 0, get: 0, remove: 0, open: 0 };
  return { files, calls, kpDesktop: {
    platform: 'test',
    store: {
      get: k => { calls.get++; return files.has(k) ? files.get(k) : null; },
      set: (k, v) => { calls.set++; if (opts.full) return false; files.set(k, String(v)); return true; },
      remove: k => { calls.remove++; files.delete(k); return true; },
      where: () => '/home/someone/.config/K-Pop Agency Manager/saves',
    },
    openSaves: () => { calls.open++; return Promise.resolve(true); },
  } };
};
const career = (D, seed) => {
  D.App.state = D.KP.newGame(seed, null, {}); D.App.mode = 'game'; D.App.resetDrafts();
  return D.App.state;
};
const toasts = D => { const list = []; D.UI.toast = (m, bad) => list.push([m, !!bad]); return list; };
{
  const D = dom.load();
  t.eq(say(() => D.KP.store.kind()), 'browser', 'in a browser the door opens on the page\'s own storage');
  const s = career(D, 's158-web');
  D.App.save();
  t.ok(D.localStorage._store.has('kpam_save_auto') && D.localStorage._store.has('kpam_save_auto_meta'), 'the autosave lands in the page\'s storage, with its meta');
  t.eq(say(() => D.KP.loadLocal().week), s.week, 'and loads back');
  D.click({ action: 'abandon-confirm' });
  t.ok(!D.localStorage._store.has('kpam_save_auto') && !D.localStorage._store.has('kpam_save_auto_meta'), 'walking out removes it');
  // a full browser storage warns, in the browser's words
  const F = dom.load({ quotaFull: true });
  const said = toasts(F);
  career(F, 's158-full');
  F.App.save();
  t.ok(said.length === 1 && /storage is full/.test(said[0][0]) && said[0][1], 'a full browser storage warns that it is full (' + JSON.stringify(said) + ')');
  // the System menu: the browser's storage, and no folder
  career(D, 's158-web2');
  D.click({ action: 'open-system' });
  const sheet = D.el('modal-root').innerHTML;
  t.ok(/storage <span id="storage-status">/.test(sheet) && !/data-action="open-saves"/.test(sheet) && !/saved as files/.test(sheet),
    'the browser\'s System menu speaks of its storage, and offers no folder');
}

// ---- the door in the app: files, through kpDesktop ----
{
  const D = dom.load();
  const fake = fakeDesk();
  D.sandbox.kpDesktop = fake.kpDesktop;
  t.eq(say(() => D.KP.store.kind()), 'file', 'in the app the door opens on its files');
  t.eq(say(() => D.KP.store.where()), '/home/someone/.config/K-Pop Agency Manager/saves', 'and says where they are');
  const s = career(D, 's158-app');
  D.App.save();
  t.ok(fake.files.has('kpam_save_auto') && fake.files.has('kpam_save_auto_meta'), 'the autosave is written through the app, with its meta');
  t.eq(D.localStorage._store.size, 0, 'and the page\'s own storage holds none of it');
  t.eq(say(() => JSON.parse(fake.files.get('kpam_save_auto_meta')).week), s.week, 'the meta names the week');
  t.eq(say(() => D.KP.loadLocal().week), s.week, 'the autosave loads back through the app');
  t.eq(say(() => D.KP.saveMeta().week), s.week, 'and so does its meta');
  D.click({ action: 'save-slot', slot: '2' });
  t.ok(fake.files.has('kpam_save_slot2') && fake.files.has('kpam_save_slot2_meta'), 'a slot is written through the app');
  t.eq(say(() => D.KP.saveMeta(2).week), s.week, 'and its meta reads back');
  // a corrupt meta is no meta, in the app as in the browser
  fake.files.set('kpam_save_slot3_meta', '{not json');
  t.eq(say(() => D.KP.saveMeta(3)), null, 'a corrupt meta in a file is no meta');
  // the System menu: files, the folder, and the button that opens it
  D.click({ action: 'open-system' });
  const sheet = D.el('modal-root').innerHTML;
  t.ok(/saved as files on this computer/.test(sheet), 'the app\'s System menu says the saves are files on this computer');
  t.ok(sheet.includes('/home/someone/.config/K-Pop Agency Manager/saves'), 'and where they are');
  t.ok(/data-action="open-saves"/.test(sheet) && /Open the saves folder/.test(sheet), 'and offers to open their folder');
  t.ok(!/storage-status/.test(sheet), 'and says nothing of a browser\'s storage');
  D.click({ action: 'open-saves' });
  t.eq(fake.calls.open, 1, 'the button opens the folder, once');
  // walking out: the autosave goes, the slot stays
  D.click({ action: 'abandon-confirm' });
  t.ok(!fake.files.has('kpam_save_auto') && !fake.files.has('kpam_save_auto_meta'), 'walking out removes the autosave and its meta');
  t.ok(fake.files.has('kpam_save_slot2'), 'and keeps the slot');
  // a write the app refuses: a warning in the app's words, once, and the career goes on
  const N = dom.load();
  const full = fakeDesk({ full: true });
  N.sandbox.kpDesktop = full.kpDesktop;
  const said = toasts(N);
  career(N, 's158-refused');
  t.eq(say(() => N.KP.saveLocal(N.App.state)), false, 'a save the app could not write says so');
  N.App.saveWarned = false;
  N.App.save(); N.App.save();
  t.ok(said.length === 1 && /the save file could not be written/.test(said[0][0]) && !/storage is full/.test(said[0][0]) && said[0][1],
    'autosave warns once, in the app\'s words (' + JSON.stringify(said) + ')');
  N.click({ action: 'save-slot', slot: '1' });
  t.ok(said.some(([m]) => /Slot save failed — the save file could not be written/.test(m)), 'and so does a slot');
  // the boot: no service worker, no browser storage asked for, in the app
  const B = dom.load();
  B.sandbox.kpDesktop = fakeDesk().kpDesktop;
  const asked = { sw: 0, persist: 0 };
  B.sandbox.navigator.serviceWorker = { register: () => { asked.sw++; return Promise.resolve(); } };
  B.sandbox.navigator.storage = { persist: () => { asked.persist++; return Promise.resolve(true); } };
  say(() => B.boot());
  t.eq(asked.sw + asked.persist, 0, 'the app asks for no service worker and no browser storage (' + JSON.stringify(asked) + ')');
  const W = dom.load();
  W.sandbox.navigator.serviceWorker = { register: () => { asked.sw++; return Promise.resolve(); } };
  W.sandbox.navigator.storage = { persist: () => { asked.persist++; return Promise.resolve(true); } };
  say(() => W.boot());
  t.eq(asked.sw + asked.persist, 2, 'a browser asks for both, as before (' + JSON.stringify(asked) + ')');
}

// ---- the app's own files, read as text ----
{
  const main = read('desktop/main.js'), pre = read('desktop/preload.js'), stage = read('desktop/stage.js');
  const pkg = JSON.parse(read('desktop/package.json'));
  t.ok(/contextIsolation: true, sandbox: true, nodeIntegration: false/.test(main), 'the page runs isolated, sandboxed, with no Node');
  t.ok(/minWidth: MIN\.width, minHeight: MIN\.height/.test(main) && /const MIN = \{ width: 1280, height: 720 \}/.test(main), 'the window is never smaller than 1280 by 720');
  t.ok(/Math\.min\(1440, area\.width\)/.test(main) && /Math\.min\(900, area\.height\)/.test(main), 'and opens at 1440 by 900 or the screen');
  t.ok(/app\.requestSingleInstanceLock\(\)/.test(main), 'one copy of the app runs at a time');
  t.ok(/will-navigate', \(e, url\) => \{ if \(!url\.startsWith\('app:\/\/game\/'\)\) e\.preventDefault\(\)/.test(main) && /return \{ action: 'deny' \}/.test(main),
    'the window keeps to the game and opens no other');
  t.ok(/setPermissionRequestHandler\(\(wc, permission, done\) => done\(false\)\)/.test(main), 'the page is granted nothing');
  t.ok(/const file = resolveGameFile\(ROOT, request\.url\);\n  if \(!file\) return new Response\('not found', \{ status: 404 \}\);/.test(main), 'every address goes through the check');
  t.ok((main.match(/fromGame\(e\)/g) || []).length === 5, 'every store call is answered only for the game\'s own page');
  t.ok(/input\.key === 'F11'/.test(main), 'F11 toggles full screen');
  // found on the first run (v0.12.1): Electron fetched spell-check dictionaries from the web as it started
  t.ok(/setSpellCheckerEnabled\(false\)/.test(main) && /setSpellCheckerLanguages\(\[\]\)/.test(main) && /spellcheck: false/.test(main), 'the app calls nobody: no spell-check dictionaries are fetched');
  t.ok(/exposeInMainWorld\('kpDesktop'/.test(pre) && (pre.match(/exposeInMainWorld/g) || []).length === 1, 'the preload hands the page kpDesktop and nothing else');
  t.eq(pkg.version, KP.C.VERSION, 'the app carries the game\'s version');
  t.ok(pkg.build.files.includes('game/**/*') && pkg.build.files.includes('serve.js') && pkg.build.files.includes('store.js'), 'the app packs the game, its store and its address check');
  t.ok(pkg.build.mac.identity === '-' && pkg.build.mac.hardenedRuntime === false, 'the Mac build is signed ad hoc, so a Mac does not call it damaged');
  t.ok(pkg.build.publish === null, 'the build publishes nothing itself: the workflow does');
  t.ok(['win', 'mac', 'linux'].every(k => pkg.build[k] && pkg.build[k].target), 'the app builds for Windows, Mac and Linux');
  // every file the page asks for is staged
  const parts = (stage.match(/const PARTS = \[([^\]]+)\]/) || [, ''])[1].split(',').map(x => x.trim().replace(/'/g, ''));
  const refs = (read('index.html').match(/(?:src|href)="([^"#:]+?)(?:\?[^"]*)?"/g) || []).map(m => m.replace(/^(?:src|href)="/, '').replace(/[?"].*$/, ''));
  const loose = refs.filter(r => !parts.includes(r.split('/')[0]));
  t.ok(refs.length > 100 && loose.length === 0, 'every file the page asks for is staged for the app (' + refs.length + ' asked for; not staged: ' + loose.join(', ') + ')');
  t.ok(!parts.includes('sw.js'), 'and the service worker is not');
  const wf = fs.existsSync(path.join(ROOT, '.github/workflows/desktop.yml')) ? read('.github/workflows/desktop.yml') : '';
  t.ok(/windows-latest/.test(wf) && /macos-latest/.test(wf) && /ubuntu-latest/.test(wf), 'a workflow builds the app on Windows, Mac and Linux');
  t.ok(/node test\/e2e_desktop\.js/.test(wf), 'and runs the app\'s own test on each before it is released');
}

t.finish();
