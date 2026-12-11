/* E2E — the top bar holds its line, and the keys work (v0.11.31, §123; on a
   monitor since v0.12.0, §146). In a real browser, at monitor widths from
   1280 to 2560 px, with short and long label names, tills from nothing to six
   digits, and the first and the twelfth year:

   - the date, the till, the name and the button's words never break onto a
     second line; nothing overlaps; nothing runs off the screen; nothing is cut;
   - the bar is one line: the date always beside the name;
   - the bar keeps its height, the sidebar runs from under it to the foot of the
     screen, and the page starts below the bar and right of the sidebar;
   - the button keeps its full size.

   And the keys: Space advances one week for each press, and a key held down
   does not run the weeks; Space does nothing while a name is being typed or a
   dialog is open; Escape closes the dialog, and on a pushed page goes back;
   1 to 5 open the five sections.

   Layout cannot be checked in the DOM stub: this is the repo's own guard on
   the stylesheet. Unlike the walkthrough it runs every check and names each
   one that fails.
   Run: NODE_PATH=$(npm root -g) node test/e2e_topbar.js */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml' };
const WIDTHS = [1280, 1366, 1440, 1600, 1920, 2560];
const SHORTS = ['HCG', 'Paper', 'HOMEWARD', 'Neo-Seoul', 'WWWWWWWWW'];   // the house's own, a short one, eight letters, one with a hyphen, the widest nine
const TILLS = [0, 882, 3975, 12345, 123456, -250];
const WEEKS = [1, 48 * 11 + 47];                             // Jan · Wk 1 · Y1 and Dec · Wk 3 · Y12

let passed = 0;
const fails = [];
// a check over the grid: it passes when no case offends, and names the first few that do
function all(rows, bad, msg) {
  const off = rows.filter(bad);
  if (!off.length) { passed++; return; }
  fails.push(msg + ' (' + off.length + ' of ' + rows.length + ': ' + off.slice(0, 3).map(r => [r.width, r.short, r.till, r.week === 1 ? 'Y1' : 'Y12'].join('/')).join(' ') + ')');
}
function ok(cond, msg) { if (cond) passed++; else fails.push(msg); }

