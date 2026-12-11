/* App shell: boot, routing, action dispatch, autosave.
   Every simulation mutation goes through engine functions; the UI only
   renders state and forwards intents. */
(function (root) {
  'use strict';
  const KP = root.KP = root.KP || {};
  const UI = KP.UI;

  const App = KP.App = {
    state: null,
    mode: 'title',       // 'title' | 'newcareer' | 'game' (v0.5.1)
    tab: 'desk',
    talentSub: 'roster',
    deskSub: 'today',
    dossierTab: 'profile',
    industrySub: 'scene',
    industryChart: 'scene',
    view: null,          // pushed view: {type:'dossier'|'builder'|'results', id}
    builderDraft: null,
    studioDraft: { songId: null, conceptId: null, promo: 'standard', week: null,
      format: 'single', rollout: null,
      alloc: { vocals: 30, dance: 30, rap: 10, media: 30 } },
  };

  // the desk's drafts belong to one career (audit v0.11.3: a catalog pick
  // and a track rename from career A reached career B through the same
  // group ids)
  App.resetDrafts = function () {
    App.view = null;
    App.builderDraft = null;
    App.studioDraft = { songId: null, conceptId: null, promo: 'standard', week: null,
      format: 'single', rollout: null, alloc: { vocals: 30, dance: 30, rap: 10, media: 30 } };
    App.studioGroupId = null;
    App.reissueDraft = null;
    App.commDraft = null;
    App.tourDraft = null;
    App._catalogPick = {};
    App.trackRenames = {};
  };
  App.save = function () {
    if (!App.state) return;
    const ok = KP.saveLocal(App.state);
    // warn once per session, not once per action — the fix is an export
    if (!ok && !App.saveWarned && KP.store.available()) {
      App.saveWarned = true;
      UI.toast(KP.store.kind() === 'file'
        ? 'Autosave failed — the save file could not be written. Export your save from the System menu.'
        : 'Autosave failed — storage is full. Export your save from the System menu.', true);
    }
    if (ok) App.saveWarned = false;
  };

  App.render = function () {
    const el = document.getElementById('screen');
    const s = App.state;
    // the last statement (v0.11.0, §86): a dissolved label reads its
    // epilogue before anything else renders — the doors are the only page
    if (App.mode === 'game' && s && KP.chapterPending && KP.chapterPending(s)) App.mode = 'epilogue';
    if (App.mode !== 'game' || !s) {
      setChrome(false);
      // the title, the new career and the epilogue stand alone in the middle of the screen (v0.12.0, §146)
      el.innerHTML = '<div class="page solo">' + (App.mode === 'epilogue' && s ? UI.renderEpilogue(s, App._chapter)
        : App.mode === 'newcareer' ? UI.renderNewCareer(App._door || 'current') : UI.renderTitle(KP.saveMeta(null))) + '</div>';
      window.scrollTo(0, 0);
      App._lastSig = 'title';
      return;
    }
    setChrome(true);
    // the scroll lock (0.9.21.1, owner: "after I select, the scroll
    // resets to the top"): a re-render of the SAME view keeps your
    // place; only real navigation starts at the top
    const viewSig = [App.tab, App.view && App.view.type, App.view && App.view.id,
      App.deskSub, App.talentSub, App.industrySub, App.industryChart,
      App.dossierTab].join('|');
    const viewScroll = window.scrollY;

    if (!App.view || !App.view.type) UI.setEra(null);
    // a page laid out in columns asks for the width as it renders (UI.wide, v0.12.3, §149)
    UI.wide = false;
    const body = pageHtml(s);
    el.innerHTML = '<div class="page' + (pageWide() || UI.wide ? ' wide' : '') + '">' + body + '</div>';
    renderSideNav(s);

    const wl = KP.weekLabel(s.week);
    document.getElementById('tb-week').textContent = wl.text;
    document.getElementById('tb-budget').textContent = '₩ ' + s.budget;
    // the letterhead is state, not markup (0.9.9.1 — the founding
    // revealed the topbar chip was hardcoded HCG since v0.1.0)
    const tbCo = document.querySelector('.tb-company');
    if (tbCo) tbCo.textContent = s.company.short;
    // Back restores where you were; forward navigation starts at the top
    if (App._restore) {
      const f = App._restore;
      App._restore = null;
      window.scrollTo(0, f.scroll || 0);
      if (f.mark) {
        const hit = el.querySelector('[data-id="' + f.mark + '"]');
        if (hit) {
          hit.classList.add('nav-here');
          setTimeout(() => hit.classList.remove('nav-here'), 2400);
        }
      }
    } else if (viewSig === App._lastSig) {
      window.scrollTo(0, viewScroll);
    } else {
      window.scrollTo(0, 0);
    }
    App._lastSig = viewSig;
  };

  function setChrome(on) {
    ['topbar', 'sidenav'].forEach(id => { document.getElementById(id).hidden = !on; });
    document.getElementById('advance-btn').hidden = !on;
    // the PC frame (v0.12.0, §146): the sidebar and the bar take their room only while a career is open
    if (document.body && document.body.classList) document.body.classList.toggle('in-game', !!on);
  }

  // ---- the PC frame (v0.12.0, §146) ---------------------------------------
  // Owner: "We need to migrate the game to PC. It's far too ambitious for mobile at this point." Every section and
  // every page of it is in the sidebar on the left, always in view; the page is titled; a pushed page keeps its back bar
  const SECTIONS = [
    { tab: 'desk', ico: '◈', label: 'Desk' },
    { tab: 'talent', ico: '☆', label: 'Talent' },
    { tab: 'groups', ico: '♫', label: 'Groups' },
    { tab: 'studio', ico: '◉', label: 'Studio' },
    { tab: 'industry', ico: '▤', label: 'Industry' },
  ];
  const SUBS = {
    desk: { action: 'desk-sub', key: 'deskSub', pages: [['today', 'Today'], ['offers', 'Offers'], ['building', 'Building'], ['content', 'Content'], ['record', 'Record']] },
    talent: { action: 'talent-sub', key: 'talentSub', pages: [['roster', 'Roster'], ['training', 'Training'], ['board', 'Board']] },
    industry: { action: 'industry-sub', key: 'industrySub', pages: [['scene', 'Scene'], ['chart', 'Charts'], ['feed', 'Feed']] },
  };
  App.SECTIONS = SECTIONS.map(x => x.tab);
  const PUSHED = { dossier: 'File', builder: 'New lineup', results: 'Results', company: 'The company', rivalact: 'Rival act', grouppage: 'Group' };
  const subOf = tab => { const d = SUBS[tab]; if (!d) return null; const v = App[d.key] === 'fandom' ? 'feed' : App[d.key]; return d.pages.find(x => x[0] === v) ? v : d.pages[0][0]; };
  // what a page counts beside its name: the decisions waiting on Today, the offers on the table, the roster and the board
  function navCount(s, tab, page) {
    if (tab === 'desk' && page === 'today') return { n: (s.scenes || []).filter(sc => !(KP.offerSceneKinds && KP.offerSceneKinds.includes(sc.kind))).length, hot: true };
    if (tab === 'desk' && page === 'offers') return { n: KP.offersRead ? KP.offersRead(s).count : 0, hot: true };
    if (tab === 'talent' && page === 'roster') return { n: s.roster.length };
    if (tab === 'talent' && page === 'board') return { n: s.prospects.length };
    return { n: 0 };
  }
  function renderSideNav(s) {
    const nav = document.getElementById('sidenav');
    if (!nav) return;
    nav.innerHTML = SECTIONS.map((x, i) => {
      const here = App.tab === x.tab;
      const d = SUBS[x.tab];
      const subs = d ? '<div class="sn-subs">' + d.pages.map(pg => {
        const c = navCount(s, x.tab, pg[0]);
        return '<button class="sn-sub' + (here && !App.view && subOf(x.tab) === pg[0] ? ' on' : '') + '" data-action="' + d.action + '" data-sub="' + pg[0] + '">' + pg[1] +
          (c.n ? '<span class="sn-count' + (c.hot ? ' hot' : '') + '">' + c.n + '</span>' : '') + '</button>';
      }).join('') + '</div>' : '';
      return '<div class="sn-sec' + (here ? ' here' : '') + '"><button class="sn-head' + (here && !App.view ? ' active' : '') + '" data-nav="' + x.tab + '">' +
        '<span class="nav-ico">' + x.ico + '</span>' + x.label + '<kbd>' + (i + 1) + '</kbd></button>' + subs + '</div>';
    }).join('') +
      '<div class="sn-foot"><div><kbd>1</kbd>–<kbd>5</kbd> sections</div><div><kbd>Space</kbd> advance the week</div><div><kbd>Esc</kbd> close or go back</div></div>';
  }
  // the pages that run wide on a monitor: the Desk's Today, in two columns, and Talent's three pages (v0.12.2, §148).
  // A page that lays itself out in columns only in some states says so as it renders, by UI.wide: a live group's
  // page, the Groups list and the Studio's planning room (v0.12.3, §149). Every other page reads in one column
  function pageWide() {
    return !App.view && ((App.tab === 'desk' && subOf('desk') === 'today') || App.tab === 'talent');
  }
  function pageHtml(s) {
    const back = '<div class="pushbar"><button class="btn" data-action="back">‹ Back</button><span class="pb-what">' + (App.view ? PUSHED[App.view.type] || '' : '') + '</span></div>';
    if (App.view && App.view.type === 'dossier') return UI.renderDossier(s, App.view.id, App.dossierTab);
    if (App.view && App.view.type === 'builder') return UI.renderBuilder(s, App.builderDraft);
    if (App.view && App.view.type === 'results') return back + UI.renderResults(s, App.view.id);
    if (App.view && App.view.type === 'company') return back + UI.renderCompany(s);
    if (App.view && App.view.type === 'rivalact') return back + UI.renderRivalAct(s, App.view.id);
    if (App.view && App.view.type === 'grouppage') {
      const gp = KP.groupById(s, App.view.id);
      return back + (gp ? UI.renderGroupPage(s, gp) : '<div class="card">Group not found.</div>');
    }
    const sec = SECTIONS.find(x => x.tab === App.tab) || SECTIONS[0];
    const d = SUBS[sec.tab], sub = subOf(sec.tab);
    const head = '<div class="page-head"><span class="ph-sec">' + sec.label + '</span>' +
      (d ? '<h1 class="ph-title">' + d.pages.find(x => x[0] === sub)[1] + '</h1>' : '<h1 class="ph-title">' + sec.label + '</h1>') + '</div>';
    if (App.tab === 'talent') return head + UI.renderTalent(s, App.talentSub);
    if (App.tab === 'groups') return head + UI.renderGroups(s);
    if (App.tab === 'studio') return head + UI.renderStudio(s, App.studioDraft);
    if (App.tab === 'industry') return head + UI.renderIndustry(s, App.industrySub, App.industryChart);
    return head + UI.renderDesk(s, App.deskSub);
  }
  // a page of a section, from the sidebar or a pointer in a page: the section opens on it. Within the section the
  // page turns and nothing else moves, as the old bar of pages did
  function openPage(tab, key, sub) {
    App[key] = sub;
    if (App.tab !== tab || App.view) go(tab); else App.render();
  }
  function back() {
    const frame = App.stack.pop() || { view: null, scroll: 0, mark: null };
    App.view = frame.view;
    App._restore = frame;
    App.render();
  }

  // push-view navigation (v0.8.1): a real stack, so Back returns to the
  // page you were ON — group page, scroll position and all — with the
  // row you came from briefly marked so you never lose your place
  App.stack = App.stack || [];
  function go(tab) {
    App.tab = tab; App.view = null; App.stack.length = 0;
    // opening the Desk reads the mail — an action-time state write with a
    // save, not a render-time timer (0.9.13 audit L2: the old 600ms timer
    // made save bytes depend on how long a tab was open)
    if (tab === 'desk' && App.state && (App.state.inbox || []).some(m => !m.read)) {
      App.state.inbox.forEach(m => { m.read = true; });
      App.save();
    }
    App.render();
  }
  // the posting (v0.11.17, §108): the executive's review is the upstairs half
  // of a lineup. The room's half is a letter on the Desk; the modal says so.
  function postedNote(r) {
    if (!r || !r.posting) return '';
    const who = r.posting.slighted ? KP.displayName(r.posting.slighted) : null;
    return '<div class="note">The list is on the practice room door. What the room made of it is on the Desk' +
      (who ? ', and ' + UI.esc(who) + ' will come to the desk about it' : '') + '.<span class="n-who">— the practice room</span></div>';
  }
  function push(type, id) {
    App.stack.push({ view: App.view, scroll: window.scrollY, mark: id || null });
    App.view = { type, id };
    App.render();
  }
  function startCareer() {
    const name = (document.getElementById('nc-name').value || '').trim() || 'A&R Manager';
    const seedRaw = (document.getElementById('nc-seed').value || '').trim();
    const coEl = document.getElementById('nc-company');
    const cityEl = document.getElementById('nc-city');
    App.resetDrafts();
    App.state = KP.newGame(seedRaw || null, name, { door: App._door || 'current',
      companyName: coEl ? coEl.value : '',
      homeCity: cityEl ? cityEl.value : 'seoul' });
    App.mode = 'game';
    App.save();
    go('desk');
  }

  // ---- weekly advance --------------------------------------------------
  function advance() {
    const s = App.state;
    const notes = KP.advanceWeek(s);
    App.save();
    // the page read itself (v0.11.0): the epilogue is the next screen
    if (KP.chapterPending && KP.chapterPending(s)) { App.mode = 'epilogue'; App.render(); return; }
    const resolved = KP.groups(s).find(g => g.results && g.results.week === s.week);
    App.render();
    if (resolved) {
      push('results', resolved.id);
      return;
    }
    const spot = (KP.spotlightThisWeek ? KP.spotlightThisWeek(s) : []).map(m => {
      const p = s.people[m.personId];
      return p ? { kind: 'development', personId: p.id, text: m.text, read: true, week: s.week } : null;
    }).filter(Boolean);
    if (notes.length || spot.length) {
      UI.modal(KP.weekLabel(s.week).text,
        '<div class="report-list">' + spot.concat(notes).map(n => UI.mailRow(s, Object.assign({}, n, { read: true }))).join('') + '</div>',
        '<button class="btn primary" data-action="close-modal" style="flex:1">Noted</button>');
    } else {
      UI.toast('A quiet week.');
    }
  }

  // ---- action dispatch -------------------------------------------------
  // typed names survive re-renders (v0.8.4): keep drafts synced without
  // re-rendering on every keystroke
  document.addEventListener('input', (e) => {
    if (e.target.id === 'builder-name-input' && App.builderDraft) {
      App.builderDraft.customName = e.target.value;
    }
    if (e.target.id === 'title-name-input' && App.studioDraft) {
      App.studioDraft.customTitle = e.target.value;
    }
    // track renames in production (0.9.7.1) — drafts keyed by track number
    if (e.target.classList && e.target.classList.contains('track-rename-input')) {
      App.trackRenames = App.trackRenames || {};
      App.trackRenames[e.target.dataset.n] = e.target.value;
    }
    if (e.target.id === 'label-name-input') {
      App.labelName = e.target.value;
    }
  });

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action],[data-nav]');
    if (!t) return;
    const s = App.state;
    if (t.dataset.nav) { go(t.dataset.nav); return; }
    const act = t.dataset.action;

    switch (act) {
      // ---- title screen (v0.5.1) ----
      case 'title-continue': {
        let st = null;
        try { st = KP.loadLocal(null); }
        catch (e) { UI.toast('The autosave could not be read: ' + (e && e.message ? e.message : e), true); App.render(); break; }
        if (!st) { UI.toast('No career found in the autosave.', true); App.render(); break; }
        const v = KP.validateState ? KP.validateState(st) : [];
        if (v.length) UI.toast('Loaded with a warning: ' + v[0], true);
        App.state = st; App.mode = 'game'; App.resetDrafts();
        go('desk');
        break;
      }
      case 'title-new': App.mode = 'newcareer'; App.render(); break;
      case 'title-back': App.mode = 'title'; App.render(); break;
      case 'title-import': {
        UI.modal('Import a career',
          '<div class="pad" style="font-size:.8rem;color:var(--ink-dim);margin-bottom:8px">Paste an exported save below, or choose the file. The career loads and becomes the autosave.</div>' +
          '<div class="pad"><textarea class="nc-input" id="import-text" rows="6" style="width:100%;font-size:.7rem;font-family:monospace" placeholder="{&quot;version&quot;: …}"></textarea></div>' +
          '<div class="pad"><input type="file" id="import-file" accept=".json,application/json" style="font-size:.8rem"></div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Cancel</button>' +
          '<button class="btn primary" data-action="import-confirm" style="flex:1">Import</button>');
        break;
      }
      case 'import-confirm': {
        const txt = (document.getElementById('import-text') || {}).value || '';
        const r = KP.tryImport(txt.trim());
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.state = r.state; App.resetDrafts();
        if (!KP.saveLocal(App.state)) UI.toast('Imported, but the autosave did not stick — storage is full. Export to keep it safe.', true);
        App.mode = 'game';
        UI.closeModal();
        UI.toast('Career imported — ' + KP.weekLabel(App.state.week).text + '.');
        go('desk');
        break;
      }

      case 'start-career': {
        // an existing career must never be silently overwritten (v0.5.1)
        if (KP.saveMeta(null)) {
          const meta = KP.saveMeta(null);
          UI.modal('A career is in progress',
            '<div class="pad" style="font-size:.88rem;line-height:1.5;color:var(--ink-dim)">The autosave holds a career at <b>' +
            UI.esc(meta.label) + '</b>. Starting a new one overwrites it (numbered slots are kept). Export it first from the in-game System menu if it matters.</div>',
            '<button class="btn" data-action="close-modal" style="flex:1">Keep it</button>' +
            '<button class="btn danger" data-action="start-career-confirm" style="flex:1">Overwrite &amp; start</button>');
          break;
        }
        // no existing career: fall through to the real start
        startCareer();
        break;
      }
      case 'start-career-confirm': {
        UI.closeModal();
        startCareer();
        break;
      }
      case 'advance': advance(); break;
      case 'noop': break;   // sheet body: swallow so the scrim doesn't close
      case 'close-modal': UI.closeModal(); break;
      case 'back': back(); break;
      case 'open-system': systemSheet(); break;
      case 'talent-sub': openPage('talent', 'talentSub', t.dataset.sub); break;
      // the roster's heads (v0.12.2, §148): a press sorts, a second turns the order round, a third puts it back as signed
      case 'roster-sort': {
        const k = t.dataset.key, cur = App.rosterSort;
        App.rosterSort = !cur || cur.key !== k ? { key: k, dir: (UI.ROSTER_COLS.find(c => c.key === k) || {}).first || 1 }
          : cur.dir === ((UI.ROSTER_COLS.find(c => c.key === k) || {}).first || 1) ? { key: k, dir: -cur.dir } : null;
        App.render();
        break;
      }
      case 'desk-sub': openPage('desk', 'deskSub', t.dataset.sub); break;
      case 'fold-toggle': App.foldOpen = !App.foldOpen; App.render(); break;   // below the fold (v0.11.44, §137)
      case 'roll-toggle': App.rollOpen = !App.rollOpen; App.render(); break;   // the roll of who has sat (v0.11.47, §140)
      case 'settled-toggle': App.settledOpen = !App.settledOpen; App.render(); break;   // every settled promise (v0.11.49, §142)
      case 'dossier-tab': App.dossierTab = t.dataset.tab; App.render(); break;
      case 'industry-sub': openPage('industry', 'industrySub', t.dataset.sub); break;
      case 'industry-chart': App.industryChart = t.dataset.chart; App.render(); break;
      // the one desk (v0.10.41, §89 D14–15): a pointer from a push-view to
      // a tab's sub-page, the feed's barricade filter, the locked-topics fold
      case 'go-tab': {
        if (t.dataset.tab === 'talent' && t.dataset.sub) App.talentSub = t.dataset.sub;
        if (t.dataset.tab === 'desk' && t.dataset.sub) App.deskSub = t.dataset.sub;
        if (t.dataset.tab === 'industry' && t.dataset.sub) App.industrySub = t.dataset.sub;
        go(t.dataset.tab);
        break;
      }
      case 'feed-filter': App.feedFilter = t.dataset.filter; App.industrySub = 'feed'; App.render(); break;
      case 'content-locked-toggle': App.contentShowLocked = !App.contentShowLocked; App.render(); break;
      case 'discourse-respond': {
        const r = KP.respondDiscourse(s, t.dataset.id, t.dataset.move);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.modal(r.outcome === 'success' ? 'It lands' : r.outcome === 'backfire' ? 'It backfires' : 'It misses',
          '<div class="note' + (r.outcome === 'success' ? '' : ' urgent') + '" style="margin-top:4px">' + UI.esc(r.text) +
          '<span class="n-who">— PR desk, watching the numbers</span></div>',
          '<button class="btn primary" data-action="close-modal" style="flex:1">Noted</button>');
        App.render();
        break;
      }
      // the stage door (v0.8.0): ONE dispatcher path for every held scene
      case 'scene-opt': {
        const r = KP.resolveScene(s, t.dataset.scene, t.dataset.opt);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.toast) UI.toast(r.toast);
        // the last statement, read (v0.11.0): the epilogue is the next screen
        if (KP.chapterPending && KP.chapterPending(s)) App.mode = 'epilogue';
        App.render();
        break;
      }
      // the doors (v0.11.0, §86): the second chances, in the same world
      case 'pick-chapter': {
        App._chapter = t.dataset.door;
        App.render();
        break;
      }
      case 'take-door': {
        const coEl = document.getElementById('ch-company');
        const r = KP.nextChapter(s, t.dataset.door, { companyName: coEl ? coEl.value : '' });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App._chapter = null;
        App.mode = 'game';
        App.resetDrafts();
        App.save();
        UI.toast(r.name + ' exists. Eighteen months.');
        go('desk');
        break;
      }
      case 'dorm-shuffle': {
        const r = KP.shuffleRooms(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'cafe-notice': {
        const r = KP.cafeNotice(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('The notice is up. Plain language, actual information.'); App.render();
        break;
      }
      case 'campaign-push': {
        const r = KP.campaignPush(s, t.dataset.group, t.dataset.kind);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('Worked. Word of mouth: ' + KP.momentumWord(r.momentum) + '.'); App.render();
        break;
      }
      case 'take-booking': {
        const r = KP.takeBooking(s, t.dataset.offer, t.dataset.group,
          { flyer: t.dataset.flyer === '1' });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('On the calendar. Small stage, real stage.'); App.render();
        break;
      }
      case 'fund-pitch': {
        const r = KP.pitchFinancing(s);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('The deck went out. Funds answer within the week — watch the Desk.'); App.render();
        break;
      }
      // the shelf, sold (v0.11.0, §86 A): the catalog's upside for cash now
      case 'sell-shelf': {
        const r = KP.sellShelf(s);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('+' + r.price + '. The shelf is the distributor’s now.'); App.render();
        break;
      }
      case 'content-post': {
        const r = KP.postContent(s, t.dataset.topic);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.hit
          ? 'Posted — and it is MOVING. ' + KP.fmtCount(r.views) + ' views and climbing.'
          : 'Posted. ' + KP.fmtCount(r.views) + ' views by the weekly report.');
        App.render();
        break;
      }
      case 'school-trip': {
        const r = KP.scoutingTrip(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('The trip paid for itself in notebook pages. New reads on the board.'); App.render();
        break;
      }
      case 'school-partner': {
        const r = KP.schoolPartnership(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('Signed. Their best files reach our desk first now.'); App.render();
        break;
      }
      case 'lightstick': {
        const r = KP.launchLightstick(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('Sold out. That is what lightsticks do.'); App.render();
        break;
      }
      case 'fandom-name': {
        const r = KP.nameFandom(s, t.dataset.id, parseInt(t.dataset.choice, 10));
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.name + ' — in ' + r.color + '. It is official.');
        App.render();
        break;
      }
      // the outside work (one list since v0.10.42, §89 D6)
      case 'outside-accept': case 'outside-decline': {
        const r = KP.respondOutside(s, t.dataset.id, act === 'outside-accept');
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'outside-quit': {
        const r = KP.quitOutside(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'seat-search': {
        const r = KP.openSearch(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('The posting is up. Somebody takes the meeting within the week.');
        App.render();
        break;
      }
      case 'seat-release': {
        const seat = KP.C.HIRES.SEATS.find(x => x.id === t.dataset.id);
        const st = (s.seats || {})[t.dataset.id];
        if (!st) { UI.toast('The chair is already open.', true); break; }
        UI.modal('Let ' + st.name + ' go?',
          '<div class="pad" style="font-size:.88rem;line-height:1.5;color:var(--ink-dim)">The ' + UI.esc(seat.label) +
          ' chair opens, the severance is paid, and here is the part nobody will ever resolve: you will never know for certain whether they were the problem. Firing into the fog is still firing.</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Keep them</button>' +
          '<button class="btn primary" data-action="seat-release-confirm" data-id="' + t.dataset.id + '" style="flex:1">Let them go</button>');
        break;
      }
      case 'seat-release-confirm': {
        const r = KP.releaseSeat(s, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('The chair is open. Whether that was right, the fog keeps.');
        App.render();
        break;
      }
      case 'en-version': {
        const r = KP.cutEnglishVersion(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('The English version drops — ' + r.revenue + ' off the playlists, two markets warmer.');
        App.render();
        break;
      }
      case 'jp-release': {
        const r = KP.planJapanRelease(s, t.dataset.id, t.dataset.lane);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('The flight is booked. The Korean calendar goes quiet; the second one starts counting.');
        App.render();
        break;
      }
      case 'point-nudge': {
        const r = KP.pointNudge(s, t.dataset.id, t.dataset.kind);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(t.dataset.kind === 'votes' ? 'The voting drive is live — the cafés have their orders.' : 'The streaming party is on — no muting, no skipping.');
        App.render();
        break;
      }
      // the studio (v0.10.35): brief a record
      // the promotion (v0.10.38): the second wind
      case 'era-extend': {
        const r = KP.extendEra(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.toast) UI.toast(r.toast);
        App.render();
        break;
      }
      // the sheet (v0.10.36): the custom sheet's steppers and its lock
      case 'sheet-cycle': {
        const r = KP.cycleSheetPart(s, t.dataset.id, t.dataset.part, parseInt(t.dataset.dir, 10));
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); App.render();
        break;
      }
      case 'sheet-lock': {
        const r = KP.lockSheet(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.toast) UI.toast(r.toast);
        App.render();
        break;
      }
      case 'comm-lane': { (App.commDraft = App.commDraft || {}).lane = t.dataset.id; App.render(); break; }
      case 'comm-theme': { (App.commDraft = App.commDraft || {}).theme = t.dataset.id; App.render(); break; }
      case 'comm-producer': { (App.commDraft = App.commDraft || {}).producerId = t.dataset.id; App.render(); break; }
      case 'comm-writer': { (App.commDraft = App.commDraft || {}).writerId = t.dataset.id; App.render(); break; }
      case 'commission': {
        const cd = App.commDraft || {};
        const r = KP.commissionRecord(s, t.dataset.id, { lane: cd.lane, theme: cd.theme, producerId: cd.producerId, writerId: cd.writerId });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('Commissioned — the writing room has ' + r.weeks + ' weeks.' + (r.fee ? ' Fees ' + r.fee + '.' : ''));
        App.render();
        break;
      }
      case 'song-camp': {
        const r = KP.holdSongCamp(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('Camp held — ' + r.count + ' demos on the desk, and the hallway is humming one of them.');
        App.render();
        break;
      }
      // the second life (v0.11.1, §92 E): pick a song on the shelf, push it
      case 'catalog-pick': {
        App._catalogPick = App._catalogPick || {};
        App._catalogPick[t.dataset.id] = t.dataset.title;
        App.render();
        break;
      }
      case 'season-push': {
        const r = KP.seasonPush(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note); App.render();
        break;
      }
      case 'season-coach': {
        const r = KP.seasonCoach(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note); App.render();
        break;
      }
      case 'season-withdraw': {
        const p = s.people[t.dataset.id];
        UI.modal('Withdraw ' + (p ? KP.displayName(p) : 'her') + '?',
          '<div class="pad" style="font-size:.88rem;line-height:1.55;color:var(--ink-dim)">' + KP.fillPro('{She} comes home before the show is done with {her}. The caption will say “schedule conflict”; the timeline will say other things. Morale, hype and a public that noticed.', p) + '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Keep ' + UI.esc(p ? KP.publicGiven(p) : 'her') + ' in</button>' +
          '<button class="btn danger" data-action="season-withdraw-confirm" data-id="' + UI.esc(t.dataset.id) + '" style="flex:1">Withdraw</button>');
        break;
      }
      case 'season-withdraw-confirm': {
        const r = KP.seasonWithdraw(s, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast('Withdrawn. The thread is already up.'); App.render();
        break;
      }
      case 'catalog-push': {
        const g = KP.groupById(s, t.dataset.id);
        const picked = (App._catalogPick || {})[t.dataset.id];
        const first = g ? (KP.catalogCandidates(s, g)[0] || {}).title : null;
        const r = KP.pushCatalog(s, t.dataset.id, picked || first, t.dataset.kind);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('The push is running through ' + KP.weekLabel(r.until).text + '. Watch the chart.');
        App.render();
        break;
      }
      case 'hold-fancon': {
        const r = KP.holdFancon(s, t.dataset.id, t.dataset.format || 'ticketed');
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast((t.dataset.format || 'ticketed') === 'free'
          ? 'Fan meeting held — ' + r.cost + ' from the books, nothing through the till, and the room got warmer.'
          : 'Fancon held — ' + r.revenue + ' through the till, and the room got warmer.');
        App.render();
        break;
      }
      case 'declare-hiatus': {
        const g = KP.groupById(s, t.dataset.id);
        if (!g) break;
        UI.modal('An official hiatus',
          '<div class="note">The statement goes out today: ' + UI.esc(g.name) + ' steps back — no date, no promises beyond the return. ' +
          'Real rest for the members, room for their second jobs, and a comeback that lands as an event. But past ' +
          KP.C.HIATUS.graceWeeks + ' weeks the public starts forgetting, and forgetting compounds.</div>',
          '<button class="btn primary" data-action="hiatus-confirm" data-id="' + g.id + '" style="flex:1">Announce it</button>' +
          '<button class="btn" data-action="close-modal" style="flex:1">Not yet</button>');
        break;
      }
      case 'member-break': {
        const r = KP.declareMemberBreak(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note.slice(0, 120)); App.render();
        break;
      }
      case 'end-break': {
        const r = KP.endMemberBreak(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note.slice(0, 120)); App.render();
        break;
      }
      case 'remove-lineup': {
        const p = s.people[t.dataset.id];
        const g = KP.groupById(s, t.dataset.gid);
        if (!p || !g) break;
        UI.modal('Remove from the lineup',
          '<div class="note">' + UI.esc(KP.fillPro(KP.displayName(p) + ' leaves ' + g.name + ' — the contract stays, the seat does not. ' + g.name + ' continues as ' + (g.members.length - 1) + '. {She} keeps {pos} solo calendar (gigs, deals, second jobs), and {she} will remember whose decision this was, at every table you ever sit at together again.', p)) + '</div>',
          '<button class="btn danger" data-action="remove-lineup-confirm" data-id="' + p.id + '" data-gid="' + g.id + '" style="flex:1">Remove ' + UI.esc(KP.publicGiven(p)) + '</button>' +
          '<button class="btn" data-action="close-modal" style="flex:1">Keep the lineup</button>');
        break;
      }
      case 'remove-lineup-confirm': {
        const r = KP.removeFromLineup(s, t.dataset.gid, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note.slice(0, 120)); App.render();
        break;
      }
      case 'terminate': {
        const p = s.people[t.dataset.id];
        if (!p) break;
        const cost = KP.terminationCost(s, p);
        UI.modal('Terminate the contract',
          '<div class="note">' + UI.esc(KP.fillPro('The buyout: ' + cost + ' — the remaining years plus what {pos} name is worth. {She} leaves the company entirely, today. The dorm learns something about this building that it will not unlearn. This cannot be undone.', p)) + '</div>',
          '<button class="btn danger" data-action="terminate-confirm" data-id="' + p.id + '" style="flex:1">Terminate · ' + cost + '</button>' +
          '<button class="btn" data-action="close-modal" style="flex:1">Keep the contract</button>');
        break;
      }
      case 'terminate-confirm': {
        const r = KP.terminateContract(s, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save(); UI.toast(r.note.slice(0, 120)); App.render();
        break;
      }
      case 'pitch-mandate': {
        UI.modal('The pitch upstairs',
          '<div class="note">You get the room for ten minutes. ' + UI.esc(s.executive.name) +
          ' will say yes for reasons and no for reasons — the trust ledger, the trainee floor, the books. Either answer closes the boardroom calendar for ' +
          KP.C.MANDATE.pitchCooldown + ' weeks.</div>',
          '<button class="btn primary" data-action="pitch-confirm" data-kind="group" data-gender="f" style="flex:1">A girl group</button>' +
          '<button class="btn primary" data-action="pitch-confirm" data-kind="group" data-gender="m" style="flex:1">A boy group</button>' +
          '<button class="btn primary" data-action="pitch-confirm" data-kind="solo" style="flex:1">A solo act</button>' +
          '<button class="btn" data-action="close-modal" style="flex:1">Not this week</button>');
        break;
      }
      case 'pitch-confirm': {
        const r = KP.pitchMandate(s, { kind: t.dataset.kind, gender: t.dataset.gender || null });
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); App.save(); App.render(); break; }
        App.save();
        UI.toast('Greenlit. The window is open — the rest is yours.');
        App.render();
        break;
      }
      case 'disband-group': {
        const g = KP.groupById(s, t.dataset.id);
        if (!g) break;
        // the last bow (v0.11.11, §102): a debuted act ends through one of
        // three doors; a project is still dissolved in one line
        if (g.debuted) {
          const read = KP.endingDoors(s, g.id);
          if (!read.ok) { UI.toast(read.reason, true); break; }
          UI.modal('How ' + g.name + ' ends', UI.endingSheet(s, g, read),
            '<button class="btn" data-action="close-modal" style="flex:1">Not yet</button>');
          break;
        }
        const selling = g.debuted && (g.popularity || 0) >= KP.C.DISBAND.sellingPop;
        UI.modal(g.debuted ? 'Conclude team activities' : 'Dissolve the project',
          '<div class="note">' + (g.debuted
            ? 'The statement goes out today: ' + UI.esc(g.name) + ' ends. The members stay with the company — contracts, solo careers, and second jobs all continue — but the group, its calendar, and everything scheduled end here. The catalog stays on the record.' +
              (selling ? ' <b>They still sell.</b> The board will read this as instability, and price it.' : '')
            : 'The ' + UI.esc(g.name) + ' project ends before the stage. The trainees return to the practice room, and the next lineup can begin.') +
          ' This cannot be undone.</div>',
          '<button class="btn danger" data-action="disband-confirm" data-id="' + g.id + '" style="flex:1">' +
            (g.debuted ? 'End it' : 'Dissolve it') + '</button>' +
          '<button class="btn" data-action="close-modal" style="flex:1">Keep going</button>');
        break;
      }
      case 'ending-door': {
        const r = KP.endGroup(s, t.dataset.id, t.dataset.how);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'disband-confirm': {
        const r = KP.disbandGroup(s, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'hiatus-confirm': {
        const r = KP.declareHiatus(s, t.dataset.id);
        UI.closeModal();
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'tour-scale': App.tourDraft.scale = t.dataset.scale; App.render(); break;
      case 'tour-pacing': App.tourDraft.pacing = t.dataset.pacing; App.render(); break;
      case 'tour-setlist': App.tourDraft.setlist = t.dataset.setlist; App.render(); break;
      case 'tour-leg': {
        const td = App.tourDraft, leg = t.dataset.leg;
        if (td.legs.includes(leg)) td.legs = td.legs.filter(x => x !== leg);
        else if (td.legs.length < KP.C.TOUR.maxLegs) td.legs.push(leg);
        else UI.toast('A tour is at most ' + KP.C.TOUR.maxLegs + ' legs. They are humans, not cargo.', true);
        App.render();
        break;
      }
      case 'tour-book': {
        const g = KP.UI.studioGroup(s);
        const td = App.tourDraft;
        const r = KP.planTour(s, { groupId: g.id, scale: td.scale, legs: td.legs,
          pacing: td.pacing, setlist: td.setlist });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.tourDraft = null;
        App.save();
        UI.toast('The tour is booked. The road starts now — advance the weeks.');
        App.render();
        break;
      }
      // the tracklist credits (v0.7.5): whose name goes on track 3
      case 'track-open': {
        App.trackDraft = { groupId: t.dataset.id, n: parseInt(t.dataset.n, 10), unit: [] };
        trackSheet(s);
        break;
      }
      case 'track-set-group': {
        const d = App.trackDraft;
        const r = KP.assignTrack(s, d.groupId, d.n, { type: 'group' });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        UI.closeModal(); App.trackDraft = null; App.save();
        UI.toast('The track goes back to the full group.');
        App.render();
        break;
      }
      case 'track-set-solo': {
        const d = App.trackDraft;
        const r = KP.assignTrack(s, d.groupId, d.n, { type: 'solo', memberId: t.dataset.mid });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        UI.closeModal(); App.trackDraft = null; App.save();
        if (r.note) UI.toast(r.note);
        App.render();
        break;
      }
      case 'track-unit-toggle': {
        const d = App.trackDraft;
        const i = d.unit.indexOf(t.dataset.mid);
        if (i >= 0) d.unit.splice(i, 1);
        else if (d.unit.length < KP.C.TRACKS.unitSize[1]) d.unit.push(t.dataset.mid);
        trackSheet(s);
        break;
      }
      case 'track-set-unit': {
        const d = App.trackDraft;
        const r = KP.assignTrack(s, d.groupId, d.n, { type: 'unit', memberIds: d.unit });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        UI.closeModal(); App.trackDraft = null; App.save();
        if (r.note) UI.toast(r.note);
        App.render();
        break;
      }
      case 'group-concept': {
        const r = KP.setGroupConcept(s, t.dataset.id, t.dataset.concept || null);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.note) UI.toast(r.note.slice(0, 120));
        App.render();
        break;
      }
      case 'clash-hold': case 'clash-slip': {
        const r = KP.respondClash(s, t.dataset.id, act === 'clash-hold' ? 'hold' : 'slip');
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast(r.note.text.slice(0, 120));
        App.render();
        break;
      }
      case 'open-dossier': App.dossierTab = 'profile'; push('dossier', t.dataset.id); break;
      case 'open-results': push('results', t.dataset.id); break;
      case 'open-grouppage': push('grouppage', t.dataset.id); break;
      case 'open-rivalact': push('rivalact', t.dataset.id); break;
      case 'open-company': push('company', 'company'); break;   // the company's own file (v0.11.29, §121)
      case 'studio-group': {
        App.studioGroupId = t.dataset.id;
        App.studioDraft.songId = null; App.studioDraft.conceptId = null; App.studioDraft.week = null;
        App.render();
        break;
      }

      case 'observe': {
        const r = KP.observeProspect(s, t.dataset.id);
        if (r.ok) { UI.toast('The staff took another look.'); App.save(); App.render(); }
        else UI.toast(r.reason, true);
        break;
      }
      case 'sign': {
        const p = s.people[t.dataset.id];
        const cost = KP.signCost(s, p);
        UI.modal('Sign ' + p.name.display + '?',
          '<div class="pad" style="font-size:.88rem;line-height:1.5;color:var(--ink-dim)">Contract cost <b style="color:var(--gold)">₩ ' + cost + '</b>. ' +
          (KP.signingsCapped(s)
            ? 'Signings remaining after this: ' + (s.signingsAllowed - s.signingsUsed - 1) + '.'
            : 'Budget after this: ₩ ' + (s.budget - cost) + '. The executive reads the books monthly.') +
          // the sheet says it before the pen does (v0.11.26, §117)
          (function () {
            const house = KP.truceAtRisk ? KP.truceAtRisk(s, p) : null;
            return house ? '<div class="sign-truce" style="margin-top:8px;color:var(--danger)">' + UI.esc(KP.fillPro('Signing {her} breaks the truce with ', p) + house.short) + '. It goes back on their books heavier than what the truce struck.</div>' : '';
          })() + '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Not yet</button>' +
          '<button class="btn primary" data-action="sign-confirm" data-id="' + p.id + '" style="flex:1">' + KP.fillPro('Sign {her}', p) + '</button>');
        break;
      }
      case 'protect-life': {
        const p = s.people[t.dataset.id];
        KP.setProtectedLife(s, p.id, !p.flags.protectedLife);
        UI.toast(p.flags.protectedLife ? 'Cover schedules and decoy vans — quiet, on retainer.' : 'Protection stood down.');
        App.save(); App.render();
        break;
      }
      case 'fund-audition': {
        const r = KP.fundAudition(s, t.dataset.id);
        if (r.ok) { UI.toast(r.minted + ' callbacks made the tape — files on the board.'); App.save(); App.render(); }
        else UI.toast(r.reason, true);
        break;
      }
      case 'street-cast': {
        const r = KP.streetCast(s);
        UI.toast(r.ok ? 'The scouts hit the districts.' : r.reason, !r.ok);
        if (r.ok) { App.save(); App.render(); }
        break;
      }
      case 'open-call': {
        const r = KP.holdOpenCall(s);
        UI.toast(r.ok ? 'The open call is booked — callbacks are on the board.' : r.reason, !r.ok);
        if (r.ok) { App.save(); App.render(); }
        break;
      }
      case 'pick-door': {
        App._door = t.dataset.door;   // the three doors (v0.9.28)
        App.render();
        break;
      }
      case 'launch-solo': {
        const p = s.people[t.dataset.id];
        // the copy matches the engine (v0.11.5, §96 wiring): the career opens
        // IN-HOUSE — her seat stays, her own calendar runs beside the group's
        const gSolo = KP.groupOf(s, p.id);
        UI.modal('Open ' + p.name.display + '’s solo career — in-house?',
          '<div class="pad" style="font-size:.88rem;line-height:1.5;color:var(--ink-dim)">' + KP.fillPro('{She} keeps {pos} seat in ' + (gSolo ? gSolo.name : 'the lineup') + ' — nobody leaves. The career opens inside the company: {pos} own calendar beside the group’s, {pos} own records on the solo studio, announced together and photographed as a family. The door opens because the company opened it, and {she} never forgets which kind of company does that.', p) + '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Not yet</button>' +
          '<button class="btn primary" data-action="launch-solo-confirm" data-id="' + p.id + '" style="flex:1">Launch</button>');
        break;
      }
      case 'launch-solo-confirm': {
        const r = KP.launchSoloCareer(s, t.dataset.id);
        UI.closeModal();
        if (r.ok) { UI.toast('The career launches — announced as a family.'); App.save(); App.view = null; App.stack.length = 0; App.render(); }
        else UI.toast(r.reason, true);
        break;
      }
      case 'plan-unit': {
        const g = KP.groupById(s, t.dataset.id);
        if (!g) break;
        const rows = g.members.map(id => {
          const m = s.people[id];
          return '<label style="display:flex;gap:8px;align-items:center;padding:6px 0;font-size:.85rem">' +
            '<input type="checkbox" class="unit-pick" value="' + id + '"> ' + UI.esc(KP.displayName(m)) + '</label>';
        }).join('');
        UI.modal('The unit — pick ' + KP.C.PORTFOLIO.UNIT.minSize + ' or ' + KP.C.PORTFOLIO.UNIT.maxSize,
          '<div class="pad">' + rows + '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Not now</button>' +
          '<button class="btn primary" data-action="unit-confirm" data-id="' + g.id + '" style="flex:1">Book the era</button>');
        break;
      }
      case 'unit-confirm': {
        const picks = Array.from(document.querySelectorAll('.unit-pick:checked')).map(el => el.value);
        const r = KP.planUnitEra(s, t.dataset.id, picks, null);
        UI.closeModal();
        if (r.ok) { UI.toast(r.unitName + ' — “' + r.title + '” is out. ' + KP.receptionWord(r.reception) + '.'); App.save(); App.render(); }
        else UI.toast(r.reason, true);
        break;
      }
      case 'solo-era': {
        const r = KP.planSoloEra(s, t.dataset.id, { format: t.dataset.format });
        if (r.ok) { UI.toast('The era is on the calendar — ' + KP.weekLabel(r.scheduledWeek).text + '. The direction meeting is on the Desk.'); App.save(); App.render(); }
        else UI.toast(r.reason, true);
        break;
      }
      case 'sign-confirm': {
        const r = KP.signProspect(s, t.dataset.id);
        UI.closeModal();
        if (r.ok) { UI.toast(s.people[t.dataset.id].name.display + ' is ours.'); App.save(); App.view = null; App.stack.length = 0; App.render(); }
        else if (r.counter) {
          // the table (v0.9.38): she counters — the terms are the terms
          const p2 = s.people[t.dataset.id];
          const K = r.counter;
          const priceLine = K.kind === 'bonus' ? 'Bonus on top: ₩ ' + K.price + '.'
            : K.kind === 'training' ? 'Facility guarantee, up front: ₩ ' + K.price + '.'
            : 'No extra money — a debut date in writing, with teeth.';
          UI.modal('The table · ' + p2.name.display,
            '<div class="pad" style="font-size:.88rem;line-height:1.55;color:var(--ink-dim)">' +
            UI.esc(K.text) + '<div style="margin-top:8px;color:var(--gold)">' + priceLine + '</div></div>',
            '<button class="btn" data-action="close-modal" style="flex:1">Walk away</button>' +
            '<button class="btn primary" data-action="sign-terms" data-id="' + p2.id + '" style="flex:1">Sign the terms</button>');
          App.save();
        }
        else UI.toast(r.reason, true);
        break;
      }
      case 'sign-terms': {
        const r = KP.signProspect(s, t.dataset.id, { answer: 'accept' });
        UI.closeModal();
        if (r.ok) { UI.toast(s.people[t.dataset.id].name.display + ' signs — on those terms, in writing.'); App.save(); App.view = null; App.stack.length = 0; App.render(); }
        else UI.toast(r.reason, true);
        break;
      }

      case 'open-roles': {
        const g = KP.groupById(s, t.dataset.id);
        if (!g) break;
        const members = g.members.map(id => s.people[id]);
        const rows = [['leader', 'Leader'], ['center', 'Center'], ['mainVocal', 'Main Vocal'],
          ['mainDancer', 'Main Dancer'], ['mainRapper', 'Main Rapper']].map(([key, label]) =>
          '<div class="role-row"><span class="r-label">' + label + '</span>' +
          '<select id="roles-edit-' + key + '">' +
          members.map(m => '<option value="' + m.id + '"' + (g.roles[key] === m.id ? ' selected' : '') + '>' +
            UI.esc(KP.displayName(m)) + '</option>').join('') +
          '</select></div>').join('');
        UI.modal('Roles · ' + g.name,
          rows +
          (g.debuted
            ? '<div class="pad" style="margin-top:12px;font-size:.78rem;color:var(--magenta)">They have debuted. A center change is public — the fans will have a verdict, and the member who loses the spot will feel it either way.</div>'
            : '<div class="pad" style="margin-top:12px;font-size:.78rem;color:var(--ink-dim)">Before a debut, the room adjusts quietly.</div>'),
          '<button class="btn" data-action="close-modal" style="flex:1">Cancel</button>' +
          '<button class="btn primary" data-action="roles-save" data-id="' + g.id + '" style="flex:1">Apply</button>');
        break;
      }
      case 'roles-save': {
        const roles = {};
        ['leader', 'center', 'mainVocal', 'mainDancer', 'mainRapper'].forEach(key => {
          const el = document.getElementById('roles-edit-' + key);
          if (el) roles[key] = el.value;
        });
        const r = KP.setGroupRoles(s, t.dataset.id, roles);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.closeModal();
        if (r.notes.length) {
          UI.modal('The change lands',
            r.notes.map(n => '<div class="note' + (n.urgent ? ' urgent' : '') + '">' + UI.esc(n.text) +
              '<span class="n-who">— community & PR digest</span></div>').join(''),
            '<button class="btn primary" data-action="close-modal" style="flex:1">Noted</button>');
        } else {
          UI.toast('Roles updated.');
        }
        App.render();
        break;
      }

      case 'open-stagename': {
        const p = s.people[t.dataset.id];
        const sugg = KP.suggestStageNames(s, p);
        UI.modal('A name for the lights',
          '<div class="pad" style="font-size:.82rem;color:var(--ink-dim);margin-bottom:10px">' +
          UI.esc(p.name.display) + ' signs the fan cards with whatever we choose here. Pick well.</div>' +
          '<div class="pad"><input class="nc-input" id="stagename-input" maxlength="14" placeholder="Stage name" value="' + UI.esc(p.name.stage || '') + '"></div>' +
          '<div class="pad" style="display:flex;gap:7px;flex-wrap:wrap">' +
          sugg.map(n => '<button class="chip" data-action="stagename-pick" data-name="' + UI.esc(n) + '">' + UI.esc(n) + '</button>').join('') +
          '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">Cancel</button>' +
          '<button class="btn primary" data-action="stagename-save" data-id="' + p.id + '" style="flex:1">Set the name</button>');
        break;
      }
      case 'stagename-pick': {
        const input = document.getElementById('stagename-input');
        if (input) input.value = t.dataset.name;
        break;
      }
      case 'stagename-save': {
        const input = document.getElementById('stagename-input');
        const r = KP.setStageName(s, t.dataset.id, input ? input.value : '');
        if (!r.ok) { UI.toast(r.reason, true); break; }
        UI.closeModal();
        App.save();
        UI.toast('From now on, the lights say ' + s.people[t.dataset.id].name.stage + '.');
        App.render();
        break;
      }

      // the pair (v0.10.40, §88 D): the mentorship, the writing room, the seating chart, the rivalry framed
      case 'pair-mentor': case 'pair-writers': case 'pair-seat': case 'pair-rival': case 'pair-unpair': {
        const act = t.dataset.action;
        const r = act === 'pair-mentor' ? KP.assignMentor(s, t.dataset.id, t.dataset.a, t.dataset.b)
          : act === 'pair-writers' ? KP.pairWriters(s, t.dataset.id, t.dataset.a, t.dataset.b)
          : act === 'pair-seat' ? KP.seatApart(s, t.dataset.id, t.dataset.a, t.dataset.b)
          : act === 'pair-rival' ? KP.rivalryStance(s, t.dataset.id, t.dataset.a, t.dataset.b, t.dataset.stance)
          : KP.unpairWriters(s, t.dataset.id);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.note) UI.toast(r.note.slice(0, 160));
        App.render();
        break;
      }
      case 'mediate': {
        const r = KP.mediatePair(s, t.dataset.a, t.dataset.b);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.modal('The sit-down',
          '<div class="note" style="margin-top:4px">' + UI.esc(r.text) +
          '<span class="n-who">— staff, afterwards</span></div>',
          '<button class="btn primary" data-action="close-modal" style="flex:1">Noted</button>');
        App.render();
        break;
      }

      case 'release': {
        const p = s.people[t.dataset.id];
        const rels = s.relationships || {};
        const close = s.roster.filter(oid => oid !== p.id).map(oid => s.people[oid])
          .filter(o => { const r = rels[KP.pairKey(p, o)]; return r && r.state === 'close'; });
        UI.modal('Release ' + KP.displayName(p) + '?',
          '<div class="pad" style="font-size:.88rem;line-height:1.55;color:var(--ink-dim)">' + KP.fillPro('{Pos} contract ends, {she} leaves the building, and the decision is yours to own. Signings spent on {her} are not refunded.', p) +
          (close.length ? '<br><br>' + close.map(o => UI.esc(KP.publicGiven(o))).join(' and ') + ' will take it hard.' : '') + '</div>',
          '<button class="btn" data-action="close-modal" style="flex:1">' + KP.fillPro('Keep {her}', p) + '</button>' +
          '<button class="btn danger" data-action="release-confirm" data-id="' + p.id + '" style="flex:1">' + KP.fillPro('Release {her}', p) + '</button>');
        break;
      }
      case 'release-confirm': {
        const p = s.people[t.dataset.id];
        const r = KP.releaseTrainee(s, t.dataset.id);
        UI.closeModal();
        if (r.ok) {
          App.save();
          App.view = null; App.stack.length = 0; App.tab = 'talent';
          UI.toast(KP.displayName(p) + ' has left the building.');
          App.render();
        } else UI.toast(r.reason, true);
        break;
      }

      // the closing slot (v0.11.14, §105): one pick a month, on the Training tab
      case 'set-slot': {
        const r = KP.setShowcaseSlot(s, t.dataset.id || null);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        App.render();
        break;
      }
      case 'toggle-focus': {
        const p = s.people[t.dataset.id];
        const d = t.dataset.domain;
        let focus = (p.training.focus || []).slice();
        if (focus.includes(d)) focus = focus.filter(x => x !== d);
        else { focus.push(d); if (focus.length > 2) focus.shift(); }
        const r = KP.setTraining(s, p.id, focus, p.training.intensity);
        if (!r.ok) UI.toast(r.reason, true);
        App.save(); App.render();
        break;
      }
      case 'set-intensity': {
        const p = s.people[t.dataset.id];
        const r = KP.setTraining(s, p.id, p.training.focus, t.dataset.intensity);
        if (!r.ok) UI.toast(r.reason, true);
        App.save(); App.render();
        break;
      }

      case 'open-builder': {
        App.builderDraft = { members: [], roles: {}, name: null, seeking: [],
          nameOptions: KP.suggestGroupNames(s,
            new KP.Rng([s.seed, 'builder-names', s.week, s.nextGroupId].join('|'))) };
        // an open project walks in with its locked members already selected
        if (s.project) {
          App.builderDraft.members = s.project.locked.slice();
          App.builderDraft.seeking = s.project.seeking.slice();
        }
        App.builderDraft.name = App.builderDraft.nameOptions[0];
        push('builder');
        break;
      }
      case 'builder-seeking': {
        const d = App.builderDraft;
        const dom = t.dataset.domain;
        d.seeking = d.seeking || [];
        if (d.seeking.includes(dom)) d.seeking = d.seeking.filter(x => x !== dom);
        else if (d.seeking.length < KP.C.PROJECT.maxSeeking) d.seeking.push(dom);
        App.render();
        break;
      }
      case 'open-project': {
        const d = App.builderDraft;
        const r = KP.openProject(s, d.members, d.seeking);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        App.view = null; App.stack.length = 0; App.tab = 'groups';
        UI.toast('The project is open. The building will know by morning.');
        App.render();
        break;
      }
      case 'cancel-project': {
        const r = KP.cancelProject(s);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        UI.toast('Project shelved.' + (r.disappointed ? ' ' + r.disappointed + ' hopefuls heard.' : ''));
        App.render();
        break;
      }
      case 'builder-toggle': {
        const d = App.builderDraft;
        const id = t.dataset.id;
        if (d.members.includes(id)) {
          d.members = d.members.filter(x => x !== id);
          Object.keys(d.roles).forEach(r => { if (d.roles[r] === id) delete d.roles[r]; });
        } else if (d.members.length < KP.C.GROUP.maxMembers) d.members.push(id);
        else UI.toast('The directive caps the lineup at ' + KP.C.GROUP.maxMembers + '.', true);
        App.render();
        break;
      }
      case 'builder-name': App.builderDraft.name = t.dataset.name; App.builderDraft.customName = ''; App.render(); break;
      case 'builder-propose-solo': {
        const soloist = s.people[t.dataset.id];
        let actName = KP.displayName(soloist);
        if (KP.groups(s).some(g => g.name.toLowerCase() === actName.toLowerCase())) actName += ' (solo)';
        const r = KP.proposeGroup(s, actName, [soloist.id], {});
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        App.view = null; App.stack.length = 0; App.tab = 'groups';
        UI.modal('The executive reviews the solo',
          r.review.map(line => '<div class="note">' + UI.esc(line) +
            '<span class="n-who">— ' + UI.esc(s.executive.name) + '</span></div>').join('') + postedNote(r),
          '<button class="btn primary" data-action="close-modal" style="flex:1">Understood</button>');
        App.render();
        break;
      }
      case 'builder-propose': {
        const d = App.builderDraft;
        const typed = (document.getElementById('builder-name-input') || {}).value || '';
        const finalName = typed.trim() || d.name;
        const r = KP.proposeGroup(s, finalName, d.members, d.roles);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        App.view = null; App.stack.length = 0; App.tab = 'groups';
        UI.modal('The executive reviews the lineup',
          r.review.map(line => '<div class="note">' + UI.esc(line) +
            '<span class="n-who">— ' + UI.esc(s.executive.name) + '</span></div>').join('') + postedNote(r),
          '<button class="btn primary" data-action="close-modal" style="flex:1">Understood</button>');
        App.render();
        break;
      }

      case 'studio-song': {
        const d = App.studioDraft;
        d.songId = t.dataset.id;
        d.conceptId = null; d.week = null;
        App.render();
        // on a monitor the plan opens beside the demos (v0.12.3, §149): a pick made further down the list brings the
        // plan's top into view under the bar
        const plan = document.querySelector('.st-plan'), bar = document.getElementById('topbar');
        if (plan && bar) {
          const off = plan.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 12;
          if (off < 0) window.scrollTo(0, window.scrollY + off);
        }
        break;
      }
      case 'studio-concept': App.studioDraft.conceptId = t.dataset.id; App.render(); break;
      case 'studio-promo': App.studioDraft.promo = t.dataset.promo; App.render(); break;
      case 'press-versions': (App.studioDraft.pressing = App.studioDraft.pressing || {}).versions = parseInt(t.dataset.v, 10); App.render(); break;
      case 'press-pob': (App.studioDraft.pressing = App.studioDraft.pressing || {}).pob = t.dataset.pob; App.render(); break;
      case 'press-run': (App.studioDraft.pressing = App.studioDraft.pressing || {}).preset = t.dataset.preset; App.render(); break;
      case 'press-signs': (App.studioDraft.pressing = App.studioDraft.pressing || {}).signRounds = parseInt(t.dataset.r, 10); App.render(); break;
      case 'studio-format': App.studioDraft.format = t.dataset.format; App.studioDraft.week = null; App.render(); break;
      case 'studio-rollact': {
        const d = App.studioDraft;
        if (!d.rollout) break;
        const wk = d.rollout[parseInt(t.dataset.week, 10)];
        const a = t.dataset.act;
        if (wk.includes(a)) wk.splice(wk.indexOf(a), 1);
        else if (wk.length < KP.C.ROLLOUT.slotsPerWeek) wk.push(a);
        else UI.toast('Two bookings a week is the ceiling. They are humans, not content.', true);
        App.render();
        break;
      }
      case 'studio-week': App.studioDraft.week = parseInt(t.dataset.week, 10); App.render(); break;
      case 'studio-mv': App.studioDraft.mv = t.dataset.mv; App.render(); break;
      // the reissue's own sheet (v0.11.9, §100): one draft per group, the desk's build underneath
      case 'reissue-mv': {
        if (!App.reissueDraft || App.reissueDraft.groupId !== t.dataset.id) App.reissueDraft = { groupId: t.dataset.id };
        App.reissueDraft.mv = t.dataset.mv; App.render();
        break;
      }
      case 'reissue-signs': {
        if (!App.reissueDraft || App.reissueDraft.groupId !== t.dataset.id) App.reissueDraft = { groupId: t.dataset.id };
        App.reissueDraft.signRounds = parseInt(t.dataset.r, 10); App.render();
        break;
      }
      case 'studio-repackage': {
        const rg = KP.groupById(s, t.dataset.id);
        if (!rg) break;
        const build = UI.reissueBuildFor(s, rg);
        const r = KP.planRepackage(s, { groupId: rg.id, songId: t.dataset.song,
          mv: build.mv, signRounds: build.signRounds, by: 'desk' });
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.reissueDraft = null;
        // the engine wrote the letter (v0.11.5, §96 wiring); the toast is its first clause
        App.save(); UI.toast(r.note ? r.note.split(' — ')[0] + '.' : 'The era extends.'); App.render();
        break;
      }
      case 'found-label': {
        const nm = (App.labelName || '').trim();
        if (!nm) { UI.toast('Name the label first. It goes on a building.', true); break; }
        if (!App.foundArmed) {
          App.foundArmed = true;
          UI.toast('Tap again to sign. Everything you built stays behind — as the competition.', true);
          setTimeout(() => { App.foundArmed = false; }, 6000);
          break;
        }
        App.foundArmed = false;
        const r = KP.foundLabel(s, nm);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.labelName = '';
        App.save();
        UI.toast(nm + ' exists. War chest: ' + r.warChest + '. Eighteen months.');
        App.render();
        break;
      }
      case 'rename-track': {
        const val = (App.trackRenames || {})[t.dataset.n] || '';
        const r = KP.renameTrack(s, t.dataset.id, t.dataset.n, val);
        if (!r.ok) { UI.toast(r.reason, true); break; }
        if (App.trackRenames) delete App.trackRenames[t.dataset.n];
        App.save(); UI.toast('Renamed. The booklet will say so.'); App.render();
        break;
      }
      case 'mash-a': App.studioDraft.mashA = App.studioDraft.mashA === t.dataset.genre ? null : t.dataset.genre; App.render(); break;
      case 'mash-b': App.studioDraft.mashB = App.studioDraft.mashB === t.dataset.genre ? null : t.dataset.genre; App.render(); break;
      case 'studio-project': {
        const d = App.studioDraft;
        d.soloProject = !d.soloProject;
        if (d.soloProject) d.format = 'mini';
        App.render();
        break;
      }
      case 'studio-lock': {
        const d = App.studioDraft;
        const total = d.alloc.vocals + d.alloc.dance + d.alloc.rap + d.alloc.media;
        if (total !== 100) { UI.toast('Allocation totals ' + total + '% — make it 100.', true); break; }
        const sg = UI.studioGroup(s);
        const sel = (sg.demos || []).find(x => x.id === d.songId);
        // the company names the record (v0.8.4): a typed title replaces
        // the producers' working title before the lock
        if ((d.customTitle || '').trim()) {
          const rn = KP.renameDemo(s, sg.id, d.songId, d.customTitle);
          if (!rn.ok) { UI.toast(rn.reason, true); break; }
          d.customTitle = '';
        }
        // genre-bending (v0.9.6): both mash slots picked → the gamble rides
        const mash = (d.mashA && d.mashB && d.mashA !== d.mashB) ? [d.mashA, d.mashB] : null;
        const plan = { groupId: sg.id, songId: d.songId, conceptId: d.conceptId || sel.conceptId,
          promo: d.promo, week: d.week, alloc: d.alloc, format: d.format, rollout: d.rollout, mash,
          mv: d.mv || 'standard', pressing: d.pressing || null };
        // the solo project (v0.10.24): the same lock, the project's doctrine
        const r = d.soloProject
          ? KP.planSoloProject(s, Object.assign({}, plan, { titleMemberId: d.projectTitleId }))
          : KP.planDebut(s, plan);
        if (r.ok) d.soloProject = false;
        if (!r.ok) { UI.toast(r.reason, true); break; }
        App.save();
        if (r.warning) {
          UI.modal('Locked — with a note from staff',
            '<div class="note urgent" style="margin-top:4px">' + UI.esc(r.warning) +
            '<span class="n-who">— management, quietly</span></div>',
            '<button class="btn primary" data-action="close-modal" style="flex:1">Understood</button>');
        } else {
          UI.toast('Locked. ' + KP.weekLabel(d.week).text + '. No going back.');
        }
        App.render();
        break;
      }
    }
  });

  // selects: builder role picks must actually stick (v0.3.3 bug fix —
  // there was no change handler, so re-renders reverted to staff picks)
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.action === 'builder-role' && App.builderDraft) {
      App.builderDraft.roles[t.dataset.role] = t.value;
    }
    if (t.dataset && t.dataset.action === 'studio-project-title' && App.studioDraft) {
      App.studioDraft.projectTitleId = t.value;
    }
  });

  // range inputs (rehearsal allocation)
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.action === 'studio-alloc') {
      App.studioDraft.alloc[t.dataset.key] = parseInt(t.value, 10);
      const row = t.closest('.alloc-row');
      row.querySelector('.a-val').textContent = t.value + '%';
      const a = App.studioDraft.alloc;
      const card = t.closest('.card');
      const totalEl = card && card.querySelector('div[style*="margin-top"]');
      if (totalEl) totalEl.textContent = 'Total ' + (a.vocals + a.dance + a.rap + a.media) + '% — must land on 100.';
    }
  });

  // ---- system sheet: saves ---------------------------------------------
  // the credit sheet (v0.7.5): a solo, a unit, or back to the group
  function trackSheet(s) {
    const d = App.trackDraft;
    const g = KP.groupById(s, d.groupId);
    if (!g || !g.prep || !g.prep.tracks) { UI.closeModal(); return; }
    const tr = g.prep.tracks.find(x => x.n === d.n);
    if (!tr) { UI.closeModal(); return; }
    const T = KP.C.TRACKS;
    const credited = {};
    g.prep.tracks.forEach(x => {
      if (x.n !== tr.n && x.credit) (x.credit.memberIds || [x.credit.memberId]).forEach(id => { credited[id] = true; });
    });
    const members = g.members.map(id => s.people[id]).filter(Boolean);
    const unitOk = d.unit.length >= T.unitSize[0] && d.unit.length <= T.unitSize[1] && d.unit.length < members.length;
    UI.modal('Track ' + tr.n + ' · “' + UI.esc(tr.title) + '”',
      '<div class="pad" style="font-size:.82rem;color:var(--ink-dim);margin-bottom:10px">Whose name goes on this one? The fans will have opinions either way. One special credit per member per record.</div>' +
      '<div class="pad"><button class="btn" style="width:100%" data-action="track-set-group">Full group' + (tr.credit ? ' (clear the credit)' : '') + '</button></div>' +
      '<div class="pad kicker" style="margin-top:8px">A solo</div>' +
      '<div class="pad" style="display:flex;gap:7px;flex-wrap:wrap">' +
      members.map(p => '<button class="chip' + (credited[p.id] ? '' : ' cool') + '"' +
        (credited[p.id] ? ' disabled style="opacity:.4"' : ' data-action="track-set-solo" data-mid="' + p.id + '"') + '>' +
        UI.esc(KP.publicGiven(p)) + (credited[p.id] ? ' · credited' : '') + '</button>').join('') +
      '</div>' +
      (members.length >= T.minMembersForUnits
        ? '<div class="pad kicker" style="margin-top:8px">A unit · pick ' + T.unitSize[0] + '–' + T.unitSize[1] + '</div>' +
          '<div class="pad" style="display:flex;gap:7px;flex-wrap:wrap">' +
          members.map(p => '<button class="chip' + (d.unit.includes(p.id) ? ' hot' : '') + '"' +
            (credited[p.id] ? ' disabled style="opacity:.4"' : ' data-action="track-unit-toggle" data-mid="' + p.id + '"') + '>' +
            UI.esc(KP.publicGiven(p)) + '</button>').join('') +
          '</div>'
        : ''),
      '<button class="btn" data-action="close-modal" style="flex:1">Close</button>' +
      (members.length >= T.minMembersForUnits
        ? '<button class="btn primary" data-action="track-set-unit" style="flex:1"' + (unitOk ? '' : ' disabled') + '>Set the unit</button>'
        : ''));
  }

  function systemSheet() {
    const s = App.state;
    const slots = [];
    for (let i = 1; i <= KP.C.SAVE_SLOTS; i++) {
      const meta = KP.saveMeta(i);
      slots.push('<div class="mail"><span class="m-tag">Slot ' + i + '</span>' +
        '<div style="flex:1">' + (meta ? UI.esc(meta.label) + ' · v' + UI.esc(meta.version) : '<span style="color:var(--ink-faint)">empty</span>') + '</div>' +
        '<button class="btn small" data-action="save-slot" data-slot="' + i + '">Save</button>' +
        (meta ? '<button class="btn small" data-action="load-slot" data-slot="' + i + '">Load</button>' : '') +
        '</div>');
    }
    UI.modal('System',
      '<div class="pad" style="font-size:.78rem;color:var(--ink-dim);margin-bottom:8px">Autosaves every week advance. v' + KP.C.VERSION +
      ' · save ' + KP.saveSizeKB(s) + ' KB · ' +
      // the desktop app keeps its saves as files (v0.12.1, §147); a browser keeps them in its own storage
      (KP.store.kind() === 'file'
        ? 'saved as files on this computer</div>' +
          '<div class="pad saves-where" style="font-size:.72rem;color:var(--ink-faint);margin-bottom:8px;overflow-wrap:anywhere">' + UI.esc(KP.store.where() || '') + '</div>'
        : 'storage <span id="storage-status">…</span></div>') +
      slots.join('') +
      '<div class="pad" style="margin-top:14px;display:flex;gap:8px">' +
      '<button class="btn small" data-action="export-save">Export save</button>' +
      (KP.store.kind() === 'file' ? '<button class="btn small" data-action="open-saves">Open the saves folder</button>' : '') +
      '<button class="btn danger small" data-action="abandon">Abandon career</button></div>',
      '<button class="btn primary" data-action="close-modal" style="flex:1">Close</button>');
    if (KP.store.kind() === 'browser' && typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persisted) {
      navigator.storage.persisted().then(p => {
        const el = document.getElementById('storage-status');
        if (el) el.textContent = p ? 'protected' : 'best-effort';
      }).catch(() => {});
    }
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'save-slot') {
      const ok = KP.saveLocal(App.state, t.dataset.slot);
      UI.toast(ok ? 'Saved to slot ' + t.dataset.slot + '.'
        : KP.store.kind() === 'file' ? 'Slot save failed — the save file could not be written. Export instead.'
        : 'Slot save failed — storage is full. Export instead.', !ok);
      systemSheet();
    }
    if (t.dataset.action === 'load-slot') {
      let st = null;
      try { st = KP.loadLocal(t.dataset.slot); }
      catch (e) { UI.toast('That slot could not be read: ' + (e && e.message ? e.message : e), true); return; }
      if (st) {
        const v = KP.validateState ? KP.validateState(st) : [];
        App.state = st; App.resetDrafts(); App.save(); UI.closeModal(); go('desk');
        UI.toast(v.length ? 'Loaded with a warning: ' + v[0] : 'Loaded.', !!v.length);
      }
    }
    if (t.dataset.action === 'abandon') {
      UI.modal('Abandon this career?',
        '<div class="pad" style="font-size:.88rem;color:var(--ink-dim)">The autosave is erased. Slots stay.</div>',
        '<button class="btn" data-action="close-modal" style="flex:1">Stay</button>' +
        '<button class="btn danger" data-action="abandon-confirm" style="flex:1">Walk out</button>');
    }
    if (t.dataset.action === 'abandon-confirm') {
      KP.clearAuto();
      App.state = null; App.view = null; App.stack.length = 0; App.mode = 'title';
      UI.closeModal(); App.render();
    }
    // export (v0.5.1): the career as a file or a clipboard string
    if (t.dataset.action === 'export-save') {
      const json = KP.serialize(App.state);
      UI.modal('Export career',
        '<div class="pad" style="font-size:.8rem;color:var(--ink-dim);margin-bottom:8px">' +
        KP.weekLabel(App.state.week).text + ' · v' + KP.C.VERSION + ' · ' + KP.saveSizeKB(App.state) + ' KB. ' +
        'Keep a copy anywhere safe — it re-imports from the title screen.</div>' +
        '<div class="pad"><textarea class="nc-input" id="export-text" rows="5" readonly style="width:100%;font-size:.66rem;font-family:monospace">' +
        UI.esc(json) + '</textarea></div>',
        '<button class="btn" data-action="export-copy" style="flex:1">Copy</button>' +
        '<button class="btn" data-action="export-download" style="flex:1">Download</button>' +
        '<button class="btn primary" data-action="close-modal" style="flex:1">Done</button>');
    }
    if (t.dataset.action === 'open-saves') {
      if (window.kpDesktop && window.kpDesktop.openSaves) window.kpDesktop.openSaves();
    }
    if (t.dataset.action === 'export-copy') {
      const ta = document.getElementById('export-text');
      if (!ta) return;
      const done = () => UI.toast('Copied. Keep it somewhere safe.');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value).then(done).catch(() => { ta.select(); document.execCommand('copy'); done(); });
      } else { ta.select(); document.execCommand('copy'); done(); }
    }
    if (t.dataset.action === 'export-download') {
      const blob = new Blob([KP.serialize(App.state)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kpam-save-w' + App.state.week + '-v' + KP.C.VERSION + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      UI.toast('Save downloaded.');
    }
  });

  // import file picker feeds the paste box (v0.5.1)
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.id === 'import-file' && t.files && t.files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        const ta = document.getElementById('import-text');
        if (ta) ta.value = String(reader.result || '');
      };
      reader.readAsText(t.files[0]);
    }
  });

  // ---- the keys (v0.12.0, §146) -------------------------------------------
  // 1 to 5 open the sections, Space advances the week, Escape closes a dialog or goes back. Nothing is read while a
  // name is being typed, and Space advances once for each press: a key held down does not run the weeks
  App.onKey = function (e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = e.target || {};
    const tag = String(tg.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || !!tg.isContentEditable;
    const dialog = !!document.querySelector('#modal-root .modal-scrim');
    if (e.key === 'Escape') {
      if (dialog) { UI.closeModal(); e.preventDefault(); }
      else if (App.mode === 'game' && App.view && !typing) { back(); e.preventDefault(); }
      return;
    }
    if (typing || dialog || App.mode !== 'game' || !App.state) return;
    if (/^[1-5]$/.test(e.key)) { go(App.SECTIONS[Number(e.key) - 1]); e.preventDefault(); return; }
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      const b = document.getElementById('advance-btn');
      if (!e.repeat && b && !b.hidden) advance();
    }
  };
  document.addEventListener('keydown', e => App.onKey(e));

  // ---- boot ------------------------------------------------------------
  window.addEventListener('load', () => {
    // the desktop app needs no service worker and no browser storage: its files are its own (v0.12.1, §147)
    const desktop = KP.store.kind() === 'file';
    if (!desktop && 'serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    // ask the browser to protect our storage from eviction (v0.5.1)
    if (!desktop && navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
    // the splash leaves whatever the title does (audit v0.11.3: a corrupt
    // save meta threw before this timer was set and the splash never left)
    setTimeout(() => {
      const sp = document.getElementById('splash');
      if (!sp) return;
      sp.classList.add('gone');
      setTimeout(() => sp.remove(), 500);
    }, 900);
    App.mode = 'title';
    try { App.render(); } catch (e) { console.error(e); UI.toast('The title could not render: ' + (e && e.message ? e.message : e), true); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
