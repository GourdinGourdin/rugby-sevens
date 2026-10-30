// "3ème mi-temps" HUD: the DOM layer over the three.js pub (plates, rhythm modules, shot timing bars,
// callouts, chants, panels for the bar ladder / versus / results, achievement toasts). Styles are
// injected once (brand palette: ink, gold, crimson, ivory, cobalt). No game rules here: pint3d.js
// pushes a view model into update() every frame. Load before src/pint3d.js.
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const Rugby = root.Rugby = root.Rugby || {};
  const P = (s) => (Rugby.I18n ? Rugby.I18n.p(s) : s);
  const tr = (f, e, v) => (Rugby.I18n ? Rugby.I18n.tr(f, e, v) : f);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const CSS = `
.pq-hud { --ink:#0A0E1A; --ink2:#111A2E; --gold:#E8B64C; --gold2:#F5D58A; --red:#E5484D; --ivory:#F4EFE6; --cobalt:#3B6CFF;
  --line: rgba(244,239,230,.10); --muted: rgba(244,239,230,.62); --dim: rgba(244,239,230,.38);
  --disp: 'Bebas Neue', Impact, 'Arial Narrow', sans-serif; --body: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
  position:absolute; inset:0; pointer-events:none; font-family:var(--body); color:var(--ivory); overflow:hidden; user-select:none; -webkit-user-select:none; }
.pq-hud * { box-sizing:border-box; }
.pq-hud .hidden { display:none !important; }
.pq-hud.noanim *, .pq-hud.noanim { animation: none !important; transition: none !important; }
.pq-glass { background: linear-gradient(180deg, rgba(17,26,46,.86), rgba(10,14,26,.80)); border:1px solid var(--line); box-shadow: 0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.05); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }

/* ---- top: plates + round ---- */
.pq-top { position:absolute; left:16px; right:16px; top:14px; display:grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); gap:14px; align-items:start; transition: opacity .35s, transform .35s; }
.pq-hud.calm .pq-top, .pq-hud.calm .pq-mod { opacity:0; transform: translateY(-10px); }
.pq-hud.calm .pq-mod { transform: translateY(10px); }
.pq-plate { width:min(360px, 100%); border-radius:16px; padding:10px 14px 12px; position:relative; overflow:hidden; }
.pq-p1 { justify-self:end; }
.pq-plate::before { content:''; position:absolute; top:0; bottom:0; width:4px; background:var(--pc); box-shadow: 0 0 18px var(--pc); }
.pq-p0::before { left:0; } .pq-p1::before { right:0; }
.pq-id { display:flex; align-items:center; gap:10px; }
.pq-p1 .pq-id { flex-direction:row-reverse; text-align:right; }
.pq-av { flex:0 0 38px; height:38px; border-radius:12px; display:grid; place-items:center; font:400 24px/1 var(--disp); color:var(--ink); background: linear-gradient(160deg, var(--ivory), var(--pc)); box-shadow: inset 0 -3px 0 rgba(0,0,0,.18); }
.pq-who { min-width:0; flex:1; }
.pq-name { font:400 26px/1.08 var(--disp); padding-top:2px; letter-spacing:1.2px; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pq-nick { font-size:10.5px; font-weight:700; letter-spacing:1.6px; text-transform:uppercase; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pq-pips { display:flex; gap:6px; }
.pq-pips i { width:16px; height:16px; border-radius:50%; border:2px solid rgba(232,182,76,.55); transition: .3s; }
.pq-pips i.on { background: radial-gradient(circle at 35% 30%, var(--gold2), var(--gold) 55%, #9a6b12); border-color:var(--gold2); box-shadow:0 0 12px rgba(232,182,76,.8); }
.pq-meter { display:flex; align-items:center; gap:10px; margin-top:9px; }
.pq-p1 .pq-meter { flex-direction:row-reverse; }
.pq-tube { position:relative; flex:1; height:16px; border-radius:99px; background: rgba(244,239,230,.07); border:1px solid rgba(244,239,230,.10); overflow:hidden; }
.pq-tube b { position:absolute; top:0; bottom:0; left:0; width:100%; transform-origin:left center; background: linear-gradient(180deg, #F5C25A, #D9861A 60%, #A85E0C); box-shadow: inset 0 2px 0 rgba(255,255,255,.25); transition: transform .08s linear; }
.pq-p1 .pq-tube b { transform-origin:right center; }
.pq-tube b::after { content:''; position:absolute; top:0; bottom:0; right:-2px; width:9px; background: var(--ivory); border-radius: 0 99px 99px 0; opacity:.9; }
.pq-p1 .pq-tube b::after { right:auto; left:-2px; border-radius: 99px 0 0 99px; }
.pq-tube.shots b { background: linear-gradient(180deg, #E86A4A, #A8261A); }
.pq-tube .ticks { position:absolute; inset:0; background: repeating-linear-gradient(90deg, transparent 0 calc(20% - 2px), rgba(10,14,26,.85) calc(20% - 2px) 20%); }
.pq-pct { font:400 24px/1 var(--disp); min-width:54px; text-align:right; font-variant-numeric: tabular-nums; }
.pq-p1 .pq-pct { text-align:left; }
.pq-plate.cul { border-color: rgba(232,182,76,.7); box-shadow: 0 0 0 1px rgba(232,182,76,.4), 0 0 36px rgba(232,182,76,.3); }
.pq-plate.won { border-color: rgba(245,213,138,.9); box-shadow: 0 0 0 1px rgba(245,213,138,.6), 0 0 50px rgba(232,182,76,.45); }
.pq-tag { position:absolute; top:10px; font:400 15px/1 var(--disp); letter-spacing:1px; padding:3px 8px 2px; border-radius:6px; color:var(--ink); background: linear-gradient(180deg, var(--gold2), var(--gold)); opacity:0; transform: scale(.7); transition:.2s; }
.pq-p0 .pq-tag { right:12px; } .pq-p1 .pq-tag { left:12px; }
.pq-plate.cul .pq-tag { opacity:1; transform:none; }
.pq-center { text-align:center; min-width:220px; border-radius:16px; padding:8px 18px 10px; }
.pq-round { font-size:10.5px; font-weight:800; letter-spacing:2.4px; color:var(--gold); text-transform:uppercase; }
.pq-drink { font:400 22px/1.05 var(--disp); letter-spacing:1.4px; margin-top:2px; white-space:nowrap; }
.pq-drink small { font:600 11px var(--body); letter-spacing:.5px; color:var(--muted); margin-left:4px; }
.pq-score { display:flex; justify-content:center; align-items:center; gap:12px; font:400 44px/1 var(--disp); margin-top:2px; }
.pq-score span { color:var(--dim); font-size:30px; }
.pq-score b { font-weight:400; min-width:24px; }
.pq-score b.s0 { color: #BFD0FF; } .pq-score b.s1 { color: #FFC2C4; }
.pq-clock { font: 600 12px var(--body); color: var(--muted); font-variant-numeric: tabular-nums; letter-spacing:.5px; }

/* ---- bottom: rhythm modules ---- */
.pq-mod { position:absolute; bottom:16px; display:flex; align-items:center; gap:14px; border-radius:20px; padding:12px 16px 12px 12px; transition: opacity .35s, transform .35s; }
.pq-m0 { left:16px; } .pq-m1 { right:16px; flex-direction:row-reverse; padding:12px 12px 12px 16px; }
.pq-ring { position:relative; width:104px; height:104px; flex:0 0 104px; }
.pq-ring svg { position:absolute; inset:0; overflow:visible; }
.pq-ring .trk { fill:none; stroke: rgba(244,239,230,.08); stroke-width:9; }
.pq-ring .band { fill:none; stroke: var(--gold); stroke-width:9; opacity:.85; }
.pq-ring .hot { fill:none; stroke: var(--red); stroke-width:9; opacity:.55; stroke-dasharray: 3 3; }
.pq-ring .arc { fill:none; stroke: var(--ivory); stroke-width:9; stroke-linecap:round; opacity:.9; }
.pq-ring .needle { fill: #fff; filter: drop-shadow(0 0 6px rgba(255,255,255,.9)); }
.pq-ring .flash { fill:none; stroke-width:3; opacity:0; }
.pq-ring .core { position:absolute; inset:18px; border-radius:50%; display:grid; place-items:center; text-align:center; background: radial-gradient(circle at 50% 35%, rgba(244,239,230,.10), rgba(10,14,26,.6)); border:1px solid rgba(244,239,230,.08); transition: transform .05s; }
.pq-judge { font:400 19px/1 var(--disp); letter-spacing:1px; color:var(--muted); }
.pq-judge.perfect { color: var(--gold2); text-shadow: 0 0 14px rgba(232,182,76,.8); }
.pq-judge.good { color: #BFD0FF; } .pq-judge.miss { color: #FF9A9D; }
.pq-key { font-size:9.5px; font-weight:800; letter-spacing:1.4px; color:var(--dim); margin-top:3px; }
.pq-side { display:flex; flex-direction:column; gap:7px; width:200px; }
.pq-combo { display:flex; align-items:baseline; gap:6px; height:30px; }
.pq-m1 .pq-combo { flex-direction:row-reverse; }
.pq-combo b { font:400 32px/1 var(--disp); font-variant-numeric: tabular-nums; transition: transform .08s; }
.pq-combo span { font-size:10px; font-weight:800; letter-spacing:2px; color:var(--muted); }
.pq-combo em { font: 400 18px/1 var(--disp); font-style:normal; color:var(--ink); background: linear-gradient(180deg, var(--gold2), var(--gold)); border-radius:6px; padding:3px 7px 1px; margin-left:auto; opacity:0; transform: scale(.8); transition:.2s; }
.pq-m1 .pq-combo em { margin-left:0; margin-right:auto; }
.pq-combo.t1 em, .pq-combo.t2 em, .pq-combo.t3 em { opacity:1; transform:none; }
.pq-combo.t3 b { color: var(--gold2); text-shadow: 0 0 16px rgba(232,182,76,.7); }
.pq-combo.zero b { color: var(--dim); }
.pq-trail { display:flex; gap:3px; height:6px; }
.pq-m1 .pq-trail { flex-direction:row-reverse; }
.pq-trail i { flex:1; border-radius:3px; background: rgba(244,239,230,.08); transition: background .1s; }
.pq-trail i.perfect { background: var(--gold); box-shadow: 0 0 6px rgba(232,182,76,.7); } .pq-trail i.good { background: var(--cobalt); } .pq-trail i.miss { background: var(--red); }
.pq-lab { display:flex; justify-content:space-between; font-size:9.5px; font-weight:800; letter-spacing:1.6px; color:var(--muted); text-transform:uppercase; margin-bottom:3px; }
.pq-lab em { font-style:normal; color: var(--gold2); }
.pq-lab em.bad { color: #FF9A9D; }
.pq-breath { position:relative; height:10px; border-radius:99px; background: rgba(244,239,230,.07); overflow:visible; }
.pq-breath b { position:absolute; left:0; top:0; bottom:0; border-radius:99px; background: linear-gradient(90deg, #2E5BE0, #7FA6FF); }
.pq-breath .win { position:absolute; top:-3px; bottom:-3px; border:1.5px solid var(--gold); border-radius:5px; background: rgba(232,182,76,.18); box-shadow: 0 0 10px rgba(232,182,76,.35); opacity:.45; transition: opacity .15s; }
.pq-breath .over { position:absolute; top:0; bottom:0; border-radius:0 99px 99px 0; background: linear-gradient(90deg, var(--gold), var(--gold2)); box-shadow: 0 0 10px rgba(232,182,76,.7); }
.pq-mod.breathing .pq-breath .win { opacity:1; animation: pqPulse .5s infinite alternate; }
.pq-mod.low .pq-breath b { background: linear-gradient(90deg, var(--red), #FF9A9D); }
.pq-mod.low .pq-lab .bl { color: #FF9A9D; }
.pq-shotbar { display:none; }
.pq-mod.shots .pq-shotbar { display:block; } .pq-mod.shots .pq-beat { display:none; }
.pq-mod.shots .pq-ring .arc, .pq-mod.shots .pq-ring .band, .pq-mod.shots .pq-ring .hot, .pq-mod.shots .pq-ring .needle { display:none; }
.pq-strack { position:relative; height:22px; border-radius:8px; background: rgba(244,239,230,.07); border:1px solid rgba(244,239,230,.1); overflow:hidden; }
.pq-strack .z { position:absolute; top:0; bottom:0; background: rgba(59,108,255,.35); border-left:2px solid var(--cobalt); border-right:2px solid var(--cobalt); }
.pq-strack .zp { position:absolute; top:0; bottom:0; background: linear-gradient(180deg, var(--gold2), var(--gold)); opacity:.9; }
.pq-strack .mk { position:absolute; top:-2px; bottom:-2px; width:4px; margin-left:-2px; background:#fff; border-radius:2px; box-shadow:0 0 10px #fff; }
.pq-strack.lock .mk { opacity:.3; }
.pq-sglasses { display:flex; gap:6px; margin-top:8px; }
.pq-m1 .pq-sglasses { flex-direction:row-reverse; }
.pq-sglasses i { width:16px; height:20px; border-radius:2px 2px 5px 5px; border:2px solid rgba(244,239,230,.4); background: linear-gradient(180deg, transparent 25%, #C2401E 25%); }
.pq-sglasses i.done { background:none; opacity:.35; transform: rotate(180deg); }
.pq-sglasses i.perfect { border-color: var(--gold); } .pq-sglasses i.good { border-color: var(--cobalt); } .pq-sglasses i.near, .pq-sglasses i.miss { border-color: var(--red); }

/* combo heat on the rhythm module, judgement pop */
.pq-mod { --heat: rgba(232,182,76,0); }
.pq-mod.t1 { border-color: rgba(232,182,76,.35); }
.pq-mod.t2 { border-color: rgba(232,182,76,.6); box-shadow: 0 14px 40px rgba(0,0,0,.45), 0 0 26px rgba(232,182,76,.22); }
.pq-mod.t3 { border-color: var(--gold2); animation: pqHeat .45s infinite alternate; }
@keyframes pqHeat { from { box-shadow: 0 14px 40px rgba(0,0,0,.45), 0 0 22px rgba(232,182,76,.3); } to { box-shadow: 0 14px 40px rgba(0,0,0,.45), 0 0 44px rgba(232,182,76,.55); } }
.pq-judge.pop { animation: pqPop .22s cubic-bezier(.2,1.6,.4,1); }
.pq-judge.perfect.pop { animation: pqPopBig .26s cubic-bezier(.2,1.8,.4,1); }
@keyframes pqPop { from { transform: scale(1.35); } }
@keyframes pqPopBig { from { transform: scale(1.6); filter: brightness(1.6); } }
.pq-edge { position:absolute; top:0; bottom:0; width:38%; opacity:0; transition: opacity .3s; pointer-events:none; }
.pq-edge.e0 { left:0; background: radial-gradient(120% 70% at 0% 50%, rgba(232,182,76,.34), transparent 60%); }
.pq-edge.e1 { right:0; background: radial-gradient(120% 70% at 100% 50%, rgba(232,182,76,.34), transparent 60%); }
.pq-edge.on { opacity:1; animation: pqEdge .5s infinite alternate; }
@keyframes pqEdge { from { filter: brightness(.7); } to { filter: brightness(1.25); } }
.pq-hud.calm .pq-edge { opacity:0 !important; }

/* ---- centre words, callouts, chants, bubbles ---- */
.pq-big { position:absolute; left:50%; top:44%; font:400 clamp(96px, 17vw, 240px)/1 var(--disp); letter-spacing:4px; color:var(--ivory); white-space:nowrap; opacity:0; text-shadow: 0 10px 50px rgba(0,0,0,.7); }
.pq-big.gold { color: var(--gold2); text-shadow: 0 5px 0 #A8740E, 0 12px 44px rgba(0,0,0,.65), 0 0 60px rgba(232,182,76,.45); }
.pq-big.red { color: var(--red); }
.pq-big.small { font-size: clamp(54px, 8vw, 110px); }
.pq-call { position:absolute; bottom:150px; font:400 clamp(26px, 3.4vw, 44px)/1 var(--disp); letter-spacing:2px; white-space:nowrap; opacity:0; padding:6px 16px 3px; border-radius:12px; }
.pq-call.c0 { left:20px; transform-origin: left bottom; } .pq-call.c1 { right:20px; transform-origin: right bottom; }
.pq-call.gold { color: var(--ink); background: linear-gradient(180deg, var(--gold2), var(--gold)); box-shadow: 0 10px 30px rgba(0,0,0,.4), 0 0 30px rgba(232,182,76,.4); }
.pq-call.red { color: #fff; background: linear-gradient(180deg, #FF7276, var(--red)); box-shadow: 0 10px 30px rgba(0,0,0,.4); }
.pq-call.blue { color: #fff; background: linear-gradient(180deg, #6E92FF, var(--cobalt)); box-shadow: 0 10px 30px rgba(0,0,0,.4); }
.pq-call.ivory { color: var(--ink); background: var(--ivory); box-shadow: 0 10px 30px rgba(0,0,0,.4); }
.pq-chant { position:absolute; left:50%; top:clamp(118px, 18vh, 170px); transform: translateX(-50%); font:400 clamp(28px, 4.2vw, 54px)/1 var(--disp); letter-spacing:4px; color: var(--gold2); white-space:nowrap; opacity:0;
  text-shadow: 0 0 26px rgba(232,182,76,.55), 0 4px 16px rgba(0,0,0,.9); }
.pq-chant span { display:inline-block; }
.pq-bubble { position:absolute; left:0; top:0; font:400 30px/1 var(--disp); letter-spacing:1px; padding:7px 14px 4px; border-radius:14px; background: var(--ivory); color: var(--ink); box-shadow: 0 10px 24px rgba(0,0,0,.45); opacity:0; white-space:nowrap; max-width: 46vw; will-change: transform; backface-visibility: hidden; }
.pq-bubble.talk { font: 600 15px/1.3 var(--body); letter-spacing:0; white-space:normal; width:max-content; max-width:min(320px, 44vw); padding:10px 14px; }
.pq-bubble::after { content:''; position:absolute; left:50%; bottom:-9px; margin-left:-8px; border:8px solid transparent; border-top-color: var(--ivory); border-bottom:0; }
.pq-bubble.docked::after { bottom:auto; top:-9px; border-top-color:transparent; border-bottom:8px solid var(--ivory); border-top:0; }
.pq-bubble.red { background: #FFD5D6; color: #5A0E12; } .pq-bubble.red::after { border-top-color: #FFD5D6; }
.pq-bubble.gold { background: var(--gold2); } .pq-bubble.gold::after { border-top-color: var(--gold2); }

.pq-hint { position:absolute; left:50%; bottom:54px; transform: translateX(-50%); font-size:13px; font-weight:600; color: var(--ivory); padding:7px 16px; border-radius:99px; white-space:nowrap; max-width: calc(100% - 640px); min-width: 0; overflow:hidden; text-overflow:ellipsis; transition: opacity .3s; }
.pq-hint:empty { opacity:0; }
.pq-quit { pointer-events:auto; position:absolute; right:16px; top:auto; bottom:auto; display:none; }
.pq-btn { pointer-events:auto; cursor:pointer; font: 700 12px var(--body); letter-spacing:1.2px; color: var(--ivory); background: rgba(10,14,26,.72); border:1px solid var(--line); border-radius:99px; padding:7px 13px; backdrop-filter: blur(6px); }
.pq-btn:hover { border-color: rgba(232,182,76,.6); color: var(--gold2); }
.pq-corner { position:absolute; right:16px; bottom:auto; top:auto; }
.pq-esc { position:absolute; left:50%; top:auto; bottom:16px; transform: translateX(-50%); display:none; }
.pq-hud.menu .pq-esc { display:block; }
.pq-hud:not(.menu) .pq-esc { display:none; }
.pq-quitbtn { position:absolute; left:50%; transform:translateX(-50%); top: 132px; display:none; }

/* ---- panels: ladder, versus, results ---- */
.pq-panel { pointer-events:auto; position:absolute; left:50%; top:50%; transform: translate(-50%,-50%); width:min(980px, calc(100% - 32px)); max-height: calc(100% - 32px); overflow:auto; border-radius:24px; padding:22px 24px 18px; animation: pqIn .35s cubic-bezier(.2,.9,.3,1.2); scrollbar-width: thin; }
.pq-panel.low { top:auto; bottom:58px; transform: translateX(-50%); width:min(560px, calc(100% - 32px)); max-height: calc(100% - 200px); }
.pq-panel.right { left:auto; right:16px; top:50%; transform: translateY(-50%); width:min(440px, calc(100% - 32px)); }
.pq-panel.side { left:16px; top:16px; transform:none; width:min(600px, 54%); padding:18px 18px 14px; }
.pq-panel.side .pq-ladder, .pq-panel.side .pq-formats { grid-template-columns: repeat(2, minmax(0,1fr)); gap:10px; }
.pq-panel.side .pq-reg.boss { grid-column: span 2; }
.pq-panel.side .pq-achlist { grid-template-columns: repeat(2, minmax(0,1fr)); }
.pq-panel.side .pq-h { font-size: clamp(32px, 4vw, 48px); }
.pq-panel.side.end { left:16px; top:50%; transform: translateY(-50%); width:min(440px, calc(100% - 32px)); }
.pq-kick { font-size:10.5px; font-weight:800; letter-spacing:3px; text-transform:uppercase; color: var(--gold); }
.pq-h { font:400 clamp(34px, 5vw, 56px)/0.95 var(--disp); letter-spacing:2px; margin:4px 0 6px; }
.pq-h.gold { background: linear-gradient(180deg, #FFF2CC, var(--gold2) 40%, var(--gold) 75%, #A8740E); -webkit-background-clip:text; background-clip:text; color:transparent; }
.pq-h.red { color: #FF8E91; }
.pq-p { color: rgba(244,239,230,.82); margin:0 0 12px; line-height:1.45; font-size:14px; }
.pq-head { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; margin-bottom:14px; flex-wrap:wrap; }
.pq-chips { display:flex; gap:8px; flex-wrap:wrap; }
.pq-chip { font-size:11px; font-weight:800; letter-spacing:1.4px; text-transform:uppercase; padding:6px 10px; border-radius:99px; border:1px solid var(--line); color: var(--muted); background: rgba(244,239,230,.04); white-space:nowrap; }
.pq-chip b { color: var(--ivory); }
.pq-chip.gold { color: var(--ink); background: linear-gradient(180deg, var(--gold2), var(--gold)); border-color: transparent; }
.pq-ladder { display:grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap:12px; }
.pq-reg { position:relative; text-align:left; cursor:pointer; border-radius:18px; padding:14px 14px 12px; border:1px solid var(--line); background: linear-gradient(170deg, rgba(244,239,230,.06), rgba(244,239,230,.015)); color: var(--ivory); font: inherit; overflow:hidden; transition: transform .15s, border-color .15s, box-shadow .15s, background .15s; }
.pq-reg::before { content:''; position:absolute; right:-30px; top:-30px; width:120px; height:120px; border-radius:50%; background: var(--rc); opacity:.16; filter: blur(4px); }
.pq-reg:hover, .pq-reg.sel { border-color: rgba(232,182,76,.75); box-shadow: 0 0 0 1px rgba(232,182,76,.4), 0 14px 34px rgba(0,0,0,.45); transform: translateY(-2px); background: linear-gradient(170deg, rgba(232,182,76,.12), rgba(244,239,230,.02)); }
.pq-reg.locked { cursor:not-allowed; filter: saturate(.25); opacity:.62; }
.pq-reg.locked:hover { transform:none; border-color: var(--line); box-shadow:none; }
.pq-reg .rk { display:flex; justify-content:space-between; align-items:center; font-size:10px; font-weight:800; letter-spacing:2px; color: var(--muted); }
.pq-reg .st { color: var(--gold); letter-spacing:1px; font-size:12px; }
.pq-reg .nm { font:400 30px/0.95 var(--disp); letter-spacing:1.2px; margin-top:8px; }
.pq-reg .nk { font:400 17px/1 var(--disp); letter-spacing:1px; color: var(--gold2); }
.pq-reg .ro { font-size:12px; color: var(--muted); margin-top:4px; }
.pq-reg .sty { font-size:12px; color: rgba(244,239,230,.86); margin-top:8px; }
.pq-reg .fm { display:flex; gap:5px; margin-top:10px; flex-wrap:wrap; }
.pq-reg .fm span { font-size:10px; font-weight:800; letter-spacing:1px; text-transform:uppercase; padding:3px 7px; border-radius:6px; background: rgba(244,239,230,.07); color: rgba(244,239,230,.8); }
.pq-reg .rw { position:absolute; right:12px; bottom:11px; font: 400 18px/1 var(--disp); color: var(--gold2); letter-spacing:1px; display:flex; align-items:center; gap:5px; }
.pq-reg .rw i { width:14px; height:14px; border-radius:50%; background: radial-gradient(circle at 35% 30%, #FFF2CC, var(--gold) 50%, #9a6b12); display:inline-block; }
.pq-reg .bd { position:absolute; right:12px; top:34px; font: 400 14px/1 var(--disp); letter-spacing:1px; padding:3px 7px 2px; border-radius:6px; color: var(--ink); background: var(--gold2); transform: rotate(4deg); }
.pq-reg .lk { position:absolute; right:12px; bottom:11px; font: 400 15px/1 var(--disp); letter-spacing:1.2px; color: var(--ivory); padding:4px 8px 3px; border-radius:6px; background: rgba(10,14,26,.7); border:1px solid var(--line); }
.pq-reg.locked .rw { display:none; }
.pq-reg.boss { grid-column: span 3; display:grid; grid-template-columns: 1.1fr 1fr; gap:14px; align-items:end; }
.pq-reg.boss .nm { font-size:42px; }
.pq-formats { display:grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap:12px; }
.pq-foot { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-top:14px; color: var(--muted); font-size:12.5px; flex-wrap:wrap; }
.pq-foot kbd, .pq-panel kbd { display:inline-block; font: 700 11px var(--body); color: var(--ivory); background: rgba(244,239,230,.08); border:1px solid rgba(244,239,230,.18); border-bottom-width:2px; border-radius:6px; padding:2px 7px; margin: 0 2px; }
.pq-go { font:400 24px/1 var(--disp); letter-spacing:2px; color: var(--gold2); }
.pq-rules { display:grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap:8px; margin: 4px 0 12px; text-align:left; }
.pq-rules div { display:flex; gap:10px; align-items:flex-start; background: rgba(244,239,230,.04); border:1px solid var(--line); border-radius:12px; padding:9px 11px; font-size:12.5px; line-height:1.35; color: rgba(244,239,230,.82); }
.pq-rules i { flex:0 0 26px; height:26px; border-radius:8px; margin-top:1px; }
.pq-rules b { color: var(--ivory); } .pq-rules em { font-style:normal; color: var(--gold2); font-weight:700; }
.pq-rules .r1 { background: conic-gradient(from 200deg, rgba(244,239,230,.15) 0 30%, var(--gold) 30% 55%, var(--red) 55% 70%, transparent 70%); border-radius:50%; }
.pq-rules .r2 { background: linear-gradient(90deg, #2E5BE0 0 70%, var(--gold) 70%); }
.pq-rules .r3 { background: radial-gradient(circle at 35% 30%, #FFF2CC, var(--gold) 50%, #9a6b12); border-radius:50%; }
.pq-rules .r4 { background: linear-gradient(90deg, rgba(244,239,230,.12) 0 40%, var(--cobalt) 40% 48%, var(--gold) 48% 56%, var(--cobalt) 56% 64%, rgba(244,239,230,.12) 64%); }
.pq-rules .r5 { background: radial-gradient(circle at 50% 70%, #fff 0 22%, transparent 24%), linear-gradient(180deg, #F5C25A, #A85E0C); }
.pq-rules .r6 { background: linear-gradient(180deg, #7FA6FF, #2E5BE0); border-radius:50%; }
.pq-vs { display:grid; grid-template-columns: 1fr; gap:6px; }
.pq-vs .nk { font:400 22px/1 var(--disp); color: var(--gold2); letter-spacing:1px; }
.pq-vs .trait { display:inline-block; margin-top:8px; font-size:11px; font-weight:800; letter-spacing:1.4px; text-transform:uppercase; padding:5px 9px; border-radius:8px; color: var(--ink); background: var(--gold2); }
.pq-drinks { display:flex; gap:8px; margin: 10px 0 4px; flex-wrap:wrap; }
.pq-drinks div { flex:1; min-width:110px; border-radius:12px; padding:8px 10px; background: rgba(244,239,230,.05); border:1px solid var(--line); }
.pq-drinks div.cur { border-color: rgba(232,182,76,.8); background: rgba(232,182,76,.12); }
.pq-drinks div.w0 { border-color: rgba(59,108,255,.8); } .pq-drinks div.w1 { border-color: rgba(229,72,77,.8); }
.pq-drinks small { display:block; font-size:9.5px; font-weight:800; letter-spacing:1.6px; color: var(--muted); text-transform:uppercase; }
.pq-drinks b { font:400 20px/1.1 var(--disp); letter-spacing:1px; font-weight:400; }
.pq-drinks span { display:block; font-size:12px; color: rgba(244,239,230,.75); margin-top:2px; }
.pq-final { display:flex; justify-content:center; align-items:center; gap:16px; margin: 6px 0 12px; }
.pq-final span { font-weight:800; letter-spacing:1.4px; text-transform:uppercase; font-size:12px; color: var(--muted); }
.pq-final b { font:400 64px/1 var(--disp); font-weight:400; } .pq-final i { font-style:normal; color: var(--dim); font-size:30px; }
.pq-stats { display:grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap:8px; margin: 0 0 12px; }
.pq-stats div { border-radius:12px; padding:8px; background: rgba(244,239,230,.05); border:1px solid var(--line); text-align:center; }
.pq-stats b { display:block; font:400 26px/1 var(--disp); font-weight:400; color: var(--gold2); }
.pq-stats small { font-size:9.5px; font-weight:800; letter-spacing:1.4px; color: var(--muted); text-transform:uppercase; }
.pq-reward { display:flex; justify-content:center; align-items:center; gap:10px; margin: 0 0 12px; font: 400 30px/1 var(--disp); letter-spacing:1px; color: var(--gold2); }
.pq-reward i { width:24px; height:24px; border-radius:50%; background: radial-gradient(circle at 35% 30%, #FFF2CC, var(--gold) 50%, #9a6b12); display:inline-block; box-shadow: 0 0 16px rgba(232,182,76,.6); }
.pq-reward small { font: 700 12px var(--body); color: var(--muted); letter-spacing:.5px; }
.pq-achs { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; margin: 0 0 12px; }
.pq-achs span { font-size:12px; font-weight:700; padding:6px 10px; border-radius:10px; color: var(--ink); background: linear-gradient(180deg, var(--gold2), var(--gold)); }
.pq-unlock { margin: 0 0 12px; font-weight:700; color: #BFD0FF; }
.pq-quote { margin: 0 0 10px; padding: 8px 12px; border-left: 3px solid var(--gold); border-radius: 0 10px 10px 0; background: rgba(232,182,76,.07); font: italic 600 14px/1.4 var(--body); color: var(--ivory); }
.pq-quote small { display:block; font: 800 10px var(--body); font-style: normal; letter-spacing: 2px; text-transform: uppercase; color: var(--muted); margin-top: 3px; }
.pq-h.red + .pq-quote { border-left-color: var(--red); background: rgba(229,72,77,.08); }
.pq-actions { display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin-top:4px; }
.pq-act { pointer-events:auto; cursor:pointer; font: 400 20px/1 var(--disp); letter-spacing:1.5px; padding:11px 18px 9px; border-radius:12px; border:1px solid var(--line); color: var(--ivory); background: rgba(244,239,230,.06); }
.pq-act.pri { color: var(--ink); border-color: transparent; background: linear-gradient(180deg, var(--gold2), var(--gold)); box-shadow: 0 10px 26px rgba(232,182,76,.25); }
.pq-act:hover { filter: brightness(1.1); }
.pq-act kbd { margin-left:6px; vertical-align: 2px; }
.pq-act.pri kbd { color: var(--ink); background: rgba(10,14,26,.12); border-color: rgba(10,14,26,.25); }
.pq-achlist { display:grid; grid-template-columns: repeat(5, minmax(0,1fr)); gap:6px; margin-top:12px; }
.pq-achlist div { border-radius:10px; padding:7px 8px; font-size:11px; line-height:1.25; color: var(--dim); background: rgba(244,239,230,.03); border:1px dashed rgba(244,239,230,.12); }
.pq-achlist div b { display:block; font-size:11.5px; color: rgba(244,239,230,.55); }
.pq-achlist div.on { color: rgba(244,239,230,.75); border-style:solid; border-color: rgba(232,182,76,.45); background: rgba(232,182,76,.08); }
.pq-achlist div.on b { color: var(--gold2); }

.pq-toast { position:absolute; left:50%; top:16px; transform: translate(-50%, -140%); display:flex; align-items:center; gap:12px; padding:10px 16px 10px 12px; border-radius:14px; transition: transform .45s cubic-bezier(.2,.9,.3,1.2); z-index:5; }
.pq-toast.on { transform: translate(-50%, 0); }
.pq-toast i { width:34px; height:34px; border-radius:10px; background: radial-gradient(circle at 35% 30%, #FFF2CC, var(--gold) 50%, #9a6b12); box-shadow: 0 0 18px rgba(232,182,76,.5); }
.pq-toast small { display:block; font-size:9.5px; font-weight:800; letter-spacing:2px; color: var(--gold); text-transform:uppercase; }
.pq-toast b { font:400 22px/1 var(--disp); letter-spacing:1px; font-weight:400; }
.pq-toast span { display:block; font-size:12px; color: var(--muted); }

@keyframes pqIn { from { opacity:0; transform: translate(-50%,-46%) scale(.96); } }
.pq-panel.side { animation-name: pqInL; } @keyframes pqInL { from { opacity:0; transform: translateX(-30px); } }
.pq-panel.side.end { animation-name: pqInR; }
.pq-panel.low { animation-name: pqInLow; } @keyframes pqInLow { from { opacity:0; transform: translate(-50%, 20px); } }
.pq-panel.right { animation-name: pqInR; } @keyframes pqInR { from { opacity:0; transform: translate(30px, -50%); } }
@keyframes pqPulse { from { box-shadow: 0 0 4px rgba(232,182,76,.3); } to { box-shadow: 0 0 16px rgba(232,182,76,.9); } }

.pq-x { position:absolute; left:50%; transform:translateX(-50%); bottom:12px; }
.pq-hud.ended .pq-x { display:none; }
.pq-hud.pq-touch .pq-act kbd, .pq-hud.pq-touch .pq-foot kbd { display:none; }
@media (max-width: 900px) {
  .pq-ladder { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .pq-reg.boss { grid-column: span 2; grid-template-columns: 1fr; }
  .pq-formats { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .pq-side { width:150px; } .pq-ring { width:84px; height:84px; flex-basis:84px; }
  .pq-hint { display:none; }
  .pq-achlist { grid-template-columns: repeat(2, minmax(0,1fr)); }
}
@media (max-width: 640px) {
  .pq-top { left:8px; right:8px; top:8px; gap:6px; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); }
  .pq-plate { padding:8px 10px 9px; border-radius:12px; } .pq-av { display:none; } .pq-name { font-size:19px; } .pq-nick { display:none; }
  .pq-pct { font-size:18px; min-width:38px; } .pq-pips i { width:11px; height:11px; }
  .pq-center { min-width:0; padding:6px 10px; } .pq-drink { font-size:16px; } .pq-drink small, .pq-round { display:none; } .pq-score { font-size:30px; }
  .pq-mod { bottom:8px; padding:8px; gap:8px; border-radius:14px; } .pq-m0 { left:8px; } .pq-m1 { right:8px; }
  .pq-side { width: calc(50vw - 110px); } .pq-ring { width:64px; height:64px; flex-basis:64px; } .pq-ring .core { inset:12px; } .pq-judge { font-size:13px; } .pq-key { display:none; }
  .pq-combo b { font-size:22px; } .pq-combo span { display:none; } .pq-lab { font-size:8.5px; }
  .pq-ladder { grid-template-columns: 1fr; } .pq-reg.boss { grid-column: span 1; }
  .pq-rules { grid-template-columns: 1fr; } .pq-stats { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .pq-vs .pq-p { display:none; } .pq-drinks div { min-width:0; padding:7px 8px; } .pq-drinks b { font-size:17px; }
  .pq-panel { padding:16px 16px 14px; border-radius:18px; } .pq-panel.low { bottom:52px; }
  .pq-panel.right, .pq-panel.side.end { top:auto; bottom:14px; left:50%; right:auto; transform:translateX(-50%); width:calc(100% - 24px); max-height:64%; animation-name: pqInLow; }
  .pq-panel .pq-final { margin:2px 0 8px; } .pq-panel .pq-final b { font-size:48px; }
  .pq-lab:has(em:not(:empty)) .bl { display:none; } .pq-lab em { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .pq-hud:not(.calm) .pq-x { top:96px; bottom:auto; left:auto; right:8px; transform:none; padding:5px 9px; font-size:10px; }
  .pq-call { bottom:96px; font-size:22px; } .pq-call.c0 { left:8px; } .pq-call.c1 { right:8px; }
}
`;
  function injectCSS() {
    if (document.getElementById('pq-css')) return;
    const st = document.createElement('style'); st.id = 'pq-css'; st.textContent = CSS;
    document.head.appendChild(st);
  }

  // the tempo ring: an arc from 225° (0 taps/s) clockwise through 270° to 14 taps/s
  const GMAX = 14, A0 = 135, SWEEP = 270, R = 44;
  const polar = (a) => { const r = a * Math.PI / 180; return [52 + R * Math.cos(r), 52 + R * Math.sin(r)]; };
  const arcPath = (v0, v1) => {
    const a0 = A0 + SWEEP * clamp(v0 / GMAX, 0, 1), a1 = A0 + SWEEP * clamp(v1 / GMAX, 0, 1);
    const [x0, y0] = polar(a0), [x1, y1] = polar(a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };

  class PintHUD {
    constructor(container, o) {
      injectCSS();
      this.o = o; // { tune, keys: [k0,k1], colors }
      const T = o.tune;
      const el = this.root = document.createElement('div');
      el.className = 'pq-hud calm';
      const plate = (i) => `
        <div class="pq-plate pq-glass pq-p${i}" style="--pc:${o.colors[i]}">
          <div class="pq-id"><div class="pq-av"></div><div class="pq-who"><div class="pq-name"></div><div class="pq-nick"></div></div><div class="pq-pips"><i></i><i></i></div></div>
          <div class="pq-meter"><div class="pq-tube"><b></b><span class="ticks"></span></div><span class="pq-pct">100%</span></div>
          <span class="pq-tag">${P('CUL SEC ×2')}</span>
        </div>`;
      const mod = (i) => `
        <div class="pq-mod pq-glass pq-m${i}">
          <div class="pq-ring">
            <svg viewBox="0 0 104 104"><path class="trk" d="${arcPath(0, GMAX)}"/><path class="hot" d="${arcPath(T.bloatOver, GMAX)}"/><path class="band" d="${arcPath(T.band[0], T.band[1])}"/>
              <path class="arc" d=""/><circle class="needle" r="5" cx="0" cy="0"/><circle class="flash" cx="52" cy="52" r="34"/></svg>
            <div class="core"><div><div class="pq-judge">${P('PRÊT')}</div><div class="pq-key">${esc(o.keys[i])}</div></div></div>
          </div>
          <div class="pq-side">
            <div class="pq-beat">
              <div class="pq-combo zero"><b>0</b><span>COMBO</span><em>×1.00</em></div>
              <div class="pq-trail">${'<i></i>'.repeat(12)}</div>
            </div>
            <div class="pq-shotbar"><div class="pq-lab"><span>Shot <span class="sn">1</span>/5</span><em class="sj"></em></div><div class="pq-strack"><span class="z"></span><span class="zp"></span><span class="mk"></span></div><div class="pq-sglasses">${'<i></i>'.repeat(5)}</div></div>
            <div class="pq-bw"><div class="pq-lab"><span class="bl">${P('Souffle')}</span><em class="bv"></em></div><div class="pq-breath"><b></b><span class="over"></span><span class="win"></span></div></div>
          </div>
        </div>`;
      el.innerHTML = `
        <div class="pq-top">${plate(0)}<div class="pq-center pq-glass"><div class="pq-round"></div><div class="pq-drink"></div><div class="pq-score"><b class="s0">0</b><span>–</span><b class="s1">0</b></div><div class="pq-clock"></div></div>${plate(1)}</div>
        <div class="pq-edge e0"></div><div class="pq-edge e1"></div>
        ${mod(0)}${mod(1)}
        <div class="pq-big"></div>
        <div class="pq-call c0"></div><div class="pq-call c1"></div>
        <div class="pq-chant"></div>
        <div class="pq-bubble b0"></div><div class="pq-bubble b1"></div>
        <div class="pq-hint pq-glass"></div>
        <div class="pq-panel pq-glass hidden"></div>
        <div class="pq-toast pq-glass"><i></i><div><small>${P('Succès débloqué')}</small><b></b><span></span></div></div>
        <button class="pq-btn pq-x" type="button" style="position:absolute;right:16px;top:auto;bottom:auto"></button>`;
      container.appendChild(el);
      const q = (s) => el.querySelector(s);
      this.el = {
        plates: [0, 1].map((i) => {
          const c = q('.pq-p' + i);
          return { c, av: c.querySelector('.pq-av'), name: c.querySelector('.pq-name'), nick: c.querySelector('.pq-nick'), pips: c.querySelectorAll('.pq-pips i'),
            tube: c.querySelector('.pq-tube'), fill: c.querySelector('.pq-tube b'), ticks: c.querySelector('.ticks'), pct: c.querySelector('.pq-pct') };
        }),
        mods: [0, 1].map((i) => {
          const c = q('.pq-m' + i);
          return { c, arc: c.querySelector('.arc'), needle: c.querySelector('.needle'), flash: c.querySelector('.flash'), core: c.querySelector('.core'),
            judge: c.querySelector('.pq-judge'), combo: c.querySelector('.pq-combo'), cnum: c.querySelector('.pq-combo b'), cmul: c.querySelector('.pq-combo em'),
            trail: Array.from(c.querySelectorAll('.pq-trail i')), breath: c.querySelector('.pq-breath b'), over: c.querySelector('.pq-breath .over'),
            win: c.querySelector('.pq-breath .win'), bv: c.querySelector('.bv'), bw: c.querySelector('.pq-bw'),
            sn: c.querySelector('.sn'), sj: c.querySelector('.sj'), strack: c.querySelector('.pq-strack'), z: c.querySelector('.z'), zp: c.querySelector('.zp'), mk: c.querySelector('.mk'),
            sg: Array.from(c.querySelectorAll('.pq-sglasses i')), trailN: 0, flashT: 9, flashCol: '#fff', lastJ: '' };
        }),
        round: q('.pq-round'), drink: q('.pq-drink'), s0: q('.s0'), s1: q('.s1'), clock: q('.pq-clock'),
        big: q('.pq-big'), edges: [q('.pq-edge.e0'), q('.pq-edge.e1')], calls: [q('.pq-call.c0'), q('.pq-call.c1')], chant: q('.pq-chant'), bubbles: [q('.pq-bubble.b0'), q('.pq-bubble.b1')],
        hint: q('.pq-hint'), panel: q('.pq-panel'), toast: q('.pq-toast'), x: q('.pq-x'),
      };
      this.el.x.removeAttribute('style');
      this.topEl = q('.pq-top');
      this.el.x.className = 'pq-btn pq-x';
      this.el.x.textContent = 'ÉCHAP ✕';
      this.calls = [null, null]; this.bub = [null, null]; this.bigT = null; this.chantT = null; this.toasts = []; this.toastT = 0;
      this.time = 0;
    }
    destroy() { if (this.root.parentNode) this.root.parentNode.removeChild(this.root); }
    set calm(v) { this.root.classList.toggle('calm', !!v); }
    set menu(v) { this.root.classList.toggle('menu', !!v); }
    // who's who on the plates
    setPlayers(players) {
      players.forEach((p, i) => {
        const e = this.el.plates[i];
        e.name.textContent = p.name; e.nick.textContent = p.nick || ''; e.av.textContent = (p.name || '?').trim()[0].toUpperCase();
        e.c.style.setProperty('--pc', p.color); this.el.mods[i].c.style.setProperty('--pc', p.color);
      });
    }
    setRound(r) { // { idx, drink:{name, vol, kind, key}, score, total }
      const e = this.el;
      e.round.textContent = r.belle ? P('La belle · manche 3') : P('Manche ') + (r.idx + 1);
      e.drink.innerHTML = `${esc(r.drink.name.toUpperCase())}<small>${esc(r.drink.vol)}</small>`;
      e.s0.textContent = r.score[0]; e.s1.textContent = r.score[1];
      for (let i = 0; i < 2; i++) {
        for (let k = 0; k < 2; k++) e.plates[i].pips[k].classList.toggle('on', r.score[i] > k);
        const shots = r.drink.kind === 'shots';
        e.plates[i].tube.classList.toggle('shots', shots);
        e.plates[i].ticks.style.display = shots ? '' : 'none';
        e.mods[i].c.classList.toggle('shots', shots);
        e.mods[i].trail.forEach((t) => (t.className = '')); e.mods[i].trailN = 0;
        e.mods[i].sg.forEach((t) => (t.className = ''));
        e.mods[i].judge.textContent = P(shots ? 'VISE' : 'PRÊT'); e.mods[i].judge.className = 'pq-judge';
      }
    }
    // a tap was judged: flash the ring, push to the trail
    judge(i, j, combo) {
      const m = this.el.mods[i];
      const txt = P({ perfect: 'PARFAIT', good: 'BIEN', miss: 'RATÉ', start: 'GO !', resume: 'REPRISE', near: 'ÇA PIQUE', glou: 'GLOUGLOU' }[j] || '');
      m.judge.textContent = txt; m.judge.className = 'pq-judge ' + j;
      void m.judge.offsetWidth; m.judge.classList.add('pop'); // restart the pop
      m.flashT = 0; m.flashCol = j === 'perfect' ? '#F5D58A' : j === 'good' ? '#7FA6FF' : j === 'miss' || j === 'near' ? '#E5484D' : '#F4EFE6';
      if (j === 'perfect' || j === 'good' || j === 'miss') {
        const n = m.trail.length;
        for (let k = n - 1; k > 0; k--) m.trail[k].className = m.trail[k - 1].className;
        m.trail[0].className = j;
      }
    }
    shotJudge(i, idx, j) {
      const m = this.el.mods[i];
      if (m.sg[idx]) m.sg[idx].className = 'done ' + j;
      m.sj.textContent = P({ perfect: 'PARFAIT', good: 'BIEN', near: 'ÇA PIQUE', miss: 'RECRACHÉ' }[j] || '');
      m.sj.className = 'sj' + (j === 'near' || j === 'miss' ? ' bad' : '');
      this.judge(i, j === 'miss' ? 'miss' : j, 0);
      m.judge.textContent = P({ perfect: 'PARFAIT', good: 'BIEN', near: 'ÇA PIQUE', miss: 'RATÉ' }[j]);
    }
    big(text, dur, cls) { text = P(text); this.bigT = { text, t: 0, dur: dur || 1, cls: cls || '' }; }
    call(i, text, cls, dur) { text = P(text); this.calls[i] = { text, cls: cls || 'gold', t: 0, dur: dur || 1.3 }; }
    chant(text, dur) { text = P(text); if (!text) { this.chantT = null; return; } if (this.chantT && this.chantT.text === text) { this.chantT.dur = Math.max(this.chantT.dur, this.chantT.t + (dur || 2.5)); return; } this.chantT = { text, t: 0, dur: dur || 2.5 }; }
    bubble(i, text, cls, dur) { text = P(text); this.bub[i] = { text, cls: cls || '', t: 0, dur: dur || 1.2 }; }
    toast(a) { this.toasts.push(a); }
    hint(t) { t = P(t); if (this.el.hint.textContent !== t) this.el.hint.textContent = t; }
    panel(html, cls) {
      const p = this.el.panel;
      if (!html) { p.classList.add('hidden'); p.innerHTML = ''; return; }
      p.className = 'pq-panel pq-glass ' + (cls || '');
      p.innerHTML = html;
    }
    get panelEl() { return this.el.panel; }

    // per-frame: vm = { phase, players: [{level, rate, breath, lungs, combo, cul, won, lock, judge, shot..}], shots:[...], bubblePos: [[x,y]|null] }
    update(dt, vm) {
      this.time += dt;
      const e = this.el, T = this.o.tune;
      for (let i = 0; i < 2; i++) {
        const p = vm.players[i], pl = e.plates[i], m = e.mods[i];
        pl.fill.style.transform = `scaleX(${clamp(p.level, 0, 1).toFixed(3)})`;
        const pct = vm.shots ? (vm.shots.count - p.shot) + '/' + vm.shots.count : Math.round(clamp(p.level, 0, 1) * 100) + '%';
        if (pl.pct.textContent !== pct) pl.pct.textContent = pct;
        pl.c.classList.toggle('cul', !!p.cul && vm.phase === 'drinking');
        pl.c.classList.toggle('won', !!p.won);
        // ring: tempo arc + needle
        const r = clamp(p.rate, 0, GMAX);
        m.arc.setAttribute('d', r > 0.2 ? arcPath(0.05, r) : '');
        const inBand = r >= T.band[0] && r <= T.band[1];
        m.arc.style.stroke = r > T.bloatOver ? '#E5484D' : inBand ? '#F5D58A' : r > T.band[1] ? '#FF9A9D' : '#F4EFE6';
        const [nx, ny] = polar(A0 + SWEEP * r / GMAX);
        m.needle.setAttribute('cx', nx.toFixed(2)); m.needle.setAttribute('cy', ny.toFixed(2));
        m.flashT += dt;
        const f = clamp(m.flashT / 0.25, 0, 1);
        m.flash.style.opacity = (1 - f).toFixed(3); m.flash.style.stroke = m.flashCol;
        m.flash.setAttribute('r', (34 + f * 12).toFixed(1));
        m.core.style.transform = `scale(${(1 + 0.08 * (1 - f) * (1 - f)).toFixed(3)})`;
        if (p.lockKind && vm.phase === 'drinking' && !vm.shots) {
          const t = { false: 'FAUX DÉPART', glouglou: 'GLOUGLOU', hic: 'HIC !', choke: 'KOF KOF' }[p.lockKind] || '';
          if (t && m.judge.textContent !== t) { m.judge.textContent = t; m.judge.className = 'pq-judge miss'; }
        }
        // combo
        const tier = p.combo >= T.combo[2] ? 3 : p.combo >= T.combo[1] ? 2 : p.combo >= T.combo[0] ? 1 : 0;
        const cc = 'pq-combo t' + tier + (p.combo ? '' : ' zero');
        const heat = vm.phase === 'drinking' && !vm.shots ? tier : 0;
        if (m.heat !== heat) { m.heat = heat; for (let k = 1; k <= 3; k++) m.c.classList.toggle('t' + k, heat === k); }
        e.edges[i].classList.toggle('on', !!p.cul && vm.phase === 'drinking' && !p.done);
        if (m.combo.className !== cc) m.combo.className = cc;
        if (m.cnum.textContent !== String(p.combo)) { m.cnum.textContent = p.combo; m.cnum.style.transform = 'scale(1.18)'; } else m.cnum.style.transform = '';
        const mul = '×' + (tier ? T.comboMul[tier - 1] : 1).toFixed(2);
        if (m.cmul.textContent !== mul) m.cmul.textContent = mul;
        // breath: bar relative to the lungs, gold inspiration window, overfill
        const L = p.lungs || 1, b = clamp(p.breath / L, 0, 1.3);
        m.breath.style.width = (Math.min(1, b) / 1.25 * 100).toFixed(1) + '%';
        m.over.style.left = (1 / 1.25 * 100).toFixed(1) + '%';
        m.over.style.width = (Math.max(0, b - 1) / 1.25 * 100).toFixed(1) + '%';
        m.win.style.left = (T.inspire[0] / 1.25 * 100).toFixed(1) + '%'; m.win.style.width = ((T.inspire[1] - T.inspire[0]) / 1.25 * 100).toFixed(1) + '%';
        m.c.classList.toggle('breathing', !!p.breathing);
        m.c.classList.toggle('low', vm.phase === 'drinking' && b < 0.25 && !vm.shots);
        const bv = P(p.choke ? 'KOF !' : vm.phase === 'drinking' && b < 0.25 ? 'RESPIRE !' : p.breathing ? 'INSPIRE…' : b > 1.01 ? 'GONFLÉ À BLOC' : '');
        if (m.bv.textContent !== bv) { m.bv.textContent = bv; m.bv.className = 'bv' + (p.choke || bv === P('RESPIRE !') ? ' bad' : ''); }
        m.bw.style.display = vm.shots ? 'none' : '';
        // shots timing bar
        if (vm.shots) {
          const s = vm.shots.list[Math.min(p.shot, vm.shots.count - 1)];
          if (s) {
            m.z.style.left = ((s.c - s.w / 2) * 100).toFixed(2) + '%'; m.z.style.width = (s.w * 100).toFixed(2) + '%';
            m.zp.style.left = ((s.c - s.w * 0.2) * 100).toFixed(2) + '%'; m.zp.style.width = (s.w * 40).toFixed(2) + '%';
          }
          m.mk.style.left = (clamp(p.marker, 0, 1) * 100).toFixed(2) + '%';
          m.strack.classList.toggle('lock', !!p.lock || p.done);
          const sn = String(Math.min(vm.shots.count, p.shot + 1));
          if (m.sn.textContent !== sn) m.sn.textContent = sn;
        }
      }
      e.clock.textContent = vm.clock || '';
      if (vm.score) { const a = String(vm.score[0]), b = String(vm.score[1]); if (e.s0.textContent !== a) e.s0.textContent = a; if (e.s1.textContent !== b) e.s1.textContent = b;
        for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) e.plates[i].pips[k].classList.toggle('on', vm.score[i] > k); }
      // big words
      let big = '', cls = '', sc = 1, op = 0;
      if (vm.countdown != null) {
        const n = Math.floor(vm.countdown / 0.75), f = (vm.countdown % 0.75) / 0.75;
        big = ['3', '2', '1'][n] || ''; sc = 1.4 - 0.4 * smooth(f * 2); op = 1 - smooth((f - 0.72) * 4);
      } else if (this.bigT && this.bigT.t < this.bigT.dur) {
        const b = this.bigT; b.t += dt; const f = b.t / b.dur;
        big = b.text; cls = b.cls; sc = 0.72 + 0.32 * smooth(f * 6) + 0.04 * f; op = 1 - smooth((f - 0.72) * 3.6);
      }
      if (e.big.textContent !== big) e.big.textContent = big;
      const bc = 'pq-big ' + cls; if (e.big.className !== bc) e.big.className = bc;
      e.big.style.opacity = op.toFixed(3);
      e.big.style.transform = `translate(-50%,-50%) scale(${sc.toFixed(3)})`;
      // callouts by each player
      for (let i = 0; i < 2; i++) {
        const c = this.calls[i], ce = e.calls[i];
        if (!c || c.t > c.dur) { ce.style.opacity = '0'; continue; }
        c.t += dt;
        if (ce.textContent !== c.text) ce.textContent = c.text;
        ce.className = 'pq-call c' + i + ' ' + c.cls;
        const k = smooth(c.t * 7);
        ce.style.opacity = (k * (1 - smooth((c.t - c.dur + 0.3) / 0.3))).toFixed(3);
        ce.style.transform = `translateY(${((1 - k) * 18 - c.t * 10).toFixed(1)}px) scale(${(0.8 + 0.2 * k).toFixed(3)}) rotate(${i ? 2 : -2}deg)`;
      }
      // chant: words bounce on the beat
      const ch = this.chantT;
      if (ch && ch.t < ch.dur) {
        ch.t += dt;
        if (e.chant.dataset.t !== ch.text) { e.chant.dataset.t = ch.text; e.chant.innerHTML = ch.text.split(' ').map((w) => `<span>${esc(w)}</span>`).join(' '); }
        e.chant.style.opacity = (smooth(ch.t * 4) * (1 - smooth((ch.t - ch.dur + 0.4) / 0.4))).toFixed(3);
        const spans = e.chant.children;
        for (let k = 0; k < spans.length; k++) {
          const ph = Math.max(0, Math.sin(this.time * Math.PI * 3.2 - k * 0.7));
          spans[k].style.transform = `translateY(${(-ph * 8).toFixed(1)}px) scale(${(1 + ph * 0.06).toFixed(3)})`;
        }
      } else e.chant.style.opacity = '0';
      // speech bubbles over heads (positions come from the 3D scene)
      for (let i = 0; i < 2; i++) {
        const b = this.bub[i], be = e.bubbles[i];
        let pos = vm.heads && vm.heads[i];
        // a line from someone off screen: dock it under his plate (the plates show who is who)
        const docked = !pos && b && b.cls.includes('talk') && !this.root.classList.contains('calm'); // (plates hidden when calm)
        if (docked) { const pr = e.plates[i].c.getBoundingClientRect(), rr = this.root.getBoundingClientRect(); pos = [pr.left - rr.left + pr.width / 2, pr.bottom - rr.top + 22]; }
        if (!b || b.t > b.dur || !pos) { be.style.opacity = '0'; continue; }
        b.t += dt;
        if (be.textContent !== b.text) be.textContent = b.text;
        be.className = 'pq-bubble b' + i + ' ' + b.cls + (docked ? ' docked' : '');
        be.style.opacity = (1 - smooth((b.t - b.dur + 0.3) / 0.3)).toFixed(3);
        const rise = b.cls.includes('talk') ? 0 : b.t * 26;
        // keep the bubble on screen when the head is close to the top (close-ups) or the edges
        const bh = be.offsetHeight || 40, bw = be.offsetWidth || 120, W = this.root.clientWidth || 800;
        const topY = this.root.classList.contains('calm') ? 12 : this.topEl.getBoundingClientRect().bottom - this.root.getBoundingClientRect().top + 12; // never over the plates / scoreboard
        const y = docked ? pos[1] + bh : Math.max(pos[1] - rise, bh + topY), x = clamp(pos[0], bw / 2 + 10, W - bw / 2 - 10);
        // ease the anchor toward the head instead of pinning it every frame: the camera push-in and the head bob made it jitter
        const sp = b.sp || (b.sp = [x, y]), kf = 1 - Math.exp(-dt * 7);
        sp[0] += (x - sp[0]) * kf; sp[1] += (y - sp[1]) * kf;
        be.style.transform = `translate3d(${Math.round(sp[0])}px,${Math.round(sp[1])}px,0) translate(-50%,-100%) scale(${(0.6 + 0.4 * smooth(b.t * 8)).toFixed(3)})`;
      }
      // achievement toasts, one at a time
      if (this.toastCur) {
        this.toastT += dt;
        if (!this.calm && this.toastT < 2.6) this.toastT = 2.6; // a round starts: put it away, never over the scoreboard
        if (this.toastT > 2.6) { e.toast.classList.remove('on'); if (this.toastT > 3.1) this.toastCur = null; }
      } else if (this.toasts.length && this.calm) {
        const a = this.toastCur = this.toasts.shift(); this.toastT = 0;
        e.toast.querySelector('b').textContent = a.name + (a.reward ? '  +' + a.reward : '');
        e.toast.querySelector('span').textContent = a.desc;
        e.toast.classList.add('on');
      }
    }
  }

  Rugby.PintHUD = PintHUD;
  Rugby.PintHUD.esc = esc;
})(typeof globalThis !== 'undefined' ? globalThis : window);
