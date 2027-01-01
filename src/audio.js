// Procedural sound engine: every sound is synthesised live with Web Audio
// (oscillators, looped noise buffers, filters and a generated reverb impulse;
// the engines run as a small model in engineWorklet.js). No audio files. The AudioContext is created lazily on the
// first unlock() so this module imports cleanly anywhere (SSR, Node, tests).

import workletUrl from './engineWorklet.js?url&no-inline';
import { runNow, runSlowly, shared } from './steps.js';
import { Music } from './music.js';
import { ENGINES, engineOf, gearAt, revsAt } from './engines.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// note frequencies used by chimes and the fanfare
const N = {
  C4: 261.63, E4: 329.63, G4: 392.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, A6: 1760.0, B6: 1975.53,
  C7: 2093.0,
};

// mix levels (linear gain)
const LEVEL = {
  master: 0.8,
  ui: 0.35,
  music: 0.5,     // countdown, chimes, fanfare
  sfx: 0.75,      // impacts, landings, boost pads
  engine: 0.36,
  tyres: 0.4,
  road: 0.16,
  wind: 0.2,
  ambience: 0.9,
  rival: 0.3,     // per voice, at point-blank range
  preview: 0.75,  // the car in the garage
  reverb: 0.28,
};

const SCENERIES = ['normal', 'daytona', 'mountain', 'forest'];
const ENVIRONMENTS = ['sunny', 'cloudy', 'rainy', 'snowy', 'sunset', 'evening'];

/* ── Smoothed parameter helper ──────────────────────────── */

// setTargetAtTime every frame is cheap, but skip calls that wouldn't change
// anything audible so the automation timeline stays short.
const lastTarget = new WeakMap();
function glide(param, v, t, tc = 0.05) {
  const prev = lastTarget.get(param);
  if (prev !== undefined && Math.abs(prev - v) <= Math.max(1e-4, Math.abs(v) * 0.002)) return;
  lastTarget.set(param, v);
  param.setTargetAtTime(v, t, tc);
}

/* Shared noise, looped with random offsets so repeats do not line up. */
function* makeNoise(ctx) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.floor(sr * 3);
  const noise = { white: ctx.createBuffer(1, len, sr), pink: ctx.createBuffer(1, len, sr), brown: ctx.createBuffer(1, len, sr) };
  const w = noise.white.getChannelData(0);
  const p = noise.pink.getChannelData(0);
  const b = noise.brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < len; i++) {
    if (i % 10000 === 9999) yield;
    const x = Math.random() * 2 - 1;
    w[i] = x;
    // Paul Kellet pink filter
    b0 = 0.99886 * b0 + x * 0.0555179;
    b1 = 0.99332 * b1 + x * 0.0750759;
    b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856;
    b4 = 0.55 * b4 + x * 0.5329522;
    b5 = -0.7616 * b5 - x * 0.016898;
    p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
    b6 = x * 0.115926;
    br = (br + 0.02 * x) / 1.02;
    b[i] = br * 3.5;
  }
  // smooth the loop seam of the brown noise (it drifts)
  const fade = Math.floor(sr * 0.05);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    b[i] *= k;
    b[len - 1 - i] *= k;
  }
  return noise;
}

