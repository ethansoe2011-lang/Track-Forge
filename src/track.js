import * as THREE from 'three';
import { runNow, shared } from './steps.js';
import {
  natureSteps, landMaterial, weather, dampRoad, dampness, buildTerrain, buildForest, buildWater, GrassField,
} from './nature.js';
import { joinParts } from './carkit.js';
import { forestSteps, growForest } from './forest.js';
import { planBrook, growPark, growInfield, growPass } from './roadside.js';

// the land shader is the dearest one: draw it after the cars, trees and walls that hide parts of it
const LAND_ORDER = 5;

const UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ── Track shape helpers ─────────────────────────────────── */

function elevationAt(t) {
  return 2.7 + 1.65 * Math.sin(Math.PI * 4 * t + 0.6) + 0.9 * Math.sin(Math.PI * 6 * t + 2.2);
}

/* ── Deterministic noise for cliffs & mountains ──────────── */

function hash3(ix, iy, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
  n = (n ^ (n >> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smooth3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);
  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3(x, y, z, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (smooth3(x * freq, y * freq, z * freq) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / norm;
}

/* Smooth 0..1 noise used to gather trees into groves. */
const natureNoise = (x, z) => smooth3(x + 300, 0.5, z + 300) * 0.65 + smooth3(x * 2.3 + 70, 0.5, z * 2.3 + 70) * 0.35;

/* ── Procedural textures (shared) ────────────────────────── */

let _maps = null;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return roadPicture(c);
}

function roadPicture(c) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* A road surface: stone chips in bitumen, soft rubbered lines, seams, repairs and worn paint.
   paint: 'edge' for circuit edge lines, 'mountain' adds the double yellow centre line. */
function* roadTex({ base = 74, tint = [1, 1, 1.01], wet = false, snow = false, paint = 'edge', cracks = 5 }) {
  const c = document.createElement('canvas');
  const w = c.width = 1024;
  const h = c.height = 1024;
  const g = c.getContext('2d');
  {
    const col = (v, a = 1) => `rgba(${v * tint[0] | 0},${v * tint[1] | 0},${v * tint[2] | 0},${a})`;
    // ellipse drawn with wrap along the road, so the tile has no visible joint
    const blot = (x, y, rx, ry, rgb, a) => {
      for (const oy of [-h, 0, h]) {
        g.save();
        g.translate(x, y + oy);
        g.scale(rx, ry);
        const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        grad.addColorStop(0, `rgba(${rgb},${a})`);
        grad.addColorStop(0.55, `rgba(${rgb},${a * 0.6})`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = grad;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      }
    };
    g.fillStyle = col(base);
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) blot(Math.random() * w, Math.random() * h, 60 + Math.random() * 150, 90 + Math.random() * 260, Math.random() < 0.55 ? '12,12,13' : '190,188,182', 0.05 + Math.random() * 0.07);
    // rubber laid down where cars run; softest at its edges
    for (const [x, wd, a] of [[0.27, 0.075, 0.34], [0.38, 0.06, 0.24], [0.62, 0.06, 0.24], [0.73, 0.075, 0.34]]) {
      const rubber = snow ? '52,56,62' : '14,14,15';
      const grad = g.createLinearGradient(w * (x - wd), 0, w * (x + wd), 0);
      grad.addColorStop(0, `rgba(${rubber},0)`);
      grad.addColorStop(0.5, `rgba(${rubber},${snow ? a * 1.3 : a})`);
      grad.addColorStop(1, `rgba(${rubber},0)`);
      g.fillStyle = grad;
      g.fillRect(w * (x - wd), 0, w * wd * 2, h);
    }
    // stone chips
    for (let i = 0; i < 90000; i++) {
      if (i % 2000 === 1999) yield;
      const v = base + (Math.random() - 0.42) * (wet ? 44 : 78);
      g.fillStyle = col(v, 0.28 + Math.random() * 0.4);
      const z = Math.random() < 0.9 ? 1.4 : 2.6;
      g.fillRect(Math.random() * w, Math.random() * h, z, z);
    }
    // paving seams between the lanes laid by the machine
    g.fillStyle = col(base * 0.5, 0.5);
    for (const x of [0.335, 0.667]) g.fillRect(w * x, 0, 2.5, h);
    // sealed cracks
    g.lineCap = 'round';
    for (let i = 0; i < cracks; i++) {
      let x = w * (0.1 + Math.random() * 0.8);
      let y = h * (0.15 + Math.random() * 0.5);
      g.strokeStyle = 'rgba(16,16,17,0.62)';
      g.lineWidth = 2 + Math.random() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 9; k++) {
        x += (Math.random() - 0.5) * 34;
        y += 8 + Math.random() * 20;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    if (snow) {
      for (let i = 0; i < 90; i++) {
        const side = Math.random() < 0.6 ? (Math.random() < 0.5 ? Math.random() * 0.16 : 1 - Math.random() * 0.16) : 0.44 + Math.random() * 0.12;
        blot(w * side, Math.random() * h, 26 + Math.random() * 70, 70 + Math.random() * 190, '224,231,239', 0.3 + Math.random() * 0.5);
      }
    }
    // paint, scuffed by tyres
    const line = (x, wd, c) => {
      g.fillStyle = c;
      g.fillRect(w * x, 0, w * wd, h);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = col(base + (Math.random() - 0.5) * 20, 0.5);
        g.fillRect(w * (x + Math.random() * wd), Math.random() * h, 1.5, 1.5 + Math.random() * 3);
      }
    };
    const white = snow ? 'rgba(220,224,228,0.5)' : 'rgba(222,221,214,0.93)';
    line(0.026, 0.013, white);
    line(0.961, 0.013, white);
    if (paint === 'mountain') {
      const yel = snow ? 'rgba(190,150,60,0.6)' : 'rgba(206,154,44,0.95)';
      line(0.482, 0.0095, yel);
      line(0.508, 0.0095, yel);
    }
    if (paint === 'forest') {
      // a dashed centre line: two dashes on every 16 m
      for (const y of [0, 0.5]) {
        g.fillStyle = 'rgba(214,214,206,0.86)';
        g.fillRect(w * 0.4945, h * y, w * 0.011, h * 0.22);
        for (let i = 0; i < 260; i++) {
          g.fillStyle = col(base + (Math.random() - 0.5) * 20, 0.55);
          g.fillRect(w * (0.4945 + Math.random() * 0.011), h * (y + Math.random() * 0.22), 1.6, 1.6 + Math.random() * 3);
        }
      }
      // leaves blown to the edges, a few on the lanes
      for (let i = 0; i < 420; i++) {
        const in01 = Math.pow(Math.random(), 2.6) * (i % 12 ? 0.13 : 0.5);
        leafBlot(g, w * (i % 2 ? in01 : 1 - in01), h * Math.random(), 2.2 + Math.random() * 3);
      }
    }
  }
  return roadPicture(c);
}

const LEAF_TONES = [[150, 84, 34], [122, 66, 28], [168, 110, 46], [96, 62, 34], [104, 96, 44]];
function leafBlot(g, x, y, z) {
  const [r, gr, b] = LEAF_TONES[(Math.random() * LEAF_TONES.length) | 0];
  const v = 0.6 + Math.random() * 0.5;
  g.fillStyle = `rgba(${r * v | 0},${gr * v | 0},${b * v | 0},0.95)`;
  g.beginPath();
  g.ellipse(x, y, z, z * (0.4 + Math.random() * 0.3), Math.random() * 3, 0, Math.PI * 2);
  g.fill();
}

/* The edge of a forest road: old damp concrete that disappears under fallen leaves. */
function forestShoulder() {
  return canvasTex(256, 1024, (g, w, h) => {
    g.fillStyle = '#4b4b45';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      const v = 46 + Math.random() * 62;
      g.fillStyle = `rgba(${v},${v},${v * 0.93},0.4)`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(${52 + Math.random() * 20},${66 + Math.random() * 22},30,0.16)`;
      g.beginPath();
      g.ellipse(w * (0.35 + Math.random() * 0.7), Math.random() * h, 12 + Math.random() * 40, 20 + Math.random() * 60, 0, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 1500; i++) leafBlot(g, w * (1 - Math.pow(Math.random(), 1.7)), Math.random() * h, 4 + Math.random() * 6);
  });
}

/* Loose stone: rounded pebbles with a lit side and a shaded side. */
function gravelTex(tones, base) {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const [r, gg, b] = tones[(Math.random() * tones.length) | 0];
      const v = 0.62 + Math.random() * 0.5;
      const x = Math.random() * w;
      const y = Math.random() * h;
      const z = 1.6 + Math.random() * Math.random() * 6;
      const a = Math.random() * 3;
      g.fillStyle = 'rgba(20,17,13,0.45)';
      g.beginPath();
      g.ellipse(x + 1, y + 1.4, z, z * 0.75, a, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `rgb(${r * v | 0},${gg * v | 0},${b * v | 0})`;
      g.beginPath();
      g.ellipse(x, y, z, z * 0.75, a, 0, Math.PI * 2);
      g.fill();
    }
  });
}

const mapSteps = shared(function* paint() {

  const asphalt = yield* roadTex({ base: 76 });
  const wetAsphalt = yield* roadTex({ base: 44, wet: true, tint: [0.98, 1, 1.05] });
  const snowRoad = yield* roadTex({ base: 104, snow: true, tint: [0.97, 1, 1.05] });
  const gravel = gravelTex([[158, 142, 116], [140, 128, 108], [176, 162, 138], [122, 112, 98]], '#6f6350');

  yield;
  const snow = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#dfe7f0';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(${188 + Math.random() * 34},${202 + Math.random() * 32},${220 + Math.random() * 30},${0.1 + Math.random() * 0.22})`;
      g.beginPath();
      g.ellipse(Math.random() * w, Math.random() * h, 24 + Math.random() * 90, 14 + Math.random() * 60, Math.random() * 3, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const v = Math.random();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.2 + Math.random() * 0.4})` : `rgba(168,186,208,${0.1 + Math.random() * 0.25})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.2, 1 + Math.random() * 2.2);
    }
  });

  yield;
  const barrier = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#b4b8ba';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#9ca1a3';
    g.fillRect(0, h * 0.72, w, h * 0.28);
    for (let x = 0; x < w; x += 64) {
      g.fillStyle = 'rgba(60,62,64,0.3)';
      g.fillRect(x, 0, 2, h);
    }
    // sponsor strip with alternating logos
    g.fillStyle = '#0d1013';
    g.fillRect(0, 26, w, 50);
    g.fillStyle = '#ff5a1f';
    g.fillRect(0, 76, w, 5);
    g.font = 'italic 800 38px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 2; i++) {
      const x = w * (0.25 + i * 0.5);
      g.fillStyle = i % 2 ? '#ff5a1f' : '#f2f3f5';
      g.fillText('FORGE', x, 52);
      g.fillStyle = i % 2 ? '#f2f3f5' : '#ff5a1f';
      g.fillRect(x - 62, 34, 4, 32);
      g.fillRect(x + 58, 34, 4, 32);
    }
    // grime and scuffs
    for (let i = 0; i < 140; i++) {
      g.fillStyle = `rgba(50,48,45,${0.04 + Math.random() * 0.1})`;
      g.fillRect(Math.random() * w, h * 0.55 + Math.random() * h * 0.45, 2 + Math.random() * 10, 2 + Math.random() * 10);
    }
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `rgba(225,225,220,${0.05 + Math.random() * 0.08})`;
      g.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 90, 3 + Math.random() * 4);
    }
  });

  yield;
  const crowd = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#22262a';
    g.fillRect(0, 0, w, h);
    const colors = ['#e6e2d8', '#c8452f', '#3b63b0', '#e0b23a', '#d9a07a', '#7d8a96', '#f2f2f2'];
    for (let i = 0; i < 900; i++) {
      g.fillStyle = colors[(Math.random() * colors.length) | 0];
      g.globalAlpha = 0.55 + Math.random() * 0.45;
      g.fillRect(Math.random() * w, Math.random() * h, 3, 4);
    }
    g.globalAlpha = 1;
  });

  yield;
  const checker = canvasTex(128, 64, (g, w, h) => {
    const s = 16;
    for (let y = 0; y < h / s; y++) {
      for (let x = 0; x < w / s; x++) {
        g.fillStyle = (x + y) % 2 ? '#101214' : '#f2f2f0';
        g.fillRect(x * s, y * s, s, s);
      }
    }
  });

  // jump ramp deck: dark steel with orange chevrons pointing the way, hazard band at the lip
  yield;
  const ramp = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#3c4147';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    // grip strips across the deck
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 3);
    // white side lines
    g.fillStyle = '#e9e9e6';
    g.fillRect(8, 0, 10, h);
    g.fillRect(w - 18, 0, 10, h);
    // chevrons: canvas top is the lip end of the ramp
    g.strokeStyle = '#ff5a1f';
    g.lineWidth = 22;
    g.lineJoin = 'miter';
    for (let i = 0; i < 3; i++) {
      const y = h * 0.32 + i * h * 0.2;
      g.beginPath();
      g.moveTo(w * 0.2, y + 60);
      g.lineTo(w * 0.5, y);
      g.lineTo(w * 0.8, y + 60);
      g.stroke();
    }
    // hazard band at the lip
    g.save();
    g.beginPath();
    g.rect(0, 0, w, 44);
    g.clip();
    g.fillStyle = '#f2c230';
    g.fillRect(0, 0, w, 44);
    g.fillStyle = '#15181b';
    for (let x = -60; x < w + 60; x += 40) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 20, 0);
      g.lineTo(x + 64, 44);
      g.lineTo(x + 44, 44);
      g.closePath();
      g.fill();
    }
    g.restore();
  });
  yield;
  const hazard = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#f2c230';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#15181b';
    for (let x = -64; x < w + 64; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 16, 0);
      g.lineTo(x + 16 + h, h);
      g.lineTo(x + h, h);
      g.closePath();
      g.fill();
    }
  });

  _maps = { asphalt, gravel, barrier, crowd, checker, wetAsphalt, snowRoad, snow, ramp, hazard };

  // Daytona textures
  yield;
  _maps.daytonaCrowd = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#25292e';
    g.fillRect(0, 0, w, h);
    const rows = 16;
    const rowH = h / rows;
    const shirtColors = [
      '#e8e5dc', '#d43628', '#2556b8', '#ff6422', '#eeb82a',
      '#288a54', '#505864', '#f4f4f2', '#9c2020', '#4888d4',
    ];
    const skinColors = ['#e0b696', '#c68f69', '#8c5a3c', '#f0cfb2'];
    for (let r = 0; r < rows; r++) {
      const y0 = r * rowH;
      // concrete tread & step riser shadow
      g.fillStyle = '#14171a';
      g.fillRect(0, y0, w, 4);
      g.fillStyle = '#5a6066';
      g.fillRect(0, y0 + 4, w, 5);
      // aluminum bleacher bench behind spectators
      g.fillStyle = '#7b828a';
      g.fillRect(0, y0 + 9, w, 3);
      // densely packed spectators along the row
      for (let x = 2; x < w - 2; x += 4.5) {
        if (Math.random() < 0.08) continue;
        const jx = x + (Math.random() - 0.5) * 2;
        const jy = y0 + 13 + (Math.random() - 0.5) * 3;
        g.fillStyle = shirtColors[(Math.random() * shirtColors.length) | 0];
        g.fillRect(jx - 1.8, jy + 3, 3.6, rowH - 16);
        g.fillStyle = Math.random() < 0.35
          ? shirtColors[(Math.random() * shirtColors.length) | 0]
          : skinColors[(Math.random() * skinColors.length) | 0];
        g.beginPath();
        g.arc(jx, jy + 1.5, 1.55, 0, Math.PI * 2);
        g.fill();
      }
    }
    // vertical concrete stair aisles
    for (const ax of [w * 0.25, w * 0.75]) {
      g.fillStyle = 'rgba(130, 136, 142, 0.92)';
      g.fillRect(ax - 9, 0, 18, h);
      for (let r = 0; r < rows; r++) {
        g.fillStyle = '#d8b434';
        g.fillRect(ax - 8, r * rowH + 4, 16, 2);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(ax - 9, r * rowH, 18, 2);
      }
    }
  });

  yield;
  _maps.daytonaWall = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#cfd3d6';
    g.fillRect(0, 0, w, h);
    // concrete seam joints
    for (let x = 0; x < w; x += 64) {
      g.fillStyle = 'rgba(40,45,50,0.28)';
      g.fillRect(x, 0, 2, h);
    }
    // signature Daytona blue & yellow SAFER barrier stripes
    g.fillStyle = '#0c2d6e';
    g.fillRect(0, 10, w, 28);
    g.fillStyle = '#f2b824';
    g.fillRect(0, 38, w, 6);
    g.fillStyle = '#ff5a1f';
    g.fillRect(0, h - 10, w, 10);
    g.font = 'italic 800 22px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 2; i++) {
      g.fillStyle = '#ffffff';
      g.fillText(i % 2 ? 'DAYTONA' : 'FORGE 500', w * (0.25 + i * 0.5), 25);
    }
    // tyre streaks along the lower wall
    for (let i = 0; i < 65; i++) {
      g.fillStyle = `rgba(28,28,30,${0.05 + Math.random() * 0.14})`;
      g.fillRect(Math.random() * w, h * 0.48 + Math.random() * h * 0.44, 18 + Math.random() * 65, 2 + Math.random() * 4);
    }
  });

  yield;
  _maps.catchfence = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // diagonal chain-link diamond weave
    g.strokeStyle = 'rgba(26, 30, 34, 0.92)';
    g.lineWidth = 2.6;
    const step = 24;
    for (let offset = -h; offset < w + h; offset += step) {
      g.beginPath();
      g.moveTo(offset, 0);
      g.lineTo(offset + h, h);
      g.stroke();
      g.beginPath();
      g.moveTo(offset, h);
      g.lineTo(offset + h, 0);
      g.stroke();
    }
    // heavy horizontal steel tension cables
    for (const cy of [0.16, 0.42, 0.68, 0.92]) {
      g.fillStyle = '#181c20';
      g.fillRect(0, cy * h - 3, w, 6);
      g.fillStyle = '#626a73';
      g.fillRect(0, cy * h - 2, w, 2);
    }
  });

  yield;
  _maps.daytonaApron = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#53585e';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3200; i++) {
      const v = 60 + Math.random() * 55;
      g.fillStyle = `rgba(${v},${v},${v},${0.15 + Math.random() * 0.2})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    // signature Daytona double-yellow apron line & blue infield edge
    g.fillStyle = '#f2b824';
    g.fillRect(w * 0.06, 0, w * 0.035, h);
    g.fillRect(w * 0.12, 0, w * 0.035, h);
    g.fillStyle = '#1554b5';
    g.fillRect(w * 0.84, 0, w * 0.16, h);
    g.fillStyle = '#f4f4f2';
    g.fillRect(w * 0.81, 0, w * 0.03, h);
  });

  // Mountain textures
  _maps.mountainRoad = yield* roadTex({ base: 80, tint: [1.01, 1, 0.98], paint: 'mountain', cracks: 9 });
  _maps.wetMountainRoad = yield* roadTex({ base: 46, wet: true, tint: [0.98, 1, 1.05], paint: 'mountain', cracks: 9 });

  yield;
  _maps.stoneWall = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#383633';
    g.fillRect(0, 0, w, h);
    const stones = ['#7e7c76', '#928c80', '#676661', '#a09684', '#5c5d5a', '#868074'];
    const rows = 5;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      let x = (r % 2) * -32;
      while (x < w) {
        const bw = r === 0 ? 52 + Math.random() * 44 : 44 + Math.random() * 64;
        const pad = 3.5;
        g.fillStyle = stones[(Math.random() * stones.length) | 0];
        g.fillRect(x + pad, y + pad, bw - pad * 2, rh - pad * 2);
        // top highlight & bottom shadow bevel on each stone block
        g.fillStyle = 'rgba(235, 228, 214, 0.24)';
        g.fillRect(x + pad, y + pad, bw - pad * 2, 4);
        g.fillStyle = 'rgba(18, 17, 15, 0.34)';
        g.fillRect(x + pad, y + rh - pad - 4, bw - pad * 2, 4);
        // subtle stone grain
        for (let k = 0; k < 28; k++) {
          const v = 40 + Math.random() * 140;
          g.fillStyle = `rgba(${v},${v * 0.96},${v * 0.9},0.16)`;
          g.fillRect(x + pad + Math.random() * (bw - pad * 2), y + pad + Math.random() * (rh - pad * 2), 2, 2);
        }
        x += bw;
      }
    }
  });

  _maps.mountainShoulder = gravelTex([[134, 130, 122], [118, 115, 109], [150, 146, 138], [104, 100, 94]], '#5d5a54');

  _maps.standCrowd = _maps.daytonaCrowd.clone();
  _maps.standCrowd.repeat.set(3, 0.14);
  _maps.standCrowd.offset.set(0, 0.06);

  return _maps;
});

/* ── Geometry builders ───────────────────────────────────── */

// a lateral offset is either one number or one value per sample
const latOf = (lat, i) => (typeof lat === 'number' ? lat : lat[i]);

function ribbon(samples, latA, latB, yA, yB, vTiles) {
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 6);
  const uvs = new Float32Array((n + 1) * 4);
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const v = (i / n) * vTiles;
    const la = latOf(latA, i % n);
    const lb = latOf(latB, i % n);
    positions[i * 6 + 0] = s.p.x + s.r.x * la;
    positions[i * 6 + 1] = s.p.y + yA;
    positions[i * 6 + 2] = s.p.z + s.r.z * la;
    positions[i * 6 + 3] = s.p.x + s.r.x * lb;
    positions[i * 6 + 4] = s.p.y + yB;
    positions[i * 6 + 5] = s.p.z + s.r.z * lb;
    uvs[i * 4 + 0] = 0;
    uvs[i * 4 + 1] = v;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = v;
  }

  // strips on the right of the centre line run the other way; flip them so they face up
  const up = latOf(latB, 0) > latOf(latA, 0);
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    if (up) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function skirt(samples, latA, latB, innerDrop, outerY, vTiles) {
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 6);
  const uvs = new Float32Array((n + 1) * 4);
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const v = (i / n) * vTiles;
    const la = latOf(latA, i % n);
    const lb = latOf(latB, i % n);
    positions[i * 6 + 0] = s.p.x + s.r.x * la;
    positions[i * 6 + 1] = s.p.y + innerDrop;
    positions[i * 6 + 2] = s.p.z + s.r.z * la;
    positions[i * 6 + 3] = s.p.x + s.r.x * lb;
    positions[i * 6 + 4] = outerY;
    positions[i * 6 + 5] = s.p.z + s.r.z * lb;
    uvs[i * 4 + 0] = 0;
    uvs[i * 4 + 1] = v;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = v;
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    // winding depends on the side; both faces get shaded with DoubleSide
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function stripedRibbon(samples, latA, latB, yA, yB, stripeLen, sampleLen) {
  const n = samples.length;
  const period = Math.max(1, Math.round(stripeLen / sampleLen));
  const positions = [];
  const colors = [];
  const cRed = new THREE.Color('#c9302a');
  const cWhite = new THREE.Color('#ececea');

  const push = (s, lat, y, color) => {
    positions.push(s.p.x + s.r.x * lat, s.p.y + y, s.p.z + s.r.z * lat);
    colors.push(color.r, color.g, color.b);
  };

  // keep both kerbs facing up, whichever side of the road they are on
  const up = latB < latA;
  for (let i = 0; i < n; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    const c = Math.floor(i / period) % 2 ? cRed : cWhite;
    if (up) {
      push(a, latA, yA, c);
      push(a, latB, yB, c);
      push(b, latB, yB, c);
      push(a, latA, yA, c);
      push(b, latB, yB, c);
      push(b, latA, yA, c);
    } else {
      push(a, latA, yA, c);
      push(b, latB, yB, c);
      push(a, latB, yB, c);
      push(a, latA, yA, c);
      push(b, latA, yA, c);
      push(b, latB, yB, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

const NO_RAMP = Object.freeze({ h: 0, slope: 0 });

const WALL_TEX_HEIGHT = 1.3; // meters of wall covered by one barrier texture tile

function wall(samples, lat, height, depth, vTiles, flipU = false) {
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const uRaw = (i / n) * vTiles;
    const u = flipU ? vTiles - uRaw : uRaw;
    const latI = latOf(lat, i % n);
    const px = s.p.x + s.r.x * latI;
    const pz = s.p.z + s.r.z * latI;
    const top = s.p.y + height;
    // sink the bottom edge below ground so the barrier never floats on hills
    const bottom = Math.min(s.p.y - 0.35, -0.6);
    positions.push(px, bottom, pz, px, top, pz);
    const vBottom = 1 - (top - bottom) / WALL_TEX_HEIGHT;
    uvs.push(u, vBottom, u, 1);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ── Track ───────────────────────────────────────────────── */

// jump ramps: a concave kicker across the road and kerbs, then a sheer drop
export const JUMP_LENGTH = 12;
export const JUMP_HEIGHT = 1.7;
const JUMP_CURVE = 1.6; // profile exponent: h = H * (x / L) ^ JUMP_CURVE

// hills drawn on the board: a smooth crest of this height (m), wider for taller hills
export const HILL_HEIGHTS = { low: 6, medium: 11, high: 16 };
export const hillWidth = (h) => 26 + h * 4.6;

/* Road height at lap fraction u for a loop of length lapLen with hills [{ u, h }]. */
export function elevationAtLap(u, hills, lapLen) {
  const uu = ((u % 1) + 1) % 1;
  let y = elevationAt(uu);
  for (const hill of hills) {
    let d = Math.abs(uu - hill.u) % 1;
    d = Math.min(d, 1 - d) * lapLen;
    const w = hillWidth(hill.h);
    if (d < w * 3) y += hill.h * Math.exp(-(d / w) * (d / w));
  }
  return y;
}
// boost pads: a glowing strip in the middle of the road
export const BOOST_LENGTH = 9;
export const BOOST_HALF_WIDTH = 3.4;

// pit lane: peels off the best straight of the circuit, runs behind a pit wall past the
// pit building, then rejoins. Lateral offsets are metres beyond the track edge (halfWidth).
const PIT_LEN = 270;         // whole lane, entry taper to exit taper, when the track has room
const PIT_LEN_MIN = 150;     // shortest lane on a very twisty track
const PIT_TAPER = 70;        // entry and exit taper length on a full-length lane
const PIT_EDGE = 1.4;        // lane inner edge in the tapers, just past the kerb
const PIT_WALL_IN = 1.5;     // pit wall faces: the racing side, then the lane side
const PIT_WALL_OUT = 2.1;
const PIT_LANE_OUT = 10.1;   // lane outer edge: 8 m of lane beyond the pit wall
const PIT_WALL_START = 0.56; // the wall starts this share into the entry taper (and ends as far before the exit)
const PIT_BAY = 26;          // length of the marked pit stop bay
const PIT_WALL_HEIGHT = 0.95;
const NO_PIT = Object.freeze({ active: false, f: 0, inner: 0, outer: 0, box: false, wall: false, x: -1 });

/* Where the tapers, pit wall and stop bay sit along a pit lane of this length (metres from its entry). */
function pitLayout(len) {
  const taper = clamp(len * 0.26, 40, PIT_TAPER);
  const wallFrom = taper * PIT_WALL_START;
  const mid = len / 2;
  return {
    len,
    taper,
    wallFrom,
    wallTo: len - wallFrom,
    bayFrom: mid - PIT_BAY / 2,
    bayTo: mid + PIT_BAY / 2,
  };
}

/* How open the pit lane is at x metres from its entry: 0 at both ends, 1 along the middle. */
function pitTaper(x, lane) {
  const f = clamp(Math.min(x, lane.len - x) / lane.taper, 0, 1);
  return f * f * (3 - 2 * f);
}

export class Track {
  /* layout: { jumps, hills: [{ u, h }], boosts, scenery }; every position is a lap fraction */
  /* Use createTrack() or trackSteps(), which also build it. */
  * make(worldPoints, halfWidth = 6.4, layout = {}) {
    yield* natureSteps();
    yield* mapSteps();
    const { jumps = [], hills = [], boosts = [], scenery = 'normal' } = layout;
    if (scenery === 'forest' && !_maps.forestRoad) {
      _maps.forestRoad = yield* roadTex({ base: 88, tint: [1.02, 1, 0.95], paint: 'forest', cracks: 4 });
      _maps.forestShoulder = forestShoulder();
    }
    this.halfWidth = halfWidth;
    this.limit = halfWidth + 4.2;
    this.jumpHalfWidth = halfWidth + 1.25;
    this.scenery = ['normal', 'daytona', 'mountain', 'forest'].includes(scenery) ? scenery : 'normal';

    // lay the loop out flat first, so hill positions match the board preview
    const flat = new THREE.CatmullRomCurve3(
      worldPoints.map((p) => new THREE.Vector3(p.x, 0, p.z)), true, 'catmullrom', 0.5,
    );
    const flatLen = flat.getLength();
    this.hillsU = (hills || [])
      .filter((h) => h && Number.isFinite(h.u) && Number.isFinite(h.h))
      .map((h) => ({ u: ((h.u % 1) + 1) % 1, h: clamp(h.h, 0, 20) }));
    this.flatLength = flatLen;

    const nDense = clamp(Math.round(flatLen / 5), 120, 600);
    const dense = flat.getSpacedPoints(nDense).slice(0, nDense);
    for (let i = 0; i < nDense; i++) dense[i].y = this.elevationAtS((i / nDense) * flatLen);

    this.curve = new THREE.CatmullRomCurve3(dense, true, 'catmullrom', 0.5);
    this.length = this.curve.getLength();
    this.count = clamp(Math.round(this.length / 2), 380, 1200);
    this.spacing = this.length / this.count;
    this.samples = [];

    yield;
    for (let i = 0; i < this.count; i++) {
      if (i % 100 === 99) yield;
      const u = i / this.count;
      const p = this.curve.getPointAt(u);
      const t = this.curve.getTangentAt(u).normalize();
      const r = new THREE.Vector3().crossVectors(UP, t).normalize();
      this.samples.push({ p, t, r, u });
    }

    // road grade and vertical curvature from the smooth profile; a crest taken fast enough
    // curves away quicker than gravity can pull the car down, so it takes off
    this.grade = new Float32Array(this.count);
    this.vcurv = new Float32Array(this.count);
    const ds = 3;
    for (let i = 0; i < this.count; i++) {
      const sf = (i / this.count) * flatLen;
      const y0 = this.elevationAtS(sf - ds);
      const y1 = this.elevationAtS(sf);
      const y2 = this.elevationAtS(sf + ds);
      this.grade[i] = (y2 - y0) / (2 * ds);
      this.vcurv[i] = (y2 - 2 * y1 + y0) / (ds * ds);
    }

    // 2D signed area tells us whether +r points outside (+1) or inside (-1) the circuit loop
    let area2 = 0;
    for (let i = 0; i < this.count; i++) {
      const a = this.samples[i].p;
      const b = this.samples[(i + 1) % this.count].p;
      area2 += a.x * b.z - b.x * a.z;
    }
    this.outsideSide = area2 >= 0 ? 1 : -1;
    this.insideSide = -this.outsideSide;
    yield;
    this.room = this.sideRoom();
    yield;
    // keep scenery walls simple: Daytona opens its inner wall for the pit lane,
    // Mountain opens the outer stone parapet and cliff slope beside the lane
    const pitSides = this.scenery === 'daytona' ? [this.insideSide]
      : this.scenery === 'mountain' ? [this.outsideSide]
        : [this.outsideSide, this.insideSide];
    // in the forest the stream runs along the outside, where it has room, if the lane leaves it free
    this.pit = this.scenery === 'forest'
      ? this.choosePitLane([this.insideSide]) || this.choosePitLane([this.outsideSide])
      : this.choosePitLane(pitSides);
    this.pitSide = this.pit ? this.pit.side : pitSides[0];
    this.pitWallIn = halfWidth + PIT_WALL_IN;
    this.pitWallOut = halfWidth + PIT_WALL_OUT;

    // each jump is given as a lap fraction for the ramp centre; store where its ramp starts
    this.jumps = (jumps || [])
      .filter((u) => Number.isFinite(u))
      .map((u) => ({ s0: ((u * this.length - JUMP_LENGTH / 2) % this.length + this.length) % this.length }))
      .sort((a, b) => a.s0 - b.s0);
    this.boosts = (boosts || [])
      .filter((u) => Number.isFinite(u))
      .map((u) => ({ s0: ((u * this.length - BOOST_LENGTH / 2) % this.length + this.length) % this.length }))
      .sort((a, b) => a.s0 - b.s0);

    this.group = new THREE.Group();
    this.group.name = 'circuit';
    yield* this.build();
    yield;
    this.freeze();
    return this;
  }

  /*
   * Find the best place for the pit lane: the straightest stretch long enough for it, with
   * room beside it on one of the given sides so the lane, its barrier and the verge never
   * reach another part of the circuit. A reasonably straight stretch at or near the start
   * line wins, like on real circuits. Returns null if the circuit has no room anywhere.
   */
  choosePitLane(sides) {
    const n = this.count;
    const S = this.samples;
    const sp = this.spacing;
    const L = this.length;
    const hw = this.halfWidth;

    // signed bend per metre at each sample: + turns toward +r
    const k = Math.max(1, Math.round(6 / sp));
    const bend = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = S[(i - k + n) % n].t;
      const b = S[(i + k) % n].t;
      bend[i] = ((b.x - a.x) * S[i].r.x + (b.z - a.z) * S[i].r.z) / (2 * k * sp);
    }

    // longest lane first; a very short circuit gets a shorter lane
    const maxLen = Math.min(PIT_LEN, L * 0.3);
    if (maxLen < 110) return null;
    const lens = [];
    for (let len = maxLen; len > PIT_LEN_MIN; len -= 20) lens.push(len);
    lens.push(Math.min(PIT_LEN_MIN, maxLen));

    // first ask for room for the verge too, then only for the lane and its barrier
    for (const strict of [true, false]) {
      let fallback = null;
      for (const len of lens) {
        const lane = pitLayout(len);
        const m = Math.round(len / sp);
        const bay0 = Math.round(lane.bayFrom / sp);
        const bay1 = Math.round(lane.bayTo / sp);
        const found = [];
        for (const side of sides) {
          const room = this.room[side];
          for (let i0 = 0; i0 < n; i0++) {
            let turn = 0;
            let margin = Infinity;
            let ok = true;
            for (let j = 0; j <= m; j++) {
              const i = (i0 + j) % n;
              const f = pitTaper(j * sp, lane);
              const barrier = hw + PIT_EDGE + (PIT_LANE_OUT - PIT_EDGE) * f + 0.35;
              // the lane and its barrier must not fold over on a bend toward the pit side
              if (bend[i] * side * (barrier + 4) > 0.75) { ok = false; break; }
              // and must stay clear of every other part of the circuit
              const free = room[i] - barrier - this.limit - (strict ? 2.2 : 0.4);
              if (free < 0) { ok = false; break; }
              if (free < margin) margin = free;
              turn += Math.abs(bend[i]) * sp * (f > 0.99 ? 1 : 0.5);
            }
            if (!ok) continue;
            // a little extra for room for the pit building behind the stop bay
            let bldRoom = Infinity;
            for (let j = bay0 - 12; j <= bay1 + 12; j++) bldRoom = Math.min(bldRoom, room[(i0 + j + n) % n]);
            const cost = turn
              + (bldRoom < hw + PIT_LANE_OUT + 13 + this.limit + 2 ? 0.05 : 0)
              - Math.min(margin, 30) * 0.001;
            // how far the walled part of the lane is from the start line (0 when beside it)
            const a = (i0 * sp + lane.wallFrom) % L;
            const b = a + lane.wallTo - lane.wallFrom;
            const startDist = b >= L ? 0 : Math.min(a, L - b);
            found.push({ i0, side, cost, startDist });
          }
        }
        if (!found.length) continue;
        let best = Infinity;
        for (const c of found) best = Math.min(best, c.cost);
        // of the reasonably straight spots, take the one nearest the start line
        const okCost = Math.max(0.12, best * 1.3 + 0.03);
        let pick = null;
        let pickScore = Infinity;
        for (const c of found) {
          if (c.cost > okCost) continue;
          const score = c.startDist + c.cost * 200;
          if (score < pickScore) {
            pickScore = score;
            pick = c;
          }
        }
        const result = { ...lane, side: pick.side, s0: pick.i0 * sp };
        // a gentle stretch at this length: done. Otherwise try a shorter lane
        if (best <= 0.35) return result;
        fallback = result;
      }
      if (fallback) return fallback;
    }
    return null;
  }

  /* Pit lane geometry at lap distance s: how open the lane is and its lateral edges. */
  pitInfoAt(s) {
    const P = this.pit;
    if (!P) return NO_PIT;
    const L = this.length;
    const x = (((s - P.s0) % L) + L) % L;
    if (x >= P.len) return NO_PIT;
    const f = pitTaper(x, P);
    const hw = this.halfWidth;
    const wall = x >= P.wallFrom && x <= P.wallTo;
    return {
      active: f > 0.001,
      f,
      // behind the pit wall the lane starts at its far face
      inner: hw + (wall ? PIT_WALL_OUT : PIT_EDGE),
      outer: hw + PIT_EDGE + (PIT_LANE_OUT - PIT_EDGE) * f,
      box: x >= P.bayFrom && x <= P.bayTo,
      wall,
      x,
    };
  }

  /* True when a point at distance s and lateral offset lat is on the pit lane. */
  inPit(s, lat) {
    const p = this.pitInfoAt(s);
    if (!p.active || p.outer - p.inner < 1) return false;
    const l = lat * this.pitSide;
    return l >= p.inner - 0.3 && l <= p.outer + 0.3;
  }

  /* Where lap distance s sits along the pit wall (padded at both ends); null when clear of it. */
  pitWallSpan(s, pad = 0) {
    const P = this.pit;
    if (!P) return null;
    const L = this.length;
    const x = (((s - P.s0) % L) + L) % L;
    if (x < P.wallFrom - pad || x > P.wallTo + pad) return null;
    return { fromStart: x - P.wallFrom, toEnd: P.wallTo - x };
  }

  /* Distance along the lap from s to the nearest end of the pit lane; 0 beside it. */
  pitDistS(s) {
    const P = this.pit;
    if (!P) return Infinity;
    const L = this.length;
    const x = (((s - P.s0) % L) + L) % L;
    return x <= P.len ? 0 : Math.min(x - P.len, L - x);
  }

  /* World points along the middle of the pit lane, entry to exit (for maps). */
  pitLanePoints(step = 8) {
    const P = this.pit;
    if (!P) return [];
    const pts = [];
    for (let x = 0; x <= P.len; x += step) {
      const s = P.s0 + Math.min(x, P.len - 0.01);
      const p = this.pitInfoAt(s);
      const { p: c, r } = this.frameAtS(s);
      const lat = this.pitSide * (p.active ? (p.inner + p.outer) / 2 : this.halfWidth);
      pts.push({ x: c.x + r.x * lat, z: c.z + r.z * lat });
    }
    return pts;
  }

  /* How far a wall must move outward at sample i to clear the pit lane. */
  pitExtra(i) {
    const p = this.pitInfoAt(i * this.spacing);
    return p.active ? Math.max(0, p.outer + 0.35 - this.limit) : 0;
  }

  /* Signed lateral offsets for a full-loop strip: walls swing out around the pit lane. */
  sideLatArray(side, base = this.limit, offset = 0) {
    const arr = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const lat = base + (side === this.pitSide ? this.pitExtra(i) : 0);
      arr[i] = side * lat + offset;
    }
    return arr;
  }

  /* Road height at a distance along the flat loop: a gentle roll plus the drawn hills. */
  elevationAtS(s) {
    return elevationAtLap(s / this.flatLength, this.hillsU, this.flatLength);
  }

  /* True when lap distance s and lateral offset lat sit on a boost pad. */
  boostAt(s, lat) {
    if (!this.boosts.length || Math.abs(lat) > BOOST_HALF_WIDTH) return false;
    const L = this.length;
    for (const b of this.boosts) {
      const x = ((s - b.s0) % L + L) % L;
      if (x < BOOST_LENGTH) return true;
    }
    return false;
  }

  gradeAt(index) { return this.grade[index] || 0; }
  vcurvAt(index) { return this.vcurv[index] || 0; }

  /* Scroll the boost pad arrows. */
  update(dt, cam = null) {
    if (this.boostMap) this.boostMap.offset.y -= dt * 1.6;
    if (this.grass && cam) this.grass.update(cam);
    if (this.planting && cam) this.planting.update(cam);
  }

  /* Height and slope a jump ramp adds to the road at distance s and lateral offset lat. */
  rampAt(s, lat) {
    if (!this.jumps.length || Math.abs(lat) > this.jumpHalfWidth) return NO_RAMP;
    const L = this.length;
    for (const j of this.jumps) {
      const x = ((s - j.s0) % L + L) % L;
      if (x < JUMP_LENGTH) {
        const k = x / JUMP_LENGTH;
        return {
          h: JUMP_HEIGHT * Math.pow(k, JUMP_CURVE),
          slope: (JUMP_HEIGHT * JUMP_CURVE / JUMP_LENGTH) * Math.pow(k, JUMP_CURVE - 1),
        };
      }
    }
    return NO_RAMP;
  }

  /* The middle of the circuit and how far it reaches, with room for the cliffs and stands. */
  get area() {
    const box = new THREE.Box3().setFromPoints(this.samples.map((s) => s.p));
    const centre = box.getCenter(new THREE.Vector3());
    let reach = 0;
    for (const s of this.samples) reach = Math.max(reach, Math.hypot(s.p.x - centre.x, s.p.z - centre.z));
    return { centre, radius: reach + 70 };
  }

  /* Interpolated centre-line frame at a distance along the lap. */
  frameAtS(s) {
    const n = this.count;
    const f = ((s / this.spacing) % n + n) % n;
    const i0 = Math.floor(f);
    const k = f - i0;
    const a = this.samples[i0];
    const b = this.samples[(i0 + 1) % n];
    const p = new THREE.Vector3().lerpVectors(a.p, b.p, k);
    const r = new THREE.Vector3().lerpVectors(a.r, b.r, k).normalize();
    return { p, r };
  }

  buildBoosts() {
    if (!this.boosts.length) return;
    // glowing cyan chevrons; the texture scrolls in update() so the arrows run forward
    const tex = _maps.boost ||= canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = '#062a33';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(70, 230, 255, 0.18)';
      g.fillRect(0, 0, 8, h);
      g.fillRect(w - 8, 0, 8, h);
      g.strokeStyle = '#5ef0ff';
      g.lineWidth = 16;
      g.lineJoin = 'miter';
      for (let i = 0; i < 2; i++) {
        const y = 40 + i * 128;
        g.beginPath();
        g.moveTo(w * 0.14, y + 58);
        g.lineTo(w * 0.5, y);
        g.lineTo(w * 0.86, y + 58);
        g.stroke();
      }
    });
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 2);
    this.boostMap = tex;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: 1.4,
      roughness: 0.35,
      metalness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const steps = 8;
    for (const b of this.boosts) {
      const pos = [];
      const uv = [];
      const idx = [];
      for (let i = 0; i <= steps; i++) {
        const f = this.frameAtS(b.s0 + (i / steps) * BOOST_LENGTH);
        const y = f.p.y + 0.045;
        pos.push(
          f.p.x + f.r.x * BOOST_HALF_WIDTH, y, f.p.z + f.r.z * BOOST_HALF_WIDTH,
          f.p.x - f.r.x * BOOST_HALF_WIDTH, y, f.p.z - f.r.z * BOOST_HALF_WIDTH,
        );
        // canvas top is the far end of the pad
        uv.push(0, i / steps, 1, i / steps);
      }
      for (let i = 0; i < steps; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  buildJumps(maps) {
    if (!this.jumps.length) return;
    const W = this.jumpHalfWidth;
    const topMat = new THREE.MeshStandardMaterial({ map: maps.ramp, roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide });
    const lipMat = new THREE.MeshStandardMaterial({ map: maps.hazard, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x4d5258, roughness: 0.8, metalness: 0.15, side: THREE.DoubleSide });
    const steps = 24;
    const lift = 0.035; // sit just above the road surface

    for (const j of this.jumps) {
      const top = [];
      const topUv = [];
      const sides = [];
      const rows = [];
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * JUMP_LENGTH;
        const f = this.frameAtS(j.s0 + x);
        const h = JUMP_HEIGHT * Math.pow(i / steps, JUMP_CURVE) + lift;
        const left = f.p.clone().addScaledVector(f.r, W);
        const right = f.p.clone().addScaledVector(f.r, -W);
        rows.push({ left, right, h, base: f.p.y + lift });
        top.push(left.x, left.y + h, left.z, right.x, right.y + h, right.z);
        topUv.push(0, i / steps, 1, i / steps);
      }
      const topIdx = [];
      for (let i = 0; i < steps; i++) {
        const a = i * 2;
        topIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const topGeo = new THREE.BufferGeometry();
      topGeo.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
      topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
      topGeo.setIndex(topIdx);
      topGeo.computeVertexNormals();

      // side walls of the wedge
      for (let i = 0; i < steps; i++) {
        const a = rows[i];
        const b = rows[i + 1];
        for (const key of ['left', 'right']) {
          const pa = a[key];
          const pb = b[key];
          sides.push(
            pa.x, a.base, pa.z, pb.x, b.base, pb.z, pb.x, pb.y + b.h, pb.z,
            pa.x, a.base, pa.z, pb.x, pb.y + b.h, pb.z, pa.x, pa.y + a.h, pa.z,
          );
        }
      }
      const sideGeo = new THREE.BufferGeometry();
      sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sides, 3));
      sideGeo.computeVertexNormals();

      // the sheer face at the lip, painted with hazard stripes
      const end = rows[steps];
      const lip = [
        end.left.x, end.base, end.left.z, end.right.x, end.base, end.right.z, end.right.x, end.right.y + end.h, end.right.z,
        end.left.x, end.base, end.left.z, end.right.x, end.right.y + end.h, end.right.z, end.left.x, end.left.y + end.h, end.left.z,
      ];
      const lipUv = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
      const lipGeo = new THREE.BufferGeometry();
      lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lip, 3));
      lipGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lipUv, 2));
      lipGeo.computeVertexNormals();

      for (const [geo, mat] of [[topGeo, topMat], [sideGeo, sideMat], [lipGeo, lipMat]]) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  nearest(pos, hint = -1) {
    const n = this.count;
    const list = this.samples;
    let best = -1;
    let bestD = Infinity;

    if (hint >= 0) {
      for (let k = -45; k <= 65; k++) {
        const i = ((hint + k) % n + n) % n;
        const dx = pos.x - list[i].p.x;
        const dz = pos.z - list[i].p.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }

    if (best < 0 || bestD > 4000) {
      bestD = Infinity;
      for (let i = 0; i < n; i++) {
        const dx = pos.x - list[i].p.x;
        const dz = pos.z - list[i].p.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }

    const a = list[best];
    const b = list[(best + 1) % n];
    const abx = b.p.x - a.p.x;
    const abz = b.p.z - a.p.z;
    const len2 = abx * abx + abz * abz || 1e-6;
    let tt = ((pos.x - a.p.x) * abx + (pos.z - a.p.z) * abz) / len2;
    tt = clamp(tt, 0, 1);

    const px = a.p.x + abx * tt;
    const py = a.p.y + (b.p.y - a.p.y) * tt;
    const pz = a.p.z + abz * tt;

    const tx = a.t.x + (b.t.x - a.t.x) * tt;
    const ty = a.t.y + (b.t.y - a.t.y) * tt;
    const tz = a.t.z + (b.t.z - a.t.z) * tt;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const tangent = { x: tx / tl, y: ty / tl, z: tz / tl };
    const rx = tangent.z;
    const rz = -tangent.x;

    const lateral = (pos.x - px) * rx + (pos.z - pz) * rz;
    const u = (best + tt) / n;

    return {
      index: best,
      u,
      s: u * this.length,
      lateral,
      x: px,
      y: py,
      z: pz,
      tx: tangent.x,
      ty: tangent.y,
      tz: tangent.z,
      rx,
      rz,
    };
  }

  pointAt(u) {
    const p = this.curve.getPointAt(((u % 1) + 1) % 1);
    const t = this.curve.getTangentAt(((u % 1) + 1) % 1).normalize();
    const r = new THREE.Vector3().crossVectors(UP, t).normalize();
    return { p, t, r };
  }

  /* Free distance on each side of every sample before another part of the circuit. */
  sideRoom() {
    const n = this.count;
    const S = this.samples;
    const skip = Math.ceil(60 / this.spacing);
    const room = { 1: new Float32Array(n).fill(1e4), [-1]: new Float32Array(n).fill(1e4) };
    for (let i = 0; i < n; i++) {
      const a = S[i];
      for (let j = 0; j < n; j++) {
        const gap = Math.abs(i - j);
        if (Math.min(gap, n - gap) < skip) continue;
        const dx = S[j].p.x - a.p.x;
        const dz = S[j].p.z - a.p.z;
        if (dx * dx + dz * dz > 120 * 120) continue;
        const lat = dx * a.r.x + dz * a.r.z;
        const along = dx * a.t.x + dz * a.t.z;
        if (Math.abs(along) > Math.abs(lat)) continue;
        const side = lat > 0 ? 1 : -1;
        const d = Math.hypot(dx, dz);
        if (d < room[side][i]) room[side][i] = d;
      }
    }
    // widen each pinch a little along the track so the verge edge changes smoothly
    const k = Math.ceil(14 / this.spacing);
    for (const side of [1, -1]) {
      const src = room[side];
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let m = src[i];
        for (let o = -k; o <= k; o++) m = Math.min(m, src[(i + o + n) % n] + Math.abs(o) * this.spacing * 0.5);
        out[i] = m;
      }
      room[side] = out;
    }
    return room;
  }

  /* Distance from a ground point to the closest point of the centre line. */
  trackDist(x, z, stride = 2) {
    let best = Infinity;
    const S = this.samples;
    for (let i = 0; i < this.count; i += stride) {
      const dx = x - S[i].p.x;
      const dz = z - S[i].p.z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /* A building footprint: a box beside sample `a`, `near`..`far` metres out on `side`. */
  inFootprint(x, z, pad = 0) {
    return (this.footprints || []).some((f) => {
      const dx = x - f.a.p.x;
      const dz = z - f.a.p.z;
      const along = dx * f.a.t.x + dz * f.a.t.z;
      const lat = (dx * f.a.r.x + dz * f.a.r.z) * f.side;
      return Math.abs(along) < f.half + pad && lat > f.near - pad && lat < f.far + pad;
    });
  }

  footprintClear(idx, side, half, near, far) {
    const a = this.samples[idx];
    const minDist = this.limit + 1.8;
    for (let along = -half; along <= half + 0.01; along += half / 6) {
      for (let lat = near; lat <= far + 0.01; lat += (far - near) / 3) {
        const x = a.p.x + a.t.x * along + a.r.x * side * lat;
        const z = a.p.z + a.t.z * along + a.r.z * side * lat;
        if (this.trackDist(x, z, 3) < minDist) return false;
        if (this.inFootprint(x, z, 2)) return false;
      }
    }
    // a smaller building could sit wholly inside this box, between the test points
    for (const f of this.footprints || []) {
      const dx = f.a.p.x + f.a.r.x * f.side * (f.near + f.far) / 2 - a.p.x;
      const dz = f.a.p.z + f.a.r.z * f.side * (f.near + f.far) / 2 - a.p.z;
      const along = dx * a.t.x + dz * a.t.z;
      const lat = (dx * a.r.x + dz * a.r.z) * side;
      if (Math.abs(along) < half + 2 && lat > near - 2 && lat < far + 2) return false;
    }
    return true;
  }

  /*
   * Find a spot near the start where a building of this size clears every part of
   * the circuit. Tries the wanted side first, then the other one. Returns null if none fits.
   */
  placeBuilding(startU, side, half, near, far) {
    const n = this.count;
    const start = Math.round(n * startU) % n;
    const step = Math.max(1, Math.round(4 / this.spacing));
    for (const sd of [side, -side]) {
      for (let k = 0; k * step < n / 2; k++) {
        for (const dir of k === 0 ? [1] : [1, -1]) {
          const idx = ((start + dir * k * step) % n + n) % n;
          if (this.footprintClear(idx, sd, half, near, far)) {
            const spot = { a: this.samples[idx], side: sd, half, near, far };
            (this.footprints ||= []).push(spot);
            return spot;
          }
        }
      }
    }
    return null;
  }

  /* Put the pit building right behind the pit lane, beside the stop bay if it fits there. */
  placePitBuilding(hw) {
    const P = this.pit;
    if (!P) return null;
    const n = this.count;
    const half = 26;
    const lat = hw + PIT_LANE_OUT + 6.2;
    const near = hw + PIT_LANE_OUT + 0.6;
    const far = lat + 6;
    const mid = (P.bayFrom + P.bayTo) / 2;
    // slide it along the walled part of the lane, never past either end
    const span = Math.max(0, (P.wallTo - P.wallFrom) / 2 - half);
    for (let k = 0; k * 4 <= span; k++) {
      for (const dir of k === 0 ? [1] : [1, -1]) {
        const idx = ((Math.round((P.s0 + mid + dir * k * 4) / this.spacing) % n) + n) % n;
        if (this.footprintClear(idx, this.pitSide, half, near, far)) {
          const spot = { a: this.samples[idx], side: this.pitSide, half, near, far, lat };
          (this.footprints ||= []).push(spot);
          return spot;
        }
      }
    }
    return null;
  }

  /* Keep trees, boards, lights and stands off the pit lane: a chain of boxes along it. */
  addPitFootprints() {
    const P = this.pit;
    if (!P) return;
    const n = this.count;
    for (let x = 8; x < P.len; x += 16) {
      const p = this.pitInfoAt(P.s0 + x);
      const idx = ((Math.round((P.s0 + x) / this.spacing) % n) + n) % n;
      (this.footprints ||= []).push({
        a: this.samples[idx],
        side: this.pitSide,
        half: 9,
        near: this.halfWidth + 1,
        far: Math.max(this.halfWidth + 2, p.outer + 0.6),
      });
    }
  }

  /* Safe radial reach beyond this.limit on `side`, clamping concave bends and nearby track bays. */
  computeSafeReach(side, maxReach, arcSkipMeters = 24) {
    const n = this.count;
    const S = this.samples;
    const raw = new Float32Array(n).fill(maxReach);
    const skip = Math.ceil(arcSkipMeters / this.spacing);
    const curveSpan = Math.max(2, Math.round(6 / this.spacing));
    const minClear = this.limit + 3.8;

    for (let i = 0; i < n; i++) {
      const s = S[i];
      let reach = maxReach;

      // prevent swept meshes from folding over the center of curvature on concave bends
      const prev = S[(i - curveSpan + n) % n];
      const next = S[(i + curveSpan) % n];
      const dtx = next.t.x - prev.t.x;
      const dtz = next.t.z - prev.t.z;
      const bendTowardSide = (dtx * s.r.x + dtz * s.r.z) * side;
      if (bendTowardSide > 0.005) {
        const arc = curveSpan * 2 * this.spacing;
        const radiusOfCurvature = arc / bendTowardSide;
        reach = Math.min(reach, Math.max(0, radiusOfCurvature * 0.78 - this.limit));
      }

      // check radial clearance against non-adjacent parts of the circuit
      for (let d = 6; d <= reach; d += 5) {
        const lat = this.limit + d;
        const px = s.p.x + s.r.x * side * lat;
        const pz = s.p.z + s.r.z * side * lat;
        let hit = false;
        for (let j = 0; j < n; j += 2) {
          const gap = Math.abs(i - j);
          if (Math.min(gap, n - gap) < skip) continue;
          const dx = px - S[j].p.x;
          const dz = pz - S[j].p.z;
          if (dx * dx + dz * dz < minClear * minClear) {
            hit = true;
            break;
          }
        }
        if (hit) {
          reach = Math.max(0, d - 5);
          break;
        }
      }
      raw[i] = reach;
    }

    // smooth transitions along the circuit without exceeding local safety bounds
    const win = Math.max(3, Math.round(18 / this.spacing));
    const smooth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let minR = raw[i];
      let sum = 0;
      let wt = 0;
      for (let o = -win; o <= win; o++) {
        const v = raw[(i + o + n) % n];
        if (v < minR) minR = v;
        const w = 1 - Math.abs(o) / (win + 1);
        sum += v * w;
        wt += w;
      }
      smooth[i] = Math.min(raw[i], minR * 0.55 + (sum / wt) * 0.45);
    }
    return smooth;
  }

  * build() {
    const maps = _maps;
    this.maps = maps;
    const samples = this.samples;
    const hw = this.halfWidth;
    const sampleLen = this.spacing;
    const isDaytona = this.scenery === 'daytona';
    const isMountain = this.scenery === 'mountain';
    const isForest = this.scenery === 'forest';
    const litter = isForest ? (yield* forestSteps()).litter : null;

    // the land: level around the circuit, rising to mountains farther out
    this.groundMat = landMaterial({
      snowLine: isMountain ? 165 : isDaytona ? 900 : 205,
      forest: isDaytona ? 0.9 : 1,
      litter,
    });
    this.terrain = yield* buildTerrain(this, isMountain
      ? { base: -90, amp: 860, near: 150, far: 900, roll: 0, radius: 3000, floorCut: 0.17, material: this.groundMat }
      : isForest ? { base: 0, amp: 330, near: 90, far: 620, roll: 9, radius: 2400, floorCut: 0.2, material: this.groundMat }
      : { base: 0, amp: isDaytona ? 210 : 560, near: 130, far: 1150, roll: 9, radius: 3000, floorCut: isDaytona ? 0.2 : 0.2, material: this.groundMat });
    this.terrain.mesh.renderOrder = LAND_ORDER;
    this.group.add(this.terrain.mesh);

    this.roadMat = new THREE.MeshStandardMaterial({
      map: isMountain ? maps.mountainRoad : isForest ? maps.forestRoad : maps.asphalt,
      roughness: 0.86,
      metalness: 0,
      envMapIntensity: 0.8,
    });
    yield* dampRoad(this.roadMat, 0.2);
    const road = new THREE.Mesh(ribbon(samples, -hw, hw, 0.03, 0.03, this.length / 16), this.roadMat);
    road.receiveShadow = true;
    this.group.add(road);

    yield;
    // pit lane, its markings and the pit wall between it and the track
    this.buildPitLane(hw);

    this.kerbMat = new THREE.MeshStandardMaterial({
      vertexColors: !isMountain && !isForest,
      map: isMountain ? maps.mountainShoulder : isForest ? maps.forestShoulder : null,
      roughness: isMountain ? 0.92 : 0.55,
      metalness: isMountain ? 0 : 0.05,
      envMapIntensity: isMountain ? 0.4 : 0.7,
    });
    for (const side of [1, -1]) {
      const geo = isMountain || isForest
        ? ribbon(samples, side * hw, side * (hw + 1.25), 0.028, 0.015, this.length / (isForest ? 5 : 10))
        : stripedRibbon(samples, side * hw, side * (hw + 1.25), 0.035, 0.085, 4, sampleLen);
      const mesh = new THREE.Mesh(geo, this.kerbMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    yield;
    this.buildJumps(maps);
    this.buildBoosts();
    yield;

    this.gravelMat = isForest ? landMaterial({ side: THREE.DoubleSide, litter }) : new THREE.MeshStandardMaterial({
      map: isMountain ? maps.mountainShoulder : isDaytona ? maps.daytonaApron : maps.gravel,
      roughness: isDaytona ? 0.72 : 0.95,
      metalness: isDaytona ? 0.08 : 0,
      envMapIntensity: isDaytona ? 0.7 : 0.4,
    });
    if (!isForest) weather(this.gravelMat, 0.3);
    for (const side of [1, -1]) {
      // in Daytona mode, flip the inside/outside apron UVs so the blue infield stripe sits on the grass side
      const geo = ribbon(
        samples,
        side * (hw + 1.25),
        side * (hw + 4.25),
        isDaytona ? 0.02 : -0.04,
        isDaytona ? 0.01 : -0.16,
        this.length / 10,
      );
      if (isDaytona && side === this.outsideSide) {
        // outer apron uses plain concrete-asphalt grey without the infield blue stripe
        this.outerApronMat = new THREE.MeshStandardMaterial({
          color: 0x5c6167,
          roughness: 0.75,
          metalness: 0.06,
        });
        const mesh = new THREE.Mesh(geo, this.outerApronMat);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      } else {
        const mesh = new THREE.Mesh(geo, this.gravelMat);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }

    yield;
    const room = this.room;
    if (!isMountain && !isForest) {
      this.grassSkirtMat = landMaterial({ side: THREE.DoubleSide, mow: isDaytona ? 7 : 0 });
      this.verges = {};
      const grassSkirtMat = this.grassSkirtMat;
      for (const side of [1, -1]) {
        if (isDaytona && side === this.outsideSide) continue;
        // flat grass verge that runs under the barrier, then an embankment down to the ground;
        // both stop halfway to any other part of the circuit so they never cover its road
        const vergeOut = new Float32Array(this.count);
        const skirtOut = new Float32Array(this.count);
        for (let i = 0; i < this.count; i++) {
          const half = room[side][i] / 2;
          let out = clamp(half - 3, this.limit + 1.2, hw + 14);
          // reach past the pit lane barrier, still short of any other road
          if (side === this.pitSide && this.pitExtra(i) > 0) {
            out = Math.max(out, Math.min(this.limit + this.pitExtra(i) + 1.5, room[side][i] - hw - 4.5));
          }
          vergeOut[i] = side * out;
          skirtOut[i] = side * Math.max(Math.abs(vergeOut[i]) + 2, Math.min(hw + 34, half));
        }
        this.verges[side] = { vergeOut, skirtOut };
        const verge = ribbon(samples, side * (hw + 4.25), vergeOut, -0.12, -0.07, this.length / 12);
        const vergeMesh = new THREE.Mesh(verge, grassSkirtMat);
        vergeMesh.renderOrder = LAND_ORDER;
        vergeMesh.receiveShadow = true;
        this.group.add(vergeMesh);

        const geo = skirt(samples, vergeOut, skirtOut, -0.07, 0.02, this.length / 12);
        const mesh = new THREE.Mesh(geo, grassSkirtMat);
        mesh.renderOrder = LAND_ORDER;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    } else {
      this.grassSkirtMat = null;
    }

    yield;
    // barriers (normal scenery uses sponsor walls; daytona/mountain build their own)
    if (this.scenery === 'normal') {
      const barrierMat = new THREE.MeshStandardMaterial({
        map: maps.barrier,
        roughness: 0.78,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
      const railMat = new THREE.MeshStandardMaterial({
        color: 0xd7d9da,
        roughness: 0.5,
        metalness: 0.4,
        side: THREE.DoubleSide,
      });
      for (const side of [1, -1]) {
        let lat = side * this.limit;
        let railA = lat - 0.14;
        let railB = lat + 0.14;
        if (side === this.pitSide) {
          // the wall swings outward around the pit lane and back in at both ends
          const wallLat = new Float32Array(this.count);
          const rA = new Float32Array(this.count);
          const rB = new Float32Array(this.count);
          for (let i = 0; i < this.count; i++) {
            const pi = this.pitInfoAt(samples[i].u * this.length);
            const out = side * Math.max(this.limit, pi.active ? pi.outer + 0.35 : this.limit);
            wallLat[i] = out;
            rA[i] = out - 0.14;
            rB[i] = out + 0.14;
          }
          lat = wallLat;
          railA = rA;
          railB = rB;
        }
        // the inside face of one wall is a back face, so flip its texture to keep the logo readable
        const geo = wall(samples, lat, 0.95, 0.3, this.length / 4, side < 0);
        const mesh = new THREE.Mesh(geo, barrierMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);

        const rail = new THREE.Mesh(
          ribbon(samples, railA, railB, 0.96, 0.96, this.length / 4),
          railMat,
        );
        this.group.add(rail);
      }
    }

    yield;
    // start line + gantry
    const start = samples[0];
    const startGroup = new THREE.Group();
    startGroup.position.set(start.p.x, start.p.y, start.p.z);
    startGroup.rotation.y = Math.atan2(start.t.x, start.t.z);

    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(hw * 2 - 0.5, 2.6),
      new THREE.MeshStandardMaterial({
        map: maps.checker.clone(),
        roughness: 0.6,
        metalness: 0.05,
      }),
    );
    line.material.map.needsUpdate = true;
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.055;
    line.receiveShadow = true;
    startGroup.add(line);

    const steel = new THREE.MeshStandardMaterial({
      color: 0x2a2f34,
      roughness: 0.42,
      metalness: 0.8,
    });
    // if the pit lane runs past the line, the post on that side stands beyond it
    // so cars can drive under the gantry (local +x is the track's +r side)
    const startPit = this.pitInfoAt(0);
    const pitPost = startPit.active ? Math.max(hw + 6.6, startPit.outer + 1.2) : hw + 6.6;
    const postX = { [this.pitSide]: this.pitSide * pitPost, [-this.pitSide]: -this.pitSide * (hw + 6.6) };
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 0.45), steel);
      post.position.set(postX[sx], 3.1, 0);
      post.castShadow = true;
      startGroup.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(postX[1] - postX[-1] + 0.9, 0.8, 0.7), steel);
    beam.position.set((postX[1] + postX[-1]) / 2, 6.2, 0);
    beam.castShadow = true;
    startGroup.add(beam);

    const bannerTex = _maps.banner ||= canvasTex(1024, 128, (g, w, h) => {
      g.fillStyle = '#0c0f12';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff5a1f';
      g.fillRect(0, h - 8, w, 8);
      g.fillStyle = '#ffffff';
      g.font = 'italic 700 64px Helvetica, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TRACKFORGE', w / 2, h / 2 - 2);
    });
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(hw * 2 + 3.4, 1.5),
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        roughness: 0.6,
        metalness: 0.1,
        side: THREE.DoubleSide,
        emissive: 0xffffff,
        emissiveMap: bannerTex,
        emissiveIntensity: 0.35,
      }),
    );
    banner.position.set(0, 6.2, -0.4);
    // face the approaching car so the text reads the right way round
    banner.rotation.y = Math.PI;
    startGroup.add(banner);

    // starting lights hanging under the beam
    const podMat = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.5, metalness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x350505,
      emissive: 0xff1a08,
      emissiveIntensity: 2.6,
      roughness: 0.3,
    });
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 1.3;
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 0.26), podMat);
      pod.position.set(x, 5.56, -0.42);
      startGroup.add(pod);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 16), lampMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(x, 5.56, -0.56);
      startGroup.add(lamp);
    }

    this.group.add(startGroup);

    yield;
    yield* this.addScenery(samples, hw, sampleLen);
  }

  /* The pit lane surface, its markings and the pit wall that keeps it apart from the track. */
  buildPitLane(hw) {
    const P = this.pit;
    if (!P) return;
    const edge = hw + 1.25; // outer edge of the kerb
    this.pitStrip(0, P.len, () => edge, (_x, p) => Math.max(edge + 0.01, p.outer), 0.045, this.roadMat);

    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6, metalness: 0.05 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffc21f, roughness: 0.6, metalness: 0.05 });
    // solid white lines: along the lane's outer edge, and the entry and exit lines by the track
    const t = P.taper * 0.3;
    this.pitStrip(t, P.len - t, (_x, p) => p.outer - 0.5, (_x, p) => p.outer - 0.3, 0.053, white);
    this.pitStrip(0, P.wallFrom, () => edge, () => edge + 0.2, 0.053, white);
    this.pitStrip(P.wallTo, P.len, () => edge, () => edge + 0.2, 0.053, white);
    // marked pit stop bay: a white outline with a yellow box inside it
    this.pitStrip(P.bayFrom, P.bayTo, (_x, p) => p.inner + 0.3, (_x, p) => p.outer - 0.3, 0.053, white, 1);
    this.pitStrip(P.bayFrom + 0.35, P.bayTo - 0.35, (_x, p) => p.inner + 0.62, (_x, p) => p.outer - 0.62, 0.061, yellow, 1);

    this.buildPitWall();
  }

  /* An open flat strip along the pit lane from x0 to x1 (metres from its entry). getA and getB
     give its two edges, as offsets from the centre line toward the pit side, with getB further out. */
  pitStrip(x0, x1, getA, getB, y, mat, step = 2) {
    const P = this.pit;
    const side = this.pitSide;
    const m = Math.max(1, Math.ceil((x1 - x0) / step));
    const pos = [];
    const uv = [];
    const idx = [];
    for (let k = 0; k <= m; k++) {
      const x = x0 + ((x1 - x0) * k) / m;
      const s = P.s0 + x;
      const info = this.pitInfoAt(P.s0 + Math.min(x, P.len - 0.001));
      const { p, r } = this.frameAtS(s);
      const a = side * getA(x, info);
      const b = side * getB(x, info);
      pos.push(p.x + r.x * a, p.y + y, p.z + r.z * a, p.x + r.x * b, p.y + y, p.z + r.z * b);
      uv.push(0, s / 16, 1, s / 16);
    }
    // same facing rule as ribbon(): flip strips on the -r side so they face up
    for (let k = 0; k < m; k++) {
      const a = k * 2;
      if (side > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  /* Low concrete pit wall with a catch fence on top, between the racing surface and the lane. */
  buildPitWall() {
    const P = this.pit;
    const maps = this.maps;
    const side = this.pitSide;
    const wIn = this.pitWallIn;
    const wOut = this.pitWallOut;
    const mid = (wIn + wOut) / 2;
    const top = PIT_WALL_HEIGHT;
    const fenceTop = top + 2.3;

    maps.pitWall ||= canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#c3c6c8';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const v = 150 + Math.random() * 70;
        g.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
        g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2);
      }
      // painted orange band just under the top, dirty foot, panel joints
      g.fillStyle = '#ff5a1f';
      g.fillRect(0, 15, w, 13);
      g.fillStyle = 'rgba(40,40,42,0.25)';
      g.fillRect(0, h - 20, w, 20);
      g.fillStyle = 'rgba(60,64,68,0.55)';
      for (const x of [0, w / 2]) g.fillRect(x, 0, 3, h);
    });
    maps.pitChevron ||= canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#ffc21f';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#15181b';
      for (let o = -h; o < w; o += 32) {
        g.beginPath();
        g.moveTo(o, h);
        g.lineTo(o + 16, h);
        g.lineTo(o + 16 + h, 0);
        g.lineTo(o + h, 0);
        g.closePath();
        g.fill();
      }
    });

    // points along the wall about every 2 m
    const len = P.wallTo - P.wallFrom;
    const m = Math.max(2, Math.ceil(len / 2));
    const rows = [];
    for (let k = 0; k <= m; k++) {
      const s = P.s0 + P.wallFrom + (len * k) / m;
      const { p, r } = this.frameAtS(s);
      rows.push({ p, r, arc: (len * k) / m });
    }

    // concrete: racing face, top and lane face, each its own strip so the edges stay sharp
    const pos = [];
    const uv = [];
    const idx = [];
    const face = (latA, yA, latB, yB, vA, vB, uScale) => {
      const base = pos.length / 3;
      for (const { p, r, arc } of rows) {
        const a = side * latA;
        const b = side * latB;
        pos.push(p.x + r.x * a, p.y + yA, p.z + r.z * a, p.x + r.x * b, p.y + yB, p.z + r.z * b);
        uv.push(arc * uScale, vA, arc * uScale, vB);
      }
      for (let k = 0; k < m; k++) {
        const a = base + k * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    };
    face(wIn, -0.4, wIn, top, 0, 0.9, 1 / 4);
    face(wIn, top, wOut, top, 0.9, 1, 1 / 4);
    face(wOut, top, wOut, -0.4, 0.9, 0, 1 / 4);
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    wallGeo.setIndex(idx);
    wallGeo.computeVertexNormals();
    const wallMesh = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({
      map: maps.pitWall,
      roughness: 0.85,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }));
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    this.group.add(wallMesh);

    // chain-link catch fence along the top
    pos.length = 0;
    uv.length = 0;
    idx.length = 0;
    face(mid, top, mid, fenceTop, 0, 1, 1 / 4.5);
    const fenceGeo = new THREE.BufferGeometry();
    fenceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fenceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    fenceGeo.setIndex(idx);
    fenceGeo.computeVertexNormals();
    this.group.add(new THREE.Mesh(fenceGeo, new THREE.MeshStandardMaterial({
      map: maps.catchfence,
      alphaTest: 0.22,
      roughness: 0.45,
      metalness: 0.7,
      side: THREE.DoubleSide,
    })));

    // fence posts about every 6 m
    const steel = new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.45, metalness: 0.8 });
    const postRows = rows.filter((_r, k) => k % 3 === 0 || k === m);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, fenceTop - top, 6), steel, postRows.length);
    const dummy = new THREE.Object3D();
    postRows.forEach(({ p, r }, k) => {
      dummy.position.set(p.x + r.x * side * mid, p.y + (top + fenceTop) / 2, p.z + r.z * side * mid);
      dummy.updateMatrix();
      posts.setMatrixAt(k, dummy.matrix);
    });
    posts.instanceMatrix.needsUpdate = true;
    posts.castShadow = true;
    this.group.add(posts);

    // yellow and black chevron blocks on both blunt ends
    const capMat = new THREE.MeshStandardMaterial({ map: maps.pitChevron, roughness: 0.6, metalness: 0.05 });
    const capGeo = new THREE.BoxGeometry(wOut - wIn + 0.08, top + 0.42, 2.4);
    for (const x of [P.wallFrom + 1.2, P.wallTo - 1.2]) {
      const { p, r } = this.frameAtS(P.s0 + x);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(p.x + r.x * side * mid, p.y + (top - 0.4) / 2 + 0.01, p.z + r.z * side * mid);
      // r = (t.z, 0, -t.x), so the tangent is (-r.z, r.x)
      cap.rotation.y = Math.atan2(-r.z, r.x);
      cap.castShadow = true;
      this.group.add(cap);
    }
  }

  * addScenery(samples, hw, sampleLen) {
    if (this.scenery === 'daytona') {
      yield* this.addDaytona(samples, hw, sampleLen);
      return;
    }
    if (this.scenery === 'mountain') {
      yield* this.addMountain(samples, hw, sampleLen);
      return;
    }
    if (this.scenery === 'forest') {
      this.footprints = [];
      const pitSpot = this.placePitBuilding(hw);
      this.addPitFootprints();
      yield* growForest(this, LAND_ORDER);
      if (pitSpot) this.addPitBuilding(pitSpot, hw);
      return;
    }
    yield* this.addNormalScenery(samples, hw, sampleLen);
  }

  * addNormalScenery(samples, hw, sampleLen) {
    const maps = _maps;

    // trees
    const distToTrack = (x, z) => {
      let best = Infinity;
      for (let i = 0; i < this.count; i += 4) {
        const s = samples[i];
        const dx = x - s.p.x;
        const dz = z - s.p.z;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };

    // pick building spots first: clear of every part of the circuit, close to the start
    this.footprints = [];
    const pitSpot = this.placePitBuilding(hw);
    this.addPitFootprints();
    const standSpot = this.placeBuilding(0.02, -this.pitSide, 22.5, hw + 14.5, hw + 28.5);
    const brook = planBrook(this);
    const inKeepOut = (x, z) => this.inFootprint(x, z, 4);

    const near = [];
    const far = [];
    const grove = natureNoise;
    let guard = 0;
    // detailed trees in loose groves near the circuit
    while (near.length < 250 && guard++ < 14000) {
      if (guard % 100 === 0) yield;
      const i = Math.floor(Math.random() * this.count);
      const a = samples[i];
      const side = Math.random() < 0.5 ? 1 : -1;
      const lat = hw + 24 + Math.pow(Math.random(), 1.4) * 105;
      const x = a.p.x + a.r.x * lat * side;
      const z = a.p.z + a.r.z * lat * side;
      if (grove(x * 0.017, z * 0.017) < 0.47 && Math.random() < 0.88) continue;
      if (distToTrack(x, z) < hw + 22 || inKeepOut(x, z)) continue;
      if (near.some((t) => Math.hypot(t.x - x, t.z - z) < 4.2)) continue;
      const kind = grove(x * 0.009 + 40, z * 0.009 + 40) > 0.47 ? 'oak' : 'fir';
      near.push({ x, y: this.groundAt(x, z), z, kind, scale: (kind === 'oak' ? 0.8 : 0.85) + Math.random() * 0.75 });
    }
    yield* this.plantWoods(far, 15000, { from: hw + 70, treeLine: 200, oak: 0.3 });

    yield;
    // grandstand: local +Z faces the track, rows climb away from it
    if (standSpot) this.addGrandstand(standSpot, hw, maps);

    // a few trackside marker boards with chevrons
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.6 });
    const chevronTex = _maps.chevron ||= canvasTex(256, 96, (g, w, h) => {
      g.fillStyle = '#ff5a1f';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#0d1013';
      g.fillRect(0, h - 9, w, 9);
      g.fillRect(0, 0, w, 5);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 11;
      g.lineJoin = 'miter';
      for (let i = 0; i < 3; i++) {
        const x = 52 + i * 66;
        g.beginPath();
        g.moveTo(x, 22);
        g.lineTo(x + 30, h / 2);
        g.lineTo(x, h - 22);
        g.stroke();
      }
    });
    const boardFace = new THREE.MeshStandardMaterial({
      map: chevronTex,
      roughness: 0.55,
      emissive: 0xffffff,
      emissiveMap: chevronTex,
      emissiveIntensity: 0.22,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 12; i++) {
      const s = samples[Math.floor((i / 12) * this.count + this.count * 0.05) % this.count];
      for (const side of [1, -1]) {
        if (Math.random() < 0.45) continue;
        const bx = s.p.x + s.r.x * side * (hw + 5.6);
        const bz = s.p.z + s.r.z * side * (hw + 5.6);
        // skip boards that would stand on another part of the circuit or in a building
        if (this.trackDist(bx, bz) < hw + 5 || this.inFootprint(bx, bz, 2)) continue;
        const board = new THREE.Group();
        board.position.set(bx, s.p.y, bz);
        board.rotation.y = Math.atan2(s.t.x, s.t.z) + (side > 0 ? Math.PI : 0);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 0.22), boardMat);
        post.position.y = 1.2;
        board.add(post);
        const face = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 0.12), boardFace);
        face.position.y = 2.1;
        face.castShadow = true;
        board.add(face);
        this.group.add(board);
      }
    }

    yield;
    // pit building behind the pit lane
    if (pitSpot) this.addPitBuilding(pitSpot, hw);

    yield;
    // shrubs close to the circuit
    const shrubs = [];
    let bushGuard = 0;
    while (shrubs.length < 170 && bushGuard++ < 2500) {
      const idx = Math.floor(Math.random() * this.count);
      const u = idx / this.count;
      if (u < 0.05 || u > 0.95) continue;
      const s = samples[idx];
      const side = Math.random() < 0.5 ? 1 : -1;
      const dist = hw + 13 + Math.random() * 34;
      const x = s.p.x + s.r.x * dist * side;
      const z = s.p.z + s.r.z * dist * side;
      if (grove(x * 0.03 + 9, z * 0.03) < 0.45) continue;
      if (distToTrack(x, z) < hw + 11.5 || this.inFootprint(x, z, 2)) continue;
      shrubs.push({ x, y: this.vergeY(idx, side, dist), z, scale: 0.8 + Math.random() * 1.3 });
    }
    this.group.add(yield* buildForest({ near, far, shrubs }));
    yield* growPark(this, brook);
    yield* this.addGrass();

    yield;
    // floodlights so evening and bad-weather races read well
    this.addFloodlights(samples, hw);

    // tyre walls on the outside of the tighter corners
    this.addTyreWalls(samples, hw, sampleLen);
  }

  addGrandstand(spot, hw, maps) {
    const anchor = spot.a;
    const stand = new THREE.Group();
    stand.position.set(
      anchor.p.x + anchor.r.x * spot.side * (hw + 17),
      anchor.p.y,
      anchor.p.z + anchor.r.z * spot.side * (hw + 17),
    );
    stand.rotation.y = Math.atan2(anchor.t.x, anchor.t.z) - spot.side * Math.PI / 2;

    const crowdMat = new THREE.MeshStandardMaterial({
      map: maps.standCrowd,
      roughness: 0.95,
      metalness: 0,
    });
    const concrete = new THREE.MeshStandardMaterial({
      color: 0xb9bcbd,
      roughness: 0.9,
      metalness: 0,
    });

    for (let row = 0; row < 5; row++) {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(42, 0.95, 2.4), crowdMat);
      tier.position.set(0, 0.6 + row * 0.9, -row * 2.2);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);

      const step = new THREE.Mesh(new THREE.BoxGeometry(42, 0.9, 0.24), concrete);
      step.position.set(0, 0.5 + row * 0.9, 1.2 - row * 2.2);
      stand.add(step);
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(44, 0.25, 13), new THREE.MeshStandardMaterial({
      color: 0x30363b,
      roughness: 0.5,
      metalness: 0.6,
    }));
    roof.position.set(0, 9.4, -4.4);
    roof.castShadow = true;
    stand.add(roof);

    for (const px of [-20, -10, 0, 10, 20]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 8.2, 0.3), concrete);
      post.position.set(px, 4.6, 1.0);
      stand.add(post);
    }

    const base = new THREE.Mesh(new THREE.BoxGeometry(44, 0.6, 13), concrete);
    base.position.set(0, 0.1, -4.4);
    base.receiveShadow = true;
    stand.add(base);

    // plinth down to the ground so the stand never floats on hills
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(43.6, 8, 12.6), concrete);
    plinth.position.set(0, -4.0, -4.4);
    stand.add(plinth);

    this.group.add(stand);
  }

  addPitBuilding(spot, hw) {
    const anchor = spot.a;
    const pit = new THREE.Group();
    pit.position.set(
      anchor.p.x + anchor.r.x * spot.side * spot.lat,
      anchor.p.y,
      anchor.p.z + anchor.r.z * spot.side * spot.lat,
    );
    pit.rotation.y = Math.atan2(anchor.t.x, anchor.t.z) - spot.side * Math.PI / 2;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9dcde, roughness: 0.75, metalness: 0.05 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.55, metalness: 0.1 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.5, metalness: 0.4 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0d141b,
      roughness: 0.08,
      metalness: 0.9,
      envMapIntensity: 1.4,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(50, 7.4, 10), wallMat);
    body.position.y = 2.6;
    body.castShadow = true;
    body.receiveShadow = true;
    pit.add(body);

    const foundation = new THREE.Mesh(new THREE.BoxGeometry(50, 8.4, 10.02), wallMat);
    foundation.position.y = -4.2;
    pit.add(foundation);

    // roof and parapet (local +Z points toward the track on this side)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(52, 0.3, 12.4), doorMat);
    roof.position.set(0, 6.45, 0.6);
    roof.castShadow = true;
    pit.add(roof);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(50.4, 0.5, 0.3), trimMat);
    fascia.position.set(0, 5.35, 5.05);
    pit.add(fascia);

    // garage doors and upper windows on the track-facing side
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 6.8;
      const door = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.5, 0.16), doorMat);
      door.position.set(x, 1.85, 5.04);
      pit.add(door);
      const header = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 0.2), trimMat);
      header.position.set(x, 3.68, 5.06);
      pit.add(header);
      const win = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.1, 0.14), glassMat);
      win.position.set(x, 4.5, 5.05);
      pit.add(win);
      // dark service door on each gable end
      for (const end of [1, -1]) {
        const sideDoor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.6, 3.2), doorMat);
        sideDoor.position.set(end * 25.02, 1.5, 0);
        pit.add(sideDoor);
      }
    }

    // roof sign
    const signTex = _maps.roofSign ||= canvasTex(1024, 96, (g, w, h) => {
      g.fillStyle = '#0c0f12';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff5a1f';
      g.fillRect(0, h - 7, w, 7);
      g.fillStyle = '#ffffff';
      g.font = 'italic 800 54px Helvetica, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TRACKFORGE RACING', w / 2, h / 2 - 2);
    });
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(16.4, 1.75, 0.25), doorMat);
    signBack.position.set(0, 7.45, 4.7);
    pit.add(signBack);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 1.45),
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 0.35,
        roughness: 0.6,
      }),
    );
    sign.position.set(0, 7.45, 4.86);
    pit.add(sign);

    this.group.add(pit);
  }

  addFloodlights(samples, hw) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3c4248, roughness: 0.48, metalness: 0.75 });
    this.lampMat = new THREE.MeshStandardMaterial({
      color: 0x24272b,
      emissive: 0xfff0d2,
      emissiveIntensity: 0.05,
      roughness: 0.4,
      metalness: 0.2,
    });
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.5, metalness: 0.6 });
    const poleGeo = new THREE.CylinderGeometry(0.085, 0.17, 12.5, 10);
    const lampGeo = new THREE.BoxGeometry(0.38, 0.24, 0.05);
    const count = 12;
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(((i + 0.4) / count) * this.count) % this.count;
      const s = samples[idx];
      const side = i % 2 ? 1 : -1;
      const baseX = s.p.x + s.r.x * side * (this.limit + 2.2);
      const baseZ = s.p.z + s.r.z * side * (this.limit + 2.2);
      const baseY = s.p.y - 0.16;
      if (this.trackDist(baseX, baseZ) < this.limit + 1.5 || this.inFootprint(baseX, baseZ, 3)) continue;

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(baseX, baseY + 6.25, baseZ);
      pole.castShadow = true;
      this.group.add(pole);

      const bank = new THREE.Group();
      bank.position.set(baseX - s.r.x * side * 1.15, baseY + 12.5, baseZ - s.r.z * side * 1.15);
      bank.rotation.y = Math.atan2(-s.t.z, s.t.x);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.34, 0.42), bankMat);
      bank.add(housing);
      for (let k = 0; k < 4; k++) {
        const lamp = new THREE.Mesh(lampGeo, this.lampMat);
        lamp.position.set((k - 1.5) * 0.55, 0, side > 0 ? 0.2 : -0.2);
        bank.add(lamp);
      }
      this.group.add(bank);
    }
  }

  /* Sweep a ribbon between two (lat, y) profiles into raw vertex/uv/index arrays. */
  appendSweptStrip(pos, uv, idx, sliceIds, side, getA, getB, uPerMeter, vA, vB) {
    const m = sliceIds.length;
    const base = pos.length / 3;
    let arc = 0;
    for (let k = 0; k <= m; k++) {
      const sIdx = sliceIds[k % m];
      const s = this.samples[sIdx];
      if (k > 0) {
        const prev = this.samples[sliceIds[(k - 1) % m]];
        arc += Math.hypot(s.p.x - prev.p.x, s.p.z - prev.p.z);
      }
      const u = arc * uPerMeter;
      const a = getA(sIdx, s);
      const b = getB(sIdx, s);
      pos.push(
        s.p.x + s.r.x * (side * a.lat), a.y, s.p.z + s.r.z * (side * a.lat),
        s.p.x + s.r.x * (side * b.lat), b.y, s.p.z + s.r.z * (side * b.lat),
      );
      uv.push(u, vA, u, vB);
    }
    for (let k = 0; k < m; k++) {
      const a = base + k * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
  }

  * addDaytona(samples, hw) {
    const maps = _maps;
    const outSide = this.outsideSide;
    const inSide = this.insideSide;
    const lim = this.limit;

    // inner SAFER barrier + steel top rail
    const wallMat = new THREE.MeshStandardMaterial({
      map: maps.daytonaWall,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xd9dde0,
      roughness: 0.45,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    // the inner wall and rail swing out around the pit lane
    const inLat = this.sideLatArray(inSide);
    const inWall = new THREE.Mesh(wall(samples, inLat, 0.95, 0.3, this.length / 4, inSide < 0), wallMat);
    inWall.castShadow = true;
    inWall.receiveShadow = true;
    this.group.add(inWall);
    this.group.add(new THREE.Mesh(
      ribbon(samples, this.sideLatArray(inSide, lim, -0.14), this.sideLatArray(inSide, lim, 0.14), 0.96, 0.96, this.length / 4),
      railMat,
    ));

    yield;
    // outer taller SAFER barrier + coping rail (clear of the pit lane)
    const outLat = this.sideLatArray(outSide);
    const outWall = new THREE.Mesh(wall(samples, outLat, 1.32, 0.36, this.length / 4, outSide < 0), wallMat);
    outWall.castShadow = true;
    outWall.receiveShadow = true;
    this.group.add(outWall);
    this.group.add(new THREE.Mesh(
      ribbon(samples, this.sideLatArray(outSide, lim, -0.16), this.sideLatArray(outSide, lim, 0.16), 1.33, 1.33, this.length / 4),
      railMat,
    ));

    yield;
    // curved catchfence above the entire outer SAFER wall
    const stride = Math.max(1, Math.floor(this.count / 340));
    const sliceIds = [];
    for (let i = 0; i < this.count; i += stride) sliceIds.push(i);

    const fencePos = [];
    const fenceUv = [];
    const fenceIdx = [];
    this.appendSweptStrip(
      fencePos, fenceUv, fenceIdx, sliceIds, outSide,
      (_i, s) => ({ lat: lim + 0.05, y: s.p.y + 1.33 }),
      (_i, s) => ({ lat: lim - 0.12, y: s.p.y + 3.2 }),
      1 / 4.5, 0, 0.62,
    );
    this.appendSweptStrip(
      fencePos, fenceUv, fenceIdx, sliceIds, outSide,
      (_i, s) => ({ lat: lim - 0.12, y: s.p.y + 3.2 }),
      (_i, s) => ({ lat: lim - 0.68, y: s.p.y + 4.55 }),
      1 / 4.5, 0.62, 1.0,
    );
    const fenceGeo = new THREE.BufferGeometry();
    fenceGeo.setAttribute('position', new THREE.Float32BufferAttribute(fencePos, 3));
    fenceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fenceUv, 2));
    fenceGeo.setIndex(fenceIdx);
    fenceGeo.computeVertexNormals();
    const fenceMat = new THREE.MeshStandardMaterial({
      map: maps.catchfence,
      alphaTest: 0.22,
      roughness: 0.45,
      metalness: 0.7,
      side: THREE.DoubleSide,
    });
    this.group.add(new THREE.Mesh(fenceGeo, fenceMat));

    yield;
    // curved steel catchfence posts along the outer wall
    const postStep = Math.max(1, Math.round(6 / this.spacing));
    const postSpots = [];
    for (let i = 0; i < this.count; i += postStep) postSpots.push(samples[i]);
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.45, metalness: 0.8 });
    const postLoGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.95, 6);
    const postHiGeo = new THREE.CylinderGeometry(0.048, 0.055, 1.48, 6);
    const postLoMesh = new THREE.InstancedMesh(postLoGeo, steelMat, postSpots.length);
    const postHiMesh = new THREE.InstancedMesh(postHiGeo, steelMat, postSpots.length);
    const dummy = new THREE.Object3D();
    const qTilt = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    postSpots.forEach((s, idx) => {
      const yaw = Math.atan2(s.t.x, s.t.z);
      qYaw.setFromAxisAngle(UP, yaw);
      // lower vertical-ish stanchion
      dummy.position.set(
        s.p.x + s.r.x * outSide * (lim + 0.02),
        s.p.y + 2.26,
        s.p.z + s.r.z * outSide * (lim + 0.02),
      );
      qTilt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), outSide * 0.09);
      dummy.quaternion.copy(qYaw).multiply(qTilt);
      dummy.updateMatrix();
      postLoMesh.setMatrixAt(idx, dummy.matrix);

      // upper inward-angled overhang arm
      dummy.position.set(
        s.p.x + s.r.x * outSide * (lim - 0.36),
        s.p.y + 3.88,
        s.p.z + s.r.z * outSide * (lim - 0.36),
      );
      qTilt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), outSide * 0.38);
      dummy.quaternion.copy(qYaw).multiply(qTilt);
      dummy.updateMatrix();
      postHiMesh.setMatrixAt(idx, dummy.matrix);
    });
    this.group.add(postLoMesh, postHiMesh);

    yield;
    // continuous 3-tier Daytona mega-grandstands wrapping around the entire outside
    const reach = this.computeSafeReach(outSide, 46, 24);
    const standScale = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      standScale[i] = clamp((reach[i] - 4) / 38, 0, 1);
    }

    const crowdPos = [];
    const crowdUv = [];
    const crowdIdx = [];
    const concPos = [];
    const concUv = [];
    const concIdx = [];
    const glassPos = [];
    const glassUv = [];
    const glassIdx = [];
    const trimPos = [];
    const trimUv = [];
    const trimIdx = [];

    // front concourse walkway
    this.appendSweptStrip(
      concPos, concUv, concIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 0.1, y: s.p.y - 0.1 }),
      (i, s) => ({ lat: lim + 3.2 * standScale[i], y: s.p.y + 1.5 * standScale[i] }),
      1 / 12, 0, 1,
    );
    yield;
    // lower seating deck
    this.appendSweptStrip(
      crowdPos, crowdUv, crowdIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 3.2 * standScale[i], y: s.p.y + 1.5 * standScale[i] }),
      (i, s) => ({ lat: lim + 14.5 * standScale[i], y: s.p.y + 9.8 * standScale[i] }),
      1 / 24, 0, 1.35,
    );
    // mid concourse fascia riser + walkway
    this.appendSweptStrip(
      trimPos, trimUv, trimIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 14.5 * standScale[i], y: s.p.y + 9.8 * standScale[i] }),
      (i, s) => ({ lat: lim + 14.7 * standScale[i], y: s.p.y + 11.4 * standScale[i] }),
      1 / 16, 0, 1,
    );
    this.appendSweptStrip(
      concPos, concUv, concIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 14.7 * standScale[i], y: s.p.y + 11.4 * standScale[i] }),
      (i, s) => ({ lat: lim + 16.8 * standScale[i], y: s.p.y + 11.6 * standScale[i] }),
      1 / 12, 0, 1,
    );
    yield;
    // middle seating deck
    this.appendSweptStrip(
      crowdPos, crowdUv, crowdIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 16.8 * standScale[i], y: s.p.y + 11.6 * standScale[i] }),
      (i, s) => ({ lat: lim + 28.4 * standScale[i], y: s.p.y + 21.4 * standScale[i] }),
      1 / 24, 0, 1.4,
    );
    // upper concourse + luxury press/suite glass band
    this.appendSweptStrip(
      concPos, concUv, concIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 28.4 * standScale[i], y: s.p.y + 21.4 * standScale[i] }),
      (i, s) => ({ lat: lim + 30.2 * standScale[i], y: s.p.y + 21.6 * standScale[i] }),
      1 / 12, 0, 1,
    );
    this.appendSweptStrip(
      glassPos, glassUv, glassIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 30.2 * standScale[i], y: s.p.y + 21.6 * standScale[i] }),
      (i, s) => ({ lat: lim + 30.3 * standScale[i], y: s.p.y + 24.3 * standScale[i] }),
      1 / 10, 0, 1,
    );
    this.appendSweptStrip(
      trimPos, trimUv, trimIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 30.3 * standScale[i], y: s.p.y + 24.3 * standScale[i] }),
      (i, s) => ({ lat: lim + 30.7 * standScale[i], y: s.p.y + 24.9 * standScale[i] }),
      1 / 16, 0, 1,
    );
    yield;
    // upper seating deck
    this.appendSweptStrip(
      crowdPos, crowdUv, crowdIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 30.7 * standScale[i], y: s.p.y + 24.9 * standScale[i] }),
      (i, s) => ({ lat: lim + 42.4 * standScale[i], y: s.p.y + 35.6 * standScale[i] }),
      1 / 24, 0, 1.45,
    );
    // top parapet rim + solid outer concrete wall down to the ground
    this.appendSweptStrip(
      concPos, concUv, concIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 42.4 * standScale[i], y: s.p.y + 35.6 * standScale[i] }),
      (i, s) => ({ lat: lim + 43.8 * standScale[i], y: s.p.y + 37.0 * standScale[i] }),
      1 / 12, 0, 1,
    );
    this.appendSweptStrip(
      concPos, concUv, concIdx, sliceIds, outSide,
      (i, s) => ({ lat: lim + 43.8 * standScale[i], y: s.p.y + 37.0 * standScale[i] }),
      (i, _s) => ({ lat: lim + 44.0 * standScale[i], y: -2.0 }),
      1 / 16, 0, 1,
    );

    const buildMesh = (pos, uv, idx, mat, castShadow = true) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    const crowdMat = new THREE.MeshStandardMaterial({
      map: maps.daytonaCrowd,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const concMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.88,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0f1a24,
      roughness: 0.08,
      metalness: 0.88,
      envMapIntensity: 1.5,
      side: THREE.DoubleSide,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x0d2f70,
      roughness: 0.55,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });

    buildMesh(crowdPos, crowdUv, crowdIdx, crowdMat, true);
    buildMesh(concPos, concUv, concIdx, concMat, true);
    buildMesh(glassPos, glassUv, glassIdx, glassMat, false);
    buildMesh(trimPos, trimUv, trimIdx, trimMat, false);

    yield;
    // stadium light towers along the top rim of the upper grandstand
    this.lampMat = new THREE.MeshStandardMaterial({
      color: 0x24272b,
      emissive: 0xfff0d2,
      emissiveIntensity: 0.05,
      roughness: 0.35,
      metalness: 0.2,
    });
    const towerStep = Math.max(1, Math.round(20 / this.spacing));
    const towers = [];
    for (let i = 0; i < this.count; i += towerStep) {
      if (standScale[i] >= 0.45) towers.push({ s: samples[i], sc: standScale[i] });
    }
    if (towers.length) {
      const mastGeo = new THREE.CylinderGeometry(0.14, 0.22, 9.5, 8);
      const rackGeo = new THREE.BoxGeometry(3.8, 1.35, 0.38);
      const bulbGeo = new THREE.PlaneGeometry(3.4, 1.05);
      const mastMesh = new THREE.InstancedMesh(mastGeo, steelMat, towers.length);
      const rackMesh = new THREE.InstancedMesh(rackGeo, new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.5, metalness: 0.6 }), towers.length);
      const bulbMesh = new THREE.InstancedMesh(bulbGeo, this.lampMat, towers.length);
      towers.forEach(({ s, sc }, idx) => {
        const lat = lim + 42.8 * sc;
        const baseY = s.p.y + 35.8 * sc;
        const bx = s.p.x + s.r.x * outSide * lat;
        const bz = s.p.z + s.r.z * outSide * lat;
        const faceYaw = Math.atan2(-s.r.x * outSide, -s.r.z * outSide);

        dummy.position.set(bx, baseY + 4.75, bz);
        dummy.rotation.set(0, faceYaw, 0);
        dummy.updateMatrix();
        mastMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(bx - s.r.x * outSide * 0.4, baseY + 9.4, bz - s.r.z * outSide * 0.4);
        dummy.rotation.set(0.32, faceYaw, 0, 'YXZ');
        dummy.updateMatrix();
        rackMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(bx - s.r.x * outSide * 0.62, baseY + 9.32, bz - s.r.z * outSide * 0.62);
        dummy.updateMatrix();
        bulbMesh.setMatrixAt(idx, dummy.matrix);
      });
      this.group.add(mastMesh, rackMesh, bulbMesh);
    }

    yield;
    // infield structures: pit garages + giant painted Daytona-style turf emblem
    this.footprints = [];
    const pitSpot = this.placePitBuilding(hw);
    if (pitSpot) this.addPitBuilding(pitSpot, hw);
    this.addPitFootprints();

    const logoSpot = this.placeBuilding(0.32, inSide, 20, hw + 14, hw + 40);
    if (logoSpot) {
      const a = logoSpot.a;
      const logoTex = _maps.fieldLogo ||= canvasTex(1024, 512, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        // subtle mowed border + bright painted emblem
        g.fillStyle = 'rgba(255, 255, 255, 0.9)';
        g.font = 'italic 900 176px Helvetica, Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.strokeStyle = 'rgba(12, 45, 110, 0.95)';
        g.lineWidth = 18;
        g.strokeText('DAYTONA', w / 2, h * 0.42);
        g.fillText('DAYTONA', w / 2, h * 0.42);
        // color crest bar below
        const bars = ['#ff5a1f', '#f2b824', '#1554b5', '#288a54'];
        const bw = 90;
        const startX = w / 2 - (bars.length * bw) / 2;
        bars.forEach((col, bi) => {
          g.fillStyle = col;
          g.fillRect(startX + bi * bw, h * 0.66, bw - 8, 34);
        });
      });
      const logoMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(34, 17),
        new THREE.MeshStandardMaterial({
          map: logoTex,
          transparent: true,
          alphaTest: 0.15,
          roughness: 0.95,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
      );
      const midLat = (logoSpot.near + logoSpot.far) * 0.5;
      logoMesh.position.set(
        a.p.x + a.r.x * inSide * midLat,
        0.06,
        a.p.z + a.r.z * inSide * midLat,
      );
      logoMesh.rotation.order = 'YXZ';
      logoMesh.rotation.y = Math.atan2(a.t.x, a.t.z) - inSide * Math.PI / 2;
      logoMesh.rotation.x = -Math.PI / 2;
      logoMesh.receiveShadow = true;
      this.group.add(logoMesh);
    }

    yield;
    yield* growInfield(this);
    yield;
    // woods beyond the stadium rim
    const far = [];
    yield* this.plantWoods(far, 3000, { from: hw + 130, treeLine: 400, oak: 0.7 });
    this.group.add(yield* buildForest({ far }));
  }

  * addMountain(samples, hw) {
    const maps = _maps;
    const outSide = this.outsideSide;
    const inSide = this.insideSide;
    const lim = this.limit;
    const n = this.count;

    // 1. Stacked-stone parapet wall along the cliff drop-off side
    this.stoneWallMat = new THREE.MeshStandardMaterial({
      map: maps.stoneWall,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const stonePos = [];
    const stoneUv = [];
    const stoneIdx = [];
    const allSlices = [];
    for (let i = 0; i < n; i++) allSlices.push(i);
    // inner face (swings outward around the pit lane)
    this.appendSweptStrip(
      stonePos, stoneUv, stoneIdx, allSlices, outSide,
      (i, s) => ({ lat: lim + this.pitExtra(i), y: s.p.y - 0.5 }),
      (i, s) => ({ lat: lim + this.pitExtra(i), y: s.p.y + 0.78 }),
      1 / 4.2, 0, 1,
    );
    // top coping face
    this.appendSweptStrip(
      stonePos, stoneUv, stoneIdx, allSlices, outSide,
      (i, s) => ({ lat: lim + this.pitExtra(i) - 0.04, y: s.p.y + 0.78 }),
      (i, s) => ({ lat: lim + this.pitExtra(i) + 0.68, y: s.p.y + 0.78 }),
      1 / 4.2, 0.78, 1.0,
    );
    // outer wall face sunk down into the cliff slope
    this.appendSweptStrip(
      stonePos, stoneUv, stoneIdx, allSlices, outSide,
      (i, s) => ({ lat: lim + this.pitExtra(i) + 0.64, y: s.p.y + 0.78 }),
      (i, s) => ({ lat: lim + this.pitExtra(i) + 0.64, y: s.p.y - 2.8 }),
      1 / 4.2, 0, 1,
    );
    const stoneGeo = new THREE.BufferGeometry();
    stoneGeo.setAttribute('position', new THREE.Float32BufferAttribute(stonePos, 3));
    stoneGeo.setAttribute('uv', new THREE.Float32BufferAttribute(stoneUv, 2));
    stoneGeo.setIndex(stoneIdx);
    stoneGeo.computeVertexNormals();
    const stoneMesh = new THREE.Mesh(stoneGeo, this.stoneWallMat);
    stoneMesh.castShadow = true;
    stoneMesh.receiveShadow = true;
    this.group.add(stoneMesh);

    yield;
    // 2. Compute safe reaches on cliff wall (inside) and plunging valley slope (outside)
    const outReach = this.computeSafeReach(outSide, 118, 24);
    const inReach = this.computeSafeReach(inSide, 62, 22);
    const stride = Math.max(1, Math.floor(n / 560));
    const sliceIds = [];
    for (let i = 0; i < n; i += stride) sliceIds.push(i);
    const m = sliceIds.length;

    yield;
    // 3. Plunging cliff drop-off slope on outsideSide
    const slopeRows = 20;
    const slopePos = new Float32Array((m + 1) * (slopeRows + 1) * 3);
    const slopeUv = new Float32Array((m + 1) * (slopeRows + 1) * 2);
    const slopeIdx = [];

    let arc = 0;
    for (let k = 0; k <= m; k++) {
      const i = sliceIds[k % m];
      const s = samples[i];
      if (k > 0) {
        const prev = samples[sliceIds[(k - 1) % m]];
        arc += Math.hypot(s.p.x - prev.p.x, s.p.z - prev.p.z);
      }
      const reach = Math.max(8, outReach[i]);
      const targetY = Math.max(-85, s.p.y - reach * 0.85);
      for (let r = 0; r <= slopeRows; r++) {
        const f = r / slopeRows;
        // steep rocky drop near the road, flaring smoothly out to the valley floor
        // (the pit lane pushes the start of the slope outward)
        const lat = lim + 0.55 + this.pitExtra(i) + Math.pow(f, 1.35) * reach;
        const dropFrac = Math.pow(f, 0.72);
        let y = s.p.y - 0.35 + (targetY - (s.p.y - 0.35)) * dropFrac;
        const wx = s.p.x + s.r.x * (outSide * lat);
        const wz = s.p.z + s.r.z * (outSide * lat);
        if (f > 0.06 && f < 0.96) {
          const crag = fbm3(wx * 0.045, y * 0.045, wz * 0.045, 5);
          y += crag * 8.5 * Math.sin(f * Math.PI);
        }
        const vi = k * (slopeRows + 1) + r;
        slopePos[vi * 3 + 0] = wx;
        slopePos[vi * 3 + 1] = y;
        slopePos[vi * 3 + 2] = wz;
        slopeUv[vi * 2 + 0] = arc * 0.06;
        slopeUv[vi * 2 + 1] = f * 7.0;
      }
    }
    for (let k = 0; k < m; k++) {
      for (let r = 0; r < slopeRows; r++) {
        const a = k * (slopeRows + 1) + r;
        const b = a + 1;
        const c = (k + 1) * (slopeRows + 1) + r;
        const d = c + 1;
        slopeIdx.push(a, c, b, b, c, d);
      }
    }
    const slopeGeo = new THREE.BufferGeometry();
    slopeGeo.setAttribute('position', new THREE.BufferAttribute(slopePos, 3));
    slopeGeo.setAttribute('uv', new THREE.BufferAttribute(slopeUv, 2));
    slopeGeo.setIndex(slopeIdx);
    slopeGeo.computeVertexNormals();
    this.slopeMat = landMaterial({ side: THREE.DoubleSide, snowLine: 165, rockiness: 0.02 });
    const slopeMesh = new THREE.Mesh(slopeGeo, this.slopeMat);
    slopeMesh.receiveShadow = true;
    slopeMesh.renderOrder = LAND_ORDER;
    this.group.add(slopeMesh);

    yield;
    // 4. Towering craggy granite cliff wall & mountain massif on insideSide
    const cliffRows = 30;
    const cliffPos = new Float32Array((m + 1) * (cliffRows + 1) * 3);
    const cliffUv = new Float32Array((m + 1) * (cliffRows + 1) * 2);
    const cliffIdx = [];
    const cliffTopSpots = [];

    arc = 0;
    for (let k = 0; k <= m; k++) {
      const i = sliceIds[k % m];
      const s = samples[i];
      if (k > 0) {
        const prev = samples[sliceIds[(k - 1) % m]];
        arc += Math.hypot(s.p.x - prev.p.x, s.p.z - prev.p.z);
      }
      const safeIn = Math.max(4, inReach[i]);
      const cliffH = clamp(safeIn * 1.15, 7, 58);
      const ridgeNoise = fbm3(s.p.x * 0.022, 0.5, s.p.z * 0.022, 3);
      const peakH = cliffH * (0.85 + 0.3 * (ridgeNoise * 0.5 + 0.5));
      const wallFoot = Math.min(safeIn * 0.42, 16);

      for (let r = 0; r <= cliffRows; r++) {
        const f = r / cliffRows;
        let lat;
        let y;
        if (f <= 0.78) {
          // sheer steep rocky face climbing sharply upward right beside the road
          const cf = f / 0.78;
          lat = lim + 0.12 + Math.pow(cf, 1.35) * wallFoot;
          y = s.p.y - 0.35 + (peakH + 0.35) * Math.pow(cf, 0.88);
        } else {
          // upper ridge crest tapering back down toward the interior spine
          const tf = (f - 0.78) / 0.22;
          lat = lim + 0.12 + wallFoot + tf * Math.max(2, safeIn - wallFoot);
          y = s.p.y + peakH - tf * Math.min(8, peakH * 0.35);
        }

        let wx = s.p.x + s.r.x * (inSide * lat);
        let wz = s.p.z + s.r.z * (inSide * lat);
        if (f > 0.04) {
          // broad buttresses with sharper breaks on top
          const crag = fbm3(wx * 0.055, y * 0.05, wz * 0.055, 5) * 1.35;
          const latJitter = crag * Math.min(4.2, safeIn * 0.24) * Math.sin(f * Math.PI);
          const safeLat = Math.max(lim + 0.12, lat + latJitter);
          wx = s.p.x + s.r.x * (inSide * safeLat);
          wz = s.p.z + s.r.z * (inSide * safeLat);
          y += crag * 3.4 * Math.min(1, f * 3);
        }

        const vi = k * (cliffRows + 1) + r;
        cliffPos[vi * 3 + 0] = wx;
        cliffPos[vi * 3 + 1] = y;
        cliffPos[vi * 3 + 2] = wz;
        cliffUv[vi * 2 + 0] = arc * 0.08;
        cliffUv[vi * 2 + 1] = f * 6.8;

        if (k < m && r > cliffRows * 0.79 && r < cliffRows - 1 && (k + r) % 3 === 0 && safeIn >= 10) {
          cliffTopSpots.push({ x: wx, y: y - 1.35, z: wz });
        }
      }
    }
    for (let k = 0; k < m; k++) {
      for (let r = 0; r < cliffRows; r++) {
        const a = k * (cliffRows + 1) + r;
        const b = a + 1;
        const c = (k + 1) * (cliffRows + 1) + r;
        const d = c + 1;
        cliffIdx.push(a, c, b, b, c, d);
      }
    }
    const cliffGeo = new THREE.BufferGeometry();
    cliffGeo.setAttribute('position', new THREE.BufferAttribute(cliffPos, 3));
    cliffGeo.setAttribute('uv', new THREE.BufferAttribute(cliffUv, 2));
    cliffGeo.setIndex(cliffIdx);
    cliffGeo.computeVertexNormals();
    this.cliffMat = landMaterial({ side: THREE.DoubleSide, snowLine: 165, rockiness: 0.1 });
    const cliffMesh = new THREE.Mesh(cliffGeo, this.cliffMat);
    cliffMesh.castShadow = true;
    cliffMesh.renderOrder = LAND_ORDER;
    cliffMesh.receiveShadow = true;
    this.group.add(cliffMesh);

    yield;
    // 5. Scenic rock-cut tunnel on a clear straight/gentle section away from start & jumps
    this.lampMat = new THREE.MeshStandardMaterial({
      color: 0x302418,
      emissive: 0xffb24a,
      emissiveIntensity: 0.2,
      roughness: 0.4,
    });
    const tunnelSpan = Math.max(8, Math.round(28 / this.spacing));
    const jumpClear = 34;
    let tunnelCenter = -1;
    for (let i = Math.floor(n * 0.22); i < Math.floor(n * 0.8); i += 3) {
      const sHere = i * this.spacing;
      const nearJump = this.jumps.some((j) => {
        const ds = Math.abs(sHere - j.s0);
        return Math.min(ds, this.length - ds) < jumpClear;
      });
      if (nearJump) continue;
      // keep the tunnel off the pit lane and its wall
      if (this.pitDistS(sHere) < tunnelSpan * this.spacing * 0.5 + 12) continue;
      let ok = true;
      for (let o = -tunnelSpan; o <= tunnelSpan; o += 2) {
        const idx = (i + o + n) % n;
        if (outReach[idx] < 32 || inReach[idx] < 18) { ok = false; break; }
      }
      if (ok) { tunnelCenter = i; break; }
    }
    if (tunnelCenter >= 0) {
      const tStart = tunnelCenter - Math.floor(tunnelSpan * 0.5);
      const tCount = tunnelSpan;
      const archSegs = 12;
      const tunPos = [];
      const tunUv = [];
      const tunIdx = [];
      const dummy = new THREE.Object3D();

      // inner vaulted rock tunnel ceiling + outer rock overburden ridge
      for (let step = 0; step <= tCount; step++) {
        const idx = (tStart + step + n) % n;
        const s = samples[idx];
        const u = step / tCount;
        // rock overhang tapers cleanly at the portals
        const archR = lim + 0.8;
        const archH = 8.4;
        for (let a = 0; a <= archSegs; a++) {
          const theta = (a / archSegs) * Math.PI; // 0 (outsideSide) -> pi (insideSide)
          const sideSign = outSide;
          const lat = Math.cos(theta) * archR;
          let y = s.p.y + Math.sin(theta) * archH;
          if (a > 1 && a < archSegs - 1) {
            const nRock = fbm3(s.p.x * 0.14 + a, y * 0.14, s.p.z * 0.14, 2);
            y += nRock * 0.45;
          }
          tunPos.push(s.p.x + s.r.x * sideSign * lat, y, s.p.z + s.r.z * sideSign * lat);
          tunUv.push(u * 3.5, (a / archSegs) * 2.5);
        }
      }
      for (let step = 0; step < tCount; step++) {
        for (let a = 0; a < archSegs; a++) {
          const p0 = step * (archSegs + 1) + a;
          const p1 = p0 + 1;
          const p2 = (step + 1) * (archSegs + 1) + a;
          const p3 = p2 + 1;
          tunIdx.push(p0, p2, p1, p1, p2, p3);
        }
      }
      // outer rock cap over the tunnel so it blends into the mountainside above
      const outerBase = tunPos.length / 3;
      for (let step = 0; step <= tCount; step++) {
        const idx = (tStart + step + n) % n;
        const s = samples[idx];
        const u = step / tCount;
        const portalFade = Math.sin(u * Math.PI);
        const capH = 10.0 + portalFade * 5.5;
        for (let a = 0; a <= archSegs; a++) {
          const theta = (a / archSegs) * Math.PI;
          const lat = Math.cos(theta) * (lim + 2.2) - (a / archSegs) * 3.5;
          let y = s.p.y + Math.sin(theta) * capH;
          const wx = s.p.x + s.r.x * outSide * lat;
          const wz = s.p.z + s.r.z * outSide * lat;
          y += fbm3(wx * 0.08, y * 0.08, wz * 0.08, 3) * 1.4;
          tunPos.push(wx, y, wz);
          tunUv.push(u * 3.5, (a / archSegs) * 2.5);
        }
      }
      for (let step = 0; step < tCount; step++) {
        for (let a = 0; a < archSegs; a++) {
          const p0 = outerBase + step * (archSegs + 1) + a;
          const p1 = p0 + 1;
          const p2 = outerBase + (step + 1) * (archSegs + 1) + a;
          const p3 = p2 + 1;
          tunIdx.push(p0, p1, p2, p1, p3, p2);
        }
      }
      // portal end caps closing the gap between inner arch and outer rock cap
      for (const endStep of [0, tCount]) {
        const inRow = endStep * (archSegs + 1);
        const outRow = outerBase + endStep * (archSegs + 1);
        for (let a = 0; a < archSegs; a++) {
          if (endStep === 0) tunIdx.push(inRow + a, inRow + a + 1, outRow + a, inRow + a + 1, outRow + a + 1, outRow + a);
          else tunIdx.push(inRow + a, outRow + a, inRow + a + 1, inRow + a + 1, outRow + a, outRow + a + 1);
        }
      }

      const tunGeo = new THREE.BufferGeometry();
      tunGeo.setAttribute('position', new THREE.Float32BufferAttribute(tunPos, 3));
      tunGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tunUv, 2));
      tunGeo.setIndex(tunIdx);
      tunGeo.computeVertexNormals();
      const tunMat = landMaterial({ side: THREE.DoubleSide, rockiness: 0.8 });
      const tunMesh = new THREE.Mesh(tunGeo, tunMat);
      tunMesh.castShadow = true;
      tunMesh.receiveShadow = true;
      this.group.add(tunMesh);

      // warm ceiling lights inside the tunnel
      const tLampGeo = new THREE.BoxGeometry(1.1, 0.16, 0.45);
      for (let step = 2; step < tCount - 1; step += Math.max(2, Math.floor(tCount / 4))) {
        const s = samples[(tStart + step + n) % n];
        const lamp = new THREE.Mesh(tLampGeo, this.lampMat);
        dummy.position.set(s.p.x, s.p.y + 7.85, s.p.z);
        dummy.rotation.set(0, Math.atan2(s.t.x, s.t.z), 0);
        lamp.position.copy(dummy.position);
        lamp.rotation.copy(dummy.rotation);
        this.group.add(lamp);
      }
    }

    yield;
    // 6. Roadside reflective bollards along the stone parapet for evening/rain visibility
    const bollardStep = Math.max(1, Math.round(24 / this.spacing));
    const bollards = [];
    for (let i = 0; i < n; i += bollardStep) bollards.push({ s: samples[i], i });
    const postGeo = new THREE.BoxGeometry(0.14, 0.45, 0.14);
    const refGeo = new THREE.BoxGeometry(0.16, 0.12, 0.16);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3b352e, roughness: 0.9 });
    const postMesh = new THREE.InstancedMesh(postGeo, postMat, bollards.length);
    const refMesh = new THREE.InstancedMesh(refGeo, this.lampMat, bollards.length);
    const dummy = new THREE.Object3D();
    bollards.forEach(({ s, i }, idx) => {
      const bLat = lim + 0.32 + this.pitExtra(i);
      const bx = s.p.x + s.r.x * outSide * bLat;
      const bz = s.p.z + s.r.z * outSide * bLat;
      const yaw = Math.atan2(s.t.x, s.t.z);
      dummy.position.set(bx, s.p.y + 0.92, bz);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      postMesh.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(bx, s.p.y + 1.07, bz);
      dummy.updateMatrix();
      refMesh.setMatrixAt(idx, dummy.matrix);
    });
    postMesh.instanceMatrix.needsUpdate = true;
    refMesh.instanceMatrix.needsUpdate = true;
    this.group.add(postMesh, refMesh);

    yield;
    // 7. Firs along the cliff crest and down the drop, thinning out where rock is bare
    const near = [];
    const shrubs = [];
    for (const sp of cliffTopSpots) {
      const t = { x: sp.x + (Math.random() - 0.5) * 3, y: sp.y + 0.6, z: sp.z + (Math.random() - 0.5) * 3 };
      if (natureNoise(t.x * 0.03, t.z * 0.03) < 0.42) continue;
      if (Math.random() < 0.34) near.push({ ...t, kind: 'fir', scale: 0.55 + Math.random() * 0.75 });
      else if (Math.random() < 0.3) shrubs.push({ ...t, y: t.y + 0.4, scale: 0.7 + Math.random() });
    }
    // a point on the drop beside the road, read straight from the slope mesh
    const onSlope = (k, f) => {
      const r = Math.min(slopeRows - 0.001, f * slopeRows);
      const r0 = Math.floor(r);
      const a = (k * (slopeRows + 1) + r0) * 3;
      const w = r - r0;
      const at = (o) => slopePos[a + o] + (slopePos[a + 3 + o] - slopePos[a + o]) * w;
      return { x: at(0), y: at(1), z: at(2) };
    };
    let guard = 0;
    while (near.length < 340 && guard++ < 6000) {
      const k = Math.floor(Math.random() * m);
      if (outReach[sliceIds[k]] < 18) continue;
      const p = onSlope(k, 0.1 + Math.random() * 0.88);
      if (natureNoise(p.x * 0.022, p.z * 0.022) < 0.45) continue;
      if (this.trackDist(p.x, p.z, 4) < lim + 4) continue;
      near.push({ ...p, y: p.y - 0.3, kind: 'fir', scale: 0.75 + Math.random() * 0.85 });
    }
    guard = 0;
    while (shrubs.length < 170 && guard++ < 1500) {
      const k = Math.floor(Math.random() * m);
      if (outReach[sliceIds[k]] < 12) continue;
      const p = onSlope(k, 0.03 + Math.random() * 0.3);
      if (this.trackDist(p.x, p.z, 4) < lim + 1.5) continue;
      shrubs.push({ ...p, scale: 0.6 + Math.random() * 1.1 });
    }
    const far = [];
    yield* this.plantWoods(far, 15000, { from: 175, treeLine: 140, oak: 0.03, floor: -80 });
    this.group.add(yield* buildForest({ near, far, shrubs }));

    yield* growPass(this, {
      slices: sliceIds, cliff: cliffPos, cliffRows, inReach, outReach, onSlope, tunnel: tunnelCenter, crest: cliffTopSpots,
    });
    yield;
    // rough grass on the first metres of the drop, just past the wall
    const chunks = [];
    for (let k = 0; k < m; k += 12) {
      const spots = [];
      for (let q = 0; q < 12 && k + q < m; q++) {
        if (outReach[sliceIds[k + q]] < 10) continue;
        for (let e = 0; e < 42; e++) {
          const p = onSlope(k + q, 0.015 + Math.pow(Math.random(), 1.5) * 0.4);
          if (this.trackDist(p.x, p.z, 5) < lim + 0.7) continue;
          spots.push(p);
        }
      }
      chunks.push(spots);
    }
    this.grass = new GrassField(chunks, { height: 0.5 });
    this.group.add(this.grass.group);

    yield;
    // 8. A lake fills the valley between the road and the peaks
    this.water = buildWater(2900, -82, this.terrain.centre);
    this.group.add(this.water);
  }

  /* ── Land helpers ──────────────────────────────────────── */

  groundAt(x, z) { return this.terrain.heightAt(x, z); }

  /* Ground height at a lateral distance: level verge, bank down, then open land. */
  vergeY(i, side, lat) {
    const s = this.samples[i];
    const v = this.verges && this.verges[side];
    if (!v) return 0;
    const a = Math.abs(v.vergeOut[i]);
    const b = Math.abs(v.skirtOut[i]);
    if (lat <= a) return s.p.y - 0.09;
    if (lat >= b) return 0;
    const f = (lat - a) / (b - a);
    return (s.p.y - 0.07) * (1 - f) + 0.02 * f;
  }

  /* Scatter far trees over the hills: thick on gentle slopes, none on rock, snow or water. */
  * plantWoods(out, count, { from, treeLine, oak, floor = -1e4 }) {
    const T = this.terrain;
    let guard = 0;
    while (out.length < count && guard++ < count * 5) {
      if (guard % 250 === 0) yield;
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.72) * (T.reach + 1250);
      const x = T.centre.x + Math.cos(a) * r;
      const z = T.centre.z + Math.sin(a) * r;
      // solid forest inside the groves, single trees outside them
      const wood = natureNoise(x * 0.0062, z * 0.0062);
      if (wood < 0.44 && Math.random() < 0.95) continue;
      if (r < T.reach + from && this.trackDist(x, z, 6) < from) continue;
      if (this.inFootprint(x, z, 6)) continue;
      const y = T.heightAt(x, z);
      if (y < floor || y > treeLine + (Math.random() - 0.5) * 70) continue;
      const steep = Math.max(Math.abs(T.heightAt(x + 7, z) - y), Math.abs(T.heightAt(x, z + 7) - y)) / 7;
      if (steep > 0.85) continue;
      // broadleaf woods low down, conifers higher up
      const broad = natureNoise(x * 0.004 + 60, z * 0.004 + 60) > 0.5 && y < 60;
      out.push({ x, y: y - 0.3, z, kind: Math.random() < oak * (broad ? 2.4 : 0.25) ? 'oak' : 'fir', scale: 0.8 + Math.random() * 0.9 });
    }
  }

  /* Standing grass from the barriers out over the banks, denser close to the road. */
  * addGrass() {
    const chunks = [];
    const step = Math.max(1, Math.round(26 / this.spacing));
    const start = this.limit + 0.55;
    for (const side of [1, -1]) {
      const v = this.verges[side];
      if (!v) continue;
      for (let i0 = 0; i0 < this.count; i0 += step) {
        yield;
        const spots = [];
        for (let i = i0; i < Math.min(this.count, i0 + step); i++) {
          const s = this.samples[i];
          const inner = start + (side === this.pitSide ? this.pitExtra(i) : 0);
          const outer = Math.min(this.limit + 56, this.room[side][i] / 2 + 2);
          const n = Math.round(this.spacing * 46);
          for (let k = 0; k < n; k++) {
            const lat = inner + Math.pow(Math.random(), 1.75) * (outer - inner);
            const along = (Math.random() - 0.5) * this.spacing;
            const x = s.p.x + s.r.x * lat * side + s.t.x * along;
            const z = s.p.z + s.r.z * lat * side + s.t.z * along;
            if (lat > 16 && this.trackDist(x, z, 6) < Math.min(lat - 3, this.limit + 6)) continue;
            if (this.inFootprint(x, z, 1)) continue;
            spots.push({ x, y: this.vergeY(i, side, lat), z });
          }
        }
        chunks.push(spots);
      }
    }
    this.grass = new GrassField(chunks, { height: 0.36 });
    this.group.add(this.grass.group);
  }

  setQuality(q) {
    if (this.grass) this.grass.setQuality(q);
    if (this.planting) this.planting.setQuality(q);
  }

  /* Match ground, road and vegetation to the selected environment. */
  setEnvironment(name) {
    const key = ['sunny', 'cloudy', 'rainy', 'snowy', 'sunset', 'evening'].includes(name) ? name : 'sunny';
    const maps = this.maps;
    if (!maps) return key;
    const wet = key === 'rainy';
    const snowy = key === 'snowy';
    const isDaytona = this.scenery === 'daytona';
    const isMountain = this.scenery === 'mountain';
    const isForest = this.scenery === 'forest';

    this.roadMat.map = snowy
      ? maps.snowRoad
      : isForest ? maps.forestRoad : isMountain
        ? (wet ? maps.wetMountainRoad : maps.mountainRoad)
        : (wet ? maps.wetAsphalt : maps.asphalt);
    this.roadMat.roughness = snowy ? 0.6 : 0.86;
    this.roadMat.metalness = 0;
    this.roadMat.userData.uDamp.value = dampness(this.scenery, key);
    this.roadMat.envMapIntensity = wet && !isForest ? 1.6 : 0.8;
    this.roadMat.color.set(isMountain ? '#fff1e0' : '#ffffff');
    this.roadMat.needsUpdate = true;

    if (!isForest) {
      this.gravelMat.map = snowy ? maps.snow : isMountain ? maps.mountainShoulder : isDaytona ? maps.daytonaApron : maps.gravel;
      this.gravelMat.roughness = wet ? (isDaytona ? 0.32 : 0.55) : (isDaytona ? 0.72 : 0.95);
      this.gravelMat.needsUpdate = true;
    }
    if (this.outerApronMat) {
      this.outerApronMat.color.set(snowy ? '#d4dce6' : wet ? '#3e434a' : '#5c6167');
      this.outerApronMat.roughness = wet ? 0.25 : 0.75;
    }

    if (isForest) this.kerbMat.map = snowy ? maps.snow : maps.forestShoulder;
    this.kerbMat.roughness = wet ? 0.3 : isMountain ? 0.9 : 0.55;
    this.kerbMat.envMapIntensity = wet ? 1.3 : isMountain ? 0.4 : 0.7;

    if (this.stoneWallMat) {
      this.stoneWallMat.color.set(snowy ? '#dce3ec' : wet ? '#b4b8be' : '#ffffff');
    }
    if (this.water) {
      this.water.material.color.set({ sunny: '#16313a', cloudy: '#1d3038', rainy: '#1a262d', snowy: '#4a5d69', sunset: '#2b2a35', evening: '#050a14' }[key]);
    }
    // the spray takes the light of the day
    if (this.sprayMat) this.sprayMat.color.set({ sunny: '#dfe8ea', cloudy: '#a9b4b9', rainy: '#8d979c', snowy: '#c4cdd2', sunset: '#d9a98c', evening: '#1d2530' }[key]);
    if (this.lakeMat) this.lakeMat.color.set({ sunny: '#1d4650', cloudy: '#27404a', rainy: '#1c2b33', snowy: '#56707c', sunset: '#33323f', evening: '#070d14' }[key]);
    if (this.lampMat) {
      this.lampMat.emissiveIntensity = {
        sunny: 0.04, cloudy: 0.18, rainy: 2.2, snowy: 1.9, sunset: 1.4, evening: 4.2,
      }[key];
      // reflectors on the forest rails
      if (this.redMat) {
        this.lampMat.emissiveIntensity *= 0.5;
        this.redMat.emissiveIntensity = 0.35 + this.lampMat.emissiveIntensity;
      }
    }
    return key;
  }

  addTyreWalls(samples, hw, sampleLen) {
    const count = this.count;
    const chunks = [];
    const gate = Math.max(30, Math.round(60 / sampleLen));
    const reach = Math.max(4, Math.round(12 / sampleLen));
    let lastI = -9999;

    for (let i = 0; i < count; i += 2) {
      if (i - lastI < gate) continue;
      const a = samples[i];
      const b = samples[(i + reach) % count];
      const dx = b.p.x - a.p.x;
      const dz = b.p.z - a.p.z;
      const d = dx * a.r.x + dz * a.r.z;
      if (Math.abs(d) < 1.9) continue;
      if (this.pitDistS(i * this.spacing) < 8) continue;
      chunks.push({ s: a, outside: d > 0 ? -1 : 1 });
      lastI = i;
      if (chunks.length >= 70) break;
    }
    if (!chunks.length) return;

    const stacks = 3;
    const levels = 3;
    const total = chunks.length * stacks * levels;
    const geo = new THREE.TorusGeometry(0.36, 0.17, 8, 12);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 });
    const mesh = new THREE.InstancedMesh(geo, mat, total);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const cRed = new THREE.Color('#c9302a');
    const cWhite = new THREE.Color('#ececea');
    let n = 0;
    for (const chunk of chunks) {
      const s = chunk.s;
      const lat = chunk.outside * (this.limit + 0.9);
      // a tyre stack must not sit on a nearby part of the circuit
      if (this.trackDist(s.p.x + s.r.x * lat, s.p.z + s.r.z * lat) < this.limit + 0.4) {
        for (let k = 0; k < stacks * levels; k++) {
          dummy.position.set(0, -50, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          mesh.setMatrixAt(n++, dummy.matrix);
        }
        continue;
      }
      for (let k = 0; k < stacks; k++) {
        const along = (k - 1) * 1.02;
        const px = s.p.x + s.r.x * lat + s.t.x * along;
        const pz = s.p.z + s.r.z * lat + s.t.z * along;
        for (let lv = 0; lv < levels; lv++) {
          dummy.position.set(px, s.p.y + 0.14 + lv * 0.29, pz);
          dummy.rotation.set(Math.PI / 2, Math.random() * Math.PI, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          mesh.setMatrixAt(n, dummy.matrix);
          mesh.setColorAt(n, (k + lv) % 2 ? cRed : cWhite);
          n++;
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
  }

  /* Nothing in the circuit moves after this: join its small parts, and stop three.js from
     working out the same places again in every frame. */
  freeze() {
    const keep = new Set();
    for (const name of ['grass', 'forest', 'roadside']) this.group.getObjectByName(name)?.traverse((o) => keep.add(o));
    const live = new Set(Object.values(this).filter((v) => v?.isMaterial));
    if (this.water) live.add(this.water.material);
    joinParts(this.group, keep, { still: true, live, maxTris: 2500 });
    this.group.updateMatrixWorld(true);
    this.group.updateMatrixWorld = () => {};
  }

  dispose() {
    this.group.traverse((obj) => {
      if (obj.isInstancedMesh) obj.dispose();
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}

/* The track in small steps, see steps.js. */
export const trackSteps = (worldPoints, halfWidth, layout = {}) => new Track().make(worldPoints, halfWidth, layout);

export const createTrack = (...args) => runNow(trackSteps(...args));
