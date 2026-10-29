// Synthesised sound + music, no audio files. Everything is built from WebAudio nodes.
//   new Rugby.Audio(); init(); setMuted(b); crowd(0..1); play(type, e); music(track); setMusicVolume(v); stinger(name); wave(dur)
//   play() takes any engine event type (unknown types stay silent). 'pop' = ruck pop-pass chirp
//   (also fired for 'pass' events carrying pop: true), 'wave' = the short crowd Mexican-wave swell
//   (audio.wave(dur) for the renderer), 'walkout' = tunnel walk-out ambience. Nothing bypasses setMuted.
//   The crowd is match-reactive: the bed follows crowd() (territory/proximity), events pulse it,
//   kicks at goal hush it, tries roar scaled home/away, chants rise under it and a muffled PA
//   announcer murmurs at tries and full-time — all procedural, all behind the muted guards.
(function (root) {
  'use strict';

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp01 = (v) => (v > 1 ? 1 : v < 0 ? 0 : (+v || 0));

  // ---------------------------------------------------------------- music data
  // Melodies: per bar, a list of [stepInBar, midiNote, lengthInSteps]. 16 steps per bar.
  function lookup(bars) {
    const out = new Array(bars.length * 16);
    bars.forEach((list, b) => list.forEach(([s, m, l]) => { out[b * 16 + s] = [m, l]; }));
    return out;
  }
  const triad = (root, minor) => [root, root + (minor ? 3 : 4), root + 7];

  // MENU: D major anthem, 100 bpm. I V vi IV | I V IV V
  const MENU_BASS = [38, 45, 47, 43, 38, 45, 43, 45];
  const MENU_MIN = [0, 0, 1, 0, 0, 0, 0, 0];
  const MENU_MEL = lookup([
    [[0, 74, 6], [6, 76, 2], [8, 78, 8]],
    [[0, 81, 6], [6, 79, 2], [8, 78, 8]],
    [[0, 78, 4], [4, 81, 4], [8, 79, 4], [12, 78, 4]],
    [[0, 74, 8], [8, 79, 4], [12, 78, 2], [14, 76, 2]],
    [[0, 74, 6], [6, 76, 2], [8, 78, 4], [12, 81, 4]],
    [[0, 85, 8], [8, 83, 4], [12, 81, 4]],
    [[0, 83, 6], [6, 81, 2], [8, 79, 4], [12, 78, 2], [14, 76, 2]],
    [[0, 76, 4], [4, 78, 4], [8, 81, 8]]
  ]);

  // MATCH: A minor groove, 128 bpm. Am F C G | Am F G E
  const MATCH_BASS = [45, 41, 48, 43, 45, 41, 43, 40];
  const MATCH_MIN = [1, 0, 0, 0, 1, 0, 0, 0];
  const MATCH_BASSP = { 0: 0, 3: 0, 6: 12, 8: 0, 10: 0, 12: 0, 14: 12 };
  const MATCH_MEL = lookup([
    [[0, 69, 3], [3, 72, 3], [6, 76, 2], [8, 74, 4], [12, 72, 4]],
    [[0, 69, 3], [3, 72, 3], [6, 77, 2], [8, 76, 4], [12, 72, 4]],
    [[0, 72, 3], [3, 76, 3], [6, 79, 2], [8, 76, 4], [12, 72, 4]],
    [[0, 71, 3], [3, 74, 3], [6, 79, 2], [8, 78, 4], [12, 74, 4]],
    [[0, 69, 3], [3, 72, 3], [6, 76, 2], [8, 74, 4], [12, 76, 2], [14, 77, 2]],
    [[0, 77, 4], [4, 76, 4], [8, 72, 4], [12, 69, 4]],
    [[0, 74, 4], [4, 71, 4], [8, 74, 4], [12, 79, 4]],
    [[0, 76, 3], [3, 80, 3], [6, 83, 2], [8, 80, 8]]
  ]);

  // PACKS: C major sparkle, 112 bpm. C Am F G | C Em F G7
  const PACKS_BASS = [48, 45, 41, 43, 48, 40, 41, 43];
  const PACKS_MIN = [0, 1, 0, 0, 0, 1, 0, 0];
  const PACKS_ARP = [0, 1, 2, 3, 2, 1, 3, 2, 0, 1, 2, 3, 2, 3, 2, 1];
  const PACKS_MEL = lookup([
    [[0, 79, 4], [4, 84, 2], [6, 83, 2], [8, 79, 8]],
    [[0, 81, 4], [4, 84, 2], [6, 81, 2], [8, 76, 8]],
    [[0, 77, 4], [4, 81, 2], [6, 84, 2], [8, 81, 4], [12, 77, 4]],
    [[0, 79, 4], [4, 83, 4], [8, 86, 6], [14, 83, 2]],
    [[0, 84, 4], [4, 79, 2], [6, 84, 2], [8, 88, 8]],
    [[0, 83, 4], [4, 79, 2], [6, 76, 2], [8, 79, 8]],
    [[0, 81, 4], [4, 84, 2], [6, 81, 2], [8, 77, 4], [12, 81, 4]],
    [[0, 79, 2], [2, 83, 2], [4, 86, 2], [6, 83, 2], [8, 86, 8]]
  ]);

  // PINT: G major oom-pah, 140 bpm. G C G D7 | G C D7 G
  const PINT_TUBA = [[43, 50], [48, 43], [43, 50], [50, 45], [43, 50], [48, 43], [50, 45], [43, 50]];
  const PINT_CH = [[59, 62, 67], [60, 64, 67], [59, 62, 67], [60, 62, 66, 69], [59, 62, 67], [60, 64, 67], [60, 62, 66, 69], [59, 62, 67]];
  const PINT_MEL = lookup([
    [[0, 79, 2], [2, 83, 2], [4, 86, 4], [8, 83, 2], [10, 81, 2], [12, 79, 4]],
    [[0, 76, 2], [2, 79, 2], [4, 84, 4], [8, 79, 4], [12, 76, 4]],
    [[0, 79, 2], [2, 83, 2], [4, 86, 4], [8, 88, 4], [12, 86, 4]],
    [[0, 85, 4], [4, 81, 4], [8, 78, 4], [12, 81, 4]],
    [[0, 79, 2], [2, 83, 2], [4, 86, 4], [8, 83, 2], [10, 81, 2], [12, 79, 4]],
    [[0, 84, 4], [4, 83, 2], [6, 84, 2], [8, 88, 4], [12, 84, 4]],
    [[0, 81, 2], [2, 84, 2], [4, 81, 2], [6, 78, 2], [8, 81, 4], [12, 74, 4]],
    [[0, 79, 2], [2, 83, 2], [4, 86, 2], [6, 83, 2], [8, 79, 8]]
  ]);

  // calm menu loop (owner 2026-10-29: the old brass/drum menu was grating): soft triangle pads, a sine bass,
  // a slow plucked arpeggio and a light kick — sine/triangle only, low peaks, so nothing buzzes or clips
  const CALM_ARP = [0, 7, 12, 16, 19, 16, 12, 7];
  function calm(bpm, chords, level = 0.55, swing) {
    return {
      bpm, bars: 8, level,
      step(a, out, i, t, sd) {
        const bar = i >> 4, s = i & 15, [root, q] = chords[(bar >> 1) % 4], minor = q === 'm', bl = 16 * sd;
        const tt = swing && (s & 1) ? t + sd * 0.25 : t;
        if (s === 0 && !(bar & 1)) triad(root, minor).forEach((m) => a._pad(out, t, m, bl * 2 * 0.92, 0.035, true));
        if (s === 0) a._pluck(out, t, root - 12, 0.16, 1.4, true);
        if (s === 8) a._pluck(out, t, root - 5, 0.1, 0.9, true);
        if (s % 2 === 0) { const k = (s >> 1) % 8, iv = CALM_ARP[k] === 16 && minor ? 15 : CALM_ARP[k]; a._pluck(out, tt, root + 12 + iv, 0.035, 0.5); }
        if (bar >= 2 && (s === 0 || s === 8)) a._kick(out, t, 0.12);
      }
    };
  }
  const TRACKS = {
    menu: calm(84, [[57, 'm'], [53, 'M'], [48, 'M'], [55, 'M']]),                 // Am F C G
    packs: calm(92, [[48, 'M'], [57, 'm'], [53, 'M'], [55, 'M']], 0.5),             // C Am F G
    pint: calm(96, [[50, 'm'], [55, 'M'], [48, 'M'], [57, 'm']], 0.5, true),         // Dm G C Am, a little swing for the pub

    menuOld: {
      bpm: 100, bars: 8, level: 0.9,
      step(a, out, i, t, sd) {
        const bar = i >> 4, s = i & 15, root = MENU_BASS[bar], bl = 16 * sd;
        // percussion
        if (s === 0) { a._timp(out, t, root, 0.55); a._kick(out, t, 0.45); }
        if (s === 8) { a._timp(out, t, root + (bar & 1 ? 7 : 0), 0.35); a._kick(out, t, 0.4); }
        if (s === 10 && (bar & 1)) a._kick(out, t, 0.25);
        if (s === 4 || s === 12) { a._snare(out, t, 0.28); if (bar % 4 === 3 && s === 12) a._clap(out, t, 0.15); }
        if (bar % 4 === 3 && s > 12) a._snare(out, t, 0.12 + (s - 12) * 0.05);
        if (s % 2 === 0) a._hat(out, t, s % 4 === 2 ? 0.07 : 0.045);
        if (bar % 4 === 3 && s === 0) a._swell(out, t, bl, 0.2);
        if (bar % 4 === 0 && s === 0 && bar > 0) a._tom(out, t, 90, 0.3);
        // bass
        if (s === 0) a._bass(out, t, root, sd * 7, 0.26);
        if (s === 8) a._bass(out, t, root, sd * 3, 0.22);
        if (s === 11) a._bass(out, t, root + 12, sd * 2, 0.16);
        if (s === 14) a._bass(out, t, root + 7, sd * 2, 0.16);
        // brass pad: slow swell on the downbeat
        if (s === 0) {
          const ch = triad(root + 12, MENU_MIN[bar]);
          ch.forEach((m) => a._brass(out, t, m, bl * 0.95, 0.045, 0.28));
        }
        // lead
        const n = MENU_MEL[i];
        if (n) a._brass(out, t, n[0], n[1] * sd * 0.95, 0.12, 0.09);
      }
    },

    match: {
      bpm: 128, bars: 8, level: 0.8,
      step(a, out, i, t, sd) {
        const bar = i >> 4, s = i & 15, root = MATCH_BASS[bar], minor = MATCH_MIN[bar];
        // drums
        if (s % 4 === 0) a._kick(out, t, 0.5);
        if (s === 10 && (bar & 1)) a._kick(out, t, 0.3);
        if (s === 4 || s === 12) a._snare(out, t, 0.3);
        if (bar === 7 && s >= 12) a._snare(out, t, 0.1 + (s - 12) * 0.05);
        a._hat(out, t, s % 4 === 2 ? 0.06 : 0.025, s === 14 && (bar & 1));
        if (bar % 4 === 3 && s === 0) a._swell(out, t, 16 * sd, 0.16);
        // bass ostinato
        const bo = MATCH_BASSP[s];
        if (bo !== undefined) a._bass(out, t, root + bo, sd * 1.7, 0.2);
        // pad + syncopated stabs
        const ch = triad(root + 24, minor);
        if (s === 0) ch.forEach((m) => a._pad(out, t, m, 16 * sd, 0.028));
        if (s === 6 || s === 14) ch.forEach((m) => a._stab(out, t, m, 0.035));
        // hook
        const n = MATCH_MEL[i];
        if (n) a._lead(out, t, n[0], n[1] * sd, 0.085);
      }
    },

    packsOld: {
      bpm: 112, bars: 8, level: 0.85,
      step(a, out, i, t, sd) {
        const bar = i >> 4, s = i & 15, root = PACKS_BASS[bar], minor = PACKS_MIN[bar];
        const ch = [root + 24, root + 24 + (minor ? 3 : 4), root + 31, root + 36];
        if (bar === 7) ch[1] = root + 24 + 4; // G7 colour handled by melody
        // arpeggio
        a._pluck(out, t, ch[PACKS_ARP[s]], s % 4 === 0 ? 0.075 : 0.04, 0.22);
        // bass
        if (s === 0 || s === 6 || s === 10) a._pluck(out, t, root, 0.2, 0.3, true);
        // percussion
        if (s === 0) a._kick(out, t, 0.32);
        if (s === 10 && (bar & 1)) a._kick(out, t, 0.2);
        if (s === 4 || s === 12) a._clap(out, t, 0.12);
        if (s % 4 === 2) a._hat(out, t, 0.04);
        if (s % 2 === 1) a._hat(out, t, 0.012);
        // pad
        if (s === 0) triad(root + 12, minor).forEach((m) => a._pad(out, t, m, 16 * sd, 0.02, true));
        // bells
        const n = PACKS_MEL[i];
        if (n) a._bell(out, t, mtof(n[0]), 0.085, Math.min(1.6, 0.5 + n[1] * sd));
        if (bar === 7 && s === 0) a._noise(out, t, 16 * sd, { ty: 'bandpass', f: 400, f1: 7000, q: 1.5, vel: 0.05, a: 16 * sd * 0.92 });
      }
    },

    pintOld: {
      bpm: 140, bars: 8, level: 0.85,
      step(a, out, i, t, sd) {
        const bar = i >> 4, s = i & 15, tuba = PINT_TUBA[bar], ch = PINT_CH[bar];
        // oom
        if (s === 0) { a._tuba(out, t, tuba[0], sd * 3, 0.3); a._kick(out, t, 0.4); }
        if (s === 8) { a._tuba(out, t, tuba[1], sd * 3, 0.28); a._kick(out, t, 0.32); }
        // pah
        if (s === 4 || s === 12) {
          a._snare(out, t, 0.25);
          ch.forEach((m) => a._accordion(out, t, m, sd * 2.2, 0.05, false));
        }
        if (s % 4 === 2) a._hat(out, t, 0.05);
        if (bar === 7 && s >= 12) a._snare(out, t, 0.1 + (s - 12) * 0.05);
        if (bar === 3 && s === 14) a._tuba(out, t, tuba[1] - 2, sd * 1.5, 0.2);
        // tune
        const n = PINT_MEL[i];
        if (n) a._accordion(out, t, n[0], n[1] * sd * 0.93, 0.09, true);
      }
    }
  };

  // Stinger note lists: [timeOffset, [midi...], duration, velocity]
  const STING = {
    try: [[0, [67, 72], 0.2, 0.1], [0.22, [67, 72], 0.2, 0.1], [0.44, [72, 76], 0.36, 0.11], [0.86, [71, 74, 79], 0.26, 0.11], [1.14, [60, 67, 72, 76, 84], 1.7, 0.12]],
    win: [[0, [60, 67], 0.25, 0.1], [0.26, [64, 71], 0.25, 0.1], [0.52, [67, 72], 0.25, 0.1], [0.78, [72, 76, 79], 0.4, 0.11], [1.25, [67, 74, 79], 0.3, 0.11], [1.6, [60, 67, 72, 76, 84], 2.2, 0.13]],
    loss: [[0, [64, 69], 0.7, 0.09], [0.75, [62, 67], 0.7, 0.09], [1.5, [57, 60, 64], 1.8, 0.1]],
    draw: [[0, [67, 72], 0.5, 0.09], [0.55, [67, 71], 0.5, 0.09], [1.1, [60, 67, 72], 1.2, 0.1]],
    halftime: [[0, [67, 74], 0.25, 0.09], [0.3, [71, 79], 0.25, 0.09], [0.6, [62, 67, 74, 79], 1.0, 0.1]],
    kickoff: [[0, [55, 62], 0.2, 0.09], [0.25, [67, 74], 0.6, 0.1]],
    // counter-attack: a rising figure that lifts as the break goes wide
    counter: [[0, [62], 0.14, 0.055], [0.1, [67], 0.14, 0.06], [0.2, [74], 0.16, 0.065], [0.33, [79, 82], 0.32, 0.07]],
    // tunnel walk-out: a low, slow anthem swell under a rising crowd
    walkout: [[0, [55, 62], 1.1, 0.05], [1.05, [58, 65], 1.1, 0.055], [2.1, [62, 69, 74], 1.8, 0.065]]
  };

  // Chant phrase templates: [offsetBeats, lenBeats, accent] over a 4-beat bar (~92 bpm).
  const CHANT_PATTERNS = [
    [[0, 0.5, 1], [1, 0.5, 1], [2, 0.5, 1], [3, 1.6, 1.35]],                                            // clap, clap, clap — hooold
    [[0, 0.4, 1], [0.5, 0.4, 0.7], [1, 0.4, 1], [1.5, 0.4, 0.7], [2, 0.4, 1], [2.5, 0.4, 0.7], [3, 1.4, 1.3]],
    [[0, 0.3, 1], [0.75, 0.3, 0.8], [1.5, 0.3, 1], [2.25, 0.3, 0.8], [3, 1.4, 1.35]]
  ];

  // ---------------------------------------------------------------- Audio
  class Audio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.musicVolume = 0.5;
      this.crowdLevel = 0;
      this.track = null;      // requested track (kept even before init)
      this.cur = null;        // running track {def,out,next,i}
      this.fading = [];
      this._last = {};
      this._swellA = 1; this._swellB = 1;
      this._hype = 0;         // transient crowd excitement, decays in _crowdTick
      this._chantMute = 0;    // chants stay off until this time (try roar silences them)
      this._chantNext = 0;    // earliest next chant phrase
      this._pos = 0;          // possession from the event stream (0 = the home side has the ball)
    }

    // ------------------------------------------------------------- setup
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume(); return; }
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      let ctx;
      try { ctx = new AC(); } catch (e) { return; }
      this.ctx = ctx;
      const c = ctx;

      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.comp = c.createDynamicsCompressor();
      try {
        this.comp.threshold.value = -14; this.comp.knee.value = 18; this.comp.ratio.value = 6;
        this.comp.attack.value = 0.004; this.comp.release.value = 0.2;
      } catch (e) { /* ignore */ }
      this.master.connect(this.comp); this.comp.connect(c.destination);

      // reverb
      this.revIn = c.createGain(); this.revIn.gain.value = 1;
      this.reverb = c.createConvolver(); this.reverb.buffer = this.makeImpulse(2.2);
      this.revOut = c.createGain(); this.revOut.gain.value = 0.7;
      this.revIn.connect(this.reverb); this.reverb.connect(this.revOut); this.revOut.connect(this.master);

      // buses
      this.sfx = c.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
      this.sfxSend = c.createGain(); this.sfxSend.gain.value = 0.14; this.sfx.connect(this.sfxSend); this.sfxSend.connect(this.revIn);
      // crowd bus runs through a hush gain: kicks at goal pull the whole stadium down to a murmur
      this.crowdHush = c.createGain(); this.crowdHush.gain.value = 1; this.crowdHush.connect(this.master);
      this.crowdBus = c.createGain(); this.crowdBus.gain.value = 1; this.crowdBus.connect(this.crowdHush);
      // music chain: track -> crowdDuck -> stDuck -> musicVol -> master (+ reverb send)
      this.musicVol = c.createGain(); this.musicVol.gain.value = this.musicVolume * 1.1; this.musicVol.connect(this.master);
      this.musicSend = c.createGain(); this.musicSend.gain.value = 0.22; this.musicVol.connect(this.musicSend); this.musicSend.connect(this.revIn);
      this.stDuck = c.createGain(); this.stDuck.connect(this.musicVol);
      this.crowdDuck = c.createGain(); this.crowdDuck.connect(this.stDuck);

      this.noiseBuf = this.makeNoise(2, false);
      this.pinkBuf = this.makeNoise(3, true);
      this.startCrowd();
      this.crowd(this.crowdLevel);

      this._seqTimer = setInterval(() => this._tick(), 25);
      this._crowdTimer = setInterval(() => this._crowdTick(), 300);
      if (this.track) { const tr = this.track; this.track = null; this.music(tr); }
    }

    makeNoise(sec, pink) {
      const c = this.ctx, len = Math.floor(c.sampleRate * sec), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      if (!pink) { for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; return buf; }
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
      return buf;
    }

    makeImpulse(sec) {
      const c = this.ctx, len = Math.floor(c.sampleRate * sec), buf = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      return buf;
    }

    setMuted(m) {
      this.muted = !!m;
      if (!this.ctx) return;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
      if (!this.muted && this.cur) this.cur.next = this.ctx.currentTime + 0.05;
    }

    setMusicVolume(v) {
      this.musicVolume = clamp01(v);
      if (this.ctx) this.musicVol.gain.setTargetAtTime(this.musicVolume * 1.1, this.ctx.currentTime, 0.05);
    }

    // ------------------------------------------------------------- node helpers
    _end(srcs, nodes) {
      let n = srcs.length;
      srcs.forEach((s) => {
        s.onended = () => { if (--n === 0) nodes.forEach((x) => { try { x.disconnect(); } catch (e) { /* ignore */ } }); };
      });
    }

    _osc(type, f, t, tEnd) {
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(Math.max(1, f), t);
      o.start(t); o.stop(tEnd); return o;
    }

    // generic filtered-noise burst
    _noise(out, t, dur, o = {}) {
      const c = this.ctx, src = c.createBufferSource();
      src.buffer = o.pink ? this.pinkBuf : this.noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = o.ty || 'bandpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.f || 1000, t);
      if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
      const g = c.createGain(), vel = o.vel == null ? 0.2 : o.vel, a = Math.min(o.a == null ? 0.004 : o.a, dur * 0.9);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
      this._end([src], [src, f, g]);
      return g;
    }

    // multi-oscillator note: o = {w:[types], dets:[cents], f, a, d, r, vel, lp:[f0,f1,tc], hp, q, vib:[hz,cents], slide:[f1,tc]}
    _note(out, t, o) {
      const c = this.ctx, a = o.a || 0.005, d = Math.max(a, o.d || 0.1), r = o.r || 0.1;
      const vel = (o.vel || 0.2), types = o.w || ['sawtooth'], dets = o.dets || [0], end = t + d + r * 1.6 + 0.05;
      const g = c.createGain(), nodes = [g], srcs = [];
      const cnt = types.length * dets.length, peak = vel / Math.sqrt(cnt);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a);
      g.gain.setValueAtTime(peak, t + d); g.gain.setTargetAtTime(0, t + d, r / 3);
      g.connect(out);
      let head = g;
      if (o.lp) {
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = o.q || 0.7;
        lp.frequency.setValueAtTime(Math.max(60, o.lp[0]), t);
        if (o.lp[1] != null) lp.frequency.setTargetAtTime(Math.max(60, o.lp[1]), t, o.lp[2] || 0.1);
        lp.connect(g); head = lp; nodes.push(lp);
      }
      if (o.hp) {
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.hp;
        hp.connect(head); head = hp; nodes.push(hp);
      }
      let vg = null;
      if (o.vib) {
        const lfo = this._osc('sine', o.vib[0], t, end); vg = c.createGain(); vg.gain.value = o.vib[1];
        lfo.connect(vg); srcs.push(lfo); nodes.push(lfo, vg);
      }
      for (const w of types) for (const dt of dets) {
        const os = this._osc(w, o.f, t, end); os.detune.value = dt;
        if (o.slide) os.frequency.setTargetAtTime(o.slide[0], t, o.slide[1]);
        if (vg) vg.connect(os.detune);
        os.connect(head); srcs.push(os); nodes.push(os);
      }
      this._end(srcs, nodes);
    }

    // FM bell
    _bell(out, t, f, vel, dec, ratio = 3.5, idx = 1.6) {
      const c = this.ctx, end = t + dec * 1.6 + 0.05;
      const car = this._osc('sine', f, t, end), mod = this._osc('sine', f * ratio, t, end);
      const mg = c.createGain(); mg.gain.setValueAtTime(f * idx, t); mg.gain.setTargetAtTime(f * idx * 0.05, t, dec / 5);
      mod.connect(mg); mg.connect(car.frequency);
      const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.003, dec / 4);
      car.connect(g); g.connect(out);
      this._end([car, mod], [car, mod, mg, g]);
    }

    // ------------------------------------------------------------- instruments
    _brass(out, t, m, d, vel, a = 0.06) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth'], dets: [-10, 0, 10], f, a, d, r: 0.16, vel, lp: [f * 1.1, Math.min(f * 6, 8000), 0.1], q: 0.9 });
    }
    _bass(out, t, m, d, vel) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth', 'square'], dets: [0], f, a: 0.006, d, r: 0.07, vel, lp: [1200, 200, 0.1], q: 1.2 });
    }
    _tuba(out, t, m, d, vel) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth', 'triangle'], dets: [0], f, a: 0.025, d, r: 0.08, vel, lp: [500, 320, 0.08], q: 0.8 });
    }
    _pad(out, t, m, d, vel, soft) {
      const f = mtof(m);
      this._note(out, t, { w: [soft ? 'triangle' : 'sawtooth'], dets: [-7, 7], f, a: 0.4, d, r: 0.6, vel, lp: [900, null] });
    }
    _stab(out, t, m, vel) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth'], dets: [-6, 6], f, a: 0.004, d: 0.02, r: 0.12, vel, lp: [2400, 600, 0.05] });
    }
    _lead(out, t, m, d, vel) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth', 'square'], dets: [-5, 5], f, a: 0.008, d: Math.max(0.03, d * 0.7), r: 0.12, vel, lp: [3200, 1100, 0.12], q: 1.4, vib: [5.5, 8] });
    }
    _pluck(out, t, m, vel, dec, sub) {
      const f = mtof(m);
      this._note(out, t, { w: [sub ? 'sine' : 'triangle'], dets: [0], f, a: 0.003, d: 0.01, r: dec, vel, lp: sub ? [900, 300, 0.06] : [f * 6, f * 1.5, 0.07] });
    }
    _accordion(out, t, m, d, vel, vibrato) {
      const f = mtof(m);
      this._note(out, t, { w: ['sawtooth', 'square'], dets: [-9, 9], f, a: 0.03, d, r: 0.07, vel, lp: [3000, null], hp: 250, q: 1.5, vib: vibrato ? [5.8, 14] : null });
    }

    _kick(out, t, vel) {
      const c = this.ctx, o = this._osc('sine', 150, t, t + 0.4);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      const g = c.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g); g.connect(out); this._end([o], [o, g]);
      this._noise(out, t, 0.02, { ty: 'highpass', f: 2500, vel: vel * 0.25 });
    }
    _snare(out, t, vel) {
      const c = this.ctx, o = this._osc('triangle', 200, t, t + 0.12);
      const g = c.createGain(); g.gain.setValueAtTime(vel * 0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g); g.connect(out); this._end([o], [o, g]);
      this._noise(out, t, 0.17, { ty: 'highpass', f: 1800, q: 0.7, vel });
    }
    _clap(out, t, vel) {
      for (let k = 0; k < 3; k++) this._noise(out, t + k * 0.011, 0.07, { f: 1500, q: 1.2, vel });
    }
    _hat(out, t, vel, open) {
      this._noise(out, t, open ? 0.22 : 0.04, { ty: 'highpass', f: 7000, q: 0.6, vel });
    }
    _tom(out, t, f, vel) {
      const c = this.ctx, o = this._osc('sine', f * 1.5, t, t + 0.4);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.15);
      const g = c.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g); g.connect(out); this._end([o], [o, g]);
    }
    _timp(out, t, m, vel) {
      const c = this.ctx, f = mtof(m + 12), o = this._osc('sine', f * 1.12, t, t + 1.3);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
      const g = c.createGain(); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.01, 0.25);
      o.connect(g); g.connect(out); this._end([o], [o, g]);
      this._noise(out, t, 0.08, { ty: 'lowpass', f: 700, vel: vel * 0.5 });
    }
    _swell(out, t, dur, vel) {
      this._noise(out, t, dur + 1.1, { ty: 'highpass', f: 5000, q: 0.5, vel, a: dur });
    }

    // ------------------------------------------------------------- sequencer
    music(track) {
      track = TRACKS[track] ? track : null;
      if (track === this.track) return;
      this.track = track;
      if (!this.ctx) return;
      const c = this.ctx, now = c.currentTime;
      if (this.cur) {
        const old = this.cur; this.cur = null;
        old.out.gain.cancelScheduledValues(now);
        old.out.gain.setValueAtTime(old.out.gain.value, now);
        old.out.gain.linearRampToValueAtTime(0, now + 1);
        setTimeout(() => { try { old.out.disconnect(); } catch (e) { /* ignore */ } }, 3500);
      }
      if (!track) return;
      const def = TRACKS[track], out = c.createGain();
      out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(def.level, now + 1);
      out.connect(this.crowdDuck);
      this.cur = { def, out, next: now + 0.08, i: 0 };
    }

    _tick() {
      const c = this.ctx, cur = this.cur;
      if (!c || !cur || this.muted) return;
      if (cur.next < c.currentTime + 0.02) cur.next = c.currentTime + 0.06;
      const sd = 60 / cur.def.bpm / 4, n = cur.def.bars * 16;
      while (cur.next < c.currentTime + 0.35) {   // generous lookahead: main-thread jank (3D hub) must not make notes start late and click
        try { cur.def.step(this, cur.out, cur.i, cur.next, sd); } catch (e) { if (Audio.debug) throw e; }
        cur.next += sd; cur.i = (cur.i + 1) % n;
      }
    }

    stinger(name, ev) {
      const list = STING[name];
      if (!this.ctx || this.muted || !list) return;
      const c = this.ctx, now = c.currentTime;
      if (this._last[name] != null && now - this._last[name] < 1) return;
      this._last[name] = now;
      const t0 = now + 0.02, out = this.sfx;
      let end = 0;
      for (const [dt, notes, d, vel] of list) {
        notes.forEach((m) => this._brass(out, t0 + dt, m, d, vel / 1.6, 0.04));
        end = Math.max(end, dt + d);
      }
      if (name === 'try' || name === 'win' || name === 'kickoff') { this._timp(out, t0, 50, 0.5); this._timp(out, t0 + 0.44, 55, 0.4); }
      if (name === 'try' || name === 'win') this._swell(out, t0 + 0.8, 0.5, 0.12);
      if (name === 'loss') this._timp(out, t0 + 1.5, 45, 0.35);
      if (name === 'halftime') { this._kick(out, t0, 0.3); this._horn(t0 + 0.1, 1.15); }
      if (name === 'counter') { this._noise(out, t0, 1.0, { ty: 'bandpass', f: 450, f1: 2400, q: 0.9, vel: 0.13, a: 0.45 }); this._bell(out, t0 + 0.34, mtof(86), 0.055, 0.9); this._roar(1.0, 0.12, 1); }
      if (name === 'walkout') { this._roar(3.4, 0.15, 1); this._noise(this.crowdBus, t0, 4, { ty: 'bandpass', f: 300, f1: 750, q: 0.5, vel: 0.2, a: 1.4, pink: true }); this._timp(out, t0 + 2.1, 50, 0.35); }
      if (name === 'try') { this._tryRoar(ev && ev.team); this.wave(2.6); }
      if (name === 'win') this._roar(2.5, 0.5, 1);
      // duck the music underneath
      const dg = this.stDuck.gain;
      dg.cancelScheduledValues(now); dg.setValueAtTime(dg.value, now);
      dg.setTargetAtTime(0.3, now, 0.05); dg.setTargetAtTime(1, now + end + 0.3, 0.5);
    }

    // ------------------------------------------------------------- crowd
    startCrowd() {
      const c = this.ctx, mk = (buf, ty, f, q, ty2, f2) => {
        const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
        const fl = c.createBiquadFilter(); fl.type = ty; fl.frequency.value = f; fl.Q.value = q;
        const g = c.createGain(); g.gain.value = 0;
        s.connect(fl); let h = fl;
        if (ty2) { const f2n = c.createBiquadFilter(); f2n.type = ty2; f2n.frequency.value = f2; fl.connect(f2n); h = f2n; }
        h.connect(g); g.connect(this.crowdBus); s.start(0, Math.random() * 2);
        return { fl, g };
      };
      this.cBed = mk(this.pinkBuf, 'bandpass', 450, 0.7);
      this.cMid = mk(this.pinkBuf, 'bandpass', 1100, 0.5);
      this.cAir = mk(this.noiseBuf, 'highpass', 3200, 0.5, 'lowpass', 7000);
    }

    crowd(level) {
      this.crowdLevel = clamp01(level);
      if (!this.ctx || !this.cBed) return;
      this._crowdApply(0.4);
      this.crowdDuck.gain.setTargetAtTime(1 - 0.4 * this.crowdLevel, this.ctx.currentTime, 0.6);
    }

    _crowdApply(tc) {
      const now = this.ctx.currentTime, L = Math.min(1, this.crowdLevel + this._hype * 0.3);
      // crowd off (menus): fully silent — the noise floor used to leave a hiss that swelled like waves
      if (this.crowdLevel <= 0 && this._hype < 0.02) { for (const b of [this.cBed, this.cMid, this.cAir]) b.g.gain.setTargetAtTime(0, now, 0.3); return; }
      this.cBed.g.gain.setTargetAtTime(0.025 + 0.1 * L, now, tc);
      this.cMid.g.gain.setTargetAtTime((0.01 + 0.13 * L) * this._swellA, now, tc);
      this.cMid.fl.frequency.setTargetAtTime(800 + 600 * this._swellA * (0.4 + L), now, tc);
      this.cAir.g.gain.setTargetAtTime((0.004 + 0.03 * L) * this._swellB, now, tc);
    }

    _crowdTick() {
      if (!this.ctx || !this.cBed) return;
      this._swellA = Math.max(0.55, Math.min(1.5, this._swellA + rnd(-0.25, 0.25)));
      this._swellB = Math.max(0.5, Math.min(1.6, this._swellB + rnd(-0.3, 0.3)));
      this._hype *= 0.85;
      this._crowdApply(0.5);
      if (this.muted) return;
      const L = this.crowdLevel, t = this.ctx.currentTime;
      const hushed = this.crowdHush && this.crowdHush.gain.value < 0.8;   // kick at goal: tense quiet
      if (!hushed && L > 0.55 && Math.random() < 0.12) {          // clapping
        const n = 4 + Math.floor(Math.random() * 6);
        for (let k = 0; k < n; k++) this._noise(this.crowdBus, t + k * rnd(0.05, 0.1), 0.05, { f: rnd(1400, 2200), q: 1.5, vel: 0.03 });
      }
      if (!hushed && L > 0.6 && Math.random() < 0.05) {            // distant whistle
        const f = rnd(2700, 3300), o = this._osc('sine', f, t, t + 0.3), g = this.ctx.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.012, t + 0.03); g.gain.linearRampToValueAtTime(0, t + 0.28);
        o.connect(g); g.connect(this.crowdBus); this._end([o], [o, g]);
      }
      if (!hushed && L > 0.35 && Math.random() < 0.04 + this._hype * 0.06) this._roar(1.0, 0.12 + L * 0.1, 1);  // little "ooh"
      // home-end chants: drum + voice phrases that rise with the crowd, quiet under the try roar
      if (!hushed && L > 0.52 && this._pos === 0 && t > this._chantMute && t > this._chantNext && Math.random() < 0.12) {
        this._chantNext = t + rnd(9, 20);
        try { this._chant(t + 0.1, L); } catch (err) { if (Audio.debug) throw err; }
      }
    }

    // vocal-ish crowd swell. dir>0 cheer (rises), dir<0 groan (falls)
    _roar(dur, vel, dir) {
      const c = this.ctx, t = this.ctx.currentTime, out = this.crowdBus;
      const f0 = dir > 0 ? 600 : 700, f1 = dir > 0 ? 1200 : 300;
      this._noise(out, t, dur, { pink: true, ty: 'bandpass', f: f0, f1, q: 0.6, vel, a: dur * 0.25 });
      this._noise(out, t, dur, { pink: true, ty: 'bandpass', f: dir > 0 ? 1500 : 900, f1: dir > 0 ? 2200 : 500, q: 0.8, vel: vel * 0.6, a: dur * 0.25 });
      this._noise(out, t, dur * 0.9, { ty: 'highpass', f: 3500, q: 0.5, vel: vel * 0.12, a: dur * 0.2 });
      // "voices"
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = dir > 0 ? 850 : 500; bp.Q.value = 1.5;
      const g = c.createGain(), end = t + dur + 0.1;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.25, t + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      bp.connect(g); g.connect(out);
      const srcs = [], nodes = [bp, g];
      for (let k = 0; k < 5; k++) {
        const f = rnd(170, 300), o = this._osc('sawtooth', f, t, end);
        if (dir < 0) o.frequency.exponentialRampToValueAtTime(f * 0.7, t + dur);
        o.connect(bp); srcs.push(o); nodes.push(o);
      }
      this._end(srcs, nodes);
    }

    _tryRoar(team) {
      const now = this.ctx.currentTime;
      if (this._last.roar != null && now - this._last.roar < 1.5) return;
      this._last.roar = now;
      const home = team !== 1;                // engine team 0 = the home crowd's side
      this._chantMute = now + 8;               // chants go quiet under the roar
      this._hype = 1.2;
      if (home) {
        this._roar(4.2, 0.55, 1);
        this._roar(2.6, 0.35, 1);
        this._noise(this.crowdBus, now, 3.5, { ty: 'bandpass', f: 400, f1: 900, q: 0.5, vel: 0.35, a: 0.4, pink: true });
      } else {                                // away try: their pocket celebrates, the home end groans
        this._roar(2.9, 0.3, 1);
        this._roar(2.2, 0.32, -1);
        this._noise(this.crowdBus, now, 2.6, { ty: 'bandpass', f: 400, f1: 900, q: 0.5, vel: 0.2, a: 0.4, pink: true });
      }
      const claps = home ? 10 : 4;
      for (let k = 0; k < claps; k++) this._noise(this.crowdBus, now + 1.2 + k * rnd(0.08, 0.16), 0.05, { f: rnd(1400, 2200), q: 1.5, vel: 0.05 });
      this._pa(now + rnd(1.5, 2.2));          // distant PA announce over the roar
    }

    // transient crowd excitement (decays in _crowdTick) and the kick-at-goal hush
    _pulse(v) { this._hype = Math.min(1.3, this._hype + v); }

    _hush(dur) {
      if (!this.crowdHush) return;
      const now = this.ctx.currentTime, g = this.crowdHush.gain;
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
      g.setTargetAtTime(0.28, now, 0.09);
      g.setTargetAtTime(1, now + dur, 0.45);
    }

    // a home-end chant: drum + voice-ish crowd phrase, level-scaled, never obtrusive
    _chant(t, L) {
      const c = this.ctx, out = this.crowdBus, pat = CHANT_PATTERNS[Math.floor(Math.random() * CHANT_PATTERNS.length)];
      const beat = 60 / 92, vel = 0.035 + 0.045 * L, end = t + beat * 4 + 0.6;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 620; bp.Q.value = 1.1;
      const g = c.createGain(); g.gain.setValueAtTime(0, t);
      bp.connect(g); g.connect(out);
      const srcs = [], nodes = [bp, g];
      for (let k = 0; k < 6; k++) {                    // throaty crowd unison behind the formant
        const o = this._osc('sawtooth', rnd(165, 255), t, end);
        o.detune.value = rnd(-20, 20); o.connect(bp); srcs.push(o); nodes.push(o);
      }
      for (let k = 0; k < pat.length; k++) {           // syllable envelopes + a drum under each hit
        const b0 = pat[k][0] * beat + t, ac = pat[k][2];
        g.gain.setValueAtTime(0, b0);
        g.gain.linearRampToValueAtTime(vel * ac, b0 + 0.035);
        g.gain.setTargetAtTime(0, b0 + 0.12, 0.06);
        this._tom(out, b0, rnd(78, 95), vel * ac * 1.6);
        if (ac > 1) this._kick(out, b0, vel * ac * 0.9);
      }
      this._end(srcs, nodes);
    }

    // a distant, muffled PA announcer: formant syllables through a small speaker — no words
    _pa(t, dur) {
      if (dur == null) dur = rnd(1.5, 2.4);
      const c = this.ctx, out = this.sfx;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300; lp.Q.value = 0.7;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 170;
      const g = c.createGain(); g.gain.value = 0.075;
      lp.connect(hp); hp.connect(g); g.connect(out);
      const srcs = [], nodes = [lp, hp, g];
      const f0 = rnd(105, 145);                          // the announcer's pitch
      let tt = t; const end = t + dur;
      while (tt < end - 0.18) {
        const sd = rnd(0.08, 0.18), f = f0 * (Math.random() < 0.25 ? 1.32 : 1) * rnd(0.96, 1.04);
        const o = this._osc('sawtooth', f, tt, tt + sd + 0.06);
        o.frequency.setTargetAtTime(f * 0.93, tt + 0.02, sd * 0.6);   // falling sentence cadence
        const b1 = c.createBiquadFilter(); b1.type = 'bandpass'; b1.Q.value = 5;
        b1.frequency.setValueAtTime(rnd(350, 650), tt);
        b1.frequency.linearRampToValueAtTime(rnd(350, 650), tt + sd);
        const b2 = c.createBiquadFilter(); b2.type = 'bandpass'; b2.Q.value = 6;
        b2.frequency.setValueAtTime(rnd(1000, 1900), tt);
        b2.frequency.linearRampToValueAtTime(rnd(1000, 1900), tt + sd);
        const sg = c.createGain();
        sg.gain.setValueAtTime(0, tt); sg.gain.linearRampToValueAtTime(rnd(0.6, 1), tt + 0.015);
        sg.gain.setTargetAtTime(0, tt + sd * 0.7, 0.03);
        o.connect(b1); b1.connect(b2); b2.connect(sg); sg.connect(lp);
        srcs.push(o); nodes.push(o, b1, b2, sg);
        tt += sd + rnd(0.03, 0.1);
      }
      this._noise(out, t, dur, { ty: 'bandpass', f: 900, q: 0.4, vel: 0.012, a: 0.25 });   // speaker hiss
      this._end(srcs, nodes);
    }

    // stadium air horn (half-time / full-time)
    _horn(t, dur) {
      if (dur == null) dur = 1.2;
      const c = this.ctx, out = this.sfx, end = t + dur + 0.5;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(1500, t); lp.frequency.setTargetAtTime(550, t + dur * 0.4, 0.25);
      const g = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14, t + 0.06);
      g.gain.setValueAtTime(0.14, t + dur * 0.75); g.gain.setTargetAtTime(0, t + dur * 0.75, 0.1);
      lp.connect(g); g.connect(out);
      const srcs = [], nodes = [lp, g];
      [116.5, 175, 233].forEach((f) => {
        const o = this._osc('sawtooth', f, t, end); o.detune.value = rnd(-9, 9);
        o.connect(lp); srcs.push(o); nodes.push(o);
      });
      this._noise(out, t, dur, { ty: 'lowpass', f: 800, vel: 0.05, a: 0.08 });   // blat breath
      this._end(srcs, nodes);
    }

    // a short crowd Mexican-wave swell (for the renderer, or with the try roar).
    // One-shot nodes only: nothing outlives the call, and it respects the muted state.
    wave(dur = 2.6) {
      if (!this.ctx || this.muted) return;
      try { this._wave(dur); } catch (err) { if (Audio.debug) throw err; }
    }
    _wave(dur) {
      const c = this.ctx, t = c.currentTime + 0.02, out = this.crowdBus;
      const d = Math.max(1.2, Math.min(5, +dur || 2.6));
      this._noise(out, t, d, { pink: true, ty: 'bandpass', f: 500, f1: 1400, q: 0.6, vel: 0.28, a: d * 0.35 });
      this._noise(out, t + d * 0.15, d * 0.85, { pink: true, ty: 'bandpass', f: 1200, f1: 2200, q: 0.9, vel: 0.16, a: d * 0.25 });
      this._noise(out, t, d * 0.9, { ty: 'highpass', f: 3000, q: 0.5, vel: 0.05, a: d * 0.3 });
      // rising "voices" that sweep round the bowl, then die away
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(600, t);
      bp.frequency.linearRampToValueAtTime(1200, t + d * 0.45);
      bp.frequency.linearRampToValueAtTime(700, t + d);
      const g = c.createGain(), end = t + d + 0.1;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + d * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      bp.connect(g); g.connect(out);
      const srcs = [], nodes = [bp, g];
      for (let k = 0; k < 6; k++) {
        const f = rnd(180, 320), o = this._osc('sawtooth', f, t, end);
        o.frequency.linearRampToValueAtTime(f * 1.3, t + d * 0.4);
        o.connect(bp); srcs.push(o); nodes.push(o);
      }
      this._end(srcs, nodes);
    }

    // ------------------------------------------------------------- one-shot effects
    _whistle(t, dur, vel, breathy) {
      const c = this.ctx, out = this.sfx, end = t + dur + 0.1;
      const p = rnd(0.97, 1.03);      // no two peeps identical
      const o1 = this._osc('sine', 2850 * p, t, end), o2 = this._osc('sine', 2915 * p, t, end);
      [o1, o2].forEach((o) => { o.frequency.setValueAtTime(2700 * p, t); o.frequency.exponentialRampToValueAtTime(2880 * p, t + 0.05); });
      o2.frequency.setValueAtTime(2765 * p, t); o2.frequency.exponentialRampToValueAtTime(2945 * p, t + 0.05);
      const lfo = this._osc('sine', 29, t, end), lg = c.createGain(); lg.gain.value = 55;
      lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.03);
      g.gain.setValueAtTime(vel, t + dur - 0.06); g.gain.linearRampToValueAtTime(0, t + dur);
      const tr = c.createGain(); tr.gain.value = 0.6;                    // amplitude trill
      const ag = c.createGain(); ag.gain.value = 0.4; lfo.connect(ag); ag.connect(tr.gain);
      o1.connect(tr); o2.connect(tr); tr.connect(g); g.connect(out);
      this._end([o1, o2, lfo], [o1, o2, lfo, lg, g, tr, ag]);
      if (breathy !== false) this._noise(out, t, dur, { f: 3600 * p, q: 2.5, vel: vel * 0.35, a: 0.03 });
    }

    _thud(t, f0, f1, vel, dur = 0.22) {
      const c = this.ctx, o = this._osc('sine', f0, t, t + dur + 0.1);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.7);
      const g = c.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.sfx); this._end([o], [o, g]);
    }

    _ping(t, f, vel, dec) {      // glass-like partial stack
      [[1, 1], [2.76, 0.5], [5.4, 0.25]].forEach(([r, v]) => {
        const c = this.ctx, o = this._osc('sine', f * r, t, t + dec * 1.6 + 0.05), g = c.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * v, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, dec / (4 * Math.sqrt(r)));
        o.connect(g); g.connect(this.sfx); this._end([o], [o, g]);
      });
    }

    _beep(t, f, dur, vel, type = 'sine') {
      const c = this.ctx, o = this._osc(type, f, t, t + dur + 0.05), g = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006);
      g.gain.setValueAtTime(vel, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(g); g.connect(this.sfx); this._end([o], [o, g]);
    }

    _pop(t) {      // subtle ruck pop-pass chirp: a quick two-note flick off the floor
      this._beep(t, 1450, 0.035, 0.04, 'sine');
      this._beep(t + 0.03, 1950, 0.05, 0.035, 'sine');
      this._noise(this.sfx, t, 0.05, { f: 2600, q: 1.2, vel: 0.04, a: 0.008 });
    }

    play(type, e = {}) {
      if (!this.ctx || this.muted) return;
      try { this._play(type, e || {}); } catch (err) { if (Audio.debug) throw err; }
    }

    _play(type, e) {
      const c = this.ctx, t = c.currentTime + 0.005, out = this.sfx;
      switch (type) {
        case 'whistle': this._whistle(t, e.long ? 1.1 : e.short ? 0.3 : 0.42, 0.17); break;
        case 'siren': {
          this._note(out, t, { w: ['sawtooth', 'square'], dets: [-12, 12], f: 233, a: 0.04, d: 1.1, r: 0.25, vel: 0.2, lp: [1500, null], q: 1.5, slide: [226, 1.2], vib: [6, 10] });
          this._pulse(0.2);   // time up: the crowd lifts for the last play
          break;
        }
        case 'kick':
          this._thud(t, 170, 55, 0.55, 0.16);
          this._noise(out, t, 0.06, { ty: 'lowpass', f: 1000, vel: 0.3 });
          this._noise(out, t, 0.025, { f: 2200, q: 1.5, vel: 0.2 });   // leather slap
          if (e.kind === 'conversion' || e.kind === 'dropkick') this._hush(e.kind === 'conversion' ? 1.9 : 1.4);   // the stadium holds its breath
          else this._pulse(0.06);
          break;
        case 'pass':
          if (e.pop) { this._pop(t); break; }       // ruck pop pass (when the event carries the flag)
          this._noise(out, t, 0.16, { f: 1100, f1: 2800, q: 1.5, vel: 0.13, a: 0.05 });
          this._noise(out, t + 0.13, 0.03, { f: 1800, q: 1, vel: 0.05 });
          break;
        case 'pop':
          this._pop(t);
          break;
        case 'counter':
          if (e.name) this.stinger('counter');      // counter-attack launched off a won kick: rising sting
          else {                                      // counter-ruck over the ball
            this._thud(t, 130, 55, 0.5, 0.3);
            this._noise(out, t, 0.3, { ty: 'lowpass', f: 600, f1: 150, q: 0.8, vel: 0.4 });
          }
          break;
        case 'wave': this.wave(e.dur); break;
        case 'walkout': this.stinger('walkout'); break;
        case 'catch':
          this._thud(t, 230, 110, 0.3, 0.09);
          this._noise(out, t, 0.05, { ty: 'lowpass', f: 1500, vel: 0.2 });
          break;
        case 'tackle': {
          const big = !!e.big;
          this._thud(t, big ? 150 : 130, 40, big ? 0.85 : 0.65, big ? 0.38 : 0.28);
          this._noise(out, t, big ? 0.3 : 0.2, { ty: 'lowpass', f: 700, f1: 160, q: 0.8, vel: big ? 0.6 : 0.45 });
          this._noise(out, t, 0.04, { ty: 'highpass', f: 1800, vel: big ? 0.25 : 0.14 });
          if (big) { this._noise(out, t + 0.02, 0.28, { f: 420, f1: 260, q: 2, vel: 0.2, a: 0.03 }); this._thud(t + 0.05, 70, 35, 0.4, 0.4); }
          this._pulse(big ? 0.35 : 0.12);   // the crowd reacts to contact
          break;
        }
        case 'break': this._noise(out, t, 0.55, { f: 400, f1: 2600, q: 0.8, vel: 0.2, a: 0.25 }); this._pulse(0.28); break;
        // match-reactive events: pulses lift the crowd bed, big moments get a roar
        case 'linebreak': this._pulse(0.3); this._roar(0.9, e.team === 1 ? 0.1 : 0.2, 1); break;
        case 'chargedown': this._roar(1.1, 0.32, 1); this._pulse(0.3); break;
        case 'fifty22': this._pulse(0.22); break;
        case 'quickthrow': this._pulse(0.16); break;
        case 'intercept': this._pulse(0.3); break;
        case 'fend': this._pulse(0.1); break;
        case 'dropset': this._hush(2.4); break;                                   // drop goal charged: tension
        case 'dropgoal': this._pulse(0.45); break;                                // the 'cheer' event carries the roar
        case 'possession': if (e.team != null) this._pos = e.team; this._pulse(0.08); break;
        case 'mark': this._whistle(t, 0.22, 0.12); this._pulse(0.15); break;
        case 'knockon': case 'slip': case 'spill': this._pulse(0.1); break;
        case 'penalty': this._pulse(0.12); break;
        case 'jackal': case 'steal': case 'scrumsteal': case 'lineoutsteal': this._pulse(0.18); break;
        case 'yellow':
          if (e.team === 1) this._roar(2.4, 0.4, 1);   // opponent carded: home end baying
          else this._roar(2.0, 0.3, -1);               // own man carded: home groan
          this._pulse(0.3);
          break;
        case 'bounce':
          this._thud(t, 190, 95, 0.32, 0.1);
          this._noise(out, t, 0.03, { f: 1400, q: 1, vel: 0.1 });
          break;
        case 'dive':
          this._noise(out, t, 0.24, { f: 1800, f1: 350, q: 0.8, vel: 0.2, a: 0.04 });
          this._thud(t + 0.16, 110, 50, 0.3, 0.15);
          break;
        case 'sidestep': this._noise(out, t, 0.12, { f: 1500, f1: 3200, q: 1.8, vel: 0.1, a: 0.03 }); break;
        case 'switch': this._beep(t, 700, 0.05, 0.05, 'triangle'); this._beep(t + 0.05, 930, 0.06, 0.05, 'triangle'); break;
        case 'try': this.stinger('try', e); break;
        case 'cheer':
          this._roar(1.5, e.team === 1 ? 0.26 : 0.4, 1);
          if (e.team === 1) this._roar(1.2, 0.16, -1);   // away pocket cheers, home end sighs
          this._pulse(0.25);
          break;
        case 'groan': this._roar(1.3, 0.35, -1); this._pulse(0.15); break;
        case 'menu': this._beep(t, 660, 0.05, 0.06, 'triangle'); this._beep(t + 0.04, 990, 0.05, 0.04, 'triangle'); break;
        case 'fumble':
          this._thud(t, 150, 70, 0.4, 0.12); this._thud(t + 0.1, 130, 65, 0.25, 0.1);
          this._noise(out, t, 0.08, { ty: 'lowpass', f: 900, vel: 0.2 });
          break;
        case 'out':
          this._thud(t, 160, 80, 0.3, 0.1);
          this._whistle(t + 0.05, 0.28, 0.1);
          break;
        case 'popup': break;
        case 'fulltime':
          this._whistle(t, 0.38, 0.17); this._whistle(t + 0.55, 0.38, 0.17); this._whistle(t + 1.1, 1.5, 0.18);   // peep, peep, peeeep
          this._horn(t + 1.35, 1.5);
          this._pa(t + 3.0, rnd(2.0, 3.0));
          this._hype = 1.2;
          break;
        case 'gulp': {
          const p = rnd(0.9, 1.15);
          this._thud(t, 260 * p, 110 * p, 0.3, 0.13);
          this._noise(out, t, 0.12, { f: 500 * p, f1: 900 * p, q: 3, vel: 0.1, a: 0.02 });
          this._thud(t + 0.09, 190 * p, 100 * p, 0.14, 0.07);
          break;
        }
        case 'burp': {
          const p = rnd(0.85, 1.2), dur = rnd(0.45, 0.65);
          this._note(out, t, { w: ['sawtooth'], dets: [0], f: 85 * p, a: 0.03, d: dur, r: 0.15, vel: 0.35, lp: [500, 280, 0.2], q: 3, slide: [60 * p, dur / 2], vib: [32, 90] });
          this._noise(out, t, dur, { ty: 'lowpass', f: 600, f1: 300, vel: 0.1, a: 0.05 });
          break;
        }
        case 'clink':
          this._ping(t, rnd(2300, 2500), 0.12, 0.45); this._ping(t + 0.02, rnd(3100, 3400), 0.09, 0.4);
          this._noise(out, t, 0.015, { ty: 'highpass', f: 4000, vel: 0.1 });
          break;
        case 'card_flip':
          this._noise(out, t, 0.09, { ty: 'highpass', f: 2500, f1: 6000, q: 0.7, vel: 0.14, a: 0.03 });
          this._noise(out, t + 0.08, 0.03, { f: 3500, q: 1, vel: 0.12 });
          break;
        case 'coin':
          this._beep(t, 988, 0.07, 0.07, 'square'); this._beep(t + 0.07, 1319, 0.32, 0.07, 'square');
          this._ping(t + 0.07, 2638, 0.04, 0.3);
          break;
        case 'pack_shake': {
          for (let k = 0; k < 9; k++) this._noise(out, t + k * 0.055 + rnd(0, 0.02), 0.05, { f: rnd(1500, 3000), q: 2, vel: rnd(0.07, 0.14) });
          this._thud(t, 120, 70, 0.2, 0.2); this._thud(t + 0.28, 110, 65, 0.2, 0.2);
          break;
        }
        case 'reveal_bronze':
          this._bell(out, t, mtof(72), 0.14, 0.8); this._bell(out, t + 0.1, mtof(76), 0.1, 0.8);
          this._noise(out, t, 0.25, { f: 800, f1: 2400, q: 1, vel: 0.08, a: 0.15 });
          break;
        case 'reveal_silver':
          [72, 76, 79, 84].forEach((m, k) => this._bell(out, t + k * 0.07, mtof(m), 0.13, 1.1));
          this._swell(out, t, 0.3, 0.06);
          break;
        case 'reveal_gold':
          this._swell(out, t, 0.35, 0.1);
          [67, 72, 76, 79, 84, 88].forEach((m, k) => this._bell(out, t + 0.3 + k * 0.06, mtof(m), 0.13, 1.4));
          [60, 67, 72, 76].forEach((m) => this._brass(out, t + 0.3, m, 0.9, 0.06, 0.03));
          this._timp(out, t + 0.3, 48, 0.4);
          break;
        case 'reveal_icon': {
          this._noise(out, t, 1.0, { f: 300, f1: 8000, q: 1.5, vel: 0.14, a: 0.95 });
          this._timp(out, t, 43, 0.5); this._timp(out, t + 0.35, 43, 0.5); this._timp(out, t + 0.7, 48, 0.55);
          [[1.0, [60, 67, 72, 76], 1.6, 0.075], [1.0, [48, 55], 1.6, 0.08]].forEach(([dt, ns, d, v]) => ns.forEach((m) => this._brass(out, t + dt, m, d, v, 0.03)));
          [72, 76, 79, 84, 88, 91, 96].forEach((m, k) => this._bell(out, t + 1.0 + k * 0.07, mtof(m), 0.12, 1.8));
          this._swell(out, t + 1.0, 0.1, 0.12);
          this._timp(out, t + 1.0, 48, 0.6); this._kick(out, t + 1.0, 0.5);
          for (let k = 0; k < 12; k++) this._bell(out, t + 1.6 + k * 0.13, mtof(rnd(84, 100)), 0.05, 0.6, 4.1, 0.8);
          this._roar(2.8, 0.4, 1);
          break;
        }
        case 'buy':
          this._noise(out, t, 0.02, { ty: 'highpass', f: 3000, vel: 0.12 });
          this._ping(t + 0.04, 2093, 0.12, 0.5); this._ping(t + 0.13, 3136, 0.13, 0.9);
          this._beep(t + 0.13, 1568, 0.2, 0.03, 'triangle');
          break;
        case 'error':
          this._note(out, t, { w: ['square'], dets: [0], f: 220, a: 0.005, d: 0.12, r: 0.04, vel: 0.14, lp: [900, null] });
          this._note(out, t + 0.16, { w: ['square'], dets: [0], f: 165, a: 0.005, d: 0.2, r: 0.06, vel: 0.14, lp: [800, null] });
          break;
        case 'countdown': this._beep(t, 880, 0.14, 0.12); break;
        case 'go':
          this._beep(t, 1320, 0.4, 0.1);
          [67, 72, 76].forEach((m) => this._note(out, t, { w: ['triangle'], dets: [0], f: mtof(m + 12), a: 0.005, d: 0.25, r: 0.2, vel: 0.05 }));
          break;
      }
    }
  }

  root.Rugby.Audio = Audio;
})(globalThis);
