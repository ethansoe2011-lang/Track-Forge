import * as THREE from 'three';
import { createTrack } from './track.js';
import { createCar } from './car.js';

/* The scene behind the home menu: the player's own car parked on a small
   circuit, filmed by a slow camera that cuts between a few fixed shots. */

const LOOP = Array.from({ length: 96 }, (_, i) => {
  const a = (i / 96) * Math.PI * 2;
  const r = 205 * (1 + 0.2 * Math.cos(2 * a + 0.5) + 0.09 * Math.cos(3 * a + 1.8));
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
});

// from / to are camera positions beside the car: right, up, forward (metres)
const SHOTS = [
  { from: [3.3, 0.72, 6.1], to: [2.3, 0.86, 6.5], look: [0, 0.62, 0.5], fov: 33 },
  { from: [-4.6, 1.0, -5.2], to: [-3.7, 1.25, -5.9], look: [0, 0.66, -0.5], fov: 34 },
  { from: [6.1, 0.8, 1.6], to: [6.1, 0.9, -0.8], look: [0, 0.6, 0.1], fov: 36 },
  { from: [-3.6, 1.9, 7.4], to: [-4.6, 1.6, 6.6], look: [0, 0.7, 0], fov: 36 },
];
const SHOT_TIME = 11;
const FADE = 0.55;

function freeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

export function createShowcase(stage, cover) {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const group = new THREE.Group();
  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const at = new THREE.Vector3();
  let track = null;
  let car = null;
  let frame = null;
  const up = new THREE.Vector3(0, 1, 0);
  let shown = false;
  let key = { scenery: '', car: '' };
  let clock = 0;

  const setCover = (v) => { cover.style.opacity = String(v); };

  function dropCar() {
    if (!car) return;
    group.remove(car.group);
    freeTree(car.group);
    car = null;
  }

  function dropTrack() {
    if (!track) return;
    group.remove(track.group);
    track.dispose();
    track = null;
  }

  function show({ scenery, environment, quality, paint, config, night }) {
    if (key.scenery !== scenery || !track) {
      dropTrack();
      track = createTrack(LOOP, 6.4, { scenery });
      group.add(track.group);
      key.scenery = scenery;
      // a sample on the start straight, a few metres before the line
      const sp = track.samples[track.count - Math.round(34 / track.spacing)];
      frame = { p: sp.p, t: new THREE.Vector3().copy(sp.t).normalize() };
      up.crossVectors(frame.t, sp.r).normalize();
      if (up.y < 0) up.negate();
    }
    track.setEnvironment(environment);
    track.setQuality(quality);

    const carKey = JSON.stringify([paint, config]);
    if (key.car !== carKey || !car) {
      dropCar();
      car = createCar(paint, config);
      group.add(car.group);
      key.car = carKey;
    }
    car.setNight(night);
    const right = at.crossVectors(up, frame.t).normalize();
    m4.makeBasis(right, up, frame.t);
    car.group.quaternion.setFromRotationMatrix(m4);
    car.group.position.copy(frame.p).addScaledVector(right, -1.6);
    car.group.updateMatrixWorld(true);
    car.update(0.016, 0, -0.28);

    if (!shown) {
      stage.scene.add(group);
      clock = 0;
      shown = true;
    }
    stage.setSunTarget(car.group.position);
    const { centre, radius } = track.area;
    stage.setBounce(0);
    stage.setShadeArea(centre, radius, () => [car?.group]);
  }

  function hide() {
    if (!shown) return;
    shown = false;
    stage.scene.remove(group);
    stage.camera.clearViewOffset();
    setCover(0);
  }

  function dispose() {
    hide();
    dropCar();
    dropTrack();
    key = { scenery: '', car: '' };
  }

  function update(dt) {
    if (!shown) return;
    clock += dt;
    const n = still ? 0 : Math.floor(clock / SHOT_TIME) % SHOTS.length;
    const t = still ? 0 : clock % SHOT_TIME;
    const shot = SHOTS[n];
    const k = t / SHOT_TIME;
    const cam = stage.camera;
    pos.set(...shot.from).lerp(at.set(...shot.to), k);
    car.group.localToWorld(pos);
    look.set(...shot.look);
    car.group.localToWorld(look);
    // stay above the ground whatever the slope
    pos.y = Math.max(pos.y, car.group.position.y + 0.45);
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    cam.fov = shot.fov;
    // the menu covers the left side: push the picture to the right of it
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w > h) cam.setViewOffset(w, h, -w * 0.17, 0, w, h);
    else cam.setViewOffset(w, h, 0, h * 0.18, w, h);
    cam.updateProjectionMatrix();
    track.update(dt, cam.position);
    setCover(still ? Math.max(0, 1 - clock / FADE) : Math.max(0, 1 - t / FADE, 1 - (SHOT_TIME - t) / FADE));
  }

  return { show, hide, dispose, update, get shown() { return shown; } };
}
