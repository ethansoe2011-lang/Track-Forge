import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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

export function createGarage({ onChange = () => {}, onClose = () => {}, onDraw = () => {} } = {}) {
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
      b.addEventListener('click', () => set({ body: body.id }));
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
    tagEl.textContent = body.tagline || '';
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
    statsEl.innerHTML = bar('POWER', spec.power || 1) + bar('TOP SPEED', spec.topSpeed || 1) + bar('GRIP', spec.grip || 1);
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
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b0d10');
    scene.fog = new THREE.Fog('#0b0d10', 14, 34);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);

    // floor with a soft spotlight pool and a turntable ring
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      new THREE.MeshStandardMaterial({ color: '#15181c', roughness: 0.42, metalness: 0.35 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.5, 0.08, 72),
      new THREE.MeshStandardMaterial({ color: '#1d2126', roughness: 0.3, metalness: 0.6 }),
    );
    table.position.y = 0.04;
    table.receiveShadow = true;
    scene.add(table);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.48, 0.025, 8, 96),
      new THREE.MeshStandardMaterial({ color: '#ff5a1f', emissive: '#ff5a1f', emissiveIntensity: 2.2 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.085;
    scene.add(ring);

    // overhead light strips, like a studio ceiling
    const stripMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.6 });
    for (const x of [-1.6, 0, 1.6]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 6), stripMat);
      strip.position.set(x, 6.2, 0);
      scene.add(strip);
    }

    scene.add(new THREE.HemisphereLight('#cfd8e6', '#1a1c20', 0.55));
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    key.shadow.bias = -0.0004;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#ffb27a', 1.1);
    rim.position.set(-5, 3, -6);
    scene.add(rim);

    const turn = new THREE.Group();
    turn.position.y = 0.08;
    scene.add(turn);

    const state = { yaw: -0.65, spin: 0.18, drag: null, car: null, raf: 0, last: performance.now() };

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
      const wide = w > 900;
      camera.position.set(7.4, 2.5, 7.0);
      camera.lookAt(wide ? 1.25 : 0, 0.5, wide ? -1.3 : 0);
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
