import * as THREE from 'three';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './style.css';
import { createStage } from './scene.js';
import { createTrack, JUMP_LENGTH, BOOST_LENGTH, HILL_HEIGHTS, elevationAtLap } from './track.js';
import { createCar, CAR_BODIES } from './car.js';
import { audio } from './audio.js';
import { community, savedDriverName, saveDriverName } from './community.js';
import { createCommunityPanel } from './communityPanel.js';
import { linkTo, linked, setAddress } from './links.js';
import { Predictor } from './predict.js';
import { createShowcase } from './showcase.js';
import { createGarage, loadCarConfig, saveCarConfig, bodySpec } from './garage.js';
import { FinishShot, autopilot, bendSpeed, holdRoad, shotLead } from './finish.js';
import { gearAt, revsAt } from './engines.js';
import { CarPhysics, DAMAGE_ZONES } from './physics.js';
import { RivalField, DIFFICULTY } from './rivals.js';
import { PartyManager, loadPeer } from './party.js';

const $ = (id) => document.getElementById(id);

const stage = createStage();
const showcase = createShowcase(stage, $('homeCover'));

const menuEl = $('menu');
const board = $('board');
const boardCtx = board.getContext('2d');
const tipEl = $('boardTip');
const btnDrive = $('btnDrive');
const btnRandom = $('btnRandom');
const btnClear = $('btnClear');
const hud = $('hud');
const resultsEl = $('results');
const lapNoEl = $('lapNo');
const lapTimeEl = $('lapTime');
const bestTimeEl = $('bestTime');
const lastTimeEl = $('lastTime');
const speedEl = $('speed');
const gearEl = $('gear');
const toastEl = $('toast');
const offTrackEl = $('offTrack');
const minimap = $('minimap');
const mapCtx = minimap.getContext('2d');
const gauge = $('gauge');
const gaugeCtx = gauge.getContext('2d');
const posEl = $('pos');
const homeEl = $('home');
const homeTitleEl = $('homeTitle');
const homeCoverEl = $('homeCover');
const homeCarEl = $('homeCar');
const settingsEl = $('settings');
const qualitySeg = $('qualitySeg');
const qualityHint = $('qualityHint');
const btnResume = $('btnResume');
const btnRestart = $('btnRestart');
const homeMenuEl = $('homeMenu');
const envSeg = $('envSeg');
const envHint = $('envHint');
const aiSeg = $('aiSeg');
const aiHint = $('aiHint');
const diffSeg = $('diffSeg');
const diffHint = $('diffHint');
const lockHint = $('lockHint');
const toolbarEl = $('toolbar');
const itemCountEl = $('itemCount');
const btnClearItems = $('btnClearItems');
const hillSizeSeg = $('hillSizeSeg');
const profileCanvas = $('profile');
const profileCtx = profileCanvas.getContext('2d');
const profileHint = $('profileHint');
const btnPost = $('btnPost');
const sectorEls = [...document.querySelectorAll('#sectors .sector')];
const sectorFlashEl = $('sectorFlash');
const lookBackEl = $('lookBack');
const resCommunityEl = $('resCommunity');
const soundSeg = $('soundSeg');
const fpsSeg = $('fpsSeg');
const finishSeg = $('finishSeg');
const fpsCounter = $('fpsCounter');
const fpsValueEl = $('fpsValue');
const volumeEl = $('volume');
const volumeValEl = $('volumeVal');
const mixEls = [...document.querySelectorAll('[data-mix]')]; // engine, effects, music
const scenerySeg = $('scenerySeg');
const sceneryHint = $('sceneryHint');
const lapStepper = $('lapStepper');
const lapCountEl = $('lapCount');
const lapsHint = $('lapsHint');
const lapTotalEl = $('lapTotal');
const finishCardEl = $('finishCard');
const partyTagEl = $('partyTag');
const partyPanel = $('partyPanel');
const authView = $('authView');
const authTabs = $('authTabs');
const authForm = $('authForm');
const authNameRow = $('authNameRow');
const authNameEl = $('authName');
const authEmailEl = $('authEmail');
const authPassEl = $('authPass');
const authMsgEl = $('authMsg');
const btnAuthSubmit = $('btnAuthSubmit');
const lobbyView = $('lobbyView');
const profileDot = $('profileDot');
const lobbyNameEl = $('lobbyName');
const lobbyEmailEl = $('lobbyEmail');
const partyHomeEl = $('partyHome');
const partyRoomEl = $('partyRoom');
const partyHomeMsgEl = $('partyHomeMsg');
const roomCodeEl = $('roomCode');
const roomStatusEl = $('roomStatus');
const roomHintEl = $('roomHint');
const memberCountEl = $('memberCount');
const partyMembersEl = $('partyMembers');
const partyCodeInput = $('partyCodeInput');
const btnCreateParty = $('btnCreateParty');
const btnJoinParty = $('btnJoinParty');
const partyHudEl = $('partyHud');
const camModeEl = $('camMode');
const lightsBtn = $('btnLights');
const damageSeg = $('damageSeg');
const damageHint = $('damageHint');
const damagePctEl = $('damagePct');
const pitStatusEl = $('pitStatus');
const damageReportEl = $('damageReport');

const UP = new THREE.Vector3(0, 1, 0);
const DEFAULT_LAPS = 3;
const MAX_LAPS = 20;
const REV_W = 264;
const REV_H = 12;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ── Board state ─────────────────────────────────────────── */

let W = window.innerWidth;
let H = window.innerHeight;
let draft = [];
let drawing = false;
let shapePx = null;
let shapeMeta = null;
let worldPts = null;
let previewPx = null;
// jump ramps placed on the board, as lap fractions of each ramp's centre
let jumpsU = [];
// hill crests { u, h } and boost pad centres, also as lap fractions
let hills = [];
let boostsU = [];
let hillSize = 'medium';
let tool = 'draw';
let hoverPx = null;
const MAX_JUMPS = 8;
const JUMP_GAP = 55;        // metres between jump centres
const JUMP_START_CLEAR = 70; // metres after the start line kept free for the grid
const MAX_HILLS = 6;
const HILL_GAP = 90;
const MAX_BOOSTS = 8;
const BOOST_GAP = 30;
let carConfig = loadCarConfig();
let paint = carConfig.paint;
const CAR_CIRCLES = [-1.3, 0, 1.3];
const CAR_GAP = 2.0;
// the community track being raced, if any: { id, name }
let raceSource = null;
let cameraMode = 'chase';
let headlights = false;
try { headlights = localStorage.getItem('apex-headlights') === 'on'; } catch { /* noop */ }
let authMode = 'login';
const remoteCars = new Map();

const party = new PartyManager({
  onAuth: () => {
    if (party.session) party.setPaint(paint);
    updateAuthUI();
  },
  onMembers: (list) => {
    updatePartyUI();
    syncRemoteCars(list.map((m) => m.id));
  },
  onParty: () => {
    updatePartyUI();
    refreshBoardState();
    // the leader is gone, so the pause is now this driver's own
    if (race.mode === 'paused' && race.held && !party.inParty()) {
      race.held = false;
      showPauseMenu();
    }
  },
  onState: (state) => handlePartyState(state),
  onSettings: (settings) => handlePartySettings(settings),
  onRestart: () => handlePartyRestart(),
  onPause: (on) => handlePartyPause(on),
  onStart: (payload) => handlePartyStart(payload),
  onError: (message) => {
    setPartyMessage(message);
    showToast(message, true, 2200);
  },
});

const race = {
  mode: 'menu',
  track: null,
  car: null,
  phys: null,
  countdown: 0,
  stage: -1,
  distance: 0,
  lastS: 0,
  lap: 1,
  lapClock: 0,
  best: Infinity,
  lapTimes: [],
  total: 0,
  resumeMode: 'race',
  progress: 0,
  rivals: null,
  map: null,
  toastTimer: 0,
  // sectors: the lap is split into thirds by distance
  sector: 0,
  sectorStart: 0,
  curSectors: [null, null, null],
  curColors: [null, null, null],
  lapSectors: [],
  bestSectors: [Infinity, Infinity, Infinity],
  trackKey: '',
  topSpeed: 0,
  lookBack: false,
  gear: 0,
};

/* ── Graphics settings ───────────────────────────────────── */

const QUALITY_NOTES = {
  low: 'Fastest. No shadows, no glow, lower resolution.',
  medium: 'Shadows on, no glow, normal resolution.',
  high: 'Best look. Shadows, glow and high resolution.',
};

const ENV_NOTES = {
  sunny: 'Clear blue sky, bright sun and dry grip.',
  cloudy: 'Grey sky with soft light and no hard shadows.',
  rainy: 'Rain, grey sky and a wet, shiny track.',
  snowy: 'Falling snow, white ground and a cold sky.',
  sunset: 'Low orange sun, long shadows and warm light.',
  evening: 'Night sky, stars and glowing track floodlights.',
};

const AI_NOTES = {
  on: 'Four rival cars race with you.',
  off: 'No rival cars. Drive alone or with your party.',
};

const SCENERY_NOTES = {
  normal: 'Grass, trees and one grandstand.',
  daytona: 'Towering multi-tier stands and catchfences around the whole circuit.',
  mountain: 'Cliffside granite wall, stone parapet and deep alpine valley.',
  forest: 'Damp road under tall trees, with light shafts, a stream and wooden rails.',
};

const DAMAGE_NOTES = {
  on: 'Crashes damage your car, cut its power and show on the body. Stop in the pit stop box to repair.',
  off: 'No crash damage and no body damage. Cars still bump each other.',
};

// a phone starts on Medium; the player can still choose High
const coarse = window.matchMedia('(pointer: coarse)');
const DEFAULT_QUALITY = coarse.matches ? 'medium' : 'high';
let quality = DEFAULT_QUALITY;
let environment = 'sunny';
let scenery = 'normal';
let aiEnabled = true;
let difficulty = 'normal';
let collisionDamage = true;
let laps = DEFAULT_LAPS;
try {
  laps = Number(localStorage.getItem('tf-laps')) || DEFAULT_LAPS;
  quality = localStorage.getItem('apex-quality') || DEFAULT_QUALITY;
  environment = localStorage.getItem('apex-environment') || 'sunny';
  scenery = localStorage.getItem('apex-scenery') || 'normal';
  aiEnabled = localStorage.getItem('apex-ai') !== 'off';
  difficulty = localStorage.getItem('apex-difficulty') || 'normal';
  collisionDamage = localStorage.getItem('apex-collision-damage') !== 'off';
} catch { /* noop */ }
if (!DIFFICULTY[difficulty]) difficulty = 'normal';
if (!QUALITY_NOTES[quality]) quality = DEFAULT_QUALITY;
if (!ENV_NOTES[environment]) environment = 'sunny';
if (!SCENERY_NOTES[scenery]) scenery = 'normal';

const isNightEnv = (name) => name === 'evening' || name === 'rainy' || name === 'snowy';

function applyQuality(name) {
  quality = stage.setQuality(name);
  if (race.track) race.track.setQuality(quality);
  getReadyAhead();
  try { localStorage.setItem('apex-quality', quality); } catch { /* noop */ }
  qualitySeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.q === quality);
  });
  qualityHint.textContent = QUALITY_NOTES[quality];
}

function applyAI(on, local = true) {
  aiEnabled = !!on;
  if (local) try { localStorage.setItem('apex-ai', aiEnabled ? 'on' : 'off'); } catch { /* noop */ }
  aiSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.ai === 'on') === aiEnabled);
  });
  const midRace = race.track && race.mode === 'paused';
  aiHint.textContent = AI_NOTES[aiEnabled ? 'on' : 'off'] + (midRace ? ' Takes effect on the next race.' : '');
  if (local) broadcastPartySettings();
}

const DIFF_NOTES = {
  easy: 'Rivals corner slower and have a lower top speed.',
  normal: 'Rivals corner a little slower than you.',
  hard: 'Rivals corner harder and reach a higher top speed.',
};

function applyDifficulty(name, local = true) {
  difficulty = DIFFICULTY[name] ? name : 'normal';
  if (local) try { localStorage.setItem('apex-difficulty', difficulty); } catch { /* noop */ }
  diffSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.diff === difficulty);
  });
  diffHint.textContent = DIFF_NOTES[difficulty];
  // takes effect at once, also mid-race
  if (race.rivals) race.rivals.setDifficulty(difficulty);
  if (local) broadcastPartySettings();
}

let soundOn = true;
let volume = 0.8;
try {
  soundOn = localStorage.getItem('tf-sound') !== 'off';
  const v = parseFloat(localStorage.getItem('tf-volume'));
  if (Number.isFinite(v)) volume = clamp(v, 0, 1);
} catch { /* noop */ }
const mix = { engine: 1, effects: 1, music: 1 };
for (const kind of Object.keys(mix)) {
  try {
    const v = parseFloat(localStorage.getItem(`tf-volume-${kind}`));
    if (Number.isFinite(v)) mix[kind] = clamp(v, 0, 1);
  } catch { /* noop */ }
}

/* Frames per second in the race display. Counted over half a second, so the number is easy to read. */
const fps = { on: false, frames: 0, since: 0, last: 0 };
try { fps.on = localStorage.getItem('tf-fps') === 'on'; } catch { /* noop */ }

/* The finish in slow motion. */
let finishShot = true;
try { finishShot = localStorage.getItem('tf-finish') !== 'off'; } catch { /* noop */ }

function applyFinishShot(on) {
  finishShot = !!on;
  try { localStorage.setItem('tf-finish', finishShot ? 'on' : 'off'); } catch { /* noop */ }
  finishSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.finish === 'on') === finishShot);
  });
}

function applyFps(on) {
  fps.on = !!on;
  fps.since = 0;
  try { localStorage.setItem('tf-fps', fps.on ? 'on' : 'off'); } catch { /* noop */ }
  fpsCounter.hidden = !fps.on;
  fpsSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.fps === 'on') === fps.on);
  });
}

function countFps(now) {
  // start again after a pause or a hidden tab: that time is not slow drawing
  if (!fps.since || now - fps.last > 1000) {
    fps.since = now;
    fps.frames = 0;
  } else {
    fps.frames++;
    if (now - fps.since >= 500) {
      setText(fpsValueEl, String(Math.round((fps.frames * 1000) / (now - fps.since))));
      fps.since = now;
      fps.frames = 0;
    }
  }
  fps.last = now;
}

function applySound(on, vol = volume) {
  soundOn = !!on;
  volume = clamp(vol, 0, 1);
  try {
    localStorage.setItem('tf-sound', soundOn ? 'on' : 'off');
    localStorage.setItem('tf-volume', String(volume));
  } catch { /* noop */ }
  audio.setEnabled(soundOn);
  audio.setVolume(volume);
  soundSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.sound === 'on') === soundOn);
  });
  volumeEl.value = String(Math.round(volume * 100));
  volumeValEl.textContent = String(Math.round(volume * 100));
  volumeEl.disabled = !soundOn;
  for (const el of mixEls) el.disabled = !soundOn;
}

function applyMix(kind, v) {
  mix[kind] = clamp(v, 0, 1);
  try { localStorage.setItem(`tf-volume-${kind}`, String(mix[kind])); } catch { /* noop */ }
  audio.setMix(kind, mix[kind]);
  const el = mixEls.find((e) => e.dataset.mix === kind);
  const shown = String(Math.round(mix[kind] * 100));
  el.value = shown;
  el.nextElementSibling.textContent = shown;
}

/* What the slider was set to, to hear when you let go of it. */
function playMixSample(kind) {
  if (kind === 'engine') audio.preview(carConfig.body);
  else if (kind === 'music') audio.lap('lap');
  else audio.ui('place');
}

function applyScenery(name, local = true) {
  scenery = SCENERY_NOTES[name] ? name : 'normal';
  if (local) try { localStorage.setItem('apex-scenery', scenery); } catch { /* noop */ }
  scenerySeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.scenery === scenery);
  });
  sceneryHint.textContent = SCENERY_NOTES[scenery];
  getReadyAhead();
  audio.setAmbience({ scenery, environment });
  if (local) broadcastPartySettings();
}

