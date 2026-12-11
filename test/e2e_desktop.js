/* E2E — the desktop app (v0.12.1, §147). The real app, in Electron, driven
   by Playwright: by default the development app (desktop/, staged first),
   or a built app when KPAM_APP names its executable.

   - the window opens at 1440 by 900 or the screen, and never smaller than
     1280 by 720;
   - the page is the game, served from app://game/, with no page errors,
     no Node, no service worker, and nothing of Electron but kpDesktop;
   - the app serves only the game's own files, and the store refuses a
     save name that would reach outside its folder;
   - a career started through the front door and played three weeks by
     the Space key is autosaved as a file in the app's saves folder, and a
     slot from the System menu as another; the browser's storage holds
     none of it, and no half-written file is left;
   - the System menu says where the saves are;
   - the window keeps to the game: no other page, no new window;
   - a second copy of the app does not open: the first keeps the saves;
   - closed and opened again, the app offers the career, continues it on
     its week, and opens at the size it was left;
   - walking out of the career removes the autosave's files and keeps the
     slot's.

   Electron needs a display: on Linux with none, the test runs itself under
   xvfb-run. Install the app's tools first: (cd desktop && npm ci).
   Run: NODE_PATH=$(npm root -g) node test/e2e_desktop.js */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DESK = path.join(ROOT, 'desktop');
const BUILT = process.env.KPAM_APP || '';

if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.KPAM_XVFB) {
  const r = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1080x24', process.execPath, __filename],
    { stdio: 'inherit', env: Object.assign({}, process.env, { KPAM_XVFB: '1' }) });
  process.exit(r.status === null ? 1 : r.status);
}

const { _electron } = require('playwright');

let passed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else fails.push(msg); }

const KEY = 'kpam_save';
const SAVES = data => path.join(data, 'saves');
const files = data => (fs.existsSync(SAVES(data)) ? fs.readdirSync(SAVES(data)).sort() : []);

async function launch(data) {
  let exe, args = [];
  if (BUILT) exe = BUILT;
  else {
    try { exe = require(path.join(DESK, 'node_modules', 'electron')); }
    catch (e) { console.error('FAIL e2e_desktop: Electron is not installed. Run: (cd desktop && npm ci)'); process.exit(2); }
    args = [DESK];
  }
  // Chromium will not run its sandbox as root; a player is never root
  if (process.platform === 'linux' && (process.getuid && process.getuid() === 0)) args.unshift('--no-sandbox');
  const app = await _electron.launch({ executablePath: exe, args,
    env: Object.assign({}, process.env, { KPAM_USER_DATA: data }) });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', e => errors.push(e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await win.waitForSelector('.title-wrap', { timeout: 30000 });
  return { app, win, errors, exe, args };
}
const bw = (app, fn, arg) => app.evaluate(({ BrowserWindow }, [src, a]) => {
  const w = BrowserWindow.getAllWindows()[0];
  return new Function('w', 'a', 'return (' + src + ')(w, a)')(w, a);
}, [fn.toString(), arg]);

