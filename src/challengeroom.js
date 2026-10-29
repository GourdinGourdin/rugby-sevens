// CHALLENGE ROOM: the three.js scene behind the Défis screen (src/challengesui.js).
// The club room of the trophy room (src/clubroom.js) with two honours boards on a sideboard: the six
// career challenges on the left, the three weekly ones on the right (its reset countdown on a brass plate
// below). Each challenge is an engraved brass plaque on navy velvet: aged brass while in progress, polished
// and glowing when ready to claim, stamped once claimed, an ebony blank with a padlock while locked.
// Presentation only: challengesui.js hands it the rows and positions the claim buttons over it.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const CR = R.ClubRoom;
  if (typeof THREE === 'undefined' || !CR || !CR.Room) return;
  const { canvas, tex, brassPlate, brassCanvas, engrave, screw } = CR;

  // sideboard + boards, centred under the windows between the pilasters (span = CR.SPAN)
  const BASE = { h: 0.44, d: 0.42, z: -0.42 };
  const BOARD = { top: 2.62, z: -0.56, frame: 0.08 };
  const PX = 1400;  // plaque texture density, px per metre (sharp text on Retina at full-screen size)
  const GAP = 0.2, WW = 1.96;
  const LAYOUT = (span) => {
    const WC = span - WW - GAP;
    return [
      { key: 'career', w: WC, cx: -span / 2 + WC / 2, cols: 3, rows: 2 },
      { key: 'weekly', w: WW, cx: span / 2 - WW / 2, cols: 1, rows: 3 },
    ];
  };

  // ------------------------------------------------------------------ plaque face
  function wrap(x, text, maxW, maxLines) {
    const words = String(text).split(/\s+/), lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (x.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      const out = lines.slice(0, maxLines);
      let last = out[maxLines - 1] + '…';
      while (x.measureText(last).width > maxW && last.length > 2) last = last.slice(0, -2) + '…';
      out[maxLines - 1] = last;
      return out;
    }
    return lines;
  }
  function padlock(x, cx, cy, s, col) {
    x.save(); x.strokeStyle = col; x.fillStyle = col; x.lineWidth = s * 0.16;
    x.beginPath(); x.arc(cx, cy - s * 0.25, s * 0.32, Math.PI, 0); x.lineTo(cx + s * 0.32, cy); x.moveTo(cx - s * 0.32, cy - s * 0.25); x.lineTo(cx - s * 0.32, cy); x.stroke();
    x.fillRect(cx - s * 0.5, cy - s * 0.05, s, s * 0.75);
    x.restore();
  }
  function coin(x, cx, cy, r) {
    const g = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r);
    g.addColorStop(0, '#fff2c4'); g.addColorStop(0.6, '#e8b64c'); g.addColorStop(1, '#8a5f22');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    x.strokeStyle = 'rgba(60,35,10,0.8)'; x.lineWidth = 2; x.stroke();
  }
  // a rubber stamp across a claimed plaque, crimson ink with a worn edge
  function stamp(x, cx, cy, text, h) {
    x.save(); x.translate(cx, cy); x.rotate(-0.12);
    x.font = `900 ${h * 0.5}px Unbounded, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    const w = x.measureText(text).width + h * 0.9;
    x.globalAlpha = 0.9; x.strokeStyle = '#E5484D'; x.fillStyle = '#E5484D';
    x.lineWidth = h * 0.07; x.strokeRect(-w / 2, -h / 2, w, h);
    x.lineWidth = h * 0.025; x.strokeRect(-w / 2 + h * 0.1, -h / 2 + h * 0.1, w - h * 0.2, h - h * 0.2);
    x.fillText(text, 0, h * 0.03);
    // worn ink: knock random flecks out of the stamp
    x.globalCompositeOperation = 'destination-out'; x.globalAlpha = 1;
    for (let i = 0; i < 40; i++) { const r = Math.random() * h * 0.016; x.beginPath(); x.arc((Math.random() - 0.5) * w, (Math.random() - 0.5) * h, r, 0, 7); x.fill(); }
    x.restore();
  }

  // row: {n, name, desc, status, reward:{label}, meter:{label, value, k, tone}, hint, statusText, stampText}
  // The canvas carries footY: the footer's centre in px from the bottom edge (where the Claim button sits).
  function plaqueCanvas(Wm, Hm, row) {
    const W = Math.round(Wm * PX), H = Math.round(Hm * PX), c = canvas(W, H), x = c.getContext('2d');
    const st = row.status, lit = st === 'done' || st === 'claimed', locked = st === 'locked';
    const tone = locked ? 'dark' : lit ? 'bright' : 'dim';
    const S = H < 560 ? 1.18 : 1.42;                    // type scale: the weekly plaques are shorter
    brassPlate(x, W, H, { tone, b: 210, screws: [[34, 34], [W - 34, 34], [34, H - 34], [W - 34, H - 34]], screwR: 9 });
    const ink = locked ? 'rgba(232,182,76,0.62)' : tone === 'dim' ? '#1e1406' : '#2b1a07';
    const lip = locked ? 'rgba(0,0,0,0.6)' : 'rgba(255,245,215,0.6)';
    const L = 64, Rr = W - 64, inner = Rr - L;
    let y = 54 + 14 * S;
    // number + status line
    const sf = `800 ${25 * S}px Inter, sans-serif`;
    engrave(x, row.n, L, y, sf, 'left', ink, lip);
    engrave(x, row.statusText.toUpperCase(), Rr, y, sf, 'right', st === 'done' ? '#6b1c14' : ink, lip);
    y += 16 * S;
    // name (shrinks to one line, wraps to two at the floor size)
    const nameW = inner - (locked ? 70 * S : 0);
    let fs = 56 * S; x.font = `900 ${fs}px Unbounded, sans-serif`;
    while (x.measureText(row.name.toUpperCase()).width > nameW && fs > 40 * S) { fs -= 2; x.font = `900 ${fs}px Unbounded, sans-serif`; }
    const nl = wrap(x, row.name.toUpperCase(), nameW, 2);
    const nameTop = y;
    for (const l of nl) { y += fs * 1.12; engrave(x, l, L, y - fs * 0.5, `900 ${fs}px Unbounded, sans-serif`, 'left', ink, lip); }
    if (locked) padlock(x, Rr - 26 * S, nameTop + fs * 0.62, 40 * S, 'rgba(232,182,76,0.65)');
    y += 8 * S;
    // description or unlock hint
    const dfs = 35 * S, lh = dfs * 1.26;
    const footH = 56 * S, meterH = row.meter ? 52 * S : 0, bottom = 40;
    const space = H - bottom - footH - meterH - y;
    x.font = `600 ${dfs}px Inter, sans-serif`;
    const lines = wrap(x, locked ? row.hint : row.desc, inner, Math.max(1, Math.floor(space / lh)));
    for (const l of lines) { y += lh; engrave(x, l, L, y - dfs * 0.55, `600 ${dfs}px Inter, sans-serif`, 'left', locked ? 'rgba(232,182,76,0.55)' : ink, locked ? 'rgba(0,0,0,0.5)' : 'rgba(255,245,215,0.45)'); }
    // squad meter: engraved groove with a gold fill, label + value
    const fy = H - bottom - footH;
    if (row.meter) {
      const m = row.meter, my = fy - 24 * S, bw = inner * 0.38, bh = 7 * S;
      engrave(x, `${m.label.toUpperCase()}   ${m.value}`, Rr, my, `400 ${42 * S}px "Bebas Neue", sans-serif`, 'right', ink, lip);
      x.fillStyle = 'rgba(40,24,6,0.55)'; x.fillRect(L, my - bh, bw, bh * 2);
      x.fillStyle = 'rgba(255,240,200,0.4)'; x.fillRect(L, my + bh, bw, 2);
      const fill = x.createLinearGradient(0, my - bh, 0, my + bh);
      if (m.tone === 'over') { fill.addColorStop(0, '#ff9a8a'); fill.addColorStop(1, '#b8322f'); }
      else { fill.addColorStop(0, '#fff1c4'); fill.addColorStop(1, m.tone === 'ok' ? '#e8b64c' : '#c38a2c'); }
      x.fillStyle = fill; x.fillRect(L, my - bh, bw * Math.max(0, Math.min(1, m.k)), bh * 2);
      if (m.tone === 'ok') { x.strokeStyle = ink; x.lineWidth = 3 * S; x.beginPath(); x.moveTo(L + bw + 12 * S, my); x.lineTo(L + bw + 19 * S, my + 7 * S); x.lineTo(L + bw + 32 * S, my - 8 * S); x.stroke(); }
    }
    // footer: double rule, reward
    x.fillStyle = locked ? 'rgba(232,182,76,0.25)' : 'rgba(70,42,10,0.5)'; x.fillRect(L, fy + 4, inner, 2);
    x.fillStyle = locked ? 'rgba(0,0,0,0.4)' : 'rgba(255,240,200,0.35)'; x.fillRect(L, fy + 6, inner, 2);
    const ry = fy + 8 + footH / 2;
    coin(x, L + 16 * S, ry, 15 * S);
    engrave(x, row.reward.label.toUpperCase(), L + 40 * S, ry + 2, `400 ${48 * S}px "Bebas Neue", sans-serif`, 'left', ink, lip);
    if (st === 'claimed') stamp(x, W * 0.62, H - bottom - footH - 40 * S, row.stampText.toUpperCase(), 84 * S);
    c.footY = H - ry;
    return c;
  }

  // ------------------------------------------------------------------ the room
  class Room extends CR.Room {
    setup() {
      this.boards = [];
      this.plaques = [];
      this.buildFurniture();
    }
    buildFurniture() {
      const wood = this.cabWood, s = this.scene;
      for (const b of LAYOUT(this.span)) {
        const g = new THREE.Group(); g.position.set(b.cx, 0, 0); s.add(g);
        const box = (w, h, d, m, x, y, z) => this.box(w, h, d, m, x, y, z, g);
        // sideboard: carcass, brass trim, drawer pulls
        box(b.w + 0.08, BASE.h, BASE.d, wood, 0, BASE.h / 2, BASE.z);
        box(b.w + 0.12, 0.03, BASE.d + 0.04, this.brassDim, 0, BASE.h + 0.005, BASE.z);
        const drawers = b.key === 'weekly' ? 0 : Math.max(1, Math.round(b.w / 1.4));   // the weekly one carries the countdown plate
        for (let i = 0; i < drawers; i++) {
          const dx = (i - (drawers - 1) / 2) * (b.w / drawers);
          for (const sx of [-1, 1]) box(0.07, 0.24, 0.012, this.brassDim, dx + sx * b.w / drawers * 0.25, BASE.h * 0.5, BASE.z + BASE.d / 2 + 0.006);
        }
        box(b.w * 0.94, 0.012, 0.01, this.brassDim, 0, BASE.h * 0.88, BASE.z + BASE.d / 2 + 0.005);
        // the board: velvet field in a moulded frame, a crown with the engraved sign
        const H = BOARD.top - BASE.h, cy = BASE.h + H / 2, f = BOARD.frame;
        const back = new THREE.Mesh(new THREE.PlaneGeometry(b.w - f, H), this.velvet); back.position.set(0, cy, BOARD.z); g.add(back);
        for (const sx of [-1, 1]) box(f, H + 0.04, 0.09, wood, sx * (b.w / 2 - f / 2), cy, BOARD.z + 0.03);
        box(b.w, f, 0.09, wood, 0, BASE.h + 0.03 + f / 2, BOARD.z + 0.03);
        box(b.w + 0.1, 0.1, 0.14, wood, 0, BOARD.top + 0.05, BOARD.z + 0.03);
        box(b.w + 0.16, 0.06, 0.18, wood, 0, BOARD.top + 0.13, BOARD.z + 0.03);
        box(b.w + 0.04, 0.2, 0.1, wood, 0, BOARD.top + 0.26, BOARD.z + 0.02);
        box(b.w + 0.18, 0.04, 0.2, this.brassDim, 0, BOARD.top + 0.38, BOARD.z + 0.03);
        // a brass picture-light strip over the field
        const strip = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.24, 0.015, 0.03), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.5, 1.8), toneMapped: false }));
        strip.position.set(0, BOARD.top - 0.03, BOARD.z + 0.12); g.add(strip);
        const l1 = new THREE.PointLight(0xffd7a0, 1.4, 2.8, 1.6); l1.position.set(0, BOARD.top - 0.1, BOARD.z + 0.5); g.add(l1);
        const l2 = new THREE.PointLight(0xffcf90, 0.8, 2.4, 1.6); l2.position.set(0, BASE.h + H * 0.35, BOARD.z + 0.7); g.add(l2);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ metalness: 0.75, roughness: 0.38, emissive: 0xffffff, emissiveIntensity: 0.22 }));
        sign.position.set(0, BOARD.top + 0.26, BOARD.z + 0.075); g.add(sign);
        const board = { def: b, g, sign, H, signW: Math.min(b.w * 0.86, 1.7) };
        sign.scale.set(board.signW, board.signW * 150 / 1024, 1);
        if (b.key === 'weekly') {   // the reset countdown, a small plate on the sideboard front
          const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3 * 96 / 1024), new THREE.MeshStandardMaterial({ metalness: 0.75, roughness: 0.38, emissive: 0xffffff, emissiveIntensity: 0.25 }));
          plate.position.set(0, BASE.h * 0.5, BASE.z + BASE.d / 2 + 0.008); g.add(plate);
          board.plate = plate;
        }
        this.boards.push(board);
      }
    }
    setMap(mesh, c) {
      const m = mesh.material, t = tex(c); t.anisotropy = 8;
      if (m.map) m.map.dispose();
      m.map = t; m.emissiveMap = t; m.needsUpdate = true;
    }
    // board signs: {career: [left, right], weekly: [left, right]}
    setSigns(signs) {
      for (const b of this.boards) { const sg = signs[b.def.key]; if (sg) this.setMap(b.sign, brassCanvas(1024, 150, sg[0], sg[1])); }
    }
    setCountdown(text) {
      const b = this.boards.find((x) => x.plate); if (!b) return;
      const c = canvas(2048, 192), x = c.getContext('2d'); x.scale(2, 2);
      brassPlate(x, 1024, 96, { screws: [[30, 48], [994, 48]], screwR: 9 });
      engrave(x, text, 512, 50, `400 60px "Bebas Neue", sans-serif`, 'center');
      this.setMap(b.plate, c);
    }
    // rows: {career: [row…6], weekly: [row…3]} (see plaqueCanvas)
    setRows(rows) {
      for (const p of this.plaques) { p.g.parent.remove(p.g); p.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); }); }
      this.plaques = []; this.slots = []; this.hover = null; this.pinned = null;
      for (const b of this.boards) {
        const list = rows[b.def.key] || [], d = b.def, f = BOARD.frame;
        const iw = d.w - f * 2 - 0.08, ih = b.H - 0.2;
        const gx = 0.09, gy = d.rows > 2 ? 0.07 : 0.08;
        const pw = (iw - gx * (d.cols - 1)) / d.cols, ph = (ih - gy * (d.rows - 1)) / d.rows;
        list.forEach((row, i) => {
          const cx = -iw / 2 + pw / 2 + (i % d.cols) * (pw + gx), cy = BOARD.top - 0.1 - ph / 2 - Math.floor(i / d.cols) * (ph + gy);
          this.buildPlaque(b, row, cx, cy, pw, ph);
        });
      }
    }
    buildPlaque(b, row, x, y, w, h) {
      const g = new THREE.Group(); g.position.set(x, y, BOARD.z + 0.02); b.g.add(g);
      const lit = row.status === 'done' || row.status === 'claimed', locked = row.status === 'locked';
      // walnut backing board, brass bezel, engraved face
      const backing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.025), this.cabWood); backing.position.z = 0.012; g.add(backing);
      const bez = locked ? this.brassDim : this.brass, t = 0.014;
      for (const [bw, bh, bx, by] of [[w + 0.02, t, 0, h / 2 + 0.003], [w + 0.02, t, 0, -h / 2 - 0.003], [t, h, -w / 2 - 0.003, 0], [t, h, w / 2 + 0.003, 0]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.012), bez); m.position.set(bx, by, 0.03); g.add(m);
      }
      const mat = new THREE.MeshStandardMaterial({ metalness: locked ? 0.2 : 0.7, roughness: locked ? 0.5 : 0.4, emissive: 0xffffff, emissiveIntensity: locked ? 0.12 : lit ? 0.3 : 0.22, envMapIntensity: 0.9 });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); face.position.z = 0.027; g.add(face);
      const pc = plaqueCanvas(w, h, row);
      this.setMap(face, pc);
      const wx = b.def.cx + x;
      const slot = {
        id: row.id, row, g, hb: face, lit, scale: 1, face, w, h, ready: row.status === 'done',
        top: new THREE.Vector3(wx, y + h / 2, BOARD.z + 0.05), bottom: new THREE.Vector3(wx, y - h / 2, BOARD.z + 0.05),
        anchor: new THREE.Vector3(wx + w / 2 - 60 / PX, y - h / 2 + pc.footY / PX, BOARD.z + 0.06),
      };
      face.userData.slot = slot;
      this.slots.push(slot); this.plaques.push(slot);
    }
    aim(s) {
      this.halo.position.set(s.top.x, (s.top.y + s.bottom.y) / 2, BOARD.z + 0.005);
      this.halo.scale.setScalar(Math.max(s.w, s.h) * 2.2);
      this.spot.target.position.set(s.top.x, (s.top.y + s.bottom.y) / 2, BOARD.z);
      this.spot.position.set(s.top.x + 0.4, s.top.y + 2.2, 2.4);
    }
    // the hovered plaque stands proud of the velvet; ready-to-claim ones breathe a warm glow
    animate(dt, t) {
      for (const s of this.slots) {
        const on = s === this.hover;
        s.lift = (s.lift || 0) + ((on ? 1 : 0) - (s.lift || 0)) * Math.min(1, dt * 8);
        s.g.position.z = BOARD.z + 0.02 + s.lift * 0.05;
        s.g.rotation.x = -s.lift * 0.03;
        if (s.ready) s.face.material.emissiveIntensity = 0.32 + 0.14 * (0.5 + 0.5 * Math.sin(t * 2.6));
      }
    }
    // screen position (CSS px) of a world point
    screen(v) {
      const p = v.clone().project(this.camera), r = this.el.getBoundingClientRect();
      return { x: (p.x + 1) / 2 * r.width, y: (1 - p.y) / 2 * r.height };
    }
    project(id) {
      const p = super.project(id), s = this.slots.find((x) => x.id === id);
      if (!p || !s) return p;
      const half = new THREE.Vector3(s.w / 2, 0, 0);
      p.left = this.screen(s.top.clone().sub(half)).x; p.right = this.screen(s.top.clone().add(half)).x; p.gap = 14;
      return p;
    }
    anchorOf(id) {
      const s = this.slots.find((x) => x.id === id); if (!s) return null;
      const a = s.anchor.clone(); a.z += (s.lift || 0) * 0.05;
      return this.screen(a);
    }
  }

  R.ChallengeRoom = {
    available: () => CR.available(),
    create(container) { return new Room(container); },
  };
})(globalThis);
