import * as THREE from 'three';
import { shared } from './steps.js';
import {
  natureTextures, cutout, landMaterial, foliageMaterial, card, cards, toGeo, V, farGeometry, plant, plots, buildWater,
} from './nature.js';
import {
  forestSteps, Planting, archTree, tallPine, treeOf, limb, boulder, boulders, undergrowth, streamMaterial, green, spin, fbm,
} from './forest.js';

/* ── What grows along the other circuits ──
   The same kit as the forest (real shade, water, stones, layers of plants), put together in
   another way for each place: a park with avenues and a brook, a Florida infield with palms and
   a lake, and an alpine pass with waterfalls and golden larches. */

const rnd = Math.random;
const TAU = Math.PI * 2;
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const woods = { cast: true, receive: true };
const flat = { cast: false, receive: false };

const newPlanting = (track) => {
  const group = new THREE.Group();
  group.name = 'roadside';
  track.group.add(group);
  return track.planting = new Planting(group);
};

const quad = (group, pos, uv, idx, mat) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
};

/* Trees in the three levels of the forest. */
function grove(land, list, g, wood, leaf, picture, tint, size = 72) {
  for (const plot of plots(list, size)) {
    land.levels(plot, null, [[g.trunk, wood, 34, woods], [g.slim, wood, 130, woods]]);
    land.levels(plot, tint, [[g.leaves, leaf, 34, woods], [g.few, leaf, 130, woods], [picture[0], picture[1], Infinity, flat]]);
  }
}

const paperOf = (t) => foliageMaterial(t.far, { sway: 0.002, alphaTest: 0.4, through: 0.3, size: [512, 256] });
const pictureOf = (kind, x, y, mat) => [farGeometry(kind).scale(x, y, x), mat];

/* ── Park ────────────────────────────────────────────────── */

const flowerSteps = shared(function* flowers() {
  yield;
  // a tuft of meadow flowers: poppies, daisies and cornflowers over thin stems
  return cutout(256, 128, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 60; i++) {
      const x = w * (0.05 + rnd() * 0.9);
      const top = h * (0.08 + rnd() * 0.55);
      const lean = (rnd() - 0.5) * 18;
      const v = 0.7 + rnd() * 0.4;
      g.strokeStyle = rgb(82 * v, 104 * v, 48 * v);
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x, h);
      g.quadraticCurveTo(x, h * 0.6, x + lean, top);
      g.stroke();
      if (i % 3 === 0) continue;
      const [c, eye] = [['#c8341f', '#2a1510'], ['#efece0', '#d9a52c'], ['#4f6fc4', '#2b3a80'], ['#e6b63a', '#8a5a14']][(rnd() * 4) | 0];
      const r = 4.5 + rnd() * 3.5;
      g.fillStyle = c;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        g.beginPath();
        g.ellipse(x + lean + Math.cos(a) * r * 0.6, top + Math.sin(a) * r * 0.5, r * 0.62, r * 0.5, a, 0, TAU);
        g.fill();
      }
      g.fillStyle = eye;
      g.beginPath();
      g.arc(x + lean, top, r * 0.34, 0, TAU);
      g.fill();
    }
  });
});

const BROOK = [37.5, 43];  // metres from the centre line

/* Where the brook runs: on open, level land outside the circuit. Keeps its place free. */
export function planBrook(track) {
  const side = -track.pitSide;
  const reach = track.computeSafeReach(side, 46, 30);
  const n = track.count;
  const fits = Array.from(reach, (r, i) => track.limit + r > BROOK[1] + 6 && track.room[side][i] > BROOK[1] * 2 + 16);
  const win = Math.round(16 / track.spacing);
  const run = fits.map((_, i) => { for (let o = -win; o <= win; o++) if (!fits[(i + o + n) % n]) return false; return true; });
  for (let i = 0; i < n; i += Math.max(1, Math.round(14 / track.spacing))) {
    if (run[i]) track.footprints.push({ a: track.samples[i], side, half: 10, near: BROOK[0] - 2, far: BROOK[1] + 3, brook: true });
  }
  return { side, run };
}

