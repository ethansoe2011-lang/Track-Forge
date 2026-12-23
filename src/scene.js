import * as THREE from 'three';
import { createPost } from './post.js';
import { NATURE, natureTextures } from './nature.js';

export const SUN_DIR = new THREE.Vector3(0.5, 0.62, -0.42).normalize();

/* Environment presets: sky, light, fog, clouds, weather and road feel. */
export const ENVIRONMENTS = {
  sunny: {
    label: 'Sunny',
    top: '#2a5f9e', mid: '#6f9fca', horizon: '#cfdde6', below: '#6f7a78',
    glow: '#ffe2b8', glowAmt: 0.16, sunDir: [0.55, 0.5, -0.46], sunColor: '#ffeccf', sunIntensity: 3.9,
    hemiSky: '#d3dde6', hemiGround: '#6b6850', hemiIntensity: 0.85,
    exposure: 0.92, fog: '#b7cad8', fogNear: 260, fogFar: 3400,
    cloudColor: '#ffffff', cloudShade: '#8d9db0', cloudCover: 0.46, clouds: true,
    rain: 0, snow: 0, bloom: 0.1, envIntensity: 0.95, stars: 0, sunDisc: 9.0,
  },
  cloudy: {
    label: 'Cloudy',
    top: '#6d7f93', mid: '#98a6b3', horizon: '#ccd3d8', below: '#727b80',
    glow: '#e8edf2', glowAmt: 0.06, sunDir: [0.32, 0.82, -0.3], sunColor: '#eaf0f5', sunIntensity: 1.5,
    hemiSky: '#cbd5de', hemiGround: '#54543f', hemiIntensity: 1.05,
    exposure: 0.95, fog: '#b9c2ca', fogNear: 170, fogFar: 2300,
    cloudColor: '#d9dee3', cloudShade: '#7d8893', cloudCover: 0.86, clouds: true,
    rain: 0, snow: 0, bloom: 0.08, envIntensity: 0.95, stars: 0, sunDisc: 0,
  },
  rainy: {
    label: 'Rainy',
    top: '#39434e', mid: '#5a6673', horizon: '#8b97a1', below: '#4a545c',
    glow: '#aebdca', glowAmt: 0.04, sunDir: [0.22, 0.76, -0.3], sunColor: '#bccad8', sunIntensity: 0.85,
    hemiSky: '#a3b3c3', hemiGround: '#343a30', hemiIntensity: 0.95,
    exposure: 0.95, fog: '#77848f', fogNear: 55, fogFar: 1050,
    cloudColor: '#8893a0', cloudShade: '#454f5b', cloudCover: 1, clouds: true,
    rain: 1, snow: 0, bloom: 0.2, envIntensity: 0.9, stars: 0, sunDisc: 0,
  },
  snowy: {
    label: 'Snowy',
    top: '#93a5b8', mid: '#b7c4cf', horizon: '#dfe6ec', below: '#c3ccd5',
    glow: '#ffffff', glowAmt: 0.06, sunDir: [0.32, 0.52, -0.36], sunColor: '#f7f8ff', sunIntensity: 1.7,
    hemiSky: '#d8e4f0', hemiGround: '#8f9aa8', hemiIntensity: 0.85,
    exposure: 0.88, fog: '#cdd6de', fogNear: 45, fogFar: 1050,
    cloudColor: '#e6ebf0', cloudShade: '#a5b1be', cloudCover: 0.9, clouds: true,
    rain: 0, snow: 1, bloom: 0.08, envIntensity: 0.85, stars: 0, sunDisc: 0,
  },
  sunset: {
    label: 'Sunset',
    top: '#2d3f6b', mid: '#a7788a', horizon: '#f2ab70', below: '#5a4342',
    glow: '#ffa04a', glowAmt: 0.3, sunDir: [0.72, 0.17, -0.42], sunColor: '#ffae66', sunIntensity: 3.7,
    hemiSky: '#bdb0bd', hemiGround: '#544a40', hemiIntensity: 0.8,
    exposure: 0.95, fog: '#cfa596', fogNear: 170, fogFar: 3600,
    cloudColor: '#ffc49a', cloudShade: '#6f5a78', cloudCover: 0.55, clouds: true,
    rain: 0, snow: 0, bloom: 0.26, envIntensity: 0.95, stars: 0.05, sunDisc: 10.0,
  },
  evening: {
    label: 'Evening',
    top: '#040918', mid: '#101c3b', horizon: '#31416a', below: '#0a1020',
    glow: '#8fb4ff', glowAmt: 0.12, sunDir: [-0.35, 0.42, 0.45], sunColor: '#9fbfff', sunIntensity: 0.8,
    hemiSky: '#566a94', hemiGround: '#1c2026', hemiIntensity: 0.95,
    exposure: 1.2, fog: '#17223a', fogNear: 90, fogFar: 2100,
    cloudColor: '#3d4d74', cloudShade: '#10182b', cloudCover: 0.42, clouds: true,
    rain: 0, snow: 0, bloom: 0.5, envIntensity: 1.25, stars: 1, sunDisc: 2.4,
  },
};

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uTop: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBelow: { value: new THREE.Color() },
      uGlowColor: { value: new THREE.Color('#ffd29a') },
      uGlowAmt: { value: 0.2 },
      uDisc: { value: 5.0 },
      uStars: { value: 0.0 },
      uTime: NATURE.uTime,
      tNoise: { value: natureTextures().noise },
      uCloudLit: { value: new THREE.Color('#ffffff') },
      uCloudDark: { value: new THREE.Color('#8d9db0') },
      uCover: { value: 0.45 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // the farthest depth there is: only pixels nothing else covers get the cloud work
        gl_Position.z = gl_Position.w * 0.999999;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uBelow;
      uniform vec3 uGlowColor;
      uniform float uGlowAmt;
      uniform float uDisc;
      uniform float uStars;
      uniform float uTime;
      uniform sampler2D tNoise;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudDark;
      uniform float uCover;
      varying vec3 vDir;

      // cloud thickness on a flat layer overhead: big banks, then billows, then wisps
      float cloudAt(vec2 p) {
        vec2 drift = vec2(uTime * 0.00045, uTime * 0.0002);
        vec2 w = texture2D(tNoise, p * 0.9 + drift).rg - 0.5;
        float a = texture2D(tNoise, p * 0.31 + drift).r;
        float b = texture2D(tNoise, p * 0.97 + w * 0.06 + drift * 1.6).g;
        float c = texture2D(tNoise, p * 3.1 + w * 0.1 + drift * 2.4).r;
        float d = texture2D(tNoise, p * 8.3 + drift * 3.0).b;
        return a * 0.5 + b * 0.29 + c * 0.145 + d * 0.065;
      }

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, up));
        col = mix(col, uTop, smoothstep(0.2, 0.95, up));
        float sun = max(dot(d, uSun), 0.0);
        col += uGlowColor * pow(sun, 6.0) * uGlowAmt * 3.0;
        col += vec3(1.0, 0.93, 0.82) * pow(sun, 1400.0) * uDisc;
        if (uStars > 0.001) {
          vec3 cell = floor(d * 460.0);
          float h = hash(cell);
          float star = smoothstep(0.9972, 1.0, h) * smoothstep(0.04, 0.3, d.y);
          float twinkle = 0.75 + 0.25 * sin(h * 400.0);
          col += vec3(0.85, 0.9, 1.0) * star * twinkle * uStars * 1.6;
        }
        if (uCover > 0.001 && d.y > 0.008) {
          vec2 p = d.xz / (d.y + 0.1) * 0.21;
          float lo = mix(0.66, 0.3, uCover);
          float n = cloudAt(p);
          float body = smoothstep(lo, lo + mix(0.13, 0.26, uCover), n);
          // thickness toward the sun decides how much light gets through
          vec2 toSun = normalize(uSun.xz + 1e-4) * 0.032;
          float ahead = cloudAt(p + toSun);
          float lit = clamp(0.62 + (n - ahead) * 5.0 - (n - lo) * 1.1, 0.0, 1.0);
          vec3 cc = mix(uCloudDark, uCloudLit, lit);
          // thin edges near the sun glow
          cc += uGlowColor * pow(sun, 14.0) * (1.0 - body) * 1.4;
          float haze = smoothstep(0.008, 0.16, d.y);
          col = mix(col, mix(uHorizon, cc, 0.35 + 0.65 * haze), body * haze * 0.96);
        }
        col = mix(uBelow, col, smoothstep(-0.1, 0.02, d.y));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function applySky(mat, e) {
  const u = mat.uniforms;
  u.uSun.value.set(...e.sunDir).normalize();
  u.uTop.value.set(e.top);
  u.uMid.value.set(e.mid);
  u.uHorizon.value.set(e.horizon);
  u.uBelow.value.set(e.below);
  u.uGlowColor.value.set(e.glow);
  u.uGlowAmt.value = e.glowAmt;
  u.uDisc.value = e.sunDisc;
  u.uStars.value = e.stars;
  u.uCloudLit.value.set(e.cloudColor);
  u.uCloudDark.value.set(e.cloudShade);
}