async function main() {
  if (!BUILT) {
    const r = spawnSync(process.execPath, [path.join(DESK, 'stage.js')], { encoding: 'utf8' });
    ok(r.status === 0, 'the game is staged for the app (' + (r.stdout || r.stderr || '').trim() + ')');
  }
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kpam-e2e-'));

  // ---- first run ----
  let { app, win, errors, exe, args } = await launch(data);
  // the window's own size, frame and all: a build machine's screen can be smaller than the game
  const size = await bw(app, w => w.getSize());
  const screenSize = await app.evaluate(({ screen }) => { const a = screen.getPrimaryDisplay().workAreaSize; return [a.width, a.height]; });
  const want = [Math.max(1280, Math.min(1440, screenSize[0])), Math.max(720, Math.min(900, screenSize[1]))];
  ok(size[0] === want[0] && size[1] === want[1],
    'the window opens at 1440 by 900 or the screen, and never under 1280 by 720 (' + size.join(' × ') + ' on ' + screenSize.join(' × ') + ')');
  const min = await bw(app, w => { w.setSize(800, 500); return w.getSize(); });
  ok(min[0] >= 1280 && min[1] >= 720, 'the window is never smaller than 1280 by 720 (' + min.join(' × ') + ')');
  await bw(app, w => w.setSize(1440, 900));

  ok(win.url() === 'app://game/index.html', 'the page is the game, at app://game/ (' + win.url() + ')');
  const page = await win.evaluate(async () => ({
    node: typeof require + ' ' + typeof process + ' ' + typeof module,
    bridge: Object.keys(window.kpDesktop || {}).sort().join(','),
    storeKeys: Object.keys((window.kpDesktop || {}).store || {}).sort().join(','),
    kind: KP.store.kind(), where: KP.store.where(), version: KP.C.VERSION,
    // on app:// a service worker cannot even be asked for: the browser says the page is no place for one
    workers: await (async () => { try { return navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0; } catch (e) { return 0; } })(),
  }));
  ok(page.node === 'undefined undefined undefined', 'the page has no Node (' + page.node + ')');
  ok(page.bridge === 'openSaves,platform,store' && page.storeKeys === 'get,remove,set,where', 'the page has kpDesktop and nothing else of the app (' + page.bridge + ' / ' + page.storeKeys + ')');
  ok(page.kind === 'file', 'the engine\'s storage door is the app\'s files (' + page.kind + ')');
  ok(page.where === SAVES(data) || fs.realpathSync(path.dirname(page.where || '/')) === fs.realpathSync(data), 'the saves folder is in the app\'s own folder (' + page.where + ')');
  ok(page.workers === 0, 'no service worker is registered (' + page.workers + ')');
  const version = (fs.readFileSync(path.join(ROOT, 'js/engine/constants.js'), 'utf8').match(/VERSION: '([\d.]+)'/) || [])[1];
  ok(page.version === version, 'the app runs this tree\'s game, v' + version + ' (' + page.version + ')');

  // ---- only the game's files ----
  const probeFrom = errors.length;
  const got = await win.evaluate(async () => {
    const st = async u => { try { return (await fetch(u)).status; } catch (e) { return 'refused'; } };
    return {
      css: await st('app://game/css/app.css?v=anything'),
      main: await st('app://game/main.js'), climb: await st('app://game/%2E%2E%2Fmain.js'), pkg: await st('app://game/../package.json'),
      other: await st('app://other/index.html'), sw: await st('app://game/sw.js'),
    };
  });
  ok(got.css === 200, 'a file of the game is served, its cache-buster ignored (' + got.css + ')');
  ok(got.main !== 200 && got.climb !== 200 && got.pkg !== 200 && got.other !== 200,
    'nothing outside the game is served, however it is asked for (' + [got.main, got.climb, got.pkg, got.other].join(' ') + ')');
  ok(got.sw !== 200, 'the browser build\'s service worker is not in the app (' + got.sw + ')');
  // the refusals just asked for are the console's 404s and its word on the other host; nothing else is forgiven
  await win.waitForTimeout(300);
  for (let i = errors.length - 1; i >= probeFrom; i--) {
    if (/Failed to load resource: (the server responded with a status of 404|net::ERR_FAILED)|fetch at 'app:\/\/other\/index\.html' .* blocked by CORS policy/.test(errors[i])) errors.splice(i, 1);
  }
  const bad = await win.evaluate(() => ['../x', '..', 'a/b', 'a\\b', '.hidden', '', 'x'.repeat(121)].map(k => [kpDesktop.store.set(k, 'y'), kpDesktop.store.get(k)]));
  ok(bad.every(([s, g]) => s === false && g === null), 'the store refuses a save name that would reach outside its folder (' + JSON.stringify(bad) + ')');
  ok(!fs.existsSync(path.join(data, 'x.json')) && !fs.existsSync(path.join(data, 'x')), 'and nothing was written outside it');

  // ---- a career, three weeks, by the Space key ----
  await win.click('[data-action=title-new]');
  await win.waitForSelector('#nc-name');
  await win.fill('#nc-name', 'Desk Manager');
  await win.fill('#nc-seed', 'e2e-desktop');
  await win.click('[data-action=start-career]');
  await win.waitForSelector('.objective');
  const week0 = await win.evaluate(() => KP.App.state.week);
  for (let i = 0; i < 3; i++) {
    await win.keyboard.press('Space');
    await win.waitForTimeout(150);
    await win.evaluate(() => { if (document.getElementById('modal-root').innerHTML) KP.UI.closeModal(); });
  }
  const week = await win.evaluate(() => KP.App.state.week);
  ok(week === week0 + 3, 'Space advanced three weeks (' + week0 + ' to ' + week + ')');
  const auto = path.join(SAVES(data), KEY + '_auto.json');
  ok(fs.existsSync(auto) && fs.existsSync(path.join(SAVES(data), KEY + '_auto_meta.json')), 'the week is autosaved as a file, with its meta (' + files(data).join(', ') + ')');
  const onDisk = await win.evaluate(text => { try { return KP.deserialize(text).week; } catch (e) { return 'threw: ' + e.message; } }, fs.existsSync(auto) ? fs.readFileSync(auto, 'utf8') : '');
  ok(onDisk === week, 'and the file is the career as it stands (week ' + onDisk + ')');
  const web = await win.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('kpam')).length);
  ok(web === 0, 'the browser\'s storage holds none of it (' + web + ')');

  await win.click('.tb-menu');
  await win.waitForSelector('#modal-root .modal-sheet');
  const sys = await win.evaluate(() => document.querySelector('#modal-root').innerText);
  ok(/saved as files on this computer/.test(sys) && sys.includes(SAVES(data).split(path.sep).pop()) && /Open the saves folder/i.test(sys),
    'the System menu says the saves are files, where, and offers their folder (' + sys.replace(/\s+/g, ' ').slice(0, 160) + ')');
  await win.click('[data-action=save-slot][data-slot="1"]');
  await win.waitForTimeout(150);
  ok(fs.existsSync(path.join(SAVES(data), KEY + '_slot1.json')), 'a slot from the System menu is saved as its own file');
  await win.evaluate(() => KP.UI.closeModal());
  ok(!files(data).some(f => f.endsWith('.tmp')), 'no half-written file is left (' + files(data).join(', ') + ')');

  // ---- the window keeps to the game ----
  await win.evaluate(() => { location.href = 'https://example.com/'; });
  await win.waitForTimeout(400);
  ok(win.url() === 'app://game/index.html', 'the window does not leave the game (' + win.url() + ')');
  await win.evaluate(() => window.open('app://game/index.html'));
  await win.waitForTimeout(400);
  ok(app.windows().length === 1, 'and opens no other window (' + app.windows().length + ')');

  // ---- one copy at a time ----
  const second = spawn(exe, args, { env: Object.assign({}, process.env, { KPAM_USER_DATA: data }), stdio: 'ignore' });
  const quit = await new Promise(res => { const t = setTimeout(() => { second.kill(); res('still running'); }, 15000); second.on('exit', c => { clearTimeout(t); res(c); }); });
  ok(quit === 0, 'a second copy of the app does not open (' + quit + ')');
  ok(app.windows().length === 1, 'and the first keeps its one window');

  // the size it is left at: one the screen can hold, where the screen can hold one bigger than the least
  // (a build machine's screen can be narrower than 1280, and a Mac keeps a new window within its screen)
  await bw(app, (w, a) => w.setSize(a[0], a[1]), [Math.min(1500, Math.max(1280, screenSize[0])), Math.min(950, Math.max(720, screenSize[1]))]);
  await win.waitForTimeout(600);
  const left = await bw(app, w => w.getSize());
  ok(errors.length === 0, 'no page errors in the first run (' + errors.slice(0, 3).join(' | ') + ')');
  await app.close();

  // ---- opened again ----
  ({ app, win, errors } = await launch(data));
  const cont = await win.$('[data-action=title-continue]');
  ok(!!cont, 'opened again, the app offers the career');
  if (cont) {
    await cont.click();
    await win.waitForSelector('.objective');
    const back = await win.evaluate(() => KP.App.state.week);
    ok(back === week, 'and continues it on its week (' + back + ')');
  }
  const again = await bw(app, w => w.getSize());
  const kept = (() => { try { return JSON.parse(fs.readFileSync(path.join(data, 'window.json'), 'utf8')); } catch (e) { return {}; } })();
  ok(kept.width === left[0] && kept.height === left[1], 'the app keeps the size it was left at (' + kept.width + ' × ' + kept.height + ' for ' + left.join(' × ') + ')');
  if (left[0] <= screenSize[0] && left[1] <= screenSize[1]) {
    ok(again[0] === left[0] && again[1] === left[1], 'and opens at it (' + again.join(' × ') + ' for ' + left.join(' × ') + ')');
  } else {
    ok(again[0] >= 1280 && again[1] >= 720, 'and on a screen too small to hold it, opens as near it as the screen allows, never under 1280 by 720 (' + again.join(' × ') + ' on ' + screenSize.join(' × ') + ')');
  }

  // ---- walking out ----
  await win.click('.tb-menu');
  await win.waitForSelector('[data-action=abandon]');
  await win.click('[data-action=abandon]');
  await win.click('[data-action=abandon-confirm]');
  await win.waitForSelector('.title-wrap');
  const after = files(data);
  ok(!after.includes(KEY + '_auto.json') && !after.includes(KEY + '_auto_meta.json') && after.includes(KEY + '_slot1.json'),
    'walking out removes the autosave\'s files and keeps the slot\'s (' + after.join(', ') + ')');
  ok(errors.length === 0, 'no page errors in the second run (' + errors.slice(0, 3).join(' | ') + ')');
  await app.close();
  fs.rmSync(data, { recursive: true, force: true });

  if (fails.length) {
    console.log('FAIL e2e_desktop: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_desktop: ' + passed + ' checks' + (BUILT ? ' (the built app: ' + path.basename(BUILT) + ')' : ''));
}
main().catch(e => { console.error('FAIL e2e_desktop: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
