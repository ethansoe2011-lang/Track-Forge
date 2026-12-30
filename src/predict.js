import * as THREE from 'three';
import { GRAVITY } from './physics.js';

/* Where another player's car is now. Its last message is always a little old, and through a
   relay half a second old, so the car is moved along the road by the time that has passed:
   same speed, same place across the road, same angle to the road. */

const MAX_AGE = 1; // seconds; after that the car waits for the next message
const SETTLE = 0.5; // how long a car keeps moving across the road before it follows it again
const CATCH_UP = 7; // how fast a wrong prediction is corrected, per second
const PUSH = 6; // how fast a change of speed is believed, per second
const PUSH_FOR = 0.5; // seconds; and how long it goes on
const JUMP = 25; // metres; a correction this large is a restart, not a mistake

// a message can hold anything, so every number is checked
const num = (v, most = 200) => (Number.isFinite(v) ? Math.min(most, Math.max(-most, v)) : 0);

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const fwd = new THREE.Vector3();
const top = new THREE.Vector3();
const qa = new THREE.Quaternion();

/* The direction of the road at s, with its slope. */
function roadFrame(track, s, out) {
  const { p, r } = track.frameAtS(s);
  const q = track.frameAtS(s + 1).p;
  fwd.subVectors(q, p).normalize();
  top.crossVectors(fwd, r).normalize();
  out.setFromRotationMatrix(m4.makeBasis(r, top, fwd));
  return out;
}

export class Predictor {
  constructor() {
    this.now = null;
    this.off = new THREE.Vector3(); // what is left of the last correction
    this.offQ = new THREE.Quaternion();
  }

  /* state: the message; age: how old it was when it arrived, in seconds; at: arrival, in ms. */
  add(track, state, q, age, at) {
    const old = this.now;
    const info = track.nearest(state, old ? old.info.index : -1);
    const vel = Array.isArray(state.vel) ? [0, 1, 2].map((i) => num(state.vel[i])) : null;
    const speed = num(state.speed);
    const heading = num(state.yaw);
    const vx = vel ? vel[0] : Math.sin(heading) * speed;
    const vz = vel ? vel[2] : Math.cos(heading) * speed;
    const flat = Math.hypot(info.tx, info.tz) || 1;
    const next = {
      info,
      x: state.x, y: state.y, z: state.z, q: q.clone(),
      sent: at - age * 1000,
      came: at,
      along: (vx * info.tx + vz * info.tz) / flat,
      across: vx * info.rx + vz * info.rz,
      vy: vel ? vel[1] : 0,
      air: !!state.air,
      push: 0,
      lift: state.y - info.y - track.rampAt(info.s, info.lateral).h,
      road: roadFrame(track, info.s, new THREE.Quaternion()).invert(),
    };
    // how much the car speeds up or brakes, from the last few messages
    if (old) {
      const dt = (next.sent - old.sent) / 1000;
      if (dt > 0.01 && dt < 0.5) {
        const a = Math.min(14, Math.max(-28, (next.along - old.along) / dt));
        next.push = old.push + (a - old.push) * Math.min(1, dt * PUSH);
      }
      const was = this.at(track, old, at);
      const is = this.at(track, next, at);
      this.off.x += was.x - is.x;
      this.off.y += was.y - is.y;
      this.off.z += was.z - is.z;
      this.offQ.multiply(was.q).multiply(is.q.clone().invert());
      if (this.off.length() > JUMP) this.rest();
    }
    this.now = next;
  }

  rest() {
    this.off.set(0, 0, 0);
    this.offQ.identity();
  }

  /* The race stood still for this many ms: the car stood still too. */
  hold(gap, time) {
    this.now.sent += Math.min(gap, time - this.now.came);
  }

  at(track, n, time) {
    const t = Math.min(MAX_AGE, Math.max(0, (time - n.sent) / 1000));
    const { info } = n;
    // speed never turns around: a braking car stops
    let tp = Math.min(t, PUSH_FOR);
    if (n.push * n.along < 0) tp = Math.min(tp, -n.along / n.push);
    let ds = n.along * t + n.push * tp * (t - tp / 2);
    // the inside of a bend is shorter than the middle of the road
    const a = track.frameAtS(info.s + ds / 2 - 2);
    const b = track.frameAtS(info.s + ds / 2 + 2);
    const mid = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z) || 1;
    const lane = Math.hypot(b.p.x + b.r.x * info.lateral - a.p.x - a.r.x * info.lateral, b.p.z + b.r.z * info.lateral - a.p.z - a.r.z * info.lateral);
    ds *= mid / Math.max(mid * 0.6, lane);
    const edge = Math.max(Math.abs(info.lateral), track.halfWidth);
    const lat = Math.min(edge, Math.max(-edge, info.lateral + n.across * SETTLE * (1 - Math.exp(-t / SETTLE))));
    const s = info.s + ds;
    const f = track.frameAtS(s);
    const road = f.p.y + track.rampAt(((s % track.length) + track.length) % track.length, lat).h;
    const y = n.air ? Math.max(road, n.y + n.vy * t - (GRAVITY * t * t) / 2) : road + n.lift;
    const q = n.air
      ? new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-f.r.z, f.r.x) - Math.atan2(-info.rz, info.rx)).multiply(n.q)
      : roadFrame(track, s, new THREE.Quaternion()).multiply(n.road).multiply(n.q);
    return { x: f.p.x + f.r.x * lat, y, z: f.p.z + f.r.z * lat, q, ahead: Math.max(0, ds) };
  }

  /* The place to draw the car at this moment. */
  step(track, time, dt) {
    const out = this.at(track, this.now, time);
    const keep = Math.exp(-CATCH_UP * dt);
    this.off.multiplyScalar(keep);
    this.offQ.slerp(qa.identity(), 1 - keep);
    out.x += this.off.x;
    out.y += this.off.y;
    out.z += this.off.z;
    out.q.premultiply(this.offQ);
    return out;
  }
}
