/* Shared UI helpers: escaping, portraits, chips, notes, modal, toast.
   Views consume derived view models; simulation logic stays in the engine. */
(function (root) {
  'use strict';
  const KP = root.KP = root.KP || {};
  const UI = KP.UI = KP.UI || {};

  UI.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  // deterministic two-color gradient per person — a "concept photo" placeholder
  const PALETTES = [
    ['#7c3aed', '#db2777'], ['#0ea5e9', '#8b5cf6'], ['#f43f5e', '#f59e0b'],
    ['#10b981', '#0ea5e9'], ['#e11d48', '#7c3aed'], ['#f59e0b', '#ec4899'],
    ['#06b6d4', '#22c55e'], ['#a855f7', '#06b6d4'],
  ];
  UI.portrait = function (person, size) {
    const pal = PALETTES[KP.hashStr(person.id + person.name.display) % PALETTES.length];
    const initials = person.name.given.split('-').map(x => x[0]).join('').toUpperCase();
    return '<div class="portrait ' + (size || 'md') + '" style="--p1:' + pal[0] + ';--p2:' + pal[1] + '">' +
      '<span class="p-init">' + UI.esc(initials) + '</span></div>';
  };

  UI.bandChip = function (bandLabel, confident) {
    const key = bandLabel.toLowerCase();
    return '<span class="chip' + (confident ? '' : ' uncertain') + '">' +
      '<span class="band ' + key + '">' + UI.esc(bandLabel) + (confident ? '' : ' ?') + '</span></span>';
  };

  // What the world says (v0.6.0): living narratives, rendered with live names
  UI.narrativeLines = function (state, narratives) {
    if (!narratives || !narratives.length) return '';
    return narratives.slice(0, 4).map(n =>
      '<div class="nar-line">“' + UI.esc(KP.narrativeText(state, n)) + '”' +
      '<span class="nar-since">since ' + UI.esc(KP.weekLabel(Math.max(1, n.firstWeek)).text) + '</span></div>'
    ).join('');
  };

  // one mood word per person (v0.7.4) — KP.moodOf is the single truth
  // for "how is she doing"; the two-chip fatigue/morale readout it
  // replaced was a second derivation of the same numbers
  UI.condChips = function (p) {
    const mood = KP.moodOf(p);
    const cls = { benched: 'hot', 'on a break': 'cool', 'running on fumes': 'hot', 'quietly off': 'hot',
      'carrying it': '', worn: '', glowing: 'cool', steady: 'cool' }[mood] || '';
    return '<span class="chip' + (cls ? ' ' + cls : '') + '">' + mood + '</span>' +
      // the slump wears its name quietly (v0.9.18) — the staff know
      (p.flags && p.flags.slump ? '<span class="chip hot">the nerve</span>' : '');
  };

  UI.heatChips = function (state, personId) {
    const heat = KP.rivalHeat(state, personId);
    return heat.names.map(h =>
      '<span class="chip ' + (h.level >= 3 ? 'hot' : '') + '">' + UI.esc(h.name) + ' ' +
      (h.level >= 3 ? '● circling' : h.level === 2 ? '● interested' : '○ watching') + '</span>'
    ).join('');
  };

  // a letter's row: its tag is one word of the inbox's own, so the row is
  // marked and the stylesheet lets a word longer than the column take the
  // line (v0.11.33, §125)
  UI.mailRow = function (state, m, extraClass) {
    const wl = KP.weekLabel(m.week);
    return '<div class="mail letter ' + (m.urgent ? 'urgent ' : '') + (m.read ? '' : 'unread ') + (extraClass || '') + '">' +
      '<span class="m-tag">' + UI.esc(m.kind) + '</span>' +
      // a letter of several lines keeps them, each set a little apart (v0.11.46, §139: the staff's year, a chair to a line)
      '<div>' + UI.esc(m.text).split('\n').map((line, i) => (i ? '<span class="m-line">' + line + '</span>' : line)).join('') +
      '<span class="m-week">' + UI.esc(wl.text) + '</span></div></div>';
  };

  // ---- modal sheet -----------------------------------------------------
  UI.modal = function (title, bodyHtml, actionsHtml) {
    const rootEl = document.getElementById('modal-root');
    rootEl.innerHTML =
      '<div class="modal-scrim" data-action="close-modal">' +
      '<div class="modal-sheet" data-action="noop" role="dialog" aria-modal="true">' +
      // a dialog on a monitor (v0.12.0, §146): closed by its cross, by a click outside it, or by Escape
      '<button class="modal-x" data-action="close-modal" aria-label="Close" title="Close (Esc)">×</button>' +
      (title ? '<div class="modal-title">' + UI.esc(title) + '</div>' : '') +
      '<div class="modal-body">' + bodyHtml + '</div>' +
      (actionsHtml ? '<div class="pad" style="margin-top:14px;display:flex;gap:9px;flex-wrap:wrap">' + actionsHtml + '</div>' : '') +
      '</div></div>';
  };
  UI.closeModal = function () { document.getElementById('modal-root').innerHTML = ''; };

  // how long a toast stays (v0.11.27, §119): long enough to read. A short one
  // keeps the 2.2 seconds it always had; each character past forty adds a
  // twenty-fifth of a second, to a ceiling of six
  UI.toastMs = function (msg) { return Math.min(6000, 2200 + Math.max(0, String(msg).length - 40) * 40); };
  UI.toast = function (msg, bad) {
    document.querySelectorAll('.toast').forEach(old => old.remove());   // one at a time: a new one replaces the last
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    const ms = UI.toastMs(msg);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, ms);
    setTimeout(() => t.remove(), ms + 400);
  };

  // Friction card: the problem and its handle, together. Used by dossier,
  // group page and builder — anywhere a tense pair surfaces.
  // the pitch upstairs (v0.9.19; on the Groups tab since v0.10.41)
  UI.pitchButton = function (state) {
    const cool = (state.mandateCooldownUntil || 0) >= state.week;
    return '<button class="btn small" data-action="pitch-mandate"' + (cool ? ' disabled' : '') + '>Pitch a new act upstairs' +
      (cool ? ' · ' + (state.mandateCooldownUntil - state.week + 1) + 'w' : '') + '</button>';
  };
  UI.frictionCard = function (state, f, g) {
    const cd = KP.mediationCooldown(state, f.a.id, f.b.id);
    // the seating chart (v0.10.40, §88 D): a body between them, for a while
    const grp = g || KP.groupOf(state, f.a.id);
    const apartLeft = grp && KP.seatingLeft ? KP.seatingLeft(state, grp) : 0;
    const apart = grp && KP.keptApart && KP.keptApart(grp, f.a.id, f.b.id) && apartLeft > 0;
    const seatBtn = !grp || !KP.seatApart ? ''
      : apart ? '<span class="chip">kept apart · ' + apartLeft + 'w</span>'
      : (grp.seating && apartLeft > 0) ? ''
      : '<button class="btn small" data-action="pair-seat" data-id="' + grp.id + '" data-a="' + f.a.id + '" data-b="' + f.b.id + '">Keep them apart · ' + KP.C.PAIR.cost + '</button>';
    const label = f.state === 'conflict'
      ? KP.publicGiven(f.a) + ' and ' + KP.publicGiven(f.b) + ' are in open conflict. This needs handling before it needs explaining.'
      : 'There is friction between ' + KP.publicGiven(f.a) + ' and ' + KP.publicGiven(f.b) + '. Professional in public, cold everywhere else.';
    const sharedFocus = (f.a.training.focus || []).some(x => (f.b.training.focus || []).includes(x));
    return '<div class="note ' + (f.state === 'conflict' ? 'urgent' : '') + '">' + UI.esc(label) +
      (sharedFocus ? '<div style="font-size:.74rem;color:var(--ink-dim);margin-top:5px">They train side by side every day. Distance might help — so might a conversation.</div>' : '') +
      '<div style="margin-top:10px;display:flex;gap:8px;align-items:center">' +
      (cd > 0
        ? '<span class="chip">sat down recently · ' + cd + 'w</span>'
        : '<button class="btn small" data-action="mediate" data-a="' + f.a.id + '" data-b="' + f.b.id + '">Arrange a sit-down · ' + KP.C.REL.MED.cost + '</button>') +
      seatBtn +
      '</div><span class="n-who">— staff observation</span></div>';
  };

  // era accents: comeback/debut pages inherit the chosen concept's identity
  const ERA_COLORS = {
    bright: ['#f59e0b', '#f43f5e'], elegant: ['#a78bfa', '#e2c76c'],
    futuristic: ['#22d3ee', '#8b5cf6'], dark: ['#7c3aed', '#e11d48'],
    performance: ['#ef4444', '#f59e0b'], hiphop: ['#f59e0b', '#10b981'],
    retro: ['#ec4899', '#22d3ee'], dreamy: ['#93c5fd', '#c084fc'],
  };
  UI.setEra = function (conceptId) {
    const c = ERA_COLORS[conceptId];
    const el = document.documentElement;
    if (c) { el.style.setProperty('--era1', c[0]); el.style.setProperty('--era2', c[1]); }
    else { el.style.removeProperty('--era1'); el.style.removeProperty('--era2'); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
