/* E2E — the rest of the pages on a monitor (v0.12.4, §150, and the pieces
   after it). In a real browser, at monitor widths from 1280 to 2560 px, a
   new career a few weeks in:

   Industry
   - the Scene stands in two columns under the sound of the year: the other
     companies at the left, this company and what is said of it at the
     right;
   - the Charts stand side by side, the scene's at the left and the
     national at the right, each under its own head, with no toggle between
     them; the national is the bigger field;
   - the Feed stands in two columns: the fan feed at the left, the
     barricade at the right, with no toggle between them; a post's week
     stands at the right end of its head, its persona beside its handle;
   - the three take the width; no column runs into another or out of the
     page, and the page never scrolls sideways.

   The Desk's other pages (v0.12.5, §151)
   - the Record stands in two columns under the company and the calendar:
     the promises and the conversations at the left, the money at the
     right (the red weeks, the books);
   - the Building's chairs stand in a grid of two or more to a line, none
     over another, under the mirror, which runs over the grid;
   - Content stands in two columns: the official account and its menu at
     the left, the archive or the personal channels at the right, each
     under its own head;
   - Offers, short, reads in one column;
   - no page scrolls sideways.

   Layout cannot be checked in the DOM stub: this is the repo's guard on the
   stylesheet for these pages. It runs every check and names each one that
   fails.
   Run: NODE_PATH=$(npm root -g) node test/e2e_pages.js */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml' };
const WIDTHS = [1280, 1366, 1440, 1920, 2560];
const WEEKS = 14;   // the first quarter's books are closed
const EPS = 1;

