import * as THREE from 'three';
import { trackSteps } from './track.js';
import { carSteps, CAR_BODIES } from './car.js';
import { runSlowly } from './steps.js';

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

const lookOf = (scenery, quality) => `${scenery}:${quality}`;

// a short pause, so the preparation never takes two frames in a row
const rest = () => new Promise((r) => { setTimeout(r, 60); });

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
  let ready = false; // the scene may be drawn
  let job = null;    // the preparation that runs now
  const known = new Set(); // what the graphics chip already has, so nothing is done twice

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

  function enter() {
    if (!shown) {
      stage.scene.add(group);
      clock = 0;
      shown = true;
    }
    stage.setSunTarget(car.group.position);
    const { centre, radius } = track.area;
    stage.setScenery(key.scenery);
    stage.setShadeArea(centre, radius, () => [car?.group], track.planting);
  }

  /* Build the scene without stopping the page, then get it ready. A newer call, hide() or
     dispose() takes over from an older one. */
  async function show(want) {
    const now = JSON.stringify(want);
    if (job?.now === now) { // done, or on its way
      if (job.built) enter();
      return;
    }
    const mine = { now };
    job = mine;
    const wanted = () => job === mine;
    ready = false;
    const { scenery, environment, quality, paint, config, night } = want;
    if (key.scenery !== scenery || !track) {
      // the ramp and the boost pad are there to get them ready for a race, far from the camera
      const next = await runSlowly(trackSteps(LOOP, 6.4, { scenery, jumps: [0.5], boosts: [0.4] }), wanted);
      if (!next) return;
      dropTrack();
      track = next;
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
      const next = await runSlowly(carSteps(paint, config), wanted);
      if (!next) return;
      dropCar();
      car = next;
      // as many lights as in a race, so both use the same shaders
      car.addLampLights();
      group.add(car.group);
      key.car = carKey;
      key.body = config.body;
    }
    car.setNight(night);
    const right = at.crossVectors(up, frame.t).normalize();
    m4.makeBasis(right, up, frame.t);
    car.group.quaternion.setFromRotationMatrix(m4);
    car.group.position.copy(frame.p).addScaledVector(right, -1.6);
    car.group.updateMatrixWorld(true);
    car.update(0.016, 0, -0.28);

    mine.built = true;
    enter();
    prepare(lookOf(scenery, quality), wanted);
  }

  /* While the player reads the menu or draws: get the graphics chip ready, first for this
     scene, then for the rest of a race. */
  async function prepare(look, wanted) {
    if (!await stage.prepareSlowly(stage.scene, wanted)) return;
    ready = true;
    clock = 0;
    // the mirrors in the car
    if (!known.has(`${look}:mirror`)) {
      if (!await stage.prepareSlowly(stage.scene, wanted, { mirror: true })) return;
      known.add(`${look}:mirror`);
    }
    // ways of drawing that only some circuits have
    if (!known.has(`${look}:parts`)) {
      const parts = new THREE.Group();
      const box = new THREE.BoxGeometry(1, 1, 1);
      const many = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(), 1);
      many.setColorAt(0, new THREE.Color(0xffffff));
      parts.add(new THREE.Mesh(box, new THREE.MeshStandardMaterial()), many);
      for (const m of parts.children) m.castShadow = m.receiveShadow = true;
      parts.position.y = -400;
      group.add(parts);
      parts.updateMatrixWorld(true);
      const done = await stage.prepareSlowly(parts, wanted);
      group.remove(parts);
      freeTree(parts);
      if (!done) return;
      known.add(`${look}:parts`);
    }
    // the other cars, and the cabin of this one, under the ground where no camera looks
    for (const body of [key.body, ...CAR_BODIES.map((b) => b.id).filter((id) => id !== key.body)]) {
      const own = body === key.body;
      const name = `${look}:${body}${own ? ':cabin' : ''}`;
      if (known.has(name)) continue;
      await rest();
      const extra = await runSlowly(carSteps('#808488', { body }), wanted);
      if (!extra) return;
      extra.group.position.set(0, -400, 0);
      if (own) {
        extra.prepareCockpit();
        extra.setCockpit(true);
      }
      group.add(extra.group);
      extra.group.updateMatrixWorld(true);
      const done = await stage.prepareSlowly(extra.group, wanted, { onlyNew: !own });
      group.remove(extra.group);
      freeTree(extra.group);
      if (!done) return;
      known.add(name);
    }
    known.add(look);
  }

  function hide() {
    if (job && !job.built) job = null;
    if (!shown) return;
    shown = false;
    stage.scene.remove(group);
    stage.camera.clearViewOffset();
    setCover(0);
  }

  function dispose() {
    job = null;
    ready = false;
    hide();
    dropCar();
    dropTrack();
    key = { scenery: '', car: '' };
  }

  function update(dt) {
    if (!shown || !ready) return;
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

  return { knows: (scenery, quality) => known.has(lookOf(scenery, quality)), show, hide, dispose, update, get shown() { return shown; }, get ready() { return ready; } };
}