function applyCollisionDamage(on, local = true) {
  collisionDamage = !!on;
  if (local) try { localStorage.setItem('apex-collision-damage', collisionDamage ? 'on' : 'off'); } catch { /* noop */ }
  damageSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.damage === 'on') === collisionDamage);
  });
  damageHint.textContent = DAMAGE_NOTES[collisionDamage ? 'on' : 'off'];
  if (race.phys) {
    race.phys.setDamageEnabled(collisionDamage);
    if (!collisionDamage) race.phys.clearDamage();
  }
  if (race.rivals) {
    race.rivals.damageEnabled = collisionDamage;
    if (!collisionDamage) {
      for (const r of race.rivals.rivals) {
        r.damage = 0;
        r.car.setDamage(0);
      }
    }
  }
  if (race.car) race.car.setDamage(collisionDamage && race.phys ? race.phys.damage : 0);
  if (!collisionDamage) for (const rc of remoteCars.values()) rc.car.setDamage(0);
  if (local) broadcastPartySettings();
}

function applyEnvironment(name, local = true) {
  environment = stage.setEnvironment(name);
  if (local) try { localStorage.setItem('apex-environment', environment); } catch { /* noop */ }
  envSeg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.env === environment);
  });
  envHint.textContent = ENV_NOTES[environment];
  audio.setAmbience({ scenery, environment });
  if (race.track) race.track.setEnvironment(environment);
  const night = isNightEnv(environment);
  if (race.car) race.car.setNight(night);
  if (race.rivals) race.rivals.rivals.forEach((r) => r.car.setNight(night));
  for (const rc of remoteCars.values()) rc.car.setNight(night);
  if (local) broadcastPartySettings();
}

/* How many laps the next race has. The race in progress keeps its own number. */
function applyLaps(n, local = true) {
  laps = clamp(Math.round(Number(n)) || DEFAULT_LAPS, 1, MAX_LAPS);
  if (local) try { localStorage.setItem('tf-laps', String(laps)); } catch { /* noop */ }
  lapCountEl.textContent = String(laps);
  syncLapStepper();
  if (local) broadcastPartySettings();
}

function syncLapStepper() {
  const guest = isPartyGuest();
  lapStepper.querySelectorAll('button').forEach((b) => {
    const step = Number(b.dataset.step);
    b.disabled = guest || laps + step < 1 || laps + step > MAX_LAPS;
  });
  const km = shapeMeta && worldPts ? (shapeMeta.lapLen * laps) / 1000 : 0;
  lapsHint.textContent = km ? `Race distance: ${km.toFixed(1)} km.` : `From 1 to ${MAX_LAPS} laps.`;
}

/* Every race factor the party owner controls. */
function partySettings() {
  return { environment, scenery, aiEnabled, difficulty, collisionDamage, laps };
}

function broadcastPartySettings() {
  if (party.isHost()) party.broadcastSettings(partySettings());
}

function isPartyGuest() {
  return party.inParty() && !party.isHost();
}

function canEditTrack() {
  return !isPartyGuest();
}

/* Party guests can drive and pick their own paint, but only the owner changes the track and race factors. */
function lockTrackControls() {
  const guest = isPartyGuest();
  toolbarEl.classList.toggle('is-locked', guest);
  lockHint.hidden = !guest;
  toolbarEl.querySelectorAll('.tool, #hillSizeSeg button, #scenerySeg button, #envSeg button, #aiSeg button, #diffSeg button, #damageSeg button')
    .forEach((b) => { b.disabled = guest; });
  btnRandom.disabled = guest;
  btnClear.disabled = guest;
  syncLapStepper();
  if (guest && drawing) drawing = false;
  updateToolbar();
}

function guardTrackEdit() {
  if (canEditTrack()) return true;
  showToast('The host controls the track settings', true, 1500);
  return false;
}

/* ── Canvas sizing ───────────────────────────────────────── */

let gaugeLit = -1;
let mapLayerKey = '';
let mapClock = 0;

function fitCanvas(canvas, ctx, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  fitCanvas(board, boardCtx, W, H);
  fitCanvas(minimap, mapCtx, 260, 260);
  fitCanvas(gauge, gaugeCtx, REV_W, REV_H);
  // a new canvas size clears the picture
  gaugeLit = -1;
  mapLayerKey = '';
  mapClock = 0;
}

/* ── Board drawing ───────────────────────────────────────── */

/* The board is a site map: ground, woods and height lines from one noise field.
   It is drawn once per window size and then copied. */
let sitePlan = null;

const hashXY = (x, y) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  const top = hashXY(xi, yi) * (1 - u) + hashXY(xi + 1, yi) * u;
  const low = hashXY(xi, yi + 1) * (1 - u) + hashXY(xi + 1, yi + 1) * u;
  return top * (1 - v) + low * v;
}
const siteHeight = (x, y) => valueNoise(x / 310 + 3.1, y / 310 + 8.4) * 0.66
  + valueNoise(x / 130 + 20, y / 130) * 0.25 + valueNoise(x / 55, y / 55 + 40) * 0.09;

function makeSitePlan() {
  const c = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(W * dpr);
  c.height = Math.round(H * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = '#2f3a30';
  g.fillRect(0, 0, W, H);

  const step = 10;
  const nx = Math.ceil(W / step) + 1;
  const ny = Math.ceil(H / step) + 1;
  const f = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[j * nx + i] = siteHeight(i * step, j * step);

  // the map gets lighter as the land gets higher
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const h = clamp((f[j * nx + i] - 0.25) / 0.5, 0, 1);
      g.fillStyle = `rgba(150, 156, 112, ${(h * 0.24).toFixed(3)})`;
      g.fillRect(i * step, j * step, step, step);
    }
  }

  // woods: clumps of small round crowns in the low ground
  g.fillStyle = '#243026';
  for (let y = 0; y < H; y += 9) {
    for (let x = 0; x < W; x += 9) {
      if (valueNoise(x / 150 + 60, y / 150 + 11) * 0.8 + hashXY(x, y) * 0.2 < 0.6) continue;
      g.beginPath();
      g.arc(x + hashXY(x, y + 1) * 9, y + hashXY(x + 1, y) * 9, 3.4 + hashXY(y, x) * 3, 0, Math.PI * 2);
      g.fill();
    }
  }

  // height lines by marching squares; every fourth one is heavier
  for (let k = 0; k < 18; k++) {
    const level = 0.16 + k * 0.04;
    g.beginPath();
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = f[j * nx + i] - level;
        const b = f[j * nx + i + 1] - level;
        const cc = f[(j + 1) * nx + i + 1] - level;
        const d = f[(j + 1) * nx + i] - level;
        const pts = [];
        if (a * b < 0) pts.push([i + a / (a - b), j]);
        if (b * cc < 0) pts.push([i + 1, j + b / (b - cc)]);
        if (d * cc < 0) pts.push([i + d / (d - cc), j + 1]);
        if (a * d < 0) pts.push([i, j + a / (a - d)]);
        for (let p = 0; p + 1 < pts.length; p += 2) {
          g.moveTo(pts[p][0] * step, pts[p][1] * step);
          g.lineTo(pts[p + 1][0] * step, pts[p + 1][1] * step);
        }
      }
    }
    g.lineWidth = k % 4 === 0 ? 1.5 : 0.8;
    g.strokeStyle = k % 4 === 0 ? 'rgba(206, 188, 140, 0.34)' : 'rgba(206, 188, 140, 0.2)';
    g.stroke();
  }

  // map grid
  g.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 160.5; x < W; x += 160) { g.moveTo(x, 0); g.lineTo(x, H); }
  for (let y = 160.5; y < H; y += 160) { g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();
  return c;
}

function drawBackdrop(g) {
  if (!sitePlan || sitePlan.w !== W || sitePlan.h !== H) sitePlan = { w: W, h: H, img: makeSitePlan() };
  g.drawImage(sitePlan.img, 0, 0, W, H);
}

function strokePath(g, pts, close = true) {
  if (!pts || pts.length < 2) return;
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  if (close) g.closePath();
}

function drawBoard(time) {
  const g = boardCtx;
  drawBackdrop(g);

  if (previewPx) {
    g.lineJoin = 'round';
    g.lineCap = 'round';

    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 30;
    strokePath(g, previewPx);
    g.stroke();

    g.strokeStyle = '#e9e9e6';
    g.lineWidth = 26;
    strokePath(g, previewPx);
    g.stroke();

    g.strokeStyle = '#3b4046';
    g.lineWidth = 21;
    strokePath(g, previewPx);
    g.stroke();
    drawElevationTint(g);

    g.setLineDash([12, 12]);
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.lineWidth = 1.2;
    strokePath(g, previewPx);
    g.stroke();
    g.setLineDash([]);

    // start / finish marker
    const p0 = previewPx[0];
    const p1 = previewPx[3] || previewPx[1];
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    g.save();
    g.translate(p0.x, p0.y);
    g.rotate(ang);
    const sq = 11;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f2';
        g.fillRect(i * sq - sq, j * sq - sq * 0.5, sq, sq);
      }
    }
    g.restore();

    for (const u of jumpsU) drawJumpMarker(g, previewAt(u), false, false);
    for (const u of boostsU) drawBoostMarker(g, previewAt(u), false, false);
    for (const hl of hills) drawHillMarker(g, previewAt(hl.u), hl.h, false, false);
    if (tool !== 'draw' && hoverPx && !drawing) {
      const near = nearestOnPreview(hoverPx);
      if (near && near.d <= 24 && itemHit(hoverPx) < 0) {
        const at = previewAt(near.u);
        const isBad = !!placeProblem(tool, near.u);
        if (tool === 'jump') drawJumpMarker(g, at, true, isBad);
        else if (tool === 'boost') drawBoostMarker(g, at, true, isBad);
        else drawHillMarker(g, at, HILL_HEIGHTS[hillSize], true, isBad);
      }
    }

    // a little marker moving around the circuit
    const t = (time / 4200) % 1;
    const dot = previewPx[Math.floor(t * previewPx.length) % previewPx.length];
    g.fillStyle = '#ff5a1f';
    g.beginPath();
    g.arc(dot.x, dot.y, 5.5, 0, Math.PI * 2);
    g.fill();
  }

  if (drawing && draft.length > 1) {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = '#ff5a1f';
    g.lineWidth = 8;
    strokePath(g, draft, false);
    g.stroke();

    const s = draft[0];
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s.x, s.y, 6, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,90,31,0.9)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(s.x, s.y, 12, 0, Math.PI * 2);
    g.stroke();
  }

  if (!previewPx && !drawing) {
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = '600 30px "Barlow Condensed", Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('Draw a closed loop', W / 2, H / 2);
  }
}

/* ── Path maths ──────────────────────────────────────────── */

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function perimeter(pts) {
  let p = 0;
  for (let i = 0; i < pts.length; i++) p += dist(pts[i], pts[(i + 1) % pts.length]);
  return p;
}

function bounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function simplify(points, tol) {
  if (points.length < 3) return points.slice();
  const a = points[0];
  const b = points[points.length - 1];
  let maxD = -1;
  let idx = 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    // a stroke that ends on its first point has no chord; measure from that point instead
    const d = len < 1e-6
      ? Math.hypot(p.x - a.x, p.y - a.y)
      : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
    if (d > maxD) { maxD = d; idx = i; }
  }

  if (maxD > tol) {
    const left = simplify(points.slice(0, idx + 1), tol);
    const right = simplify(points.slice(idx), tol);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

function segmentsCross(p1, p2, p3, p4) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
}

function selfCrosses(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

function setTip(text, alert = false) {
  tipEl.textContent = text;
  tipEl.classList.toggle('is-alert', alert);
}

function validateLoop(pts) {
  if (pts.length < 8) return 'Draw a longer loop.';
  const per = perimeter(pts);
  if (per < 320) return 'That loop is too small. Draw a bigger circuit.';
  const bb = bounds(pts);
  if (Math.min(bb.w, bb.h) < 80) return 'Make the circuit wider.';
  if (selfCrosses(pts)) return 'The track crosses itself. Draw a clean loop.';
  if (sectionsTooClose(pts)) return 'Two parts of the track run too close. Leave more space between them.';
  return null;
}

function shapeToWorld(pxPoints) {
  const per = perimeter(pxPoints);
  const bb = bounds(pxPoints);
  let scale = 1400 / per; // meters per pixel
  const span = Math.max(bb.w, bb.h);
  if (span * scale > 760) scale = 760 / span;
  if (span * scale < 260) scale = 260 / span;

  const cx = bb.minX + bb.w / 2;
  const cy = bb.minY + bb.h / 2;
  const pts = pxPoints.map((p) => new THREE.Vector3((p.x - cx) * scale, 0, (p.y - cy) * scale));
  return { pts, scale, cx, cy };
}

// two parts of the lap closer than this (centre to centre) would have their walls cross
const MIN_SECTION_GAP = 24;

function sectionsTooClose(pxPoints) {
  const { pts } = shapeToWorld(pxPoints);
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  const step = 3;
  const n = Math.max(60, Math.round(curve.getLength() / step));
  const dense = curve.getSpacedPoints(n).slice(0, n);
  const skip = Math.ceil(45 / step);
  for (let i = 0; i < n; i++) {
    for (let j = i + skip; j < n; j++) {
      if (n - (j - i) < skip) continue;
      if (dense[i].distanceToSquared(dense[j]) < MIN_SECTION_GAP * MIN_SECTION_GAP) return true;
    }
  }
  return false;
}

function buildShape(pxPoints) {
  const { pts, scale, cx, cy } = shapeToWorld(pxPoints);
  worldPts = pts;

  const curve = new THREE.CatmullRomCurve3(worldPts, true, 'catmullrom', 0.5);
  const dense = curve.getSpacedPoints(300);
  previewPx = dense.map((p) => ({ x: p.x / scale + cx, y: p.z / scale + cy }));

  shapePx = pxPoints;
  shapeMeta = { scale, cx, cy, lapLen: curve.getLength() };
  jumpsU = [];
  hills = [];
  boostsU = [];
  raceSource = null;
  updateToolbar();
  btnDrive.disabled = party.inParty() && !party.isHost();
}

function clearShape() {
  shapePx = null;
  shapeMeta = null;
  worldPts = null;
  previewPx = null;
  draft = [];
  jumpsU = [];
  hills = [];
  boostsU = [];
  raceSource = null;
  setTool('draw');
  updateToolbar();
  btnDrive.disabled = true;
  setTip('Drag a loop on the map, or press Random track');
}

function finalizeDraft(byHand) {
  if (draft.length < 8) {
    setTip('Draw a longer loop.', true);
    return;
  }
  // judge the closure on the raw stroke; simplifying can leave a long closing straight
  const notClosed = byHand && dist(draft[0], draft[draft.length - 1]) > 110;
  let pts = simplify(draft, 4);
  // drop the end point when it repeats the start
  if (pts.length > 4 && dist(pts[0], pts[pts.length - 1]) < 24) pts = pts.slice(0, -1);

  const err = notClosed ? 'Close the loop near your start point.' : validateLoop(pts);
  if (err) {
    setTip(err, true);
    previewPx = null;
    btnDrive.disabled = true;
    return;
  }

  buildShape(pts);
  setTip('Circuit ready. Press Drive.');
}

function randomLoop() {
  const cx = W / 2;
  const cy = H / 2 + 10;
  const radius = Math.min(W, H) * 0.25;
  const phase = Math.random() * Math.PI * 2;
  const n = 9 + Math.floor(Math.random() * 3);
  const pts = [];

  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = radius * (0.72 + 0.24 * Math.sin(a * 2 + phase) + 0.13 * Math.sin(a * 3 + phase * 1.7));
    pts.push({
      x: cx + Math.cos(a) * r * (1.24 + Math.random() * 0.18),
      y: cy + Math.sin(a) * r * 0.8,
    });
  }

  if (selfCrosses(pts) || perimeter(pts) < 320 || sectionsTooClose(pts)) {
    randomLoop();
    return;
  }

  buildShape(pts);
  setTip('Random circuit ready. Press Drive.');
}

/* ── Board events ────────────────────────────────────────── */

board.addEventListener('pointerdown', (e) => {
  if (race.mode !== 'menu') return;
  if (!canEditTrack()) {
    setTip('Only the party owner can change the track', true);
    return;
  }
  if (tool !== 'draw' && previewPx) {
    placeOrRemove({ x: e.clientX, y: e.clientY });
    return;
  }
  drawing = true;
  jumpsU = [];
  hills = [];
  boostsU = [];
  draft = [{ x: e.clientX, y: e.clientY }];
  previewPx = null;
  updateToolbar();
  shapePx = null;
  worldPts = null;
  btnDrive.disabled = true;
  board.setPointerCapture(e.pointerId);
  setTip('Keep drawing. Close the loop near the start.', false);
});

