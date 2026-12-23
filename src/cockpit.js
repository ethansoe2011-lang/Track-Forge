import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { surfGeo } from './carkit.js';

/* ── In-car cockpit ──────────────────────────────────────────
   Built only for the player's car, the first time the cockpit camera is used. The pillars,
   roof lining and windows are the inside of the car's own glasshouse, so the view out
   matches the body. The dash, doors and seats are shaped to the space under it. */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const box = (w, h, d, r = 0.012, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

/* ── Surface textures ────────────────────────────────────── */

const _t = {};
function canvasTexture(key, w, h, draw, { srgb = true, repeat = null } = {}) {
  if (_t[key]) return _t[key];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...repeat);
  }
  _t[key] = tex;
  return tex;
}

// pebbled leather: many small soft cells
const leatherBump = () => canvasTexture('leather', 256, 256, (g, w, h) => {
  g.fillStyle = '#555';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = 2 + Math.random() * 2.6;
    for (const ox of [0, x < 6 ? w : x > w - 6 ? -w : null]) {
      if (ox === null) continue;
      const gr = g.createRadialGradient(x + ox - 0.6, y - 0.6, 0, x + ox, y, r);
      gr.addColorStop(0, 'rgba(210,210,210,0.8)');
      gr.addColorStop(0.7, 'rgba(120,120,120,0.55)');
      gr.addColorStop(1, 'rgba(20,20,20,0.5)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x + ox, y, r, 0, 7);
      g.fill();
    }
  }
}, { srgb: false, repeat: [9, 9] });

// brushed suede: short random fibres
const suedeMap = () => canvasTexture('suede', 256, 256, (g, w, h) => {
  g.fillStyle = '#8a8a8a';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 15000; i++) {
    const v = 95 + Math.random() * 90;
    g.strokeStyle = `rgba(${v},${v},${v},0.4)`;
    g.beginPath();
    const x = Math.random() * w;
    const y = Math.random() * h;
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 7, y + (Math.random() - 0.5) * 7);
    g.stroke();
  }
}, { repeat: [5, 5] });

const stitchMap = () => canvasTexture('stitch', 64, 16, (g) => {
  g.clearRect(0, 0, 64, 16);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.ellipse(8 + i * 16, 8, 5.4, 2.4, 0.12, 0, 7);
    g.fill();
  }
}, { repeat: [1, 1] });

function interiorMaterials(m) {
  const env = 0.7;
  const accent = 0xb4231a;
  return {
    leather: new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.62, metalness: 0, bumpMap: leatherBump(), bumpScale: 0.55, envMapIntensity: env }),
    leatherLow: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7, metalness: 0, bumpMap: leatherBump(), bumpScale: 0.5, envMapIntensity: env * 0.7 }),
    suede: new THREE.MeshStandardMaterial({ color: 0x55585e, map: suedeMap(), roughness: 1, metalness: 0, envMapIntensity: env * 0.8 }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.48, metalness: 0, envMapIntensity: env }),
    gloss: new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 0.1, metalness: 0.2, envMapIntensity: 0.6 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9a9fa5, roughness: 0.3, metalness: 1, envMapIntensity: 0.75 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.38, metalness: 0.9, envMapIntensity: 0.6 }),
    carbon: new THREE.MeshStandardMaterial({ color: 0xb8b8b8, map: m.carbon.map, metalness: 0.35, roughness: 0.3, envMapIntensity: 0.5 }),
    accent: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.75, envMapIntensity: env }),
    glove: new THREE.MeshStandardMaterial({ color: 0x4a4d53, map: suedeMap(), roughness: 0.95, envMapIntensity: env }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x5a6170, map: suedeMap(), roughness: 1, envMapIntensity: env }),
    stitch: new THREE.MeshStandardMaterial({
      color: accent, map: stitchMap(), transparent: true, roughness: 0.8, envMapIntensity: env, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }),
    soft: m.alcantara,
    led: [0x22e06a, 0x22e06a, 0x22e06a, 0xffc21a, 0xffc21a, 0xffc21a, 0xff3a2a, 0xff3a2a, 0x3a8bff, 0x3a8bff]
      .map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.18 })),
  };
}

/* The inside face of the glasshouse. Where the outside is painted, the inside is lined;
   where the outside is glass, it is open. */
function liningMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x4b4e54, map: suedeMap(), roughness: 1, side: THREE.BackSide, envMapIntensity: 0.9, emissive: 0x16181b });
  const patch = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMark;\nvarying float vOpen;\nvarying vec3 vCab;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = aMark.y;\nvCab = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOpen;\nvarying vec3 vCab;')
      .replace('#include <map_fragment>', `
        if ( vOpen > - 0.014 ) discard;
        diffuseColor.rgb *= texture2D( map, vCab.xz * 2.0 + vCab.y ).rgb * 1.7;
        // rubber seal round each window
        diffuseColor.rgb *= mix( 0.25, 1.0, smoothstep( 0.014, 0.024, - vOpen ) );`);
  };
  mat.onBeforeCompile = patch;
  mat.customProgramCacheKey = () => 'cockpit-lining';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMark;\nvarying float vOpen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = aMark.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOpen;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif ( vOpen > 0.004 ) discard;');
  };
  depth.customProgramCacheKey = () => 'cockpit-lining-depth';
  return { mat, depth };
}

