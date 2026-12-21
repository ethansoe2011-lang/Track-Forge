import * as THREE from 'three';
import { GRAVITY, MAX_LAUNCH } from './physics.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
// roughly normal noise in -1..1, centred on 0
const wobble = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

const RIVAL_PAINTS = ['#e9e6df', '#1b3fa8', '#b3121c', '#f2c21a', '#0f6b46', '#7a1fa2'];
const RIVAL_NAMES = ['VOSS', 'KANE', 'SATO', 'MORENO', 'HALE', 'DRAKE'];

// rivals use the same car numbers as the player (see physics.js)
const AI_TOP_SPEED = 98;   // m/s
const AI_ENGINE = 22;      // m/s^2 at low speed
const AI_DRAG = 0.045;
const AI_BRAKE = 38;       // hardest a rival can brake
const AI_GRIP = 29;        // m/s^2 of cornering grip, the player's MAX_LAT_ACC
const BOOST_TIME = 1.5;    // boost pads push rivals like the player
const BOOST_ACC = 15;
const BOOST_TOP = 0.14;

const LINE_MARGIN = 1.25;  // the racing line keeps this far in from the road edge
const EDGE = 1.0;          // closest the car centre gets to the road edge when driving clean
const PASS_GAP = 2.8;      // sideways gap to a car being passed
const LAUNCH_BLEND = 3.5;  // seconds from the grid before a car is fully on its own line
const WHEEL_STEER = 16.8;  // front wheel angle per unit of path curvature (as the old bend lookup)

// each car is three circles of radius CAR_RADIUS along its length; the end circles
// reach the nose and the wing so cars cannot sink into each other nose to tail
const CAR_RADIUS = 1.0;
const CAR_OFFSETS = [-1.3, 0, 1.3];
const MIN_GAP = CAR_RADIUS * 2;

/* Rival difficulty, as shares of the player's car:
   grip and power for corners and straights, top speed, how late they dare brake,
   how often they slip up, and how hard they close in (catch) or ease off (ease)
   when far from the player. */
export const DIFFICULTY = {
  easy: { grip: 0.84, top: 0.93, power: 0.86, brake: 0.8, mistakes: 2.2, catch: 0.015, ease: 0.03 },
  normal: { grip: 0.95, top: 0.98, power: 0.96, brake: 0.9, mistakes: 1, catch: 0.02, ease: 0.012 },
  hard: { grip: 1.02, top: 1.01, power: 1.03, brake: 0.97, mistakes: 0.35, catch: 0.025, ease: 0 },
};

const tmpT = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const tmpM = new THREE.Matrix4();

/* Signed curvature through three points; + bends toward the road's +r side. */
function curvature(ax, az, bx, bz, cx, cz) {
  const ux = bx - ax;
  const uz = bz - az;
  const vx = cx - bx;
  const vz = cz - bz;
  const d = Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(ux + vx, uz + vz);
  return d > 1e-9 ? (-2 * (ux * vz - uz * vx)) / d : 0;
}

/* Smooth a looped array in place with a moving average of +-k samples. */
function smoothLoop(arr, k) {
  const n = arr.length;
  const src = Float32Array.from(arr);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let o = -k; o <= k; o++) sum += src[(i + o + n) % n];
    arr[i] = sum / (2 * k + 1);
  }
}

/* Racing line: pull each point toward the middle of its neighbours (an elastic band)
   until the line runs outside-inside-outside through the corners, then measure how
   tight it and the centre line bend at each sample. */
