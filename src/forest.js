import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shared } from './steps.js';
import {
  NATURE, natureTextures, dataTex, cutout, tileFbm, sstep, landMaterial, foliageMaterial, card, cards, toGeo, limbGeo, V,
  firGeometry, firCore, shrubGeometry, farGeometry, plant, plots, buildForest, GrassField,
} from './nature.js';

/* ── Forest scenery ──
   A damp road through old woods. Broad crowns from both sides nearly close over the road; their
   shade, and the shafts of light between them, come from the real shadow maps. On one side a mossy
   bank climbs into the pines, on the other a stream runs over boulders. Everything that grows or
   lies here is drawn as instances, in plots that are skipped when they are out of view. */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = Math.random;
const TAU = Math.PI * 2;
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
export const fbm = (x, z) => tileFbm(x + 400, z + 400, 4096, 3) * 2 - 1;

const BANK = 54;          // metres from the rail to the outer edge of the banks
const STREAM = [2, 13.6]; // the water, in metres from the rail
const WATER_DROP = 0.72;  // water level below the road

/* ── Pictures ────────────────────────────────────────────── */

export const forestSteps = shared(function* paint() {
  const t = {};

  // last year's leaves, needles and twigs on dark soil
  {
    const N = 512;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = '#2a2219';
    g.fillRect(0, 0, N, N);
    const wrap = (x, y, r, draw) => {
      for (const ox of x < r ? [0, N] : x > N - r ? [0, -N] : [0]) {
        for (const oy of y < r ? [0, N] : y > N - r ? [0, -N] : [0]) {
          g.save();
          g.translate(x + ox, y + oy);
          draw();
          g.restore();
        }
      }
    };
    for (let i = 0; i < 5200; i++) {
      if (i % 400 === 399) yield;
      const a = rnd() * TAU;
      const late = i / 5200;
      const v = 0.42 + late * 0.5 + rnd() * 0.25;
      if (i % 4 === 0) { // twigs and needles
        const l = 6 + rnd() * 20;
        wrap(rnd() * N, rnd() * N, 28, () => {
          g.rotate(a);
          g.strokeStyle = rgb(104 * v, 78 * v, 52 * v);
          g.lineWidth = 0.8 + rnd() * 1.3;
          g.beginPath();
          g.moveTo(-l / 2, 0);
          g.lineTo(l / 2, 0);
          g.stroke();
        });
        continue;
      }
      const tone = [[126, 84, 48], [108, 74, 46], [142, 92, 44], [92, 70, 48], [118, 96, 56], [80, 62, 44]][(rnd() * 6) | 0];
      const l = 5 + rnd() * 8;
      wrap(rnd() * N, rnd() * N, 20, () => {
        g.rotate(a);
        g.fillStyle = 'rgba(12,9,6,0.35)';
        g.beginPath();
        g.ellipse(1.2, 1.6, l, l * 0.5, 0, 0, TAU);
        g.fill();
        g.fillStyle = rgb(tone[0] * v, tone[1] * v, tone[2] * v);
        g.beginPath();
        g.moveTo(-l, 0);
        g.quadraticCurveTo(-l * 0.1, -l * 0.66, l, 0);
        g.quadraticCurveTo(-l * 0.1, l * 0.66, -l, 0);
        g.fill();
        g.strokeStyle = rgb(tone[0] * v * 1.25, tone[1] * v * 1.2, tone[2] * v * 1.1, 0.6);
        g.lineWidth = 0.7;
        g.beginPath();
        g.moveTo(-l, 0);
        g.lineTo(l, 0);
        g.stroke();
      });
    }
    t.litter = new THREE.CanvasTexture(c);
    t.litter.wrapS = t.litter.wrapT = THREE.RepeatWrapping;
    t.litter.anisotropy = 8;
    t.litter.colorSpace = THREE.SRGBColorSpace;
  }

  // one fern frond: a stem with leaflets that get shorter toward the tip
  yield;
  t.fern = cutout(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    const rows = 25;
    for (let i = 0; i < rows; i++) {
      const f = i / (rows - 1);
      const y = h * (0.97 - f * 0.94);
      const len = w * 0.47 * Math.pow(Math.sin(Math.PI * (0.16 + f * 0.82)), 0.8) + 1;
      for (const s of [-1, 1]) {
        const v = 0.62 + f * 0.3 + rnd() * 0.25;
        const lean = len * 0.34;
        g.fillStyle = rgb(70 * v, 104 * v, 38 * v);
        g.beginPath();
        g.moveTo(w / 2, y + 4.2);
        g.quadraticCurveTo(w / 2 + s * len * 0.5, y - lean * 0.2 + 5, w / 2 + s * len, y - lean);
        g.quadraticCurveTo(w / 2 + s * len * 0.45, y - lean * 0.9 - 2, w / 2, y - 4);
        g.fill();
        g.strokeStyle = rgb(110 * v, 140 * v, 66 * v, 0.7);
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(w / 2, y);
        g.lineTo(w / 2 + s * len * 0.9, y - lean * 0.85);
        g.stroke();
      }
    }
    g.strokeStyle = '#6b6a34';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(w / 2, h);
    g.lineTo(w / 2, h * 0.03);
    g.stroke();
  });

  yield;
  t.birch = yield* dataTex(128, (u, v, o) => {
    const mark = tileFbm(u * 4, v * 26, 104, 3);
    const scar = tileFbm(u * 3 + 5, v * 7 + 2, 84, 3);
    const k = Math.max(sstep(0.6, 0.68, mark), sstep(0.64, 0.7, scar));
    const L = 186 + tileFbm(u * 20, v * 20, 20, 2) * 40 - 34;
    o[0] = L * (1 - k * 0.82);
    o[1] = L * 0.97 * (1 - k * 0.82);
    o[2] = L * 0.9 * (1 - k * 0.8);
  });

  // sawn wood left in the weather: grain along the beam
  yield;
  t.wood = yield* dataTex(128, (u, v, o) => {
    const wave = tileFbm(u * 3, v * 6, 24, 2) * 0.22;
    const grain = tileFbm(u * 4, (v + wave) * 34, 136, 3);
    const fine = tileFbm(u * 10, v * 64, 640, 2);
    const L = 62 + sstep(0.25, 0.7, grain) * 72 + fine * 26;
    o[0] = L * 1.16;
    o[1] = L * 0.82;
    o[2] = L * 0.55;
  });

  return t;
});