board.addEventListener('pointermove', (e) => {
  const p = { x: e.clientX, y: e.clientY };
  hoverPx = p;
  if (!drawing) return;
  const last = draft[draft.length - 1];
  if (dist(p, last) > 3) draft.push(p);
});

const endDraw = (e) => {
  if (!drawing) return;
  drawing = false;
  try { board.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  finalizeDraft(true);
};
board.addEventListener('pointerup', endDraw);
board.addEventListener('pointercancel', endDraw);
board.addEventListener('pointerleave', () => { hoverPx = null; });

/* ── Placement tools: jumps, hills and boost pads ────────── */

const TOOL_TIPS = {
  draw: 'Circuit ready. Press Drive.',
  jump: 'Click on the track to place a jump',
  hill: 'Click on the track where the road should climb',
  boost: 'Click on the track to lay a boost pad',
};

/* On a small screen the tool panel covers the map, so it opens from a button and
   closes again when a tool is chosen. */
const smallScreen = window.matchMedia('(max-width: 720px), (max-height: 500px)');
const btnTools = $('btnTools');
let toolsOpen = false;
btnTools.addEventListener('click', () => {
  toolsOpen = !toolsOpen;
  updateToolbar();
});
smallScreen.addEventListener('change', () => updateToolbar());

function setTool(name) {
  toolsOpen = false;
  tool = ['jump', 'hill', 'boost'].includes(name) && previewPx ? name : 'draw';
  toolbarEl.querySelectorAll('.tool').forEach((b) => b.classList.toggle('is-active', b.dataset.tool === tool));
  hillSizeSeg.classList.toggle('is-dim', tool !== 'hill');
  if (race.mode === 'menu' && previewPx) setTip(TOOL_TIPS[tool]);
  updateToolbar();
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function updateToolbar() {
  const ready = !!previewPx && !drawing;
  toolbarEl.classList.toggle('is-open', ready && (toolsOpen || !smallScreen.matches));
  btnTools.hidden = !ready;
  btnTools.textContent = toolsOpen ? 'Close setup' : 'Track setup';
  if (!previewPx && tool !== 'draw') setTool('draw');
  const parts = [];
  if (jumpsU.length) parts.push(plural(jumpsU.length, 'jump'));
  if (hills.length) parts.push(plural(hills.length, 'hill'));
  if (boostsU.length) parts.push(plural(boostsU.length, 'boost'));
  itemCountEl.textContent = parts.length ? parts.join(' · ') : 'Nothing placed';
  const list = toolList(tool);
  btnClearItems.textContent = tool === 'draw' ? 'Remove all' : `Remove all ${tool === 'boost' ? 'boost pads' : `${tool}s`}`;
  const guest = isPartyGuest();
  btnClearItems.disabled = guest || (tool === 'draw' ? !parts.length : !list.length);
  btnPost.disabled = guest || !worldPts || !previewPx;
  refreshProfile();
  syncLapStepper();
}

function toolList(name) {
  if (name === 'jump') return jumpsU;
  if (name === 'hill') return hills;
  if (name === 'boost') return boostsU;
  return [];
}

const itemU = (item) => (typeof item === 'number' ? item : item.u);

/* Point and direction on the board preview at lap fraction u. */
function previewAt(u) {
  const n = previewPx.length - 1;
  const f = (((u % 1) + 1) % 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const k = f - i;
  const a = previewPx[i];
  const b = previewPx[i + 1];
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}

/* Closest point of the board preview to p, with its lap fraction. */
function nearestOnPreview(p) {
  const n = previewPx.length - 1;
  let best = null;
  for (let i = 0; i < n; i++) {
    const a = previewPx[i];
    const b = previewPx[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const len2 = abx * abx + aby * aby || 1e-6;
    const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / len2, 0, 1);
    const x = a.x + abx * t;
    const y = a.y + aby * t;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!best || d < best.d) best = { d, u: (i + t) / n, x, y };
  }
  return best;
}

/* Index of the current tool's item under p, or -1. */
const itemHit = (p) => toolList(tool).findIndex((item) => dist(p, previewAt(itemU(item))) < 16);

const lapGap = (a, b, lap) => {
  const du = Math.abs(a - b);
  return Math.min(du, 1 - du) * lap;
};

/* Why an item of this kind cannot go at lap fraction u, or null if it can. */
function placeProblem(kind, u) {
  const lap = shapeMeta ? shapeMeta.lapLen : 1400;
  const s = u * lap;
  if (kind === 'jump') {
    if (s < JUMP_START_CLEAR || s > lap - 30) return 'Too close to the start line';
    if (jumpsU.length >= MAX_JUMPS) return `Max ${MAX_JUMPS} jumps`;
    if (jumpsU.some((o) => lapGap(o, u, lap) < JUMP_GAP)) return 'Too close to another jump';
    if (boostsU.some((o) => lapGap(o, u, lap) < (JUMP_LENGTH + BOOST_LENGTH) / 2 + 4)) return 'Too close to a boost pad';
    return null;
  }
  if (kind === 'hill') {
    if (hills.length >= MAX_HILLS) return `Max ${MAX_HILLS} hills`;
    if (hills.some((o) => lapGap(o.u, u, lap) < HILL_GAP)) return 'Too close to another hill';
    return null;
  }
  if (kind === 'boost') {
    if (s < 30 || s > lap - 14) return 'Too close to the start line';
    if (boostsU.length >= MAX_BOOSTS) return `Max ${MAX_BOOSTS} boost pads`;
    if (boostsU.some((o) => lapGap(o, u, lap) < BOOST_GAP)) return 'Too close to another boost pad';
    if (jumpsU.some((o) => lapGap(o, u, lap) < (JUMP_LENGTH + BOOST_LENGTH) / 2 + 4)) return 'Too close to a jump';
    return null;
  }
  return 'Pick a tool';
}

function placeOrRemove(p) {
  const list = toolList(tool);
  const hit = itemHit(p);
  const noun = tool === 'boost' ? 'Boost pad' : tool === 'hill' ? 'Hill' : 'Jump';
  if (hit >= 0) {
    list.splice(hit, 1);
    raceSource = null;
    setTip(`${noun} removed`);
    audio.ui('remove');
    updateToolbar();
    return;
  }
  const near = nearestOnPreview(p);
  if (!near || near.d > 24) {
    setTip(TOOL_TIPS[tool], true);
    return;
  }
  const problem = placeProblem(tool, near.u);
  if (problem) {
    setTip(problem, true);
    audio.ui('error');
    return;
  }
  if (tool === 'hill') list.push({ u: near.u, h: HILL_HEIGHTS[hillSize] });
  else list.push(near.u);
  raceSource = null;
  list.sort((a, b) => itemU(a) - itemU(b));
  setTip(`${noun} placed. Press Drive, or add more.`);
  audio.ui('place');
  updateToolbar();
}

function drawJumpMarker(g, at, ghost, bad) {
  g.save();
  g.translate(at.x, at.y);
  g.rotate(at.ang);
  g.globalAlpha = ghost ? 0.55 : 1;
  // ramp plate across the road
  g.fillStyle = bad ? '#7a2a22' : '#ff5a1f';
  g.beginPath();
  g.roundRect(-9, -15, 18, 30, 4);
  g.fill();
  // hazard lip on the far edge
  g.fillStyle = '#f2c230';
  g.fillRect(5, -15, 4, 30);
  // chevron pointing the way the cars drive
  g.strokeStyle = '#15181b';
  g.lineWidth = 3;
  g.lineJoin = 'miter';
  g.beginPath();
  g.moveTo(-5, -7);
  g.lineTo(1, 0);
  g.lineTo(-5, 7);
  g.stroke();
  g.restore();
}

function drawBoostMarker(g, at, ghost, bad) {
  g.save();
  g.translate(at.x, at.y);
  g.rotate(at.ang);
  g.globalAlpha = ghost ? 0.55 : 1;
  g.fillStyle = bad ? '#2a3a40' : '#0b3a44';
  g.beginPath();
  g.roundRect(-11, -8, 22, 16, 4);
  g.fill();
  g.strokeStyle = bad ? '#c25a4a' : '#5ef0ff';
  g.lineWidth = 2.4;
  g.lineJoin = 'miter';
  for (const x of [-5, 2]) {
    g.beginPath();
    g.moveTo(x - 2, -5);
    g.lineTo(x + 3, 0);
    g.lineTo(x - 2, 5);
    g.stroke();
  }
  g.restore();
}

function drawHillMarker(g, at, h, ghost, bad) {
  g.save();
  g.translate(at.x, at.y);
  g.globalAlpha = ghost ? 0.6 : 1;
  const size = 9 + h * 0.55;
  // a little peak standing on the road, height label above
  g.fillStyle = bad ? '#7a2a22' : '#b9935a';
  g.beginPath();
  g.moveTo(-size, 4);
  g.lineTo(-size * 0.15, -size * 0.95);
  g.lineTo(size * 0.25, -size * 0.45);
  g.lineTo(size * 0.48, -size * 0.7);
  g.lineTo(size, 4);
  g.closePath();
  g.fill();
  g.fillStyle = '#f4f2ec';
  g.beginPath();
  g.moveTo(-size * 0.42, -size * 0.45);
  g.lineTo(-size * 0.15, -size * 0.95);
  g.lineTo(size * 0.12, -size * 0.52);
  g.closePath();
  g.fill();
  g.font = '700 10px Barlow, Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.fillStyle = bad ? '#ff8f80' : '#ffe2b0';
  g.fillText(`+${h}m`, 0, -size - 4);
  g.restore();
}

/* ── Elevation profile (toolbar) and board height tint ────── */

let previewElev = null;
let elevRange = { min: 0, max: 1 };

function refreshProfile() {
  if (!previewPx || !shapeMeta) {
    previewElev = null;
    return;
  }
  const n = previewPx.length;
  previewElev = new Float32Array(n);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = elevationAtLap(i / (n - 1), hills, shapeMeta.lapLen);
    previewElev[i] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  elevRange = { min, max };
  drawProfile();
  profileHint.textContent = hills.length
    ? `Climbs ${Math.round(max - min)} m · highest point +${Math.round(max)} m. Dashes split the 3 sectors.`
    : 'Gentle rolling road. Add hills to climb. Dashes split the 3 sectors.';
}

function drawProfile() {
  const w = profileCanvas.clientWidth || 196;
  const h = 64;
  if (profileCanvas.width !== Math.round(w * 2)) {
    profileCanvas.width = Math.round(w * 2);
    profileCanvas.height = h * 2;
  }
  const g = profileCtx;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!previewElev) return;
  const top = 8;
  const bottom = h - 6;
  const yMax = Math.max(20, elevRange.max + 2);
  const yAt = (y) => bottom - (y / yMax) * (bottom - top);
  const n = previewElev.length;

  // sector splits
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.setLineDash([3, 3]);
  g.lineWidth = 1;
  for (const f of [1 / 3, 2 / 3]) {
    g.beginPath();
    g.moveTo(f * w + 0.5, top - 4);
    g.lineTo(f * w + 0.5, bottom);
    g.stroke();
  }
  g.setLineDash([]);

  const grad = g.createLinearGradient(0, top, 0, bottom);
  grad.addColorStop(0, 'rgba(255,176,102,0.55)');
  grad.addColorStop(1, 'rgba(255,90,31,0.05)');
  g.beginPath();
  g.moveTo(0, bottom);
  for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * w, yAt(previewElev[i]));
  g.lineTo(w, bottom);
  g.closePath();
  g.fillStyle = grad;
  g.fill();
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const y = yAt(previewElev[i]);
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.strokeStyle = '#ffb066';
  g.lineWidth = 1.5;
  g.stroke();

  // item ticks along the bottom
  const tick = (u, color) => {
    g.fillStyle = color;
    g.fillRect(u * w - 1.5, bottom + 1, 3, 4);
  };
  jumpsU.forEach((u) => tick(u, '#f2c230'));
  boostsU.forEach((u) => tick(u, '#5ef0ff'));
  hills.forEach((hl) => tick(hl.u, '#e9d3a8'));
}

function drawElevationTint(g) {
  if (!previewElev || !hills.length) return;
  const span = elevRange.max - elevRange.min || 1;
  g.lineWidth = 15;
  g.lineCap = 'butt';
  for (let i = 0; i < previewPx.length - 1; i++) {
    const k = (previewElev[i] - elevRange.min) / span;
    if (k < 0.05) continue;
    g.strokeStyle = `rgba(255, 176, 102, ${(k * 0.45).toFixed(3)})`;
    g.beginPath();
    g.moveTo(previewPx[i].x, previewPx[i].y);
    g.lineTo(previewPx[i + 1].x, previewPx[i + 1].y);
    g.stroke();
  }
  g.lineCap = 'round';
}

toolbarEl.querySelectorAll('.tool').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    setTool(btn.dataset.tool);
  });
});
hillSizeSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    hillSize = HILL_HEIGHTS[btn.dataset.hill] ? btn.dataset.hill : 'medium';
    hillSizeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b === btn));
    setTool('hill');
  });
});
btnClearItems.addEventListener('click', () => {
  if (!guardTrackEdit()) return;
  if (tool === 'jump' || tool === 'draw') jumpsU = [];
  if (tool === 'hill' || tool === 'draw') hills = [];
  if (tool === 'boost' || tool === 'draw') boostsU = [];
  raceSource = null;
  setTip(TOOL_TIPS[tool]);
  audio.ui('remove');
  updateToolbar();
});

btnRandom.addEventListener('click', () => {
  if (!guardTrackEdit()) return;
  draft = [];
  randomLoop();
});

btnClear.addEventListener('click', () => {
  if (!guardTrackEdit()) return;
  clearShape();
  setTip('Board cleared. Draw a new loop.');
});

function syncBoardPaint() {
  document.querySelectorAll('#paints .swatch').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.color.toLowerCase() === paint.toLowerCase());
  });
}

document.querySelectorAll('#paints .swatch').forEach((btn) => {
  btn.addEventListener('click', () => {
    paint = btn.dataset.color;
    carConfig = { ...carConfig, paint };
    saveCarConfig(carConfig);
    syncBoardPaint();
    party.setPaint(paint);
  });
});

/* ── Minimap ─────────────────────────────────────────────── */

const MAP_SIZE = 260;

function buildMinimap() {
  const samples = race.track.samples;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.p.x);
    maxX = Math.max(maxX, s.p.x);
    minZ = Math.min(minZ, s.p.z);
    maxZ = Math.max(maxZ, s.p.z);
  }
  const pad = 30;
  const scale = Math.min(
    (MAP_SIZE - pad * 2) / (maxX - minX || 1),
    (MAP_SIZE - pad * 2) / (maxZ - minZ || 1),
  );
  const ox = (MAP_SIZE - (maxX - minX) * scale) / 2;
  const oy = (MAP_SIZE - (maxZ - minZ) * scale) / 2;

  race.map = {
    minX, minZ, scale, ox, oy,
    pts: samples.filter((_, i) => i % 3 === 0).map((s) => ({
      x: (s.p.x - minX) * scale + ox,
      y: (s.p.z - minZ) * scale + oy,
    })),
    jumps: race.track.jumps.map((j) => {
      const f = race.track.frameAtS(j.s0 + JUMP_LENGTH / 2);
      return { x: (f.p.x - minX) * scale + ox, y: (f.p.z - minZ) * scale + oy };
    }),
    boosts: race.track.boosts.map((b) => {
      const f = race.track.frameAtS(b.s0 + BOOST_LENGTH / 2);
      return { x: (f.p.x - minX) * scale + ox, y: (f.p.z - minZ) * scale + oy };
    }),
  };
  // the same outline split into the three sectors, each overlapping the next by a point
  const n = samples.length;
  race.map.sectorPts = [0, 1, 2].map((k) => {
    const out = [];
    const i0 = Math.floor((k * n) / 3);
    const i1 = Math.floor(((k + 1) * n) / 3);
    for (let i = i0; i <= i1; i += 3) {
      const sp = samples[i % n].p;
      out.push({ x: (sp.x - minX) * scale + ox, y: (sp.z - minZ) * scale + oy });
    }
    const end = samples[i1 % n].p;
    out.push({ x: (end.x - minX) * scale + ox, y: (end.z - minZ) * scale + oy });
    return out;
  });
}

const mapLayer = document.createElement('canvas');
const mapLayerCtx = mapLayer.getContext('2d');

