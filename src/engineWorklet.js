/* Runs in the audio thread (AudioWorklet). A small model of an engine: every power stroke
   sends a pulse of gas into its exhaust side; the pipes echo it, the body rings, and the
   intake, turbo, supercharger and gears add their own noise. See engines.js for the cars.
   This file is loaded on its own, so it must not import anything. */

const TAU = Math.PI * 2;
const SOUND = 520; // speed of sound in hot exhaust gas, m/s

/* A pipe that sends part of the sound back from its open end. */
class Pipe {
  constructor(metres, echo, dull) {
    this.len = Math.max(4, ((2 * metres) / SOUND) * sampleRate);
    this.buf = new Float32Array(2 ** Math.ceil(Math.log2(this.len + 4)));
    this.mask = this.buf.length - 1;
    this.at = 0;
    this.echo = echo;
    this.k = 1 - Math.exp((-TAU * dull) / sampleRate);
    this.lp = 0;
  }

  tick(x) {
    const back = this.at - this.len + this.buf.length;
    const i = Math.floor(back);
    const f = back - i;
    const d = this.buf[i & this.mask] * (1 - f) + this.buf[(i + 1) & this.mask] * f;
    this.lp += this.k * (d - this.lp);
    const y = x + this.echo * this.lp;
    this.buf[this.at] = y;
    this.at = (this.at + 1) & this.mask;
    return y;
  }
}

/* Lets through the tones round one pitch. */
class Ring {
  constructor(hz, q) {
    const w = (TAU * Math.min(hz, sampleRate * 0.45)) / sampleRate;
    const a = Math.sin(w) / (2 * q);
    this.b = a / (1 + a);
    this.a1 = (-2 * Math.cos(w)) / (1 + a);
    this.a2 = (1 - a) / (1 + a);
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }

  tick(x) {
    const y = this.b * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const p = (name, defaultValue, maxValue) => ({ name, defaultValue, minValue: 0, maxValue, automationRate: 'k-rate' });
    return [p('rpm', 1000, 25000), p('load', 0, 1), p('on', 1, 1)];
  }

  constructor(options) {
    super();
    this.alive = true;
    this.seed = 1 + Math.floor(Math.random() * 2147483645);
    this.build(options.processorOptions.engine);
    this.port.onmessage = ({ data }) => {
      if (data.engine) this.build(data.engine);
      if (data.cut) this.cut = data.cut * sampleRate;
      if (data.stop) this.alive = false;
    };
  }

