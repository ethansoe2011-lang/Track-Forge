import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCockpit } from './cockpit.js';

const glassTint = 0x0c151d;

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

const RIM_COLORS = {
  silver: { color: 0x8e959c, metalness: 1, roughness: 0.22 },
  black: { color: 0x17191c, metalness: 0.8, roughness: 0.3 },
  gold: { color: 0xc9a24a, metalness: 1, roughness: 0.25 },
  bronze: { color: 0x7d5230, metalness: 0.95, roughness: 0.3 },
};

const pickId = (list, id, fallback) => (list.some((x) => x.id === id) ? id : fallback);

function numberTexture(number = '38', roundel = false) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  if (roundel) {
    g.fillStyle = '#f4f4f2';
    g.beginPath();
    g.arc(128, 128, 122, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = '#15181b';
    g.stroke();
  }
  g.fillStyle = roundel ? '#15181b' : 'rgba(255,255,255,0.92)';
  g.font = `italic 800 ${roundel ? 140 : 156}px Helvetica, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(number, 128, 138);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ── Small surface textures (cached once) ────────────────── */

const _tex = {};
function weaveTexture() {
  if (_tex.weave) return _tex.weave;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#15181b';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const flip = ((x / 8) + (y / 8)) % 2 === 0;
      const grd = flip ? g.createLinearGradient(x, y, x + 8, y + 8) : g.createLinearGradient(x + 8, y, x, y + 8);
      grd.addColorStop(0, '#343b42');
      grd.addColorStop(0.5, '#14171a');
      grd.addColorStop(1, '#2a3036');
      g.fillStyle = grd;
      g.fillRect(x, y, 8, 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _tex.weave = tex;
  return tex;
}

function meshTexture() {
  if (_tex.mesh) return _tex.mesh;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#08090b';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#3a4047';
  g.lineWidth = 2;
  for (let i = 0; i <= 64; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke();
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i - 64, 64); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _tex.mesh = tex;
  return tex;
}

function discTexture() {
  if (_tex.disc) return _tex.disc;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grd.addColorStop(0, '#8b9096');
  grd.addColorStop(0.55, '#6e7378');
  grd.addColorStop(1, '#4c5055');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // curved cooling grooves
  g.strokeStyle = 'rgba(20,22,24,0.75)';
  g.lineWidth = 4;
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2;
    g.beginPath();
    g.arc(64, 64, 44, a0, a0 + 0.5);
    g.stroke();
  }
  // cross-drilled holes
  g.fillStyle = '#1b1d20';
  for (const [ring, count] of [[52, 16], [36, 12], [22, 8]]) {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + ring * 0.05;
      g.beginPath();
      g.arc(64 + Math.cos(a) * (ring * 0.86), 64 + Math.sin(a) * (ring * 0.86), 2.3, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _tex.disc = tex;
  return tex;
}

function plateTexture() {
  if (_tex.plate) return _tex.plate;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e9e4';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#1a1c1f';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 248, 56);
  g.fillStyle = '#15171a';
  g.font = '800 40px Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TF 38', 128, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _tex.plate = tex;
  return tex;
}

/* Burnt titanium on exhaust tips: polished at the outlet, blue and violet further in. */
function heatTexture() {
  if (_tex.heat) return _tex.heat;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, '#d9d4c8');
  grd.addColorStop(0.18, '#c9a25a');
  grd.addColorStop(0.42, '#8a4f7c');
  grd.addColorStop(0.68, '#3c4f9c');
  grd.addColorStop(1, '#2a3550');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _tex.heat = tex;
  return tex;
}

/* A quad from four corner points (bottom-left, bottom-right, top-right, top-left). */
function quadGeometry(a, b, c, d) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    ...a, ...b, ...c, ...a, ...c, ...d,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  return geo;
}

/* A thin round bar between two points, used for pillars and mirror stems. */
function beamBetween(group, from, to, radius, mat, sides = 8) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, sides);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

/* ── Materials shared by every body ──────────────────────── */

// pulls a surface-hugging part a little toward the camera so it never flickers into the paint
const lift = (k) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k });

function makeMaterials(paintHex, opts) {
  const rim = RIM_COLORS[opts.rim] || RIM_COLORS.silver;
  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintHex),
      metalness: 0.45,
      roughness: 0.16,
      clearcoat: 1,
      clearcoatRoughness: 0.025,
      envMapIntensity: 1.6,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(opts.accent || '#f2f3f5'),
      metalness: 0.3,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    carbon: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: weaveTexture(),
      metalness: 0.55,
      roughness: 0.38,
      envMapIntensity: 1.1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    grille: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: meshTexture(),
      metalness: 0.4,
      roughness: 0.5,
      envMapIntensity: 0.8,
    }),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.55, metalness: 0.05 }),
    matte: new THREE.MeshStandardMaterial({ color: 0x14171a, metalness: 0.2, roughness: 0.72 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: 0.12, envMapIntensity: 1.5 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: glassTint,
      metalness: 0.35,
      roughness: 0.04,
      envMapIntensity: 1.9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
    // opaque tinted glass for the lofted bodies: no interior, so it must not be see-through
    tint: new THREE.MeshPhysicalMaterial({
      color: 0x0a1016,
      metalness: 0.6,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.0,
    }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide }),
    rimMat: new THREE.MeshStandardMaterial({ ...rim, envMapIntensity: 1.3 }),
    rimDark: new THREE.MeshStandardMaterial({ color: 0x1c1f22, metalness: 0.9, roughness: 0.32 }),
    discMat: new THREE.MeshStandardMaterial({ map: discTexture(), color: 0xffffff, metalness: 0.9, roughness: 0.38 }),
    amberMat: new THREE.MeshStandardMaterial({
      color: 0xd98a1c, emissive: 0x7a4300, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.1, ...lift(1),
    }),
    // gloss black trim, panel gaps and dark lamp reflectors laid on the paint
    trim: new THREE.MeshStandardMaterial({ color: 0x0c0d0f, metalness: 0.55, roughness: 0.22, envMapIntensity: 1.2, ...lift(2) }),
    gap: new THREE.MeshStandardMaterial({ color: 0x060607, metalness: 0.1, roughness: 0.85, ...lift(3) }),
    lens: new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: 0.95, roughness: 0.14, envMapIntensity: 1.6, ...lift(2) }),
    chromeTrim: new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: 0.14, envMapIntensity: 1.5, ...lift(2) }),
    heat: new THREE.MeshStandardMaterial({ map: heatTexture(), metalness: 0.95, roughness: 0.26, side: THREE.DoubleSide }),
    badge: new THREE.MeshStandardMaterial({ color: 0xf2c200, metalness: 0.3, roughness: 0.3, ...lift(3) }),
    caliperMat: new THREE.MeshStandardMaterial({ color: 0xd8421a, metalness: 0.45, roughness: 0.4 }),
    headMat: new THREE.MeshStandardMaterial({
      color: 0xf5f9ff, emissive: 0xfff1d8, emissiveIntensity: 2.8, roughness: 0.16, metalness: 0.25, ...lift(1),
    }),
    drlMat: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xcfe4ff, emissiveIntensity: 2.2, roughness: 0.2, ...lift(4) }),
    tailMat: new THREE.MeshStandardMaterial({
      color: 0x3a0505, emissive: 0xff1608, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.15, ...lift(4),
    }),
    alcantara: new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.96, metalness: 0.02 }),
    screenMat: new THREE.MeshStandardMaterial({
      color: 0x07131d, emissive: 0x1e88d8, emissiveIntensity: 0.75, roughness: 0.25,
    }),
  };
}

/* ── Wheels: rounded tyres, deep rims, discs, calipers ───── */

/* specs: [{ x, z, r, w, front }]; radius r and tyre width w in metres */
function addWheels(ctx, specs, arches = true) {
  const { group, m } = ctx;
  const cache = new Map();
  const geos = (r, w) => {
    const key = `${r}:${w}`;
    if (cache.has(key)) return cache.get(key);
    const s = r / 0.378;
    const k = w / 0.3;
    const tireProfile = [
      [0.255, -0.135], [0.3, -0.15], [0.35, -0.145], [0.375, -0.09],
      [0.378, 0], [0.375, 0.09], [0.35, 0.145], [0.3, 0.15], [0.255, 0.135],
    ].map(([rr, y]) => new THREE.Vector2(rr * s, y * k));
    const tire = new THREE.LatheGeometry(tireProfile, 36);
    tire.rotateZ(Math.PI / 2);
    const barrel = new THREE.CylinderGeometry(0.247 * s, 0.247 * s, 0.26 * k, 28, 1, true);
    barrel.rotateZ(Math.PI / 2);
    const lip = new THREE.TorusGeometry(0.248 * s, 0.018, 8, 30);
    lip.rotateY(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(0.055 * s, 0.055 * s, 0.06, 18);
    cap.rotateZ(Math.PI / 2);
    const spokeA = new RoundedBoxGeometry(0.03, 0.2 * s, 0.034, 2, 0.011);
    const spokeB = new RoundedBoxGeometry(0.016, 0.19 * s, 0.022, 2, 0.006);
    const buildSpokes = (sideSign) => {
      const list = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const geo = (i % 2 === 0 ? spokeA : spokeB).clone();
        const rad = i % 2 === 0 ? 0.115 * s : 0.118 * s;
        geo.applyMatrix4(new THREE.Matrix4().makeRotationX(a));
        geo.translate(sideSign * 0.105 * k, Math.cos(a) * rad, Math.sin(a) * rad);
        list.push(geo);
      }
      return mergeGeometries(list, false);
    };
    const spokesPos = buildSpokes(1);
    const spokesNeg = buildSpokes(-1);
    const nut = new THREE.CylinderGeometry(0.011 * s, 0.011 * s, 0.022, 8);
    nut.rotateZ(Math.PI / 2);
    const buildNuts = (sideSign) => {
      const list = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const geo = nut.clone();
        geo.translate(sideSign * 0.16 * k, Math.cos(a) * 0.036 * s, Math.sin(a) * 0.036 * s);
        list.push(geo);
      }
      return mergeGeometries(list, false);
    };
    const nutsPos = buildNuts(1);
    const nutsNeg = buildNuts(-1);
    nut.dispose();
    const disc = new THREE.CylinderGeometry(0.2 * s, 0.2 * s, 0.026, 28);
    disc.rotateZ(Math.PI / 2);
    const caliper = new RoundedBoxGeometry(0.065, 0.16 * s, 0.115 * s, 2, 0.02);
    const hat = new THREE.CylinderGeometry(0.075 * s, 0.075 * s, 0.05, 16);
    hat.rotateZ(Math.PI / 2);
    const arch = new THREE.TorusGeometry(r + 0.047, 0.032, 6, 22, Math.PI);
    const out = { tire, barrel, lip, cap, disc, caliper, hat, arch, spokesPos, spokesNeg, nutsPos, nutsNeg, s, k };
    cache.set(key, out);
    return out;
  };

  const wheels = [];
  for (const spec of specs) {
    const { x, z, r, w, front } = spec;
    const g = geos(r, w);
    const face = x > 0 ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(g.tire, m.rubber);
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);
    spin.add(new THREE.Mesh(g.barrel, m.rimDark));
    for (const bx of [0.132 * g.k, -0.132 * g.k]) {
      const lip = new THREE.Mesh(g.lip, m.rimMat);
      lip.position.x = bx;
      spin.add(lip);
    }
    const cap = new THREE.Mesh(g.cap, m.rimMat);
    cap.position.x = face * 0.11 * g.k;
    spin.add(cap);
    const spokes = new THREE.Mesh(face > 0 ? g.spokesPos : g.spokesNeg, m.rimMat);
    spokes.castShadow = true;
    spin.add(spokes);
    const nuts = new THREE.Mesh(face > 0 ? g.nutsPos : g.nutsNeg, m.chrome);
    spin.add(nuts);
    // threaded centre-lock nut on the hub
    const lock = new THREE.Mesh(g.cap, m.caliperMat);
    lock.position.x = face * 0.152 * g.k;
    lock.scale.set(1, 1.5, 1.5);
    spin.add(lock);
    const disc = new THREE.Mesh(g.disc, m.discMat);
    disc.position.x = face * 0.035;
    pivot.add(disc);
    const hat = new THREE.Mesh(g.hat, m.rimDark);
    hat.position.x = face * 0.03;
    pivot.add(hat);
    const caliper = new THREE.Mesh(g.caliper, m.caliperMat);
    caliper.position.set(face * 0.07, 0.035, -0.02);
    pivot.add(caliper);

    if (arches && spec.archX) {
      // fender arch lip on the body side; on a low bonnet it splits into two arcs
      // so it never rises through the panel above the wheel
      const R = r + 0.047;
      const cy = r - 0.008;
      const top = spec.archTop ?? Infinity;
      const arcs = [];
      if (cy + R < top - 0.03) arcs.push(g.arch);
      else {
        const span = Math.asin(Math.max(-1, Math.min(1, (top - 0.04 - cy) / R)));
        if (span > 0.35) {
          const a = new THREE.TorusGeometry(R, 0.032, 6, 10, span);
          const b = new THREE.TorusGeometry(R, 0.032, 6, 10, span);
          b.rotateZ(Math.PI - span);
          arcs.push(a, b);
        }
      }
      for (const geo of arcs) {
        const arch = new THREE.Mesh(geo, m.carbon);
        arch.position.set(face * spec.archX, cy, z);
        arch.rotation.y = Math.PI / 2;
        group.add(arch);
      }
    }
    group.add(pivot);
    wheels.push({ pivot, spin, front, r, x, baseY: r, camber: 0, toe: 0, bend: 0 });
  }
  return wheels;
}

/* ── Lofted shells ───────────────────────────────────────── */

// a body is a run of cross-sections along z; each is a rounded box (superellipse)
// with half width w from y0 to y1, squareness n, widest at height fraction mid,
// and its top and bottom pulled in by top / bot
const FIELDS = ['w', 'y0', 'y1', 'n', 'top', 'bot', 'mid'];

function normKeys(keys, def) {
  return keys.map((k) => ({ n: 4, top: 0.85, bot: 0.9, mid: 0.45, ...def, ...k })).sort((a, b) => a.z - b.z);
}

function sectionAt(keys, z) {
  const n = keys.length;
  if (z <= keys[0].z) return keys[0];
  if (z >= keys[n - 1].z) return keys[n - 1];
  let i = 0;
  while (i < n - 2 && z > keys[i + 1].z) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(n - 1, i + 2)];
  const t = (z - k1.z) / (k2.z - k1.z);
  const t2 = t * t;
  const t3 = t2 * t;
  const out = {};
  for (const f of FIELDS) {
    const p0 = k0[f];
    const p1 = k1[f];
    const p2 = k2[f];
    const p3 = k3[f];
    out[f] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  return out;
}

function sectionPoint(P, a, cx = 0, grow = 0) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const e = 2 / Math.max(1.2, P.n);
  const px = Math.sign(c) * Math.pow(Math.abs(c), e);
  const py = Math.sign(s) * Math.pow(Math.abs(s), e);
  const scale = py > 0 ? 1 + (P.top - 1) * py : 1 + (P.bot - 1) * -py;
  const u = (py + 1) / 2;
  const midY = P.y0 + P.mid * (P.y1 - P.y0);
  let y = u < 0.5 ? P.y0 + (u / 0.5) * (midY - P.y0) : midY + ((u - 0.5) / 0.5) * (P.y1 - midY);
  let x = px * P.w * scale;
  if (grow) {
    const cy = (P.y0 + P.y1) / 2;
    x *= 1 + grow;
    y = cy + (y - cy) * (1 + grow);
  }
  return [x + cx, y];
}

/* opts: { from, to, steps, ring, a0, a1, cx, grow }; a partial ring (a0..a1) makes an open patch */
function loft(keys, opts = {}) {
  const from = opts.from ?? keys[0].z;
  const to = opts.to ?? keys[keys.length - 1].z;
  const steps = opts.steps ?? 36;
  const ring = opts.ring ?? 24;
  const a0 = opts.a0 ?? 0;
  const a1 = opts.a1 ?? Math.PI * 2;
  const full = a1 - a0 >= Math.PI * 2 - 1e-6;
  const cols = full ? ring : ring + 1;
  const pos = [];
  const idx = [];
  const sections = [];
  for (let j = 0; j <= steps; j++) {
    const z = from + ((to - from) * j) / steps;
    const P = sectionAt(keys, z);
    sections.push(P);
    for (let k = 0; k < cols; k++) {
      // start the ring at the bottom so the seam hides underneath
      const a = a0 + ((a1 - a0) * k) / ring + (full ? -Math.PI / 2 : 0);
      const [x, y] = sectionPoint(P, a, opts.cx || 0, opts.grow || 0);
      pos.push(x, y, z);
    }
  }
  for (let j = 0; j < steps; j++) {
    for (let k = 0; k < (full ? ring : ring); k++) {
      const k2 = full ? (k + 1) % ring : k + 1;
      const a = j * cols + k;
      const b = j * cols + k2;
      const c = (j + 1) * cols + k;
      const d = (j + 1) * cols + k2;
      idx.push(a, b, c, b, d, c);
    }
  }
  if (full && opts.caps !== false) {
    // flat end caps with their own vertices so the shading stays crisp
    for (const [j, nose] of [[0, false], [steps, true]]) {
      const base = pos.length / 3;
      let cxSum = 0;
      let cySum = 0;
      for (let k = 0; k < ring; k++) {
        const o = (j * cols + k) * 3;
        pos.push(pos[o], pos[o + 1], pos[o + 2]);
        cxSum += pos[o];
        cySum += pos[o + 1];
      }
      const zc = pos[(j * cols) * 3 + 2];
      pos.push(cxSum / ring, cySum / ring, zc);
      const centre = base + ring;
      for (let k = 0; k < ring; k++) {
        const k2 = (k + 1) % ring;
        if (nose) idx.push(centre, base + k, base + k2);
        else idx.push(centre, base + k2, base + k);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* ── Placing parts on the bodywork ───────────────────────── */

const ray = new THREE.Raycaster();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

/* Cast a ray at the shell meshes; returns { p, n, glass } in car space or null. */
function hitShell(ctx, ox, oy, oz, dx, dy, dz) {
  _o.set(ox, oy, oz);
  _d.set(dx, dy, dz).normalize();
  ray.set(_o, _d);
  ray.far = 10;
  const hits = ray.intersectObjects(ctx.shell, false);
  if (!hits.length) return null;
  const h = hits[0];
  const n = _n.copy(h.face.normal).transformDirection(h.object.matrixWorld).normalize();
  return { p: h.point.clone(), n: n.clone(), glass: ctx.glassSet.has(h.object) };
}

const hitTop = (ctx, x, z) => hitShell(ctx, x, 4, z, 0, -1, 0);
const hitFront = (ctx, x, y) => hitShell(ctx, x, y, 4, 0, 0, -1);
const hitRear = (ctx, x, y) => hitShell(ctx, x, y, -4, 0, 0, 1);
const hitSide = (ctx, side, y, z) => hitShell(ctx, side * 3, y, z, -side, 0, 0);

/* A box stuck to the surface at a hit: local z points out of the body. */
function stick(ctx, hit, geo, mat, out = 0, spin = 0, shadow = false) {
  if (!hit) return null;
  const mesh = new THREE.Mesh(geo, mat);
  orient(mesh, hit, out, spin);
  mesh.castShadow = shadow;
  ctx.group.add(mesh);
  return mesh;
}

/* Sit an object on a hit with its local z along the surface normal. */
function orient(obj, hit, out = 0, spin = 0) {
  obj.position.copy(hit.p).addScaledVector(hit.n, out);
  obj.rotation.set(0, 0, 0);
  obj.scale.set(1, 1, 1);
  if (Math.abs(hit.n.y) > 0.8) {
    // on a bonnet or roof lookAt has no sideways reference; turn local z onto the normal
    // directly, so local x runs across the car and local y along it
    obj.quaternion.setFromUnitVectors(_z, hit.n);
  } else {
    _o.copy(obj.position).add(hit.n);
    obj.lookAt(_o);
  }
  if (spin) obj.rotateZ(spin);
}

/* Low trim (skirts, splitters) stands upright: drop the tilt of a rounded lower body
   from the normal so the part does not twist; (fx, fz) is the ray's outward fallback. */
function levelHit(hit, fx, fz) {
  if (!hit) return null;
  hit.n.y = 0;
  if (hit.n.lengthSq() < 0.04) hit.n.set(fx, 0, fz);
  hit.n.normalize();
  return hit;
}
const levelFront = (ctx, x, y) => levelHit(hitFront(ctx, x, y), 0, 1);
const levelSide = (ctx, side, y, z) => levelHit(hitSide(ctx, side, y, z), side, 0);

const plate = (w, h, d = 0.04, r = 0.015) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

// a small chamfered block: far fewer triangles than plate() for little trim parts
const chip = (w, h, d = 0.03, r = 0.006) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

/* ── Detail kit: small parts merged into one mesh per material ── */

const _km = new THREE.Object3D();
const _ka = new THREE.Vector3();
const _kb = new THREE.Vector3();
const _kc = new THREE.Vector3();

/* Collects detail parts in car space and merges them per material on flush, so dozens
   of vents, lenses and seams cost a handful of draw calls. */
function makeKit() {
  const bins = new Map();
  const kit = {
    put(geo, mat, matrix = null) {
      let g = geo.clone();
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      }
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (matrix) g.applyMatrix4(matrix);
      if (!bins.has(mat)) bins.set(mat, []);
      bins.get(mat).push(g);
      return kit;
    },
    // like stick(): local z points out of the surface at the hit
    stick(hit, geo, mat, out = 0, spin = 0) {
      if (!hit) return false;
      orient(_km, hit, out, spin);
      _km.updateMatrix();
      kit.put(geo, mat, _km.matrix);
      return true;
    },
    at(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
      _km.position.set(x, y, z);
      _km.rotation.set(rx, ry, rz);
      _km.scale.set(1, 1, 1);
      _km.updateMatrix();
      return kit.put(geo, mat, _km.matrix);
    },
    // a round bar between two points
    beam(from, to, radius, mat, sides = 6) {
      _ka.subVectors(to, from);
      const geo = new THREE.CylinderGeometry(radius, radius, _ka.length(), sides);
      _km.position.copy(from).addScaledVector(_ka, 0.5);
      _km.quaternion.setFromUnitVectors(_kb.set(0, 1, 0), _ka.normalize());
      _km.scale.set(1, 1, 1);
      _km.updateMatrix();
      return kit.put(geo, mat, _km.matrix);
    },
    // one mesh per material; each is centred on its parts so lamp positions read true
    flush(parent, shadow = true) {
      const meshes = [];
      for (const [mat, list] of bins) {
        const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!geo) continue;
        geo.computeBoundingBox();
        geo.boundingBox.getCenter(_kc);
        geo.translate(-_kc.x, -_kc.y, -_kc.z);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.copy(_kc);
        mesh.castShadow = shadow;
        parent.add(mesh);
        meshes.push(mesh);
      }
      bins.clear();
      return meshes;
    },
  };
  return kit;
}

/* Flip a built surface's triangles if they face into the body. */
function faceOut(idx, pos, normalHint) {
  if (idx.length < 3) return idx;
  const v = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  let score = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = v(idx[t]);
    const n = new THREE.Vector3().crossVectors(v(idx[t + 1]).sub(a), v(idx[t + 2]).sub(a));
    score += n.dot(normalHint);
  }
  if (score >= 0) return idx;
  const out = [];
  for (let t = 0; t < idx.length; t += 3) out.push(idx[t], idx[t + 2], idx[t + 1]);
  return out;
}

const surfGeo = (pos, uv, idx, hint) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(faceOut(idx, pos, hint));
  geo.computeVertexNormals();
  return geo;
};

/* Ray helpers by face: (a, b) are the two coordinates across that face. Glass is skipped. */
const onFront = (ctx) => (x, y) => solid(hitFront(ctx, x, y));
const onRear = (ctx) => (x, y) => solid(hitRear(ctx, x, y));
const onTop = (ctx) => (x, z) => solid(hitTop(ctx, x, z));
const onSide = (ctx, s) => (y, z) => solid(hitSide(ctx, s, y, z));
const solid = (h) => (h && !h.glass ? h : null);

/* A patch laid over the shell: quad corners [a, b] in the face's coordinates, sampled
   nu x nv. bulge(u, v) adds height, for domes and raised lamp lenses. */
function patch(kit, project, quad, mat, { nu = 8, nv = 3, lift = 0.004, bulge = null, tex = 0.25 } = {}) {
  const [A, B, C, D] = quad;
  const pos = [];
  const uv = [];
  const ok = [];
  const hint = new THREE.Vector3();
  let span = 0;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const v = j / nv;
      const a = (1 - v) * ((1 - u) * A[0] + u * B[0]) + v * ((1 - u) * D[0] + u * C[0]);
      const b = (1 - v) * ((1 - u) * A[1] + u * B[1]) + v * ((1 - u) * D[1] + u * C[1]);
      const h = project(a, b);
      ok.push(!!h);
      if (h) {
        const off = lift + (bulge ? bulge(u, v) : 0);
        pos.push(h.p.x + h.n.x * off, h.p.y + h.n.y * off, h.p.z + h.n.z * off);
        hint.add(h.n);
      } else pos.push(0, 0, 0);
      span = Math.max(span, Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(D[0] - A[0], D[1] - A[1]));
      uv.push((u * Math.hypot(B[0] - A[0], B[1] - A[1])) / tex, (v * Math.hypot(D[0] - A[0], D[1] - A[1])) / tex);
    }
  }
  const idx = [];
  const row = nu + 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (ok[a] && ok[b] && ok[c] && ok[d]) idx.push(a, b, d, a, d, c);
    }
  }
  if (!idx.length) return false;
  kit.put(surfGeo(pos, uv, idx, hint), mat);
  return true;
}

/* A thin strip laid along the shell through points [a, b] (densified every step):
   panel gaps, trim, light guides. Breaks wherever the ray misses. */
function ribbon(kit, project, pts, mat, { width = 0.012, lift = 0.003, step = 0.03, closed = false } = {}) {
  const path = closed ? [...pts, pts[0]] : pts;
  const hits = [];
  for (let k = 0; k < path.length - 1; k++) {
    const [a0, b0] = path[k];
    const [a1, b1] = path[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / step));
    for (let i = 0; i < n; i++) hits.push(project(a0 + ((a1 - a0) * i) / n, b0 + ((b1 - b0) * i) / n));
  }
  hits.push(project(...path[path.length - 1]));
  ribbonHits(kit, hits, mat, width, lift);
}

function ribbonHits(kit, hits, mat, width = 0.012, lift = 0.003) {
  const runs = [];
  let cur = [];
  for (const h of hits) {
    if (h) cur.push(h);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  const t = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (const run of runs) {
    if (run.length < 2) continue;
    const pos = [];
    const uv = [];
    const idx = [];
    const hint = new THREE.Vector3();
    let len = 0;
    run.forEach((h, i) => {
      const prev = run[Math.max(0, i - 1)].p;
      const next = run[Math.min(run.length - 1, i + 1)].p;
      t.subVectors(next, prev).normalize();
      side.crossVectors(h.n, t).normalize().multiplyScalar(width / 2);
      const c = h.p.clone().addScaledVector(h.n, lift);
      pos.push(c.x - side.x, c.y - side.y, c.z - side.z, c.x + side.x, c.y + side.y, c.z + side.z);
      if (i) len += h.p.distanceTo(run[i - 1].p);
      uv.push(len / 0.1, 0, len / 0.1, 1);
      hint.add(h.n);
      if (i) {
        const o = (i - 1) * 2;
        idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
    });
    kit.put(surfGeo(pos, uv, idx, hint), mat);
  }
}

/* Angle round a loft section where the outer surface (x > 0) reaches height y. */
function angleAtY(P, y) {
  let lo = -Math.PI / 2;
  let hi = Math.PI / 2;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (sectionPoint(P, mid)[1] < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/* A band that hugs a lofted shell exactly: z range [z0, z1] through the listed angles
   round the section, on side s (mirrored for s = -1). Shut lines, pillars and trim. */
function band(keys, s, z0, z1, angles, { steps = 1, grow = 0.004 } = {}) {
  const pos = [];
  const uv = [];
  const idx = [];
  const hint = new THREE.Vector3();
  const cols = angles.length;
  for (let j = 0; j <= steps; j++) {
    const z = z0 + ((z1 - z0) * j) / steps;
    const P = sectionAt(keys, z);
    const cy = (P.y0 + P.y1) / 2;
    for (let k = 0; k < cols; k++) {
      const [x, y] = sectionPoint(P, angles[k], 0, grow);
      pos.push(s * x, y, z);
      uv.push(k / (cols - 1), j / steps);
      hint.x += s * x;
      hint.y += y - cy;
    }
  }
  for (let j = 0; j < steps; j++) {
    for (let k = 0; k < cols - 1; k++) {
      const a = j * cols + k;
      const c = a + cols;
      idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }
  return surfGeo(pos, uv, idx, hint);
}
const span = (a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);

/* A vertical shut line round the flank at z, from height y0 up to y1. Sampled evenly in
   height: a squarish section turns most of its height within a sliver of angle. */
function shutLine(kit, keys, s, z, y0, y1, mat, width = 0.011) {
  const P = sectionAt(keys, z);
  const top = Math.min(y1, P.y1 - 0.02);
  const n = Math.max(2, Math.ceil((top - y0) / 0.025));
  const angles = span(y0, top, n).map((y) => angleAtY(P, y));
  kit.put(band(keys, s, z - width / 2, z + width / 2, angles), mat);
}

/* An exhaust tip: open heat-tinted pipe, polished lip and a dark throat.
   sides 4 or 6 make square or hex tips; sx stretches it sideways. */
function tipPipe(kit, m, hit, radius, len = 0.18, sides = 20, sx = 1) {
  if (!hit) return;
  const shape = (g) => {
    g.rotateX(Math.PI / 2);
    if (sides === 4) g.rotateZ(Math.PI / 4);
    if (sx !== 1) g.scale(sx, 1, 1);
    return g;
  };
  const tube = shape(new THREE.CylinderGeometry(radius, radius * 1.04, len, sides, 1, true));
  kit.stick(hit, tube, m.heat, len / 2 - 0.05);
  const lip = shape(new THREE.CylinderGeometry(radius * 1.1, radius * 1.1, 0.025, sides, 1, true));
  kit.stick(hit, lip, m.chrome, len - 0.06);
  const throat = shape(new THREE.CylinderGeometry(radius * 0.97, radius * 0.97, 0.02, sides));
  kit.stick(hit, throat, m.gap, len - 0.13);
}

/* A point inside a quad (corners A, B, C, D) at fractions u along AB and v along AD. */
function quadPt(q, u, v) {
  const [A, B, C, D] = q;
  return [0, 1].map((i) => (1 - v) * ((1 - u) * A[i] + u * B[i]) + v * ((1 - u) * D[i] + u * C[i]));
}
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/* A bar laid along the surface from a to b (face coordinates): fins, slats, blades. */
function strut(kit, project, a, b, mat, { h = 0.02, d = 0.02, out = 0.01 } = {}) {
  const h0 = project(...a);
  const h1 = project(...b);
  const hm = project((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  if (!h0 || !h1 || !hm) return;
  orient(_km, hm);
  const dir = h1.p.clone().sub(h0.p);
  const len = dir.length();
  dir.applyQuaternion(_km.quaternion.clone().invert());
  kit.stick(hm, chip(len, h, d, Math.min(h, d) / 3), mat, out, Math.atan2(dir.y, dir.x));
}

/* A round projector lens in a polished bezel. */
function projector(kit, m, hit, r) {
  if (!hit) return;
  kit.stick(hit, new THREE.TorusGeometry(r, r * 0.22, 4, 16), m.chrome, 0.006);
  const lens = new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.012, 16);
  lens.rotateX(Math.PI / 2);
  kit.stick(hit, lens, m.headMat, 0.004);
}

function exhaust(ctx, x, y, r) { const k = makeKit(); tipPipe(k, ctx.m, hitRear(ctx, x, y), r); k.flush(ctx.group); } // TEMP

/* Door mirrors: twin arms off a sail on the window corner, painted housing with a
   black base, mirror glass and an indicator strip. Each side can break off. */
function mirrors(ctx, z, y) {
  const { group, m } = ctx;
  for (const s of [1, -1]) {
    const hit = hitSide(ctx, s, y, z);
    if (!hit) continue;
    const x = hit.p.x;
    const mg = new THREE.Group();
    group.add(mg);
    ctx.detach(mg, 0.3);
    const kit = makeKit();
    kit.stick(hit, chip(0.14, 0.06, 0.05, 0.015), m.trim, 0.0);
    for (const dz of [0.025, -0.045]) {
      kit.beam(new THREE.Vector3(x - s * 0.02, y + 0.005, z + dz), new THREE.Vector3(x + s * 0.11, y + 0.05, z + dz - 0.03), 0.011, m.carbon);
    }
    // the housing parts share one turn about the housing centre
    const hx = x + s * 0.17;
    const hy = y + 0.065;
    const hz = z - 0.05;
    const ry = s * -0.12;
    const at = (geo, mat, dx, dy, dz) => kit.at(geo, mat,
      hx + dx * Math.cos(ry) + dz * Math.sin(ry), hy + dy, hz - dx * Math.sin(ry) + dz * Math.cos(ry), 0, ry, 0);
    at(plate(0.22, 0.075, 0.12, 0.035), m.paint, 0, 0.01, 0);
    at(chip(0.2, 0.03, 0.1, 0.01), m.trim, 0, -0.03, 0.005);
    at(chip(0.18, 0.064, 0.01, 0.006), m.lens, 0, 0.0, -0.061);
    at(chip(0.08, 0.014, 0.014, 0.005), m.amberMat, s * 0.065, 0.006, 0.058);
    kit.flush(mg);
  }
}

/* ── Wings ───────────────────────────────────────────────── */

/* A tall GT wing on swan-neck uprights from the rear deck. */
function gtWing(ctx, deckZ) {
  const { group, m } = ctx;
  const wg = new THREE.Group();
  group.add(wg);
  ctx.detach(wg, 0.72);
  const top = hitTop(ctx, 0.5, deckZ);
  const deckY = top ? top.p.y : 0.95;
  const y = deckY + 0.42;
  for (const s of [1, -1]) {
    const up = new THREE.Mesh(plate(0.05, 0.46, 0.16, 0.02), m.carbon);
    up.position.set(s * 0.48, deckY + 0.2, deckZ - 0.05);
    up.rotation.x = -0.18;
    up.castShadow = true;
    wg.add(up);
    const end = new THREE.Mesh(plate(0.03, 0.26, 0.5, 0.012), m.carbon);
    end.position.set(s * 0.92, y + 0.04, deckZ - 0.12);
    wg.add(end);
  }
  const main = new THREE.Mesh(plate(1.84, 0.05, 0.4, 0.022), m.carbon);
  main.position.set(0, y, deckZ - 0.1);
  main.rotation.x = -0.12;
  main.castShadow = true;
  wg.add(main);
  const flap = new THREE.Mesh(plate(1.8, 0.035, 0.18, 0.015), m.carbon);
  flap.position.set(0, y + 0.07, deckZ - 0.3);
  flap.rotation.x = -0.3;
  wg.add(flap);
}

/* A lip along the tail edge of the deck: ducktail, boot lip or small spoiler. */
function lipWing(ctx, z, width, height, chord, tilt, mat) {
  const hit = hitTop(ctx, 0, z);
  if (!hit) return;
  const lip = new THREE.Mesh(plate(width, height, chord, 0.02), mat || ctx.m.paint);
  lip.position.set(0, hit.p.y + height * 0.3, z);
  lip.rotation.x = tilt;
  lip.castShadow = true;
  ctx.group.add(lip);
  ctx.detach(lip, 0.58);
}

/* Rough half width of a nose or tail at height y, found by raycasting. */
function halfWidthAt(ctx, hitFn, y) {
  const c = hitFn(ctx, 0, y);
  if (!c) return 0;
  let hw = 0.12;
  for (let x = 0.12; x <= 1.05; x += 0.04) {
    const h = hitFn(ctx, x, y);
    if (!h) break;
    const gap = hitFn === hitFront ? c.p.z - h.p.z : h.p.z - c.p.z;
    if (gap > 0.5) break;
    hw = x;
  }
  return hw;
}

/* Where a flank turns from paint to glass at z: the bottom edge of the side window. */
function beltAt(ctx, s, z) {
  const P = sectionAt(ctx.keys, z);
  let lo = P.y1 - 0.2;
  let hi = sectionAt(ctx.cabKeys, z).y1 - 0.02;
  const lowHit = hitSide(ctx, s, lo, z);
  const highHit = hitSide(ctx, s, hi, z);
  if (!lowHit || lowHit.glass || !highHit || !highHit.glass) return null;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    const h = hitSide(ctx, s, mid, z);
    if (h && h.glass) hi = mid;
    else lo = mid;
  }
  return hi;
}

/* Shared road-car trim: splitter, skirts, shut lines, handles, glass trim, wipers,
   diffuser, badges and plates. */
function addRoadExtras(ctx, B) {
  const { group, m, keys, cabKeys } = ctx;
  const kit = makeKit();
  const cabFrontZ = B.cabin[B.cabin.length - 1].z;
  const cabRearZ = B.cabin[0].z;
  const [doorF, doorR] = B.door || [cabFrontZ - 0.1, cabFrontZ - 1.25];
  const fHW = halfWidthAt(ctx, hitFront, 0.33);
  const rHW = halfWidthAt(ctx, hitRear, 0.4);

  // carbon front splitter with end fences, canards and under-strakes
  if (fHW > 0.35) {
    const fg = new THREE.Group();
    group.add(fg);
    ctx.detach(fg, 0.46);
    const fk = makeKit();
    fk.stick(levelFront(ctx, 0, 0.3), plate(fHW * 2, 0.035, 0.18, 0.012), m.carbon, 0.012);
    for (const s of [1, -1]) {
      fk.stick(levelFront(ctx, s * (fHW - 0.06), 0.31), plate(0.045, 0.13, 0.26, 0.012), m.carbon, 0.01);
      fk.stick(levelFront(ctx, s * (fHW - 0.1), 0.43), plate(0.2, 0.022, 0.15, 0.01), m.carbon, 0.015, s * -0.18);
      for (const x of [0.22, 0.42]) fk.stick(levelFront(ctx, s * x * Math.min(1, fHW / 0.7), 0.3), chip(0.018, 0.05, 0.16, 0.005), m.carbon, 0.03);
    }
    fk.flush(fg);
  }
  for (const s of [1, -1]) {
    // carbon side skirts with a flick ahead of the rear wheel
    stick(ctx, levelSide(ctx, s, 0.3, 0), plate(1.8, 0.115, 0.055, 0.025), m.carbon, 0.0);
    kit.stick(levelSide(ctx, s, 0.3, -0.82), chip(0.2, 0.025, 0.12, 0.008), m.carbon, 0.04, s * 0.22);

    // door shut lines and the sill line beneath the door
    shutLine(kit, keys, s, doorF, 0.36, 2, m.gap);
    shutLine(kit, keys, s, doorR, 0.36, 2, m.gap);
    const Pd = sectionAt(keys, (doorF + doorR) / 2);
    const aSill = angleAtY(Pd, 0.4);
    kit.put(band(keys, s, doorR, doorF, [aSill - 0.012, aSill + 0.012], { steps: 12 }), m.gap);

    // flush door handle: a dark pocket with a bar across it
    const hz = B.handleZ ?? doorR + 0.28;
    const hHit = B.handle === false ? null : hitSide(ctx, s, B.handleY ?? 0.8, hz);
    if (hHit && !hHit.glass) {
      kit.stick(hHit, chip(0.21, 0.05, 0.01, 0.004), m.gap, 0.0);
      kit.stick(hHit, chip(0.17, 0.024, 0.024, 0.01), B.handleMat === 'paint' ? m.paint : m.chrome, 0.008);
    }
    // side markers
    kit.stick(hitSide(ctx, s, 0.56, B.wheels[0].z + 0.62), chip(0.11, 0.035, 0.025, 0.01), m.amberMat, 0.004);
    kit.stick(hitSide(ctx, s, 0.58, B.wheels[2].z - 0.6), chip(0.1, 0.03, 0.025, 0.01), m.tailMat, 0.004);

    // window trim: bright or black line along the bottom of the side glass
    const belt = [];
    for (let z = cabFrontZ - 0.3; z >= Math.max(cabRearZ + 0.25, doorR - 0.9); z -= 0.06) {
      const y = beltAt(ctx, s, z);
      belt.push(y === null ? null : hitSide(ctx, s, y + 0.012, z));
    }
    ribbonHits(kit, belt, B.beltMat === 'trim' ? m.trim : m.chromeTrim, 0.022, 0.004);

    // A-pillars and rear buttresses framing the glass, carried on from the roof skin
    const edge = Math.PI / 2 - 0.85;
    const pillarMat = B.pillarMat === 'trim' ? m.trim : m.paint;
    kit.put(band(cabKeys, s, B.roof[1] - 0.04, cabFrontZ - 0.04, span(edge - 0.1, edge + 0.04, 3), { steps: 14, grow: 0.014 }), pillarMat);
    kit.put(band(cabKeys, s, cabRearZ + 0.04, B.roof[0] + 0.04, span(edge - (B.cPillar ?? 0.16), edge + 0.04, 4), { steps: 14, grow: 0.014 }), pillarMat);
  }

  // fuel flap with a shut line round it
  const fuel = B.fuel === false ? null : hitSide(ctx, 1, B.fuelY ?? 0.78, B.fuelZ ?? -0.95);
  if (fuel && !fuel.glass) {
    const ring = new THREE.TorusGeometry(0.072, 0.006, 4, 22);
    kit.stick(fuel, ring, m.gap, 0.002);
    const cap = new THREE.CylinderGeometry(0.066, 0.066, 0.01, 22);
    cap.rotateX(Math.PI / 2);
    kit.stick(fuel, cap, B.fuelMat === 'chrome' ? m.chrome : m.paint, 0.002);
  }

  // scuttle panel and parked wipers at the foot of the windscreen
  let baseZ = null;
  for (let z = cabFrontZ; z > cabFrontZ - 0.8; z -= 0.02) {
    const h = hitTop(ctx, 0, z);
    if (h && h.glass) { baseZ = z; break; }
  }
  if (baseZ !== null) {
    const top = (x, z) => hitTop(ctx, x, z);
    ribbon(kit, (x, z) => solid(top(x, z)), [[-0.62, baseZ + 0.05], [0.62, baseZ + 0.05]], m.trim, { width: 0.07, lift: 0.004, step: 0.08 });
    for (const [x0, x1] of [[-0.62, -0.04], [0.06, 0.6]]) {
      ribbon(kit, top, [[x0, baseZ - 0.05], [x1, baseZ - 0.08]], m.trim, { width: 0.02, lift: 0.014, step: 0.1 });
      ribbon(kit, top, [[x0 + 0.02, baseZ - 0.075], [x1 - 0.02, baseZ - 0.105]], m.matte, { width: 0.012, lift: 0.007, step: 0.1 });
    }
  }

  // rear diffuser: an angled floor with fins
  if (rHW > 0.3) {
    const dg = new THREE.Group();
    group.add(dg);
    ctx.detach(dg, 0.82);
    const dk = makeKit();
    const back = hitRear(ctx, 0, 0.34);
    if (back) {
      const w = Math.min(1.5, rHW * 2 - 0.1);
      dk.at(plate(w, 0.03, 0.46, 0.012), m.carbon, 0, 0.27, back.p.z + 0.3, -0.22, 0, 0);
    }
    for (const x of [-0.46, -0.23, 0.23, 0.46]) {
      dk.stick(hitRear(ctx, x * Math.min(1, rHW / 0.55), 0.3), plate(0.035, 0.14, 0.24, 0.012), m.carbon, 0.02);
    }
    dk.flush(dg);
  }
  // chrome badges, rear plate with a frame, shark-fin antenna
  const bgF = new THREE.CylinderGeometry(0.045, 0.045, 0.014, 20);
  bgF.rotateX(Math.PI / 2);
  if (B.badge !== false) kit.stick(hitFront(ctx, 0, B.badgeY ?? 0.6), bgF, m.chrome, 0.006);
  kit.stick(hitRear(ctx, 0, B.rearBadgeY ?? 0.72), bgF, m.chrome, 0.006);
  const plateHit = hitRear(ctx, 0, B.plateY ?? 0.56);
  kit.stick(plateHit, new THREE.BoxGeometry(0.42, 0.1, 0.02), m.plate, 0.012);
  kit.stick(plateHit, chip(0.45, 0.13, 0.016, 0.01), m.trim, 0.004);
  const finHit = hitTop(ctx, 0, B.roof[0] + 0.14);
  if (finHit) {
    const fin = new THREE.Shape();
    fin.moveTo(-0.08, 0);
    fin.lineTo(0.1, 0);
    fin.quadraticCurveTo(0.0, 0.015, -0.06, 0.06);
    fin.quadraticCurveTo(-0.085, 0.07, -0.08, 0);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 6 });
    fg.translate(0, 0, -0.015);
    fg.rotateY(-Math.PI / 2);
    kit.at(fg, m.paint, 0, finHit.p.y - 0.006, finHit.p.z);
  }
  kit.flush(group);
}

/* ── Road cars: lofted body + glasshouse + details ──────── */

function buildRoadCar(ctx, B) {
  const { group, m } = ctx;
  const paintMat = m.paint;
  const keys = normKeys(B.body, B.bodyDef);
  const body = new THREE.Mesh(loft(keys, { ring: B.ring, steps: B.steps || 40 }), paintMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const cabKeys = normKeys(B.cabin, B.cabinDef);
  const cabin = new THREE.Mesh(loft(cabKeys, { ring: 24, steps: 30 }), m.tint);
  cabin.castShadow = true;
  group.add(cabin);
  // painted roof skin over the top of the glasshouse
  const roof = new THREE.Mesh(loft(cabKeys, {
    from: B.roof[0], to: B.roof[1], steps: 18, ring: 12, a0: Math.PI / 2 - 0.85, a1: Math.PI / 2 + 0.85, grow: 0.012,
  }), paintMat);
  roof.castShadow = true;
  group.add(roof);

  ctx.shell.push(body, cabin, roof);
  ctx.glassSet.add(cabin);
  // Cockpit view hides the dark glasshouse shell and roof skin; the cockpit builder
  // supplies light inner glass and trim instead, so the road is clear.
  ctx.roadCockpit = { hide: [roof, cabin] };
  ctx.keys = keys;
  ctx.cabKeys = cabKeys;
  group.updateMatrixWorld(true);

  ctx.wheels = addWheels(ctx, B.wheels.map((w) => {
    const sec = sectionAt(keys, w.z);
    return { ...w, archX: sec.w * 0.985, archTop: sec.y1 - 0.06 };
  }));
  ctx.wheelZ = B.wheels.map((w) => w.z);

  // hood camera just ahead of the screen
  const ez = cabKeys[cabKeys.length - 1].z + 0.32;
  const eyeHit = hitTop(ctx, 0, ez);
  ctx.eye = new THREE.Vector3(0, (eyeHit ? eyeHit.p.y : 0.9) + 0.27, ez);

  mirrors(ctx, cabKeys[cabKeys.length - 1].z - 0.12, sectionAt(keys, cabKeys[cabKeys.length - 1].z).y1 + 0.05);

  // a dark undertray so the shell never looks hollow from low angles
  const tray = new THREE.Mesh(plate(1.6, 0.05, 4.0, 0.02), m.carbon);
  tray.position.set(0, 0.24, 0);
  group.add(tray);

  B.details(ctx);
  addRoadExtras(ctx, B);

  const wing = ctx.opts.wing;
  if (wing === 'gt') gtWing(ctx, B.deckZ);
  else if (wing === 'stock') B.stockWing(ctx);
}

const BODIES = {
  toro: {
    // smooth shading on a dense loft: crisp wedge lines without visible facets
    ring: 40,
    steps: 64,
    bodyDef: { n: 5.5, top: 0.8, bot: 0.92, mid: 0.4 },
    body: [
      { z: -2.32, w: 0.8, y0: 0.34, y1: 0.86 },
      { z: -2.0, w: 0.95, y0: 0.27, y1: 0.96 },
      { z: -1.4, w: 0.99, y0: 0.25, y1: 0.98 },
      { z: -0.6, w: 0.95, y0: 0.25, y1: 0.92 },
      { z: 0.2, w: 0.93, y0: 0.25, y1: 0.86 },
      { z: 0.8, w: 0.95, y0: 0.25, y1: 0.8 },
      { z: 1.45, w: 0.96, y0: 0.25, y1: 0.7 },
      { z: 2.0, w: 0.88, y0: 0.26, y1: 0.58 },
      { z: 2.36, w: 0.7, y0: 0.3, y1: 0.48 },
    ],
    cabinDef: { n: 3.2, top: 0.68, bot: 1, mid: 0.3 },
    cabin: [
      { z: -1.95, w: 0.56, y0: 0.88, y1: 0.95 },
      { z: -0.85, w: 0.66, y0: 0.84, y1: 1.11 },
      { z: -0.1, w: 0.7, y0: 0.82, y1: 1.13 },
      { z: 0.95, w: 0.8, y0: 0.74, y1: 0.79 },
    ],
    roof: [-0.85, -0.05],
    wheels: [
      { x: 0.92, z: 1.42, r: 0.38, w: 0.32, front: true },
      { x: -0.92, z: 1.42, r: 0.38, w: 0.32, front: true },
      { x: 0.93, z: -1.42, r: 0.39, w: 0.36, front: false },
      { x: -0.93, z: -1.42, r: 0.39, w: 0.36, front: false },
    ],
    deckZ: -1.95,
    details(ctx) {
      const { m } = ctx;
      for (const s of [1, -1]) {
        // Y-shaped lamps: a slim lens with two blades forming a Y
        const lens = stick(ctx, hitFront(ctx, s * 0.56, 0.5), plate(0.3, 0.045, 0.04), m.headMat, 0.01, s * 0.18);
        const bladeA = stick(ctx, hitFront(ctx, s * 0.5, 0.46), plate(0.16, 0.02, 0.04), m.drlMat, 0.012, s * 0.6);
        const bladeB = stick(ctx, hitFront(ctx, s * 0.62, 0.46), plate(0.16, 0.02, 0.04), m.drlMat, 0.012, s * -0.5);
        ctx.fpHide.push(lens, bladeA, bladeB);
        stick(ctx, levelFront(ctx, s * 0.52, 0.36), plate(0.36, 0.12, 0.05), m.carbon, 0.0, s * -0.12);
        // big angular side intake behind the door
        stick(ctx, hitSide(ctx, s, 0.62, -0.7), plate(0.66, 0.26, 0.08, 0.02), m.carbon, 0.0, s * 0.18);
        stick(ctx, hitSide(ctx, s, 0.88, -1.15), plate(0.4, 0.05, 0.06), m.carbon, 0.0);
        // Y tail lights
        stick(ctx, hitRear(ctx, s * 0.64, 0.8), plate(0.32, 0.04, 0.04), m.tailMat, 0.01, s * 0.35);
        stick(ctx, hitRear(ctx, s * 0.56, 0.72), plate(0.2, 0.035, 0.04), m.tailMat, 0.01, s * -0.5);
      }
      stick(ctx, levelFront(ctx, 0, 0.34), plate(0.6, 0.08, 0.05), m.carbon, 0.0);
      stick(ctx, hitRear(ctx, 0, 0.6), plate(1.2, 0.22, 0.05), m.carbon, 0.0);
      // hexagonal centre exhaust
      const hit = hitRear(ctx, 0, 0.5);
      if (hit) {
        const g = new THREE.CylinderGeometry(0.11, 0.12, 0.16, 6);
        g.rotateX(Math.PI / 2);
        stick(ctx, hit, g, m.rimDark, 0.03);
        const gi = new THREE.CylinderGeometry(0.085, 0.085, 0.17, 6);
        gi.rotateX(Math.PI / 2);
        stick(ctx, hit, gi, m.carbon, 0.035);
      }
    },
    stockWing(ctx) {
      // low fixed wing just off the engine deck
      const { group, m } = ctx;
      const wg = new THREE.Group();
      group.add(wg);
      ctx.detach(wg, 0.58);
      const top = hitTop(ctx, 0.4, -2.05);
      const y = (top ? top.p.y : 0.95) + 0.14;
      for (const s of [1, -1]) {
        const post = new THREE.Mesh(plate(0.04, 0.16, 0.12), m.carbon);
        post.position.set(s * 0.42, y - 0.07, -2.05);
        wg.add(post);
      }
      const w = new THREE.Mesh(plate(1.6, 0.035, 0.28, 0.015), m.carbon);
      w.position.set(0, y, -2.08);
      w.rotation.x = -0.1;
      w.castShadow = true;
      wg.add(w);
    },
  },

  cavallo: {
    ring: 28,
    bodyDef: { n: 2.8, top: 0.82, bot: 0.9, mid: 0.5 },
    body: [
      { z: -2.3, w: 0.78, y0: 0.33, y1: 0.82 },
      { z: -1.95, w: 0.93, y0: 0.27, y1: 0.93 },
      { z: -1.4, w: 0.99, y0: 0.25, y1: 0.97 },
      { z: -0.7, w: 0.93, y0: 0.26, y1: 0.9 },
      { z: 0.0, w: 0.9, y0: 0.26, y1: 0.86 },
      { z: 0.7, w: 0.93, y0: 0.26, y1: 0.82 },
      { z: 1.4, w: 0.97, y0: 0.26, y1: 0.79 },
      { z: 1.95, w: 0.88, y0: 0.28, y1: 0.66 },
      { z: 2.34, w: 0.62, y0: 0.32, y1: 0.52 },
    ],
    cabinDef: { n: 2.4, top: 0.72, bot: 1, mid: 0.3 },
    cabin: [
      { z: -1.9, w: 0.5, y0: 0.88, y1: 0.93 },
      { z: -1.2, w: 0.62, y0: 0.86, y1: 1.06 },
      { z: -0.45, w: 0.68, y0: 0.83, y1: 1.17 },
      { z: 0.05, w: 0.7, y0: 0.82, y1: 1.16 },
      { z: 0.75, w: 0.76, y0: 0.78, y1: 0.82 },
    ],
    roof: [-0.6, 0.0],
    wheels: [
      { x: 0.92, z: 1.42, r: 0.37, w: 0.3, front: true },
      { x: -0.92, z: 1.42, r: 0.37, w: 0.3, front: true },
      { x: 0.93, z: -1.4, r: 0.38, w: 0.34, front: false },
      { x: -0.93, z: -1.4, r: 0.38, w: 0.34, front: false },
    ],
    deckZ: -1.95,
    details(ctx) {
      const { m } = ctx;
      for (const s of [1, -1]) {
        // slim swept lamps
        const lamp = stick(ctx, hitFront(ctx, s * 0.6, 0.62), plate(0.34, 0.05, 0.04), m.headMat, 0.008, s * -0.2);
        const drl = stick(ctx, hitFront(ctx, s * 0.62, 0.57), plate(0.28, 0.018, 0.04), m.drlMat, 0.01, s * -0.2);
        ctx.fpHide.push(lamp, drl);
        // long scoop carved along the flank
        stick(ctx, hitSide(ctx, s, 0.66, -0.75), plate(0.8, 0.18, 0.07, 0.04), m.carbon, -0.01, s * -0.12);
        // round twin tail lights
        for (const x of [0.44, 0.72]) {
          const hit = hitRear(ctx, s * x, 0.76);
          const g = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 22);
          g.rotateX(Math.PI / 2);
          stick(ctx, hit, g, m.tailMat, 0.01);
        }
        exhaust(ctx, s * 0.22, 0.45, 0.055);
      }
      stick(ctx, hitFront(ctx, 0, 0.42), plate(0.95, 0.15, 0.05, 0.06), m.carbon, 0.0);
      stick(ctx, hitRear(ctx, 0, 0.36), plate(1.3, 0.12, 0.05), m.carbon, 0.0);
    },
    stockWing(ctx) { lipWing(ctx, -2.2, 1.4, 0.035, 0.16, -0.22); },
  },

  bavaria: {
    ring: 24,
    bodyDef: { n: 4, top: 0.84, bot: 0.9, mid: 0.45 },
    body: [
      { z: -2.3, w: 0.86, y0: 0.34, y1: 0.96 },
      { z: -1.9, w: 0.92, y0: 0.3, y1: 1.0 },
      { z: -1.35, w: 0.95, y0: 0.29, y1: 0.98 },
      { z: -0.4, w: 0.92, y0: 0.29, y1: 0.95 },
      { z: 0.5, w: 0.92, y0: 0.29, y1: 0.94 },
      { z: 1.4, w: 0.94, y0: 0.29, y1: 0.9 },
      { z: 2.0, w: 0.9, y0: 0.3, y1: 0.86 },
      { z: 2.36, w: 0.78, y0: 0.32, y1: 0.78 },
    ],
    cabinDef: { n: 3.2, top: 0.74, bot: 1, mid: 0.3 },
    cabin: [
      { z: -1.75, w: 0.7, y0: 0.93, y1: 1.0 },
      { z: -1.05, w: 0.74, y0: 0.9, y1: 1.36 },
      { z: -0.2, w: 0.76, y0: 0.9, y1: 1.4 },
      { z: 0.25, w: 0.78, y0: 0.9, y1: 1.36 },
      { z: 0.75, w: 0.82, y0: 0.88, y1: 0.95 },
    ],
    roof: [-1.0, 0.2],
    wheels: [
      { x: 0.9, z: 1.45, r: 0.36, w: 0.3, front: true },
      { x: -0.9, z: 1.45, r: 0.36, w: 0.3, front: true },
      { x: 0.9, z: -1.35, r: 0.37, w: 0.32, front: false },
      { x: -0.9, z: -1.35, r: 0.37, w: 0.32, front: false },
    ],
    deckZ: -2.0,
    details(ctx) {
      const { m } = ctx;
      for (const s of [1, -1]) {
        // tall twin kidney grilles with chrome surrounds
        const hit = hitFront(ctx, s * 0.16, 0.58);
        stick(ctx, hit, plate(0.24, 0.34, 0.05, 0.07), m.chrome, 0.0);
        stick(ctx, hit, plate(0.19, 0.29, 0.05, 0.06), m.carbon, 0.012);
        const lamp = stick(ctx, hitFront(ctx, s * 0.6, 0.7), plate(0.32, 0.085, 0.04, 0.02), m.headMat, 0.006, s * -0.08);
        const drl = stick(ctx, hitFront(ctx, s * 0.6, 0.64), plate(0.3, 0.018, 0.04), m.drlMat, 0.01, s * -0.08);
        ctx.fpHide.push(lamp, drl);
        stick(ctx, hitFront(ctx, s * 0.6, 0.42), plate(0.3, 0.14, 0.05), m.carbon, 0.0);
        // L-shaped tail lights
        stick(ctx, hitRear(ctx, s * 0.62, 0.86), plate(0.34, 0.07, 0.04), m.tailMat, 0.008);
        stick(ctx, hitRear(ctx, s * 0.76, 0.78), plate(0.07, 0.16, 0.04), m.tailMat, 0.008);
        // quad exhausts
        exhaust(ctx, s * 0.52, 0.4, 0.05);
        exhaust(ctx, s * 0.66, 0.4, 0.05);
      }
      stick(ctx, hitFront(ctx, 0, 0.4), plate(0.5, 0.12, 0.05), m.carbon, 0.0);
      stick(ctx, hitRear(ctx, 0, 0.4), plate(1.0, 0.1, 0.05), m.carbon, 0.0);
      // a power dome down the bonnet
      stick(ctx, hitTop(ctx, 0, 1.3), plate(0.46, 0.9, 0.05, 0.02), m.paint, 0.0, 0, true);
    },
    stockWing(ctx) { lipWing(ctx, -2.22, 1.3, 0.03, 0.1, -0.15); },
  },

  stallion: {
    ring: 24,
    bodyDef: { n: 5, top: 0.86, bot: 0.92, mid: 0.5 },
    body: [
      { z: -2.3, w: 0.88, y0: 0.36, y1: 0.98 },
      { z: -1.9, w: 0.95, y0: 0.3, y1: 1.02 },
      { z: -1.35, w: 0.97, y0: 0.29, y1: 1.0 },
      { z: -0.4, w: 0.93, y0: 0.29, y1: 0.96 },
      { z: 0.4, w: 0.93, y0: 0.29, y1: 0.95 },
      { z: 1.4, w: 0.95, y0: 0.3, y1: 0.93 },
      { z: 2.0, w: 0.92, y0: 0.3, y1: 0.9 },
      { z: 2.36, w: 0.82, y0: 0.33, y1: 0.84 },
    ],
    cabinDef: { n: 3.2, top: 0.76, bot: 1, mid: 0.3 },
    cabin: [
      { z: -2.05, w: 0.7, y0: 0.96, y1: 1.02 },
      { z: -1.2, w: 0.72, y0: 0.93, y1: 1.22 },
      { z: -0.45, w: 0.74, y0: 0.92, y1: 1.33 },
      { z: -0.05, w: 0.76, y0: 0.92, y1: 1.33 },
      { z: 0.5, w: 0.8, y0: 0.9, y1: 0.97 },
    ],
    roof: [-0.6, -0.05],
    wheels: [
      { x: 0.91, z: 1.48, r: 0.37, w: 0.3, front: true },
      { x: -0.91, z: 1.48, r: 0.37, w: 0.3, front: true },
      { x: 0.92, z: -1.38, r: 0.38, w: 0.34, front: false },
      { x: -0.92, z: -1.38, r: 0.38, w: 0.34, front: false },
    ],
    deckZ: -2.05,
    details(ctx) {
      const { m } = ctx;
      // big trapezoid grille with a centre badge
      const grille = hitFront(ctx, 0, 0.6);
      stick(ctx, grille, plate(1.0, 0.28, 0.05, 0.04), m.carbon, 0.0);
      stick(ctx, grille, plate(0.18, 0.07, 0.05, 0.02), m.chrome, 0.02);
      for (const s of [1, -1]) {
        const lamp = stick(ctx, hitFront(ctx, s * 0.68, 0.72), plate(0.24, 0.07, 0.04, 0.02), m.headMat, 0.006, s * 0.1);
        const drl = stick(ctx, hitFront(ctx, s * 0.68, 0.66), plate(0.22, 0.016, 0.04), m.drlMat, 0.01, s * 0.1);
        ctx.fpHide.push(lamp, drl);
        // tri-bar tail lights
        for (const x of [0.5, 0.6, 0.7]) stick(ctx, hitRear(ctx, s * x, 0.82), plate(0.055, 0.17, 0.04), m.tailMat, 0.008);
        exhaust(ctx, s * 0.56, 0.42, 0.055);
        exhaust(ctx, s * 0.7, 0.42, 0.055);
        // bonnet vents
        stick(ctx, hitTop(ctx, s * 0.42, 1.45), plate(0.2, 0.24, 0.025, 0.01), m.carbon, 0.0);
      }
      stick(ctx, hitFront(ctx, 0, 0.4), plate(1.1, 0.12, 0.05), m.carbon, 0.0);
      stick(ctx, hitRear(ctx, 0, 0.62), plate(0.5, 0.12, 0.04), m.carbon, 0.0);
      // power bulge down the middle of the bonnet
      stick(ctx, hitTop(ctx, 0, 1.25), plate(0.5, 1.0, 0.07, 0.03), m.paint, 0.0, 0, true);
    },
    stockWing(ctx) { lipWing(ctx, -2.2, 1.5, 0.05, 0.18, -0.32); },
  },

  vette: {
    ring: 20,
    bodyDef: { n: 4.5, top: 0.8, bot: 0.9, mid: 0.42 },
    body: [
      { z: -2.3, w: 0.9, y0: 0.34, y1: 0.96 },
      { z: -1.9, w: 0.96, y0: 0.28, y1: 1.0 },
      { z: -1.4, w: 0.99, y0: 0.26, y1: 0.98 },
      { z: -0.6, w: 0.95, y0: 0.26, y1: 0.9 },
      { z: 0.2, w: 0.93, y0: 0.26, y1: 0.84 },
      { z: 0.9, w: 0.95, y0: 0.26, y1: 0.8 },
      { z: 1.45, w: 0.96, y0: 0.26, y1: 0.74 },
      { z: 2.0, w: 0.86, y0: 0.27, y1: 0.6 },
      { z: 2.37, w: 0.58, y0: 0.3, y1: 0.47 },
    ],
    cabinDef: { n: 2.8, top: 0.72, bot: 1, mid: 0.3 },
    cabin: [
      { z: -1.85, w: 0.58, y0: 0.92, y1: 0.98 },
      { z: -1.0, w: 0.66, y0: 0.88, y1: 1.1 },
      { z: -0.35, w: 0.7, y0: 0.84, y1: 1.16 },
      { z: 0.1, w: 0.72, y0: 0.82, y1: 1.15 },
      { z: 0.75, w: 0.8, y0: 0.78, y1: 0.82 },
    ],
    roof: [-0.45, 0.05],
    wheels: [
      { x: 0.92, z: 1.42, r: 0.37, w: 0.3, front: true },
      { x: -0.92, z: 1.42, r: 0.37, w: 0.3, front: true },
      { x: 0.93, z: -1.42, r: 0.385, w: 0.35, front: false },
      { x: -0.93, z: -1.42, r: 0.385, w: 0.35, front: false },
    ],
    deckZ: -1.95,
    details(ctx) {
      const { m } = ctx;
      for (const s of [1, -1]) {
        const lamp = stick(ctx, hitFront(ctx, s * 0.6, 0.55), plate(0.32, 0.05, 0.04), m.headMat, 0.008, s * -0.28);
        const drl = stick(ctx, hitFront(ctx, s * 0.62, 0.5), plate(0.26, 0.016, 0.04), m.drlMat, 0.01, s * -0.28);
        ctx.fpHide.push(lamp, drl);
        stick(ctx, hitFront(ctx, s * 0.5, 0.36), plate(0.32, 0.1, 0.05), m.carbon, 0.0);
        // huge side intakes ahead of the rear wheels
        stick(ctx, hitSide(ctx, s, 0.66, -0.68), plate(0.8, 0.32, 0.08, 0.03), m.carbon, -0.01, s * 0.08);
        stick(ctx, hitRear(ctx, s * 0.64, 0.86), plate(0.42, 0.06, 0.04), m.tailMat, 0.008, s * 0.08);
      }
      stick(ctx, hitFront(ctx, 0, 0.34), plate(0.5, 0.08, 0.05), m.carbon, 0.0);
      stick(ctx, hitRear(ctx, 0, 0.6), plate(1.25, 0.2, 0.05), m.carbon, 0.0);
      // quad centre exhausts, two by two
      for (const x of [-0.1, 0.1]) for (const y of [0.44, 0.56]) exhaust(ctx, x, y, 0.045, true);
    },
    stockWing(ctx) { lipWing(ctx, -2.2, 1.6, 0.03, 0.14, -0.28); },
  },
};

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
    const inlet = new THREE.Mesh(plate(0.36, 0.26, 0.03, 0.06), m.carbon);
    inlet.position.set(s * 0.46, 0.38, 0.46);
    group.add(inlet);
  }

  // floor, cockpit opening, airbox
  const floor = new THREE.Mesh(plate(1.36, 0.03, 2.6, 0.01), m.carbon);
  floor.position.set(0, 0.1, -0.2);
  floor.receiveShadow = true;
  group.add(floor);
  const opening = new THREE.Mesh(plate(0.42, 0.05, 0.62, 0.02), m.matte);
  opening.position.set(0, 0.6, 0.22);
  group.add(opening);
  const airbox = new THREE.Mesh(plate(0.24, 0.22, 0.42, 0.08), m.paint);
  airbox.position.set(0, 0.92, -0.38);
  airbox.castShadow = true;
  group.add(airbox);
  const scoop = new THREE.Mesh(plate(0.16, 0.12, 0.03, 0.04), m.carbon);
  scoop.position.set(0, 0.95, -0.16);
  group.add(scoop);

  // driver helmet with a dark visor
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 16), m.accent);
  helmet.position.set(0, 0.73, 0.06);
  helmet.castShadow = true;
  group.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.137, 20, 8, -0.9, 1.8, 1.2, 0.5), m.tint);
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
    const el = new THREE.Mesh(plate(w, h, d, 0.008), mat);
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
  const rw = new THREE.Mesh(plate(1.0, 0.03, 0.3, 0.012), m.carbon);
  rw.position.set(0, 0.9, -1.98);
  rw.rotation.x = -0.08;
  rw.castShadow = true;
  rwg.add(rw);
  const flap = new THREE.Mesh(plate(1.0, 0.025, 0.18, 0.01), m.paint);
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
    cam.position.set(s * 0.11, 0.42, 2.02);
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
  ctx.wheels = addWheels(ctx, specs, false);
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

  const wantNumber = opts.livery === 'number' && ctx.bodyId !== 'gt';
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

/* ── Forge GT: the original hypercar ─────────────────────── */

function buildGT(ctx) {
  const { group, add, opts } = ctx;
  const frontLamps = ctx.fpHide;
  const {
    paint, carbon, matte, glass, rimDark, headMat, drlMat, tailMat, alcantara, screenMat,
  } = ctx.m;

  /* ── Lower body shell ─────────────────────────────────── */

  const shape = new THREE.Shape();
  shape.moveTo(-2.3, 0.34);
  shape.lineTo(-2.36, 0.54);
  shape.quadraticCurveTo(-2.34, 0.8, -2.14, 0.88);
  shape.quadraticCurveTo(-1.84, 0.96, -1.3, 0.95);
  shape.lineTo(-0.82, 0.945);
  shape.quadraticCurveTo(-0.3, 0.9, 0.32, 0.9);
  shape.quadraticCurveTo(0.86, 0.9, 1.28, 0.84);
  shape.quadraticCurveTo(1.82, 0.79, 2.14, 0.69);
  shape.quadraticCurveTo(2.32, 0.62, 2.35, 0.48);
  shape.quadraticCurveTo(2.34, 0.34, 2.12, 0.31);
  shape.lineTo(1.76, 0.26);
  shape.lineTo(-1.88, 0.26);
  shape.quadraticCurveTo(-2.22, 0.27, -2.3, 0.34);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.64,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.1,
    bevelSegments: 5,
    curveSegments: 18,
  });
  bodyGeo.translate(0, 0, -0.82);
  bodyGeo.rotateY(-Math.PI / 2);

  // Sculpt the shell: wider at the wheel arches, narrower at the nose and tail.
  {
    const pos = bodyGeo.attributes.position;
    const smooth = (v, a, b) => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const az = Math.abs(z);
      let f = 1 - 0.17 * smooth(az, 1.25, 2.35);
      f -= 0.045 * Math.exp(-Math.pow((z + 0.05) / 0.55, 2)); // coke-bottle waist
      f += 0.045 * Math.exp(-Math.pow((z - 1.42) / 0.5, 2));
      f += 0.035 * Math.exp(-Math.pow((z + 1.4) / 0.5, 2));
      pos.setX(i, x * f);
      // a little shoulder crown over the rear arches
      const crown = 0.035 * Math.exp(-Math.pow((z + 1.35) / 0.65, 2)) * smooth(y, 0.55, 0.95);
      if (y > 0.5) pos.setY(i, y + crown);
    }
    pos.needsUpdate = true;
  }

  const body = new THREE.Mesh(bodyGeo, paint);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  ctx.shell.push(body);

  /* ── Greenhouse: roof skin, glass, pillars ────────────── */

  const roofShape = new THREE.Shape();
  roofShape.moveTo(-1.3, 0.9);
  roofShape.quadraticCurveTo(-1.14, 1.15, -0.84, 1.25);
  roofShape.quadraticCurveTo(-0.32, 1.34, 0.1, 1.315);
  roofShape.quadraticCurveTo(0.24, 1.3, 0.29, 1.255);
  roofShape.lineTo(0.22, 1.2);
  roofShape.quadraticCurveTo(-0.25, 1.245, -0.7, 1.185);
  roofShape.quadraticCurveTo(-0.96, 1.1, -1.16, 0.87);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 1.1,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.035,
    bevelSegments: 3,
    curveSegments: 16,
  });
  roofGeo.translate(0, 0, -0.55);
  roofGeo.rotateY(-Math.PI / 2);
  const roof = add(group, roofGeo, paint, 0, 0, 0);
  roof.receiveShadow = true;
  ctx.shell.push(roof);

  // roof centre spine
  const roofSpine = add(group, new RoundedBoxGeometry(0.22, 0.035, 1.16, 2, 0.016), paint, 0, 1.323, -0.45, false);

  const wsBL = [-0.86, 0.94, 0.62];
  const wsBR = [0.86, 0.94, 0.62];
  const wsTR = [0.62, 1.265, 0.27];
  const wsTL = [-0.62, 1.265, 0.27];
  const windshield = add(group, quadGeometry(wsBL, wsBR, wsTR, wsTL), glass, 0, 0, 0, false);
  windshield.renderOrder = 2;
  ctx.shell.push(windshield);
  ctx.glassSet.add(windshield);
  const gtGlass = [windshield];

  const rwBL = [-0.84, 0.935, -1.41];
  const rwBR = [0.84, 0.935, -1.41];
  const rwTR = [0.61, 1.245, -1.02];
  const rwTL = [-0.61, 1.245, -1.02];
  const rearGlass = add(group, quadGeometry(rwBL, rwBR, rwTR, rwTL), glass, 0, 0, 0, false);
  rearGlass.renderOrder = 2;
  ctx.shell.push(rearGlass);
  ctx.glassSet.add(rearGlass);
  gtGlass.push(rearGlass);

  const gtRoofRails = [];
  const gtFrontPillars = [];
  for (const side of [1, -1]) {
    const s = side;
    const sw = quadGeometry(
      [s * 0.885, 0.94, -1.2],
      [s * 0.875, 0.94, 0.58],
      [s * 0.625, 1.245, 0.27],
      [s * 0.63, 1.23, -0.94],
    );
    const sideGlass = add(group, sw, glass, 0, 0, 0, false);
    sideGlass.renderOrder = 2;
    gtGlass.push(sideGlass);

    // pillars (the front pair is hidden in cockpit view and rebuilt around the roof trim)
    gtFrontPillars.push(beamBetween(group, new THREE.Vector3(s * 0.86, 0.93, 0.62), new THREE.Vector3(s * 0.62, 1.265, 0.27), 0.042, carbon));
    beamBetween(group, new THREE.Vector3(s * 0.885, 0.93, -0.34), new THREE.Vector3(s * 0.63, 1.235, -0.32), 0.033, carbon);
    beamBetween(group, new THREE.Vector3(s * 0.86, 0.93, -1.21), new THREE.Vector3(s * 0.615, 1.24, -0.93), 0.055, paint);
    // roof side rail
    gtRoofRails.push(beamBetween(group, new THREE.Vector3(s * 0.625, 1.25, 0.25), new THREE.Vector3(s * 0.625, 1.235, -0.93), 0.034, paint));
    // beltline trim under the side glass
    add(group, new RoundedBoxGeometry(0.035, 0.045, 1.82, 2, 0.012), carbon, s * 0.9, 0.935, -0.3, false);
  }

  // windshield header + wiper
  const gtHeader = beamBetween(group, new THREE.Vector3(-0.64, 1.27, 0.26), new THREE.Vector3(0.64, 1.27, 0.26), 0.035, carbon);
  const wiper = add(group, new RoundedBoxGeometry(0.62, 0.022, 0.03, 2, 0.008), carbon, -0.26, 0.972, 0.61, false);
  wiper.rotation.z = 0.09;

  /* ── Cabin interior (seen from the first-person camera) ── */

  add(group, new RoundedBoxGeometry(1.46, 0.16, 0.32, 3, 0.05), matte, 0, 1.0, 0.4);
  add(group, new RoundedBoxGeometry(0.3, 0.1, 0.05, 2, 0.02), carbon, -0.34, 1.085, 0.44, false);
  const centerScreen = add(group, new RoundedBoxGeometry(0.25, 0.09, 0.025, 2, 0.012), screenMat, 0.12, 1.085, 0.53, false);
  centerScreen.rotation.x = -0.25;
  add(group, new RoundedBoxGeometry(0.2, 0.12, 0.95, 2, 0.04), carbon, 0, 0.99, -0.16, false);
  // seats
  for (const sx of [-0.35, 0.35]) {
    const back = add(group, new RoundedBoxGeometry(0.4, 0.58, 0.12, 3, 0.06), alcantara, sx, 1.02, -0.6, false);
    back.rotation.x = -0.14;
    add(group, new RoundedBoxGeometry(0.25, 0.2, 0.1, 3, 0.04), alcantara, sx, 1.3, -0.68, false);
    add(group, new RoundedBoxGeometry(0.42, 0.1, 0.46, 3, 0.04), alcantara, sx, 0.95, -0.35, false);
  }
  // rear firewall behind the seats
  add(group, new RoundedBoxGeometry(1.4, 0.35, 0.08, 2, 0.03), matte, 0, 0.98, -0.82, false);

  // steering wheel
  const steerGroup = new THREE.Group();
  steerGroup.position.set(-0.34, 1.075, 0.26);
  steerGroup.rotation.x = -0.42;
  group.add(steerGroup);
  const steeringWheel = new THREE.Group();
  steerGroup.add(steeringWheel);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.024, 10, 32), alcantara);
  steeringWheel.add(wheelRim);
  add(steeringWheel, new THREE.CylinderGeometry(0.048, 0.048, 0.035, 16), carbon, 0, 0, 0, false).rotation.x = Math.PI / 2;
  for (const ang of [0, Math.PI, -Math.PI / 2]) {
    const spoke = add(steeringWheel, new RoundedBoxGeometry(0.022, 0.13, 0.02, 2, 0.008), rimDark, 0, 0, 0, false);
    spoke.position.set(Math.sin(ang) * 0.075, -Math.cos(ang) * 0.075 * (ang === 0 || ang === Math.PI ? 1 : -1), 0);
    spoke.rotation.z = ang;
  }
  steerGroup.position.z = 0.29;

  /* ── Front end ────────────────────────────────────────── */

  const frontAero = new THREE.Group();
  group.add(frontAero);
  ctx.detach(frontAero, 0.44);
  add(frontAero, new RoundedBoxGeometry(1.79, 0.045, 0.44, 3, 0.02), carbon, 0, 0.245, 2.14);
  for (const side of [1, -1]) {
    // splitter support struts
    add(frontAero, new RoundedBoxGeometry(0.022, 0.1, 0.022, 2, 0.008), carbon, side * 0.34, 0.3, 2.32, false);
    const endplate = add(frontAero, new RoundedBoxGeometry(0.035, 0.16, 0.42, 2, 0.015), carbon, side * 0.875, 0.31, 2.12);
    endplate.rotation.y = side * -0.1;
    // dive plane canards
    for (let i = 0; i < 2; i++) {
      const canard = add(frontAero, new RoundedBoxGeometry(0.28, 0.025, 0.16, 2, 0.01), carbon, side * 0.83, 0.43 + i * 0.075, 2.03 - i * 0.1, false);
      canard.rotation.z = side * -0.18;
      canard.rotation.y = side * -0.25;
    }
    // swept headlight pod
    const lamp = add(group, new RoundedBoxGeometry(0.46, 0.075, 0.2, 3, 0.03), carbon, side * 0.56, 0.705, 2.2);
    lamp.rotation.x = 0.18;
    lamp.rotation.y = side * 0.28;
    const lensA = add(group, new RoundedBoxGeometry(0.17, 0.06, 0.05, 2, 0.02), headMat, side * 0.59, 0.712, 2.3, false);
    lensA.rotation.y = side * 0.28;
    const lensB = add(group, new RoundedBoxGeometry(0.14, 0.06, 0.05, 2, 0.02), headMat, side * 0.67, 0.703, 2.235, false);
    lensB.rotation.y = side * 0.28;
    const drl = add(group, new RoundedBoxGeometry(0.35, 0.022, 0.025, 2, 0.01), drlMat, side * 0.6, 0.752, 2.27, false);
    drl.rotation.y = side * 0.28;
    frontLamps.push(lamp, lensA, lensB, drl);
    // front brake cooling ducts
    add(group, new RoundedBoxGeometry(0.22, 0.13, 0.05, 2, 0.02), carbon, side * 0.68, 0.47, 2.33, false);
    // front fender vent
    const vent = add(group, new RoundedBoxGeometry(0.035, 0.07, 0.45, 2, 0.015), carbon, side * 0.9, 0.7, 1.02, false);
    vent.rotation.y = side * 0.04;
  }

  // centre grille with horizontal slats
  add(group, new RoundedBoxGeometry(1.0, 0.2, 0.06, 3, 0.03), ctx.m.grille, 0, 0.48, 2.335, false);
  // tow hook loop
  {
    const hook = add(group, new THREE.TorusGeometry(0.045, 0.012, 8, 18), ctx.m.caliperMat, 0.46, 0.33, 2.37, false);
    hook.rotation.y = 0.2;
  }
  for (let i = 0; i < 3; i++) {
    add(group, new RoundedBoxGeometry(0.86, 0.02, 0.035, 2, 0.008), rimDark, 0, 0.425 + i * 0.055, 2.37, false);
  }
  // front badge
  add(group, new THREE.CylinderGeometry(0.055, 0.055, 0.025, 20), drlMat, 0, 0.65, 2.33, false).rotation.x = Math.PI / 2;

  // hood crease lines + vents with slats
  for (const side of [1, -1]) {
    const crease = add(group, new RoundedBoxGeometry(0.018, 0.02, 1.0, 2, 0.008), carbon, side * 0.34, 0.843, 1.48, false);
    crease.rotation.x = -0.1;
    frontLamps.push(crease);
    const vent = add(group, new RoundedBoxGeometry(0.32, 0.03, 0.46, 2, 0.014), carbon, side * 0.56, 0.842, 1.58, false);
    vent.rotation.x = -0.1;
    vent.rotation.y = side * 0.06;
    for (let i = 0; i < 4; i++) {
      const slat = add(group, new RoundedBoxGeometry(0.25, 0.02, 0.032, 2, 0.008), rimDark, side * 0.56, 0.862, 1.42 + i * 0.09, false);
      slat.rotation.x = -0.1;
      slat.rotation.y = side * 0.06;
    }
  }

  /* ── Sides, doors and intakes ─────────────────────────── */

  for (const side of [1, -1]) {
    const s = side;
    // side skirt with a small winglet
    add(group, new RoundedBoxGeometry(0.085, 0.095, 2.02, 3, 0.025), carbon, s * 0.905, 0.262, 0.02);
    const winglet = add(group, new RoundedBoxGeometry(0.18, 0.03, 0.34, 2, 0.012), carbon, s * 0.96, 0.3, 0.72, false);
    winglet.rotation.z = s * -0.25;
    // door shut lines
    add(group, new RoundedBoxGeometry(0.014, 0.52, 0.022, 2, 0.006), carbon, s * 0.928, 0.6, 0.42, false);
    add(group, new RoundedBoxGeometry(0.014, 0.56, 0.022, 2, 0.006), carbon, s * 0.932, 0.6, -0.7, false);
    add(group, new RoundedBoxGeometry(0.014, 0.018, 1.1, 2, 0.006), carbon, s * 0.925, 0.36, -0.14, false);
    // door handle cutout
    add(group, new RoundedBoxGeometry(0.03, 0.04, 0.22, 2, 0.012), carbon, s * 0.934, 0.8, -0.48, false);
    // side air intake behind the door
    const intake = add(group, new RoundedBoxGeometry(0.07, 0.26, 0.58, 3, 0.035), carbon, s * 0.925, 0.68, -0.86, false);
    intake.rotation.y = s * 0.05;
    const vane = add(group, new RoundedBoxGeometry(0.03, 0.3, 0.05, 2, 0.012), paint, s * 0.962, 0.7, -0.68, false);
    vane.rotation.y = s * 0.08;
    // mirror on a slim stem
    const mg = new THREE.Group();
    group.add(mg);
    ctx.detach(mg, 0.3);
    beamBetween(mg, new THREE.Vector3(s * 0.86, 0.955, 0.5), new THREE.Vector3(s * 0.99, 1.005, 0.47), 0.018, carbon);
    const mirror = add(mg, new RoundedBoxGeometry(0.22, 0.085, 0.12, 3, 0.035), paint, s * 1.02, 1.02, 0.46);
    mirror.rotation.y = s * -0.12;
    add(mg, new RoundedBoxGeometry(0.17, 0.06, 0.012, 2, 0.01), rimDark, s * 1.02, 1.02, 0.521, false);
    add(mg, new RoundedBoxGeometry(0.02, 0.022, 0.09, 2, 0.008), ctx.m.amberMat, s * 1.13, 1.025, 0.48, false);
    // side marker lamps and hood pins
    add(group, new RoundedBoxGeometry(0.022, 0.035, 0.12, 2, 0.008), ctx.m.amberMat, s * 0.915, 0.55, 1.83, false);
    add(group, new RoundedBoxGeometry(0.022, 0.03, 0.1, 2, 0.008), tailMat, s * 0.915, 0.58, -1.95, false);
    add(group, new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), ctx.m.chrome, s * 0.36, 0.862, 1.0, false);
    add(group, new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), ctx.m.chrome, s * 0.36, 0.86, 1.92, false);
    // door number panel
    const decal = add(group, new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshStandardMaterial({
      map: numberTexture(opts.number),
      transparent: true,
      roughness: 0.5,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }), s * 0.936, 0.66, 0.02, false);
    decal.rotation.y = s * Math.PI / 2;
    ctx.livery.push(decal);
  }

  /* ── Rear deck, wing and diffuser ─────────────────────── */

  // engine cover louvres
  for (let i = 0; i < 8; i++) {
    const z = -1.2 - i * 0.09;
    const slat = add(group, new RoundedBoxGeometry(0.82, 0.022, 0.045, 2, 0.009), carbon, 0, 0.958 + i * 0.004, z, false);
    slat.rotation.x = -0.12;
  }
  add(group, new RoundedBoxGeometry(0.04, 0.03, 0.82, 2, 0.01), carbon, 0.44, 0.95, -1.52, false);
  add(group, new RoundedBoxGeometry(0.04, 0.03, 0.82, 2, 0.01), carbon, -0.44, 0.95, -1.52, false);

  // roof scoop + antenna
  add(group, new RoundedBoxGeometry(0.34, 0.075, 0.58, 3, 0.035), paint, 0, 1.355, -0.22);
  add(group, new RoundedBoxGeometry(0.22, 0.022, 0.08, 2, 0.01), carbon, 0, 1.385, 0.055, false);
  const fin = add(group, new RoundedBoxGeometry(0.03, 0.105, 0.56, 2, 0.012), carbon, 0, 1.3, -0.8, false);
  fin.rotation.x = -0.08;
  add(group, new THREE.CylinderGeometry(0.008, 0.012, 0.16, 6), carbon, 0, 1.36, -0.98, false);

  if (opts.wing !== 'none') {
    // wing
    const wg = new THREE.Group();
    group.add(wg);
    ctx.detach(wg, 0.7);
    for (const s of [1, -1]) {
      const upright = add(wg, new RoundedBoxGeometry(0.055, 0.42, 0.2, 2, 0.02), carbon, s * 0.52, 1.04, -1.99);
      upright.rotation.x = -0.16;
      add(wg, new RoundedBoxGeometry(0.03, 0.3, 0.58, 2, 0.014), carbon, s * 0.965, 1.27, -2.1);
    }
    const wingMain = add(wg, new RoundedBoxGeometry(1.94, 0.055, 0.44, 3, 0.025), carbon, 0, 1.25, -2.05);
    wingMain.rotation.x = -0.12;
    const wingFlap = add(wg, new RoundedBoxGeometry(1.9, 0.04, 0.2, 3, 0.018), carbon, 0, 1.315, -2.26);
    wingFlap.rotation.x = -0.3;
  }
  // rear light bar and corner lamps
  add(group, new RoundedBoxGeometry(1.55, 0.05, 0.045, 3, 0.02), tailMat, 0, 0.8, -2.36, false);
  for (const s of [1, -1]) {
    add(group, new RoundedBoxGeometry(0.055, 0.15, 0.045, 2, 0.02), tailMat, s * 0.79, 0.8, -2.34, false);
    add(group, new RoundedBoxGeometry(0.3, 0.12, 0.05, 2, 0.02), carbon, s * 0.62, 0.39, -2.33, false);
    // exhaust tips
    const tip = add(group, new THREE.CylinderGeometry(0.075, 0.085, 0.2, 18), rimDark);
    tip.position.set(s * 0.36, 0.4, -2.35);
    tip.rotation.x = Math.PI / 2;
    const innerTip = add(group, new THREE.CylinderGeometry(0.06, 0.06, 0.21, 16), carbon, s * 0.36, 0.4, -2.36, false);
    innerTip.rotation.x = Math.PI / 2;
  }
  // diffuser fins
  const diffG = new THREE.Group();
  group.add(diffG);
  ctx.detach(diffG, 0.82);
  for (let i = -2; i <= 2; i++) {
    const finRear = add(diffG, new RoundedBoxGeometry(0.045, 0.2, 0.5, 2, 0.015), carbon, i * 0.3, 0.26, -2.2, false);
    finRear.rotation.x = -0.32;
  }
  add(diffG, new RoundedBoxGeometry(1.58, 0.05, 0.5, 2, 0.02), carbon, 0, 0.25, -2.2, false).rotation.x = -0.12;
  // rear number plate and fuel flap
  add(group, new RoundedBoxGeometry(0.42, 0.1, 0.02, 2, 0.008), ctx.m.plate, 0, 0.58, -2.365, false);
  {
    const cap = add(group, new THREE.CylinderGeometry(0.068, 0.068, 0.02, 20), ctx.m.chrome, -0.925, 0.78, -0.95, false);
    cap.rotation.z = Math.PI / 2;
  }

  ctx.wheels = addWheels(ctx, [
    { x: 0.93, z: 1.42, r: 0.378, w: 0.3, front: true, archX: 0.9 },
    { x: -0.93, z: 1.42, r: 0.378, w: 0.3, front: true, archX: 0.9 },
    { x: 0.94, z: -1.4, r: 0.378, w: 0.3, front: false, archX: 0.9 },
    { x: -0.94, z: -1.4, r: 0.378, w: 0.3, front: false, archX: 0.9 },
  ]);
  ctx.wheelZ = [1.42, -1.4];
  ctx.eye = new THREE.Vector3(0, 1.17, 0.95);
  ctx.steeringWheel = steeringWheel;
  // In cockpit view the solid body shell, roof slab and dark glass block the driver's
  // view, so they are swapped for the cabin trim, inner glass and headliner built in cockpit.js.
  ctx.gtCockpit = { hide: [body, roof, roofSpine, wiper, gtHeader, ...gtRoofRails, ...gtFrontPillars, steeringWheel], glass: gtGlass };
}

/* ── Factory ─────────────────────────────────────────────── */

export function createCar(paintHex, options = {}) {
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
  const paints = [m.paint];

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

  if (opts.body === 'gt') buildGT(ctx);
  else if (opts.body === 'formula') buildFormula(ctx);
  else buildRoadCar(ctx, BODIES[opts.body]);

  if (opts.livery !== 'none') applyLivery(ctx);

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

  // bonnet smoke that rises and fades; shown once the damage is heavy
  const smoke = new THREE.Group();
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0x24262a,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const smokeGeo = new THREE.SphereGeometry(0.28, 8, 6);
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
    const puff = new THREE.Mesh(smokeGeo, smokeMat.clone());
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
        const sc = 0.45 + k * 1.9;
        p.mesh.scale.setScalar(sc);
        p.mesh.material.opacity = 0.42 * (1 - k) * Math.min(1, state.damage * 1.6);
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
      p.roughness = 0.16 + d * 0.5;
      p.clearcoatRoughness = 0.025 + d * 0.5;
    }
    damageGroup.visible = d > 0.001;
  }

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
    glowMat.opacity = state.night ? 0.58 : 0.28;
    coneMat.opacity = state.night ? 0.12 : 0.04;
    for (const sp of spots) sp.intensity = on ? (state.night ? 105 : 50) : 0;
  };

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
      sp.target.position.set(centerX, 0, p.z + 20);
      group.add(sp, sp.target);
      spots.push(sp);
      applyLamps();
    },
    // returns the cockpit eye (car space) or null when switched off
    setCockpit(on) {
      if (on && !cockpit) cockpit = buildCockpit(ctx);
      if (cockpit) cockpit.root.visible = !!on;
      for (const cfg of [ctx.gtCockpit, ctx.roadCockpit]) {
        if (!cfg) continue;
        for (const m of cfg.hide || []) m.visible = !on;
        for (const m of cfg.glass || []) m.visible = !on;
      }
      // paint stripes and numbers sit on hidden shell panels: keep them out of the cabin
      for (const m of ctx.livery || []) m.visible = !on;
      return on && cockpit ? cockpit.eye : null;
    },
    updateCockpit(info) { if (cockpit && cockpit.root.visible) cockpit.update(info); },
  };
}

/* Soft light pool for the road ahead: one long, wide patch that fades out smoothly. */
function beamPoolTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  // canvas top is the end nearest the car; one broad ellipse with no separate hotspots
  g.save();
  g.translate(64, 70);
  g.scale(0.62, 1.55);
  const grad = g.createRadialGradient(0, 0, 2, 0, 0, 112);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.58)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(-120, -90, 240, 260);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Fades a beam cone out along its length (alpha maps read the green channel). */
function beamFadeTexture() {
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
  return new THREE.CanvasTexture(c);
}
