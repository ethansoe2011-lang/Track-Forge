import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { runNow, shared } from './steps.js';

/* ── Natural scenery: eroded terrain, textured trees, grass and water ──
   Everything is generated here, so the game needs no image downloads. */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// uniforms shared by every nature material; scene.js and track.js keep them up to date
export const NATURE = {
  uTime: { value: 0 },
  uSnow: { value: 0 },
  uWet: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, -0.4).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
};

/* Distance haze: thin near the car, thickening smoothly, so far ridges fade like real air. */
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogX = max( vFogDepth - fogNear * 0.3, 0.0 ) / ( fogFar * 0.72 );
    float fogFactor = 1.0 - exp( - pow( fogX, 1.25 ) );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;

/* ── Noise ───────────────────────────────────────────────── */

const LAT = 256;
const lattice = new Float32Array(LAT * LAT);
{
  let s = 987654321;
  for (let i = 0; i < lattice.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    lattice[i] = s / 4294967296;
  }
}
const lat2 = (x, y) => lattice[((y & 255) << 8) | (x & 255)];

/* Value noise that repeats every `period` cells, for seamless textures. */
function tile(x, y, period) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const m = (v) => ((v % period) + period) % period;
  const x0 = m(ix);
  const x1 = m(ix + 1);
  const y0 = m(iy);
  const y1 = m(iy + 1);
  const a = lat2(x0, y0);
  const b = lat2(x1, y0);
  const c = lat2(x0, y1);
  const d = lat2(x1, y1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function tileFbm(x, y, period, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tile(x, y, period);
    norm += amp;
    amp *= 0.5;
    x *= 2;
    y *= 2;
    period *= 2;
  }
  return sum / norm;
}

/* Smooth noise with slope; returns [value, d/dx, d/dy] in a shared array. */
const nd = [0, 0, 0];
function noised(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1);
  const duy = 30 * fy * fy * (fy * (fy - 2) + 1);
  const a = lat2(ix, iy);
  const b = lat2(ix + 1, iy);
  const c = lat2(ix, iy + 1);
  const d = lat2(ix + 1, iy + 1);
  const k = a - b - c + d;
  nd[0] = a + (b - a) * ux + (c - a) * uy + k * ux * uy;
  nd[1] = dux * (b - a + k * uy);
  nd[2] = duy * (c - a + k * ux);
  return nd;
}

/* Mountain relief 0..~1. Each octave is damped where the slope is already steep, which
   leaves sharp ridges, smooth valley floors and gullies, like rock worn down by water. */
function relief(x, z, octaves = 8) {
  let px = x * 0.00175 + 31.7;
  let pz = z * 0.00175 + 12.3;
  let sum = 0;
  let amp = 1;
  let dx = 0;
  let dz = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noised(px, pz);
    dx += n[1];
    dz += n[2];
    sum += (amp * n[0]) / (1 + (dx * dx + dz * dz) * 0.85);
    amp *= 0.5;
    const nx = 0.8 * px - 0.6 * pz;
    pz = (0.6 * px + 0.8 * pz) * 2;
    px = nx * 2;
  }
  return sum * 0.62;
}

/* Slope of the relief baked into a texture, so ridges keep their light at any mesh detail. */
const RELIEF_SPAN = 5600;
let _reliefTex = null;
function reliefTexture() {
  if (_reliefTex) return _reliefTex;
  const N = 640;
  const h = new Float32Array(N * N);
  const cell = RELIEF_SPAN / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) h[j * N + i] = relief((i - N / 2) * cell, (j - N / 2) * cell, 8);
  }
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const l = h[j * N + Math.max(0, i - 1)];
      const r = h[j * N + Math.min(N - 1, i + 1)];
      const u = h[Math.max(0, j - 1) * N + i];
      const d = h[Math.min(N - 1, j + 1) * N + i];
      const o = (j * N + i) * 4;
      // slope per metre, scaled into a byte
      data[o] = clamp(((r - l) / (2 * cell)) * 9000 + 127.5, 0, 255);
      data[o + 1] = clamp(((d - u) / (2 * cell)) * 9000 + 127.5, 0, 255);
      // how sunken the point is: gullies are darker
      data[o + 2] = clamp(127 + (h[j * N + i] - (l + r + u + d) / 4) * 9000, 0, 255);
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  _reliefTex = t;
  return t;
}

/* Broken-stone pattern that repeats over px by py cells: every cell is a flat face with its
   own tilt. Returns the face height, the distance to its border and a random id. */
function facets(x, y, px, py) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let bx = 0;
  let by = 0;
  let cx = 0;
  let cy = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = (((ix + i) % px) + px) % px;
      const gy = (((iy + j) % py) + py) % py;
      const dx = ix + i + 0.12 + lat2(gx * 3 + 11, gy * 5 + 7) * 0.76 - x;
      const dy = iy + j + 0.12 + lat2(gx * 7 + 2, gy * 3 + 31) * 0.76 - y;
      const d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bx = dx;
        by = dy;
        cx = gx;
        cy = gy;
      } else if (d < d2) d2 = d;
    }
  }
  const id = lat2(cx * 5 + 3, cy * 11 + 17);
  const tx = lat2(cx * 13 + 1, cy * 7 + 5) - 0.5;
  const ty = lat2(cx * 3 + 19, cy * 17 + 2) - 0.5;
  return { h: clamp(0.5 + (id - 0.5) * 0.7 + bx * tx * 1.5 + by * ty * 1.5, 0, 1), edge: Math.sqrt(d2) - Math.sqrt(d1), id };
}

/* ── Textures ────────────────────────────────────────────── */

