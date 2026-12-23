import * as THREE from 'three';

/* The end of the race: just before the line, time slows down and a low camera beside the
   road films the car as it comes through the gate. Then the results open. */

const SLOW = 0.2;        // speed of time in the shot
const LEAD = 0.42;       // seconds of driving before the line that the shot shows
const HOLD = 1.9;        // seconds of real time after the line
const GIVE_UP = 5;       // the car never reached the line: hand the controls back

const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/* The driver's hands are off the wheel in the shot and after the race: follow the road at a
   lateral place `lat`, at `target` m/s. */
export function autopilot(track, phys, target, lat) {
  const v = Math.max(0, phys.forwardSpeed);
  const f = track.frameAtS(phys.info.s + Math.max(9, v * 0.45));
  const dx = f.p.x + f.r.x * lat - phys.pos.x;
  const dz = f.p.z + f.r.z * lat - phys.pos.z;
  let turn = Math.atan2(dx, dz) - phys.yaw;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  return {
    throttle: v < target ? 1 : 0,
    brake: v > target + 2.5 && v > 3 ? 1 : 0,
    steer: Math.min(1, Math.max(-1, turn * 5)),
    handbrake: false,
  };
}

/* The most speed, in m/s, that the road ahead allows: bends count, with room to brake for them. */
export function bendSpeed(track, s) {
  let most = 200;
  let a = track.frameAtS(s).r;
  for (let d = 6; d <= 78; d += 6) {
    const b = track.frameAtS(s + d).r;
    const curve = Math.abs(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z)) / 6;
    if (curve > 1e-4) most = Math.min(most, Math.sqrt(18 / curve + 2 * 26 * (d - 6)));
    a = b;
  }
  return most;
}

/* A steadying hand while the game drives. A player can cross the line faster than the bend
   behind it allows, so near the edge of the road the car stops moving outward. */
export function holdRoad(track, phys, dt) {
  if (phys.inPit || phys.servicing) return;
  const { vel, info } = phys;
  const side = info.lateral < 0 ? -1 : 1;
  const out = (vel.x * info.rx + vel.z * info.rz) * side;
  const room = track.halfWidth - 1.4 - Math.abs(info.lateral);
  const most = Math.max(-5, room * 3.5);
  if (out <= most) return;
  const k = 1 - Math.exp(-45 * dt);
  vel.x -= info.rx * side * (out - most) * k;
  vel.z -= info.rz * side * (out - most) * k;
  // the nose follows the way the car goes
  if (phys.forwardSpeed > 4) {
    const turn = Math.atan2(vel.x, vel.z) - phys.yaw;
    phys.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
  }
}

/* How far before the line the shot starts, or 0 when the car is too slow for it. */
export const shotLead = (phys) => (phys.forwardSpeed > 7 && !phys.air ? phys.forwardSpeed * LEAD : 0);

export class FinishShot {
  constructor(track, phys, toLine) {
    this.track = track;
    this.phys = phys;
    this.lat = phys.info.lateral;
    this.crossed = false;
    this.clock = 0;
    this.after = 0;
    this.look = new THREE.Vector3().copy(phys.pos);

    // far enough past the line that the car is still coming toward the camera at the end
    const past = Math.min(34, phys.forwardSpeed * SLOW * (HOLD - 0.2) + 9);
    const side = this.lat > 0 ? -1 : 1;
    const f = track.frameAtS(phys.info.s + toLine + past);
    this.eye = f.p.clone().addScaledVector(f.r, side * (track.halfWidth - 0.6));
    this.eye.y = track.nearest(this.eye, phys.info.index).y + 1.1;
  }

  /* Takes a real frame time, gives back the slowed one. */
  step(dt) {
    this.clock += dt;
    if (this.crossed) this.after += dt;
    return dt * (1 + (SLOW - 1) * ease(this.clock / 0.22));
  }

  get done() { return this.after > HOLD; }
  get lost() { return !this.crossed && this.clock > GIVE_UP; }

  film(camera) {
    const { pos } = this.phys;
    this.look.set(pos.x, pos.y + 0.75, pos.z);
    camera.position.copy(this.eye);
    camera.lookAt(this.look);
    // the zoom keeps the car about the same size, whatever its distance
    const d = this.eye.distanceTo(this.look);
    camera.fov = Math.min(50, Math.max(13, 2 * Math.atan(3 / Math.max(4, d)) * 57.3));
    camera.updateProjectionMatrix();
  }
}
