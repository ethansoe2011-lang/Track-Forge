import * as THREE from 'three';
import { engineOf } from './engines.js';
import { createCar, CAR_BODIES, RIM_STYLES, WING_STYLES, LIVERIES } from './car.js';

/* Garage: pick a body, paint and parts, and look at the car on a turntable.
   It has its own small renderer, made when the garage opens and freed on close. */

const KEY = 'tf-garage';

export const GARAGE_PAINTS = [
  ['#ff5a1f', 'Forge orange'],
  ['#e9e6df', 'Pearl white'],
  ['#1b3fa8', 'Midnight blue'],
  ['#b3121c', 'Race red'],
  ['#33363b', 'Nardo grey'],
  ['#0f6b46', 'British green'],
  ['#f2c230', 'Giallo yellow'],
  ['#6b2fb3', 'Violet'],
  ['#1fa3b8', 'Lagoon'],
  ['#0d0f12', 'Gloss black'],
];

const DEFAULTS = { body: 'gt', paint: '#ff5a1f', rim: 'silver', wing: 'stock', livery: 'none', accent: '#f2f3f5', number: '38' };
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const has = (list, id) => list.some((x) => x.id === id);

export function loadCarConfig() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* noop */ }
  const cfg = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!has(CAR_BODIES, cfg.body)) cfg.body = DEFAULTS.body;
  if (!has(RIM_STYLES, cfg.rim)) cfg.rim = DEFAULTS.rim;
  if (!has(WING_STYLES, cfg.wing)) cfg.wing = DEFAULTS.wing;
  if (!has(LIVERIES, cfg.livery)) cfg.livery = DEFAULTS.livery;
  if (!isHex(cfg.paint)) cfg.paint = DEFAULTS.paint;
  if (!isHex(cfg.accent)) cfg.accent = DEFAULTS.accent;
  cfg.number = String(cfg.number ?? '').replace(/[^0-9]/g, '').slice(0, 2) || DEFAULTS.number;
  return cfg;
}

export function saveCarConfig(cfg) {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* noop */ }
}

export function bodySpec(id) {
  return (CAR_BODIES.find((b) => b.id === id) || CAR_BODIES[0]).spec || {};
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    }
  });
}

/* Light panels that show up as long clean highlights in the paint. */
function studioLights() {
  const env = new THREE.Scene();
  env.background = new THREE.Color('#3a3f45');
  const panel = (w, h, x, y, z, power) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(5, 15, 0, 9, 0, 7.5);
  panel(11, 2, 9, 5, 4, 5);
  panel(11, 2, -9, 5, 4, 4);
  panel(12, 2.4, 0, 4.5, -11, 4.5);
  panel(1.2, 7, 7, 3, -8, 5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: '#4a4d50' }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1;
  env.add(floor);
  return env;
}