/* ── Plants and stones ───────────────────────────────────── */

/* Limbs are kept as [from, to, r0, r1, sides]. The far version drops twigs and has fewer sides. */
const trunkOf = (limbs) => mergeGeometries(limbs.map((l) => limbGeo(...l)));
const slimTrunk = (limbs, twig = 0.06) => mergeGeometries(limbs.filter((l) => l[2] > twig).map(([a, b, r0, r1]) => limbGeo(a, b, r0, r1, 4)));

/* The same crown with half of its leaf cards, each a little larger. */
function thin(geo, grow) {
  const p = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const l = cards();
  const c = V(0, 0, 0);
  const v = V(0, 0, 0);
  for (let q = 0; q < p.count; q += 8) {
    c.set(0, 0, 0);
    for (let k = 0; k < 4; k++) c.add(v.fromBufferAttribute(p, q + k));
    c.multiplyScalar(0.25);
    const o = l.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      v.fromBufferAttribute(p, q + k).sub(c).multiplyScalar(grow).add(c);
      l.pos.push(v.x, v.y, v.z);
      l.nor.push(nor.getX(q + k), nor.getY(q + k), nor.getZ(q + k));
      l.uv.push(uv.getX(q + k), uv.getY(q + k));
    }
    l.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return toGeo(l);
}

export const treeOf = (limbs, l, grow) => {
  const leaves = toGeo(l);
  return { trunk: trunkOf(limbs), slim: slimTrunk(limbs), leaves, few: thin(leaves, grow) };
};

export const limb = (...args) => args;
const jitter = (k) => V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(k);

/* A cloud of leaf sprays round a point, with normals that point away from `heart`. */
function leafCloud(l, c, r, count, size, heart) {
  const norm = (p) => {
    const d = p.clone().sub(heart);
    d.y = d.y * 0.9 + 1;
    return d.normalize();
  };
  for (let k = 0; k < count; k++) {
    const y = 1 - (2 * (k + 0.5)) / count;
    const rr = Math.sqrt(1 - y * y);
    const a = k * 2.39996;
    const d = V(Math.cos(a) * rr, y * 0.62, Math.sin(a) * rr);
    const p = c.clone().addScaledVector(d, r * (0.55 + rnd() * 0.45));
    const s = size * (0.8 + rnd() * 0.45);
    const nn = d.clone().multiplyScalar(0.6).add(V(0, 0.5, 0)).add(jitter(1.1)).normalize();
    const side = jitter(1).normalize().cross(nn).normalize();
    const up = nn.clone().cross(side).normalize();
    card(l, p.clone().addScaledVector(up, -s / 2), up.multiplyScalar(s), side.multiplyScalar(s), norm);
  }
}

/* An old broadleaf tree about 18 m tall. Its crown hangs over toward +x: the road. */
export function archTree(high, girth) {
  const fork = V(0.3 + rnd() * 0.7, high, rnd() - 0.5);
  const knee = V(fork.x * 0.1 - 0.1 + rnd() * 0.3, 2.3, fork.z * 0.2);
  const woods = [
    limb(V(0, -0.9, 0), knee, 0.56 * girth, 0.36 * girth, 10),
    limb(knee.clone().add(V(0, -0.08, 0)), fork, 0.37 * girth, 0.27 * girth, 10),
    limb(fork.clone().add(V(0, -0.1, 0)), V(1.6, 13.5, fork.z), 0.27 * girth, 0.06, 8),
  ];
  const l = cards();
  const heart = V(3, 11.5, 0);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.45;
    const out = i % 3 === 0 ? 2 + rnd() * 1.6 : 4.8 + rnd() * 2;
    const tip = V(3.2 + Math.cos(a) * out * 1.15, 9.4 + rnd() * 2.8 + (6.4 - out) * 1.1, Math.sin(a) * out);
    // limbs leave the leader at different heights
    const f = rnd() * 0.75;
    const from = fork.clone().lerp(V(1.6, 13.5, fork.z), f * Math.max(0, (tip.y - 8) / 8));
    const mid = from.clone().lerp(tip, 0.5).add(V(0, 0.5 + rnd() * 0.5, 0));
    const r = (0.07 + rnd() * 0.05) * girth;
    woods.push(limb(from, mid, r * 1.5, r, 6), limb(mid, tip, r, 0.02, 5));
    leafCloud(l, tip, 2.3 + rnd() * 0.8, 20, 2.5, heart);
  }
  // lower sprays on the sides and the back, where no car passes under them
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.45 + (i / 5) * 1.1) + (rnd() - 0.5) * 0.3;
    const out = 2.4 + rnd() * 2.4;
    const tip = V(Math.cos(a) * out, 5.4 + rnd() * 3, Math.sin(a) * out);
    woods.push(limb(knee.clone().lerp(fork, 0.5 + rnd() * 0.5), tip, 0.07, 0.015, 5));
    leafCloud(l, tip, 1.3 + rnd() * 0.6, 11, 1.9, V(0, 7, 0));
  }
  return treeOf(woods, l, 1.4);
}

function birchTree() {
  const top = V(0.7, 13.6, 0.2);
  const woods = [limb(V(0, -0.5, 0), V(0.25, 7, 0.1), 0.17, 0.12, 8), limb(V(0.25, 6.95, 0.1), top, 0.12, 0.03, 7)];
  const l = cards();
  const heart = V(0.5, 10, 0);
  for (let i = 0; i < 8; i++) {
    const y = 7.4 + i * 0.82;
    const a = i * 2.4;
    const out = 1.9 - Math.abs(i - 3) * 0.22;
    const tip = V(0.4 + Math.cos(a) * out, y + 0.7, Math.sin(a) * out);
    woods.push(limb(V(0.3, y - 0.9, 0.1), tip, 0.045, 0.012, 5));
    leafCloud(l, tip, 1.15, 9, 1.55, heart);
  }
  return treeOf(woods, l, 1.4);
}

/* A forest pine about 25 m tall: a long bare trunk with the branches near the light.
   In the open the branches start lower (`from`) and the crown is fuller. */
