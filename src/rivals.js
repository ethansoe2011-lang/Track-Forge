import * as THREE from 'three';
import { GRAVITY, MAX_LAUNCH } from './physics.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const RIVAL_PAINTS = ['#e9e6df', '#1b3fa8', '#b3121c', '#f2c21a', '#0f6b46', '#7a1fa2'];
const RIVAL_NAMES = ['VOSS', 'KANE', 'SATO', 'MORENO', 'HALE', 'DRAKE'];

const AI_TOP_SPEED = 98;   // m/s, same base as the player car
const AI_BRAKE = 26;       // m/s^2 used to plan braking points

// each car is three circles of radius CAR_RADIUS along its length; the end circles
// reach the nose and the wing so cars cannot sink into each other nose to tail
const CAR_RADIUS = 1.0;
const CAR_OFFSETS = [-1.3, 0, 1.3];
const MIN_GAP = CAR_RADIUS * 2;

// rival difficulty scales cornering grip and top speed
export const DIFFICULTY = {
  easy: { grip: 0.82, top: 0.9 },
  normal: { grip: 1, top: 1 },
  hard: { grip: 1.15, top: 1.07 },
};

const tmpT = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const tmpM = new THREE.Matrix4();

/* Simple AI field: each rival rides the circuit spline in its own lane and
   slows down for corners based on how much the track bends ahead. */
export class RivalField {
  constructor(track, createCar, playerPaint, count = 4, difficulty = 'normal') {
    this.track = track;
    this.rivals = [];
    this.group = new THREE.Group();
    this.group.name = 'rivals';
    this.damageEnabled = true;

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
        lane: side * (1.0 + (i % 3) * 0.55),
        latVel: 0,                    // sideways slide from bumps
        contact: 0,                   // bump cooldown
        damage: 0,                    // 0..1 crash damage
        phase: i * 1.7,
        baseTop: 0.76 + (i % 4) * 0.035,  // fraction of AI_TOP_SPEED on Normal
        baseGrip: 18 + (i % 3) * 2,       // cornering limit in m/s^2 on Normal, below the player's 29
        top: 0,
        grip: 0,
        steer: 0,
        hy: 0,          // height above the road from ramps and jumps
        vy: 0,
        air: false,
        rampVy: 0,
        pitch: 0,
        px: 0, py: 0, pz: 0,
        tx: 0, tz: 1, rx: 1, rz: 0,
      });
    }

    this.setDifficulty(difficulty);
    this.reset();
  }

  setDifficulty(name) {
    const d = DIFFICULTY[name] || DIFFICULTY.normal;
    for (const r of this.rivals) {
      r.top = r.baseTop * d.top;
      r.grip = r.baseGrip * d.grip;
    }
  }

  reset() {
    for (const r of this.rivals) {
      r.total = r.gridS;
      r.speed = 0;
      r.lat = r.gridLat;
      r.latVel = 0;
      r.contact = 0;
      r.damage = 0;
      r.car.setDamage(0);
      r.steer = 0;
      r.hy = 0;
      r.vy = 0;
      r.air = false;
      r.rampVy = 0;
      r.pitch = 0;
    }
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

  /* Highest speed the rival can hold now and still make the corners ahead. */
  targetSpeed(r, s) {
    const top = AI_TOP_SPEED * r.top * (1 - 0.25 * r.damage);
    const grip = r.grip * (1 - 0.25 * r.damage);
    let target = top;
    for (const d of [0, 12, 26, 44, 66]) {
      const a = this.frameAt(s + d);
      const b = this.frameAt(s + d + 10);
      const dot = clamp(a.tx * b.tx + a.ty * b.ty + a.tz * b.tz, -1, 1);
      const bend = Math.acos(dot);
      const radius = 10 / Math.max(bend, 1e-3);
      const corner = Math.sqrt(grip * radius);
      const allowed = Math.sqrt(corner * corner + 2 * AI_BRAKE * d);
      if (allowed < target) target = allowed;
    }
    return Math.min(target, top);
  }

  update(dt) {
    const hw = this.track.halfWidth;
    const latLimit = hw - 1.0;

    for (const r of this.rivals) {
      const target = this.targetSpeed(r, r.total);
      const accel = target > r.speed ? 15 : 32;
      r.speed = Math.max(0, r.speed + clamp(target - r.speed, -accel * dt, accel * dt));
      r.total += r.speed * dt;

      // drift gently between lanes so the field does not run in a straight line
      const laneTarget = clamp(
        r.lane + Math.sin(r.total * 0.016 + r.phase) * 0.9,
        -latLimit,
        latLimit,
      );
      r.lat += clamp(laneTarget - r.lat, -2.4 * dt, 2.4 * dt);
      // sideways slide from a bump fades quickly
      r.lat += r.latVel * dt;
      r.latVel *= Math.exp(-5 * dt);
      r.lat = clamp(r.lat, -latLimit, latLimit);

      if (r.contact > 0) r.contact = Math.max(0, r.contact - dt);

      const f = this.frameAt(r.total);
      const tl = Math.hypot(f.tx, f.ty, f.tz) || 1;
      const tx = f.tx / tl;
      const ty = f.ty / tl;
      const tz = f.tz / tl;
      const rl = Math.hypot(f.rx, f.rz) || 1;
      const rx = f.rx / rl;
      const rz = f.rz / rl;

      // jumps: ride the ramp, then fly from the lip like the player
      const L = this.track.length;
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

      r.px = f.x + rx * r.lat;
      r.py = f.y + r.hy;
      r.pz = f.z + rz * r.lat;
      r.tx = tx;
      r.tz = tz;
      r.rx = rx;
      r.rz = rz;

      r.car.group.position.set(r.px, r.py, r.pz);

      tmpT.set(tx, ty + Math.tan(r.pitch), tz).normalize();
      tmpR.set(rx, 0, rz);
      tmpUp.crossVectors(tmpT, tmpR).normalize();
      tmpM.makeBasis(tmpR, tmpUp, tmpT);
      r.car.group.quaternion.setFromRotationMatrix(tmpM);

      // front wheel angle from the bend just ahead
      const ahead = this.frameAt(r.total + 7);
      const cross = ahead.tx * tz - ahead.tz * tx;
      const dot = tx * ahead.tx + tz * ahead.tz;
      const yawDelta = Math.atan2(cross, dot);
      r.steer += (clamp(yawDelta * 2.4, -1, 1) - r.steer) * Math.min(1, dt * 8);

      r.car.update(dt, r.speed, r.steer);
      r.car.setBrake(target < r.speed - 1.5);
      r.car.setDamage(this.damageEnabled ? r.damage : 0);
    }

    if (dt > 0) this.resolveRivalContacts();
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
          r.total -= (nx * r.tx + nz * r.tz) * rShift;
          r.lat -= (nx * r.rx + nz * r.rz) * rShift;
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
            r.latVel += -(nx * r.rx + nz * r.rz) * 4.4;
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
  }

  /* 1-based place of the player against the field. */
  playerPosition(playerProgress) {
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