  random() {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  build(e) {
    this.e = e;
    const n = e.fire.length;
    // the cylinders of one engine always differ in the same way
    let s = 9301;
    const same = () => { s = (s * 48271) % 2147483647; return (s / 2147483647) * 2 - 1; };
    this.strokes = Array.from(e.fire, (side, i) => ({
      at: (i + 0.5 + same() * 0.06 * Math.min(1, e.uneven * 4)) / n,
      side: side === 'L' ? 0 : 1,
      force: 1 + same() * e.uneven,
    }));
    this.sides = [0, 1].map((k) => ({
      now: 0, next: 0, p1: 0, p: 0, crack: 0,
      header: new Pipe(e.header[k], e.echo[0], 5200),
      tail: new Pipe(e.tail[k], e.echo[1], 2600),
    }));
    this.tones = e.tones.map(([hz, q, amount]) => ({ ring: new Ring(hz, q), amount }));
    this.intake = new Ring(e.intake[0], e.intake[1]);
    this.hiss = new Ring(5200, 0.8);
    this.turn = 0;
    this.next = 0;
    this.rpm = e.idle;
    this.load = 0;
    this.cut = 0;
    this.wasCut = false;
    this.spool = 0;
    this.vent = 0;
    this.ventTurn = 0;
    this.whistle = 0;
    this.whine = 0;
    this.lp1 = this.lp2 = 0;
    this.hpIn = this.hp = 0;
    this.mean = 0;
    this.limit = 0;
    this.limitClock = 0;
    this.fuel = 0;
    this.deep = 0;
    this.loud = 0.2;
  }

  /* One power stroke: `late` is how much of a sample ago it was. */
  fire(stroke, late, load, revs, goal) {
    const { e } = this;
    const side = this.sides[stroke.side];
    let force = stroke.force * (1 + (this.random() * 2 - 1) * e.rough * (1.6 - load));
    if (this.cut > 0 || this.limit > 0) {
      force *= 0.05;
    } else {
      force *= 0.3 + 0.7 * load;
      // unburnt fuel goes off in the pipe after the driver lifts
      if (load < 0.12 && revs > 0.38 && this.random() < this.fuel * e.pops[0] * revs * (900 / goal)) {
        const loud = e.pops[1] * (0.45 + this.random() * 0.75);
        force += loud * 0.6;
        side.crack = Math.max(side.crack, loud * 0.5);
      }
    }
    side.now += force * (1 - late);
    side.next += force * late;
  }

  process(_, outputs, params) {
    const out = outputs[0][0];
    if (!this.alive) return false;
    const goal = Math.max(300, params.rpm[0]);
    const goalLoad = params.load[0];
    if (params.on[0] < 0.001) {
      this.rpm = goal;
      this.load = goalLoad;
      return true;
    }
    const { e, strokes, sides, tones } = this;
    const n = out.length;
    const dRpm = (goal - this.rpm) / n;
    const dLoad = (goalLoad - this.load) / n;
    const revs = Math.min(1.1, goal / e.redline);
    const block = n / sampleRate;

    // width of a pulse: part crank turn, part the time the gas itself needs
    const tau = e.width / (6 * goal) * 0.2 + 0.00005;
    const k = 1 - Math.exp(-1 / (tau * sampleRate));
    const unit = 2.718 / k;
    const power = this.cut > 0 ? 0 : goalLoad;
    const top = Math.min(sampleRate * 0.45, e.dark * (0.55 + 0.8 * revs) + power * e.bright * (0.35 + 0.65 * revs));
    const kTop = 1 - Math.exp((-TAU * top) / sampleRate);
    const kLow = 1 - Math.exp((-TAU * 38) / sampleRate);
    const drive = 0.7 + power * e.bite * (0.25 + 0.4 * revs);
    const level = e.gain * (0.5 + 0.18 * revs + power * (0.06 + 0.12 * revs));
    // an idling engine is far weaker than one at full power: bring them closer together
    const even = Math.min(24, (0.3 / (this.loud + 0.004)) ** 0.72);
    const edge = e.edge * (0.45 + 0.55 * power);
    const kDeep = 1 - Math.exp((-TAU * 420) / sampleRate);
    const kLoud = 1 - Math.exp(-1 / (0.12 * sampleRate));

    // full power comes back at once after a gear change
    if (this.cut > 0) this.wasCut = true;
    else if (this.wasCut) {
      this.wasCut = false;
      if (goalLoad > 0.5) {
        const hit = e.bang * (0.3 + 0.7 * revs);
        for (const b of sides) {
          b.now += hit;
          b.crack = Math.max(b.crack, hit * 0.45);
        }
      }
    }

    // turbo: takes its time to spin up, and lets the air go when the driver lifts
    let whistleStep = 0;
    if (e.turbo) {
      const want = power * Math.min(1, revs * 1.5);
      if (this.spool > 0.45 && power < 0.1 && this.vent < 0.02) {
        this.vent = this.spool;
        this.ventTurn = 0;
      }
      this.spool += (want - this.spool) * (1 - Math.exp(-block / (want > this.spool ? 0.42 : 0.13)));
      whistleStep = (2400 + 6200 * this.spool) / sampleRate;
    }
    // some fuel stays in the pipes after full power; it burns off within a second or two
    this.fuel = power > 0.5 ? Math.min(1, this.fuel + block * 1.6) : this.fuel * Math.exp(-block / 0.8);

    // rev limiter: a few strokes without fuel, many times a second
    if (goal > e.redline * 0.995 && power > 0.5) {
      this.limitClock = this.limitClock + block;
      this.limit = this.limitClock % 0.075 < 0.03 ? 1 : 0;
    } else this.limit = 0;

    for (let i = 0; i < n; i++) {
      this.rpm += dRpm;
      this.load += dLoad;
      const { load } = this;
      if (this.cut > 0) this.cut--;

      const step = this.rpm / (120 * sampleRate);
      this.turn += step;
      while (this.next < strokes.length && this.turn >= strokes[this.next].at) {
        this.fire(strokes[this.next], Math.min(1, 1 - (this.turn - strokes[this.next].at) / step), load, revs, goal);
        this.next++;
      }
      if (this.turn >= 1) {
        this.turn -= 1;
        this.next = 0;
      }

      const noise = this.random() * 2 - 1;
      let gas = 0;
      let s = 0;
      for (let j = 0; j < 2; j++) {
        const b = sides[j];
        b.p1 += k * (b.now * unit - b.p1);
        b.p += k * (b.p1 - b.p);
        b.now = b.next;
        b.next = 0;
        gas += b.p;
        let x = b.p * (1 + noise * (0.16 + 0.3 * load));
        if (b.crack > 0.002) {
          x += noise * b.crack;
          b.crack *= 0.9955;
        }
        s += b.tail.tick(b.header.tick(x));
      }
      // only the changes of pressure can be heard
      this.mean += 0.002 * (s - this.mean);
      s -= this.mean;

      let body = s * 0.55;
      for (let j = 0; j < tones.length; j++) body += tones[j].ring.tick(s) * tones[j].amount;
      body += this.intake.tick(gas + noise * 0.25) * e.intake[2] * (0.15 + load) * 1.6;

      // a pipe end throws high tones out better than low ones
      this.deep += kDeep * (body - this.deep);
      body += (body - this.deep) * edge;
      this.loud += kLoud * (Math.abs(body) - this.loud);
      let v = Math.tanh(body * even * drive) * level;
      this.lp1 += kTop * (v - this.lp1);
      this.lp2 += kTop * (this.lp1 - this.lp2);
      v = this.lp2;

      if (e.blower) {
        this.whine += (this.rpm / 60) * e.blower[0] / sampleRate;
        if (this.whine >= 1) this.whine -= 1;
        const a = this.whine * TAU;
        v += (Math.sin(a) + 0.45 * Math.sin(a * 2) + 0.2 * Math.sin(a * 3)) * e.blower[1] * (0.12 + 0.88 * load) * revs * Math.min(1, revs * 1.6);
      }
      if (e.gears) {
        this.whine += (this.rpm / 60) * e.gears[0] / sampleRate;
        if (this.whine >= 1) this.whine -= 1;
        v += Math.sin(this.whine * TAU) * e.gears[1] * revs;
      }
      if (e.turbo) {
        this.whistle += whistleStep;
        if (this.whistle >= 1) this.whistle -= 1;
        const air = this.hiss.tick(noise);
        v += Math.sin(this.whistle * TAU) * e.turbo[0] * this.spool * this.spool;
        let blow = 0;
        if (this.vent > 0.002) {
          // open valve: one long "psh"; flutter: the air chops against the wheel
          this.ventTurn += (15 + 22 * this.vent) / sampleRate;
          const chop = e.turbo[2] ? Math.max(0, Math.sin(this.ventTurn * TAU)) ** 2 * 1.7 : 1;
          blow = this.vent * chop * 2.6;
          this.vent *= 1 - (e.turbo[2] ? 3.6 : 6.5) / sampleRate;
        }
        v += air * e.turbo[1] * (this.spool * 0.5 + blow);
      }

      // no rumble below what a speaker can play
      this.hp += kLow * (v - this.hp);
      out[i] = v - this.hp;
    }
    return true;
  }
}

registerProcessor('engine', EngineProcessor);