function buildLine(track) {
  const n = track.count;
  const S = track.samples;
  const cx = new Float32Array(n);
  const cz = new Float32Array(n);
  const rx = new Float32Array(n);
  const rz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    cx[i] = S[i].p.x;
    cz[i] = S[i].p.z;
    const l = Math.hypot(S[i].r.x, S[i].r.z) || 1;
    rx[i] = S[i].r.x / l;
    rz[i] = S[i].r.z / l;
  }

  const m = 3;
  const kMid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - m + n) % n;
    const b = (i + m) % n;
    kMid[i] = curvature(cx[a], cz[a], cx[i], cz[i], cx[b], cz[b]);
  }
  smoothLoop(kMid, 2);
  // 1 on straights, 0 in corners: straights keep the line near the middle of the road
  const straight = new Float32Array(n);
  for (let i = 0; i < n; i++) straight[i] = 1 - clamp(Math.abs(kMid[i]) * 140, 0, 1);

  const w = Math.max(0.5, track.halfWidth - LINE_MARGIN);
  const lat = new Float32Array(n);
  for (const k of [12, 8, 5, 3, 2]) {
    for (let it = 0; it < 45; it++) {
      for (let i = 0; i < n; i++) {
        const a = (i - k + n) % n;
        const b = (i + k) % n;
        const mx = (cx[a] + rx[a] * lat[a] + cx[b] + rx[b] * lat[b]) * 0.5;
        const mz = (cz[a] + rz[a] * lat[a] + cz[b] + rz[b] * lat[b]) * 0.5;
        const t = (mx - cx[i]) * rx[i] + (mz - cz[i]) * rz[i];
        lat[i] = clamp(lat[i] + (t - lat[i]) * 0.8, -w, w);
        // stop the elastic band drifting to one road edge along the straights
        lat[i] -= lat[i] * straight[i] * 0.04;
      }
    }
  }
  // keep the line a little inside the road edges so rivals have room to differ
  for (let i = 0; i < n; i++) lat[i] *= 0.85;

  const kLine = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - m + n) % n;
    const b = (i + m) % n;
    kLine[i] = curvature(
      cx[a] + rx[a] * lat[a], cz[a] + rz[a] * lat[a],
      cx[i] + rx[i] * lat[i], cz[i] + rz[i] * lat[i],
      cx[b] + rx[b] * lat[b], cz[b] + rz[b] * lat[b],
    );
  }
  smoothLoop(kLine, 2);
  return { lat, kLine, kMid };
}

/* AI field: each rival follows its own take on a racing line, carries as much speed
   through corners as its grip allows, brakes late, draughts and overtakes, and now
   and then makes a small mistake. */
export class RivalField {
  constructor(track, createCar, playerPaint, count = 4, difficulty = 'normal') {
    this.track = track;
    this.rivals = [];
    this.group = new THREE.Group();
    this.group.name = 'rivals';
    this.damageEnabled = true;
    this.line = count > 0 ? buildLine(track) : null;
    this.diff = DIFFICULTY.normal;
    // the player as seen at the last contact check, and their race distance from the HUD
    this.player = { s: 0, lat: 0, speed: 0, fresh: 0 };
    this.playerProgress = 0;
    this.progressFresh = 0;
    this.cars = [];

    const paints = RIVAL_PAINTS.filter((c) => c.toLowerCase() !== String(playerPaint).toLowerCase());

    for (let i = 0; i < count; i++) {
      const car = createCar(paints[i % paints.length]);
      this.group.add(car.group);
      const side = i % 2 ? -1 : 1;
      this.rivals.push({
        car,
        name: RIVAL_NAMES[i % RIVAL_NAMES.length],
        gridS: 8 + i * 8,             // meters ahead of the start line
        gridLat: side * 1.9,
        total: 0,                     // total distance driven from the start line
        speed: 0,
        lat: 0,
        latRate: 0,                   // sideways speed the driver steers for
        latVel: 0,                    // sideways slide from bumps and running wide
        contact: 0,                   // bump cooldown
        damage: 0,                    // 0..1 crash damage
        steer: 0,
        braking: false,
        brakeTime: 0,
        offRoad: false,
        hy: 0,          // height above the road from ramps and jumps
        vy: 0,
        air: false,
        rampVy: 0,
        pitch: 0,
        boost: 0,
        yaw: 0,
        px: 0, py: 0, pz: 0,
        tx: 0, tz: 1, rx: 1, rz: 0,   // the car's heading and right
        crx: 1, crz: 0,               // the road's right at the car
        // personality, rolled in reset()
        skill: 1, aggression: 0.5, consistency: 0.8, use: 1, nerve: 0.9, noise: null,
        // this lap's form
        lap: 0, form: 1, bias: 0, lapBrake: 1, launch: 0,
        // race craft and slips
        delay: 0, draft: 0, passSide: 0, passTimer: 0, passCar: null,
        mistake: null, mistakeTime: 0, wideAmt: 0, edgeHits: 0, mistakes: 0,
      });
    }

    this.setDifficulty(difficulty);
    this.reset();
  }

  setDifficulty(name) {
    this.diff = DIFFICULTY[name] || DIFFICULTY.normal;
  }

