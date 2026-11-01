// Menus: hub, team select, pack store + opening, club collection, pint menu. DOM only; no game rules.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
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
  const SCREENS = ['hub', 'register', 'online', 'teams', 'packs', 'club', 'challenges', 'pint', 'cup', 'season', 'training', 'settings'];
  const MUSIC = { hub: 'menu', register: 'menu', online: 'menu', teams: 'menu', packs: 'packs', club: 'club', pint: 'pint', cup: 'comp', season: 'comp', training: 'club', settings: 'club', challenges: 'club', achievements: 'club' };
  const renderers = {}, refreshers = [], inits = [], syncers = [];   // extra screens register themselves (cupui.js, trainingui.js, settings.js)
  let ctx = null, current = 'hub';
  function show(name) {
    // first launch: no nickname yet, the registration screen stands in for the hub
    if (name === 'hub' && !R.Save.nickname) name = 'register';
    if (name === 'teams') { pick.mode = pick.cupNext ? 'cup' : 'match'; pick.cupNext = false; }
    // leaving the online lobby screen for another menu closes the lobby (src/online.js)
    if (current === 'online' && name !== 'online' && R.Online) R.Online.left();
    current = name;
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
    if (name === 'teams') { renderTeams(); sidesHeroPump(); }
    if (name === 'packs') renderPacks();
    if (name === 'hub' && R.Daily) R.Daily.check();
    if (name === 'register') regSync(true);
    if (name === 'hub' && document.querySelector('img[data-hero]:not(.ready)')) hubHeroes();   // re-arm the hero pump if a render never landed
    if (name === 'club') { slotSel = -1; renderClub(); }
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
    const ups = R.Upgrade ? R.Upgrade.ready().length : 0;
    for (const el of document.querySelectorAll("[data-club-count]")) el.textContent = tr('{n} / {all} joueurs collectionnés', '{n} / {all} players collected', { n, all: R.CARD_POOL.length }) + (ups ? ' · ' + (ups > 1 ? tr('{u} montées de niveau prêtes', '{u} level-ups ready', { u: ups }) : tr('1 montée de niveau prête', '1 level-up ready')) : '');
    for (const el of document.querySelectorAll('[data-trophies]')) el.textContent = d.trophies || 0;
    for (const el of document.querySelectorAll('[data-nick]')) el.textContent = R.Save.nickname || '';
    for (const f of refreshers) f(d);
    for (const el of document.querySelectorAll('[data-record]')) el.textContent = d.played ? tr('Bilan : {w}V {d}N {l}D', 'Record: {w}W {d}D {l}L', { w: d.won, d: d.drawn, l: d.played - d.won - d.drawn }) : '';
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
      if (!owned) { grid.innerHTML = `<div class="empty">${tr('Ton club n’a encore aucun joueur : ouvre des packs dans la boutique pour en signer.', 'Your club has no players yet — open packs in the store to sign some.')}</div>`; updateSides(); return; }
    } else list = R.ALL_TEAMS.filter((t) => t.league === pick.league).sort((a, b) => (pick.league === 'intl' ? (a.rank || 99) - (b.rank || 99) : b.rating - a.rating));
    grid.innerHTML = list.map((t) => `<button class="team ${pick.A === t.id ? 'pickA' : ''} ${pick.B === t.id ? 'pickB' : ''}" data-id="${t.id}" style="--c1:${t.colors.primary}">
      ${t.league === 'club' ? jersey(t.colors) : R.Cards.crest(t)}<div><div class="team-name">${esc(t.name)}</div><div class="team-meta">${t.rank ? tr('{r}e mondial · ', '#{r} world · ', { r: t.rank }) : ''}<span class="stars">${stars(t.rating)}</span> ${t.rating}</div>
      ${t.id === 'myclub' ? `<div class="team-meta">${tr('{n} joueurs', '{n} players', { n: t.players.length })}${t.players.length < 7 ? tr(' · des amateurs complètent', ' · amateurs fill the gaps') : ''}</div>` : ''}</div></button>`).join('');
    updateSides();
  }
  // team profile for the matchup panels: averages of the seven the engine would pick
  function profile(t) {
    const lu = (t.lineup && t.lineup.length === 7 ? t.lineup.map((p, i) => p || R.buildLineup(t.players)[i]) : R.buildLineup(t.players)).filter(Boolean);
    const avg = (f) => Math.round(lu.reduce((a, p) => a + f(p), 0) / Math.max(1, lu.length));
    const n = (v) => (typeof v === 'number' ? v : 70);
    const star = lu.slice().sort((a, b) => n(b.ovr) - n(a.ovr))[0];
    return { att: avg((p) => (n(p.han) + n(p.pac)) / 2), def: avg((p) => (n(p.tac) + n(p.pow)) / 2), pac: avg((p) => n(p.pac)), kic: avg((p) => n(p.kic)), star };
  }
  function sideHero(t, star, flip) {
    if (!R.Portraits || !R.Portraits.hero || !star) return '';
    const c = t.colors || {};
    const url = R.Portraits.hero({ pose: 'Idle_Loop', t: 0.4, yaw: flip ? 0.35 : -0.35, name: star.name, nat: star.nat, pos: star.pos, w: 360, h: 520, zoom: 1.04, num: 9,
      kit: { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary }, team: t });
    return url ? `<img class="sd-hero" src="${url}" alt="">` : '';
  }
  function sideHTML(t, k, other) {
    const P = profile(t), O = other ? profile(other) : null;
    const bar = (l, v, key) => `<div class="sd-bar"><span>${l}</span><i><b style="width:${Math.max(4, Math.min(100, (v - 50) * 2.2))}%"></b></i><em class="${O ? (v > O[key] ? 'up' : v < O[key] ? 'dn' : '') : ''}">${v}</em></div>`;
    return `<div class="sd" style="--c1:${t.colors.primary};--c2:${t.colors.secondary || '#fff'}">
      ${sideHero(t, P.star, k === 'B')}
      <div class="sd-top">${R.Cards.crest(t)}<div><div class="sd-name">${esc(t.name)}</div><div class="sd-meta">${t.rank ? tr('{r}e mondial', 'World #{r}', { r: t.rank }) : t.league === 'club' ? tr('Cohésion {c}/21', 'Chemistry {c}/21', { c: t.chemistry || 0 }) : 'Top 14'}</div></div><div class="sd-ovr">${t.rating}<small>OVR</small></div></div>
      <div class="sd-bars">${bar('ATT', P.att, 'att')}${bar('DEF', P.def, 'def')}${bar(tr('VIT', 'PACE'), P.pac, 'pac')}${bar(tr('PIED', 'KICK'), P.kic, 'kic')}</div>
      ${P.star ? `<div class="sd-star"><small>${tr('Joueur clé', 'Key player')}</small>${esc(P.star.name)} <b>${P.star.ovr}</b></div>` : ''}
    </div>`;
  }
  function updateSides() {
    const cup = pick.mode === 'cup';
    for (const k of ['A', 'B']) {
      const el = $('side' + k), t = pick[k] && teamFor(pick[k]);
      const o = pick[k === 'A' ? 'B' : 'A'], other = o && teamFor(o);
      el.classList.toggle('active', pick.side === k);
      el.classList.toggle('filled', !!t);
      el.querySelector('.side-team').innerHTML = t ? sideHTML(t, k, other) : `<div class="sd-empty">${pick.side === k ? tr('Choisis une équipe ci-dessous', 'Pick a team below') : '—'}</div>`;
    }
    $('teams').classList.toggle('cup-mode', cup);
    $('pickTitle').textContent = cup ? tr('CHOISIS TON ÉQUIPE DE COUPE', 'CHOOSE YOUR CUP TEAM') : pick.side === 'A' ? tr('CHOISIS TON ÉQUIPE', 'CHOOSE YOUR TEAM') : tr('CHOISIS L’ADVERSAIRE', 'CHOOSE THE OPPONENT');
    $('kickoff').textContent = cup ? tr('ENTRER DANS LA COUPE', 'ENTER THE CUP') : R.I18n.t('kickoff');
    $('kickoff').disabled = cup ? !pick.A : !(pick.A && pick.B);
  }
  function choose(id) {
    if (pick.mode === 'cup') { pick.A = id; ctx.audio.play('menu'); renderTeams(); return; }
    if (pick.side === 'A') { pick.A = id; if (pick.B === id) pick.B = null; pick.side = pick.B ? 'A' : 'B'; }
    else { if (id === pick.A) { toast(tr('Choisis un autre adversaire', 'Pick a different opponent')); return; } pick.B = id; }
    ctx.audio.play('menu');
    renderTeams();
  }

  function syncLeagueTabs() { for (const x of $('leagueTabs').children) x.classList.toggle('on', x.dataset.league === pick.league); }

  // the matchup side heroes render synchronously; if the portrait rig is not ready yet they come up empty — re-dress once it is
  let sidesIv = 0, sidesTries = 0;
  function sidesHeroPump() {
    clearInterval(sidesIv);
    if (!R.Portraits || !R.Portraits.hero || (R.Athlete && R.Athlete.isReady && R.Athlete.isReady())) return;
    sidesTries = 0;
    sidesIv = setInterval(() => {
      if (current !== 'teams' || document.querySelector('.sd-hero') || ++sidesTries > 40) { clearInterval(sidesIv); return; }
      if (R.Athlete && R.Athlete.isReady && R.Athlete.isReady()) { clearInterval(sidesIv); updateSides(); }
    }, 700);
  }

  // ---------- packs ----------
  function renderPacks(idx, dir) {
    const el = $('packShelf');
    el.innerHTML = R.Packs.shelfHTML(R.Save.credits, idx);
    
  }
  // free = a gift (welcome pack, daily reward): no credits spent
  function buy(id, free) {
    const pack = R.PACKS.find((p) => p.id === id);
    if (!free && !R.Save.spend(pack.price)) {
      ctx.audio.play('error'); toast(tr('Pas assez de crédits : gagne des matchs pour en obtenir', 'Not enough credits — win matches to earn more'));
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

  // ---------- club: squad builder (pick the seven starters on a pitch) + collection ----------
  let clubFilter = 'all', slotSel = -1;
  const PITCH = [[17, 79], [31, 49], [18, 17], [50, 17], [82, 17], [69, 49], [83, 79]];   // card centre x, y % per engine slot
  function slotHTML(c, i, ch) {
    const S = R.Squad.SLOTS[i], sel = slotSel === i ? ' sel' : '', at = `left:${PITCH[i][0]}%;top:${PITCH[i][1]}%`;
    if (!c) return `<button class="sq-slot empty${sel}" data-slot="${i}" style="${at}"><b>+</b><span>${S.label}</span></button>`;
    const out = !R.Squad.fits(i, c);
    return `<button class="sq-slot sq-card${sel}${out ? ' out' : ''}" data-slot="${i}" style="${at}" title="${esc(c.name)} · ${c.pos}">
      ${R.Cards.html(c, '', { size: '82px' })}
      <span class="sq-ch c${ch}" title="${tr('Cohésion {c} sur 3', 'Chemistry {c} of 3', { c: ch })}">${ch}</span>
      <span class="sq-lbl">${S.label}</span></button>`;
  }
  // chemistry links between neighbouring slots only: gold = same nation and club, ivory = one of them, faint = none
  function linksSVG(st) {
    const ln = R.Squad.ADJ.map(([a, b]) => {
      const x = st[a], y = st[b];
      if (!x || !y) return '';
      const n = (x.nat === y.nat ? 1 : 0) + (x.teamId && x.teamId === y.teamId ? 1 : 0);
      const xy = `x1="${PITCH[a][0]}" y1="${PITCH[a][1]}" x2="${PITCH[b][0]}" y2="${PITCH[b][1]}"`;
      return `<line class="lk-under" ${xy}/><line class="lk-${['none', 'one', 'both'][n]}" ${xy}/>`;
    }).join('');
    return `<svg class="sq-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ln}</svg>`;
  }
  function saveSquad(st) { R.Save.set('squad', st.map((c) => (c ? c.id : null))); }
  function renderClub() {
    const owned = R.Save.owned().map((id) => (R.ownedCard || R.cardById)(id)).filter(Boolean);
    const upReady = new Set(R.Upgrade ? R.Upgrade.ready() : []);
    const st = R.Squad.starters(R.Save.owned()), chem = R.Squad.chemistry(st);
    const team = R.myClubTeam(R.Save.owned());
    const ovr = R.Squad.rating(st);
    const cid = R.ClubId ? R.ClubId.get() : {};
    $('lineupList').innerHTML = `<div class="sq-club"><span class="sq-crest" style="--p:${cid.primary || '#111A2E'};--s:${cid.secondary || '#E8B64C'}">${esc(R.ClubId ? R.ClubId.short() : 'MC')}</span><div><b>${esc(team.name)}</b><small>${R.Stadium ? R.Stadium.meta() : ''}</small></div></div>
      <div class="sq-head"><div><small>${tr('Note', 'Rating')}</small><b>${ovr}</b></div><div><small>${tr('Cohésion', 'Chemistry')}</small><b>${chem.total}<em>/21</em></b></div>
        <div class="sq-actions"><button class="sq-btn" data-sq="auto">${tr('Compo auto', 'Auto-pick')}</button><button class="sq-btn" data-sq="clear">${tr('Vider', 'Clear')}</button></div></div>
      <div class="sq-pitch${slotSel >= 0 ? ' picking' : ''}"><i class="sq-line l1"></i><i class="sq-line l2"></i><i class="sq-line l3"></i>${linksSVG(st)}${st.map((c, i) => slotHTML(c, i, chem.per[i])).join('')}</div>
      <div class="sq-legend"><span><i class="lk-both"></i>${tr('Même nation et même club', 'Same nation and club')}</span><span><i class="lk-one"></i>${tr('Nation ou club', 'Nation or club')}</span><span><i class="lk-none"></i>${tr('Aucun lien', 'No link')}</span></div>
      <div class="sq-hint">${slotSel >= 0 ? tr('Choisis un joueur pour <b>{s}</b> dans ta collection', 'Pick a player for <b>{s}</b> from your collection', { s: R.Squad.SLOTS[slotSel].label }) + (st[slotSel] ? ` · <button class="link" data-sq="remove">${tr('retirer', 'remove')}</button>` : '') : owned.length ? tr('Touche un poste, puis une carte. Un voisin de même nation ou de même club et un joueur à son poste augmentent la cohésion.', 'Tap a position, then a card. A neighbour from the same nation or club and playing in position raise chemistry.') : tr('Ouvre des packs pour signer tes premiers joueurs.', 'Open packs to sign your first players.')}</div>
      ${owned.length < 7 ? `<div class="team-ovr">${tr('Signe encore {n} joueur(s) pour aligner un sept complet · des amateurs complètent', 'Sign {n} more to field a full seven · amateurs fill the gaps', { n: 7 - owned.length })}</div>` : ''}`;
    if (slotSel >= 0) $('clubColl').open = true;
    if (R.Stadium) {
      $('stadMeta').textContent = R.Stadium.meta(); $('stadBody').innerHTML = R.Stadium.html();
      $('identMeta').textContent = R.ClubId.name(); $('identBody').innerHTML = R.ClubId.html();
    }
    $('playClub').disabled = !owned.length;
    const rank = (r) => R.RARITIES.indexOf(r);
    const starting = new Set(st.filter(Boolean).map((c) => c.id));
    let list = owned.filter((c) => clubFilter === 'all' || c.rarity === clubFilter);
    // while picking a slot, players who fit it come first
    list.sort((a, b) => (slotSel >= 0 ? R.Squad.fits(slotSel, b) - R.Squad.fits(slotSel, a) : 0) || rank(b.rarity) - rank(a.rarity) || b.ovr - a.ovr);
    $('clubCount').textContent = tr('{n} / {all} collectionnés', '{n} / {all} collected', { n: owned.length, all: R.CARD_POOL.length });
    $('cardGrid').classList.toggle('picking', slotSel >= 0);
    $('cardGrid').innerHTML = list.length ? list.map((c) => {
      const q = R.Save.data.cards[c.id];
      const tags = (q > 1 ? `<span class="qty">×${q}</span>` : '') + (starting.has(c.id) ? '<span class="xi">XI</span>' : '') + (upReady.has(c.id) ? `<span class="up-ready" title="${tr('Prêt à monter de niveau', 'Ready to level up')}">▲</span>` : '');
      const fit = slotSel >= 0 ? (R.Squad.fits(slotSel, c) ? ' fit' : ' nofit') : '';
      return `<div class="cg-cell${fit}">${R.Cards.html(c, tags, {})}</div>`;
    }).join('') : `<div class="empty">${tr('Aucun joueur ici pour l’instant. Ouvre des packs dans la boutique !', 'No players here yet. Open packs in the store!')}</div>`;
  }

  // ---------- card detail: stats, level, training XP and upgrades (upgrade.js) ----------
  let detailId = null;
  function detailHTML(id) {
    const base = R.cardById(id), U = R.Upgrade;
    if (!base || !U) return '';
    const c = R.ownedCard(id), k = U.check(id), lv = k.lv || 0;
    const C = R.Cards, t = C.teamOf(base);
    const st = R.Squad.starters(R.Save.owned());
    const slot = st.findIndex((x) => x && x.id === id);
    const copies = R.Save.data.cards[id] || 0;
    const STATS = [['pac', tr('Vitesse', 'Pace')], ['pow', tr('Puissance', 'Power')], ['tac', tr('Plaquage', 'Tackling')], ['han', tr('Jeu de mains', 'Handling')], ['kic', tr('Jeu au pied', 'Kicking')]];
    const next = k.max ? 0 : 1;
    const stat = ([key, label], i) => {
      const b = base[key] || 0, v = c[key] || b, add = v - b, nx = Math.min(99, v + next) - v;
      return `<li style="--i:${i}"><span>${label}</span><i><u class="b" style="--v:${b / 100}"></u><u class="p" style="--o:${b / 100};--v:${add / 100}"></u><u class="n" style="--o:${v / 100};--v:${nx / 100}"></u></i><b>${v}${add ? `<em>+${add}</em>` : ''}</b></li>`;
    };
    const pips = Array.from({ length: U.MAX }, (_, i) => `<i class="${i < lv ? 'on' : i === lv && !k.max ? 'next' : ''}"></i>`).join('');
    const xpPct = k.max ? 1 : Math.min(1, k.xp / k.need);
    const price = `<span class="cd-price"><i class="coin"></i>${k.price}</span>`;
    const opt = (via, title, sub, can, why) => `<button class="cd-opt" data-up="${via}" ${can ? '' : 'disabled'}><span><b>${title}</b><small>${can ? sub : why}</small></span>${price}</button>`;
    const upBlock = k.max
      ? `<div class="cd-maxed">${tr('Niveau maximum · niveau {lv} · +{lv} sur chaque stat', 'Fully upgraded · level {lv} · +{lv} on every stat', { lv })}</div>`
      : `<div class="cd-opts">
          ${opt('xp', tr('S’entraîner', 'Train up'), tr('Utilise {n} XP d’entraînement', 'Uses {n} training XP', { n: k.need }), k.viaXP && k.credits, !k.viaXP ? tr('Encore {n} XP nécessaires', '{n} more XP needed', { n: k.need - k.xp }) : tr('Pas assez de crédits', 'Not enough credits'))}
        </div>`;
    return `<div class="cd" role="dialog" aria-modal="true" aria-label="${esc(base.name)}">
      <button class="cd-x" data-cd="close" aria-label="${tr('Fermer', 'Close')}">×</button>
      <div class="cd-card">${C.html(c, '', { flippable: true })}<p class="cd-flip">${tr('Touche la carte pour la retourner', 'Tap the card to flip it')}</p></div>
      <div class="cd-info">
        <div class="cd-k"><span class="cd-tier t-${C.tier(base)}">${C.TIER_LABEL[C.tier(base)]}</span>${C.flag(base.nat)}<span>${esc(C.COUNTRY[base.nat] || base.nat)} · ${esc(C.POSITION[base.pos] || base.pos)}</span></div>
        <h2>${esc(base.name)}</h2>
        <div class="cd-meta">${t ? `${C.crest(t)}<span>${esc(t.name)}</span>` : `<span>${esc(base.team || '')}</span>`}<span class="dot">·</span><span>${copies > 1 ? tr('{n} exemplaires', '{n} copies', { n: copies }) : tr('{n} exemplaire', '{n} copy', { n: copies })}</span><span class="dot">·</span><span class="${slot >= 0 ? 'xi-on' : ''}">${slot >= 0 ? tr('Titulaire', 'Starting') + ` · ${R.Squad.SLOTS[slot].label}` : tr('Remplaçant', 'Bench')}</span></div>
        <div class="cd-ovr"><b>${c.ovr}</b><span>OVR${lv ? ` <em>+${lv}</em>` : ''}</span><div class="cd-lv"><small>${tr('Niveau', 'Level')} ${lv} / ${U.MAX}</small><div class="cd-pips">${pips}</div></div></div>
        <ul class="cd-stats">${STATS.map(stat).join('')}</ul>
        <div class="cd-xp"><div class="cd-xp-h"><b>${tr('XP d’entraînement', 'Training XP')}</b><span>${k.max ? tr('Niveau max', 'Max level') : `${k.xp} / ${k.need}`}</span></div><i><u style="width:${(xpPct * 100).toFixed(1)}%"></u></i>
          <small>${slot >= 0 ? tr('Gagne de l’XP à chaque match de Mon club : plus pour les victoires, essais, plaquages et franchissements.', 'Earns XP in every My Club match: more for wins, tries, tackles and breaks.') : tr('Mets ce joueur dans ton sept de départ pour gagner de l’XP en match de Mon club.', 'Put this player in your starting seven to earn XP in My Club matches.')}</small></div>
        <div class="cd-up"><h4>${tr('Monter de niveau', 'Level up')} <span>${k.max ? '' : `→ ${lv + 1} · ` + tr('+1 de note, +1 sur chaque stat', '+1 OVR, +1 on every stat')}</span></h4>${upBlock}</div>
      </div></div>`;
  }
  function openDetail(id) {
    detailId = id;
    let ov = $('cardDetail');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'cardDetail'; ov.className = 'overlay cd-ov';
      document.body.appendChild(ov);
      ov.addEventListener('click', (e) => {
        if (e.target === ov || e.target.closest('[data-cd="close"]')) { closeDetail(); return; }
        const b = e.target.closest('[data-up]');
        if (b && !b.disabled) {
          const lv = R.Upgrade.upgrade(detailId, b.dataset.up);
          if (lv) {
            ctx.audio.play('buy'); bumpCredits();
            toast(tr('{n} passe niveau {lv} : +1 de note', '{n} reaches level {lv}: +1 OVR', { n: R.Cards.surnameOf(R.cardById(detailId).name), lv }));
            ov.innerHTML = detailHTML(detailId);
            ov.querySelector('.cd').classList.add('leveled');
            renderClub(); refresh();
          } else { ctx.audio.play('error'); }
        }
      });
      addEventListener('keydown', (e) => { if (e.code === 'Escape' && detailId && !ov.classList.contains('hidden')) { e.stopImmediatePropagation(); closeDetail(); } }, true);
    }
    ov.innerHTML = detailHTML(id);
    ov.classList.remove('hidden');
    ctx.audio.play('menu');
  }
  function closeDetail() { const ov = $('cardDetail'); if (ov) ov.classList.add('hidden'); detailId = null; }
  function cardClick(e) {
    if (slotSel >= 0) return;
    const card = e.target.closest('.rc'); if (!card) return;
    openDetail(card.dataset.id);
  }
  function clubClick(e) {
    const slot = e.target.closest('[data-slot]'), act = e.target.closest('[data-sq]');
    if (act) {
      const st = R.Squad.starters(R.Save.owned());
      if (act.dataset.sq === 'auto') { saveSquad(R.Squad.auto(R.Save.owned())); slotSel = -1; toast(tr('Meilleur sept aligné', 'Best seven picked')); }
      if (act.dataset.sq === 'clear') { R.Save.set('squad', [null, null, null, null, null, null, null]); slotSel = -1; }
      if (act.dataset.sq === 'remove' && slotSel >= 0) { const sv = R.Squad.saved() || st; sv[slotSel] = null; saveSquad(sv); slotSel = -1; }
      ctx.audio.play('menu'); renderClub(); return;
    }
    if (slot) { const i = +slot.dataset.slot; slotSel = slotSel === i ? -1 : i; ctx.audio.play('menu'); renderClub(); }
  }
  function placeCard(e) {
    if (slotSel < 0) return;
    const card = e.target.closest('.rc'); if (!card) return;
    e.stopPropagation(); e.preventDefault();
    const c = R.cardById(card.dataset.id); if (!c) return;
    const st = R.Squad.saved() || R.Squad.starters(R.Save.owned());
    const prev = st.findIndex((x) => x && x.id === c.id);
    if (prev >= 0) st[prev] = st[slotSel];   // already starting: swap the two places
    st[slotSel] = c;
    saveSquad(st);
    if (!R.Squad.fits(slotSel, c)) toast(tr('{n} joue hors de son poste : la cohésion baisse', '{n} is out of position: chemistry drops', { n: R.Cards.surnameOf(c.name) }));
    slotSel = -1; ctx.audio.play('menu'); renderClub();
  }

  // ---------- hub dressing: brand lockup, 3D hero renders, a fan of cards on the packs tile; loading screen ----------
  // hero renders fill lazily (pintui pump pattern): Portraits.hero() returns null until the rig is ready — retry instead of leaving the tile empty
  const heroWant = new Map();
  let heroPumping = false;
  function hubHeroes() {
    if (!R.Portraits || !R.Portraits.hero) return;
    const ask = (sel, o) => { const img = document.querySelector(sel); if (img && !img.classList.contains('ready')) heroWant.set(sel, o); };
    ask('[data-hero="play"]', { pose: 'Sprint_Loop', t: 0.18, yaw: -0.75, ball: true, name: 'Hero Sprint', nat: 'FIJ', pos: 'WG', style: 'short', w: 760, h: 980, num: 7, bg: false });
    const best = R.Save.owned().map((id) => R.cardById(id)).filter(Boolean).sort((a, b) => b.ovr - a.ovr)[0];
    const t = best && best.teamId && R.teamById(best.teamId);
    ask('[data-hero="club"]', { pose: 'Idle_Loop', t: 0.6, yaw: -0.25, name: best ? best.name : 'Club Captain', nat: best ? best.nat : 'FRA', pos: best ? best.pos : 'FL', w: 420, h: 640, zoom: 1.02,
      kit: t ? { main: t.colors.primary, stripe: t.colors.secondary || '#fff', shorts: t.colors.shorts || '#1c1c22', socks: t.colors.socks || t.colors.primary } : null });
    if (heroPumping) return;
    heroPumping = true;
    let tries = 0;
    const pump = () => {
      const first = heroWant.entries().next();
      if (first.done || tries++ > 80) { heroPumping = false; return; }
      const [sel, o] = first.value;
      const img = document.querySelector(sel);
      if (!img || img.classList.contains('ready')) { heroWant.delete(sel); setTimeout(pump, 16); return; }
      let url = null;
      try { url = R.Portraits.hero(o); } catch (e) { url = null; }
      if (url) {
        heroWant.delete(sel);
        img.onload = () => img.classList.add('ready');
        img.src = url;
        const host = img.closest('.tile, .hs-art'); if (host) host.classList.add('has-hero');
        setTimeout(pump, 30);
      } else setTimeout(pump, 700);   // portraits not ready yet — keep the tile on the retry list
    };
    pump();
  }
  function dressHub() {
    for (const b of document.querySelectorAll('[data-brand]')) if (R.Brand) b.innerHTML = R.Brand.lockup();
    dressFan();
    finishBoot();
  }
  function dressFan() {
    const fan = document.querySelector('[data-fan]');
    if (fan) {
      const owned = R.Save.owned().map((id) => R.cardById(id)).filter(Boolean).sort((a, b) => b.ovr - a.ovr);
      const pool = R.CARD_POOL;
      const pickR = (r) => pool.filter((c) => c.rarity === r).sort((a, b) => b.ovr - a.ovr)[0];
      const three = owned.length >= 3 ? [owned[1], owned[0], owned[2]] : [pickR('silver'), pickR('icon'), pickR('gold')];
      fan.innerHTML = three.filter(Boolean).map((c) => R.Cards.html(c, '', {})).join('');
      const fh = fan.closest('.tile, .hs-art'); if (fh) fh.classList.add('has-fan');
    }
  }
  function finishBoot() {
    const dt = document.querySelector('[data-hs-date]');
    if (dt) dt.textContent = new Date().toLocaleDateString(R.I18n.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    const boot = $('boot');
    let finished = false;
    const finish = () => {
      if (finished) return; finished = true;
      const reveal = () => {
        if (boot) boot.classList.add('done');
        // welcome gift / daily reward once the hub is on screen
        setTimeout(() => { if (R.Daily && current === 'hub' && !$('hub').classList.contains('hidden')) R.Daily.check(); }, 700);
      };
      // the boot intro always plays to the end (or until skipped); reveal once both it and loading are done
      if (R.Intro && R.Intro.ready) R.Intro.ready(reveal); else reveal();
    };
    if (R.Athlete && R.Athlete.ready) {
      R.Athlete.ready().then(() => { requestAnimationFrame(() => { hubHeroes(); setTimeout(finish, 120); }); }, finish);
      setTimeout(finish, 6000);
    } else { hubHeroes(); finish(); }
  }

  // ---------- registration (first launch): pick a nickname, then the hub ----------
  function regSync(focus) {
    const inp = $('regNick'); if (!inp) return;
    const ok = !!R.Save.cleanNick(inp.value);
    $('regGo').disabled = !ok;
    $('regRule').classList.toggle('bad', !!inp.value.trim() && !ok);
    if (focus) setTimeout(() => { if (current === 'register') inp.focus({ preventScroll: true }); }, 60);
  }
  function regSubmit(e) {
    if (e) e.preventDefault();
    if (!R.Save.setNickname($('regNick').value)) { ctx.audio.play('error'); regSync(); return; }
    ctx.audio.init(); ctx.audio.play('menu');
    show('hub');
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
    jersey, cardHTML, toast, show, openCard: (id) => openDetail(id), openPack: (id, free) => buy(id, free), hideAll, refresh, bumpCredits, settings, pick, esc, teamFor, renderTeams, syncMatchSettings,
    get ctx() { return ctx; }, get current() { return current; },
    // extra screens: render() runs each time the screen opens; refresh(data) runs on every Save change; init(ctx) once
    register(name, o) { if (o.render) renderers[name] = o.render; if (o.refresh) refreshers.push(o.refresh); if (o.init) inits.push(o.init); if (o.sync) syncers.push(o.sync); },
    // open the team picker to choose a Sevens Cup team instead of a match
    pickForCup() { pick.cupNext = true; pick.side = 'A'; pick.A = null; pick.league = 'top14'; syncLeagueTabs(); show('teams'); },
    init(c) {
      ctx = c;
      R.UI.syncSettings = () => { for (const f of syncers) f(); };
      for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => { ctx.audio.init(); ctx.audio.play('menu'); hidePlayMenu(); show(current === 'teams' && pick.mode === 'cup' && b.dataset.go === 'hub' ? 'cup' : b.dataset.go); });
      // hub team sheet: JOUER unfolds its game modes in place; hovering a row swaps the art on the right
      const playTile = $('playTile'), playRow = playTile && playTile.closest('.hs-row'), hub = $('hub');
      const hidePlayMenu = () => { if (playRow) { playRow.classList.remove('open'); playTile.setAttribute('aria-expanded', 'false'); } };
      if (playTile) playTile.onclick = () => { ctx.audio.init(); ctx.audio.play('menu'); const o = !playRow.classList.contains('open'); playRow.classList.toggle('open', o); playTile.setAttribute('aria-expanded', o); hub.dataset.stage = 'play'; };
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && playRow && playRow.classList.contains('open') && current === 'hub') { e.stopImmediatePropagation(); hidePlayMenu(); } }, true);
      for (const r of document.querySelectorAll('#hub [data-stage-to]')) {
        const set = () => { hub.dataset.stage = r.dataset.stageTo; };
        r.addEventListener('mouseenter', set); r.addEventListener('focusin', set);
      }
      const sheet = hub.querySelector('.hs-sheet');
      if (sheet) sheet.addEventListener('mouseleave', () => { hub.dataset.stage = 'play'; });
      $('teamGrid').addEventListener('click', (e) => { const t = e.target.closest('.team'); if (t) choose(t.dataset.id); });
      $('sideA').onclick = () => { pick.side = 'A'; updateSides(); };
      $('sideB').onclick = () => { pick.side = 'B'; updateSides(); };
      $('leagueTabs').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.league === 'random') {
          const pool = R.ALL_TEAMS.filter((t) => t.id !== pick.A);
          pick.B = pool[Math.floor(Math.random() * pool.length)].id; pick.side = 'B';
          renderTeams(); toast(tr('Adversaire : ', 'Opponent: ') + teamFor(pick.B).name); return;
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
      $('lineupList').addEventListener('click', clubClick);
      if (R.Stadium) { R.Stadium.bind($('stadBody'), () => { renderClub(); refresh(); }); R.Stadium.bind($('identBody'), () => { renderClub(); refresh(); }); }
      // folds remember whether they are open (collection open by default)
      { const K = 'rugby7.clubFold'; let fs = {}; try { fs = JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) { /* ignore */ }
        for (const d of document.querySelectorAll('#club .club-sec')) {
          d.open = d.dataset.k in fs ? fs[d.dataset.k] : d.dataset.k === 'coll';
          d.addEventListener('toggle', () => { fs[d.dataset.k] = d.open; try { localStorage.setItem(K, JSON.stringify(fs)); } catch (e) { /* ignore */ } });
        } }
      $('cardGrid').addEventListener('click', placeCard, true);
      $('cardGrid').addEventListener('click', cardClick);
      $('playClub').onclick = () => { pick.mode = 'match'; pick.A = 'myclub'; pick.side = 'B'; show('teams'); };
      $('regForm').addEventListener('submit', regSubmit);
      $('regNick').addEventListener('input', () => regSync());
      // the pub screen (#pint) is src/pintui.js
      for (const f of inits) f(ctx);
      R.Save.onChange(refresh);
      // language switch: rebuild the visible screen in place (no route change, no reload)
      R.I18n.onChange(() => {
        if (current === 'teams') updateSides();
        if (current === 'packs') renderPacks(R.Packs.index);
        if (current === 'club') renderClub();
        if (detailId && $('cardDetail') && !$('cardDetail').classList.contains('hidden')) $('cardDetail').innerHTML = detailHTML(detailId);
        if (current === 'teams' || current === 'club') renderTeams();
        if (renderers[current] && current !== 'pint') renderers[current]();
        dressFan();
        if (R.Daily && current === 'hub') R.Daily.check();   // pintui re-renders itself, keeping its selection
        refresh();
      });
      dressHub();
      // Escape steps back out of a sub-screen (matches handle Escape themselves)
      addEventListener('keydown', (e) => {
        if (e.code !== 'Escape' || e.repeat || current === 'hub' || current === 'register' || $(current).classList.contains('hidden') || !$('opening').classList.contains('hidden') || document.querySelector('.walkout')) return;
        show(current === 'teams' && pick.mode === 'cup' ? 'cup' : 'hub');
      });
      refresh();
    },
  };

  // the Défis screen (squad-building challenges) lives in src/challengesui.js
})(globalThis);