/* The circuit itself: drawn again only when a sector changes colour. */
function drawMapLayer(m) {
  const key = `${race.sector}|${race.curColors.join()}`;
  if (key === mapLayerKey && mapLayer.of === m) return;
  mapLayerKey = key;
  mapLayer.of = m;
  fitCanvas(mapLayer, mapLayerCtx, MAP_SIZE, MAP_SIZE);
  const g = mapLayerCtx;

  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.lineWidth = 11;
  strokePath(g, m.pts);
  g.stroke();

  // each sector takes the colour of its time this lap; the live one stays white
  m.sectorPts.forEach((pts, k) => {
    const c = race.curColors[k];
    g.strokeStyle = c ? SECTOR_COLORS[c] : (k === race.sector ? '#ffffff' : 'rgba(255,255,255,0.72)');
    g.lineWidth = c ? 6 : 5;
    strokePath(g, pts, false);
    g.stroke();
  });

  // jump ramps and boost pads
  g.fillStyle = '#f2c230';
  for (const j of m.jumps) g.fillRect(j.x - 2.5, j.y - 2.5, 5, 5);
  g.fillStyle = '#5ef0ff';
  for (const b of m.boosts) {
    g.beginPath();
    g.arc(b.x, b.y, 2.6, 0, Math.PI * 2);
    g.fill();
  }

  const first = race.track.samples[0];
  const sx = (first.p.x - m.minX) * m.scale + m.ox;
  const sy = (first.p.z - m.minZ) * m.scale + m.oy;
  g.fillStyle = '#ffffff';
  g.fillRect(sx - 4, sy - 4, 8, 8);
}

function drawMinimap() {
  const m = race.map;
  if (!m) return;
  // 30 times a second is enough for dots this small
  const now = performance.now();
  if (now - mapClock < 30) return;
  mapClock = now;
  drawMapLayer(m);
  const g = mapCtx;
  g.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
  g.drawImage(mapLayer, 0, 0, MAP_SIZE, MAP_SIZE);

  const phys = race.phys;
  if (!phys) return;
  const px = (phys.pos.x - m.minX) * m.scale + m.ox;
  const py = (phys.pos.z - m.minZ) * m.scale + m.oy;

  g.save();
  g.translate(px, py);
  g.rotate(Math.PI - phys.yaw);
  g.fillStyle = '#ff5a1f';
  g.beginPath();
  g.moveTo(0, -10);
  g.lineTo(7, 8);
  g.lineTo(-7, 8);
  g.closePath();
  g.fill();
  g.restore();

  // rival dots
  if (race.rivals) {
    for (const rv of race.rivals.rivals) {
      const p = rv.car.group.position;
      const rx = (p.x - m.minX) * m.scale + m.ox;
      const ry = (p.z - m.minZ) * m.scale + m.oy;
      g.beginPath();
      g.arc(rx, ry, 3.4, 0, Math.PI * 2);
      g.fillStyle = '#f2f3f5';
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = 'rgba(10,12,14,0.8)';
      g.stroke();
    }
  }

  // co-op party cars
  for (const rc of remoteCars.values()) {
    const p = rc.car.group.position;
    if (!rc.car.group.visible) continue;
    const rx = (p.x - m.minX) * m.scale + m.ox;
    const ry = (p.z - m.minZ) * m.scale + m.oy;
    g.beginPath();
    g.arc(rx, ry, 3.8, 0, Math.PI * 2);
    g.fillStyle = rc.paint;
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.stroke();
  }
}

/* ── Gauge ───────────────────────────────────────────────── */

/* Engine speed as one straight bar: white, then red near the limit. */
function drawGauge(rpm) {
  const g = gaugeCtx;
  const n = 40;
  const lit = Math.round(clamp(rpm, 0, 1) * n);
  if (lit === gaugeLit) return;
  gaugeLit = lit;
  g.clearRect(0, 0, REV_W, REV_H);
  for (let i = 0; i < n; i++) {
    const hot = i >= n * 0.84;
    g.fillStyle = i < lit ? (hot ? '#ff3b30' : '#ffffff') : (hot ? 'rgba(120, 24, 20, 0.7)' : 'rgba(16, 18, 20, 0.5)');
    g.fillRect(i * (REV_W / n), 0, REV_W / n - 2, REV_H);
  }
}

/* ── HUD helpers ─────────────────────────────────────────── */

const fmt = (t) => {
  if (!Number.isFinite(t)) return '--:--.---';
  // work in whole milliseconds so 26.912 never prints as 26.911
  const total = Math.round(t * 1000);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const ms = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
};

function showToast(text, small = false, ms = 900) {
  toastEl.textContent = text;
  toastEl.classList.toggle('small', small);
  toastEl.classList.add('show');
  clearTimeout(race.toastTimer);
  race.toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

function setupWorld() {
  teardown();
  leaveShowcase(true);
  const halfWidth = 6.4;
  const track = createTrack(worldPts, halfWidth, { jumps: jumpsU, hills, boosts: boostsU, scenery });
  stage.scene.add(track.group);
  track.setEnvironment(environment);
  track.setQuality(quality);

  const car = createCar(paint, carConfig);
  stage.scene.add(car.group);
  applyCameraToCar(car);
  const night = isNightEnv(environment);
  car.setNight(night);
  car.addLampLights();
  car.setHeadlights(headlights);

  const phys = new CarPhysics(track, bodySpec(carConfig.body));
  phys.setDamageEnabled(collisionDamage);
  car.setDamage(0);
  pitStatusEl.hidden = true;
  // co-op parties use a small grid so drivers never start on top of each other
  const gridS = applyPartyGrid(phys);
  car.group.position.copy(phys.pos);

  // rivals get a random mix of garage bodies
  const rivalCar = (hex) => createCar(hex, { body: CAR_BODIES[Math.floor(Math.random() * CAR_BODIES.length)].id });
  const rivals = new RivalField(track, rivalCar, paint, aiEnabled ? 4 : 0, difficulty);
  rivals.damageEnabled = collisionDamage;
  stage.scene.add(rivals.group);
  rivals.rivals.forEach((r) => {
    r.car.setNight(night);
  });

  race.track = track;
  race.car = car;
  race.phys = phys;
  race.rivals = rivals;
  race.progress = gridS;
  race.distance = 0;
  race.lastS = phys.info.s;
  race.lap = 1;
  race.lapClock = 0;
  race.best = Infinity;
  race.lapTimes = [];
  race.total = 0;
  race.laps = laps;
  lapTotalEl.textContent = String(laps);
  race.stage = -1;
  race.trackKey = trackKey();
  race.bestSectors = loadBestSectors(race.trackKey);
  resetSectors();
  race.lapSectors = [];
  race.lapColors = [];
  race.topSpeed = 0;
  race.gear = 0;
  race.revs = 0;

  buildMinimap();

  const fwdX = Math.sin(phys.yaw);
  const fwdZ = Math.cos(phys.yaw);
  stage.camera.position.set(phys.pos.x - fwdX * 10, phys.pos.y + 3.6, phys.pos.z - fwdZ * 10);
  chasePos.copy(stage.camera.position);
  stage.camera.fov = 62;
  stage.camera.updateProjectionMatrix();

  lapNoEl.textContent = '1';
  lapTimeEl.textContent = '0:00.000';
  bestTimeEl.textContent = '--:--.---';
  lastTimeEl.textContent = '--:--.---';
  speedEl.textContent = '0';
  gearEl.textContent = 'N';
  posEl.textContent = rivals.rivals.length ? `${rivals.rivals.length + 1} / ${rivals.rivals.length + 1}` : (party.inParty() ? 'Party' : '—');

  stage.setSunTarget(phys.pos);
  stage.setScenery(scenery);
  const { centre, radius } = track.area;
  stage.setShadeArea(centre, radius, () => [race.car?.group, race.rivals?.group, ...[...remoteCars.values()].map((rc) => rc.car.group)], track.planting);
}

function teardown() {
  endShot();
  race.loading = null;
  releaseParty();
  race.held = false;
  clearRemoteCars();
  audio.stopRace();
  audio.updateRivals([]);
  if (race.track) {
    stage.scene.remove(race.track.group);
    race.track.dispose();
  }
  if (race.car) {
    stage.scene.remove(race.car.group);
    race.car.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
  if (race.rivals) {
    stage.scene.remove(race.rivals.group);
    race.rivals.dispose();
  }
  race.track = null;
  race.car = null;
  race.phys = null;
  race.rivals = null;
}

function setLapHud() {
  lapNoEl.textContent = String(Math.min(race.lap, race.laps));
  lapTimeEl.textContent = fmt(race.lapClock);
  bestTimeEl.textContent = fmt(race.best);
  lastTimeEl.textContent = fmt(race.lapTimes[race.lapTimes.length - 1] ?? Infinity);
}

/* ── Sectors ─────────────────────────────────────────────── */

const SECTOR_COLORS = { purple: '#b45cff', green: '#2fd46b', yellow: '#f2c230', ref: '#e9e6df' };
const SAME_PACE = 0.1; // seconds either side of the best that still counts as on pace

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/* Personal bests are kept per circuit: a community track by its id, a drawn one by its shape. */
function trackKey() {
  if (raceSource) return `c:${raceSource.id}`;
  const shape = worldPts.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(';');
  const items = JSON.stringify([jumpsU, hills, boostsU].map((l) => l.map((i) => (typeof i === 'number' ? i.toFixed(4) : `${i.u.toFixed(4)}:${i.h}`))));
  return `t:${hashText(shape + items)}`;
}

function loadBestSectors(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(`tf-sectors:${key}`) || 'null');
    if (Array.isArray(raw) && raw.length === 3) return raw.map((t) => (Number.isFinite(t) ? t : Infinity));
  } catch { /* noop */ }
  return [Infinity, Infinity, Infinity];
}

function saveBestSectors() {
  try {
    localStorage.setItem(`tf-sectors:${race.trackKey}`, JSON.stringify(race.bestSectors.map((t) => (Number.isFinite(t) ? t : null))));
  } catch { /* noop */ }
}

function resetSectors() {
  race.sector = 0;
  race.sectorStart = 0;
  race.curSectors = [null, null, null];
  race.curColors = [null, null, null];
  setSectorHud();
}

function setSectorHud() {
  sectorEls.forEach((el, i) => {
    const t = race.curSectors[i];
    const c = race.curColors[i];
    el.className = `sector${c ? ` is-${c}` : ''}${!c && i === race.sector && race.mode === 'race' ? ' is-live' : ''}`;
    el.querySelector('b').textContent = t == null ? '--.---' : t.toFixed(3);
  });
}

function sectorColor(i, t) {
  const prev = race.bestSectors[i];
  if (!Number.isFinite(prev)) return 'ref';
  const d = t - prev;
  if (d < -SAME_PACE) return 'purple';
  if (d > SAME_PACE) return 'yellow';
  return 'green';
}

let sectorFlashTimer = 0;

function completeSector() {
  const i = race.sector;
  const t = race.lapClock - race.sectorStart;
  const prev = race.bestSectors[i];
  const color = sectorColor(i, t);
  race.curSectors[i] = t;
  race.curColors[i] = color;
  if (t < prev) {
    race.bestSectors[i] = t;
    saveBestSectors();
  }

  const delta = Number.isFinite(prev) ? t - prev : null;
  const label = { purple: 'Faster', green: 'On pace', yellow: 'Slower', ref: 'First time' }[color];
  sectorFlashEl.innerHTML = `<span>S${i + 1}</span><b>${t.toFixed(3)}</b>`
    + `<em>${delta == null ? label : `${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(3)} · ${label}`}</em>`;
  sectorFlashEl.className = `sector-flash show is-${color}`;
  clearTimeout(sectorFlashTimer);
  sectorFlashTimer = setTimeout(() => sectorFlashEl.classList.remove('show'), 2200);
  audio.sector(color === 'ref' ? 'green' : color);

  race.sectorStart = race.lapClock;
  race.sector = i + 1;
  setSectorHud();
}

function finishLap() {
  const t = race.lapClock;
  race.lapTimes.push(t);
  race.lapSectors.push(race.curSectors.slice());
  race.lapColors = race.lapColors || [];
  race.lapColors.push(race.curColors.slice());
  race.lapClock = 0;
  const lapBest = t < race.best;

  if (t < race.best) {
    race.best = t;
    bestTimeEl.textContent = fmt(t);
  }
  lastTimeEl.textContent = fmt(t);

  if (race.lapTimes.length >= race.laps) {
    finishRace();
    return;
  }

  race.lap += 1;
  lapNoEl.textContent = String(race.lap);
  resetSectors();
  showToast(race.lap === race.laps ? 'Final lap' : `Lap ${race.lap}`, true, 1200);
  audio.lap(race.lap === race.laps ? 'final' : (lapBest && race.lapTimes.length > 1 ? 'best' : 'lap'));
  audio.crowdCheer(0.5);
}

/* Party grid: the owner takes slot 0, guests line up beside and behind.
   Returns how far from the start line this driver starts. */
function applyPartyGrid(phys) {
  const partyInfo = party.getPartyInfo();
  if (!partyInfo) {
    phys.reset();
    return 0;
  }
  const slot = Math.max(0, partyInfo.members.findIndex((m) => m.id === partyInfo.selfId));
  const grid = [[-1.9, 0], [1.9, 0], [-1.9, -6], [1.9, -6], [-3.3, 0], [3.3, 0]];
  const [gridLat, gridS] = grid[slot % grid.length];
  phys.reset(gridS, gridLat);
  return gridS;
}

/* Where this driver stands against AI rivals and the other party drivers. */
function raceStandings() {
  const others = [];
  const members = party.getPartyInfo()?.members || [];
  const slotOf = (id) => members.findIndex((m) => m.id === id);
  const mySlot = slotOf(party.getPartyInfo()?.selfId);
  if (race.rivals) for (const r of race.rivals.rivals) others.push({ progress: r.total, finished: false, total: 0 });
  for (const [id, rc] of remoteCars) {
    if (rc.target) others.push({ slot: slotOf(id), progress: (rc.progress || 0) + (rc.finished ? 0 : rc.ahead), finished: !!rc.finished, total: rc.finishTotal || 0 });
  }
  const done = race.mode === 'done';
  let place = 1;
  for (const o of others) {
    // two finished drivers have driven the same distance: the smaller race time is ahead
    if (done && o.finished) {
      if (o.total > 0 && o.total < race.total) place += 1;
    } else if (o.finished || o.progress > race.progress + 0.01) {
      place += 1;
    } else if (o.slot >= 0 && o.slot < mySlot && Math.abs(o.progress - race.progress) <= 0.01) {
      // side by side on the grid: the party order decides
      place += 1;
    }
  }
  return { place, field: others.length + 1 };
}

function finishRace() {
  race.mode = 'done';
  race.total = race.lapTimes.reduce((a, b) => a + b, 0);
  $('resTotal').textContent = fmt(race.total);
  const { place, field: fieldSize } = raceStandings();
  $('resPlace').textContent = fieldSize > 1
    ? `Position ${place} of ${fieldSize}`
    : (party.inParty() ? 'Party race' : 'Solo run');
  const list = $('resLaps');
  list.innerHTML = '';
  race.lapTimes.forEach((t, i) => {
    const li = document.createElement('li');
    if (t === race.best) li.className = 'best';
    const chips = (race.lapSectors[i] || []).map((st, k) => {
      const c = race.lapColors?.[i]?.[k] || 'ref';
      return `<i class="chip is-${c}">${st == null ? '--' : st.toFixed(2)}</i>`;
    }).join('');
    li.innerHTML = `<span>Lap ${i + 1}</span><em class="chips">${chips}</em><b>${fmt(t)}</b>`;
    list.appendChild(li);
  });
  if (race.shot) {
    // the results wait until the slow-motion picture has played
    race.shot.crossed = true;
    finishCardEl.querySelector('b').textContent = $('resPlace').textContent;
    finishCardEl.querySelector('span').textContent = fmt(race.total);
    finishCardEl.classList.add('show');
  } else {
    resultsEl.hidden = false;
  }
  showToast('Finish', false, 1600);
  audio.finish();
  audio.crowdCheer(1);
  submitCommunityRun();
}

/* ── The finish in slow motion ───────────────────────────── */

const calmMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

function startShot(toLine) {
  race.shot = new FinishShot(race.track, race.phys, toLine);
  // the picture is taken from outside, so the whole car must show
  race.car.setFirstPerson(false);
  race.car.setCockpit(false);
  hud.classList.add('is-finish');
}