export function* growPark(track, brook) {
  const t = yield* forestSteps();
  const flower = yield* flowerSteps();
  const nt = natureTextures();
  const land = newPlanting(track);
  const S = track.samples;
  const n = track.count;
  const lim = track.limit;
  const at = (i, side, lat, along = 0) => {
    const s = S[i];
    return { x: s.p.x + s.r.x * lat * side + s.t.x * along, y: track.vergeY(i, side, lat), z: s.p.z + s.r.z * lat * side + s.t.z * along };
  };
  const free = (p, pad, dist) => !track.inFootprint(p.x, p.z, pad) && track.trackDist(p.x, p.z, 3) > dist;

  // avenues: old trees close to the wall, on parts of the lap only
  const avenue = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const far = Math.min(i, n - i) * track.spacing;
    avenue[i] = far > 90 && fbm(Math.cos(a) * 2.2 + 7, Math.sin(a) * 2.2 + 3) > -0.06 ? 1 : 0;
  }
  const trees = [[], []];
  const shrubs = [];
  const ferns = [];
  const stones = [[], [], []];
  const flowers = [];
  for (const side of [1, -1]) {
    for (let i = side > 0 ? 0 : 3; i < n; i += Math.max(1, Math.round((8.5 + rnd() * 4) / track.spacing))) {
      if (!avenue[i] || (side === track.pitSide && track.pitExtra(i) > 0)) continue;
      const p = at(i, side, lim + 2.6 + rnd() * 1.6);
      if (!free(p, 3, lim + 1.8)) continue;
      const r = S[i].r;
      trees[rnd() < 0.5 ? 0 : 1].push({ ...p, y: p.y - 0.1, rot: Math.atan2(r.z * side, -r.x * side) + (rnd() - 0.5) * 0.7, scale: 0.82 + rnd() * 0.3, wide: 0.95 + rnd() * 0.15 });
      for (let k = 0; k < 3; k++) {
        const q = at(i, side, lim + 1.3 + rnd() * 6, (rnd() - 0.5) * 9);
        if (!free(q, 1, lim + 1)) continue;
        if (k) ferns.push({ ...q, scale: 0.8 + rnd() * 0.7 });
        else shrubs.push({ ...q, scale: 0.7 + rnd() * 0.7 });
      }
      if (rnd() < 0.3) {
        const q = at(i, side, lim + 2.4 + rnd() * 5, (rnd() - 0.5) * 6);
        if (free(q, 1, lim + 1.8)) stones[(rnd() * 3) | 0].push({ ...q, scale: 0.35 + rnd() * 0.7, tilt: rnd() - 0.5 });
      }
    }
    yield;
    // meadow flowers in drifts
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < track.spacing * 2.4; k++) {
        const lat = lim + 1 + rnd() * rnd() * 30;
        const p = at(i, side, lat, (rnd() - 0.5) * track.spacing);
        if (fbm(p.x * 0.045 + 90, p.z * 0.045) < 0.14 || !free(p, 1, Math.min(lat - 2, lim + 0.6))) continue;
        flowers.push({ ...p, scale: 0.42 + rnd() * 0.3 });
      }
    }
    yield;
  }

  // the brook: a narrow stream with reeds and stones, level with the meadow
  {
    const pos = [];
    const uv = [];
    const idx = [];
    const { side, run } = brook;
    const swing = (q) => fbm(q * track.spacing * 0.03, 8) * 1.3;
    let arc = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (!run[i] || !run[j]) continue;
      const base = pos.length / 3;
      for (const [q, a] of [[i, arc], [j, arc + track.spacing]]) {
        for (const e of [0, 0.5, 1]) {
          const lat = BROOK[0] + (BROOK[1] - BROOK[0]) * e + swing(q);
          const s = S[q];
          pos.push(s.p.x + s.r.x * lat * side, 0.1, s.p.z + s.r.z * lat * side);
          uv.push(e * (BROOK[1] - BROOK[0]), a);
        }
      }
      for (const o of [base, base + 1]) {
        if (side > 0) idx.push(o, o + 3, o + 1, o + 1, o + 3, o + 4);
        else idx.push(o, o + 1, o + 3, o + 1, o + 4, o + 3);
      }
      arc += track.spacing;
      for (const edge of [BROOK[0], BROOK[1]]) {
        for (let k = 0; k < 2; k++) {
          const lat = edge + swing(i) + (rnd() - 0.5) * 0.9;
          const p = at(i, side, lat, (rnd() - 0.5) * track.spacing);
          const q = rnd();
          if (q < 0.5) stones[(rnd() * 3) | 0].push({ ...p, y: 0.02, scale: 0.3 + rnd() * rnd() * 0.9, tilt: rnd() - 0.5 });
          else if (q < 0.86) ferns.push({ ...p, y: 0, scale: 1 + rnd() * 0.7 });
          else shrubs.push({ ...p, y: 0, scale: 0.6 + rnd() * 0.8 });
        }
      }
    }
    if (pos.length) quad(land.group, pos, uv, idx, streamMaterial());
  }
  yield;

  const bark = new THREE.MeshLambertMaterial({ map: nt.bark, color: 0xe6e0cc });
  const leaf = foliageMaterial(nt.leaf, { sway: 0.01, alphaTest: 0.42, through: 0.7, snowTop: 0.6 });
  const paper = paperOf(nt);
  for (const [k, list] of trees.entries()) {
    yield;
    // fresh green, with an early golden tree here and there
    const fresh = green(0.95, 1.35, 0.35);
    grove(land, list, archTree([5.4, 6.8][k], 1), bark, leaf, pictureOf(2, 1.7, 1.85, paper),
      (c) => (rnd() < 0.12 ? c.setRGB(1.75, 1.15, 0.5) : fresh(c)));
  }
  const beds = undergrowth(land, t.fern);
  for (const plot of plots(ferns.map(spin), 60)) beds.ferns(plot);
  for (const plot of plots(shrubs.map(spin), 90)) beds.bushes(plot, green(0.8, 1.3, 0.3));
  const stoneMat = landMaterial({ litter: t.litter, rockiness: 0.8 });
  for (let k = 0; k < 3; k++) {
    yield;
    boulders(land, boulder(k + 1), stoneMat, stones[k].map(spin));
  }
  const l = cards();
  for (let k = 0; k < 2; k++) {
    const a = (k / 2) * Math.PI + 0.4;
    card(l, V(0, -0.03, 0), V(0, 1, 0), V(Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9), () => V(0, 1, 0));
  }
  const tuft = toGeo(l);
  const flowerMat = foliageMaterial(flower, { sway: 0.07, alphaTest: 0.38, through: 0.5, size: [256, 128], snowTop: 0.9 });
  for (const plot of plots(flowers.map(spin), 48)) land.add(plant(tuft, flowerMat, plot, { receive: true, cull: true }), 0, 70);

  // a weathered paddock fence out in the meadow
  yield;
  const wood = new THREE.MeshStandardMaterial({ map: t.wood, color: 0xcfcac0, roughness: 0.9 });
  const spots = [];
  const step = Math.max(1, Math.round(3 / track.spacing));
  for (const side of [1, -1]) {
    const reach = track.computeSafeReach(side, 30, 30);
    for (let i = 0; i < n; i += step) {
      const j = (i + step) % n;
      const lat = track.halfWidth + 21;
      if (lim + reach[i] < lat + 2 || lim + reach[j] < lat + 2 || j < i) continue;
      const a = at(i, side, lat);
      const b = at(j, side, lat);
      if (!free(a, 1.5, lat - 1.5) || !free(b, 1.5, lat - 1.5)) continue;
      spots.push({ a, b, x: a.x, z: a.z });
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const d = new THREE.Object3D();
  for (const plot of plots(spots, 90)) {
    const mesh = new THREE.InstancedMesh(box, wood, plot.length * 4);
    plot.forEach(({ a, b }, i) => {
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const across = Math.hypot(b.x - a.x, b.z - a.z);
      const pitch = -Math.atan2(b.y - a.y, across);
      d.rotation.set(0, yaw, 0, 'YXZ');
      d.position.set(a.x, a.y + 0.5, a.z);
      d.scale.set(0.14, 1.3, 0.14);
      d.updateMatrix();
      mesh.setMatrixAt(i * 4, d.matrix);
      for (const [k, h] of [0.35, 0.68, 1].entries()) {
        d.rotation.set(pitch, yaw, (rnd() - 0.5) * 0.06, 'YXZ');
        d.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + h, (a.z + b.z) / 2);
        d.scale.set(0.05, 0.13, Math.hypot(across, b.y - a.y) + 0.1);
        d.updateMatrix();
        mesh.setMatrixAt(i * 4 + k + 1, d.matrix);
      }
    });
    mesh.castShadow = mesh.receiveShadow = true;
    land.add(mesh, 0, 190, true);
  }
}

