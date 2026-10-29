// DÉFIS screen: the squad-building challenges (logic in src/challenges.js) as brass plaques on two honours
// boards in the club room (3D scene: src/challengeroom.js; flat plaque grid without WebGL). Career on the left,
// weekly on the right with its reset countdown. Each plaque shows how the seven My Club would field right now
// measures up (Challenges.check), the reward, and a brass Claim button once it is done; Challenges.claim(id)
// pays once and unlocks the next. The detail plaque and count plaque reuse the trophy room's (src/achievements.css).
(function (root) {
  'use strict';
  const R = root.Rugby;
  if (!R || !R.UI || !R.UI.register) return;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CH = () => R.Challenges;
  const CR = () => R.ClubRoom;

  // ---------- rows ----------
  const packName = (id) => { const p = R.PACKS && R.PACKS.find((x) => x.id === id); return p ? p.name : 'Pack'; };
  const rewardLabel = (r) => [r.credits ? String(r.credits) : '', r.pack ? packName(r.pack) : ''].filter(Boolean).join(' + ');
  const KIND = {
    own: ['Choisis par toi', 'Own picks'], gold: ['Or ou mieux', 'Gold or better'], club: ['Même club', 'Same club'],
    nat: ['Même nation', 'Same nation'], chem: ['Cohésion', 'Chemistry'], ovr: ['Meilleure note', 'Top rating'],
  };
  // the weekly descriptions end with a reset note: the board already says it
  const trimWeekly = (s) => String(s).replace(/\s*(Resets every week\.|Remis à zéro chaque semaine\.)\s*$/, '');
  function meterOf(m) {
    if (!m) return null;
    const pct = m.kind === 'chem' ? '%' : '';
    const value = m.max ? `${m.cur}${pct} · max ${m.need}${pct}` : `${m.cur}${pct} / ${m.need}${pct}`;
    const ok = !!(m.ok && m.full);
    const over = (m.max || m.exact) && m.cur > m.need;
    const k = ok ? 1 : m.max ? (m.need ? Math.min(1, m.need / Math.max(1, m.cur)) : 0) : m.need ? Math.min(1, m.cur / m.need) : 0;
    return { label: tr(KIND[m.kind][0], KIND[m.kind][1]), value, k, tone: ok ? 'ok' : over ? 'over' : '', ok, full: m.full };
  }
  const STATUS = {
    active: ['En cours', 'In progress'], done: ['À récupérer', 'Ready to claim'], claimed: ['Récupéré', 'Claimed'], locked: ['Verrouillé', 'Locked'],
  };
  function fmtLeft(ms) {
    const h = Math.max(0, Math.floor(ms / 36e5)), d = Math.floor(h / 24), hh = h % 24, mm = Math.max(0, Math.floor(ms / 6e4) % 60);
    return d ? tr('{d} j {h} h', '{d}d {h}h', { d, h: String(hh).padStart(2, '0') }) : tr('{h} h {m} min', '{h}h {m}m', { h: hh, m: String(mm).padStart(2, '0') });
  }

  function board() {
    const c = CH(), all = c.all();
    let check = {};
    try { check = c.check(R.myClubTeam(R.Save.owned())); } catch (e) { check = {}; }
    const rows = all.map((d, i) => {
      const m = meterOf(check[d.id]);
      const prev = all[i - 1];
      let statusText = tr(STATUS[d.status][0], STATUS[d.status][1]);
      if (d.status === 'active' && m && m.ok) statusText = tr('Sept prêt · gagne', 'Seven ready · win');
      return {
        id: d.id, weekly: d.weekly, status: d.status, name: d.name,
        desc: d.weekly ? trimWeekly(d.desc) : d.desc, fullDesc: d.desc,
        n: (d.weekly ? 'H' : 'N°') + ' ' + String(d.weekly ? i - 5 : i + 1).padStart(2, '0'),
        reward: { label: rewardLabel(d.reward), credits: d.reward.credits || 0, pack: d.reward.pack || null },
        meter: d.status === 'active' ? m : null, rawMeter: m,
        hint: prev ? tr('Récupère « {p} » pour débloquer', 'Claim “{p}” to unlock', { p: prev.name }) : '',
        statusText, stampText: tr('Récupéré', 'Claimed'),
      };
    });
    return { career: rows.filter((r) => !r.weekly), weekly: rows.filter((r) => r.weekly) };
  }

  // ---------- DOM: detail plaque, claim buttons, flat fallback ----------
  function plaqueHTML(r) {
    const locked = r.status === 'locked';
    let bar = '';
    if (r.meter) bar = `<div class="tp-prog${r.meter.tone === 'over' ? ' over' : ''}"><i style="width:${(r.meter.k * 100).toFixed(1)}%"></i></div>
      <div class="tp-pn">${esc(r.meter.label)} · ${esc(r.meter.value)}${r.meter.full ? '' : ` · ${tr('sept incomplet', 'seven incomplete')}`}</div>`;
    const reset = r.weekly ? `<p class="tp-desc ch-reset">${esc(tr('Remise à zéro dans {t}', 'Resets in {t}', { t: fmtLeft(CH().resetIn()) }))}</p>` : '';
    return `${CR().screws(4)}
      <div class="tp-grp">${esc(r.weekly ? tr('Défi hebdo', 'Weekly challenge') : tr('Défi de carrière', 'Career challenge'))} · ${esc(r.n)}</div>
      <b class="tp-name">${esc(r.name)}</b>
      <p class="tp-desc">${esc(locked ? r.hint : r.fullDesc)}</p>${bar}${reset}
      <div class="tp-foot"><span class="tp-st${r.status === 'done' || r.status === 'claimed' ? ' on' : ''}">${esc(r.statusText)}</span>
        <span class="tp-rw"><i class="coin"></i>${esc(r.reward.label)}</span></div>`;
  }
  const claimBtn = (r, cls) => `<button class="ch-claim${cls ? ' ' + cls : ''}" data-claim="${r.id}">${esc(tr('Récupérer', 'Claim'))}</button>`;

  function fallbackHTML(B) {
    const sec = (title, sub, list) => `<section class="tr-fg"><h3>${esc(title)} <span>${esc(sub)}</span></h3>
      <div class="tr-fl">${list.map((r) => `<div class="tr-plaque static${r.status === 'done' || r.status === 'claimed' ? ' lit' : ''}${r.status === 'locked' ? ' ch-locked' : ''}">${plaqueHTML(r)}${r.status === 'done' ? claimBtn(r, 'static') : ''}</div>`).join('')}</div></section>`;
    const got = (l) => l.filter((r) => r.status === 'claimed').length;
    return `<div class="tr-flat">${sec(tr('Carrière', 'Career'), `${got(B.career)} / ${B.career.length}`, B.career)}
      ${sec(tr('Hebdomadaires', 'Weekly'), tr('Remise à zéro dans {t}', 'Resets in {t}', { t: fmtLeft(CH().resetIn()) }), B.weekly)}</div>`;
  }

  // ---------- rendering ----------
  let room = null, B = null, rows = [], sig = '', fontsReady = null, lastCd = '';
  const find = (id) => rows.find((r) => r.id === id) || null;

  function showPlaque(id) {
    const el = $('chPlaque'); if (!el) return;
    const r = id && find(id);
    if (!r || !room) { el.classList.remove('on'); return; }
    el.innerHTML = plaqueHTML(r);
    el.classList.toggle('lit', r.status === 'done' || r.status === 'claimed');
    const p = room.project(id); if (!p) return;
    CR().place(el, p);
    el.classList.add('on');
  }
  // the brass Claim buttons ride on the plaques' footers (re-placed every frame: parallax, hover lift)
  function placeButtons() {
    if (!room) return;
    for (const b of document.querySelectorAll('#chBody .ch-claim:not(.static)')) {
      const a = room.anchorOf(b.dataset.claim);
      if (a) b.style.transform = `translate(${a.x | 0}px, ${a.y | 0}px) translate(-100%, -50%)`;
    }
  }
  function countdownText() { return tr('Remise à zéro dans {t}', 'Resets in {t}', { t: fmtLeft(CH().resetIn()) }).toUpperCase(); }

  function render() {
    const el = $('chBody'); if (!el || !CH() || !R.Save) return;
    B = board(); rows = B.career.concat(B.weekly);
    const sec = $('challenges');
    const claimed = rows.filter((r) => r.status === 'claimed').length;
    const use3D = !!(R.ChallengeRoom && R.ChallengeRoom.available());
    el.innerHTML = CR().countHTML(claimed, rows.length) + '<div id="chPlaque" class="tr-plaque"></div>'
      + (use3D ? rows.filter((r) => r.status === 'done').map((r) => claimBtn(r)).join('') : fallbackHTML(B));
    if (sec) sec.classList.toggle('flat', !use3D);
    if (!use3D) return;
    if (!room) {
      try {
        room = R.ChallengeRoom.create($('chStage'));
        room.onHover = (id) => showPlaque(id);
        room.onPick = (id) => showPlaque(id);
        room.onFrame = () => {
          placeButtons();
          const cd = countdownText();
          if (cd !== lastCd) { lastCd = cd; room.setCountdown(cd); }
        };
        root.__chalRoom = room;
      } catch (e) { room = null; if (sec) sec.classList.add('flat'); el.insertAdjacentHTML('beforeend', fallbackHTML(B)); return; }
    }
    room.resize();
    // rebuild the plaques only when something on them changed (language, a status, the squad meters)
    const s = R.I18n.lang + '|' + rows.map((r) => r.status + (r.meter ? r.meter.value + r.meter.tone : '')).join('|');
    const build = () => {
      if (s !== sig) {
        sig = s;
        const got = (l) => `${l.filter((r) => r.status === 'claimed').length} / ${l.length}`;
        room.setSigns({ career: [tr('Carrière', 'Career').toUpperCase(), got(B.career)], weekly: [tr('Hebdo', 'Weekly').toUpperCase(), got(B.weekly)] });
        room.setRows(B);
        lastCd = '';
      }
      room.start();
      placeButtons();
      showPlaque(room.pinned ? room.pinned.id : null);
    };
    if (!fontsReady) fontsReady = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('900 40px Unbounded'), document.fonts.load('40px "Bebas Neue"'), document.fonts.load('600 30px Inter'), document.fonts.load('800 30px Inter')]).catch(() => {}) : Promise.resolve();
    fontsReady.then(build);
  }

  function claim(id) {
    const res = CH() && CH().claim(id);
    if (!res) return;
    const ctx = R.UI.ctx;
    if (ctx && ctx.audio) ctx.audio.play('coin');
    R.UI.toast(res.pack ? tr('Défi réussi ! +{c} crédits + pack', 'Challenge complete! +{c} credits + pack', { c: res.credits || 0 }) : tr('Défi réussi ! +{c} crédits', 'Challenge complete! +{c} credits', { c: res.credits }));
    if (room) { room.pinned = null; room.setHover(null); }
    render();
    if (res.pack) R.UI.openPack(res.pack, true);
  }

  // ---------- wiring ----------
  function wire() {
    const sec = $('challenges');
    if (!sec || sec.dataset.wired) return;
    sec.dataset.wired = '1';
    sec.addEventListener('click', (e) => { const b = e.target.closest('[data-claim]'); if (b) claim(b.dataset.claim); });
    addEventListener('resize', () => { if (room && room.running) { room.resize(); if (room.hover) showPlaque(room.hover.id); } });
    // arrow keys walk the plaques, Enter claims the selected one
    addEventListener('keydown', (e) => {
      if (!room || !room.running) return;
      if (e.code === 'Enter' && room.hover && room.hover.row.status === 'done') { claim(room.hover.id); e.preventDefault(); return; }
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.code)) return;
      const ids = room.slotIds(); if (!ids.length) return;
      const cur = room.hover ? ids.indexOf(room.hover.id) : -1;
      const step = e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1;
      const id = ids[(cur + step + ids.length) % ids.length];
      room.select(id); showPlaque(id); e.preventDefault();
    });
  }

  // hub tile subtitle + stop the 3D loop when the screen is left
  function refresh() {
    const n = R.Challenges ? R.Challenges.claimable().length : 0;
    for (const el of document.querySelectorAll('[data-chal-sub]')) el.textContent = n ? (n > 1 ? tr('{n} récompenses à encaisser', '{n} rewards to collect', { n }) : tr('1 récompense à encaisser', '1 reward to collect')) : tr('Compose ton sept · gagne · encaisse', 'Build your seven · win · collect');
    const on = R.UI.current === 'challenges';
    if (room && !on && room.running) { room.stop(); room.pinned = null; room.setHover(null); }
  }

  R.UI.register('challenges', { render, refresh, init: wire });
})(globalThis);