let passed = 0;
const fails = [];
function all(rows, bad, msg) {
  const off = rows.filter(bad);
  if (!off.length && rows.length) { passed++; return; }
  fails.push(msg + ' (' + (rows.length ? off.length + ' of ' + rows.length + ': ' + off.slice(0, 3).map(r => JSON.stringify(r).slice(0, 220)).join(' ') : 'nothing measured') + ')');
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
  const tap = async sel => { await page.click(sel); await page.waitForTimeout(80); };

  await page.goto(base);
  await page.waitForSelector('.title-wrap');
  await tap('[data-action=title-new]');
  await page.waitForSelector('#nc-name');
  await page.fill('#nc-name', 'Pages Manager');
  await page.fill('#nc-seed', 'e2e-pages');
  await tap('[data-action=start-career]');
  await page.waitForSelector('.objective');
  for (let i = 0; i < WEEKS; i++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
    await page.evaluate(() => { if (document.getElementById('modal-root').innerHTML) KP.UI.closeModal(); });
  }
  const sub = async (action, key) => { await tap('#sidenav [data-action=' + action + '][data-sub=' + key + ']'); await page.waitForTimeout(200); await page.evaluate(() => scrollTo(0, 0)); };
  // two columns, measured: side by side from one line, neither over the other, nothing out of its column
  const twoCols = sel => page.evaluate(sel => {
    const box = el => el.getBoundingClientRect();
    const wrap = document.querySelector(sel);
    if (!wrap) return { missing: true, wide: !!document.querySelector('.page.wide') };
    const [a, b] = Array.from(wrap.children);
    const ra = box(a), rb = box(b);
    const spill = col => Array.from(col.children).map(c => box(c).right - box(col).right).reduce((x, y) => Math.max(x, y), -999);
    const kick = col => Array.from(col.querySelectorAll(':scope > .kicker')).map(k => k.textContent.trim());
    return { wide: !!document.querySelector('.page.wide'), n: wrap.children.length, gap: rb.left - ra.right, tops: Math.abs(ra.top - rb.top),
      spill: Math.max(spill(a), spill(b)), left: kick(a), right: kick(b), pageRight: box(wrap).right - document.documentElement.clientWidth,
      leftText: a.textContent, rightText: b.textContent };
  }, sel);
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const strips = () => page.evaluate(() => document.querySelectorAll('#screen .seg').length);

  // ---- Industry ----
  const scene = [], charts = [], feed = [], heads = [], over = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await tap('#sidenav [data-nav=industry]');
    await sub('industry-sub', 'scene');
    scene.push(Object.assign({ width }, await twoCols('.scene-cols')));
    over.push({ width, page: 'Scene', over: await sideways() });
    await sub('industry-sub', 'chart');
    charts.push(Object.assign({ width, strips: await strips(),
      rows: await page.evaluate(() => ['scene', 'national'].map(k => document.querySelectorAll('.chart-col.' + k + ' .chart-row').length)) },
      await twoCols('.chart-cols')));
    over.push({ width, page: 'Charts', over: await sideways() });
    await sub('industry-sub', 'feed');
    feed.push(Object.assign({ width, strips: await strips() }, await twoCols('.feed-cols')));
    (await page.evaluate(() => Array.from(document.querySelectorAll('.feed-post .fp-head')).slice(0, 12).map(h => {
      const r = h.getBoundingClientRect(), w = h.querySelector('.fp-week').getBoundingClientRect();
      const handle = h.querySelector('.fp-handle').getBoundingClientRect(), p = h.querySelector('.fp-persona');
      return { end: r.right - w.right, beside: p ? p.getBoundingClientRect().left - handle.right : null };
    }))).forEach(h => heads.push(Object.assign({ width }, h)));
    over.push({ width, page: 'Feed', over: await sideways() });
  }
  const cols = (list, name) => {
    all(list, c => c.missing || !c.wide || c.n !== 2, name + ' takes the width, in two columns');
    all(list, c => c.gap < 0 || c.tops > EPS, name + ': the two stand side by side from one line, neither over the other');
    all(list, c => c.spill > EPS || c.pageRight > EPS, name + ': nothing runs out of its column or off the page');
  };
  cols(scene, 'the Scene');
  all(scene, c => c.left[0] !== 'The other companies' || c.left.length !== 1, 'the other companies stand at the left, alone');
  all(scene, c => c.right[0] !== 'Your company' || c.right.some(k => /other companies/i.test(k)), 'this company and what is said of it stand at the right');
  cols(charts, 'the Charts');
  all(charts, c => !/The scene chart/.test(c.leftText) || !/The national chart/.test(c.rightText), 'the scene’s chart at the left and the national at the right, each under its own head');
  all(charts, c => c.rows[0] < 2 || c.rows[1] <= c.rows[0], 'the national is the bigger field');
  all(charts, c => c.strips !== 0, 'no toggle between the charts');
  cols(feed, 'the Feed');
  all(feed, c => c.left[c.left.length - 1] !== 'The fan feed' || c.right[0] !== 'The barricade' || !/From the barricade/.test(c.rightText), 'the fan feed at the left, the barricade and its timeline at the right');
  all(feed, c => c.strips !== 0, 'no toggle between the feed and the barricade');
  all(heads, h => Math.abs(h.end) > EPS, 'a post’s week stands at the right end of its head');
  all(heads.filter(h => h.beside != null), h => h.beside < 0 || h.beside > 14, 'and its persona beside its handle');

  // ---- the Desk's other pages ----
  const record = [], chairs = [], content = [], offers = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await tap('#sidenav [data-nav=desk]');
    await sub('desk-sub', 'record');
    record.push(Object.assign({ width }, await twoCols('.record-cols')));
    over.push({ width, page: 'Record', over: await sideways() });
    await sub('desk-sub', 'building');
    chairs.push(Object.assign({ width, wide: await page.evaluate(() => !!document.querySelector('.page.wide')) }, await page.evaluate(() => {
      const grid = document.querySelector('.chair-grid');
      if (!grid) return { missing: true };
      const cards = Array.from(grid.children).map(c => c.getBoundingClientRect());
      const g = grid.getBoundingClientRect();
      const mirror = Array.from(document.querySelectorAll('#screen .card')).find(c => /The mirror/.test(c.textContent));
      const m = mirror ? mirror.getBoundingClientRect() : null;
      return { n: cards.length, columns: new Set(cards.map(r => Math.round(r.left))).size,
        overlap: cards.some((a, i) => cards.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)),
        out: Math.max(...cards.map(r => r.right - g.right)), mirrorOver: m ? m.bottom <= g.top + 1 && m.right >= Math.max(...cards.map(r => r.right)) - 1 : null };
    })));
    over.push({ width, page: 'Building', over: await sideways() });
    await sub('desk-sub', 'content');
    content.push(Object.assign({ width }, await twoCols('.content-cols')));
    over.push({ width, page: 'Content', over: await sideways() });
    await sub('desk-sub', 'offers');
    offers.push({ width, wide: await page.evaluate(() => !!document.querySelector('.page.wide')) });
    over.push({ width, page: 'Offers', over: await sideways() });
  }
  cols(record, 'the Record');
  all(record, c => c.left[0] !== 'Promises on the clock' || c.left.indexOf('Conversations') < 0, 'the promises and the conversations at the left');
  all(record, c => !c.right.some(k => /books/i.test(k)) || c.right.some(k => /Promises|Conversations|Settled/.test(k)), 'the books at the right, and nothing promised or said');
  all(chairs, c => c.missing || !c.wide || c.n < 2, 'the Building takes the width and its chairs stand in a grid');
  all(chairs, c => c.columns < 2 || c.overlap || c.out > EPS, 'two or more chairs to a line, none over another, none out of the grid');
  all(chairs, c => c.mirrorOver === false, 'the mirror runs over the chairs');
  cols(content, 'Content');
  all(content, c => c.left[0] !== 'The official account' || !/^(The archive|The personal channels)$/.test(c.right[0] || ''), 'the account and its menu at the left, the archive or the channels at the right, each under its own head');
  all(offers, o => o.wide, 'Offers reads in one column');

  all(over, o => o.over > 0, 'the page never scrolls sideways');
  ok(pageErrors.length === 0, 'no page errors (' + pageErrors.slice(0, 3).join(' | ') + ')');
  await browser.close();
  server.close();
  if (fails.length) {
    console.log('FAIL e2e_pages: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_pages: ' + passed + ' checks');
}
main().catch(e => { console.error('FAIL e2e_pages: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