/* ── Florida infield ─────────────────────────────────────── */

const palmSteps = shared(function* palm() {
  yield;
  // a feather frond: long thin leaflets off a pale rib
  return cutout(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const f = i / 45;
      const y = h * (0.97 - f * 0.92);
      const len = w * 0.48 * Math.pow(Math.sin(Math.PI * (0.12 + f * 0.84)), 0.6) + 2;
      for (const s of [-1, 1]) {
        const v = 0.66 + f * 0.25 + rnd() * 0.3;
        g.strokeStyle = rgb(84 * v, 112 * v, 48 * v);
        g.lineWidth = 3.4 - f * 1.2;
        g.beginPath();
        g.moveTo(w / 2, y);
        g.quadraticCurveTo(w / 2 + s * len * 0.6, y - len * 0.34, w / 2 + s * len, y - len * (0.3 + rnd() * 0.2));
        g.stroke();
      }
    }
    g.strokeStyle = '#a39a58';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(w / 2, h);
    g.lineTo(w / 2, h * 0.04);
    g.stroke();
  });
});

/* A palm about 11 m tall: a slim curved trunk and a fountain of fronds. */
function palmTree() {
  const H = 9.4;
  const lean = (f) => V(1.5 * f * f, -0.6 + f * (H + 0.6), 0.3 * f);
  const limbs = [];
  for (let k = 0; k < 5; k++) limbs.push(limb(lean(k / 5), lean((k + 1) / 5 + 0.01), 0.27 - k * 0.022, 0.25 - k * 0.022, 8));
  const l = cards();
  const top = lean(1);
  const norm = (p) => V(p.x - top.x, 1.6, p.z - top.z).normalize();
  const strip = (dir, side, len, rise, drop) => {
    const at = (f) => top.clone().addScaledVector(dir, len * f).add(V(0, len * (rise * f - drop * f * f), 0));
    // three cards, each with its own third of the picture
    for (let k = 0; k < 3; k++) {
      const a = at(k / 3);
      card(l, a, at((k + 1) / 3).sub(a), side.clone().multiplyScalar(1.25), norm, [0, k / 3, 1, (k + 1) / 3]);
    }
  };
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996;
    const old = i / 18; // young fronds stand up, old ones hang
    strip(V(Math.cos(a), 0, Math.sin(a)), V(-Math.sin(a), 0, Math.cos(a)), 2.9 + rnd() * 0.7, 1.05 - old * 1.1, 0.75 + old * 0.35);
  }
  const g = treeOf(limbs, l, 1);
  return { trunk: g.trunk, slim: g.slim, leaves: g.leaves };
}