export function* dataTex(N, fill, { srgb = true, aniso = 8 } = {}) {
  const data = new Uint8Array(N * N * 4);
  const out = [0, 0, 0, 255];
  for (let y = 0; y < N; y++) {
    if (y % 4 === 3) yield;
    for (let x = 0; x < N; x++) {
      out[3] = 255;
      fill(x / N, y / N, out);
      const o = (y * N + x) * 4;
      data[o] = clamp(out[0], 0, 255);
      data[o + 1] = clamp(out[1], 0, 255);
      data[o + 2] = clamp(out[2], 0, 255);
      data[o + 3] = clamp(out[3], 0, 255);
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/* A canvas picture with see-through parts. The clear pixels take the picture's average
   colour, so leaf edges do not get a dark or white outline. */
export function cutout(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  draw(g, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  let r = 0;
  let gr = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] > 200) {
      r += src[i];
      gr += src[i + 1];
      b += src[i + 2];
      n++;
    }
  }
  n = Math.max(1, n);
  const data = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const o = ((h - 1 - y) * w + x) * 4;
      const a = src[i + 3];
      const k = a / 255;
      data[o] = src[i] * k + (r / n) * (1 - k);
      data[o + 1] = src[i + 1] * k + (gr / n) * (1 - k);
      data[o + 2] = src[i + 2] * k + (b / n) * (1 - k);
      data[o + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const rnd = Math.random;
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/* One conifer painted from the side: used for far forest and as the core of near trees. */
function paintConifer(g, x0, w, h) {
  const cx = x0 + w / 2;
  g.strokeStyle = '#30261d';
  g.lineWidth = w * 0.03;
  g.beginPath();
  g.moveTo(cx, h);
  g.lineTo(cx, h * 0.08);
  g.stroke();
  const rows = 30;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const y = h * (0.045 + t * 0.86);
    const reach = w * (0.03 + 0.43 * Math.pow(t, 0.82)) * (0.8 + rnd() * 0.3);
    for (const s of [-1, 1]) {
      const n = 10 + Math.floor(t * 20);
      for (let k = 0; k < n; k++) {
        const f = (k + rnd()) / n;
        const bx = cx + s * reach * f;
        const by = y + reach * f * (0.34 + rnd() * 0.12) + (rnd() - 0.5) * 5;
        const len = 4 + rnd() * 8 + t * 5;
        // lit tips over a dark heart
        const v = 0.42 + f * 0.5 + rnd() * 0.22;
        g.strokeStyle = rgb(50 * v, 71 * v, 42 * v);
        g.lineWidth = 1.6 + rnd() * 1.8;
        g.beginPath();
        g.moveTo(bx - s * len * 0.6, by - len * 0.12);
        g.lineTo(bx + s * len * 0.6, by + len * (0.25 + rnd() * 0.4));
        g.stroke();
      }
    }
  }
}

function paintBroadleaf(g, x0, w, h) {
  const cx = x0 + w / 2;
  g.strokeStyle = '#43372a';
  g.lineCap = 'round';
  const limb = (x, y, a, len, wd) => {
    const x2 = x + Math.cos(a) * len;
    const y2 = y - Math.sin(a) * len;
    g.lineWidth = wd;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    if (wd > 2) for (const d of [-0.5, 0.45]) limb(x2, y2, a + d + (rnd() - 0.5) * 0.3, len * 0.72, wd * 0.6);
  };
  limb(cx, h, Math.PI / 2, h * 0.3, w * 0.05);
  const blobs = [];
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd());
    blobs.push([cx + Math.cos(a) * r * w * 0.31, h * 0.4 + Math.sin(a) * r * h * 0.27, w * (0.1 + rnd() * 0.08)]);
  }
  blobs.sort((p, q) => q[1] - p[1]);
  for (const [bx, by, br] of blobs) {
    for (let k = 0; k < 95; k++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * br;
      const lx = bx + Math.cos(a) * r;
      const ly = by + Math.sin(a) * r * 0.85;
      const lit = 0.55 + 0.42 * clamp((by - ly) / br + 0.4, 0, 1) + rnd() * 0.16;
      g.fillStyle = rgb(84 * lit, 103 * lit, 47 * lit);
      g.beginPath();
      g.ellipse(lx, ly, 2.2 + rnd() * 2.6, 1.4 + rnd() * 1.6, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
}

// broad noise in three channels, used to break up every tiled surface
export const noiseSteps = shared(function* noise() {
  return yield* dataTex(256, (u, v, o) => {
    o[0] = tileFbm(u * 6, v * 6, 6, 5) * 255;
    o[1] = tileFbm(u * 11 + 3.3, v * 11 + 1.7, 11, 5) * 255;
    o[2] = tileFbm(u * 24 + 7.1, v * 24 + 5.9, 24, 4) * 255;
  }, { srgb: false });
});

export const natureTextures = () => runNow(natureSteps());

export const natureSteps = shared(function* paint() {
  const t = {};
  t.noise = yield* noiseSteps();

  // short turf: thousands of single blades over soil, wrapped at the edges
  {
    const N = 512;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = '#3b3f22';
    g.fillRect(0, 0, N, N);
    for (let i = 0; i < 26000; i++) {
      if (i % 1000 === 999) yield;
      const x = rnd() * N;
      const y = rnd() * N;
      const a = rnd() * Math.PI * 2;
      const len = 5 + rnd() * 11;
      const v = 0.55 + (i / 26000) * 0.5 + rnd() * 0.28;
      const dry = rnd() < 0.16;
      g.strokeStyle = dry ? rgb(132 * v, 122 * v, 74 * v) : rgb((74 + rnd() * 20) * v, (92 + rnd() * 16) * v, (40 + rnd() * 10) * v);
      g.lineWidth = 0.8 + rnd() * 1.1;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      for (const ox of [0, x + dx > N ? -N : x + dx < 0 ? N : null]) {
        if (ox === null) continue;
        for (const oy of [0, y + dy > N ? -N : y + dy < 0 ? N : null]) {
          if (oy === null) continue;
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.quadraticCurveTo(x + ox + dx * 0.5 + dy * 0.12, y + oy + dy * 0.5, x + ox + dx, y + oy + dy);
          g.stroke();
        }
      }
    }
    t.grass = new THREE.CanvasTexture(c);
    t.grass.wrapS = t.grass.wrapT = THREE.RepeatWrapping;
    t.grass.anisotropy = 8;
    t.grass.colorSpace = THREE.SRGBColorSpace;
  }

  // broken rock: angular blocks in tilted beds, split by thin joints. Height is in alpha.
  yield;
  t.rock = yield* dataTex(512, (u, v, o) => {
    const wx = (tileFbm(u * 6, v * 6, 6, 4) - 0.5) * 0.16;
    const wy = (tileFbm(u * 6 + 4.4, v * 6 + 8.2, 6, 4) - 0.5) * 0.16;
    const A = facets((u + wx) * 5, (v + wy) * 9, 5, 9);
    const B = facets((u + wy) * 14 + 0.3, (v + wx) * 22, 14, 22);
    const C = facets((u + wx * 0.5) * 36, (v + wy * 0.5) * 44, 36, 44);
    const grain = tileFbm(u * 60, v * 60, 60, 3);
    const big = tileFbm(u * 4 + 9, v * 4 + 4, 4, 4);
    const joint = 1 - sstep(0, 0.05, A.edge) * (0.55 + 0.45 * sstep(0, 0.09, B.edge));
    const h = clamp(0.42 + (A.h - 0.5) * 0.5 + (B.h - 0.5) * 0.3 + (C.h - 0.5) * 0.16 + (grain - 0.5) * 0.24 - joint * 0.12, 0, 1);
    const L = 128 + (h - 0.5) * 74 + (big - 0.5) * 60 - joint * 16;
    const warm = big - 0.5 + (A.id - 0.5) * 0.35;
    o[0] = L * (1.02 + warm * 0.13);
    o[1] = L * (0.985 + warm * 0.04);
    o[2] = L * (0.94 - warm * 0.1);
    o[3] = h * 255;
  });

  t.bark = yield* dataTex(128, (u, v, o) => {
    const r = Math.abs(tileFbm(u * 9, v * 3 + tile(u * 5, v * 5, 5) * 0.4, 9, 3) - 0.5) * 2;
    const L = 42 + sstep(0.02, 0.5, r) * 58 + tile(u * 40, v * 40, 40) * 16;
    o[0] = L * 1.05;
    o[1] = L * 0.92;
    o[2] = L * 0.78;
  });

  // ripples for water, stored as slopes
  {
    const N = 256;
    const h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      if (y % 16 === 15) yield;
      for (let x = 0; x < N; x++) h[y * N + x] = tileFbm((x / N) * 8, (y / N) * 14, 56, 4);
    }
    t.ripple = yield* dataTex(N, (u, v, o) => {
      const x = Math.round(u * N);
      const y = Math.round(v * N);
      const w = (a, b) => h[((b + N) % N) * N + ((a + N) % N)];
      o[0] = 127.5 + (w(x + 1, y) - w(x - 1, y)) * 700;
      o[1] = 127.5 + (w(x, y + 1) - w(x, y - 1)) * 700;
      o[2] = 255;
    }, { srgb: false });
  }

  // a fir branch seen from above: a stem with side twigs packed with needles
  yield;
  t.fir = cutout(256, 256, (g, w, h) => {
    g.lineCap = 'round';
    const needles = (x, y, a, len, scale) => {
      const n = Math.floor(len / 2.1);
      for (let i = 0; i < n; i++) {
        const f = i / n;
        const px = x + Math.cos(a) * len * f;
        const py = y + Math.sin(a) * len * f;
        for (const s of [-1, 1]) {
          const na = a + s * (0.75 + rnd() * 0.35);
          const nl = (7 + rnd() * 6) * scale * (1 - f * 0.45);
          const v = 0.62 + f * 0.42 + rnd() * 0.3;
          g.strokeStyle = rgb(56 * v, 80 * v, 45 * v);
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
          g.stroke();
        }
      }
    };
    const rows = 13;
    for (let i = 0; i < rows; i++) {
      const f = i / rows;
      const y = h * (0.97 - f * 0.9);
      const len = w * 0.47 * Math.pow(1 - f, 0.7) * (0.5 + 0.5 * sstep(0, 0.22, f)) * (0.85 + rnd() * 0.25);
      for (const s of [-1, 1]) {
        const a = -Math.PI / 2 + s * (0.92 - f * 0.25);
        g.strokeStyle = '#3c3022';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(w / 2, y);
        g.lineTo(w / 2 + Math.cos(a) * len, y + Math.sin(a) * len);
        g.stroke();
        needles(w / 2, y, a, len, 1);
      }
    }
    needles(w / 2, h * 0.99, -Math.PI / 2, h * 0.96, 1.1);
  });

  // a spray of broad leaves on thin twigs
  yield;
  t.leaf = cutout(256, 256, (g, w, h) => {
    const twigs = [];
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + rnd() * 0.4;
      const len = w * (0.24 + rnd() * 0.2);
      twigs.push([a, len]);
      g.strokeStyle = '#4b3f2c';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(w / 2, h / 2);
      g.lineTo(w / 2 + Math.cos(a) * len, h / 2 + Math.sin(a) * len);
      g.stroke();
    }
    for (let i = 0; i < 230; i++) {
      const [a, len] = twigs[i % twigs.length];
      const f = Math.sqrt(rnd());
      const x = w / 2 + Math.cos(a) * len * f + (rnd() - 0.5) * 34;
      const y = h / 2 + Math.sin(a) * len * f + (rnd() - 0.5) * 34;
      const v = 0.6 + (i / 230) * 0.4 + rnd() * 0.22;
      const rot = rnd() * Math.PI * 2;
      const l = 7 + rnd() * 6;
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = rgb((88 + rnd() * 22) * v, (110 + rnd() * 12) * v, (46 + rnd() * 10) * v);
      g.beginPath();
      g.moveTo(-l, 0);
      g.quadraticCurveTo(0, -l * 0.62, l, 0);
      g.quadraticCurveTo(0, l * 0.62, -l, 0);
      g.fill();
      g.strokeStyle = rgb(120 * v, 140 * v, 80 * v, 0.5);
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(-l, 0);
      g.lineTo(l, 0);
      g.stroke();
      g.restore();
    }
  });

  // side views for the far forest: conifers on the left half, a leafy tree on the right
  yield;
  t.far = cutout(512, 256, (g, w, h) => {
    paintConifer(g, 20, 128, h);
    paintConifer(g, 140, 116, h);
    paintBroadleaf(g, w / 2 + 8, w / 2 - 16, h);
  });
  yield;
  t.conifer = cutout(256, 512, (g, w, h) => paintConifer(g, 0, w, h));

  // a clump of grass blades with a few seed heads
  yield;
  t.tuft = cutout(256, 128, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 135; i++) {
      const x = w * (0.08 + rnd() * 0.84);
      const edge = 1 - Math.pow(Math.abs(x / w - 0.5) * 2, 3) * 0.55;
      const H = h * (0.4 + rnd() * 0.56) * edge;
      const lean = (rnd() - 0.5) * 46;
      const v = 0.6 + (i / 135) * 0.45 + rnd() * 0.2;
      const dry = rnd() < 0.2;
      const grad = g.createLinearGradient(0, h, 0, h - H);
      const c0 = dry ? [112, 102, 62] : [64, 78, 35];
      const c1 = dry ? [150, 138, 88] : [98, 114, 54];
      grad.addColorStop(0, rgb(c0[0] * v * 0.72, c0[1] * v * 0.72, c0[2] * v * 0.72));
      grad.addColorStop(1, rgb(c1[0] * v, c1[1] * v, c1[2] * v));
      g.fillStyle = grad;
      const bw = 1.6 + rnd() * 1.7;
      g.beginPath();
      g.moveTo(x - bw, h + 2);
      g.quadraticCurveTo(x - bw * 0.7 + lean * 0.2, h - H * 0.6, x + lean, h - H);
      g.quadraticCurveTo(x + bw * 0.9 + lean * 0.25, h - H * 0.55, x + bw, h + 2);
      g.fill();
    }
  });

  return t;
});