function snowSprite() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWeather() {
  const group = new THREE.Group();
  group.name = 'weather';

  // rain: short bright line streaks around the camera
  const rainCount = 1500;
  const rainOff = new Float32Array(rainCount * 4); // x, y, z, speed
  const rainPos = new Float32Array(rainCount * 6);
  for (let i = 0; i < rainCount; i++) {
    rainOff[i * 4 + 0] = (Math.random() - 0.5) * 54;
    rainOff[i * 4 + 1] = Math.random() * 32;
    rainOff[i * 4 + 2] = (Math.random() - 0.5) * 54;
    rainOff[i * 4 + 3] = 26 + Math.random() * 12;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xb9d4ec,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    fog: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  group.add(rain);

  // snow: soft flakes falling slowly
  const snowCount = 1300;
  const snowOff = new Float32Array(snowCount * 4); // x, y, z, fall speed
  const snowPos = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowOff[i * 4 + 0] = (Math.random() - 0.5) * 46;
    snowOff[i * 4 + 1] = Math.random() * 26;
    snowOff[i * 4 + 2] = (Math.random() - 0.5) * 46;
    snowOff[i * 4 + 3] = 1.6 + Math.random() * 2.2;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    color: 0xffffff,
    map: snowSprite(),
    size: 0.2,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    sizeAttenuation: true,
    fog: false,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  snow.visible = false;
  group.add(snow);

  let clock = 0;

  function update(dt, cam) {
    if (!rain.visible && !snow.visible) return;
    clock += dt;
    if (rain.visible) {
      for (let i = 0; i < rainCount; i++) {
        let y = rainOff[i * 4 + 1] - rainOff[i * 4 + 3] * dt;
        if (y < 0) y += 32;
        rainOff[i * 4 + 1] = y;
        let x = rainOff[i * 4 + 0] + 2.2 * dt;
        if (x > 27) x -= 54;
        rainOff[i * 4 + 0] = x;
        const px = cam.x + x;
        const py = cam.y - 8 + y;
        const pz = cam.z + rainOff[i * 4 + 2];
        const k = i * 6;
        rainPos[k + 0] = px;
        rainPos[k + 1] = py;
        rainPos[k + 2] = pz;
        rainPos[k + 3] = px - 0.07;
        rainPos[k + 4] = py + 1.05;
        rainPos[k + 5] = pz + 0.03;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    if (snow.visible) {
      for (let i = 0; i < snowCount; i++) {
        let y = snowOff[i * 4 + 1] - snowOff[i * 4 + 3] * dt;
        if (y < 0) y += 26;
        snowOff[i * 4 + 1] = y;
        const x = snowOff[i * 4 + 0] + Math.sin(clock * 0.8 + i * 0.37) * 0.55 * dt;
        snowOff[i * 4 + 0] = ((x + 23) % 46 + 46) % 46 - 23;
        const k = i * 3;
        snowPos[k + 0] = cam.x + snowOff[i * 4 + 0];
        snowPos[k + 1] = cam.y - 5 + y;
        snowPos[k + 2] = cam.z + snowOff[i * 4 + 2];
      }
      snowGeo.attributes.position.needsUpdate = true;
    }
  }

  return { group, rain, snow, rainMat, snowMat, update };
}

export function createStage() {
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    // the scene target has its own smoothing; a second one here only costs memory
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc4d5e1, 260, 1650);

  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.08,
    6000,
  );

  /* sky + reflection dome */
  const skyMat = skyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), skyMat);
  sky.renderOrder = 10;
  sky.frustumCulled = false;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xd2e6f5, 0x2f3d24, 0.6);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d6, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 420;
  sun.shadow.camera.left = -70;
  sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 70;
  sun.shadow.camera.bottom = -70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.2;
  scene.add(sun);
  scene.add(sun.target);

  const weather = buildWeather();
  scene.add(weather.group);

  /* environment map scene, rebuilt when the environment changes */
  const envScene = new THREE.Scene();
  const envSkyMat = skyMaterial();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), envSkyMat));
  const envSun = new THREE.Mesh(
    new THREE.SphereGeometry(8, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  envScene.add(envSun);
  const envGround = new THREE.Mesh(
    new THREE.CircleGeometry(95, 40),
    new THREE.MeshBasicMaterial({ color: 0x28321f }),
  );
  envGround.rotation.x = -Math.PI / 2;
  envGround.position.y = -6;
  envScene.add(envGround);
  // a dark treeline round the horizon gives paint and glass something real to mirror
  const envTrees = new THREE.Mesh(
    new THREE.CylinderGeometry(90, 90, 17, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x1c2618, side: THREE.BackSide }),
  );
  envTrees.position.y = -0.5;
  envScene.add(envTrees);
  // the road under the car
  const envRoad = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 180),
    new THREE.MeshBasicMaterial({ color: 0x2c2d2f }),
  );
  envRoad.rotation.x = -Math.PI / 2;
  envRoad.position.y = -5.8;
  envScene.add(envRoad);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget = null;
  const sunDir = SUN_DIR.clone();

  function refreshEnvironmentMap() {
    const next = pmrem.fromScene(envScene, 0.012);
    scene.environment = next.texture;
    if (envTarget) envTarget.dispose();
    envTarget = next;
  }

  const post = createPost(renderer, scene, camera);
  const { bloom } = post;

  // pixels: the most the scene may draw, so 4K and Retina screens do not slow the game down
  const QUALITY = {
    low: { pixelRatio: 0.7, pixels: 0.9e6, shadows: false, shadowSize: 512, bloom: false, samples: 0 },
    medium: { pixelRatio: 1, pixels: 2.1e6, shadows: true, shadowSize: 1024, bloom: false, samples: 2 },
    high: { pixelRatio: 2, pixels: 3.7e6, shadows: true, shadowSize: 2048, bloom: true, samples: 4 },
  };
  let qualityKey = 'high';
  let envKey = 'sunny';

  /* ── Drawing size: follows the window, the quality level and the measured frame rate ── */
  const pace = { scale: 1, last: 0, sum: 0, n: 0, good: 0, wait: 0, before: 0 };

  function resizeTargets() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const q = QUALITY[qualityKey];
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, q.pixelRatio, Math.sqrt(q.pixels / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    resizeScene();
  }

  function resizeScene() {
    const q = QUALITY[qualityKey];
    const ratio = renderer.getPixelRatio();
    const k = ratio * pace.scale;
    // dense screens hide edges by themselves, so two samples are enough there
    const samples = ratio >= 1.6 ? Math.min(2, q.samples) : q.samples;
    post.setSize(Math.max(2, Math.round(window.innerWidth * k)), Math.max(2, Math.round(window.innerHeight * k)), samples);
  }
  window.addEventListener('resize', resizeTargets);

  function setScale(v) {
    pace.scale = v;
    pace.good = 0;
    resizeScene();
  }

  /* Watch the frame rate and draw fewer pixels when it falls under about 50 a second.
     The size grows back slowly once frames are on time again. */
  function keepPace(now) {
    const dt = now - pace.last;
    pace.last = now;
    if (dt <= 0 || dt > 180) return;
    pace.sum += dt;
    if (++pace.n < 40) return;
    const avg = pace.sum / pace.n;
    pace.sum = 0;
    pace.n = 0;
    if (pace.before) {
      // no faster with fewer pixels: the pixels were not the problem, so give them back
      const helped = avg < pace.before * 0.96;
      pace.before = 0;
      if (!helped && avg > 20) {
        setScale(Math.min(1, pace.scale / 0.85));
        pace.wait = 30;
        return;
      }
    }
    if (pace.wait > 0) pace.wait--;
    if (avg > 20 && pace.scale > 0.56 && !pace.wait) {
      pace.before = avg;
      setScale(Math.max(0.55, pace.scale * 0.85));
    } else if (avg < 17.4 && pace.scale < 1 && ++pace.good > 12) {
      setScale(Math.min(1, pace.scale * 1.09));
    } else if (avg >= 17.4) {
      pace.good = 0;
    }
  }

  function applyWeatherVisibility() {
    const q = QUALITY[qualityKey];
    const e = ENVIRONMENTS[envKey];
    skyMat.uniforms.uCover.value = e.cloudCover;
    weather.rain.visible = e.rain > 0;
    weather.snow.visible = e.snow > 0;
    bloom.strength = e.bloom;
  }

  function setQuality(name) {
    qualityKey = QUALITY[name] ? name : 'high';
    const q = QUALITY[qualityKey];
    pace.scale = 1;
    pace.before = 0;
    resizeTargets();
    bloom.enabled = q.bloom;
    sun.castShadow = q.shadows;
    if (sun.shadow.mapSize.x !== q.shadowSize) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    applyWeatherVisibility();
    return qualityKey;
  }

  function setEnvironment(name, opts = {}) {
    envKey = ENVIRONMENTS[name] ? name : 'sunny';
    const e = ENVIRONMENTS[envKey];
    sunDir.set(...e.sunDir).normalize();

    applySky(skyMat, e);
    applySky(envSkyMat, e);
    envSkyMat.uniforms.uCover.value = e.cloudCover;
    envTrees.material.color.set(name === 'snowy' ? '#8d99a4' : '#1c2618').multiplyScalar(e.stars > 0.5 ? 0.15 : 1);
    envRoad.material.color.set(name === 'snowy' ? '#9aa4b0' : '#2f3032').multiplyScalar(e.stars > 0.5 ? 0.2 : 1);
    NATURE.uSunDir.value.copy(sunDir);
    NATURE.uSunCol.value.set(e.sunColor).multiplyScalar(e.sunIntensity * 0.32);
    NATURE.uSnow.value = e.snow ? 1 : 0;
    NATURE.uWet.value = e.rain ? 1 : 0;
    envSun.position.copy(sunDir).multiplyScalar(82);
    envSun.material.color.set(e.sunColor).multiplyScalar(e.stars > 0.5 ? 2.4 : 7.5);
    envGround.material.color.set(e.hemiGround).multiplyScalar(0.9);
    if (!opts.skipEnvMap) refreshEnvironmentMap();
    scene.environmentIntensity = e.envIntensity;

    scene.fog.color.set(e.fog);
    scene.fog.near = e.fogNear;
    scene.fog.far = e.fogFar;

    sun.color.set(e.sunColor);
    sun.intensity = e.sunIntensity;
    if (sun.target) sun.position.copy(sun.target.position).addScaledVector(sunDir, 170);
    hemi.color.set(e.hemiSky);
    hemi.groundColor.set(e.hemiGround);
    hemi.intensity = e.hemiIntensity;
    renderer.toneMappingExposure = e.exposure;

    weather.rainMat.opacity = 0.34;
    applyWeatherVisibility();
    return envKey;
  }

  const setSunTarget = (pos) => {
    sun.target.position.copy(pos);
    sun.target.updateMatrixWorld();
    sun.position.copy(pos).addScaledVector(sunDir, 170);
  };

  const update = (dt) => {
    NATURE.uTime.value += dt;
    weather.update(dt, camera.position);
  };

  // apply the default environment once, then the caller can switch it
  setEnvironment('sunny');
  setQuality('high');

  return {
    renderer,
    scene,
    camera,
    post,
    sun,
    bloom,
    setSunTarget,
    setQuality,
    setEnvironment,
    getEnvironment: () => envKey,
    getQuality: () => qualityKey,
    update,
    // timed: false for screens that skip frames on purpose
    render(timed = true) {
      if (timed) keepPace(performance.now());
      else pace.last = 0;
      post.render();
    },
    /* Compile the shaders and send the pictures of something that is not on screen yet,
       so its first frame does not make the game stop. */
    warm(object) {
      object.traverse((o) => {
        const mat = o.material;
        if (!mat || Array.isArray(mat)) return;
        for (const v of Object.values(mat)) if (v?.isTexture && v.image) renderer.initTexture(v);
      });
      return post.warm(object);
    },
    rehearse: () => post.rehearse(),
    get drawScale() { return pace.scale; },
  };
}
