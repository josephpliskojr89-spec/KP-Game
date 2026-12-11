/* E2E — Groups and the Studio on a monitor (v0.12.3, §149). In a real
   browser, at monitor widths from 1280 to 2560 px, a new career a few
   weeks in:

   - a live act's page stands in two columns under its hero: what is owed
     on the left (the next step first, then the room, then the record),
     what the act stands on at the right (the fandom and the rest);
     neither runs into the other or out of its column;
   - under one act's page the new lineup and the boardroom stand side by
     side;
   - with two acts the Groups list sets them side by side, each card naming
     its members and its last release when it has one, and a card opens
     its page;
   - a concluded act's page reads in one column;
   - the Studio's planning room puts the demos at the left and the plan at
     the right, the commission under the plan; a pick made far down the
     list brings the plan's top into view, and the plan is the picked
     record's;
   - a page that does not ask for the width reads in one column after one
     that did;
   - the page never scrolls sideways.

   Layout cannot be checked in the DOM stub: this is the repo's guard on the
   stylesheet for these pages. It runs every check and names each one that
   fails.
   Run: NODE_PATH=$(npm root -g) node test/e2e_groups.js */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml' };
const WIDTHS = [1280, 1366, 1440, 1920, 2560];
const WEEKS = 2;   // the producers' first demos are on the desk
const EPS = 1;