/* The echo of a wide open place: noise that dies away. */
function* makeImpulse(ctx, seconds, decay) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      if (i % 10000 === 9999) yield;
      // early-ish onset, darker towards the end
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < sr * 0.008 ? i / (sr * 0.008) : 1);
    }
  }
  return buf;
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = LEVEL.master;
    this.mix = { engine: 1, effects: 1, music: 1 }; // the player's own balance
    this.faders = { engine: [], effects: [], music: [] };
    this.song = null;       // 'menu', 'race' or null for silence
    this.muffled = false;
    this.paused = false;
    this.lookBack = false;
    this.scenery = 'normal';
    this.environment = 'sunny';
    this.crowdProximity = 0;

    this.race = null;       // continuous car layers while racing
    this.amb = null;        // ambience group while racing
    this._raceWanted = false;
    this._hiddenSuspend = false;
    this._visHooked = false;

    // per-frame car state
    this._lastT = 0;
    this.body = 'gt';
    this._revs = 0;
    this._shiftT = -1;
    this._blipT = -1;
    this._lastImpact = -1;
    this._lastImpactStrength = 0;
    this._lastLand = -1;
    this._lastUi = -1;
    this._opening = shared(() => this._openSteps());
  }

  /* ── Context lifecycle ─────────────────────────────────── */

  /* Opening the sound system takes a while. Do it in small steps when the page opens: it stays
     silent until unlock(), which the browser only allows on a click or a key. */
  prepare() {
    if (this.enabled) runSlowly(this._opening());
  }

  _open() {
    return !!this.ctx || runNow(this._opening());
  }

  * _openSteps() {
    const AC = typeof globalThis !== 'undefined'
      ? (globalThis.AudioContext || globalThis.webkitAudioContext)
      : null;
    if (!AC) return false;
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) {
      try { ctx = new AC(); } catch (e2) { return false; }
    }
    yield;
    const noise = yield* makeNoise(ctx);
    const impulse = yield* makeImpulse(ctx, 2.2, 3);
    // from here on the sound is open
    this.ctx = ctx;
    this._buildGraph(noise, impulse);
    this.songs = new Music(ctx, this.songFilter);
    this.songs.on = this.mix.music > 0;
    this.songs.play(this.song);
    if (this.songs.on) this.songs.record('menu').then(() => this.songs.record('race'));
    // the engines run in the audio thread; where that is missing a simple tone stands in
    this.engineReady = this.ctx.audioWorklet
      ? this.ctx.audioWorklet.addModule(workletUrl).then(() => true, () => false)
      : Promise.resolve(false);
    this._hookVisibility();
    if (this._raceWanted) this._buildRace();
    return true;
  }

  unlock() {
    if (!this._open()) return;
    if (this.enabled && !this._isHidden() && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      const p = this.ctx.resume && this.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    if (!this.enabled) this._suspendSoon();
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.ctx) return;
    this._applyMaster();
    if (this.enabled) {
      if (!this._isHidden() && this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } else {
      this._suspendSoon();
    }
  }

  setVolume(v) {
    this.volume = clamp(num(v, LEVEL.master), 0, 1);
    if (this.ctx) this._applyMaster();
  }

  /* kind: 'engine', 'effects' or 'music'; v: 0..1, where 1 is the normal mix. */
  setMix(kind, v) {
    if (!(kind in this.mix)) return;
    this.mix[kind] = clamp(num(v, 1), 0, 1);
    if (!this.ctx) return;
    this.songs.on = this.mix.music > 0;
    const t = this.ctx.currentTime;
    for (const f of this.faders[kind]) {
      f.gain.cancelScheduledValues(t);
      f.gain.setTargetAtTime(this.mix[kind] ** 2, t, 0.04);
    }
  }

  // everything of one kind goes to `dest` through one of these
  _fader(kind, dest) {
    const f = this._gain(this.mix[kind] ** 2, dest);
    this.faders[kind].push(f);
    return f;
  }

  _applyMaster() {
    const t = this.ctx.currentTime;
    const target = this.enabled ? this.volume * this.volume : 0; // perceptual curve
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(target, t, 0.04);
  }

  _suspendSoon() {
    // let the fade finish, then stop burning CPU while muted
    const ctx = this.ctx;
    setTimeout(() => {
      if (ctx && !this.enabled && ctx.state === 'running' && ctx.suspend) {
        const p = ctx.suspend();
        if (p && p.catch) p.catch(() => {});
      }
    }, 150);
  }

  _isHidden() {
    return typeof document !== 'undefined' && !!document.hidden;
  }

  _hookVisibility() {
    if (this._visHooked || typeof document === 'undefined' || !document.addEventListener) return;
    this._visHooked = true;
    document.addEventListener('visibilitychange', () => {
      const ctx = this.ctx;
      if (!ctx) return;
      if (document.hidden) {
        if (ctx.state === 'running') {
          this._hiddenSuspend = true;
          const p = ctx.suspend();
          if (p && p.catch) p.catch(() => {});
        }
      } else if (this._hiddenSuspend) {
        this._hiddenSuspend = false;
        if (this.enabled && ctx.state === 'suspended') {
          const p = ctx.resume();
          if (p && p.catch) p.catch(() => {});
        }
      }
    });
  }

  _ready() {
    return !!this.ctx && this.enabled && this.ctx.state !== 'closed';
  }

  /* ── Master graph ──────────────────────────────────────── */

  _buildGraph(noise, impulse) {
    const ctx = this.ctx;
    const t = ctx.currentTime;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.setValueAtTime(-14, t);
    this.comp.knee.setValueAtTime(10, t);
    this.comp.ratio.setValueAtTime(4, t);
    this.comp.attack.setValueAtTime(0.004, t);
    this.comp.release.setValueAtTime(0.22, t);
    this.comp.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.setValueAtTime(0, t);
    this.master.connect(this.comp);
    this._applyMaster();

    // reverb: generated stereo impulse, shared by everything via sends
    this.verbIn = ctx.createGain();
    this.verbOut = ctx.createGain();
    this.verbOut.gain.setValueAtTime(LEVEL.reverb, t);
    try {
      this.verb = ctx.createConvolver();
      this.verb.buffer = impulse;
      this.verbIn.connect(this.verb);
      this.verb.connect(this.verbOut);
    } catch (e) {
      this.verb = null; // no reverb, sends go nowhere
    }
    this.verbOut.connect(this.master);

    // UI and music are never ducked by the pause menu
    this.uiBus = ctx.createGain();
    this.uiBus.gain.setValueAtTime(LEVEL.ui, t);
    this.uiBus.connect(this._fader('effects', this.master));
    this.uiVerb = this._gain(LEVEL.music, this._fader('effects', this.verbIn));
    // the engine you hear in the garage
    this.garageBus = this._gain(LEVEL.ui, this._fader('engine', this.master));

    this.musicBus = ctx.createGain();
    this.musicBus.gain.setValueAtTime(LEVEL.music, t);
    this.musicBus.connect(this._fader('music', this.master));
    this.musicVerb = ctx.createGain();
    this.musicVerb.gain.setValueAtTime(LEVEL.music, t);
    this.musicVerb.connect(this._fader('music', this.verbIn));

    // background music; behind the pause menu it sounds as if from the next room
    this.songBus = this._gain(1, this._fader('music', this.master));
    this.songFilter = this._filter('lowpass', this.muffled ? 420 : 16000, 0.5, this.songBus);

    // race bus: everything in-world, ducked while paused, filtered on look-back
    this.lookFilter = ctx.createBiquadFilter();
    this.lookFilter.type = 'lowpass';
    this.lookFilter.Q.setValueAtTime(0.5, t);
    this.lookFilter.frequency.setValueAtTime(this.lookBack ? 4500 : 20000, t);
    this.lookFilter.connect(this.master);

    this.raceBus = ctx.createGain();
    this.raceBus.gain.setValueAtTime(this.paused ? 0 : 1, t);
    this.raceBus.connect(this.lookFilter);
    this.raceVerb = ctx.createGain();
    this.raceVerb.gain.setValueAtTime(this.paused ? 0 : 1, t);
    this.raceVerb.connect(this.verbIn);

    this.engineBus = this._fader('engine', this.raceBus);
    this.engineVerb = this._fader('engine', this.raceVerb);
    this.worldBus = this._fader('effects', this.raceBus);
    this.worldVerb = this._fader('effects', this.raceVerb);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.setValueAtTime(LEVEL.sfx, t);
    this.sfxBus.connect(this.worldBus);

    this.noise = noise;
  }

  /* ── Node helpers ──────────────────────────────────────── */

  _gain(v, dest) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v, this.ctx.currentTime);
    if (dest) g.connect(dest);
    return g;
  }

  _filter(type, f, q = 0.707, dest) {
    const n = this.ctx.createBiquadFilter();
    const t = this.ctx.currentTime;
    n.type = type;
    n.frequency.setValueAtTime(f, t);
    n.Q.setValueAtTime(q, t);
    if (dest) n.connect(dest);
    return n;
  }

  _osc(type, f, dest) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, this.ctx.currentTime);
    if (dest) o.connect(dest);
    return o;
  }

  _noiseSrc(kind = 'white', dest) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise[kind];
    s.loop = true;
    if (dest) s.connect(dest);
    return s;
  }

  _panner(pan, dest) {
    if (!this.ctx.createStereoPanner) return null;
    const p = this.ctx.createStereoPanner();
    p.pan.setValueAtTime(clamp(pan, -1, 1), this.ctx.currentTime);
    if (dest) p.connect(dest);
    return p;
  }

  // a group of continuous nodes with one output gain, torn down together
  _group(dest, verbDest, verbAmt = 0) {
    const out = this._gain(0, dest);
    const g = { out, srcs: [], nodes: [out], verb: null };
    if (verbDest && verbAmt > 0) {
      g.verb = this._gain(verbAmt, verbDest);
      out.connect(g.verb);
      g.nodes.push(g.verb);
    }
    return g;
  }

  _keep(g, ...nodes) {
    for (const n of nodes) if (n) g.nodes.push(n);
    return nodes[0];
  }

  _startSrc(g, src, offsetRandom = false) {
    g.srcs.push(src);
    g.nodes.push(src);
    const t = this.ctx.currentTime;
    if (offsetRandom && src.buffer) src.start(t, Math.random() * (src.buffer.duration || 1));
    else src.start(t);
    return src;
  }

  // LFO: osc -> depth gain -> param (param's own value acts as the centre)
  _lfo(g, f, depth, param, type = 'sine') {
    const o = this._osc(type, f);
    const d = this._gain(depth);
    o.connect(d);
    d.connect(param);
    this._keep(g, d);
    this._startSrc(g, o);
    return { osc: o, depth: d };
  }

  _killGroup(g, fade = 0.35) {
    if (!g) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    g.out.gain.cancelScheduledValues(t);
    g.out.gain.setTargetAtTime(0, t, fade / 4);
    const stopAt = t + fade + 0.05;
    for (const s of g.srcs) {
      try { s.stop(stopAt); } catch (e) { /* already stopped */ }
    }
    setTimeout(() => {
      for (const n of g.nodes) {
        n.port?.postMessage({ stop: true });
        try { n.disconnect(); } catch (e) { /* ignore */ }
      }
      g.nodes.length = 0;
      g.srcs.length = 0;
    }, (fade + 0.25) * 1000);
  }

  _env(param, t, attack, peak, dur) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.005));
  }

  // one-shot tone: { t, type, f, f1, glide, dur, attack, gain, dest, pan, send, detune }
  _tone(o) {
    const ctx = this.ctx;
    const t = o.t !== undefined ? o.t : ctx.currentTime;
    const dur = o.dur || 0.2;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || dur));
    if (o.detune) osc.detune.setValueAtTime(o.detune, t);
    const g = ctx.createGain();
    this._env(g.gain, t, o.attack || 0.004, o.gain || 0.2, dur);
    osc.connect(g);
    const nodes = [osc, g];
    let out = g;
    if (o.pan) {
      const p = this._panner(o.pan);
      if (p) { g.connect(p); out = p; nodes.push(p); }
    }
    out.connect(o.dest || this.sfxBus);
    if (o.send && o.sendDest) {
      const s = this._gain(o.send, o.sendDest);
      out.connect(s);
      nodes.push(s);
    }
    osc.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } } };
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  // one-shot filtered noise: { t, kind, filter, f, f1, glide, q, dur, attack, gain, dest, pan, send, sendDest }
  _noise(o) {
    const ctx = this.ctx;
    const t = o.t !== undefined ? o.t : ctx.currentTime;
    const dur = o.dur || 0.2;
    const src = ctx.createBufferSource();
    src.buffer = this.noise[o.kind || 'white'];
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || dur));
    f.Q.setValueAtTime(o.q || 0.8, t);
    const g = ctx.createGain();
    this._env(g.gain, t, o.attack || 0.003, o.gain || 0.2, dur);
    src.connect(f);
    f.connect(g);
    const nodes = [src, f, g];
    let out = g;
    if (o.pan) {
      const p = this._panner(o.pan);
      if (p) { g.connect(p); out = p; nodes.push(p); }
    }
    out.connect(o.dest || this.sfxBus);
    if (o.send && o.sendDest) {
      const s = this._gain(o.send, o.sendDest);
      out.connect(s);
      nodes.push(s);
    }
    src.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } } };
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.03);
  }

  // soft bell: a few inharmonic sine partials with faster-decaying highs
  _bell(f, t, gain = 0.2, dur = 0.9, dest = this.musicBus) {
    const sendDest = dest === this.uiBus ? this.uiVerb : this.musicVerb;
    const parts = [[1, 1, 1], [2.0, 0.35, 0.55], [3.01, 0.14, 0.35], [4.2, 0.06, 0.25]];
    for (const [mul, amp, len] of parts) {
      this._tone({ t, f: f * mul, dur: dur * len, attack: 0.003, gain: gain * amp, dest, send: 0.6, sendDest });
    }
  }

  /* ── UI sounds ─────────────────────────────────────────── */

  ui(kind) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    // hover spam guard
    if (kind === 'hover' && t - this._lastUi < 0.04) return;
    this._lastUi = t;
    const d = this.uiBus;
    switch (kind) {
      case 'hover':
        this._tone({ t, f: 2300, dur: 0.03, attack: 0.002, gain: 0.05, dest: d });
        break;
      case 'click':
        this._tone({ t, type: 'triangle', f: 1500, f1: 900, dur: 0.05, attack: 0.002, gain: 0.25, dest: d });
        this._noise({ t, filter: 'highpass', f: 4000, dur: 0.018, attack: 0.001, gain: 0.06, dest: d });
        break;
      case 'back':
        this._tone({ t, type: 'triangle', f: 950, f1: 520, dur: 0.09, gain: 0.2, dest: d });
        break;
      case 'toggle':
        this._tone({ t, type: 'triangle', f: 1300, dur: 0.035, attack: 0.002, gain: 0.18, dest: d });
        this._tone({ t: t + 0.05, type: 'triangle', f: 1750, dur: 0.04, attack: 0.002, gain: 0.18, dest: d });
        break;
      case 'post':
        this._tone({ t, f: 700, f1: 1400, dur: 0.12, attack: 0.01, gain: 0.16, dest: d });
        this._bell(N.A6, t + 0.07, 0.1, 0.5, d);
        break;
      case 'error':
        this._tone({ t, type: 'square', f: 165, dur: 0.09, attack: 0.004, gain: 0.07, dest: d });
        this._tone({ t: t + 0.12, type: 'square', f: 150, dur: 0.12, attack: 0.004, gain: 0.07, dest: d });
        break;
      case 'success':
        this._bell(N.C6, t, 0.14, 0.6, d);
        this._bell(N.G6, t + 0.09, 0.14, 0.8, d);
        break;
      case 'place':
        this._tone({ t, f: 520, f1: 250, dur: 0.08, attack: 0.002, gain: 0.3, dest: d });
        this._noise({ t, filter: 'lowpass', f: 1400, dur: 0.035, attack: 0.001, gain: 0.08, dest: d });
        break;
      case 'remove':
        this._tone({ t, f: 340, f1: 140, dur: 0.1, attack: 0.002, gain: 0.26, dest: d });
        this._noise({ t, f: 800, q: 1.2, dur: 0.06, attack: 0.002, gain: 0.08, dest: d });
        break;
      default:
        this._tone({ t, type: 'triangle', f: 1200, dur: 0.04, attack: 0.002, gain: 0.15, dest: d });
    }
  }

  /* ── Countdown, chimes, fanfare ────────────────────────── */

  countdown(step) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const d = this.musicBus;
    if (num(step) > 0) {
      this._tone({ t, f: N.D5, dur: 0.24, attack: 0.004, gain: 0.32, dest: d, send: 0.25, sendDest: this.musicVerb });
      this._tone({ t, type: 'triangle', f: N.D5 * 2, dur: 0.14, attack: 0.004, gain: 0.06, dest: d });
    } else {
      this._tone({ t, f: N.D6, dur: 0.7, attack: 0.004, gain: 0.34, dest: d, send: 0.35, sendDest: this.musicVerb });
      this._tone({ t, type: 'triangle', f: N.D6 * 1.5, dur: 0.45, attack: 0.004, gain: 0.08, dest: d });
      this._tone({ t, type: 'triangle', f: N.D5, dur: 0.5, attack: 0.004, gain: 0.1, dest: d });
    }
  }

  lap(kind = 'lap') {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    if (kind === 'best') {
      [N.C6, N.E6, N.G6, N.C7].forEach((f, i) => this._bell(f, t + i * 0.085, 0.16, i === 3 ? 1.4 : 0.7));
    } else if (kind === 'final') {
      // ding-dong twice: final lap
      this._bell(N.A5, t, 0.2, 0.7);
      this._bell(N.E6, t + 0.18, 0.18, 0.8);
      this._bell(N.A5, t + 0.42, 0.2, 0.7);
      this._bell(N.E6, t + 0.6, 0.18, 1.1);
    } else {
      this._bell(N.C6, t, 0.18, 0.7);
      this._bell(N.G6, t + 0.12, 0.16, 1.0);
    }
  }

  sector(color) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    if (color === 'purple') {
      this._bell(N.E6, t, 0.14, 0.5);
      this._bell(N.B6, t + 0.07, 0.13, 0.8);
      this._tone({ t: t + 0.07, f: N.E6 * 2, dur: 0.5, attack: 0.02, gain: 0.025, dest: this.musicBus, send: 1, sendDest: this.musicVerb });
    } else if (color === 'yellow') {
      this._bell(N.E5, t, 0.12, 0.45);
      this._bell(N.B4, t + 0.1, 0.11, 0.6);
    } else {
      this._bell(N.A5, t, 0.12, 0.6);
      this._bell(N.E6, t, 0.06, 0.5);
    }
  }

  // brass voice: two detuned saws through a lowpass with a brassy filter swell
  _brass(f, t, dur, gain) {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(1.2, t);
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(6000, f * 6), t + 0.07);
    lp.frequency.exponentialRampToValueAtTime(Math.min(3500, f * 3), t + 0.3);
    lp.frequency.setTargetAtTime(500, t + dur, 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.035);
    g.gain.setTargetAtTime(gain * 0.72, t + 0.05, 0.12);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.09);
    lp.connect(g);
    g.connect(this.musicBus);
    const s = this._gain(0.5, this.musicVerb);
    g.connect(s);
    const nodes = [lp, g, s];
    const end = t + dur + 0.6;
    let alive = 2;
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.985, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.05); // lip scoop
      o.detune.setValueAtTime(det, t);
      o.connect(lp);
      o.onended = () => {
        try { o.disconnect(); } catch (e) { /* ignore */ }
        if (--alive === 0) for (const n of nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
      };
      o.start(t);
      o.stop(end);
    }
  }

  finish() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime + 0.02;
    const v = 0.13;
    // da-da-da daaa, da-DAAAA
    this._brass(N.G4, t, 0.12, v);
    this._brass(N.C5, t + 0.15, 0.12, v);
    this._brass(N.E5, t + 0.3, 0.12, v);
    this._brass(N.G5, t + 0.45, 0.32, v);
    this._brass(N.E5, t + 0.8, 0.12, v);
    const c = t + 0.98;
    for (const f of [N.C4, N.G4, N.C5, N.E5, N.G5]) this._brass(f, c, 1.5, v * 0.75);
    // timpani hit and a cymbal wash under the final chord
    this._tone({ t: c, f: 98, f1: 62, glide: 0.4, dur: 1.0, attack: 0.004, gain: 0.35, dest: this.musicBus, send: 0.4, sendDest: this.musicVerb });
    this._noise({ t: c, filter: 'highpass', f: 5500, q: 0.5, dur: 1.8, attack: 0.004, gain: 0.07, dest: this.musicBus, send: 0.6, sendDest: this.musicVerb });
  }

  /* name: 'menu', 'race' or null. Cheap to call in every frame. */
  setSong(name, muffled = false) {
    if (name !== this.song) {
      this.song = name;
      this.songs?.play(name, name === 'race' ? 0.2 : 0.9);
    }
    if (muffled !== this.muffled) {
      this.muffled = muffled;
      if (this.ctx) this.songFilter.frequency.setTargetAtTime(muffled ? 420 : 16000, this.ctx.currentTime, 0.12);
    }
  }

  /* ── Race layers ───────────────────────────────────────── */

  startRace(body = 'gt') {
    this._raceWanted = true;
    this.body = body;
    this.stopPreview();
    if (!this.ctx || this.race) return;
    this._buildRace();
  }

  stopRace() {
    this._raceWanted = false;
    if (!this.ctx) return;
    if (this.race) {
      this._killGroup(this.race.g, 0.45);
      this._killGroup(this.race.eg, 0.45);
      this.race = null;
    }
    if (this.amb) {
      this._killGroup(this.amb.g, 0.6);
      this.amb = null;
    }
  }

  setPaused(p) {
    this.paused = !!p;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = this.paused ? 0 : 1;
    for (const bus of [this.raceBus, this.raceVerb]) {
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(v, t, this.paused ? 0.05 : 0.15);
    }
  }

  setLookBack(on) {
    this.lookBack = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.lookFilter.frequency.cancelScheduledValues(t);
    this.lookFilter.frequency.setTargetAtTime(this.lookBack ? 4500 : 20000, t, 0.08);
  }

  _buildRace() {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const g = this._group(this.worldBus);
    const eg = this._group(this.engineBus); // all engines, yours and the others
    for (const x of [g, eg]) x.out.gain.setTargetAtTime(1, t, 0.15);
    const r = { g, eg };

    // shared noise sources for this race (filters branch off them)
    const white = this._noiseSrc('white');
    const brown = this._noiseSrc('brown');

    /* ── Engine ───── */
    // the sound itself comes from _addEngines, once the audio thread is ready
    const engMix = this._keep(eg, this._gain(LEVEL.engine, eg.out));
    // the road and the walls answer a little
    const engSend = this._keep(eg, this._gain(0.1, this.engineVerb));
    engMix.connect(engSend);

    /* ── Tyres ───── */
    const tyres = this._keep(g, this._gain(LEVEL.tyres, g.out));
    // squeal: two resonant bands with a wobbling centre
    const sq1 = this._keep(g, this._filter('bandpass', 1250, 14));
    const sq2 = this._keep(g, this._filter('bandpass', 1900, 11));
    const sqG = this._keep(g, this._gain(0, tyres));
    const sq2G = this._keep(g, this._gain(0.55, sqG));
    white.connect(sq1); white.connect(sq2);
    sq1.connect(sqG); sq2.connect(sq2G);
    this._lfo(g, 5.7, 70, sq1.frequency);
    this._lfo(g, 3.1, 90, sq2.frequency);
    this._lfo(g, 1.7, 40, sq1.frequency, 'triangle');
    // scrub: broadband lower skid
    const skBp = this._keep(g, this._filter('bandpass', 420, 0.9));
    const skG = this._keep(g, this._gain(0, tyres));
    white.connect(skBp);
    skBp.connect(skG);
    // gravel / grass: lowpassed brown noise, choppy amplitude
    const grLp = this._keep(g, this._filter('lowpass', 650, 0.8));
    const grAm = this._keep(g, this._gain(0.6));
    const grG = this._keep(g, this._gain(0, tyres));
    brown.connect(grLp);
    grLp.connect(grAm);
    grAm.connect(grG);
    const grHi = this._keep(g, this._filter('bandpass', 2600, 1.2));
    const grHiG = this._keep(g, this._gain(0.25, grAm));
    white.connect(grHi);
    grHi.connect(grHiG);
    this._lfo(g, 17, 0.25, grAm.gain, 'square');
    this._lfo(g, 6.3, 0.18, grAm.gain);
    this._lfo(g, 2.2, 0.12, grAm.gain, 'triangle');
    Object.assign(r, { sq1, sq2, sqG, skG, skBp, grG, grLp });

    /* ── Road and wind ───── */
    const rdLp = this._keep(g, this._filter('lowpass', 250, 0.7));
    const rdG = this._keep(g, this._gain(0, g.out));
    brown.connect(rdLp);
    rdLp.connect(rdG);
    const wdHp = this._keep(g, this._filter('highpass', 700, 0.6));
    const wdLp = this._keep(g, this._filter('lowpass', 5000, 0.5));
    const wdG = this._keep(g, this._gain(0, g.out));
    white.connect(wdHp);
    wdHp.connect(wdLp);
    wdLp.connect(wdG);
    this._lfo(g, 0.37, 220, wdHp.frequency);
    Object.assign(r, { rdLp, rdG, wdHp, wdLp, wdG });

    /* ── Boost whoosh ───── */
    const bsBp = this._keep(g, this._filter('bandpass', 1200, 1.4));
    const bsG = this._keep(g, this._gain(0, g.out));
    white.connect(bsBp);
    bsBp.connect(bsG);
    this._lfo(g, 2.3, 500, bsBp.frequency);
    const bsTone = this._osc('sawtooth', 110);
    const bsToneLp = this._keep(g, this._filter('lowpass', 900, 3, bsG));
    const bsToneG = this._keep(g, this._gain(0.08, bsToneLp));
    bsTone.connect(bsToneG);
    this._startSrc(g, bsTone);
    Object.assign(r, { bsG, bsBp, bsTone });

    /* ── Rival engines ───── */
    r.rivals = [];
    for (let i = 0; i < 3; i++) {
      const pan = this._panner(0);
      const vg = this._keep(eg, this._gain(0, pan || eg.out));
      if (pan) { this._keep(eg, pan); pan.connect(eg.out); }
      const lp = this._keep(eg, this._filter('lowpass', 900, 0.7, vg));
      r.rivals.push({ gain: vg, pan, lp, engine: null, key: null, body: null, gear: 0, speed: 0, load: 0 });
    }

    this._startSrc(g, white, true);
    this._startSrc(g, brown, true);

    this.race = r;
    this._lastT = t;
    this._revs = 0;
    this._shiftT = -1;
    this._blipT = -1;
    this._buildAmbience();

    const { body } = this;
    this.engineReady.then((ok) => {
      if (this.race !== r) return;
      r.engine = this._engine(eg, engineOf(body), engMix, ok);
      for (const v of r.rivals) {
        v.engine = this._engine(eg, ENGINES.gt, v.lp, ok);
        v.engine.tune(this.ctx.currentTime, ENGINES.gt.idle, 0, false);
      }
    });
  }

  /* One running engine. tune() sets its speed in turns a minute and its load 0..1. */
  _engine(g, spec, dest, worklet) {
    const ctx = this.ctx;
    let engine = spec;
    if (worklet) {
      const node = new AudioWorkletNode(ctx, 'engine', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { engine: spec },
      });
      node.connect(dest);
      this._keep(g, node);
      const rpmP = node.parameters.get('rpm');
      const loadP = node.parameters.get('load');
      const onP = node.parameters.get('on');
      return {
        get spec() { return engine; },
        rpm: rpmP,
        load: loadP,
        tune(t, rpm, load, on = true, tc = 0.02) {
          glide(rpmP, rpm, t, tc);
          glide(loadP, load, t, 0.03);
          if (onP.value !== (on ? 1 : 0)) onP.value = on ? 1 : 0;
        },
        set(next) { engine = next; node.port.postMessage({ engine: next }); },
        cut(seconds) { node.port.postMessage({ cut: seconds }); },
      };
    }
    // no audio thread: the firing note and its half as plain tones
    const vol = this._keep(g, this._gain(0, dest));
    const lp = this._keep(g, this._filter('lowpass', 900, 1.5, vol));
    const o1 = this._osc('sawtooth', 60, lp);
    const o2 = this._osc('triangle', 30, lp);
    this._startSrc(g, o1);
    this._startSrc(g, o2);
    return {
      get spec() { return engine; },
      tune(t, rpm, load, on = true, tc = 0.02) {
        const f = (rpm / 120) * engine.fire.length;
        glide(o1.frequency, f, t, tc);
        glide(o2.frequency, f / 2, t, tc);
        glide(lp.frequency, engine.dark + load * engine.bright * 0.6, t, 0.05);
        glide(vol.gain, on ? 0.2 + load * 0.35 : 0, t, 0.05);
      },
      set(next) { engine = next; },
      cut() {},
    };
  }

  updateCar(state) {
    const r = this.race;
    if (!r || !this.ctx) return;
    const s = state || {};
    const t = this.ctx.currentTime;
    const dt = clamp(t - this._lastT, 0, 0.1);
    this._lastT = t;

    const speed = Math.max(0, num(s.speed));
    const gear = num(s.gear) | 0;
    const throttle = clamp(num(s.throttle), 0, 1);
    const brake = clamp(num(s.brake), 0, 1);
    const slip = clamp(num(s.slip), 0, 1);
    const air = !!s.air;
    const off = !!s.offTrack && !air;
    const boost = !!s.boost;
    /* engine */
    if (r.engine) {
      const { engine } = r;
      const e = engine.spec;
      let revs = clamp(num(s.revs), 0, 1);
      const free = gear === 0 || air;
      if (air && throttle > 0) revs = 1; // the wheels spin freely
      // the engine speeds up by itself for a moment to match a lower gear
      const blip = t - this._blipT < 0.11;
      if (blip) revs = Math.min(1, revs + 0.12);
      const shifting = t - this._shiftT < e.shift * 2;
      const tau = shifting ? e.shift * 0.7 : free ? e.revs * (revs > this._revs ? 1 : 1.9) : 0.03;
      this._revs += (revs - this._revs) * (1 - Math.exp(-dt / tau));
      const rpm = Math.max(e.idle, this._revs * e.redline);
      engine.tune(t, rpm, blip ? 0.6 : throttle);
    }

    /* tyres */
    const grip = !air && !off;
    const sp = clamp(speed / 18, 0, 1);
    const squeal = grip ? Math.pow(slip, 1.3) * sp : 0;
    glide(r.sqG.gain, squeal * 0.45, t, 0.06);
    glide(r.sq1.frequency, 1150 + slip * 450 + sp * 120, t, 0.1);
    glide(r.sq2.frequency, 1800 + slip * 500, t, 0.1);
    const scrub = grip ? clamp(slip * 0.8 + brake * 0.25 * sp, 0, 1) * sp : 0;
    glide(r.skG.gain, scrub * 0.35, t, 0.06);
    glide(r.grG.gain, off ? 0.12 + clamp(speed / 40, 0, 1) * 0.55 : 0, t, 0.06);
    glide(r.grLp.frequency, 350 + speed * 12, t, 0.1);

    /* road + wind */
    glide(r.rdG.gain, air ? 0 : clamp(speed / 60, 0, 1.2) * LEVEL.road, t, 0.1);
    glide(r.rdLp.frequency, 160 + speed * 6, t, 0.1);
    const ws = clamp(speed / 80, 0, 1.25);
    glide(r.wdG.gain, ws * ws * LEVEL.wind * (air ? 1.3 : 1), t, 0.12);
    glide(r.wdLp.frequency, 2500 + speed * 60, t, 0.15);

    /* boost */
    glide(r.bsG.gain, boost ? 0.13 : 0, t, boost ? 0.08 : 0.25);
    glide(r.bsTone.frequency, 90 + speed * 1.2, t, 0.1);

    this._ambTick(t, speed);
  }

  shift(up) {
    const engine = this.race?.engine;
    if (!this._ready() || !engine) return;
    const t = this.ctx.currentTime;
    if (up) {
      this._shiftT = t;
      engine.cut(engine.spec.shift);
    } else {
      this._blipT = t;
    }
  }

  /* The garage: two short blips of the throttle, so you hear which engine the car has. */
  preview(body) {
    if (!this._ready() || this.ctx.state !== 'running') return;
    this.stopPreview();
    const g = this._group(this.garageBus);
    this.sample = g;
    this.engineReady.then((ok) => {
      if (this.sample !== g) return;
      const e = engineOf(body);
      const engine = this._engine(g, e, g.out, ok);
      const t = this.ctx.currentTime + 0.03;
      if (!ok) engine.tune(t, e.redline * 0.6, 0.6, true, 0.3);
      else {
        const at = (when, share, load, tau) => {
          engine.rpm.setTargetAtTime(Math.max(e.idle, share * e.redline), t + when, tau);
          engine.load.setTargetAtTime(load, t + when, 0.02);
        };
        engine.rpm.setValueAtTime(e.idle, t);
        at(0.25, 0.66, 1, e.revs);
        at(0.6, 0, 0, e.revs * 1.9);
        at(1, 1, 1, e.revs * 1.3);
        at(1.65, 0, 0, e.revs * 2.4);
      }
      // the music steps back for it
      const song = this.songBus.gain;
      song.cancelScheduledValues(t);
      song.setTargetAtTime(0.3, t, 0.1);
      song.setTargetAtTime(1, t + 2.8, 0.4);
      g.out.gain.setTargetAtTime(LEVEL.preview, t, 0.05);
      g.out.gain.setTargetAtTime(0, t + 2.7, 0.25);
      this.sampleTimer = setTimeout(() => { if (this.sample === g) this.stopPreview(); }, 3900);
    });
  }

  stopPreview() {
    clearTimeout(this.sampleTimer);
    if (this.sample) this._killGroup(this.sample, 0.12);
    this.sample = null;
  }

  /* ── One-shot impacts ──────────────────────────────────── */

  impact(strength) {
    if (!this._ready()) return;
    const s = clamp(num(strength, 0.5), 0, 1);
    const t = this.ctx.currentTime;
    // physics may report the same hit for several frames
    if (t - this._lastImpact < 0.08 && s <= this._lastImpactStrength + 0.15) return;
    this._lastImpact = t;
    this._lastImpactStrength = s;
    const d = this.sfxBus;
    const v = this.worldVerb;
    this._tone({ t, f: rand(85, 105) + 70 * s, f1: 38, glide: 0.15 + 0.12 * s, dur: 0.25 + 0.3 * s, attack: 0.002, gain: 0.25 + 0.6 * s, dest: d });
    this._noise({ t, f: rand(900, 1500) + s * 1600, q: 0.9, dur: 0.07 + 0.3 * s, attack: 0.002, gain: 0.1 + 0.5 * s, dest: d, send: 0.3, sendDest: v });
    this._noise({ t, kind: 'brown', filter: 'lowpass', f: 400, dur: 0.12 + 0.2 * s, attack: 0.002, gain: 0.2 + 0.3 * s, dest: d });
    if (s > 0.35) {
      const n = 2 + ((s * 5) | 0);
      for (let i = 0; i < n; i++) {
        this._noise({ t: t + rand(0.03, 0.25), filter: 'highpass', f: rand(2500, 5000), q: 0.7, dur: rand(0.015, 0.04), attack: 0.001, gain: 0.07 * s, dest: d, pan: rand(-0.6, 0.6) });
      }
    }
    if (s > 0.5) {
      const f = rand(380, 620);
      this._tone({ t, type: 'triangle', f, dur: 0.45, attack: 0.002, gain: 0.05 * s, dest: d, send: 0.5, sendDest: v });
      this._tone({ t, type: 'triangle', f: f * 1.47, dur: 0.3, attack: 0.002, gain: 0.035 * s, dest: d });
    }
  }

  land(strength) {
    if (!this._ready()) return;
    const s = clamp(num(strength, 0.5), 0, 1);
    const t = this.ctx.currentTime;
    if (t - this._lastLand < 0.15) return;
    this._lastLand = t;
    const d = this.sfxBus;
    this._tone({ t, f: 78, f1: 34, glide: 0.2, dur: 0.25 + 0.25 * s, attack: 0.003, gain: 0.2 + 0.55 * s, dest: d });
    this._noise({ t, kind: 'brown', filter: 'lowpass', f: 600, dur: 0.12 + 0.12 * s, attack: 0.002, gain: 0.15 + 0.35 * s, dest: d });
    this._tone({ t: t + 0.02, type: 'triangle', f: 190, f1: 95, dur: 0.07, attack: 0.002, gain: 0.07 * s + 0.02, dest: d });
    if (s > 0.4) this._noise({ t: t + 0.01, f: 1800, q: 1, dur: 0.06, attack: 0.002, gain: 0.08 * s, dest: d });
  }

  boostPad() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const d = this.sfxBus;
    this._noise({ t, f: 400, f1: 3200, glide: 0.55, q: 1.5, dur: 0.75, attack: 0.25, gain: 0.35, dest: d, send: 0.4, sendDest: this.worldVerb });
    this._tone({ t, f: 220, f1: 880, glide: 0.45, dur: 0.55, attack: 0.08, gain: 0.07, dest: d, send: 0.4, sendDest: this.worldVerb });
    this._tone({ t: t + 0.04, type: 'triangle', f: 330, f1: 1320, glide: 0.45, dur: 0.5, attack: 0.08, gain: 0.04, dest: d });
  }

  /* ── Rivals ────────────────────────────────────────────── */

  /* list: { key, body, distance, speed, pan, away } of the nearest cars; away is how fast the
     distance grows, in m/s. */
  updateRivals(list) {
    const r = this.race;
    if (!r || !this.ctx) return;
    const t = this.ctx.currentTime;
    const cars = (Array.isArray(list) ? list : []).slice(0, r.rivals.length);
    // a car keeps its voice while it stays near
    for (const v of r.rivals) {
      if (v.key != null && !cars.some((c) => c.key === v.key)) {
        v.key = null;
        glide(v.gain.gain, 0, t, 0.1);
        v.engine?.tune(t, v.engine.spec.idle, 0, false);
      }
    }
    for (const c of cars) {
      let v = r.rivals.find((x) => x.key === c.key);
      if (!v) {
        v = r.rivals.find((x) => x.key == null);
        if (!v) continue;
        v.key = c.key;
        v.gear = 0;
        v.speed = num(c.speed);
      }
      if (!v.engine) continue;
      const e = engineOf(c.body);
      if (v.engine.spec !== e) v.engine.set(e);
      const dist = Math.max(0, num(c.distance, 999));
      const spd = Math.max(0, num(c.speed));
      const near = clamp(1 - dist / 90, 0, 1);
      // nobody tells us where the pedal is, but a car that slows down is off the throttle
      v.load += ((spd > v.speed - 0.02 ? 1 : 0.05) - v.load) * 0.35;
      v.speed = spd;
      const gear = gearAt(spd * 3.6, v.gear);
      if (gear > v.gear && v.gear > 0) v.engine.cut(e.shift);
      v.gear = gear;
      // a car that comes closer sounds higher, one that drives away lower
      const pitch = 343 / (343 + clamp(num(c.away), -90, 90));
      const rpm = Math.max(e.idle, revsAt(spd * 3.6, gear, gear ? 1 : 0) * e.redline) * pitch;
      v.engine.tune(t, rpm, gear ? v.load : 0, true, 0.04);
      glide(v.gain.gain, LEVEL.rival * near * near, t, 0.1);
      glide(v.lp.frequency, 700 + near * near * 9000, t, 0.15);
      if (v.pan) glide(v.pan.pan, clamp(num(c.pan), -1, 1), t, 0.08);
    }
  }

  /* ── Ambience ──────────────────────────────────────────── */

  setAmbience(opts) {
    const o = opts || {};
    const sc = SCENERIES.includes(o.scenery) ? o.scenery : this.scenery;
    const env = ENVIRONMENTS.includes(o.environment) ? o.environment : this.environment;
    const changed = sc !== this.scenery || env !== this.environment;
    this.scenery = sc;
    this.environment = env;
    if (!this.ctx || !this.race) return;
    if (changed || !this.amb) this._buildAmbience();
  }

  setCrowdProximity(v) {
    this.crowdProximity = clamp(num(v), 0, 1);
    const a = this.amb;
    if (!a || !a.crowd || !this.ctx) return;
    glide(a.crowd.level.gain, this._crowdLevel(), this.ctx.currentTime, 0.4);
  }

  _crowdLevel() {
    return 0.14 * (0.3 + 0.7 * this.crowdProximity);
  }

  crowdCheer(intensity) {
    const a = this.amb;
    if (!this._ready() || !a || !a.crowd) return;
    const s = clamp(num(intensity, 0.7), 0, 1);
    const t = this.ctx.currentTime;
    const p = a.crowd.cheer.gain;
    p.cancelScheduledValues(t);
    p.setValueAtTime(Math.max(0.0001, p.value), t);
    p.linearRampToValueAtTime(0.25 + 0.75 * s, t + 0.35 + 0.2 * s);
    p.setTargetAtTime(0, t + 0.6 + 0.4 * s, 0.6 + 0.8 * s);
    // a few whistles in the stands
    if (s > 0.45) {
      const n = 1 + ((s * 3) | 0);
      for (let i = 0; i < n; i++) {
        const st = t + rand(0.1, 0.9);
        const f0 = rand(1800, 2600);
        this._tone({ t: st, f: f0, f1: f0 * rand(1.15, 1.35), glide: 0.25, dur: rand(0.35, 0.7), attack: 0.05, gain: 0.012 * s, dest: a.g.out, pan: rand(-0.8, 0.8), send: 0.7, sendDest: this.worldVerb });
      }
    }
  }

  _buildAmbience() {
    if (this.amb) {
      this._killGroup(this.amb.g, 1.0);
      this.amb = null;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const sc = this.scenery;
    const env = this.environment;
    const g = this._group(this.worldBus, this.worldVerb, 0.35);
    g.out.gain.setTargetAtTime(LEVEL.ambience, t, 0.5);
    const a = { g, crowd: null, birds: false, nextBird: t + rand(2, 5), nextSwell: t + rand(4, 9) };

    const white = this._noiseSrc('white');
    this._startSrc(g, white, true);

    /* wind */
    const W = {
      normal: { f: 450, q: 0.6, lvl: 0.05, gust: 0.55 },
      daytona: { f: 380, q: 0.5, lvl: 0.03, gust: 0.35 },
      mountain: { f: 950, q: 0.8, lvl: 0.11, gust: 0.85 },
      forest: { f: 620, q: 0.5, lvl: 0.04, gust: 0.5 },
    }[sc];
    let wf = W.f;
    let wl = W.lvl;
    if (env === 'snowy') { wf *= 0.5; wl *= 0.75; }
    if (env === 'rainy' || env === 'cloudy') wl *= 1.15;
    const wBp = this._keep(g, this._filter('bandpass', wf, W.q));
    const wG = this._keep(g, this._gain(wl * (1 - W.gust * 0.5), g.out));
    white.connect(wBp);
    let wTail = wBp;
    if (env === 'snowy') {
      wTail = this._keep(g, this._filter('lowpass', 520, 0.5));
      wBp.connect(wTail);
    }
    wTail.connect(wG);
    this._lfo(g, rand(0.07, 0.1), wl * W.gust * 0.3, wG.gain);
    this._lfo(g, rand(0.025, 0.035), wl * W.gust * 0.25, wG.gain);
    this._lfo(g, rand(0.05, 0.08), wf * 0.35, wBp.frequency);
    if (sc === 'mountain' && env !== 'snowy') {
      // high whistling gusts
      const wh = this._keep(g, this._filter('bandpass', 1700, 12));
      const whG = this._keep(g, this._gain(0.012, g.out));
      white.connect(wh);
      wh.connect(whG);
      this._lfo(g, 0.13, 420, wh.frequency);
      this._lfo(g, 0.047, 0.011, whG.gain);
    }

    /* the stream beside a forest road */
    if (sc === 'forest') {
      for (const [f, q, lvl, rate] of [[780, 0.7, 0.03, 0.09], [2300, 1.1, 0.016, 0.21]]) {
        const bp = this._keep(g, this._filter('bandpass', f, q));
        const bg = this._keep(g, this._gain(env === 'snowy' ? lvl * 0.5 : lvl, g.out));
        white.connect(bp);
        bp.connect(bg);
        this._lfo(g, rate, lvl * 0.3, bg.gain);
        this._lfo(g, rate * 3.1, f * 0.12, bp.frequency);
      }
    }

    /* rain */
    if (env === 'rainy') {
      const rHp = this._keep(g, this._filter('highpass', 1800, 0.5));
      const rLp = this._keep(g, this._filter('lowpass', 8000, 0.5));
      const rG = this._keep(g, this._gain(0.075, g.out));
      white.connect(rHp);
      rHp.connect(rLp);
      rLp.connect(rG);
      const brown = this._noiseSrc('brown');
      const rumble = this._keep(g, this._filter('lowpass', 500, 0.5));
      const rbG = this._keep(g, this._gain(0.05, g.out));
      brown.connect(rumble);
      rumble.connect(rbG);
      this._startSrc(g, brown, true);
      this._lfo(g, 0.06, 0.015, rG.gain);
    }

    /* crowd (daytona only) */
    if (sc === 'daytona') {
      const pink = this._noiseSrc('pink');
      const level = this._keep(g, this._gain(0, g.out));
      level.gain.setTargetAtTime(this._crowdLevel(), t, 0.8);
      const murmur = this._keep(g, this._gain(0.82, level));
      this._lfo(g, 3.7, 0.08, murmur.gain);
      this._lfo(g, 5.3, 0.06, murmur.gain);
      // vowel-ish formants with independent slow swells
      for (const [f, q, amp, r1, r2] of [[420, 2.2, 1.0, 0.06, 0.017], [850, 2.6, 0.75, 0.09, 0.023], [1650, 3, 0.4, 0.11, 0.031]]) {
        const bp = this._keep(g, this._filter('bandpass', f, q));
        const fg = this._keep(g, this._gain(amp * 0.75, murmur));
        pink.connect(bp);
        bp.connect(fg);
        this._lfo(g, r1 * rand(0.8, 1.2), amp * 0.2, fg.gain);
        this._lfo(g, r2 * rand(0.8, 1.2), amp * 0.15, fg.gain);
        this._lfo(g, r1 * 0.5, f * 0.08, bp.frequency);
      }
      // cheer layer: brighter, wider band, swelled by crowdCheer()
      const cBp = this._keep(g, this._filter('bandpass', 1100, 0.6));
      const cHs = this._keep(g, this._filter('peaking', 2400, 1));
      cHs.gain.setValueAtTime(5, t);
      const cheer = this._keep(g, this._gain(0, level));
      pink.connect(cBp);
      cBp.connect(cHs);
      cHs.connect(cheer);
      this._startSrc(g, pink, true);
      a.crowd = { level, cheer };
    }

    a.birds = ((sc === 'normal' || sc === 'forest') && env === 'sunny') || (sc === 'mountain' && (env === 'sunny' || env === 'sunset'));
    this.amb = a;
  }

  _ambTick(t, speed) {
    const a = this.amb;
    if (!a || this.paused || !this.enabled) return;
    if (a.birds && t >= a.nextBird) {
      a.nextBird = t + rand(3, 9);
      this._bird(t + 0.02, a.g.out);
    }
    if (a.crowd && t >= a.nextSwell) {
      a.nextSwell = t + rand(6, 14);
      // small random "ooh" swell in the stands
      const p = a.crowd.cheer.gain;
      if (p.value < 0.05) {
        p.cancelScheduledValues(t);
        p.setValueAtTime(Math.max(0.0001, p.value), t);
        p.linearRampToValueAtTime(rand(0.08, 0.2), t + rand(0.6, 1.2));
        p.setTargetAtTime(0, t + 1.4, 0.8);
      }
    }
  }

  _bird(t, dest) {
    const n = 2 + ((Math.random() * 4) | 0);
    const base = rand(2600, 4200);
    const pan = rand(-0.85, 0.85);
    const kind = pick(['up', 'down', 'trill']);
    let st = t;
    for (let i = 0; i < n; i++) {
      const f0 = base * rand(0.95, 1.05);
      const f1 = kind === 'up' ? f0 * 1.35 : kind === 'down' ? f0 * 0.72 : f0 * 1.12;
      const dur = kind === 'trill' ? 0.045 : rand(0.07, 0.11);
      this._tone({ t: st, f: f0, f1, glide: dur * 0.8, dur, attack: 0.006, gain: 0.02, dest, pan, send: 0.8, sendDest: this.worldVerb });
      st += dur + (kind === 'trill' ? 0.02 : rand(0.05, 0.12));
    }
  }
}

export const audio = new GameAudio();
export default audio;