  /* A fresh driver: how quick, how brave, how tidy, and where on the road they like to be. */
  rollPersonality(r) {
    r.skill = rand(0.965, 1.015);
    r.aggression = rand(0.15, 1);
    r.consistency = rand(0.55, 1);
    r.use = rand(0.8, 1);                 // share of the road width the line uses
    r.nerve = rand(0.86, 0.97);           // share of full braking used to plan braking points
    r.pref = rand(-0.7, 0.7);             // favourite side of the road, in meters
    // weave: two slow waves of random length, so no two rivals (or laps) line up
    const amp = rand(0.35, 0.9) * (1.35 - r.consistency);
    r.noise = {
      a1: amp * 0.7, f1: (Math.PI * 2) / rand(240, 460), p1: rand(0, 7),
      a2: amp * 0.3, f2: (Math.PI * 2) / rand(110, 170), p2: rand(0, 7),
    };
  }

  /* Small changes each lap: a bit quicker or slower, braking a touch earlier or later. */
  newLap(r) {
    const spread = 1.4 - r.consistency;
    r.form = 1 + wobble() * 0.012 * spread;
    r.lapBrake = 1 + wobble() * 0.04 * spread;
    r.bias = r.pref + wobble() * 0.6 * spread;
    r.lapUse = clamp(r.use + wobble() * 0.08, 0.72, 1);
  }

  reset() {
    for (const r of this.rivals) {
      this.rollPersonality(r);
      this.newLap(r);
      r.lap = Math.floor(r.gridS / Math.max(1, this.track.length));
      r.total = r.gridS;
      r.speed = 0;
      r.lat = r.gridLat;
      r.launch = LAUNCH_BLEND;
      r.latRate = 0;
      r.latVel = 0;
      r.contact = 0;
      r.damage = 0;
      r.car.setDamage(0);
      r.steer = 0;
      r.braking = false;
      r.brakeTime = 0;
      r.offRoad = false;
      r.hy = 0;
      r.vy = 0;
      r.air = false;
      r.rampVy = 0;
      r.pitch = 0;
      r.boost = 0;
      r.yaw = NaN;
      // reaction to the lights going out
      r.delay = rand(0.05, 0.4);
      r.draft = 0;
      r.passSide = 0;
      r.passTimer = 0;
      r.passCar = null;
      r.mistake = null;
      r.mistakeTime = 0;
      r.edgeHits = 0;
      r.mistakes = 0;
    }
    this.player.fresh = 0;
    this.update(0);
  }

  /* Interpolated road frame at a distance along the lap (wraps around). */
  frameAt(s) {
    const track = this.track;
    const n = track.count;
    const f = ((s / track.spacing) % n + n) % n;
    const i0 = Math.floor(f);
    const i1 = (i0 + 1) % n;
    const k = f - i0;
    const a = track.samples[i0];
    const b = track.samples[i1];
    return {
      x: a.p.x + (b.p.x - a.p.x) * k,
      y: a.p.y + (b.p.y - a.p.y) * k,
      z: a.p.z + (b.p.z - a.p.z) * k,
      tx: a.t.x + (b.t.x - a.t.x) * k,
      ty: a.t.y + (b.t.y - a.t.y) * k,
      tz: a.t.z + (b.t.z - a.t.z) * k,
      rx: a.r.x + (b.r.x - a.r.x) * k,
      rz: a.r.z + (b.r.z - a.r.z) * k,
    };
  }

  /* Interpolated value of a per-sample array at distance s. */
  lineAt(arr, s) {
    const track = this.track;
    const n = track.count;
    const f = ((s / track.spacing) % n + n) % n;
    const i0 = Math.floor(f);
    const k = f - i0;
    return arr[i0] + (arr[(i0 + 1) % n] - arr[i0]) * k;
  }

  /* Where this rival wants to be across the road at lap distance s (x: its own race distance). */
  pathLat(r, s, x) {
    const n = r.noise;
    const weave = n.a1 * Math.sin(x * n.f1 + n.p1) + n.a2 * Math.sin(x * n.f2 + n.p2);
    const w = this.track.halfWidth - EDGE;
    return clamp(this.lineAt(this.line.lat, s) * r.lapUse + r.bias + weave, -w, w);
  }