export function tallPine(from = 9.2, tiers = 14, arms = 7) {
  const H = 25;
  const woods = [limb(V(0, -0.9, 0), V(0, 3, 0), 0.5, 0.34, 9), limb(V(0, 2.95, 0), V(0, H, 0), 0.34, 0.03, 8)];
  // dead stubs below the crown
  for (let i = 0; i < 9 && from > 8; i++) {
    const a = i * 2.4;
    const y = 4 + i * 0.7;
    const len = 0.6 + rnd() * 1.3;
    woods.push(limb(V(0, y, 0), V(Math.cos(a) * len, y - 0.15 + rnd() * 0.4, Math.sin(a) * len), 0.045, 0.012, 4));
  }
  const l = cards();
  const norm = (p) => V(p.x, 1.4, p.z).normalize();
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y = from + f * (H - 1 - from);
    const reach = 4.1 * Math.pow(1 - f, 0.75) * (0.55 + 0.45 * sstep(0, 0.2, f)) + 0.5;
    const n = Math.round(arms - f * 3);
    for (let k = 0; k < n; k++) {
      const a = i * 2.4 + (k / n) * TAU + (rnd() - 0.5) * 0.6;
      const droop = 0.34 - f * 0.5 + (rnd() - 0.5) * 0.22;
      const len = reach * (0.75 + rnd() * 0.4);
      const dir = V(Math.cos(a) * Math.cos(droop), -Math.sin(droop), Math.sin(a) * Math.cos(droop)).multiplyScalar(len);
      const flat = V(-Math.sin(a), 0, Math.cos(a));
      for (const roll of [0.55, -0.55]) {
        const side = flat.clone().multiplyScalar(Math.cos(roll)).add(V(0, Math.sin(roll), 0)).multiplyScalar(len * 0.8);
        card(l, V(0, y + (rnd() - 0.5) * 0.5, 0), dir, side, norm);
      }
    }
  }
  return treeOf(woods, l, 1.4);
}

/* A fern about a metre across: arching fronds from one crown. */
function fernGeometry() {
  const l = { pos: [], nor: [], uv: [], idx: [] };
  const fronds = 9;
  for (let k = 0; k < fronds; k++) {
    const a = (k / fronds) * TAU + rnd() * 0.5;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-out.z, 0, out.x);
    const len = 0.62 + rnd() * 0.26;
    const rise = 0.95 + rnd() * 0.45;
    const base = l.pos.length / 3;
    const parts = 2;
    for (let i = 0; i <= parts; i++) {
      const f = i / parts;
      // up and over, like a fountain
      const p = out.clone().multiplyScalar(len * (0.06 + f * 0.95)).add(V(0, len * (rise * f - 0.95 * f * f), 0));
      for (const s of [-1, 1]) {
        const e = p.clone().addScaledVector(side, s * 0.17);
        l.pos.push(e.x, e.y + 0.02, e.z);
        const n = out.clone().multiplyScalar(0.35).add(V(0, 1, 0)).addScaledVector(side, s * 0.25).normalize();
        l.nor.push(n.x, n.y, n.z);
        l.uv.push((s + 1) / 2, f);
      }
    }
    for (let i = 0; i < parts; i++) {
      const o = base + i * 2;
      l.idx.push(o, o + 1, o + 3, o, o + 3, o + 2);
    }
  }
  return toGeo(l);
}

/* A weathered boulder about 2 m across: a ball cut by flat breaks, then roughened.
   Returns it in three levels of detail. */
export function boulder(seed) {
  const cuts = [];
  for (let i = 0; i < 9; i++) {
    const y = 1 - (2 * (i + 0.5)) / 9;
    const a = i * 2.39996 + seed * 1.7;
    const r = Math.sqrt(1 - y * y);
    cuts.push([V(Math.cos(a) * r, y, Math.sin(a) * r).add(jitter(0.5)).normalize(), 0.64 + rnd() * 0.28]);
  }
  return { fine: stone(4, seed, cuts), plain: stone(2, seed, cuts), rough: stone(1, seed, cuts) };
}

function stone(detail, seed, cuts) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const pos = g.attributes.position;
  const p = V(0, 0, 0);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    for (const [n, d] of cuts) {
      const c = p.dot(n);
      if (c > 0.05) r = Math.min(r, d / c);
    }
    r = r * 0.9 + 0.1;
    r += tileFbm(p.x * 2.1 + p.y + 20 + seed, p.z * 2.1 + p.y * 1.7 + 20, 4096, 4) * 0.2 - 0.1;
    pos.setXYZ(i, p.x * r * 1.15, p.y * r * 0.82, p.z * r);
  }
  // the ball is made of loose triangles: join them by place, so the light runs smoothly over it
  const index = new Map();
  const ids = [];
  const pts = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)}|${Math.round(pos.getY(i) * 1e4)}|${Math.round(pos.getZ(i) * 1e4)}`;
    if (!index.has(key)) {
      index.set(key, pts.length / 3);
      pts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    ids.push(index.get(key));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  out.setAttribute('aLand', new THREE.Float32BufferAttribute(new Float32Array((pts.length / 3) * 2), 2));
  out.setIndex(ids);
  out.computeVertexNormals();
  return out;
}

/* ── Running water ───────────────────────────────────────── */

/* uv is in metres: across the stream and along it. falls: white water that drops. */
export function streamMaterial(falls = false) {
  const t = natureTextures();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, envMapIntensity: 1.1, side: falls ? THREE.DoubleSide : THREE.FrontSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: NATURE.uTime, tRipple: { value: t.ripple }, tNoise: { value: t.noise } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRun;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRun = uv;');
    s.vertexShader = s.vertexShader.includes('vRun = uv') ? s.vertexShader : s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRun = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform sampler2D tRipple;
        uniform sampler2D tNoise;
        varying vec2 vRun;
        float white;`)
      .replace('#include <map_fragment>', `
        {
          float go = uTime * ${falls ? '5.5' : '1.5'};
          float n1 = texture2D( tNoise, vec2( vRun.x * ${falls ? '0.06' : '0.085'}, ( vRun.y - go ) * ${falls ? '0.02' : '0.03'} ) ).g;
          float n2 = texture2D( tNoise, vec2( vRun.x * ${falls ? '0.17' : '0.31'}, ( vRun.y - go * 1.25 ) * ${falls ? '0.06' : '0.11'} ) ).b;
          ${falls ? '// ragged edges\n if ( abs( vRun.x ) > 2.5 + ( n2 - 0.5 ) * 3.4 + sin( vRun.y * 1.3 ) * 0.3 ) discard;' : ''}
          ${falls === 'tall' ? `// a high fall comes apart into threads and veils, and the rock shows between them
          float thread = texture2D( tNoise, vec2( vRun.x * 0.11, ( vRun.y - go ) * 0.011 ) ).b * 0.6 + texture2D( tNoise, vec2( vRun.x * 0.33 + 0.4, ( vRun.y - go * 1.4 ) * 0.019 ) ).g * 0.4;
          if ( thread < 0.42 + 0.05 * abs( vRun.x ) ) discard;` : ''}
          // riffles stay where stones lie in the bed
          float bed = texture2D( tNoise, vRun * vec2( 0.03, 0.017 ) ).r;
          white = smoothstep( 0.52, 0.72, n1 * 0.5 + n2 * 0.5 + ( bed - 0.5 ) * 0.7 ${falls ? '+ 0.2' : ''} );
          vec3 deep = mix( vec3( 0.016, 0.03, 0.024 ), vec3( 0.05, 0.066, 0.045 ), bed );
          diffuseColor.rgb = mix( deep, vec3( 0.62, 0.68, 0.68 ), white );
          ${falls === 'tall' ? 'diffuseColor.rgb = vec3( 0.3, 0.36, 0.38 ) * ( 0.75 + smoothstep( 0.44, 0.66, thread ) * 1.1 ); white = 0.8;' : ''}
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( roughness, 0.7, white );')
      .replace('#include <normal_fragment_maps>', falls ? '' : `
        {
          float go = uTime * 1.5;
          vec2 a = texture2D( tRipple, vec2( vRun.x, vRun.y - go ) * 0.13 ).rg - 0.5;
          vec2 b = texture2D( tRipple, vec2( vRun.x + go * 0.2, vRun.y - go * 1.5 ) * 0.37 ).rg - 0.5;
          vec2 k = ( a + b * 0.7 ) * 0.42;
          normal = normalize( ( viewMatrix * vec4( normalize( vec3( k.x, 1.0, k.y ) ), 0.0 ) ).xyz );
        }`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        ${falls ? '' : 'gl_FragColor.a = 1.0 - 0.8 * ( 1.0 - white );'}`);
  };
  mat.customProgramCacheKey = () => `stream:${falls}`;
  return mat;
}