/* How damp the road is. In the forest it never dries; elsewhere the last shower left wet stretches. */
const DAMP = {
  normal: { sunny: 0.3, cloudy: 0.48, sunset: 0.34, evening: 0.45 },
  daytona: { sunny: 0.2, cloudy: 0.34, sunset: 0.3, evening: 0.62 },
  mountain: { sunny: 0.42, cloudy: 0.58, sunset: 0.44, evening: 0.55 },
  forest: { sunny: 0.85, cloudy: 0.85, sunset: 0.85, evening: 0.85 },
};
export const dampness = (scenery, weatherName) => (weatherName === 'rainy' ? 1 : weatherName === 'snowy' ? 0 : DAMP[scenery]?.[weatherName] ?? 0);

/* ── Shader helpers ──────────────────────────────────────── */

const MACRO_GLSL = /* glsl */ `
  uniform sampler2D tNoise;
  // slow colour drift over the land: lush patches, dry patches, bare spots
  vec3 grassTint( vec2 p, out float dry ) {
    vec3 a = texture2D( tNoise, p * 0.0031 ).rgb;
    vec3 b = texture2D( tNoise, p * 0.017 + 0.37 ).rgb;
    dry = smoothstep( 0.42, 0.72, a.r * 0.62 + b.g * 0.42 );
    vec3 lush = vec3( 0.86, 1.0, 0.72 );
    vec3 straw = vec3( 1.42, 1.2, 0.98 );
    return mix( lush, straw, dry * 0.75 ) * ( 0.72 + b.r * 0.55 );
  }
`;

// keep cut-out leaves solid when they shrink in the distance
const COVERAGE_GLSL = /* glsl */ `
  vec2 cvX = dFdx( vMapUv * uTexSize );
  vec2 cvY = dFdy( vMapUv * uTexSize );
  float cvMip = max( 0.0, 0.5 * log2( max( dot( cvX, cvX ), dot( cvY, cvY ) ) ) );
  diffuseColor.a = clamp( diffuseColor.a * ( 1.0 + cvMip * 0.32 ), 0.0, 1.0 );
`;

