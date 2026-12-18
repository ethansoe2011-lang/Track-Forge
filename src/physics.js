import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const MAX_SPEED = 98;        // m/s, about 350 km/h
const ENGINE = 22;           // m/s^2 at low speed
const BRAKE = 38;
const REVERSE_ACC = 8;
const WHEELBASE = 2.75;
const DRAG = 0.045;
const MAX_LAT_ACC = 29;
// body footprint from the centre, used so the corners (not the centre) stop at the barrier
const HALF_WIDTH = 1.0;
const HALF_LENGTH = 2.3;
// jumps: a little heavier than real gravity so air time stays short and punchy
export const GRAVITY = 20;
export const MAX_LAUNCH = 10; // m/s of upward speed off a ramp lip
const BOOST_TIME = 1.5;      // seconds of push after a boost pad
const BOOST_ACC = 15;
const BOOST_TOP = 0.14;      // extra top speed at full boost
const PIT_SPEED = 24;        // m/s, about 86 km/h, in the pit lane
export const PIT_SERVICE_TIME = 4; // seconds held in the pit stop bay while the car is repaired
const PIT_STOP_SPEED = 8;    // m/s; slower than this in the bay starts the pit stop
// overall damage slows the car a little: at full damage it loses this share of each trait
export const DAMAGE_POWER = 0.2;
export const DAMAGE_TOP = 0.12;
export const DAMAGE_GRIP = 0.14;
// each damage zone also breaks one part of the handling (see update):
//   front  nose, splitter and radiator: drag and overheating cut top speed, the nose washes wide
//   rear   wing, diffuser and engine bay: less power and a loose tail at speed
//   fl/fr  front wheels (+x is the car's left): weaker, slower steering that pulls to that side
//   rl/rr  rear wheels: wheelspin, a looser tail and a drag toward that side
export const DAMAGE_ZONES = ['front', 'rear', 'fl', 'fr', 'rl', 'rr'];
const WHEEL_DIRS = { fl: [1, 1], fr: [-1, 1], rl: [1, -1], rr: [-1, -1] };

export class CarPhysics {
  /* spec: small multipliers from the garage car { power, topSpeed, grip } */
  constructor(track, spec = {}) {
    this.track = track;
    this.power = clamp(spec.power || 1, 0.8, 1.2);
    this.topSpeed = clamp(spec.topSpeed || 1, 0.8, 1.2);
    this.grip = clamp(spec.grip || 1, 0.8, 1.2);
    this.maxSpeed = MAX_SPEED * this.topSpeed;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.steer = 0;
    this.hint = 0;
    this.collide = 0;
    this.offTrack = false;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.slip = 0;
    this.vy = 0;           // vertical speed while airborne
    this.air = false;
    this.rampVy = 0;       // upward speed the ramp gives this frame; used at the lip
    this.pitch = 0;        // nose-up angle from ramps and flight
    this.boost = 0;        // seconds of boost left
    this.damage = 0;       // 0..1 crash damage
    this.parts = { front: 0, rear: 0, fl: 0, fr: 0, rl: 0, rr: 0 }; // 0..1 damage per zone
    this.wobble = 0;       // phase of the shake from a bent wheel
    this.damageEnabled = true;
    this.inPit = false;
    this.pitBox = false;
    this.servicing = false; // true while held in the pit stop bay
    this.pitClock = 0;      // seconds spent in the current pit stop
    this.pitTimer = 0;      // seconds left in the current pit stop
    this.pitDone = false;   // repair finished; drive away
    this.pitWallSide = 0;   // side of the pit wall last frame: -1 track, 1 pit lane, 0 clear of it
    // one-frame events for sound and effects; read and cleared by the game loop
    this.events = { hit: 0, land: 0, boost: false, takeoff: false };
    this.info = track.nearest(new THREE.Vector3(track.samples[0].p.x, 0, track.samples[0].p.z));
    this.reset();
  }

  /* sBack is a distance along the track: positive moves ahead, negative behind. */
  reset(sBack = 0, lat = -1.9) {
    const track = this.track;
    const n = track.count;
    const idx = ((Math.round((sBack / track.length) * n) % n) + n) % n;
    const start = track.samples[idx];
    this.pos.set(
      start.p.x + start.r.x * lat,
      start.p.y,
      start.p.z + start.r.z * lat,
    );
    this.yaw = Math.atan2(start.t.x, start.t.z);
    this.vel.set(0, 0, 0);
    this.steer = 0;
    this.hint = idx;
    this.collide = 0;
    this.offTrack = false;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.slip = 0;
    this.vy = 0;
    this.air = false;
    this.rampVy = 0;
    this.pitch = 0;
    this.boost = 0;
    this.clearDamage();
    this.inPit = false;
    this.pitBox = false;
    this.servicing = false;
    this.pitClock = 0;
    this.pitTimer = 0;
    this.pitDone = false;
    this.pitWallSide = 0;
    this.info = track.nearest(this.pos, idx);
  }

