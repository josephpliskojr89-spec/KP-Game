/* Versioned saves + the migration chain. Saves are sacred: every future
   schema change adds a one-shot, version-gated migration here. Stamping is
   forward-only — a rolled-back client never un-stamps a newer save. */
(function (root) {
  'use strict';
  const KP = root.KP = root.KP || {};

  KP.versionLt = function (a, b) {
    const pa = String(a || '0.0.0').split('.').map(Number);
    const pb = String(b || '0.0.0').split('.').map(Number);
    // four parts (0.9.35.2): patch releases can carry migrations too —
    // a 3-part compare made 0.9.35.1 == 0.9.35.2 and skipped the chain
    for (let i = 0; i < 4; i++) {
      if ((pa[i] || 0) < (pb[i] || 0)) return true;
      if ((pa[i] || 0) > (pb[i] || 0)) return false;
    }
    return false;
  };

  // The chain. Each entry: { v, fn(state) } applied in order when save < v.
  const MIGRATIONS = [
    // v0.2.0 — the comeback loop. Backfills release/popularity fields on
    // debuted groups and repairs the idol-fatigue accumulation bug (idols
    // kept their training intensity with no recovery path after debut).
    { v: '0.2.0', fn: function (state) {
      state.objectiveHistory = state.objectiveHistory || [];
      const g = state.group;
      if (g && g.debuted && g.results) {
        g.releases = g.releases || [{
          week: g.results.week, songTitle: g.results.songTitle,
          conceptId: g.results.conceptId, reception: g.results.reception,
          receptionBand: g.results.receptionBand,
          chartPeak: g.results.chartPeak != null ? g.results.chartPeak
            : Math.max(1, Math.min(100, Math.round(104 - g.results.reception))),
          chartWeeks: g.results.chartWeeks != null ? g.results.chartWeeks
            : Math.max(0, Math.round((g.results.reception - 28) / 6)),
          isDebut: true,
        }];
        if (g.results.isDebut == null) g.results.isDebut = true;
        if (g.popularity == null) g.popularity = Math.max(0, Math.min(100, Math.round(15 + g.results.reception * 0.75)));
        if (g.lastReleaseWeek == null) g.lastReleaseWeek = g.results.week;
        if (g.promoUntil == null) g.promoUntil = g.results.week + 4;
        // a comeback needs a locked plan to exist, so a stale prep is cleared
        if (g.prep && g.debuted && g.results.week >= (g.prep.scheduledWeek || 0)) g.prep = null;
        // fatigue repair, narrated in the fiction
        let repaired = false;
        g.members.forEach(id => {
          const p = state.people[id];
          if (p && p.status === 'idol' && p.fatigue > 65) { p.fatigue = 60; repaired = true; }
        });
        if (repaired) {
          state.inbox = state.inbox || [];
          state.inbox.unshift({
            kind: 'health', week: state.week, read: false,
            id: 'm' + (state.nextMsgId++),
            text: 'Management review: post-debut schedules had never been rebalanced, and the members were running on empty. Rest days are now built into the promotion calendar. They finally slept.',
          });
        }
      }
    } },
    // v0.2.1 — formats, rollout focus, comeback labels. Backfills old
    // preps/releases as singles and repairs any comeback report that was
    // mislabeled with debut wording (owner-reported).
    { v: '0.2.1', fn: function (state) {
      const g = state.group;
      if (!g) return;
      if (g.prep) {
        if (!g.prep.format) g.prep.format = 'single';
        if (!g.prep.focus) g.prep.focus = 'musicShows';
      }
      if (g.debuted && !g.promoFocus) g.promoFocus = 'musicShows';
      (g.releases || []).forEach(r => {
        if (!r.format) { r.format = 'single'; r.tracks = 2; }
      });
      if (g.results) {
        if (!g.results.format) g.results.format = 'single';
        if (g.results.isDebut === false) {
          g.results.receptionLabel =
            KP.C.COMEBACK.bandLabels[g.results.receptionBand] || g.results.receptionLabel;
        }
      }
    } },
  ];

  // v0.2.2 — one group becomes many. The single group moves into
  // state.groups[] with an id; its demos ride along; the open objective
  // learns which group it concerns.
  MIGRATIONS.push({ v: '0.2.2', fn: function (state) {
    state.groups = state.groups || [];
    state.nextGroupId = state.nextGroupId || 1;
    if (state.group) {
      const g = state.group;
      g.id = g.id || ('g' + (state.nextGroupId++));
      g.releases = g.releases || [];
      g.demos = state.demos || null;
      state.groups.push(g);
      delete state.group;
      delete state.demos;
      if (state.objective && state.objective.type === 'comeback' && !state.objective.groupId) {
        state.objective.groupId = g.id;
      }
    }
  } });

  // v0.2.3 — the open agency. Fiscal tracking begins; the signing cap is
  // computed (capped only until first debut), so no data change needed.
  MIGRATIONS.push({ v: '0.2.3', fn: function (state) {
    state.fiscal = state.fiscal || {
      monthStartBudget: state.budget, pressure: 0, monthSignings: 0,
    };
  } });

  // v0.3.1 — the age curve moved (15-16 is the norm now, floor 14) and
  // the owner asked for the scouting board to be reborn under it. The
  // signed roster is untouched — those people are the save's story.
  MIGRATIONS.push({ v: '0.3.1', fn: function (state) {
    if (!state.prospects || !state.rngState) return;
    const rng = KP.Rng.fromState(state.rngState);
    state.prospects.forEach(id => {
      (state.rivals || []).forEach(r => { delete r.interest[id]; });
      delete state.people[id];
    });
    state.prospects = [];
    const usedNames = new Set(Object.values(state.people).map(p => p.name.given.toLowerCase()));
    KP.resetIds(state.nextPersonId || 1);
    const count = rng.int(KP.C.GEN.prospectCount[0], KP.C.GEN.prospectCount[1]);
    let hot = null;
    for (let i = 0; i < count; i++) {
      const p = KP.generatePerson(rng, { status: 'prospect', usedNames });
      state.people[p.id] = p;
      state.prospects.push(p.id);
      if (!hot || p.talents.charisma.cur > hot.talents.charisma.cur) hot = p;
    }
    state.nextPersonId = KP.peekNextId();
    if (hot) (state.rivals || []).forEach(r => { r.interest[hot.id] = 2; });
    state.rngState = rng.state();
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'scouting', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Scout Im cleared the board and rebuilt it overnight: “The academies are full of fourteen- and fifteen-year-olds — that is where the industry looks now, so that is where we look. Fresh reports on your desk. The old files are archived, not mourned.”',
    });
  } });

  // v0.4.0 — the living world. Existing rivals gain prestige, running acts
  // and a debut calendar; the scene chart and the fan feed switch on. All
  // through the same seeding path a new game uses.
  MIGRATIONS.push({ v: '0.4.0', fn: function (state) {
    if (!state.rngState) return;
    const rng = KP.Rng.fromState(state.rngState);
    KP.seedIndustry(state, rng);
    state.rngState = rng.state();
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The industry desk has expanded: the trade wires, the weekly scene chart, and — heaven help us — the fan forums now run on your monitors. The other companies were always out there working. Now you get to watch them do it.',
    });
  } });

  // v0.4.1 — the five-band ladder. No data changes (bands are read, not
  // stored — Law 2), but dossier language shifts mid-save, so the
  // evaluation department says so.
  MIGRATIONS.push({ v: '0.4.1', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The evaluation department has recalibrated its rubric: five grades now, with “Capable” between Developing and Strong. Coach Baek: “Half the roster was neither learning nor excelling and the old forms had no word for it. Now we have the word.” Existing reads have been restated — nobody got better or worse overnight, only described more honestly.',
    });
  } });

  // v0.4.2 — the schedule breathes. The v0.2.0 letter promised rest days;
  // the calendar never actually scheduled them, and debuted rosters ran
  // pinned on fumes. Contractual rest now exists — and the repair honors
  // the old promise: exhausted idols finally sleep.
  MIGRATIONS.push({ v: '0.4.2', fn: function (state) {
    let repaired = false;
    (state.groups || []).forEach(g => {
      if (!g.debuted) return;
      g.members.forEach(id => {
        const p = state.people[id];
        if (p && p.status === 'idol' && p.fatigue > 55) { p.fatigue = 50; repaired = true; }
      });
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'health', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'A management audit found what the members already knew: the release calendar never actually contained the rest days it promised. Effective immediately, promotion cool-downs are contractual — after every cycle the schedule closes and stays closed.' +
        (repaired ? ' The current roster was sent home for a real week off. They slept like the debt it was.' : ''),
    });
  } });

  // v0.4.3 — rivals with faces. Existing rival acts gain real member
  // rosters through the same seeding path; the desk announces its files.
  MIGRATIONS.push({ v: '0.4.3', fn: function (state) {
    if (!state.rngState) return;
    const rng = KP.Rng.fromState(state.rngState);
    KP.seedIndustry(state, rng);
    state.rngState = rng.state();
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The industry desk finished its artist files: every active group on the scene now has member profiles on record — names, ages, faces. Including, where it stings, the ones who used to be on our board.',
    });
  } });

  // v0.4.4 — one chart. Peak positions used to come from a pre-scene-chart
  // formula and could contradict the chart the player watched (owner: a
  // #1 song showing "peaked #41"). Releases still on the chart sync to
  // their entry's true tracked peak; older records are reconciled onto
  // the scene-chart scale. Narrated as the data team cleaning house.
  MIGRATIONS.push({ v: '0.4.4', fn: function (state) {
    const entryFor = (gId, week) => ((state.chart && state.chart.entries) || [])
      .find(e => e.isPlayer && e.groupId === gId && e.entered === week);
    const plausible = rec => Math.max(1, Math.min(40, Math.round(1 + Math.max(0, 75 - rec) / 5)));
    let touched = false;
    (state.groups || []).forEach(g => {
      (g.releases || []).forEach(rel => {
        const e = entryFor(g.id, rel.week);
        const fixed = (e && e.peakPos != null) ? e.peakPos : plausible(rel.reception);
        if (rel.chartPeak !== fixed) { rel.chartPeak = fixed; touched = true; }
        if (e) rel.chartWeeks = e.weeksOn + 1;
      });
      if (g.results && g.results.chartPeak != null) {
        const e = entryFor(g.id, g.results.week);
        const fixed = (e && e.peakPos != null) ? e.peakPos : plausible(g.results.reception);
        if (g.results.chartPeak !== fixed) { g.results.chartPeak = fixed; touched = true; }
        if (e) g.results.chartWeeks = e.weeksOn + 1;
      }
    });
    if (touched) {
      state.inbox = state.inbox || [];
      state.inbox.unshift({
        kind: 'company', week: state.week, read: false,
        id: 'm' + (state.nextMsgId++),
        text: 'The data team reconciled the chart archives: peak positions in every discography now come from the scene chart itself — the one on your Industry desk — instead of a legacy market report that never agreed with it. Songs that hit number one finally say so.',
      });
    }
  } });

  // v0.5.0 — the national chart. The wider world materializes at low
  // resolution: a mainstream pool seeds, releases still alive on the
  // scene chart begin national tracking today at their current heat, and
  // finished records get a defensible estimate. Milestone letters earned
  // at first stamp are delivered, not swallowed.
  MIGRATIONS.push({ v: '0.5.0', fn: function (state) {
    if (!state.rngState) return;
    const rng = KP.Rng.fromState(state.rngState);
    KP.seedNational(state, rng);
    // live scene entries join the national board at their current score
    ((state.chart && state.chart.entries) || []).forEach(e => {
      const ne = KP.nationalEnter(state, {
        title: e.title, act: e.act, company: e.company,
        isPlayer: e.isPlayer, groupId: e.groupId,
        score: e.score, entered: e.entered,
      });
      ne.weeksOn = e.weeksOn || 0;
    });
    const milestones = KP.chartStamp(state);
    // finished records: a defensible estimate against today's field
    const estimate = rec => Math.max(2, Math.min(60,
      1 + KP.nationalPositions(state).filter(e => e.score > rec + 8).length + 2));
    (state.groups || []).forEach(g => {
      (g.releases || []).forEach(rel => {
        if (rel.nationalPeak == null) {
          rel.nationalPeak = estimate(rel.reception);
          rel.nationalWeeks = rel.chartWeeks || 1;
        }
      });
      if (g.results && g.results.nationalPeak == null) {
        g.results.nationalPeak = estimate(g.results.reception);
        g.results.nationalWeeks = g.results.chartWeeks || 1;
      }
    });
    state.rngState = rng.state();
    state.inbox = state.inbox || [];
    milestones.reverse().forEach(n => {
      n.week = state.week; n.read = false; n.id = 'm' + (state.nextMsgId++);
      state.inbox.unshift(n);
    });
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The industry desk now carries the NATIONAL chart — the whole market, the arena acts, the names your trainees grew up on. The scene chart is your lane; the national board is the mountain. Anything of ours still charting starts being tracked there today.',
    });
  } });

  // v0.6.0 — the world remembers. Memory switches on, and the clippings
  // file opens ALREADY FULL: existing reputation, sensations and breakout
  // histories become the narratives the world would have formed by now.
  MIGRATIONS.push({ v: '0.6.0', fn: function (state) {
    state.memory = state.memory || [];
    const M = KP.C.MEMORY;
    // company identity from standing reputation
    const rep = (state.company && state.company.reputation) || {};
    [['vocal', 'vocalHouse'], ['performance', 'performanceHouse'],
      ['starMaker', 'starMaker'], ['girlGroup', 'hitFactory']].forEach(([repKey, key]) => {
      if ((rep[repKey] || 0) >= M.repPedigreeAt) KP.recordEvidence(state, key, 'company', 'player');
    });
    // sensations already on the record
    (state.groups || []).forEach(g => {
      (g.releases || []).forEach(rel => {
        if (rel.reception >= 75) KP.recordEvidence(state, 'monsterRookies', 'group', g.id);
      });
    });
    // breakout histories → counts → it-girl where earned
    Object.values(state.people || {}).forEach(p => {
      const n = (p.history || []).filter(h => /Named the breakout/.test(h.text)).length;
      if (n > 0) {
        p.breakoutCount = Math.max(p.breakoutCount || 0, n);
        if (p.breakoutCount >= M.breakoutFormAt) KP.recordEvidence(state, 'itGirl', 'idol', p.id);
      }
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The desk opened a clippings file: what the public says about this company, its groups, and its artists — and why it says it. Reputations now persist, strengthen with evidence, fade without it, and change how the next release is read. The current conversation is on the Industry page. It was not empty on day one; you have been building it for years.',
    });
  } });

  // v0.6.1 — the whole world has a story. Social numbers mint from who
  // each person already is, HERE, at a fixed moment — the mint reads
  // mutable facts, so leaving it to "first look" would make the number
  // depend on when somebody looked. Rival identities seed through
  // seedIndustry on the same pass.
  MIGRATIONS.push({ v: '0.6.1', fn: function (state) {
    if (!state.rngState) return;
    const rng = KP.Rng.fromState(state.rngState);
    KP.seedIndustry(state, rng);   // idempotent; adds rival identity narratives
    state.rngState = rng.state();
    KP.mintSocialAll(state);
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Two expansions from the desk: the clippings file now covers the WHOLE scene — what the world says about every company and every group, on their cards — and every artist profile now shows the number everyone else already sees: followers. Watch which of your people the public is actually following. It will not match the org chart.',
    });
  } });

  // v0.6.2 — the discourse. No structural backfill needed (storms only
  // exist once they ignite); the desk announces the new job.
  MIGRATIONS.push({ v: '0.6.2', fn: function (state) {
    state.discourses = state.discourses || [];
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The PR desk is live. When something about your people starts trending — overwork worries, tabloid rumors, styling discourse, a fancam wave — it appears at the top of the Feed with your options. A warning from the desk veterans: most storms die on their own, a statement can feed one, and the internet remembers legal threats. Ignoring things is a skill.',
    });
  } });

  // v0.6.3 — the rollout desk. Old single-focus promotion converts to a
  // plan in the same spirit; mid-flight preps and promos keep moving.
  MIGRATIONS.push({ v: '0.6.3', fn: function (state) {
    const map = {
      musicShows: [['musicShow', 'radio'], ['musicShow', 'radio'], ['musicShow', 'radio'], ['musicShow', 'radio']],
      variety: [['variety', 'radio'], ['variety', 'radio'], ['variety', 'radio'], ['variety', 'radio']],
      fanCare: [['fanSign', 'livestream'], ['fanSign', 'livestream'], ['fanSign', 'livestream'], ['fanSign', 'livestream']],
    };
    (state.groups || []).forEach(g => {
      if (g.prep && !g.prep.rollout) {
        g.prep.rollout = (map[g.prep.focus] || KP.C.ROLLOUT.DEFAULT).map(w => w.slice());
      }
      if (g.debuted && !g.rollout) {
        g.rollout = (map[g.promoFocus] || KP.C.ROLLOUT.DEFAULT).map(w => w.slice());
        g.promoGrace = g.promoFocus === 'fanCare' ? 8 : 0;
      }
    });
    // 0.6.1/0.6.2 saves may carry never-viewed profiles — mint them now
    KP.mintSocialAll(state);
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The rollout desk is open: every release now locks with a week-by-week promotion plan — two bookings a week, each with a bill and a payoff. Music shows make stages (and occasionally the encore clip that makes a career), variety makes faces, fan signs make loyalty, the challenge makes reach, and rest makes the next week possible. They cannot be everywhere. That is the job.',
    });
  } });

  // v0.6.4 — the release war. Feud ledgers open empty; the calendar desk
  // announces itself. Announcements accrue naturally from here.
  MIGRATIONS.push({ v: '0.6.4', fn: function (state) {
    (state.groups || []).forEach(g => { g.feuds = g.feuds || {}; });
    state.weekReleases = state.weekReleases || [];
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The calendar desk is live: rival comebacks are announced ahead of time now, and your locked dates go public the moment the teasers cut. Fair warning from the veterans — in this industry, a public date is an invitation. Some companies RSVP.',
    });
  } });

  // v0.6.5 — the music-show ecosystem. Generic "music show" bookings
  // become the three named stages, rotated in the staff's spirit; the
  // trophy shelf starts empty and honest.
  MIGRATIONS.push({ v: '0.6.5', fn: function (state) {
    const ROTATION = ['popWave', 'countdown', 'primeStage'];
    const convert = plan => {
      if (!Array.isArray(plan)) return;
      plan.forEach((wk, i) => {
        if (!Array.isArray(wk)) return;
        wk.forEach((a, j) => { if (a === 'musicShow') wk[j] = ROTATION[i % ROTATION.length]; });
      });
    };
    (state.groups || []).forEach(g => {
      convert(g.rollout);
      if (g.prep) convert(g.prep.rollout);
      g.trophies = g.trophies || {};
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The show desk is open: “a music show” was never one thing. The Countdown is the Sunday institution the fandoms move armies for, Prime Stage is where performers get measured, and Pop Wave takes chances on new faces. Book them by name now — and know that every week, ONE act on those stages goes home with the trophy. It is about time it was us.',
    });
  } });

  // v0.6.6 — regional popularity. Debuted groups did not start existing
  // overseas today: their maps seed from what they already built (home
  // fanbase × the last concept's resonance), then live from here.
  MIGRATIONS.push({ v: '0.6.6', fn: function (state) {
    (state.groups || []).forEach(g => {
      if (g.regions || !g.debuted) return;
      g.regions = {};
      const lastRelease = (g.releases || [])[g.releases ? g.releases.length - 1 : 0];
      const conceptId = lastRelease ? lastRelease.conceptId : 'bright';
      KP.C.REGIONS.forEach(r => {
        g.regions[r.id] = KP.clamp(
          (g.popularity || 0) * 0.5 * KP.affinity(conceptId, r.id), 0, 100);
      });
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The overseas desk delivered its first real report: the map, per group — Japan, Greater China, Southeast Asia, North America, Latin America, Europe. Concepts travel differently, members have corners of the world that simply love them, and warm regions buy records. The word “tour” is not in the budget yet. The desk keeps saying it anyway.',
    });
  } });

  // v0.6.7 — creative direction. Groups that already release in one
  // lane walk in with the brief (and the streak) they earned; everyone
  // else starts with the field open.
  MIGRATIONS.push({ v: '0.6.7', fn: function (state) {
    (state.groups || []).forEach(g => {
      if (g.concept !== undefined) return;
      const rels = g.releases || [];
      let run = 0;
      const last = rels.length ? rels[rels.length - 1].conceptId : null;
      for (let i = rels.length - 1; i >= 0 && rels[i].conceptId === last; i--) run++;
      g.concept = (last && run >= 2) ? last : null;
      g.conceptRun = g.concept ? run : 0;
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The A&R desk formalized something the building already did by feel: each group can commit to a CREATIVE DIRECTION, set on its page. With a brief, the producers pitch to it — most demos in the lane and a little sharper for it, one stretch, one wildcard they will push regardless. Stay consistent and the sound becomes the group. Change lanes after that, and the internet will have opinions.',
    });
  } });

  // v0.6.8 — the road. No structural backfill (tours only exist once
  // booked); the touring desk and the PR desk's new file announce
  // themselves.
  MIGRATIONS.push({ v: '0.6.8', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Two openings from the desk. The TOURING DESK is live in the Studio: pick a venue scale you can fill, legs the map has earned, a pacing with a human cost, and a setlist with a point — every leg reports honestly, sold out or soft. And the PR desk opened a new file: POSTING INCIDENTS. Idols post. Tired idols post carelessly. When a caption reads wrong in daylight, your options will be on the Feed desk.',
    });
  } });

  // v0.7.0 — the fandom era. Rival idols get the stage names they always
  // had (deterministic, half the lineup); the fandom, deals and award
  // desks open. Everything else accrues from live play.
  MIGRATIONS.push({ v: '0.7.0', fn: function (state) {
    Object.values(state.people || {}).forEach(p => {
      if (p.status !== 'rival' || !p.flags || !p.flags.rivalNative || p.name.stage) return;
      if (KP.hash01([state.seed, p.id, 'rivalstage'].join('|')) < 0.5) {
        const sugg = KP.suggestStageNames(state, p);
        if (sugg.length) p.name.stage = sugg[Math.floor(
          KP.hash01([state.seed, p.id, 'stagepick'].join('|')) * sugg.length)];
      }
    });
    state.deals = state.deals || [];
    state.dealOffers = state.dealOffers || [];
    state.awardHistory = state.awardHistory || [];
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Three desks opened this morning. FANDOM: when a group’s room is big enough, the fan cafés will hold a naming vote — an organized fandom votes on music shows, buys records, and floods bad tags with fancams. BRANDS: ambassador offers will find your most wanted faces; the visual role sends invoices now. AWARDS: nominations drop at week 44, the ceremony is week 47, and the jury reads the whole year. One more thing — the other companies’ idols have always had stage names. The files now show them.',
    });
  } });

  // v0.7.1 — the inner life. Debuted groups get their room charts (the
  // dorm always existed; the files now show it); the Monday meeting
  // calendar starts; everything else is hash-truth needing no backfill.
  MIGRATIONS.push({ v: '0.7.1', fn: function (state) {
    (state.groups || []).forEach(g => { if (g.debuted) KP.assignRooms(state, g); });
    state.execNotes = state.execNotes || [];
    state.nextMeetingWeek = state.nextMeetingWeek || (state.week + 4);
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'A quieter update from the desk, maybe the most important one: the files finally show WHO these people are. Dossiers carry what they do off the clock and what each of them actually wants. The dorm room charts are posted (roommates shape chemistry — and can be reshuffled, for a price). The fans’ recurring accounts now sign their posts. Idols’ paid-message screenshots reach the feed — read them; they tell you how she really is. And the executive has started holding a Monday meeting. What you say there goes on the record. The record gets checked.',
    });
  } });

  // v0.7.3 — the timeline. The feed cast opens its ledger; everything
  // else (selca days, birthdays, clips) is calendar hash-truth.
  MIGRATIONS.push({ v: '0.7.3', fn: function (state) {
    state.feedCast = state.feedCast || {};
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The social desk’s weekly briefing got thicker: the recurring fan accounts now pick FAVORITES (a viral moment gets a girl adopted by an account with reach — and a scandal gets her quietly dropped, which stings more). Selca day runs monthly, industry-wide. Birthday weeks trend on their own schedule — a devoted fandom funds the subway ad. Livestream weeks leave clips the timeline keeps. Check the Feed every week; it is where the era actually lives.',
    });
  } });

  // v0.7.4 — the people. Voices and moods are hash/state-derived, so
  // nothing structural to backfill: the letter is the migration.
  MIGRATIONS.push({ v: '0.7.4', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'A memo from the staff floor, unsigned: “We spend more hours with these girls than their families do. We know who talks bluntly and who talks in jokes, who stays late because the chorus isn’t right yet and who goes quiet before anything shows in a number. Starting this week, that goes in the file.” Expect one or two moments from inside their week, every week — and a mood word on every roster card that reads the person, not just the schedule.',
    });
  } });

  // v0.7.5 — the tracklist. Old releases keep their track COUNT only
  // (no invented history); every record from here carries a real list.
  MIGRATIONS.push({ v: '0.7.5', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'A&R restructure, effective immediately: records now ship with FULL tracklists. Singles ride on the title; minis open one credit slot, full albums two — a b-side that belongs to one member alone, or to a unit small enough to have chemistry. The staff notes on every artist file got a rewrite too (the old boilerplate was showing its seams). Whose name goes on track 3 is now a decision, and the fans will treat it like one.',
    });
  } });

  // v0.8.0 — the stage door. The exec's private ledger becomes the
  // general claims store; a pending Monday question re-opens as a
  // scene. Nothing is lost; everything is re-addressed.
  MIGRATIONS.push({ v: '0.8.0', fn: function (state) {
    state.claims = state.claims || [];
    (state.execNotes || []).forEach(c => {
      state.nextClaimId = (state.nextClaimId || 0) + 1;
      state.claims.push(Object.assign({ id: 'cl' + state.nextClaimId,
        subject: { kind: 'exec' }, resolved: c.resolved || null }, c));
    });
    delete state.execNotes;
    state.scenes = state.scenes || [];
    if (state.execQuestion) {
      const q = state.execQuestion;
      KP.openScene(state, { kind: 'execQuestion', q,
        expiresWeek: state.week + KP.C.MEETING.ignoreAfterWeeks - 1 });
      delete state.execQuestion;
    }
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Facilities memo, filed without comment: the frosted-glass door to your office has been replaced with one that opens. Anything waiting on your answer — the executive today; other people soon — now holds on the Desk under one rail, and every promise you make goes into one ledger that gets checked, whoever holds the receipt. The staff have started calling it the stage door. Nobody remembers who started it.',
    });
  } });

  // v0.8.2 — the office door opens. Nothing structural: the door
  // reads state that already exists. The letter announces the era.
  MIGRATIONS.push({ v: '0.8.2', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The road manager mentions it in passing, like it is nothing: “The girls know your door opens now.” Expect knocks — a request, a confession, a challenge, and sooner or later the one they all rehearse: is there a plan for me? What you say goes on HER record, and she checks it the way the executive checks yours. Some of the weekly moments will put a call on your desk now too. The staff notes were always watching the roster. Now the roster watches back.',
    });
  } });

  // v0.8.3 — standing & scars. Derived truths, nothing to backfill.
  MIGRATIONS.push({ v: '0.8.3', fn: function (state) {
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Three additions to the files, per the staff floor. One: where each girl STANDS with this office is now written down — the road staff always knew; now the dossier says it, and it decides things morale never could (whether her apology reads as real; whether the room follows its leader through a hard week). Two: a storm that boils over leaves a mark that outlasts the morale hit — she will be carrying it for a while, and how her return gets played will be your call. Three: debut anniversaries are on the calendar now, which they always should have been. The café banners change at midnight.',
    });
  } });

  // v0.8.4 — the building, boy groups, and the company's own names.
  MIGRATIONS.push({ v: '0.8.4', fn: function (state) {
    // everyone who exists predates the boys — stamp the record
    Object.values(state.people || {}).forEach(p => { if (!p.gender) p.gender = 'f'; });
    (state.groups || []).forEach(g => { if (!g.gender) g.gender = 'f'; });
    (state.rivals || []).forEach(r => (r.acts || []).forEach(a => { if (!a.gender) a.gender = 'f'; }));
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Structural memo, long overdue, three items. One: the building gets NAMES — a road manager per group (rivals can and will poach the good ones), the head vocal coach on the record, and an executive who, it turns out, has taste and a board to answer to; expect board season yearly and, someday, a pet project of their own. Two: the open auditions now run both halls — boys are on the scouting board, and a second lineup can be a BOY group (one group, one gender; the exec was very clear). Three: naming rights come home — group names and record titles can be yours, typed by hand, with the marketing team’s pitches demoted to suggestions.',
    });
  } });

  // v0.9.0 — contracts & the clock. Existing idols get their sevens
  // backdated to their debut; the calendar finally has an end of it.
  MIGRATIONS.push({ v: '0.9.0', fn: function (state) {
    (state.groups || []).forEach(g => {
      if (!g.debuted) return;
      (g.members || []).forEach(id => {
        const p = state.people[id];
        if (p && p.status === 'idol' && !p.contract) {
          p.contract = { start: g.debutWeek || 1, years: 7, term: 1 };
        }
      });
    });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'company', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'Legal circulated a one-page memo that changes the weight of everything: the exclusive contracts now have DATES on them. Seven years from debut, renewal window at five — and the renewal is a conversation, not a form. It reads the whole ledger: the doors you answered, the promises you kept, the ones you did not. Most will re-sign. Some will name a price. And someone this company truly failed can, for the first time, decide to leave. Every quiet week just started counting.',
    });
  } });

  // v0.9.2 — the files catch up with the calendar. v0.9.1 started the
  // personal clock but only from that week forward: saves that lived
  // through seasons before it have everyone frozen at their signing age.
  // Count the birthdays each person already lived through (anchored to
  // their first history entry — signing day or day one in the building —
  // or, for rival natives with no file, their act's debut) and apply
  // them. Prospects are skipped: board leads churn in weeks. Saves that
  // played a stretch under 0.9.1 may see a rare +1 over-count for a
  // birthday that ticked in that window — accepted, one-time, and only
  // for updates taken mid-year.
  MIGRATIONS.push({ v: '0.9.2', fn: function (state) {
    const wpy = KP.C.WEEKS_PER_YEAR;
    const actAnchor = {};
    (state.rivals || []).forEach(r => (r.acts || []).forEach(a =>
      (a.members || []).forEach(id => {
        if (actAnchor[id] == null) actAnchor[id] = Math.max(0, a.debutWeek || 0);
      })));
    let aged = 0;
    Object.values(state.people || {}).forEach(p => {
      if (p.status === 'prospect') return;
      const anchor = (p.history && p.history.length) ? p.history[0].week
        : (actAnchor[p.id] != null ? actAnchor[p.id] : null);
      if (anchor == null) return;
      const bw = KP.birthWeekOf(state, p);
      let crossed = 0;
      for (let w = anchor + 1; w <= state.week; w++) {
        if (((w - 1) % wpy) + 1 === bw) crossed++;
      }
      if (crossed > 0) { p.age += crossed; aged++; }
    });
    if (aged) {
      state.inbox = state.inbox || [];
      state.inbox.unshift({
        kind: 'company', week: state.week, read: false,
        id: 'm' + (state.nextMsgId++),
        text: 'HR flagged a filing error nobody wants to own: every age in the building was frozen at signing day. The files have been corrected — every birthday since is now on the record. Several people walked past the notice board, did the math, and had a quiet moment about it. The maknae would like everyone to know the title still holds.',
      });
    }
  } });

  MIGRATIONS.push({ v: '0.9.19', fn: function (state) {
    // the paper clock (v0.9.19): every trainee in an old save gets the
    // standard three-year term, backdated to their real signing week —
    // long-tenured rooms will see renewals reach the desk soon, which
    // is the point
    let stamped = 0;
    (state.roster || []).forEach(id => {
      const p = (state.people || {})[id];
      if (!p || p.status !== 'trainee' || p.traineeContract) return;
      const start = p.signedWeek != null ? p.signedWeek : Math.max(1, state.week - KP.C.WEEKS_PER_YEAR);
      // terms already served roll the clock forward, not out the door
      const wpy = KP.C.WEEKS_PER_YEAR;
      const termWeeks = KP.C.TRAINEE_CONTRACT.years * wpy;
      const served = Math.max(0, state.week - start);
      const term = Math.floor(served / termWeeks) + 1;
      p.traineeContract = { start: start + (term - 1) * termWeeks, years: KP.C.TRAINEE_CONTRACT.years, term };
      stamped++;
    });
    if (stamped) {
      state.inbox = state.inbox || [];
      state.inbox.unshift({
        kind: 'company', week: state.week, read: false,
        id: 'm' + (state.nextMsgId++),
        text: 'Legal standardized the trainee paperwork to the industry-normal three-year term, backdated to each signing. ' + stamped + ' file' + (stamped === 1 ? '' : 's') + ' updated. The ones near the end of a term will reach your desk when the clock does.',
      });
    }
  } });

  MIGRATIONS.push({ v: '0.9.23', fn: function (state) {
    // the service (v0.9.23): the law existed all along — the files just
    // never had a page for it. Male artists already past the deadline
    // age are recorded as having completed service in early-career gaps
    // the paperwork never captured (the age-backfill's cousin). Men in
    // the window get nothing stamped: their papers reach the Desk on
    // the ordinary schedule, which is the feature arriving.
    let stamped = 0;
    Object.values(state.people || {}).forEach(p => {
      if (p.gender !== 'm' || p.status !== 'idol') return;
      if (p.serviceDone || (p.flags && p.flags.military)) return;
      if (p.age >= KP.C.MIL.deadlineAge) { p.serviceDone = 'prior'; stamped++; }
    });
    if (stamped) {
      state.inbox = state.inbox || [];
      state.inbox.unshift({
        kind: 'company', week: state.week, read: false,
        id: 'm' + (state.nextMsgId++),
        text: 'Legal finished a records reconciliation nobody asked about out loud: military service pages were missing from every artist file. ' + stamped + ' male artist' + (stamped === 1 ? '' : 's') + ' past the enlistment deadline ' + (stamped === 1 ? 'is' : 'are') + ' now recorded as having completed service during early-career gaps the old paperwork never captured. Files for the ones still inside the window were left blank on purpose — those papers will reach your desk the ordinary way, which legal wants you to know is soon.',
      });
    }
  } });

  MIGRATIONS.push({ v: '0.9.24', fn: function (state) {
    // the rise and fall (v0.9.24): the scene gets a memory. Old saves
    // arrive mid-conversation — the wave is declared to be the starting
    // generation, veterans (two-plus years on the boards) are stamped
    // to the wave before it, and the trades start publishing in January.
    const G = KP.C.RISEFALL.GEN;
    const wpy = KP.C.WEEKS_PER_YEAR;
    state.gen = state.gen ||
      { n: G.start, since: state.week - 2 * wpy, landmarks: [], torch: false };   // mid-wave
    const stamp = (obj, debutWeek) => {
      if (obj.gen) return;
      obj.gen = (debutWeek != null && state.week - debutWeek > 2 * wpy) ? G.start - 1 : G.start;
    };
    (state.rivals || []).forEach(r => (r.acts || []).forEach(a => stamp(a, a.debutWeek)));
    (state.groups || []).forEach(g => { if (g.debuted) stamp(g, g.debutWeek); });
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      kind: 'industry', week: state.week, read: false,
      id: 'm' + (state.nextMsgId++),
      text: 'The trades are formalizing what the fans always did loosely: generation numbers on every act, an annual power ranking every January, and era labels on every letterhead. The first ranking issue is already at the printer. Nobody asked the acts how they feel about carrying a number. That is what makes it journalism.',
    });
  } });

  MIGRATIONS.push({ v: '0.9.35.2', fn: function (state) {
    // the major door's boy flagship carried concept 'fierce' — never a
    // real concept id (latent since v0.9.28; detonated at the office-
    // door challenge). Heal any group or release wearing a concept the
    // book does not have.
    (state.groups || []).forEach(g => {
      if (g.concept && !KP.conceptById(g.concept)) g.concept = 'dark';
      (g.releases || []).forEach(r => {
        if (r.conceptId && !KP.conceptById(r.conceptId)) r.conceptId = 'dark';
      });
    });
  } });

  MIGRATIONS.push({ v: '0.9.37', fn: function (state) {
    // archetype gifts stacked ceiling bumps past 100 (latent since the
    // gift table; found by the longhaul when a lateBloomer trained to
    // 101). Cap every cone, revealed ceiling, and current value.
    Object.values(state.people || {}).forEach(p => {
      KP.C.TALENTS.forEach(d => {
        const t = p.talents && p.talents[d];
        if (!t) return;
        if (t.ceilHi > 100) t.ceilHi = 100;
        if (t.ceilLo > t.ceilHi - 2) t.ceilLo = t.ceilHi - 2;
        if (t.cur > 100) t.cur = 100;
        const f = p.flags && p.flags['ceil_' + d];
        if (f != null && f > 100) p.flags['ceil_' + d] = 100;
      });
    });
  } });

  MIGRATIONS.push({ v: '0.10.16', fn: function (state) {
    // the clean exits: saves written before the pointer backstop can
    // carry stale ids on groups whose members already left — the same
    // family the longhaul caught three of. Heal every live pointer.
    (state.groups || []).forEach(g => {
      const members = g.members || [];
      if (g.roles) {
        Object.keys(g.roles).forEach(r => {
          if (g.roles[r] && !members.includes(g.roles[r])) delete g.roles[r];
        });
        if (!members.length) g.roles = {};
      }
      if (g.maknae && !members.includes(g.maknae)) {
        g.maknae = members.length
          ? members.map(id => state.people[id]).filter(Boolean)
              .sort((a, b) => a.age - b.age).map(p => p.id)[0] || null
          : null;
      }
      if (g.gravity && !g.gravity.settled && !members.includes(g.gravity.personId)) {
        g.gravity.settled = 'spinout'; g.gravity.settledWeek = state.week;
      }
      if (g.gravityWatch && !members.includes(g.gravityWatch.personId)) delete g.gravityWatch;
      if (g.prep && g.prep.tracks) g.prep.tracks.forEach(tr => {
        if (!tr.credit) return;
        if (tr.credit.type === 'solo' && !members.includes(tr.credit.memberId)) tr.credit = null;
        else if (tr.credit.type === 'unit') {
          tr.credit.memberIds = (tr.credit.memberIds || []).filter(id => members.includes(id));
          if (tr.credit.memberIds.length < 2) tr.credit = null;
        }
      });
      if (g.rooms && g.rooms.flat().some(id => !members.includes(id))) {
        g.rooms = null;
        if (members.length && KP.assignRooms) KP.assignRooms(state, g);
      }
    });
    if (state.gravityExecAsk) {
      const eg = (state.groups || []).find(x => x.id === state.gravityExecAsk.groupId);
      if (!eg || !eg.members.includes(state.gravityExecAsk.personId)) delete state.gravityExecAsk;
    }
  } });

  MIGRATIONS.push({ v: '0.10.17.3', fn: function (state) {
    // the story on the file, retroactively (owner: "can you apply it
    // retroactively to those already signed?"): every street find from
    // before the vignettes existed gets the SAME hash-picked story a
    // fresh mint would have written — history becomes what it always
    // was. Idempotent: skip anyone already carrying their story.
    // (guard widened in 0.10.17.4: the deepened pool reshuffles the
    // hash pick, so "already has a story" must match the whole pool)
    if (!KP.streetStoryOf) return;
    Object.values(state.people || {}).forEach(p => {
      if (p.channel !== 'street' || !p.history || KP.hasStreetStory(state, p)) return;
      p.history.unshift({ week: (p.history[0] && p.history[0].week) || 1,
        text: KP.streetStoryOf(state, p) });
    });
  } });

  MIGRATIONS.push({ v: '0.10.17.4', fn: function (state) {
    // the room remembers too: open-call files from before the audition
    // vignettes get theirs — and a belt-and-braces street sweep, since
    // both checks are idempotent against the whole pool
    if (!KP.callStoryOf) return;
    Object.values(state.people || {}).forEach(p => {
      if (!p.history) return;
      if (p.channel === 'audition' && !KP.hasCallStory(state, p)) {
        p.history.unshift({ week: (p.history[0] && p.history[0].week) || 1,
          text: KP.callStoryOf(state, p) });
      } else if (p.channel === 'street' && !KP.hasStreetStory(state, p)) {
        p.history.unshift({ week: (p.history[0] && p.history[0].week) || 1,
          text: KP.streetStoryOf(state, p) });
      }
    });
  } });

  // the one door (v0.10.30, §89 Phase 2): open scenes and claims that
  // changed shape — the door's folded topics, the warmth-glue call, the
  // album claim, the practice board — move to their new homes
  MIGRATIONS.push({ v: '0.10.30', fn: function (state) {
    (state.scenes || []).forEach(sc => {
      if (sc.kind === 'idolDoor' && sc.topic === 'breather') {
        const g = KP.groupOf(state, sc.personId);
        sc.kind = 'frictionExtraHour'; sc.variant = 'drained'; sc.groupId = g ? g.id : null; delete sc.topic;
      } else if (sc.kind === 'idolDoor' && sc.topic === 'confession') {
        const g = KP.groupOf(state, sc.personId);
        sc.kind = 'frictionQuietNo'; sc.groupId = g ? g.id : null; delete sc.topic;
      }
    });
    if (state.scenes) state.scenes = state.scenes.filter(sc => !(sc.kind === 'momentChoice' && sc.momentKey === 'warmthGlue'));
    (state.claims || []).forEach(c => {
      if (c.type === 'soloAlbumPromise') { c.type = 'soloPromise'; c.rung = 2; }
    });
    delete state.doorQuietUntil;
    Object.values(state.people || {}).forEach(p => {
      delete p.evalRank; delete p.evalWeek;
      if (p.flags) delete p.flags.constBenchNoted;
    });
  } });

  // the floor (v0.10.31, §90 Phase A): a rival's trainee counter becomes
  // PEOPLE — the room an old save carried as a number materializes as
  // named trainees, born at the company's door with back-dated signings
  MIGRATIONS.push({ v: '0.10.31', fn: function (state) {
    (state.rivals || []).forEach(r => {
      const want = r.rosterCount != null ? r.rosterCount : (r.floorSeed || 0);
      delete r.rosterCount; delete r.floorSeed;
      const have = KP.rivalFloor(state, r).length;
      const rng = new KP.Rng([state.seed, 'floor-mig', r.short].join('|'));
      for (let i = have; i < want; i++) {
        const t = KP.C.FLOOR.migrateTenure;
        KP.mintRivalTrainee(state, rng, r, { signedWeek: state.week - rng.int(t[0], t[1]) });
      }
    });
    Object.values(state.people || {}).forEach(p => {
      if (p.status === 'released' && !p.releasedWeek) {
        const h = (p.history || []).slice().reverse().find(x => /Released from|Chose to leave|packed|never materialized/.test(x.text));
        p.releasedWeek = h ? h.week : state.week;
        p.flags.wasOurs = 1;
        p.releasedFrom = state.company.short;
      }
    });
  } });

  // the file (v0.10.33, §90 Phase C): every person gets chapters — derived
  // once from the history she already carries — and a door stamp if the
  // save predates them; the free-agent lane's list lands on the board
  MIGRATIONS.push({ v: '0.10.33', fn: function (state) {
    const RX = [
      [/^Signed to (\S+) — off our board/, (m) => ({ kind: 'signed', co: m[1], how: 'board' })],
      [/^Signed to (\S+) — after the open window/, (m) => ({ kind: 'signed', co: m[1], how: 'window' })],
      [/^Signed to (\S+) — late/, (m) => ({ kind: 'signed', co: m[1], how: 'late' })],
      [/^Signed to (\S+) — from the open market/, (m) => ({ kind: 'signed', co: m[1], how: 'market' })],
      [/^Signed to (\S+)/, (m) => ({ kind: 'signed', co: m[1].replace(/[.,;:]$/, '') })],
      [/^Signed with (\S+) off the open market/, (m) => ({ kind: 'signed', co: m[1], how: 'market' })],
      [/^Cut at (.+?)’s seasonal evaluation/, (m) => ({ kind: 'cut', co: m[1] })],
      [/^Released from (\S+)/, (m) => ({ kind: 'released', co: m[1].replace(/[.,;:]$/, ''), how: 'released' })],
      [/^Chose to leave (\S+)/, (m) => ({ kind: 'released', co: m[1].replace(/[.,;:]$/, ''), how: 'quit' })],
      [/^Waited a week for an answer that never came/, () => ({ kind: 'released', co: state.company.short, how: 'silence' })],
      [/^Left when the promised lineup never materialized/, () => ({ kind: 'released', co: state.company.short, how: 'promise' })],
      [/^Back on the open board/, () => ({ kind: 'reentry' })],
      [/^Debuted with (.+?) —/, (m) => ({ kind: 'debut', group: m[1] })],
      [/^Sent to the (.+?) season/, (m) => ({ kind: 'seasonSent', show: m[1] })],
      [/^Eliminated from (.+?) in week (\d+)/, (m) => ({ kind: 'seasonOut', show: m[1], weekNo: parseInt(m[2], 10) })],
      [/^Made the (.+?) finale/, (m) => ({ kind: 'seasonFinalist', show: m[1] })],
      [/^Won the (.+?) lineup/, (m) => ({ kind: 'seasonLineup', show: m[1] })],
      [/^The (.+?) run ended/, (m) => ({ kind: 'projectEnd', act: m[1] })],
      [/^Enlisted for mandatory service/, () => ({ kind: 'enlisted' })],
      [/^Discharged after/, () => ({ kind: 'discharged' })],
      [/^Graduated from (.+?) into solo/, (m) => ({ kind: 'graduated', group: m[1] })],
      [/^Contract (?:completed|expired)\. Left (\S+)/, (m) => ({ kind: 'departed', co: m[1].replace(/[.,;:]$/, '') })],
      [/^Went home|^Aged out|^Aged past|^Graduated out of|^Past the market|^Waited on the market|^The window closed with no pen|^Took one last meeting/, (m) => ({ kind: 'home', why: m[0] })],
      [/walked out to start|architect left/, () => ({ kind: 'stayed', co: (state.rivals || []).filter(r => r.founderGrudge).map(r => r.short)[0] || 'the old house' })],
      [/^(\S+) folded under/, (m) => ({ kind: 'market', co: m[1] })],
    ];
    Object.values(state.people || {}).forEach(p => {
      if (!p.chapters) {
        const found = [];
        (p.history || []).forEach(h => {
          if (!h || typeof h.text !== 'string') return;
          for (const [rx, mk] of RX) {
            const m = h.text.match(rx);
            if (!m) continue;
            const ch = mk(m);
            if (ch) found.push(Object.assign({ week: h.week || 1 }, ch));
            break;
          }
        });
        if (found.length) p.chapters = found;
      }
      if (!p.born) KP.stampBorn(state, p, 'legacy', { week: p.signedWeek != null ? p.signedWeek : 1 });
    });
    (state.freeAgents || []).forEach(f => {
      const p = state.people[f.personId];
      if (!p || p.status !== 'rival') return;
      p.castoffFrom = f.from; p.releasedBy = f.from; p.releasedWeek = state.week;
      delete p.flags.freeAgent;
      if ((state.prospects || []).length < KP.C.NETWORK.boardCap) {
        KP.boardMarketFile(state, p, { channel: 'freeAgent', source: f.from + ' — a career, off the market',
          window: Math.max(1, (f.until || state.week) - state.week), obs: 3 });
      } else { p.status = 'released'; p.company = null; }
    });
    delete state.freeAgents;
  } });

  // the two verdicts (v0.10.34, §91 Phase 1): every release carries craft,
  // appeal and the critics' consensus — derived once from the reception
  // it was stamped with (the record's own numbers were never kept);
  // demos lose the random trendFit and gain the catch; the trades name
  // the year's sound on the next tick
  MIGRATIONS.push({ v: '0.10.34', fn: function (state) {
    const h = key => KP.hash01([state.seed, 'verdict-mig', key].join('|'));
    const derive = (rel, key, conceptId) => KP.deriveVerdict(state, rel, key, conceptId);
    KP.groups(state).forEach(g => {
      (g.releases || []).forEach((r, i) => derive(r, g.id + '|' + (r.week || i), r.conceptId));
      if (g.results && g.results.craft == null && g.results.reception != null) {
        derive(g.results, g.id + '|res', g.results.conceptId);
      }
      (g.demos || []).forEach(d => { delete d.trendFit; if (d.catch == null) d.catch = KP.catchOf(state, d); });
      (g.eraLeftovers || []).forEach(d => { delete d.trendFit; if (d.catch == null) d.catch = KP.catchOf(state, d); });
    });
    (state.demos || []).forEach(d => { delete d.trendFit; if (d.catch == null) d.catch = KP.catchOf(state, d); });
    (state.rivals || []).forEach(rv => (rv.acts || []).forEach(a => (a.releases || []).forEach((r, i) => {
      if (r.craft == null) r.craft = KP.clamp(Math.round((r.reception || 50) + (h(a.id + '|' + (r.week || i)) * 2 - 1) * 8), 1, 100);
    })));
    (state.producerPool || []).forEach(pr => (pr.works || []).forEach(w => { if (w.craft == null) w.craft = w.reception; }));
  } });

  // the studio (v0.10.35, §91 Phase 2): every demo on a desk gets a
  // writer, a theme and the fit it was written at (by hash — the pitch
  // never drew them); the producer pool's hidden numbers and the writer
  // pool mint lazily on first read
  MIGRATIONS.push({ v: '0.10.35', fn: function (state) {
    const pool = KP.producersOf(state);
    const writers = KP.writersOf(state);
    const fix = (d, key) => {
      if (!d) return;
      if (d.fitMult == null) {
        const pr = d.producerId ? pool.find(p => p.id === d.producerId) : null;
        d.fitMult = pr ? KP.laneFitMult(KP.producerLanes(pr), d.conceptId) : 1;
      }
      if (!d.writerId) {
        if (d.writtenBy && state.people[d.writtenBy]) {
          const p = state.people[d.writtenBy];
          d.writerId = p.id; d.writer = KP.displayName(p);
          const th = KP.penThemes(p); d.theme = d.theme || th[Math.floor(KP.hash01([state.seed, key, 'pth'].join('|')) * th.length)];
        } else {
          const natural = writers.filter(w => w.themes.some(t => (KP.themeById(t) || { lanes: [] }).lanes.includes(d.conceptId)));
          const list = natural.length ? natural : writers;
          const w = list[Math.floor(KP.hash01([state.seed, key, 'wr'].join('|')) * list.length)];
          d.writerId = w.id; d.writer = w.name;
          const th = w.themes.filter(t => (KP.themeById(t) || { lanes: [] }).lanes.includes(d.conceptId));
          const pick = th.length ? th : w.themes;
          d.theme = d.theme || pick[Math.floor(KP.hash01([state.seed, key, 'th'].join('|')) * pick.length)];
        }
      }
    };
    KP.groups(state).forEach(g => {
      (g.demos || []).forEach(d => fix(d, g.id + '|' + d.id + '|' + d.title));
      (g.eraLeftovers || []).forEach(d => fix(d, g.id + '|left|' + d.id + '|' + d.title));
    });
    (state.demos || []).forEach(d => fix(d, 'state|' + d.id + '|' + d.title));
  } });

  // the sheet (v0.10.36, §91 Phase 3): the three-card line card retires.
  // An open card becomes the sheet scene over the producer's proposal;
  // an answered card becomes that preset, locked and already paid for.
  MIGRATIONS.push({ v: '0.10.36', fn: function (state) {
    (state.scenes || []).forEach(sc => {
      if (sc.kind !== 'lineCard') return;
      const g = KP.groupById(state, sc.groupId);
      if (g && g.prep && g.prep.songId && !g.prep.sheet) KP.buildSheet(state, g);
      sc.kind = 'theSheet';   // without a prep, the body says the session moved on and the clock expires it
    });
    KP.groups(state).forEach(g => {
      if (!g.prep || !g.prep.lineCard) return;
      if (!g.prep.sheet) {
        KP.buildSheet(state, g);
        KP.applySheetPreset(state, g, g.prep.lineCard);
        KP.lockSheet(state, g.id, { silent: true });
      }
      delete g.prep.lineCard;
    });
  } });

  // the one market, part 1 (v0.10.42, §89 D6/D10): brand deals and second
  // jobs become one list; the brand line folds into outside work, the ad
  // settlement into the catalog & archive line; the fan meeting's quiet
  // and the fancon's clock become one
  MIGRATIONS.push({ v: '0.10.42', fn: function (state) {
    const jobs = [], offers = [];
    (state.deals || []).forEach(d => {
      const j = Object.assign({}, d, { kind: 'brand', label: d.brand || d.label || 'the brand', weeksRun: d.weeksRun || 0 });
      delete j.brand; jobs.push(j);
    });
    (state.gigs || []).forEach(x => {
      const j = Object.assign({}, x, { label: x.show || x.label || 'the show' });
      delete j.show; jobs.push(j);
    });
    (state.dealOffers || []).forEach(o => {
      const f = Object.assign({}, o, { kind: 'brand', label: o.brand || o.label || 'the brand' });
      delete f.brand; offers.push(f);
    });
    (state.gigOffers || []).forEach(o => {
      const f = Object.assign({}, o, { label: o.show || o.label || 'the show' });
      delete f.show; offers.push(f);
    });
    state.outside = (state.outside || []).concat(jobs);
    state.outsideOffers = (state.outsideOffers || []).concat(offers);
    state.nextOutsideId = Math.max(state.nextOutsideId || 1, state.nextDealId || 1, state.nextGigId || 1);
    ['deals', 'gigs', 'dealOffers', 'gigOffers', 'nextDealId', 'nextGigId'].forEach(k => { delete state[k]; });
    (state.scenes || []).forEach(sc => {
      if (sc.kind === 'sponsorSolo' && sc.dealId && !sc.jobId) { sc.jobId = sc.dealId; delete sc.dealId; }
    });
    const cur = state.books && state.books.cur;
    if (cur) {
      if (cur.deals != null) { cur.outside = (cur.outside || 0) + cur.deals; delete cur.deals; }
      if (cur.adRevenue != null) { cur.catalog = (cur.catalog || 0) + cur.adRevenue; delete cur.adRevenue; }
    }
    if (state.commerceLedger && state.commerceLedger.fanMeetings == null) state.commerceLedger.fanMeetings = 0;
    const M = KP.C.MERCH;
    (state.groups || []).forEach(g => {
      let until = 0;
      if (g.lastFanconWeek != null) until = Math.max(until, g.lastFanconWeek + M.fanconCooldown);
      if (g.fanMeetingQuiet) until = Math.max(until, g.fanMeetingQuiet);
      if (until > state.week) g.fanEventQuietUntil = until;
      delete g.lastFanconWeek; delete g.fanMeetingQuiet;
    });
  } });

  // the one market, part 2 (v0.10.43, §89 D8/D9): the road managers move
  // onto their groups, the legacy coach is the vocal seat, the manager's
  // poach is the seat poach; the overseas conventions are festival rows
  // (open invites expire — the rows have dates now); the pile's festival,
  // radio and fan-sign kinds are gone
  MIGRATIONS.push({ v: '0.10.43', fn: function (state) {
    const roster = state.staffRoster || {};
    (state.groups || []).forEach(g => {
      const m = roster.managers && roster.managers[g.id];
      if (m && !g.manager) g.manager = { name: m.name, since: m.since, countered: m.countered };
    });
    delete state.staffRoster;
    if (state.poachQuietUntil) {
      state.seatPoachQuiet = Math.max(state.seatPoachQuiet || 0, state.poachQuietUntil);
      delete state.poachQuietUntil;
    }
    (state.scenes || []).forEach(sc => { if (sc.kind === 'staffPoach') sc.kind = 'seatPoach'; });
    const cl = state.circuitLedger;
    if (cl && (cl.invites != null || cl.played != null)) {
      const fl = state.festivalLedger = state.festivalLedger ||
        { invites: 0, booked: 0, declined: 0, played: 0, headlines: 0, missed: 0 };
      fl.invites = (fl.invites || 0) + (cl.invites || 0);
      fl.declined = (fl.declined || 0) + (cl.declined || 0);
      fl.abroadPlayed = (fl.abroadPlayed || 0) + (cl.played || 0);
      fl.tongueFlops = (fl.tongueFlops || 0) + (cl.tongueFlops || 0);
      state.circuitLedger = { enCuts: cl.enCuts || 0 };
    }
    state.scenes = (state.scenes || []).filter(sc => sc.kind !== 'circuitInvite');
    const MAP = { uniFestival: 'showcase', openerSlot: 'showcase', localRadio: 'cableSpot', radioTour: 'cableSpot', fanSignSmall: 'mallOpening' };
    state.bookings = (state.bookings || []).filter(o => !(MAP[o.kindId] && !o.taken));
    state.bookings.forEach(o => {
      if (MAP[o.kindId]) { o.kindId = MAP[o.kindId]; o.rung = KP.C.BOOK.KINDS[o.kindId].rung; }
    });
  } });
  // the audit (v0.11.3, §94): the ledgers a render used to create; a bench
  // counter that went NaN on a soldier or a break; the live pointers a
  // disbanded act left behind; the dead-short registry
  MIGRATIONS.push({ v: '0.11.3', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    Object.values(state.people || {}).forEach(p => {
      if (p.flags && p.flags.burnout != null && !(p.flags.burnout > 0)) delete p.flags.burnout;
    });
    (state.groups || []).forEach(g => {
      if (!g.retiredWeek) return;
      if (g.gravity && !g.gravity.settled) { g.gravity.settled = 'disband'; g.gravity.settledWeek = g.retiredWeek; }
      delete g.gravityWatch;
      g.promoUntil = 0; g.rollout = null; delete g.catalogPush;
    });
    if (state.gravityExecAsk) {
      const eg = (state.groups || []).find(x => x.id === state.gravityExecAsk.groupId);
      if (!eg || !eg.members.includes(state.gravityExecAsk.personId)) delete state.gravityExecAsk;
    }
    state.deadShorts = state.deadShorts || [];
  } });

  // 0.11.5 (the wiring, §96): the restock ledger exists from week one like
  // every other ledger; everything else the release added lives on a rival,
  // a group, a person or a scene and is created lazily where it is written
  MIGRATIONS.push({ v: '0.11.5', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // 0.11.7 (the stages, lived, §98): the road's ledger and the festival
  // bills exist from week one; a tour already on the road when the save
  // loads starts its record from here (tour.dates is created lazily)
  MIGRATIONS.push({ v: '0.11.7', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // 0.11.8 (the hash, §99): hash01 gained a final avalanche. The staff's
  // hidden truths were the one thing derived from the hash at READ time, so
  // every chair hired before this build — and a candidate waiting at the
  // interview — is stamped with the value it had under the legacy hash and
  // reads it from the file from here on. Everything else hashed is either
  // stamped into state at its birth or is flavor that may change its mind.
  MIGRATIONS.push({ v: '0.11.8', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    if (KP.staffTruthMint) {
      Object.values(state.seats || {}).forEach(st => { if (st && !st.truth) st.truth = KP.staffTruthMint(state, st, true); });
      (state.scenes || []).forEach(sc => { if (sc.kind === 'theInterview' && sc.cand && !sc.cand.truth) sc.cand.truth = KP.staffTruthMint(state, sc.cand, true); });
    }
  } });
  // 0.11.9 (the era, closed, §100): the era ledger exists from week one. An
  // era already past its last promotion week is never closed after the fact:
  // the close fires on the exact week, so an old file simply starts closing
  // at its next comeback. An era the file is in the MIDDLE of is not closed
  // either: before this build no record kept its own trophy tally or its
  // last stage, so that close would be read from half a record ("no trophy"
  // over a shelf that holds two, "off the schedule" after a month of
  // stages). KP.migrate stamps the week the file learned to keep them
  // (eraLedger.since) and the close rail passes over what landed before it.
  MIGRATIONS.push({ v: '0.11.9', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });
  // 0.11.10 (the long goodbye, §101): the farewell ledger exists from week
  // one. A group's alumni are read back off the files that already say who
  // left it (the departed and graduated chapters name the group), and an act
  // that ended with its last contract gets the final lineup it never had:
  // whoever left last. A lap in flight keeps its date (the clock's own) and
  // gains nothing it cannot know: no week it began, so a company that was
  // never asked the question is not charged for a sudden goodbye.
  MIGRATIONS.push({ v: '0.11.10', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    (state.groups || []).forEach(g => {
      if (g.alumni) return;
      const out = [];
      Object.values(state.people || {}).forEach(p => {
        if ((g.members || []).includes(p.id)) return;
        const ch = (p.chapters || []).slice().reverse().find(c => (c.kind === 'departed' || c.kind === 'graduated') && c.group === g.name);
        if (ch) out.push({ id: p.id, week: ch.week });
      });
      if (!out.length) return;
      g.alumni = out.sort((a, b) => a.week - b.week || (a.id < b.id ? -1 : 1));
      if (g.retiredWeek && !(g.finalLineup || []).length) {
        const last = g.alumni[g.alumni.length - 1].week;
        g.finalLineup = g.alumni.filter(a => a.week === last).map(a => a.id);
      }
    });
  } });

  // 0.11.11 (§102): the ending ledger. An act the old disband verb concluded
  // is known by the line it wrote on every member's file that week; its
  // record page says how it ended. An act that ended any other way under an
  // older build keeps no word for it.
  MIGRATIONS.push({ v: '0.11.11', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    (state.groups || []).forEach(g => {
      if (!g.retiredWeek || !g.debuted || g.ending) return;
      const said = (g.finalLineup || []).map(id => (state.people || {})[id]).filter(Boolean)
        .some(p => (p.history || []).some(h => h.week === g.retiredWeek && /concluded team activities/.test(h.text || '')));
      if (said) g.ending = { how: 'statement', week: g.retiredWeek };
    });
  } });

  // 0.11.12 (§103): the across ledger. An artist who left long before her
  // next chapter had a clock would have every chapter written in the week
  // the file is opened; the ones already overdue are spread over the
  // months ahead instead. Anyone whose date is still to come keeps it.
  MIGRATIONS.push({ v: '0.11.12', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    const A = KP.C.ACROSS;
    Object.values(state.people || {}).forEach(p => {
      if (p.status !== 'departed' || !p.flags || p.flags.nextAt != null || p.flags.across || p.flags.after) return;
      const key = [state.seed, p.id, 'across'].join('|');
      const due = (p.flags.departedWeek != null ? p.flags.departedWeek : state.week) + A.waitMin +
        Math.floor(KP.hash01(key + '|wait') * (A.waitMax - A.waitMin + 1));
      if (due <= state.week) p.flags.nextAt = state.week + 2 + Math.floor(KP.hash01(key + '|late') * 30);
    });
  } });

  // v0.11.15 — the soloist, read as one. v0.11.12 made the first acts of
  // one (an alumna across the street) and left their endings in a group's
  // shape. A file on which a solo run already ended carries "<her name>
  // disbanded" (or "<her name>'s seven-year run ended") as her last chapter
  // and on her history, and no date for it; a male soloist warm enough for
  // the stagger was put on a "rotation" and kept releasing while he served.
  // The chapter and the line are rewritten in her words, the file is
  // stamped, the ledger counts her, and the rotation becomes the pause it
  // should have been, ending the week his own service does.
  MIGRATIONS.push({ v: '0.11.15', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    const L = KP.acrossLedger ? KP.acrossLedger(state) : null;
    const TAIL = '. The stage years are the chapter.';
    Object.values(state.people || {}).forEach(p => {
      const ac = p.flags && p.flags.across;
      if (!ac || ac.debutWeek == null || p.status !== 'gone' || ac.endedWeek != null) return;
      const ch = (p.chapters || []).slice().reverse().find(c => c.kind === 'home') || null;
      const old = ch ? String(ch.why || '') : '';
      const wall = /’s seven-year run ended$/.test(old);
      const line = wall ? 'The solo contract at ' + ac.company + ' ran its term' : 'The solo run at ' + ac.company + ' ended';
      if (ch && (wall || / disbanded$/.test(old))) {
        const hist = (p.history || []).slice().reverse().find(x => x.text === old + TAIL);
        if (hist) hist.text = line + TAIL;
        ch.why = line;
      }
      ac.endedWeek = ch ? ch.week : state.week;
      ac.endedCo = ac.company;
      ac.endedHow = wall ? 'wall' : 'cold';
      if (L) L.ended++;
    });
    (state.rivals || []).forEach(r => (r.acts || []).forEach(a => {
      if (!a.solo || a.retired || !a.serviceRotation) return;
      const m = state.people[(a.members || [])[0]];
      const until = m && m.flags && m.flags.military && m.flags.military.until != null ? m.flags.military.until : state.week;
      a.servicePause = { until: Math.max(state.week, until) };
      delete a.serviceRotation;
      delete a.announcedWeek;
    }));
  } });

  // v0.11.17 — the posting. Nothing on an old file needs changing: the next
  // list it posts is a letter like any other. Its ledger arrives, all zeros.
  MIGRATIONS.push({ v: '0.11.17', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.18 — the return. A window an old file carries gets its last week.
  // One that closed before this version is cleared quietly: the engine
  // already read it as spent, and a letter about it now would be late news.
  // An act that is short today gets its chapter, so the ceremony can say
  // how long. A soloist in service needs nothing here: the weekly reads
  // the act as a service chapter on its next tick.
  MIGRATIONS.push({ v: '0.11.18', fn: function (state) {
    const M = KP.C.MIL;
    (state.groups || []).forEach(g => {
      if (g.returnStage) {
        if (g.returnStage.until == null) g.returnStage.until = g.returnStage.week + M.returnWindowWeeks;
        if (g.retiredWeek || state.week > g.returnStage.until) delete g.returnStage;
      }
      if (!g.wait && !g.retiredWeek) {
        const away = (g.members || []).map(id => state.people[id])
          .filter(m => m && m.flags && m.flags.military)
          .sort((a, b) => a.flags.military.since - b.flags.military.since);
        if (away.length) g.wait = { since: away[0].flags.military.since, first: away[0].id, out: away.length };
      }
    });
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.19 — the wait. Nothing on an old file changes. A man already
  // away keeps the marks that are still ahead of him and never hears a
  // late one; how he went was not recorded, so his letter does not say.
  // The ledger gains its three sums at zero.
  MIGRATIONS.push({ v: '0.11.19', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.20 — the quiet. A hiatus or a break an old file is already in has
  // passed its letters' weeks or it has not: one whose rest is in, or whose
  // bank is full, is stamped so the letter is not sent as late news. The
  // card shows the read either way.
  MIGRATIONS.push({ v: '0.11.20', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    (state.groups || []).forEach(g => {
      const r = KP.hiatusRead ? KP.hiatusRead(state, g) : null;
      if (!r) return;
      if (r.rested) g.hiatus.restedNoted = true;
      if (r.full) g.hiatus.fullNoted = true;
    });
    Object.values(state.people || {}).forEach(p => {
      const brk = p.flags && p.flags.personalHiatus;
      // a break in flight that a story forced is marked as one: it began the week
      // the story's clock was set (a break granted after an early return did not)
      if (brk && p.flags.scandalBreakUntil != null && brk.since <= p.flags.scandalBreakUntil - KP.C.SCANDAL.hiatusWeeks) brk.forced = true;
      const r = brk && KP.breakRead ? KP.breakRead(state, p) : null;
      if (r && r.rested) brk.restedNoted = true;
    });
  } });

  // v0.11.22 — the head. Every signing house on an old file gets the head a
  // new game would have given it: the same private stream, keyed by the seed
  // and the house, so nothing else on the file moves.
  MIGRATIONS.push({ v: '0.11.22', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    if (KP.stampHeads) KP.stampHeads(state);
  } });

  // v0.11.23 — the ledger. What an old file already records between the
  // houses goes on the books with its own week: an offer leveraged or
  // declined, the last date they parked on, the walkout that made the old
  // house a rival, an artist of ours they signed, and whoever is on their
  // floor today that left this building or was a lead this desk had read.
  // What it recorded without a week (the head-to-head weeks) stays off them.
  MIGRATIONS.push({ v: '0.11.23', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    if (!KP.recordHouse) return;
    const wk = x => typeof x === 'number' && isFinite(x);
    const ours = state.company && state.company.short;
    const ROADS = { board: 1, window: 1, late: 1, market: 1 };   // floor.js's SIGN_WORDS
    KP.signingHouses(state).forEach(r => {
      if (r.directed && r.directed.length) return;
      const seeds = [];
      if (wk(r.offerLeveraged)) seeds.push([r.offerLeveraged, 'weLeveragedTheirOffer']);
      if (wk(r.offerDeclined)) seeds.push([r.offerDeclined, 'weDeclinedTheirOffer']);
      if (r.ambushCount && wk(r.lastAmbushWeek)) seeds.push([r.lastAmbushWeek, 'theyAmbushed']);
      if (r.founderGrudge && state.founded && state.founded.from === r.short && wk(state.founded.week)) seeds.push([state.founded.week, 'weWalkedOut']);
      Object.values(state.people || {}).forEach(p => {
        const a = p.flags && p.flags.across;
        if (a && a.company === r.short && wk(a.week)) seeds.push([a.week, 'theySignedOurAlumna']);
        // still on their floor: her file says by which road she came, and when
        if (p.status !== 'rival' || p.company !== r.short) return;
        const last = (p.chapters || []).slice().reverse().find(ch => ch.kind === 'signed');
        if (!last || last.co !== r.short || !ROADS[last.how] || !wk(last.week)) return;
        if (p.releasedFrom === ours) seeds.push([last.week, 'theySignedOneWhoLeft']);
        else if (last.how === 'board' && p.flags && p.flags.readByUs) seeds.push([last.week, 'theyTookOurLead']);
      });
      seeds.sort((x, y) => x[0] - y[0]).forEach(([week, kind]) => KP.recordHouse(state, r.short, kind, week));
    });
  } });

  // v0.11.24 — the weight. The wall's ledger counts parked dates from zero.
  MIGRATIONS.push({ v: '0.11.24', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.25 — the letterhead. The wall's ledger counts staff calls from zero.
  MIGRATIONS.push({ v: '0.11.25', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.26 — the truce. The wall's ledger counts truces from zero.
  MIGRATIONS.push({ v: '0.11.26', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.27 — her own questions. The ledger upstairs counts from zero.
  MIGRATIONS.push({ v: '0.11.27', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.28 — the annual review. No review was ever filed on an old file:
  // the list opens empty and the ledger counts from zero.
  MIGRATIONS.push({ v: '0.11.28', fn: function (state) {
    state.reviews = state.reviews || [];
    if (KP.ensureLedgers) KP.ensureLedgers(state);
  } });

  // v0.11.30 — the written record. An old file gets the marks its markers
  // can still prove: the chair of the day, the breakthrough, and this
  // desk's first trophy as the file dated it until now. A chair before the
  // last and a red episode already over left nothing to read. And a label
  // founded before this version gives the old house back its firsts.
  MIGRATIONS.push({ v: '0.11.30', fn: function (state) {
    if (KP.fileFoundedFirsts) KP.fileFoundedFirsts(state);
    if (KP.fileBackfill) KP.fileBackfill(state);
  } });

  // v0.11.32 — the year's close. The years already closed under this desk
  // are filed from what the state still shows; the year in hand keeps its
  // books from today, so its letter will give the till and not the sum.
  MIGRATIONS.push({ v: '0.11.32', fn: function (state) {
    if (KP.ensureLedgers) KP.ensureLedgers(state);
    if (KP.yearBackfill) KP.yearBackfill(state);
  } });
  // v0.11.35 — the till's one door in. Until now the year's sum was fed by
  // the books, which missed part of what came in. What the year in hand
  // has counted so far cannot be made whole, so its books open again today:
  // its letter will give the till and not the sum, and the year after is
  // whole. The years already filed keep what they said.
  MIGRATIONS.push({ v: '0.11.35', fn: function (state) {
    state.yearLedger = { took: 0, open: { week: state.week, budget: state.budget } };
  } });
  // v0.11.37 — the greenlights on the record. A greenlight carries the name
  // of the chair who gave it, and one kept the name of the act that kept
  // it. An old file's are named as far as its written record proves who sat
  // there that week, and by the act while the file still holds it. And one
  // still open that the last house gave is set aside, as a founding or a
  // door after a last statement now does: it was never this house's to keep
  // or to leave dark.
  MIGRATIONS.push({ v: '0.11.37', fn: function (state) {
    const since = KP.deskSince(state);
    (state.mandates || []).forEach(m => {
      if (m.issuedWeek < since) { if (m.status === 'open') m.status = 'void'; return; }
      const name = KP.chairProven(state, m.issuedWeek);
      if (name) m.exec = name;
      const act = KP.groupById(state, m.groupId);   // only one kept names an act
      if (act) m.act = act.name;
    });
  } });
  // v0.11.38 — the review's own year. An annual review held its year against
  // the review before it, whoever gave it, and counted evaluation sheets
  // from the career's first. At a desk that has moved, the sheets the
  // career had seen when the desk began are worked out from what the
  // trainees' own histories still hold: every showcase since is on one.
  // The reviews already filed keep what they said.
  MIGRATIONS.push({ v: '0.11.38', fn: function (state) {
    const since = KP.deskSince(state);
    if (since <= 1 || !state.evalLedger) return;
    const mine = {};
    Object.keys(state.people || {}).forEach(id => ((state.people[id].evalHistory) || []).forEach(e => { if (e.week > since) mine[e.week] = true; }));
    state.evalLedger.before = state.evalLedger.sheets - Object.keys(mine).length;
  } });
  // v0.11.39 — the handover. A first meeting with a new chair that is still
  // open on the Desk was opened saying the one who left "rated you highly",
  // whatever their last review said. It is given that review's word, so
  // what it says now is true. A chair who left no review leaves the meeting
  // as it was: the number has been carried since, and proves nothing.
  MIGRATIONS.push({ v: '0.11.39', fn: function (state) {
    (state.scenes || []).forEach(sc => {
      if (sc.kind !== 'newChair') return;
      const review = KP.chairRecord(state, sc.prevName).review;
      if (review) sc.rated = review;
    });
  } });
  // v0.11.40 — the chairs stay with the house. A label founded by walking
  // out kept the old house's chairs sat in its building: the founding swept
  // everything else and never the staff. It sweeps them now. A file saved
  // before this has lived with those people and keeps them. What is
  // corrected is what the file says of them: each has sat in THIS label's
  // chair since the day it opened, and none has been here since the
  // beginning, or was here before the desk arrived. The records a studio
  // chair made for the old house stay on their file, and the card counts
  // the ones made since they sat here.
  MIGRATIONS.push({ v: '0.11.40', fn: function (state) {
    const f = state.founded;
    if (!f || !state.seats) return;
    Object.keys(state.seats).forEach(seatId => {
      const st = state.seats[seatId];
      if (!(st.since < f.week)) return;
      st.since = f.week;
      st.resume = (st.resume || []).filter(line => !/^here (since the beginning|before you)/.test(line))
        .concat(['came across from ' + f.from + ' at the founding']);
    });
  } });

  // v0.11.43 — one name, one chair. A candidate's name passes over every name
  // the desk has met, and the memory is kept on the staff ledger. An old file
  // has none: it starts with the people it has, the chairs sat and the names
  // the desk passed on. Nobody is renamed: two people a file already holds
  // under one name keep it.
  MIGRATIONS.push({ v: '0.11.43', fn: function (state) {
    const led = state.staffLedger2;
    if (!led) return;
    const names = Object.keys(state.seats || {}).map(k => state.seats[k] && state.seats[k].name)
      .concat((led.passed || []).map(e => e && e.name)).filter(Boolean);
    led.met = names.filter((n, i) => names.indexOf(n) === i);
  } });

  // v0.11.44 — the letters that must land. The week's five now go first to
  // the kinds a career has been shown least, and the count is kept on the
  // file. An old file has none: it starts with what its Desk holds.
  MIGRATIONS.push({ v: '0.11.44', fn: function (state) {
    const seen = {};
    (state.inbox || []).forEach(n => { const k = KP.noteKind(n); seen[k] = (seen[k] || 0) + 1; });
    state.deskSeen = seen;
    state.deskWrote = Object.assign({}, seen);   // what the file can know it wrote is what it holds
    state.fold = [];
  } });
  // 0.11.47 (§140; the owner's ruling, §136: 21 and 27): the credits that stay. The roll begins empty: an older file
  // kept nothing of a chair once it had gone, and cannot say who sat before. What it can still prove, it writes
  // down: on each record, the rooms' chairs who sat when it landed and sit yet; on each of the roster, the scout
  // who sits yet and sat when they signed. And the résumés are put in the plainer words, the facts as they were
  MIGRATIONS.push({ v: '0.11.47', fn: function (state) {
    state.staffRoll = [];
    const S = state.seats || {};
    const plain = st => { if (st && Array.isArray(st.resume)) st.resume = st.resume.map(KP.resumePlain); };
    Object.keys(S).forEach(k => plain(S[k]));
    (state.scenes || []).forEach(sc => { if (sc && sc.cand) plain(sc.cand); });
    const rooms = KP.C.HIRES.SEATS.filter(x => !x.studio && x.id !== 'scout' && S[x.id]);
    KP.groups(state).forEach(g => (g.releases || []).forEach(rel => {
      rel.room = {};
      rooms.forEach(x => { if (S[x.id].since < rel.week) rel.room[x.id] = S[x.id].name; });
    }));
    KP.signedStamp(state);
  } });
  // v0.11.49 — the promises that stay. Every promise upstairs carries the name of the chair it was made to. An
  // older file's plain promises carry none. Each is named as far as the written record proves who sat there the
  // week it was made, the rule the greenlights were named by (§129). One the record cannot prove is left unnamed
  // and reads as the sitting chair's, as it did. The list of settled promises was cut to ten every week, and the
  // cut kept the ten that had settled first: what an older file lost that way is not on it and cannot be put back.
  MIGRATIONS.push({ v: '0.11.49', fn: function (state) {
    const since = KP.deskSince(state);
    (state.claims || []).forEach(c => {
      if (c.subject.kind !== 'exec' || c.execName) return;
      if (since > 1 && c.week <= since) return;   // made at a house before this one: this record cannot say
      const name = KP.chairProven(state, c.week);
      if (name) c.execName = name;
    });
  } });
  // v0.11.50 — the handover, inherited in part. A first meeting with a new chair that is still open on the Desk
  // was opened before a meeting said how the relationship begins. It is given that from the rating it carries and
  // from where the desk stands with the chair today. The number itself is left as it was carried: an older file's
  // start is not capped after the fact
  MIGRATIONS.push({ v: '0.11.50', fn: function (state) {
    (state.scenes || []).forEach(sc => { if (sc.kind === 'newChair' && !sc.begins) sc.begins = KP.handoverBegins(state.trust || 0, sc.rated); });
  } });

  // v0.11.52 — the call left unanswered. A call from outside still open on the Desk has stood its mornings without
  // the mark this version keeps: whether the till held its raise. It is marked from the till the file was saved
  // with, which is the till the desk sees when the file is opened
  MIGRATIONS.push({ v: '0.11.52', fn: function (state) {
    (state.scenes || []).forEach(sc => { if (sc.kind === 'seatPoach' && !sc.tillHeld && KP.callTillHolds(state, sc)) sc.tillHeld = true; });
  } });

  KP.migrate = function (state) {
    const applied = [];
    // a file from before the era module is known by the ledger's absence,
    // read before the chain: every ensureLedgers below would create it
    const preEra = !state.eraLedger;
    MIGRATIONS.forEach(m => {
      if (KP.versionLt(state.version, m.v)) {
        m.fn(state);
        applied.push(m.v);
      }
    });
    if (preEra && state.eraLedger) state.eraLedger.since = state.week;
    // 0.9.9.1 self-heal (no version gate — four-part builds skip the
    // migration chain): saves founded on 0.9.9 lack the letterhead
    if (state.founded && state.company && !state.company.blurb) {
      state.company.blurb = 'Founded by the architect of ' + state.founded.from +
        '’s era. No catalog, no debuts, one reputation — and the whole industry watching on purpose.';
      if ((state.company.short || '').length > 9) {
        state.company.short = state.company.name.split(' ')[0].slice(0, 9);
      }
    }
    // 0.9.12.1 self-heal (no version gate, same reasoning): executives
    // predate their gender field — CEO Kang Min-ho was being written up
    // as "she". Recover it from the data by name; the fallback matches
    // the two-of-three female pool.
    if (state.executive && !state.executive.gender) {
      const src = (KP.DATA.executives || []).find(e => e.name === state.executive.name);
      state.executive.gender = (src && src.gender) || 'f';
    }
    // forward-only stamp
    if (KP.versionLt(state.version, KP.C.VERSION)) state.version = KP.C.VERSION;
    return applied;
  };

  KP.serialize = function (state) { return JSON.stringify(state); };
  KP.deserialize = function (json) {
    const state = JSON.parse(json);
    KP.migrate(state);
    // keep the id counter ahead of every loaded person/message
    let maxP = 0;
    Object.keys(state.people || {}).forEach(id => {
      const n = parseInt(id.slice(1), 10);
      if (n > maxP) maxP = n;
    });
    state.nextPersonId = Math.max(maxP + 1, state.nextPersonId || 0);
    KP.resetIds(state.nextPersonId);
    return state;
  };

  // Guarded import (v0.5.1): a pasted or uploaded save is untrusted text.
  // Parse, shape-check, migrate — and never throw at the UI.
  KP.tryImport = function (json) {
    let raw;
    try { raw = JSON.parse(json); }
    catch (e) { return { ok: false, reason: 'That is not a save file — it does not even parse.' }; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, reason: 'That parses, but it is not a career.' };
    }
    if (!raw.version || !raw.people || raw.week == null || !raw.company) {
      return { ok: false, reason: 'That file is missing the bones of a career (version, week, people).' };
    }
    if (KP.versionLt(KP.C.VERSION, raw.version)) {
      return { ok: false, reason: 'That save is from a NEWER build (v' + raw.version + '). Update the game first.' };
    }
    try {
      const state = KP.deserialize(json);
      return { ok: true, state };
    } catch (e) {
      return { ok: false, reason: 'The save would not load: ' + (e && e.message ? e.message : 'unknown error') };
    }
  };

  // Save size in KB — surfaced in the System sheet, tracked in the soak.
  KP.saveSizeKB = function (state) {
    return Math.round(KP.serialize(state).length / 1024);
  };

  // The storage door (v0.12.1, §147): every save goes through it. In the
  // desktop app the preload hands the page `kpDesktop.store`, and a save is
  // a file on disk with no cap; in a browser it is the page's own storage,
  // which holds about 5 MB. Under the Node test sandbox there is neither,
  // and every save is a no-op.
  KP.store = {
    desk: function () {
      const d = root.kpDesktop;
      return d && d.store && typeof d.store.get === 'function' ? d.store : null;
    },
    web: function () {
      try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
    },
    kind: function () { return this.desk() ? 'file' : this.web() ? 'browser' : 'none'; },
    available: function () { return this.kind() !== 'none'; },
    get: function (key) {
      const d = this.desk(); if (d) { const v = d.get(key); return typeof v === 'string' ? v : null; }
      const w = this.web(); return w ? w.getItem(key) : null;
    },
    // throws when the write does not land, as the browser's storage does when it is full
    set: function (key, value) {
      const d = this.desk();
      if (d) { if (d.set(key, value) !== true) throw new Error('the save file could not be written'); return; }
      const w = this.web(); if (!w) throw new Error('no storage');
      w.setItem(key, value);
    },
    remove: function (key) {
      const d = this.desk(); if (d) { d.remove(key); return; }
      const w = this.web(); if (w) w.removeItem(key);
    },
    // the desktop app's saves folder, or null in a browser
    where: function () { const d = this.desk(); return d && typeof d.where === 'function' ? d.where() : null; },
  };

  // Persistence through the door (no-ops under Node test sandbox).
  KP.saveLocal = function (state, slot) {
    if (!KP.store.available()) return false;
    const key = KP.C.SAVE_KEY + (slot ? '_slot' + slot : '_auto');
    // quota failures must not throw out of an action handler (0.9.13
    // audit): a full disk turns into a visible warning, not a crash —
    // and the career stays alive in memory for an export
    try {
      KP.store.set(key, KP.serialize(state));
      KP.store.set(key + '_meta', JSON.stringify({
        when: Date.now(), week: state.week, version: state.version,
        label: KP.weekLabel(state.week).text,
      }));
      return true;
    } catch (e) {
      return false;
    }
  };
  KP.loadLocal = function (slot) {
    if (!KP.store.available()) return null;
    const key = KP.C.SAVE_KEY + (slot ? '_slot' + slot : '_auto');
    const json = KP.store.get(key);
    return json ? KP.deserialize(json) : null;
  };
  KP.saveMeta = function (slot) {
    if (!KP.store.available()) return null;
    const key = KP.C.SAVE_KEY + (slot ? '_slot' + slot : '_auto') + '_meta';
    const json = KP.store.get(key);
    try { return json ? JSON.parse(json) : null; } catch (e) { return null; }   // a corrupt meta is no meta (audit v0.11.3)
  };
  // a career walked out on: the autosave and its meta go; the slots stay
  KP.clearAuto = function () {
    if (!KP.store.available()) return;
    KP.store.remove(KP.C.SAVE_KEY + '_auto');
    KP.store.remove(KP.C.SAVE_KEY + '_auto_meta');
  };
})(typeof window !== 'undefined' ? window : globalThis);
