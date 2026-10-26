// Menus: hub, team select, pack store + opening, club collection, pint menu. DOM only; no game rules.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- small visual helpers ----------
  function jersey(c) {
    const p = c.primary, s = c.secondary || '#fff';
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 6 L8 12 L2 26 L12 30 L14 24 L14 58 L50 58 L50 24 L52 30 L62 26 L56 12 L44 6 Q38 12 32 12 Q26 12 20 6Z" fill="${p}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>
      <path d="M14 34 H50 V42 H14Z" fill="${s}" opacity=".9"/><path d="M20 6 Q26 14 32 14 Q38 14 44 6 L41 5 Q37 10 32 10 Q27 10 23 5Z" fill="${s}"/>
      <path d="M2 26 L12 30 L13 27 L4 23Z M62 26 L52 30 L51 27 L60 23Z" fill="${s}"/></svg>`;
  }
  const cardHTML = (c, extra) => R.Cards.html(c, extra);
  const stars = (r) => { const n = Math.max(1, Math.min(5, Math.round((r - 62) / 7))); return '★'.repeat(n) + '<span style="opacity:.25">' + '★'.repeat(5 - n) + '</span>'; };

  let toastT = 0;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  // ---------- routing ----------
  const SCREENS = ['hub', 'teams', 'packs', 'club', 'pint', 'cup', 'training', 'settings'];
  const MUSIC = { hub: 'menu', teams: 'menu', packs: 'packs', club: 'packs', pint: 'pint', cup: 'menu', training: 'menu', settings: 'menu' };
  const renderers = {}, refreshers = [], inits = [], syncers = [];   // extra screens register themselves (cupui.js, trainingui.js, settings.js)
  let ctx = null, current = 'hub';
  function show(name) {
    if (name === 'teams') { pick.mode = pick.cupNext ? 'cup' : 'match'; pick.cupNext = false; }
    current = name;
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
    if (name === 'teams') renderTeams();
    if (name === 'packs') renderPacks();
    if (name === 'hub' && R.Daily) R.Daily.check();
    if (name === 'club') renderClub();
    if (renderers[name]) renderers[name]();
    refresh();
    const sc = $(name); if (sc) sc.scrollTop = 0;
    if (ctx.audio.music) ctx.audio.music(MUSIC[name]);
  }
  function hideAll() { for (const s of SCREENS) $(s).classList.add('hidden'); }

  function refresh() {
    const d = R.Save.data;
    for (const el of document.querySelectorAll('[data-credits]')) el.textContent = d.credits;
    const n = R.Save.owned().length;
    for (const el of document.querySelectorAll('[data-club-count]')) el.textContent = `${n} / ${R.CARD_POOL.length} players collected`;
    for (const el of document.querySelectorAll('[data-trophies]')) el.textContent = d.trophies || 0;
    for (const f of refreshers) f(d);
    for (const el of document.querySelectorAll('[data-record]')) el.textContent = d.played ? `Record: ${d.won}W ${d.drawn}D ${d.played - d.won - d.drawn}L` : '';
  }
  function bumpCredits() { for (const el of document.querySelectorAll('.credits')) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } }

  // ---------- team select ----------
  const pick = { side: 'A', A: null, B: null, league: 'top14', mode: 'match' };
  // match settings start from the saved defaults (Settings screen) and remember the last choice
  const sd = R.Save.data;
  const settings = { difficulty: sd.difficulty || 'normal', halfLength: sd.halfLength || 180, timeScale: sd.timeScale || 0.75 };
  function syncSeg(id, v) { for (const b of $(id).children) b.classList.toggle('on', String(b.dataset.v) === String(v)); }
  function syncMatchSettings() {
    const d = R.Save.data;
    settings.difficulty = d.difficulty; settings.halfLength = d.halfLength; settings.timeScale = d.timeScale;
    syncSeg('diff', d.difficulty); syncSeg('len', d.halfLength); syncSeg('speed', d.timeScale);
  }
  function teamFor(id) { return id === 'myclub' ? R.myClubTeam(R.Save.owned()) : R.teamById(id); }
  function renderTeams() {
    const grid = $('teamGrid');
    let list;
    if (pick.league === 'club') {
      const owned = R.Save.owned().length;
      list = [R.myClubTeam(R.Save.owned())];
      grid.innerHTML = '';
      if (!owned) { grid.innerHTML = `<div class="empty">Your club has no players yet — open packs in the store to sign some.</div>`; updateSides(); return; }
    } else list = R.ALL_TEAMS.filter((t) => t.league === pick.league).sort((a, b) => (pick.league === 'intl' ? (a.rank || 99) - (b.rank || 99) : b.rating - a.rating));
    grid.innerHTML = list.map((t) => `<button class="team ${pick.A === t.id ? 'pickA' : ''} ${pick.B === t.id ? 'pickB' : ''}" data-id="${t.id}" style="--c1:${t.colors.primary}">
      ${jersey(t.colors)}<div><div class="team-name">${esc(t.name)}</div><div class="team-meta">${t.rank ? '#' + t.rank + ' world · ' : ''}<span class="stars">${stars(t.rating)}</span> ${t.rating}</div>
      ${t.id === 'myclub' ? `<div class="team-meta">${t.players.length} players${t.players.length < 7 ? ' · amateurs fill the gaps' : ''}</div>` : ''}</div></button>`).join('');
    updateSides();
  }
  function updateSides() {
    for (const k of ['A', 'B']) {
      const el = $('side' + k), t = pick[k] && teamFor(pick[k]);
      el.classList.toggle('active', pick.side === k);
      el.querySelector('.side-team').innerHTML = t ? `${jersey(t.colors)}<span>${esc(t.short)}</span>` : (pick.side === k ? 'Pick a team ↓' : '—');
    }
    const cup = pick.mode === 'cup';
    $('teams').classList.toggle('cup-mode', cup);
    $('pickTitle').textContent = cup ? 'CHOOSE YOUR CUP TEAM' : pick.side === 'A' ? 'CHOOSE YOUR TEAM' : 'CHOOSE THE OPPONENT';
    $('kickoff').textContent = cup ? 'ENTER THE CUP' : 'KICK OFF';
    $('kickoff').disabled = cup ? !pick.A : !(pick.A && pick.B);
  }
  function choose(id) {
    if (pick.mode === 'cup') { pick.A = id; ctx.audio.play('menu'); renderTeams(); return; }
    if (pick.side === 'A') { pick.A = id; if (pick.B === id) pick.B = null; pick.side = pick.B ? 'A' : 'B'; }
    else { if (id === pick.A) { toast('Pick a different opponent'); return; } pick.B = id; }
    ctx.audio.play('menu');
    renderTeams();
  }

  function syncLeagueTabs() { for (const x of $('leagueTabs').children) x.classList.toggle('on', x.dataset.league === pick.league); }

  // ---------- packs ----------
  function renderPacks(idx, dir) {
    const el = $('packShelf');
    el.innerHTML = R.Packs.shelfHTML(R.Save.credits, idx);
    if (dir) { const pk = el.querySelector('.ps-pack'); pk.classList.add(dir > 0 ? 'from-right' : 'from-left'); }
  }
  // free = a gift (welcome pack, daily reward): no credits spent
  function buy(id, free) {
    const pack = R.PACKS.find((p) => p.id === id);
    if (!free && !R.Save.spend(pack.price)) {
      ctx.audio.play('error'); toast('Not enough credits — win matches to earn more');
      const it = document.querySelector(`.ps-pack[data-buy="${id}"], .pk-item[data-buy="${id}"]`);
      if (it) { it.classList.remove('shake'); void it.offsetWidth; it.classList.add('shake'); }
      return;
    }
    ctx.audio.play('buy');
    const cards = R.openPack(id);
    const results = cards.map((c) => ({ card: c, isNew: R.Save.addCard(c.id) }));
    R.Save.set('packsOpened', R.Save.data.packsOpened + 1);
    const refund = results.reduce((a, r) => a + (r.isNew ? 0 : R.DUPE_REFUND[r.card.rarity]), 0);
    if (refund) R.Save.addCredits(refund);
    refresh();
    R.Packs.open(pack, results, {
      audio: ctx.audio,
      canAgain: () => !free && R.Save.credits >= pack.price,
      onAgain: () => buy(id),
      onClub: () => show('club'),
      onDone: () => { renderPacks(); refresh(); bumpCredits(); },
    });
  }

  // ---------- club ----------
  let clubFilter = 'all';
  const SLOT_LABEL = ['WING', 'SH', 'FWD', 'FWD', 'FWD', 'FH/CE', 'WING'];
  function renderClub() {
    const owned = R.Save.owned().map((id) => R.cardById(id)).filter(Boolean);
    const team = R.myClubTeam(R.Save.owned());
    const lu = R.buildLineup(team.players);
    const order = [1, 5, 0, 6, 2, 3, 4];
    $('lineupList').innerHTML = order.map((i) => {
      const p = lu[i], real = owned.includes(p);
      return `<div class="lu-row ${real ? '' : 'sub'}"><span class="pos">${SLOT_LABEL[i]}</span><span class="nm">${real ? esc(p.name) : 'Amateur'}</span>${real ? `<span class="ov ${p.rarity}">${p.ovr}</span>` : ''}</div>`;
    }).join('') + `<div class="team-ovr">Team rating ${team.rating}${owned.length < 7 ? ` · sign ${7 - owned.length} more to field a full seven` : ''}</div>`;
    $('playClub').disabled = !owned.length;
    const rank = (r) => R.RARITIES.indexOf(r);
    const list = owned.filter((c) => clubFilter === 'all' || c.rarity === clubFilter).sort((a, b) => rank(b.rarity) - rank(a.rarity) || b.ovr - a.ovr);
    $('clubCount').textContent = `${owned.length} / ${R.CARD_POOL.length} collected`;
    $('cardGrid').innerHTML = list.length ? list.map((c) => { const q = R.Save.data.cards[c.id]; return R.Cards.html(c, q > 1 ? `<span class="qty">×${q}</span>` : '', { flippable: true }); }).join('')
      : `<div class="empty">No players here yet. Open packs in the store!</div>`;
  }

  // ---------- hub dressing: brand lockup, 3D hero renders, a fan of cards on the packs tile; loading screen ----------
  function dressHub() {
    const b = document.querySelector('[data-brand]');
    if (b && R.Brand) b.innerHTML = R.Brand.lockup();
    const fan = document.querySelector('[data-fan]');
    if (fan) {
      const owned = R.Save.owned().map((id) => R.cardById(id)).filter(Boolean).sort((a, b) => b.ovr - a.ovr);
      const pool = R.CARD_POOL;
      const pickR = (r) => pool.filter((c) => c.rarity === r).sort((a, b) => b.ovr - a.ovr)[0];
      const three = owned.length >= 3 ? [owned[1], owned[0], owned[2]] : [pickR('silver'), pickR('icon'), pickR('gold')];
      fan.innerHTML = three.filter(Boolean).map((c) => R.Cards.html(c, '', {})).join('');
      fan.closest('.tile').classList.add('has-fan');
    }
    const boot = $('boot');
    let finished = false;
    const finish = () => {
      if (finished) return; finished = true;
      if (boot) boot.classList.add('done');
      // welcome gift / daily reward once the hub is on screen
      setTimeout(() => { if (R.Daily && current === 'hub' && !$('hub').classList.contains('hidden')) R.Daily.check(); }, 700);
    };
    const heroes = () => {
      if (!R.Portraits || !R.Portraits.hero) return;
      const set = (sel, o) => {
        const img = document.querySelector(sel);
        if (!img || img.classList.contains('ready')) return;
        const url = R.Portraits.hero(o);
        if (url) { img.onload = () => img.classList.add('ready'); img.src = url; img.closest('.tile').classList.add('has-hero'); }
      };
      set('[data-hero="play"]', { pose: 'Sprint_Loop', t: 0.18, yaw: -0.75, ball: true, name: 'Hero Sprint', nat: 'FIJ', pos: 'WG', style: 'short', w: 640, h: 820, num: 7 });
      setTimeout(() => {
        const best = R.Save.owned().map((id) => R.cardById(id)).filter(Boolean).sort((a, b) => b.ovr - a.ovr)[0];
        const t = best && best.teamId && R.teamById(best.teamId);
        set('[data-hero="club"]', { pose: 'Idle_Loop', t: 0.6, yaw: -0.25, name: best ? best.name : 'Club Captain', nat: best ? best.nat : 'FRA', pos: best ? best.pos : 'FL', w: 420, h: 640, zoom: 1.02,
          kit: t ? { main: t.colors.primary, stripe: t.colors.secondary || '#fff', shorts: t.colors.shorts || '#1c1c22', socks: t.colors.socks || t.colors.primary } : null });
      }, 60);
    };
    if (R.Athlete && R.Athlete.ready) {
      R.Athlete.ready().then(() => { requestAnimationFrame(() => { heroes(); setTimeout(finish, 120); }); }, finish);
      setTimeout(finish, 6000);
    } else finish();
  }

  // ---------- wiring ----------
  function seg(id, key, parse) {
    const el = $(id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      for (const x of el.children) x.classList.toggle('on', x === b);
      settings[key] = parse(b.dataset.v);
      R.Save.set(key, settings[key]);
      ctx.audio.play('menu');
    });
  }

  R.UI = {
    jersey, cardHTML, toast, show, openPack: (id, free) => buy(id, free), hideAll, refresh, bumpCredits, settings, pick, esc, teamFor, renderTeams, syncMatchSettings,
    get ctx() { return ctx; }, get current() { return current; },
    // extra screens: render() runs each time the screen opens; refresh(data) runs on every Save change; init(ctx) once
    register(name, o) { if (o.render) renderers[name] = o.render; if (o.refresh) refreshers.push(o.refresh); if (o.init) inits.push(o.init); if (o.sync) syncers.push(o.sync); },
    // open the team picker to choose a Sevens Cup team instead of a match
    pickForCup() { pick.cupNext = true; pick.side = 'A'; pick.A = null; pick.league = 'top14'; syncLeagueTabs(); show('teams'); },
    init(c) {
      ctx = c;
      R.UI.syncSettings = () => { for (const f of syncers) f(); };
      for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => { ctx.audio.init(); ctx.audio.play('menu'); show(current === 'teams' && pick.mode === 'cup' && b.dataset.go === 'hub' ? 'cup' : b.dataset.go); });
      $('teamGrid').addEventListener('click', (e) => { const t = e.target.closest('.team'); if (t) choose(t.dataset.id); });
      $('sideA').onclick = () => { pick.side = 'A'; updateSides(); };
      $('sideB').onclick = () => { pick.side = 'B'; updateSides(); };
      $('leagueTabs').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.league === 'random') {
          const pool = R.ALL_TEAMS.filter((t) => t.id !== pick.A);
          pick.B = pool[Math.floor(Math.random() * pool.length)].id; pick.side = 'B';
          renderTeams(); toast('Opponent: ' + teamFor(pick.B).name); return;
        }
        for (const x of $('leagueTabs').children) x.classList.toggle('on', x === b);
        pick.league = b.dataset.league; renderTeams();
      });
      seg('diff', 'difficulty', (v) => v);
      seg('len', 'halfLength', (v) => parseInt(v, 10));
      seg('speed', 'timeScale', (v) => parseFloat(v));
      $('kickoff').onclick = () => {
        if (pick.mode === 'cup') { if (R.CupUI) R.CupUI.begin(pick.A, Object.assign({}, settings)); return; }
        ctx.startMatch(teamFor(pick.A), teamFor(pick.B), settings);
      };
      syncMatchSettings();
      $('packShelf').addEventListener('click', (e) => {
        const nav = e.target.closest('[data-nav]'), th = e.target.closest('[data-idx]'), b = e.target.closest('[data-buy]');
        if (nav) { ctx.audio.play('menu'); renderPacks(R.Packs.index + +nav.dataset.nav, +nav.dataset.nav); return; }
        if (th) { const i = +th.dataset.idx; ctx.audio.play('menu'); renderPacks(i, i > R.Packs.index ? 1 : -1); return; }
        if (b) buy(b.dataset.buy);
      });
      // arrows / swipe change the pack on show
      addEventListener('keydown', (e) => { if (current !== 'packs' || !$('opening').classList.contains('hidden') || document.querySelector('.po')) return; if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { const d = e.code === 'ArrowLeft' ? -1 : 1; renderPacks(R.Packs.index + d, d); } });
      let sx = null;
      $('packShelf').addEventListener('pointerdown', (e) => { sx = e.clientX; });
      $('packShelf').addEventListener('pointerup', (e) => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 60 && e.pointerType !== 'mouse') { const d = dx < 0 ? 1 : -1; renderPacks(R.Packs.index + d, d); } });
      $('packShelf').addEventListener('keydown', (e) => { const b = e.target.closest('[data-buy]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); buy(b.dataset.buy); } });
      $('clubFilters').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        for (const x of $('clubFilters').querySelectorAll('button')) x.classList.toggle('on', x === b);
        clubFilter = b.dataset.r; renderClub();
      });
      $('playClub').onclick = () => { pick.mode = 'match'; pick.A = 'myclub'; pick.side = 'B'; show('teams'); };
      let pintDiff = 'normal';
      $('pintDiff').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        for (const x of $('pintDiff').querySelectorAll('button')) x.classList.toggle('on', x === b);
        pintDiff = b.dataset.v;
      });
      $('pintCpu').onclick = () => ctx.startPint('cpu', pintDiff);
      $('pintDuo').onclick = () => ctx.startPint('duo');
      for (const f of inits) f(ctx);
      R.Save.onChange(refresh);
      dressHub();
      // Escape steps back out of a sub-screen (matches handle Escape themselves)
      addEventListener('keydown', (e) => {
        if (e.code !== 'Escape' || e.repeat || current === 'hub' || $(current).classList.contains('hidden') || !$('opening').classList.contains('hidden') || document.querySelector('.walkout')) return;
        show(current === 'teams' && pick.mode === 'cup' ? 'cup' : 'hub');
      });
      refresh();
    },
  };
})(globalThis);