export function createGarage({ onChange = () => {}, onClose = () => {}, onDraw = () => {}, onListen = () => {} } = {}) {
  const $ = (id) => document.getElementById(id);
  const root = $('garage');
  const canvas = $('garageView');
  const nameEl = $('garageName');
  const tagEl = $('garageTag');
  const statsEl = $('garageStats');
  const bodyList = $('bodyList');
  const paintsEl = $('garagePaints');
  const rimSeg = $('rimSeg');
  const wingSeg = $('wingSeg');
  const liverySeg = $('liverySeg');
  const accentEl = $('accentPicker');
  const numberEl = $('carNumber');

  let cfg = loadCarConfig();
  let view = null;

  /* ── Panel ────────────────────────────────────────────── */

  function segButtons(el, list, key) {
    el.innerHTML = '';
    for (const item of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = item.name;
      b.dataset.id = item.id;
      b.addEventListener('click', () => set({ [key]: item.id }));
      el.appendChild(b);
    }
  }

  function buildPanel() {
    bodyList.innerHTML = '';
    for (const body of CAR_BODIES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'body-card';
      b.dataset.id = body.id;
      const title = document.createElement('b');
      title.textContent = body.name;
      const line = document.createElement('i');
      line.textContent = body.tagline || '';
      b.append(title, line);
      b.addEventListener('click', () => {
        set({ body: body.id });
        onListen(body.id);
      });
      bodyList.appendChild(b);
    }

    paintsEl.innerHTML = '';
    for (const [hex, label] of GARAGE_PAINTS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.setProperty('--c', hex);
      b.dataset.color = hex;
      b.setAttribute('aria-label', label);
      b.title = label;
      b.addEventListener('click', () => set({ paint: hex }));
      paintsEl.appendChild(b);
    }
    const pick = document.createElement('label');
    pick.className = 'swatch swatch-custom';
    pick.title = 'Custom colour';
    const input = document.createElement('input');
    input.type = 'color';
    input.id = 'paintPicker';
    input.addEventListener('input', () => set({ paint: input.value }, true));
    pick.appendChild(input);
    paintsEl.appendChild(pick);

    segButtons(rimSeg, RIM_STYLES, 'rim');
    segButtons(wingSeg, WING_STYLES, 'wing');
    segButtons(liverySeg, LIVERIES, 'livery');
  }

  function refreshPanel() {
    const body = CAR_BODIES.find((b) => b.id === cfg.body) || CAR_BODIES[0];
    nameEl.textContent = body.name;
    tagEl.textContent = `${body.tagline}. ${engineOf(body.id).name}.`;
    bodyList.querySelectorAll('.body-card').forEach((b) => b.classList.toggle('is-active', b.dataset.id === cfg.body));
    paintsEl.querySelectorAll('button.swatch').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.color.toLowerCase() === cfg.paint.toLowerCase());
    });
    const custom = !GARAGE_PAINTS.some(([hex]) => hex.toLowerCase() === cfg.paint.toLowerCase());
    const pick = paintsEl.querySelector('.swatch-custom');
    pick.classList.toggle('is-active', custom);
    pick.style.setProperty('--c', custom ? cfg.paint : 'transparent');
    pick.querySelector('input').value = cfg.paint;
    rimSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.id === cfg.rim));
    wingSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.id === cfg.wing));
    liverySeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.id === cfg.livery));
    accentEl.value = cfg.accent;
    numberEl.value = cfg.number;

    const spec = body.spec || {};
    const bar = (label, v) => {
      // the multipliers sit near 1: show 0.9 as a short bar and 1.1 as a full one
      const pct = Math.round(Math.min(1, Math.max(0.08, (v - 0.88) / 0.22)) * 100);
      return `<div class="stat-bar"><span>${label}</span><i><em style="width:${pct}%"></em></i><b>${Math.round(v * 100)}</b></div>`;
    };
    statsEl.innerHTML = bar('Power', spec.power || 1) + bar('Top speed', spec.topSpeed || 1) + bar('Grip', spec.grip || 1);
  }

  /* Apply a change; paint-only changes recolour the car in place instead of rebuilding it. */
  function set(patch, paintOnly = false) {
    cfg = { ...cfg, ...patch };
    saveCarConfig(cfg);
    refreshPanel();
    if (view) {
      if (paintOnly || (Object.keys(patch).length === 1 && 'paint' in patch)) view.car.setPaint(cfg.paint);
      else view.rebuild();
    }
    onChange(cfg);
  }

  accentEl.addEventListener('change', () => set({ accent: accentEl.value }));
  numberEl.addEventListener('change', () => {
    const n = numberEl.value.replace(/[^0-9]/g, '').slice(0, 2) || '1';
    set({ number: n });
  });
  $('btnGarageBack').addEventListener('click', () => close());
  $('btnGarageDraw').addEventListener('click', () => {
    close(false);
    onDraw();
  });

  /* ── Studio view ──────────────────────────────────────── */

  function makeView() {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = studioLights();
    const envTex = pmrem.fromScene(envScene, 0.015).texture;
    disposeTree(envScene);
    scene.environment = envTex;
    scene.environmentIntensity = 0.95;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

    // a photo studio: one floor that curves up into the back wall
    const room = new THREE.Mesh(
      new THREE.LatheGeometry([
        new THREE.Vector2(0, 0), new THREE.Vector2(9, 0), new THREE.Vector2(11, 0.15), new THREE.Vector2(12.6, 0.8),
        new THREE.Vector2(13.6, 2), new THREE.Vector2(14, 3.6), new THREE.Vector2(14, 12),
      ], 72),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader: `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          varying vec3 vP;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          void main() {
            float r = length(vP.xz);
            // the overhead panel lights the middle of the floor; the wall falls away to dark
            float pool = exp(-r * r / 52.0);
            float wall = smoothstep(9.0, 13.5, r);
            vec3 c = mix(vec3(0.05, 0.053, 0.057), vec3(0.34, 0.345, 0.35), pool);
            c = mix(c, vec3(0.085, 0.09, 0.096) * mix(1.5, 0.45, clamp(vP.y / 7.0, 0.0, 1.0)), wall);
            // the grain stops the gradient from showing steps
            c += (hash(gl_FragCoord.xy) - 0.5) * 0.006;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    scene.add(room);
    const shade = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.ShadowMaterial({ opacity: 0.5 }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = 0.004;
    shade.receiveShadow = true;
    scene.add(shade);
    // soft dark patch where the body blocks the light from every side
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(3.1, 6),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vUv;
          void main() {
            vec2 q = abs(vUv - 0.5) * vec2(3.1, 6.0);
            vec2 d = max(q - vec2(0.55, 1.75), 0.0);
            gl_FragColor = vec4(0.0, 0.0, 0.0, 0.82 * (1.0 - smoothstep(0.0, 0.95, length(d))));
          }`,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.006;

    const key = new THREE.DirectionalLight('#ffffff', 1.5);
    key.position.set(2.5, 9, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.radius = 5;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
    scene.add(key);

    const turn = new THREE.Group();
    turn.add(contact);
    scene.add(turn);

    const state = { yaw: -0.65, spin: 0.12, drag: null, car: null, raf: 0, last: performance.now() };

    function rebuild() {
      if (state.car) {
        turn.remove(state.car.group);
        disposeTree(state.car.group);
      }
      const car = createCar(cfg.paint, cfg);
      car.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      turn.add(car.group);
      state.car = car;
      api.car = car;
    }

    function resize() {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // keep the car clear of the side panel on wide screens: aim to the right of it
      const wide = w > 900 || h <= 500;
      // a narrow picture needs a wider lens to show the whole car
      const widen = wide ? 1 : Math.max(1, 1.15 / camera.aspect);
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(32 / 2)) * widen));
      camera.position.set(6.6, 1.75, 6.3);
      camera.lookAt(0, 0.62, 0);
      if (wide) camera.setViewOffset(w, h, (336 - w * 0.06) / 2, -h * 0.05, w, h);
      else camera.setViewOffset(w, h, 0, h * 0.2, w, h);
      camera.updateProjectionMatrix();
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - state.last) / 1000);
      state.last = now;
      if (!state.drag) state.yaw += state.spin * dt;
      turn.rotation.y = state.yaw;
      if (state.car) state.car.update(dt, 0, Math.sin(now / 1400) * 0.25);
      renderer.render(scene, camera);
      state.raf = requestAnimationFrame(frame);
    }

    const onDown = (e) => {
      state.drag = { x: e.clientX, yaw: state.yaw };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e) => {
      if (!state.drag) return;
      state.yaw = state.drag.yaw + (e.clientX - state.drag.x) * 0.009;
    };
    const onUp = (e) => {
      state.drag = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', resize);

    const api = {
      car: null,
      rebuild,
      dispose() {
        cancelAnimationFrame(state.raf);
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        window.removeEventListener('resize', resize);
        disposeTree(scene);
        envTex.dispose();
        pmrem.dispose();
        renderer.dispose();
      },
    };

    rebuild();
    resize();
    state.raf = requestAnimationFrame(frame);
    return api;
  }

  buildPanel();

  function open() {
    cfg = loadCarConfig();
    root.hidden = false;
    refreshPanel();
    if (!view) view = makeView();
  }

  function close(notify = true) {
    root.hidden = true;
    if (view) {
      view.dispose();
      view = null;
    }
    if (notify) onClose();
  }

  return {
    open,
    close,
    get isOpen() { return !root.hidden; },
    get config() { return cfg; },
  };
}
