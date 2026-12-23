import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* Shared parts for every car: materials, wheels, and tools that place trim on bodywork. */

const glassTint = 0x0c151d;

const RIM_COLORS = {
  silver: { color: 0x8e959c, metalness: 1, roughness: 0.22 },
  black: { color: 0x17191c, metalness: 0.8, roughness: 0.3 },
  gold: { color: 0xc9a24a, metalness: 1, roughness: 0.25 },
  bronze: { color: 0x7d5230, metalness: 0.95, roughness: 0.3 },
};

const numbers = new Map();

export function numberTexture(number = '38', roundel = false) {
  const key = `${number}|${roundel}`;
  if (numbers.has(key)) return numbers.get(key);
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
  numbers.set(key, tex);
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
  // honeycomb grille: dark cells between thin satin walls
  const c = document.createElement('canvas');
  c.width = 128; c.height = 222;
  const g = c.getContext('2d');
  g.fillStyle = '#3c4146';
  g.fillRect(0, 0, 128, 222);
  const R = 37;
  const hex = (x, y) => {
    const grd = g.createLinearGradient(0, y - R, 0, y + R);
    grd.addColorStop(0, '#000000');
    grd.addColorStop(1, '#0b0d0f');
    g.fillStyle = grd;
    g.beginPath();
    for (let k = 0; k < 6; k++) g.lineTo(x + Math.sin((k * Math.PI) / 3) * (R - 5) * 0.99, y + Math.cos((k * Math.PI) / 3) * (R - 5));
    g.fill();
  };
  for (let row = -1; row < 5; row++) for (let col = -1; col < 4; col++) hex(col * 64 + (row % 2 ? 32 : 0), row * 55.5);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 4.04);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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

