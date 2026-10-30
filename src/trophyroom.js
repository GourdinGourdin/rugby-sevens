// TROPHY ROOM: the three.js scene behind the Trophées screen (src/achievements.js).
// A dark walnut-panelled room (src/clubroom.js) with four tall glass cabinets (navy velvet backs, glass shelves),
// high windows throwing warm god-rays with dust drifting in them. Every achievement is an object on
// a plinth with a brass plaque: lit gold/silver when earned, a dark silhouette (or an empty plinth for a
// secret) when not. Presentation only: it never reads or writes the save — achievements.js hands it
// the groups. Desktop: one WebGL context, created on first visit, looped only while the screen shows.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  if (typeof THREE === 'undefined' || !R.ClubRoom) return;
  const { lathe, brassCanvas, tex } = R.ClubRoom;

  // ------------------------------------------------------------------ trophy shapes (metres, base at y = 0)
  function torusArc(R0, r, arc) { return new THREE.TorusGeometry(R0, r, 10, 28, arc); }
  function handles(g, mat, x, y, R0, r) {
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(torusArc(R0, r, Math.PI * 1.15), mat);
      h.position.set(s * x, y, 0); h.rotation.z = s > 0 ? -Math.PI * 0.57 : Math.PI * 0.43;
      g.add(h);
    }
  }
  const SHAPES = {
    // the grand two-handled cup with a lid
    cup(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.078, 0], [0.08, 0.012], [0.066, 0.02], [0.06, 0.03], [0.034, 0.05], [0.018, 0.07], [0.015, 0.095], [0.032, 0.105], [0.034, 0.112], [0.016, 0.122],
        [0.018, 0.14], [0.05, 0.158], [0.074, 0.19], [0.086, 0.235], [0.09, 0.27], [0.097, 0.28], [0.094, 0.29], [0.086, 0.3], [0.06, 0.322], [0.028, 0.336], [0.012, 0.345],
        [0.02, 0.356], [0.024, 0.37], [0.016, 0.384], [0, 0.39]]), mat));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.083, 0.005, 8, 48), mat); band.rotation.x = Math.PI / 2; band.position.y = 0.215; g.add(band);
      handles(g, mat, 0.1, 0.235, 0.045, 0.0075);
      return g;
    },
    // the shield on its wooden mount (a nod to the Brennus)
    shield(mat, wood) {
      const g = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.03), wood); board.position.set(0, 0.2, -0.02); board.rotation.x = -0.12; g.add(board);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.12), wood); foot.position.y = 0.015; g.add(foot);
      // convex chased face: a shallow dome with raised rings, squashed to an oval
      const face = lathe([[0, 0.03], [0.03, 0.028], [0.034, 0.03], [0.038, 0.026], [0.07, 0.018], [0.074, 0.021], [0.078, 0.016], [0.105, 0.007], [0.118, 0.004], [0.12, 0]].reverse(), 64);
      const disc = new THREE.Mesh(face, mat); disc.rotation.x = Math.PI / 2 - 0.12; disc.position.set(0, 0.2, -0.004); disc.scale.set(1, 0.8, 1.3); g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.007, 8, 60), mat); rim.scale.set(1, 1.3, 1); rim.rotation.x = -0.12; rim.position.set(0, 0.2, 0.007); g.add(rim);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(0.04, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat); boss.rotation.x = Math.PI / 2 - 0.12; boss.position.set(0, 0.2, 0.006); boss.scale.set(1, 0.35, 1.3); g.add(boss);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const st = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), mat); st.position.set(Math.cos(a) * 0.088, 0.2 + Math.sin(a) * 0.114, 0.01 - Math.sin(a) * 0.011); g.add(st); }
      return g;
    },
    // lidded beer stein
    stein(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.056, 0], [0.058, 0.01], [0.051, 0.018], [0.048, 0.03], [0.046, 0.15], [0.05, 0.156], [0.05, 0.166], [0.054, 0.17], [0.05, 0.186], [0.03, 0.2], [0.012, 0.205], [0.014, 0.216], [0, 0.222]]), mat));
      for (const y of [0.05, 0.12]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.0475, 0.004, 6, 40), mat); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
      const h = new THREE.Mesh(torusArc(0.045, 0.008, Math.PI), mat); h.position.set(0.048, 0.1, 0); h.rotation.z = -Math.PI / 2; g.add(h);
      const lift = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.012), mat); lift.position.set(0.055, 0.19, 0); lift.rotation.z = -0.5; g.add(lift);
      return g;
    },
    // open pewter tankard, glass bottom flare
    tankard(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0.012], [0.054, 0], [0.056, 0.012], [0.05, 0.022], [0.044, 0.04], [0.042, 0.15], [0.047, 0.16], [0.045, 0.165], [0.04, 0.158], [0.039, 0.04], [0, 0.03]]), mat));
      const h = new THREE.Mesh(torusArc(0.05, 0.009, Math.PI), mat); h.position.set(0.042, 0.095, 0); h.rotation.z = -Math.PI / 2; g.add(h);
      return g;
    },
    // a stemmed chalice
    goblet(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.05, 0], [0.05, 0.008], [0.03, 0.02], [0.01, 0.04], [0.008, 0.08], [0.02, 0.09], [0.01, 0.1], [0.02, 0.12], [0.05, 0.15], [0.06, 0.2], [0.064, 0.21], [0.056, 0.205], [0.048, 0.16], [0, 0.13]]), mat));
      return g;
    },
    // medal hanging from a ribbon on a little stand
    medal(mat, wood, ribbon) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.07), wood); base.position.y = 0.01; g.add(base);
      for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.24, 8), mat); p.position.set(s * 0.055, 0.14, -0.015); g.add(p); }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 8), mat); bar.rotation.z = Math.PI / 2; bar.position.set(0, 0.255, -0.015); g.add(bar);
      const rib = new THREE.Shape(); rib.moveTo(-0.03, 0); rib.lineTo(0.03, 0); rib.lineTo(0.008, -0.11); rib.lineTo(-0.008, -0.11); rib.closePath();
      const rm = new THREE.Mesh(new THREE.ShapeGeometry(rib), ribbon); rm.position.set(0, 0.255, -0.01); g.add(rm);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.007, 40), mat); disc.rotation.x = Math.PI / 2; disc.position.set(0, 0.11, -0.004); g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.004, 6, 40), mat); rim.position.set(0, 0.11, 0); g.add(rim);
      const st = star(0.024, 0.01, 0.004); const sm = new THREE.Mesh(st, mat); sm.position.set(0, 0.11, 0.0); g.add(sm);
      return g;
    },
    // wooden shield-shaped plaque with a metal plate
    plaque(mat, wood) {
      const g = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(-0.075, 0.2); s.lineTo(0.075, 0.2); s.lineTo(0.075, 0.08); s.quadraticCurveTo(0.07, 0.015, 0, 0); s.quadraticCurveTo(-0.07, 0.015, -0.075, 0.08); s.closePath();
      const b = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }), wood);
      b.position.set(0, 0.03, -0.03); b.rotation.x = -0.18; g.add(b);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.004, 36), mat); plate.rotation.x = Math.PI / 2 - 0.18; plate.scale.set(1, 1, 1.25); plate.position.set(0, 0.155, -0.0); g.add(plate);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.003, 6, 40), mat); rim.scale.set(1, 1.25, 1); rim.rotation.x = -0.18; rim.position.set(0, 0.155, 0.002); g.add(rim);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.08), wood); foot.position.y = 0.015; g.add(foot);
      return g;
    },
    // gold rugby ball on a fluted plinth
    ball(mat, wood, _r, stone) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.05, 0], [0.05, 0.016], [0.04, 0.024], [0.032, 0.03], [0.03, 0.11], [0.04, 0.118], [0.046, 0.13], [0, 0.13]], 32), stone));
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat); ball.scale.set(0.072, 0.044, 0.044); ball.position.y = 0.172; ball.rotation.z = 0.35; g.add(ball);
      const seam = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 48), mat); seam.scale.set(0.072, 0.044, 0.044); seam.position.y = 0.172; seam.rotation.z = 0.35; g.add(seam);
      return g;
    },
    // star on a column
    column(mat, wood, _r, stone) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.045, 0], [0.045, 0.014], [0.034, 0.022], [0.026, 0.03], [0.024, 0.15], [0.034, 0.158], [0.036, 0.168], [0, 0.168]], 32), stone));
      const s = new THREE.Mesh(star(0.052, 0.024, 0.014), mat); s.position.y = 0.226; g.add(s);
      return g;
    },
    // small cup on a square plinth
    mini(mat, wood, _r, stone) {
      const g = new THREE.Group();
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.08), stone); p.position.y = 0.025; g.add(p);
      const c = SHAPES.cup(mat); c.scale.setScalar(0.62); c.position.y = 0.05; g.add(c);
      return g;
    },
  };
  function star(R0, r, depth) {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R0; i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 });
    g.translate(0, 0, -depth / 2);
    return g;
  }

  // ------------------------------------------------------------------ the room
  const CAB = { W: 1.52, H: 2.62, D: 0.5, base: 0.44, gap: 0.16, z: -0.25 };

  class Room extends R.ClubRoom.Room {
    setup() {
      this.cabs = [];
      this.itemRoot = new THREE.Group(); this.scene.add(this.itemRoot);
    }

    // ---------------------------------------------------------------- cabinets + items
    // groups: [{key, title, rows:[{id, name, done, hidden, shape, metal}]}] -> rebuild every cabinet
    setGroups(groups) {
      for (const c of this.cabs) { this.scene.remove(c.grp); c.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material.userData.own) o.material.map.dispose(); }); }
      this.cabs = []; this.slots = []; this.hover = null;
      const n = groups.length, span = CAB.W * n + CAB.gap * (n - 1);
      groups.forEach((g, i) => this.buildCabinet(g, -span / 2 + CAB.W / 2 + i * (CAB.W + CAB.gap)));
    }
    buildCabinet(gdef, cx) {
      const grp = new THREE.Group(); grp.position.set(cx, 0, CAB.z); this.scene.add(grp);
      const { W, H, D, base } = CAB, wood = this.cabWood;
      const b = (w, h, d, m, x, y, z) => this.box(w, h, d, m, x, y, z, grp);
      // carcass
      b(W + 0.08, base, D + 0.06, wood, 0, base / 2, 0);
      b(W + 0.12, 0.03, D + 0.1, this.brassDim, 0, base + 0.005, 0);
      for (const s of [-1, 1]) { b(0.07, 0.26, 0.012, this.brassDim, s * W * 0.25, base * 0.5, D / 2 + 0.035); }   // drawer pulls
      b(W * 0.92, 0.012, 0.01, this.brassDim, 0, base * 0.88, D / 2 + 0.032);
      for (const s of [-1, 1]) b(0.07, H - base, D, wood, s * (W / 2 - 0.035), (H + base) / 2, 0);
      b(W + 0.14, 0.1, D + 0.12, wood, 0, H + 0.05, 0);
      b(W + 0.2, 0.06, D + 0.16, wood, 0, H + 0.13, 0);
      b(W + 0.08, 0.2, D + 0.06, wood, 0, H + 0.26, 0);
      b(W + 0.22, 0.04, D + 0.18, this.brassDim, 0, H + 0.38, 0);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.14, H - base), this.velvet); back.position.set(0, (H + base) / 2, -D / 2 + 0.01); grp.add(back);
      // engraved brass sign on the crown
      const sc = brassCanvas(1024, 150, gdef.title.toUpperCase(), `${gdef.got} / ${gdef.rows.length}`);
      const st = tex(sc); st.anisotropy = 8;
      const sm = new THREE.MeshStandardMaterial({ map: st, metalness: 0.75, roughness: 0.38, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.22 });
      sm.userData.own = true;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.86, W * 0.86 * 150 / 1024), sm); sign.position.set(0, H + 0.26, D / 2 + 0.035); grp.add(sign);
      // interior: warm strip light at the top, shelves
      const strip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.015, 0.03), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.5, 1.8), toneMapped: false })); strip.position.set(0, H - 0.02, D / 2 - 0.06); grp.add(strip);
      const l1 = new THREE.PointLight(0xffd7a0, 1.6, 2.6, 1.6); l1.position.set(0, H - 0.12, 0.18); grp.add(l1);
      const l2 = new THREE.PointLight(0xffcf90, 0.9, 2.2, 1.6); l2.position.set(0, base + (H - base) * 0.38, 0.35); grp.add(l2);
      const tiers = gdef.key === 'silver' ? 2 : 4, tierH = (H - base) / tiers, inner = W - 0.16;
      for (let t = 1; t < tiers; t++) {
        const y = base + t * tierH;
        const sh = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.012, D - 0.06), this.glassShelf); sh.position.set(0, y, 0); sh.renderOrder = 2; grp.add(sh);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.014, 0.004), new THREE.MeshStandardMaterial({ color: 0x9fd6c4, roughness: 0.1, metalness: 0.2, emissive: 0x1a3028, transparent: true, opacity: 0.7 }));
        edge.position.set(0, y, (D - 0.06) / 2); grp.add(edge);
      }
      // glass doors with brass muntins and a soft glare streak
      const gz = D / 2 + 0.015;
      const door = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.07, H - base), this.glass); door.position.set(0, (H + base) / 2, gz); door.renderOrder = 8; grp.add(door);
      b(0.025, H - base, 0.02, wood, 0, (H + base) / 2, gz);
      b(W - 0.07, 0.025, 0.02, wood, 0, base + 0.012, gz); b(W - 0.07, 0.025, 0.02, wood, 0, H - 0.012, gz);
      for (const s of [-1, 1]) b(0.012, 0.09, 0.02, this.brass, s * 0.035, base + (H - base) * 0.5, gz + 0.015);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - base), new THREE.MeshBasicMaterial({ map: this.glareTex(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      gl.position.set(0, (H + base) / 2, gz + 0.002); gl.renderOrder = 9; grp.add(gl);
      // items, spread over the tiers top-down
      const rows = gdef.rows, per = [];
      let left = rows.length;
      for (let t = 0; t < tiers; t++) { const k = Math.ceil(left / (tiers - t)); per.push(k); left -= k; }
      let idx = 0;
      per.forEach((k, t) => {
        const y = base + (tiers - 1 - t) * tierH + (t === tiers - 1 ? 0 : 0.006);
        for (let j = 0; j < k; j++, idx++) {
          const x = (j - (k - 1) / 2) * (inner / Math.max(k, 3)) * (k === 1 ? 0 : 1);
          this.buildSlot(grp, rows[idx], gdef, x, y + 0.006, tiers === 2 ? 2.1 : 1.3, cx);
        }
      });
      this.cabs.push({ grp, key: gdef.key });
    }
    buildSlot(grp, row, gdef, x, y, scale, cx) {
      const g = new THREE.Group(); g.position.set(x, y, -0.02); grp.add(g);
      const lit = row.done, secret = !row.done && row.hidden;
      // plinth with a brass plaque
      const pw = 0.17 * Math.min(scale, 1.6), ph = 0.045 * Math.min(scale, 1.4);
      const pl = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.13 * Math.min(scale, 1.6)), this.stone); pl.position.y = ph / 2; g.add(pl);
      const plq = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.6, ph * 0.5, 0.004), lit ? this.brass : this.brassDim); plq.position.set(0, ph / 2, 0.065 * Math.min(scale, 1.6) + 0.002); g.add(plq);
      // soft contact shadow on the shelf
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * scale, 0.2 * scale), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.55, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2; sh.position.y = 0.002; g.add(sh);
      let obj = null;
      if (!secret) {
        const mat = lit ? (row.metal === 'silver' ? this.silver : row.metal === 'pewter' ? this.pewter : this.gold) : this.ghost;
        const rib = lit ? this.ribbons[(row.ribbon || 0) % this.ribbons.length] : this.ribbonGhost;
        obj = (SHAPES[row.shape] || SHAPES.mini)(mat, lit ? this.cabWood : this.ghost, rib, lit ? this.stone : this.ghost);
        obj.scale.setScalar(scale); obj.position.y = ph; g.add(obj);
      }
      // invisible hit box
      const hb = new THREE.Mesh(new THREE.BoxGeometry(0.3 * Math.min(scale, 1.6), 0.36 * scale + ph, 0.2), new THREE.MeshBasicMaterial());
      hb.visible = false; hb.position.y = (0.36 * scale + ph) / 2; g.add(hb);
      const top = new THREE.Vector3(x + cx, y + ph + 0.34 * scale, CAB.z);
      const slot = { id: row.id, row, group: gdef.key, g, obj, hb, lit, scale, top, ph, spin: 0 };
      hb.userData.slot = slot;
      this.slots.push(slot);
    }

    aim(s) { this.halo.position.set(s.top.x, s.top.y - 0.17 * s.scale, CAB.z - CAB.D / 2 + 0.02); this.halo.scale.setScalar(Math.min(s.scale, 1.6)); this.spot.target.position.copy(s.top).add(new THREE.Vector3(0, -0.15 * s.scale, 0)); this.spot.position.set(s.top.x + 0.4, s.top.y + 2.2, 2.4); }
    // the hovered piece lifts a touch and turns
    animate(dt) {
      for (const s of this.slots) {
        const on = s === this.hover;
        s.lift = (s.lift || 0) + ((on ? 1 : 0) - (s.lift || 0)) * Math.min(1, dt * 8);
        if (s.obj) {
          s.obj.position.y = s.ph + s.lift * 0.012 * s.scale;
          if (on) s.spin += dt * 0.9; else s.spin *= 1 - Math.min(1, dt * 3);
          s.obj.rotation.y = Math.sin(s.spin) * 0.5;
        }
      }
    }
  }

  R.TrophyRoom = {
    SHAPES, // shared with the pub's back bar (pint3d.js)
    available: () => R.ClubRoom.available(),
    create(container) { return new Room(container); },
  };
})(globalThis);
