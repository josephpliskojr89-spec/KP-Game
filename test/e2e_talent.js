/* E2E — the Talent pages on a monitor (v0.12.2, §148). In a real browser, at
   monitor widths from 1280 to 2560 px, a career some weeks in:

   - the roster is one line for each person, in columns under their heads:
     every cell starts where its head starts (the numbers end where theirs
     end), nothing runs out of its cell or off the page, and a row with
     nothing else on the file is one line high;
   - the heads stay in view as the roster scrolls;
   - a head that sorts sorts: age up then down then back as signed,
     followers biggest first, the sheet's first first with every debuted
     artist after the trainees whichever way;
   - a row opens its file;
   - the Board stands in two columns, the reach at the right;
   - Training puts the month's room beside the board, and the trainees in a
     grid of two or more;
   - a file's Profile puts the evaluations beside the staff's reading.

   Layout cannot be checked in the DOM stub: this is the repo's guard on the
   stylesheet for these pages. It runs every check and names each one that
   fails.
   Run: NODE_PATH=$(npm root -g) node test/e2e_talent.js */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml' };
const WIDTHS = [1280, 1366, 1440, 1600, 1920, 2560];
const WEEKS = 14;   // three sheets posted: the place, its move and its word
const EPS = 1;

let passed = 0;
const fails = [];
function all(rows, bad, msg) {
  const off = rows.filter(bad);
  if (!off.length) { passed++; return; }
  fails.push(msg + ' (' + off.length + ' of ' + rows.length + ': ' + off.slice(0, 3).map(r => JSON.stringify(r).slice(0, 160)).join(' ') + ')');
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

  await page.goto(base);
  await page.waitForSelector('.title-wrap');
  await tap('[data-action=title-new]');
  await page.waitForSelector('#nc-name');
  await page.fill('#nc-name', 'Talent Manager');
  await page.fill('#nc-seed', 'e2e-talent');
  await tap('[data-action=start-career]');
  await page.waitForSelector('.objective');
  for (let i = 0; i < WEEKS; i++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(60);
    await page.evaluate(() => { if (document.getElementById('modal-root').innerHTML) KP.UI.closeModal(); });
  }
  const open = async (sub) => { await tap('#sidenav [data-action=talent-sub][data-sub=' + sub + ']'); await page.waitForTimeout(250); await page.evaluate(() => scrollTo(0, 0)); };

  // ---- the roster's columns, at every width ----
  const cells = [], rows = [], pages = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => { KP.App.rosterSort = null; });
    await open('roster');
    const got = await page.evaluate(() => {
      const heads = Array.from(document.querySelectorAll('.roster-head .rh')).map(h => {
        const r = h.getBoundingClientRect(); return { key: (h.className.match(/rh-(\w+)/) || [])[1], left: r.left, right: r.right };
      });
      const byKey = {}; heads.forEach(h => { byKey[h.key] = h; });
      const out = { cells: [], rows: [] };
      document.querySelectorAll('.roster-row').forEach(row => {
        const name = row.querySelector('.t-name').textContent;
        const rr = row.getBoundingClientRect();
        const lines = Array.from(row.children).filter(c => !c.classList.contains('rc-notes')).map(c => c.getBoundingClientRect());
        const notes = row.querySelector('.rc-notes');
        out.rows.push({ name, h: rr.height, notes: !!notes, top: Math.min(...lines.map(r => r.top)), bottom: Math.max(...lines.map(r => r.bottom)),
          spill: rr.right - document.querySelector('.roster').getBoundingClientRect().right });
        Array.from(row.children).forEach(c => {
          const key = (c.className.match(/rc-(\w+)/) || [])[1];
          if (!key || key === 'notes' || key === 'word' || key === 'none') return;
          const r = c.getBoundingClientRect(), h = byKey[key];
          const num = key === 'age' || key === 'followers';
          // what the cell holds, against the cell: a name may be cut with an ellipsis, nothing else is cut
          let inner = 0;
          c.querySelectorAll('*').forEach(x => { const q = x.getBoundingClientRect(); if (q.width) inner = Math.max(inner, q.right - r.right); });
          const range = document.createRange(); range.selectNodeContents(c);
          const text = Array.from(range.getClientRects()).reduce((m, q) => Math.max(m, q.right - r.right), -999);
          out.cells.push({ name, key, num, head: !!h, off: h ? (num ? r.right - h.right : r.left - h.left) : 0,
            over: key === 'name' ? 0 : Math.max(inner, text), cut: key === 'name' ? c.querySelector('.t-name').scrollWidth - c.querySelector('.t-name').clientWidth : 0 });
        });
      });
      return out;
    });
    got.cells.forEach(c => cells.push(Object.assign({ width }, c)));
    got.rows.forEach(r => rows.push(Object.assign({ width }, r)));
    pages.push({ width, over: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) });
  }
  ok(cells.length >= WIDTHS.length * 7 * 8, 'every cell of the roster was measured (' + cells.length + ')');
  all(cells, c => !c.head, 'every cell has a head');
  all(cells, c => Math.abs(c.off) > EPS, 'every cell starts where its head starts, and a number ends where its head ends');
  all(cells, c => c.over > EPS, 'nothing runs out of its cell');
  all(cells.filter(c => c.key === 'name'), c => c.cut > 0 && c.width >= 1440, 'from 1440 px up no name is cut');
  all(rows, r => r.spill > EPS, 'no row runs past the roster');
  all(pages, p => p.over > 0, 'the page never scrolls sideways');
  all(rows, r => r.bottom - r.top > 46, 'the line of each row is one line high: nothing in it wraps');
  ok(rows.some(r => r.notes) && rows.some(r => !r.notes), 'the roster holds rows with notes under the line and rows without (' + rows.filter(r => r.notes).length + ' with)');

  // ---- the heads stay in view ----
  await page.setViewportSize({ width: 1440, height: 700 });
  await open('roster');
  const stick = await page.evaluate(() => {
    const head = document.querySelector('.roster-head');
    const before = head.getBoundingClientRect().top;
    scrollTo(0, document.documentElement.scrollHeight);
    const top = head.getBoundingClientRect().top;
    const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h'));
    return { before, top, bar, scrolled: scrollY };
  });
  ok(stick.scrolled > 100 && Math.abs(stick.top - stick.bar) <= EPS, 'the heads stay in view under the top bar as the roster scrolls (' + JSON.stringify(stick) + ')');

  // ---- the heads that sort ----
  const order = () => page.evaluate(() => Array.from(document.querySelectorAll('.roster-row')).map(r => {
    const id = r.dataset.id, p = KP.App.state.people[id];
    return { id, age: p.age, fol: KP.socialOf(KP.App.state, p), idol: p.status === 'idol', ev: r.querySelector('.rc-eval').textContent };
  }));
  await page.evaluate(() => scrollTo(0, 0));
  const signed = await order();
  await tap('.roster-head [data-key=age]');
  const up = await order();
  await tap('.roster-head [data-key=age]');
  const down = await order();
  await tap('.roster-head [data-key=age]');
  const back = await order();
  const sorted = (a, f, d) => a.every((x, i) => i === 0 || (f(a[i - 1]) - f(x)) * d <= 0);
  ok(sorted(up, x => x.age, 1) && up.length === signed.length, 'a press on Age sorts the youngest first');
  ok(sorted(down, x => x.age, -1), 'a second turns the order round');
  ok(back.map(x => x.id).join() === signed.map(x => x.id).join(), 'a third puts it back as signed');
  ok(await page.$eval('.roster-head [data-key=age]', b => !b.classList.contains('on')), 'and the head is no longer marked');
  await tap('.roster-head [data-key=followers]');
  ok(sorted(await order(), x => x.fol, -1), 'a press on Followers puts the biggest first');
  ok(await page.$eval('.roster-head [data-key=followers]', b => b.classList.contains('on') && /▼/.test(b.textContent)), 'and marks its head and its direction');
  await tap('.roster-head [data-key=eval]');
  const ev1 = await order();
  await tap('.roster-head [data-key=eval]');
  const ev2 = await order();
  const rank = x => parseInt(x.ev, 10);
  const lastIdols = a => { const k = a.findIndex(x => x.idol); return k === -1 || a.slice(k).every(x => x.idol); };
  ok(ev1.some(x => x.idol) && ev1.some(x => !x.idol), 'the roster holds trainees and debuted artists');
  ok(sorted(ev1.filter(x => !x.idol), rank, 1) && lastIdols(ev1), 'a press on Eval puts the sheet’s first first, and every debuted artist after the trainees');
  ok(sorted(ev2.filter(x => !x.idol), rank, -1) && lastIdols(ev2), 'turned round, the debuted artists are still after the trainees');
  ok(await page.$$eval('.roster-head span.rh', s => s.length) === 3, 'lane, condition and focus are heads that do not sort');
  await page.evaluate(() => { KP.App.rosterSort = null; KP.App.render(); });

  // a row opens its file
  const first = await page.$eval('.roster-row', r => r.dataset.id);
  await tap('.roster-row');
  ok(await page.evaluate(id => KP.App.view && KP.App.view.type === 'dossier' && KP.App.view.id === id, first), 'a row opens its file');

  // ---- a file's Profile: the evaluations beside the staff's reading ----
  const cols = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(id => { KP.App.view = { type: 'dossier', id }; KP.App.dossierTab = 'profile'; KP.App.render(); }, first);
    cols.push(Object.assign({ width }, await page.evaluate(() => {
      const m = document.querySelector('.dossier-cols .dc-main'), s = document.querySelector('.dossier-cols .dc-side');
      if (!m || !s) return { missing: true };
      const a = m.getBoundingClientRect(), b = s.getBoundingClientRect();
      return { gap: b.left - a.right, top: Math.abs(a.top - b.top), kick: /Evaluations/.test(m.textContent) && /How the staff read/.test(s.textContent) };
    })));
  }
  all(cols, c => c.missing || !c.kick, 'a file’s Profile holds the evaluations at the left and the staff’s reading at the right');
  all(cols, c => c.gap < 0 || c.top > EPS, 'side by side, from the same line, without overlapping');
  await page.evaluate(() => { KP.App.view = null; KP.App.render(); });

  // ---- the Board and Training ----
  const two = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await open('board');
    const board = await page.evaluate(() => {
      const m = document.querySelector('.desk-cols .desk-main'), s = document.querySelector('.desk-cols .desk-side');
      if (!m || !s) return { missing: true };
      const a = m.getBoundingClientRect(), b = s.getBoundingClientRect();
      return { gap: b.left - a.right, rows: m.querySelectorAll('.talent-row').length, reach: /The network/.test(s.textContent) && /Global auditions/.test(s.textContent) };
    });
    await open('training');
    const train = await page.evaluate(() => {
      const top = Array.from(document.querySelectorAll('.train-top > .card')).map(c => c.getBoundingClientRect());
      const cards = Array.from(document.querySelectorAll('.train-grid > .card')).map(c => c.getBoundingClientRect());
      const lefts = new Set(cards.map(r => Math.round(r.left)));
      const overlap = cards.some((a, i) => cards.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      return { top: top.length, side: top.length === 2 ? top[1].left - top[0].right : null, sameLine: top.length === 2 ? Math.abs(top[0].top - top[1].top) : null,
        cards: cards.length, columns: lefts.size, overlap };
    });
    two.push({ width, board, train });
  }
  all(two, t => t.board.missing || !t.board.reach || t.board.rows < 1, 'the Board stands in two columns: who is on it at the left, the network and the auditions at the right');
  all(two, t => t.board.gap < 0, 'and the two do not overlap');
  all(two, t => t.train.top !== 2 || t.train.side < 0 || t.train.sameLine > EPS, 'Training puts the month’s room beside the evaluation board, on one line');
  all(two, t => t.train.cards < 2 || t.train.columns < 2 || t.train.overlap, 'and the trainees in a grid of two or more columns, none over another');

  ok(pageErrors.length === 0, 'no page errors (' + pageErrors.slice(0, 3).join(' | ') + ')');
  await browser.close();
  server.close();
  if (fails.length) {
    console.log('FAIL e2e_talent: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_talent: ' + passed + ' checks');
}
main().catch(e => { console.error('FAIL e2e_talent: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