/* ── The whole forest ────────────────────────────────────── */

/* Everything that grows or lies along the road, in plots. Each plot shows one level of detail,
   picked by how far it is from the camera, and small plants only show near it. */
export class Planting {
  constructor(group) {
    this.group = group;
    this.plots = [];
    this.scale = 1;
    this.all = { cast: true, receive: true, cull: true };
  }

  /* Show a mesh when its plot is from `near` to `far` metres away. shade: it stands for its
     plot in the shadows of the whole circuit, which are drawn once. */
  add(mesh, near = 0, far = Infinity, shade = false) {
    mesh.computeBoundingSphere();
    mesh.userData.plot = true;
    this.plots.push({ mesh, c: mesh.boundingSphere.center, r: mesh.boundingSphere.radius, near, far, shade });
    this.group.add(mesh);
    return mesh;
  }

  /* levels: [[geometry, material, far, options], ...] from close by to far away. All levels
     share the places and the colours of the same plants. */
  levels(plot, tint, levels, shadeLevel = 1) {
    let first = null;
    let near = 0;
    for (const [k, [geo, mat, far, o = this.all]] of levels.entries()) {
      const mesh = plant(geo, mat, first ? [] : plot, { ...o, cull: true, tint: first ? null : tint });
      if (first) {
        mesh.instanceMatrix = first.instanceMatrix;
        mesh.instanceColor = first.instanceColor;
        mesh.count = plot.length;
      } else first = mesh;
      this.add(mesh, near, far, k === Math.min(shadeLevel, levels.length - 1));
      near = far;
    }
  }

  setQuality(q) { this.scale = { low: 0.55, medium: 0.75 }[q] ?? 1; }

  update(cam) {
    if (this.shade) return;
    for (const k of this.plots) {
      const d = Math.max(0, Math.hypot(cam.x - k.c.x, cam.z - k.c.z) - k.r) / this.scale;
      k.mesh.visible = d >= k.near && d < k.far;
    }
  }

  /* The shadows of the whole circuit use one level for every plot, wherever the camera is. */
  forShade(on) {
    this.shade = on;
    if (!on) for (const k of this.plots) k.mesh.visible = k.was;
    else for (const k of this.plots) {
      k.was = k.mesh.visible;
      k.mesh.visible = k.shade;
    }
  }
}

export const green = (lo, hi, warm = 0.2) => (c) => {
  const v = lo + rnd() * (hi - lo);
  return c.setRGB(v * (0.7 + rnd() * warm), v, v * (0.82 + rnd() * 0.25));
};
export const spin = (s) => ({ rot: rnd() * TAU, ...s });

/* Ferns and bushes for the floor of a wood. */
export function undergrowth(land, fern) {
  const nt = natureTextures();
  const fernGeo = fernGeometry();
  const fernMat = foliageMaterial(fern, { sway: 0.05, alphaTest: 0.4, through: 0.9, size: [128, 256], snowTop: 0.8 });
  const bush = shrubGeometry();
  const bushFew = thin(bush, 1.35);
  const bushMat = foliageMaterial(nt.leaf, { sway: 0.02, alphaTest: 0.4, through: 0.8 });
  return {
    ferns: (plot) => land.add(plant(fernGeo, fernMat, plot, { receive: true, cull: true, tint: green(0.7, 1.25, 0.5) }), 0, 75),
    bushes: (plot, tint = green(0.62, 1.1, 0.4)) => land.levels(plot, tint, [[bush, bushMat, 30], [bushFew, bushMat, 140]]),
  };
}

/* Small stones need fewer faces than big ones. */
export function boulders(land, g, mat, list) {
  for (const plot of plots(list.filter((s) => s.scale >= 1), 80)) land.levels(plot, null, [[g.fine, mat, 34], [g.plain, mat, 110], [g.rough, mat, 260]]);
  for (const plot of plots(list.filter((s) => s.scale < 1), 80)) land.levels(plot, null, [[g.plain, mat, 24], [g.rough, mat, 120]]);
}