  setDamageEnabled(on) {
    this.damageEnabled = !!on;
    if (!on) this.clearDamage();
  }

  clearDamage() {
    this.damage = 0;
    for (const k of DAMAGE_ZONES) this.parts[k] = 0;
  }

  /* dirX/dirZ: world direction from the car toward the impact. Without it the hit
     lands on the suspension (a hard landing) and spreads over all four wheels. */
  addDamage(amount, dirX = 0, dirZ = 0) {
    if (!this.damageEnabled || !(amount > 0)) return;
    this.damage = clamp(this.damage + amount, 0, 1);
    const parts = this.parts;
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-6) {
      for (const k of ['fl', 'fr', 'rl', 'rr']) parts[k] = clamp(parts[k] + amount * 0.7, 0, 1);
      return;
    }
    // into car space: lz along the nose, lx toward the car's left (+x)
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const lz = (dirX * fx + dirZ * fz) / len;
    const lx = (dirX * fz - dirZ * fx) / len;
    parts.front = clamp(parts.front + amount * Math.max(0, lz) * 1.6, 0, 1);
    parts.rear = clamp(parts.rear + amount * Math.max(0, -lz) * 1.6, 0, 1);
    for (const [k, [cx, cz]] of Object.entries(WHEEL_DIRS)) {
      const w = Math.max(0, lx * cx * 0.8 + lz * cz * 0.45);
      parts[k] = clamp(parts[k] + amount * w * 1.5, 0, 1);
    }
  }

  /* What each damaged zone is doing to the car right now; used by the physics and the HUD. */
  damageEffects() {
    const on = this.damageEnabled;
    const p = this.parts;
    const front = on ? p.front : 0;
    const rear = on ? p.rear : 0;
    const fl = on ? p.fl : 0;
    const fr = on ? p.fr : 0;
    const rl = on ? p.rl : 0;
    const rr = on ? p.rr : 0;
    const frontWheel = Math.max(fl, fr);
    const rearWheel = Math.max(rl, rr);
    return {
      // share of each trait kept
      power: (1 - 0.4 * rear) * (1 - 0.3 * rearWheel) * (1 - 0.14 * front),
      top: 1 - 0.24 * front - 0.08 * rear,
      steer: 1 - 0.5 * frontWheel,       // steering lock left
      steerRate: 1 - 0.65 * frontWheel,  // how fast the wheel turns
      noseGrip: 1 - 0.3 * front - 0.25 * frontWheel,
      tailGrip: 1 - 0.45 * rearWheel - 0.2 * rear,
      // + steers toward the car's left (+x), the side of the bent wheel; grows with the
      // square of the damage so a knock is manageable and a wrecked wheel fights the driver
      pull: (fl * fl - fr * fr) * 0.06,
      tailPull: (rl - rr) * 0.07,      // yaw rate, rad/s
      shake: frontWheel * 0.07 + rearWheel * 0.03,
    };
  }

  /* How far the body reaches sideways at this heading. */
  bodyReach(info) {
    const rel = this.yaw - Math.atan2(info.tx, info.tz);
    const reach = Math.abs(Math.sin(rel)) * HALF_LENGTH + Math.abs(Math.cos(rel)) * HALF_WIDTH;
    return Math.min(reach, HALF_LENGTH);
  }

  /* Furthest the centre may go from the centre line before a body corner meets the wall. */
  wallLimit(info) {
    return this.track.limit - this.bodyReach(info);
  }

  update(dt, input) {
    const track = this.track;
    const hw = track.halfWidth;

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = fwdZ;
    const rightZ = -fwdX;

    const vf = this.vel.x * fwdX + this.vel.z * fwdZ;
    const vl = this.vel.x * rightX + this.vel.z * rightZ;

    const near = track.nearest(this.pos, this.hint);
    this.hint = near.index;

    // pit stop: the car is held in the bay until the crew finishes
    if (this.servicing) {
      this.vel.set(0, 0, 0);
      this.steer *= Math.max(0, 1 - dt * 24);
      this.speed = 0;
      this.forwardSpeed = 0;
      this.slip = 0;
      this.air = false;
      this.vy = 0;
      this.pitch = 0;
      this.pos.y = near.y;
      this.info = near;
      this.inPit = true;
      this.offTrack = false;
      this.pitBox = true;
      this.pitClock += dt;
      this.pitTimer = Math.max(0, PIT_SERVICE_TIME - this.pitClock);
      if (this.pitClock >= PIT_SERVICE_TIME) {
        this.clearDamage();
        this.servicing = false;
        this.pitDone = true;
        this.pitClock = 0;
        this.pitTimer = 0;
      }
      if (this.collide > 0) this.collide = Math.max(0, this.collide - dt);
      return;
    }

    const air = this.air;
    const inPit = !air && track.inPit(near.s, near.lateral);
    const off = !air && !inPit && Math.abs(near.lateral) > hw + 1.1;
    const drag = DRAG + (off ? 1.1 : 0);
    this.inPit = inPit;
    const dmg = this.damageEnabled ? this.damage : 0;
    const fx = this.damageEffects();
    const powerMul = (1 - DAMAGE_POWER * dmg) * fx.power;
    const topMul = (1 - DAMAGE_TOP * dmg) * fx.top;
    const gripMul = (1 - DAMAGE_GRIP * dmg) * Math.min(fx.noseGrip, 1 - (1 - fx.tailGrip) * 0.5);

    // engine, brake, reverse (wheels do nothing in the air)
    let drive = 0;
    if (air) {
      // no drive or brake while flying
    } else if (input.throttle) {
      const ratio = clamp(Math.max(vf, 0) / (this.maxSpeed * topMul), 0, 1);
      drive += ENGINE * this.power * powerMul * (1 - ratio * ratio) * (off ? 0.55 : 1);
    }
    const boostK = Math.min(1, this.boost / 0.6);
    if (boostK > 0 && !air) drive += BOOST_ACC * boostK;
    if (input.brake && !air) {
      if (vf > 1) drive -= BRAKE;
      else if (vf > -14) drive -= REVERSE_ACC;
    }

    // drift amount: builds quickly on the handbrake, fades over about half a second after
    const slipTarget = input.handbrake && Math.abs(vf) > 6 ? 1 : 0;
    this.slip += (slipTarget - this.slip) * Math.min(1, dt * (slipTarget ? 9 : 2.6));

    // steering: quick to respond, a little less angle than before; a bent front wheel
    // turns slower, has less lock, pulls to its side and shakes at speed
    this.steer += (input.steer - this.steer) * Math.min(1, dt * 24 * fx.steerRate);
    const speedNorm = Math.min(1, Math.abs(vf) / this.maxSpeed);
    this.wobble += dt * (4 + Math.abs(vf) * 0.35);
    const shake = fx.shake * Math.min(1, Math.abs(vf) / 20) * Math.sin(this.wobble);
    const pull = Math.abs(vf) > 2 ? fx.pull + shake : 0;
    const steerAngle = (this.steer * fx.steer + pull) * 0.35 * (1 - 0.45 * speedNorm);
    let yawRate = (vf / WHEELBASE) * Math.tan(steerAngle);
    // a drift lets the tail swing round much faster than grip alone allows
    const maxYaw = (MAX_LAT_ACC * this.grip * gripMul * (1 + 1.1 * this.slip)) / Math.max(Math.abs(vf), 6);
    yawRate *= 1 + 1.1 * this.slip;
    yawRate = clamp(yawRate, -maxYaw, maxYaw);
    // a dragging rear wheel yaws the car toward its side, more at speed
    if (!air && fx.tailPull) yawRate += fx.tailPull * Math.min(1, Math.abs(vf) / 30) * Math.sign(vf);
    if (off) yawRate *= 0.8;
    if (air) yawRate *= 0.25;
    if (input.throttle && Math.abs(vf) < 8) yawRate *= 0.72;

    // forward forces: engine, drag, slope and handbrake
    const along = drive
      - vf * drag
      - (air ? 0 : 9.8 * near.ty)
      - (input.handbrake && !air ? 3.5 * Math.sign(vf) : 0);
    this.vel.x += fwdX * along * dt;
    this.vel.z += fwdZ * along * dt;

    // lateral grip: near-instant on the road so the car goes where it points; low while drifting
    const roadGrip = (46 + (3.2 - 46) * this.slip) * fx.tailGrip;
    const grip = air ? 0 : off ? Math.min(roadGrip, 5.5) : roadGrip;
    const gripStep = Math.min(1, grip * dt);
    this.vel.x -= rightX * vl * gripStep;
    this.vel.z -= rightZ * vl * gripStep;

    // yaw
    this.yaw += yawRate * dt;

    // integrate
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // speed limits
    const forward = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    let maxFwd = this.maxSpeed * topMul * (off ? 0.85 : 1) * (1 + BOOST_TOP * boostK);
    if (inPit) {
      // pit lane speed limiter: ease the car down to the limit, then hold it
      if (forward > PIT_SPEED) {
        const cut = Math.min(forward - PIT_SPEED, (forward - PIT_SPEED) * Math.min(1, dt * 2.6) + 14 * dt);
        this.vel.x -= Math.sin(this.yaw) * cut;
        this.vel.z -= Math.cos(this.yaw) * cut;
      }
      maxFwd = Math.min(maxFwd, PIT_SPEED);
    }
    if (forward > maxFwd) {
      this.vel.x -= Math.sin(this.yaw) * (forward - maxFwd);
      this.vel.z -= Math.cos(this.yaw) * (forward - maxFwd);
    } else if (forward < -14) {
      const excess = forward + 14;
      this.vel.x -= Math.sin(this.yaw) * excess;
      this.vel.z -= Math.cos(this.yaw) * excess;
    }

    // barrier collision (the wall opens out beside the pit lane)
    let n2 = track.nearest(this.pos, this.hint);
    const reach = this.bodyReach(n2);
    let wallLat = track.limit - reach;
    const pit = track.pitInfoAt(n2.s);
    if (Math.sign(n2.lateral) === track.pitSide && pit.active) {
      wallLat = Math.max(wallLat, pit.outer - reach);
    }
    if (Math.abs(n2.lateral) > wallLat) {
      const side = Math.sign(n2.lateral);
      this.pos.x = n2.x + n2.rx * wallLat * side;
      this.pos.z = n2.z + n2.rz * wallLat * side;

      const outward = this.vel.x * n2.rx * side + this.vel.z * n2.rz * side;
      if (outward > 0) {
        this.vel.x -= n2.rx * outward * side;
        this.vel.z -= n2.rz * outward * side;
        this.vel.multiplyScalar(0.62);
        this.collide = Math.min(0.45, 0.14 + outward * 0.022);
        this.events.hit = Math.max(this.events.hit, outward);
        if (outward > 5) this.addDamage(clamp((outward - 4) * 0.012, 0.01, 0.32), n2.rx * side, n2.rz * side);
      }
      this.hint = n2.index;
      n2 = track.nearest(this.pos, this.hint);
    }

    // pit wall between the track and the pit lane: the car stays on the side it was on
    // last frame, so even a fast car cannot pass through it
    const wallSpan = track.pitWallSpan(n2.s, HALF_LENGTH);
    if (wallSpan) {
      const pitSide = track.pitSide;
      const l = n2.lateral * pitSide;
      const reachW = this.bodyReach(n2);
      const mid = (track.pitWallIn + track.pitWallOut) / 2;
      const halfThick = (track.pitWallOut - track.pitWallIn) / 2;
      let wallSide = this.pitWallSide;
      // just arrived beside the wall (or was moved far across it): take the nearer side
      if (!wallSide || (wallSide < 0 ? l > track.pitWallOut + 2.5 : l < track.pitWallIn - 2.5)) {
        wallSide = l < mid ? -1 : 1;
      }
      if (!this.pitWallSide && Math.abs(l - mid) < halfThick + reachW * 0.5) {
        // nose first into a blunt end of the wall: back the car out of it
        const atStart = wallSpan.fromStart < wallSpan.toEnd;
        const back = atStart ? -(wallSpan.fromStart + HALF_LENGTH) : wallSpan.toEnd + HALF_LENGTH;
        this.pos.x += n2.tx * back;
        this.pos.z += n2.tz * back;
        const dx = n2.tx * (atStart ? 1 : -1);
        const dz = n2.tz * (atStart ? 1 : -1);
        const into = this.vel.x * dx + this.vel.z * dz;
        if (into > 0) {
          this.vel.x -= dx * into;
          this.vel.z -= dz * into;
          this.vel.multiplyScalar(0.62);
          this.collide = Math.min(0.45, 0.14 + into * 0.022);
          this.events.hit = Math.max(this.events.hit, into);
          if (into > 5) this.addDamage(clamp((into - 4) * 0.012, 0.01, 0.32), dx, dz);
        }
        wallSide = 0;
        this.hint = n2.index;
        n2 = track.nearest(this.pos, this.hint);
      } else {
        const lim = wallSide < 0 ? track.pitWallIn - reachW : track.pitWallOut + reachW;
        if (wallSide < 0 ? l > lim : l < lim) {
          this.pos.x = n2.x + n2.rx * lim * pitSide;
          this.pos.z = n2.z + n2.rz * lim * pitSide;
          // world direction from the car toward the wall
          const dx = -n2.rx * pitSide * wallSide;
          const dz = -n2.rz * pitSide * wallSide;
          const into = this.vel.x * dx + this.vel.z * dz;
          if (into > 0) {
            this.vel.x -= dx * into;
            this.vel.z -= dz * into;
            this.vel.multiplyScalar(0.62);
            this.collide = Math.min(0.45, 0.14 + into * 0.022);
            this.events.hit = Math.max(this.events.hit, into);
            if (into > 5) this.addDamage(clamp((into - 4) * 0.012, 0.01, 0.32), dx, dz);
          }
          this.hint = n2.index;
          n2 = track.nearest(this.pos, this.hint);
        }
      }
      this.pitWallSide = wallSide;
    } else {
      this.pitWallSide = 0;
    }

    // ride the surface, or fly after leaving a ramp lip
    const ramp = track.rampAt(n2.s, n2.lateral);
    const ground = n2.y + ramp.h;
    const grade = track.gradeAt(n2.index);
    const vfCrest = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    if (!this.air && ramp.h === 0 && vfCrest > 15
      && vfCrest * vfCrest * track.vcurvAt(n2.index) < -GRAVITY) {
      // over the brow of a hill faster than gravity can follow the road down
      this.air = true;
      this.vy = vfCrest * grade;
      this.events.takeoff = true;
    }
    if (this.air) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= ground) {
        const impact = -this.vy;
        this.pos.y = ground;
        this.vy = 0;
        this.air = false;
        if (impact > 5) {
          this.collide = Math.max(this.collide, Math.min(0.35, impact * 0.03));
          this.vel.multiplyScalar(0.9);
          if (impact > 9) this.addDamage(clamp((impact - 8) * 0.006, 0, 0.1));
        }
        this.events.land = Math.max(this.events.land, impact);
      }
    } else if (this.pos.y - ground > 0.3) {
      // the road fell away (ramp lip or its side): take off with the ramp's upward speed
      this.air = true;
      this.vy = Math.min(this.rampVy, MAX_LAUNCH);
      this.pos.y += this.vy * dt;
      this.events.takeoff = true;
    } else {
      this.pos.y = ground;
    }
    const vfNow = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    this.rampVy = this.air ? 0 : Math.max(0, vfNow) * (ramp.slope + grade);
    const pitchTarget = this.air
      ? Math.atan2(this.vy, Math.max(Math.abs(vfNow), 8)) * 0.6
      : Math.atan(ramp.slope);
    this.pitch += (pitchTarget - this.pitch) * Math.min(1, dt * (this.air ? 3 : 20));
    this.hint = n2.index;
    this.info = n2;

    // pit stop: slow down in the marked bay to start the service
    const pitNow = track.pitInfoAt(n2.s);
    this.inPit = !this.air && track.inPit(n2.s, n2.lateral);
    this.offTrack = !this.inPit && Math.abs(n2.lateral) > hw + 1.1;
    this.pitBox = this.inPit && pitNow.box;
    if (!this.pitBox) this.pitDone = false;
    if (this.pitBox && this.vel.length() < PIT_STOP_SPEED && this.damageEnabled && this.damage > 0.001) {
      this.servicing = true;
      this.pitDone = false;
      this.pitClock = 0;
      this.pitTimer = PIT_SERVICE_TIME;
      this.vel.set(0, 0, 0);
      this.speed = 0;
      this.forwardSpeed = 0;
    }

    // boost pads refill the push; it fades out over BOOST_TIME
    if (!this.air && track.boostAt(n2.s, n2.lateral)) {
      if (this.boost < BOOST_TIME - 0.3) this.events.boost = true;
      this.boost = BOOST_TIME;
    } else {
      this.boost = Math.max(0, this.boost - dt);
    }

    const speed = this.vel.length();
    this.speed = speed;
    this.forwardSpeed = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    if (this.collide > 0) this.collide = Math.max(0, this.collide - dt);
  }
}
