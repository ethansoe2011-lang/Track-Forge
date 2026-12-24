/* Background music, written here as notes and played by small synthesizers. No audio files.
   Every section of a song is recorded once, away from the game's own thread, and then only
   played back, so music costs nothing while you drive. */

import { runSlowly } from './steps.js';

const RATE = 32000;  // enough for music under an engine, and a third less memory than usual
const TAIL = 2;      // seconds that echoes ring on into the next section
const AHEAD = 1.6;   // seconds; how early the next section is put in the queue

const hz = (note) => 440 * 2 ** ((note - 69) / 12);

/* ── The songs ───────────────────────────────────────────── */

// chords as MIDI notes, close together so they glide from one to the next; root is the bass note
const CHORD = {
  Em: { root: 40, notes: [52, 55, 59, 64] },
  C: { root: 36, notes: [52, 55, 60, 64] },
  D: { root: 38, notes: [50, 57, 62, 66] },
  G: { root: 43, notes: [50, 55, 59, 62] },
  Am: { root: 45, notes: [52, 57, 60, 64] },
  Fmaj7: { root: 41, notes: [53, 57, 60, 64] },
  G6: { root: 43, notes: [50, 55, 59, 64] },
  Am7: { root: 45, notes: [52, 55, 57, 60] },
  Em7: { root: 40, notes: [50, 52, 55, 59] },
  Cmaj7: { root: 36, notes: [48, 55, 59, 64] },
};

/* Patterns have 16 steps a bar: x plays, X plays louder (or an octave up), . is silent.
   A melody is a list per bar of [step, length in steps, note]. */
const SONGS = {
  menu: {
    bpm: 94,
    order: ['a', 'b', 'a', 'c'],
    level: 0.05,
    sound: { padCut: 950, padGain: 0.05, pump: 0.25, pluckWave: 'triangle', pluckCut: 2600, pluckGain: 0.1, pluckLen: 0.4, leadWave: 'triangle', leadCut: 2400, leadGain: 0.13, bassCut: 420, bassGain: 0.26 },
    parts: {
      a: {
        chords: ['Fmaj7', 'G6', 'Am7', 'Em7', 'Fmaj7', 'G6', 'Cmaj7', 'Am7'],
        kick: 'X.........x.....', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx',
        bass: 'X.....x...x.....', bassLen: 4, pluck: 'x.x.x.x.x.x.x.x.',
      },
      b: {
        chords: ['Fmaj7', 'G6', 'Am7', 'Em7', 'Fmaj7', 'G6', 'Cmaj7', 'Am7'],
        kick: 'X.........x.....', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx',
        bass: 'X.....x...x.....', bassLen: 4, pluck: '..x...x...x...x.',
        lead: [
          [[0, 6, 72], [6, 2, 76], [8, 8, 79]], [[0, 8, 74], [8, 8, 71]],
          [[0, 6, 72], [6, 2, 71], [8, 8, 69]], [[0, 12, 67], [12, 4, 71]],
          [[0, 6, 72], [6, 2, 76], [8, 8, 81]], [[0, 6, 79], [6, 2, 74], [8, 8, 76]],
          [[0, 12, 76], [12, 4, 74]], [[0, 14, 72]],
        ],
      },
      c: {
        chords: ['Am7', 'Am7', 'Fmaj7', 'Fmaj7', 'Cmaj7', 'Cmaj7', 'G6', 'G6'],
        hat: '..x...x...x...x.', bass: 'X...............', bassLen: 14, pluck: 'x..x..x..x..x.x.',
      },
    },
  },
  race: {
    bpm: 132,
    order: ['a', 'a', 'b', 'a', 'c', 'b'],
    level: 0.042,
    sound: { padCut: 1300, padGain: 0.036, pump: 0.6, pluckWave: 'sawtooth', pluckCut: 3000, pluckGain: 0.05, pluckLen: 0.2, leadWave: 'sawtooth', leadCut: 3000, leadGain: 0.075, bassCut: 850, bassGain: 0.2 },
    parts: {
      a: {
        chords: ['Em', 'Em', 'C', 'D', 'Em', 'G', 'C', 'D'],
        kick: 'X...X...X...X...', clap: '....x.......x...', hat: '..X.x.X...X.x.Xx',
        bass: 'x.xx.xx.x.xx.xXx', bassLen: 0.9, pluck: 'x.xx.x.xx.xx.x.x',
      },
      b: {
        chords: ['Em', 'C', 'G', 'D', 'Em', 'C', 'Am', 'D'],
        kick: 'X...X...X...X...', clap: '....x.......x...', hat: 'x.X.x.X.x.X.x.Xx',
        bass: 'x.xx.xx.x.xx.xXx', bassLen: 0.9, pluck: 'x..x..x.x..x..x.',
        lead: [
          [[0, 6, 71], [6, 2, 74], [8, 8, 76]], [[0, 6, 79], [6, 2, 76], [8, 6, 72], [14, 2, 74]],
          [[0, 6, 74], [6, 2, 71], [8, 8, 67]], [[0, 6, 69], [6, 2, 71], [8, 8, 74]],
          [[0, 6, 76], [6, 2, 79], [8, 8, 83]], [[0, 4, 84], [4, 4, 83], [8, 8, 79]],
          [[0, 6, 76], [6, 2, 74], [8, 8, 72]], [[0, 6, 74], [6, 2, 78], [8, 8, 81]],
        ],
      },
      c: {
        chords: ['C', 'C', 'D', 'D', 'Em', 'Em', 'D', 'D'],
        hat: '..x...x...x...x.', bass: 'X.......x.......', bassLen: 7, pluck: 'x.xx.x.xx.xx.x.x',
        // the second half climbs back to the beat
        kickFrom: 4, kick: 'X...X...X...X...', rise: true,
      },
    },
  },
};