let passed = 0;
const fails = [];
function all(rows, bad, msg) {
  const off = rows.filter(bad);
  if (!off.length && rows.length) { passed++; return; }
  fails.push(msg + ' (' + (rows.length ? off.length + ' of ' + rows.length + ': ' + off.slice(0, 3).map(r => JSON.stringify(r).slice(0, 200)).join(' ') : 'nothing measured') + ')');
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
  await page.fill('#nc-name', 'Groups Manager');
  await page.fill('#nc-seed', 'e2e-groups');
  await tap('[data-action=start-career]');
  await page.waitForSelector('.objective');
  for (let i = 0; i < WEEKS; i++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
    await page.evaluate(() => { if (document.getElementById('modal-root').innerHTML) KP.UI.closeModal(); });
  }
  const section = async tab => { await tap('#sidenav [data-nav=' + tab + ']'); await page.waitForTimeout(200); await page.evaluate(() => scrollTo(0, 0)); };
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const live = await page.evaluate(() => KP.groups(KP.App.state).filter(g => !g.retiredWeek).map(g => g.id));
  ok(live.length === 1, 'the career opens with one live act (' + live.length + ')');

  // ---- one act: its page in two columns ----
  const cols = [], after = [], over = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await section('groups');
    cols.push(Object.assign({ width }, await page.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const main = document.querySelector('.group-cols > .desk-main'), side = document.querySelector('.group-cols > .desk-side');
      const hero = document.querySelector('.page > .group-hero');
      if (!main || !side || !hero) return { missing: true, wide: !!document.querySelector('.page.wide') };
      const m = box(main), s = box(side), h = box(hero);
      const kick = el => Array.from(el.querySelectorAll(':scope > .kicker')).map(k => k.textContent.trim());
      const spill = col => Array.from(col.children).map(c => box(c).right - box(col).right).reduce((a, b) => Math.max(a, b), -999);
      return { wide: !!document.querySelector('.page.wide'), gap: s.left - m.right, tops: Math.abs(s.top - m.top),
        heroSpans: h.left <= m.left + 17 && h.right >= s.right - 17, mainKicks: kick(main), sideKicks: kick(side), mainSpill: spill(main), sideSpill: spill(side) };
    })));
    after.push(Object.assign({ width }, await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.group-after > *')).map(c => c.getBoundingClientRect());
      return { n: cards.length, sameLine: cards.length === 2 ? Math.abs(cards[0].top - cards[1].top) : 0, gap: cards.length === 2 ? cards[1].left - cards[0].right : 0 };
    })));
    over.push({ width, page: 'one act', over: await sideways() });
  }
  all(cols, c => c.missing || !c.wide, 'a live act’s page takes the width, in two columns under its hero');
  all(cols, c => c.gap < 0 || c.tops > EPS, 'the two columns stand side by side from the same line, neither over the other');
  all(cols, c => !c.heroSpans, 'the hero runs over both columns');
  all(cols, c => c.mainKicks[0] !== 'Next step', 'the next step leads the left column');
  all(cols, c => c.mainKicks.indexOf('Room report') < 1, 'the room comes after the next step');
  all(cols, c => c.mainKicks.indexOf('Discography') <= c.mainKicks.indexOf('Room report'), 'and the record after the room');
  all(cols, c => c.sideKicks[0] !== 'The fandom' && c.sideKicks[0] !== 'The narrative', 'the right column opens on the story or the fans');
  all(cols, c => c.sideKicks.some(k => /Next step|Room report|Discography/.test(k)), 'nothing owed stands in the right column');
  all(cols, c => c.mainSpill > EPS || c.sideSpill > EPS, 'nothing runs out of its column');
  all(after, a => a.n === 2 && (a.sameLine > EPS || a.gap < 0), 'under the page the new lineup and the boardroom stand side by side');

  // ---- the Studio's planning room ----
  const studio = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => { KP.App.studioDraft.songId = null; });
    await section('studio');
    studio.push(Object.assign({ width }, await page.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const pick = document.querySelector('.studio-cols > .st-pick'), plan = document.querySelector('.studio-cols > .st-plan');
      if (!pick || !plan) return { missing: true };
      const p = box(pick), q = box(plan);
      const demos = KP.UI.studioGroup(KP.App.state).demos.length;
      return { wide: !!document.querySelector('.page.wide'), gap: q.left - p.right, tops: Math.abs(q.top - p.top), demos,
        left: pick.querySelectorAll('.demo-card').length, right: plan.querySelectorAll('.demo-card').length,
        waits: /Pick a demo/.test(plan.textContent), commission: /Commission a record/.test(plan.textContent) && !/Commission a record/.test(pick.textContent),
        spill: Array.from(pick.children).concat(Array.from(plan.children)).map(c => box(c).right - box(c.parentNode).right).reduce((a, b) => Math.max(a, b), -999) };
    })));
    over.push({ width, page: 'the Studio', over: await sideways() });
  }
  all(studio, s => s.missing || !s.wide, 'the Studio’s planning room takes the width, in two columns');
  all(studio, s => s.gap < 0 || s.tops > EPS, 'the demos and the plan stand side by side from the same line');
  all(studio, s => s.demos < 2 || s.left !== s.demos || s.right !== 0, 'every demo is in the left column');
  all(studio, s => !s.waits, 'with nothing picked the plan says to pick a demo');
  all(studio, s => !s.commission, 'the commission stands in the right column');
  all(studio, s => s.spill > EPS, 'nothing runs out of its column');

  // a pick made far down the list brings the plan into view
  await page.setViewportSize({ width: 1440, height: 900 });
  await section('studio');
  const lastTitle = await page.evaluate(() => { const d = KP.UI.studioGroup(KP.App.state).demos; return d[d.length - 1].title; });
  await page.evaluate(() => { const c = document.querySelectorAll('.st-pick .demo-card'); c[c.length - 1].scrollIntoView({ block: 'start' }); });
  const scrolledTo = await page.evaluate(() => scrollY);
  await page.evaluate(() => { const c = document.querySelectorAll('.st-pick .demo-card'); c[c.length - 1].click(); });
  await page.waitForTimeout(250);
  const picked = await page.evaluate(() => {
    const plan = document.querySelector('.st-plan'), bar = document.getElementById('topbar');
    const c = document.querySelectorAll('.st-pick .demo-card');
    const input = document.getElementById('title-name-input');
    return { top: plan.getBoundingClientRect().top - bar.getBoundingClientRect().bottom, inView: plan.getBoundingClientRect().top < innerHeight,
      on: c[c.length - 1].classList.contains('on'), names: input ? input.getAttribute('placeholder') : null };
  });
  ok(scrolledTo > 200, 'the last demo stands far enough down the list to need a scroll (' + scrolledTo + ' px)');
  ok(picked.top >= -EPS && picked.inView, 'a pick far down the list brings the plan’s top into view under the bar (' + Math.round(picked.top) + ' px)');
  ok(picked.on, 'the picked demo is marked');
  ok(picked.names && picked.names.indexOf('“' + lastTitle + '”') >= 0, 'the plan is the picked record’s (' + picked.names + ')');
  await page.evaluate(() => { KP.App.studioDraft.songId = null; });

  // a page that does not ask for the width reads in one column after one that did
  await tap('#sidenav [data-action=desk-sub][data-sub=offers]');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('.page.wide') && !!document.querySelector('.page')), 'a page that does not ask for the width reads in one column after the Studio');

  // ---- two acts: the list ----
  const formed = await page.evaluate(() => {
    const s = KP.App.state;
    const free = KP.freeTrainees(s).map(x => typeof x === 'string' ? s.people[x] : x);
    for (const gender of ['f', 'm']) {
      const ids = free.filter(p => (p.gender || 'f') === gender).slice(0, 5).map(p => p.id);
      if (ids.length < KP.C.GROUP.minMembers) continue;
      const r = KP.proposeGroup(s, 'GRIDLINE', ids, KP.roleHints(s, ids.map(i => s.people[i])));
      if (r.ok) { KP.App.render(); return { ok: true }; }
      var why = r.reason;
    }
    return { ok: false, why };
  });
  ok(formed.ok, 'a second lineup is proposed (' + (formed.why || '') + ')');
  const list = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await section('groups');
    list.push(Object.assign({ width }, await page.evaluate(() => {
      const s = KP.App.state;
      const cards = Array.from(document.querySelectorAll('.group-grid > .group-card')).map(c => {
        const g = KP.groupById(s, c.dataset.id), r = c.getBoundingClientRect(), n = c.querySelector('.g-name');
        const names = g.members.map(id => KP.publicGiven(s.people[id]));
        return { top: r.top, left: r.left, right: r.right, cut: n.scrollWidth - n.clientWidth,
          named: names.every(x => c.textContent.indexOf(x) >= 0), released: (g.releases || []).length > 0, last: /Last release “/.test(c.textContent) };
      });
      return { wide: !!document.querySelector('.page.wide'), cards };
    })));
    over.push({ width, page: 'two acts', over: await sideways() });
  }
  all(list, l => l.cards.length !== 2 || !l.wide, 'with two acts the list takes the width and shows both');
  all(list, l => l.cards.length === 2 && (Math.abs(l.cards[0].top - l.cards[1].top) > EPS || l.cards[1].left < l.cards[0].right), 'the two acts stand side by side');
  const allCards = [].concat(...list.map(l => l.cards.map(c => Object.assign({ width: l.width }, c))));
  all(allCards, c => !c.named, 'each card names its members');
  all(allCards, c => c.released !== c.last, 'a card names the last release when there is one, and only then');
  all(allCards, c => c.cut > 0, 'no act’s name runs out of its card');
  await page.evaluate(() => scrollTo(0, 0));
  await page.click('.group-grid > .group-card');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => KP.App.view && KP.App.view.type === 'grouppage'), 'a card opens its act’s page');

  // ---- a concluded act reads in one column ----
  const ended = await page.evaluate(id => {
    const r = KP.disbandGroup(KP.App.state, id);
    KP.App.view = null; KP.App.render();
    return r.ok ? { ok: true } : { ok: false, why: r.reason };
  }, live[0]);
  ok(ended.ok, 'the first act concludes (' + (ended.why || '') + ')');
  await page.setViewportSize({ width: 1440, height: 900 });
  await section('groups');
  ok(await page.evaluate(() => !!document.querySelector('.group-grid [data-action=open-grouppage]') && /Concluded/.test(document.querySelector('#screen').textContent)), 'the concluded act stands under its own head, in the grid');
  const concluded = await page.evaluate(id => {
    KP.App.view = { type: 'grouppage', id }; KP.App.render();
    return { wide: !!document.querySelector('.page.wide'), cols: !!document.querySelector('.group-cols') };
  }, live[0]);
  ok(!concluded.wide && !concluded.cols, 'a concluded act’s page reads in one column');
  over.push({ width: 1440, page: 'a concluded act', over: await sideways() });

  all(over, o => o.over > 0, 'the page never scrolls sideways');
  ok(pageErrors.length === 0, 'no page errors (' + pageErrors.slice(0, 3).join(' | ') + ')');
  await browser.close();
  server.close();
  if (fails.length) {
    console.log('FAIL e2e_groups: ' + passed + ' passed, ' + fails.length + ' failed');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('PASS e2e_groups: ' + passed + ' checks');
}
main().catch(e => { console.error('FAIL e2e_groups: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