/* ── Displays ────────────────────────────────────────────── */

const FONT = '"Barlow Condensed", "Helvetica Neue", Arial, sans-serif';

/* Digital cluster: a round rev counter with the gear inside, speed on the left and car
   status on the right. */
function clusterDisplay(w = 768, h = 320) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let last = '';
  const cx = w / 2;
  const cy = h * 0.53;
  const R = 132;
  const A0 = Math.PI * 0.78;
  const A1 = Math.PI * 2.22;
  function draw({ kmh = 0, gear = 'N', rpm = 0, damage = 0, lights = false, pit = false }) {
    const key = `${Math.round(kmh)}|${gear}|${Math.round(rpm * 60)}|${Math.round(damage * 100)}|${lights}|${pit}`;
    if (key === last) return;
    last = key;
    g.fillStyle = '#040608';
    g.fillRect(0, 0, w, h);
    g.lineCap = 'butt';
    const hot = rpm > 0.88;
    g.lineWidth = 16;
    g.strokeStyle = '#14181c';
    g.beginPath();
    g.arc(cx, cy, R, A0, A1);
    g.stroke();
    g.strokeStyle = '#5a1512';
    g.beginPath();
    g.arc(cx, cy, R, A0 + (A1 - A0) * 0.86, A1);
    g.stroke();
    g.strokeStyle = hot ? '#ff3b2c' : '#e9edf0';
    g.beginPath();
    g.arc(cx, cy, R, A0, A0 + (A1 - A0) * clamp(rpm, 0.01, 1));
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 23px ${FONT}`;
    for (let i = 0; i <= 9; i++) {
      const a = A0 + ((A1 - A0) * i) / 9;
      g.fillStyle = i >= 8 ? '#ff5a48' : '#8d979f';
      g.fillText(String(i), cx + Math.cos(a) * (R - 29), cy + Math.sin(a) * (R - 29));
    }
    g.fillStyle = hot ? '#ff3b2c' : '#ffffff';
    g.font = `700 128px ${FONT}`;
    g.fillText(gear, cx, cy + 4);
    g.fillStyle = '#7b858d';
    g.font = `500 20px ${FONT}`;
    g.fillText('rpm ×1000', cx, cy + 90);

    g.fillStyle = '#ffffff';
    g.font = `600 92px ${FONT}`;
    g.fillText(String(Math.round(kmh)), 152, cy - 6);
    g.fillStyle = '#7b858d';
    g.font = `500 24px ${FONT}`;
    g.fillText('km/h', 152, cy + 50);

    const right = w - 150;
    g.fillText('Damage', right, cy - 46);
    g.fillStyle = damage > 0.5 ? '#ff5a48' : damage > 0.15 ? '#ffb629' : '#e9edf0';
    g.font = `600 58px ${FONT}`;
    g.fillText(`${Math.round(damage * 100)}%`, right, cy);
    g.fillStyle = '#22272c';
    g.fillRect(right - 62, cy + 38, 124, 7);
    g.fillStyle = damage > 0.5 ? '#ff5a48' : '#e9edf0';
    g.fillRect(right - 62, cy + 38, 124 * clamp(1 - damage, 0, 1), 7);
    if (lights) {
      g.fillStyle = '#4b9bff';
      g.beginPath();
      g.arc(62, 40, 12, -Math.PI / 2, Math.PI / 2);
      g.fill();
      for (let i = 0; i < 4; i++) g.fillRect(34, 29 + i * 6.5, 22, 3);
    }
    if (pit) {
      g.fillStyle = '#ffd21a';
      g.fillRect(right - 74, 22, 148, 36);
      g.fillStyle = '#101214';
      g.font = `700 26px ${FONT}`;
      g.fillText('Pit limiter', right, 41);
    }
    tex.needsUpdate = true;
  }
  draw({});
  return { tex, draw };
}

/* Centre screen: a road map page. */
const centreScreen = () => canvasTexture('centre', 512, 288, (g, w, h) => {
  g.fillStyle = '#0b0e11';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1b2126';
  g.lineWidth = 5;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.moveTo(90 + i * 60, 0);
    g.bezierCurveTo(60 + i * 64, 90, 140 + i * 46, 190, 70 + i * 66, h);
    g.stroke();
    g.beginPath();
    g.moveTo(80, 20 + i * 40);
    g.bezierCurveTo(200, i * 44, 340, 60 + i * 36, w, 10 + i * 42);
    g.stroke();
  }
  g.strokeStyle = '#e8ebee';
  g.lineWidth = 9;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(170, 250);
  g.bezierCurveTo(150, 130, 260, 190, 290, 120);
  g.bezierCurveTo(310, 60, 420, 40, 450, 110);
  g.bezierCurveTo(470, 190, 340, 260, 170, 250);
  g.stroke();
  g.fillStyle = '#ff5a1f';
  g.beginPath();
  g.arc(290, 120, 11, 0, 7);
  g.fill();
  g.fillStyle = '#14181c';
  g.fillRect(0, 0, 76, h);
  g.fillStyle = '#aab2b9';
  for (let i = 0; i < 5; i++) {
    g.globalAlpha = i === 1 ? 1 : 0.45;
    g.beginPath();
    g.roundRect(24, 24 + i * 50, 28, 28, 7);
    g.fill();
  }
  g.globalAlpha = 1;
});

/* ── Shapes ──────────────────────────────────────────────── */

/* Sweep a [z, y] profile across the car; the profile may change with x. */
function sweep(profile, x0, x1, n, hint) {
  const pos = [];
  const uv = [];
  const idx = [];
  let cols = 0;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const P = profile(x);
    cols = P.length;
    let run = 0;
    P.forEach(([z, y], k) => {
      if (k) run += Math.hypot(z - P[k - 1][0], y - P[k - 1][1]);
      pos.push(x, y, z);
      uv.push(x, run);
    });
    if (i) for (let k = 0; k < cols - 1; k++) { const a = (i - 1) * cols + k; idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols); }
  }
  return surfGeo(pos, uv, idx, hint);
}

/* A line of thread along points, a few millimetres wide. */
function threadGeo(pts, normal, width = 0.0045) {
  const pos = [];
  const uv = [];
  const idx = [];
  const t = V3(0, 0, 0);
  let len = 0;
  pts.forEach((p, i) => {
    t.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    const side = V3(0, 0, 0).crossVectors(normal, t).normalize().multiplyScalar(width / 2);
    if (i) len += p.distanceTo(pts[i - 1]);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    uv.push(len / 0.032, 0, len / 0.032, 1);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  return surfGeo(pos, uv, idx, normal);
}

/* A closed tube through points with a radius that changes along it. */
function tubeLoop(points, radius, n = 96, sides = 12) {
  const curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
  const pos = [];
  const uv = [];
  const idx = [];
  const z = V3(0, 0, 1);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = curve.getPointAt(u % 1);
    const t = curve.getTangentAt(u % 1);
    const out = V3(0, 0, 0).crossVectors(t, z).normalize();
    const r = radius(p, u);
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      pos.push(p.x + out.x * Math.cos(a) * r, p.y + out.y * Math.cos(a) * r, p.z + Math.sin(a) * r * 1.12);
      uv.push(u * 1.1, (k / sides) * 0.1);
    }
    if (i) for (let k = 0; k < sides; k++) { const a = (i - 1) * (sides + 1) + k; idx.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const extrude = (shape, depth, bevel = 0.003, seg = 2) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: seg, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  return g;
};
const poly = (pts) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
};
const roundRect = (w, h, r) => {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
};

/* Copies of the door mirror glass that show the live view behind the car. */
function liveDoorMirrors(ctx) {
  return (ctx.mirrorPanes || []).map(({ mesh, side }) => {
    const g = mesh.geometry.clone();
    const uv = g.attributes.uv;
    // the outer edge of the glass looks farther out to the side
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (side > 0 ? 1 : 0.4) - uv.getX(i) * 0.4, 0.08 + uv.getY(i) * 0.84);
    const live = new THREE.Mesh(g, mesh.material);
    live.position.set(0, 0, -0.0015);
    live.visible = false;
    mesh.add(live);
    return live;
  });
}

/* The picture behind the car, drawn small and shown in all three mirrors. */
function mirrorView(ctx, mirror) {
  const target = new THREE.WebGLRenderTarget(640, 160, { type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera(22, 4, 0.3, 1600);
  const live = new THREE.MeshBasicMaterial({ map: target.texture, color: 0xd6dadd });
  const still = mirror.faces.map((f) => f.material);
  // the car goes: free the picture too (a face holds one of these two materials)
  for (const mat of [live, ...still]) mat.addEventListener('dispose', () => target.dispose());
  const at = V3(0, 0, 0);
  let count = 0;
  let on = false;
  return {
    render(renderer, scene, every) {
      const want = every > 0;
      if (want !== on) {
        on = want;
        mirror.faces.forEach((f, i) => { f.material = want ? live : still[i]; if (i) f.visible = want; });
      }
      if (!want || count++ % every) return;
      const { group } = ctx;
      at.copy(mirror.eye);
      group.localToWorld(at);
      cam.position.copy(at);
      at.set(0, mirror.eye.y - 0.6, mirror.eye.z - 12);
      group.localToWorld(at);
      cam.lookAt(at);
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      // the car goes, its lamp stays: with another number of lights every shader is built again
      const own = group.children.filter((o) => o.visible && !o.isLight);
      for (const o of own) o.visible = false;
      const grass = scene.getObjectByName('grass');
      if (grass) grass.visible = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      if (grass) grass.visible = true;
      for (const o of own) o.visible = true;
      renderer.shadowMap.autoUpdate = auto;
    },
    hide() {
      on = false;
      mirror.faces.forEach((f, i) => { f.material = still[i]; if (i) f.visible = false; });
    },
    dispose() { target.dispose(); },
  };
}

export function buildCockpit(ctx) {
  const root = new THREE.Group();
  root.name = 'cockpit';
  root.visible = false;
  ctx.group.add(root);
  const mat = interiorMaterials(ctx.m);
  const add = (geo, material, x = 0, y = 0, z = 0, parent = root) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const rod = (a, b, r0, r1, material, parent = root) => {
    const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 16);
    const mesh = add(g, material, 0, 0, 0, parent);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(V3(0, 1, 0), b.clone().sub(a).normalize());
    return mesh;
  };

  // turn a flat part's face (+z) toward the driver's eyes, kept upright
  const look = new THREE.Matrix4();
  const up = V3(0, 1, 0);
  const faceEye = (mesh) => {
    look.lookAt(eye, mesh.position, up);
    mesh.quaternion.setFromRotationMatrix(look);
    return mesh;
  };

  const cluster = clusterDisplay();
  const displayMat = new THREE.MeshBasicMaterial({ map: cluster.tex });
  displayMat.addEventListener('dispose', () => cluster.tex.dispose());
  const leds = [];
  let wheel = null;
  let eye;
  let mirror = null;

  /* A gloved hand closed round the rim at the group's origin. The rim runs along local y;
     the palm lies on the side toward +x. */
  function hand(s) {
    const h = new THREE.Group();
    const palm = add(new THREE.SphereGeometry(1, 18, 14), mat.glove, s * 0.022, -0.004, -0.016, h);
    palm.scale.set(0.027, 0.046, 0.03);
    const back = add(new THREE.SphereGeometry(1, 18, 14), mat.glove, s * 0.034, -0.008, 0.0, h);
    back.scale.set(0.024, 0.043, 0.032);
    // four fingers curl round the far side of the rim
    for (let i = 0; i < 4; i++) {
      const f = new THREE.TorusGeometry(0.0255, 0.0098 - Math.abs(i - 1.4) * 0.0006, 8, 14, Math.PI * 1.25);
      const m = add(f, mat.glove, 0, 0.032 - i * 0.0205, 0, h);
      m.rotation.x = Math.PI / 2;
      m.rotation.z = s > 0 ? Math.PI * 0.02 : -Math.PI * 0.27;
    }
    // thumb rests along the front of the rim
    const thumb = add(new THREE.CapsuleGeometry(0.0108, 0.04, 6, 12), mat.glove, -s * 0.004, 0.034, 0.026, h);
    thumb.rotation.z = s * 0.35;
    thumb.rotation.x = -0.15;
    const cuff = add(new THREE.CylinderGeometry(0.031, 0.034, 0.03, 18), mat.accent, s * 0.047, -0.052, -0.002, h);
    cuff.rotation.z = s * 0.7;
    return h;
  }

  /* Racing steering wheel: flat-bottomed rim with a suede grip, slim spokes, controls,
     paddles and hands. */
  function makeWheel(x, y, z, tilt, R = 0.172) {
    const mount = new THREE.Group();
    mount.position.set(x, y, z);
    // the face of the wheel looks back at the driver (-z)
    mount.rotation.set(tilt, Math.PI, 0);
    root.add(mount);
    const w = new THREE.Group();
    mount.add(w);
    const pts = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const px = Math.cos(a) * R * 1.02;
      let py = Math.sin(a) * R;
      // squash the bottom into a flat edge
      if (py < -R * 0.7) py = -R * 0.7 - (-py - R * 0.7) * 0.28;
      pts.push(V3(px, py, 0));
    }
    const grip = (p) => 0.0145 + 0.0028 * Math.exp(-(((Math.abs(p.y - 0.02)) / 0.055) ** 2)) * (Math.abs(p.x) > R * 0.7 ? 1 : 0);
    add(tubeLoop(pts, grip), mat.suede, 0, 0, 0, w).castShadow = true;
    // stitched seam on the inner edge
    const seam = Array.from({ length: 81 }, (_, i) => {
      const c = new THREE.CatmullRomCurve3(pts, true).getPointAt((i / 80) % 1);
      return c.clone().multiplyScalar(1 - 0.0105 / Math.max(0.05, c.length())).setZ(0.0125);
    });
    add(threadGeo(seam, V3(0, 0, 1), 0.0042), mat.stitch, 0, 0, 0, w);
    const marker = add(box(0.017, 0.036, 0.035, 0.006), mat.accent, 0, R, 0, w);
    marker.scale.set(1, 1, 1);

    // three spokes cut from one plate
    const arm = new THREE.Shape();
    arm.moveTo(0.04, 0.036);
    arm.bezierCurveTo(0.08, 0.034, 0.12, 0.02, R * 0.95, 0.03);
    arm.lineTo(R * 0.95, -0.012);
    arm.bezierCurveTo(0.12, -0.026, 0.09, -0.03, 0.045, -0.04);
    arm.closePath();
    const armGeo = extrude(arm, 0.009, 0.003);
    const armR = add(armGeo, mat.darkMetal, 0, 0, -0.006, w);
    armR.castShadow = true;
    const mg = armGeo.clone();
    mg.scale(-1, 1, 1);
    {
      const ix = mg.index;
      const p = mg.attributes.position;
      const n = mg.attributes.normal;
      if (!ix) for (const a of [p, n]) for (let i = 0; i < a.count; i += 3) for (let k = 0; k < 3; k++) { const t = a.array[(i + 1) * 3 + k]; a.array[(i + 1) * 3 + k] = a.array[(i + 2) * 3 + k]; a.array[(i + 2) * 3 + k] = t; }
    }
    add(mg, mat.darkMetal, 0, 0, -0.006, w);
    for (const s of [1, -1]) {
      add(extrude(poly([[s * 0.012, -0.03], [s * 0.032, -0.03], [s * 0.05, -R * 0.74], [s * 0.028, -R * 0.74]]), 0.008, 0.002), mat.darkMetal, 0, 0, -0.006, w);
    }
    // centre pad with the badge
    const pad = new THREE.Shape();
    pad.moveTo(-0.056, 0.036);
    pad.quadraticCurveTo(0, 0.05, 0.056, 0.036);
    pad.quadraticCurveTo(0.066, 0.0, 0.046, -0.04);
    pad.quadraticCurveTo(0, -0.062, -0.046, -0.04);
    pad.quadraticCurveTo(-0.066, 0.0, -0.056, 0.036);
    add(extrude(pad, 0.02, 0.008, 4), mat.leather, 0, 0, 0.004, w).castShadow = true;
    const badge = add(new THREE.CylinderGeometry(0.017, 0.018, 0.005, 28), mat.metal, 0, 0.002, 0.024, w);
    badge.rotation.x = Math.PI / 2;
    const face = add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.0055, 24), ctx.m.paint, 0, 0.002, 0.0245, w);
    face.rotation.x = Math.PI / 2;

    for (const s of [1, -1]) {
      // switch pods on the spokes
      const pod = add(extrude(roundRect(0.05, 0.036, 0.01), 0.006, 0.002), mat.gloss, s * 0.093, 0.006, 0.004, w);
      pod.rotation.z = s * -0.06;
      for (const [bx, by] of [[-0.013, 0.008], [0.004, 0.008], [-0.013, -0.008], [0.004, -0.008]]) add(box(0.011, 0.009, 0.004, 0.002, 1), mat.plastic, s * (0.09 - bx), 0.006 + by, 0.009, w);
      const dial = add(new THREE.CylinderGeometry(0.0085, 0.0092, 0.012, 20), mat.metal, s * 0.068, -0.026, 0.008, w);
      dial.rotation.x = Math.PI / 2;
      // long paddles fixed behind the wheel
      const pd = new THREE.Shape();
      pd.moveTo(s * 0.07, -0.03);
      pd.lineTo(s * 0.07, 0.03);
      pd.quadraticCurveTo(s * 0.1, 0.085, s * 0.135, 0.095);
      pd.lineTo(s * 0.145, 0.03);
      pd.quadraticCurveTo(s * 0.13, -0.02, s * 0.07, -0.03);
      add(extrude(pd, 0.003, 0.0015, 1), mat.carbon, 0, 0.0, -0.045, mount);

      const h = hand(s);
      h.position.set(s * R * 1.01, 0.018, 0);
      h.rotation.z = s * 0.1;
      w.add(h);
      // forearm follows the hand
      const arm2 = new THREE.Group();
      h.add(arm2);
      const a = V3(s * 0.05, -0.058, 0.0);
      const b = V3(s * 0.1, -0.27, 0.16);
      rod(a, b, 0.033, 0.046, mat.sleeve, arm2);
      add(new THREE.SphereGeometry(0.046, 16, 12), mat.sleeve, b.x, b.y, b.z, arm2);
    }
    const start = add(new THREE.CylinderGeometry(0.0095, 0.0105, 0.008, 22), mat.accent, 0.04, -0.034, 0.02, w);
    start.rotation.x = Math.PI / 2;
    const column = add(new THREE.CylinderGeometry(0.036, 0.05, 0.26, 20), mat.plastic, 0, 0, -0.15, mount);
    column.rotation.x = Math.PI / 2;
    // shift lights set into the top of the rim plate
    const n = mat.led.length;
    for (let i = 0; i < n; i++) {
      const led = add(new THREE.CircleGeometry(0.0036, 12), mat.led[i].clone(), (i - (n - 1) / 2) * 0.0105, 0.041 - Math.abs(i - 4.5) * 0.0006, 0.0225, w);
      leds.push(led);
    }
    return w;
  }

  if (ctx.bodyId === 'formula') {
    // open cockpit: eyes inside the helmet, an F1-style wheel with its own screen
    eye = new THREE.Vector3(0, 0.79, 0.1);
    const mount = new THREE.Group();
    mount.position.set(0, 0.645, 0.5);
    faceEye(mount);
    root.add(mount);
    wheel = new THREE.Group();
    mount.add(wheel);
    wheel.add(new THREE.Mesh(box(0.29, 0.13, 0.05, 0.03), mat.carbon));
    for (const s of [1, -1]) {
      const grip = new THREE.Mesh(box(0.06, 0.16, 0.06, 0.025), mat.soft);
      grip.position.set(s * 0.15, -0.01, 0);
      wheel.add(grip);
    }
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.057), displayMat);
    screen.position.set(0, 0.01, 0.027);
    wheel.add(screen);
    for (let i = 0; i < mat.led.length; i++) {
      const led = new THREE.Mesh(box(0.011, 0.008, 0.008, 0.003), mat.led[i].clone());
      led.position.set((i - (mat.led.length - 1) / 2) * 0.013, 0.055, 0.026);
      wheel.add(led);
      leds.push(led);
    }
  } else {
    const S = ctx.shape;
    if (!S) return null;
    const { C, topAt } = S;
    const driverX = C.xb(0.1) * 0.47; // +x is the car's left
    const eyeZ = S.zTop - 0.37;
    eye = V3(driverX, C.yt(eyeZ) - 0.155 - 0.12 * driverX * driverX, eyeZ);

    /* ── pillars, roof lining and windows ── */
    const { mat: lining, depth } = liningMaterial();
    const shell = new THREE.Mesh(S.cabin, lining);
    shell.castShadow = true;
    shell.receiveShadow = true;
    shell.customDepthMaterial = depth;
    root.add(shell);
    const pane = new THREE.MeshPhysicalMaterial({
      color: 0xb9c7d1, transparent: true, opacity: 0.05, roughness: 0.04, metalness: 0, side: THREE.BackSide, depthWrite: false, envMapIntensity: 1.2,
    });
    const glass = new THREE.Mesh(S.cabin, pane);
    glass.renderOrder = 4;
    root.add(glass);

    /* ── door cards and floor ── */
    const tub = add(S.tub, mat.leatherLow);
    tub.material = mat.leatherLow.clone();
    tub.material.side = THREE.DoubleSide;
    const cowlZ = S.hz1;
    const cowlY = topAt(0, cowlZ);
    const dashTop = Math.max(cowlY + 0.045, eye.y - 0.27);
    const rearZ = cowlZ - 0.42; // edge of the dash nearest the driver
    const half = (z) => C.xb(z) - 0.03;

    /* ── dash ── */
    const plan = (x) => rearZ + 0.1 * (x / 0.75) ** 2; // the dash curves round the cabin
    const topY = (x) => dashTop - 0.03 * (x / 0.75) ** 2;
    const lid = (x) => {
      const z = plan(x);
      const y = topY(x);
      const under = Math.min(topAt(x, cowlZ) - 0.005, y);
      return [[cowlZ + 0.03, under - 0.004], [cowlZ - 0.1, under + (y - under) * 0.45], [z + 0.12, y - 0.001], [z + 0.03, y], [z + 0.008, y - 0.006], [z, y - 0.02], [z + 0.004, y - 0.036]];
    };
    const wDash = half(rearZ + 0.1);
    add(sweep(lid, -wDash, wDash, 40, V3(0, 1, -0.4)), mat.leather);
    // inlay between the pad and the lower dash
    const inlay = (x) => { const z = plan(x); const y = topY(x); return [[z + 0.004, y - 0.036], [z + 0.012, y - 0.04], [z + 0.012, y - 0.082], [z + 0.002, y - 0.086]]; };
    add(sweep(inlay, -wDash, wDash, 40, V3(0, 0, -1)), mat.carbon);
    const lower = (x) => { const z = plan(x); const y = topY(x); return [[z + 0.002, y - 0.086], [z - 0.012, y - 0.1], [z - 0.014, y - 0.15], [z + 0.05, y - 0.26], [z + 0.12, y - 0.42]]; };
    add(sweep(lower, -wDash, wDash, 40, V3(0, 0, -1)), mat.leatherLow);
    const line = (dz, dy, n = 48) => Array.from({ length: n + 1 }, (_, i) => { const x = -wDash + (2 * wDash * i) / n; return V3(x, topY(x) + dy, plan(x) + dz); });
    add(threadGeo(line(0.022, 0.0012), V3(0, 1, 0)), mat.stitch);
    add(threadGeo(line(0.034, 0.0012), V3(0, 1, 0)), mat.stitch);
    // bright line under the inlay
    add(threadGeo(line(0.0005, -0.084), V3(0, 0, -1), 0.004), mat.metal).material = mat.metal;

    /* ── air vents ── */
    const vent = (x, w2) => {
      const g = new THREE.Group();
      g.position.set(x, topY(x) - 0.061, plan(x) + 0.006);
      g.rotation.y = Math.PI + Math.atan2(0.2 * x, 0.56);
      root.add(g);
      add(extrude(roundRect(w2, 0.044, 0.012), 0.006, 0.002), mat.metal, 0, 0, 0, g);
      add(new THREE.PlaneGeometry(w2 - 0.012, 0.034), mat.gloss, 0, 0, 0.0055, g);
      for (let i = 0; i < 4; i++) add(box(w2 - 0.014, 0.0022, 0.008, 0.001, 1), mat.plastic, 0, -0.012 + i * 0.008, 0.007, g);
      add(box(0.007, 0.016, 0.01, 0.003, 1), mat.metal, 0, 0, 0.01, g);
    };
    vent(wDash - 0.12, 0.11);
    vent(-wDash + 0.12, 0.11);
    vent(-0.085, 0.12);
    vent(0.06, 0.12);

    /* ── instrument binnacle ── */
    const clZ = rearZ + 0.045;
    const clY = dashTop + 0.036;
    const cw = 0.255;
    const chh = cw * (320 / 768);
    const bin = new THREE.Group();
    bin.position.set(driverX, clY, clZ);
    faceEye(bin);
    root.add(bin);
    add(extrude(roundRect(cw + 0.03, chh + 0.026, 0.024), 0.02, 0.004), mat.gloss, 0, 0, -0.014, bin);
    add(new THREE.PlaneGeometry(cw, chh), displayMat, 0, 0, 0.0015, bin);
    // a hood that shades the screen
    {
      const w2 = cw / 2 + 0.03;
      const hood = (x) => {
        const f = Math.abs(x) / w2;
        const y = chh / 2 + 0.022 - 0.05 * Math.pow(f, 5);
        return [[0.062, y - 0.004], [0.06, y + 0.004], [0.0, y + 0.007], [-0.1, y - 0.012], [-0.16, y - 0.05]];
      };
      const hg = sweep(hood, -w2, w2, 26, V3(0, 1, 0));
      const hm = add(hg, mat.leather, 0, 0, 0, bin);
      hm.material = mat.leather.clone();
      hm.material.side = THREE.DoubleSide;
      hm.castShadow = true;
      add(threadGeo(Array.from({ length: 27 }, (_, i) => { const x = -w2 + (2 * w2 * i) / 26; const P = hood(x); return V3(x, P[1][1] + 0.0012, 0.05); }), V3(0, 1, 0)), mat.stitch, 0, 0, 0, bin);
    }

    /* ── centre screen and console ── */
    const scr = new THREE.Group();
    scr.position.set(-0.02, dashTop + 0.068, rearZ + 0.05);
    faceEye(scr);
    scr.rotation.y *= 0.55;
    root.add(scr);
    add(extrude(roundRect(0.27, 0.156, 0.012), 0.008, 0.003), mat.gloss, 0, 0, -0.008, scr);
    add(new THREE.PlaneGeometry(0.256, 0.142), new THREE.MeshBasicMaterial({ map: centreScreen(), color: 0xb8b8b8 }), 0, 0, 0.0005, scr);

    const conY = dashTop - 0.2;
    const conFront = rearZ + 0.02;
    const conBack = eyeZ - 0.15;
    const con = (x) => {
      const f = Math.abs(x) / 0.13;
      const drop = f > 0.82 ? 0.3 * ((f - 0.82) / 0.18) : 0.008 * f;
      return [[conFront, conY + 0.03 - drop], [conFront - 0.12, conY - drop], [conBack, conY - 0.07 - drop]];
    };
    add(sweep(con, -0.13, 0.13, 26, V3(0, 1, 0)), mat.leather);
    const slope = (z) => (z > conFront - 0.12 ? conY + 0.03 * ((z - conFront + 0.12) / 0.12) : conY - 0.07 * ((conFront - 0.12 - z) / Math.max(0.01, conFront - 0.12 - conBack)));
    const plateZ0 = conFront - 0.02;
    const top = (z) => slope(z) + 0.004;
    {
      const P = [];
      for (let i = 0; i <= 10; i++) { const z = plateZ0 - i * 0.036; P.push([z, top(z)]); }
      add(sweep(() => P, -0.085, 0.085, 2, V3(0, 1, 0)), mat.carbon);
      for (const s of [1, -1]) add(threadGeo(P.map(([z, y]) => V3(s * 0.099, y + 0.0, z)), V3(0, 1, 0)), mat.stitch);
    }
    // toggle switches with guards, a drive selector and a rotary controller
    for (let i = 0; i < 5; i++) {
      const x = -0.06 + i * 0.03;
      const z = conFront - 0.05;
      const t = add(new THREE.CapsuleGeometry(0.0035, 0.014, 4, 8), mat.metal, x, top(z) + 0.012, z);
      t.rotation.x = i % 2 ? 0.5 : -0.5;
      for (const s of [1, -1]) add(box(0.002, 0.018, 0.018, 0.001, 1), mat.darkMetal, x + s * 0.0125, top(z) + 0.008, z);
    }
    {
      const z = conFront - 0.17;
      const lever = add(extrude(roundRect(0.036, 0.075, 0.014), 0.03, 0.008, 4), mat.leather, 0, top(z) + 0.04, z);
      lever.rotation.x = 0.35;
      add(box(0.05, 0.006, 0.07, 0.003), mat.metal, 0, top(z) + 0.002, z);
      const knob = add(new THREE.CylinderGeometry(0.022, 0.024, 0.02, 32), mat.metal, 0, top(z - 0.12) + 0.01, z - 0.12);
      knob.rotation.x = -0.1;
      add(new THREE.CylinderGeometry(0.0175, 0.0175, 0.0215, 28), mat.gloss, 0, top(z - 0.12) + 0.011, z - 0.12);
    }

    /* ── doors: sill trim, armrest, pull and speaker ── */
    for (const s of [1, -1]) {
      const zs = Array.from({ length: 15 }, (_, i) => (S.hz1 - 0.06) + (Math.max(S.hz0 + 0.1, eyeZ - 0.35) - (S.hz1 - 0.06)) * (i / 14));
      const rail = (off, dy) => zs.map((z) => V3(s * (half(z) + off), topAt(half(z), z) + dy, z));
      const strip = (A, B, m2, hint) => {
        const pos = [];
        const uv = [];
        const idx = [];
        A.forEach((a, i) => {
          pos.push(a.x, a.y, a.z, B[i].x, B[i].y, B[i].z);
          uv.push(a.z, 0, a.z, 0.1);
          if (i) { const o = (i - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
        });
        return add(surfGeo(pos, uv, idx, hint), m2);
      };
      const inX = V3(-s, 0.2, 0);
      strip(rail(0.03, 0.0), rail(-0.035, -0.004), mat.leather, V3(0, 1, 0));
      strip(rail(-0.035, -0.004), rail(-0.055, -0.05), mat.leather, inX);
      strip(rail(-0.055, -0.05), rail(-0.06, -0.078), mat.carbon, inX);
      strip(rail(-0.06, -0.078), rail(-0.07, -0.26), mat.suede, inX);
      const th = rail(-0.0365, -0.004).map((p) => p.clone().add(V3(0, 0.0005, 0)));
      add(threadGeo(th, V3(-s * 0.4, 1, 0)), mat.stitch);
      const az = eyeZ + 0.22;
      const ay = topAt(half(az), az) - 0.17;
      add(box(0.075, 0.04, 0.34, 0.018), mat.leather, s * (half(az) - 0.095), ay, az);
      const pull = add(new THREE.CapsuleGeometry(0.008, 0.11, 6, 12), mat.metal, s * (half(az) - 0.085), ay + 0.065, az + 0.12);
      pull.rotation.x = Math.PI / 2 - 0.2;
      const sp = add(new THREE.CylinderGeometry(0.055, 0.055, 0.008, 28), ctx.m.grille, s * (half(cowlZ - 0.25) - 0.075), topAt(half(cowlZ - 0.25), cowlZ - 0.25) - 0.17, cowlZ - 0.3);
      sp.rotation.z = Math.PI / 2;
      // sun visor
      const vz = S.zTop - 0.04;
      const visor = add(box(0.25, 0.009, 0.06, 0.004), mat.suede, s * C.xr(vz) * 0.54, C.yt(vz - 0.045) - 0.014 - 0.08 * C.xr(vz) ** 2, vz - 0.07);
      visor.rotation.x = -0.04;
      visor.rotation.z = s * -0.05;
    }

    /* ── seats ── */
    for (const s of [1, -1]) {
      const x = s * driverX;
      const base = Math.max(0.3, dashTop - 0.5);
      const h = C.yt(eyeZ - 0.2) - 0.2 - base;
      const zb = eyeZ - 0.26;
      const back = add(box(0.38, h, 0.11, 0.05), mat.suede, x, base + h / 2, zb);
      back.rotation.x = -0.2;
      for (const b of [1, -1]) {
        const wing = add(box(0.075, h * 0.72, 0.2, 0.034), mat.leather, x + b * 0.2, base + h * 0.42, zb + 0.07);
        wing.rotation.x = -0.2;
      }
      add(box(0.4, 0.12, 0.5, 0.05), mat.suede, x, base - 0.04, zb + 0.32);
      for (const b of [1, -1]) add(box(0.07, 0.14, 0.44, 0.03), mat.leather, x + b * 0.2, base - 0.01, zb + 0.3);
    }

    /* ── rear-view mirror at the top of the screen ── */
    {
      const mz = S.zTop + 0.05;
      const my = C.yt(mz) - 0.085;
      const g = new THREE.Group();
      g.position.set(0, my, mz);
      faceEye(g);
      root.add(g);
      add(extrude(roundRect(0.232, 0.062, 0.02), 0.014, 0.004), mat.gloss, 0, 0, -0.012, g);
      const mm = new THREE.MeshStandardMaterial({ color: 0x9aa7b2, roughness: 0.03, metalness: 1, envMapIntensity: 1 });
      const pg = new THREE.ShapeGeometry(roundRect(0.224, 0.054, 0.016), 8);
      const uv = pg.attributes.uv;
      const pp = pg.attributes.position;
      // flipped left to right, like a real mirror
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 - pp.getX(i) / 0.224, 0.5 + pp.getY(i) / 0.054);
      const face = add(pg, mm, 0, 0, 0.0005, g);
      rod(V3(0, my + 0.03, mz + 0.015), V3(0, my + 0.09, mz + 0.03), 0.006, 0.008, mat.plastic);
      mirror = { faces: [face, ...liveDoorMirrors(ctx)], eye: V3(0, C.yt(eyeZ) - 0.1, S.cabFrom - 0.1) };
    }

    wheel = makeWheel(driverX, dashTop - 0.034, rearZ - 0.17, 0.4, 0.176);
  }

  let dashGlow = false;
  const glow = new THREE.Color();
  const tint = new THREE.Color(0.16, 0.18, 0.21);

  return {
    root,
    eye,
    mirror: mirror && mirrorView(ctx, mirror),
    update({ steer = 0, kmh = 0, gear = 'N', rpm = 0, damage = 0, lights = false, pit = false, night = false } = {}) {
      if (night !== dashGlow) {
        // after dark the instruments light the cabin a little
        dashGlow = night;
        for (const m of Object.values(mat)) {
          if (!m.isMeshStandardMaterial || m.transparent || m === mat.carbon || m === mat.metal) continue;
          m.userData.day ??= m.emissive.clone();
          m.emissive.copy(m.userData.day);
          if (night) m.emissive.add(glow.copy(m.color).multiply(tint));
        }
      }
      if (wheel) wheel.rotation.z = steer * 1.45;
      cluster.draw({ kmh, gear, rpm, damage, lights, pit });
      const lit = Math.round(rpm * leds.length);
      for (let i = 0; i < leds.length; i++) leds[i].material.opacity = i < lit ? 1 : 0.16;
    },
  };
}