  /* Path curvature at s for a car `off` meters to the side of the racing line. */
  curveAt(s, off) {
    const k = this.lineAt(this.line.kLine, s);
    return k / Math.max(0.4, 1 - k * off);
  }

  /* Grip, power and top speed this rival has right now. */
  pace(r) {
    const d = this.diff;
    const dmg = 1 - 0.25 * r.damage;
    let band = 1;
    if (this.progressFresh > 0) {
      // a little help when far behind the player, a little less push when far ahead
      const gap = r.total - this.playerProgress;
      if (gap < -60) band += d.catch * Math.min(1, (-gap - 60) / 340);
      else if (gap > 60) band -= d.ease * Math.min(1, (gap - 60) / 340);
    }
    const k = r.skill * r.form * band;
    return {
      grip: AI_GRIP * d.grip * k * dmg,
      power: d.power * k * dmg,
      top: AI_TOP_SPEED * d.top * (0.5 + 0.5 * k) * dmg,
      brake: AI_BRAKE * d.brake * r.nerve * r.lapBrake,
    };
  }

  /* Highest speed the rival can hold now and still make the corners ahead on its line. */
  targetSpeed(r, s, top, grip, brake, passOff) {
    const step = this.track.spacing * 2;
    const reach = Math.min(300, (r.speed * r.speed) / (2 * brake) + 30);
    let target = top;
    for (let d = 0; d <= reach; d += step) {
      const lineLat = this.lineAt(this.line.lat, s + d);
      const off = this.pathLat(r, s + d, r.total + d) - lineLat + passOff * Math.exp(-d / 50);
      const k = Math.abs(this.curveAt(s + d, off));
      const corner = Math.sqrt(grip / Math.max(k, 1e-4));
      const allowed = Math.sqrt(corner * corner + 2 * brake * d);
      if (allowed < target) target = allowed;
    }
    return target;
  }

  /* Cars around a rival: the nearest one ahead, and how much to move over for ones alongside. */
  traffic(r, s) {
    const L = this.track.length;
    let ahead = null;
    let gapAhead = Infinity;
    let nudge = 0;
    for (const o of this.cars) {
      if (o.ref === r) continue;
      let g = o.s - s;
      g -= Math.round(g / L) * L;
      const dl = o.lat - r.lat;
      if (g > 0.5 && g < 70 && g < gapAhead) {
        gapAhead = g;
        ahead = o;
      }
      // alongside: give each other room; the car behind gives more
      if (Math.abs(g) < 6 && Math.abs(dl) < 2.7) {
        const away = dl > 0.05 ? -1 : dl < -0.05 ? 1 : (r.gridLat > 0 ? 1 : -1);
        nudge += away * (2.7 - Math.abs(dl)) * (g > 0 ? 0.9 : 0.4);
      }
    }
    return { ahead, gap: gapAhead, nudge };
  }

  /* Maybe slip up: brake too late, run wide, or lift on a straight. */
  maybeMistake(r, h, s, target) {
    if (r.mistake || r.speed < 20) return;
    const rate = (this.diff.mistakes * (1.2 - r.consistency)) / 22;
    if (Math.random() > rate * h) return;
    const k = Math.abs(this.lineAt(this.line.kLine, s));
    const roll = Math.random();
    if (target < r.speed - 8 && roll < 0.5) {
      r.mistake = 'late';
      r.mistakeTime = 2.5;
    } else if (k > 1 / 160 && roll < 0.8) {
      r.mistake = 'wide';
      r.mistakeTime = rand(1.2, 2.2);
      r.wideAmt = rand(1.2, 2.8);
    } else {
      r.mistake = 'lift';
      r.mistakeTime = rand(0.35, 0.9);
    }
    r.mistakes++;
  }

