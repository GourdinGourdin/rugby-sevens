// Canvas renderer. Reads game state only.
(function (root) {
  'use strict';
  const { F } = root.Rugby;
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

    draw(g, dt, ui) {
      const ctx = this.ctx;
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
          ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillText('TRY ZONE', 0, 0);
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
      // shadows first
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (const p of g.players) {
        ctx.beginPath(); ctx.ellipse(this.sx(p.x) + s * 0.15, this.sy(p.y) + s * 0.1, s * 0.55, s * 0.32, 0, 0, Math.PI * 2); ctx.fill();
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
          ctx.fillText('OFFSIDE LINE', this.sx(ox), this.sy(Math.max(1, g.ruck.y - 22)) - 6);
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
      // stamina / kick bars for the controlled player
      if (h && !g.autopilot && g.state === 'play') {
        const X = this.sx(h.x) - s * 0.9, Y = this.sy(h.y) + s * 1.0;
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(X, Y, s * 1.8, s * 0.22);
        ctx.fillStyle = h.stamina > 0.3 ? '#7dff8a' : '#ff6a4d'; ctx.fillRect(X, Y, s * 1.8 * h.stamina, s * 0.22);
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

    drawPlayer(g, p) {
      const ctx = this.ctx, s = this.scale, c = kitOf(g, p.team);
      const X = this.sx(p.x), Y = this.sy(p.y);
      const ang = Math.atan2(p.fy, p.fx);
      const speed = Math.hypot(p.vx, p.vy);
      ctx.save();
      ctx.translate(X, Y);
      if (p.down > 0 || p.dive > 0) {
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
      const swing = Math.sin(p.phase * 2.2) * Math.min(1, speed / 4) * s * 0.35;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = c.socks;
      ctx.beginPath(); ctx.ellipse(swing, -s * 0.18, s * 0.22, s * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-swing, s * 0.18, s * 0.22, s * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // body (lifted)
      const by = -s * 0.55;
      ctx.fillStyle = c.shorts;
      ctx.beginPath(); ctx.ellipse(0, by + s * 0.25, s * 0.36, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.main;
      ctx.strokeStyle = c.dark; ctx.lineWidth = Math.max(1, s * 0.07);
      ctx.beginPath(); ctx.ellipse(0, by - s * 0.05, s * 0.44, s * 0.38, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.clip();
      ctx.fillStyle = c.stripe; ctx.fillRect(-s * 0.5, by + s * 0.06, s, s * 0.12);
      ctx.restore();
      // arms toward facing
      ctx.fillStyle = SKIN[p.slot];
      const ax = p.fx * s * 0.2, ay = p.fy * s * 0.12;
      ctx.beginPath(); ctx.arc(-s * 0.42 + ax, by + ay, s * 0.11, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(s * 0.42 + ax, by + ay, s * 0.11, 0, Math.PI * 2); ctx.fill();
      // number
      if (s > 9) {
        ctx.fillStyle = c.text;
        ctx.font = `bold ${Math.round(s * 0.42)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.num, 0, by + s * 0.02);
      }
      // head
      const hx = p.fx * s * 0.12, hy = by - s * 0.5 + p.fy * s * 0.08;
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
      ctx.fillText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')} · ${g.half === 1 ? '1ST' : '2ND'} HALF${g.timeUp ? ' · TIME UP' : ''}`, X + W / 2, Y + H - 8);
      // attack direction
      if (!g.autopilot) {
        const d = g.dir(0), txt = d > 0 ? `${g.teams[0].name} ATTACK ▶` : `◀ ${g.teams[0].name} ATTACK`;
        ctx.font = `400 22px ${DISPLAY}`;
        const tw = ctx.measureText(txt).width + 22, bx = d > 0 ? this.w - tw - 14 : 14;
        ctx.fillStyle = k0.main; this.round(bx, Y + H + 10, tw, 30, 8); ctx.fill();
        ctx.fillStyle = k0.text; ctx.textAlign = 'center'; ctx.fillText(txt, bx + tw / 2, Y + H + 26);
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

    banner(text, color) { this.bannerState = { text, color, t: 0 }; }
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
      ctx.fillText('HALF TIME', this.w / 2, Y + 34);
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillStyle = kitOf(g, 0).light; ctx.fillText(g.teams[0].score, this.w / 2 - 60, Y + 84);
      ctx.fillStyle = '#fff'; ctx.fillText('–', this.w / 2, Y + 84);
      ctx.fillStyle = kitOf(g, 1).light; ctx.fillText(g.teams[1].score, this.w / 2 + 60, Y + 84);
      ctx.font = '500 14px system-ui, sans-serif'; ctx.fillStyle = '#b9c4d8';
      ctx.fillText(g.stateT > 2.5 ? (this.touchUI ? 'Tap to start the second half' : 'Press SPACE for the second half · ends swap') : 'Ends swap for the second half', this.w / 2, Y + 136);
    }

    drawConversion(g) {
      const cv = g.conv, ctx = this.ctx;
      if (cv.phase !== 'aim') return;
      const W = Math.min(420, this.w - 40), X = (this.w - W) / 2, Y = this.h - 110;
      ctx.fillStyle = 'rgba(10,14,24,0.85)'; this.round(X - 16, Y - 40, W + 32, 92, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(cv.human ? 'CONVERSION — press SPACE in the green' : `${g.teams[cv.team].name} conversion…`, this.w / 2, Y - 20);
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