function endShot() {
  if (!race.shot) return;
  race.shot = null;
  hud.classList.remove('is-finish');
  finishCardEl.classList.remove('show');
  if (race.car) applyCameraToCar(race.car);
}

function openResults() {
  endShot();
  resultsEl.hidden = false;
}

// a tap or Enter goes straight to the results
window.addEventListener('pointerdown', () => {
  if (race.mode === 'done' && race.shot?.after > 0.6) openResults();
});

async function submitCommunityRun() {
  resCommunityEl.hidden = true;
  if (!raceSource) return;
  const source = raceSource;
  const bestIdx = race.lapTimes.indexOf(race.best);
  const run = {
    driver: driverName(),
    best: race.best,
    // the board compares three-lap races only
    total: race.laps === 3 ? race.total : null,
    sectors: race.lapSectors[bestIdx]?.every((t) => t != null) ? race.lapSectors[bestIdx] : null,
    car: carConfig.body,
    topSpeed: race.topSpeed * 3.6,
  };
  resCommunityEl.hidden = false;
  resCommunityEl.className = 'res-community';
  resCommunityEl.textContent = `Sending your time to “${source.name}”…`;
  try {
    const res = await community.submitRun(source.id, run);
    resCommunityEl.classList.add('is-ok');
    resCommunityEl.textContent = `“${source.name}” leaderboard: #${res.rank} of ${res.of}`
      + (res.personalBest ? ' · new personal best' : '');
  } catch (err) {
    resCommunityEl.classList.add('is-bad');
    resCommunityEl.textContent = `Could not send your time: ${err.message}`;
  }
}

function driverName() {
  return party.session?.name || savedDriverName() || 'Driver';
}

/* ── Input ───────────────────────────────────────────────── */

const keys = new Set();

window.addEventListener('keydown', (e) => {
  audio.unlock();
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  if (typing) {
    if (e.code === 'Escape') handleEscape();
    return;
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (!homeEl.hidden && partyPanel.hidden && !communityPanel.isOpen && ['ArrowUp', 'ArrowDown'].includes(e.code)) {
    moveMenuFocus(e.code === 'ArrowDown' ? 1 : -1);
    return;
  }
  keys.add(e.code);

  if (e.code === 'KeyR' && (race.mode === 'race' || race.mode === 'countdown' || race.mode === 'done')) {
    restartRace();
  }
  if ((e.code === 'Digit1' || e.code === 'Numpad1') && race.track
    && ['countdown', 'race', 'done', 'paused'].includes(race.mode) && !race.shot) {
    toggleCamera();
  }
  if (e.code === 'KeyL' && race.track && ['countdown', 'race', 'done', 'paused'].includes(race.mode)) {
    applyHeadlights(!headlights, true);
  }
  if (e.code === 'Enter' && !e.repeat && race.mode === 'done' && race.shot) openResults();
  if (e.code === 'Escape') handleEscape();
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

/* ── Touch controls ──────────────────────────────────────── */

/* The screen buttons press the same key codes as the keyboard. */
const touchEl = $('touch');
const setTouch = (on) => document.body.classList.toggle('is-touch', on);
setTouch(coarse.matches);
coarse.addEventListener('change', () => setTouch(coarse.matches));
window.addEventListener('touchstart', () => setTouch(true), { once: true, passive: true });

function holdKey(el, code, on) {
  el.classList.toggle('is-down', on);
  if (on) keys.add(code);
  else keys.delete(code);
}

touchEl.querySelectorAll('[data-key]').forEach((el) => {
  const up = () => holdKey(el, el.dataset.key, false);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    holdKey(el, el.dataset.key, true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, up);
});

// one pad for left and right, so the thumb can slide between them
const steerPad = $('steerPad');
const [padLeft, padRight] = steerPad.children;
const steerTo = (x) => {
  const r = steerPad.getBoundingClientRect();
  const left = x != null && x < r.left + r.width / 2;
  holdKey(padLeft, 'KeyA', left);
  holdKey(padRight, 'KeyD', x != null && !left);
};
steerPad.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  steerPad.setPointerCapture(e.pointerId);
  steerTo(e.clientX);
});
steerPad.addEventListener('pointermove', (e) => {
  if (steerPad.hasPointerCapture(e.pointerId)) steerTo(e.clientX);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) steerPad.addEventListener(type, () => steerTo(null));
touchEl.addEventListener('contextmenu', (e) => e.preventDefault());
$('btnTouchPause').addEventListener('click', () => handleEscape());
$('btnTouchCamera').addEventListener('click', () => toggleCamera());
// phones only allow sound when the finger goes up again, so listen for that too
for (const type of ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click']) {
  window.addEventListener(type, () => audio.unlock(), { capture: true, passive: true });
}

function readInput() {
  return {
    throttle: keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0,
    brake: keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0,
    // positive steer turns the car toward +X, which is screen-left from the chase camera
    steer: (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0),
    handbrake: keys.has('Space'),
  };
}

/* ── Race control ────────────────────────────────────────── */

function startRace(fromParty = false) {
  if (!worldPts) return;
  if (!fromParty && isPartyGuest()) {
    showToast('The host starts the party race', true, 1600);
    return;
  }
  setupWorld();
  loadWorld();
  race.mode = 'countdown';
  race.countdown = 3.6;
  race.stage = -1;
  race.lapClock = 0;
  hud.hidden = false;
  resultsEl.hidden = true;
  menuEl.hidden = true;
  homeEl.hidden = true;
  settingsEl.hidden = true;
  partyPanel.hidden = true;
  homeMenuEl.hidden = false;
  if (garage.isOpen) garage.close(false);
  if (communityPanel.isOpen) communityPanel.close(false);
  communityPanel.closePost();
  showToast('Loading track', true, 12000);
  startRaceAudio();

  if (!fromParty && party.isHost()) {
    party.broadcastStart({
      pts: worldPts.map((p) => ({ x: p.x, z: p.z })),
      jumps: jumpsU.slice(),
      hills: hills.map((h) => ({ u: h.u, h: h.h })),
      boosts: boostsU.slice(),
      env: environment,
      scenery,
      collisionDamage,
      aiEnabled,
      difficulty,
      laps,
    });
  }
}

/* The countdown waits until the graphics chip is ready for everything on the circuit. */
async function loadWorld() {
  const job = {};
  race.loading = job;
  const mine = () => race.loading === job;
  try {
    warmCockpit();
    // a slow device starts anyway after a while
    await Promise.race([stage.prepare(mine, rehearseCockpit), new Promise((r) => { setTimeout(r, 12000); })]);
  } catch { /* the shaders then compile when they are first used */ }
  if (mine()) race.loading = null;
}

function startRaceAudio() {
  audio.stopRace();
  audio.setAmbience({ scenery, environment });
  audio.startRace(carConfig.body);
  audio.setPaused(false);
}

function restartRace(fromParty = false) {
  if (!race.track) return;
  if (!fromParty) {
    if (isPartyGuest()) {
      showToast('The host restarts the party race', true, 1600);
      return;
    }
    if (party.isHost()) party.broadcastRestart();
  }
  endShot();
  // a restart also ends a pause, here and for the guests
  race.held = false;
  race.partyPaused = false;
  homeEl.hidden = true;
  settingsEl.hidden = true;
  partyPanel.hidden = true;
  menuEl.hidden = true;
  homeMenuEl.hidden = false;
  const gridS = applyPartyGrid(race.phys);
  race.car.setDamage(0);
  pitStatusEl.hidden = true;
  race.car.group.position.copy(race.phys.pos);
  race.distance = 0;
  race.progress = gridS;
  for (const rc of remoteCars.values()) {
    rc.progress = 0;
    rc.ahead = 0;
    rc.finished = false;
    rc.finishTotal = 0;
  }
  if (race.rivals) {
    race.rivals.reset();
    posEl.textContent = race.rivals.rivals.length
      ? `${race.rivals.rivals.length + 1} / ${race.rivals.rivals.length + 1}`
      : (party.inParty() ? 'Party' : '—');
  }
  race.lastS = race.phys.info.s;
  race.lap = 1;
  race.lapClock = 0;
  race.best = Infinity;
  race.lapTimes = [];
  race.countdown = 3.6;
  race.stage = -1;
  race.mode = 'countdown';
  race.lapSectors = [];
  race.lapColors = [];
  race.topSpeed = 0;
  resetSectors();
  if (race.rivals) race.rivals.setDifficulty(difficulty);
  resultsEl.hidden = true;
  resCommunityEl.hidden = true;
  hud.hidden = false;
  lapNoEl.textContent = '1';
  bestTimeEl.textContent = '--:--.---';
  lastTimeEl.textContent = '--:--.---';
  lapTimeEl.textContent = '0:00.000';
  showToast('3', false, 900);
  startRaceAudio();
}

function backToBoard() {
  teardown();
  resultsEl.hidden = true;
  hud.hidden = true;
  homeEl.hidden = true;
  settingsEl.hidden = true;
  partyPanel.hidden = true;
  homeMenuEl.hidden = false;
  menuEl.hidden = false;
  race.mode = 'menu';
  if (!worldPts) clearShape();
  refreshBoardState();
}

/* ── Home, pause and settings ────────────────────────────── */

/* Put the player's car on the home screen. The home screen draws first, so
   building the scene never delays the menu itself. */
let showcaseTimer = 0;
function enterShowcase() {
  clearTimeout(showcaseTimer);
  homeCoverEl.style.opacity = '1';
  showcaseTimer = setTimeout(() => {
    if (race.mode !== 'home' || garage.isOpen) return;
    showcase.show({ scenery, environment, quality, paint, config: carConfig, night: isNightEnv(environment) });
  }, 40);
}

/* The race uses the same shaders as the home scene. On the drawing board, build that scene out
   of sight as soon as the player rests for a moment, so Drive starts quickly. */
let aheadTimer = 0;
function getReadyAhead() {
  clearTimeout(aheadTimer);
  if (race.mode === 'home' && showcase.shown) enterShowcase();
  if (race.mode !== 'menu' || showcase.knows(scenery, quality)) return;
  aheadTimer = setTimeout(() => {
    if (race.mode !== 'menu') return;
    if (drawing || performance.now() - lastTouch < 500) getReadyAhead();
    else showcase.show({ scenery, environment, quality, paint, config: carConfig, night: isNightEnv(environment) });
  }, 400);
}
let lastTouch = 0;
for (const type of ['pointerdown', 'pointermove', 'keydown']) {
  window.addEventListener(type, () => { lastTouch = performance.now(); }, { capture: true, passive: true });
}

/* Leave the home scene: keep it for a quick return, or free it before a race. */
function leaveShowcase(free) {
  clearTimeout(showcaseTimer);
  if (free) showcase.dispose();
  else showcase.hide();
  homeCoverEl.style.opacity = '0';
}

function showHome(hasResume) {
  homeEl.hidden = false;
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
  partyPanel.hidden = true;
  menuEl.hidden = true;
  resultsEl.hidden = true;
  hud.hidden = true;
  if (hasResume) showPauseMenu();
  else {
    homeTitleEl.textContent = 'Draw a circuit and race it';
    btnResume.hidden = btnRestart.hidden = true;
    homeEl.classList.remove('is-held');
  }
  homeEl.classList.toggle('is-paused', hasResume);
  if (hasResume) {
    homeCoverEl.style.opacity = '0';
  } else {
    teardown();
    race.mode = 'home';
    enterShowcase();
  }
  updateHomeCar();
  btnResume.focus({ preventScroll: true });
}

function showPauseMenu() {
  homeTitleEl.textContent = race.held ? 'Paused by the party leader' : 'Paused';
  btnResume.hidden = btnRestart.hidden = race.held;
  homeEl.classList.toggle('is-held', race.held);
}

/* Up and Down walk through the buttons of the open home list; Enter presses one. */
function moveMenuFocus(step) {
  const list = [...(settingsEl.hidden ? homeMenuEl : settingsEl).querySelectorAll('button')].filter((b) => b.offsetParent);
  const at = list.indexOf(document.activeElement);
  const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
  list[next]?.focus();
}

function updateHomeCar() {
  const body = CAR_BODIES.find((b) => b.id === carConfig.body) || CAR_BODIES[0];
  homeCarEl.textContent = body.name;
}

function goHome() {
  keys.clear();
  showHome(false);
  refreshBoardState();
}

function openBoard() {
  keys.clear();
  teardown();
  // the home scene goes on getting ready behind the board
  clearTimeout(showcaseTimer);
  race.mode = 'menu';
  getReadyAhead();
  homeEl.hidden = true;
  settingsEl.hidden = true;
  partyPanel.hidden = true;
  resultsEl.hidden = true;
  hud.hidden = true;
  menuEl.hidden = false;
  refreshBoardState();
}

function refreshBoardState() {
  if (race.mode !== 'menu') return;
  updateToolbar();
  const guest = isPartyGuest();
  lockTrackControls();
  btnDrive.disabled = guest || !worldPts;
  if (guest) setTip('Party race: the host picks the track and race settings');
  else if (raceSource) setTip(`Community track: “${raceSource.name}”. Press Drive to race it.`);
  else setTip(worldPts ? 'Circuit ready. Press Drive.' : 'Drag a loop on the map, or press Random track');
}

function pauseRace() {
  if (!race.track) {
    goHome();
    return;
  }
  stopForPause(false);
  if (party.isHost()) {
    race.partyPaused = true;
    party.broadcastPause(true);
  }
}

/* held: the party leader stopped the race, so this driver cannot start it again. */
function stopForPause(held) {
  race.resumeMode = race.mode;
  race.mode = 'paused';
  race.held = held;
  keys.clear();
  audio.setPaused(true);
  showHome(true);
}

/* The leader goes on, or leaves the paused race: the other drivers can drive again. */
function releaseParty() {
  if (!race.partyPaused) return;
  race.partyPaused = false;
  party.broadcastPause(false);
}

function handlePartyPause(on) {
  if (party.isHost() || !race.track) return;
  if (on && ['countdown', 'race', 'done'].includes(race.mode)) stopForPause(true);
  else if (!on && race.mode === 'paused' && race.held) resumeRace(true);
}

/* Only the leader can pause a party race. A guest can still get out: a second press leaves the party. */
let leaveAsk = 0;
function guestPause() {
  const now = performance.now();
  if (now - leaveAsk < 3000) {
    leaveAsk = 0;
    party.leaveParty();
    pauseRace();
    return;
  }
  leaveAsk = now;
  showToast('Only the party leader can pause. Press again to leave the party.', true, 3000);
}

function resumeRace(byLeader = false) {
  if (race.mode !== 'paused' || (race.held && !byLeader)) return;
  race.held = false;
  releaseParty();
  race.mode = race.resumeMode || 'race';
  homeEl.hidden = true;
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
  partyPanel.hidden = true;
  hud.hidden = false;
  resultsEl.hidden = race.mode !== 'done' || !!race.shot;
  keys.clear();
  audio.setPaused(false);
  prev = performance.now();
}

function handleEscape() {
  if (communityPanel.isPostOpen) {
    communityPanel.closePost();
    return;
  }
  if (communityPanel.isOpen) {
    if (communityPanel.inDetail) communityPanel.showList();
    else communityPanel.close();
    return;
  }
  if (garage.isOpen) {
    garage.close();
    return;
  }
  if (!partyPanel.hidden) {
    closePartyPanel();
    return;
  }
  if (race.mode === 'menu') {
    goHome();
  } else if (race.mode === 'done' && race.shot) {
    openResults();
  } else if (race.mode === 'paused') {
    if (!settingsEl.hidden) closeSettings();
    else resumeRace();
  } else if (race.mode === 'home') {
    if (!settingsEl.hidden) closeSettings();
  } else {
    if (isPartyGuest()) guestPause();
    else pauseRace();
  }
}

function openSettings() {
  settingsEl.hidden = false;
  homeMenuEl.hidden = true;
}

function closeSettings() {
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
}

$('btnAgain').addEventListener('click', () => restartRace());
$('btnNew').addEventListener('click', () => {
  if (isPartyGuest()) {
    showToast('The host controls the party race', true, 1600);
    return;
  }
  backToBoard();
});
btnDrive.addEventListener('click', () => startRace(false));
btnResume.addEventListener('click', () => resumeRace());
btnRestart.addEventListener('click', () => restartRace());
$('btnDraw').addEventListener('click', openBoard);
$('btnHome').addEventListener('click', goHome);
$('btnSettings').addEventListener('click', openSettings);
$('btnSettingsBack').addEventListener('click', closeSettings);
qualitySeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => applyQuality(btn.dataset.q));
});
diffSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyDifficulty(btn.dataset.diff);
  });
});
aiSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyAI(btn.dataset.ai === 'on');
  });
});
envSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyEnvironment(btn.dataset.env);
  });
});
lapStepper.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyLaps(laps + Number(btn.dataset.step));
    audio.ui('click');
  });
});
scenerySeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyScenery(btn.dataset.scenery);
  });
});
damageSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!guardTrackEdit()) return;
    applyCollisionDamage(btn.dataset.damage === 'on');
  });
});
soundSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => applySound(btn.dataset.sound === 'on'));
});
finishSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => applyFinishShot(btn.dataset.finish === 'on'));
});
fpsSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => applyFps(btn.dataset.fps === 'on'));
});
volumeEl.addEventListener('input', () => applySound(soundOn, Number(volumeEl.value) / 100));
for (const el of mixEls) {
  el.addEventListener('input', () => applyMix(el.dataset.mix, Number(el.value) / 100));
  el.addEventListener('change', () => playMixSample(el.dataset.mix));
}

