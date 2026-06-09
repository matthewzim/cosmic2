// A generative ambient bed: a slow four-voice drone under a long synthetic
// reverb, plus filtered wind that exists only near the ground. Nothing is
// sampled or streamed — it is all synthesised, so it weighs nothing and
// never repeats exactly. Brightness and register drift with altitude.

import { smoothstep } from './journey.js';

const VOICES = [
  { freq: 55.0, type: 'sine', gain: 0.50, lfo: 0.018 },   // A1
  { freq: 110.0, type: 'sine', gain: 0.34, lfo: 0.026 },  // A2
  { freq: 164.81, type: 'triangle', gain: 0.16, lfo: 0.031 }, // E3
  { freq: 220.0, type: 'sine', gain: 0.12, lfo: 0.044 },  // A3
  { freq: 277.18, type: 'sine', gain: 0.07, lfo: 0.052 }, // C#4 — hope, faintly
];

export class Ambience {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.started = false;
  }

  start() {
    if (this.started) return;
    this.started = true;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (_) { this.started = false; return; }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.master.gain.linearRampToValueAtTime(this.enabled ? 0.16 : 0, now + 6);

    // long soft reverb from shaped noise
    const convolver = ctx.createConvolver();
    convolver.buffer = this._impulse(7, 2.4);
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    const dry = ctx.createGain(); dry.gain.value = 0.6;
    this.bus = ctx.createGain();
    this.bus.connect(dry).connect(this.master);
    this.bus.connect(convolver).connect(wet).connect(this.master);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 700;
    this.filter.Q.value = 0.4;
    this.filter.connect(this.bus);

    this.voiceGains = [];
    for (const v of VOICES) {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      osc.detune.value = (Math.random() - 0.5) * 7;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      g.gain.linearRampToValueAtTime(v.gain, now + 8 + Math.random() * 5);
      // each voice breathes on its own slow cycle
      const lfo = ctx.createOscillator();
      lfo.frequency.value = v.lfo;
      lfo.start(now + Math.random() * 20);
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = v.gain * 0.45;
      lfo.connect(lfoGain).connect(g.gain);
      osc.connect(g).connect(this.filter);
      osc.start(now);
      this.voiceGains.push(g);
    }

    // ground-level wind: pink-ish noise through a wandering bandpass
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(8);
    noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 480;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.06;
    noise.connect(this.windFilter).connect(this.windGain).connect(this.bus);
    noise.start(now);
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.05;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 180;
    windLfo.connect(windLfoGain).connect(this.windFilter.frequency);
    windLfo.start(now);

    // a high, almost subliminal shimmer for deep space
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.value = 1108.7; // C#6
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0;
    shimmer.connect(this.shimmerGain).connect(this.bus);
    shimmer.start(now);
  }

  _impulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  _noiseBuffer(seconds) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + 0.029 * white;
      b1 = 0.985 * b1 + 0.032 * white;
      b2 = 0.95 * b2 + 0.048 * white;
      data[i] = (b0 + b1 + b2) * 0.6;
    }
    return buf;
  }

  // altitude-aware mixing
  update(e) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    const space = smoothstep(6.5, 9, e);          // how far from the ground
    const deep = smoothstep(18, 26.5, e);         // how far from everything
    this.windGain.gain.setTargetAtTime(0.07 * (1 - smoothstep(3.2, 6, e)), t, 0.8);
    this.filter.frequency.setTargetAtTime(700 + space * 900 + deep * 600, t, 1.2);
    this.shimmerGain.gain.setTargetAtTime(deep * 0.012, t, 2.0);
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.16 : 0, this.ctx.currentTime, 0.4);
    }
    return this.enabled;
  }
}
