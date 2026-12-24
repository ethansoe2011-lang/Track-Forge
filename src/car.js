import * as THREE from 'three';
import { buildCockpit } from './cockpit.js';
import { aerofoil, BODIES, buildRoadCar } from './bodies.js';
import {
  addWheels, beamBetween, joinParts, hitSide, hitTop, levelSide, loft, makeMaterials, normKeys, numberTexture, plate, stick,
} from './carkit.js';
import { runNow } from './steps.js';

/* ── Garage catalogue ────────────────────────────────────── */

// spec values are small multipliers used by the physics: power = acceleration, grip = cornering
export const CAR_BODIES = [
  { id: 'gt', name: 'Forge GT', tagline: 'Mid-engine hypercar with a big swan wing', spec: { power: 1, topSpeed: 1, grip: 1 } },
  { id: 'toro', name: 'Toro', tagline: 'Angular V12 wedge in the Lamborghini mould', spec: { power: 1.06, topSpeed: 1.04, grip: 0.97 } },
  { id: 'cavallo', name: 'Cavallo', tagline: 'Curvy Italian berlinetta in the Ferrari mould', spec: { power: 1.03, topSpeed: 1.02, grip: 1.02 } },
  { id: 'bavaria', name: 'Bavaria', tagline: 'Front-engine M-style coupe in the BMW mould', spec: { power: 1, topSpeed: 0.98, grip: 1.03 } },
  { id: 'stallion', name: 'Stallion', tagline: 'Fastback muscle car in the Ford Mustang mould', spec: { power: 1.05, topSpeed: 1, grip: 0.95 } },
  { id: 'vette', name: 'Vette', tagline: 'American mid-engine sports car in the Corvette mould', spec: { power: 1.02, topSpeed: 1.01, grip: 1.03 } },
  { id: 'formula', name: 'Formula', tagline: 'Open-wheel single-seater in the F1 mould', spec: { power: 1.06, topSpeed: 1, grip: 1.08 } },
];

export const RIM_STYLES = [
  { id: 'silver', name: 'Silver' },
  { id: 'black', name: 'Black' },
  { id: 'gold', name: 'Gold' },
  { id: 'bronze', name: 'Bronze' },
];

export const WING_STYLES = [
  { id: 'stock', name: 'Stock' },
  { id: 'none', name: 'None' },
  { id: 'gt', name: 'GT wing' },
];

export const LIVERIES = [
  { id: 'none', name: 'Clean' },
  { id: 'stripes', name: 'Racing stripes' },
  { id: 'side', name: 'Side stripe' },
  { id: 'number', name: 'Race number' },
];

const pickId = (list, id, fallback) => (list.some((x) => x.id === id) ? id : fallback);

/* ── Formula: open-wheel single-seater ───────────────────── */