// a soft click for every menu button; drawing-board tools make their own sounds
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn || btn.disabled || btn.closest('#toolbar')) return;
  audio.ui(btn.classList.contains('ghost') && /back|cancel|home/i.test(btn.textContent) ? 'back' : 'click');
}, true);

/* ── Camera toggle ───────────────────────────────────────── */

const CAMERA_MODES = ['chase', 'first', 'cockpit'];
const CAMERA_LABELS = { chase: 'Chase', first: 'Hood', cockpit: 'Cockpit' };

/* Hood and cockpit views hide parts of the car that would block the view. */
function applyCameraToCar(car) {
  const cockpit = cameraMode === 'cockpit';
  // the formula's helmet and halo sit right where the driver's eyes are
  car.setFirstPerson(cameraMode === 'first' || (cockpit && car.bodyId === 'formula'));
  race.cockpitEye = car.setCockpit(cockpit);
  // the dash already shows speed and gear
  hud.classList.toggle('is-cockpit', cockpit);
}

function toggleCamera() {
  cameraMode = CAMERA_MODES[(CAMERA_MODES.indexOf(cameraMode) + 1) % CAMERA_MODES.length];
  if (race.car) applyCameraToCar(race.car);
  camModeEl.textContent = CAMERA_LABELS[cameraMode];
  if (race.mode === 'paused') updateCamera(0.016);
  showToast(`${CAMERA_LABELS[cameraMode]} camera`, true, 900);
}

/* ── Headlights ──────────────────────────────────────────── */

function applyHeadlights(on, announce = false) {
  headlights = !!on;
  try { localStorage.setItem('apex-headlights', headlights ? 'on' : 'off'); } catch { /* noop */ }
  lightsBtn.classList.toggle('is-on', headlights);
  lightsBtn.setAttribute('aria-pressed', String(headlights));
  lightsBtn.querySelector('b').textContent = headlights ? 'On' : 'Off';
  if (race.car) race.car.setHeadlights(headlights);
  if (announce) showToast(headlights ? 'Headlights on' : 'Headlights off', true, 800);
}

lightsBtn.addEventListener('click', () => {
  applyHeadlights(!headlights, true);
  // keep Space (drift) from pressing the button again
  lightsBtn.blur();
});

/* ── Co-op party: login, lobby and remote cars ───────────── */

let partyClock = 0;
let lastPartyStart = null;

function setPartyMessage(text, ok = false) {
  const el = !authView.hidden ? authMsgEl : (!partyRoomEl.hidden ? roomStatusEl : partyHomeMsgEl);
  el.textContent = text || '';
  el.classList.toggle('is-ok', !!ok);
}

function refreshAuthTabs() {
  authTabs.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.auth === authMode);
  });
  authNameRow.hidden = authMode !== 'signup';
  btnAuthSubmit.textContent = authMode === 'signup' ? 'Create profile' : 'Log in';
}

function updatePartyUI() {
  const session = party.session;
  const info = party.getPartyInfo();

  if (session) {
    partyTagEl.textContent = info
      ? `Signed in as ${session.name} · Party ${info.code}`
      : `Signed in as ${session.name}`;
  } else {
    partyTagEl.textContent = 'Not logged in';
  }
  partyTagEl.classList.toggle('is-live', !!info);
  lockTrackControls();

  if (info) {
    partyHudEl.hidden = false;
    partyHudEl.textContent = `Party ${info.code} · ${info.count} driver${info.count === 1 ? '' : 's'}`;
  } else {
    partyHudEl.hidden = true;
  }

  if (!session) return;

  lobbyNameEl.textContent = session.name;
  lobbyEmailEl.textContent = session.email;
  profileDot.style.background = party.paint;

  if (!info) {
    partyHomeEl.hidden = false;
    partyRoomEl.hidden = true;
    btnCreateParty.disabled = false;
    btnJoinParty.disabled = false;
    return;
  }

  partyHomeEl.hidden = true;
  partyRoomEl.hidden = false;
  roomCodeEl.textContent = info.code;
  memberCountEl.textContent = String(info.count);
  roomStatusEl.textContent = info.isHost
    ? (info.count > 1
      ? 'Party is live. Open Draw track, set the race factors and press Drive.'
      : 'Waiting for friends. Share the code above, then open Draw track and press Drive.')
    : 'Connected. Wait for the party owner to start the race from Draw track.';
  roomHintEl.textContent = info.isHost
    ? 'You control the track, environment, AI drivers, damage and Esc pause. Press R to restart every driver.'
    : 'You drive your own car and pick your own paint. The party owner controls the track and race settings.';

  partyMembersEl.innerHTML = '';
  info.members.forEach((m) => {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'member-dot';
    dot.style.background = m.paint || '#e9e6df';
    const name = document.createElement('span');
    name.className = 'member-name';
    name.textContent = m.name + (m.id === info.selfId ? ' (you)' : '');
    const tag = document.createElement('span');
    tag.className = 'member-tag' + (m.host ? ' host' : '');
    tag.textContent = m.host ? 'Host' : 'Driver';
    li.append(dot, name, tag);
    partyMembersEl.appendChild(li);
  });
}

function updateAuthUI() {
  const logged = !!party.session;
  authView.hidden = logged;
  lobbyView.hidden = !logged;
  if (!logged) {
    authMode = 'login';
    refreshAuthTabs();
    authMsgEl.textContent = '';
  }
  updatePartyUI();
}

function openPartyPanel() {
  loadPeer().catch(() => { /* said when the party starts */ });
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
  partyPanel.hidden = false;
  authMsgEl.textContent = '';
  partyHomeMsgEl.textContent = '';
  if (!authView.hidden) refreshAuthTabs();
  updatePartyUI();
}

/* A friend's invite link: the code is ready, so only Join is left to press. */
function openInvite(code) {
  openPartyPanel();
  partyCodeInput.value = code;
  const info = party.getPartyInfo();
  if (info) {
    if (info.code === code) setAddress('party');
    else setPartyMessage(`You are in party ${info.code}. Leave it to join party ${code}.`);
    return;
  }
  if (party.session) {
    setPartyMessage(`You are invited to party ${code}. Press Join.`, true);
    btnJoinParty.focus();
    return;
  }
  if (!party.hasProfile()) {
    authMode = 'signup';
    refreshAuthTabs();
  }
  setPartyMessage(`${party.hasProfile() ? 'Log in' : 'Create a profile'} to join party ${code}.`, true);
  (party.hasProfile() ? authEmailEl : authNameEl).focus();
}

function closePartyPanel() {
  setAddress('party');
  partyPanel.hidden = true;
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
}

authTabs.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    authMode = btn.dataset.auth === 'signup' ? 'signup' : 'login';
    authMsgEl.textContent = '';
    refreshAuthTabs();
  });
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authMsgEl.textContent = '';
  authMsgEl.classList.remove('is-ok');
  btnAuthSubmit.disabled = true;
  try {
    if (authMode === 'signup') {
      await party.signUp({ name: authNameEl.value, email: authEmailEl.value, password: authPassEl.value });
    } else {
      await party.login({ email: authEmailEl.value, password: authPassEl.value });
    }
    authPassEl.value = '';
    updateAuthUI();
    const invite = linked('party')?.toUpperCase();
    if (invite) openInvite(invite);
  } catch (err) {
    authMsgEl.textContent = err.message || 'Could not log in.';
  } finally {
    btnAuthSubmit.disabled = false;
  }
});

btnCreateParty.addEventListener('click', async () => {
  partyHomeMsgEl.textContent = 'Creating party…';
  partyHomeMsgEl.classList.remove('is-ok');
  btnCreateParty.disabled = true;
  try {
    await party.createParty();
    setAddress('party');
    partyHomeMsgEl.textContent = '';
  } catch (err) {
    setPartyMessage(err.message || 'Could not create the party.');
    btnCreateParty.disabled = false;
  }
});

$('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  partyHomeMsgEl.textContent = 'Joining party…';
  partyHomeMsgEl.classList.remove('is-ok');
  btnJoinParty.disabled = true;
  try {
    await party.joinParty(partyCodeInput.value);
    setAddress('party');
    partyCodeInput.value = '';
    partyHomeMsgEl.textContent = '';
    showToast('Joined party', true, 1100);
  } catch (err) {
    setPartyMessage(err.message || 'Could not join the party.');
    btnJoinParty.disabled = false;
  }
});

$('btnLeaveParty').addEventListener('click', () => {
  party.leaveParty();
  partyHomeEl.hidden = false;
  partyRoomEl.hidden = true;
  partyHomeMsgEl.textContent = 'You left the party.';
  updatePartyUI();
});

$('btnLogout').addEventListener('click', () => {
  party.logout();
  authMode = 'login';
  updateAuthUI();
});

$('btnCopyCode').addEventListener('click', async () => {
  const code = party.getPartyInfo()?.code || '';
  try {
    await navigator.clipboard.writeText(code);
    setPartyMessage('Party code copied.', true);
  } catch {
    setPartyMessage(`Your party code is ${code}.`, true);
  }
});

const btnInvite = $('btnCopyInvite');
let inviteTimer = 0;
btnInvite.addEventListener('click', async () => {
  const code = party.getPartyInfo()?.code;
  if (!code) return;
  const link = linkTo('party', code);
  try {
    await navigator.clipboard.writeText(link);
    btnInvite.textContent = 'Link copied';
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => { btnInvite.textContent = 'Copy invite link'; }, 2000);
  } catch {
    // the browser does not let the page copy: show the link so the driver can
    setPartyMessage(`Your invite link is ${link}`, true);
  }
});

$('btnParty').addEventListener('click', openPartyPanel);

/* ── Garage and community ────────────────────────────────── */

const garage = createGarage({
  onChange: (cfg) => {
    carConfig = cfg;
    paint = cfg.paint;
    syncBoardPaint();
    party.setPaint(paint);
  },
  onListen: (body) => audio.preview(body),
  onClose: () => {
    audio.stopPreview();
    homeEl.hidden = false;
    updateHomeCar();
    if (race.mode === 'home') enterShowcase();
  },
  onDraw: () => openBoard(),
});

const communityPanel = createCommunityPanel({
  getDriverName: () => driverName(),
  setDriverName: (name) => saveDriverName(name),
  onRace: (track) => raceCommunityTrack(track),
  onClose: () => {},
});

$('btnGarage').addEventListener('click', () => {
  homeEl.hidden = true;
  garage.open();
});
$('btnCommunity').addEventListener('click', () => {
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
  communityPanel.open();
});

function currentLayout() {
  return {
    pts: worldPts.map((p) => ({ x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100 })),
    jumps: jumpsU.slice(),
    hills: hills.map((h) => ({ u: h.u, h: h.h })),
    boosts: boostsU.slice(),
    scenery,
    collisionDamage,
  };
}

btnPost.addEventListener('click', () => {
  if (!guardTrackEdit()) return;
  if (!worldPts || !shapeMeta) return;
  communityPanel.openPost(currentLayout(), shapeMeta.lapLen, (track) => {
    // your own laps on it now count on its leaderboard
    raceSource = { id: track.id, name: track.name };
    audio.ui('success');
    showToast('Track posted', true, 1600);
    setTip(`Posted “${track.name}”. Press Drive to set the first time.`);
  });
});

/* Put a saved layout on the board exactly as it was posted, then start the race. */
function loadLayoutToBoard(layout) {
  const pts = layout.pts;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const k = Math.min((W * 0.6) / (maxX - minX || 1), (H * 0.6) / (maxZ - minZ || 1));
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  draft = [];
  buildShape(pts.map((p) => ({ x: W / 2 + (p.x - cx) * k, y: H / 2 + 10 + (p.z - cz) * k })));
  // keep the posted world points so every driver races the very same circuit
  worldPts = pts.map((p) => new THREE.Vector3(p.x, 0, p.z));
  jumpsU = (layout.jumps || []).slice();
  hills = (layout.hills || []).map((h) => ({ u: h.u, h: h.h }));
  boostsU = (layout.boosts || []).slice();
  applyScenery(layout.scenery || 'normal');
  if (typeof layout.collisionDamage === 'boolean') applyCollisionDamage(layout.collisionDamage);
  setTool('draw');
  updateToolbar();
}

function raceCommunityTrack(track) {
  if (party.inParty() && !party.isHost()) {
    showToast('The host picks the party track', true, 1600);
    return;
  }
  openBoard();
  loadLayoutToBoard(track.layout);
  raceSource = { id: track.id, name: track.name };
  setTip(`Community track: “${track.name}”. Press Drive to race it.`);
  startRace(false);
  showToast(track.name, true, 1400);
}
$('btnPartyClose').addEventListener('click', closePartyPanel);