export function* growForest(track, landOrder) {
  const t = yield* forestSteps();
  const nt = natureTextures();
  const S = track.samples;
  const n = track.count;
  const lim = track.limit;
  const hw = track.halfWidth;
  const wetSide = track.pit ? -track.pitSide : track.outsideSide;
  const group = new THREE.Group();
  group.name = 'forest';

  /* ── The banks ── */
  const reach = {};
  for (const side of [1, -1]) {
    yield;
    const safe = track.computeSafeReach(side, BANK, 24);
    reach[side] = safe.map((r, i) => {
      const half = track.room[side][i] / 2 - lim - 0.5;
      return Math.max(1, Math.min(Math.max(r, 7), half, BANK) - (side === track.pitSide ? track.pitExtra(i) : 0));
    });
  }
  const extra = new Float32Array(n);  // the pit lane pushes the rail out
  const level = new Float32Array(n);  // and needs level ground behind it
  for (let i = 0; i < n; i++) {
    extra[i] = track.pitExtra(i);
    level[i] = track.pitInfoAt(i * track.spacing).f * 15;
  }
  // the stream only runs where its valley fits, and comes and goes gently
  const run = new Float32Array(n);
  {
    const win = Math.max(2, Math.round(26 / track.spacing));
    const fits = Array.from(reach[wetSide], (r) => (r > 24 ? 1 : 0));
    const open = fits.map((_, i) => { for (let o = -win; o <= win; o++) if (!fits[(i + o + n) % n]) return 0; return 1; });
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let o = -win; o <= win; o++) sum += open[(i + o + n) % n];
      run[i] = sstep(0, 1, sum / (win * 2 + 1));
    }
  }
  // waterfalls come down the far bank
  const falls = [];
  for (let k = 0; k < 40 && falls.length < 4; k++) {
    const i = Math.floor((0.06 + (k * 0.618) % 1 * 0.9) * n);
    const clear = falls.every((f) => Math.min(Math.abs(f - i), n - Math.abs(f - i)) * track.spacing > 160);
    if (run[i] > 0.98 && reach[wetSide][i] > 32 && clear) falls.push(i);
  }
  const cliff = (i) => {
    let k = 0;
    for (const f of falls) {
      const d = Math.min(Math.abs(f - i), n - Math.abs(f - i)) * track.spacing;
      k = Math.max(k, sstep(26, 7, d));
    }
    return k;
  };

  /* Height of the ground d metres outside the rail. */
  const ground = (i, side, d, x, z) => {
    const s = S[i];
    const far = reach[side][i];
    const big = Math.min(1, far / 34);
    const lumps = fbm(x * 0.16, z * 0.16);
    const broad = fbm(x * 0.035 + 50, z * 0.035);
    let y = -0.12;
    const o = side === track.pitSide ? Math.max(0, d - level[i]) : d;
    const bank = (2.9 * sstep(1, 8.5, o) + 11 * sstep(7, 48, o)) * (0.8 + broad * 0.75) * big
      + lumps * 0.75 * sstep(0.8, 5, o) * big;
    if (side === wetSide && run[i] > 0) {
      const k = run[i];
      const valley = -1.5 * sstep(0.9, 3.4, d) + (3.6 + 7 * cliff(i) + broad * 2.4) * sstep(11.6, 17 - cliff(i) * 2.6, d) + 13 * sstep(16, 46, d) * (0.8 + broad * 0.7)
        + lumps * 0.7 * sstep(1, 3, d) * (d < 11.5 ? 0.25 : 1);
      y += bank * 0.55 * (1 - k) + valley * k;
    } else y += bank * (side === wetSide ? 0.55 : 1);
    // the far edge goes down into the open land
    return s.p.y + y + (-0.7 - s.p.y - y) * sstep(0.74, 1, d / far);
  };
  const railLat = (i, side) => lim + (side === track.pitSide ? extra[i] : 0);
  const spot = (i, side, d, along = 0) => {
    const s = S[i];
    const lat = side * (railLat(i, side) + d);
    const x = s.p.x + s.r.x * lat + s.t.x * along;
    const z = s.p.z + s.r.z * lat + s.t.z * along;
    return { x, y: ground(i, side, d, x, z), z };
  };

  /* Inside a tight bend the bank can reach the road on the other side: keep it under that road. */
  const under = (x, y, z) => {
    let best = Infinity;
    let low = y;
    for (let j = 0; j < n; j += 2) {
      const dx = x - S[j].p.x;
      const dz = z - S[j].p.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        low = S[j].p.y;
      }
    }
    return best < (lim - 0.5) ** 2 ? Math.min(y, low - 0.6) : y;
  };

  const litterMat = track.grassSkirtMat = landMaterial({ side: THREE.DoubleSide, litter: t.litter, rockiness: -0.14 });
  const offs = [0, 0.6, 1.2, 1.9, 2.6, 3.4, 4.6, 6, 8, 10, 11.6, 12.6, 13.5, 14.4, 15.4, 16.6, 18, 20.5, 24, 28, 33, 38.5, 44, 49, BANK];
  const rows = offs.length + 1;
  const stride = Math.max(1, Math.round(n / 760));
  const slices = [];
  for (let i = 0; i < n; i += stride) slices.push(i);
  for (const side of [1, -1]) {
    const m = slices.length;
    const pos = new Float32Array((m + 1) * rows * 3);
    const idx = [];
    for (let k = 0; k <= m; k++) {
      if (k % 40 === 39) yield;
      const i = slices[k % m];
      const s = S[i];
      for (let r = 0; r < rows; r++) {
        const o = (k * rows + r) * 3;
        if (r === 0) { // from the strip beside the road to the rail
          const lat = side * (hw + 4.1);
          pos[o] = s.p.x + s.r.x * lat;
          pos[o + 1] = s.p.y - 0.17;
          if (reach[side][i] < 26) pos[o + 1] = under(s.p.x + s.r.x * lat, pos[o + 1], s.p.z + s.r.z * lat);
          pos[o + 2] = s.p.z + s.r.z * lat;
        } else {
          const p = spot(i, side, (offs[r - 1] * reach[side][i]) / BANK);
          pos[o] = p.x;
          pos[o + 1] = reach[side][i] < 26 ? under(p.x, p.y, p.z) : p.y;
          pos[o + 2] = p.z;
        }
      }
    }
    for (let k = 0; k < m; k++) {
      for (let r = 0; r < rows - 1; r++) {
        const a = k * rows + r;
        const c = a + rows;
        if (side > 0) idx.push(a, c, a + 1, a + 1, c, c + 1);
        else idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, litterMat);
    mesh.receiveShadow = true;
    mesh.renderOrder = landOrder;
    track.group.add(mesh);
    yield;
  }

  /* ── The stream ── */
  const wet = slices.filter((i) => run[i] > 0.25);
  if (wet.length) {
    const pos = [];
    const uv = [];
    const idx = [];
    const inRun = new Set(wet);
    const across = 4;
    for (let k = 0; k < slices.length; k++) {
      const i = slices[k];
      const j = slices[(k + 1) % slices.length];
      if (!inRun.has(i) || !inRun.has(j)) continue;
      const base = pos.length / 3;
      for (const [q, arc] of [[i, k], [j, k + 1]]) {
        for (let a = 0; a <= across; a++) {
          const d = STREAM[0] + ((STREAM[1] - STREAM[0]) * a) / across;
          const p = spot(q, wetSide, d);
          pos.push(p.x, S[q].p.y - WATER_DROP, p.z);
          uv.push(d, arc * stride * track.spacing);
        }
      }
      for (let a = 0; a < across; a++) {
        const o = base + a;
        const c = o + across + 1;
        if (wetSide > 0) idx.push(o, c, o + 1, o + 1, c, c + 1);
        else idx.push(o, o + 1, c, o + 1, c + 1, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    track.streamMat = streamMaterial();
    const mesh = new THREE.Mesh(geo, track.streamMat);
    mesh.receiveShadow = true;
    track.group.add(mesh);

    // and its waterfalls: sheets that slide down the cliff into it
    if (falls.length) {
      const fp = [];
      const fu = [];
      const fi = [];
      for (const i of falls) {
        const w = Math.round(4.4 / track.spacing) || 1;
        const base = fp.length / 3;
        const steps = 16;
        for (let a = -w; a <= w; a++) {
          const q = (i + a + n) % n;
          for (let r = 0; r <= steps; r++) {
            const d = 16.6 - (r / steps) * 5.2;
            const p = spot(q, wetSide, d);
            fp.push(p.x, Math.max(S[q].p.y - WATER_DROP + 0.05, p.y + 0.3 - Math.abs(a / w) * 0.25), p.z);
            fu.push(a * track.spacing, r * 0.9);
          }
        }
        for (let a = 0; a < w * 2; a++) {
          for (let r = 0; r < steps; r++) {
            const o = base + a * (steps + 1) + r;
            const c = o + steps + 1;
            fi.push(o, c, o + 1, o + 1, c, c + 1);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
      g.setIndex(fi);
      g.computeVertexNormals();
      const sheet = new THREE.Mesh(g, streamMaterial(true));
      sheet.receiveShadow = true;
      track.group.add(sheet);
    }
  }
  yield;

  /* ── Where things stand ── */
  const free = (p, pad) => !track.inFootprint(p.x, p.z, pad);
  const toRoad = (i, side) => Math.atan2(S[i].r.z * side, -S[i].r.x * side);
  const arches = [[], [], []];
  const pines = [];
  const birches = [];
  const firs = [];
  const shrubs = [];
  const ferns = [];
  const rocks = [[], [], []];
  const per = (m) => Math.max(1, Math.round(m / track.spacing));
  const isWet = (i, side) => side === wetSide && run[i] > 0.35;

  // crowns over the road
  for (const side of [1, -1]) {
    let i = side > 0 ? 0 : per(5);
    while (i < n) {
      const water = isWet(i, side);
      // by the stream the big trees stand on the far bank, and a few between it and the road
      const d = water && rnd() < 0.5 ? 15.4 + rnd() * 5 : water ? 1.1 + rnd() * 0.7 : 1.9 + rnd() * 3.4;
      if (d < reach[side][i] + 1) {
        const p = spot(i, side, Math.min(d, reach[side][i]));
        if (free(p, 3) && track.trackDist(p.x, p.z, 3) > lim + 1.2) {
          arches[(rnd() * 3) | 0].push({ ...p, y: p.y - 0.1, rot: toRoad(i, side) + (rnd() - 0.5) * 0.9, scale: 0.86 + rnd() * 0.5, wide: 0.9 + rnd() * 0.16 });
        }
      }
      i += per((water ? 4 : 5.5) + rnd() * 5);
    }
    yield;
  }

  // pines, birches and young firs up the banks, thicker in groves
  for (const side of [1, -1]) {
    for (let i = 0; i < n; i += per(4)) {
      if (i % 40 === 0) yield;
      const far = reach[side][i];
      const water = isWet(i, side);
      for (let k = 0; k < 4; k++) {
        const d = (water ? 16 : 4.5) + Math.pow(rnd(), 1.25) * (far - 6);
        if (d > far * 0.98) continue;
        const p = spot(i, side, d, (rnd() - 0.5) * 4);
        const q = rnd();
        if (!free(p, 2.5) || track.trackDist(p.x, p.z, 4) < lim + 2.4) continue;
        if (q < 0.34) pines.push({ ...p, scale: 0.72 + rnd() * 0.42, tilt: (rnd() - 0.5) * 0.05 });
        else if (q < 0.42) birches.push({ ...p, scale: 0.75 + rnd() * 0.4, tilt: (rnd() - 0.5) * 0.12 });
        else if (q < 0.66) firs.push({ ...p, y: p.y - 0.15, scale: 0.22 + rnd() * rnd() * 0.75 });
        else if (q < 0.9) shrubs.push({ ...p, scale: 0.7 + rnd() * 1.1 });
      }
      // white birches stand close to the rail
      if (rnd() < 0.16 && far > 5 && !water) {
        const p = spot(i, side, 2 + rnd() * 2);
        if (free(p, 2) && track.trackDist(p.x, p.z, 4) > lim + 1.4) birches.push({ ...p, scale: 0.7 + rnd() * 0.4, tilt: (rnd() - 0.5) * 0.16 });
      }
    }
  }

  // ferns, bushes and stones from the rail up
  for (const side of [1, -1]) {
    for (let i = 0; i < n; i++) {
      if (i % 40 === 0) yield;
      const far = reach[side][i];
      const water = isWet(i, side);
      const many = Math.round(track.spacing * 3.4);
      for (let k = 0; k < many; k++) {
        const d = 0.45 + Math.pow(rnd(), 1.7) * Math.min(26, far - 0.6);
        if (water && d > 1.9 && d < 13.4) continue;
        const p = spot(i, side, d, (rnd() - 0.5) * track.spacing);
        if (fbm(p.x * 0.09 + 30, p.z * 0.09) < -0.25 + rnd() * 0.2) continue;
        if (!free(p, 0.5) || track.trackDist(p.x, p.z, 4) < lim + 0.4) continue;
        if (rnd() < 0.72 || d < 0.9) ferns.push({ ...p, y: p.y - 0.03, scale: 0.8 + rnd() * 1.0, tilt: (rnd() - 0.5) * 0.3 });
        else shrubs.push({ ...p, scale: 0.6 + rnd() * 1.1 });
      }
      // a hedge of bushes right behind the rail, and green on the far bank of the stream
      const bushes = track.spacing * (water ? 0.75 : 0.5);
      for (let k = 0; k < 3; k++) {
        if (rnd() > bushes) continue;
        const d = water && k ? 13.2 + rnd() * 11 : 0.9 + rnd() * (water ? 0.9 : 4);
        // leave gaps in the hedge where you can see the water
        if (water && !k && fbm(S[i].p.x * 0.05, S[i].p.z * 0.05 + 20) < 0.12) continue;
        if (d > far) continue;
        const p = spot(i, side, d, (rnd() - 0.5) * track.spacing);
        if (!free(p, 1) || track.trackDist(p.x, p.z, 4) < lim + 0.8) continue;
        const size = 0.7 + rnd() * (d > 2.4 ? 1.5 : 0.6);
        if (k === 2 || rnd() < 0.3) ferns.push({ ...p, y: p.y - 0.03, scale: 1.2 + rnd() * 1.1, tilt: (rnd() - 0.5) * 0.3 });
        else shrubs.push({ ...p, y: p.y - 0.1, scale: size, wide: 1 + rnd() * 0.4 });
      }
      const stone = (d, size, sink = 0.3) => {
        const p = spot(i, side, d, (rnd() - 0.5) * track.spacing);
        if (d + 0.4 - size < 0.1 || !free(p, 1 + size) || track.trackDist(p.x, p.z, 4) < lim + size + 0.2) return;
        rocks[(rnd() * 3) | 0].push({ ...p, y: p.y + size * (0.45 - sink), scale: size, wide: 0.85 + rnd() * 0.5, tilt: (rnd() - 0.5) * 0.9 });
      };
      if (rnd() < track.spacing * 0.15 && far > 4) stone(1.2 + Math.pow(rnd(), 1.6) * Math.min(18, far - 2), 0.3 + Math.pow(rnd(), 2.4) * 1.6);
      if (water) {
        // stones along both shores and in the water, and big ones on the far bank
        const q = track.spacing;
        if (rnd() < q * 0.3) stone(1.7 + rnd() * 1.6, 0.3 + rnd() * 0.45);
        if (rnd() < q * 0.24) stone(3.8 + rnd() * 8.4, 0.4 + rnd() * rnd() * 1.2, 0);
        if (rnd() < q * 0.3) stone(12 + rnd() * 2.4, 0.6 + rnd() * 1.1);
        if (rnd() < q * 0.2) stone(14 + rnd() * 10, 1.2 + rnd() * 2.1);
        if (cliff(i) > 0.3 && rnd() < q * 0.4) stone(12 + rnd() * 5, 0.9 + rnd() * 1.4);
      }
    }
  }
  yield;

  // the woods between the banks and the hills: near trees, then painted ones in the mist
  const far = [];
  {
    const T = track.terrain;
    let guard = 0;
    let want = 420;
    while (want > 0 && guard++ < 9000) {
      if (guard % 60 === 0) yield;
      const s = S[(rnd() * n) | 0];
      const side = rnd() < 0.5 ? 1 : -1;
      const lat = lim + BANK * (0.55 + rnd() * 1.1);
      const x = s.p.x + s.r.x * lat * side;
      const z = s.p.z + s.r.z * lat * side;
      if (track.trackDist(x, z, 3) < lim + BANK * 0.96 || track.inFootprint(x, z, 6)) continue;
      want--;
      pines.push({ x, y: T.heightAt(x, z) - 0.2, z, scale: 0.75 + rnd() * 0.45 });
    }
  }
  yield* track.plantWoods(far, 9000, { from: lim + BANK + 12, treeLine: 500, oak: 0.35 });
  for (const s of far) s.scale *= 1.55;
  group.add(yield* buildForest({ far }));

  /* ── Draw them ── */
  const bark = new THREE.MeshLambertMaterial({ map: nt.bark, color: 0xded6b8 });
  const white = new THREE.MeshLambertMaterial({ map: t.birch });
  const leafMat = foliageMaterial(nt.leaf, { sway: 0.007, alphaTest: 0.42, through: 0.62, snowTop: 0.6 });
  const needleMat = foliageMaterial(nt.fir, { sway: 0.004, alphaTest: 0.38, through: 0.5 });
  const land = track.planting = new Planting(group);
  const woods = { cast: true, receive: true };
  const paper = foliageMaterial(nt.far, { sway: 0.002, alphaTest: 0.4, through: 0.3, size: [512, 256] });
  const flat = { cast: false, receive: false };
  const card = (kind, x, y) => farGeometry(kind).scale(x, y, x);

  // near: the whole tree; farther: half the leaves; in the mist: two crossed pictures
  const trees = (list, g, wood, leaf, picture, size, tint) => {
    const painted = (c, s2) => tint(c, s2).multiplyScalar(0.9);
    return plots(list, size).map((plot) => () => {
      land.levels(plot, null, [[g.trunk, wood, 30, woods], [g.slim, wood, 95, woods]]);
      land.levels(plot, painted, [[g.leaves, leaf, 30, woods], [g.few, leaf, 95, woods], [picture, paper, Infinity, flat]]);
    });
  };
  const jobs = [];
  for (const [k, list] of arches.entries()) {
    const g = archTree([6.4, 4.6, 7.8][k], [1, 1.15, 0.8][k]);
    jobs.push(...trees(list, g, bark, leafMat, card(2, 1.7, 1.85), 64, green(0.6, 1.05, 0.4)));
  }
  jobs.push(...trees(pines.map(spin), tallPine(), bark, needleMat, card(0, 1.7, 2.5), 72, green(0.68, 1.1)));
  jobs.push(...trees(birches.map(spin), birchTree(), white, leafMat, card(2, 0.5, 1.5), 90, green(0.9, 1.35, 0.4)));
  for (const job of jobs) {
    yield;
    job();
  }
  yield;
  {
    const g = firGeometry();
    const core = firCore();
    const coreMat = foliageMaterial(nt.conifer, { sway: 0.006, alphaTest: 0.4, through: 0.2, size: [256, 512] });
    for (const plot of plots(firs.map(spin), 64)) {
      yield;
      land.add(plant(g.trunk, bark, plot, { receive: true, cull: true }), 0, 30);
      land.add(plant(g.leaves, needleMat, plot, { ...land.all, tint: green(0.75, 1.15) }), 0, 42);
      land.add(plant(core, coreMat, plot, { cull: true, tint: (c) => c.setRGB(0.62, 0.66, 0.58) }), 0, 170);
    }
  }
  const beds = undergrowth(land, t.fern);
  for (const plot of plots(ferns.map(spin), 42)) beds.ferns(plot);
  yield;
  for (const plot of plots(shrubs.map(spin), 64)) beds.bushes(plot);
  const stoneMat = landMaterial({ litter: t.litter, rockiness: 0.62 });
  for (let k = 0; k < 3; k++) {
    yield;
    boulders(land, boulder(k + 1), stoneMat, rocks[k].map(spin));
  }
  yield;

  /* ── Wooden guard rails ── */
  track.lampMat = new THREE.MeshStandardMaterial({ color: 0xd8dad4, emissive: 0xfff3dc, emissiveIntensity: 0.05, roughness: 0.3 });
  track.redMat = new THREE.MeshStandardMaterial({ color: 0x8e1208, emissive: 0xff2408, emissiveIntensity: 0.4, roughness: 0.3 });
  const woodMat = new THREE.MeshStandardMaterial({ map: t.wood, roughness: 0.62, metalness: 0, envMapIntensity: 0.6 });
  const beam = new THREE.BoxGeometry(1, 1, 1);
  const count = Math.round(track.length / 2.5);
  const at = (q, side) => {
    const s = (q / count) * track.length;
    const { p, r } = track.frameAtS(s);
    const info = track.pitInfoAt(s);
    const lat = side * (lim + 0.1 + (side === track.pitSide && info.active ? Math.max(0, info.outer + 0.35 - lim) : 0));
    return V(p.x + r.x * lat, p.y, p.z + r.z * lat);
  };
  const dummy = new THREE.Object3D();
  const tone = new THREE.Color();
  const perPlot = Math.max(1, Math.round(70 / 2.5));
  for (const side of [1, -1]) {
    for (let q0 = 0; q0 < count; q0 += perPlot) {
      yield;
      const m = Math.min(perPlot, count - q0);
      const beams = new THREE.InstancedMesh(beam, woodMat, m * 3);
      const marks = new THREE.InstancedMesh(beam, side === wetSide ? track.redMat : track.lampMat, Math.ceil(m / 2));
      for (let k = 0; k < m; k++) {
        const a = at(q0 + k, side);
        const b = at(q0 + k + 1, side);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const flat = Math.hypot(b.x - a.x, b.z - a.z);
        const pitch = -Math.atan2(b.y - a.y, flat);
        const inward = V(Math.cos(yaw), 0, -Math.sin(yaw));
        const { r } = track.frameAtS(((q0 + k) / count) * track.length);
        inward.multiplyScalar(Math.sign(inward.x * r.x + inward.z * r.z) * -side);
        const wear = 1.05 + rnd() * 0.5;
        const set = (i, p, sx, sy, sz, ry = yaw, rx = 0) => {
          dummy.position.copy(p);
          dummy.rotation.set(rx, ry, 0, 'YXZ');
          dummy.scale.set(sx, sy, sz);
          dummy.updateMatrix();
          beams.setMatrixAt(i, dummy.matrix);
          beams.setColorAt(i, tone.setRGB(wear * (0.95 + rnd() * 0.12), wear * 0.97, wear * (0.86 + rnd() * 0.12)));
        };
        const mid = a.clone().lerp(b, 0.5);
        const len = a.distanceTo(b) + 0.06;
        set(k * 3, a.clone().addScaledVector(inward, -0.16).add(V(0, 0.3, 0)), 0.2, 1.36, 0.2, yaw + (rnd() - 0.5) * 0.08);
        set(k * 3 + 1, mid.clone().add(V(0, 0.72, 0)), 0.13, 0.31, len, yaw, pitch);
        set(k * 3 + 2, mid.clone().add(V(0, 0.3, 0)), 0.1, 0.2, len, yaw, pitch);
        // a reflector on every second post
        if (k % 2) continue;
        dummy.position.copy(a).addScaledVector(inward, 0.085).add(V(0, 0.72, 0));
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.04, 0.15, 0.09);
        dummy.updateMatrix();
        marks.setMatrixAt(k / 2, dummy.matrix);
      }
      beams.castShadow = beams.receiveShadow = true;
      group.add(beams, marks);
    }
  }
  track.group.add(group);

  /* ── Grass: in front of the rails and on the first metres behind them ── */
  const chunks = [];
  const step = per(24);
  for (const side of [1, -1]) {
    for (let i0 = 0; i0 < n; i0 += step) {
      yield;
      const spots = [];
      for (let i = i0; i < Math.min(n, i0 + step); i++) {
        const s = S[i];
        const pit = side === track.pitSide && extra[i] > 0;
        for (let k = 0; k < track.spacing * 30; k++) {
          const along = (rnd() - 0.5) * track.spacing;
          if (k % 3 === 0) {
            if (pit) continue;
            const lat = side * (lim - Math.pow(rnd(), 1.5) * 2.3);
            spots.push({ x: s.p.x + s.r.x * lat + s.t.x * along, y: s.p.y - 0.14, z: s.p.z + s.r.z * lat + s.t.z * along });
            continue;
          }
          const d = 0.2 + Math.pow(rnd(), 1.5) * Math.min(isWet(i, side) ? 1.7 : 8, reach[side][i]);
          const p = spot(i, side, d, along);
          if (fbm(p.x * 0.07, p.z * 0.07 + 60) < -0.1) continue;
          if (track.inFootprint(p.x, p.z, 1) || (d > 6 && track.trackDist(p.x, p.z, 6) < lim + 1)) continue;
          spots.push(p);
        }
      }
      chunks.push(spots);
    }
  }
  track.grass = new GrassField(chunks, { height: 0.3 });
  track.group.add(track.grass.group);
}
