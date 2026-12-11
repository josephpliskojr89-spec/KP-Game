/* Talent tab: roster + scouting board, and the dossier push-view —
   a confidential file crossed with an artist profile. Blurbs carry the
   evaluation; numbers stay in the engine. */
(function (root) {
  'use strict';
  const KP = root.KP = root.KP || {};
  const UI = KP.UI;

  UI.renderTalent = function (state, sub) {
    sub = sub || 'roster';
    const html = [];
    // the pages of Talent are in the sidebar (v0.12.0, §146), with the roster's and the board's counts
    if (sub === 'roster') {
      html.push(radarCard(state));   // on the radar (from Today since v0.10.41, §89 D15)
      if (state.roster.length) html.push(rosterTable(state));
      else html.push('<div class="card">No trainees. That is a problem money can fix.</div>');
      html.push(UI.alumniList(state));   // the open files (v0.11.10, §101)
    } else if (sub === 'training') {
      html.push(renderTrainingPage(state));
    } else {
      // on a monitor the board stands in two columns (v0.12.2, §148): who is on it at the left, and the desk's
      // reach at the right: the network, the auditions and the schools
      const side = [];
      html.push('<div class="pad" style="margin:10px 0 2px;font-size:.74rem;color:var(--ink-dim)">' +
        'A targeted look costs ' + KP.C.SCOUT.observeCost + ' — one trip, a real read, the question marks come off. Reports date: the academies keep training. Signing costs rise when rivals circle.</div>');
      // the network (v0.9.35): the board is what your reach can see
      {
        const net = KP.networkRead(state);
        const scd = state.week - (state.streetCastWeek || -999) < KP.C.NETWORK.STREET.cooldownWeeks;
        const ccd = state.week - (state.openCallWeek || -999) < KP.C.NETWORK.CALL.cooldownWeeks;
        side.push('<div class="kicker">The network</div>');
        side.push('<div class="card" style="padding:12px">' +
          '<div style="font-size:.74rem;color:var(--ink-dim);margin-bottom:8px">The network: ' + UI.esc(KP.networkWord(net)) +
          '. Applications and referrals arrive on their own — and they are YOURS alone. The public landscape (washouts, season finalists, the viral kids) is every desk’s to fight over.</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn small"' + (scd ? ' disabled style="opacity:.4"' : '') + ' data-action="street-cast">Street casting · ' + KP.C.NETWORK.STREET.cost + '</button>' +
          '<button class="btn small"' + (ccd ? ' disabled style="opacity:.4"' : '') + ' data-action="open-call">Open call · ' + KP.C.NETWORK.CALL.cost + '</button>' +
          '</div></div>');
      }
      state.prospects.map(id => state.people[id])
        .sort((a, b) => KP.rivalHeat(state, b.id).max - KP.rivalHeat(state, a.id).max)
        .forEach(p => html.push(prospectRow(state, p)));
      if (!state.prospects.length) html.push('<div class="card">The board is empty — the talent is all out there, waiting to be uncovered. Applications find a name, referrals find a friend, the public landscape finds everyone at once, and shoe leather finds the rest.</div>');
      // the world's auditions (v0.9.29): fund a circuit, mint a class
      side.push('<div class="kicker">Global auditions</div>');
      side.push('<div class="card"><div style="font-size:.78rem;color:var(--ink-dim);margin-bottom:8px">Fund an audition tour — ' +
        KP.C.TONGUE.AUDITION.cost + ' per circuit, annual per region. Higher ceilings, harder reads: prospects arrive with a home region and a native language on the file.</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        KP.C.REGIONS.map(r => {
          const cool = state.auditionCooldowns && state.week - (state.auditionCooldowns[r.id] || -999) < KP.C.TONGUE.AUDITION.cooldownWeeks;
          return '<button class="btn small' + (cool ? ' ghost" disabled style="opacity:.4;border:1px solid var(--line)' : '') + '" data-action="fund-audition" data-id="' + r.id + '">' + UI.esc(r.label) + '</button>';
        }).join('') + '</div></div>');
      side.push(renderSchools(state));
      return '<div class="desk-cols"><div class="desk-main">' + html.join('') + '</div><aside class="desk-side">' + side.join('') + '</aside></div>';
    }
    return html.join('');
  };

  // ---- the alumni (v0.11.10, §101): every artist whose contract ended here.
  // The file "stays open forever" and no list reached it. Newest goodbye first.
  UI.alumniList = function (state) {
    // (v0.11.12, §103) an alumna who signed across the street, debuted
    // there, or built a life outside the industry is still on this list:
    // the list is who was ours, and the line is where she is now
    const list = KP.alumniOf ? KP.alumniOf(state) : Object.values(state.people).filter(p => p.status === 'departed');
    if (!list.length) return '';
    return '<div class="kicker">Alumni · ' + list.length + '</div>' +
      list.map(p => {
        const last = (p.chapters || [])[(p.chapters || []).length - 1];
        const moved = !!(p.flags && (p.flags.across || p.flags.after)) || p.status !== 'departed';
        const where = moved && KP.whereNow ? KP.whereNow(state, p).replace(/^./, c => c.toUpperCase()) : (last ? KP.chapterLine(state, last) : 'Left the company');
        return '<div class="talent-row" data-action="open-dossier" data-id="' + p.id + '" style="opacity:.8">' + UI.portrait(p, 'md') +
          '<div class="t-body"><div class="t-name">' + UI.esc(KP.displayName(p)) + '</div>' +
          '<div class="t-sub">' + UI.esc(where) + ' · ' + (moved ? 'left ' : '') + UI.esc(KP.weekLabel((p.flags || {}).departedWeek || 1).text) + '</div></div></div>';
      }).join('');
  };

  // ---- the regional schools (v0.9.16): the map under the board ---------
  function renderSchools(state) {
    const schools = state.schools || [];
    if (!schools.length) return '';
    const S = KP.C.SCHOOLS;
    const partnerLocked = KP.schoolPartnerLocked && KP.schoolPartnerLocked(state);
    const html = ['<div class="kicker">The schools</div>', '<div class="pad" style="margin:4px 0 2px;font-size:.74rem;color:var(--ink-dim)">' +
      'The training schools. Every academy runs a persistent class — real students, training whether or not we visit. A trip meets one or two of them; a partnership buys first look before any rival scout gets a seat. ' +
      'The prices are the map: your own city is a walk, the rest is train fare — and a school with a name charges for the seat.' +
      (partnerLocked ? ' <b>The retainers are refused for now:</b> no director partners with a label that has done nothing. Build a real name — or put one of their kids on a debut stage.' : '') + '</div>'];
    // one trip per week (0.9.16.1): Scout Im is one person on one train
    const trippedThisWeek = schools.some(s => s.visitedWeek === state.week);
    schools.slice().sort((a, b) => b.rep - a.rep).forEach(s => {
      const partnered = s.partnerUntil > state.week;
      const cooling = s.visitedWeek && state.week - s.visitedWeek < S.tripCooldownWeeks;
      const grads = s.alumni.filter(a => a.debuted).length;
      // the atlas (v0.10.12): the home-city school bills the walk, not
      // the train — the button reads the same truth the verb bills
      const tripCost = KP.schoolTripCost ? KP.schoolTripCost(state, s) : S.tripCost;
      const partnerCost = KP.schoolPartnerCost ? KP.schoolPartnerCost(state, s) : S.partnerCost;
      const local = s.cityId === (KP.homeCity ? KP.homeCity(state) : 'seoul');
      const clsN = KP.schoolClass ? KP.schoolClass(state, s).length : 0;
      const onBoard = (state.prospects || []).filter(id =>
        (state.people[id] || {}).schoolId === s.id).length;
      html.push('<div class="card" style="padding:12px">' +
        '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">' +
        '<span style="font-weight:800">' + UI.esc(s.name) + '</span>' +
        '<span style="font-size:.74rem;color:var(--ink-dim)">' + UI.esc(s.city) + ' · ' +
        (s.lane === 'vocals' ? 'vocal' : s.lane === 'dance' ? 'dance' : 'all-round') + ' lane</span>' +
        (s.hot ? '<span class="chip hot">hot</span>' : '<span class="chip">' + KP.schoolRepWord(s.rep) + '</span>') +
        (local ? '<span class="chip gold">home</span>' : '') +
        (partnered ? '<span class="chip gold">first look</span>' : '') +
        '</div>' +
        '<div style="font-size:.76rem;color:var(--ink-dim);margin-top:5px">' +
        (s.alumni.length
          ? 'Alumni ledger: ' + s.alumni.slice(-3).map(a => UI.esc(a.name)).reverse().join(', ') +
            (grads ? ' — ' + grads + ' on debut stages' : '')
          : 'No signed alumni yet. Every ledger starts blank.') + '</div>' +
        // the persistent class (v0.10.17, §84): the size is public — the
        // room has a headcount. The names are not; a visit buys those.
        '<div style="font-size:.76rem;color:var(--ink-dim);margin-top:4px">' +
        (clsN
          ? 'The current class: ' + clsN + ' student' + (clsN === 1 ? '' : 's') +
            (onBoard ? ' — ' + onBoard + ' of the class on our board' : ' — none of them met yet')
          : onBoard
            ? 'We have met the whole class — ' + onBoard + ' on our board'
            : 'The class list is between terms') +
        (s.visitedWeek ? '. The director ' + UI.esc(KP.schoolTemperProse(s)) + '.' : '.') + '</div>' +
        '<div style="display:flex;gap:8px;margin-top:9px">' +
        '<button class="btn small" data-action="school-trip" data-id="' + s.id + '"' +
        (state.budget < tripCost || cooling || trippedThisWeek ? ' disabled' : '') + '>' +
        (cooling ? 'Visited' : trippedThisWeek ? 'Next week'
          : (local ? 'Walk over · ' : 'Trip · ') + tripCost) + '</button>' +
        '<button class="btn small" data-action="school-partner" data-id="' + s.id + '"' +
        (partnered || partnerLocked || state.budget < partnerCost ? ' disabled' : '') + '>' +
        (partnered ? 'Partnered' : partnerLocked ? 'No retainer' : 'Partner · ' + partnerCost) + '</button>' +
        '</div></div>');
    });
    return html.join('');
  }

  // ---- the roster on a monitor (v0.12.2, §148): one line for each person, in columns: who, age, lane, followers,
  // condition, the eval sheet and the focus. What else is on the file runs under the line. The heads that sort are
  // buttons: a press sorts by them, a second turns the order round, a third puts it back as signed.
  const ROSTER_COLS = [
    { key: 'name', label: 'Name', first: 1, of: p => KP.displayName(p).toLowerCase() },
    { key: 'age', label: 'Age', first: 1, of: p => p.age },
    { key: 'lane', label: 'Lane' },
    { key: 'followers', label: 'Followers', first: -1, of: (p, s) => KP.socialOf(s, p) },
    { key: 'cond', label: 'Condition' },
    // a debuted artist stands no sheet: she sorts after every trainee, whichever way the sheet is read
    { key: 'eval', label: 'Eval', first: 1, of: p => { const tr = p.status === 'trainee' ? evalTrend(p) : null; return tr ? tr.rank : null; } },
    { key: 'focus', label: 'Focus' },
  ];
  UI.ROSTER_COLS = ROSTER_COLS;
  UI.rosterOrder = function (state, sort) {
    const people = state.roster.map(id => state.people[id]).filter(Boolean);
    const col = sort && ROSTER_COLS.find(c => c.key === sort.key && c.of);
    if (!col) return people;
    const dir = sort.dir === -1 ? -1 : 1;
    return people.map((p, i) => ({ p, i, v: col.of(p, state) })).sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
      return (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * dir || a.i - b.i;
    }).map(x => x.p);
  };
  function rosterTable(state) {
    const sort = (KP.App && KP.App.rosterSort) || null;
    const head = ROSTER_COLS.map(c => {
      const on = sort && sort.key === c.key;
      return c.of
        ? '<button class="rh rh-' + c.key + (on ? ' on' : '') + '" data-action="roster-sort" data-key="' + c.key + '" title="Sort by ' + c.label.toLowerCase() + '">' +
          c.label + (on ? '<span class="rh-dir">' + (sort.dir === -1 ? '▼' : '▲') + '</span>' : '') + '</button>'
        : '<span class="rh rh-' + c.key + '">' + c.label + '</span>';
    }).join('');
    return '<div class="roster">' +
      '<div class="roster-head">' + head + '</div>' +
      UI.rosterOrder(state, sort).map(p => rosterRow(state, p)).join('') + '</div>';
  }

  function rosterRow(state, p) {
    const head = KP.headline(state, p);
    const grp = KP.groupOf(state, p.id);
    const focus = (p.training.focus || []).map(f => KP.C.TALENT_LABELS[f]).join(' + ');
    const tr = p.status === 'trainee' ? evalTrend(p) : null;
    const notes = rosterNotes(state, p, grp);
    return '<div class="talent-row roster-row" data-action="open-dossier" data-id="' + p.id + '">' +
      '<div class="rc-name">' + UI.portrait(p, 'xs') +
      '<div class="t-body"><div class="t-name">' + UI.esc(KP.displayName(p)) + '</div>' +
      (p.name.stage ? '<div class="t-sub">' + UI.esc(p.name.display) + '</div>' : '') + '</div></div>' +
      '<div class="rc-age">' + p.age + '</div>' +
      '<div class="rc-lane">' + UI.esc(head.text) + '</div>' +
      '<div class="rc-followers">' + KP.fmtCount(KP.socialOf(state, p)) + '</div>' +
      '<div class="rc-cond">' + UI.condChips(p) + '</div>' +
      // the trajectory (v0.11.5, §96 wiring): the move and the word ride the sheet's place
      '<div class="rc-eval">' + (tr ? tr.rank + '/' + tr.of + evalMoveHtml(tr) + (tr.word ? ' <span class="rc-word">' + tr.word + '</span>' : '') : '<span class="rc-none">—</span>') + '</div>' +
      '<div class="rc-focus"><span class="chip">' + idolOrFocusChip(state, p, focus) + '</span></div>' +
      (notes ? '<div class="t-chips rc-notes">' + notes + '</div>' : '') +
      '</div>';
  }
  // what else is on the file, under the line
  function rosterNotes(state, p, grp) {
    return (grp ? '<span class="chip gold">' + UI.esc(grp.name) + '</span>' : '') +
      (p.status === 'idol' ? '<span class="chip gold">debuted</span>' : '') +
      // the lap (v0.11.10, §101): the date is on the row
      (p.status === 'idol' && p.contract && p.contract.leaving && KP.lapOf
        ? '<span class="chip hot">final term · leaves ' + UI.esc(KP.weekLabel(KP.lapOf(state, p).ends).text) + '</span>' : '') +
      ((p.hype || 0) >= 35 ? '<span class="chip hot">' + UI.esc(KP.hypeWord(p.hype)) + '</span>' : '') +
      // the powers' head start (v0.10.17, §84 B): the file says so —
      // somebody bigger saw her before we did
      (p.status === 'prospect' && p.industryKnown
        ? '<span class="chip hot">already scouted</span>' : '') +
      (p.clause && p.clause.kind === 'debutBy'
        ? '<span class="chip' + (state.week > p.clause.byWeek - KP.C.TABLE.warnAt ? ' hot' : '') +
          '">debut by ' + UI.esc(KP.weekLabel(p.clause.byWeek).text) + '</span>' : '') +
      (p.flags && p.flags.trainClause ? '<span class="chip">training clause</span>' : '') +
      (p.medical && p.medical.chronic && p.medical.chronic.length
        ? '<span class="chip hot">' + UI.esc(p.medical.chronic.map(c => c.site).join(' · ')) + '</span>' : '') +
      (p.flags && p.flags.seatedUntil && state.week < p.flags.seatedUntil
        ? '<span class="chip">seated</span>' : '') +
      (p.flags && p.flags.onSeason ? '<span class="chip hot">on ' + UI.esc(p.flags.onSeason.show) + '</span>' : '') +
      (p.flags && p.flags.onProject ? '<span class="chip gold">project group · back ' + UI.esc(KP.weekLabel(p.flags.onProject.until).text) + '</span>' : '') +
      (p.seasonRecord && !(p.flags && (p.flags.onSeason || p.flags.onProject))
        ? '<span class="chip">' + UI.esc(p.seasonRecord.show) + ' ' + ({ eliminated: 'contestant', finalist: 'finalist', lineup: 'lineup' }[p.seasonRecord.result] || '') + '</span>' : '') +
      // the trainee paper (v0.11.5, §96 wiring): the notice window the
      // renewal letter already uses, on the row
      (function () {
        const paper = p.status === 'trainee' && KP.traineePaperRead ? KP.traineePaperRead(state, p) : null;
        return paper && paper.notice ? '<span class="chip hot">paper runs out ' + UI.esc(KP.weekLabel(paper.end).text) + '</span>' : '';
      })();
  }

  function idolOrFocusChip(state, p, focus) {
    if (p.status !== 'idol') return focus ? UI.esc(focus) : 'no focus';
    const grp = KP.groupOf(state, p.id);
    if (grp && grp.prep) return 'rehearsals';
    if (grp && state.week <= (grp.promoUntil || 0)) return 'promotion';
    const auto = KP.idolFocus(state, p);
    return auto ? 'drilling ' + UI.esc(KP.C.TALENT_LABELS[auto.domain]) : 'polished';
  }

  function prospectRow(state, p) {
    const evl = KP.evaluate(state, p);
    const best = evl.domains.slice().sort((a, b) => bandRank(b.band) - bandRank(a.band))[0];
    const cost = KP.signCost(state, p);
    const canSign = state.budget >= cost &&
      (!KP.signingsCapped(state) || state.signingsUsed < state.signingsAllowed);
    return '<div class="talent-row">' +
      '<div data-action="open-dossier" data-id="' + p.id + '">' + UI.portrait(p, 'md') + '</div>' +
      '<div class="t-body" data-action="open-dossier" data-id="' + p.id + '">' +
      '<div class="t-name">' + UI.esc(p.name.display) +
      (p.gender === 'm' ? ' <span class="chip" style="font-size:.6rem;vertical-align:middle">boy</span>' : '') + '</div>' +
      '<div class="t-sub">' + p.age + ' · ' + UI.esc(p.born && KP.fromLine ? KP.fromLine(state, p) : sourceLabel(state, p)) + ' · ' + looksWord(state, p) + '</div>' +
      '<div class="t-read">“' + UI.esc(best.line) + '”</div>' +
      '<div class="t-chips">' + UI.heatChips(state, p.id) +
      // the signpost (v0.11.26, §117): signing her breaks a truce
      (function () {
        const house = KP.truceAtRisk ? KP.truceAtRisk(state, p) : null;
        return house ? '<span class="chip hot">signing breaks the truce with ' + UI.esc(house.short) + '</span>' : '';
      })() +
      (p.channel && { application: 'applicant', referral: 'referred', street: 'street cast',
        washout: 'washout', social: 'went viral', showKid: 'season finalist', season: 'seen on the season', released: 'released, came back around', castoff: 'a castoff', freeAgent: 'a career, off the market' }[p.channel]
        ? '<span class="chip' + (KP.CHANNEL_PRIVATE[p.channel] ? ' cool' : '') + '">' +
          { application: 'applicant', referral: 'referred', street: 'street cast',
            washout: 'washout', social: 'went viral', showKid: 'season finalist', season: 'seen on the season', released: 'released, came back around', castoff: 'a castoff', freeAgent: 'a career, off the market' }[p.channel] + '</span>'
        : '') +
      (KP.holdoutOf(state, p)
        ? '<span class="chip hot">' + ((p.holdout || {}).callback ? (p.gender === 'm' ? 'he called back' : 'she called back')
          : (p.holdout || {}).visits ? 'holding out · visit ' + p.holdout.visits
          : 'holding out for a power') + '</span>' : '') + '</div>' +
      '</div>' +
      '<div class="t-side">' +
      '<button class="btn small" data-action="observe" data-id="' + p.id + '">Look · ' + KP.C.SCOUT.observeCost + '</button>' +
      '<button class="btn small primary" data-action="sign" data-id="' + p.id + '"' + (canSign ? '' : ' disabled') + '>Sign · ' + cost + '</button>' +
      '</div></div>';
  }

  // Training page: every trainee's plan, adjustable in place.
  // the featured story (from Today since v0.10.41, §89 D15): the highest
  // center-pull trainee not yet debuted — one card at the head of the roster
  function radarCard(state) {
    const feature = state.roster.map(id => state.people[id])
      .filter(p => p.status === 'trainee')
      .sort((a, b) => KP.derived(b).centerPull - KP.derived(a).centerPull)[0];
    if (!feature) return '';
    const evl = KP.evaluate(state, feature);
    const line = evl.instinct || evl.recommendation;
    return '<div><div class="kicker">On the <span class="k-accent">radar</span></div>' +
      '<div class="card" data-action="open-dossier" data-id="' + feature.id + '" style="display:flex;gap:14px;align-items:center">' +
      UI.portrait(feature, 'md') +
      '<div style="flex:1;min-width:0"><div style="font-weight:800;font-size:1rem">' + UI.esc(KP.displayName(feature)) + '</div>' +
      '<div style="font-size:.82rem;font-style:italic;color:var(--ink-dim);margin-top:4px;line-height:1.4">“' + UI.esc(line) + '”</div></div>' +
      '</div></div>';
  }

  // the year's sheet (v0.11.16, §107): the year so far under the month's
  // board, all year; the sheet as it was read once the year's last showcase
  // is over; and last year's until this year has places of its own
  function yearSheetHtml(state) {
    if (!KP.evalYearRead) return '';
    const yr = KP.evalYearRead(state);
    const wall = (state.evalYears || []).slice(-1)[0] || null;
    const cell = (place, name, firsts) => '<span style="white-space:nowrap"><b>' + place + '</b> ' + UI.esc(name) +
      (firsts ? ' <span style="color:var(--ink-dim)">' + firsts + '× first</span>' : '') + '</span>';
    const block = (title, cells, note) => '<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:9px">' +
      '<div style="font-size:.64rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-dim)">' + title + '</div>' +
      '<div style="font-size:.78rem;margin-top:5px;line-height:1.7">' + cells.join(' · ') + '</div>' +
      '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:4px;line-height:1.4">' + note + '</div></div>';
    const read = wall && wall.year === yr.year;
    if (read) {
      return block('The year’s sheet · Y' + wall.year, wall.rows.map(r => cell(r.place, r.name, r.firsts)),
        'Read from the bottom up on ' + UI.esc(KP.weekLabel(wall.week).text) + '. It stays on the wall until the new year.');
    }
    if (yr.rows.length >= 2) {
      return block('The year so far · Y' + yr.year, yr.rows.map(r => cell(r.place, KP.displayName(r.p), r.firsts)),
        (yr.toGo ? yr.toGo + (yr.toGo === 1 ? ' showcase' : ' showcases') + ' to go. ' : '') +
        'On the year’s last showcase the head coach reads this from the bottom up. A place on it takes ' + yr.need +
        ' showcases stood' + (yr.fresh.length ? '; ' + yr.fresh.length + (yr.fresh.length === 1 ? ' trainee is' : ' trainees are') + ' short of that' : '') + '.');
    }
    if (wall && wall.year === yr.year - 1) {
      return block('Last year’s sheet · Y' + wall.year, wall.rows.map(r => cell(r.place, r.name, r.firsts)),
        'Still on the wall. This year’s has no places yet: it takes ' + yr.need + ' showcases stood.');
    }
    return '';
  }

  function renderTrainingPage(state) {
    const html = [];
    const trainees = state.roster.map(id => state.people[id]).filter(p => p.status === 'trainee');
    const prepIds = [];
    KP.groups(state).forEach(g => { if (g.prep) g.members.forEach(id => prepIds.push(id)); });
    if (!trainees.length) {
      return '<div class="card" style="margin-top:12px">No trainees to schedule.</div>';
    }
    html.push('<div class="pad" style="margin:10px 0 2px;font-size:.74rem;color:var(--ink-dim)">' +
      'Two focus areas max per trainee. Heavy weeks add up — so does rest.</div>');
    // the evaluation board (v0.9.16): the ranking everyone reads monthly
    // the one eval (v0.10.30, §89 D4): the sheet the coaches rank on what they SEE
    // (v0.11.16) the board is the latest sheet. A trainee who did not stand
    // it (on a break, away on a season) kept her old place here, so the
    // board could show two firsts under the date of a sheet a month old.
    // She is named under it instead, with where she last stood.
    const onFile = trainees.filter(p => KP.evalRankOf(p));
    const lastSheetOf = p => p.evalHistory[p.evalHistory.length - 1];
    const boardWeek = onFile.reduce((m, p) => Math.max(m, lastSheetOf(p).week), 0);
    const ranked = onFile.filter(p => lastSheetOf(p).week === boardWeek).sort((a, b) => KP.evalRankOf(a) - KP.evalRankOf(b));
    const away = onFile.filter(p => lastSheetOf(p).week !== boardWeek);
    // the mission (v0.11.13, §104): the room the next showcase is held in,
    // known a month ahead, and who is drilling it. Shown once there are
    // enough trainees for a showcase to be held at all.
    const mission = KP.evalMission && trainees.length >= KP.C.EVAL.minTrainees ? KP.evalMission(state) : null;
    const topFrom = html.length;   // on a monitor the month's room and the board stand side by side (v0.12.2, §148)
    if (mission) {
      const drilling = trainees.filter(p => (p.training.focus || []).includes(mission.id) && p.training.intensity !== 'rest' && !prepIds.includes(p.id));
      html.push('<div class="card" style="padding:12px;border-color:color-mix(in srgb,var(--cyan) 45%,var(--line))">' +
        '<div style="font-weight:800">This month’s room: ' + UI.esc(mission.name) + ' <span class="chip cool">' + UI.esc(mission.label) + '</span></div>' +
        '<div style="font-size:.76rem;color:var(--ink-dim);margin-top:4px;line-height:1.4">' + UI.esc(mission.what.replace(/^./, c => c.toUpperCase())) + '. The showcase is ' +
        UI.esc(KP.weekLabel(mission.week).text) + '. A trainee whose focus is on ' + UI.esc(mission.label.toLowerCase()) +
        ' every week until then walks in with it drilled, and the sheet shows it. Nobody has to: the month is also for what she needs.</div>' +
        '<div style="font-size:.74rem;margin-top:6px">' + (drilling.length
          ? 'Drilling it this week: ' + drilling.map(p => UI.esc(KP.publicGiven(p)) + ' <span style="color:var(--ink-dim)">' + KP.missionPrepOf(state, p).weeks + '/' + KP.C.EVAL.every + '</span>').join(' · ')
          : '<span style="color:var(--ink-dim)">Nobody is drilling it this week.</span>') + '</div>' +
        // the closing slot (v0.11.14, §105): one pick a month. The coaches'
        // custom is last month's first; the desk can give it to somebody else.
        (function () {
          const slot = KP.showcaseSlotRead ? KP.showcaseSlotRead(state) : null;
          if (!slot) return '';
          const ace = slot.aceId ? state.people[slot.aceId] : null;
          const floor = trainees.filter(p => !KP.onBreak(p));
          return '<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:9px">' +
            '<div style="font-size:.64rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-dim)">The closing slot</div>' +
            '<div style="font-size:.74rem;color:var(--ink-dim);margin-top:3px;line-height:1.4">The last one up has the long table’s whole attention. By custom it goes to last month’s first' +
            (ace ? ', ' + UI.esc(KP.publicGiven(ace)) : '') + '. Give it to somebody else and she is read a little higher on the day, and knows she was given it. So does the one who had it.</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">' +
            '<button class="chip ' + (slot.byCoaches ? 'on' : '') + '" data-action="set-slot" data-id="">' + (ace ? 'By custom · ' + UI.esc(KP.publicGiven(ace)) : 'The coaches decide') + '</button>' +
            floor.filter(p => p.id !== slot.aceId).map(p => '<button class="chip ' + (slot.pickId === p.id ? 'on' : '') + '" data-action="set-slot" data-id="' + p.id + '">' + UI.esc(KP.publicGiven(p)) + '</button>').join('') +
            '</div></div>';
        })() +
        '</div>');
    }
    if (ranked.length >= 2) {
      const evalWeek = boardWeek;
      const next = evalWeek + KP.C.EVAL.every;
      html.push('<div class="card" style="padding:12px">' +
        '<div style="font-weight:800">The evaluation board</div>' +
        '<div style="font-size:.74rem;color:var(--ink-dim);margin-top:2px">Posted ' + UI.esc(KP.weekLabel(evalWeek).text) +
        ' · next board ' + UI.esc(KP.weekLabel(next).text) + '. The trainees read it before you do.</div>' +
        '<div style="margin-top:8px">' +
        ranked.map(p => {
          const tr = evalTrend(p);   // the trajectory (v0.11.5, §96 wiring): the move and the word for the last three
          return '<div style="display:flex;gap:8px;align-items:baseline;padding:2px 0;flex-wrap:wrap">' +
          '<span style="font-weight:800;width:1.4em">' + KP.evalRankOf(p) + '</span>' +
          '<span data-action="open-dossier" data-id="' + p.id + '">' + UI.esc(KP.displayName(p)) + '</span>' +
          evalMoveHtml(tr) +
          (tr && tr.word ? '<span class="chip">' + tr.word + '</span>' : '') +
          ((p.flags.evalStreak || 0) >= KP.C.EVAL.aceStreakAt ? '<span class="chip gold">the ace</span>' : '') +
          ((p.flags.yearTop || []).length ? '<span class="chip gold">first of Y' + p.flags.yearTop[p.flags.yearTop.length - 1] + '</span>' : '') +   // the year's sheet (v0.11.16)
          (p.flags.agingOut ? '<span class="chip">the clock</span>' : '') +
          '</div>';
        }).join('') +
        '</div>' +
        (away.length ? '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:6px;line-height:1.5">Not on this sheet: ' +
          away.map(p => '<span data-action="open-dossier" data-id="' + p.id + '">' + UI.esc(KP.displayName(p)) + '</span>' +
            ((p.flags.yearTop || []).length ? ' <span class="chip gold">first of Y' + p.flags.yearTop[p.flags.yearTop.length - 1] + '</span>' : '') +
            ' (last ranked ' + lastSheetOf(p).rank + ' of ' + lastSheetOf(p).of + ', ' + UI.esc(KP.weekLabel(lastSheetOf(p).week).text) + ')').join(' · ') + '</div>' : '') +
        yearSheetHtml(state) + '</div>');
    }
    if (html.length > topFrom) html.push('<div class="train-top' + (html.length - topFrom > 1 ? ' two' : '') + '">' + html.splice(topFrom).join('') + '</div>');
    const gridFrom = html.length;   // and the trainees in a grid
    trainees.forEach(p => {
      const inPrep = prepIds.includes(p.id);
      html.push('<div class="card train-card" style="padding:12px">' +
        '<div style="display:flex;gap:11px;align-items:center" data-action="open-dossier" data-id="' + p.id + '">' +
        UI.portrait(p, 'sm') +
        '<div style="flex:1;min-width:0"><div style="font-weight:800;font-size:.95rem">' + UI.esc(KP.displayName(p)) + '</div>' +
        '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px">' + UI.condChips(p) + '</div></div></div>');
      if (inPrep) {
        html.push('<div style="font-size:.76rem;color:var(--ink-dim);font-style:italic;margin-top:9px">' + KP.fillPro('In debut rehearsals — the comeback schedule owns {pos} week.', p) + '</div>');
      } else {
        html.push('<div class="focus-chips" style="margin-top:10px">' +
          KP.C.TALENTS.map(d => '<button class="chip ' + ((p.training.focus || []).includes(d) ? 'on' : '') + '" ' +
            'data-action="toggle-focus" data-id="' + p.id + '" data-domain="' + d + '">' + UI.esc(KP.C.TALENT_LABELS[d]) +
            (mission && mission.id === d ? ' · the room' : '') + '</button>').join('') +   // the month's room, marked on the dial (v0.11.13)
          '</div>' +
          '<div class="seg" style="margin-top:9px">' +
          KP.C.TRAIN.intensities.map(i => '<button class="' + (p.training.intensity === i ? 'on ' + i : '') + '" ' +
            'data-action="set-intensity" data-id="' + p.id + '" data-intensity="' + i + '">' + i + '</button>').join('') +
          '</div>');
      }
      html.push('</div>');
    });
    html.push('<div class="train-grid">' + html.splice(gridFrom).join('') + '</div>');
    return html.join('');
  }

  // the report's state on the file (0.9.16.3): unconfirmed until a look,
  // then dated — because the board keeps training and reports go stale
  function looksWord(state, p) {
    if (!(p.observations > 0)) return 'desk report only';
    const age = p.reads ? state.week - p.reads.week : null;
    if (age == null || age === 0) return 'fresh read';
    return 'read ' + age + 'w ago';
  }
  // the school's stamp outranks the generic channel on the file
  function sourceLabel(state, p) {
    const s = p.schoolId && KP.schoolById(state, p.schoolId);
    return s ? s.name + ' (' + s.city + ')' : p.source;
  }
  function bandRank(b) { return KP.C.BANDS.findIndex(x => x.key === b); }

  // the trajectory (v0.11.5, §96 wiring): ranks are public — the sheet is
  // posted on the wall — so the movement against the last sheet and the
  // word for the last three (climbing / parked / sliding) are the board's
  // to show. Pure, from evalHistory alone.
  function evalTrend(p) {
    const h = (p && p.evalHistory) || [];
    if (!h.length) return null;
    const cur = h[h.length - 1], prev = h.length > 1 ? h[h.length - 2] : null;
    let word = null;
    if (h.length >= 3) {
      const a = h[h.length - 3].rank;
      word = cur.rank < a ? 'climbing' : cur.rank > a ? 'sliding' : 'parked';
    }
    return { rank: cur.rank, of: cur.of, delta: prev ? prev.rank - cur.rank : 0, prev: !!prev, word };
  }
  function evalMoveHtml(tr) {
    if (!tr || !tr.prev) return '';
    return tr.delta > 0 ? ' <span style="color:var(--cyan)">▲' + tr.delta + '</span>'
      : tr.delta < 0 ? ' <span style="color:var(--magenta)">▼' + Math.abs(tr.delta) + '</span>'
      : ' <span style="color:var(--ink-dim)">—</span>';
  }

  // ---- dossier ---------------------------------------------------------
  // ---- dossier (tabbed, owner request: "so it's not so much scrolling")
  // Profile = the working card (attributes, plan, actions). The file =
  // every written blurb and staff note. History = the whole record.
  UI.renderDossier = function (state, id, tab) {
    const p = state.people[id];
    if (!p) return '<div class="card">File missing.</div>';
    tab = tab || 'profile';
    const evl = KP.evaluate(state, p);
    const isTrainee = p.status === 'trainee' || p.status === 'idol';
    const html = [];

    html.push('<div class="pushbar"><button class="btn" data-action="back">‹ Back</button></div>');
    const inLineup = !!KP.groupOf(state, p.id);
    // the forecast and the trainee paper (v0.11.5, §96 wiring): pure reads, null when they do not apply
    const forecast = KP.renewalForecast ? KP.renewalForecast(state, p) : null;
    const paper = KP.traineePaperRead ? KP.traineePaperRead(state, p) : null;
    const lapRead = KP.farewellRead ? KP.farewellRead(state).find(r => r.personId === p.id) || null : null;
    const nameHtml = p.name.stage
      ? UI.esc(p.name.stage)
      : UI.esc(p.name.family) + '<br>' + UI.esc(p.name.given);
    html.push('<div class="dossier-head">' + UI.portrait(p, 'lg') +
      '<div class="d-id"><div class="d-label">' + (p.status === 'prospect' ? 'Prospect file' : p.status === 'idol' ? 'Artist file' : (p.status === 'departed' || (KP.isAlum && KP.isAlum(state, p))) ? 'Alumni file' : 'Trainee file') + '</div>' +
      '<div class="bigname">' + nameHtml + '</div>' +
      '<div class="d-meta">' + (p.name.stage ? UI.esc(p.name.display) + ' · ' : '') + p.age + ' · ' +
      (p.gender === 'm' ? 'boy' : 'girl') + ' · ' + UI.esc(sourceLabel(state, p)) +
      (p.status === 'prospect' ? ' · ' + looksWord(state, p) : '') +
      (p.signedWeek ? ' · signed ' + UI.esc(KP.weekLabel(p.signedWeek).text) + (p.signedUnder ? ' under ' + UI.esc(p.signedUnder) : '') : '') +
      (p.origin ? ' · <span style="color:var(--cyan)">' + UI.esc(KP.regionLabel(p.origin)) + ' · ' + UI.esc(p.nativeLang || '') +
        (KP.koOf(p) < 95 ? ' · Korean ' + (KP.koOf(p) >= KP.C.TONGUE.koConversational ? 'conversational' : 'learning') : '') + '</span>' : '') +
      (p.status === 'idol' && p.age >= KP.C.TIME.SENESCE.at
        ? ' · <span style="color:var(--gold)">the veteran’s pace</span>' : '') + '</div>' +
      '<div class="d-social">' + KP.fmtCount(KP.socialOf(state, p)) + ' followers' +
      ((p.socialDelta || 0) > 0 ? ' <span class="ds-up">▲' + KP.fmtCount(p.socialDelta) + ' this week</span>' : '') +
      '</div>' +
      (p.contract && p.status === 'idol'
        ? '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:5px">Exclusive contract · year ' +
          KP.contractYear(state, p) + ' of ' + (p.contract.years || KP.C.CONTRACT.years) +
          (p.contract.term > 1 ? ' · term ' + p.contract.term : '') +
          // the lap (v0.11.10, §101): the date and how the fans are told, beside the chip
          (p.contract.leaving ? ' · <span style="color:var(--magenta)">final term' +
            (lapRead ? ' · leaves ' + UI.esc(KP.weekLabel(lapRead.ends).text) + ' · ' + UI.esc(lapRead.toldWord) + (lapRead.eraWord ? ' · ' + UI.esc(lapRead.eraWord) : '') : '') + '</span>' : '') +
          (p.flags.military ? ' · <span style="color:var(--magenta)">in service — back ' + UI.esc(KP.weekLabel(p.flags.military.until).text) + '</span>' : p.serviceDone ? ' · service completed' : '') +
          // the forecast (v0.11.5, §96 wiring): the band the table would read, from the renewal year on — a word, never the score
          (forecast ? ' · the table would read: <span style="color:' + ({ devoted: 'var(--gold)', gone: 'var(--magenta)' }[forecast] || 'var(--ink)') + '">' + UI.esc(forecast) + '</span>' : '') + '</div>'
        : '') +
      // the trainee paper (v0.11.5, §96 wiring): three years, a term, an end date — on the head of the file
      (paper
        ? '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:5px">Trainee contract · term ' + paper.term + ' · ends ' + UI.esc(KP.weekLabel(paper.end).text) +
          (paper.notice ? ' · <span style="color:var(--magenta)">the paper is running out</span>' : '') + '</div>'
        : '') +
      ((p.status === 'departed' || (KP.isAlum && KP.isAlum(state, p)))
        ? '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:5px">Departed ' + UI.esc(KP.weekLabel(p.flags.departedWeek || 1).text) + ' · the file stays open forever' +
          // where she is now (v0.11.12, §103)
          ((p.flags.across || p.flags.after || p.status !== 'departed') && KP.whereNow ? ' · <span style="color:var(--magenta)">now: ' + UI.esc(KP.whereNow(state, p)) + '</span>' : '') + '</div>'
        : '') +
      ((p.status === 'idol' || inLineup)
        ? '<div style="margin-top:8px"><button class="btn small ghost" data-action="open-stagename" data-id="' + p.id + '" style="border:1px solid var(--line)">' + (p.name.stage ? 'Change stage name' : 'Give a stage name') + '</button></div>'
        : '') +
      '</div></div>');

    if (isTrainee) {
      html.push('<div class="pad" style="margin-top:10px"><div class="cond">' + UI.condChips(p) + '</div></div>');
    }

    // the bio page (v0.10.27, §88): the file grows meaningful tabs —
    // Career and The person join the card, "how they evolve" gets a home
    html.push('<div class="pad" style="margin-top:8px"><div class="seg">' +
      [['profile', 'Profile'], ['notes', 'The file'], ['career', 'Career'], ['person', 'The person'], ['history', 'History']].map(tb =>
        '<button class="' + (tab === tb[0] ? 'on' : '') + '" data-action="dossier-tab" data-tab="' + tb[0] + '">' + tb[1] + '</button>').join('') +
      '</div></div>');

    if (tab === 'career') {
      // her working record: everything with her name on it
      const credits = KP.trackCreditsOf(state, p.id);
      const solos = p.soloDisc || [];
      // the transcendence read (v0.11.5, §96 wiring): the word the engine
      // always had for her pull on the room, on the file at last
      const grav = KP.gravityRead ? KP.gravityRead(state, p) : null;
      if (grav) {
        html.push('<div class="card"><b>In the room:</b> ' + UI.esc(grav.word) +
          (grav.live ? ' · <span style="color:var(--magenta)">the clamor is on</span>' : '') +
          '<div style="font-size:.72rem;color:var(--ink-dim);margin-top:6px">' + UI.esc(KP.fillPro(
            grav.floor ? 'One voice in ' + grav.group.name + ' — nobody is pulling away, and the trades have no feature to write.'
              : grav.word === 'the face' ? 'The cameras find {her} first. The clamor starts further up this ladder.'
              : grav.word === 'first among equals' ? '{Pos} name leads every paragraph about ' + grav.group.name + '. One more season like this and the feature writes itself.'
              : 'The feature is written, or about to be: the question the building is not asking out loud is whether {she} is bigger than ' + grav.group.name + '.', p)) + '</div></div>');
      }
      if (p.dualCareer) {
        html.push('<div class="card"><b>The solo career — in-house</b> since ' +
          UI.esc(KP.weekLabel(p.dualCareer.since).text) + '. Her own calendar runs beside the group’s; the cooldowns are hers.</div>');
      }
      if (solos.length) {
        html.push('<div class="kicker">Solo discography</div>');
        solos.slice().reverse().forEach(dd => {
          html.push('<div class="mail"><span class="m-tag">' + UI.esc(KP.weekLabel(dd.week).text) + '</span><div>' +
            (dd.format === 'mini' ? 'Solo mini' : 'Solo single') + ' — “' + UI.esc(dd.title) + '” · ' + UI.esc(KP.receptionWord(dd.reception)) +
            (dd.direction === 'hers' ? ' · her direction' : dd.direction === 'cowrite' ? ' · co-written' : '') + '</div></div>');
        });
      }
      if (credits.length) {
        html.push('<div class="kicker">On the records</div>');
        credits.slice().reverse().slice(0, 12).forEach(c => {
          html.push('<div class="mail"><span class="m-tag">' + UI.esc(KP.weekLabel(c.week).text) + '</span><div>' +
            (c.type === 'solo' ? 'Solo cut' : 'Unit') + ' “' + UI.esc(c.trackTitle) + '” on ' + UI.esc(c.releaseTitle) + '</div></div>');
        });
      }
      // the pen (v0.9.7; on Career since v0.10.41, §89 D14): the credit count
      if ((p.flags.writerCredits || 0) > 0) {
        html.push('<div class="kicker">The pen</div>');
        html.push('<div class="card">' + KP.fillPro('Songwriting credits on record: ' + p.flags.writerCredits +
          '. The word “artist” has started replacing “performer” in {pos} coverage, which was the whole point of the pen.', p) + '</div>');
      }
      // the outside work (one list since v0.10.42, §89 D6): the campaign
      // and the second job, with the production's lever
      const work = KP.outsideJobs(state).filter(j => j.personId === p.id);
      if (work.length) {
        html.push('<div class="kicker">Outside work</div>');
        work.forEach(j => html.push('<div class="card">' + UI.esc(KP.outsideLabel(j)) + ' · ' + j.weeksLeft + ' weeks left' +
          (j.kind === 'brand'
            ? ((j.missStreak || 0) > 0 ? ' · <span style="color:var(--magenta)">missed ×' + j.missStreak + '</span>' : '') + (j.cooled ? ' · cooled' : '')
            : ((j.strain || 0) > 0 ? ' · <span style="color:var(--magenta)">' + j.strain + ' taping' + (j.strain === 1 ? '' : 's') + ' missed</span>' : '') +
              '<div style="margin-top:8px"><button class="btn small ghost" style="border:1px solid var(--line)" data-action="outside-quit" data-id="' + j.id + '">Step down from ' + UI.esc(j.label) + '</button></div>') +
          '</div>'));
      }
      if (p.broadcast) {
        html.push('<div class="kicker">The channel</div>');
        html.push('<div class="card">Broadcasting since ' + UI.esc(KP.weekLabel(p.broadcast.since).text) +
          ' · ' + (p.broadcast.uploads || 0) + ' uploads. The archive is hers; the ad checks are the company’s (§85 would like a word).</div>');
      }
      if (!solos.length && !credits.length && !work.length && !p.broadcast && !p.dualCareer && !(p.flags.writerCredits || 0) && !grav) {
        html.push('<div class="card" style="color:var(--ink-dim);font-style:italic">' +
          KP.fillPro('The career page is blank so far — every name on it will be earned.', p) + '</div>');
      }
      return html.join('');
    }

    if (tab === 'person') {
      // who she is — and who she is becoming (§88 C)
      html.push('<div class="kicker">' + KP.fillPro('Who {she} is', p) + '</div>');
      // one ambition wording (v0.10.41, §89 D14): the life table's label,
      // and "wanted, and got" once the ambition landed
      const A = KP.C.LIFE.AMBITIONS[KP.ambitionOf(state, p)];
      const want = A ? A.label : 'to be seen';
      html.push('<div class="card">' + KP.fillPro('{She} ' + KP.VOICES[KP.voiceOf(state, p)].label, p) +
        '. This week: ' + UI.esc(KP.moodOf(p)) + '. ' +
        KP.fillPro(p.flags.ambitionMet ? 'What {she} wanted, and got: ' + want + '.' : 'What {she} wants, quietly: ' + want + '.', p) + '</div>');
      html.push('<div class="card">' + KP.factsOf(state, p).map(f => UI.esc(f)).join('<br>') + '</div>');
      // the chapters (v0.10.33, §90 B5): where she has been — one file for life
      const chapters = KP.chaptersOf ? KP.chaptersOf(state, p) : [];
      if (chapters.length) {
        html.push('<div class="kicker">' + KP.fillPro('Where {she} has been', p) + '</div>');
        html.push('<div class="card">' + chapters.slice(-12).map(ch =>
          '<div style="display:flex;gap:8px;align-items:baseline;padding:2px 0"><span class="m-tag">' + UI.esc(KP.chapterWhen(ch.week)) + '</span>' +
          '<span>' + UI.esc(KP.chapterLine(state, ch)) + '</span></div>').join('') + '</div>');
      }
      const lastMoment = KP.spotlightOf ? KP.spotlightOf(state, p.id) : null;
      if (lastMoment) {
        html.push('<div class="kicker">Up close, lately</div>');
        html.push('<div class="mail"><span class="m-tag">' + UI.esc(KP.weekLabel(lastMoment.week).text) + '</span><div>' + UI.esc(lastMoment.text) + '</div></div>');
      }
      const arc = p.arc || [];
      html.push('<div class="kicker">' + KP.fillPro('Who {she} is becoming', p) + '</div>');
      if (arc.length) {
        arc.slice().reverse().slice(0, 10).forEach(a => {
          html.push('<div class="mail"><span class="m-tag">' + UI.esc(KP.weekLabel(a.week).text) + '</span><div>' +
            UI.esc(a.trait) + ' ' + (a.delta > 0 ? 'rose' : 'dropped') + ' — ' + UI.esc(a.why) + '</div></div>');
        });
      } else {
        html.push('<div class="card" style="color:var(--ink-dim);font-style:italic">' +
          KP.fillPro('Exactly who {she} was when {she} signed — so far. The years will have opinions.', p) + '</div>');
      }
      if (p.debutSnap) {
        const growth = KP.C.TALENTS
          .map(dm => ({ dm, d: Math.round(p.talents[dm].cur) - p.debutSnap[dm] }))
          .filter(x => Number.isFinite(x.d) && x.d !== 0);
        if (growth.length) {
          // the reveal law (v0.11.5, §96 wiring, slip 9): the hidden scale
          // moves in words — a step, a rung, a flight — up or down, never digits
          const bands = KP.C.GROWTH_BANDS || [];
          const bandWord = d => {
            const a = Math.abs(d);
            const b = bands.find(x => a <= x.max) || bands[bands.length - 1] || { word: 'a step' };
            return b.word + (d > 0 ? ' up' : ' down');
          };
          html.push('<div class="kicker">Since debut</div>');
          html.push('<div class="card">' + growth.map(x =>
            UI.esc(KP.C.TALENT_LABELS[x.dm] || x.dm) + ': ' + UI.esc(bandWord(x.d))).join(' · ') +
            '<div style="font-size:.7rem;color:var(--ink-dim);margin-top:6px">Measured against the night of the debut — the work, in words.</div></div>');
        }
      }
      // the ledger between you, in words
      const directed = (p.directed || []).slice(-6).reverse();
      if (directed.length) {
        // the words come from the one ledger table (v0.10.30, §89 D3)
        html.push('<div class="kicker">The ledger between you</div>');
        html.push('<div class="card">' + directed.map(d =>
          '<div style="margin:3px 0">' + UI.esc(KP.weekLabel(d.week).text) + ' — ' +
          UI.esc(KP.ledgerWord(d.kind)) + '</div>').join('') + '</div>');
      }
      const friends = (KP.friendsOf ? KP.friendsOf(state, p.id) : [])
        .map(f => state.people[f.a === p.id ? f.b : f.a]).filter(Boolean);
      if (friends.length) {
        html.push('<div class="kicker">Across the industry</div>');
        html.push('<div class="card">' + KP.fillPro('{Pos} people: ', p) +
          friends.map(fr => UI.esc(KP.displayName(fr))).join(', ') + '.</div>');
      }
      return html.join('');
    }

    if (tab === 'history') {
      if (p.history && p.history.length) {
        p.history.slice().reverse().slice(0, 40).forEach(h => {
          html.push('<div class="mail"><span class="m-tag">' + UI.esc(KP.weekLabel(Math.max(1, h.week)).text) + '</span><div>' + UI.esc(h.text) + '</div></div>');
        });
      } else {
        html.push('<div class="card" style="color:var(--ink-dim);font-style:italic">The file is new. The stories come with the weeks.</div>');
      }
      return html.join('');
    }

    if (tab === 'notes') {
      // what the public calls her (v0.6.0)
      const pNars = KP.narrativesFor(state, 'idol', p.id);
      if (pNars.length) {
        html.push('<div class="kicker">' + KP.fillPro('The public knows {her}', p) + '</div>');
        html.push('<div class="card">' + UI.narrativeLines(state, pNars) + '</div>');
      }
      const pick = (key, arr) => arr[Math.floor(KP.hash01([state.seed, p.id, key].join('|')) * arr.length)];
      if (p.status === 'idol') {
        const gOf = KP.groupOf(state, p.id);
        if (gOf && gOf.debuted) {
          const homes = KP.strongholdsOf(state, p).map(KP.regionLabel).map(UI.esc);
          const homeNote = pick('homeNote', [
            'Overseas desk margin note: {pos} clips travel best in ' + homes[0] + ' and ' + homes[1] + '. Nobody assigned that. Some corners of the map just decide.',
            'The analytics team flags it every quarter: ' + homes[0] + ' and ' + homes[1] + ' move first on anything with {pos} face in the thumbnail. No campaign has ever run there.',
            'Fan-mail routing says ' + homes[0] + ' and ' + homes[1] + ' found {her} before the company did. The overseas desk has stopped calling it a fluke.',
            'When {pos} clips go up, ' + homes[0] + ' wakes up first — then ' + homes[1] + ', an hour later, like clockwork nobody wound.',
            'Two markets pre-order anything {she} fronts: ' + homes[0] + ' and ' + homes[1] + '. The desk keeps trying to explain it, and keeps writing “just is” in the margin.',
          ]);
          html.push('<div class="note">' + KP.fillPro(homeNote, p) + '<span class="n-who">' +
            pick('homeWho', ['— audience analytics, informally', '— the overseas desk, quarterly report', '— fan-mail routing, of all places']) +
            '</span></div>');
        }
      }
      // the file keeps the public stories, the home regions, the standing
      // and the evaluators' words; who she is, what she wants, her people
      // and her records live on The person and Career (v0.10.41, §89 D14)
      if ((p.status === 'idol' || p.status === 'trainee') && (p.directed || []).length) {
        html.push('<div class="note">' + KP.fillPro('Where {she} stands with the company, if you ask the people who drive the vans: ' +
          UI.esc(KP.standingOf(state, p)), p) +
          '.<span class="n-who">— the road staff, off the record</span></div>');
      }
      // the written evaluations, in the evaluators' own words — desk
      // reports (no look yet) say so in the byline (0.9.16.3)
      html.push('<div class="kicker">In their words</div>');
      evl.domains.forEach(d => {
        html.push('<div class="domain-quote">“' + UI.esc(d.line) + '”' +
          '<span class="q-who">— ' + UI.esc(d.evaluator.name) + ', ' + UI.esc(d.evaluator.role) + ' · ' + UI.esc(KP.C.TALENT_LABELS[d.domain]) +
          (d.uncertain ? ' · from the desk report, unconfirmed' : '') + '</span></div>');
      });
      html.push('<div class="note" style="margin-top:12px">“' + UI.esc(evl.recommendation) + '”' +
        '<span class="n-who">— overall recommendation' + (evl.uncertain ? ', pending a real look' : '') + '</span></div>');
      if (evl.instinct) {
        html.push('<div class="note urgent">“' + UI.esc(evl.instinct) + '”' +
          '<span class="n-who">— ' + UI.esc(KP.scoutName(state)) + ', off the record</span></div>');
      }
      if (isTrainee) {
        const notes = derivedNotes(p).concat(KP.stageRecordLines ? KP.stageRecordLines(state, p) : []);   // the stage (v0.10.37)
        if (p.status === 'trainee' && (p.hype || 0) >= 35) {
          notes.unshift((p.hype >= KP.C.HYPE.directiveThreshold
            ? '{Pos} clip counts read like a mid-tier idol’s and {she} has not debuted. The building is not the only one that noticed.'
            : '{Pos} socials are moving on their own. The public is early — or we are late.'));
        }
        if (p.status === 'idol') {
          const grp = KP.groupOf(state, p.id);
          const idle = !(grp && (grp.prep || state.week <= (grp.promoUntil || 0)));
          const auto = idle ? KP.idolFocus(state, p) : null;
          if (auto) notes.unshift('Between schedules {she} drills ' + KP.C.TALENT_LABELS[auto.domain].toLowerCase() +
            ' on {pos} own. After a debut, everyone knows the gap — including {her}.');
          else if (idle) notes.unshift('{Pos} coaches have little left to teach. What remains now is stages.');
        }
        if (notes.length) {
          html.push('<div class="kicker">Staff observations</div>');
          notes.forEach(n => html.push('<div class="note">' + UI.esc(KP.fillPro(n, p)) + '</div>'));
        }
      }
      return html.join('');
    }

    // ---- profile: the working card — attributes, plan, actions ----------
    // one truth: the chip shows the same band the report wrote (evl),
    // wearing a "?" until somebody has actually gone and looked
    const evalFrom = html.length;   // on a monitor the evaluations stand beside the staff's reading (v0.12.2, §148)
    html.push('<div class="kicker">Evaluations</div>');
    evl.domains.forEach(d => {
      const band = KP.C.BANDS.find(b => b.key === d.band);
      html.push('<div class="domain-row"><span class="dm-name">' + UI.esc(KP.C.TALENT_LABELS[d.domain]) + '</span>' +
        UI.bandChip((band ? band.label : d.band) + (d.uncertain ? '?' : ''), d.confident) + '</div>');
    });
    if (p.status === 'prospect' && evl.reportAge != null && evl.reportAge > 0) {
      html.push('<div class="pad" style="font-size:.72rem;color:var(--ink-dim);margin-top:4px">Report from ' +
        UI.esc(KP.weekLabel(state.week - evl.reportAge).text) + ' — ' + evl.reportAge + ' week' + (evl.reportAge === 1 ? '' : 's') +
        ' old. The academies keep training; another look would say if the file still tells the truth.</div>');
    }
    const evalPart = html.splice(evalFrom), readFrom = html.length;

    // the staff read (v0.9.3): personality in words, from the live
    // numbers — prospects excluded on purpose: the coaches read
    // character in the building, not from a scouting clip
    if (p.status === 'trainee' || p.status === 'idol') {
      html.push('<div class="kicker">' + UI.esc(KP.fillPro('How the staff read {her}', p)) + '</div>');
      KP.staffRead(state, p).forEach(l =>
        html.push('<div class="note">' + UI.esc(l) + '<span class="n-who">— the coaching staff, when asked directly</span></div>'));
    }

    // relationships seen so far — frictions come with their handle
    if (isTrainee) {
      const rels = relationshipLines(state, p);
      const frictions = KP.frictionPairs(state, state.roster)
        .filter(f => f.a.id === p.id || f.b.id === p.id);
      if (rels.length || frictions.length) {
        html.push('<div class="kicker">In the building</div>');
        rels.forEach(r => html.push('<div class="note">' + UI.esc(r) + '</div>'));
        frictions.forEach(f => html.push(UI.frictionCard(state, f)));
      }
    }
    {
      const readPart = html.splice(readFrom);
      html.push('<div class="dossier-cols' + (readPart.length ? '' : ' one') + '"><div class="dc-main">' + evalPart.join('') + '</div>' +
        (readPart.length ? '<div class="dc-side">' + readPart.join('') + '</div>' : '') + '</div>');
    }

    // the plan (v0.10.41, §89 D14): one line here, the controls on the
    // Training page — one place to set every trainee's week
    if (p.status === 'trainee') {
      const focus = (p.training.focus || []).map(d => KP.C.TALENT_LABELS[d]).join(' + ') || 'no focus set';
      html.push('<div class="kicker">This week’s plan</div>');
      html.push('<div class="pad" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:.78rem">' +
        '<span>' + UI.esc(focus) + ' · ' + UI.esc(p.training.intensity) + '</span>' +
        '<button class="btn small" data-action="go-tab" data-tab="talent" data-sub="training">Set it on the Training page</button></div>');
    }

    // actions for prospects
    if (p.status === 'prospect') {
      const cost = KP.signCost(state, p);
      html.push('<div class="pad" style="margin-top:16px;display:flex;gap:9px">' +
        '<button class="btn" data-action="observe" data-id="' + p.id + '">Targeted look · ' + KP.C.SCOUT.observeCost + '</button>' +
        '<button class="btn primary" data-action="sign" data-id="' + p.id + '">Sign · ' + cost + '</button>' +
        '</div>');
      const heat = UI.heatChips(state, p.id);
      if (heat) html.push('<div class="pad" style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">' + heat + '</div>');
    }

    // releasing — a hard decision, so it lives behind a confirm
    if (p.status === 'trainee') {
      const inGroup = !!KP.groupOf(state, p.id);
      html.push('<div class="pad" style="margin-top:18px">' +
        '<button class="btn danger small" data-action="release" data-id="' + p.id + '"' + (inGroup ? ' disabled' : '') + '>Release from contract</button>' +
        (inGroup ? '<div style="font-size:.68rem;color:var(--ink-dim);margin-top:6px">' + KP.fillPro('{She} is in a lineup.', p) + '</div>' : '') +
        '</div>');
    }

    // the service (v0.9.23): while he serves, the desk waits with everyone
    if (p.flags.military) {
      // the wait, read (v0.11.19, §110): a two-year chapter was a chip and a date
      const wr = KP.waitRead ? KP.waitRead(state, p) : null;
      html.push('<div class="pad" style="margin-top:18px;font-size:.72rem;color:var(--ink-dim)">In mandatory service — ' +
        (wr ? 'week ' + wr.served + ' of ' + wr.total + ', home ' : 'discharge expected ') +
        UI.esc(KP.weekLabel(p.flags.military.until).text) + '.' +
        (wr ? ' Next: ' + UI.esc(KP.waitNextWords(state, p)) + '.' : '') +
        ' The contract clock is paused. The desk has no verbs here; nobody does.</div>');
      return html.join('');
    }

    // the member desk (v0.9.20): three verbs on a contracted artist
    if (p.status === 'idol') {
      const g = KP.groupOf(state, p.id);
      const inRealGroup = g && g.type !== 'solo' && g.members.length > 1;
      const row = [];
      // the star's clock (v0.9.25): when the album conversation is live,
      // the desk can simply SAY YES
      const albumAsk = inRealGroup && (
        (state.claims || []).some(c => !c.resolved && c.type === 'soloPromise' && (c.rung || 1) >= 2 && c.personId === p.id) ||
        (KP.liveDiscourses(state) || []).some(d => d.kind === 'albumClamor' && String(d.subjectId) === String(p.id)) ||
        (g.gravity && !g.gravity.settled && g.gravity.personId === p.id && (g.gravity.rung || 1) === 2));
      // the secret (v0.9.30): once the brief lands, the desk can pay for quiet
      if (p.flags.secret && p.flags.secret.briefed && !p.flags.secret.revealed) {
        row.push('<button class="btn small' + (p.flags.protectedLife ? ' primary' : ' ghost') +
          '"' + (p.flags.protectedLife ? '' : ' style="border:1px solid var(--line)"') +
          ' data-action="protect-life" data-id="' + p.id + '">' +
          (p.flags.protectedLife ? 'Protection on · ' + KP.C.SECRET.protectCost + '/wk' : 'Protect her privacy · ' + KP.C.SECRET.protectCost + '/wk') + '</button>');
      }
      // the solo studio (v0.10.24, §87): the in-group era is a company
      // strategy — proactive, not just the answer to clamor
      if (p.soloEra) {
        row.push('<span class="chip" style="align-self:center">Solo ' + (p.soloEra.format === 'mini' ? 'mini' : 'single') +
          ' in production — drops ' + UI.esc(KP.weekLabel(p.soloEra.scheduledWeek).text) + '</span>');
      } else if (inRealGroup && g.debuted) {
        const askHot = albumAsk ? ' primary' : '';
        const cs = KP.soloEraCheck(state, p.id, 'single');
        const cm = KP.soloEraCheck(state, p.id, 'mini');
        if (cs.ok) {
          row.push('<button class="btn small' + askHot + (askHot ? '' : ' ghost') + '"' + (askHot ? '' : ' style="border:1px solid var(--line)"') +
            ' data-action="solo-era" data-format="single" data-id="' + p.id + '">Solo single · ' + cs.cost + '</button>');
        }
        if (cm.ok) {
          row.push('<button class="btn small' + askHot + (askHot ? '' : ' ghost') + '"' + (askHot ? '' : ' style="border:1px solid var(--line)"') +
            ' data-action="solo-era" data-format="mini" data-id="' + p.id + '">Solo mini · ' + cm.cost + '</button>');
        }
      }
      if (p.flags.personalHiatus) {
        // rested or not, on the button that ends it (v0.11.20, §111): the file had to be polled
        const br = KP.breakRead ? KP.breakRead(state, p) : null;
        const lock = KP.breakLock ? KP.breakLock(state, p) : null;
        const how = ' · week ' + (state.week - p.flags.personalHiatus.since) + (br ? (br.rested ? ' · rested' : ' · still resting') : '');
        // a break a story forced runs to the statement's date, and the desk cannot end it
        // (v0.11.20, §111): the button ended it the same week, and said nothing of the date
        if (lock != null) {
          row.push('<button class="btn small" disabled title="' + UI.esc('The story chose this calendar. The desk cannot shorten it.') + '">The story’s break' + how +
            // the week she is back stays on one line (seen in a browser: it broke after the month,
            // and a span around it made the button two columns), so its own spaces do not break
            ' · back&nbsp;' + UI.esc(KP.weekLabel(lock).text).replace(/ /g, '&nbsp;') + '</button>');
        } else {
          row.push('<button class="btn small' + (br && br.rested ? ' primary' : '') + '" data-action="end-break" data-id="' + p.id + '">End the personal break' + how + '</button>');
        }
      } else if (inRealGroup) {
        row.push('<button class="btn small" data-action="member-break" data-id="' + p.id + '">Grant a personal break</button>');
      }
      if (inRealGroup && g.members.length > 2) {
        row.push('<button class="btn small ghost" style="border:1px solid var(--line)" data-action="remove-lineup" data-id="' + p.id + '" data-gid="' + g.id + '">Remove from the lineup</button>');
      }
      // the career, in-house (v0.10.25, §87 F): the launch keeps her —
      // no label volunteers its star out of the lineup
      if (inRealGroup) {
        if (p.dualCareer) {
          row.push('<span class="chip" style="align-self:center">Solo career open — in-house since ' + UI.esc(KP.weekLabel(p.dualCareer.since).text) + '</span>');
        } else {
          row.push('<button class="btn small ghost" style="border:1px solid var(--line)" data-action="launch-solo" data-id="' + p.id + '">Open the solo career — in-house</button>');
        }
      }
      row.push('<button class="btn danger small" data-action="terminate" data-id="' + p.id + '">Terminate · ' + KP.terminationCost(state, p) + '</button>');
      html.push('<div class="pad" style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap">' + row.join('') + '</div>');
    }
    return html.join('');
  };

  function derivedNotes(p) {
    const d = KP.derived(p);
    const notes = [];
    if (p.liveExp >= 15) {
      if (d.stagePresence >= 68) notes.push('On stage {she} becomes larger than the practice room ever suggested. Presence is real, and it is {hers}.');
      else if (d.stagePresence <= 38) notes.push('The stage still shrinks {her}. More live reps, or the right concept, may change that.');
    }
    if (d.leadership >= 66) notes.push('Staff and trainees both drift toward {her} when something needs deciding. Leadership is emerging on its own.');
    if (d.liveReliability >= 68) notes.push('Whatever else happens, {she} delivers live. The broadcast staff love {her}.');
    if (p.mediaExp >= 12 && d.varietySkill >= 62) notes.push('Cameras and interviews come easily. Variety would take {her} tomorrow.');
    if (p.flags.privateNote) notes.push('Has a life outside the building. It has not been a work matter, and it is not our business unless it becomes one.');
    return notes;
  }

  function relationshipLines(state, p) {
    const out = [];
    const rels = state.relationships || {};
    state.roster.forEach(otherId => {
      if (otherId === p.id) return;
      const other = state.people[otherId];
      const rel = rels[KP.pairKey(p, other)];
      if (!rel || rel.state == null) return;
      if (rel.state === 'close') out.push('Close with ' + KP.displayName(other) + ' — they bring out the best in each other.');
      if (rel.state === 'friendly') out.push('Gets on well with ' + KP.displayName(other) + '.');
    });
    return out.slice(0, 3);
  }
})(typeof window !== 'undefined' ? window : globalThis);
