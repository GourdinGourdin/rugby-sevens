// Soundtrack (owner's pick from the Rugby 25 playlist, 2026-11-01): real tracks streamed through a hidden YouTube
// IFrame player. Rugby.YTMusic.play(id) crossfades to a looping video's audio, setVolume(0..1), stop().
// Rugby.Audio.music(name) maps game screens to tracks via TRACKS below. Nothing loads before the first music() call.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const TRACKS = {
    menu: 'HxYwdD1PWAM',    // Michael Shynes x Letra — Release The Hounds (landing page + every other menu)
    match: 'vGHPlpkP7oM',   // Jonezen — Never Fall Back (rugby match)
    pint: 'ZyzBro5OqoY',    // Jay Putty — I Just Wanna Celebrate (3ème mi-temps)
  };
  let player = null, ready = false, want = null, cur = null, vol = 0.5, fade = null, apiP = null;

  function api() {
    if (apiP) return apiP;
    apiP = new Promise((res) => {
      if (root.YT && root.YT.Player) { res(); return; }
      const prev = root.onYouTubeIframeAPIReady;
      root.onYouTubeIframeAPIReady = () => { if (prev) prev(); res(); };
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
      document.head.appendChild(s);
    });
    return apiP;
  }
  function mount() {
    if (player) return;
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-400px;top:0;width:320px;height:180px;opacity:0;pointer-events:none;z-index:-1';
    const el = document.createElement('div'); box.appendChild(el); document.body.appendChild(box);
    player = new root.YT.Player(el, {
      width: 320, height: 180,
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0 },
      events: {
        onReady: () => { ready = true; apply(); },
        onStateChange: (e) => {
          if (e.data === 1 && !fade) player.setVolume(level());               // a new video starts at the player's own volume
          if (e.data === 0 && cur) { player.seekTo(0); player.playVideo(); }   // loop
        },
        onError: () => { cur = null; },
      },
    });
  }
  const level = () => Math.round(vol * 100);
  function ramp(to, ms, then) {
    clearInterval(fade);
    let v = player.getVolume ? player.getVolume() : 0; const step = (to - v) / Math.max(1, ms / 50);
    fade = setInterval(() => {
      v += step;
      if ((step >= 0 && v >= to) || (step < 0 && v <= to)) { v = to; clearInterval(fade); fade = null; player.setVolume(v); if (then) then(); return; }
      player.setVolume(Math.round(v));
    }, 50);
  }
  function apply() {
    if (!ready) return;
    if (want === cur) { if (cur) player.setVolume(level()); return; }
    const next = want;
    const start = () => {
      cur = next;
      if (!next) { player.pauseVideo(); return; }
      player.unMute(); player.loadVideoById(next); player.setVolume(level()); player.playVideo();
    };
    if (cur) ramp(0, 700, start); else start();
  }

  R.YTMusic = {
    TRACKS,
    play(id) {
      want = id || null;
      if (!want && !player) return;
      if (typeof document === 'undefined') return;
      api().then(() => { mount(); apply(); });
    },
    setVolume(v) { vol = Math.max(0, Math.min(1, +v || 0)); if (ready && cur && !fade) player.setVolume(level()); },
    stop() { this.play(null); },
    get state() { return ready ? { id: player.getVideoData().video_id, state: player.getPlayerState(), t: +player.getCurrentTime().toFixed(1), vol: player.getVolume(), muted: player.isMuted() } : null; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