/* ── The studio ──────────────────────────────────────────── */

function* whiteNoise(o, seconds) {
  const buf = o.createBuffer(1, Math.floor(RATE * seconds), RATE);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    if (i % 10000 === 9999) yield;
    d[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function* room(o) {
  const len = Math.floor(RATE * 1.7);
  const buf = o.createBuffer(2, len, RATE);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < len; i++) {
      if (i % 10000 === 9999) yield;
      const k = 1 - i / len;
      // the echo gets darker as it dies away
      low += (Math.random() * 2 - 1 - low) * (0.12 + 0.6 * k);
      d[i] = low * k * k * k;
    }
  }
  return buf;
}

/* Write one section into an offline context, note by note. */
function* arrange(o, song, part) {
  const S = song.sound;
  const step = 60 / song.bpm / 4;
  const bar = step * 16;
  const noise = yield* whiteNoise(o, 1);

  const gain = (v, to) => {
    const g = o.createGain();
    g.gain.value = v;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type, f, q, to) => {
    const n = o.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    n.connect(to);
    return n;
  };
  const osc = (type, f, t, end, to, detune = 0) => {
    const n = o.createOscillator();
    n.type = type;
    n.frequency.setValueAtTime(f, t);
    n.detune.value = detune;
    n.connect(to);
    n.start(t);
    n.stop(end);
    return n;
  };
  const hiss = (t, end, to) => {
    const n = o.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    n.connect(to);
    n.start(t, Math.random() * 0.9);
    n.stop(end);
  };
  const env = (t, peak, attack, len, to) => {
    const g = gain(0, to);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, len);
    return g;
  };

  const glue = o.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.ratio.value = 3;
  glue.attack.value = 0.008;
  glue.release.value = 0.18;
  glue.connect(o.destination);
  const verb = o.createConvolver();
  verb.buffer = yield* room(o);
  const verbIn = gain(0.5, verb);
  verb.connect(glue);

  // the chords and the bass give way to each kick
  const pump = gain(1, glue);
  // echoes that jump from side to side
  const echo = gain(0.3);
  const back = gain(0.34);
  let from = echo;
  for (const side of [-0.65, 0.65]) {
    const d = o.createDelay(1);
    d.delayTime.value = step * 3;
    const p = o.createStereoPanner();
    p.pan.value = side;
    from.connect(d);
    d.connect(p);
    p.connect(pump);
    from = d;
  }
  from.connect(back);
  back.connect(echo);

  const hit = (pattern, i) => (pattern ? { x: 0.7, X: 1 }[pattern[i]] || 0 : 0);

  const kick = (t, v) => {
    const g = env(t, 0.62 * v, 0.002, 0.085, glue);
    const n = osc('sine', 150, t, t + 0.6, g);
    n.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    pump.gain.setValueAtTime(1 - S.pump * v, t);
    pump.gain.linearRampToValueAtTime(1, t + step * 2.6);
  };
  const clap = (t, v) => {
    const g = env(t, 0.24 * v, 0.002, 0.06, glue);
    g.connect(gain(0.35, verbIn));
    hiss(t, t + 0.5, filter('bandpass', 1700, 0.8, g));
    osc('triangle', 188, t, t + 0.12, env(t, 0.12 * v, 0.002, 0.03, glue));
  };
  const hat = (t, v, long) => hiss(t, t + 0.4, filter('highpass', 7600, 0.7, env(t, 0.13 * v, 0.001, long ? 0.05 : 0.016, glue)));

  const bass = (t, note, len) => {
    const g = env(t, S.bassGain, 0.006, 0.05, pump);
    g.gain.cancelScheduledValues(t + 0.007);
    g.gain.setTargetAtTime(0, t + len, 0.04);
    const f = filter('lowpass', S.bassCut, 3, g);
    f.frequency.setValueAtTime(S.bassCut * 1.8, t);
    f.frequency.setTargetAtTime(S.bassCut * 0.6, t, 0.09);
    osc('sawtooth', hz(note), t, t + len + 0.3, f);
    osc('sine', hz(note - 12), t, t + len + 0.3, gain(0.8, g));
  };
  const pluck = (t, note, v, pan) => {
    const p = o.createStereoPanner();
    p.pan.value = pan;
    p.connect(pump);
    p.connect(echo);
    p.connect(gain(0.3, verbIn));
    const f = filter('lowpass', S.pluckCut, 2, env(t, S.pluckGain * v, 0.004, S.pluckLen / 3, p));
    f.frequency.setValueAtTime(S.pluckCut, t);
    f.frequency.setTargetAtTime(500, t, S.pluckLen / 2);
    osc(S.pluckWave, hz(note), t, t + S.pluckLen * 2.4, f, (Math.random() - 0.5) * 8);
  };
  const pad = (t, len, notes) => {
    const g = gain(0, pump);
    g.connect(gain(0.5, verbIn));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(S.padGain, t + 0.18);
    g.gain.setTargetAtTime(0, t + len, 0.16);
    const f = filter('lowpass', S.padCut * 0.7, 0.6, g);
    f.frequency.setValueAtTime(S.padCut * 0.7, t);
    f.frequency.linearRampToValueAtTime(S.padCut * 1.25, t + len);
    for (const n of notes) for (const det of [-9, 0, 9]) osc('sawtooth', hz(n), t, t + len + 0.9, f, det);
  };
  const lead = (t, note, len) => {
    const g = gain(0, glue);
    g.connect(echo);
    g.connect(gain(0.45, verbIn));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(S.leadGain, t + 0.02);
    g.gain.setTargetAtTime(S.leadGain * 0.7, t + 0.05, 0.2);
    g.gain.setTargetAtTime(0, t + len * 0.92, 0.06);
    const f = filter('lowpass', S.leadCut, 1, g);
    const voices = [-6, 6].map((det) => osc(S.leadWave, hz(note), t, t + len + 0.5, f, det));
    // long notes start to swing a little
    if (len > 0.5) {
      const depth = gain(0);
      depth.gain.setValueAtTime(0, t + 0.25);
      depth.gain.linearRampToValueAtTime(7, t + 0.6);
      osc('sine', 5.2, t, t + len + 0.5, depth);
      for (const v of voices) depth.connect(v.detune);
    }
  };

  let run = 0;
  for (const [b, name] of part.chords.entries()) {
    const chord = CHORD[name];
    const at = b * bar;
    pad(at, bar, chord.notes);
    for (const [s, len, note] of part.lead?.[b] || []) lead(at + s * step, note, len * step);
    for (let i = 0; i < 16; i++) {
      yield;
      const t = at + i * step;
      let v = b >= (part.kickFrom || 0) && hit(part.kick, i);
      if (v) kick(t, v);
      v = hit(part.clap, i);
      if (part.rise && b >= 6) v = b === 6 ? (i % 4 === 0 ? 0.55 : 0) : 0.35 + i / 24;
      if (v) clap(t, v);
      v = hit(part.hat, i);
      if (v) hat(t, v, part.hat[i] === 'X');
      v = hit(part.bass, i);
      if (v) bass(t, chord.root + (part.bass[i] === 'X' && part.bassLen < 1 ? 12 : 0), part.bassLen * step);
      v = hit(part.pluck, i);
      if (v) {
        // up and down through the chord, an octave above it
        const k = [0, 1, 2, 3, 2, 1][run++ % 6];
        pluck(t, chord.notes[k] + 12, v, (k - 1.5) * 0.28);
      }
    }
  }
  if (part.rise) {
    const end = part.chords.length * bar;
    const g = gain(0, glue);
    g.gain.setValueAtTime(0, end - bar * 4);
    g.gain.linearRampToValueAtTime(0.09, end - 0.02);
    g.gain.linearRampToValueAtTime(0, end);
    const f = filter('bandpass', 500, 1.2, g);
    f.frequency.setValueAtTime(400, end - bar * 4);
    f.frequency.exponentialRampToValueAtTime(7000, end);
    hiss(end - bar * 4, end, f);
  }
}

