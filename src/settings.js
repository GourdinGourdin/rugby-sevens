// SETTINGS screen: audio, match defaults, replays/commentary, camera and graphics, controls reference, reset progress.
(function (root) {
  'use strict';
  const R = root.Rugby, UI = R.UI, Save = R.Save;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  let ctx = null, resetArmed = false;

  const segHTML = (key, opts) => `<div class="seg" role="radiogroup" data-key="${key}">${opts.map((o) => `<button role="radio" data-v="${o[0]}">${o[1]}</button>`).join('')}</div>`;
  const rowHTML = (title, sub, control) => `<div class="st-row"><div class="st-label"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${control}</div>`;
  const sw = (key) => `<button class="switch" role="switch" data-sw="${key}" aria-checked="false"><i></i></button>`;
  const kb = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join(' ');

  const CONTROLS = () => [
    [tr('Se déplacer', 'Move'), kb('←↑→↓') + ' / ' + kb(tr('ZQSD', 'WASD')) + tr(' (WASD en QWERTY)', ' (ZQSD on AZERTY)'), tr('Stick gauche', 'Left stick')],
    [tr('Sprinter', 'Sprint'), kb(tr('Maj', 'Shift')), 'RT'],
    [tr('Passe / changer de joueur', 'Pass / switch player'), kb(tr('Espace', 'Space')), 'A'],
    [tr('Passe vers le haut / le bas de l’écran', 'Pass up / down the screen'), kb('J') + ' ' + kb('K'), 'LB / RB'],
    [tr('Crochet', 'Sidestep'), kb('E'), 'B'],
    [tr('Raffut', 'Hand-off'), kb('F'), 'Y'],
    [tr('Jeu au pied : maintenir pour une chandelle, taper pour un petit par-dessus / plaquage plongé', 'Kick: hold for a punt, tap for a chip / dive tackle'), kb('L'), 'X'],
    [tr('Coup de pied par-dessus en travers (en maintenant le pied)', 'Cross-field kick (while holding kick)'), kb('J') + ' ' + kb('K'), 'LB / RB'],
    [tr('Coup de pied rasant', 'Grubber kick'), kb('G'), 'L3'],
    [tr('Drop : maintenir, relâcher dans l’or', 'Drop goal: hold, let go in the gold'), kb('H'), tr('maintenir LT', 'hold LT')],
    [tr('Touche : annonce (ton lancer) / contre (le leur) devant · milieu · fond', 'Lineout: call (your throw) / contest (theirs) front · middle · back'), kb('J') + ' ' + kb(tr('Espace', 'Space')) + ' ' + kb('K'), 'LB / A / RB'],
    [tr('Passe après contact', 'Offload in the tackle'), kb(tr('Espace', 'Space')), 'A'],
    [tr('Ruck : gratter / contre-ruck (défense)', 'Ruck: jackal / counter-ruck (defence)'), kb('E') + ' ' + kb('F'), 'B / Y'],
    [tr('Ruck : sortie rapide / sécuriser (attaque)', 'Ruck: quick ball / secure (attack)'), kb(tr('Espace', 'Space')) + ' ' + kb('F'), 'A / Y'],
    [tr('Pénalité : jouer vite à la main / taper en touche', 'Penalty: quick tap / kick to touch'), kb(tr('Espace', 'Space')) + ' ' + kb('L'), 'A / X'],
    [tr('Pause', 'Pause'), kb('P') + ' / ' + kb(tr('Échap', 'Esc')), 'Start'],
    [tr('Couper le son', 'Mute sound'), kb('M'), ''],
  ];

  // folding sections: open state remembered per viewer (Profil, Audio and Match open by default)
  const FOLD = 'rugby7.stFold';
  function fold() {
    let st = {}; try { st = JSON.parse(localStorage.getItem(FOLD) || '{}'); } catch (e) { /* ignore */ }
    document.querySelectorAll('#settingsBody .st-sec').forEach((d) => {
      const k = d.dataset.k; d.open = k in st ? st[k] : ['1', '2', '3'].includes(k);
      d.addEventListener('toggle', () => { st[k] = d.open; try { localStorage.setItem(FOLD, JSON.stringify(st)); } catch (e) { /* ignore */ } });
    });
  }
  function build() {
    $('settingsBody').innerHTML = `
      <div class="st-list">
        <details class="st-sec" data-k="1"><summary><h3>${tr('PROFIL &amp; LANGUE', 'PROFILE &amp; LANGUAGE')}</h3><i class="st-chev"></i></summary><div class="st-in">
          ${rowHTML(tr('Pseudo', 'Nickname'), tr('3 à 16 caractères : lettres, chiffres, espace, _ ou -', '3 to 16 characters: letters, digits, space, _ or -'), `<form class="st-nick" id="stNickForm" autocomplete="off"><input id="stNick" type="text" maxlength="16" spellcheck="false" aria-label="${tr('Pseudo', 'Nickname')}"><button class="btn-s" type="submit">${tr('Enregistrer', 'Save')}</button></form>`)}
          ${rowHTML(tr('Langue', 'Language'), tr('Français ou anglais. Le changement est immédiat.', 'French or English. Switches instantly.'), R.I18n.switchHTML())}
        </div></details>
        <details class="st-sec" data-k="2"><summary><h3>AUDIO</h3><i class="st-chev"></i></summary><div class="st-in">
          ${rowHTML(tr('Son', 'Sound'), tr('Effets, public et musique. Coupé par défaut.', 'Effects, crowd and music. Off by default.'), sw('sound'))}
          ${rowHTML(tr('Volume de la musique', 'Music volume'), '', `<input type="range" id="stVol" min="0" max="1" step="0.05" aria-label="${tr('Volume de la musique', 'Music volume')}">`)}
        </div></details>
        <details class="st-sec" data-k="3"><summary><h3>${tr('MATCH PAR DÉFAUT', 'MATCH DEFAULTS')}</h3><i class="st-chev"></i></summary><div class="st-in">
          ${rowHTML(tr('Difficulté', 'Difficulty'), tr('Utilisée à l’ouverture d’un nouveau match', 'Used when you open a new match'), segHTML('difficulty', [['easy', tr('Facile', 'Easy')], ['normal', 'Normal'], ['hard', tr('Difficile', 'Hard')]]))}
          ${rowHTML(tr('Durée d’une mi-temps', 'Half length'), '', segHTML('halfLength', [['120', '2 min'], ['180', '3 min'], ['300', '5 min']]))}
          ${rowHTML(tr('Vitesse du jeu', 'Game speed'), '', segHTML('timeScale', [['0.6', tr('Lent', 'Slow')], ['0.75', 'Normal'], ['1', tr('Rapide', 'Fast')]]))}
          ${rowHTML(tr('Météo', 'Weather'), tr('Auto : environ un match sur cinq se joue sous la pluie. Un ballon mouillé glisse davantage.', 'Auto: about one match in five is played in the rain. A wet ball is harder to hold.'), segHTML('weather', [['auto', 'Auto'], ['clear', tr('Toujours sec', 'Always dry')], ['rain', tr('Toujours la pluie', 'Always rain')]]))}
          ${rowHTML(tr('Ralentis', 'Instant replays'), tr('Revoir chaque essai', 'Replay every try'), sw('replays'))}
          ${rowHTML(tr('Commentaires', 'Commentary'), tr('Bandeaux de commentaire en direct', 'Live lower-third lines'), sw('commentary'))}
        </div></details>
        <details class="st-sec" data-k="4"><summary><h3>${tr('CAMÉRA &amp; GRAPHISMES', 'CAMERA &amp; GRAPHICS')}</h3><i class="st-chev"></i></summary><div class="st-in">
          ${rowHTML(tr('Caméra', 'Camera'), tr('Serrée suit l’action, Haute montre plus de terrain', 'Close follows the action, High shows more pitch'), segHTML('camera', [['broadcast', tr('Télé', 'Broadcast')], ['close', tr('Serrée', 'Close')], ['high', tr('Haute', 'High')]]))}
          ${rowHTML(tr('Graphismes', 'Graphics'), tr('Choisis Bas sur les machines lentes', 'Choose Low on slower devices'), segHTML('quality', [['high', tr('Élevé', 'High')], ['low', tr('Bas', 'Low')]]))}
        </div></details>
        <details class="st-sec" data-k="5"><summary><h3>${tr('DONNÉES', 'DATA')}</h3><i class="st-chev"></i></summary><div class="st-in">
          ${rowHTML(tr('Réinitialiser la progression', 'Reset progress'), tr('Efface crédits, club, bilan, saison et entraînement. Les réglages sont conservés.', 'Erases credits, your club, record, season and training. Settings are kept.'), '<div id="stReset"></div>')}
        </div></details>
      <details class="st-sec st-controls" data-k="6"><summary><h3>${tr('COMMANDES', 'CONTROLS')}</h3><i class="st-chev"></i></summary><div class="st-in">
        <div class="tbl-wrap"><table class="ctl-table"><thead><tr><th class="l">Action</th><th class="l">${tr('Clavier', 'Keyboard')}</th><th class="l">${tr('Manette', 'Gamepad')}</th></tr></thead><tbody>
        ${CONTROLS().map((c) => `<tr><td class="l">${c[0]}</td><td class="l">${c[1]}</td><td class="l">${c[2] || '<span class="dim">–</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="dim">${tr('Sur écran tactile, le stick et les boutons apparaissent pendant les matchs.', 'On touch screens the on-screen stick and buttons appear during matches.')} <button class="link" id="stTrain">${tr('Ouvrir l’entraînement', 'Open Training')}</button></p>
      </div></details>
      </div>`;
    fold();
    drawReset();
  }

  function drawReset() {
    $('stReset').innerHTML = resetArmed
      ? `<span class="st-warn">${tr('Vraiment tout effacer ?', 'Really erase everything?')}</span> <button class="btn-s danger" id="stYes">${tr('Oui, réinitialiser', 'Yes, reset')}</button> <button class="btn-s" id="stNo">${tr('Annuler', 'Cancel')}</button>`
      : `<button class="btn-s danger" id="stArm">${tr('Réinitialiser', 'Reset progress')}</button>`;
  }

  // reflect Save.data in the controls (also called when sound is toggled with M)
  function sync() {
    const body = $('settingsBody'); if (!body || !body.firstChild) return;
    const d = Save.data;
    for (const g of body.querySelectorAll('.seg[data-key]')) for (const b of g.children) { const on = String(b.dataset.v) === String(d[g.dataset.key]); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
    const set = (k, v) => { const e = body.querySelector(`[data-sw="${k}"]`); if (e) e.setAttribute('aria-checked', v); };
    set('sound', !d.sfxMuted); set('replays', d.replays !== false); set('commentary', d.commentary !== false);
    const vol = $('stVol'); if (vol && document.activeElement !== vol) vol.value = d.musicVol;
    const nk = $('stNick'); if (nk && document.activeElement !== nk) nk.value = Save.nickname || '';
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
      R.I18n.onChange(() => { build(); sync(); });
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
          sync(); UI.toast(tr('Progression réinitialisée', 'Progress reset'));
        } else if (b.id === 'stTrain') UI.show('training');
      });
      body.addEventListener('submit', (e) => {
        if (e.target.id !== 'stNickForm') return;
        e.preventDefault();
        const inp = $('stNick');
        if (Save.setNickname(inp.value)) { inp.value = Save.nickname; inp.blur(); ctx.audio.play('menu'); UI.toast(tr('Pseudo enregistré : {n}', 'Nickname saved: {n}', { n: Save.nickname })); }
        else { ctx.audio.play('error'); UI.toast(tr('Pseudo invalide : 3 à 16 caractères (lettres, chiffres, espace, _ ou -)', 'Invalid nickname: 3 to 16 characters (letters, digits, space, _ or -)')); }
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
