// SETTINGS screen: audio, match defaults, replays/commentary, camera and graphics, controls reference, reset progress.
(function (root) {
  'use strict';
  const R = root.Rugby, UI = R.UI, Save = R.Save;
  const $ = (id) => document.getElementById(id);
  let ctx = null, resetArmed = false;

  const segHTML = (key, opts) => `<div class="seg" role="radiogroup" data-key="${key}">${opts.map((o) => `<button role="radio" data-v="${o[0]}">${o[1]}</button>`).join('')}</div>`;
  const rowHTML = (title, sub, control) => `<div class="st-row"><div class="st-label"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${control}</div>`;
  const sw = (key) => `<button class="switch" role="switch" data-sw="${key}" aria-checked="false"><i></i></button>`;
  const kb = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join(' ');

  const CONTROLS = [
    ['Move', kb('←↑→↓') + ' / ' + kb('WASD') + ' (ZQSD on AZERTY)', 'Left stick'],
    ['Sprint', kb('Shift'), 'RT'],
    ['Pass / switch player', kb('Space'), 'A'],
    ['Pass up / down the screen', kb('J') + ' ' + kb('K'), 'LB / RB'],
    ['Sidestep', kb('E'), 'B'],
    ['Hand-off', kb('F'), 'Y'],
    ['Kick: hold for a punt, tap for a chip / dive tackle', kb('L'), 'X'],
    ['Cross-field kick (while holding kick)', kb('J') + ' ' + kb('K'), 'LB / RB'],
    ['Grubber kick', kb('G'), 'L3'],
    ['Drop goal: hold, let go in the gold', kb('H'), 'hold LT'],
    ['Lineout: call (your throw) / contest (theirs) front · middle · back', kb('J') + ' ' + kb('Space') + ' ' + kb('K'), 'LB / A / RB'],
    ['Offload in the tackle', kb('Space'), 'A'],
    ['Ruck: jackal / counter-ruck (defence)', kb('E') + ' ' + kb('F'), 'B / Y'],
    ['Ruck: quick ball / secure (attack)', kb('Space') + ' ' + kb('F'), 'A / Y'],
    ['Penalty: quick tap / kick to touch', kb('Space') + ' ' + kb('L'), 'A / X'],
    ['Pause', kb('P') + ' / ' + kb('Esc'), 'Start'],
    ['Mute sound', kb('M'), ''],
  ];

  function build() {
    $('settingsBody').innerHTML = `
      <div class="st-grid">
        <section class="cp-panel"><h3>AUDIO</h3>
          ${rowHTML('Sound', 'Effects, crowd and music. Off by default.', sw('sound'))}
          ${rowHTML('Music volume', '', '<input type="range" id="stVol" min="0" max="1" step="0.05" aria-label="Music volume">')}
        </section>
        <section class="cp-panel"><h3>MATCH DEFAULTS</h3>
          ${rowHTML('Difficulty', 'Used when you open a new match', segHTML('difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]))}
          ${rowHTML('Half length', '', segHTML('halfLength', [['120', '2 min'], ['180', '3 min'], ['300', '5 min']]))}
          ${rowHTML('Game speed', '', segHTML('timeScale', [['0.6', 'Slow'], ['0.75', 'Normal'], ['1', 'Fast']]))}
          ${rowHTML('Weather', 'Auto: about one match in five is played in the rain. A wet ball is harder to hold.', segHTML('weather', [['auto', 'Auto'], ['clear', 'Always dry'], ['rain', 'Always rain']]))}
          ${rowHTML('Instant replays', 'Replay every try', sw('replays'))}
          ${rowHTML('Commentary', 'Live lower-third lines', sw('commentary'))}
        </section>
        <section class="cp-panel"><h3>CAMERA &amp; GRAPHICS</h3>
          ${rowHTML('Camera', 'Close follows the action, High shows more pitch', segHTML('camera', [['broadcast', 'Broadcast'], ['close', 'Close'], ['high', 'High']]))}
          ${rowHTML('Graphics', 'Choose Low on slower devices', segHTML('quality', [['high', 'High'], ['low', 'Low']]))}
        </section>
        <section class="cp-panel"><h3>DATA</h3>
          ${rowHTML('Reset progress', 'Erases credits, your club, record, cup run and training. Settings are kept.', '<div id="stReset"></div>')}
        </section>
      </div>
      <section class="cp-panel st-controls"><h3>CONTROLS</h3>
        <div class="tbl-wrap"><table class="ctl-table"><thead><tr><th class="l">Action</th><th class="l">Keyboard</th><th class="l">Gamepad</th></tr></thead><tbody>
        ${CONTROLS.map((c) => `<tr><td class="l">${c[0]}</td><td class="l">${c[1]}</td><td class="l">${c[2] || '<span class="dim">–</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="dim">On touch screens the on-screen stick and buttons appear during matches. <button class="link" id="stTrain">Open Training</button></p>
      </section>`;
    drawReset();
  }

  function drawReset() {
    $('stReset').innerHTML = resetArmed
      ? `<span class="st-warn">Really erase everything?</span> <button class="btn-s danger" id="stYes">Yes, reset</button> <button class="btn-s" id="stNo">Cancel</button>`
      : `<button class="btn-s danger" id="stArm">Reset progress</button>`;
  }

  // reflect Save.data in the controls (also called when sound is toggled with M)
  function sync() {
    const body = $('settingsBody'); if (!body || !body.firstChild) return;
    const d = Save.data;
    for (const g of body.querySelectorAll('.seg[data-key]')) for (const b of g.children) { const on = String(b.dataset.v) === String(d[g.dataset.key]); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
    const set = (k, v) => { const e = body.querySelector(`[data-sw="${k}"]`); if (e) e.setAttribute('aria-checked', v); };
    set('sound', !d.sfxMuted); set('replays', d.replays !== false); set('commentary', d.commentary !== false);
    const vol = $('stVol'); if (vol && document.activeElement !== vol) vol.value = d.musicVol;
    UI.syncMatchSettings();
  }

  function applyRenderer() {
    const r = ctx && ctx.renderer, d = Save.data;
    if (r && r.setOptions) r.setOptions({ camera: d.camera, quality: d.quality });
  }

  UI.register('settings', {
    render() { resetArmed = false; drawReset(); sync(); },
    sync,
    init(c) {
      ctx = c;
      build();
      applyRenderer();
      const body = $('settingsBody');
      body.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const seg = b.closest('.seg[data-key]');
        if (seg) {
          const k = seg.dataset.key, raw = b.dataset.v;
          Save.set(k, k === 'halfLength' ? parseInt(raw, 10) : k === 'timeScale' ? parseFloat(raw) : raw);
          if (k === 'camera' || k === 'quality') applyRenderer();
          ctx.audio.play('menu'); sync(); return;
        }
        if (b.dataset.sw) {
          const k = b.dataset.sw;
          ctx.audio.init();
          if (k === 'sound') { const mute = !Save.data.sfxMuted; ctx.audio.setMuted(mute); Save.set('sfxMuted', mute); if (!mute) ctx.audio.play('menu'); }
          else Save.set(k, !(Save.data[k] !== false));
          sync(); return;
        }
        if (b.id === 'stArm') { resetArmed = true; drawReset(); body.querySelector('#stNo').focus(); }
        else if (b.id === 'stNo') { resetArmed = false; drawReset(); body.querySelector('#stArm').focus(); }
        else if (b.id === 'stYes') {
          Save.reset(); resetArmed = false; drawReset();
          if (R.Cup) R.Cup.abandon();
          if (R.Season) R.Season.abandon();
          sync(); UI.toast('Progress reset');
        } else if (b.id === 'stTrain') UI.show('training');
      });
      body.addEventListener('input', (e) => {
        if (e.target.id !== 'stVol') return;
        ctx.audio.init();
        const v = parseFloat(e.target.value);
        if (ctx.audio.setMusicVolume) ctx.audio.setMusicVolume(v);
        Save.set('musicVol', v);
      });
      sync();
    },
  });
})(globalThis);