/* How loud a recording is, from every eighth sample. */
function loudness(buf, seconds) {
  const d = buf.getChannelData(0);
  const n = Math.min(d.length, Math.floor(seconds * buf.sampleRate));
  let sum = 0;
  for (let i = 0; i < n; i += 8) sum += d[i] * d[i];
  return Math.sqrt(sum / (n / 8)) || 1;
}

/* ── The player ──────────────────────────────────────────── */

export class Music {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.out = out;
    this.on = true;      // false when the player turned the music all the way down
    this.wanted = null;  // the name of the song that should play
    this.now = null;     // { name, gain, next, at, live }
    this.tapes = {};     // recorded sections, by song and part
    this.recording = {};
    this.timer = setInterval(() => this._pump(), 400);
  }

  /* 'menu', 'race' or null. Songs fade over into each other. */
  play(name, fade = 0.6) {
    if (this.wanted === name) return;
    this.wanted = name;
    this._stop(fade);
    this._pump();
  }

  /* Record a song before it is needed. */
  async record(name) {
    this.recording[name] ||= (async () => {
      const song = SONGS[name];
      const seconds = (60 / song.bpm) * 4 * 8;
      const tapes = {};
      let level = 0;
      for (const key of new Set(song.order)) {
        const o = new OfflineAudioContext(2, Math.ceil((seconds + TAIL) * RATE), RATE);
        await runSlowly(arrange(o, song, song.parts[key]));
        tapes[key] = await o.startRendering();
        level = Math.max(level, loudness(tapes[key], seconds));
      }
      this.tapes[name] = { tapes, seconds, volume: song.level / level, order: song.order };
      this._pump();
    })().catch(() => { /* no music then */ });
    return this.recording[name];
  }

  _stop(fade) {
    const old = this.now;
    this.now = null;
    if (!old) return;
    const t = this.ctx.currentTime;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setTargetAtTime(0, t, fade / 4);
    for (const s of old.live) {
      try { s.stop(t + fade * 1.6); } catch { /* not started yet */ }
    }
    setTimeout(() => old.gain.disconnect(), fade * 1600 + 300);
  }

  _pump() {
    const { ctx, wanted } = this;
    if (!this.on || !wanted || ctx.state !== 'running') return;
    const song = this.tapes[wanted];
    if (!song) {
      this.record(wanted);
      return;
    }
    const t = ctx.currentTime;
    if (!this.now) {
      const gain = ctx.createGain();
      gain.gain.value = song.volume;
      gain.connect(this.out);
      this.now = { gain, next: 0, at: t + 0.06, live: new Set() };
    }
    const { now } = this;
    while (now.at < t + AHEAD) {
      const s = ctx.createBufferSource();
      s.buffer = song.tapes[song.order[now.next++ % song.order.length]];
      s.connect(now.gain);
      s.onended = () => { s.disconnect(); now.live.delete(s); };
      now.live.add(s);
      // after a long stop of the page, go on from now
      now.at = Math.max(now.at, t);
      s.start(now.at);
      now.at += song.seconds;
    }
  }
}
