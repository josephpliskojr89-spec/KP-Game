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
const WEEKS = 6;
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