/* The biggest free place inside the circuit, for the lake. */
function lakeSpot(track) {
  const S = track.samples;
  const n = track.count;
  const inside = (x, z) => {
    let c = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = S[i].p;
      const b = S[j].p;
      if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
    }
    return c;
  };
  const { centre, radius } = track.area;
  let best = null;
  for (let a = -12; a <= 12; a++) {
    for (let b = -12; b <= 12; b++) {
      const x = centre.x + (a / 12) * radius;
      const z = centre.z + (b / 12) * radius;
      if (!inside(x, z)) continue;
      let r = Math.min(44, track.trackDist(x, z, 3) - track.halfWidth - 36);
      while (r >= 12) {
        let ok = true;
        for (let k = 0; k < 16 && ok; k++) ok = !track.inFootprint(x + Math.cos((k / 16) * TAU) * r * 1.25, z + Math.sin((k / 16) * TAU) * r * 1.25, 4);
        if (ok) break;
        r -= 4;
      }
      if (r >= 12 && (!best || r > best.r + 0.5)) best = { x, z, r };
    }
  }
  return best;
}

export function* growInfield(track) {
  const t = yield* forestSteps();
  const frond = yield* palmSteps();
  const nt = natureTextures();
  const land = newPlanting(track);
  const S = track.samples;
  const n = track.count;
  const side = track.insideSide;
  const lim = track.limit;
  const palms = [];
  const low = [];    // saw palmetto
  const hedge = [];
  const rocks = [[], [], []];
  const free = (x, z, pad, dist) => !track.inFootprint(x, z, pad) && track.trackDist(x, z, 3) > dist;

  const lake = lakeSpot(track);
  if (lake) {
    // a wavy shore
    const shore = (a) => lake.r * (1 + 0.12 * Math.sin(a * 2 + 1) + 0.07 * Math.sin(a * 3 + 2.2) + 0.03 * Math.sin(a * 7));
    const ring = (k, y, mat) => {
      const pos = [lake.x, y, lake.z];
      const uv = [0, 0];
      const idx = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * TAU;
        pos.push(lake.x + Math.cos(a) * shore(a) * k, y, lake.z + Math.sin(a) * shore(a) * k);
        uv.push(0, 0);
        if (i < 72) idx.push(0, i + 2, i + 1);
      }
      return quad(land.group, pos, uv, idx, mat);
    };
    ring(1.07, 0.05, new THREE.MeshStandardMaterial({ color: 0xb9a680, roughness: 0.95 }));
    const water = buildWater(1, 0, lake);
    track.lakeMat = water.material;
    water.geometry.dispose();
    ring(1, 0.1, track.lakeMat);
    for (let i = 0; i < lake.r * 3; i++) {
      const a = rnd() * TAU;
      const r = shore(a);
      const put = (k) => ({ x: lake.x + Math.cos(a) * (r + k), y: 0.02, z: lake.z + Math.sin(a) * (r + k) });
      const q = rnd();
      if (q < 0.5) low.push({ ...put(1.6 + rnd() * 5), scale: 1 + rnd() * 0.9 });
      else if (q < 0.8) rocks[(rnd() * 3) | 0].push({ ...put(rnd() * 1.6 - 0.3), scale: 0.3 + rnd() * rnd() * 1.3, tilt: rnd() - 0.5 });
      else palms.push({ ...put(3.5 + rnd() * 7), scale: 0.75 + rnd() * 0.5 });
    }
  }
  yield;
  // a royal row of palms along the infield, with clipped hedges at their feet
  const step = Math.max(1, Math.round(17 / track.spacing));
  for (let i = 0; i < n; i++) {
    if (i % 60 === 0) yield;
    const s = S[i];
    const out = track.pitSide === side ? track.pitExtra(i) : 0;
    const at = (lat, along = 0) => {
      const x = s.p.x + s.r.x * lat * side + s.t.x * along;
      const z = s.p.z + s.r.z * lat * side + s.t.z * along;
      return { x, y: track.vergeY(i, side, lat), z };
    };
    if (i % step === 0) {
      const p = at(lim + out + 5.2);
      if (free(p.x, p.z, 2.5, lim + 3.5)) {
        palms.push({ ...p, scale: 0.9 + rnd() * 0.22, rot: Math.atan2(s.r.z * side, -s.r.x * side) + (rnd() - 0.5) * 1.6 });
        for (let k = -2; k <= 2; k++) {
          const q = at(lim + out + 5.2, k * 1.05);
          hedge.push({ ...q, y: q.y - 0.1, scale: 0.85 + rnd() * 0.2, flower: Math.floor(i / step) % 3 === 0 });
        }
      }
    }
    if (rnd() < track.spacing * 0.05) {
      const p = at(lim + 9 + rnd() * 24);
      if (free(p.x, p.z, 2, lim + 8)) low.push({ ...p, scale: 0.9 + rnd() });
    }
  }

  yield;
  const bark = new THREE.MeshLambertMaterial({ map: nt.bark, color: 0xfff2dc });
  const leaf = foliageMaterial(frond, { sway: 0.012, alphaTest: 0.36, through: 0.7, size: [128, 256], snowTop: 0.6 });
  const g = palmTree();
  for (const plot of plots(palms.map(spin), 90)) {
    land.levels(plot, null, [[g.trunk, bark, 60, woods], [g.slim, bark, 420, woods]]);
    land.levels(plot, green(0.85, 1.12, 0.5), [[g.leaves, leaf, Infinity, woods]]);
  }
  const beds = undergrowth(land, frond);
  for (const plot of plots(low.map(spin), 70)) beds.ferns(plot);
  // bougainvillea between the green ones
  for (const plot of plots(hedge.map(spin), 90)) {
    beds.bushes(plot, (c, s) => (s.flower ? c.setRGB(2.5 + rnd() * 0.6, 0.42, 3 + rnd() * 0.8) : green(0.75, 1.0, 0.2)(c)));
  }
  const stone = landMaterial({ rockiness: 0.9 });
  stone.color.set(0xffecd0); // pale coral rock
  for (let k = 0; k < 3; k++) {
    yield;
    boulders(land, boulder(k + 1), stone, rocks[k].map(spin));
  }
}