function disposeCar(car) {
  stage.scene.remove(car.group);
  car.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

function clearRemoteCars() {
  for (const rc of remoteCars.values()) disposeCar(rc.car);
  remoteCars.clear();
}

function syncRemoteCars(ids) {
  const keep = new Set(ids);
  for (const [id, rc] of [...remoteCars.entries()]) {
    if (!keep.has(id)) {
      disposeCar(rc.car);
      remoteCars.delete(id);
    }
  }
}

/* Car colour and parts a party driver chose in their garage. */
function remoteCarConfig(state) {
  const raw = state && typeof state.config === 'object' && state.config ? state.config : {};
  const hasBody = (id) => CAR_BODIES.some((b) => b.id === id);
  const body = hasBody(raw.body) ? raw.body : (hasBody(state.body) ? state.body : 'gt');
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  return {
    body,
    rim: typeof raw.rim === 'string' ? raw.rim : undefined,
    wing: typeof raw.wing === 'string' ? raw.wing : undefined,
    livery: typeof raw.livery === 'string' ? raw.livery : undefined,
    accent: isHex(raw.accent) ? raw.accent : undefined,
    number: raw.number,
  };
}

/* Another player's car joins in the middle of a race: it appears once its shaders are built. */
function showWhenReady(car) {
  const { group } = car;
  group.visible = false;
  stage.scene.add(group);
  const show = () => { group.visible = true; };
  stage.warm(group).then(show, show);
}

function handlePartyState(state) {
  if (!state || state.id === party.selfId) return;
  if (!race.track || !['countdown', 'race', 'done'].includes(race.mode)) return;
  if (![state.x, state.y, state.z].every(Number.isFinite)) return;
  const q = Array.isArray(state.quat)
    ? new THREE.Quaternion(state.quat[0], state.quat[1], state.quat[2], state.quat[3])
    : new THREE.Quaternion().setFromAxisAngle(UP, state.yaw || 0);
  const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const paintHex = hex(state.paint) ? state.paint : '#e9e6df';
  const cfg = remoteCarConfig(state);
  const cfgKey = JSON.stringify(cfg);

  let rc = remoteCars.get(state.id);
  if (!rc) {
    const car = createCar(paintHex, cfg);
    car.setNight(isNightEnv(environment));
    car.group.position.set(state.x, state.y, state.z);
    car.group.quaternion.copy(q);
    showWhenReady(car);
    rc = {
      car,
      paint: paintHex,
      cfgKey,
      path: new Predictor(),
      ahead: 0, // metres driven since the last message, as predicted
      target: null, contact: 0, ox: 0, oz: 0,
    };
    remoteCars.set(state.id, rc);
  } else if (rc.cfgKey !== cfgKey) {
    // the driver changed body, rims, wing, livery or decal: rebuild their car where it is
    const p = rc.car.group.position.clone();
    const q0 = rc.car.group.quaternion.clone();
    const lightsOn = !!(rc.target && rc.target.lights);
    disposeCar(rc.car);
    const car = createCar(paintHex, cfg);
    car.setNight(isNightEnv(environment));
    car.setHeadlights(lightsOn);
    car.group.position.copy(p);
    car.group.quaternion.copy(q0);
    showWhenReady(car);
    rc.car = car;
    rc.cfgKey = cfgKey;
    rc.paint = paintHex;
  } else if (rc.paint !== paintHex) {
    // paint-only change: recolour in place
    rc.paint = paintHex;
    rc.car.setPaint(paintHex);
  }
  rc.progress = Number.isFinite(Number(state.progress)) ? Number(state.progress) : 0;
  rc.finished = !!state.finished;
  rc.finishTotal = Number.isFinite(Number(state.total)) ? Number(state.total) : 0;
  const clock = party.clock();
  const age = clock != null && Number.isFinite(state.at) ? clamp((clock - state.at) / 1000, 0, 1) : 0;
  rc.path.add(race.track, state, q, age, performance.now());
  rc.target = {
    speed: state.speed || 0,
    steer: state.steer || 0,
    brake: !!state.brake,
    damage: clamp(Number(state.damage) || 0, 0, 1),
    parts: readDamageParts(state.parts),
    lights: !!state.lights,
  };
}

let remoteAt = 0;
function updateRemoteCars(dt) {
  const now = performance.now();
  // after a pause the cars go on from where they stood
  const gap = now - remoteAt;
  remoteAt = now;
  const decay = Math.exp(-6 * dt);
  for (const rc of remoteCars.values()) {
    if (rc.contact > 0) rc.contact = Math.max(0, rc.contact - dt);
    rc.ox = (rc.ox || 0) * decay;
    rc.oz = (rc.oz || 0) * decay;
    const t = rc.target;
    if (!t) continue;
    if (gap > 250) rc.path.hold(gap, now);
    const at = rc.path.step(race.track, now, dt);
    rc.ahead = at.ahead;
    rc.car.group.position.set(at.x + rc.ox, at.y, at.z + rc.oz);
    rc.car.group.quaternion.copy(at.q);
    rc.car.update(dt, t.speed, t.steer);
    rc.car.setBrake(t.brake);
    rc.car.setDamage(collisionDamage ? t.damage : 0, collisionDamage ? t.parts : null);
    if (rc.lights !== t.lights) {
      rc.lights = t.lights;
      rc.car.setHeadlights(t.lights);
    }
  }
}

const rcFwd = new THREE.Vector3();

/* Player against online cars: push the cars apart, slow both and add crash damage. */
function resolveRemoteContacts(phys, dt) {
  const fwdX = Math.sin(phys.yaw);
  const fwdZ = Math.cos(phys.yaw);
  let touched = false;

  for (const rc of remoteCars.values()) {
    const t = rc.target;
    if (!t) continue;
    const p = rc.car.group.position;
    if (Math.abs(phys.pos.y - p.y) > 1.3) continue;
    rcFwd.set(0, 0, 1).applyQuaternion(rc.car.group.quaternion);
    const fl = Math.hypot(rcFwd.x, rcFwd.z) || 1;
    const rtx = rcFwd.x / fl;
    const rtz = rcFwd.z / fl;
    let hit = false;
    for (const aOff of CAR_CIRCLES) {
      const ax = phys.pos.x + fwdX * aOff;
      const az = phys.pos.z + fwdZ * aOff;
      for (const bOff of CAR_CIRCLES) {
        const bx = p.x + rtx * bOff;
        const bz = p.z + rtz * bOff;
        const dx = ax - bx;
        const dz = az - bz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= CAR_GAP * CAR_GAP || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const pen = CAR_GAP - d;
        phys.pos.x += nx * pen * 0.55;
        phys.pos.z += nz * pen * 0.55;
        rc.ox = (rc.ox || 0) - nx * pen * 0.45;
        rc.oz = (rc.oz || 0) - nz * pen * 0.45;
        if ((rc.contact || 0) <= 0) {
          const closing = Math.max(0, -(phys.vel.x * nx + phys.vel.z * nz));
          phys.vel.x *= 0.72;
          phys.vel.z *= 0.72;
          phys.vel.x += nx * (4.2 + closing * 0.12);
          phys.vel.z += nz * (4.2 + closing * 0.12);
          phys.collide = Math.max(phys.collide, Math.min(0.45, 0.2 + closing * 0.015));
          phys.events.hit = Math.max(phys.events.hit, 8 + closing * 0.5);
          phys.addDamage(clamp(0.06 + closing * 0.007, 0.06, 0.24), -nx, -nz);
          // the other driver also takes the hit on their own screen; slow their car here too
          t.speed *= 0.72;
          rc.contact = 0.4;
        }
        hit = true;
        break;
      }
      if (hit) break;
    }
    if (hit) touched = true;
  }

  if (touched) {
    let info = race.track.nearest(phys.pos, phys.hint);
    const reach = phys.bodyReach(info);
    let wallLat = race.track.limit - reach;
    const pit = race.track.pitInfoAt(info.s);
    if (Math.sign(info.lateral) === race.track.pitSide && pit.active) {
      wallLat = Math.max(wallLat, pit.outer - reach);
    }
    if (Math.abs(info.lateral) > wallLat) {
      const side = Math.sign(info.lateral);
      phys.pos.x = info.x + info.rx * wallLat * side;
      phys.pos.z = info.z + info.rz * wallLat * side;
      info = race.track.nearest(phys.pos, phys.hint);
    }
    if (!phys.air) phys.pos.y = info.y + race.track.rampAt(info.s, info.lateral).h;
    phys.info = info;
    phys.hint = info.index;
    phys.offTrack = Math.abs(info.lateral) > race.track.halfWidth + 1.1
      && !race.track.inPit(info.s, info.lateral);
  }
}

function handlePartySettings(settings) {
  if (!settings || party.isHost()) return;
  if (typeof settings.environment === 'string') applyEnvironment(settings.environment, false);
  if (typeof settings.scenery === 'string') applyScenery(settings.scenery, false);
  if (typeof settings.aiEnabled === 'boolean') applyAI(settings.aiEnabled, false);
  if (typeof settings.difficulty === 'string' && DIFFICULTY[settings.difficulty]) {
    applyDifficulty(settings.difficulty, false);
  }
  if (typeof settings.collisionDamage === 'boolean') applyCollisionDamage(settings.collisionDamage, false);
  if (Number.isFinite(settings.laps)) applyLaps(settings.laps, false);
}

function handlePartyRestart() {
  if (party.isHost()) return;
  if (race.track) {
    restartRace(true);
  } else if (lastPartyStart) {
    handlePartyStart(lastPartyStart);
  }
}

function handlePartyStart(payload) {
  if (!payload || !Array.isArray(payload.pts) || payload.pts.length < 3) return;
  if (party.isHost()) return;
  lastPartyStart = payload;
  partyPanel.hidden = true;
  homeEl.hidden = true;
  settingsEl.hidden = true;
  homeMenuEl.hidden = false;
  if (payload.env) applyEnvironment(payload.env, false);
  if (payload.scenery) applyScenery(payload.scenery, false);
  if (typeof payload.collisionDamage === 'boolean') applyCollisionDamage(payload.collisionDamage, false);
  if (typeof payload.aiEnabled === 'boolean') applyAI(payload.aiEnabled, false);
  if (typeof payload.difficulty === 'string' && DIFFICULTY[payload.difficulty]) {
    applyDifficulty(payload.difficulty, false);
  }
  if (Number.isFinite(payload.laps)) applyLaps(payload.laps, false);
  lockTrackControls();
  worldPts = payload.pts.map((p) => new THREE.Vector3(p.x, 0, p.z));
  const frac = (u) => Number.isFinite(u) && u >= 0 && u < 1;
  jumpsU = Array.isArray(payload.jumps) ? payload.jumps.filter(frac).slice(0, MAX_JUMPS) : [];
  boostsU = Array.isArray(payload.boosts) ? payload.boosts.filter(frac).slice(0, MAX_BOOSTS) : [];
  hills = Array.isArray(payload.hills)
    ? payload.hills
      .filter((h) => h && frac(h.u) && Object.values(HILL_HEIGHTS).includes(h.h))
      .slice(0, MAX_HILLS)
      .map((h) => ({ u: h.u, h: h.h }))
    : [];
  raceSource = null;
  shapePx = null;
  shapeMeta = null;
  previewPx = null;
  draft = [];
  btnDrive.disabled = false;
  startRace(true);
  showToast('Party race: loading track', true, 12000);
}

/* ── Camera + visuals ────────────────────────────────────── */

const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpT = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const fpPos = new THREE.Vector3();
const fpLook = new THREE.Vector3();
// the smoothed chase position lives apart from the camera so a look back never drags it
const chasePos = new THREE.Vector3();

function updateCamera(dt) {
  const phys = race.phys;
  const cam = stage.camera;
  const fwdX = Math.sin(phys.yaw);
  const fwdZ = Math.cos(phys.yaw);

  if (race.shot) {
    updateChase(dt, phys, fwdX, fwdZ);
    race.shot.film(cam);
    return;
  }

  if (race.lookBack && race.car) {
    updateChase(dt, phys, fwdX, fwdZ);
    race.car.group.updateMatrixWorld(true);
    if (cameraMode !== 'chase') {
      // a rear camera just behind the tail, like a mirror view
      fpPos.set(0, 1.35, -2.9);
      fpLook.set(-phys.steer * 1.2, 1.0, -20);
    } else {
      // ahead of the nose looking back over the car at whoever is chasing
      fpPos.set(0, 2.7, 7.2);
      fpLook.set(0, 1.3, -14);
    }
    race.car.group.localToWorld(fpPos);
    race.car.group.localToWorld(fpLook);
    cam.position.copy(fpPos);
    cam.lookAt(fpLook);
    cam.fov += (66 - cam.fov) * Math.min(1, dt * 6);
    cam.updateProjectionMatrix();
    return;
  }

  if (cameraMode === 'cockpit' && race.car && race.cockpitEye) {
    updateChase(dt, phys, fwdX, fwdZ);
    // in the driver's seat: behind the wheel and the windshield, glancing into turns
    race.car.group.updateMatrixWorld(true);
    const eye = race.cockpitEye;
    fpPos.copy(eye);
    race.car.group.localToWorld(fpPos);
    fpLook.set(eye.x + phys.steer * 0.9, eye.y - 0.3, eye.z + 12);
    race.car.group.localToWorld(fpLook);
    cam.position.copy(fpPos);
    if (phys.collide > 0) {
      const shake = phys.collide * 0.5;
      cam.position.x += (Math.random() - 0.5) * shake;
      cam.position.y += (Math.random() - 0.5) * shake * 0.6;
    }
    cam.lookAt(fpLook);
    // the open single-seater keeps a wide view; a closed cabin looks natural when narrower
    const fovTarget = (race.car.bodyId === 'formula' ? 70 : 58) + Math.min(6, phys.speed * 0.06);
    cam.fov += (fovTarget - cam.fov) * Math.min(1, dt * 5);
    cam.updateProjectionMatrix();
    return;
  }

  if (cameraMode === 'first' && race.car) {
    updateChase(dt, phys, fwdX, fwdZ);
    // first-person hood camera: just ahead of the glass so the bonnet leads the view
    race.car.group.updateMatrixWorld(true);
    fpPos.copy(race.car.eye || fpPos.set(0, 1.17, 0.95));
    race.car.group.localToWorld(fpPos);
    fpLook.set(phys.steer * 1.3, 1.0, 14);
    race.car.group.localToWorld(fpLook);
    // lock to the car: any lag leaves the camera behind the glass at speed
    cam.position.copy(fpPos);
    if (phys.collide > 0) {
      const shake = phys.collide * 1.1;
      cam.position.x += (Math.random() - 0.5) * shake;
      cam.position.y += (Math.random() - 0.5) * shake * 0.6;
    }
    cam.lookAt(fpLook);
    const fovTarget = 68 + Math.min(16, phys.speed * 0.16);
    cam.fov += (fovTarget - cam.fov) * Math.min(1, dt * 5);
    cam.updateProjectionMatrix();
    return;
  }

  updateChase(dt, phys, fwdX, fwdZ);
  cam.position.copy(chasePos);

  if (phys.collide > 0) {
    const shake = phys.collide * 1.6;
    cam.position.x += (Math.random() - 0.5) * shake;
    cam.position.y += (Math.random() - 0.5) * shake * 0.6;
  }

  const ahead = 11 + phys.speed * 0.06;
  lookAt.set(phys.pos.x + fwdX * ahead, phys.pos.y + 1.4, phys.pos.z + fwdZ * ahead);
  cam.lookAt(lookAt);

  const fovTarget = 62 + Math.min(18, phys.speed * 0.2);
  cam.fov += (fovTarget - cam.fov) * Math.min(1, dt * 4);
  cam.updateProjectionMatrix();
}

/* Move the smoothed chase point behind the car (used even while looking back). */
function updateChase(dt, phys, fwdX, fwdZ) {
  const behind = 8.6 + Math.min(2.6, phys.speed * 0.032);
  const height = 3.4 + Math.min(0.9, phys.speed * 0.011);

  // the smoothing below trails the target by speed / 8 m; lead the target by most of that
  // so the camera still eases back at speed but stays close to the car
  let desiredX = phys.pos.x - fwdX * behind + phys.vel.x * 0.09;
  let desiredZ = phys.pos.z - fwdZ * behind + phys.vel.z * 0.09;
  const under = race.track.nearest(new THREE.Vector3(desiredX, 0, desiredZ), phys.info.index);
  // keep the chase camera inside the barriers so walls and buildings never come between it and the car
  let camLat = race.track.limit - 0.6;
  const camPit = race.track.pitInfoAt(under.s);
  if (camPit.active && Math.sign(under.lateral) === race.track.pitSide) {
    // in the pit lane the camera follows the car past the pit wall
    camLat = Math.max(camLat, camPit.outer - 0.3);
  }
  if (Math.abs(under.lateral) > camLat) {
    const pull = Math.abs(under.lateral) - camLat;
    const side = Math.sign(under.lateral);
    desiredX -= under.rx * side * pull;
    desiredZ -= under.rz * side * pull;
  }

  const lerp = 1 - Math.exp(-8 * dt);
  chasePos.x += (desiredX - chasePos.x) * lerp;
  chasePos.z += (desiredZ - chasePos.z) * lerp;
  const targetY = Math.max(phys.pos.y + height, under.y + 1.6);
  chasePos.y += (targetY - chasePos.y) * (1 - Math.exp(-4.5 * dt));
}

function placeCar(dt, input) {
  const phys = race.phys;
  const car = race.car;
  const info = phys.info;

  tmpT.set(info.tx, info.ty + Math.tan(phys.pitch), info.tz).normalize();
  tmpR.set(info.rx, 0, info.rz).normalize();
  tmpUp.crossVectors(tmpT, tmpR).normalize();
  tmpM.makeBasis(tmpR, tmpUp, tmpT);
  tmpQ.setFromRotationMatrix(tmpM);

  const trackYaw = Math.atan2(info.tx, info.tz);
  tmpQ2.setFromAxisAngle(UP, phys.yaw - trackYaw);
  car.group.quaternion.copy(tmpQ).multiply(tmpQ2);
  car.group.position.copy(phys.pos);

  car.update(dt, phys.forwardSpeed, phys.steer);
  car.setBrake(input.brake === 1 || input.handbrake);
}

/* Write to the page only when the text is new, so the browser has no layout work on other frames. */
function setText(el, text) {
  if (el.shownText === text && el.textContent === text) return;
  el.shownText = text;
  el.textContent = text;
}

function updateHud() {
  const phys = race.phys;
  const kmh = phys.speed * 3.6;
  const reversed = phys.forwardSpeed < -0.5;
  setText(speedEl, String(Math.round(kmh)));

  let gear = 'N';
  if (reversed) gear = 'R';
  else if (race.gear > 0) gear = String(race.gear);
  setText(gearEl, gear);

  // the rev counter shows what you hear
  const revs = Math.max(0.08, race.revs);
  drawGauge(revs);
  drawMinimap();
  if (cameraMode === 'cockpit' && race.car) {
    race.car.updateCockpit({
      steer: phys.steer,
      kmh,
      gear,
      rpm: revs,
      damage: collisionDamage ? phys.damage : 0,
      lights: headlights,
      pit: phys.inPit,
      night: isNightEnv(environment),
    });
  }

  offTrackEl.classList.toggle('show', phys.offTrack && race.mode === 'race');
  setText(damagePctEl, `${Math.round((collisionDamage ? phys.damage : 0) * 100)}%`);
  updateDamageReport(phys);

  if (race.rivals) {
    const { place, field } = raceStandings();
    setText(posEl, field > 1
      ? `${place} / ${field}`
      : (party.inParty() ? 'Party' : '—'));
  }

  setText(lapTimeEl, fmt(race.lapClock));
}

/* ── Race sound ──────────────────────────────────────────── */

const rivalSound = [];

/* Zone damage from a peer; null if missing or malformed. */
function readDamageParts(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const k of DAMAGE_ZONES) out[k] = clamp(Number(raw[k]) || 0, 0, 1);
  return out;
}