/* Leaves and grass: soft two-sided light from the plant's own normals, light shining
   through from behind, wind sway and snow cover. */
export function foliageMaterial(map, { sway = 0.02, alphaTest = 0.42, through = 0.55, size = [256, 256], snowTop = 0.75, instanceVary = true } = {}) {
  const mat = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest });
  // leaves are too fine for soft shadow edges, and many lie behind each other
  mat.defines = { ONE_TAP: '' };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = NATURE.uTime;
    s.uniforms.uSnow = NATURE.uSnow;
    s.uniforms.uSunDir = NATURE.uSunDir;
    s.uniforms.uSunCol = NATURE.uSunCol;
    s.uniforms.uTexSize = { value: new THREE.Vector2(...size) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        varying vec3 vFolW;
        varying vec3 vFolN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 folO = instanceMatrix[3].xyz;
          float folP = folO.x * 0.21 + folO.z * 0.17;
          float folH = max( position.y, 0.0 );
          float folS = ${sway.toFixed(4)} * folH;
          transformed.x += folS * ( sin( uTime * 1.15 + folP ) + 0.45 * sin( uTime * 2.9 + folP * 2.3 + position.z * 1.4 ) );
          transformed.z += folS * 0.7 * sin( uTime * 1.43 + folP * 1.3 + position.x * 1.2 );
        #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 fw = vec4( transformed, 1.0 );
          vec3 fn = objectNormal;
          #ifdef USE_INSTANCING
            fw = instanceMatrix * fw;
            fn = mat3( instanceMatrix ) * fn;
          #endif
          vFolW = ( modelMatrix * fw ).xyz;
          vFolN = normalize( mat3( modelMatrix ) * fn );
        }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSnow;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform vec2 uTexSize;
        varying vec3 vFolW;
        varying vec3 vFolN;`)
      .replace('#include <alphatest_fragment>', `${COVERAGE_GLSL}
        #include <alphatest_fragment>
        {
          float cap = smoothstep( -0.05, 0.75, vFolN.y + ( diffuseColor.g - 0.12 ) * 1.6 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.84, 0.88, 0.94 ), uSnow * cap * ${snowTop.toFixed(2)} );
        }`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // the plant's rounded normals hold for both faces of a leaf
        normal = normalize( vNormal );`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 vd = normalize( vFolW - cameraPosition );
          float back = pow( max( dot( vd, uSunDir ), 0.0 ), 3.0 );
          outgoingLight += diffuseColor.rgb * uSunCol * back * ${through.toFixed(2)};
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `fol:${sway}:${through}:${snowTop}:${instanceVary}`;
  return mat;
}

/* The land itself: turf, bare rock on steep faces, scree, and snow on high ground.
   litter: a picture of fallen leaves; with it the land is a forest floor of leaves and moss. */