function buildFormula(ctx) {
  const { group, m } = ctx;
  const def = { n: 3, top: 0.7, bot: 0.85, mid: 0.4 };
  const tub = new THREE.Mesh(loft(normKeys([
    { z: -1.8, w: 0.16, y0: 0.22, y1: 0.42 },
    { z: -1.3, w: 0.26, y0: 0.15, y1: 0.66 },
    { z: -0.7, w: 0.34, y0: 0.12, y1: 0.8 },
    { z: -0.3, w: 0.38, y0: 0.12, y1: 0.82 },
    { z: 0.2, w: 0.36, y0: 0.12, y1: 0.6 },
    { z: 0.9, w: 0.26, y0: 0.14, y1: 0.54 },
    { z: 1.6, w: 0.16, y0: 0.18, y1: 0.44 },
    { z: 2.2, w: 0.1, y0: 0.2, y1: 0.34 },
    { z: 2.55, w: 0.06, y0: 0.22, y1: 0.28 },
  ], def), { ring: 20, steps: 44 }), m.paint);
  tub.castShadow = true;
  tub.receiveShadow = true;
  group.add(tub);
  ctx.shell.push(tub);

  // sidepods either side of the tub
  for (const s of [1, -1]) {
    const pod = new THREE.Mesh(loft(normKeys([
      { z: -1.2, w: 0.1, y0: 0.18, y1: 0.4 },
      { z: -0.6, w: 0.24, y0: 0.14, y1: 0.55 },
      { z: 0.1, w: 0.28, y0: 0.14, y1: 0.6 },
      { z: 0.45, w: 0.26, y0: 0.16, y1: 0.56 },
    ], { n: 3, top: 0.75, bot: 0.9, mid: 0.4 }), { ring: 16, steps: 18, cx: s * 0.46 }), m.paint);
    pod.castShadow = true;
    group.add(pod);
    ctx.shell.push(pod);
  }
  group.updateMatrixWorld(true);
  for (const s of [1, -1]) {
    // radiator inlets on the sidepod fronts
    const inlet = new THREE.Mesh(new THREE.CircleGeometry(1, 28), m.hollow);
    inlet.scale.set(0.215, 0.165, 1);
    inlet.position.set(s * 0.46, 0.375, 0.453);
    group.add(inlet);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 32), m.carbon);
    lip.scale.set(0.22, 0.17, 0.2);
    lip.position.copy(inlet.position);
    group.add(lip);
  }

  // floor, cockpit opening, airbox
  const floor = new THREE.Mesh(plate(1.36, 0.03, 2.6, 0.01), m.carbon);
  floor.position.set(0, 0.1, -0.2);
  floor.receiveShadow = true;
  group.add(floor);
  const opening = new THREE.Mesh(plate(0.42, 0.05, 0.62, 0.02), m.matte);
  opening.position.set(0, 0.6, 0.22);
  group.add(opening);
  // roll hoop and engine cover running back into a shark fin
  const airbox = new THREE.Mesh(loft(normKeys([
    { z: -1.62, w: 0.018, y0: 0.44, y1: 0.66 },
    { z: -1.1, w: 0.05, y0: 0.55, y1: 0.84 },
    { z: -0.62, w: 0.1, y0: 0.66, y1: 0.98 },
    { z: -0.32, w: 0.125, y0: 0.74, y1: 1.03 },
    { z: -0.16, w: 0.12, y0: 0.8, y1: 1.02 },
  ], { n: 2.6, top: 0.8, bot: 1.1, mid: 0.5 }), { ring: 22, steps: 26 }), m.paint);
  airbox.castShadow = true;
  group.add(airbox);
  const scoop = new THREE.Mesh(new THREE.CircleGeometry(1, 24), m.hollow);
  scoop.scale.set(0.09, 0.078, 1);
  scoop.position.set(0, 0.922, -0.156);
  group.add(scoop);
  for (const s of [1, -1]) {
    const pad = new THREE.Mesh(plate(0.06, 0.1, 0.46, 0.028), m.alcantara);
    pad.position.set(s * 0.2, 0.655, 0.1);
    group.add(pad);
  }

  // driver helmet with a dark visor
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 16), m.accent);
  helmet.position.set(0, 0.73, 0.06);
  helmet.castShadow = true;
  group.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.1375, 20, 8, Math.PI / 2 - 1, 2, 1.18, 0.52), m.tint);
  visor.position.copy(helmet.position);
  visor.rotation.y = 0;
  group.add(visor);
  ctx.fpHide.push(helmet, visor);

  // halo over the cockpit
  const haloGeo = new THREE.TorusGeometry(0.27, 0.024, 8, 26, Math.PI);
  const halo = new THREE.Mesh(haloGeo, m.carbon);
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 0.88, 0.08);
  group.add(halo);
  const haloParts = [halo];
  haloParts.push(beamBetween(group, new THREE.Vector3(0, 0.88, 0.35), new THREE.Vector3(0, 0.6, 0.5), 0.022, m.carbon));
  for (const s of [1, -1]) {
    haloParts.push(beamBetween(group, new THREE.Vector3(s * 0.27, 0.88, 0.08), new THREE.Vector3(s * 0.3, 0.62, -0.12), 0.022, m.carbon));
  }
  ctx.fpHide.push(...haloParts);

  // front wing: main plane, two flaps, endplates, pylons
  const fwg = new THREE.Group();
  group.add(fwg);
  ctx.detach(fwg, 0.36);
  const fw = [
    [1.9, 0.025, 0.32, 0.12, 2.36, -0.04, m.carbon],
    [1.74, 0.02, 0.18, 0.17, 2.24, -0.28, m.paint],
    [1.56, 0.02, 0.14, 0.22, 2.14, -0.48, m.accent],
  ];
  for (const [w, h, d, y, z, rx, mat] of fw) {
    const el = new THREE.Mesh(aerofoil(w, d * 1.1, h * 2.2, { bow: 0.03 }), mat);
    el.position.set(0, y, z);
    el.rotation.x = rx;
    el.castShadow = true;
    fwg.add(el);
  }
  for (const s of [1, -1]) {
    const end = new THREE.Mesh(plate(0.025, 0.2, 0.44, 0.01), m.carbon);
    end.position.set(s * 0.95, 0.17, 2.28);
    fwg.add(end);
    // small stacked endplate canards
    for (let i = 0; i < 2; i++) {
      const canard = new THREE.Mesh(plate(0.03, 0.02, 0.16, 0.006), m.carbon);
      canard.position.set(s * 0.96, 0.24 + i * 0.05, 2.16 - i * 0.04);
      canard.rotation.x = -0.2;
      fwg.add(canard);
    }
    beamBetween(fwg, new THREE.Vector3(s * 0.05, 0.25, 2.25), new THREE.Vector3(s * 0.12, 0.13, 2.3), 0.012, m.carbon);
  }

  // rear wing: two elements on a central pylon, tall endplates, rain light
  const rwg = new THREE.Group();
  group.add(rwg);
  ctx.detach(rwg, 0.62);
  const rw = new THREE.Mesh(aerofoil(1.0, 0.34, 0.07), m.carbon);
  rw.position.set(0, 0.9, -1.98);
  rw.rotation.x = -0.08;
  rw.castShadow = true;
  rwg.add(rw);
  const flap = new THREE.Mesh(aerofoil(1.0, 0.19, 0.045), m.paint);
  flap.position.set(0, 0.99, -2.12);
  flap.rotation.x = -0.4;
  rwg.add(flap);
  for (const s of [1, -1]) {
    const end = new THREE.Mesh(plate(0.025, 0.44, 0.52, 0.01), m.carbon);
    end.position.set(s * 0.51, 0.82, -2.02);
    end.castShadow = true;
    rwg.add(end);
  }
  const pylon = new THREE.Mesh(plate(0.04, 0.48, 0.1, 0.012), m.carbon);
  pylon.position.set(0, 0.64, -1.86);
  rwg.add(pylon);
  const rain = new THREE.Mesh(plate(0.1, 0.06, 0.03, 0.01), m.tailMat);
  rain.position.set(0, 0.36, -1.84);
  group.add(rain);
  const diffuser = new THREE.Mesh(plate(0.9, 0.16, 0.3, 0.01), m.carbon);
  diffuser.position.set(0, 0.16, -1.8);
  diffuser.rotation.x = -0.3;
  group.add(diffuser);

  // mirrors on slim stalks, T-cam, sidepod louvres, bargeboards, exhaust
  for (const s of [1, -1]) {
    const mg = new THREE.Group();
    group.add(mg);
    ctx.detach(mg, 0.26);
    beamBetween(mg, new THREE.Vector3(s * 0.34, 0.72, 0.3), new THREE.Vector3(s * 0.52, 0.75, 0.27), 0.012, m.carbon);
    const mir = new THREE.Mesh(plate(0.14, 0.065, 0.025, 0.01), m.paint);
    mir.position.set(s * 0.56, 0.76, 0.25);
    mir.rotation.y = s * -0.22;
    mg.add(mir);
    const mirGlass = new THREE.Mesh(plate(0.11, 0.045, 0.01, 0.008), m.rimDark);
    mirGlass.position.set(s * 0.56, 0.76, 0.232);
    mirGlass.rotation.y = s * -0.22;
    mg.add(mirGlass);
  }
  const tcam = new THREE.Mesh(plate(0.12, 0.035, 0.06, 0.012), m.carbon);
  tcam.position.set(0, 1.055, -0.34);
  group.add(tcam);
  for (const s of [1, -1]) {
    // sidepod louvres on top of the pod
    for (let i = 0; i < 4; i++) {
      const lv = new THREE.Mesh(plate(0.2, 0.02, 0.028, 0.008), m.carbon);
      lv.position.set(s * 0.46, 0.585 + i * 0.008, 0.12 - i * 0.085);
      lv.rotation.z = s * 0.32;
      group.add(lv);
    }
    // bargeboard ahead of the sidepod
    const bb = new THREE.Mesh(plate(0.022, 0.19, 0.42, 0.01), m.carbon);
    bb.position.set(s * 0.46, 0.3, 0.82);
    bb.rotation.y = s * 0.16;
    group.add(bb);
    // floor edge winglets
    for (const z of [0.5, -0.7]) {
      const wl = new THREE.Mesh(plate(0.08, 0.02, 0.22, 0.006), m.carbon);
      wl.position.set(s * 0.7, 0.12, z);
      wl.rotation.z = s * -0.25;
      group.add(wl);
    }
    // nose camera pods
    const cam = new THREE.Mesh(plate(0.05, 0.035, 0.09, 0.012), m.accent);
    cam.position.set(s * 0.115, 0.345, 2.02);
    group.add(cam);
  }
  const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.16, 16), m.rimDark);
  ex.rotation.x = Math.PI / 2;
  ex.position.set(0, 0.49, -1.86);
  group.add(ex);
  const exIn = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.17, 14), m.carbon);
  exIn.rotation.x = Math.PI / 2;
  exIn.position.set(0, 0.49, -1.865);
  group.add(exIn);

  // exposed wheels: bigger at the back
  const specs = [
    { x: 0.82, z: 1.62, r: 0.33, w: 0.32, front: true },
    { x: -0.82, z: 1.62, r: 0.33, w: 0.32, front: true },
    { x: 0.78, z: -1.45, r: 0.36, w: 0.4, front: false },
    { x: -0.78, z: -1.45, r: 0.36, w: 0.4, front: false },
  ];
  ctx.wheels = addWheels(ctx, specs, { n: 7, twin: false, w0: 0.04, w1: 0.03, dish: 0.03, r: 0.225 });
  ctx.wheelZ = specs.map((w) => w.z);
  // wishbones from the tub to each hub
  for (const w of specs) {
    const s = Math.sign(w.x);
    const hubX = w.x - s * 0.17;
    const inner = w.front ? 0.16 : 0.2;
    for (const [dz, y] of [[-0.18, w.r + 0.08], [0.18, w.r - 0.1]]) {
      beamBetween(group, new THREE.Vector3(s * inner, y, w.z + dz), new THREE.Vector3(hubX, w.r, w.z), 0.014, m.carbon, 6);
    }
  }

  ctx.eye = new THREE.Vector3(0, 0.9, 0.22);
}

