// Synthesised sounds, no audio files.
(function (root) {
  'use strict';
  class Audio {
    constructor() { this.ctx = null; this.muted = false; this.crowdGain = null; }

    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.6;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.makeNoise(2);
      this.startCrowd();
    }

    makeNoise(sec) {
      const len = this.ctx.sampleRate * sec, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    }

    setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.6; }

    startCrowd() {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.6;
      this.crowdGain = this.ctx.createGain(); this.crowdGain.gain.value = 0.05;
      src.connect(f); f.connect(this.crowdGain); this.crowdGain.connect(this.master);
      src.start();
    }

    crowd(level) {
      if (!this.crowdGain) return;
      this.crowdGain.gain.setTargetAtTime(0.04 + level * 0.14, this.ctx.currentTime, 0.4);
    }

    noise(dur, freq, q, vol, type = 'bandpass', attack = 0.005) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t, Math.random()); src.stop(t + dur + 0.05);
      return f;
    }

    tone(freq, dur, vol, type = 'sine', slideTo) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
    }

    whistle(long) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, dur = long ? 1.1 : 0.35;
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2600;
      const lfo = this.ctx.createOscillator(); lfo.frequency.value = 38;
      const lg = this.ctx.createGain(); lg.gain.value = 120;
      lfo.connect(lg); lg.connect(o.frequency);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.setValueAtTime(0.18, t + dur - 0.05); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); lfo.start(t); o.stop(t + dur); lfo.stop(t + dur);
    }

    play(type, e = {}) {
      if (!this.ctx || this.muted) return;
      switch (type) {
        case 'whistle': this.whistle(e.long); break;
        case 'siren': this.tone(440, 1.2, 0.15, 'sawtooth', 430); break;
        case 'kick': this.tone(140, 0.18, 0.5, 'sine', 50); this.noise(0.08, 1200, 1, 0.3); break;
        case 'pass': this.noise(0.09, 2400, 2, 0.15); break;
        case 'catch': this.tone(220, 0.08, 0.2, 'triangle', 120); break;
        case 'tackle': this.tone(90, 0.3, 0.6, 'sine', 40); this.noise(0.25, 300, 0.8, 0.5, 'lowpass'); break;
        case 'break': this.noise(0.5, 900, 0.5, 0.25, 'bandpass', 0.1); break;
        case 'bounce': this.tone(180, 0.07, 0.25, 'triangle', 100); break;
        case 'sidestep': this.noise(0.12, 1800, 1.5, 0.12); break;
        case 'dive': this.noise(0.2, 600, 0.7, 0.2); break;
        case 'switch': this.tone(880, 0.05, 0.05, 'square'); break;
        case 'try': this.noise(2.2, 900, 0.4, 0.5, 'bandpass', 0.2); this.tone(523, 0.2, 0.1, 'triangle'); setTimeout(() => this.tone(784, 0.4, 0.1, 'triangle'), 150); break;
        case 'cheer': this.noise(1.2, 1000, 0.4, 0.3, 'bandpass', 0.15); break;
        case 'groan': this.noise(1.0, 350, 0.6, 0.25, 'bandpass', 0.15); break;
        case 'menu': this.tone(660, 0.06, 0.08, 'square'); break;
      }
    }
  }
  root.Rugby.Audio = Audio;
})(globalThis);
