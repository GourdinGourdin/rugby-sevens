// Pack store art and the pack opening sequence: tear the pack, reveal each card (walkouts for 86+), then a recap.
// DOM only; ui.js handles buying (credits, saving the cards) and calls Rugby.Packs.open().
(function (root) {
  'use strict';
  const R = root.Rugby;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const reduced = () => root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Web Animations helper: resolves when done (or immediately when cancelled)
  const anim = (el, frames, o) => { if (!el || !el.animate) return Promise.resolve(); const a = el.animate(frames, Object.assign({ fill: 'both', easing: 'cubic-bezier(.2,.8,.2,1)' }, o)); return a.finished.catch(() => {}); };

  // domed sealed top edge (like the reference packs), flat base — shared by every pack
  (function crimp() {
    const pts = [], n = 24, dy = 4.6;
    for (let i = n; i >= 0; i--) { const t = i / n; pts.push(`${(50 - 50 * t).toFixed(2)}% ${(dy * (1 - Math.sqrt(Math.max(0, 1 - t * t)))).toFixed(2)}%`); }
    for (let i = 1; i <= n; i++) { const t = i / n; pts.push(`${(50 + 50 * t).toFixed(2)}% ${(dy * (1 - Math.sqrt(Math.max(0, 1 - t * t)))).toFixed(2)}%`); }
    pts.push('100% 97%', '98% 100%', '2% 100%', '0% 97%');
    if (typeof document !== 'undefined') document.documentElement.style.setProperty('--crimp', `polygon(${pts.join(',')})`);
  })();

  const RIBBON = { bronze: '3 players', silver: '1 silver guaranteed', gold: '1 gold guaranteed', icon: '1 legend guaranteed' };
  // the star printed on each pack: the best card of that tier
  const FEATURE = { bronze: (c) => c.rarity === 'bronze', silver: (c) => c.rarity === 'silver', gold: (c) => c.rarity === 'gold', icon: (c) => c.rarity === 'icon' };
  function featured(p) {
    const f = FEATURE[p.id];
    return f ? R.CARD_POOL.filter(f).sort((a, b) => b.ovr - a.ovr)[0] : null;
  }
  // designed stand-in shown while the featured player's portrait renders: a head-and-shoulders silhouette with the
  // same rim light, and a slow sheen; the portrait cross-fades over it once loaded (.pk-star.ok)
  const SILHOUETTE = `<svg class="pk-ph" viewBox="0 0 100 100" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M50 12c11 0 17.5 8.4 17.5 20.5 0 9.5-3.6 17.6-9.2 21.6v5.4c3.6 1.7 9.8 3.6 17.6 6.2C87 69.3 93 76 95 100H5c2-24 8-30.7 19.1-34.3 7.8-2.6 14-4.5 17.6-6.2v-5.4c-5.6-4-9.2-12.1-9.2-21.6C32.5 20.4 39 12 50 12z"/></svg>`;
  function packArt(p, o = {}) {
    const sparks = p.id === 'gold' || p.id === 'icon' ? [[18, 22], [78, 34], [30, 80], [70, 70]].map(([x, y], i) => `<i class="pk-spark" style="left:${x}%;top:${y}%;animation-delay:${i * 0.7}s"></i>`).join('') : '';
    const star = o.star === false ? null : featured(p);
    const mk = R.Brand ? R.Brand.mark({ cls: 'pk-mark', fg: p.id === 'icon' ? '#f5d77a' : '#0A0D14', bg: p.id === 'icon' ? '#120d03' : 'var(--c1)' }) : '';
    const word = esc(p.name.replace(' Pack', '').toUpperCase());
    return `<div class="pk pk-${p.id}"><div class="pk-foil"></div>${p.id === 'icon' ? '<div class="pk-beam"></div>' : ''}<div class="pk-holo"></div><div class="pk-window"></div><div class="pk-crimp top"></div><div class="pk-crimp bot"></div>
      <div class="pk-head">${mk}<span class="pk-brand">SEVENS</span><span class="pk-count">${p.cards}</span></div>
      ${star ? `<div class="pk-star">${SILHOUETTE}<img class="rc-photo pk-photo" data-pid="${esc(star.id)}" alt="" draggable="false" onload="this.parentNode.classList.add('ok')"></div>` : ''}
      <div class="pk-body"><div class="pk-name"><b>${word}</b><i>PACK</i></div><div class="pk-sub">${p.cards} players</div><div class="pk-rule"></div></div>
      <div class="pk-ribbon">${esc(RIBBON[p.id] || '')}</div>${sparks}</div>`;
  }
  // store: one pack at a time, big, with its odds and the open button
  let storeIdx = 2;
  const ODDS_LABEL = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', icon: 'Icon' };
  function shelfHTML(credits, idx) {
    if (typeof idx === 'number') storeIdx = (idx + R.PACKS.length) % R.PACKS.length;
    const p = R.PACKS[storeIdx], can = credits >= p.price;
    const odds = Object.entries(p.odds).filter(([, v]) => v > 0);
    return `<div class="ps pk-tone-${p.id}" style="--n:${storeIdx}">
      <div class="ps-stage">
        <button class="ps-nav prev" data-nav="-1" aria-label="Previous pack"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="ps-pack pk-item ${can ? '' : 'locked'}" data-buy="${p.id}" tabindex="0" role="button" aria-label="Open ${esc(p.name)} for ${p.price} credits">${packArt(p)}</div>
        <button class="ps-nav next" data-nav="1" aria-label="Next pack"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="ps-floor"></div>
      </div>
      <aside class="ps-info">
        <div class="ps-kicker">Pack ${storeIdx + 1} / ${R.PACKS.length}</div>
        <h2 class="ps-title">${esc(p.name)}</h2>
        <p class="ps-blurb">${esc(p.blurb)}</p>
        <ul class="ps-odds">${odds.map(([r, v]) => `<li class="o-${r}"><span>${ODDS_LABEL[r]}</span><i><u style="--v:${v}"></u></i><b>${Math.round(v * 100)}%</b></li>`).join('')}${p.guarantee === 'icon' ? `<li class="o-icon"><span>Icon</span><i><u style="--v:1"></u></i><b>×1</b></li>` : ''}</ul>
        ${p.guarantee ? `<p class="ps-guar">Guaranteed: at least one ${ODDS_LABEL[p.guarantee].toLowerCase()}${p.guarantee === 'icon' ? ' legend' : ''} or better.</p>` : ''}
        <button class="btn ps-buy" data-buy="${p.id}" ${can ? '' : 'data-poor="1"'}>Open pack <span class="ps-price"><i class="coin"></i>${p.price}</span></button>
        <p class="ps-note">${can ? 'Duplicates are converted back into credits.' : `You need ${p.price - credits} more credits. Win matches to earn them.`}</p>
      </aside>
      <div class="ps-thumbs">${R.PACKS.map((q, i) => `<button class="ps-thumb ${i === storeIdx ? 'on' : ''}" data-idx="${i}" aria-label="${esc(q.name)}"><span class="ps-dot pk-${q.id}"></span>${esc(q.name.replace(' Pack', ''))}</button>`).join('')}</div>
    </div>`;
  }
  // packs lean toward the cursor
  if (typeof document !== 'undefined') {
    document.addEventListener('pointermove', (e) => {
      const it = e.target.closest && e.target.closest('.pk-item, .po-pack');
      if (!it) return;
      const pk = it.querySelector('.pk'), r = pk.getBoundingClientRect();
      pk.style.setProperty('--prx', (((r.top + r.height / 2) - e.clientY) / r.height * 16).toFixed(1) + 'deg');
      pk.style.setProperty('--pry', ((e.clientX - (r.left + r.width / 2)) / r.width * 20).toFixed(1) + 'deg');
      it.classList.add('is-tilting');
    });
    document.addEventListener('pointerout', (e) => {
      const it = e.target.closest && e.target.closest('.pk-item, .po-pack');
      if (it && !it.contains(e.relatedTarget)) { it.classList.remove('is-tilting'); const pk = it.querySelector('.pk'); pk.style.setProperty('--prx', '0deg'); pk.style.setProperty('--pry', '0deg'); }
    });
  }

  // ---------- confetti (canvas) ----------
  function confetti(colors, n = 160) {
    if (reduced()) return;
    const cv = document.createElement('canvas'); cv.className = 'po-confetti'; document.body.appendChild(cv);
    const dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const P = [];
    for (let i = 0; i < n; i++) {
      const fromLeft = i % 2 === 0;
      P.push({ x: fromLeft ? 0 : innerWidth, y: innerHeight * 0.7, vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 9), vy: -12 - Math.random() * 10, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 6, h: 10 + Math.random() * 8, c: colors[i % colors.length] });
    }
    let t0 = performance.now();
    (function tick(now) {
      const dt = Math.min(0.033, (now - t0) / 1000); t0 = now;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      let alive = 0;
      for (const p of P) {
        p.vy += 22 * dt; p.vx *= 0.99; p.x += p.vx * dt * 30; p.y += p.vy * dt * 30; p.r += p.vr;
        if (p.y < innerHeight + 20) alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.scale(1, Math.cos(p.r * 2)); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      if (alive) requestAnimationFrame(tick); else cv.remove();
    })(t0);
  }

  // ---------- the opening ----------
  const INT = { bronze: 0, silver: 1, gold: 2, elite: 3, icon: 3 };
  const HINT = ['#e0965a', '#dfe6ff', '#f5c542', '#ffd45a'];
  const intensityOf = (c) => INT[R.Cards.tier(c)] || 0;
  // banner colours for the nationality screen
  const NAT_COL = { FRA: ['#0055A4', '#EF4135'], ENG: ['#ffffff', '#CE1124'], IRL: ['#169B62', '#FF883E'], SCO: ['#005EB8', '#0b2a5b'], WAL: ['#00B140', '#D30731'], RSA: ['#007749', '#FFB81C'],
    NZL: ['#111111', '#3a3a3a'], AUS: ['#012169', '#FFCD00'], ARG: ['#74ACDF', '#1d5a8f'], JPN: ['#BC002D', '#5a0016'], FIJ: ['#68BFE5', '#1d4f7a'], ITA: ['#009246', '#CE2B37'],
    GEO: ['#E8112D', '#7a0614'], TGA: ['#C10000', '#5a0000'], SAM: ['#002B7F', '#CE1126'], URU: ['#0038A8', '#FCD116'], MDA: ['#0046AE', '#CC092F'], COD: ['#007FFF', '#CE1021'] };

  function open(pack, results, opts = {}) {
    const audio = opts.audio || { play() {} };
    const best = Math.max(...results.map((r) => intensityOf(r.card)));
    const o = document.createElement('div');
    o.className = 'po';
    o.style.setProperty('--hint', HINT[best]);
    o.innerHTML = `<div class="po-glow"></div><div class="po-rays"></div><div class="po-stage"></div><div class="po-flash"></div>
      <div class="po-top"><div class="po-count"></div><div class="po-btns"><button class="po-btn" data-act="skip">Skip</button><button class="po-btn" data-act="all">Open all</button></div></div>
      <div class="po-foot"></div><div class="po-hint">Click the pack to open it</div>`;
    document.body.appendChild(o);
    const $ = (s) => o.querySelector(s);
    const stage = $('.po-stage'), flash = $('.po-flash'), hint = $('.po-hint'), foot = $('.po-foot'), count = $('.po-count');
    $('.po-top').style.visibility = 'hidden';
    const fire = (fo) => { flash.style.setProperty('--fo', fo); flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); };

    let clickWait = null; // resolve function for "click to continue"
    let skipPre = null;   // resolve function to skip a walkout build-up
    let openAll = false;
    const next = () => new Promise((ok) => { clickWait = ok; });
    const onClick = (e) => {
      const b = e.target.closest('[data-act]');
      if (b) { e.stopPropagation(); if (b.dataset.act === 'all') { openAll = true; if (skipPre) skipPre(); if (clickWait) clickWait(); } else if (b.dataset.act === 'skip' && skipPre) skipPre(); return; }
      if (e.target.closest('.rc-flippable')) return;
      if (skipPre) { skipPre(); return; }
      if (clickWait) { const f = clickWait; clickWait = null; f(); }
    };
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); onClick({ target: o, stopPropagation() {} }); }
      if (e.code === 'Escape') { openAll = true; if (skipPre) skipPre(); if (clickWait) clickWait(); }
    };
    o.addEventListener('click', onClick);
    addEventListener('keydown', onKey, true);
    const close = () => { removeEventListener('keydown', onKey, true); o.classList.add('out'); setTimeout(() => o.remove(), 260); };

    (async () => {
      // 1) the pack drops in; click to tear it
      stage.innerHTML = `<div class="po-pack">${packArt(pack)}<div class="po-leak"></div></div>`;
      audio.play('pack_shake');
      await next();
      hint.style.display = 'none';
      const pk = stage.querySelector('.po-pack');
      pk.classList.add('charging');
      if (best >= 2) $('.po-rays').style.opacity = best >= 3 ? '.85' : '.5';
      $('.po-glow').style.opacity = String(0.3 + best * 0.15);
      const amp0 = 1.5, amp1 = [4, 6, 10, 16][best], T = reduced() ? 200 : 900 + best * 350;
      const t0 = performance.now();
      await new Promise((ok) => {
        (function grow() {
          const k = Math.min(1, (performance.now() - t0) / T);
          pk.style.setProperty('--amp', (amp0 + (amp1 - amp0) * k * k).toFixed(1));
          pk.style.setProperty('--shk', (0.14 - k * 0.08).toFixed(3) + 's');
          if (k < 1) requestAnimationFrame(grow); else ok();
        })();
      });
      // tear the top strip off and let the cards out
      const tear = document.createElement('div');
      tear.className = 'po-tear'; tear.innerHTML = packArt(pack);
      tear.firstChild.style.clipPath = 'inset(0 0 78% 0)';
      pk.appendChild(tear);
      pk.classList.remove('charging');
      pk.querySelector(':scope > .pk').style.clipPath = 'inset(22% 0 0 0)';
      fire(0.5 + best * 0.15); audio.play('card_flip');
      requestAnimationFrame(() => tear.classList.add('fly'));
      pk.classList.add('torn');
      await wait(reduced() ? 50 : 650);
      $('.po-rays').style.opacity = '0';

      // 2) reveal the cards, weakest first (one at a time)
      $('.po-top').style.visibility = '';
      for (let i = 0; i < results.length && !openAll; i++) {
        const r = results[i], c = r.card, it = intensityOf(c);
        count.textContent = `CARD ${i + 1} / ${results.length}`;
        o.dataset.int = it;
        o.style.setProperty('--hint', HINT[it]);
        await revealCard(c, it, r, i === results.length - 1);
        foot.innerHTML = `<button class="btn">${i === results.length - 1 ? 'SEE ALL' : 'NEXT CARD'}</button>`;
        if (!openAll) await next();
        foot.innerHTML = '';
      }
      // 3) recap
      $('.po-top').style.visibility = 'hidden';
      $('.po-rays').style.opacity = '0';
      $('.po-glow').style.opacity = '.25';
      o.style.setProperty('--hint', HINT[best]);
      recap();
    })();

    function revealCard(c, it, r, last) {
      return new Promise(async (done) => {
        const t = R.Cards.teamOf(c), icon = c.rarity === 'icon';
        const cols = icon ? ['#b8891d', '#3a2a08'] : t ? [t.colors.primary, t.colors.secondary || '#111'] : ['#1d3fbb', '#0b1a4a'];
        const nat = R.Cards.COUNTRY[c.nat] || c.nat;
        // the player himself walks out next to his card (3D render in his kit) for gold and better
        let heroUrl = null;
        if (it >= 2 && !reduced() && R.Portraits && R.Portraits.hero) {
          try {
            const k = R.Portraits.kitFor(c);
            heroUrl = R.Portraits.hero({ pose: icon ? 'Idle_Loop' : 'Idle_Talking_Loop', t: 0.7, yaw: -0.3, name: c.name, nat: c.nat, pos: c.pos, kit: k.kit, pattern: k.pattern, team: k.team,
              num: ({ PR: 1, HK: 2, LK: 4, FL: 6, N8: 8, SH: 9, FH: 10, CE: 12, WG: 11, FB: 15 })[c.pos] || 7, boot: '#16161a', w: 520, h: 780, zoom: 1.04 });
          } catch (e) { heroUrl = null; }
        }
        stage.classList.remove('has-hero');
        stage.innerHTML = `${heroUrl ? `<div class="wo-layer wo-herolayer"><img class="wo-hero${icon ? ' icon' : ''}" src="${heroUrl}" alt=""></div>` : ''}<div class="wo-world">${it >= 2 ? '<div class="wo-ring"></div>'.repeat(it >= 3 ? 8 : 6) : ''}<div class="wo-beat"></div></div>
          <div class="wo-layer"><div class="wo-banner b1"><div class="wo-flag" style="--f1:${(NAT_COL[c.nat] || ['#0d1a3e', '#1d3fbb'])[0]};--f2:${(NAT_COL[c.nat] || ['#0d1a3e', '#1d3fbb'])[1]}"><div class="wo-sheen"></div><div class="wo-kicker">Nationality</div>${R.Cards.flag(c.nat)}<div class="wo-big">${esc(nat)}</div></div></div></div>
          <div class="wo-layer"><div class="wo-banner b2"><div class="wo-flag" style="--f1:${cols[0]};--f2:${cols[1]}"><div class="wo-sheen"></div><div class="wo-kicker">${icon ? 'Legend' : t && t.league === 'intl' ? 'Team' : 'Club'}</div>${icon ? '' : t ? R.Cards.crest(t) : ''}<div class="wo-big">${esc(icon ? (c.era || 'Icon') : t ? t.name : c.team || '')}</div></div></div></div>
          <div class="wo-layer"><div class="wo-post"><div class="wo-kicker">Position</div><div class="wo-big">${esc(R.Cards.POSITION[c.pos] || c.pos)}</div></div></div>
          <div class="wo-layer"><div class="wo-shock"></div><div class="wo-cardwrap"><div class="wo-halo"></div>${R.Cards.html(c, r.isNew ? '<div class="badge">NEW</div>' : `<div class="badge dupe">+${R.DUPE_REFUND[c.rarity]} ◉</div>`, { flippable: true })}
            <div class="wo-name">${esc(c.name)}</div><div class="wo-meta">${esc(c.team || '')}</div></div></div>`;
        const q = (s) => stage.querySelector(s);
        const cw = q('.wo-cardwrap'), halo = q('.wo-halo'), shock = q('.wo-shock');
        let skipped = false, cancel = [];
        const timed = (fn, ms) => new Promise((ok) => { const id = setTimeout(() => { if (!skipped) fn(); ok(); }, ms); cancel.push(() => { clearTimeout(id); ok(); }); });

        const reveal = async () => {
          skipPre = null;
          for (const el of stage.querySelectorAll('.wo-banner, .wo-post, .wo-ring, .wo-beat')) el.getAnimations().forEach((a) => a.cancel());
          for (const el of stage.querySelectorAll('.wo-banner, .wo-post')) el.style.opacity = '0';
          if (it >= 1) fire(it >= 3 ? 1 : it === 2 ? 0.7 : 0.35);
          audio.play('reveal_' + c.rarity);
          if (it >= 2) anim(shock, [{ opacity: 0.9, transform: 'scale(.1)' }, { opacity: 0, transform: 'scale(6)' }], { duration: 900, easing: 'ease-out' });
          anim(halo, [{ opacity: 0, transform: 'scale(.5) rotate(0)' }, { opacity: it ? 0.9 : 0.45, transform: 'scale(1) rotate(40deg)' }], { duration: 800 });
          const hero = stage.querySelector('.wo-hero');
          if (hero) { stage.classList.add('has-hero'); anim(hero, [{ opacity: 0, transform: 'translateX(-70%) scale(.92)', filter: 'brightness(0)' }, { opacity: 1, transform: 'translateX(-108%) scale(1)', filter: 'brightness(1)' }], { duration: 900, easing: 'cubic-bezier(.2,.9,.2,1)' }); }
          if (it >= 2) halo.animate([{ transform: 'scale(1) rotate(40deg)' }, { transform: 'scale(1) rotate(400deg)' }], { duration: 18000, iterations: Infinity, delay: 800 });
          await anim(cw, [{ opacity: 0, transform: `scale(${it ? 0.5 : 0.8}) translateY(30px) rotateY(${it >= 2 ? 0 : 180}deg)` }, { opacity: 1, transform: 'scale(1) translateY(0) rotateY(0)' }], { duration: it ? 700 : 450, easing: 'cubic-bezier(.34,1.56,.64,1)' });
          anim(q('.wo-name'), [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 400 });
          cw.querySelector('.rc').classList.add('shine');
          if (it >= 3) confetti(icon ? ['#f5d77a', '#fff6d6', '#b8891d', '#ffffff'] : [cols[0], cols[1], '#f5c542', '#ffffff']);
          done();
        };
        if (it < 2 || reduced() || openAll) { await reveal(); return; }

        // walkout build-up: tunnel rings, (drumroll), nationality, club, position — click skips straight to the card
        skipPre = () => { skipped = true; cancel.forEach((f) => f()); reveal(); };
        const S = it >= 3 ? 1.25 : 1;
        stage.querySelectorAll('.wo-ring').forEach((rg, k) => anim(rg, [{ opacity: 0.85, transform: 'scale(.03)' }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 750, delay: k * 130, easing: 'ease-in' }));
        $('.po-rays').style.opacity = it >= 3 ? '.8' : '.5';
        if (it >= 3) { let tt = 200, gap = 520; while (tt < 4200) { anim(q('.wo-beat'), [{ opacity: 0.5, transform: 'scale(1.1)' }, { opacity: 0, transform: 'scale(.95)' }], { duration: Math.min(400, gap * 0.9), delay: tt, easing: 'ease-out', fill: 'none' }); tt += gap; gap = Math.max(110, gap * 0.82); } }
        const banner = (el, ms) => [anim(el, [{ opacity: 0, transform: 'translateX(-110%) rotate(-2deg)' }, { opacity: 1, transform: 'translateX(0) rotate(-2deg)' }], { duration: 300 }),
          timed(() => anim(el, [{ opacity: 1, transform: 'translateX(0) rotate(1deg)' }, { opacity: 0, transform: 'translateX(110%) rotate(1deg)' }], { duration: 220, easing: 'ease-in' }), ms)];
        await timed(() => {}, 750 * S);
        if (skipped) return;
        audio.play('card_flip');
        await Promise.all(banner(q('.b1'), 950 * S)); if (skipped) return;
        await timed(() => {}, 120);
        await Promise.all(banner(q('.b2'), 950 * S)); if (skipped) return;
        await timed(() => {}, 120);
        anim(q('.wo-post'), [{ opacity: 0, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300 });
        await timed(() => anim(q('.wo-post'), [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${it >= 3 ? 1.5 : 0.92})` }], { duration: 180, easing: 'ease-in' }), 750 * S);
        if (skipped) return;
        await timed(() => {}, 200);
        if (!skipped) reveal();
      });
    }

    function recap() {
      const fresh = results.filter((r) => r.isNew).length, refund = results.reduce((a, r) => a + (r.isNew ? 0 : R.DUPE_REFUND[r.card.rarity]), 0);
      const canAgain = opts.canAgain && opts.canAgain();
      stage.innerHTML = `<div class="po-recap"><h2>${fresh ? `${fresh} NEW PLAYER${fresh > 1 ? 'S' : ''}` : 'ALL DUPLICATES'}</h2>
        <p>${results.length} cards${refund ? ` · duplicates converted into <b style="color:var(--accent)">${refund} credits</b>` : ''} · click a card to flip it</p>
        <div class="po-grid">${results.map((r, i) => `<div style="--i:${i}">${R.Cards.html(r.card, r.isNew ? '<div class="badge">NEW</div>' : `<div class="badge dupe">+${R.DUPE_REFUND[r.card.rarity]} ◉</div>`, { flippable: true })}</div>`).join('')}</div>
        <div class="po-actions">${canAgain ? `<button class="btn" data-go="again">OPEN ANOTHER · ${pack.price}</button>` : ''}<button class="btn alt" data-go="club">VIEW MY CLUB</button><button class="btn alt" data-go="done">BACK TO STORE</button></div></div>`;
      stage.querySelector('.po-actions').addEventListener('click', (e) => {
        const b = e.target.closest('[data-go]'); if (!b) return;
        e.stopPropagation();
        close();
        const go = b.dataset.go;
        if (opts.onDone) opts.onDone();
        if (go === 'again' && opts.onAgain) setTimeout(opts.onAgain, 280);
        if (go === 'club' && opts.onClub) opts.onClub();
      });
      if (results.some((r) => intensityOf(r.card) >= 3)) setTimeout(() => confetti(['#f5c542', '#ffffff', '#ffd45a']), 200);
    }
  }

  R.Packs = { shelfHTML, packArt, open, confetti, intensityOf, get index() { return storeIdx; } };
})(globalThis);