  /* One driving step for one rival. */
  drive(r, h) {
    const track = this.track;
    const L = track.length;
    const hw = track.halfWidth;
    const s = ((r.total % L) + L) % L;

    const lap = Math.floor(r.total / L);
    if (lap !== r.lap) {
      r.lap = lap;
      this.newLap(r);
    }

    if (r.contact > 0) r.contact = Math.max(0, r.contact - h);
    if (r.mistake && (r.mistakeTime -= h) <= 0) r.mistake = null;
    if (r.passTimer > 0) r.passTimer -= h;

    const p = this.pace(r);
    const late = r.mistake === 'late';
    const planGrip = p.grip * (late ? 1.07 : 0.985);
    const planBrake = Math.min(p.brake * (late ? 1.25 : 1), AI_BRAKE * 1.25);

    // where to be across the road: own line, then race craft on top
    const base = this.pathLat(r, s, r.total);
    let want = base;
    const { ahead, gap, nudge } = this.traffic(r, s);

    // slipstream: tucked in behind a car on a straight
    const inLine = ahead && Math.abs(ahead.lat - r.lat) < 1.8 && gap < 40;
    r.draft += ((inLine ? 1 - gap / 40 : 0) - r.draft) * Math.min(1, h * 2);

    // overtaking: when close behind and quicker, pick a side and go for it
    if (ahead && gap < 16 + 16 * r.aggression && r.passTimer <= 0
      && (r.speed > ahead.speed - 0.5 || r.draft > 0.3)) {
      let side = 0;
      // the inside of the next corner, if a brave driver sees one coming
      let kMax = 0;
      for (let d = 20; d <= 160; d += 20) {
        const k = this.lineAt(this.line.kLine, s + d);
        if (Math.abs(k) > Math.abs(kMax)) kMax = k;
      }
      if (Math.abs(kMax) > 1 / 200 && Math.random() < 0.35 + 0.55 * r.aggression) side = Math.sign(kMax);
      // otherwise the side with more room, or the side already partly clear
      if (!side) side = Math.abs(ahead.lat - r.lat) > 0.6 ? Math.sign(r.lat - ahead.lat) : (ahead.lat > 0 ? -1 : 1);
      const w = hw - EDGE;
      if (Math.abs(ahead.lat + side * PASS_GAP) > w) side = -side;
      r.passSide = side;
      r.passCar = ahead.ref;
      r.passTimer = rand(2, 4);
    }
    let passOff = 0;
    if (r.passTimer > 0 && r.passSide) {
      const o = this.cars.find((c) => c.ref === r.passCar);
      let g = o ? o.s - s : -99;
      g -= Math.round(g / L) * L;
      if (!o || g < -7 || g > 45) {
        r.passTimer = 0;
        r.passSide = 0;
      } else {
        const w = hw - EDGE;
        want = clamp(o.lat + r.passSide * PASS_GAP, -w, w);
        passOff = want - base;
      }
    }
    want = clamp(want + nudge, -(hw - EDGE), hw - EDGE);
    if (r.mistake === 'wide') want -= Math.sign(this.lineAt(this.line.kLine, s)) * r.wideAmt;

    // Launch blend: for the first few seconds each car holds its grid lane, then eases onto
    // its own racing line. Nobody darts across the road at the start, and every driver
    // brings their own bias and weave into play as the blend fades.
    if (r.launch > 0) {
      r.launch = Math.max(0, r.launch - h);
      const u = clamp(1 - r.launch / LAUNCH_BLEND, 0, 1);
      const ease = u * u * (3 - 2 * u);
      want = r.gridLat * (1 - ease) + want * ease;
      passOff *= ease;
    }

    // the car steers toward that line, following the line's own sideways drift ahead of time.
    // Sideways speed scales with forward speed, so cars never slide or turn hard while slow.
    const lookStep = 4;
    const drift = (this.pathLat(r, s + lookStep, r.total + lookStep) - base) / lookStep;
    const maxLat = Math.min(12, r.speed * 0.18);
    const gain = Math.min(1.8, r.speed * 0.22);
    const rateWant = clamp(drift * r.speed * (r.launch > 0 ? 1 - r.launch / LAUNCH_BLEND : 1) + (want - r.lat) * gain, -maxLat, maxLat);
    r.latRate += clamp(rateWant - r.latRate, -22 * h, 22 * h);

    // speed: as fast as the corners ahead allow, held back by traffic and slips
    let target = this.targetSpeed(r, s, p.top * (1 + BOOST_TOP * Math.min(1, r.boost / 0.6)) * (1 + 0.045 * r.draft), planGrip, planBrake, passOff);
    this.maybeMistake(r, h, s, target);
    if (r.mistake === 'lift') target *= 0.86;
    if (r.mistake === 'wide') target *= 0.97;
    if (ahead && gap < 14 && Math.abs(ahead.lat - r.lat) < 2.2) {
      // stuck behind: hold station instead of driving into the gearbox ahead
      target = Math.min(target, ahead.speed + (gap - 6) * 1.2);
    }
    if (r.delay > 0) {
      r.delay -= h;
      target = 0;
    }

    const f = this.frameAt(r.total);
    const tl = Math.hypot(f.tx, f.ty, f.tz) || 1;
    const offRoad = Math.abs(r.lat) > hw + 0.1;
    // brake lights stay on a moment so they do not flicker
    if (!r.air && target < r.speed - 0.3) r.brakeTime = 0.2;
    else r.brakeTime = Math.max(0, r.brakeTime - h);
    r.braking = r.brakeTime > 0;
    if (r.air) {
      // no drive or brake while flying
    } else if (target > r.speed) {
      const ratio = clamp(r.speed / p.top, 0, 1);
      const boostK = Math.min(1, r.boost / 0.6);
      const acc = AI_ENGINE * p.power * (1 - ratio * ratio)
        + BOOST_ACC * boostK
        - r.speed * AI_DRAG * (1 - 0.45 * r.draft)
        - 9.8 * (f.ty / tl)
        - (offRoad ? r.speed * 0.9 : 0);
      r.speed = Math.min(target, r.speed + Math.max(acc, -AI_BRAKE) * h);
    } else {
      r.speed = Math.max(target, r.speed - AI_BRAKE * h);
    }
    r.speed = Math.max(0, r.speed);

    // more speed than grip (a late lunge, a bump): the car slides wide and scrubs speed
    const kNow = this.curveAt(s, r.lat - this.lineAt(this.line.lat, s));
    const need = r.speed * r.speed * Math.abs(kNow);
    const realGrip = p.grip * (offRoad ? 0.6 : 1);
    if (!r.air && need > realGrip) {
      const excess = need - realGrip;
      r._slide = (r._slide || 0) + h; r._slideMax = Math.max(r._slideMax || 0, need / realGrip); // DEBUG
      r.latVel -= Math.sign(kNow) * excess * 0.9 * h;
      r.speed = Math.max(0, r.speed - excess * 0.35 * h);
    }

    // sideways: steered motion plus any slide, which fades quickly
    r.lat += (r.latRate + r.latVel) * h;
    r.latVel *= Math.exp(-4 * h);

    // the road edge: clean laps keep the wheels on it; a slip can run onto the kerb and verge,
    // well short of the wall
    const wasOff = r.offRoad;
    r.offRoad = Math.abs(r.lat) > hw;
    if (r.offRoad && !wasOff) r.edgeHits++;
    const limit = hw + 0.5;
    if (Math.abs(r.lat) > limit) {
      const side = Math.sign(r.lat);
      r.lat = side * limit;
      if (r.latRate * side > 0) r.latRate = 0;
      if (r.latVel * side > 0) r.latVel *= -0.3;
      r.speed *= 1 - 0.6 * h;
    }
    // never into the pit lane
    if (track.inPit(s, r.lat)) r.lat = clamp(r.lat, -(hw - EDGE), hw - EDGE);

    // boost pads
    if (!r.air && track.boostAt(s, r.lat)) r.boost = BOOST_TIME;
    else r.boost = Math.max(0, r.boost - h);

    // distance along the centre line: the inside of a bend is shorter than the outside
    const kMid = this.lineAt(this.line.kMid, s);
    const along = r.speed / Math.hypot(1, (r.latRate + r.latVel) / Math.max(r.speed, 1));
    r.total += (along * h) / clamp(1 - kMid * r.lat, 0.6, 1.6);
  }

