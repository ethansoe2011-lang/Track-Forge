import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const SUN_DIR = new THREE.Vector3(0.5, 0.62, -0.42).normalize();

/* Environment presets: sky, light, fog, clouds, weather and road feel. */
export const ENVIRONMENTS = {
  sunny: {
    label: 'Sunny',
    top: '#2f6fbd', mid: '#8db6d9', horizon: '#dbe7ee', below: '#6c7b81',
    glow: '#ffd29a', glowAmt: 0.2, sunDir: [0.5, 0.62, -0.42], sunColor: '#fff0d6', sunIntensity: 3.2,
    hemiSky: '#d2e6f5', hemiGround: '#2f3d24', hemiIntensity: 0.6,
    exposure: 1.08, fog: '#c4d5e1', fogNear: 260, fogFar: 1650,
    cloudColor: '#f4f7fb', cloudOpacity: 0.88, cloudDensity: 0.72, clouds: true,
    rain: 0, snow: 0, bloom: 0.42, envIntensity: 1.0, stars: 0, sunDisc: 5.0,
  },
  cloudy: {
    label: 'Cloudy',
    top: '#566a80', mid: '#93a2b2', horizon: '#d0d6dc', below: '#727b80',
    glow: '#e8edf2', glowAmt: 0.06, sunDir: [0.32, 0.82, -0.3], sunColor: '#e8eef5', sunIntensity: 1.35,
    hemiSky: '#c8d3df', hemiGround: '#3b4438', hemiIntensity: 0.85,
    exposure: 1.0, fog: '#b8c1ca', fogNear: 170, fogFar: 1250,
    cloudColor: '#aab4bf', cloudOpacity: 0.97, cloudDensity: 1, clouds: true,
    rain: 0, snow: 0, bloom: 0.12, envIntensity: 0.95, stars: 0, sunDisc: 0.5,
  },
  rainy: {
    label: 'Rainy',
    top: '#27313d', mid: '#4c5968', horizon: '#8794a0', below: '#4a545c',
    glow: '#aebdca', glowAmt: 0.05, sunDir: [0.22, 0.76, -0.3], sunColor: '#b9c7d6', sunIntensity: 0.8,
    hemiSky: '#9fb1c4', hemiGround: '#29312c', hemiIntensity: 0.8,
    exposure: 0.96, fog: '#6b7884', fogNear: 55, fogFar: 720,
    cloudColor: '#4d5865', cloudOpacity: 0.98, cloudDensity: 1, clouds: true,
    rain: 1, snow: 0, bloom: 0.28, envIntensity: 0.85, stars: 0, sunDisc: 0,
  },
  snowy: {
    label: 'Snowy',
    top: '#9baec3', mid: '#c7d4df', horizon: '#e9eff4', below: '#c3ccd5',
    glow: '#ffffff', glowAmt: 0.08, sunDir: [0.32, 0.52, -0.36], sunColor: '#f4f8ff', sunIntensity: 1.75,
    hemiSky: '#e6f0fa', hemiGround: '#9aa6b4', hemiIntensity: 0.95,
    exposure: 1.02, fog: '#d5dee6', fogNear: 45, fogFar: 700,
    cloudColor: '#dde4ec', cloudOpacity: 0.95, cloudDensity: 0.95, clouds: true,
    rain: 0, snow: 1, bloom: 0.16, envIntensity: 0.9, stars: 0, sunDisc: 1.2,
  },
  sunset: {
    label: 'Sunset',
    top: '#26346e', mid: '#b06474', horizon: '#ffb56a', below: '#5a3a42',
    glow: '#ffab45', glowAmt: 0.34, sunDir: [0.72, 0.15, -0.42], sunColor: '#ffb46e', sunIntensity: 3.4,
    hemiSky: '#ffc7a6', hemiGround: '#3b2d32', hemiIntensity: 0.55,
    exposure: 1.1, fog: '#e7a680', fogNear: 150, fogFar: 1600,
    cloudColor: '#ffbe9e', cloudOpacity: 0.9, cloudDensity: 0.8, clouds: true,
    rain: 0, snow: 0, bloom: 0.5, envIntensity: 1.05, stars: 0.12, sunDisc: 8.0,
  },
  evening: {
    label: 'Evening',
    top: '#040918', mid: '#101c3b', horizon: '#31416a', below: '#0a1020',
    glow: '#8fb4ff', glowAmt: 0.12, sunDir: [-0.35, 0.42, 0.45], sunColor: '#9fbfff', sunIntensity: 0.72,
    hemiSky: '#3f5686', hemiGround: '#0c1018', hemiIntensity: 0.42,
    exposure: 1.06, fog: '#16213a', fogNear: 90, fogFar: 1250,
    cloudColor: '#283553', cloudOpacity: 0.6, cloudDensity: 0.55, clouds: true,
    rain: 0, snow: 0, bloom: 0.78, envIntensity: 1.35, stars: 1, sunDisc: 2.4,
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
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
      varying vec3 vDir;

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
}

function buildClouds() {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf3f7fb,
    fog: false,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const clusters = [];
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 + Math.random() * 0.22;
    const dist = 560 + Math.random() * 720;
    const cluster = new THREE.Group();
    const puffs = 5 + Math.floor(Math.random() * 5);
    for (let j = 0; j < puffs; j++) {
      const puff = new THREE.Mesh(geo, mat);
      puff.position.set((Math.random() - 0.5) * 110, (Math.random() - 0.5) * 15, (Math.random() - 0.5) * 48);
      const s = 16 + Math.random() * 23;
      puff.scale.set(s * 1.5, s * 0.62, s);
      cluster.add(puff);
    }
    cluster.position.set(Math.cos(angle) * dist, 150 + Math.random() * 170, Math.sin(angle) * dist);
    cluster.rotation.y = Math.random() * Math.PI;
    group.add(cluster);
    clusters.push(cluster);
  }
  return { group, mat, clusters };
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
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const cloudData = buildClouds();
  scene.add(cloudData.group);
  const { group: clouds, mat: cloudMat, clusters: cloudClusters } = cloudData;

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
  sun.shadow.normalBias = 0.035;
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget = null;
  const sunDir = SUN_DIR.clone();

  function refreshEnvironmentMap() {
    const next = pmrem.fromScene(envScene, 0.03);
    scene.environment = next.texture;
    if (envTarget) envTarget.dispose();
    envTarget = next;
  }

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.42,
    0.6,
    1.0,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const resizeTargets = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
  };
  window.addEventListener('resize', resizeTargets);

  const QUALITY = {
    low: { pixelRatio: 0.7, shadows: false, shadowSize: 512, bloom: false, clouds: false },
    medium: { pixelRatio: 1, shadows: true, shadowSize: 1024, bloom: false, clouds: true },
    high: { pixelRatio: 'max', shadows: true, shadowSize: 2048, bloom: true, clouds: true },
  };
  let qualityKey = 'high';
  let envKey = 'sunny';

  function applyWeatherVisibility() {
    const q = QUALITY[qualityKey];
    const e = ENVIRONMENTS[envKey];
    clouds.visible = q.clouds && e.cloudDensity > 0;
    const shown = Math.ceil(cloudClusters.length * e.cloudDensity);
    cloudClusters.forEach((c, i) => { c.visible = i < shown; });
    weather.rain.visible = e.rain > 0;
    weather.snow.visible = e.snow > 0;
    bloom.strength = e.bloom;
  }

  function setQuality(name) {
    qualityKey = QUALITY[name] ? name : 'high';
    const q = QUALITY[qualityKey];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ratio = q.pixelRatio === 'max' ? dpr : Math.min(dpr, q.pixelRatio);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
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

    cloudMat.color.set(e.cloudColor);
    cloudMat.opacity = e.cloudOpacity;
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
    weather.update(dt, camera.position);
  };

  // apply the default environment once, then the caller can switch it
  setEnvironment('sunny');
  setQuality('high');

  return {
    renderer,
    scene,
    camera,
    composer,
    sun,
    bloom,
    setSunTarget,
    setQuality,
    setEnvironment,
    getEnvironment: () => envKey,
    update,
    render: () => composer.render(),
  };
}
