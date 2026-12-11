/* E2E — a strip of tabs never runs off, and the sidebar holds every page
   (v0.11.34, §126; on a monitor since v0.12.0, §146). In a real browser, at
   monitor widths from 1280 to 2560 px, on every strip of tabs a new career
   shows inside its pages and on made-up strips of three to nine tabs:

   - no tab runs off the screen or out of its strip's box, no word spills out
     of its tab, and the page is never wider than the screen;
   - a strip is on one line wherever its tabs fit one at their narrowest, and
     the last of them take the next line wherever they do not;
   - a tab has its 4 px of padding and its letter-spacing at every width: the
     rules that tightened a tab on a narrow phone are gone with the phone;
   - a file's five tabs are on one line at every width.

   And the sidebar, which carries the pages the strips at the head of the
   Desk, Talent and Industry used to: it names the five sections and their
   eleven pages, each entry on one line and whole, whatever count stands
   beside Offers; it never scrolls sideways, and a count never changes its
   width or the height of an entry.

   Layout cannot be checked in the DOM stub: like the top bar's test and the
   mail rows' this is the repo's own guard on the stylesheet. It runs every
   check and names each one that fails.
   Run: NODE_PATH=$(npm root -g) node test/e2e_strips.js */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml' };
const WIDTHS = [1280, 1366, 1440, 1600, 1920, 2560];
const COUNTS = [0, 3, 8, 120];   // beside Offers: none, the range a career shows, and a count of three digits
const EPS = 0.3;