  update(dt) {
    const L = this.track.length;
    if (this.player.fresh > 0) this.player.fresh--;
    if (this.progressFresh > 0) this.progressFresh--;

    if (dt > 0 && this.line) {
      // everyone on track this frame, rivals and the player
      this.cars.length = 0;
      for (const r of this.rivals) this.cars.push({ ref: r, s: ((r.total % L) + L) % L, lat: r.lat, speed: r.speed });
      if (this.player.fresh > 0) this.cars.push({ ref: null, s: this.player.s, lat: this.player.lat, speed: this.player.speed });

      const steps = Math.max(1, Math.ceil(dt / 0.02));
      const h = dt / steps;
      for (let k = 0; k < steps; k++) {
        for (const r of this.rivals) this.drive(r, h);
        for (let i = 0; i < this.rivals.length; i++) {
          const c = this.cars[i];
          const r = this.rivals[i];
          c.s = ((r.total % L) + L) % L;
          c.lat = r.lat;
          c.speed = r.speed;
        }
      }
    }

    for (const r of this.rivals) this.place(r, dt);

    if (dt > 0) this.resolveRivalContacts();
  }

  /* Put the car model where the rival is, pointing the way it is going. */
  place(r, dt) {
    const L = this.track.length;
    const f = this.frameAt(r.total);
    const tl = Math.hypot(f.tx, f.ty, f.tz) || 1;
    let tx = f.tx / tl;
    const ty = f.ty / tl;
    let tz = f.tz / tl;
    const rl = Math.hypot(f.rx, f.rz) || 1;
    const crx = f.rx / rl;
    const crz = f.rz / rl;

    // jumps: ride the ramp, then fly from the lip like the player
    const ramp = this.track.rampAt(((r.total % L) + L) % L, r.lat);
    if (r.air) {
      r.vy -= GRAVITY * dt;
      r.hy += r.vy * dt;
      if (r.hy <= ramp.h) {
        r.hy = ramp.h;
        r.vy = 0;
        r.air = false;
      }
    } else if (r.hy - ramp.h > 0.3) {
      r.air = true;
      r.vy = Math.min(r.rampVy, MAX_LAUNCH);
      r.hy += r.vy * dt;
    } else {
      r.hy = ramp.h;
    }
    r.rampVy = r.air ? 0 : r.speed * ramp.slope;
    const pitchTarget = r.air ? Math.atan2(r.vy, Math.max(r.speed, 8)) * 0.6 : Math.atan(ramp.slope);
    r.pitch += (pitchTarget - r.pitch) * Math.min(1, dt * (r.air ? 3 : 20));

    // point the nose along the road plus the sideways drift
    const slipAngle = Math.atan2(r.latRate + r.latVel * 0.5, Math.max(r.speed, 4));
    const c = Math.cos(slipAngle);
    const sn = Math.sin(slipAngle);
    const hx = tx * c + crx * sn;
    const hz = tz * c + crz * sn;
    tx = hx;
    tz = hz;
    const rx = tz;
    const rz = -tx;

    r.px = f.x + crx * r.lat;
    r.py = f.y + r.hy;
    r.pz = f.z + crz * r.lat;
    r.tx = tx;
    r.tz = tz;
    r.rx = rx;
    r.rz = rz;
    r.crx = crx;
    r.crz = crz;

    r.car.group.position.set(r.px, r.py, r.pz);

    tmpT.set(tx, ty + Math.tan(r.pitch), tz).normalize();
    tmpR.set(rx, 0, rz);
    tmpUp.crossVectors(tmpT, tmpR).normalize();
    tmpM.makeBasis(tmpR, tmpUp, tmpT);
    r.car.group.quaternion.setFromRotationMatrix(tmpM);

    // front wheel angle from how fast the heading turns
    const yaw = Math.atan2(tx, tz);
    if (dt > 0 && Number.isFinite(r.yaw) && r.speed > 1) {
      let dy = yaw - r.yaw;
      dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
      const k = dy / (r.speed * dt);
      r.steer += (clamp(k * WHEEL_STEER, -1, 1) - r.steer) * Math.min(1, dt * 8);
    }
    r.yaw = yaw;

    r.car.update(dt, r.speed, r.steer);
    r.car.setBrake(r.braking);
    r.car.setDamage(this.damageEnabled ? r.damage : 0);
  }