/* A thin round bar between two points, used for pillars and mirror stems. */
export function beamBetween(group, from, to, radius, mat, sides = 8) {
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

/* Body paint. The shell carries aMark: x < 0 is cut away (wheel arches, the cabin
   opening), y > 0 is gloss black trim (window frames, sills). Other parts have neither. */
function shellPaint(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMark;\nvarying vec2 vMark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMark;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        if ( vMark.x < 0.0 || vMark.y > 0.02 ) discard;
        float inkW = fwidth( vMark.y ) + 1e-5;
        float ink = smoothstep( 0.0, inkW, vMark.y - 0.0004 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.006 ), ink );`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * ( 1.0 - ink );');
  };
  mat.customProgramCacheKey = () => 'shell-paint';
  return mat;
}

/* Glass: clear when you look straight through it, mirror-like at the edges. */
function shellGlass(mat, base = 0.6) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMark;\nvarying vec2 vMark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMark;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${base > 0.3 ? 'if ( vMark.y < 0.02 ) discard;' : ''}`)
      .replace('#include <opaque_fragment>', `
        {
          float fr = pow( 1.0 - clamp( abs( dot( normalize( vViewPosition ), normal ) ), 0.0, 1.0 ), 3.0 );
          float glint = clamp( max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) ), 0.0, 1.0 );
          diffuseColor.a = clamp( mix( ${base.toFixed(2)}, 0.95, fr ) + glint * 0.35, 0.0, 1.0 );
          outgoingLight = min( outgoingLight, vec3( 1.1 ) );
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `shell-glass:${base}`;
  return mat;
}

/* ── Materials shared by every body ──────────────────────── */

// pulls a surface-hugging part a little toward the camera so it never flickers into the paint
const lift = (k) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k });

export function makeMaterials(paintHex, opts) {
  const rim = RIM_COLORS[opts.rim] || RIM_COLORS.silver;
  const m = {
    paint: shellPaint(new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintHex),
      metalness: 0.42,
      roughness: 0.34,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.25,
    })),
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
      color: 0xb8bcc0, map: meshTexture(), metalness: 0.3, roughness: 0.55, envMapIntensity: 0.5, ...lift(2),
    }),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.55, metalness: 0.05 }),
    matte: new THREE.MeshStandardMaterial({ color: 0x14171a, metalness: 0.2, roughness: 0.72 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: 0.12, envMapIntensity: 1.5 }),
    // see-through tinted glass; it turns mirror-like at a shallow angle, like the real thing
    glass: shellGlass(new THREE.MeshPhysicalMaterial({
      color: glassTint, metalness: 0, roughness: 0.03, envMapIntensity: 2.4, specularIntensity: 1,
      transparent: true, opacity: 1, depthWrite: false,
    })),
    // the clear plastic over a lamp
    cover: shellGlass(new THREE.MeshPhysicalMaterial({
      color: 0x9aa6b0, metalness: 0, roughness: 0.03, envMapIntensity: 2.2,
      transparent: true, opacity: 1, depthWrite: false, ...lift(5),
    }), 0.06),
    // opaque dark glass, for visors
    tint: new THREE.MeshPhysicalMaterial({
      color: 0x0a1016, metalness: 0.6, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.0,
    }),
    trimSolid: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, metalness: 0.4, roughness: 0.28, envMapIntensity: 1.0, side: THREE.DoubleSide }),
    carbonSolid: new THREE.MeshStandardMaterial({ color: 0xffffff, map: weaveTexture(), metalness: 0.4, roughness: 0.4, envMapIntensity: 0.9, side: THREE.DoubleSide }),
    liner: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, metalness: 0, envMapIntensity: 0.12, side: THREE.DoubleSide }),
    stripe: new THREE.MeshStandardMaterial({ color: 0x8a1f16, roughness: 0.85 }),
    mirrorGlass: new THREE.MeshStandardMaterial({ color: 0x8f9ba6, roughness: 0.04, metalness: 1, envMapIntensity: 1.3 }),
    lampBed: new THREE.MeshStandardMaterial({ color: 0x08090b, metalness: 0.5, roughness: 0.2, envMapIntensity: 0.9, ...lift(1) }),
    lampBedSolid: new THREE.MeshStandardMaterial({ color: 0x08090b, metalness: 0.5, roughness: 0.2, envMapIntensity: 0.9 }),
    redCover: new THREE.MeshPhysicalMaterial({
      color: 0x5a0606, roughness: 0.05, metalness: 0, envMapIntensity: 1.6, transparent: true, opacity: 0.35, depthWrite: false, ...lift(5),
    }),
    // openings that swallow the light
    hollow: new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 1, metalness: 0, envMapIntensity: 0.15, ...lift(1) }),
    inside: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95, metalness: 0, envMapIntensity: 0.4, side: THREE.DoubleSide }),
    seat: new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.9, metalness: 0, envMapIntensity: 0.5 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x131415, roughness: 0.86, metalness: 0, envMapIntensity: 0.55 }),
    rimMat: new THREE.MeshStandardMaterial({ ...rim, envMapIntensity: 1.3 }),
    rimLip: new THREE.MeshStandardMaterial({ ...rim, roughness: rim.roughness * 0.7, envMapIntensity: 1.5 }),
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
  // paint for strips laid on the skin: same colour, pulled toward the camera
  m.paintTrim = m.paint.clone();
  Object.assign(m.paintTrim, lift(3), { side: THREE.DoubleSide });
  m.paintTrim.onBeforeCompile = m.paint.onBeforeCompile;
  m.paintTrim.customProgramCacheKey = m.paint.customProgramCacheKey;
  return m;
}

/* ── Wheels: low-profile tyres, concave rims, discs, calipers ── */

/* Raised lettering for the tyre sidewall, painted round a ring. */
function sidewallTexture() {
  if (_tex.side) return _tex.side;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.translate(256, 256);
  g.fillStyle = 'rgba(190,192,194,0.62)';
  g.font = '800 30px Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [word, at] of [['FORGE', 0], ['SPORT R', Math.PI]]) {
    const letters = [...word];
    letters.forEach((ch, i) => {
      g.save();
      g.rotate(at + (i - (letters.length - 1) / 2) * 0.115);
      g.translate(0, -226);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  }
  g.strokeStyle = 'rgba(120,122,124,0.25)';
  g.lineWidth = 2;
  for (const r of [206, 247]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _tex.side = tex;
  return tex;
}

/* One spoke from hub to rim: a tapered bar with chamfered front edges that dives inward
   toward the hub. a0 and a1 are its angles at the hub and at the rim. */
function spokeGeometry({ r0, r1, x0, x1, w0, w1, depth, a0, a1 }) {
  const rows = 6;
  const pos = [];
  const quad = (a, b, c, d) => { for (const p of [a, b, c, a, c, d]) pos.push(...p); };
  const ringAt = (t) => {
    const r = r0 + (r1 - r0) * t;
    const a = a0 + (a1 - a0) * t;
    const x = x0 + (x1 - x0) * Math.pow(t, 0.62);
    const w = (w0 + (w1 - w0) * t) / 2;
    const ch = w * 0.42;
    const d = depth * (1.25 - t * 0.45);
    // front face, two chamfers, back edge
    return [[x, -w + ch], [x, w - ch], [x - ch * 0.9, w], [x - d, w * 0.72], [x - d, -w * 0.72], [x - ch * 0.9, -w]]
      .map(([px, off]) => [px, r * Math.cos(a) - off * Math.sin(a), r * Math.sin(a) + off * Math.cos(a)]);
  };
  let prev = ringAt(0);
  for (let j = 1; j <= rows; j++) {
    const next = ringAt(j / rows);
    for (let k = 0; k < 6; k++) quad(prev[k], prev[(k + 1) % 6], next[(k + 1) % 6], next[k]);
    prev = next;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

const mirrorX = (geo) => {
  const g = geo.clone();
  g.scale(-1, 1, 1);
  const p = g.attributes.position.array;
  const n = g.attributes.normal.array;
  if (!g.index) {
    for (let i = 0; i < p.length; i += 9) {
      for (const a of [p, n]) for (let k = 0; k < 3; k++) [a[i + 3 + k], a[i + 6 + k]] = [a[i + 6 + k], a[i + 3 + k]];
    }
  } else {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  }
  return g;
};

const _wheelGeo = new Map();
/* Wheel parts for the +x side, shared by every car with the same size and rim. */
function wheelGeos(r, w, rim) {
  const key = `${r}:${w}:${JSON.stringify(rim)}`;
  if (_wheelGeo.has(key)) return _wheelGeo.get(key);
  const h = w / 2;
  const rr = rim.r ?? r * 0.715; // rim radius
  const V2 = (a, b) => new THREE.Vector2(a, b);
  const half = [
    [rr - 0.004, h * 0.8], [rr + 0.006, h * 0.93], [rr + (r - rr) * 0.3, h * 1.0], [rr + (r - rr) * 0.62, h * 0.985],
    [r - 0.02, h * 0.93], [r - 0.007, h * 0.85], [r - 0.0015, h * 0.72],
    [r, h * 0.5], [r - 0.007, h * 0.47], [r - 0.007, h * 0.4], [r, h * 0.37],
    [r, h * 0.09], [r - 0.007, h * 0.06],
  ];
  const profile = [...half.map(([a, b]) => V2(a, b)), ...half.slice().reverse().map(([a, b]) => V2(a, -b))];
  const lathe = (pts, n = 44) => {
    const g = new THREE.LatheGeometry(pts, n);
    g.rotateZ(-Math.PI / 2);
    return g;
  };
  const tire = lathe(profile.reverse(), 48);
  const side = new THREE.RingGeometry(rr + (r - rr) * 0.12, r - 0.022, 48, 1);
  {
    // map the ring straight onto the lettering picture
    const uv = side.attributes.uv;
    const p = side.attributes.position;
    for (let i = 0; i < uv.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i));
      const inner = Math.hypot(p.getX(i), p.getY(i)) < rr + (r - rr) * 0.4;
      const q = (inner ? 200 : 252) / 512;
      uv.setXY(i, 0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q);
    }
    side.rotateY(Math.PI / 2);
    side.translate(h * 1.0 + 0.0015, 0, 0);
  }
  const face = h * 0.86;
  const dish = rim.dish ?? 0.05;
  // polished lip and stepped barrel
  const lip = lathe([
    V2(rr - 0.03, h * 0.3), V2(rr - 0.022, h * 0.5), V2(rr - 0.016, h * 0.74), V2(rr - 0.012, h * 0.86), V2(rr - 0.003, h * 0.9), V2(rr + 0.007, h * 0.89), V2(rr + 0.006, h * 0.8),
  ].reverse(), 48);
  const barrel = lathe([V2(rr - 0.03, -h * 0.9), V2(rr - 0.03, h * 0.32)].reverse(), 40);

  const spokes = [];
  const n = rim.n ?? 10;
  const hubX = face - dish;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const arms = rim.twin ? [-1, 1] : [0];
    for (const t of arms) {
      spokes.push(spokeGeometry({
        r0: 0.045, r1: rr - 0.008, x0: hubX, x1: face,
        w0: rim.w0 ?? 0.034, w1: rim.w1 ?? 0.024, depth: rim.depth ?? 0.034,
        a0: a + t * (rim.root ?? 0.05), a1: a + t * (rim.splay ?? 0.2) + (rim.sweep ?? 0),
      }));
    }
  }
  const spoke = mergeGeometries(spokes, false);
  const hub = lathe([
    V2(0.066, hubX - 0.05), V2(0.066, hubX + 0.002), V2(0.058, hubX + 0.008), V2(0.034, hubX + 0.006), V2(0.032, hubX + 0.012), V2(0.026, hubX + 0.017), V2(0.0005, hubX + 0.019),
  ].reverse(), 24);
  const nuts = mergeGeometries(Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const g = new THREE.CylinderGeometry(0.0075, 0.0085, 0.018, 6);
    g.rotateZ(Math.PI / 2);
    g.translate(hubX + 0.012, Math.cos(a) * 0.047, Math.sin(a) * 0.047);
    return g;
  }));
  const dr = rr * 0.77;
  const disc = new THREE.CylinderGeometry(dr, dr, 0.03, 40);
  disc.rotateZ(Math.PI / 2);
  const hat = new THREE.CylinderGeometry(dr * 0.46, dr * 0.5, 0.05, 24);
  hat.rotateZ(-Math.PI / 2);
  // a caliper that wraps the edge of the disc
  const cs = new THREE.Shape();
  cs.absarc(0, 0, dr + 0.014, -0.62, 0.62, false);
  cs.absarc(0, 0, dr * 0.6, 0.56, -0.56, true);
  cs.closePath();
  const caliper = new THREE.ExtrudeGeometry(cs, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 });
  caliper.translate(0, 0, -0.035);
  caliper.rotateY(Math.PI / 2);

  const pos = { tire, side, lip, barrel, spoke, hub, nuts };
  const neg = {};
  for (const k of Object.keys(pos)) neg[k] = mirrorX(pos[k]);
  // lettering reads the right way round on both sides
  {
    const uv = neg.side.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  }
  const out = { pos, neg, disc, hat, caliper, hubX };
  _wheelGeo.set(key, out);
  return out;
}

/* specs: [{ x, z, r, w, front }]; radius r and tyre width w in metres */
const MAPS = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'aoMap'];

/* A material that is only a colour with a roughness and a metalness, the same everywhere. */
const isPlain = (mat) => mat.type === 'MeshStandardMaterial' && !mat.transparent && !mat.vertexColors && !mat.flatShading
  && !mat.alphaTest && mat.emissive.getHex() === 0 && !MAPS.some((k) => mat[k]) && !Object.hasOwn(mat, 'onBeforeCompile');

/* One material for many plain ones: colour, roughness and metalness come from the vertices. */
function plainMaterial(like) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: like.side,
    polygonOffset: like.polygonOffset,
    polygonOffsetFactor: like.polygonOffsetFactor,
    polygonOffsetUnits: like.polygonOffsetUnits,
  });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = `attribute vec2 surf;\nvarying vec2 vSurf;\n${s.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;');
    s.fragmentShader = `varying vec2 vSurf;\n${s.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;');
  };
  mat.customProgramCacheKey = () => 'plain-parts';
  return mat;
}

const fill = (count, values) => {
  const data = new Float32Array(count * values.length);
  for (let i = 0; i < data.length; i++) data[i] = values[i % values.length];
  return new THREE.BufferAttribute(data, values.length);
};

/* Join the many small fixed parts of a finished model, so it needs far fewer draw calls and
   looks the same. Parts with a plain material join whatever their colour is; the others join
   by material.
   keep: meshes that other code still moves, hides or bends.
   still: the whole model never moves, so parts of different groups can join too.
   live: materials that other code changes later; they are never turned into vertex colours. */
export function joinParts(root, keep, { still = false, live = null, maxTris = Infinity } = {}) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || keep.has(o) || o.children.length || !o.visible) return;
    if (Array.isArray(o.material) || o.material.transparent) return;
    const at = o.geometry.attributes;
    if (Object.keys(at).some((k) => !['position', 'normal', 'uv'].includes(k))) return;
    if ((o.geometry.index || at.position).count / 3 > maxTris) return;
    const matrix = still ? o.matrixWorld : o.matrix;
    if (matrix.determinant() < 0) return;
    const mat = o.material;
    const plain = isPlain(mat) && !live?.has(mat);
    const uv = !plain && MAPS.some((k) => mat[k]);
    if (uv && !at.uv) return;
    const look = plain ? `plain|${mat.side}|${mat.polygonOffset ? mat.polygonOffsetFactor : 0}` : mat.id;
    const key = `${still ? 0 : o.parent.id}|${look}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}`;
    if (!groups.has(key)) groups.set(key, { plain, uv, list: [] });
    groups.get(key).list.push(o);
  });
  const shared = new Map();
  for (const { plain, uv, list } of groups.values()) {
    if (list.length < 2) continue;
    const bare = list.some((o) => !o.geometry.index);
    const geos = list.map((o) => {
      const g = bare && o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (!uv) g.deleteAttribute('uv');
      if (plain) {
        const { color, roughness, metalness } = o.material;
        const n = g.attributes.position.count;
        g.setAttribute('color', fill(n, [color.r, color.g, color.b]));
        g.setAttribute('surf', fill(n, [roughness, metalness]));
      }
      return g.applyMatrix4(still ? o.matrixWorld : o.matrix);
    });
    const geo = mergeGeometries(geos, false);
    if (!geo) continue;
    const [first] = list;
    let mat = first.material;
    if (plain) {
      const look = `${mat.side}|${mat.polygonOffset ? mat.polygonOffsetFactor : 0}`;
      if (!shared.has(look)) shared.set(look, plainMaterial(mat));
      mat = shared.get(look);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.matrixAutoUpdate = false;
    (still ? root : first.parent).add(mesh);
    for (const o of list) {
      o.removeFromParent();
      o.geometry.dispose();
    }
  }
}

export function addWheels(ctx, specs, rim = {}) {
  const { group, m } = ctx;
  const wheels = [];
  const lettering = new THREE.MeshStandardMaterial({ map: sidewallTexture(), transparent: true, roughness: 0.8, depthWrite: false, ...lift(2) });
  for (const spec of specs) {
    const { x, z, r, w, front } = spec;
    const g = wheelGeos(r, w, { ...rim, ...(front ? rim.front : rim.rear) });
    const face = x > 0 ? 1 : -1;
    const set = face > 0 ? g.pos : g.neg;
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spin = new THREE.Group();
    pivot.add(spin);
    const put = (geo, mat, parent = spin, shadow = false) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = parent === spin;
      parent.add(mesh);
      return mesh;
    };
    put(set.tire, m.rubber, spin, true);
    if (rim.letters !== false) put(set.side, lettering);
    put(set.lip, m.rimLip);
    put(set.barrel, m.rimDark);
    put(set.spoke, m.rimMat);
    put(set.hub, m.rimMat);
    put(set.nuts, m.rimDark);
    const disc = put(g.disc, m.discMat, pivot);
    disc.position.x = face * (g.hubX - 0.075);
    const hat = put(g.hat, m.rimDark, pivot);
    hat.position.x = face * (g.hubX - 0.055);
    const caliper = put(g.caliper, m.caliperMat, pivot);
    caliper.position.x = face * (g.hubX - 0.078);
    caliper.rotation.x = front ? 2.6 : -0.5;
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

export function normKeys(keys, def) {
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
export function loft(keys, opts = {}) {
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

const _o = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

/* Every placing ray runs along one axis. Triangles are sorted into a flat grid as seen
   along that axis, so a ray only tests the few triangles under its point. */
const CELL = 0.07;
const cellKey = (i, j) => (i + 512) * 2048 + (j + 512);
function rayGrid(geo, axis) {
  const store = geo.userData.rays || (geo.userData.rays = {});
  if (store[axis]) return store[axis];
  const p = geo.attributes.position.array;
  const ix = geo.index.array;
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const cells = new Map();
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3;
    const b = ix[t + 1] * 3;
    const c = ix[t + 2] * 3;
    const u0 = Math.floor(Math.min(p[a + u], p[b + u], p[c + u]) / CELL);
    const u1 = Math.floor(Math.max(p[a + u], p[b + u], p[c + u]) / CELL);
    const v0 = Math.floor(Math.min(p[a + v], p[b + v], p[c + v]) / CELL);
    const v1 = Math.floor(Math.max(p[a + v], p[b + v], p[c + v]) / CELL);
    for (let i = u0; i <= u1; i++) {
      for (let j = v0; j <= v1; j++) {
        const k = cellKey(i, j);
        const list = cells.get(k);
        if (list) list.push(t);
        else cells.set(k, [t]);
      }
    }
  }
  store[axis] = { cells, u, v };
  return store[axis];
}

/* Cast a ray along an axis (0 x, 1 y, 2 z) from outside the car, in direction sign.
   Returns { p, n, glass } in car space or null. The normal is the smooth surface normal. */
function hitShell(ctx, axis, sign, a, b) {
  let best = null;
  for (const mesh of ctx.shell) {
    const geo = mesh.geometry;
    const { cells, u, v } = rayGrid(geo, axis);
    const list = cells.get(cellKey(Math.floor(a / CELL), Math.floor(b / CELL)));
    if (!list) continue;
    const p = geo.attributes.position.array;
    const nor = geo.attributes.normal.array;
    const ix = geo.index.array;
    for (const t of list) {
      const i0 = ix[t] * 3;
      const i1 = ix[t + 1] * 3;
      const i2 = ix[t + 2] * 3;
      const d1u = p[i1 + u] - p[i0 + u];
      const d1v = p[i1 + v] - p[i0 + v];
      const d2u = p[i2 + u] - p[i0 + u];
      const d2v = p[i2 + v] - p[i0 + v];
      const det = d1u * d2v - d1v * d2u;
      if (Math.abs(det) < 1e-12) continue;
      const qu = a - p[i0 + u];
      const qv = b - p[i0 + v];
      const s1 = (qu * d2v - qv * d2u) / det;
      const s2 = (d1u * qv - d1v * qu) / det;
      if (s1 < -1e-6 || s2 < -1e-6 || s1 + s2 > 1 + 1e-6) continue;
      const w = p[i0 + axis] + s1 * (p[i1 + axis] - p[i0 + axis]) + s2 * (p[i2 + axis] - p[i0 + axis]);
      if (best && (w - best.w) * sign >= 0) continue;
      const s0 = 1 - s1 - s2;
      const mark = geo.attributes.aMark;
      best = {
        w,
        n: [0, 1, 2].map((k) => nor[i0 + k] * s0 + nor[i1 + k] * s1 + nor[i2 + k] * s2),
        dark: mark ? mark.getY(ix[t]) * s0 + mark.getY(ix[t + 1]) * s1 + mark.getY(ix[t + 2]) * s2 : 0,
        mesh,
      };
    }
  }
  if (!best) return null;
  const at = [0, 0, 0];
  at[axis] = best.w;
  at[(axis + 1) % 3] = a;
  at[(axis + 2) % 3] = b;
  return {
    p: new THREE.Vector3(...at),
    n: new THREE.Vector3(...best.n).normalize(),
    glass: ctx.glassSet.has(best.mesh) && best.dark > 0,
  };
}

export const hitTop = (ctx, x, z) => hitShell(ctx, 1, -1, z, x);
export const hitFront = (ctx, x, y) => hitShell(ctx, 2, -1, x, y);
export const hitRear = (ctx, x, y) => hitShell(ctx, 2, 1, x, y);
export const hitSide = (ctx, side, y, z) => hitShell(ctx, 0, -side, y, z);

/* A box stuck to the surface at a hit: local z points out of the body. */
export function stick(ctx, hit, geo, mat, out = 0, spin = 0, shadow = false) {
  if (!hit) return null;
  const mesh = new THREE.Mesh(geo, mat);
  orient(mesh, hit, out, spin);
  mesh.castShadow = shadow;
  ctx.group.add(mesh);
  return mesh;
}

/* Sit an object on a hit with its local z along the surface normal. */
export function orient(obj, hit, out = 0, spin = 0) {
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
export function levelHit(hit, fx, fz) {
  if (!hit) return null;
  hit.n.y = 0;
  if (hit.n.lengthSq() < 0.04) hit.n.set(fx, 0, fz);
  hit.n.normalize();
  return hit;
}
export const levelFront = (ctx, x, y) => levelHit(hitFront(ctx, x, y), 0, 1);
export const levelSide = (ctx, side, y, z) => levelHit(hitSide(ctx, side, y, z), side, 0);

export const plate = (w, h, d = 0.04, r = 0.015) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

// a small chamfered block: far fewer triangles than plate() for little trim parts
export const chip = (w, h, d = 0.03, r = 0.006) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

/* ── Detail kit: small parts merged into one mesh per material ── */

const _km = new THREE.Object3D();
const _ka = new THREE.Vector3();
const _kb = new THREE.Vector3();
const _kc = new THREE.Vector3();

/* Collects detail parts in car space and merges them per material on flush, so dozens
   of vents, lenses and seams cost a handful of draw calls. */
export function makeKit() {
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

export const surfGeo = (pos, uv, idx, hint) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(faceOut(idx, pos, hint));
  geo.computeVertexNormals();
  return geo;
};

/* Ray helpers by face: (a, b) are the two coordinates across that face. Glass is skipped. */
export const onFront = (ctx) => (x, y) => solid(hitFront(ctx, x, y));
export const onRear = (ctx) => (x, y) => solid(hitRear(ctx, x, y));
export const onTop = (ctx) => (x, z) => solid(hitTop(ctx, x, z));
export const onSide = (ctx, s) => (y, z) => solid(hitSide(ctx, s, y, z));
const solid = (h) => (h && !h.glass ? h : null);

/* A patch laid over the shell: quad corners [a, b] in the face's coordinates, sampled
   nu x nv. bulge(u, v) adds height, for domes and raised lamp lenses. */
export function patch(kit, project, quad, mat, { nu = 8, nv = 3, lift = 0.004, bulge = null, tex = 0.25 } = {}) {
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

/* Smooth line through points, sampled at u = 0..1. */
export function through(pts, u) {
  if (pts.length === 1) return pts[0];
  const f = Math.min(0.99999, Math.max(0, u)) * (pts.length - 1);
  const i = Math.floor(f);
  const t = f - i;
  const P = (k) => pts[Math.min(pts.length - 1, Math.max(0, k))];
  const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
  return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t));
}

/* A shaped panel between a top and a bottom line (points in the face's coordinates):
   lamp units, intakes, glass covers. */
export function lune(kit, project, top, bot, mat, { nu = 14, nv = 4, lift = 0.004, bulge = null } = {}) {
  const pos = [];
  const uv = [];
  const ok = [];
  const hint = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const v = j / nv;
      const A = through(top, u);
      const B = through(bot, u);
      const x = A[0] + (B[0] - A[0]) * v;
      const y = A[1] + (B[1] - A[1]) * v;
      const h = project(x, y);
      ok.push(!!h);
      if (h) {
        const off = lift + (bulge ? bulge(u, v) : 0);
        pos.push(h.p.x + h.n.x * off, h.p.y + h.n.y * off, h.p.z + h.n.z * off);
        hint.add(h.n);
      } else pos.push(0, 0, 0);
      uv.push(x * 4, y * 4);
    }
  }
  const idx = [];
  const row = nu + 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * row + i;
      if (ok[a] && ok[a + 1] && ok[a + row] && ok[a + row + 1]) idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  }
  if (!idx.length) return false;
  kit.put(surfGeo(pos, uv, idx, hint), mat);
  return true;
}

/* The closed edge of a lune, for lips and frames. */
export const rimLine = (top, bot, n = 14) => [
  ...Array.from({ length: n + 1 }, (_, i) => through(top, i / n)),
  ...Array.from({ length: n + 1 }, (_, i) => through(bot, 1 - i / n)),
];

/* A thin strip laid along the shell through points [a, b] (densified every step):
   panel gaps, trim, light guides. Breaks wherever the ray misses. */
export function ribbon(kit, project, pts, mat, { width = 0.012, lift = 0.003, step = 0.03, closed = false, round = false } = {}) {
  let path = closed ? [...pts, pts[0]] : pts;
  if (round && path.length > 2) {
    const n = (path.length - 1) * 5;
    path = Array.from({ length: n + 1 }, (_, i) => through(path, i / n));
  }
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

export function ribbonHits(kit, hits, mat, width = 0.012, lift = 0.003) {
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

/* An exhaust tip: open heat-tinted pipe, polished lip and a dark throat.
   sides 4 or 6 make square or hex tips; sx stretches it sideways. */
export function tipPipe(kit, m, hit, radius, len = 0.18, sides = 20, sx = 1) {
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

/* A bar laid along the surface from a to b (face coordinates): fins, slats, blades. */
export function strut(kit, project, a, b, mat, { h = 0.02, d = 0.02, out = 0.01 } = {}) {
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
export function projector(kit, m, hit, r) {
  if (!hit) return;
  kit.stick(hit, new THREE.TorusGeometry(r, r * 0.22, 4, 16), m.chrome, 0.006);
  const lens = new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.012, 16);
  lens.rotateX(Math.PI / 2);
  kit.stick(hit, lens, m.headMat, 0.004);
}

