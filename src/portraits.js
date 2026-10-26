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
    gl.outputEncoding = THREE.sRGBEncoding; gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.92;
    gl.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    // soft studio environment for reflections
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), new THREE.MeshBasicMaterial({ color: 0x5a6070, side: THREE.BackSide })));
    const panel = (x, y, z, s, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 1.5, 0); env.add(m); };
    panel(-4, 4, 5, 5, 0xffffff); panel(5, 3, -3, 4, 0xbfd6ff); panel(-5, 2, -3, 3, 0xffe2c0);
    const pm = new THREE.PMREMGenerator(gl);
    if (!root.__noenv) scene.environment = pm.fromScene(env, 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a241e, 0.35));
    const key = new THREE.DirectionalLight(0xfff0de, 1.25); key.position.set(-1.6, 2.4, 2.2); scene.add(key);
    const rimL = new THREE.DirectionalLight(0xbcd4ff, 1.1); rimL.position.set(-2.5, 2.2, -2.2); scene.add(rimL);
    const rimR = new THREE.DirectionalLight(0xffffff, 1.0); rimR.position.set(2.6, 2.0, -1.6); scene.add(rimR);
    const fill = new THREE.DirectionalLight(0xffffff, 0.22); fill.position.set(2, 1.2, 3); scene.add(fill);
    const cam = new THREE.PerspectiveCamera(19, W / H, 0.1, 20);
    const rig = R.Athlete.create();
    scene.add(rig.group);
    rig.mat.envMapIntensity = 0.55;
    return { gl, canvas, scene, cam, rig, key, rimL, rimR, fill };
  }

  function kitFor(card) {
    const icon = card.rarity === 'icon';
    const team = (!icon && card.teamId && R.teamById && R.teamById(card.teamId)) || natTeam(card.nat);
    const c = (team && team.colors) || card.colors || { primary: '#334', secondary: '#ddd' };
    const kit = { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary, text: c.text || '#fff' };
    return { kit, team, pattern: R.Kit ? R.Kit.patternOf(team || { id: card.teamId || card.nat, name: card.team || '' }) : 'band' };
  }

  function render(card) {
    if (!ctx) ctx = setup();
    const { gl, canvas, scene, cam, rig } = ctx;
    const icon = card.rarity === 'icon';
    const { kit, team, pattern: pat } = kitFor(card);
    const sc = rig.shirtCanvas.getContext('2d');
    R.Kit.drawShirt(sc, kit, pat, { name: card.name, num: ({ PR: 1, HK: 2, LK: 4, FL: 6, N8: 8, SH: 9, FH: 10, CE: 12, WG: 11, FB: 15 })[card.pos] || 7 }, team || {});
    rig.shirtTex.needsUpdate = true;
    rig.setKit({ shorts: kit.shorts, socks: kit.socks, stripe: kit.stripe, boot: '#16161a', sole: '#eeeeee' });
    const look = R.Athlete.lookFor({ name: card.name, nat: card.nat, pos: card.pos });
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
    // frame the head and shoulders from the actual head position
    const hp = new THREE.Vector3();
    rig.mesh.updateMatrixWorld(true);
    rig.bone.head.getWorldPosition(hp);
    const top = hp.y + 0.24, bottom = hp.y - 0.56;
    const cy = (top + bottom) / 2, dist = ((top - bottom) / 2) / Math.tan((cam.fov / 2) * Math.PI / 180);
    cam.position.set(hp.x + 0.02, cy + 0.06, hp.z + dist);
    cam.lookAt(hp.x, cy, hp.z);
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
    if (!ctx) ctx = setup();
    const { gl, canvas, scene, cam, rig } = ctx;
    const w = o.w || 600, h = o.h || 800;
    gl.setSize(w, h, false); cam.aspect = w / h;
    const kit = Object.assign({ main: '#111A2E', stripe: '#E8B64C', shorts: '#0A0E1A', socks: '#111A2E' }, o.kit || {});
    const sc = rig.shirtCanvas.getContext('2d');
    R.Kit.drawShirt(sc, Object.assign({ text: '#fff' }, kit), o.pattern || 'band', { name: o.name || 'Sevens', num: o.num || 7 }, o.team || { short: o.crest || '7S' });
    rig.shirtTex.needsUpdate = true;
    rig.setKit({ shorts: kit.shorts, socks: kit.socks, stripe: kit.stripe, boot: o.boot || '#E8B64C', sole: '#0A0D14' });
    const look = R.Athlete.lookFor({ name: o.name || 'Sevens Hero', nat: o.nat || 'FRA', pos: o.pos || 'CE' });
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
    // frame the whole body
    rig.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.mesh);
    const hp = new THREE.Vector3(); rig.bone.head.getWorldPosition(hp);
    // o.bust: head-and-torso framing (pub menu), otherwise the whole body
    const top = o.bust ? hp.y + 0.24 : hp.y + 0.3, bottom = o.bust ? hp.y - 1.0 : -0.05, cy = (top + bottom) / 2;
    const dist = ((top - bottom) / 2) / Math.tan((cam.fov / 2) * Math.PI / 180) * (o.zoom || 1.08);
    cam.position.set(0.15, cy + (o.bust ? 0.05 : 0.15), dist); cam.lookAt(0, cy, 0); cam.updateProjectionMatrix();
    ctx.rimR.color.setHex(0xE8B64C);
    gl.clear(); gl.render(scene, cam);
    let url = null;
    try { url = canvas.toDataURL('image/webp', 0.9); if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/png'); } catch (e) { /* ignore */ }
    if (ball) rig.bone.hand_R.remove(ball);
    rig.group.rotation.y = 0;
    gl.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    heroCache.set(key, url);
    return url;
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
    if (cache.has(id)) { apply(img, cache.get(id)); return; }
    if (!supported()) return;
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

  R.Portraits = { hydrate, urlFor, hero, kitFor, supported, cache, _ctx: () => ctx || (ctx = setup()), _render: (c) => render(c) };
})(typeof window !== 'undefined' ? window : globalThis);