/* ── Livery ──────────────────────────────────────────────── */

/* A strip that follows the shell between two curves, sampled along z.
   edge(z) returns [hitA, hitB] or null to break the strip there. */
function surfaceStrip(ctx, zFrom, zTo, step, edge) {
  const runs = [];
  let cur = [];
  for (let z = zTo; z >= zFrom; z -= step) {
    const e = edge(z);
    if (e) cur.push(e);
    else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);
  for (const run of runs) {
    if (run.length < 2) continue;
    const pos = [];
    const idx = [];
    run.forEach(([a, b], i) => {
      const pa = a.p.clone().addScaledVector(a.n, 0.006);
      const pb = b.p.clone().addScaledVector(b.n, 0.006);
      pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      if (i) {
        const o = (i - 1) * 2;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const stripe = new THREE.Mesh(geo, ctx.m.accent);
    ctx.group.add(stripe);
    ctx.livery.push(stripe);
  }
}

function applyLivery(ctx) {
  const { opts } = ctx;
  ctx.group.updateMatrixWorld(true);
  const nearWheel = (z) => ctx.wheelZ.some((wz) => Math.abs(z - wz) < 0.5);
  const isFormula = ctx.bodyId === 'formula';

  if (opts.livery === 'stripes') {
    const lanes = isFormula ? [[0.025, 0.07]] : [[0.07, 0.2]];
    for (const [xa, xb] of lanes) {
      for (const s of [1, -1]) {
        surfaceStrip(ctx, -2.4, 2.6, 0.05, (z) => {
          const a = hitTop(ctx, s * xa, z);
          const b = hitTop(ctx, s * xb, z);
          // stripes stop at glass and where a part sits higher than the panel
          if (!a || !b || a.glass || b.glass || a.n.y < 0.25 || b.n.y < 0.25) return null;
          return [a, b];
        });
      }
    }
  } else if (opts.livery === 'side') {
    const [ya, yb] = isFormula ? [0.4, 0.46] : [0.5, 0.57];
    for (const s of [1, -1]) {
      surfaceStrip(ctx, -2.4, 2.6, 0.05, (z) => {
        if (!isFormula && nearWheel(z)) return null;
        const a = hitSide(ctx, s, ya, z);
        const b = hitSide(ctx, s, yb, z);
        if (!a || !b || a.glass || b.glass || Math.abs(a.n.x) < 0.4) return null;
        return [a, b];
      });
    }
  }

  const wantNumber = opts.livery === 'number' ;
  if (wantNumber) {
    const mat = new THREE.MeshStandardMaterial({
      map: numberTexture(opts.number, true),
      transparent: true,
      roughness: 0.45,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const disc = new THREE.CircleGeometry(isFormula ? 0.14 : 0.2, 32);
    const spots = isFormula
      ? [hitTop(ctx, 0, 1.85), hitSide(ctx, 1, 0.62, -0.9), hitSide(ctx, -1, 0.62, -0.9)]
      : [hitSide(ctx, 1, 0.6, -0.15), hitSide(ctx, -1, 0.6, -0.15), hitTop(ctx, 0, 1.55)];
    for (const hit of spots) {
      const mesh = stick(ctx, hit, disc, mat, 0.008);
      if (mesh) ctx.livery.push(mesh);
    }
  }
}

/* ── Factory ─────────────────────────────────────────────── */

export const createCar = (...args) => runNow(carSteps(...args));

/* The car in small steps, see steps.js. */
export function* carSteps(paintHex, options = {}) {
  const opts = {
    body: pickId(CAR_BODIES, options.body, 'gt'),
    rim: pickId(RIM_STYLES, options.rim, 'silver'),
    wing: pickId(WING_STYLES, options.wing, 'stock'),
    livery: pickId(LIVERIES, options.livery, 'none'),
    accent: typeof options.accent === 'string' ? options.accent : '#f2f3f5',
    number: String(options.number ?? '38').replace(/[^0-9]/g, '').slice(0, 2) || '38',
  };
  const group = new THREE.Group();
  group.name = 'car';
  const m = makeMaterials(paintHex, opts);
  const paints = [m.paint, m.paintTrim];

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    parent.add(mesh);
    return mesh;
  };

  const detachables = [];
  const ctx = {
    group, m, add, opts, bodyId: opts.body,
    shell: [], glassSet: new Set(), fpHide: [], wheels: [], wheelZ: [], eye: null, steeringWheel: null,
    livery: [],
    detachables,
    detach(obj, threshold) { detachables.push({ obj, threshold }); },
  };

  yield;
  if (opts.body === 'formula') buildFormula(ctx);
  else yield* buildRoadCar(ctx, BODIES[opts.body]);

  if (opts.livery !== 'none') applyLivery(ctx);
  yield;

  /* ── Crash damage: crumpled panels, scuffs, smoke and parts that break off ── */
  const damageGroup = new THREE.Group();
  damageGroup.name = 'damage';
  group.add(damageGroup);
  const debris = new THREE.Group();
  debris.name = 'debris';
  group.add(debris);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const bodyLen = Math.max(1, box.max.z - box.min.z);
  const bodyWid = Math.max(1, box.max.x - box.min.x);
  const bodyHgt = Math.max(0.6, box.max.y - box.min.y);
  const centerX = (box.max.x + box.min.x) / 2;
  const frontZ = box.max.z;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  // every painted shell panel can fold and buckle as damage rises
  const crumpleParts = [];
  for (const mesh of ctx.shell) {
    if (ctx.glassSet.has(mesh)) continue;
    const attr = mesh.geometry.attributes.position;
    if (!attr) continue;
    crumpleParts.push({ mesh, base: new Float32Array(attr.array) });
  }
  // how far a door or quarter caves in at z for a side crush level, before the ripple
  const sideCave = (z, side) => {
    if (side <= 0.3) return 0;
    const len = bodyLen;
    const g1 = Math.exp(-Math.pow((z - (box.max.z - len * 0.34)) / (len * 0.07), 2));
    const g2 = Math.exp(-Math.pow((z - (box.min.z + len * 0.38)) / (len * 0.07), 2));
    return (side - 0.3) * 0.15 * Math.max(g1, g2);
  };
  // z: { front, rear, left, right } crush per zone, 0..1 (+x is the car's left)
  const crumpledAt = { front: -1, rear: -1, left: -1, right: -1 };
  const crumple = (zc) => {
    let moved = false;
    for (const k in crumpledAt) if (Math.abs(zc[k] - crumpledAt[k]) >= 0.01) moved = true;
    if (!moved) return;
    Object.assign(crumpledAt, zc);
    const d = Math.max(zc.front, zc.rear, zc.left, zc.right);
    const zMax = box.max.z;
    const zMin = box.min.z;
    const len = bodyLen;
    const fSpan = len * 0.4;
    const rSpan = len * 0.32;
    const fStart = zMax - fSpan;
    const rStart = zMin + rSpan;
    for (const part of crumpleParts) {
      const attr = part.mesh.geometry.attributes.position;
      const a = attr.array;
      const b = part.base;
      for (let i = 0; i < a.length; i += 3) {
        const x = b[i], y = b[i + 1], z = b[i + 2];
        if (d < 0.02) {
          a[i] = x; a[i + 1] = y; a[i + 2] = z;
          continue;
        }
        const bump = Math.sin(x * 15 + y * 11 + z * 13) * 0.55
          + Math.sin(x * 31 - z * 23 + y * 17) * 0.3
          + Math.sin(z * 9 + x * 7) * 0.15;
        const sgn = Math.sign(x) || 1;
        let dx = 0, dy = 0, dz = 0;
        // nose folds back and buckles outward
        const wf = clamp01((z - fStart) / fSpan);
        if (wf > 0) {
          const amt = (zc.front - 0.03) * wf * wf;
          if (amt > 0) {
            dz -= amt * len * 0.075 * (0.65 + 0.35 * bump);
            dx += sgn * amt * 0.085 * (0.35 + 0.65 * Math.abs(bump)) * (1 - wf * 0.45);
            dy += amt * 0.055 * bump - amt * 0.035 * wf;
          }
        }
        // tail folds in
        const wr = clamp01((rStart - z) / rSpan);
        if (wr > 0) {
          const amt = (zc.rear - 0.06) * wr * wr;
          if (amt > 0) {
            dz += amt * len * 0.05 * (0.65 + 0.35 * bump);
            dx += sgn * amt * 0.06 * (0.35 + 0.65 * Math.abs(bump));
            dy += amt * 0.045 * bump;
          }
        }
        // doors and quarters cave in on the side that took the hits
        const cave = sideCave(z, sgn > 0 ? zc.left : zc.right);
        if (cave > 0.001) {
          dx -= sgn * cave * (0.55 + 0.45 * Math.abs(bump));
          dy += cave * 0.05 * bump;
        }
        a[i] = x + dx; a[i + 1] = y + dy; a[i + 2] = z + dz;
      }
      attr.needsUpdate = true;
      part.mesh.geometry.computeVertexNormals();
      part.mesh.geometry.computeBoundingSphere();
    }
  };

  // scuffs and painted scrapes that appear as the damage level climbs
  const dentMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    roughness: 0.85,
    metalness: 0.25,
    transparent: true,
    opacity: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const scratchMat = new THREE.MeshStandardMaterial({
    color: 0x8b8f93,
    roughness: 0.45,
    metalness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const dents = [];
  // side: 1 or -1 for a patch on a flank (it follows that side's crush and cave-in)
  const addPatch = (geo, mat, x, y, z, threshold, side = 0, rot = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rot;
    mesh.visible = false;
    damageGroup.add(mesh);
    dents.push({ mesh, threshold, side, baseX: x });
  };
  // flank patches sit on the panel itself, not at the overall width (wheels and mirrors),
  // turned to follow the panel as it curves in toward the nose and tail
  const flank = (side, y, z, out) => {
    const h = levelSide(ctx, side, y, z);
    if (!h || h.glass) return { x: centerX + side * (bodyWid / 2 - 0.1), rot: 0 };
    return { x: h.p.x + h.n.x * out, rot: Math.atan2(-h.n.z, h.n.x) };
  };
  for (const side of [1, -1]) {
    for (const [frac, t, hgt] of [[0.2, 0.18, 0.16], [0.45, 0.48, 0.24], [0.66, 0.76, 0.3]]) {
      const y = box.min.y + bodyHgt * 0.46;
      const z = frontZ - bodyLen * frac;
      const f = flank(side, y, z, 0.004);
      addPatch(
        new THREE.BoxGeometry(0.03, bodyHgt * hgt, bodyLen * 0.13),
        dentMat, f.x, y, z, t, side, f.rot,
      );
    }
    const sy = box.min.y + bodyHgt * 0.6;
    // just behind the front arch, clear of the nose as it folds back
    const sz = frontZ - bodyLen * 0.27;
    const sf = flank(side, sy, sz, 0.002);
    addPatch(
      new THREE.BoxGeometry(0.035, bodyHgt * 0.09, bodyLen * 0.1),
      scratchMat, sf.x, sy, sz, side > 0 ? 0.26 : 0.5, side, sf.rot,
    );
    addPatch(
      new THREE.BoxGeometry(0.02, 0.03, bodyLen * 0.12),
      scratchMat, centerX + side * (bodyWid * 0.24), box.max.y - bodyHgt * 0.045,
      frontZ - bodyLen * 0.14, side > 0 ? 0.4 : 0.62,
    );
  }

  yield;
  // bonnet smoke that rises and fades; shown once the damage is heavy
  const smoke = new THREE.Group();
  const smokeMat = new THREE.SpriteMaterial({ color: 0x4a4d52, map: smokeTexture(), transparent: true, opacity: 0.4, depthWrite: false });
  const smokePuffs = [];
  const smokeX = centerX;
  const rayDown = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const topY = (x, z) => {
    rayDown.set(new THREE.Vector3(x, box.max.y + 3, z), down);
    const hits = ctx.shell.length ? rayDown.intersectObjects(ctx.shell, false) : [];
    return hits.length ? hits[0].point.y : box.min.y + bodyHgt * 0.32;
  };
  const smokeY = topY(centerX, frontZ - bodyLen * 0.22) + 0.12;
  const smokeZ = frontZ - bodyLen * 0.22;
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Sprite(smokeMat.clone());
    puff.material.rotation = i * 1.7;
    puff.visible = false;
    smokePuffs.push({ mesh: puff, baseX: (i % 2 ? 1 : -1) * 0.18 * (0.5 + (i % 3) * 0.4), phase: i / 6 });
    smoke.add(puff);
  }
  smoke.visible = false;
  damageGroup.add(smoke);

  // parts that can break off in a crash and tumble across the road; each belongs to the
  // zone it sits in, so a rear hit takes the wing and a side swipe takes the mirror
  const _pb = new THREE.Box3();
  const _pc = new THREE.Vector3();
  const zoneOf = (obj) => {
    _pb.setFromObject(obj);
    if (_pb.isEmpty()) return 'any';
    _pb.getCenter(_pc);
    if (_pc.z > box.max.z - bodyLen * 0.3) return 'front';
    if (_pc.z < box.min.z + bodyLen * 0.3) return 'rear';
    if (Math.abs(_pc.x - centerX) > 0.3) return _pc.x > centerX ? 'left' : 'right';
    return 'any';
  };
  const parts = (ctx.detachables || []).map(({ obj, threshold }) => ({
    obj, threshold, zone: zoneOf(obj), detached: false, resting: false,
    home: obj.parent, homePos: obj.position.clone(), homeQuat: obj.quaternion.clone(),
    wpos: new THREE.Vector3(), wquat: new THREE.Quaternion(),
    vel: new THREE.Vector3(), ang: new THREE.Vector3(),
  }));
  const _fwd = new THREE.Vector3();
  const _wq = new THREE.Quaternion();
  const _invQ = new THREE.Quaternion();
  const _dq = new THREE.Quaternion();
  const _axis = new THREE.Vector3();
  const _lv = new THREE.Vector3();
  const _invM = new THREE.Matrix4();

  function breakOff(part) {
    if (part.detached) return;
    group.updateMatrixWorld(true);
    part.obj.getWorldPosition(part.wpos);
    part.obj.getWorldQuaternion(part.wquat);
    group.getWorldQuaternion(_wq);
    _fwd.set(0, 0, 1).applyQuaternion(_wq);
    const sp = Math.max(0, state.speed);
    part.vel.copy(_fwd).multiplyScalar(sp * 0.78 + 1.2);
    part.vel.y += 2.4 + Math.random() * 1.2;
    part.vel.x += (Math.random() - 0.5) * 3.2;
    part.vel.z += (Math.random() - 0.5) * 3.2;
    part.ang.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9);
    part.resting = false;
    part.detached = true;
    debris.add(part.obj);
  }

  function restoreParts() {
    for (const part of parts) {
      if (!part.detached) continue;
      part.home.add(part.obj);
      part.obj.position.copy(part.homePos);
      part.obj.quaternion.copy(part.homeQuat);
      part.obj.visible = true;
      part.detached = false;
      part.resting = false;
    }
  }

  const wheels = ctx.wheels;
  const { headMat, drlMat, tailMat } = m;
  const state = { spin: 0, brake: false, night: false, lights: false, damage: 0, smokeTime: 0, speed: 0 };

  function update(dt, speed, steer) {
    state.speed = speed;
    for (const w of wheels) {
      w.spin.rotation.x += (speed * dt) / w.r;
      // a bent wheel sits cambered and toed out, and wobbles as it turns
      w.pivot.rotation.y = (w.front ? steer * 0.34 : 0) + w.toe;
      w.pivot.rotation.z = w.camber + (w.bend ? Math.sin(w.spin.rotation.x) * w.bend * 0.05 : 0);
    }
    if (ctx.steeringWheel) ctx.steeringWheel.rotation.z = -steer * 1.35;
    tailMat.emissiveIntensity = state.brake ? 4.2 : (state.night || state.lights ? 2.0 : 0.9);
    state.spin += speed * dt;
    if (smoke.visible) {
      state.smokeTime += dt;
      for (const p of smokePuffs) {
        const k = (state.smokeTime * 0.9 + p.phase) % 1;
        p.mesh.visible = true;
        p.mesh.position.set(
          smokeX + p.baseX + Math.sin(k * 6 + p.phase * 9) * 0.22,
          smokeY + k * 1.7,
          smokeZ - k * 0.8,
        );
        const sc = 0.5 + k * 1.7;
        p.mesh.scale.setScalar(sc);
        p.mesh.material.opacity = 0.6 * Math.min(1, k * 6) * (1 - k) * Math.min(1, state.damage * 1.6);
      }
    }
    // broken parts fall, bounce and stay where they land on the road
    let anyDebris = false;
    for (const part of parts) if (part.detached) { anyDebris = true; break; }
    if (anyDebris) {
      group.updateMatrixWorld(true);
      _invM.copy(group.matrixWorld).invert();
      group.getWorldQuaternion(_wq);
      _invQ.copy(_wq).invert();
      const ground = group.position.y + 0.07;
      for (const part of parts) {
        if (!part.detached) continue;
        if (!part.resting) {
          part.vel.y -= 16 * dt;
          part.wpos.addScaledVector(part.vel, dt);
          const spin = part.ang.length();
          if (spin > 0.001) {
            _axis.copy(part.ang).divideScalar(spin);
            _dq.setFromAxisAngle(_axis, spin * dt);
            part.wquat.premultiply(_dq);
          }
          if (part.wpos.y <= ground) {
            part.wpos.y = ground;
            if (part.vel.y < -1.2) {
              part.vel.y = -part.vel.y * 0.34;
              part.vel.x *= 0.74;
              part.vel.z *= 0.74;
              part.ang.multiplyScalar(0.6);
            } else {
              part.vel.set(0, 0, 0);
              part.ang.set(0, 0, 0);
              part.resting = true;
            }
          }
        }
        _lv.copy(part.wpos).applyMatrix4(_invM);
        part.obj.position.copy(_lv);
        part.obj.quaternion.copy(_invQ).multiply(part.wquat);
      }
    }
  }

  /* level: overall 0..1. zones: optional { front, rear, fl, fr, rl, rr } from the physics;
     without it (rivals) the damage spreads evenly over the car. */
  function setDamage(level, zones = null) {
    const d = Math.max(0, Math.min(1, Number(level) || 0));
    state.damage = d;
    // nearly every frame brings the same damage as the frame before
    const mark = zones ? `${d}|${zones.front}|${zones.rear}|${zones.fl}|${zones.fr}|${zones.rl}|${zones.rr}` : `${d}`;
    if (mark === state.damageMark) return;
    state.damageMark = mark;
    const zv = (k) => (zones && d > 0.001 ? Math.max(0, Math.min(1, Number(zones[k]) || 0)) : 0);
    const fl = zv('fl'), fr = zv('fr'), rl = zv('rl'), rr = zv('rr');
    const z = zones && d > 0.001
      ? {
        front: Math.max(zv('front'), 0.5 * Math.max(fl, fr)),
        rear: Math.max(zv('rear'), 0.5 * Math.max(rl, rr)),
        left: Math.max(fl, rl),
        right: Math.max(fr, rr),
      }
      : { front: d, rear: d, left: d, right: d };
    crumple(z);
    for (const w of wheels) {
      const v = zones ? (w.front ? (w.x > 0 ? fl : fr) : (w.x > 0 ? rl : rr)) : Math.max(0, d - 0.5) * 0.6;
      const side = w.x > 0 ? 1 : -1;
      w.camber = side * v * 0.26;
      w.toe = side * v * (w.front ? 0.2 : -0.12);
      w.bend = v;
      w.pivot.position.y = w.baseY - v * 0.06;
    }
    if (d <= 0.001) restoreParts();
    const zoneLevel = (zone) => (zone === 'any' ? d : z[zone]);
    for (const part of parts) {
      if (part.detached) continue;
      const hit = zones ? zoneLevel(part.zone) >= part.threshold || d >= part.threshold + 0.3 : d >= part.threshold;
      if (hit) breakOff(part);
    }
    for (const dent of dents) {
      const crush = dent.side ? (dent.side > 0 ? z.left : z.right) : d;
      dent.mesh.visible = dent.threshold <= crush + 1e-4 && d > 0.001;
      if (dent.side) dent.mesh.position.x = dent.baseX - dent.side * sideCave(dent.mesh.position.z, crush) * 0.8;
    }
    // a crushed nose cooks the radiator
    smoke.visible = zones ? z.front > 0.38 || d > 0.6 : d > 0.42;
    if (!smoke.visible) for (const p of smokePuffs) p.mesh.visible = false;
    for (const p of paints) {
      p.roughness = 0.34 + d * 0.4;
      p.clearcoatRoughness = 0.03 + d * 0.5;
    }
    damageGroup.visible = d > 0.001;
  }

  yield;
  /* ── Headlights: brighter lamps, beams and a lit patch of road; real lights on request ── */
  // lamp positions come from the headlight meshes while the car still sits at the origin
  const lamps = [1, -1].map((s) => {
    const sum = new THREE.Vector3();
    let n = 0;
    group.traverse((o) => {
      if (!o.isMesh || o.material !== headMat) return;
      const p = o.getWorldPosition(new THREE.Vector3());
      if (Math.sign(p.x - centerX) !== s) return;
      sum.add(p);
      n++;
    });
    return n ? sum.divideScalar(n) : new THREE.Vector3(centerX + s * bodyWid * 0.32, box.min.y + bodyHgt * 0.4, frontZ - 0.1);
  });
  const beams = new THREE.Group();
  beams.name = 'headlights';
  beams.visible = false;
  group.add(beams);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xfff0d2, map: beamPoolTexture(), transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 21), glowMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(centerX, 0.05, frontZ + 10.2);
  pool.renderOrder = 1;
  beams.add(pool);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff3dc, alphaMap: beamFadeTexture(), transparent: true, opacity: 0.1,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  // one wide cone from the nose centre so both lamps read as a single joined beam
  const coneLen = 12;
  const coneGeo = new THREE.ConeGeometry(1.9, coneLen, 24, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, coneLen / 2);
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.set(centerX, (lamps[0].y + lamps[1].y) / 2, frontZ - 0.05);
  cone.rotation.x = 0.055;
  beams.add(cone);
  const spots = [];
  const applyLamps = () => {
    const on = state.lights;
    beams.visible = on;
    headMat.emissiveIntensity = on ? (state.night ? 7 : 5) : (state.night ? 4.6 : 2.8);
    drlMat.emissiveIntensity = state.night ? 3.4 : 2.2;
    if (!state.brake) tailMat.emissiveIntensity = on || state.night ? 2.0 : 0.9;
    glowMat.opacity = state.night ? 0.42 : 0.24;
    coneMat.opacity = state.night ? 0.03 : 0.015;
    for (const sp of spots) sp.intensity = on ? (state.night ? 105 : 50) : 0;
  };

  yield;
  /* ── Fewer draw calls: join fixed parts, and drop what nobody sees from far away ── */
  const keep = new Set([
    ...ctx.shell, ...ctx.fpHide, ...ctx.livery, ...(ctx.roadCockpit?.hide || []), ...(ctx.mirrorPanes || []).map((p) => p.mesh),
  ]);
  for (const g of [damageGroup, debris, beams]) g.traverse((o) => keep.add(o));
  for (const { obj } of detachables) keep.add(obj);
  // the shell, the tyres and parts that can break off make the whole shadow outline
  const outline = new Set(ctx.shell);
  for (const { obj } of detachables) obj.traverse((o) => outline.add(o));
  for (const w of wheels) w.pivot.traverse((o) => outline.add(o));
  if (opts.body !== 'formula') group.traverse((o) => { if (o.isMesh && !outline.has(o)) o.castShadow = false; });
  joinParts(group, keep);
  // brakes and tyre letters
  const wheelDetail = [];
  for (const w of wheels) {
    w.pivot.traverse((o) => { if (o.isMesh && (o.parent === w.pivot || o.material.transparent)) wheelDetail.push(o); });
  }
  // badges, plates and thin trims laid on the skin
  const bodyDetail = group.children.filter((o) => o.isMesh && !keep.has(o) && !o.castShadow
    && !o.material.transparent && (o.material.polygonOffset || o.material.map) && o.material.emissive?.getHex() === 0);
  let detail = 2;

  /* ── In-car cockpit, built the first time the cockpit camera is used ── */
  let cockpit = null;

  return {
    group,
    wheels,
    update,
    bodyId: opts.body,
    eye: ctx.eye,
    spec: (CAR_BODIES.find((b) => b.id === opts.body) || CAR_BODIES[0]).spec,
    setBrake(on) { state.brake = on; },
    // on a car far down the road, brakes and tyre letters are smaller than a pixel; farther still, so are the trims
    setDistance(d) {
      const want = d < 45 ? 2 : d < 150 ? 1 : 0;
      if (want === detail) return;
      detail = want;
      for (const o of wheelDetail) o.visible = want > 1;
      for (const o of bodyDetail) o.visible = want > 0;
    },
    setDamage,
    setPaint(hex) { for (const p of paints) p.color.set(hex); },
    // from the hood camera the nose lamps (and the formula's helmet and halo) clutter the view
    setFirstPerson(on) { for (const mesh of ctx.fpHide) mesh.visible = !on; },
    setNight(on) {
      state.night = !!on;
      applyLamps();
    },
    setHeadlights(on) {
      state.lights = !!on;
      applyLamps();
    },
    // real spot light that lights the road; only worth it on the player's car.
    // One wide, soft lamp aimed just ahead of the nose merges both beams into one patch.
    addLampLights() {
      if (spots.length) return;
      const p = new THREE.Vector3(centerX, (lamps[0].y + lamps[1].y) / 2, frontZ + 0.05);
      const sp = new THREE.SpotLight(0xfff1d8, 0, 90, 0.62, 0.9, 1.35);
      sp.position.copy(p);
      sp.target.position.set(centerX, 0, p.z + 26);
      group.add(sp, sp.target);
      spots.push(sp);
      applyLamps();
    },
    // returns the cockpit eye (car space) or null when switched off
    setCockpit(on) {
      if (on && !cockpit) cockpit = buildCockpit(ctx);
      if (cockpit) cockpit.root.visible = !!on;
      if (!on && cockpit?.mirror) cockpit.mirror.hide();
      if (ctx.roadCockpit) for (const m of ctx.roadCockpit.hide) m.visible = !on;
      // paint stripes and numbers sit on hidden shell panels: keep them out of the cabin
      for (const m of ctx.livery || []) m.visible = !on;
      return on && cockpit ? cockpit.eye : null;
    },
    get cockpitShown() { return !!cockpit?.root.visible; },
    /* Build the cockpit before the camera needs it. Returns its root the first time only. */
    prepareCockpit() {
      if (cockpit) return null;
      cockpit = buildCockpit(ctx);
      cockpit.root.visible = false;
      return cockpit.root;
    },
    // draws the view behind the car into the cockpit mirrors; every: 0 off, n = once per n frames
    renderMirrors(renderer, scene, every) {
      if (cockpit && cockpit.root.visible && cockpit.mirror) cockpit.mirror.render(renderer, scene, every);
    },
    updateCockpit(info) { if (cockpit && cockpit.root.visible) cockpit.update(info); },
  };
}

/* Soft light pool for the road ahead: one long, wide patch that fades out smoothly. */
/* One soft, lumpy puff, shared by every car. */
let smokeTex = null;
function smokeTexture() {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4;
    const r = Math.sqrt(i / 26) * 34;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    const size = 28 - r * 0.25;
    const f = g.createRadialGradient(x, y, 0, x, y, size);
    f.addColorStop(0, 'rgba(255,255,255,0.2)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
  }
  smokeTex = new THREE.CanvasTexture(c);
  return smokeTex;
}

// every car shares these two pictures
let poolTex = null;
let fadeTex = null;

function beamPoolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  // canvas top is the end nearest the car. The light fans out from the nose, is strongest
  // a few metres ahead, and reaches zero before every edge of the sheet.
  const img = g.createImageData(128, 256);
  const ease = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    const along = ease(v / 0.2) * ease((1 - v) / 0.8) * 0.95;
    const width = 0.17 + v * 0.2;
    for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5);
      const across = Math.exp(-((u / width) ** 2) * 1.6) * ease((0.5 - u) / 0.14);
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * along * across);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  poolTex = tex;
  return tex;
}

/* Fades a beam cone out along its length (alpha maps read the green channel). */
function beamFadeTexture() {
  if (fadeTex) return fadeTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.25, '#888');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  fadeTex = new THREE.CanvasTexture(c);
  return fadeTex;
}