let passed = 0;
const fails = [];
// a check over measured strips: it passes when none offends, and names the first few that do
function all(rows, bad, msg) {
  const off = rows.filter(bad);
  if (!off.length) { passed++; return; }
  fails.push(msg + ' (' + off.length + ' of ' + rows.length + ': ' + off.slice(0, 3).map(r => r.width + '/' + r.where + '/' + r.labels.slice(0, 28)).join(' ') + ')');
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
  const tap = async sel => { await page.click(sel); };   // the app draws inside the click

  // a new career, through the front door
  await page.goto(base);
  await page.waitForSelector('.title-wrap');
  await tap('[data-action=title-new]');
  await page.waitForSelector('#nc-name');
  await page.fill('#nc-name', 'Strip Manager');
  await page.fill('#nc-seed', 'e2e-strips');
  await tap('[data-action=start-career]');
  await page.waitForSelector('.objective');

  // the page's own reader: every strip on the screen, measured
  await page.evaluate(() => {
    window.readStrips = function (where) {
      const W = window.innerWidth;
      return Array.from(document.querySelectorAll('#screen .seg')).map(seg => {
        const tabs = Array.from(seg.children);
        if (!tabs.length) return null;
        const sb = seg.getBoundingClientRect(), cs = getComputedStyle(seg);
        const inL = sb.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
        const inR = sb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
        const read = tabs.map(b => {
          const r = b.getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(b);
          const rects = Array.from(range.getClientRects()).filter(q => q.width > 0);
          const right = rects.length ? Math.max.apply(null, rects.map(q => q.right)) : r.right;
          const left = rects.length ? Math.min.apply(null, rects.map(q => q.left)) : r.left;
          const bcs = getComputedStyle(b);
          return { left: r.left, right: r.right, top: Math.round(r.top), spill: Math.max(right - r.right, r.left - left),
            pad: parseFloat(bcs.paddingLeft), padR: parseFloat(bcs.paddingRight), spacing: parseFloat(bcs.letterSpacing) / parseFloat(bcs.fontSize) };
        });
        // what the strip needs for one line: each tab at its narrowest, and the gaps between them
        const mins = tabs.map(b => { const old = b.style.cssText; b.style.cssText = 'flex: none; width: min-content;'; const w = b.getBoundingClientRect().width; b.style.cssText = old; return w; });
        return { where, width: W, labels: tabs.map(b => b.textContent.trim().replace(/\s+/g, ' ')).join(' | '), n: tabs.length,
          rows: new Set(read.map(t => t.top)).size,
          need: mins.reduce((a, b) => a + b, 0) + (tabs.length - 1) * parseFloat(cs.columnGap), room: inR - inL,
          off: Math.max.apply(null, read.map(t => t.right)) - W,                                              // past the screen's edge
          out: Math.max(Math.max.apply(null, read.map(t => t.right)) - inR, inL - Math.min.apply(null, read.map(t => t.left))),   // past the strip's own box
          spill: Math.max.apply(null, read.map(t => t.spill)),                                               // a word past its tab
          page: document.documentElement.scrollWidth - W,
          pad: read.map(t => t.pad), padR: read.map(t => t.padR), spacing: read.map(t => t.spacing) };
      }).filter(Boolean);
    };
    // the sidebar, read as the strips are: each entry on one line and whole, inside the sidebar's own box
    window.readSide = function (where) {
      const nav = document.getElementById('sidenav'), nb = nav.getBoundingClientRect(), ncs = getComputedStyle(nav);
      const inR = nb.right - parseFloat(ncs.borderRightWidth) - parseFloat(ncs.paddingRight);
      const entries = Array.from(nav.querySelectorAll('.sn-head, .sn-sub')).map(e => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        // the lines its words take: every text in it, by where each line of it starts, a line apart from the next
        // when more than half the type's size lies between (an icon or a key's box sits higher or lower on its line)
        const tops = [];
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (!t.textContent.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(t);
          const fs = parseFloat(getComputedStyle(t.parentElement).fontSize);
          Array.from(range.getClientRects()).filter(q => q.width > 0).forEach(q => tops.push({ mid: q.top + q.height / 2, fs }));
        }
        const lines = tops.reduce((acc, q) => (acc.some(m => Math.abs(m - q.mid) <= q.fs / 2) ? acc : acc.concat([q.mid])), []).length;
        return { label: e.textContent.trim(), lines, height: Math.round(r.height * 10) / 10, cut: e.scrollWidth > e.clientWidth + 1, out: r.right - inR,
          whole: cs.textOverflow !== 'ellipsis' };
      });
      return { where, width: window.innerWidth, navWidth: Math.round(nb.width * 10) / 10, sideways: nav.scrollWidth - nav.clientWidth,
        sections: nav.querySelectorAll('.sn-head').length, pages: nav.querySelectorAll('.sn-sub').length, entries,
        page: document.documentElement.scrollWidth - window.innerWidth };
    };
    // the count on the Offers tab, set for the test
    window.offersCount = function (n) {
      KP.offersReadReal = KP.offersReadReal || KP.offersRead;
      KP.offersRead = n == null ? KP.offersReadReal : s => Object.assign({}, KP.offersReadReal(s), { count: n });
    };
  });

  const rows = [], sides = [];
  const read = async where => { (await page.evaluate(where => window.readStrips(where), where)).forEach(r => rows.push(r)); };
  const readSide = async where => sides.push(await page.evaluate(where => window.readSide(where), where));
  // every tab of a strip, in turn: the page it opens is read
  const each = async (sel, where) => {
    const n = await page.$$eval(sel, els => els.length);
    for (let i = 0; i < n; i++) {
      const els = await page.$$(sel);
      if (!els[i]) break;
      await els[i].click();
      await read(where);
      if (sel.startsWith('#sidenav')) await readSide(where);
    }
    return n;
  };
  // made-up strips: three to nine tabs, of short, middling and long words, written as the pages write theirs
  const made = () => page.evaluate(() => {
    const words = { short: ['Now', 'All', 'Top', 'New', 'Mine', 'Ours', 'Live', 'Past', 'Next'],
      middling: ['Roster', 'Charts', 'Record', 'Offers', 'Studio', 'Career', 'Awards', 'People', 'Rivals'],
      long: ['Development', 'Relationship', 'Breakthrough', 'Discography', 'Conversation', 'Appointments', 'Broadcasters', 'Endorsements', 'Showcases'] };
    const html = [];
    [3, 5, 7, 9].forEach(n => Object.keys(words).forEach(k =>
      html.push('<div class="pad" style="margin-top:2px"><div class="seg">' + words[k].slice(0, n).map((w, i) => '<button class="' + (i ? '' : 'on') + '">' + w + '</button>').join('') + '</div></div>')));
    const screen = document.getElementById('screen'), keep = screen.innerHTML;
    screen.innerHTML = html.join('');
    const out = window.readStrips('made');
    screen.innerHTML = keep;
    return out;
  });

  let seen = { desk: 0, talent: 0, dossier: 0, industry: 0 };
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const count of COUNTS) {
      await page.evaluate(n => window.offersCount(n), count);
      await tap('#sidenav [data-nav=desk]');
      seen.desk = await each('#sidenav [data-action=desk-sub]', 'desk, a count of ' + count);
    }
    await page.evaluate(() => window.offersCount(null));
    await tap('#sidenav [data-nav=talent]');
    seen.talent = await each('#sidenav [data-action=talent-sub]', 'talent');
    await tap('#sidenav [data-action=talent-sub][data-sub=roster]');
    if (await page.$('#screen [data-action=open-dossier]')) {
      await tap('#screen [data-action=open-dossier]');
      seen.dossier = await each('[data-action=dossier-tab]', 'file');
    }
    await tap('#sidenav [data-nav=groups]'); await read('groups');
    await tap('#sidenav [data-nav=studio]'); await read('studio');
    await tap('#sidenav [data-nav=industry]');
    seen.industry = await each('#sidenav [data-action=industry-sub]', 'industry');
    await tap('#sidenav [data-nav=desk]');
    (await made()).forEach(r => rows.push(r));
  }
  const real = rows.filter(r => r.where !== 'made'), synth = rows.filter(r => r.where === 'made');
  const file = rows.filter(r => r.where === 'file' && r.n === 5);
  const distinct = new Set(real.map(r => r.labels.replace(/\d+/g, ''))).size;
  const deskSides = sides.filter(x => x.where.startsWith('desk'));

  // ---- what was measured ----
  ok(seen.desk === 5 && seen.talent === 3 && seen.dossier === 5 && seen.industry === 3, 'the Desk’s five pages, Talent’s three and Industry’s three were each walked from the sidebar, and a file’s five tabs (' + [seen.desk, seen.talent, seen.dossier, seen.industry].join('/') + ')');
  // two since the Charts and the Feed set their halves side by side on a monitor (v0.12.4, §150): the strips that
  // went are no longer measured, and the made-up strips below stand for every count of tabs
  ok(distinct >= 2, 'a new career shows two strips of tabs or more inside its pages (' + distinct + ': ' + Array.from(new Set(real.map(r => r.labels.replace(/\d+/g, '')))).join(' / ') + ')');
  ok(file.length === WIDTHS.length * 5, 'a file’s strip was measured on each of its tabs at every width (' + file.length + ')');
  ok(synth.length === WIDTHS.length * 12, 'the twelve made-up strips were measured at every width (' + synth.length + ')');
  ok(deskSides.length === WIDTHS.length * COUNTS.length * 5, 'the sidebar was read on each of the Desk’s pages with each count at every width (' + deskSides.length + ')');
  ok(!real.some(r => /^Today \| Offers/.test(r.labels) || /^Roster/.test(r.labels) || /^Scene \| Charts/.test(r.labels)), 'no page draws the bar of pages the sidebar now carries');

  // ---- nothing runs off ----
  all(rows, r => r.off > EPS, 'no tab runs off the screen');
  all(rows, r => r.out > EPS, 'no tab runs out of its strip’s box');
  all(rows, r => r.page > 0, 'the page is never wider than the screen');
  all(rows, r => r.spill > EPS, 'no word spills out of its tab');

  // ---- one line where one line fits ----
  all(rows.filter(r => r.need <= r.room - EPS), r => r.rows !== 1, 'a strip is on one line wherever its tabs fit one at their narrowest');
  all(rows.filter(r => r.need >= r.room + EPS), r => r.rows < 2, 'and the last of them take the next line wherever they do not');
  ok(synth.some(r => r.rows === 1) && synth.some(r => r.rows >= 2), 'the made-up strips hold both: one line, and more than one');

  // ---- a tab keeps what it has at every width ----
  const near = (v, want, by) => Math.abs(v - want) <= by;
  all(rows, r => !r.pad.concat(r.padR).every(p => near(p, 4, 0.01)), 'at every width a tab has its 4 px of padding');
  all(rows, r => !r.spacing.every(s => near(s, 0.08, 0.002)), 'and its letters stand .08em apart');
  all(file, r => r.rows !== 1, 'a file’s five tabs are on one line at every width');

  // ---- the sidebar ----
  const S = (list, bad, msg) => all(list.map(x => Object.assign({ labels: x.entries.map(e => e.label).join(' | ') }, x)), bad, msg);
  S(sides, x => x.sections !== 5 || x.pages !== 11, 'the sidebar names the five sections and their eleven pages');
  S(sides, x => x.entries.some(e => e.lines !== 1), 'every entry of the sidebar is on one line');
  S(sides, x => x.entries.some(e => e.cut || !e.whole), 'and whole: nothing in it is cut');
  S(sides, x => x.entries.some(e => e.out > EPS), 'no entry runs out of the sidebar’s box');
  S(sides, x => x.sideways > 0, 'the sidebar never scrolls sideways');
  S(sides, x => x.page > 0, 'the page is never wider than the screen');
  ok(WIDTHS.every(w => new Set(deskSides.filter(x => x.width === w).map(x => x.navWidth)).size === 1), 'a count beside Offers never changes the sidebar’s width');
  ok(WIDTHS.every(w => new Set(deskSides.filter(x => x.width === w).map(x => x.entries.map(e => e.height).join(','))).size === 1), 'nor the height of any entry in it');
  ok(deskSides.some(x => x.entries.some(e => /^Offers120$/.test(e.label))), 'a count of three digits stands beside Offers');

  ok(pageErrors.length === 0, 'no page errors (' + pageErrors.slice(0, 2).join(' | ') + ')');

  await browser.close();
  server.close();
}

main().then(() => {
  if (fails.length) {
    console.log('FAIL e2e_strips: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_strips: ' + passed + ' checks');
}).catch(err => {
  console.log('FAIL e2e_strips: ' + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