/* ── Alpine pass ─────────────────────────────────────────── */

function sprayTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 60; i++) {
    const a = rnd() * TAU;
    const d = Math.sqrt(rnd()) * 34;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const r = 10 + rnd() * 20;
    const p = g.createRadialGradient(x, y, 0, x, y, r);
    p.addColorStop(0, 'rgba(255,255,255,0.1)');
    p.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = p;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}

/* parts: the meshes of addMountain, as grids of points. */
export function* growPass(track, { slices, cliff, cliffRows, inReach, outReach, onSlope, tunnel, crest }) {
  const t = yield* forestSteps();
  const nt = natureTextures();
  const land = newPlanting(track);
  const S = track.samples;
  const n = track.count;
  const lim = track.limit;
  const inSide = track.insideSide;
  const m = slices.length;
  const larch = [];
  const shrubs = [];
  const ferns = [];
  const rocks = [[], [], []];
  const any = () => rocks[(rnd() * 3) | 0];
  const gap = (a, b) => Math.min(Math.abs(a - b), n - Math.abs(a - b)) * track.spacing;

  // meltwater falls down the cliff into the gutter beside the road
  const falls = [];
  for (let q = 0; q < 60 && falls.length < 5; q++) {
    const k = Math.floor((0.08 + ((q * 0.618) % 1) * 0.84) * m);
    const i = slices[k];
    if (inReach[i] < 22 || (tunnel >= 0 && gap(i, tunnel) < 48)) continue;
    if (falls.some((f) => gap(slices[f], i) < 130)) continue;
    falls.push(k);
  }
  if (falls.length) {
    const pos = [];
    const uv = [];
    const idx = [];
    const pools = [[], [], []];
    const width = slices.length > 1 ? (slices[1] - slices[0]) * track.spacing : 2;
    const w = Math.max(1, Math.round(4 / width));
    const top = Math.floor(cliffRows * 0.78);
    for (const k0 of falls) {
      const base = pos.length / 3;
      for (let a = -w; a <= w; a++) {
        const k = (k0 + a + m) % m;
        const s = S[slices[k]];
        for (let r = 0; r <= top; r++) {
          const o = (k * (cliffRows + 1) + r) * 3;
          // the sheet hangs a little in front of the rock
          const off = -inSide * (0.5 - 0.3 * Math.abs(a / w));
          pos.push(cliff[o] + s.r.x * off, cliff[o + 1] + 0.1, cliff[o + 2] + s.r.z * off);
          uv.push(a * width * 0.62, (top - r) * 1.6);
        }
      }
      for (let a = 0; a < w * 2; a++) {
        for (let r = 0; r < top; r++) {
          const o = base + a * (top + 1) + r;
          const c = o + top + 1;
          idx.push(o, c, o + 1, o + 1, c, c + 1);
        }
      }
      // the shallow pool at its foot runs off along the edge of the road
      const pb = pools[0].length / 3;
      const len = Math.round(11 / track.spacing);
      const i0 = slices[k0];
      for (let a = -len; a <= len; a++) {
        const s = S[(i0 + a + n) % n];
        const wide = 2.3 * Math.sqrt(Math.max(0, 1 - (a / len) ** 2));
        for (const lat of [lim + 0.25, lim - wide]) {
          pools[0].push(s.p.x + s.r.x * lat * inSide, s.p.y - 0.06, s.p.z + s.r.z * lat * inSide);
          pools[1].push(lat - lim, a * track.spacing);
        }
      }
      for (let a = 0; a < len * 2; a++) {
        const o = pb + a * 2;
        if (inSide > 0) pools[2].push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        else pools[2].push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
      for (let q = 0; q < 9; q++) {
        const s = S[(i0 + Math.round((rnd() - 0.5) * 14 / track.spacing) + n) % n];
        const size = 0.4 + rnd() * 0.9;
        const lat = (lim + size * 0.6) * inSide;
        any().push({ x: s.p.x + s.r.x * lat, y: s.p.y - 0.05, z: s.p.z + s.r.z * lat, scale: size, tilt: rnd() - 0.5 });
      }
    }
    quad(land.group, pos, uv, idx, streamMaterial('tall'));
    quad(land.group, ...pools, streamMaterial());
    // spray where the water lands
    const mist = new THREE.SpriteMaterial({ map: sprayTexture(), color: 0xe4ecee, transparent: true, opacity: 0.5, depthWrite: false });
    track.sprayMat = mist;
    for (const k of falls) {
      const s = S[slices[k]];
      for (const [along, up, size] of [[-1.6, 1, 5.5], [1.4, 1.3, 6.5], [0, 2.6, 8]]) {
        const puff = new THREE.Sprite(mist);
        const lat = (lim - 0.5) * inSide;
        puff.position.set(s.p.x + s.r.x * lat + s.t.x * along, s.p.y + up, s.p.z + s.r.z * lat + s.t.z * along);
        puff.scale.set(size, size * 0.8, 1);
        land.group.add(puff);
      }
    }
  }
  yield;

  // stones that came down: along the foot of the cliff
  for (let i = 0; i < n; i++) {
    if (rnd() > track.spacing * 0.09 || (tunnel >= 0 && gap(i, tunnel) < 22)) continue;
    const s = S[i];
    const size = 0.25 + rnd() * rnd() * 0.9;
    const lat = (lim + size * 0.7) * inSide;
    any().push({ x: s.p.x + s.r.x * lat, y: s.p.y - 0.1, z: s.p.z + s.r.z * lat, scale: size, tilt: rnd() - 0.5 });
  }
  // golden larches, rocks and low bushes on the first metres of the drop, in groups
  for (let k = 0; k < m; k++) {
    if (k % 40 === 0) yield;
    const i = slices[k];
    if (outReach[i] < 16 || (tunnel >= 0 && gap(i, tunnel) < 26)) continue;
    const thick = fbm(S[i].p.x * 0.014 + 40, S[i].p.z * 0.014);
    const clear = (p, d) => track.trackDist(p.x, p.z, 3) > lim + d;
    for (let q = 0; q < 2; q++) {
      if (thick < -0.16 || rnd() > 0.34) continue;
      const p = onSlope(k, 0.025 + rnd() * rnd() * 0.3);
      if (clear(p, 1.9)) larch.push({ ...p, y: p.y - 0.3, scale: 0.55 + rnd() * 0.4, tilt: (rnd() - 0.5) * 0.08 });
    }
    for (let q = 0; q < 3; q++) {
      const p = onSlope(k, 0.012 + rnd() * rnd() * 0.3);
      if (!clear(p, 1.3)) continue;
      if (q === 0 && rnd() < 0.5) any().push({ ...p, scale: 0.5 + rnd() * 1.5, tilt: rnd() - 0.5 });
      else if (rnd() < 0.5) shrubs.push({ ...p, scale: 0.6 + rnd() * 0.7 });
      else ferns.push({ ...p, scale: 0.8 + rnd() * 0.7 });
    }
  }
  // and on the crest of the cliff, where they stand against the light
  for (const p of crest) {
    const q = rnd();
    const place = { x: p.x, y: p.y + 0.5, z: p.z };
    if (q < 0.16) larch.push({ ...place, scale: 0.4 + rnd() * 0.35 });
    else if (q < 0.34) shrubs.push({ ...place, y: p.y + 0.9, scale: 0.8 + rnd() });
    else if (q < 0.42) any().push({ ...place, y: p.y + 1.2, scale: 0.8 + rnd() * 1.6 });
  }

  // whatever finds a crack in the rock face
  const P = cliffRows + 1;
  for (let k = 0; k < m; k++) {
    const i = slices[k];
    if (inReach[i] < 12 || (tunnel >= 0 && gap(i, tunnel) < 30) || falls.some((f) => gap(slices[f], i) < 9)) continue;
    for (let r = 4; r < cliffRows * 0.74; r++) {
      const o = (k * P + r) * 3;
      const p = { x: cliff[o], y: cliff[o + 1] - 0.15, z: cliff[o + 2] };
      const ledge = fbm(p.x * 0.05 + p.y * 0.09, p.z * 0.05 - p.y * 0.07);
      if (ledge < 0.1 || rnd() > 0.34) continue;
      const q = rnd();
      if (q < 0.1 && p.y - S[i].p.y > 11) larch.push({ ...p, y: p.y - 0.5, scale: 0.18 + rnd() * 0.2 });
      else if (q < 0.55) shrubs.push({ ...p, scale: 0.45 + rnd() * 0.7 });
      else ferns.push({ ...p, scale: 1 + rnd() * 0.9 });
    }
  }

  yield;
  const bark = new THREE.MeshLambertMaterial({ map: nt.bark, color: 0xd8cdb8 });
  const needle = foliageMaterial(nt.fir, { sway: 0.005, alphaTest: 0.38, through: 0.8, snowTop: 0.55 });
  const gold = (c) => {
    const v = 1.3 + rnd() * 0.5;
    return rnd() < 0.7 ? c.setRGB(v * 2.7, v * 1.15, v * 0.35) : c.setRGB(v * 0.95, v * 0.95, v * 0.7);
  };
  grove(land, larch.map(spin), tallPine(3.2, 19, 8), bark, needle, pictureOf(0, 1.5, 2.5, paperOf(nt)), gold, 80);
  yield;
  const beds = undergrowth(land, t.fern);
  for (const plot of plots(ferns.map(spin), 60)) beds.ferns(plot);
  for (const plot of plots(shrubs.map(spin), 80)) beds.bushes(plot, (c) => (rnd() < 0.3 ? c.setRGB(1.5, 0.62, 0.45) : green(0.65, 1.0, 0.45)(c)));
  const stone = landMaterial({ rockiness: 0.9 });
  for (let k = 0; k < 3; k++) {
    yield;
    boulders(land, boulder(k + 1), stone, rocks[k].map(spin));
  }
}
