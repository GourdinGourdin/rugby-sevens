// three.js renderer: same public interface as the 2D Renderer in render.js
// (constructor(canvas), draw(g, dt, ui), popup, banner, burst, resize, cam, shake,
// popups, particles, menuMode, touchUI, aimY). Reads game state only.
// World mapping: engine x -> three x, engine y -> three z, height (ball.z) -> three y.
(function (root) {
  'use strict';
  const R = root.Rugby, THREE = root.THREE;
  if (!R || !THREE) return;
  const F = R.F;
  const DEG = Math.PI / 180;
  const DISPLAY = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif";
  const BODY = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const SKIN = ['#f1c9a5', '#d9a47c', '#a86f4c', '#7a4a2c', '#e8b892', '#c48a62', '#8d5a3b'];
  const SKIN_ALL = ['#f6d3b5', '#f1c9a5', '#e8b88f', '#d9a479', '#c68b60', '#a86f48', '#8a5636', '#6b4027', '#4e2e1c'];
  const HAIR_ALL = ['#2a1a10', '#3b281c', '#5a3a22', '#7a5230', '#b07a3c', '#d6b06a', '#1a1414', '#8a3a1a'];
  // jersey design per team: a few real ones, the rest a stable pick
  const PATTERNS = { racing: 'hoops', bayonne: 'band', clermont: 'band', toulon: 'yoke', bordeaux: 'chevron', larochelle: 'yoke', stadefrancais: 'chevron', pau: 'panels', castres: 'band', montpellier: 'sash', lyon: 'chevron', perpignan: 'hoops', vannes: 'panels', toulouse: 'panels', france: 'panels', 'new-zealand': 'panels', 'south-africa': 'yoke', ireland: 'panels', england: 'band', scotland: 'panels', australia: 'yoke', argentina: 'hoops', japan: 'hoops', fiji: 'chevron' };
  const patternOf = (def) => (def && (PATTERNS[def.id] || ['band', 'chevron', 'yoke', 'panels', 'hoops'][hashStr(def.id || def.name || '') % 5])) || 'band';
  const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const HAIR = ['#2a1a10', '#5a3a1a', '#111111', '#8a6a3a', '#1d1410', '#3b2616', '#0d0d0d'];
  const GOLD = '#ffd34d';
  const PS = 1.22; // player scale (slightly larger than life for readability)
  const BS = 1.75; // ball scale

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const shade = (hex, k) => {
    const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  const FALLBACK = [
    { main: '#2f6fe0', dark: '#173f8f', light: '#9cc1ff', stripe: '#ffffff', shorts: '#f4f6fb', socks: '#2f6fe0', text: '#fff' },
    { main: '#d8343a', dark: '#7d1418', light: '#ffb0b0', stripe: '#ffffff', shorts: '#1c1c22', socks: '#d8343a', text: '#fff' },
  ];
  // same derivation (and cache) as kitOf in render.js
  function kitOf(g, t) {
    const d = g && g.teamDefs && g.teamDefs[t];
    if (!d) return FALLBACK[t];
    if (!d._kit) {
      const c = d.colors;
      d._kit = { main: c.primary, dark: shade(c.primary, 0.55), stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary, text: c.text || '#fff', light: shade(c.primary, 1.5) };
    }
    return d._kit;
  }
  const luminance = (css) => { const c = new THREE.Color(css); return c.r * 0.3 + c.g * 0.59 + c.b * 0.11; };

  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function canvasTex(w, h, draw) {
    const c = makeCanvas(w, h), ctx = c.getContext('2d');
    draw(ctx, w, h);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // parallelogram (broadcast "slant" panels)
  function slant(ctx, x, y, w, h, k) {
    ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x - k, y + h); ctx.closePath();
  }

  function supported() {
    if (!THREE) return false;
    try { if (/[?&]2d\b/.test(root.location.search)) return false; } catch (e) { /* ignore */ }
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch (e) { return false; }
  }

  class Renderer3D {
    constructor(canvas) {
      this.cv = canvas;
      this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.gl.shadowMap.enabled = true;
      this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
      this.maxAniso = this.gl.capabilities.getMaxAnisotropy();
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(24, 1, 1, 1200);
      this.is3D = true;

      // 2D HUD overlay (broadcast graphics) sits right above the WebGL canvas
      this.hud = document.createElement('canvas');
      this.hud.className = 'hud3d';
      Object.assign(this.hud.style, { position: 'fixed', left: '0', top: '0', pointerEvents: 'none' });
      canvas.insertAdjacentElement('afterend', this.hud);
      this.ctx = this.hud.getContext('2d');

      this.cam = { x: 60, y: 35, zoom: 1 };
      this.shake = 0;
      this.popups = [];
      this.particles = [];
      this.bannerState = null;
      this.aimY = 0;
      this.time = 0;
      this.camPos = new THREE.Vector3(60, 40, 100);
      this.camLook = new THREE.Vector3(60, 0, 35);
      this._v = new THREE.Vector3();
      this._v2 = new THREE.Vector3();
      this.snap = true;
      this.fontGen = 0;

      this.buildLights();
      this.buildSky();
      this.buildGround();
      this.buildPosts();
      this.buildStadium();
      this.buildPlayers();
      this.buildBall();
      this.buildMarkers();
      this.buildParticles();
      this.resize();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.fontGen++; this.pitchKey = ''; });
    }

    static supported() { return supported(); }
    // try 3D, fall back to the 2D renderer when WebGL is missing or fails
    static create(canvas, Fallback) {
      if (supported()) {
        try { return new Renderer3D(canvas); } catch (e) { console.warn('3D renderer failed, using 2D', e); }
      }
      return new Fallback(canvas);
    }

    // player-facing options: camera preset and graphics quality
    setOptions(o = {}) {
      if (o.camera) this.camMode = o.camera;
      if (o.quality && o.quality !== this.quality) {
        this.quality = o.quality;
        const low = o.quality === 'low';
        this.gl.shadowMap.enabled = !low;
        this.sun.castShadow = !low;
        this.scene.traverse((m) => { if (m.material) { const ms = Array.isArray(m.material) ? m.material : [m.material]; for (const x of ms) x.needsUpdate = true; } });
        this.resize();
      }
    }

    resize() {
      const dpr = Math.min(this.quality === 'low' ? 1 : 2, root.devicePixelRatio || 1);
      this.dpr = dpr;
      this.w = root.innerWidth; this.h = root.innerHeight;
      this.gl.setPixelRatio(dpr);
      this.gl.setSize(this.w, this.h, true);
      this.hud.width = Math.floor(this.w * dpr); this.hud.height = Math.floor(this.h * dpr);
      this.hud.style.width = this.w + 'px'; this.hud.style.height = this.h + 'px';
      this.camera.aspect = this.w / this.h;
      // keep a constant horizontal field of view (~41°), derive the vertical one
      const hf = Math.tan(20.5 * DEG);
      this.baseFov = clamp(2 * Math.atan(hf / this.camera.aspect) / DEG, 14, 64);
      this.camera.fov = this.baseFov * (this.fovK || 1);
      this.camera.updateProjectionMatrix();
    }

    // ================= scene construction =================
    buildLights() {
      this.hemi = new THREE.HemisphereLight(0xcfe2ff, 0x2f5a2a, 0.62);
      this.scene.add(this.hemi);
      const sun = new THREE.DirectionalLight(0xfff0d8, 0.95);
      sun.position.set(40, 70, 60);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera;
      sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 10; sc.far = 200;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.02;
      this.scene.add(sun, sun.target);
      this.sun = sun;
      this.sunOffset = new THREE.Vector3(-26, 62, 34);
      const fill = new THREE.DirectionalLight(0xbcd0ff, 0.25);
      fill.position.set(-50, 30, -40);
      this.scene.add(fill);
      this.fill = fill;
    }

    buildSky() {
      const t = canvasTex(4, 512, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#2c5d9e'); gr.addColorStop(0.55, '#7ea9d8'); gr.addColorStop(0.8, '#cfdff0'); gr.addColorStop(1, '#e9e3d4');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      });
      this.scene.background = t;
      this.skyTex = { day: t };
      const sky = (stops) => canvasTex(4, 512, (ctx, w, h) => { const gr = ctx.createLinearGradient(0, 0, 0, h); stops.forEach(([o, c]) => gr.addColorStop(o, c)); ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); });
      this.skyTex.dusk = sky([[0, '#1d2350'], [0.45, '#7a4a78'], [0.72, '#f08a4b'], [1, '#ffd29a']]);
      this.skyTex.night = sky([[0, '#02040c'], [0.6, '#0b1430'], [0.85, '#1c2a4a'], [1, '#2a3550']]);
      this.scene.fog = new THREE.Fog(0xb9cde6, 220, 520);
    }

    // lighting presets: a match can be played by day, at dusk or under the floodlights
    setTimeOfDay(tod) {
      if (tod === this.tod) return;
      this.tod = tod;
      const P = {
        day: { sky: 'day', hemi: [0xcfe2ff, 0x2f5a2a, 0.62], sun: [0xfff0d8, 0.95], fill: 0.25, fog: 0xb9cde6, glow: 0.35 },
        dusk: { sky: 'dusk', hemi: [0xffc9a8, 0x2a3a2a, 0.55], sun: [0xffb070, 0.85], fill: 0.35, fog: 0x8a6070, glow: 0.7 },
        night: { sky: 'night', hemi: [0x9fb6e6, 0x1a2a1a, 0.32], sun: [0xf2f6ff, 1.05], fill: 0.45, fog: 0x0b1430, glow: 1 },
      }[tod] || null;
      if (!P) return;
      this.scene.background = this.skyTex[P.sky];
      this.hemi.color.setHex(P.hemi[0]); this.hemi.groundColor.setHex(P.hemi[1]); this.hemi.intensity = P.hemi[2];
      this.sun.color.setHex(P.sun[0]); this.sun.intensity = P.sun[1];
      this.fill.intensity = P.fill;
      this.scene.fog.color.setHex(P.fog);
      for (const gl of this.floodGlows || []) { gl.material.opacity = P.glow * 0.8; gl.scale.setScalar(16 + P.glow * 14); }
    }

    buildGround() {
      // big surround (outside the pitch texture)
      const sur = new THREE.Mesh(new THREE.PlaneGeometry(600, 500), new THREE.MeshLambertMaterial({ color: 0x1f4a24 }));
      sur.rotation.x = -Math.PI / 2; sur.position.set(60, -0.03, 35); sur.receiveShadow = true;
      this.scene.add(sur);
      // concrete apron around the stands
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(170, 112), new THREE.MeshLambertMaterial({ color: 0x2e3440 }));
      apron.rotation.x = -Math.PI / 2; apron.position.set(60, -0.02, 35);
      this.scene.add(apron);
      // pitch: one big canvas texture (redrawn when teams / ends change)
      this.PX0 = -9; this.PX1 = 129; this.PY0 = -8; this.PY1 = 78;
      this.pitchCanvas = makeCanvas(4096, 2560);
      this.pitchTex = new THREE.CanvasTexture(this.pitchCanvas);
      this.pitchTex.anisotropy = this.maxAniso;
      const pitch = new THREE.Mesh(new THREE.PlaneGeometry(this.PX1 - this.PX0, this.PY1 - this.PY0), new THREE.MeshLambertMaterial({ map: this.pitchTex }));
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.set((this.PX0 + this.PX1) / 2, 0, (this.PY0 + this.PY1) / 2);
      pitch.receiveShadow = true;
      this.scene.add(pitch);
      this.pitchKey = '';
      // grass noise drawn once and reused on every redraw
      this.grassNoise = makeCanvas(512, 512);
      const n = this.grassNoise.getContext('2d');
      for (let i = 0; i < 26000; i++) {
        const v = Math.random();
        n.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.05 + Math.random() * 0.06})` : `rgba(255,255,220,${0.03 + Math.random() * 0.04})`;
        n.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 3);
      }
    }

    drawPitch(g) {
      const c = this.pitchCanvas, ctx = c.getContext('2d');
      const W = c.width, H = c.height;
      const sx = W / (this.PX1 - this.PX0), sy = H / (this.PY1 - this.PY0);
      const X = (x) => (x - this.PX0) * sx, Y = (y) => (y - this.PY0) * sy;
      ctx.fillStyle = '#2d6a31'; ctx.fillRect(0, 0, W, H);
      // mowing stripes (5 m) across the whole surface
      for (let x = -10, i = 0; x < 130; x += 5, i++) {
        ctx.fillStyle = i % 2 ? '#3d8b3f' : '#347c37';
        ctx.fillRect(X(x), 0, 5 * sx + 1, H);
      }
      // subtle lengthwise cross-cut
      for (let y = -10, i = 0; y < 80; y += 10, i++) {
        if (i % 2) { ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(0, Y(y), W, 10 * sy); }
      }
      ctx.fillStyle = ctx.createPattern(this.grassNoise, 'repeat');
      ctx.fillRect(0, 0, W, H);
      // outside the field of play: slightly darker
      ctx.fillStyle = 'rgba(0,20,0,0.18)';
      ctx.fillRect(0, 0, W, Y(0)); ctx.fillRect(0, Y(F.W), W, H - Y(F.W));
      ctx.fillRect(0, Y(0), X(0), Y(F.W) - Y(0)); ctx.fillRect(X(F.L), Y(0), W - X(F.L), Y(F.W) - Y(0));
      // late-afternoon shadow of the main stand over the far side
      const sg = ctx.createLinearGradient(0, Y(-8), 0, Y(14));
      sg.addColorStop(0, 'rgba(0,10,30,0.42)'); sg.addColorStop(0.55, 'rgba(0,10,30,0.25)'); sg.addColorStop(1, 'rgba(0,10,30,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, Y(-8), W, Y(14) - Y(-8));
      // in-goals tinted with the colour of the team defending them
      for (const [x0, x1] of [[0, F.TRY_LO], [F.TRY_HI, F.L]]) {
        const owner = g.teams.findIndex((t) => (x0 === 0 ? t.dir > 0 : t.dir < 0));
        const k = kitOf(g, owner);
        ctx.globalAlpha = 0.34; ctx.fillStyle = k.main;
        ctx.fillRect(X(x0), Y(0), (x1 - x0) * sx, F.W * sy);
        ctx.globalAlpha = 1;
        // lettering
        ctx.save();
        ctx.translate(X((x0 + x1) / 2), Y(35));
        ctx.rotate(x0 === 0 ? -Math.PI / 2 : Math.PI / 2);
        ctx.scale(sy / sx, 1); // compensate for the non-uniform canvas scale
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 ${Math.round(6.4 * sx)}px ${DISPLAY}`;
        ctx.fillStyle = 'rgba(255,255,255,0.30)';
        ctx.fillText('TRY ZONE', 0, -2 * sx);
        ctx.font = `400 ${Math.round(3.2 * sx)}px ${DISPLAY}`;
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        const nm = (g.teamDefs[owner] && g.teamDefs[owner].name) || g.teams[owner].name;
        ctx.fillText(String(nm).toUpperCase(), 0, 3.2 * sx);
        ctx.restore();
      }
      // centre logo
      ctx.save();
      ctx.translate(X(F.MID), Y(35)); ctx.scale(1, sy / sx);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 0.5 * sx;
      ctx.beginPath(); ctx.arc(0, 0, 7 * sx, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `400 ${Math.round(7.5 * sx)}px ${DISPLAY}`;
      ctx.fillText('7s', 0, 0.4 * sx);
      ctx.restore();
      // markings
      ctx.strokeStyle = 'rgba(255,255,255,0.94)'; ctx.lineCap = 'butt';
      const lw = 0.13;
      const vline = (x, y0, y1, dash) => {
        ctx.lineWidth = lw * sx; ctx.setLineDash(dash ? [1 * sy, 1.3 * sy] : []);
        ctx.beginPath(); ctx.moveTo(X(x), Y(y0)); ctx.lineTo(X(x), Y(y1)); ctx.stroke();
      };
      const hline = (y, x0, x1, dash) => {
        ctx.lineWidth = lw * sy; ctx.setLineDash(dash ? [1 * sx, 1.3 * sx] : []);
        ctx.beginPath(); ctx.moveTo(X(x0), Y(y)); ctx.lineTo(X(x1), Y(y)); ctx.stroke();
      };
      hline(0, 0, F.L); hline(F.W, 0, F.L);
      vline(0, 0, F.W); vline(F.L, 0, F.W);
      vline(F.TRY_LO, 0, F.W); vline(F.TRY_HI, 0, F.W);
      vline(F.MID, 0, F.W);
      vline(F.TRY_LO + 22, 0, F.W); vline(F.TRY_HI - 22, 0, F.W);
      vline(F.MID - 10, 0, F.W, true); vline(F.MID + 10, 0, F.W, true);
      vline(F.TRY_LO + 5, 0, F.W, true); vline(F.TRY_HI - 5, 0, F.W, true);
      for (const y of [5, 15, F.W - 15, F.W - 5]) hline(y, F.TRY_LO, F.TRY_HI, true);
      ctx.setLineDash([]);
      // centre mark
      hline(35, F.MID - 0.5, F.MID + 0.5);
      // distance numbers painted near the touchlines (game-style readability)
      ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [x, t] of [[F.TRY_LO + 22, '22'], [F.TRY_HI - 22, '22'], [F.MID - 10, '10'], [F.MID + 10, '10']]) {
        for (const y of [9.5, F.W - 9.5]) {
          ctx.save(); ctx.translate(X(x), Y(y)); ctx.scale(1, sy / sx);
          ctx.font = `400 ${Math.round(3.4 * sx)}px ${DISPLAY}`; ctx.fillText(t, 0, 0); ctx.restore();
        }
      }
      this.pitchTex.needsUpdate = true;
    }

    buildPosts() {
      this.posts = [];
      const white = new THREE.MeshPhongMaterial({ color: 0xf6f6f2, shininess: 40 });
      const upr = new THREE.CylinderGeometry(0.09, 0.12, 13, 10);
      const bar = new THREE.CylinderGeometry(0.09, 0.09, 5.6, 10);
      const pad = new THREE.CylinderGeometry(0.42, 0.42, 2.1, 12);
      const flag = new THREE.PlaneGeometry(0.5, 0.35);
      for (const x of [F.TRY_LO, F.TRY_HI]) {
        const grp = new THREE.Group();
        const padMat = new THREE.MeshLambertMaterial({ color: 0xe8c33a });
        for (const y of [32.2, 37.8]) {
          const u = new THREE.Mesh(upr, white); u.position.set(x, 6.5, y); u.castShadow = true; grp.add(u);
          const p = new THREE.Mesh(pad, padMat); p.position.set(x, 1.05, y); p.castShadow = true; grp.add(p);
          const f = new THREE.Mesh(flag, new THREE.MeshLambertMaterial({ color: 0xffd34d, side: THREE.DoubleSide }));
          f.position.set(x + 0.25, 12.8, y); grp.add(f);
        }
        const b = new THREE.Mesh(bar, white); b.rotation.x = Math.PI / 2; b.position.set(x, 3, 35); b.castShadow = true; grp.add(b);
        this.scene.add(grp);
        this.posts.push({ x, padMat });
      }
    }

    buildStadium() {
      const S = this.scene;
      // ---- ad boards (LED style) ----
      const adTex = canvasTex(2048, 64, (ctx, w, h) => {
        const ads = [['SEVENS', '#0f2350', '#ffd34d'], ['TRY TIME', '#ffd34d', '#0f2350'], ['OVAL', '#e23b3b', '#ffffff'], ['RUGBY 7s', '#ffffff', '#0f2350'], ['3ÈME MI-TEMPS', '#13a35a', '#ffffff'], ['SIDESTEP', '#101014', '#7dff8a']];
        const seg = w / ads.length;
        ads.forEach(([t, bg, fg], i) => {
          ctx.fillStyle = bg; ctx.fillRect(i * seg, 0, seg, h);
          ctx.fillStyle = fg; ctx.font = `400 48px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(t, i * seg + seg / 2, h / 2 + 3);
        });
      });
      adTex.wrapS = THREE.RepeatWrapping;
      this.adTex = adTex;
      const adMat = new THREE.MeshBasicMaterial({ map: adTex });
      const backMat = new THREE.MeshLambertMaterial({ color: 0x1b1f28 });
      const board = (len, x, z, rotY) => {
        const geo = new THREE.BoxGeometry(len, 0.9, 0.12);
        const m = new THREE.Mesh(geo, [backMat, backMat, backMat, backMat, adMat, backMat]);
        m.position.set(x, 0.45, z); m.rotation.y = rotY;
        // scale the repeat so letters keep their aspect
        const uv = geo.attributes.uv;
        for (let i = 16; i < 20; i++) uv.setX(i, uv.getX(i) * len / 40);
        S.add(m);
        return m;
      };
      board(138, 60, -5.2, 0);
      board(138, 60, 75.2, Math.PI);
      board(80, -6, 35, Math.PI / 2);
      board(80, 126, 35, -Math.PI / 2);

      // ---- stands with an instanced crowd ----
      this.crowdU = { uT: { value: 0 }, uE: { value: 0.1 } };
      const hop = (mat) => {
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uT = this.crowdU.uT; sh.uniforms.uE = this.crowdU.uE;
          sh.vertexShader = 'uniform float uT;\nuniform float uE;\n' + sh.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.9;\ntransformed.y += max(0.0, sin(uT * 8.0 + ph)) * uE * 0.5;\n#endif');
        };
        return mat;
      };
      const bodyGeo = new THREE.BoxGeometry(0.5, 0.62, 0.36); bodyGeo.translate(0, 0.31, 0);
      const headGeo = new THREE.BoxGeometry(0.24, 0.26, 0.24); headGeo.translate(0, 0.78, 0);
      const bodyMat = hop(new THREE.MeshLambertMaterial({ color: 0xffffff }));
      const headMat = hop(new THREE.MeshLambertMaterial({ color: 0xffffff }));
      const seatMat = new THREE.MeshLambertMaterial({ color: 0x343b4a });
      const stepMat = new THREE.MeshLambertMaterial({ color: 0x4a5264 });
      const roofMat = new THREE.MeshLambertMaterial({ color: 0x1a1e27 });
      const shirts = ['#2f6fe0', '#d8343a', '#f2f2f2', '#ffd34d', '#1d1d24', '#5aa1ff', '#ff7a7a', '#8c8c99', '#13a35a', '#ffffff', '#c8102e', '#002f6c'];
      const col = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
      const stand = (cx, cz, rotY, len, rows, roof) => {
        const grp = new THREE.Group();
        grp.position.set(cx, 0, cz); grp.rotation.y = rotY;
        const run = 0.85, rise = 0.48, base = 1.3;
        // stepped terraces (one box per 2 rows keeps draw calls low)
        for (let r = 0; r < rows; r += 2) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(len, base + (r + 2) * rise, run * 2), r % 4 ? seatMat : stepMat);
          st.position.set(0, (base + (r + 2) * rise) / 2, -(r + 1) * run);
          grp.add(st);
        }
        // front wall
        const wall = new THREE.Mesh(new THREE.BoxGeometry(len, base + 0.2, 0.3), new THREE.MeshLambertMaterial({ color: 0x0f2350 }));
        wall.position.set(0, (base + 0.2) / 2, 0.2); grp.add(wall);
        // crowd
        const spots = [];
        for (let r = 0; r < rows; r++) {
          for (let x = -len / 2 + 0.5; x < len / 2 - 0.4; x += 0.72) {
            if (Math.abs(((x + len / 2) % 14) - 7) < 0.6) continue; // aisles
            if (Math.random() < 0.1) continue; // empty seats
            spots.push([x + (Math.random() - 0.5) * 0.15, base + r * rise + 0.02, -(r + 0.5) * run + (Math.random() - 0.5) * 0.1]);
          }
        }
        const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, spots.length);
        const heads = new THREE.InstancedMesh(headGeo, headMat, spots.length);
        spots.forEach((s, i) => {
          const k = 0.88 + Math.random() * 0.22;
          m4.compose(pos.set(s[0], s[1], s[2]), q, sc.set(k, k, k));
          bodies.setMatrixAt(i, m4); heads.setMatrixAt(i, m4);
          bodies.setColorAt(i, col.setStyle(shirts[(Math.random() * shirts.length) | 0]));
          heads.setColorAt(i, col.setStyle(SKIN[(Math.random() * SKIN.length) | 0]));
        });
        grp.add(bodies, heads);
        if (roof) {
          const depth = rows * run + 4, top = base + rows * rise + 7;
          const rf = new THREE.Mesh(new THREE.BoxGeometry(len + 4, 0.6, depth), roofMat);
          rf.position.set(0, top, -depth / 2 + 2); rf.rotation.x = -0.06; grp.add(rf);
          // fascia with stadium name
          const fas = new THREE.Mesh(new THREE.BoxGeometry(len + 4, 1.6, 0.3), [roofMat, roofMat, roofMat, roofMat, new THREE.MeshBasicMaterial({ map: this.fasciaTex(len + 4) }), roofMat]);
          fas.position.set(0, top - 0.3, 2.2); grp.add(fas);
          for (let x = -len / 2; x <= len / 2; x += len / 6) {
            const col2 = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, top, 6), roofMat);
            col2.position.set(x, top / 2, -rows * run - 1); grp.add(col2);
          }
        } else {
          // back wall to close the terrace
          const bw = new THREE.Mesh(new THREE.BoxGeometry(len, base + rows * rise + 2.5, 0.6), roofMat);
          bw.position.set(0, (base + rows * rise + 2.5) / 2, -rows * run - 0.3); grp.add(bw);
        }
        S.add(grp);
      };
      stand(60, -8, 0, 150, 22, true); // far (main) stand with roof
      stand(60, 78, Math.PI, 150, 10, false); // near stand, low so the gantry camera sees over it
      stand(-12, 35, Math.PI / 2, 92, 14, false);
      stand(132, 35, -Math.PI / 2, 92, 14, false);

      // floodlight towers
      const pole = new THREE.CylinderGeometry(0.5, 0.8, 42, 8);
      const lampGeo = new THREE.BoxGeometry(7, 3.2, 0.6);
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xfffbe8 });
      const glowTex = this.radialTex('rgba(255,250,220,1)', 'rgba(255,250,220,0)');
      for (const [x, z] of [[-24, -36], [144, -36], [-24, 106], [144, 106]]) {
        const p = new THREE.Mesh(pole, roofMat); p.position.set(x, 21, z); S.add(p);
        const l = new THREE.Mesh(lampGeo, lampMat); l.position.set(x, 43, z); l.lookAt(60, 0, 35); S.add(l);
        const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff6d0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        gl.position.set(x, 43, z); gl.scale.set(22, 22, 1); S.add(gl);
        (this.floodGlows = this.floodGlows || []).push(gl);
      }
    }

    fasciaTex(len) {
      return canvasTex(2048, 64, (ctx, w, h) => {
        ctx.fillStyle = '#0f2350'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffd34d'; ctx.fillRect(0, h - 6, w, 6);
        ctx.fillStyle = '#ffffff'; ctx.font = `400 46px ${DISPLAY}`; ctx.textBaseline = 'middle';
        const txt = 'RUGBY SEVENS ARENA    ★    ';
        ctx.textAlign = 'left';
        let x = 20; const tw = ctx.measureText(txt).width;
        while (x < w) { ctx.fillText(txt, x, h / 2); x += tw; }
      });
    }

    radialTex(inner, outer) {
      return canvasTex(128, 128, (ctx, w) => {
        const gr = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        gr.addColorStop(0, inner); gr.addColorStop(1, outer);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, w);
      });
    }

    // ---------- players ----------
    buildPlayers() {
      const cyl = (rt, rb, h, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
      const G = {
        // sculpted torso: waist → chest → broad shoulders → neck line (lathe keeps cylinder-style UVs)
        torso: (() => {
          const pts = [[0.19, -0.3], [0.2, -0.18], [0.235, -0.02], [0.27, 0.13], [0.285, 0.22], [0.27, 0.27], [0.2, 0.31], [0.11, 0.33]].map(([r, y]) => new THREE.Vector2(r, y));
          const g = new THREE.LatheGeometry(pts, 20); g.scale(0.66, 1, 1); g.computeVertexNormals(); return g;
        })(),
        band: (() => { const g = cyl(0.236, 0.226, 0.09, 12); g.scale(0.7, 1, 1.02); return g; })(),
        collar: (() => { const g = cyl(0.1, 0.14, 0.06, 10); return g; })(),
        shoulder: new THREE.SphereGeometry(0.112, 14, 10),
        pelvis: (() => { const g = cyl(0.2, 0.215, 0.24, 10); g.scale(0.72, 1, 1); return g; })(),
        shortLeg: cyl(0.1, 0.092, 0.17),
        thigh: cyl(0.088, 0.066, 0.42, 12),
        sock: (() => { const g = cyl(0.064, 0.046, 0.42, 12); return g; })(),
        boot: (() => { const g = new THREE.SphereGeometry(0.1, 12, 8); g.scale(1.35, 0.45, 0.62); return g; })(),
        upper: cyl(0.074, 0.058, 0.3, 12),
        fore: cyl(0.056, 0.044, 0.27, 12),
        hand: new THREE.SphereGeometry(0.055, 10, 8),
        neck: cyl(0.062, 0.07, 0.12, 8),
        head: (() => { const g = new THREE.SphereGeometry(0.13, 14, 10); g.scale(0.95, 1.1, 0.92); return g; })(),
        hair: (() => { const g = new THREE.SphereGeometry(0.137, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42); g.scale(1, 1.08, 0.95); return g; })(),
        blob: new THREE.CircleGeometry(0.62, 20).rotateX(-Math.PI / 2),
        cap: (() => { const g = new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62); g.scale(1, 1.06, 0.98); return g; })(),
        afro: (() => { const g = new THREE.SphereGeometry(0.165, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55); g.scale(1, 0.95, 1); return g; })(),
        bun: new THREE.SphereGeometry(0.06, 8, 6),
        backNum: new THREE.PlaneGeometry(0.26, 0.26),
      };
      this.PG = G;
      this.blobTex = this.radialTex('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
      this.bootMat = new THREE.MeshLambertMaterial({ color: 0x15151a });
      this.rigs = [];
      for (let i = 0; i < 14; i++) this.rigs.push(this.buildRig(G));
    }

    buildRig(G) {
      const mats = {
        shirt: new THREE.MeshLambertMaterial({ color: 0x2f6fe0 }),
        stripe: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        shorts: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        socks: new THREE.MeshLambertMaterial({ color: 0x2f6fe0 }),
        skin: new THREE.MeshLambertMaterial({ color: 0xf1c9a5 }),
        hair: new THREE.MeshLambertMaterial({ color: 0x2a1a10 }),
      };
      const mesh = (geo, mat, shadow, parent, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
        if (shadow) m.castShadow = true;
        parent.add(m); return m;
      };
      const rootG = new THREE.Group();
      const pose = new THREE.Group(); rootG.add(pose);
      const hips = new THREE.Group(); hips.position.y = 0.95; pose.add(hips);
      mesh(G.pelvis, mats.shorts, true, hips, 0, -0.05, 0);
      const torso = new THREE.Group(); hips.add(torso);
      const chest = new THREE.Group(); torso.add(chest);
      mesh(G.torso, mats.shirt, true, chest, 0, 0.36, 0);
      const band = mesh(G.band, mats.stripe, false, chest, 0, 0.36, 0);
      mesh(G.collar, mats.stripe, false, chest, 0, 0.68, 0);
      mesh(G.neck, mats.skin, false, chest, 0, 0.72, 0);
      const head = new THREE.Group(); head.position.y = 0.86; chest.add(head);
      mesh(G.head, mats.skin, true, head);
      const hair = mesh(G.hair, mats.hair, false, head, -0.012, 0.012, 0); hair.rotation.z = 0.25;
      const afro = mesh(G.afro, mats.hair, false, head, -0.015, 0.02, 0); afro.rotation.z = 0.2;
      const bun = mesh(G.bun, mats.hair, false, head, -0.12, 0.08, 0);
      mats.cap = new THREE.MeshLambertMaterial({ color: 0x111111 });
      const cap = mesh(G.cap, mats.cap, false, head, -0.008, 0.0, 0); cap.rotation.z = 0.32;
      // shirt number on the back
      mats.backNum = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
      const backNum = mesh(G.backNum, mats.backNum, false, chest, -0.18, 0.42, 0); backNum.rotation.y = -Math.PI / 2;
      const arms = [], legs = [];
      for (const s of [-1, 1]) {
        mesh(G.shoulder, mats.shirt, false, chest, 0, 0.6, s * 0.245);
        const sh = new THREE.Group(); sh.position.set(0, 0.6, s * 0.27); sh.rotation.x = s * 0.12; chest.add(sh);
        mesh(G.upper, mats.shirt, true, sh, 0, -0.15, 0);
        const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
        mesh(G.fore, mats.skin, false, el, 0, -0.135, 0);
        mesh(G.hand, mats.skin, false, el, 0, -0.29, 0);
        arms.push({ sh, el });
        const hp = new THREE.Group(); hp.position.set(0, -0.07, s * 0.11); hips.add(hp);
        mesh(G.shortLeg, mats.shorts, false, hp, 0, -0.07, 0);
        mesh(G.thigh, mats.skin, true, hp, 0, -0.21, 0);
        const kn = new THREE.Group(); kn.position.y = -0.42; hp.add(kn);
        mesh(G.sock, mats.socks, true, kn, 0, -0.21, 0);
        mesh(G.boot, this.bootMat, false, kn, 0.05, -0.45, 0);
        legs.push({ hp, kn });
      }
      const anchor = new THREE.Object3D(); anchor.position.set(0.3, 0.3, 0.0); chest.add(anchor);
      rootG.scale.setScalar(PS);
      this.scene.add(rootG);
      const blob = new THREE.Mesh(G.blob, new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }));
      blob.position.y = 0.015; blob.renderOrder = 1;
      this.scene.add(blob);
      const num = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
      num.scale.set(0.62, 0.62, 1); num.renderOrder = 20;
      this.scene.add(num);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
      tag.renderOrder = 21; tag.visible = false;
      this.scene.add(tag);
      return { root: rootG, pose, hips, torso, chest, head, arms, legs, anchor, mats, blob, num, tag, hairStyles: { hair, afro, bun, cap }, band, heading: 0, fall: 0, crouch: 0, kick: 0, lean: 0, numKey: '', tagKey: '' };
    }

    shirtTex(kit, pat) {
      this.shirtCache = this.shirtCache || {};
      const key = `${kit.main}|${kit.stripe}|${pat}`;
      if (!this.shirtCache[key]) {
        // cylinder UVs: u wraps around the body (front at u=0.25), v runs bottom→top
        this.shirtCache[key] = canvasTex(256, 256, (ctx, w, h) => {
          ctx.fillStyle = kit.main; ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = kit.stripe;
          if (pat === 'hoops') for (let i = 0; i < 5; i++) ctx.fillRect(0, i * h / 5 + h / 10, w, h / 10);
          else if (pat === 'chevron') for (const cx of [w * 0.25, w * 0.75]) { ctx.beginPath(); ctx.moveTo(cx - w * 0.24, 0); ctx.lineTo(cx, h * 0.42); ctx.lineTo(cx + w * 0.24, 0); ctx.lineTo(cx + w * 0.17, 0); ctx.lineTo(cx, h * 0.3); ctx.lineTo(cx - w * 0.17, 0); ctx.fill(); }
          else if (pat === 'yoke') { ctx.fillRect(0, 0, w, h * 0.26); ctx.fillStyle = kit.main; for (let i = 0; i < 2; i++) ctx.fillRect(0, h * 0.26 + i * 6, w, 3); }
          else if (pat === 'sash') { ctx.save(); ctx.translate(w * 0.25, h / 2); ctx.rotate(-0.7); ctx.fillRect(-w, -h * 0.07, w * 2, h * 0.14); ctx.restore(); }
          else if (pat === 'panels') { ctx.fillRect(0, 0, w * 0.06, h); ctx.fillRect(w * 0.44, 0, w * 0.12, h); ctx.fillRect(w * 0.94, 0, w * 0.06, h); }
          // collar trim and a little fabric shading
          ctx.fillStyle = kit.stripe; ctx.fillRect(0, 0, w, 7);
          const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
        });
      }
      return this.shirtCache[key];
    }

    backNumTex(n, kit) {
      this.backCache = this.backCache || {};
      const key = `${n}|${kit.main}|${kit.text}|${this.fontGen}`;
      if (!this.backCache[key]) {
        this.backCache[key] = canvasTex(128, 128, (ctx, w) => {
          ctx.fillStyle = luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff';
          ctx.font = `400 120px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(n), w / 2, w / 2 + 8);
        });
      }
      return this.backCache[key];
    }

    numberTex(n, kit) {
      this.numCache = this.numCache || {};
      const key = `${n}|${kit.main}|${kit.text}|${this.fontGen}`;
      if (!this.numCache[key]) {
        this.numCache[key] = canvasTex(128, 128, (ctx, w) => {
          ctx.beginPath(); ctx.arc(w / 2, w / 2, w / 2 - 8, 0, Math.PI * 2);
          ctx.fillStyle = kit.main; ctx.fill();
          ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();
          ctx.fillStyle = luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff';
          ctx.font = `400 74px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(n), w / 2, w / 2 + 5);
        });
      }
      return this.numCache[key];
    }

    tagTex(text, kit, gold) {
      this.tagCache = this.tagCache || {};
      const key = `${text}|${kit.main}|${gold}|${this.fontGen}`;
      if (!this.tagCache[key]) {
        const c = makeCanvas(512, 112), ctx = c.getContext('2d');
        ctx.font = `400 76px ${DISPLAY}`;
        const tw = Math.min(440, ctx.measureText(text).width);
        const W = tw + 70, x0 = (512 - W) / 2;
        ctx.fillStyle = 'rgba(8,12,24,0.88)'; slant(ctx, x0, 14, W, 74, 10); ctx.fill();
        ctx.fillStyle = kit.main; slant(ctx, x0, 14, 16, 74, 10); ctx.fill();
        if (gold) { ctx.fillStyle = GOLD; ctx.fillRect(x0 + 10, 84, W - 18, 6); }
        ctx.fillStyle = gold ? GOLD : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 256 + 8, 54, 440);
        const t = new THREE.CanvasTexture(c);
        t.userData = { aspect: 512 / 112 };
        this.tagCache[key] = t;
      }
      return this.tagCache[key];
    }

    applyKits(g) {
      for (const p of g.players) {
        const r = this.rigs[p.id], k = kitOf(g, p.team);
        // jersey pattern texture (hoops, chevron, yoke…) per team; the plain chest band only for 'band'
        const pat = patternOf(g.teamDefs[p.team]);
        r.mats.shirt.map = this.shirtTex(k, pat); r.mats.shirt.color.set(0xffffff); r.mats.shirt.needsUpdate = true;
        r.band.visible = pat === 'band';
        r.mats.stripe.color.setStyle(k.stripe);
        r.mats.shorts.color.setStyle(k.shorts);
        r.mats.socks.color.setStyle(k.socks);
        // a stable look per player, seeded by name: skin, hair style/colour, scrum cap for some forwards
        const hsh = hashStr(p.name || String(p.id));
        r.mats.skin.color.setStyle(SKIN_ALL[hsh % SKIN_ALL.length]);
        const dark = (hsh % SKIN_ALL.length) >= 5;
        r.mats.hair.color.setStyle(dark ? '#141010' : HAIR_ALL[(hsh >> 3) % HAIR_ALL.length]);
        const fwd = ['PR', 'HK', 'LK', 'FL', 'N8'].includes(p.pos);
        const style = fwd && (hsh >> 5) % 4 === 0 ? 'cap' : dark && (hsh >> 7) % 3 === 0 ? 'afro' : (hsh >> 9) % 7 === 0 ? 'bun' : (hsh >> 11) % 6 === 0 ? 'bald' : 'hair';
        const hs = r.hairStyles;
        hs.hair.visible = style === 'hair' || style === 'bun'; hs.afro.visible = style === 'afro'; hs.bun.visible = style === 'bun'; hs.cap.visible = style === 'cap';
        r.mats.cap.color.setStyle(k.stripe);
        r.mats.backNum.map = this.backNumTex(p.num, k); r.mats.backNum.needsUpdate = true;
        // build: forwards bulkier, locks taller
        const bulk = clamp(0.92 + ((p.str || 1) - 1) * 0.7, 0.9, 1.14);
        r.chest.scale.set(bulk, 1, bulk);
        r.root.scale.setScalar(PS * (p.pos === 'LK' ? 1.06 : p.pos === 'SH' ? 0.95 : 1));
        r.numKey = ''; r.tagKey = '';
      }
      for (const post of this.posts) {
        const owner = g.teams.findIndex((t) => (post.x === F.TRY_LO ? t.dir > 0 : t.dir < 0));
        post.padMat.color.setStyle(kitOf(g, owner).main);
      }
    }

    // ---------- ball ----------
    buildBall() {
      const tex = canvasTex(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#f4f0e4'; ctx.fillRect(0, 0, w, h);
        // panel seams
        ctx.strokeStyle = 'rgba(120,100,70,0.5)'; ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo((i * w) / 4, 0); ctx.lineTo((i * w) / 4, h); ctx.stroke(); }
        // two coloured bands near the tips
        ctx.fillStyle = '#1d4fd6'; ctx.fillRect(0, h * 0.2, w, h * 0.07); ctx.fillRect(0, h * 0.73, w, h * 0.07);
        ctx.fillStyle = '#ffd34d'; ctx.fillRect(0, h * 0.27, w, h * 0.025); ctx.fillRect(0, h * 0.705, w, h * 0.025);
        // laces
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#8a7a5a'; ctx.lineWidth = 2;
        for (let i = 0; i < 6; i++) { const y = h * (0.37 + i * 0.05); ctx.fillRect(w * 0.23, y, w * 0.05, h * 0.018); }
        ctx.fillStyle = '#10204a'; ctx.font = '700 16px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('SEVENS', w * 0.75, h * 0.53);
      });
      const geo = new THREE.SphereGeometry(1, 20, 14);
      geo.rotateZ(-Math.PI / 2); // poles along x = long axis
      geo.scale(0.15 * BS, 0.095 * BS, 0.095 * BS);
      this.ballMesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ map: tex, shininess: 30 }));
      this.ballMesh.castShadow = true;
      this.scene.add(this.ballMesh);
      this.ballBlob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }));
      this.ballBlob.position.y = 0.02; this.ballBlob.renderOrder = 1;
      this.scene.add(this.ballBlob);
      this.ballQ = new THREE.Quaternion();
      this.ballE = new THREE.Euler(0, 0, 0, 'YZX');
    }

    // ---------- markers (control ring, pass target, kick arc, offside, try zone) ----------
    buildMarkers() {
      const S = this.scene;
      const basic = (o) => new THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthWrite: false, side: THREE.DoubleSide }, o));
      const flat = (geo) => geo.rotateX(-Math.PI / 2);
      // controlled player: glow + ring + chevron
      this.ctrlGlow = new THREE.Mesh(flat(new THREE.CircleGeometry(1.7, 32)), basic({ map: this.radialTex('rgba(255,225,77,0.85)', 'rgba(255,225,77,0)'), blending: THREE.AdditiveBlending }));
      this.ctrlRing = new THREE.Mesh(flat(new THREE.RingGeometry(0.9, 1.12, 48)), basic({ color: 0xffe14d }));
      this.ctrlArrow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.55, 4), new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false, transparent: true }));
      this.ctrlArrow.rotation.x = Math.PI;
      for (const m of [this.ctrlGlow, this.ctrlRing]) { m.renderOrder = 3; S.add(m); }
      this.ctrlArrow.renderOrder = 22; S.add(this.ctrlArrow);
      // pass target
      this.passRing = new THREE.Mesh(flat(new THREE.RingGeometry(0.75, 0.95, 40)), basic({ color: 0x8fd0ff }));
      this.passRing.renderOrder = 3; S.add(this.passRing);
      const chevron = canvasTex(128, 64, (ctx, w, h) => {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(w * 0.35, h * 0.18); ctx.lineTo(w * 0.62, h / 2); ctx.lineTo(w * 0.35, h * 0.82); ctx.stroke();
      });
      chevron.wrapS = THREE.RepeatWrapping;
      this.passStrip = this.makeStrip(chevron, 0.9, 0x8fd0ff);
      // kick aim: dotted arc + landing ring
      const dot = this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      this.arcN = 30;
      const ag = new THREE.BufferGeometry();
      ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.arcN * 3), 3));
      this.kickArc = new THREE.Points(ag, new THREE.PointsMaterial({ size: 1.0, map: dot, color: 0xffd34d, transparent: true, depthWrite: false, sizeAttenuation: true }));
      this.kickArc.frustumCulled = false; this.kickArc.renderOrder = 4;
      S.add(this.kickArc);
      this.landRing = new THREE.Mesh(flat(new THREE.RingGeometry(1.2, 1.45, 48)), basic({ color: 0xffd34d }));
      this.landFill = new THREE.Mesh(flat(new THREE.CircleGeometry(1.2, 40)), basic({ color: 0xffd34d, opacity: 0.18 }));
      for (const m of [this.landRing, this.landFill]) { m.renderOrder = 3; S.add(m); }
      // ruck disc + offside line + curtain
      this.ruckDisc = new THREE.Mesh(flat(new THREE.CircleGeometry(2.3, 32)), basic({ color: 0xffffff, opacity: 0.12 }));
      this.ruckDisc.renderOrder = 2; S.add(this.ruckDisc);
      const dash = canvasTex(64, 16, (ctx, w, h) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w * 0.6, h); });
      dash.wrapS = THREE.RepeatWrapping;
      this.offStrip = this.makeStrip(dash, 0.22, 0xff5a5f);
      const curtainTex = canvasTex(4, 64, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.75)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      });
      this.offCurtain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.4).translate(0, 0.7, 0), basic({ map: curtainTex, color: 0xff5a5f, blending: THREE.AdditiveBlending, opacity: 0.6 }));
      this.offCurtain.rotation.y = Math.PI / 2; this.offCurtain.renderOrder = 5;
      S.add(this.offCurtain);
      this.offLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex('OFFSIDE LINE', '#ff5a5f'), transparent: true, depthTest: false }));
      this.offLabel.scale.set(4.4, 1.1, 1); this.offLabel.renderOrder = 23;
      S.add(this.offLabel);
      // try zone highlight for the human's target in-goal + try-line curtain
      const tz = canvasTex(256, 64, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0.05)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      });
      this.tryZone = new THREE.Mesh(flat(new THREE.PlaneGeometry(10, 70)), basic({ map: tz, color: 0xffd34d, blending: THREE.AdditiveBlending, opacity: 0.2 }));
      this.tryZone.position.y = 0.025; this.tryZone.renderOrder = 2;
      S.add(this.tryZone);
      this.tryCurtain = new THREE.Mesh(new THREE.PlaneGeometry(70, 2.2).translate(0, 1.1, 0), basic({ map: curtainTex, color: 0xffd34d, blending: THREE.AdditiveBlending, opacity: 0 }));
      this.tryCurtain.rotation.y = Math.PI / 2; this.tryCurtain.position.z = 35; this.tryCurtain.renderOrder = 5;
      S.add(this.tryCurtain);
      // conversion aim line
      this.convStrip = this.makeStrip(dash, 0.18, 0xffffff);
    }

    makeStrip(tex, width, color) {
      const t = tex.clone(); t.needsUpdate = true; t.wrapS = THREE.RepeatWrapping;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, width).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, color, transparent: true, depthWrite: false }));
      m.renderOrder = 4; m.visible = false;
      this.scene.add(m);
      return m;
    }
    setStrip(m, x0, y0, x1, y1, period, flow) {
      const dx = x1 - x0, dy = y1 - y0, L = Math.max(0.01, Math.hypot(dx, dy));
      m.position.set((x0 + x1) / 2, 0.05, (y0 + y1) / 2);
      m.rotation.y = Math.atan2(-dy, dx);
      m.scale.x = L;
      m.material.map.repeat.x = L / period;
      m.material.map.offset.x = flow ? -this.time * flow : 0;
      m.visible = true;
    }

    labelTex(text, color) {
      return canvasTex(512, 128, (ctx) => {
        ctx.font = `400 84px ${DISPLAY}`;
        const tw = ctx.measureText(text).width + 60;
        ctx.fillStyle = 'rgba(8,12,24,0.8)'; rr(ctx, 256 - tw / 2, 16, tw, 96, 20); ctx.fill();
        ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 256, 68);
      });
    }

    buildParticles() {
      this.PMAX = 400;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.PMAX * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.PMAX * 3), 3));
      geo.setDrawRange(0, 0);
      this.partPts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.28, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0.0)'), transparent: true, depthWrite: false }));
      this.partPts.frustumCulled = false;
      this.scene.add(this.partPts);
      this._pc = new THREE.Color();
      // ball trail: additive points that fade out behind a pass or kick
      this.TRAIL = 26;
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.TRAIL * 3), 3));
      tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.TRAIL * 3), 3));
      this.trailPts = new THREE.Points(tg, new THREE.PointsMaterial({ size: 0.34, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.trailPts.frustumCulled = false;
      this.scene.add(this.trailPts);
      this.trail = [];
      // fireworks: shells launched from behind the dead-ball line after a try
      this.FMAX = 900;
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.FMAX * 3), 3));
      fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.FMAX * 3), 3));
      this.fwPts = new THREE.Points(fg, new THREE.PointsMaterial({ size: 1.1, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      this.fwPts.frustumCulled = false;
      this.scene.add(this.fwPts);
      this.shells = []; this.sparks = [];
    }

    // try celebration: a volley of fireworks in the scoring team's colours behind the try line
    celebrate(x, colors) {
      const end = x > 60 ? 124 : -4;
      for (let i = 0; i < 7; i++) {
        this.shells.push({ x: end + (Math.random() - 0.5) * 6, y: 8 + i * 9 + Math.random() * 3, z: 2, vx: (60 - end) * 0.04, vy: (Math.random() - 0.5) * 2, vz: 20 + Math.random() * 6,
          delay: i * 0.18 + Math.random() * 0.25, color: colors[i % colors.length] });
      }
    }
    updateFireworks(dt) {
      for (const s of this.shells) {
        if ((s.delay -= dt) > 0) continue;
        s.vz -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        this.sparks.push({ x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: -1, life: 0.25, max: 0.25, c: [1, 0.85, 0.6] });
        if (s.vz < 3) {
          s.dead = true;
          this._pc.setStyle(s.color);
          const c = [Math.min(1, this._pc.r + 0.25), Math.min(1, this._pc.g + 0.25), Math.min(1, this._pc.b + 0.25)];
          for (let i = 0; i < 70; i++) {
            const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, sp = 7 + Math.random() * 4, r = Math.sqrt(1 - u * u);
            this.sparks.push({ x: s.x, y: s.y, z: s.z, vx: r * Math.cos(a) * sp, vy: r * Math.sin(a) * sp, vz: u * sp, life: 1.3 + Math.random() * 0.5, max: 1.8, c });
          }
        }
      }
      this.shells = this.shells.filter((s) => !s.dead);
      this.sparks = this.sparks.filter((p) => (p.life -= dt) > 0);
      if (this.sparks.length > this.FMAX) this.sparks.splice(0, this.sparks.length - this.FMAX);
      const P = this.fwPts.geometry.attributes.position, C = this.fwPts.geometry.attributes.color;
      this.sparks.forEach((p, i) => {
        p.vz -= 3.5 * dt; const f = Math.exp(-1.6 * dt); p.vx *= f; p.vy *= f; p.vz *= f;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const k = Math.min(1, p.life / p.max * 1.4);
        P.array[i * 3] = p.x; P.array[i * 3 + 1] = p.z; P.array[i * 3 + 2] = p.y;
        C.array[i * 3] = p.c[0] * k; C.array[i * 3 + 1] = p.c[1] * k; C.array[i * 3 + 2] = p.c[2] * k;
      });
      P.needsUpdate = true; C.needsUpdate = true;
      this.fwPts.geometry.setDrawRange(0, this.sparks.length);
    }

    updateTrail(g, pos) {
      const b = g.ball, flying = b.state === 'air' || (b.state === 'anim');
      if (flying) { this.trail.push([pos.x, pos.y, pos.z]); if (this.trail.length > this.TRAIL) this.trail.shift(); }
      else if (this.trail.length) this.trail.shift();
      const P = this.trailPts.geometry.attributes.position, C = this.trailPts.geometry.attributes.color, n = this.trail.length;
      const warm = b.kicked || b.state === 'anim';
      for (let i = 0; i < n; i++) {
        const t = this.trail[i], k = (i + 1) / n * 0.55;
        P.array[i * 3] = t[0]; P.array[i * 3 + 1] = t[1]; P.array[i * 3 + 2] = t[2];
        C.array[i * 3] = k; C.array[i * 3 + 1] = k * (warm ? 0.85 : 0.95); C.array[i * 3 + 2] = k * (warm ? 0.55 : 1);
      }
      P.needsUpdate = true; C.needsUpdate = true;
      this.trailPts.geometry.setDrawRange(0, n);
    }

    // ================= public API (same as 2D Renderer) =================
    popup(text, team, big) {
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

    banner(text, color) { this.bannerState = { text, color, t: 0 }; }

    draw(g, dt, ui) {
      this.lead = ui && ui.lead > 0 ? Math.min(ui.lead, 1 / 60) : 0;
      this.time += dt;
      const base = g.__base || g;
      if (base !== this.game) {
        this.game = base; this.applyKits(g); this.snap = true; this.pitchKey = '';
        // each fixture gets its own light: day, dusk or floodlit night (stable for a pairing)
        const h = hashStr(`${g.teamDefs[0].id}|${g.teamDefs[1].id}`);
        this.setTimeOfDay(this.menuMode ? 'dusk' : this.forceTod || ['day', 'dusk', 'night'][h % 3]);
      }
      const key = `${g.teamDefs[0].id}|${g.teamDefs[1].id}|${g.teams[0].dir}|${kitOf(g, 0).main}|${kitOf(g, 1).main}|${this.fontGen}`;
      if (key !== this.pitchKey) { this.pitchKey = key; this.drawPitch(g); this.applyKits(g); }
      this.updateCamera(g, dt);
      this.updatePlayers(g, dt);
      this.updateBall(g, dt);
      this.updateMarkers(g, dt);
      this.updateParticles(dt);
      this.updateFireworks(dt);
      this.crowdU.uT.value = this.time;
      const ex = g.state === 'try' ? 1 : g.state === 'conversion' && g.conv && g.conv.phase === 'done' && g.conv.result ? 0.8 : 0.07;
      this.crowdU.uE.value += (ex - this.crowdU.uE.value) * Math.min(1, dt * 3);
      this.adTex.offset.x = (this.time * 0.02) % 1;
      this.gl.render(this.scene, this.camera);
      this.drawOverlay(g, dt, ui);
    }

    // ================= per-frame updates =================
    updateCamera(g, dt) {
      const b = g.ball;
      let tx = b.x, ty = b.y;
      if (b.state === 'air') { const w = b.kicked ? 0.3 : 0.4; tx = b.x * (1 - w) + b.tx * w; ty = b.y * (1 - w) + b.ty * w; }
      if (b.carrier) tx += g.dir(g.possessionTeam()) * 5;
      if (g.state === 'ruck' && g.ruck) { tx = g.ruck.x + g.dir(g.ruck.team) * 4; ty = g.ruck.y; }
      if (this.snap) { this.cam.x = tx; this.cam.y = ty; }
      const k = 1 - Math.exp(-dt * 3);
      this.cam.x += (tx - this.cam.x) * k;
      this.cam.y += (ty - this.cam.y) * k;
      const zt = this.menuMode ? 0.82 : this.replayCam ? 1.75 : g.state === 'try' ? 1.32 : 1;
      this.cam.zoom += (zt - this.cam.zoom) * (1 - Math.exp(-dt * 1.6));
      this.shake = Math.max(0, this.shake - dt * 3);

      const portrait = this.w < this.h;
      const width = this.viewWidth();
      const D = width / (2 * Math.tan(20.5 * DEG));
      const halfW = width / 2;
      let cx = clamp(this.cam.x, -4 + halfW * 0.85, 124 - halfW * 0.85);
      if (halfW * 2 > 130) cx = 60;
      const cy = clamp(this.cam.y * 0.8 + 35 * 0.2, 6, 64) + (portrait ? 5 : 0); // portrait: keep play above the touch controls
      const preset = this.menuMode || this.replayCam ? null : this.camMode;
      const el = (portrait ? 40 : this.menuMode ? 30 : this.replayCam ? 17 : preset === 'close' ? 27 : preset === 'high' ? 48 : 35) * DEG;
      const look = this._v.set(cx, 0.6, cy);
      const pos = this._v2.set(cx, Math.sin(el) * D, cy + Math.cos(el) * D);
      // portrait (phones): camera behind our own try line, so we attack up the screen
      this.rotated = portrait && !this.menuMode && !this.replayCam ? (g.autopilot ? 1 : g.dir(0)) : 0;
      if (this.rotated) {
        const ad = this.rotated;
        const px = clamp(this.cam.x, 4, 116), py = clamp(this.cam.y, 10, 60);
        look.set(px + ad * 7, 0.6, py);
        pos.set(px + ad * 7 - ad * Math.cos(el) * D, Math.sin(el) * D, py);
      }
      if (this.replayCam) {
        // replay: low, tight, slowly orbiting broadcast angle
        const a = Math.sin(this.time * 0.35) * 0.55 + this.replayCam.side * 0.5;
        look.set(this.cam.x, 0.9, this.cam.y);
        pos.set(this.cam.x + Math.sin(a) * D, Math.sin(el) * D, this.cam.y + Math.cos(a) * D);
      }
      let fovK = 1;
      // conversion: kicking-tee camera behind the kicker, looking at the posts
      if (g.state === 'conversion' && g.conv && !this.menuMode) {
        const cv = g.conv, d = g.dir(cv.team);
        const side = clamp((cv.y - 35) * 0.25, -6, 6);
        pos.set(cv.x - d * 8.5, 2.5, cv.y + side * 0.4 + 1.2);
        look.set(cv.gx, 5.2, 35 + (cv.y - 35) * 0.1);
        if (cv.phase !== 'aim') { look.set(lerp(look.x, g.ball.x, 0.35), lerp(5.2, g.ball.z, 0.35), lerp(look.z, g.ball.y, 0.35)); }
        fovK = clamp(48 / this.baseFov, 0.6, 2.2);
      }
      this.fovK = lerp(this.fovK || 1, fovK, this.snap ? 1 : 1 - Math.exp(-dt * 3));
      if (Math.abs(this.camera.fov - this.baseFov * this.fovK) > 0.01) { this.camera.fov = this.baseFov * this.fovK; this.camera.updateProjectionMatrix(); }
      const kk = this.snap ? 1 : 1 - Math.exp(-dt * (g.state === 'conversion' ? 3 : 7));
      this.camPos.lerp(pos, kk); this.camLook.lerp(look, kk);
      this.snap = false;
      const c = this.camera;
      c.position.copy(this.camPos);
      if (this.shake > 0) c.position.add(this._v2.set((Math.random() - 0.5) * this.shake * 0.5, (Math.random() - 0.5) * this.shake * 0.4, 0));
      c.lookAt(this.camLook);
      // keep the shadow frustum centred on what we see
      this.sun.target.position.set(this.camLook.x, 0, this.camLook.z);
      this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
    }

    updatePlayers(g, dt) {
      const b = g.ball, h = g.controlled, human = h && !g.autopilot;
      const showLabels = !this.menuMode && g.state !== 'halftime' && g.state !== 'fulltime';
      const kr = 1 - Math.exp(-dt * 10);
      for (const p of g.players) {
        const r = this.rigs[p.id];
        const ld = p.down > 0 ? 0 : this.lead;
        r.root.position.set(p.x + p.vx * ld, 0, p.y + p.vy * ld);
        // heading (smoothed, shortest way round)
        const target = Math.atan2(-p.fy, p.fx);
        let dh = target - r.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        r.heading += dh * Math.min(1, dt * 14);
        r.root.rotation.y = r.heading;
        const sp = Math.hypot(p.vx, p.vy);
        const run = clamp(sp / 7, 0, 1.25);
        const ph = p.phase * 2.2, s = Math.sin(ph);
        // fall (tackled / diving), ruck crouch, kick wind-up
        const falling = p.down > 0 || p.dive > 0 ? 1 : 0;
        r.fall += (falling - r.fall) * Math.min(1, dt * (falling ? 14 : 5));
        const inRuck = g.state === 'ruck' && g.ruck && p.down <= 0 && Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) < 3.4 && p !== g.ruck.sh;
        const scrum = p.bind === 'scrum' && g.state === 'restart', lineout = p.bind === 'lineout' && g.state === 'restart';
        r.crouch += ((inRuck || scrum ? 1 : 0) - r.crouch) * kr;
        r.lift = (r.lift || 0) + ((lineout ? 1 : 0) - (r.lift || 0)) * kr;
        r.fend = (r.fend || 0) + ((p.fend > 0 ? 1 : 0) - (r.fend || 0)) * Math.min(1, dt * 18);
        let kc = p.kickCharge > 0 ? p.kickCharge : 0;
        // conversion kicker: wind-up while aiming, follow-through after the strike
        if (g.state === 'conversion' && g.conv && p === g.conv.kicker) kc = g.conv.phase === 'aim' ? 0.35 : g.conv.ft < 0.5 ? -1.4 : 0;
        r.kick += (kc - r.kick) * kr;
        const carrying = b.carrier === p;
        // legs
        const lAmp = 0.8 * run, cr = r.crouch;
        r.legs[0].hp.rotation.z = s * lAmp + cr * 0.95;
        r.legs[1].hp.rotation.z = -s * lAmp + cr * 0.95 - r.kick * 0.9;
        r.legs[0].kn.rotation.z = -(0.15 + 1.1 * Math.max(0, Math.sin(ph + 1.4))) * run - cr * 1.5;
        r.legs[1].kn.rotation.z = -(0.15 + 1.1 * Math.max(0, Math.sin(ph + 1.4 + Math.PI))) * run - cr * 1.5 - Math.max(0, r.kick) * 0.9;
        // arms
        if (carrying) {
          r.arms[0].sh.rotation.z = 0.55 + s * 0.08 * run; r.arms[0].el.rotation.z = 1.5;
          r.arms[1].sh.rotation.z = 0.25 - s * 0.35 * run; r.arms[1].el.rotation.z = 1.1;
        } else {
          r.arms[0].sh.rotation.z = -s * 0.75 * run + cr * 1.4;
          r.arms[1].sh.rotation.z = s * 0.75 * run + cr * 1.4;
          r.arms[0].el.rotation.z = r.arms[1].el.rotation.z = 0.35 + 0.8 * run;
        }
        // passing: both arms sweep across the body toward the receiver; receiving: hands up for the ball
        if (p.passAnim > 0) {
          const u = 1 - p.passAnim / 0.35, sw = Math.sin(u * Math.PI);
          for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 1.25, sw); a.el.rotation.z = lerp(a.el.rotation.z, 0.35, sw); }
          r.chest.rotation.y = (p.passSide || 1) * -0.55 * sw;
        } else r.chest.rotation.y *= 0.8;
        if (b.state === 'air' && !b.kicked && b.target === p && Math.hypot(b.x - p.x, b.y - p.y) < 7) {
          for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 1.45, 0.85); a.el.rotation.z = lerp(a.el.rotation.z, 0.45, 0.85); }
        }
        if (b.state === 'air' && b.kicked && Math.hypot(b.tx - p.x, b.ty - p.y) < 2.2 && b.z > 1.5 && b.vz < 0) {
          for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 2.6, 0.9); a.el.rotation.z = 0.5; }
        }
        // lineout: arms up for the throw; hand-off: stiff arm out front
        if (r.lift > 0.02) for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 3.0, r.lift); a.el.rotation.z = lerp(a.el.rotation.z, 0.15, r.lift); }
        if (r.fend > 0.02) { r.arms[1].sh.rotation.z = lerp(r.arms[1].sh.rotation.z, 1.55, r.fend); r.arms[1].el.rotation.z = lerp(r.arms[1].el.rotation.z, 0.05, r.fend); }
        // try celebration: scorer and the nearest team-mates throw their arms up
        if (g.state === 'try' && g.tryInfo && p.team === g.tryInfo.team && p.down <= 0 && Math.hypot(p.x - g.tryInfo.scorer.x, p.y - g.tryInfo.scorer.y) < 4) {
          const wave = 2.6 + Math.sin(this.time * 9 + p.id) * 0.35;
          for (const a of r.arms) { a.sh.rotation.z = wave; a.el.rotation.z = 0.3; }
        }
        // torso lean, side lean on sidesteps
        const leanT = -(0.12 * run + (p.sprint ? 0.12 : 0)) - cr * 0.95 + r.kick * 0.25;
        r.torso.rotation.z += (leanT - r.torso.rotation.z) * kr;
        const lat = (-p.fy * p.vx + p.fx * p.vy) / 8; // lateral velocity relative to facing
        r.lean += (clamp(lat, -0.45, 0.45) * (p.step > 0 ? 1.4 : 0.6) - r.lean) * kr;
        r.pose.rotation.x = r.lean;
        r.hips.position.y = 0.95 - cr * 0.3;
        r.head.rotation.z = cr * 0.7 - leanT * 0.4; // keep eyes up
        // falling: rotate the whole body forward about the feet
        const f = r.fall;
        r.pose.rotation.z = -f * 1.42;
        r.pose.position.x = -f * 0.85;
        r.pose.position.y = f * 0.16 + (1 - f) * Math.abs(Math.cos(ph)) * 0.06 * run;
        if (f > 0.05) {
          r.arms[0].sh.rotation.z = lerp(r.arms[0].sh.rotation.z, 2.8, f);
          r.arms[1].sh.rotation.z = lerp(r.arms[1].sh.rotation.z, 2.8, f);
          r.arms[0].el.rotation.z = lerp(r.arms[0].el.rotation.z, 0.2, f);
          r.arms[1].el.rotation.z = lerp(r.arms[1].el.rotation.z, 0.2, f);
        }
        // contact shadow
        r.blob.position.set(p.x + (f > 0.5 ? p.fx * 0.3 : 0), 0.015, p.y + (f > 0.5 ? p.fy * 0.3 : 0));
        r.blob.scale.setScalar(1 + f * 0.6);
        // labels
        const isCtrl = human && p === h;
        const named = showLabels && p.name && g.state !== 'conversion' && (isCtrl || carrying);
        const kit = kitOf(g, p.team);
        if (named) {
          const nm = String(p.name).split(' ').slice(-1)[0].toUpperCase();
          const tkey = `${nm}|${isCtrl}|${this.fontGen}|${kit.main}`;
          if (r.tagKey !== tkey) { r.tagKey = tkey; r.tag.material.map = this.tagTex(nm, kit, isCtrl); r.tag.material.needsUpdate = true; }
          r.tag.visible = true;
          r.tag.scale.set(2.9, 2.9 / 4.57, 1);
          r.tag.position.set(p.x, 2.65 - f * 1.6, p.y);
        } else r.tag.visible = false;
        const nkey = `${p.num}|${kit.main}|${this.fontGen}`;
        if (r.numKey !== nkey) { r.numKey = nkey; r.num.material.map = this.numberTex(p.num, kit); r.num.material.needsUpdate = true; }
        r.num.visible = showLabels && !named && !(g.state === 'conversion' && g.conv && p.team === g.conv.team);
        r.num.material.opacity = 0.9;
        r.num.position.set(p.x, 2.55 - f * 1.6, p.y);
      }
    }

    updateBall(g, dt) {
      const b = g.ball, m = this.ballMesh;
      if (b.state === 'carried' && b.carrier) {
        const r = this.rigs[b.carrier.id];
        r.root.updateMatrixWorld(true);
        r.anchor.getWorldPosition(m.position);
        m.rotation.set(0, r.heading, 0.5);
        this.ballBlob.visible = false;
        this.updateTrail(g, m.position);
        return;
      }
      this.ballBlob.visible = true;
      const z = Math.max(0, b.z);
      const bl = b.state === 'air' || b.state === 'loose' ? this.lead : 0;
      m.position.set(b.x + b.vx * bl, z + (b.vz || 0) * bl + 0.095 * BS, b.y + b.vy * bl);
      let hd = Math.atan2(-(b.vy || 0), b.vx || 0.0001);
      if (b.state === 'anim' && g.conv) hd = Math.atan2(-(g.conv.gy - g.conv.sy), g.conv.gx - g.conv.sx);
      if ((b.state === 'air' && b.kicked) || b.state === 'anim') {
        // end over end
        m.rotation.set(0, hd, -b.spin * 0.9, 'YZX');
      } else if (b.state === 'air') {
        // spiral pass: spin around the long axis, nose slightly up
        m.rotation.set(b.spin * 1.6, hd, 0.12, 'YZX');
      } else if (b.state === 'loose') {
        m.rotation.set(b.spin * 0.7, hd + b.spin * 0.3, Math.sin(b.spin) * 0.4, 'YZX');
      } else {
        // dead ball resting (ruck / restart / tee)
        m.rotation.set(0, 0, g.state === 'conversion' ? 1.2 : 0, 'YZX');
        m.position.y = g.state === 'conversion' ? 0.12 * BS + 0.05 : 0.095 * BS;
      }
      const sh = clamp(1 - z / 18, 0.35, 1);
      this.ballBlob.position.set(b.x, 0.02, b.y);
      this.ballBlob.scale.setScalar(sh * (1 + z * 0.04));
      this.ballBlob.material.opacity = sh;
      this.updateTrail(g, m.position);
    }

    updateMarkers(g, dt) {
      const b = g.ball, h = g.controlled, human = h && !g.autopilot && !this.menuMode;
      const live = ['play', 'ruck', 'restart', 'kickoff'].includes(g.state);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
      // controlled player
      const showCtrl = human && live;
      for (const m of [this.ctrlGlow, this.ctrlRing, this.ctrlArrow]) m.visible = showCtrl;
      if (showCtrl) {
        this.ctrlRing.position.set(h.x, 0.04, h.y);
        this.ctrlRing.scale.setScalar(1 + pulse * 0.08);
        this.ctrlGlow.position.set(h.x, 0.03, h.y);
        this.ctrlGlow.material.opacity = 0.45 + pulse * 0.25;
        this.ctrlArrow.position.set(h.x, 3.45 + Math.sin(this.time * 5) * 0.12, h.y);
        this.ctrlArrow.rotation.y = this.time * 2;
      }
      // smart-pass target
      let rcv = null;
      if (human && g.state === 'play' && b.carrier === h) rcv = g.pickReceiver(h, 0, 'human');
      this.passRing.visible = !!rcv;
      if (rcv) {
        this.passRing.position.set(rcv.x, 0.045, rcv.y);
        this.passRing.scale.setScalar(1 + (1 - pulse) * 0.1);
        const dx = rcv.x - h.x, dy = rcv.y - h.y, L = Math.hypot(dx, dy) || 1;
        this.setStrip(this.passStrip, h.x + (dx / L) * 1.1, h.y + (dy / L) * 1.1, rcv.x - (dx / L) * 1.0, rcv.y - (dy / L) * 1.0, 1.1, 1.6);
        this.passStrip.material.opacity = 0.85;
      } else this.passStrip.visible = false;
      // kick aim (charging) or kick in the air
      let showArc = false, showLand = false, lx = 0, ly = 0, landCol = 0xffd34d;
      if (human && g.state === 'play' && b.carrier === h && h.kickCharge > 0) {
        const pw = Math.max(0.15, h.kickCharge), d = g.dir(h.team);
        const range = (14 + pw * 38) * (0.85 + (h.kic || 60) / 400);
        const ang = clamp(this.aimY || 0, -1, 1) * 0.55;
        lx = h.x + d * range * Math.cos(ang); ly = h.y + range * Math.sin(ang);
        const T = 1.3 + pw * 1.6, vz = (-0.8 + (9.8 * T * T) / 2) / T;
        const x0 = h.x + d * 0.4, arr = this.kickArc.geometry.attributes.position.array;
        for (let i = 0; i < this.arcN; i++) {
          const u = (i + 1) / (this.arcN + 1), t = u * T;
          arr[i * 3] = x0 + (lx - x0) * u;
          arr[i * 3 + 1] = Math.max(0.1, 0.8 + vz * t - 4.9 * t * t);
          arr[i * 3 + 2] = h.y + (ly - h.y) * u;
        }
        this.kickArc.geometry.attributes.position.needsUpdate = true;
        showArc = showLand = true;
      } else if (b.state === 'air' && b.kicked && !this.menuMode) {
        lx = b.tx; ly = b.ty; showLand = true; landCol = 0xffffff;
      }
      this.kickArc.visible = showArc;
      this.landRing.visible = this.landFill.visible = showLand;
      if (showLand) {
        this.landRing.position.set(lx, 0.05, ly); this.landFill.position.set(lx, 0.045, ly);
        this.landRing.material.color.setHex(landCol); this.landFill.material.color.setHex(landCol);
        this.landRing.scale.setScalar(1 + pulse * 0.12);
      }
      // ruck / restart: offside line for the defending side
      let off = null;
      if (g.state === 'ruck' && g.ruck) off = { x: g.ruck.x + g.dir(g.ruck.team) * 2.2, y: g.ruck.y };
      else if (g.state === 'restart' && g.restart) off = { x: g.restart.x + g.dir(g.restart.team) * 5, y: g.restart.y };
      this.ruckDisc.visible = g.state === 'ruck' && !!g.ruck;
      if (this.ruckDisc.visible) this.ruckDisc.position.set(g.ruck.x, 0.03, g.ruck.y);
      const showOff = !!off && !this.menuMode;
      this.offStrip.visible = this.offCurtain.visible = this.offLabel.visible = showOff;
      if (showOff) {
        const y0 = Math.max(0, off.y - 22), y1 = Math.min(F.W, off.y + 22);
        this.setStrip(this.offStrip, off.x, y0, off.x, y1, 1.1, 0);
        this.offCurtain.position.set(off.x, 0, (y0 + y1) / 2);
        this.offCurtain.scale.x = y1 - y0;
        this.offCurtain.material.opacity = 0.35 + pulse * 0.2;
        this.offLabel.position.set(off.x, 2.2, Math.max(1.5, y0 + 1));
      }
      // try zone: highlight where the human scores
      const showTZ = !this.menuMode && !g.autopilot && live;
      this.tryZone.visible = this.tryCurtain.visible = showTZ;
      if (showTZ) {
        const d = g.dir(0), line = d > 0 ? F.TRY_HI : F.TRY_LO;
        this.tryZone.position.set(line + d * 5, 0.025, 35);
        this.tryZone.rotation.y = d > 0 ? 0 : Math.PI;
        const att = b.carrier && b.carrier.team === 0;
        const near = att ? clamp(1 - Math.abs(line - b.carrier.x) / 30, 0, 1) : 0;
        this.tryZone.material.opacity = 0.12 + (att ? 0.1 + near * 0.25 : 0) * (0.7 + 0.3 * pulse);
        this.tryCurtain.position.x = line;
        this.tryCurtain.material.opacity = near * (0.5 + 0.3 * pulse);
        this.tryCurtain.visible = near > 0.01;
      }
      // conversion aim line
      if (g.state === 'conversion' && g.conv && g.conv.phase === 'aim' && !this.menuMode) {
        this.setStrip(this.convStrip, g.conv.x, g.conv.y, g.conv.gx, 35, 1.0, 0.8);
        this.convStrip.material.opacity = 0.5;
      } else this.convStrip.visible = false;
    }

    updateParticles(dt) {
      this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
      const pos = this.partPts.geometry.attributes.position, col = this.partPts.geometry.attributes.color;
      const n = Math.min(this.PMAX, this.particles.length);
      for (let i = 0; i < n; i++) {
        const p = this.particles[i];
        p.vz -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt);
        pos.array[i * 3] = p.x; pos.array[i * 3 + 1] = p.z + 0.05; pos.array[i * 3 + 2] = p.y;
        if (!p._c) { this._pc.setStyle(p.color); p._c = [this._pc.r, this._pc.g, this._pc.b]; }
        col.array[i * 3] = p._c[0]; col.array[i * 3 + 1] = p._c[1]; col.array[i * 3 + 2] = p._c[2];
      }
      this.partPts.geometry.setDrawRange(0, n);
      pos.needsUpdate = true; col.needsUpdate = true;
    }

    // metres of pitch visible across the screen at the look-at point
    viewWidth() {
      const k = this.menuMode || this.replayCam ? 1 : this.camMode === 'close' ? 0.78 : this.camMode === 'high' ? 1.12 : 1;
      return (this.w < this.h ? 27 : this.w < 900 ? 35 : 40) * k / this.cam.zoom;
    }

    // world point -> overlay pixels
    project(x, y, z) {
      const v = this._v.set(x, z, y).project(this.camera);
      return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, ok: v.z < 1 };
    }

    // ================= broadcast HUD (2D overlay) =================
    drawOverlay(g, dt, ui) {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.hud.width, this.hud.height);
      if (this.menuMode) return;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      // soft broadcast vignette
      if (!this.vig || this.vig.w !== this.w || this.vig.h !== this.h) {
        const gr = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.45, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.62);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,8,20,0.32)');
        this.vig = { w: this.w, h: this.h, gr };
      }
      ctx.fillStyle = this.vig.gr; ctx.fillRect(0, 0, this.w, this.h);
      this.drawPlayerMeters(g);
      this.drawScoreBug(g);
      if (!this.replayCam) this.drawHint(ui);
      this.drawCommentary(dt);
      if (this.replayCam) this.drawReplayBadge();
      this.drawBanner(dt);
      this.drawPopups(dt);
      this.drawMinimap(g);
      if (g.state === 'conversion') this.drawConversion(g);
      if (g.state === 'halftime') this.drawHalftime(g);
    }

    drawScoreBug(g) {
      const ctx = this.ctx, k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      const sc = this.w < 560 ? Math.max(0.68, this.w / 560) : 1;
      ctx.save();
      ctx.translate(this.touchUI ? 10 : 18, this.touchUI ? 10 : 18); ctx.scale(sc, sc);
      const H = 40, poss = g.possessionTeam();
      let x = 0;
      // logo block
      ctx.fillStyle = GOLD; slant(ctx, x, 0, 46, H, 6); ctx.fill();
      ctx.fillStyle = '#0b1530'; ctx.font = `400 30px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('7s', x + 23, H / 2 + 2);
      x += 50;
      const team = (t, k) => {
        // colour chip, name, score
        ctx.fillStyle = 'rgba(9,14,28,0.92)'; slant(ctx, x, 0, 132, H, 6); ctx.fill();
        ctx.fillStyle = k.main; slant(ctx, x, 0, 12, H, 6); ctx.fill();
        ctx.fillStyle = k.stripe; ctx.fillRect(x + 3, H - 5, 10, 3);
        ctx.fillStyle = '#ffffff'; ctx.font = `400 28px ${DISPLAY}`; ctx.textAlign = 'left';
        ctx.fillText(g.teams[t].name, x + 22, H / 2 + 2);
        // possession pip
        if (poss === t && g.state === 'play') {
          ctx.save(); ctx.translate(x + 76, H / 2); ctx.rotate(-0.5);
          ctx.fillStyle = '#f4f0e4'; ctx.beginPath(); ctx.ellipse(0, 0, 7, 4.5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#ffffff'; slant(ctx, x + 88, 0, 44, H, 6); ctx.fill();
        ctx.fillStyle = '#0b1530'; ctx.font = `400 32px ${DISPLAY}`; ctx.textAlign = 'center';
        ctx.fillText(String(g.teams[t].score), x + 110, H / 2 + 2);
        x += 136;
      };
      team(0, k0); team(1, k1);
      // clock
      const mins = g.gameMinutes(), mm = Math.floor(mins), ss = Math.floor((mins - mm) * 60);
      ctx.fillStyle = g.timeUp ? '#c8202a' : 'rgba(20,28,48,0.95)'; slant(ctx, x, 0, 92, H, 6); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `400 28px ${DISPLAY}`; ctx.textAlign = 'center';
      ctx.fillText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, x + 38, H / 2 + 2);
      ctx.font = `800 10px ${BODY}`; ctx.fillStyle = g.timeUp ? '#ffd9d9' : GOLD;
      ctx.fillText(g.timeUp ? 'TIME' : g.half === 1 ? '1H' : '2H', x + 76, H / 2 + 1);
      x += 96;
      // attack direction strip under the bug
      if (!g.autopilot) {
        const d = g.dir(0), txt = this.rotated ? `${g.teams[0].name} ATTACK  ▲` : d > 0 ? `${g.teams[0].name} ATTACK  ▶▶` : `◀◀  ${g.teams[0].name} ATTACK`;
        ctx.font = `400 19px ${DISPLAY}`;
        const tw = ctx.measureText(txt).width + 26;
        ctx.fillStyle = k0.main; slant(ctx, 50, H + 6, tw, 24, 5); ctx.fill();
        ctx.fillStyle = luminance(k0.main) > 0.62 ? '#0b1530' : '#ffffff'; ctx.textAlign = 'center';
        ctx.fillText(txt, 50 + tw / 2, H + 19);
      }
      ctx.restore();
    }

    // commentary lower-third: one line at a time, slides in from the left
    commentary(text, color) { this.comm = { text, color: color || GOLD, t: 0 }; }
    drawCommentary(dt) {
      const c = this.comm;
      if (!c) return;
      c.t += dt;
      const life = 3.6;
      if (c.t > life) { this.comm = null; return; }
      const ctx = this.ctx, inK = Math.min(1, c.t / 0.25), outK = Math.min(1, (life - c.t) / 0.35), k = Math.min(inK, outK);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.font = `600 ${this.w < 600 ? 13 : 15}px ${BODY}`;
      const tw = Math.min(this.w - 60, ctx.measureText(c.text).width + 40);
      const X = 18 - (1 - inK) * 60, Y = this.h - (this.touchUI ? 200 : 104), H = 34;
      ctx.fillStyle = 'rgba(9,14,28,0.9)'; slant(ctx, X, Y, tw + 44, H, 8); ctx.fill();
      ctx.fillStyle = c.color; slant(ctx, X, Y, 34, H, 8); ctx.fill();
      ctx.fillStyle = luminance(c.color) > 0.6 ? '#0b1530' : '#fff'; ctx.font = `400 18px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🎙', X + 17, Y + H / 2 + 1);
      ctx.fillStyle = '#eef2fb'; ctx.font = `600 ${this.w < 600 ? 13 : 15}px ${BODY}`; ctx.textAlign = 'left';
      ctx.fillText(c.text, X + 44, Y + H / 2 + 1, tw - 10);
      ctx.restore();
    }
    drawReplayBadge() {
      const ctx = this.ctx, X = this.w - 150, Y = 18;
      ctx.save();
      ctx.fillStyle = 'rgba(9,14,28,0.92)'; slant(ctx, X, Y, 132, 36, 7); ctx.fill();
      ctx.fillStyle = '#e8202a'; ctx.beginPath(); ctx.arc(X + 20, Y + 18, 6 + Math.sin(this.time * 6) * 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 24px ${DISPLAY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('REPLAY', X + 34, Y + 19);
      ctx.font = `700 10px ${BODY}`; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.textAlign = 'center';
      ctx.fillText(this.touchUI ? 'TAP TO SKIP' : 'SPACE TO SKIP', this.w / 2, this.h - 22);
      // letterbox bars for a cinematic feel
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(0, 0, this.w, Math.max(0, 6)); ctx.fillRect(0, this.h - 6, this.w, 6);
      ctx.restore();
    }

    drawHint(ui) {
      if (!ui || !ui.hint || this.touchUI) return;
      const ctx = this.ctx, parts = ui.hint.split(' · ');
      ctx.save();
      ctx.textBaseline = 'middle';
      // measure: keycaps for key names
      const KEY = /^(SPACE|SHIFT|[A-Z])$/;
      const segs = [];
      let total = 0;
      parts.forEach((p, i) => {
        const words = p.split(' ');
        for (const w of words) {
          const key = KEY.test(w);
          ctx.font = key ? `800 11px ${BODY}` : `600 13px ${BODY}`;
          const ww = ctx.measureText(w).width + (key ? 14 : 0);
          segs.push({ w, key, ww }); total += ww + 5;
        }
        if (i < parts.length - 1) { segs.push({ sep: true, ww: 14 }); total += 19; }
      });
      const H = 34, W = total + 28, X = (this.w - W) / 2, Y = this.h - H - 18;
      ctx.fillStyle = 'rgba(9,14,28,0.88)'; slant(ctx, X, Y, W, H, 8); ctx.fill();
      ctx.fillStyle = GOLD; slant(ctx, X - 2, Y, 6, H, 8); ctx.fill();
      let x = X + 16;
      for (const s of segs) {
        if (s.sep) { ctx.fillStyle = 'rgba(255,211,77,0.7)'; ctx.fillRect(x + 6, Y + 12, 2, H - 24); x += 19; continue; }
        if (s.key) {
          ctx.fillStyle = '#e8eefc'; rr(ctx, x, Y + 8, s.ww, H - 16, 4); ctx.fill();
          ctx.fillStyle = '#0b1530'; ctx.font = `800 11px ${BODY}`; ctx.textAlign = 'center';
          ctx.fillText(s.w, x + s.ww / 2, Y + H / 2 + 1);
        } else {
          ctx.fillStyle = '#e8eefc'; ctx.font = `600 13px ${BODY}`; ctx.textAlign = 'left';
          ctx.fillText(s.w, x, Y + H / 2 + 1);
        }
        x += s.ww + 5;
      }
      ctx.restore();
    }

    drawPlayerMeters(g) {
      const h = g.controlled;
      if (!h || g.autopilot || g.state !== 'play') return;
      const ctx = this.ctx, p = this.project(h.x, h.y, 0);
      if (!p.ok) return;
      const W = 46, X = p.x - W / 2, Y = p.y + 16;
      ctx.fillStyle = 'rgba(8,12,24,0.7)'; rr(ctx, X - 2, Y - 2, W + 4, 8, 4); ctx.fill();
      ctx.fillStyle = h.stamina > 0.3 ? '#7dff8a' : '#ff6a4d'; rr(ctx, X, Y, Math.max(3, W * h.stamina), 4, 2); ctx.fill();
      if (h.kickCharge > 0) {
        const KW = 120, KX = p.x - KW / 2, KY = Y + 12;
        ctx.fillStyle = 'rgba(8,12,24,0.85)'; slant(ctx, KX - 6, KY - 4, KW + 12, 22, 4); ctx.fill();
        const gr = ctx.createLinearGradient(KX, 0, KX + KW, 0);
        gr.addColorStop(0, '#7dff8a'); gr.addColorStop(0.6, '#ffd34d'); gr.addColorStop(1, '#ff5a3d');
        ctx.fillStyle = gr; ctx.fillRect(KX, KY, KW * h.kickCharge, 14);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(KX + 0.5, KY + 0.5, KW - 1, 13);
        ctx.fillStyle = '#fff'; ctx.font = `400 15px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('KICK POWER', p.x, KY + 8);
      }
    }

    drawBanner(dt) {
      const b = this.bannerState;
      if (!b) return;
      b.t += dt;
      if (b.t > 1.8) { this.bannerState = null; return; }
      const ctx = this.ctx, inT = Math.min(1, b.t / 0.22), outT = Math.min(1, (1.8 - b.t) / 0.3);
      const e = 1 - Math.pow(1 - inT, 3);
      const y = this.h * 0.24, H = 50, W = Math.min(this.w - 40, 560);
      const X = (this.w - W) / 2 + (1 - e) * -this.w * 0.6;
      ctx.save();
      ctx.globalAlpha = Math.min(e, outT);
      ctx.fillStyle = 'rgba(9,14,28,0.9)'; slant(ctx, X, y, W, H, 16); ctx.fill();
      ctx.fillStyle = b.color; slant(ctx, X, y, 18, H, 16); ctx.fill();
      ctx.fillRect(X + 10, y + H - 4, W - 14, 4);
      ctx.fillStyle = '#fff'; ctx.font = `400 38px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.text, X + W / 2 + 8, y + H / 2 + 2);
      ctx.restore();
    }

    drawPopups(dt) {
      const ctx = this.ctx;
      this.popups = this.popups.filter((p) => (p.t += dt) < (p.big ? 2.4 : 1.4));
      let i = 0;
      for (const p of this.popups) {
        const life = p.big ? 2.4 : 1.4;
        const a = clamp(Math.min(p.t * 6, (life - p.t) * 3), 0, 1);
        const col = p.team == null || !this.game ? GOLD : kitOf(this.game, p.team).main;
        ctx.save();
        ctx.globalAlpha = a;
        if (p.big) {
          const scl = 1 + Math.max(0, 0.35 - p.t) * 2;
          const y = this.h * 0.36;
          // sweeping band
          const bw = Math.min(this.w, 900), sweep = Math.min(1, p.t * 4);
          ctx.fillStyle = col; ctx.globalAlpha = a * 0.92;
          slant(ctx, this.w / 2 - (bw / 2) * sweep, y - 48, bw * sweep, 96, 30); ctx.fill();
          ctx.fillStyle = 'rgba(9,14,28,0.55)';
          slant(ctx, this.w / 2 - (bw / 2) * sweep, y + 36, bw * sweep, 12, 4); ctx.fill();
          ctx.globalAlpha = a;
          ctx.translate(this.w / 2, y); ctx.scale(scl, scl); ctx.transform(1, 0, -0.12, 1, 0, 0);
          ctx.font = `400 ${this.w < 600 ? 92 : 128}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(5,9,20,0.85)'; ctx.strokeText(p.text, 0, 6);
          ctx.fillStyle = GOLD; ctx.fillText(p.text, 0, 6);
        } else {
          ctx.font = `400 30px ${DISPLAY}`;
          const tw = ctx.measureText(p.text).width + 44, X = this.w / 2 - tw / 2, Y = (this.touchUI ? 70 : 96) + i * 46 - Math.min(0, -p.t) ;
          const slide = (1 - Math.min(1, p.t * 6)) * 30;
          ctx.translate(slide, 0);
          ctx.fillStyle = 'rgba(9,14,28,0.9)'; slant(ctx, X, Y, tw, 38, 8); ctx.fill();
          ctx.fillStyle = col; slant(ctx, X, Y, 10, 38, 8); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(p.text, X + tw / 2 + 4, Y + 21);
          i++;
        }
        ctx.restore();
      }
    }

    drawMinimap(g) {
      const ctx = this.ctx;
      const mw = Math.min(190, this.w * 0.26), mh = (mw * F.W) / F.L;
      const X = this.w - mw - 18, Y = this.touchUI ? 112 : this.h - mh - 18, k = mw / F.L;
      ctx.save();
      ctx.fillStyle = 'rgba(9,14,28,0.85)'; rr(ctx, X - 6, Y - 6, mw + 12, mh + 12, 8); ctx.fill();
      for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? 'rgba(61,139,63,0.9)' : 'rgba(52,124,55,0.9)'; ctx.fillRect(X + i * 10 * k, Y, 10 * k + 0.5, mh); }
      for (const [x0, x1] of [[0, F.TRY_LO], [F.TRY_HI, F.L]]) {
        const owner = g.teams.findIndex((t) => (x0 === 0 ? t.dir > 0 : t.dir < 0));
        ctx.globalAlpha = 0.55; ctx.fillStyle = kitOf(g, owner).main; ctx.fillRect(X + x0 * k, Y, (x1 - x0) * k, mh); ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
      ctx.strokeRect(X + 0.5, Y + 0.5, mw - 1, mh - 1);
      ctx.beginPath();
      for (const x of [F.TRY_LO, F.MID, F.TRY_HI]) { ctx.moveTo(X + x * k, Y); ctx.lineTo(X + x * k, Y + mh); }
      ctx.stroke();
      for (const p of g.players) {
        const me = p === g.controlled && !g.autopilot;
        ctx.fillStyle = kitOf(g, p.team).main;
        ctx.beginPath(); ctx.arc(X + p.x * k, Y + p.y * k, me ? 3.6 : 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = me ? 2 : 0.8; ctx.strokeStyle = me ? GOLD : 'rgba(255,255,255,0.7)'; ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(X + g.ball.x * k, Y + g.ball.y * k, 2.2, 0, Math.PI * 2); ctx.fill();
      // camera window
      const width = this.viewWidth();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.strokeRect(X + (this.camLook.x - width / 2) * k, Y, width * k, mh);
      ctx.restore();
    }

    drawHalftime(g) {
      const ctx = this.ctx, W = Math.min(420, this.w - 32), H = 190, X = (this.w - W) / 2, Y = this.h / 2 - H / 2;
      const k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      ctx.save();
      ctx.fillStyle = GOLD; slant(ctx, X + 20, Y - 18, 160, 34, 8); ctx.fill();
      ctx.fillStyle = '#0b1530'; ctx.font = `400 26px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('HALF TIME', X + 100, Y);
      ctx.fillStyle = 'rgba(9,14,28,0.93)'; rr(ctx, X, Y + 16, W, H - 16, 10); ctx.fill();
      ctx.fillStyle = k0.main; ctx.fillRect(X, Y + 16, 10, H - 16);
      ctx.fillStyle = k1.main; ctx.fillRect(X + W - 10, Y + 16, 10, H - 16);
      ctx.font = `400 34px ${DISPLAY}`; ctx.fillStyle = '#fff';
      ctx.fillText(g.teams[0].name, X + W * 0.22, Y + 60); ctx.fillText(g.teams[1].name, X + W * 0.78, Y + 60);
      ctx.font = `400 70px ${DISPLAY}`;
      ctx.fillText(`${g.teams[0].score}  –  ${g.teams[1].score}`, this.w / 2, Y + 104);
      ctx.font = `600 13px ${BODY}`; ctx.fillStyle = '#b9c4d8';
      ctx.fillText(g.stateT > 2.5 ? (this.touchUI ? 'Tap to start the second half' : 'Press SPACE for the second half · ends swap') : 'Ends swap for the second half', this.w / 2, Y + H - 24);
      ctx.restore();
    }

    drawConversion(g) {
      const cv = g.conv, ctx = this.ctx;
      if (!cv || cv.phase !== 'aim') return;
      const W = Math.min(440, this.w - 60), X = (this.w - W) / 2, Y = this.touchUI ? 150 : 140;
      ctx.save();
      ctx.fillStyle = 'rgba(9,14,28,0.9)'; slant(ctx, X - 24, Y - 44, W + 48, 92, 12); ctx.fill();
      ctx.fillStyle = kitOf(g, cv.team).main; slant(ctx, X - 24, Y - 44, 12, 92, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 24px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const kn = cv.kicker && cv.kicker.name ? String(cv.kicker.name).split(' ').slice(-1)[0].toUpperCase() : '';
      ctx.fillText(cv.human ? 'CONVERSION — PRESS SPACE IN THE GREEN' : `${g.teams[cv.team].name} CONVERSION${kn ? ' · ' + kn : ''}`, this.w / 2, Y - 22);
      ctx.fillStyle = '#2a3142'; rr(ctx, X, Y, W, 20, 10); ctx.fill();
      const zw = (cv.zone * W) / 2;
      const gr = ctx.createLinearGradient(X + W / 2 - zw, 0, X + W / 2 + zw, 0);
      gr.addColorStop(0, '#2fa84a'); gr.addColorStop(0.5, '#6dff8a'); gr.addColorStop(1, '#2fa84a');
      ctx.fillStyle = gr; rr(ctx, X + W / 2 - zw, Y, zw * 2, 20, 6); ctx.fill();
      const mx = X + W / 2 + (cv.marker * W) / 2;
      ctx.fillStyle = GOLD; ctx.fillRect(mx - 3, Y - 7, 6, 34);
      ctx.restore();
    }
  }

  R.Renderer3D = Renderer3D;
})(globalThis);