export function landMaterial({ snowLine = 1e4, rockiness = 0, mow = 0, forest = 0, side = THREE.FrontSide, grassAmt = 1, litter = null } = {}) {
  const t = natureTextures();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side });
  mat.userData.uSnowLine = { value: snowLine };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uSnow: NATURE.uSnow,
      uWet: NATURE.uWet,
      tNoise: { value: t.noise },
      tGrass: { value: t.grass },
      tRock: { value: t.rock },
      tRelief: { value: reliefTexture() },
      ...(litter && { tLitter: { value: litter } }),
      uSnowLine: mat.userData.uSnowLine,
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aLand;
        varying vec3 vLW;
        varying vec3 vLN;
        varying vec2 vLand;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        {
          vec4 lp = vec4( transformed, 1.0 );
          vec3 ln = objectNormal;
          #ifdef USE_INSTANCING
            lp = instanceMatrix * lp;
            ln = mat3( instanceMatrix ) * ln;
          #endif
          vLW = ( modelMatrix * lp ).xyz;
          vLN = normalize( mat3( modelMatrix ) * ln );
        }
        vLand = aLand;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${MACRO_GLSL}
        uniform sampler2D tGrass;
        uniform sampler2D tRock;
        uniform sampler2D tRelief;
        ${litter ? 'uniform sampler2D tLitter;' : ''}
        uniform float uSnow;
        uniform float uWet;
        uniform float uSnowLine;
        varying vec3 vLW;
        varying vec3 vLN;
        varying vec2 vLand;
        vec3 landN;
        float landH;`)
      .replace('#include <map_fragment>', `
        {
          vec3 N = normalize( vLN );
          ${side === THREE.DoubleSide ? 'if ( ! gl_FrontFacing ) N = -N;' : ''}
          float gully = 0.5;
          // mountains read their slope from the baked relief
          if ( vLand.x > 0.001 ) {
            vec3 rl = texture2D( tRelief, vLW.xz / ${RELIEF_SPAN.toFixed(1)} + 0.5 ).rgb;
            vec2 sl = ( rl.rg * 255.0 - 127.5 ) / 9000.0 * vLand.y;
            vec3 B = normalize( vec3( -sl.x, 1.0, -sl.y ) );
            N = normalize( mix( N, B, smoothstep( 0.0, 0.25, vLand.x ) ) );
            gully = rl.b;
          }
          float dist = length( vLW - cameraPosition );
          float dry;
          vec3 tint = grassTint( vLW.xz, dry );
          vec3 n1 = texture2D( tNoise, vLW.xz * 0.0047 ).rgb;
          vec3 n2 = texture2D( tNoise, vLW.xz * 0.043 ).rgb;

          vec3 gA = texture2D( tGrass, vLW.xz * 0.29 ).rgb;
          vec3 gB = texture2D( tGrass, vLW.zx * vec2( 0.071, -0.071 ) + n1.rg * 0.3 ).rgb;
          vec3 grass = mix( gA, gB, clamp( 0.38 + dist * 0.004, 0.38, 0.8 ) ) * tint * 1.25;
          ${mow > 0 ? `
          // mown stripes lean the blades to and from you
          float mowS = smoothstep( -0.12, 0.12, sin( ( vLW.x * 0.8 + vLW.z * 0.6 ) * ${(Math.PI / mow).toFixed(4)} ) );
          grass = mix( gA, gB, 0.4 ) * vec3( 0.84, 1.06, 0.66 ) * mix( 0.8, 1.12, mowS );` : ''}
          landH = dot( gA, vec3( 0.6 ) );
          // worn soil shows in the driest spots
          float soil = smoothstep( 0.62, 0.8, n2.g * 0.6 + dry * 0.42 ) * ${mow > 0 ? '0.0' : '0.55'};
          grass = mix( grass, vec3( 0.17, 0.125, 0.078 ) * ( 0.6 + n2.b ), soil );

          ${litter ? `
          // fallen leaves and needles, with moss where the damp stays
          vec3 lfA = texture2D( tLitter, vLW.xz * 0.34 ).rgb;
          vec3 lfB = texture2D( tLitter, vLW.zx * vec2( 0.093, -0.093 ) + n1.rg * 0.4 ).rgb;
          vec3 moss = vec3( 0.07, 0.1, 0.026 ) * ( 0.5 + gA.g * 5.0 ) * ( 0.62 + n2.b * 0.7 );
          float mossM = smoothstep( 0.44, 0.62, n2.r * 0.55 + n1.g * 0.28 + n2.b * 0.22 );
          grass = mix( mix( lfA, lfB, clamp( 0.25 + dist * 0.01, 0.25, 0.85 ) ) * ( 0.6 + n2.b * 0.7 ), moss, mossM * 0.9 );` : ''}

          // rock, laid on from three sides so cliffs do not smear
          float slope = 1.0 - N.y;
          float edge = slope + ( n2.r - 0.5 ) * 0.3 + ${rockiness.toFixed(2)};
          vec4 rk = vec4( 0.2, 0.2, 0.2, 0.5 );
          vec4 rf = rk;
          // the six rock samples are only taken where rock or high snow can show
          vec3 dX = dFdx( vLW );
          vec3 dY = dFdy( vLW );
          if ( edge > 0.07 || vLW.y > uSnowLine - 130.0 ${grassAmt < 1 ? '|| true' : ''} ) {
          vec3 w = pow( abs( N ), vec3( 4.0 ) );
          w /= w.x + w.y + w.z;
          float rs = 0.075;
          rk = textureGrad( tRock, vLW.zy * rs, dX.zy * rs, dY.zy * rs ) * w.x
            + textureGrad( tRock, vLW.xz * rs, dX.xz * rs, dY.xz * rs ) * w.y
            + textureGrad( tRock, vLW.xy * rs, dX.xy * rs, dY.xy * rs ) * w.z;
          float rl2 = 0.013;
          rf = textureGrad( tRock, vLW.zy * rl2, dX.zy * rl2, dY.zy * rl2 ) * w.x
            + textureGrad( tRock, vLW.xz * rl2, dX.xz * rl2, dY.xz * rl2 ) * w.y
            + textureGrad( tRock, vLW.xy * rl2, dX.xy * rl2, dY.xy * rl2 ) * w.z;
          }
          vec3 rock = mix( rk.rgb, rf.rgb, clamp( 0.35 + dist * 0.0018, 0.35, 0.85 ) );
          rock *= mix( vec3( 0.92, 0.95, 1.0 ), vec3( 1.1, 1.02, 0.9 ), n1.b ) * ( 0.8 + n1.g * 0.45 );

          float rockM = smoothstep( 0.2, 0.42, edge + ( rf.a - 0.5 ) * 0.25 );
          ${grassAmt < 1 ? `rockM = max( rockM, ${(1 - grassAmt).toFixed(2)} );` : ''}
          ${forest > 0 ? `
          // distant woodland: dark mottled canopy on the lower slopes
          float woods = smoothstep( 0.03, 0.2, vLand.x ) * smoothstep( 0.46, 0.2, slope ) * smoothstep( 0.32, 0.56, n1.r * 0.6 + n2.g * 0.45 )
            * smoothstep( uSnowLine + 10.0, uSnowLine - 90.0, vLW.y );
          grass = mix( grass, vec3( 0.036, 0.055, 0.026 ) * ( 0.55 + n2.b * 1.1 + gA.g ), woods * ${forest.toFixed(2)} );` : ''}
          vec3 col = mix( grass, rock, rockM );
          landH = mix( landH, rk.a * 1.6, rockM );
          ${litter ? `
          // moss grows on the flat side of damp stone
          col = mix( col * mix( 1.0, 0.52, rockM ), moss, rockM * 0.85 * smoothstep( 0.42, 0.78, N.y + ( n2.r - 0.5 ) * 0.9 + ( rk.a - 0.5 ) * 0.5 ) );` : ''}
          col *= 0.62 + 0.76 * clamp( gully, 0.0, 1.0 );

          // snow settles on high ground and flat ledges, less on sheer faces
          float hs = smoothstep( uSnowLine - 26.0, uSnowLine + 34.0, vLW.y + ( n1.g - 0.5 ) * 120.0 + ( rf.a - 0.5 ) * 50.0 );
          float snowM = max( hs, uSnow ) * smoothstep( 0.62, 0.3, slope - ( rk.a - 0.5 ) * 0.22 );
          vec3 snowC = vec3( 0.83, 0.88, 0.95 ) * ( 0.9 + n2.r * 0.16 );
          col = mix( col, snowC, clamp( snowM, 0.0, 1.0 ) );
          landH = mix( landH, n2.b * 0.5, snowM );
          col *= 1.0 - uWet * 0.3;
          landN = N;
          diffuseColor.rgb *= col;
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * ( 1.0 - uWet * 0.35 );`)
      .replace('#include <normal_fragment_maps>', `
        {
          normal = normalize( ( viewMatrix * vec4( landN, 0.0 ) ).xyz );
          // small bumps from the surface height, only where they can be seen
          float bd = length( vViewPosition );
          float bs = 0.16 * ( 1.0 - smoothstep( 20.0, 170.0, bd ) );
          if ( bs > 0.001 ) {
            vec3 sx = dFdx( - vViewPosition );
            vec3 sy = dFdy( - vViewPosition );
            vec3 r1 = cross( sy, normal );
            vec3 r2 = cross( normal, sx );
            float det = dot( sx, r1 );
            vec3 grad = sign( det ) * ( dFdx( landH ) * r1 + dFdy( landH ) * r2 );
            // the sides of a crack stay soft: too steep, and they turn black pixel by pixel
            vec3 lean = grad * bs / max( abs( det ), 1e-9 );
            normal = normalize( normal - lean / ( 1.0 + 1.9 * length( lean ) ) );
          }
        }`);
  };
  mat.customProgramCacheKey = () => `land:${rockiness}:${mow}:${forest}:${side}:${grassAmt}:${!!litter}`;
  return mat;
}

/* Breaks up the repeat of a tiled road or gravel texture with slow stains and wear. */
export function weather(mat, amount = 0.35) {
  const t = natureTextures();
  mat.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: t.noise };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWthr;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWthr = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tNoise;\nvarying vec3 vWthr;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 a = texture2D( tNoise, vWthr.xz * 0.011 ).rgb;
          vec3 b = texture2D( tNoise, vWthr.xz * 0.083 ).rgb;
          diffuseColor.rgb *= 1.0 + ( a.r + b.g - 1.0 ) * ${(amount * 2).toFixed(3)};
        }`);
  };
  mat.customProgramCacheKey = () => `weather:${amount}`;
  return mat;
}

/* How water lies on a road after rain: green is the roughness (glassy pools, a thin film on the
   stones, and drier crowns), blue is how deep the water stands. */
const dampSteps = shared(function* damp() {
  return yield* dataTex(256, (u, v, o) => {
    const hollow = tileFbm(u * 5 + 2.2, v * 5 + 6.1, 5, 5) * 0.72 + tileFbm(u * 17, v * 17 + 3.3, 17, 3) * 0.28;
    const pool = sstep(0.5, 0.6, hollow);
    const grain = tileFbm(u * 64, v * 64, 64, 2);
    o[0] = hollow * 255;
    o[1] = ((1 - pool) * (0.3 + grain * 0.34 + sstep(0.5, 0.32, hollow) * 0.2) + pool * 0.05) * 255;
    o[2] = pool * 255;
  }, { srgb: false });
});

/* A road that can be damp: mat.userData.uDamp goes from 0 (dry, as painted) to 1 (rain).
   How much it mirrors goes into the alpha of the picture, for the reflections in post.js. */