// a zone shows up in the HUD once it is this damaged
const PART_SHOW = 0.15;
const PART_NOTES = [
  ['fl', 'Front-left wheel: steering pulls left'],
  ['fr', 'Front-right wheel: steering pulls right'],
  ['rear', 'Rear wing: less power'],
  ['front', 'Nose: lower top speed'],
  ['rl', 'Rear-left wheel: wheelspin'],
  ['rr', 'Rear-right wheel: wheelspin'],
];
let damageReportText = '';

function updateDamageReport(phys) {
  let text = '';
  if (collisionDamage && race.mode === 'race' && !phys.servicing) {
    const lines = PART_NOTES
      .filter(([k]) => phys.parts[k] >= PART_SHOW)
      .sort((a, b) => phys.parts[b[0]] - phys.parts[a[0]])
      .slice(0, 3)
      .map(([k, note]) => `${note} ${Math.round(phys.parts[k] * 100)}%`);
    text = lines.join('\n');
  }
  if (text === damageReportText) return;
  damageReportText = text;
  damageReportEl.textContent = text;
  damageReportEl.hidden = !text;
}

function updatePitHud() {
  const phys = race.phys;
  if (!phys || race.mode !== 'race' || !phys.inPit) {
    pitStatusEl.hidden = true;
    pitStatusEl.classList.remove('repairing');
    return;
  }
  pitStatusEl.hidden = false;
  if (phys.servicing) {
    pitStatusEl.textContent = `Pit stop: repairing, ${phys.pitTimer.toFixed(1)}s`;
    pitStatusEl.classList.add('repairing');
  } else if (phys.pitDone) {
    pitStatusEl.textContent = 'Pit stop complete. Go!';
    pitStatusEl.classList.add('repairing');
  } else if (phys.pitBox) {
    const need = phys.damageEnabled && phys.damage > 0.001;
    pitStatusEl.textContent = need ? 'Pit stop: slow down to stop' : 'Pit stop: no damage';
    pitStatusEl.classList.remove('repairing');
  } else {
    pitStatusEl.textContent = 'Pit lane: speed limit';
    pitStatusEl.classList.remove('repairing');
  }
}

/* Another car, as the player hears it: how far, on which side, and coming or going. */
function hearCar(other, speed, now) {
  const { phys } = race;
  const p = other.car.group.position;
  const dx = p.x - phys.pos.x;
  const dz = p.z - phys.pos.z;
  const d = Math.hypot(dx, dz);
  const dt = (now - (other.heardAt || 0)) / 1000;
  const away = dt > 0 && dt < 0.3 ? (d - other.heardD) / dt : 0;
  other.away = (other.away || 0) + (away - (other.away || 0)) * 0.15;
  other.heardAt = now;
  other.heardD = d;
  if (d > 90) return;
  const side = (dx * Math.cos(phys.yaw) - dz * Math.sin(phys.yaw)) / Math.max(d, 1);
  rivalSound.push({ key: other, body: other.car.bodyId, distance: d, speed: Math.abs(speed || 0), away: other.away, pan: clamp(side * 0.9, -1, 1) });
}

let soundClock = 0;
function updateRaceAudio(input) {
  const phys = race.phys;
  const ev = phys.events;
  const driving = race.mode === 'race' || race.mode === 'done';
  const kmh = phys.speed * 3.6;
  const reversed = phys.forwardSpeed < -0.5;
  const gear = reversed ? -1 : gearAt(kmh, race.gear);
  if (gear !== race.gear && gear > 0 && race.gear > 0) audio.shift(gear > race.gear);
  race.gear = gear;
  race.revs = revsAt(kmh, gear, reversed ? 0 : input.throttle);

  // 30 changes a second are enough for the ear; the sound engine glides between them
  const now = performance.now();
  if (now - soundClock > 28) {
    soundClock = now;
    audio.updateCar({
      speed: phys.speed,
      revs: race.revs,
      gear,
      throttle: driving ? input.throttle : (race.mode === 'countdown' ? input.throttle : 0),
      brake: input.brake,
      slip: phys.air ? 0 : Math.min(1, phys.slip * Math.min(1, phys.speed / 14)),
      offTrack: phys.offTrack,
      air: phys.air,
      boost: phys.boost > 0,
    });
  }

  const wallHit = ev.hit > 1.5;
  if (wallHit) audio.impact(clamp(ev.hit / 26, 0.1, 1));
  if (ev.land > 2) audio.land(clamp(ev.land / 12, 0.1, 1));
  if (ev.boost) audio.boostPad();
  ev.hit = 0;
  ev.land = 0;
  ev.boost = false;
  ev.takeoff = false;

  // rivals bump the player through their own code; listen for the shake it leaves
  if (!wallHit && phys.collide > (race.lastCollide || 0) + 0.05) audio.impact(clamp(phys.collide * 2, 0.15, 0.8));
  race.lastCollide = phys.collide;

  if (scenery === 'daytona') {
    // the stands run round the outside of the loop
    const out = phys.info.lateral * race.track.outsideSide;
    audio.setCrowdProximity(clamp(0.55 + out / (race.track.limit * 2), 0, 1));
  }

  // the low, soft sound of looking back also suits slow motion
  audio.setLookBack(race.lookBack || !!race.shot);

  rivalSound.length = 0;
  if (race.rivals) {
    for (const rv of race.rivals.rivals) hearCar(rv, rv.speed, now);
  }
  for (const rc of remoteCars.values()) if (rc.target) hearCar(rc, rc.target.speed, now);
  rivalSound.sort((a, b) => a.distance - b.distance);
  audio.updateRivals(rivalSound.slice(0, 3));
}

/* Which music plays: none from the loading screen to the start signal, and none while the
   fanfare sounds. */
let doneAt = 0;
function updateSong(now) {
  const mode = race.mode === 'paused' ? race.resumeMode || 'race' : race.mode;
  if (mode !== 'done') doneAt = 0;
  else doneAt ||= now;
  if (mode === 'race') audio.setSong('race', race.mode === 'paused');
  else if (mode === 'countdown' || (doneAt && now - doneAt < 4200)) audio.setSong(null);
  else audio.setSong('menu');
}

/* ── Main loop ───────────────────────────────────────────── */

/* The game drives in the finish picture, then parks the car at the side of the road. */
function afterLine(real) {
  const { phys, shot, track } = race;
  if (shot) {
    race.cruise = 24;
    // over the line the car slows down for the bend ahead
    const target = shot.crossed ? Math.min(30, bendSpeed(track, phys.info.s)) : 200;
    return autopilot(track, phys, target, shot.lat);
  }
  race.cruise = Math.max(0, (race.cruise ?? 24) - real * 3.2);
  const edge = (phys.info.lateral < 0 ? -1 : 1) * (track.halfWidth - 1.7);
  // in the pit lane the car stays in its lane: the pit wall is between it and the road
  return autopilot(track, phys, Math.min(race.cruise, bendSpeed(track, phys.info.s)), phys.inPit ? phys.info.lateral : edge);
}

function update(real) {
  if (race.loading) return;
  if (race.shot?.done) openResults();
  else if (race.shot?.lost) endShot();
  const { shot } = race;
  const dt = shot ? shot.step(real) : real;
  const input = shot || race.mode === 'done' ? afterLine(real) : readInput();

  if (race.mode === 'countdown') {
    race.countdown -= dt;
    const elapsed = 3.6 - race.countdown;
    const step = Math.floor(elapsed / 0.9);

    if (step !== race.stage) {
      race.stage = step;
      if (step < 3) {
        showToast(String(3 - step), false, 900);
        audio.countdown(3 - step);
      } else {
        showToast('Go', false, 800);
        audio.countdown(0);
        audio.crowdCheer(0.8);
        race.mode = 'race';
        race.lapClock = 0;
        race.lastS = race.phys.info.s;
        resetSectors();
      }
    }

    // hold the car still on the line until the lights go out
    race.phys.vel.set(0, 0, 0);
  } else if (race.mode === 'done') {
    race.phys.update(dt, input);
    holdRoad(race.track, race.phys, dt);
    // brake hard once the picture is over, so a fast finish on a bend does not end in the wall
    if (!shot && race.phys.speed > 24) race.phys.vel.multiplyScalar(Math.exp(-2.4 * dt));
    if (race.cruise <= 0 && race.phys.speed < 4) race.phys.vel.multiplyScalar(Math.exp(-6 * dt));
  } else if (race.mode === 'race') {
    const toLine = race.track.length - race.distance;
    if (!shot && race.lap === race.laps && race.sector === 2 && finishShot && !calmMotion?.matches
      && toLine < shotLead(race.phys)) startShot(toLine);
    race.phys.update(dt, input);
    if (race.shot) holdRoad(race.track, race.phys, dt);
    race.lapClock += dt;

    const phys = race.phys;
    const L = race.track.length;
    let ds = phys.info.s - race.lastS;
    if (ds > L / 2) ds -= L;
    if (ds < -L / 2) ds += L;
    race.lastS = phys.info.s;
    if (ds > 0) {
      race.distance += ds;
      race.progress += ds;
    }

    // sector splits at each third of the lap; the third one is the line
    while (race.distance >= ((race.sector + 1) * L) / 3) {
      const last = race.sector === 2;
      completeSector();
      if (last) {
        race.distance -= L;
        finishLap();
      }
      if (race.mode !== 'race') break;
    }
    race.topSpeed = Math.max(race.topSpeed, phys.speed);
  }

  if (race.rivals && (race.mode === 'race' || race.mode === 'done')) {
    race.rivals.update(dt);
  }
  if (race.mode === 'race' && race.rivals) {
    race.rivals.resolvePlayerContact(race.phys);
  }

  if (race.phys) {
    race.lookBack = keys.has('KeyB') && ['countdown', 'race', 'done'].includes(race.mode);
    lookBackEl.classList.toggle('show', race.lookBack);
    placeCar(dt, input);
    updateRaceAudio(input);
    race.track.update(dt, stage.camera.position);

    // co-op: send our pose about 15 times a second and smooth the others
    partyClock += real;
    if (party.inParty() && ['countdown', 'race', 'done'].includes(race.mode) && partyClock >= 0.066) {
      partyClock = 0;
      const q = race.car.group.quaternion;
      const { vel, vy, air } = race.phys;
      const rate = dt / real; // the finish picture runs in slow motion
      party.sendState({
        at: party.clock(),
        vel: [vel.x * rate, air ? vy * rate : 0, vel.z * rate],
        air,
        x: race.phys.pos.x, y: race.phys.pos.y, z: race.phys.pos.z,
        yaw: race.phys.yaw,
        speed: race.phys.forwardSpeed,
        steer: race.phys.steer,
        brake: input.brake === 1 || input.handbrake,
        quat: [q.x, q.y, q.z, q.w],
        body: carConfig.body,
        paint,
        config: {
          body: carConfig.body,
          rim: carConfig.rim,
          wing: carConfig.wing,
          livery: carConfig.livery,
          accent: carConfig.accent,
          number: carConfig.number,
        },
        damage: race.phys.damage,
        parts: race.phys.parts,
        lights: headlights,
        progress: race.progress,
        finished: race.mode === 'done',
        total: race.total,
      });
    }
    updateRemoteCars(real);
    if (race.mode === 'race') resolveRemoteContacts(race.phys, dt);
    if (race.car) race.car.setDamage(collisionDamage ? race.phys.damage : 0, collisionDamage ? race.phys.parts : null);
    updatePitHud();

    updateCamera(dt);
    updateHud();
    stage.setSunTarget(race.phys.pos);
  }

  stage.update(dt);
  setCarDetail();
  if (race.car) race.car.renderMirrors(stage.renderer, stage.scene, mirrorRate());
  stage.render();
}

function warmCockpit() {
  const root = race.car?.prepareCockpit();
  if (root) stage.warm(root).catch(() => { /* the shaders then compile when they are first used */ });
}

/* The graphics chip only gets ready for a view when the view is really drawn: draw the
   cockpit and its mirror once, out of sight, so the first look inside does not stop the game. */
function rehearseCockpit() {
  if (!race.car || race.car.cockpitShown) return;
  race.car.setCockpit(true);
  race.car.renderMirrors(stage.renderer, stage.scene, mirrorRate());
  stage.rehearse();
  race.car.setCockpit(false);
}

/* The mirror picture is drawn once per this many frames; 0 is off. */
const mirrorRate = () => ({ low: 0, medium: 3, high: 2 }[quality] ?? 0);

/* Cars far down the road drop the small wheel parts. */
function setCarDetail() {
  const eye = stage.camera.position;
  if (race.rivals) for (const rv of race.rivals.rivals) rv.car.setDistance(rv.car.group.position.distanceTo(eye));
  for (const rc of remoteCars.values()) rc.car.setDistance(rc.car.group.position.distanceTo(eye));
}

let prev = performance.now();
let idleFrames = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
  prev = now;

  if (race.mode === 'menu') {
    drawBoard(now);
  } else if (race.mode === 'home' || race.mode === 'paused') {
    // the picture behind the pause menu stands still: a few frames a second keep it correct
    const skip = race.mode === 'paused' && idleFrames++ % 6 !== 0;
    if ((race.track || showcase.ready) && !garage.isOpen && !skip) {
      showcase.update(dt);
      stage.update(dt);
      stage.render(race.mode === 'home');
    }
  } else {
    update(dt);
    if (fps.on) countFps(now);
  }
  updateSong(now);

  requestAnimationFrame(frame);
}

/* ── Boot ────────────────────────────────────────────────── */

resize();
window.addEventListener('resize', resize);
applyQuality(quality);
applyAI(aiEnabled);
applyDifficulty(difficulty);
applyEnvironment(environment);
applyScenery(scenery);
applyCollisionDamage(collisionDamage);
applyLaps(laps);
applyHeadlights(headlights);
applySound(soundOn, volume);
for (const kind of Object.keys(mix)) applyMix(kind, mix[kind]);
audio.prepare();
applyFps(fps.on);
applyFinishShot(finishShot);
syncBoardPaint();
party.restoreSession();
if (party.session) party.setPaint(paint);
updateAuthUI();
lockTrackControls();
setTip('Drag a loop on the map, or press Random track');
race.mode = 'home';
showHome(false);
requestAnimationFrame(frame);
if (window.location.hash === '#owner') communityPanel.openOwner();
else openLink();

/* Open what the address points at: a community track or a party. */
function openLink() {
  const track = linked('track');
  const code = linked('party')?.toUpperCase();
  if (!track && !code) return;
  if (garage.isOpen) garage.close();
  partyPanel.hidden = true;
  communityPanel.closePost();
  if (race.mode !== 'home') showHome(false);
  if (track) communityPanel.openTrack(track);
  else {
    if (communityPanel.isOpen) communityPanel.close(false);
    openInvite(code);
  }
}
// a link that is put in the address bar while the game is already open
window.addEventListener('hashchange', openLink);

// small debug handle for in-page checks; dev server only, stripped from builds
if (import.meta.env.DEV) {
  globalThis.__tf = {
    race, party, remoteCars, stage, audio, community, keys, frame, garage,
    get carConfig() { return carConfig; },
    get hills() { return hills; },
    get boostsU() { return boostsU; },
    get environment() { return environment; },
    get scenery() { return scenery; },
    get aiEnabled() { return aiEnabled; },
    get difficulty() { return difficulty; },
    get collisionDamage() { return collisionDamage; },
    get previewPx() { return previewPx; },
    get jumpsU() { return jumpsU; },
  };
}