  /* Rivals nudge each other sideways when their lanes meet. */
  resolveRivalContacts() {
    const list = this.rivals;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        // measure the gap in a's own frame from real positions; distances along the centre
        // line are wrong for cars side by side in a bend
        const dx = a.px - b.px;
        const dz = a.pz - b.pz;
        const ds = dx * a.tx + dz * a.tz;
        const dl = dx * a.rx + dz * a.rz;
        if (Math.abs(ds) > 4.6 || Math.abs(dl) > 2.1) continue;

        const push = (2.1 - Math.abs(dl)) * 0.5;
        const dir = dl >= 0 ? 1 : -1;
        a.lat += dir * push;
        b.lat -= dir * push;

        if (a.contact <= 0 || b.contact <= 0) {
          const front = ds > 0 ? a : b;
          const rear = ds > 0 ? b : a;
          front.speed *= 0.86;
          rear.speed *= 0.76;
          a.latVel += dir * push * 4.2;
          b.latVel -= dir * push * 4.2;
          a.contact = 0.45;
          b.contact = 0.45;
          if (this.damageEnabled) {
            a.damage = Math.min(1, a.damage + 0.04);
            b.damage = Math.min(1, b.damage + 0.04);
          }
        }
      }
    }
  }

  /* Player against rivals: push the cars apart, slow both a little and slide them sideways. */
  resolvePlayerContact(phys) {
    const track = this.track;
    const fwdX = Math.sin(phys.yaw);
    const fwdZ = Math.cos(phys.yaw);
    let touched = false;

    for (const r of this.rivals) {
      // one car flying over the other does not touch it
      if (Math.abs(phys.pos.y - r.py) > 1.2) continue;
      let hit = false;
      for (const aOff of CAR_OFFSETS) {
        const ax = phys.pos.x + fwdX * aOff;
        const az = phys.pos.z + fwdZ * aOff;
        for (const bOff of CAR_OFFSETS) {
          const bx = r.px + r.tx * bOff;
          const bz = r.pz + r.tz * bOff;
          const dx = ax - bx;
          const dz = az - bz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= MIN_GAP * MIN_GAP || d2 < 1e-6) continue;

          const d = Math.sqrt(d2);
          const nx = dx / d;
          const nz = dz / d;
          const pen = MIN_GAP - d;

          // separate the two cars so they do not overlap
          const pShift = pen * 0.55;
          const rShift = pen * 0.45;
          phys.pos.x += nx * pShift;
          phys.pos.z += nz * pShift;
          r.px -= nx * rShift;
          r.pz -= nz * rShift;
          r.total -= (nz * r.crx - nx * r.crz) * rShift;
          r.lat -= (nx * r.crx + nz * r.crz) * rShift;
          r.car.group.position.x = r.px;
          r.car.group.position.z = r.pz;

          if (r.contact <= 0) {
            // first frame of the bump: both lose a lot of speed, slide sideways and take damage
            const closing = Math.max(0, -(phys.vel.x * nx + phys.vel.z * nz));
            const slow = 0.72;
            phys.vel.x *= slow;
            phys.vel.z *= slow;
            r.speed *= slow;
            phys.vel.x += nx * (4.2 + closing * 0.12);
            phys.vel.z += nz * (4.2 + closing * 0.12);
            r.latVel += -(nx * r.crx + nz * r.crz) * 4.4;
            r.contact = 0.4;
            phys.collide = Math.max(phys.collide, Math.min(0.42, 0.18 + closing * 0.015));
            phys.events.hit = Math.max(phys.events.hit, 6 + closing * 0.5);
            phys.addDamage(clamp(0.05 + closing * 0.007, 0.05, 0.22), -nx, -nz);
            if (this.damageEnabled) r.damage = Math.min(1, r.damage + 0.07);
          }
          hit = true;
          break;
        }
        if (hit) break;
      }
      if (hit) touched = true;
    }

    if (touched) {
      let info = track.nearest(phys.pos, phys.hint);
      const wallLat = phys.wallLimit(info);
      if (Math.abs(info.lateral) > wallLat) {
        const side = Math.sign(info.lateral);
        phys.pos.x = info.x + info.rx * wallLat * side;
        phys.pos.z = info.z + info.rz * wallLat * side;
        info = track.nearest(phys.pos, phys.hint);
      }
      if (!phys.air) phys.pos.y = info.y + track.rampAt(info.s, info.lateral).h;
      phys.info = info;
      phys.hint = info.index;
      phys.offTrack = Math.abs(info.lateral) > track.halfWidth + 1.1 && !track.inPit(info.s, info.lateral);
    }

    // remember where the player is so rivals can race them next frame
    if (phys.info && !phys.servicing && !phys.inPit) {
      this.player.s = phys.info.s;
      this.player.lat = phys.info.lateral;
      this.player.speed = Math.max(0, phys.forwardSpeed || 0);
      this.player.fresh = 2;
    }
  }

  /* 1-based place of the player against the field. */
  playerPosition(playerProgress) {
    this.playerProgress = playerProgress;
    this.progressFresh = 30;
    let pos = 1;
    for (const r of this.rivals) if (r.total > playerProgress) pos++;
    return pos;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