async function main() {
  const server = http.createServer((req, res) => {
    let file = req.url.split('?')[0];
    if (file === '/') file = '/index.html';
    try {
      const data = fs.readFileSync(path.join(ROOT, file));
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch (e) { res.writeHead(404); res.end('not found'); }
  }).listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  const tap = async sel => { await page.click(sel); await page.waitForTimeout(60); };

  // a new career, through the front door
  await page.goto(base);
  await page.waitForSelector('.title-wrap');
  await tap('[data-action=title-new]');
  await page.waitForSelector('#nc-name');
  await page.fill('#nc-name', 'Bar Manager');
  await page.fill('#nc-seed', 'e2e-topbar');
  await tap('[data-action=start-career]');
  await page.waitForSelector('.objective');

  // one case: the name, the till and the week are set on the live state, the app draws, and the bar is measured
  const measure = (short, till, week) => page.evaluate(([short, till, week]) => {
    const x = KP.App.state; x.company.short = short; x.budget = till; x.week = week;
    KP.App.render();
    window.scrollTo(0, 0);
    const q = s => document.querySelector(s);
    const bar = q('#topbar'), left = q('.tb-left'), co = q('.tb-company'), wk = q('#tb-week'), adv = q('#advance-btn'), bd = q('#tb-budget'), menu = q('.tb-menu'), screen = q('#screen'), side = q('#sidenav');
    const r = e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
    const lines = e => { const cs = getComputedStyle(e); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5; return Math.round((e.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)) / lh); };
    const bcs = getComputedStyle(bar);
    return { inner: window.innerWidth, bar: r(bar), left: r(left), co: r(co), wk: r(wk), adv: r(adv), bd: r(bd), menu: r(menu),
      weekLines: lines(wk), tillLines: lines(bd), coLines: lines(co), advLines: lines(adv),
      coCut: co.scrollWidth > co.clientWidth + 1, wkCut: wk.scrollWidth > wk.clientWidth + 1,
      coDots: getComputedStyle(co).textOverflow, wkDots: getComputedStyle(wk).textOverflow,
      coClip: getComputedStyle(co).overflowX, wkClip: getComputedStyle(wk).overflowX,
      stacked: r(wk).top >= r(co).bottom - 2,
      padL: parseFloat(bcs.paddingLeft), padR: parseFloat(bcs.paddingRight),
      room: parseFloat(getComputedStyle(screen).paddingTop), first: screen.firstElementChild ? screen.firstElementChild.getBoundingClientRect().top : null,
      side: r(side), screenLeft: screen.firstElementChild ? screen.firstElementChild.getBoundingClientRect().left : null, innerH: window.innerHeight,
      topH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) };
  }, [short, till, week]);

  // what each name and each date measures with all the room it wants
  await page.setViewportSize({ width: 2560, height: 900 });
  const natural = { co: {}, wk: {}, adv: 0 };
  for (const short of SHORTS) { const wide = await measure(short, 0, 1); natural.co[short] = wide.co.width; natural.adv = wide.adv.width; }
  for (const week of WEEKS) natural.wk[week] = (await measure('HCG', 0, week)).wk.width;

  const rows = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const short of SHORTS) for (const till of TILLS) for (const week of WEEKS) {
      rows.push(Object.assign({ width, short, till, week }, await measure(short, till, week)));
    }
  }
  const EPS = 0.6;

  // ---- nothing breaks, overlaps or runs off ----
  ok(rows.length === WIDTHS.length * SHORTS.length * TILLS.length * WEEKS.length, 'every case of the grid was measured');
  all(rows, r => r.weekLines !== 1, 'the date is never broken onto a second line');
  all(rows, r => r.tillLines !== 1, 'the till is never broken onto a second line');
  all(rows, r => r.coLines !== 1, 'the label’s name is never broken onto a second line');
  all(rows, r => r.advLines !== 1, 'the button’s words are never broken onto a second line');
  // left to right: the name and the date, then the till, the button and the menu
  all(rows, r => r.left.right > r.bd.left + EPS || r.co.right > r.wk.left + EPS || r.wk.right > r.bd.left + EPS || r.bd.right > r.adv.left + EPS || r.adv.right > r.menu.left + EPS, 'no part of the bar overlaps another');
  all(rows, r => r.menu.right > r.inner + EPS || r.co.left < -EPS, 'nothing runs off the screen');
  all(rows, r => r.adv.left - r.bd.right < 12 - EPS || r.menu.left - r.adv.right < 12 - EPS || r.bd.left - r.left.right < 12 - EPS, 'at least 12 px stand between the button and its neighbours');
  all(rows, r => r.bar.height > r.room + EPS, 'the bar is never taller than the room the page leaves for it');
  all(rows, r => r.first == null || r.first < r.bar.bottom - EPS, 'the page starts below the bar');

  // ---- one line, and nothing cut ----
  all(rows, r => r.stacked, 'the date is always beside the name');
  all(rows, r => Math.abs(r.wk.left - r.co.right - 14) > EPS, 'and keeps its fourteen px from it');
  all(rows, r => r.coCut || r.wkCut, 'nothing in the bar is cut, at any width');
  all(rows, r => Math.abs(r.bar.height - r.topH) > EPS, 'the bar keeps its height');
  // the type grows a little with the screen, so the button's size is read against itself at each width
  const advAt = w => rows.find(r => r.width === w).adv.width;
  all(rows, r => Math.abs(r.adv.width - advAt(r.width)) > EPS, 'the button keeps one size at each width, whatever the name, the till or the year');
  all(rows, r => r.adv.width < 120 || r.adv.height < 34, 'and it is a full-size thing to click at every width');

  // ---- the frame around the page ----
  all(rows, r => Math.abs(r.side.top - r.bar.bottom) > EPS || Math.abs(r.side.bottom - r.innerH) > EPS || r.side.left !== 0, 'the sidebar runs from under the bar to the foot of the screen');
  all(rows, r => r.screenLeft == null || r.screenLeft < r.side.right - EPS, 'the page starts right of the sidebar');

  // ---- the keys ----
  await page.setViewportSize({ width: 1440, height: 900 });
  await measure('HCG', 3975, 30);
  const clear = () => page.evaluate(() => { const x = KP.App.state; (x.scenes || []).slice().forEach(sc => { const d = KP.sceneDef(sc.kind); if (d) KP.resolveScene(x, sc.id, d.options(x, sc)[0].id); }); });
  const closeAll = async () => { for (let i = 0; i < 5; i++) { if (await page.$('.modal-sheet [data-action=close-modal]')) await tap('.modal-sheet [data-action=close-modal]'); else break; } };
  const now = () => page.evaluate(() => ({ week: KP.App.state.week, text: document.getElementById('tb-week').textContent, till: document.getElementById('tb-budget').textContent,
    dialog: !!document.querySelector('#modal-root .modal-scrim'), tab: KP.App.tab, view: KP.App.view ? KP.App.view.type : null,
    head: (document.querySelector('#screen .ph-title') || {}).textContent || null, active: (document.querySelector('#sidenav .sn-head.active') || {}).textContent || null }));
  await tap('[data-nav=desk]'); await clear();
  await page.mouse.click(5, 5);   // focus on the page, not on a button
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  const a1 = await now();
  ok(a1.week === 31 && a1.text === 'Aug · Wk 3 · Y1' && /^₩ -?\d+$/.test(a1.till), 'Space moves the week, and the bar says so (' + JSON.stringify(a1) + ')');
  ok(a1.dialog, 'and the week’s report opens as a dialog');
  await page.keyboard.press('Space'); await page.waitForTimeout(150);
  ok((await now()).week === 31, 'Space does nothing while a dialog is open');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ok(!(await now()).dialog, 'Escape closes the dialog');
  await closeAll(); await clear();
  await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.up('Space');
  await page.waitForTimeout(200);
  ok((await now()).week === 32, 'a held Space moves one week, not three (' + (await now()).week + ')');
  await closeAll(); await clear();
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'e2e-typing'; document.getElementById('screen').prepend(i); i.focus(); });
  await page.keyboard.press('Space'); await page.waitForTimeout(150);
  const typed = await page.evaluate(() => document.getElementById('e2e-typing').value);
  ok((await now()).week === 32 && typed === ' ', 'while a name is being typed, Space types a space and the week stays');
  await page.evaluate(() => { document.getElementById('e2e-typing').blur(); document.getElementById('e2e-typing').remove(); });
  const sections = [];
  for (const k of ['2', '3', '4', '5', '1']) { await page.keyboard.press(k); await page.waitForTimeout(80); sections.push(await now()); }
  ok(sections.map(x => x.tab).join() === 'talent,groups,studio,industry,desk', '1 to 5 open the five sections (' + sections.map(x => x.tab).join() + ')');
  ok(sections.every(x => x.active && x.active.replace(/[^a-z]/gi, '').toLowerCase().startsWith(x.tab) && x.head), 'and the sidebar marks each, and each page is titled (' + sections.map(x => x.active + '/' + x.head).join(' ') + ')');
  await page.keyboard.press('2'); await page.waitForTimeout(80);
  if (await page.$('#screen [data-action=open-dossier]')) {
    await tap('#screen [data-action=open-dossier]');
    const pushed = await now();
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    const back = await now();
    ok(pushed.view === 'dossier' && back.view === null && back.tab === 'talent', 'Escape on a pushed page goes back to the page it came from');
  } else ok(false, 'the roster had a file to open');
  ok(pageErrors.length === 0, 'no page errors (' + pageErrors.slice(0, 2).join(' | ') + ')');

  await browser.close();
  server.close();
  if (fails.length) {
    console.log('FAIL e2e_topbar: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_topbar: ' + passed + ' checks');
}

main().catch(err => { console.error('e2e_topbar threw: ' + (err.message || err)); process.exit(1); });
