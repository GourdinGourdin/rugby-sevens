// Card portraits. A real photo is used when src/data/photos.js has one for the card (Rugby.PHOTOS[id] = url);
// otherwise a studio "photo" is rendered from the realistic 3D athlete in the player's kit, lazily, and cached.
// Cards put <img class="rc-photo" data-pid="..."> in their art slot; a MutationObserver fills them in.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const THREE = root.THREE;
  const cache = new Map();     // card id -> url
  const waiting = new Map();   // card id -> [img]
  const queue = [];
  let ctx = null, busy = false, failed = false;
  const W = 300, H = 400;

  const h0 = (str) => [...str].reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 7);
  function photoOf(id) { return (R.PHOTOS && R.PHOTOS[id]) || null; }
  // neutral "no photo" silhouette (FC-style head and shoulders) for cards without a real photo
  const BLANK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><defs>'
    + '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d6d2ca"/><stop offset=".55" stop-color="#a9adb6"/><stop offset="1" stop-color="#7a808d"/></linearGradient>'
    + '<radialGradient id="h" cx=".38" cy=".22" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
    + '<filter id="s" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation=".8"/></filter></defs>'
    // one continuous head, neck and shoulders shape (no seams), a soft key light top-left, edges feathered a touch
    + '<g filter="url(#s)"><path fill="url(#g)" d="M150 70C192 70 214 104 213 150C212 194 194 224 174 240L176 262C218 272 262 290 279 330L292 400H8L21 330C38 290 82 272 124 262L126 240C106 224 88 194 87 150C86 104 108 70 150 70Z"/>'
    + '<path fill="url(#h)" d="M150 70C192 70 214 104 213 150C212 194 194 224 174 240L176 262C218 272 262 290 279 330L292 400H8L21 330C38 290 82 272 124 262L126 240C106 224 88 194 87 150C86 104 108 70 150 70Z"/></g></svg>');
  function supported() { return !failed && !!(THREE && R.Athlete && R.Athlete.available() && R.Kit); }

  // national colours for icons and players without a club, from the international squads
  let NAT_TEAM = null;
  function natTeam(nat) {
    if (!NAT_TEAM) {
      NAT_TEAM = {};
      for (const t of R.TEAMS_INTL || []) {
        const count = {};
        for (const p of t.players || []) count[p.nat] = (count[p.nat] || 0) + 1;
        const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
        if (best && !NAT_TEAM[best[0]]) NAT_TEAM[best[0]] = t;
      }
    }
    return NAT_TEAM[nat] || null;
  }

  function setup() {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    gl.setPixelRatio(1); gl.setSize(W, H, false);
    gl.outputEncoding = THREE.sRGBEncoding; gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.04;
    gl.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    // soft studio environment for reflections
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), new THREE.MeshBasicMaterial({ color: 0x5a6070, side: THREE.BackSide })));
    const panel = (x, y, z, s, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 1.5, 0); env.add(m); };
    panel(-4, 4, 5, 5, 0xffffff); panel(5, 3, -3, 4, 0xbfd6ff); panel(-5, 2, -3, 3, 0xffe2c0);
    const pm = new THREE.PMREMGenerator(gl);
    if (!root.__noenv) scene.environment = pm.fromScene(env, 0.04).texture;
    // studio key/fill balance: enough fill that shaded sides and dark kits still read at thumbnail size
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x232b3c, 0.55));
    const key = new THREE.DirectionalLight(0xfff2e0, 1.45); key.position.set(-1.6, 2.4, 2.2); scene.add(key);
    const rimL = new THREE.DirectionalLight(0xbcd4ff, 1.35); rimL.position.set(-2.5, 2.2, -2.2); scene.add(rimL);
    const rimR = new THREE.DirectionalLight(0xffffff, 1.2); rimR.position.set(2.6, 2.0, -1.6); scene.add(rimR);
    const fill = new THREE.DirectionalLight(0xffe9d2, 0.5); fill.position.set(2.2, 0.8, 3.2); scene.add(fill);
    const cam = new THREE.PerspectiveCamera(19, W / H, 0.1, 20);
    const rig = R.Athlete.create();
    scene.add(rig.group);
    rig.mat.envMapIntensity = 0.7;
    // the athlete shader has a baked Fresnel rim (uRim, added before tone mapping): a cool edge
    // light that survives downscaling, so silhouettes separate from dark navy panels
    if (rig.mat.userData.U && rig.mat.userData.U.uRim) rig.mat.userData.U.uRim.value.setRGB(0.16, 0.2, 0.3);
    // studio backdrop: a soft navy-cobalt pool behind the subject, vignetting out to transparent
    // so the render still composites over any panel and keeps its drop-shadow
    const bgc = document.createElement('canvas'); bgc.width = bgc.height = 256;
    const bx = bgc.getContext('2d');
    const bgd = bx.createRadialGradient(128, 92, 8, 128, 128, 152);
    bgd.addColorStop(0, 'rgba(80,104,156,0.82)');
    bgd.addColorStop(0.45, 'rgba(42,56,86,0.58)');
    bgd.addColorStop(0.78, 'rgba(20,28,48,0.28)');
    bgd.addColorStop(1, 'rgba(10,14,26,0)');
    bx.fillStyle = bgd; bx.fillRect(0, 0, 256, 256);
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bgc), transparent: true, depthWrite: false }));
    backdrop.position.set(0, 0, -6); backdrop.visible = false; backdrop.renderOrder = -1;
    scene.add(cam); cam.add(backdrop); // parented to the camera: always fills the frame, stays behind the subject
    return { gl, canvas, scene, cam, rig, key, rimL, rimR, fill, backdrop };
  }
  // backdrop sits 1.5x the camera distance out and is scaled so its vignette reaches
  // transparency before the frame edge, at any aspect / framing
  function placeBackdrop(ctx, dist, aspect) {
    const d = Math.max(4, dist * 1.5);
    ctx.backdrop.position.set(0, 0, -d);
    const half = d * Math.tan((ctx.cam.fov / 2) * Math.PI / 180);
    ctx.backdrop.scale.set(half * aspect * 2.3, half * 2.3, 1);
  }

  function kitFor(card) {
    const icon = card.rarity === 'icon';
    const team = (!icon && card.teamId && R.teamById && R.teamById(card.teamId)) || natTeam(card.nat);
    const c = (team && team.colors) || card.colors || { primary: '#334', secondary: '#ddd' };
    const kit = { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary, text: c.text || '#fff' };
    return { kit, team, pattern: R.Kit ? R.Kit.patternOf(team || { id: card.teamId || card.nat, name: card.team || '' }) : 'band' };
  }

  // WebGL setup is lazy and can legitimately fail (no GL context): never let that throw
  // out of hero()/urlFor() — callers build announcement HTML around these calls.
  function ensureCtx() {
    if (ctx) return ctx;
    if (failed) return null;
    try { ctx = setup(); } catch (e) { failed = true; console.warn('portrait renderer failed', e); return null; }
    return ctx;
  }

  function render(card) {
    if (!ensureCtx()) return null;
    const { gl, canvas, scene, cam, rig, backdrop } = ctx;
    backdrop.visible = false; // cards paint their own studio spot in CSS
    const icon = card.rarity === 'icon';
    const { kit, team, pattern: pat } = kitFor(card);
    const sc = rig.shirtCanvas.getContext('2d');
    R.Kit.drawShirt(sc, kit, pat, { name: card.name, num: ({ PR: 1, HK: 2, LK: 4, FL: 6, N8: 8, SH: 9, FH: 10, CE: 12, WG: 11, FB: 15 })[card.pos] || 7 }, team || {});
    rig.shirtTex.needsUpdate = true;
    rig.setKit({ shorts: kit.shorts, socks: kit.socks, stripe: kit.stripe, boot: '#16161a', sole: '#eeeeee' });
    const look = R.Athlete.lookFor({ id: card.id, name: card.name, nat: card.nat, pos: card.pos });
    look.height = 1;
    look.smile = ((h0(card.name) >>> 3) % 5) * 0.12;
    if (icon && look.style === 'cap') look.style = 'short';
    rig.setLook(look);
    // pose: a calm stance, body a little turned, eyes to camera
    const h = [...card.name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    rig.play('Idle_Loop', { loop: true, fade: 0.0001, at: (h % 100) / 40 });
    for (let k = 0; k < 3; k++) { rig.locomote(0, 0.05); rig.update(0.05); }
    rig.over.a.time = (h % 100) / 40; rig.update(0);
    const turn = ((h >>> 8) % 2 ? 1 : -1) * 0.28;
    rig.group.rotation.y = turn;
    rig.group.updateMatrixWorld(true);
    const Y = new THREE.Vector3(0, 1, 0);
    rig.turn('neck', Y, -turn * 0.45); rig.turn('head', Y, -turn * 0.45);
    // frame the head and shoulders: project the posed landmarks into the camera and
    // grow the distance until head, shoulders and hands all fit (a yawed arm swings
    // forward in z and projects wider than its flat x extent suggests)
    const hp = new THREE.Vector3();
    rig.mesh.updateMatrixWorld(true);
    rig.bone.head.getWorldPosition(hp);
    const top = hp.y + 0.26, bottom = hp.y - 0.56;
    const cy = (top + bottom) / 2, fy = Math.tan((cam.fov / 2) * Math.PI / 180);
    const marks = [hp.clone(), new THREE.Vector3(hp.x, hp.y + 0.26, hp.z)];
    for (const nm of ['hand_L', 'hand_R', 'forearm_L', 'forearm_R', 'shoulder_L', 'shoulder_R']) {
      const v = new THREE.Vector3(); if (rig.bone[nm]) rig.bone[nm].getWorldPosition(v); marks.push(v);
    }
    const target = new THREE.Vector3(hp.x, cy, hp.z);
    const off = new THREE.Vector3(0.02, 0.06, 1).normalize().multiplyScalar(Math.max((top - bottom) / 2 / fy, 0.3 / (fy * cam.aspect)));
    for (let k = 0; k < 3; k++) {
      cam.position.copy(target).add(off); cam.lookAt(target); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      let over = 1;
      for (const m of marks) { const ndc = m.clone().project(cam); over = Math.max(over, Math.abs(ndc.x) / 0.96, Math.abs(ndc.y) / 0.97); }
      if (over <= 1.001) break;
      off.multiplyScalar(over);
    }
    cam.position.copy(target).add(off); cam.lookAt(target); cam.updateProjectionMatrix();
    // rim light takes the card tier's tint
    const tint = { bronze: 0xffb27a, silver: 0xd6e6ff, gold: 0xffd56a, icon: 0xfff0c0 }[card.rarity] || 0xffffff;
    ctx.rimR.color.setHex(tint);
    gl.clear();
    gl.render(scene, cam);
    let url;
    try { url = canvas.toDataURL('image/webp', 0.88); if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/png'); } catch (e) { url = null; }
    return url;
  }

  // full-body hero render for menus: { pose, t, kit:{main,stripe,shorts,socks}, name, nat, pos, w, h, yaw, ball, num, look, bust }
  const heroCache = new Map();
  function hero(o = {}) {
    const key = JSON.stringify(o);
    if (heroCache.has(key)) return heroCache.get(key);
    if (!supported() || !R.Athlete.isReady()) return null;
    if (!ensureCtx()) return null;
    const { gl, canvas, scene, cam, rig } = ctx;
    const w = o.w || 600, h = o.h || 800;
    gl.setSize(w, h, false); cam.aspect = w / h;
    const kit = Object.assign({ main: '#111A2E', stripe: '#E8B64C', shorts: '#0A0E1A', socks: '#111A2E' }, o.kit || {});
    const sc = rig.shirtCanvas.getContext('2d');
    R.Kit.drawShirt(sc, Object.assign({ text: '#fff' }, kit), o.pattern || 'band', { name: o.name || 'Sevens', num: o.num || 7 }, o.team || { short: o.crest || '7S' });
    rig.shirtTex.needsUpdate = true;
    rig.setKit({ shorts: kit.shorts, socks: kit.socks, stripe: kit.stripe, boot: o.boot || '#E8B64C', sole: '#0A0D14' });
    const look = R.Athlete.lookFor({ id: o.id, name: o.name || 'Sevens Hero', nat: o.nat || 'FRA', pos: o.pos || 'CE' });
    look.height = 1; if (o.style) look.style = o.style; if (o.beard) look.beard = o.beard; look.smile = o.smile || 0;
    if (o.look) Object.assign(look, o.look); // full look override (pub regulars)
    rig.setLook(look);
    rig.play(o.pose || 'Sprint_Loop', { loop: true, fade: 0.0001, at: o.t || 0 });
    for (let k = 0; k < 3; k++) { rig.locomote(0, 0.05); rig.update(0.05); }
    rig.over.a.time = o.t || 0; rig.update(0);
    rig.group.rotation.y = o.yaw == null ? -0.6 : o.yaw;
    rig.group.updateMatrixWorld(true);
    let ball = null;
    if (o.ball) {
      if (!ctx.ball) {
        const g = new THREE.SphereGeometry(0.075, 24, 16); g.scale(1, 1, 1.55);
        ctx.ball = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.6 }));
      }
      ball = ctx.ball; rig.bone.hand_R.add(ball); ball.position.set(0.0, 0.09, 0.07); ball.rotation.set(0.5, 0, 0.4);
    }
    // frame from the posed skeleton (a Box3 on a skinned mesh would give the bind pose, not the pose):
    // project the real landmarks into the camera and grow the distance until head, hands and
    // boots all fit — no cropped heads, no cut feet, no arms clipped at portrait aspect
    rig.mesh.updateMatrixWorld(true);
    const wp = (n, v) => (rig.bone[n] ? rig.bone[n].getWorldPosition(v) : v.set(0, 0, 0), v);
    const hp = wp('head', new THREE.Vector3());
    const marks = [hp.clone(), new THREE.Vector3(hp.x, hp.y + 0.26, hp.z)];
    for (const nm of ['hand_L', 'hand_R', 'forearm_L', 'forearm_R', 'shoulder_L', 'shoulder_R']) marks.push(wp(nm, new THREE.Vector3()));
    let feetY = 0;
    for (const nm of ['foot_L', 'foot_R']) {
      const v = wp(nm, new THREE.Vector3());
      feetY = Math.min(feetY, v.y);
      if (o.bust) continue; // bust framing stops at the waist: feet stay out of frame by design
      marks.push(v);
      marks.push(new THREE.Vector3(v.x, v.y - 0.11, v.z)); // the sole sits below the foot bone
    }
    // o.bust: head-and-torso framing, otherwise the whole body
    const top = o.bust ? hp.y + 0.26 : Math.max(hp.y + 0.26, marks[2].y + 0.06, marks[3].y + 0.06);
    const bottom = o.bust ? hp.y - 1.02 : feetY - 0.11;
    const cy = (top + bottom) / 2, fy = Math.tan((cam.fov / 2) * Math.PI / 180);
    const target = new THREE.Vector3(0, cy, 0);
    const off = new THREE.Vector3(0.15, o.bust ? 0.05 : 0.1, 1).normalize().multiplyScalar(
      Math.max((top - bottom) / 2 / fy, 0.36 / (fy * cam.aspect)) * (o.zoom || 1.06));
    for (let k = 0; k < 3; k++) {
      cam.position.copy(target).add(off); cam.lookAt(target); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      let over = 1;
      for (const m of marks) { const ndc = m.clone().project(cam); over = Math.max(over, Math.abs(ndc.x) / 0.96, Math.abs(ndc.y) / 0.97); }
      if (over <= 1.001) break;
      off.multiplyScalar(over);
    }
    cam.position.copy(target).add(off); cam.lookAt(target); cam.updateProjectionMatrix();
    const dist = off.length();
    // studio backdrop for the menu heroes; busts (pub) keep their cutout over the pub's own art
    ctx.backdrop.visible = !o.bust && o.bg !== false;
    if (ctx.backdrop.visible) placeBackdrop(ctx, dist, cam.aspect);
    ctx.rimR.color.setHex(0xE8B64C);
    gl.clear(); gl.render(scene, cam);
    let url = null;
    try { url = canvas.toDataURL('image/webp', 0.9); if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/png'); } catch (e) { /* ignore */ }
    if (ball) rig.bone.hand_R.remove(ball);
    rig.group.rotation.y = 0;
    gl.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    if (url) heroCache.set(key, url); // never cache a failed readback: it would stick as null forever
    return url;
  }

  // ready(cb) -> Promise<boolean>, settles exactly once:
  //   true  — the athlete data has decoded and hero()/urlFor() can render right now
  //   false — portraits are definitively unavailable for this session (no WebGL / no athlete data)
  // hero() returns null until then (cold start). Callers that render heroes into their HTML
  // (VS announcements, next-match panels) can do:
  //   R.Portraits.ready((ok) => { if (ok) rerender(); });
  let readyP = null;
  function ready(cb) {
    if (!readyP) {
      readyP = new Promise((resolve) => {
        let tries = 0;
        (function poll() {
          if (failed) return resolve(false);
          if (R.Athlete && R.Athlete.isReady()) return resolve(supported());
          if (R.Athlete && R.Athlete.ready) return R.Athlete.ready().then(() => resolve(supported()), () => resolve(false));
          if (++tries > 400) return resolve(false); // ~40 s: the data script never arrived
          setTimeout(poll, 100);
        })();
      });
    }
    const p = readyP.then((ok) => !!ok);
    if (cb) p.then(cb);
    return p;
  }

  function pump() {
    if (busy) return;
    busy = true;
    const step = () => {
      const id = queue.shift();
      if (!id) { busy = false; return; }
      const card = R.cardById && R.cardById(id);
      let url = null;
      if (card && !cache.has(id)) {
        try { url = render(card); } catch (e) { console.warn('portrait failed', e); failed = true; }
        if (url) cache.set(id, url);
      }
      const imgs = waiting.get(id) || []; waiting.delete(id);
      const u = cache.get(id);
      for (const img of imgs) if (u) apply(img, u);
      if (failed) { busy = false; return; }
      (root.requestIdleCallback ? (f) => root.requestIdleCallback(f, { timeout: 120 }) : (f) => setTimeout(f, 16))(step);
    };
    step();
  }

  function apply(img, url) {
    img.src = url;
    img.closest('.rc') && img.closest('.rc').classList.add('has-photo');
  }

  // fill one <img class="rc-photo" data-pid>
  function hydrateImg(img) {
    if (img.dataset.done) return;
    img.dataset.done = '1';
    const id = img.dataset.pid;
    const photo = photoOf(id);
    if (photo) { img.classList.add('is-real'); apply(img, photo); return; }
    img.classList.add('is-blank'); apply(img, BLANK); return;
    if (!waiting.has(id)) { waiting.set(id, []); queue.push(id); }
    waiting.get(id).push(img);
    // cards on screen first: the ones in an open pack or a walkout jump the queue
    if (img.closest('.po, .wo-cardwrap')) { const i = queue.indexOf(id); if (i > 0) { queue.splice(i, 1); queue.unshift(id); } }
    if (R.Athlete && R.Athlete.ready) R.Athlete.ready().then(pump, () => {});
  }
  function hydrate(rootEl) { (rootEl || document).querySelectorAll('img.rc-photo[data-pid]:not([data-done])').forEach(hydrateImg); }
  // portrait for a card id, rendered now if needed (used by the walkout)
  function urlFor(id) {
    if (photoOf(id)) return photoOf(id);
    return BLANK;
    if (cache.has(id)) return cache.get(id);
    if (!supported() || !R.Athlete.isReady()) return null;
    const card = R.cardById && R.cardById(id);
    if (!card) return null;
    try { const u = render(card); if (u) cache.set(id, u); return u; } catch (e) { failed = true; return null; }
  }

  if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches && n.matches('img.rc-photo[data-pid]')) hydrateImg(n);
        else if (n.querySelector) hydrate(n);
      }
    });
    const start = () => mo.observe(document.body, { childList: true, subtree: true });
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  R.Portraits = { hydrate, urlFor, hero, ready, kitFor, supported, cache, _ctx: () => ensureCtx(), _render: (c) => render(c) };
})(typeof window !== 'undefined' ? window : globalThis);
