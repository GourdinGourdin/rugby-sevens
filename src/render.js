// Canvas renderer. Reads game state only.
(function (root) {
  'use strict';
  const { F } = root.Rugby, R = root.Rugby;
  const TX = (s) => (root.Rugby && root.Rugby.I18n ? root.Rugby.I18n.x(s) : s);
  const TEAM = [
    { main: '#2f6fe0', dark: '#173f8f', light: '#9cc1ff', shorts: '#f4f6fb', socks: '#2f6fe0' },
    { main: '#d8343a', dark: '#7d1418', light: '#ffb0b0', shorts: '#1c1c22', socks: '#d8343a' },
  ];
  const SKIN = ['#f1c9a5', '#d9a47c', '#a86f4c', '#7a4a2c', '#e8b892', '#c48a62', '#8d5a3b'];

  const shade = (hex, k) => {
    const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  const DISPLAY = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif";
  // kit colours for a team, derived from its data (falls back to the old blue/red)
  function kitOf(g, t) {
    const d = g.teamDefs && g.teamDefs[t];
    if (!d) return TEAM[t];
    if (!d._kit) {
      const c = d.colors;
      d._kit = { main: c.primary, dark: shade(c.primary, 0.55), stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary, text: c.text || '#fff', light: shade(c.primary, 1.5) };
    }
    return d._kit;
  }

  class Renderer {
    constructor(canvas) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.cam = { x: 60, y: 35, zoom: 1 };
      this.shake = 0;
      this.crowd = [];
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const shirts = ['#2f6fe0', '#d8343a', '#f2f2f2', '#ffd34d', '#1d1d24', '#5aa1ff', '#ff7a7a', '#8c8c99'];
      for (const [y0, y1] of [[-17, -7.5], [77.5, 87]]) {
        for (let x = -14; x < F.L + 14; x += 1.1) {
          for (let y = y0; y < y1; y += 1.1) {
            this.crowd.push({ x: x + rnd() * 0.5, y: y + rnd() * 0.5, c: shirts[Math.floor(rnd() * shirts.length)], ph: rnd() * 6.28 });
          }
        }
      }
      this.popups = [];
      this.particles = [];
      // transient match fx read from state diffs (spill, knock-on, scrum wheel, offload, 22 drop-out)
      this.dives = new Map();
      this.fx = { spill: null, ko: null, wheel: null, offload: null, dropout: null, lastContact: null, lastCarrier: null };
      this.prevBall = null;
      this.prevLive = null;
      this.resize();
    }

    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.dpr = dpr;
      this.w = window.innerWidth; this.h = window.innerHeight;
      this.cv.width = Math.floor(this.w * dpr); this.cv.height = Math.floor(this.h * dpr);
      this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
    }

    get scale() { return (this.w < this.h ? this.w / 34 : Math.min(this.h / 34, this.w / 54)) * this.cam.zoom; }

    // world -> screen (z lifts things up the screen)
    sx(x) { return (x - this.cam.x) * this.scale + this.w / 2; }
    sy(y, z = 0) { return (y - this.cam.y) * this.scale + this.h / 2 - z * this.scale * 0.75; }

    popup(text, team, big) {
      text = TX(text);
      // same message again: refresh it rather than stacking duplicates
      const same = this.popups.find((p) => p.text === text);
      if (same) { same.t = Math.min(same.t, 0.2); return; }
      this.popups.push({ text, team, big, t: 0 });
      const small = this.popups.filter((p) => !p.big);
      if (small.length > 2) this.popups.splice(this.popups.indexOf(small[0]), 1);
    }

    burst(x, y, n, color) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 4;
        this.particles.push({ x, y, z: 0.2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 2 + Math.random() * 3, life: 0.6 + Math.random() * 0.5, color });
      }
    }

    updateCamera(g, dt) {
      const b = g.ball;
      let tx = b.x, ty = b.y;
      if (b.state === 'air') { tx = b.x * 0.6 + b.tx * 0.4; ty = b.y * 0.6 + b.ty * 0.4; }
      const poss = g.possessionTeam();
      if (b.carrier) tx += g.dir(poss) * 6;
      if (g.state === 'conversion') { tx = (g.conv.x + g.conv.gx) / 2; ty = (g.conv.y + 35) / 2; }
      const halfW = this.w / 2 / this.scale, halfH = this.h / 2 / this.scale;
      tx = Math.max(-4 + halfW, Math.min(F.L + 4 - halfW, tx));
      ty = Math.max(-13 + halfH, Math.min(F.W + 13 - halfH, ty));
      if (halfH * 2 > F.W + 26) ty = F.W / 2;
      if (halfW * 2 > F.L + 8) tx = F.L / 2;
      const k = 1 - Math.exp(-dt * 4);
      this.cam.x += (tx - this.cam.x) * k;
      this.cam.y += (ty - this.cam.y) * k;
      const targetZoom = g.state === 'try' || g.state === 'conversion' ? 1.05 : 1;
      this.cam.zoom += (targetZoom - this.cam.zoom) * k * 0.5;
      this.shake = Math.max(0, this.shake - dt * 3);
    }

    // Watch the live game (never a replay proxy) for the transitions the new laws produce.
    // The renderer sees no events, so each fx is triggered by a state diff here.
    track(g, dt) {
      const b = g.ball, fx = this.fx, t = g.time;
      if (g !== this.fxGame) { // a new match: drop anything left over from the last one
        this.fxGame = g;
        this.dives.clear();
        for (const k of ['spill', 'ko', 'wheel', 'offload', 'dropout']) fx[k] = null;
      }
      if (g.contact) fx.lastContact = { x: g.contact.c.x, y: g.contact.c.y, t };
      if (b.carrier) fx.lastCarrier = { p: b.carrier, t };
      if (!g.__base) {
        const pb = this.prevBall, pl = this.prevLive;
        if (pb && pl) {
          // dive-tackle spill: the carried ball comes away live (never a knock-on — those go straight to the scrum)
          if (pb.state === 'carried' && b.state === 'loose' && g.state === 'play') fx.spill = { x: b.x, y: b.y, t: 0 };
          // offload: a pass thrown while the passer is on the ground, out of a tackle that just ended
          if (pb.state === 'carried' && b.state === 'air' && !b.kicked && g.state === 'play' && fx.lastContact
            && fx.lastCarrier && fx.lastCarrier.p.down > 0
            && t - fx.lastContact.t < 0.7 && Math.hypot(b.x - fx.lastContact.x, b.y - fx.lastContact.y) < 4.5) {
            fx.offload = { x: b.x, y: b.y, t: 0 };
          }
          // 22 drop-out: record the kick's origin so the flight can be drawn as a real arc off the 22
          if (b.state === 'air' && b.kicked && b.kickType === 'dropout' && pb.state !== 'air') {
            fx.dropout = { x: b.x, y: b.y, z0: b.z, vz: b.vz || 0, tx: b.tx, ty: b.ty };
          }
          // knock-on: play whistled straight into a scrum — a crimson flash at the mark (the spill is gold)
          if (pl.state === 'play' && g.state === 'restart' && g.restart && g.restart.kind === 'SCRUM') {
            fx.ko = { x: g.restart.x, y: g.restart.y, t: 0 };
          }
          // scrum wheel: the feed ended with the wheel flag — animate the axis turning as play moves on
          if (pl.sc && pl.sc.wheel && (!g.restart || !g.restart.sc)) fx.wheel = { x: pl.sc.x, y: pl.sc.y, t: 0 };
        }
        this.prevBall = { state: b.state, x: b.x, y: b.y };
        this.prevLive = {
          state: g.state,
          sc: g.restart && g.restart.sc ? { wheel: g.restart.sc.wheel, x: g.restart.x, y: g.restart.y } : null,
        };
      }
      if (fx.spill) { fx.spill.t += dt; if (fx.spill.t > 2.6) fx.spill = null; }
      if (fx.ko) { fx.ko.t += dt; if (fx.ko.t > 0.9) fx.ko = null; }
      if (fx.wheel) { fx.wheel.t += dt; if (fx.wheel.t > 0.9) fx.wheel = null; }
      if (fx.offload) { fx.offload.t += dt; if (fx.offload.t > 1.3 || b.kicked || (b.state !== 'air')) fx.offload = null; }
      if (fx.dropout && !(b.state === 'air' && b.kicked && b.kickType === 'dropout')) fx.dropout = null;
    }

    // a small direction marker (chase arrow, scramble chevron)
    chevron(x, y, ang, r, color, alpha) {
      const ctx = this.ctx, s = this.scale;
      ctx.save();
      ctx.translate(this.sx(x), this.sy(y));
      ctx.rotate(ang);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, s * 0.16);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, -r * 0.4); ctx.lineTo(r * 0.55, 0); ctx.lineTo(-r * 0.5, r * 0.4);
      ctx.stroke();
      ctx.restore();
    }

    // scrum: the packs bound and driving — two ranked clusters leaning in, the tunnel axis under the ball
    drawScrum(g) {
      const r = g.restart;
      if (!r || r.kind !== 'SCRUM' || this.menuMode) return;
      const ctx = this.ctx, s = this.scale, d = g.dir(r.team), sc = r.sc;
      // both packs drive in the shove while the ball is in the tunnel
      const shove = sc ? Math.sin(g.time * 9) * 0.12 : 0;
      for (let t = 0; t < 2; t++) {
        const pack = r.packs[t];
        if (!pack || !pack.length) continue;
        let cx = 0, cy = 0;
        for (const p of pack) { cx += p.x; cy += p.y; }
        cx = cx / pack.length + d * shove; cy /= pack.length;
        ctx.fillStyle = kitOf(g, t).main;
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = kitOf(g, t).dark;
        ctx.lineWidth = Math.max(1, s * 0.1);
        ctx.beginPath();
        ctx.ellipse(this.sx(cx), this.sy(cy), s * 1.75, s * 1.05, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // the tunnel axis while the scrum is live (feed / strike)
      if (sc) {
        ctx.strokeStyle = 'rgba(244,239,230,0.4)';
        ctx.lineWidth = Math.max(1.5, s * 0.12);
        ctx.setLineDash([s * 0.45, s * 0.4]);
        ctx.beginPath();
        ctx.moveTo(this.sx(r.x - d * 2.4), this.sy(r.y));
        ctx.lineTo(this.sx(r.x + d * 2.4), this.sy(r.y));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // field-level fx: spill ripple, knock-on flash, wheeling scrum axis, 22 drop-out arc, offload line
    drawMatchFx(g) {
      if (this.menuMode) return;
      const ctx = this.ctx, s = this.scale, b = g.ball, fx = this.fx;
      // loose ball off a dive spill: a small ripple where it came loose
      if (fx.spill && fx.spill.t < 1.0) {
        for (const lag of [0, 0.16]) {
          const u = (fx.spill.t - lag) / 0.8;
          if (u <= 0 || u >= 1) continue;
          ctx.strokeStyle = `rgba(232,182,76,${(1 - u) * 0.8})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(this.sx(fx.spill.x), this.sy(fx.spill.y), (0.4 + u * 2.4) * s, (0.4 + u * 2.4) * s * 0.62, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // knock-on: sharp crimson double ring at the scrum mark — a different pulse to the gold spill
      if (fx.ko) {
        const u = Math.min(1, fx.ko.t / 0.7), a = (1 - u) * 0.9, rr = (0.6 + u * 2.4) * s;
        ctx.strokeStyle = `rgba(229,72,77,${a})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(this.sx(fx.ko.x), this.sy(fx.ko.y), rr, rr * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = `rgba(229,72,77,${a * 0.7})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(this.sx(fx.ko.x), this.sy(fx.ko.y), rr * 0.55, rr * 0.55 * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // the scrum wheeled on the feed: the axis turns as the ball comes away
      if (fx.wheel) {
        const u = Math.min(1, fx.wheel.t / 0.8);
        const a = u * 0.5 * (fx.wheel.y < 35 ? 1 : -1);
        ctx.save();
        ctx.translate(this.sx(fx.wheel.x), this.sy(fx.wheel.y));
        ctx.rotate(a);
        ctx.strokeStyle = `rgba(244,239,230,${(1 - u) * 0.55})`;
        ctx.lineWidth = Math.max(1.5, s * 0.14);
        ctx.setLineDash([s * 0.5, s * 0.4]);
        ctx.beginPath(); ctx.moveTo(-2.4 * s, 0); ctx.lineTo(2.4 * s, 0); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      // 22 drop-out: the kick's real arc from the 22 to its landing spot
      if (fx.dropout && b.state === 'air' && b.kicked && b.kickType === 'dropout') {
        const o = fx.dropout;
        const T = (o.vz + Math.sqrt(Math.max(0, o.vz * o.vz + 2 * 9.8 * o.z0))) / 9.8;
        ctx.strokeStyle = 'rgba(244,239,230,0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([s * 0.3, s * 0.45]);
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
          const u = i / 16;
          const x = o.x + (o.tx - o.x) * u, y = o.y + (o.ty - o.y) * u;
          const z = Math.max(0, o.z0 + o.vz * T * u - 4.9 * T * T * u * u);
          if (i) ctx.lineTo(this.sx(x), this.sy(y, z)); else ctx.moveTo(this.sx(x), this.sy(y, z));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // offload: a pass line out of the tackle — a short gold arc to the receiver
      if (fx.offload && b.state === 'air' && !b.kicked) {
        const o = fx.offload, al = Math.min(1, 1.3 - o.t) * 0.85;
        const mx = (o.x + b.tx) / 2, my = (o.y + b.ty) / 2;
        // a slight bow to the pass line, off to one side so it reads as a throw, not a laser
        const len = Math.hypot(b.tx - o.x, b.ty - o.y) || 1;
        const px = -(b.ty - o.y) / len, py = (b.tx - o.x) / len;
        const bow = 0.18 * len;
        ctx.strokeStyle = `rgba(232,182,76,${al})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([s * 0.35, s * 0.4]);
        ctx.beginPath();
        ctx.moveTo(this.sx(o.x), this.sy(o.y));
        ctx.quadraticCurveTo(this.sx(mx + px * bow), this.sy(my + py * bow), this.sx(b.tx), this.sy(b.ty));
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(b.ty - my, b.tx - mx);
        this.chevron(b.tx, b.ty, ang, s * 0.8, '#E8B64C', al);
      }
    }

    // scramble: the spilled ball is live — gold pulse on it and both sides converging
    drawScramble(g) {
      if (this.menuMode) return;
      const b = g.ball, s = this.scale, fx = this.fx;
      if (!(g.state === 'play' && b.state === 'loose' && fx.spill && fx.spill.t < 2.6)) return;
      const ctx = this.ctx;
      // a slow gold pulse on the free ball — softer than the crimson knock-on flash
      const pulse = 0.55 + 0.45 * Math.sin(g.time * 6);
      ctx.strokeStyle = `rgba(232,182,76,${0.3 + 0.45 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(this.sx(b.x), this.sy(b.y), s * (1.0 + 0.18 * pulse), s * (1.0 + 0.18 * pulse) * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      // both sides converge: a chevron on the two closest players of each team, pointing at the ball
      for (let t = 0; t < 2; t++) {
        const side = g.teamPlayers(t).filter((p) => p.down <= 0).sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
        for (const p of side.slice(0, 2)) {
          const dx = b.x - p.x, dy = b.y - p.y, m = Math.hypot(dx, dy) || 1;
          if (m > 18) continue;
          this.chevron(p.x + (dx / m) * 1.5, p.y + (dy / m) * 1.5, Math.atan2(dy, dx), s * 0.85, kitOf(g, t).main, 0.75);
        }
      }
    }

    // counter-attack window: chase arrows on the returning side's runners
    drawCounter(g) {
      if (this.menuMode || g.state !== 'play' || !g.counter || g.counter.t <= 0) return;
      const b = g.ball, s = this.scale, ctx = this.ctx;
      const pulse = 0.45 + 0.35 * Math.sin(g.time * 7);
      for (const p of g.teamPlayers(g.counter.team)) {
        if (p === b.carrier || p.down > 0 || p.off) continue;
        const v = Math.hypot(p.vx, p.vy);
        if (v < 2.5 || Math.hypot(p.x - b.x, p.y - b.y) > 22) continue;
        this.chevron(p.x + (p.vx / v) * 1.7, p.y + (p.vy / v) * 1.7, Math.atan2(p.vy, p.vx), s * 0.95, '#E8B64C', pulse);
      }
    }


    draw(g, dt, ui) {
      const ctx = this.ctx;
      this.track(g, dt);
      this.updateCamera(g, dt);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.save();
      if (this.shake > 0) ctx.translate((Math.random() - 0.5) * this.shake * 10, (Math.random() - 0.5) * this.shake * 10);
      this.drawField(g);
      this.drawPosts(g, false);
      if (g.state === 'conversion' && g.conv.phase === 'aim') {
        ctx.setLineDash([6, 8]); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(this.sx(g.conv.x), this.sy(g.conv.y)); ctx.lineTo(this.sx(g.conv.gx), this.sy(35)); ctx.stroke();
        ctx.setLineDash([]);
      }
      this.drawEntities(g, dt);
      this.drawPosts(g, true);
      this.drawParticles(dt);
      ctx.restore();
      this.game = g;
      if (this.menuMode) return;
      this.drawHUD(g, ui);
      this.drawBanner(dt);
      this.drawPopups(dt);
      this.drawMinimap(g);
      if (g.state === 'conversion') this.drawConversion(g);
      if (g.state === 'halftime') this.drawHalftime(g);
    }

    drawField(g) {
      const ctx = this.ctx, s = this.scale;
      ctx.fillStyle = '#1d4a22';
      ctx.fillRect(0, 0, this.w, this.h);
      // grass stripes
      for (let x = -10; x < F.L + 10; x += 5) {
        ctx.fillStyle = Math.floor(x / 5) % 2 === 0 ? '#3c8a3f' : '#357f39';
        ctx.fillRect(this.sx(x), this.sy(-6), s * 5 + 1, s * (F.W + 12));
      }
      // in-goals tinted with the defending team's colour
      for (const [x0, x1] of [[0, F.TRY_LO], [F.TRY_HI, F.L]]) {
        const owner = g.teams.findIndex((t) => (x0 === 0 ? t.dir > 0 : t.dir < 0));
        ctx.fillStyle = owner === 0 ? 'rgba(47,111,224,0.18)' : 'rgba(216,52,58,0.18)';
        ctx.fillRect(this.sx(x0), this.sy(0), (x1 - x0) * s, F.W * s);
      }
      // "TRY ZONE" lettering in each in-goal
      if (!this.menuMode) {
        ctx.save();
        ctx.font = `400 ${Math.round(s * 4.2)}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const [x, rot] of [[F.TRY_LO / 2, -Math.PI / 2], [(F.TRY_HI + F.L) / 2, Math.PI / 2]]) {
          ctx.save(); ctx.translate(this.sx(x), this.sy(35)); ctx.rotate(rot);
          ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillText(TX('TRY ZONE'), 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
      // surround, stands and crowd
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(this.sx(-14), this.sy(-6), (F.L + 28) * s, 6 * s);
      ctx.fillRect(this.sx(-14), this.sy(F.W), (F.L + 28) * s, 6 * s);
      ctx.fillStyle = '#2b2f3a';
      ctx.fillRect(this.sx(-16), this.sy(-19), (F.L + 32) * s, 12 * s);
      ctx.fillRect(this.sx(-16), this.sy(F.W + 7), (F.L + 32) * s, 12 * s);
      const excite = g.state === 'try' ? 1 : 0.15;
      const viewL = this.cam.x - this.w / 2 / s - 2, viewR = this.cam.x + this.w / 2 / s + 2;
      for (const c of this.crowd) {
        if (c.x < viewL || c.x > viewR) continue;
        const hop = Math.max(0, Math.sin(g.time * 9 + c.ph)) * excite * 0.5;
        ctx.fillStyle = c.c;
        ctx.fillRect(this.sx(c.x), this.sy(c.y, hop), s * 0.7, s * 0.6);
        ctx.fillStyle = '#e0b48c';
        ctx.fillRect(this.sx(c.x) + s * 0.18, this.sy(c.y, hop) - s * 0.3, s * 0.34, s * 0.32);
      }
      // advertising boards
      for (const y of [-5.2, F.W + 4.4]) {
        for (let x = -10, i = 0; x < F.L + 10; x += 12, i++) {
          ctx.fillStyle = i % 2 ? '#13284f' : '#f4f4f4';
          ctx.fillRect(this.sx(x), this.sy(y), 11.6 * s, 0.8 * s);
          if (s > 6) {
            ctx.fillStyle = i % 2 ? '#ffe14d' : '#13284f';
            ctx.font = `800 ${Math.round(s * 0.62)}px system-ui, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(i % 3 === 0 ? 'SEVENS' : i % 3 === 1 ? 'RUGBY' : 'TRY TIME', this.sx(x + 5.8), this.sy(y + 0.42));
          }
        }
      }

      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = Math.max(1.5, s * 0.12);
      const line = (x0, y0, x1, y1, dash) => {
        ctx.setLineDash(dash ? [s * 1, s * 1.2] : []);
        ctx.beginPath(); ctx.moveTo(this.sx(x0), this.sy(y0)); ctx.lineTo(this.sx(x1), this.sy(y1)); ctx.stroke();
      };
      ctx.strokeRect(this.sx(0), this.sy(0), F.L * s, F.W * s);
      line(F.TRY_LO, 0, F.TRY_LO, F.W); line(F.TRY_HI, 0, F.TRY_HI, F.W);
      line(F.MID, 0, F.MID, F.W);
      line(F.TRY_LO + 22, 0, F.TRY_LO + 22, F.W); line(F.TRY_HI - 22, 0, F.TRY_HI - 22, F.W);
      line(F.MID - 10, 0, F.MID - 10, F.W, true); line(F.MID + 10, 0, F.MID + 10, F.W, true);
      line(F.TRY_LO + 5, 0, F.TRY_LO + 5, F.W, true); line(F.TRY_HI - 5, 0, F.TRY_HI - 5, F.W, true);
      line(F.TRY_LO, 5, F.TRY_HI, 5, true); line(F.TRY_LO, F.W - 5, F.TRY_HI, F.W - 5, true);
      line(F.TRY_LO, 15, F.TRY_HI, 15, true); line(F.TRY_LO, F.W - 15, F.TRY_HI, F.W - 15, true);
      ctx.setLineDash([]);
      // centre mark & 22 labels
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = `bold ${Math.round(s * 2.2)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [x, t] of [[F.TRY_LO + 22, '22'], [F.TRY_HI - 22, '22'], [F.MID - 10, '40'], [F.MID + 10, '40'], [F.MID, '50']]) {
        ctx.fillText(t, this.sx(x), this.sy(25)); ctx.fillText(t, this.sx(x), this.sy(45));
      }
    }

    drawPosts(g, front) {
      // posts: two uprights at y=32.2 / 37.8 on each try line, 12m tall, crossbar at 3m
      const ctx = this.ctx, s = this.scale;
      for (const x of [F.TRY_LO, F.TRY_HI]) {
        const X = this.sx(x);
        if (!front) {
          // shadows on the grass
          ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = s * 0.3;
          ctx.beginPath();
          for (const y of [32.2, 37.8]) { ctx.moveTo(X, this.sy(y)); ctx.lineTo(X + s * 5, this.sy(y) + s * 3); }
          ctx.stroke();
          continue;
        }
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#f5f5f0'; ctx.lineWidth = Math.max(2, s * 0.22);
        ctx.beginPath();
        for (const y of [32.2, 37.8]) { ctx.moveTo(X, this.sy(y)); ctx.lineTo(X, this.sy(y, 12)); }
        ctx.moveTo(X, this.sy(32.2, 3)); ctx.lineTo(X, this.sy(37.8, 3));
        ctx.stroke();
        // pads
        ctx.fillStyle = '#e8c33a';
        for (const y of [32.2, 37.8]) ctx.fillRect(X - s * 0.35, this.sy(y, 1.8), s * 0.7, s * 1.35);
        ctx.lineCap = 'butt';
      }
    }

    drawEntities(g, dt) {
      const ctx = this.ctx, s = this.scale, b = g.ball;
      // scrum packs and the field-level match fx sit on the grass, under the players
      if (g.state === 'restart') this.drawScrum(g);
      this.drawMatchFx(g);
      // track dive launches (for the lunge arc); ignore replay proxies
      if (!g.__base) {
        for (const p of g.players) {
          if (p.dive > 0) { if (!this.dives.has(p)) this.dives.set(p, { x0: p.x, y0: p.y, d0: p.dive }); }
          else this.dives.delete(p);
        }
      }
      // shadows first
      for (const p of g.players) {
        const dv = p.dive > 0 ? 0.55 : 1;
        ctx.fillStyle = `rgba(0,0,0,${p.dive > 0 ? 0.16 : 0.28})`;
        ctx.beginPath(); ctx.ellipse(this.sx(p.x) + s * 0.15, this.sy(p.y) + s * 0.1, s * 0.55 * dv, s * 0.32 * dv, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (b.state !== 'carried') {
        const sh = Math.max(0.3, 1 - b.z / 20);
        ctx.fillStyle = `rgba(0,0,0,${0.3 * sh})`;
        ctx.beginPath(); ctx.ellipse(this.sx(b.x), this.sy(b.y), s * 0.3 * sh, s * 0.18 * sh, 0, 0, Math.PI * 2); ctx.fill();
      }
      // landing marker for kicks
      if (b.state === 'air' && b.kicked) {
        const pulse = 0.6 + 0.4 * Math.sin(g.time * 10);
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * pulse})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(this.sx(b.tx), this.sy(b.ty), s * 1.2, s * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // controlled marker
      const h = g.controlled;
      if (h && !g.autopilot && ['play', 'ruck', 'restart', 'kickoff'].includes(g.state)) {
        const X = this.sx(h.x), Y = this.sy(h.y);
        ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = Math.max(2, s * 0.12);
        ctx.beginPath(); ctx.ellipse(X, Y, s * 0.95, s * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffe14d';
        ctx.beginPath();
        const ty = this.sy(h.y, 3.3);
        ctx.moveTo(X, ty + s * 0.6); ctx.lineTo(X - s * 0.45, ty); ctx.lineTo(X + s * 0.45, ty); ctx.closePath(); ctx.fill();
      }
      // smart-pass target
      if (h && !g.autopilot && g.state === 'play' && b.carrier === h) {
        const r = g.pickReceiver(h, 0, 'human');
        if (r) {
          ctx.strokeStyle = 'rgba(143,184,255,0.9)'; ctx.lineWidth = 2;
          ctx.setLineDash([4, 5]);
          ctx.beginPath(); ctx.moveTo(this.sx(h.x), this.sy(h.y)); ctx.lineTo(this.sx(r.x), this.sy(r.y)); ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath(); ctx.ellipse(this.sx(r.x), this.sy(r.y), s * 0.8, s * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
        }
      }
      if (g.state === 'ruck') {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath(); ctx.ellipse(this.sx(g.ruck.x), this.sy(g.ruck.y), s * 2.2, s * 1.5, 0, 0, Math.PI * 2); ctx.fill();
        if (!this.menuMode) {
          const ox = g.ruck.x + g.dir(g.ruck.team) * 2.2;
          ctx.strokeStyle = 'rgba(255,90,95,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([s * 0.6, s * 0.5]);
          ctx.beginPath(); ctx.moveTo(this.sx(ox), this.sy(Math.max(0, g.ruck.y - 22))); ctx.lineTo(this.sx(ox), this.sy(Math.min(70, g.ruck.y + 22))); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,90,95,0.9)'; ctx.font = `700 ${Math.max(10, Math.round(s * 0.6))}px Inter, sans-serif`; ctx.textAlign = 'center';
          ctx.fillText(TX('OFFSIDE LINE'), this.sx(ox), this.sy(Math.max(1, g.ruck.y - 22)) - 6);
        }
      }
      // sort by y for overlap
      const list = g.players.slice().sort((a, c) => a.y - c.y);
      let ballDrawn = false;
      for (const p of list) {
        if (!ballDrawn && b.state !== 'carried' && b.y < p.y) { this.drawBall(g); ballDrawn = true; }
        this.drawPlayer(g, p);
      }
      if (!ballDrawn && b.state !== 'carried') this.drawBall(g);
      // scramble around a spilled ball, chase arrows on a counter-attack — on top for legibility
      this.drawScramble(g);
      this.drawCounter(g);
      // stamina / kick bars for the controlled player
      if (h && !g.autopilot && g.state === 'play') {
        const X = this.sx(h.x) - s * 0.9, Y = this.sy(h.y) + s * 1.0;
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(X, Y, s * 1.8, s * 0.22);
        ctx.fillStyle = 'rgba(244,239,230,0.16)'; ctx.fillRect(X, Y, s * 1.8 * (h.maxSt == null ? 1 : h.maxSt), s * 0.22);
        ctx.fillStyle = h.stamina > 0.3 ? '#E8B64C' : '#E5484D'; ctx.fillRect(X, Y, s * 1.8 * h.stamina, s * 0.22);
        if (h.kickCharge > 0) {
          // predicted landing spot (mirrors Game.kick)
          const pw = Math.max(0.15, h.kickCharge), d = g.dir(h.team);
          const ang = Math.max(-1, Math.min(1, this.aimY || 0)) * 0.55, range = 14 + pw * 38;
          const lx = h.x + d * range * Math.cos(ang), ly = h.y + range * Math.sin(ang);
          ctx.strokeStyle = 'rgba(255,211,77,0.9)'; ctx.lineWidth = 2; ctx.setLineDash([5, 6]);
          ctx.beginPath(); ctx.moveTo(this.sx(h.x), this.sy(h.y));
          ctx.quadraticCurveTo(this.sx((h.x + lx) / 2), this.sy((h.y + ly) / 2, range * 0.35), this.sx(lx), this.sy(ly)); ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath(); ctx.ellipse(this.sx(lx), this.sy(ly), s * 1.2, s * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(X, Y + s * 0.35, s * 1.8, s * 0.3);
          ctx.fillStyle = '#ffd34d'; ctx.fillRect(X, Y + s * 0.35, s * 1.8 * h.kickCharge, s * 0.3);
        }
      }
    }

    // a dive in flight: the marker launches and lands short — an airborne lunge along a small arc, not a teleport
    drawDive(g, p) {
      const ctx = this.ctx, s = this.scale, c = kitOf(g, p.team);
      const tr = this.dives.get(p) || { x0: p.x - p.vx * 0.35, y0: p.y - p.vy * 0.35, d0: 0.38 };
      const u = Math.max(0, Math.min(1, 1 - p.dive / tr.d0));
      const z = Math.sin(u * Math.PI) * 1.15;
      const ang = Math.atan2(p.fy, p.fx);
      // the lunge arc: launch point -> landing, the body flies along it
      const lx = p.x + p.vx * p.dive, ly = p.y + p.vy * p.dive;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(1, s * 0.08);
      ctx.setLineDash([s * 0.25, s * 0.35]);
      ctx.beginPath();
      ctx.moveTo(this.sx(tr.x0), this.sy(tr.y0));
      ctx.quadraticCurveTo(this.sx((tr.x0 + lx) / 2), this.sy((tr.y0 + ly) / 2, 1.3), this.sx(lx), this.sy(ly));
      ctx.stroke();
      ctx.setLineDash([]);
      // airborne body, stretched toward the target, arms reaching for the tackle
      ctx.save();
      ctx.translate(this.sx(p.x), this.sy(p.y, z));
      ctx.rotate(ang);
      ctx.fillStyle = c.socks;
      ctx.beginPath(); ctx.ellipse(-s * 0.78, 0, s * 0.3, s * 0.13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.shorts;
      ctx.beginPath(); ctx.ellipse(-s * 0.4, 0, s * 0.26, s * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.main; ctx.strokeStyle = c.dark; ctx.lineWidth = Math.max(1, s * 0.07);
      ctx.beginPath(); ctx.ellipse(-s * 0.02, 0, s * 0.44, s * 0.25, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = SKIN[p.slot];
      ctx.beginPath(); ctx.arc(s * 0.52, -s * 0.12, s * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(s * 0.52, s * 0.12, s * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(s * 0.62, 0, s * 0.21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.slot % 3 === 0 ? '#2a1a10' : p.slot % 3 === 1 ? '#5a3a1a' : '#111';
      ctx.beginPath(); ctx.arc(s * 0.56, -s * 0.05, s * 0.17, Math.PI, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawPlayer(g, p) {
      const ctx = this.ctx, s = this.scale, c = kitOf(g, p.team);
      const X = this.sx(p.x), Y = this.sy(p.y);
      const ang = Math.atan2(p.fy, p.fx);
      const speed = Math.hypot(p.vx, p.vy);
      // bound into a scrum: crouch low and lean into the drive
      const bound = p.bind === 'scrum' && g.state === 'restart';
      if (p.dive > 0) { this.drawDive(g, p); return; }
      ctx.save();
      ctx.translate(X, Y);
      if (p.down > 0) {
        // lying on the ground
        ctx.rotate(ang);
        ctx.fillStyle = c.socks; ctx.fillRect(-s * 1.0, -s * 0.18, s * 0.5, s * 0.36);
        ctx.fillStyle = c.shorts; ctx.fillRect(-s * 0.6, -s * 0.28, s * 0.45, s * 0.56);
        ctx.fillStyle = c.main; ctx.beginPath(); ctx.ellipse(s * 0.1, 0, s * 0.45, s * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = SKIN[p.slot]; ctx.beginPath(); ctx.arc(s * 0.65, 0, s * 0.22, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        return;
      }
      // legs (running animation) drawn rotated in facing direction
      const swing = bound ? 0 : Math.sin(p.phase * 2.2) * Math.min(1, speed / 4) * s * 0.35;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = c.socks;
      ctx.beginPath(); ctx.ellipse(swing, -s * 0.18, s * 0.22, s * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-swing, s * 0.18, s * 0.22, s * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // body (lifted; low and forward when bound into the scrum)
      const lean = bound ? p.fx * s * 0.16 : 0;
      const by = bound ? -s * 0.3 : -s * 0.55;
      ctx.fillStyle = c.shorts;
      ctx.beginPath(); ctx.ellipse(lean * 0.5, by + s * 0.25, s * 0.36, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.main;
      ctx.strokeStyle = c.dark; ctx.lineWidth = Math.max(1, s * 0.07);
      ctx.beginPath(); ctx.ellipse(lean, by - s * 0.05, s * 0.44, s * 0.38, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.clip();
      ctx.fillStyle = c.stripe; ctx.fillRect(-s * 0.5, by + s * 0.06, s, s * 0.12);
      ctx.restore();
      // arms toward facing (bound: reaching onto the opposition)
      ctx.fillStyle = SKIN[p.slot];
      if (bound) {
        ctx.beginPath(); ctx.arc(p.fx * s * 0.5 + lean, by + s * 0.1, s * 0.11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(p.fx * s * 0.5 + lean, by - s * 0.05, s * 0.11, 0, Math.PI * 2); ctx.fill();
      } else {
        const ax = p.fx * s * 0.2, ay = p.fy * s * 0.12;
        ctx.beginPath(); ctx.arc(-s * 0.42 + ax, by + ay, s * 0.11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(s * 0.42 + ax, by + ay, s * 0.11, 0, Math.PI * 2); ctx.fill();
      }
      // number
      if (s > 9) {
        ctx.fillStyle = c.text;
        ctx.font = `bold ${Math.round(s * 0.42)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.num, 0, by + s * 0.02);
      }
      // head
      const hx = p.fx * (bound ? s * 0.22 : s * 0.12), hy = by - s * 0.5 + p.fy * s * 0.08;
      ctx.fillStyle = SKIN[p.slot];
      ctx.beginPath(); ctx.arc(hx, hy, s * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.slot % 3 === 0 ? '#2a1a10' : p.slot % 3 === 1 ? '#5a3a1a' : '#111';
      ctx.beginPath(); ctx.arc(hx - p.fx * s * 0.06, hy - s * 0.06, s * 0.2, Math.PI, Math.PI * 2); ctx.fill();
      // name tag over the ball carrier and the player you control
      if (!this.menuMode && p.name && (g.ball.carrier === p || (p === g.controlled && !g.autopilot)) && g.state !== 'conversion') {
        const nm = p.name.split(' ').slice(-1)[0].toUpperCase();
        ctx.font = `700 ${Math.max(10, Math.round(s * 0.55))}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(nm).width + s * 0.6, ty = by - s * 1.55;
        ctx.fillStyle = 'rgba(8,12,22,0.75)';
        this.round(-tw / 2, ty - s * 0.38, tw, s * 0.76, s * 0.38); ctx.fill();
        ctx.fillStyle = p === g.controlled && !g.autopilot ? '#ffe14d' : '#fff';
        ctx.fillText(nm, 0, ty + 1);
      }
      // carried ball
      if (g.ball.carrier === p) {
        this.drawBallAt(p.fx * s * 0.38, by + p.fy * s * 0.15 + s * 0.05, 0, ang);
      }
      ctx.restore();
    }

    drawBall(g) {
      const b = g.ball;
      if (b.state === 'carried') return;
      const rot = b.state === 'air' || b.state === 'anim' ? b.spin : Math.atan2(b.vy, b.vx) + b.spin;
      this.drawBallAt(this.sx(b.x), this.sy(b.y, b.z), Math.min(0.6, b.z / 25), rot);
    }

    drawBallAt(x, y, grow, rot) {
      const ctx = this.ctx, s = this.scale * (1 + grow);
      ctx.save();
      ctx.translate(x, y); ctx.rotate(rot);
      ctx.fillStyle = '#f3efe2'; ctx.strokeStyle = '#6b5a3a'; ctx.lineWidth = Math.max(1, s * 0.05);
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.3, s * 0.19, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#2f6fe0'; ctx.lineWidth = Math.max(1, s * 0.06);
      ctx.beginPath(); ctx.moveTo(-s * 0.12, -s * 0.17); ctx.lineTo(-s * 0.12, s * 0.17); ctx.moveTo(s * 0.12, -s * 0.17); ctx.lineTo(s * 0.12, s * 0.17); ctx.stroke();
      ctx.restore();
    }

    drawParticles(dt) {
      const ctx = this.ctx, s = this.scale;
      this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
      for (const p of this.particles) {
        p.vz -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt);
        ctx.globalAlpha = Math.min(1, p.life * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(this.sx(p.x), this.sy(p.y, p.z), s * 0.2, s * 0.2);
      }
      ctx.globalAlpha = 1;
    }

    drawHUD(g, ui) {
      const ctx = this.ctx, k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      const W = Math.min(560, this.w - 20), X = (this.w - W) / 2, Y = 12, H = 54;
      ctx.fillStyle = 'rgba(8,12,22,0.86)';
      this.round(X, Y, W, H, 12); ctx.fill();
      // team colour blocks
      ctx.fillStyle = k0.main; this.round(X, Y, W * 0.36, H, 12); ctx.fill();
      ctx.fillStyle = k1.main; this.round(X + W * 0.64, Y, W * 0.36, H, 12); ctx.fill();
      ctx.fillStyle = 'rgba(8,12,22,0.86)'; ctx.fillRect(X + W * 0.33, Y, W * 0.34, H);
      ctx.textBaseline = 'middle';
      ctx.font = `400 30px ${DISPLAY}`;
      ctx.fillStyle = k0.text; ctx.textAlign = 'left'; ctx.fillText(g.teams[0].name, X + 16, Y + H / 2 + 2);
      ctx.fillStyle = k1.text; ctx.textAlign = 'right'; ctx.fillText(g.teams[1].name, X + W - 16, Y + H / 2 + 2);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.font = `400 38px ${DISPLAY}`;
      ctx.fillText(`${g.teams[0].score} - ${g.teams[1].score}`, X + W / 2, Y + H / 2 - 3);
      const mins = g.gameMinutes();
      const mm = Math.floor(mins), ss = Math.floor((mins - mm) * 60);
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = g.timeUp ? '#ff7a6b' : '#b9c4d8';
      ctx.fillText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')} · ${TX(g.half === 1 ? '1ST HALF' : '2ND HALF')}${g.timeUp ? TX(' · TIME UP') : ''}`, X + W / 2, Y + H - 8);
      // attack direction
      if (!g.autopilot) {
        const me = this.hudMe || 0, who = (this.hudNick ? String(this.hudNick).toUpperCase() + ' · ' : '') + g.teams[me].name;
        const d = g.dir(me), txt = d > 0 ? `${who} ATTACK ▶` : `◀ ${who} ATTACK`;
        ctx.font = `400 22px ${DISPLAY}`;
        const tw = ctx.measureText(txt).width + 22, bx = d > 0 ? this.w - tw - 14 : 14;
        const km = me ? k1 : k0;
        ctx.fillStyle = km.main; this.round(bx, Y + H + 10, tw, 30, 8); ctx.fill();
        ctx.fillStyle = km.text; ctx.textAlign = 'center'; ctx.fillText(txt, bx + tw / 2, Y + H + 26);
      }
      if (ui && ui.hint && !this.touchUI) {
        ctx.textAlign = 'center';
        ctx.font = '600 14px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(8,12,22,0.78)';
        const tw = ctx.measureText(ui.hint).width + 30;
        this.round(this.w / 2 - tw / 2, this.h - 46, tw, 32, 16); ctx.fill();
        ctx.fillStyle = '#e8eefc'; ctx.fillText(ui.hint, this.w / 2, this.h - 29);
      }
    }

    banner(text, color) { this.bannerState = { text: TX(text), color, t: 0 }; }
    drawBanner(dt) {
      const b = this.bannerState;
      if (!b) return;
      b.t += dt;
      if (b.t > 1.8) { this.bannerState = null; return; }
      const ctx = this.ctx, inT = Math.min(1, b.t / 0.2), outT = Math.min(1, (1.8 - b.t) / 0.3);
      const a = Math.min(inT, outT), y = this.h * 0.2, h = 54;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      const slide = (1 - inT) * this.w;
      ctx.moveTo(slide - 30, y); ctx.lineTo(this.w + slide, y); ctx.lineTo(this.w + slide + 30, y + h); ctx.lineTo(slide, y + h); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 42px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.text, this.w / 2 + slide, y + h / 2 + 2);
      ctx.restore();
    }

    drawPopups(dt) {
      const ctx = this.ctx;
      this.popups = this.popups.filter((p) => (p.t += dt) < (p.big ? 2.4 : 1.4));
      let i = 0;
      for (const p of this.popups) {
        const life = p.big ? 2.4 : 1.4;
        const a = Math.min(1, p.t * 6, (life - p.t) * 3);
        const scl = p.big ? 1 + Math.max(0, 0.4 - p.t) * 1.5 : 1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(this.w / 2, this.h * (p.big ? 0.36 : 0.24) + i * 40 - p.t * 12);
        ctx.scale(scl, scl);
        ctx.font = p.big ? `400 120px ${DISPLAY}` : `400 40px ${DISPLAY}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = p.big ? 10 : 6; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.team == null || !this.game ? '#fff' : kitOf(this.game, p.team).light;
        if (p.big) ctx.fillStyle = '#ffe14d';
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
        i++;
      }
    }

    drawMinimap(g) {
      const ctx = this.ctx;
      const mw = Math.min(200, this.w * 0.28), mh = (mw * F.W) / F.L;
      const X = this.w - mw - 14, Y = this.touchUI ? 112 : this.h - mh - 14, k = mw / F.L;
      ctx.fillStyle = 'rgba(20,60,25,0.85)'; this.round(X - 4, Y - 4, mw + 8, mh + 8, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      ctx.strokeRect(X, Y, mw, mh);
      ctx.beginPath();
      for (const x of [F.TRY_LO, F.MID, F.TRY_HI]) { ctx.moveTo(X + x * k, Y); ctx.lineTo(X + x * k, Y + mh); }
      ctx.stroke();
      for (const p of g.players) {
        ctx.fillStyle = p === g.controlled && !g.autopilot ? '#ffe14d' : kitOf(g, p.team).main;
        ctx.beginPath(); ctx.arc(X + p.x * k, Y + p.y * k, p === g.controlled ? 3 : 2.3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(X + g.ball.x * k, Y + g.ball.y * k, 2, 0, Math.PI * 2); ctx.fill();
      // view rect
      const halfW = this.w / 2 / this.scale, halfH = this.h / 2 / this.scale;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.strokeRect(X + (this.cam.x - halfW) * k, Y + (this.cam.y - halfH) * k, halfW * 2 * k, halfH * 2 * k);
    }

    drawHalftime(g) {
      const ctx = this.ctx, W = Math.min(380, this.w - 32), H = 170, X = (this.w - W) / 2, Y = this.h / 2 - H / 2;
      ctx.fillStyle = 'rgba(10,14,24,0.88)'; this.round(X, Y, W, H, 16); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe14d'; ctx.font = '900 26px system-ui, sans-serif';
      ctx.fillText(TX('HALF TIME'), this.w / 2, Y + 34);
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillStyle = kitOf(g, 0).light; ctx.fillText(g.teams[0].score, this.w / 2 - 60, Y + 84);
      ctx.fillStyle = '#fff'; ctx.fillText(TX('–'), this.w / 2, Y + 84);
      ctx.fillStyle = kitOf(g, 1).light; ctx.fillText(g.teams[1].score, this.w / 2 + 60, Y + 84);
      ctx.font = '500 14px system-ui, sans-serif'; ctx.fillStyle = '#b9c4d8';
      ctx.fillText(TX(g.stateT > 2.5 ? (this.touchUI ? 'Tap to start the second half' : 'Press SPACE for the second half · ends swap') : 'Ends swap for the second half'), this.w / 2, Y + 136);
    }

    drawConversion(g) {
      const cv = g.conv, ctx = this.ctx;
      if (cv.phase !== 'aim') return;
      const W = Math.min(420, this.w - 40), X = (this.w - W) / 2, Y = this.h - 110;
      ctx.fillStyle = 'rgba(10,14,24,0.85)'; this.round(X - 16, Y - 40, W + 32, 92, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(cv.human ? TX('CONVERSION — press SPACE in the green') : (R.I18n && R.I18n.lang === 'fr' ? `Transformation ${g.teams[cv.team].name}…` : `${g.teams[cv.team].name} conversion…`), this.w / 2, Y - 20);
      ctx.fillStyle = '#3a3f4c'; this.round(X, Y, W, 22, 11); ctx.fill();
      const zw = cv.zone * W / 2;
      ctx.fillStyle = '#3fc85a'; this.round(X + W / 2 - zw, Y, zw * 2, 22, 6); ctx.fill();
      const mx = X + W / 2 + cv.marker * W / 2;
      ctx.fillStyle = '#ffe14d'; ctx.fillRect(mx - 3, Y - 6, 6, 34);
    }

    round(x, y, w, h, r) {
      const ctx = this.ctx;
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
  }

  root.Rugby.Renderer = Renderer;
  root.Rugby.TEAM_COLORS = TEAM;
})(globalThis);