export function* dampRoad(mat, amount = 0.2) {
  const damp = yield* dampSteps();
  const uDamp = mat.userData.uDamp = { value: 0 };
  weather(mat, amount);
  const stains = mat.onBeforeCompile;
  mat.onBeforeCompile = (s) => {
    stains(s);
    s.uniforms.tDamp = { value: damp };
    s.uniforms.uDamp = uDamp;
    s.fragmentShader = s.fragmentShader
      .replace('uniform sampler2D tNoise;', `uniform sampler2D tNoise;
        uniform sampler2D tDamp;
        uniform float uDamp;
        float dampK;
        float dampR;`)
      .replace('#include <roughnessmap_fragment>', `
        dampK = 0.0;
        dampR = 1.0;
        if ( uDamp > 0.0 ) {
          // two sizes of the same map, so the pools never repeat along the road
          vec4 d1 = texture2D( tDamp, vWthr.xz * 0.061 );
          vec4 d2 = texture2D( tDamp, vWthr.zx * vec2( 0.0193, -0.0193 ) + 0.41 );
          // tyres have worn shallow ruts that hold the water
          float rut = smoothstep( 0.07, 0.0, abs( abs( vMapUv.x - 0.5 ) - 0.23 ) );
          float pool = clamp( d1.b * smoothstep( 0.3, 0.5, d2.r + rut * 0.14 ) + d2.b * 0.75, 0.0, 1.0 );
          // a drying road is wet in stretches, with water left in the deepest pools
          float dry = texture2D( tDamp, vWthr.xz * 0.0071 + 0.17 ).r + ( d2.r - 0.5 ) * 0.4;
          float wet = smoothstep( 0.66 - uDamp * 0.62, 0.8 - uDamp * 0.62, dry );
          pool *= wet * min( 1.0, uDamp * 2.2 );
          dampK = mix( uDamp * wet * ( 0.5 + 0.3 * ( 1.0 - d1.g ) ), 1.0, pool );
          dampR = mix( d1.g, 0.05, pool );
          diffuseColor.rgb *= 1.0 - dampK * 0.42;
        }
        float roughnessFactor = mix( roughness, dampR, max( uDamp * step( 0.001, dampK ), dampK ) );`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.a = 1.0 - dampK * 0.95;`);
  };
  mat.customProgramCacheKey = () => `damp:${amount}`;
  return mat;
}

/* ── Terrain ─────────────────────────────────────────────── */

/* One land mesh from the infield to the far peaks. It stays level (at `base`) near the
   circuit and rises into mountains farther out. */
export function* buildTerrain(track, {
  base = 0, amp = 330, near = 120, far = 1050, roll = 7, radius = 2700, floorCut = 0.16, material,
} = {}) {
  let cx = 0;
  let cz = 0;
  for (const s of track.samples) { cx += s.p.x; cz += s.p.z; }
  cx /= track.count;
  cz /= track.count;
  let reach = 0;
  for (const s of track.samples) reach = Math.max(reach, Math.hypot(s.p.x - cx, s.p.z - cz));

  const maskAt = (x, z) => {
    const r = Math.hypot(x - cx, z - cz);
    const d = r > reach + far ? r - reach : track.trackDist(x, z, 5);
    return { m: sstep(near, far, d), d };
  };
  const shape = (x, z, m) => {
    const R = relief(x, z, 7);
    const up = Math.max(0, R - floorCut);
    const hills = roll * sstep(0, 0.12, m) * (tileFbm(x * 0.006 + 90, z * 0.006 + 90, 256, 3) - 0.35);
    return base + hills + up * amp * m;
  };
  const heightAt = (x, z) => {
    const { m } = maskAt(x, z);
    return m <= 0 ? base : shape(x, z, m);
  };

  const rings = 130;
  const segs = 300;
  const pos = new Float32Array((rings + 1) * (segs + 1) * 3);
  const land = new Float32Array((rings + 1) * (segs + 1) * 2);
  const idx = [];
  for (let j = 0; j <= rings; j++) {
    yield;
    const f = j / rings;
    const r = radius * (0.35 * f + 0.65 * f * f);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const { m } = maskAt(x, z);
      const o = j * (segs + 1) + i;
      pos[o * 3] = x;
      pos[o * 3 + 1] = m <= 0 ? base : shape(x, z, m);
      pos[o * 3 + 2] = z;
      land[o * 2] = m;
      land[o * 2 + 1] = m * amp;
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i;
      const c = a + segs + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  yield;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aLand', new THREE.BufferAttribute(land, 2));
  geo.setIndex(idx);
  yield;
  geo.computeVertexNormals();
  yield;
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, heightAt, maskAt, centre: { x: cx, z: cz }, reach };
}

/* ── Trees ───────────────────────────────────────────────── */

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* A flat card with its own rounded normals. origin at one edge, reaching along `dir`. */
export function card(list, o, dir, side, normal, uv = [0, 0, 1, 1]) {
  const a = o.clone().addScaledVector(side, -0.5);
  const b = o.clone().addScaledVector(side, 0.5);
  const c = b.clone().add(dir);
  const d = a.clone().add(dir);
  const [u0, v0, u1, v1] = uv;
  const n = list.pos.length / 3;
  for (const p of [a, b, c, d]) list.pos.push(p.x, p.y, p.z);
  for (const p of [a, b, c, d]) {
    const nn = normal(p);
    list.nor.push(nn.x, nn.y, nn.z);
  }
  list.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  list.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
}
export const cards = () => ({ pos: [], nor: [], uv: [], idx: [] });
export function toGeo(l) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(l.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(l.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(l.uv, 2));
  g.setIndex(l.idx);
  return g;
}

export function limbGeo(from, to, r0, r1, sides = 7) {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
  g.translate(from.x, from.y, from.z);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * len * 0.7);
  return g;
}

/* Fir about 10 m tall: whorls of drooping branches around a tapering trunk. */
export function firGeometry() {
  const H = 10;
  const trunk = limbGeo(V(0, -0.4, 0), V(0, H * 0.97, 0), 0.2, 0.025, 7);
  const l = cards();
  const norm = (p) => V(p.x, 0.55 + p.y * 0.02, p.z).normalize();
  const tiers = 15;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 1.15 + t * (H - 1.9);
    const reach = 2.25 * Math.pow(1 - t, 0.85) + 0.3;
    const n = Math.round(8 - t * 3);
    const twist = i * 2.4;
    for (let k = 0; k < n; k++) {
      const a = twist + (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
      const out = V(Math.cos(a), 0, Math.sin(a));
      const droop = 0.36 - t * 0.55 + (rnd() - 0.5) * 0.18;
      const len = reach * (0.85 + rnd() * 0.3);
      const dir = V(out.x * Math.cos(droop), -Math.sin(droop), out.z * Math.cos(droop)).multiplyScalar(len);
      const flat = V(-out.z, 0, out.x);
      // two leaves of the branch folded like a roof, so it has depth from every side
      for (const roll of [0.6, -0.6]) {
        const side = flat.clone().multiplyScalar(Math.cos(roll)).add(V(0, Math.sin(roll), 0)).multiplyScalar(len * 0.82);
        card(l, V(0, y + (rnd() - 0.5) * 0.25, 0), dir, side, norm);
      }
    }
  }
  return { trunk, leaves: toGeo(l) };
}

/* The painted core gives the fir a dense heart. */
export function firCore() {
  const l = cards();
  const norm = (p) => V(p.x * 0.8, 0.6, p.z * 0.8).normalize();
  for (const a of [0.3, 0.3 + Math.PI / 2]) {
    card(l, V(0, 0.75, 0), V(0, 9.45, 0), V(Math.cos(a) * 3.3, 0, Math.sin(a) * 3.3), norm);
  }
  return toGeo(l);
}

/* Broadleaf tree about 9 m tall: forked limbs carrying clouds of leaves. */
function oakGeometry() {
  const woods = [limbGeo(V(0, -0.4, 0), V(0.1, 2.9, 0.05), 0.3, 0.2, 9)];
  const blobs = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
    const out = i === 0 ? 0.25 : 1.35 + rnd() * 0.75;
    const y = i === 0 ? 7.4 : 4.7 + rnd() * 1.9;
    const tip = V(Math.cos(a) * out, y, Math.sin(a) * out);
    woods.push(limbGeo(V(0.08, 2.3 + rnd() * 0.6, 0.04), tip, 0.13, 0.03, 6));
    blobs.push([tip, 1.45 + rnd() * 0.5]);
  }
  blobs.push([V(0, 6.1, 0), 1.9]);
  const l = cards();
  const heart = V(0, 5.3, 0);
  const norm = (p) => {
    const d = p.clone().sub(heart);
    d.y = d.y * 0.9 + 0.5;
    return d.normalize();
  };
  for (const [c, r] of blobs) {
    const m = 25;
    for (let k = 0; k < m; k++) {
      // leaves sit on the outside of each cloud
      const y = 1 - (2 * (k + 0.5)) / m;
      const rr = Math.sqrt(1 - y * y);
      const a = k * 2.39996;
      const d = V(Math.cos(a) * rr, y * 0.82, Math.sin(a) * rr);
      const p = c.clone().addScaledVector(d, r * (0.62 + rnd() * 0.38));
      const s = 1.5 + rnd() * 0.75;
      const e1 = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      const nn = d.clone().add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
      const side = e1.cross(nn).normalize();
      const up = nn.clone().cross(side).normalize();
      card(l, p.clone().addScaledVector(up, -s / 2), up.multiplyScalar(s), side.multiplyScalar(s), norm);
    }
  }
  return { trunk: mergeGeometries(woods), leaves: toGeo(l) };
}

/* A low shrub made of the same leaf sprays. */
export function shrubGeometry() {
  const l = cards();
  const norm = (p) => V(p.x, p.y * 0.7 + 0.45, p.z).normalize();
  for (let k = 0; k < 22; k++) {
    const y = (k + 0.5) / 22;
    const rr = Math.sqrt(1 - y * y);
    const a = k * 2.39996;
    const p = V(Math.cos(a) * rr * 0.72, y * 0.72 + 0.08, Math.sin(a) * rr * 0.72);
    const s = 0.72 + rnd() * 0.35;
    const nn = p.clone().add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.7)).normalize();
    const side = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(nn).normalize();
    const up = nn.clone().cross(side).normalize();
    card(l, p.clone().addScaledVector(up, -s / 2), up.multiplyScalar(s), side.multiplyScalar(s), norm);
  }
  return toGeo(l);
}

/* Far tree: two crossed pictures. kind 0..2 picks the picture. */
export function farGeometry(kind) {
  const l = cards();
  const uv = [[0.04, 0, 0.29, 1], [0.273, 0, 0.5, 1], [0.515, 0, 0.985, 1]][kind];
  const w = kind === 2 ? 8.6 : 4.8;
  const h = kind === 2 ? 9 : 10;
  const norm = (p) => V(p.x * 0.12, 0.8, p.z * 0.12).normalize();
  for (const a of [0.4, 0.4 + Math.PI / 2]) card(l, V(0, -0.2, 0), V(0, h, 0), V(Math.cos(a) * w, 0, Math.sin(a) * w), norm, uv);
  return toGeo(l);
}

const _d = new THREE.Object3D();
const _c = new THREE.Color();

export function plant(geo, mat, spots, { cast = false, receive = false, tint = null, cull = false } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  mesh.count = spots.length;
  spots.forEach((s, i) => {
    _d.position.set(s.x, s.y, s.z);
    _d.rotation.set(s.tilt || 0, s.rot, 0);
    _d.scale.set(s.scale * (s.wide || 1), s.scale, s.scale * (s.wide || 1));
    _d.updateMatrix();
    mesh.setMatrixAt(i, _d.matrix);
    if (tint) mesh.setColorAt(i, tint(_c, s));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  // far trees stand all round the circuit, so that group is always partly in view
  mesh.frustumCulled = cull;
  return mesh;
}

/* Plants split into square plots, so plots behind the camera or outside the shadow
   area cost nothing. */
export function plots(list, size = 110) {
  const cells = new Map();
  for (const s of list) {
    const key = `${Math.floor(s.x / size)}|${Math.floor(s.z / size)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(s);
  }
  return [...cells.values()];
}

/* near: [{x,y,z,scale,kind:'fir'|'oak'}], far: same fields; shrubs: [{x,y,z,scale}] */
export function* buildForest({ near = [], far = [], shrubs = [] }) {
  const t = natureTextures();
  const group = new THREE.Group();
  group.name = 'forest';
  const spin = (s) => ({ rot: rnd() * Math.PI * 2, tilt: (rnd() - 0.5) * 0.05, wide: 0.88 + rnd() * 0.3, ...s });
  const bark = new THREE.MeshLambertMaterial({ map: t.bark });
  const tint = (c) => {
    const v = 0.78 + rnd() * 0.44;
    return c.setRGB(v * (0.92 + rnd() * 0.24), v, v * (0.82 + rnd() * 0.24));
  };

  const firs = near.filter((s) => s.kind !== 'oak').map(spin);
  const oaks = near.filter((s) => s.kind === 'oak').map(spin);
  if (firs.length) {
    const g = firGeometry();
    const leafMat = foliageMaterial(t.fir, { sway: 0.006, alphaTest: 0.38, through: 0.35 });
    const core = firCore();
    const coreMat = foliageMaterial(t.conifer, { sway: 0.006, alphaTest: 0.4, through: 0.2, size: [256, 512] });
    for (const plot of plots(firs)) {
      yield;
      group.add(plant(g.trunk, bark, plot, { receive: true, cull: true }));
      group.add(plant(g.leaves, leafMat, plot, { cast: true, receive: true, tint, cull: true }));
      group.add(plant(core, coreMat, plot, { tint: (c) => c.setRGB(0.72, 0.74, 0.7), cull: true }));
    }
  }
  if (oaks.length) {
    // two different trees, so a row never looks copied
    const half = Math.ceil(oaks.length / 2);
    const leafMat = foliageMaterial(t.leaf, { sway: 0.011, alphaTest: 0.4, through: 0.75, snowTop: 0.6 });
    for (const part of [oaks.slice(0, half), oaks.slice(half)]) {
      if (!part.length) continue;
      yield;
      const g = oakGeometry();
      for (const plot of plots(part)) {
        yield;
        group.add(plant(g.trunk, bark, plot, { cast: true, receive: true, cull: true }));
        group.add(plant(g.leaves, leafMat, plot, { cast: true, receive: true, tint, cull: true }));
      }
    }
  }
  if (far.length) {
    const mat = foliageMaterial(t.far, { sway: 0.002, alphaTest: 0.4, through: 0.3, size: [512, 256] });
    const lists = [[], [], []];
    far.forEach((s) => lists[s.kind === 'oak' ? 2 : rnd() < 0.5 ? 0 : 1].push(spin(s)));
    for (const [k, list] of lists.entries()) {
      yield;
      if (list.length) group.add(plant(farGeometry(k), mat, list, { tint }));
    }
  }
  yield;
  if (shrubs.length) {
    const mat = foliageMaterial(t.leaf, { sway: 0.02, alphaTest: 0.4, through: 0.6 });
    const geo = shrubGeometry();
    for (const plot of plots(shrubs.map(spin), 160)) group.add(plant(geo, mat, plot, { cast: true, receive: true, tint, cull: true }));
  }
  return group;
}

/* ── Grass ───────────────────────────────────────────────── */

const GRASS_REACH = { low: 0, medium: 62, high: 105 };

/* Standing grass beside the circuit, in chunks along the lap. Only chunks close to the
   camera are drawn. rows: [{ x, y, z }] grouped by chunk. */
export class GrassField {
  constructor(chunks, { height = 0.42 } = {}) {
    const t = natureTextures();
    this.group = new THREE.Group();
    this.group.name = 'grass';
    this.chunks = [];
    this.reach = GRASS_REACH.high;
    this.uReach = { value: this.reach };

    // three crossed cards; the normals point up so the clumps take the ground's light
    const l = cards();
    const up = () => V(0, 1, 0);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      card(l, V(Math.sin(a) * 0.05, -0.03, Math.cos(a) * 0.05), V(0, 1, 0), V(Math.cos(a) * 1.35, 0, Math.sin(a) * 1.35), up);
    }
    const base = toGeo(l);

    const mat = new THREE.MeshLambertMaterial({ map: t.tuft, side: THREE.DoubleSide, alphaTest: 0.35 });
    mat.defines = { ONE_TAP: '' };
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uTime: NATURE.uTime,
        uSnow: NATURE.uSnow,
        uWet: NATURE.uWet,
        uSunDir: NATURE.uSunDir,
        uSunCol: NATURE.uSunCol,
        uReach: this.uReach,
        tNoise: { value: t.noise },
        uTexSize: { value: new THREE.Vector2(256, 128) },
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          ${MACRO_GLSL}
          attribute vec4 aSpot; // x, y, z, seed
          uniform float uTime;
          uniform float uReach;
          varying vec3 vTint;
          varying vec3 vGW;
          varying float vTip;`)
        .replace('#include <begin_vertex>', `
          float sd = aSpot.w;
          float ca = cos( sd * 43.0 );
          float sa = sin( sd * 43.0 );
          vec3 p = position;
          p.xz = mat2( ca, sa, -sa, ca ) * p.xz;
          float gd = distance( cameraPosition.xz, aSpot.xz );
          // clumps shrink into the turf toward the edge of the field, at mixed distances
          float keep = 1.0 - smoothstep( uReach * ( 0.45 + fract( sd * 7.7 ) * 0.4 ), uReach * ( 0.62 + fract( sd * 7.7 ) * 0.38 ), gd );
          float dryG;
          vTint = grassTint( aSpot.xz, dryG );
          float hgt = ${height.toFixed(2)} * ( 0.55 + fract( sd * 3.1 ) * 0.85 ) * ( 0.75 + dryG * 0.6 ) * keep;
          p *= vec3( 0.75 + fract( sd * 5.3 ) * 0.6, hgt, 0.75 + fract( sd * 5.3 ) * 0.6 ) * step( 0.02, keep );
          float gust = sin( uTime * 1.7 + aSpot.x * 0.16 + aSpot.z * 0.11 ) * 0.5 + sin( uTime * 4.1 + aSpot.x * 0.9 + sd * 9.0 ) * 0.22;
          p.x += position.y * hgt * gust * 0.34;
          p.z += position.y * hgt * gust * 0.2;
          vTip = position.y;
          vec3 transformed = p + aSpot.xyz;
          vGW = transformed;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uSnow;
          uniform float uWet;
          uniform vec3 uSunDir;
          uniform vec3 uSunCol;
          uniform vec2 uTexSize;
          varying vec3 vTint;
          varying vec3 vGW;
          varying float vTip;`)
        .replace('#include <alphatest_fragment>', `${COVERAGE_GLSL}
          #include <alphatest_fragment>
          diffuseColor.rgb *= vTint * ( 0.85 + 0.75 * vTip );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.8, 0.85, 0.92 ), uSnow * ( 0.35 + 0.55 * vTip ) );
          diffuseColor.rgb *= 1.0 - uWet * 0.25;`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal = normalize( vNormal );`)
        .replace('#include <opaque_fragment>', `
          {
            vec3 vd = normalize( vGW - cameraPosition );
            outgoingLight += diffuseColor.rgb * uSunCol * pow( max( dot( vd, uSunDir ), 0.0 ), 3.0 ) * 0.6 * vTip;
          }
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => `grass:${height}`;
    this.material = mat;

    for (const spots of chunks) {
      if (!spots.length) continue;
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, base.attributes[k]);
      const a = new Float32Array(spots.length * 4);
      const box = new THREE.Box3();
      spots.forEach((s, i) => {
        a[i * 4] = s.x;
        a[i * 4 + 1] = s.y;
        a[i * 4 + 2] = s.z;
        a[i * 4 + 3] = rnd();
        box.expandByPoint(_d.position.set(s.x, s.y, s.z));
      });
      g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(a, 4));
      g.instanceCount = spots.length;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius += 2;
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      mesh.userData.plot = true;
      this.group.add(mesh);
      this.chunks.push({ mesh, c: g.boundingSphere.center, r: g.boundingSphere.radius });
    }
  }

  setQuality(q) {
    this.reach = GRASS_REACH[q] ?? GRASS_REACH.high;
    this.uReach.value = Math.max(1, this.reach);
  }

  update(cam) {
    for (const k of this.chunks) {
      k.mesh.visible = this.reach > 0 && Math.hypot(cam.x - k.c.x, cam.z - k.c.z) - k.r < this.reach;
    }
  }
}

/* ── Water ───────────────────────────────────────────────── */

export function buildWater(radius, y, centre) {
  const t = natureTextures();
  const mat = new THREE.MeshStandardMaterial({ color: 0x16313a, roughness: 0.09, metalness: 0.0, envMapIntensity: 1.25 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = NATURE.uTime;
    s.uniforms.tRipple = { value: t.ripple };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWat;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWat = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform sampler2D tRipple;\nvarying vec3 vWat;')
      .replace('#include <normal_fragment_maps>', `
        {
          vec2 a = texture2D( tRipple, vWat.xz * 0.021 + vec2( uTime * 0.007, uTime * 0.004 ) ).rg - 0.5;
          vec2 b = texture2D( tRipple, vWat.zx * 0.0063 - vec2( uTime * 0.003, uTime * 0.005 ) ).rg - 0.5;
          vec2 k = ( a + b * 1.3 ) * 0.34;
          normal = normalize( ( viewMatrix * vec4( normalize( vec3( k.x, 1.0, k.y ) ), 0.0 ) ).xyz );
        }`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 0.25;');
  };
  mat.customProgramCacheKey = () => 'water';
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centre.x, y, centre.z);
  mesh.name = 'water';
  return mesh;
}
