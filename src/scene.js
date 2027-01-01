import * as THREE from 'three';
import { createPost } from './post.js';
import { NATURE, noiseSteps, dampness } from './nature.js';
import { runNow, runSlowly } from './steps.js';

export const SUN_DIR = new THREE.Vector3(0.5, 0.62, -0.42).normalize();

const UP = new THREE.Vector3(0, 1, 0);
const NEAR_SHADE = 62;  // metres from the middle to the side of the sharp shadow square
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SUN_FAR = 380;    // metres from that middle to the sun's camera

/* When a scene has two directional lights with shadows, the second one only lends its shadow
   map to the first: sharp shadows near the car melt into the wide ones of the whole circuit. */
{
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const from = chunk.indexOf('directionalLight = directionalLights[ i ];');
  const to = chunk.indexOf('#pragma unroll_loop_end', from);
  const end = chunk.lastIndexOf('}', to);
  if (from < 0 || end < from) console.error('scene: the shadow shader of three.js has changed');
  else {
    THREE.ShaderChunk.lights_fragment_begin = `${chunk.slice(0, from)}
    #if NUM_DIR_LIGHT_SHADOWS != 2 || UNROLLED_LOOP_INDEX != 1
      ${chunk.slice(from, end).replace(/directLight\.color \*= [^;]+;/, `
      #if NUM_DIR_LIGHT_SHADOWS == 2
        if ( directLight.visible && receiveShadow ) {
          vec2 nearAt = abs( vDirectionalShadowCoord[ 0 ].xy - 0.5 );
          vec2 wideAt = abs( vDirectionalShadowCoord[ 1 ].xy - 0.5 );
          float toWide = smoothstep( 0.4, 0.49, max( nearAt.x, nearAt.y ) );
          float lit = 0.0;
          if ( toWide < 1.0 ) lit += ( 1.0 - toWide ) * getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
          if ( toWide > 0.0 ) {
            float far = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
            lit += toWide * mix( far, 1.0, smoothstep( 0.46, 0.5, max( wideAt.x, wideAt.y ) ) );
          }
          directLight.color *= lit;
        }
      #else
        $&
      #endif`)}
    #endif
    ${chunk.slice(end)}`;
  }
}

/* The step that keeps a surface from shading itself goes along its normal. Rock faces seen from
   behind have a normal that points into the hill, so always take the side toward the sun. */
{
  const chunk = THREE.ShaderChunk.shadowmap_vertex;
  const was = 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );';
  if (!chunk.includes(was)) console.error('scene: the shadow offset shader of three.js has changed');
  THREE.ShaderChunk.shadowmap_vertex = chunk.replace(was, `
      shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias
        * ( dot( shadowWorldNormal, vec3( directionalShadowMatrix[ i ][ 0 ].z, directionalShadowMatrix[ i ][ 1 ].z, directionalShadowMatrix[ i ][ 2 ].z ) ) > 0.0 ? - 1.0 : 1.0 ), 0 );`);
}

/* One sample is enough where a material asks for it: the graphics chip blends its four texels. */
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const five = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;
  if (!five.test(chunk)) console.error('scene: the soft shadow shader of three.js has changed');
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(five, `
    #ifdef ONE_TAP
      shadow = texture( shadowMap, shadowCoord.xyz );
    #else
      $&
    #endif`);
}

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

/* The same weather, seen from the floor of a dense, damp forest: mist between the trunks that
   thickens with the distance, little light from the sky, and sun only where the leaves let it
   through. rays: how bright that sun is in the mist. */
const MIST = {
  sunny: ['#8f9777', 1], cloudy: ['#8a9893', 0.55], rainy: ['#66746f', 0.35],
  snowy: ['#b4bfc4', 0.5], sunset: ['#b08a6c', 1.1], evening: ['#15202c', 0.6],
};
const mixed = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
function inForest(name, e) {
  const [mist, rays] = MIST[name];
  const night = e.stars > 0.5;
  return {
    ...e,
    fog: mist, fogNear: 24, fogFar: e.rain || e.snow ? 250 : 330,
    horizon: mixed(mist, e.horizon, 0.15), mid: mixed(e.mid, mist, 0.8), top: mixed(e.top, mist, 0.6), below: mist,
    sunDir: name === 'sunset' ? [0.66, 0.34, -0.42] : e.sunDir,
    sunIntensity: e.sunIntensity * (night ? 1.4 : 1.5),
    hemiSky: mixed(e.hemiSky, night ? '#4d6a80' : '#9fb59a', 0.5), hemiGround: mixed(e.hemiGround, '#2c3320', 0.6),
    hemiIntensity: e.hemiIntensity * (night ? 1.7 : e.rain ? 1.55 : 0.95),
    envIntensity: e.envIntensity * 0.7,
    bloom: e.bloom + 0.06,
    rays,
  };
}
/* In the open the air is clearer: shafts only show between trees, stands and peaks. */
const RAYS = {
  normal: { sunny: 0.34, cloudy: 0.2, sunset: 0.5, evening: 0.3 },
  daytona: { sunny: 0.22, sunset: 0.5, evening: 0.35 },
  mountain: { sunny: 0.42, cloudy: 0.25, sunset: 0.45, evening: 0.4 },
};
const world = (change) => Object.fromEntries(Object.entries(ENVIRONMENTS).map(([k, e]) => [k, change(k, e)]));
const WORLDS = { forest: world(inForest) };
for (const name of Object.keys(RAYS)) WORLDS[name] = world((k, e) => ({ ...e, rays: RAYS[name][k] || 0 }));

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
      tNoise: { value: null }, // see readySky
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
  // deep enough that a cliff far toward a low sun still shades the road
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = SUN_FAR * 2;
  sun.shadow.camera.left = -NEAR_SHADE;
  sun.shadow.camera.right = NEAR_SHADE;
  sun.shadow.camera.top = NEAR_SHADE;
  sun.shadow.camera.bottom = -NEAR_SHADE;
  sun.shadow.bias = -0.0001;
  sun.shadow.radius = 2.2;
  scene.add(sun);
  scene.add(sun.target);

  /* The shade of the whole circuit. It has no light of its own: the shader reads it where the
     sharp shadows round the car end (see lights_fragment_begin above). Rock, trees and stands
     never move, so it is drawn once and not in every frame. */
  const wide = new THREE.DirectionalLight(0x000000, 1);
  wide.castShadow = true;
  wide.shadow.mapSize.set(2048, 2048);
  wide.shadow.autoUpdate = false;
  wide.shadow.radius = 1.4;
  scene.add(wide);
  scene.add(wide.target);
  const shade = { area: null, movers: null, stale: false };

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

  /* The sky needs its noise picture, and the reflections are a picture of the sky. Both wait
     until something is drawn: at once here, or in small steps in prepareSky(). */
  const SKY_BLUR = 0.012;
  let skyStale = true;
  function readySky() {
    if (!skyStale) return;
    skyStale = false;
    skyMat.uniforms.tNoise.value = envSkyMat.uniforms.tNoise.value = runNow(noiseSteps());
    const next = pmrem.fromScene(envScene, SKY_BLUR);
    scene.environment = next.texture;
    if (envTarget) envTarget.dispose();
    envTarget = next;
  }

  async function prepareSky(wanted) {
    if (!skyStale) return;
    skyMat.uniforms.tNoise.value = envSkyMat.uniforms.tNoise.value = await runSlowly(noiseSteps());
    if (!wanted()) return;
    post.compileFor(envScene);
    await shadersReady(wanted);
    if (!wanted()) return;
    if (!envTarget) {
      // a first run that only notes which shaders three.js uses to blur the reflections
      const blurs = new Set();
      pmrem._renderCube = (to, lod, material) => blurs.add(material);
      pmrem.fromScene(envScene, SKY_BLUR).dispose();
      delete pmrem._renderCube;
      await nextFrame();
      if (!wanted()) return;
      post.intoTexture(() => { for (const m of blurs) pmrem._compileMaterial(m); });
      await shadersReady(wanted);
      if (!wanted()) return;
    }
    readySky();
    await nextFrame();
  }

  const post = createPost(renderer, scene, camera);
  const { bloom } = post;

  // pixels: the most the scene may draw, so 4K and Retina screens do not slow the game down
  const QUALITY = {
    low: { pixelRatio: 0.7, pixels: 0.9e6, shadows: false, shadowSize: 512, bloom: false, samples: 0, reflect: false },
    medium: { pixelRatio: 1, pixels: 2.1e6, shadows: true, shadowSize: 1024, bloom: false, samples: 2, reflect: true },
    high: { pixelRatio: 2, pixels: 3.7e6, shadows: true, shadowSize: 2048, bloom: true, samples: 4, reflect: true },
  };
  let qualityKey = 'high';
  let envKey = 'sunny';
  let scenery = 'normal';
  const look = () => (WORLDS[scenery] || ENVIRONMENTS)[envKey];

  /* ── Drawing size: follows the window, the quality level and the measured frame rate ── */
  const pace = { scale: 1, last: 0, sum: 0, n: 0, good: 0, wait: 0, before: 0, from: 1, beat: 16.7, patience: 24, grown: false };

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
    // leaves are the dearest pixels there are, and mist hides the small loss of sharpness
    const k = ratio * pace.scale * (scenery === 'forest' ? 0.91 : 1);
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

  /* Watch the frame times and draw fewer pixels when frames come late. What is on time depends
     on the screen: 16.7 ms at 60 Hz, 8.3 ms at 120 Hz. A fast screen that gets every second or
     third frame late stutters, even at 80 frames a second. The size grows back slowly once
     frames are on time again; each time that turns out to be too much, the next try waits
     longer, because a change of size is a small hitch of its own. */
  const WINDOW = 40;
  const times = new Float32Array(WINDOW);
  function keepPace(now) {
    const dt = now - pace.last;
    pace.last = now;
    if (dt <= 0 || dt > 180) return;
    times[pace.n] = dt;
    pace.sum += dt;
    if (++pace.n < WINDOW) return;
    const avg = pace.sum / pace.n;
    pace.sum = 0;
    pace.n = 0;
    // the pace of the screen: the shortest steady frame time seen so far
    times.sort();
    pace.beat = clamp(Math.min(pace.beat, times[WINDOW >> 2]), 8, 16.7);
    const late = avg > pace.beat * 1.2;
    // for more than 60 frames a second the picture only gets a little softer
    const least = avg > 20 ? 0.55 : 0.72;
    if (pace.before) {
      const helped = avg < pace.before * 0.96;
      if (!helped && late && pace.scale > least + 0.01) {
        // a screen shows whole frames only, so a first step can be too small to see
        setScale(Math.max(least, pace.scale * 0.85));
        return;
      }
      pace.before = 0;
      if (!helped && late) {
        // no faster with fewer pixels: the pixels were not the problem, so give them back
        setScale(pace.from);
        pace.wait = pace.patience * 2;
        pace.patience = Math.min(400, pace.patience * 3);
        return;
      }
    }
    if (pace.wait > 0) pace.wait--;
    if (late && pace.scale > least + 0.01 && !pace.wait) {
      if (pace.grown) pace.patience = Math.min(400, pace.patience * 3);
      pace.grown = false;
      pace.before = avg;
      pace.from = pace.scale;
      setScale(Math.max(least, pace.scale * 0.85));
    } else if (avg < pace.beat * 1.045 && pace.scale < 1 && ++pace.good > pace.patience) {
      pace.grown = true;
      setScale(Math.min(1, pace.scale * 1.09));
    } else if (avg >= pace.beat * 1.045) {
      pace.good = 0;
    }
  }

  function applyWeatherVisibility() {
    const e = look();
    skyMat.uniforms.uCover.value = e.cloudCover;
    weather.rain.visible = e.rain > 0;
    weather.snow.visible = e.snow > 0;
    bloom.strength = e.bloom;
    applyEffects();
  }

  /* Wet roads mirror the picture, and sun in forest mist shows as shafts of light. */
  const shafts = {
    sun, wide, direction: sunDir, color: new THREE.Color(),
    floor: () => camera.position.y - 2,
  };
  function applyEffects() {
    const e = look();
    const q = QUALITY[qualityKey];
    shafts.color.set(e.sunColor).multiplyScalar(e.sunIntensity * 0.0105 * (e.rays || 0));
    post.setEffects({
      reflect: q.reflect && dampness(scenery, envKey) > 0,
      rays: q.shadows && e.rays ? shafts : null,
      steps: q.bloom ? 1 : 0.6,
    });
  }

  function setQuality(name) {
    qualityKey = QUALITY[name] ? name : 'high';
    const q = QUALITY[qualityKey];
    pace.scale = 1;
    pace.before = 0;
    applyEffects();
    resizeTargets();
    bloom.enabled = q.bloom;
    sun.castShadow = q.shadows;
    wide.visible = q.shadows;
    shade.stale = true;
    // the smallest step away from a surface that keeps it from shading itself
    sun.shadow.normalBias = (NEAR_SHADE * 2 / q.shadowSize) * 1.5;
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

  /* Between cliffs, the sunlit slopes throw warm light back into the shade. Without it the
     shaded side of a mountain road is nearly black. */
  let bounce = 0;
  const warmRock = new THREE.Color('#b3a183');
  function aimBounce() {
    const e = look();
    hemi.color.set(e.hemiSky);
    hemi.groundColor.set(e.hemiGround).lerp(warmRock, bounce * (e.stars > 0.5 || e.snow ? 0 : 0.7));
    hemi.intensity = e.hemiIntensity + e.sunIntensity * 0.34 * bounce;
  }

  // the surroundings change the light as well: cliffs throw it back, a forest keeps it out
  function setScenery(name) {
    if (name === scenery) return;
    const before = look();
    scenery = name;
    bounce = name === 'mountain' ? 1 : 0;
    resizeScene();
    if (look() !== before) setEnvironment(envKey);
  }

  function setEnvironment(name) {
    envKey = ENVIRONMENTS[name] ? name : 'sunny';
    const e = look();
    const woods = scenery === 'forest';
    // the edges of leaf shadows are fine already; a wider blur would only make them grainy
    sun.shadow.radius = woods ? 1 : 2.2;
    sunDir.set(...e.sunDir).normalize();

    applySky(skyMat, e);
    applySky(envSkyMat, e);
    envSkyMat.uniforms.uCover.value = e.cloudCover;
    envTrees.material.color.set(name === 'snowy' ? '#8d99a4' : woods ? '#2a3524' : '#1c2618').multiplyScalar(e.stars > 0.5 ? 0.15 : 1);
    envTrees.scale.y = woods ? 5 : 1;
    envRoad.material.color.set(name === 'snowy' ? '#9aa4b0' : '#2f3032').multiplyScalar(e.stars > 0.5 ? 0.2 : 1);
    NATURE.uSunDir.value.copy(sunDir);
    NATURE.uSunCol.value.set(e.sunColor).multiplyScalar(e.sunIntensity * 0.32);
    NATURE.uSnow.value = e.snow ? 1 : 0;
    NATURE.uWet.value = e.rain ? 1 : 0;
    envSun.position.copy(sunDir).multiplyScalar(82);
    envSun.material.color.set(e.sunColor).multiplyScalar(e.stars > 0.5 ? 2.4 : 7.5);
    envGround.material.color.set(e.hemiGround).multiplyScalar(0.9);
    skyStale = true;
    scene.environmentIntensity = e.envIntensity;

    scene.fog.color.set(e.fog);
    scene.fog.near = e.fogNear;
    scene.fog.far = e.fogFar;

    sun.color.set(e.sunColor);
    sun.intensity = e.sunIntensity;
    aimSun(sun.target.position);
    shade.stale = true;
    aimBounce();
    renderer.toneMappingExposure = e.exposure;

    weather.rainMat.opacity = 0.34;
    applyWeatherVisibility();
    return envKey;
  }

  const sunX = new THREE.Vector3();
  const sunY = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  /* Move the sharp shadows in whole steps of the shadow map, or their edges crawl as you drive. */
  function aimSun(pos) {
    sunX.crossVectors(UP, sunDir).normalize();
    sunY.crossVectors(sunDir, sunX);
    const step = (NEAR_SHADE * 2) / sun.shadow.mapSize.x;
    const at = sun.target.position.copy(pos);
    const x = at.dot(sunX);
    const y = at.dot(sunY);
    at.addScaledVector(sunX, Math.round(x / step) * step - x);
    at.addScaledVector(sunY, Math.round(y / step) * step - y);
    sun.target.updateMatrixWorld();
    sun.position.copy(at).addScaledVector(sunDir, SUN_FAR);
  }

  // most of the sharp area lies in front of the camera, where you look
  const setSunTarget = (pos) => {
    camera.getWorldDirection(ahead);
    ahead.y = 0;
    if (ahead.lengthSq() > 1e-6) ahead.normalize().multiplyScalar(NEAR_SHADE * 0.45);
    aimSun(ahead.add(pos));
  };

  /* The part of the world that the wide shadow covers; movers() lists what must not leave a
     shadow in it, because it drives away. */
  const setShadeArea = (centre, radius, movers, planting) => {
    shade.area = { centre: centre.clone(), radius };
    shade.movers = movers;
    shade.planting = planting;
    shade.stale = true;
  };

  function drawWideShade() {
    shade.stale = false;
    const { centre, radius } = shade.area;
    const cam = wide.shadow.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 1;
    cam.far = (radius + 200) * 2;
    cam.updateProjectionMatrix();
    wide.shadow.normalBias = (radius * 2 / wide.shadow.mapSize.x) * 1.6;
    wide.shadow.bias = -0.5 / cam.far;
    wide.target.position.copy(centre);
    wide.target.updateMatrixWorld();
    wide.position.copy(centre).addScaledVector(sunDir, radius + 200);
    wide.shadow.needsUpdate = true;
    // only their shadows go: hiding a car hides its lamp too, and another number of lights
    // makes three.js build every shader again
    const muted = [];
    for (const m of shade.movers()) {
      m?.traverse((o) => { if (o.castShadow && !o.isLight) { o.castShadow = false; muted.push(o); } });
    }
    shade.planting?.forShade(true);
    post.rehearse();
    shade.planting?.forShade(false);
    for (const o of muted) o.castShadow = true;
  }

  /* three.js throws a shader away with the last object that uses it, and then has to build it
     again for the next race. Count every shader as used once more, so it stays. */
  const kept = new WeakSet();
  let keptCount = 0;
  function keepShaders() {
    const { programs } = renderer.info;
    if (programs.length === keptCount) return;
    keptCount = programs.length;
    for (const p of programs) {
      if (kept.has(p)) continue;
      kept.add(p);
      p.usedTimes += 1;
    }
  }

  // the graphics chip builds them side by side; wait without stopping anything
  async function shadersReady(wanted) {
    while (renderer.info.programs.some((p) => !p.isReady())) {
      await nextFrame();
      if (!wanted()) return;
    }
  }

  const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
  const SPARE_LAYER = 31;

  /* Wait until the graphics chip has done all that it was given, and tell how long it took. */
  async function chipDone() {
    const gl = renderer.getContext();
    const from = performance.now();
    const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do await nextFrame();
    while (mark && gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - from < 2000);
    gl.deleteSync(mark);
    return performance.now() - from;
  }

  /* three.js makes the shader for a shadow when it draws the shadow, and then waits for it.
     Ask for it early, with a material that is set up in the same way. */
  const shadowSide = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
  function compileShadow(o) {
    const own = o.material;
    const depth = o.customDepthMaterial || new THREE.MeshDepthMaterial();
    depth.side = own.shadowSide ?? shadowSide[own.side];
    for (const k of ['map', 'alphaMap', 'alphaTest']) depth[k] = own[k] ?? depth[k];
    // shadows are drawn without the haze
    const { fog } = scene;
    scene.fog = null;
    o.material = depth;
    post.compile(o);
    o.material = own;
    scene.fog = fog;
    keepShaders();
    if (depth !== o.customDepthMaterial) depth.dispose();
  }

  /* The same as prepare(), for something in the scene, in steps so small that menus stay
     smooth. onlyNew: draw just the things that needed a new shader. mirror: get it ready for
     the car mirrors. Resolves to false when it is no longer wanted. */
  async function prepareSlowly(object, wanted, { onlyNew = false, mirror = false } = {}) {
    await prepareSky(wanted);
    if (!wanted()) return false;
    // one object for each way of drawing
    const todo = new Map();
    object.traverse((o) => {
      const m = o.material;
      if (!m || Array.isArray(m)) return;
      const g = o.geometry?.attributes;
      const key = `${m.uuid}:${!!o.isInstancedMesh}:${!!o.instanceColor}:${!!g?.color}:${!!g?.uv1}:${o.castShadow}:${o.customDepthMaterial?.uuid}`;
      if (!todo.has(key)) todo.set(key, o);
    });
    let list = [...todo.values()];
    const rest = [];
    if (!onlyNew) {
      const first = new Set(list);
      object.traverse((o) => { if (o.material && o.geometry && !first.has(o)) rest.push(o); });
    }
    const fresh = [];
    let t = performance.now();
    for (const o of list) {
      if (performance.now() - t > 7) {
        await nextFrame();
        if (!wanted()) return false;
        t = performance.now();
      }
      const before = renderer.info.programs.length;
      for (const v of Object.values(o.material)) if (v?.isTexture && v.image) renderer.initTexture(v);
      post.compile(o);
      if (sun.castShadow && o.castShadow && !o.isLight) compileShadow(o);
      if (renderer.info.programs.length > before) fresh.push(o);
    }
    post.compilePasses();
    keepShaders();
    await shadersReady(wanted);
    if (!wanted()) return false;
    if (onlyNew) list = fresh;

    // then draw each one once, out of sight
    const lights = [];
    scene.traverse((o) => { if (o.isLight) lights.push(o); });
    t = performance.now();
    let share = 6; // how many at a time; fewer on a chip that needs long for them
    let left = share;
    // the others only have to be sent to the chip
    for (const o of [...list, ...rest]) {
      if (left-- <= 0 || performance.now() - t > 7) {
        share = await chipDone() > 45 ? Math.max(1, share >> 1) : Math.min(24, share * 2);
        if (!wanted()) return false;
        left = share - 1;
        t = performance.now();
      }
      const mask = o.layers.mask;
      const culled = o.frustumCulled;
      const { visible } = o;
      o.visible = true;
      const eye = camera.layers.mask;
      o.layers.set(SPARE_LAYER);
      o.frustumCulled = false;
      camera.layers.set(SPARE_LAYER);
      for (const l of lights) l.layers.enable(SPARE_LAYER);
      if (mirror) post.rehearseMirror();
      else post.rehearse();
      for (const l of lights) l.layers.disable(SPARE_LAYER);
      camera.layers.mask = eye;
      o.frustumCulled = culled;
      o.visible = visible;
      o.layers.mask = mask;
    }
    keepShaders();
    shade.stale = true;
    // last, the first real picture in three parts, each only when the chip has done the one before
    if (object === scene && !mirror) {
      for (const part of [() => { if (shade.area && wide.visible) drawWideShade(); }, () => post.rehearse(), () => post.render()]) {
        await chipDone();
        if (!wanted()) return false;
        part();
      }
      await chipDone();
      if (!wanted()) return false;
    }
    return true;
  }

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
    setShadeArea,
    setScenery,
    setQuality,
    setEnvironment,
    getEnvironment: () => envKey,
    getQuality: () => qualityKey,
    update,
    // timed: false for screens that skip frames on purpose
    render(timed = true) {
      if (timed) keepPace(performance.now());
      else pace.last = 0;
      readySky();
      if (shade.stale && shade.area && wide.visible) drawWideShade();
      post.render();
      keepShaders();
    },
    keepShaders,
    prepareSlowly,
    /* Compile the shaders and send the pictures of something that is not on screen yet,
       so its first frame does not make the game stop. */
    warm(object) {
      readySky();
      object.traverse((o) => {
        const mat = o.material;
        if (!mat || Array.isArray(mat)) return;
        for (const v of Object.values(mat)) if (v?.isTexture && v.image) renderer.initTexture(v);
      });
      return post.warm(object);
    },
    rehearse: () => post.rehearse(),
    /* Get the whole world ready before the race: build every shader at once, then draw all of
       it a single time out of sight. Otherwise the game stops for a moment each time a new
       kind of object comes into view. */
    async prepare(wanted, also) {
      await this.warm(scene);
      keepShaders();
      if (!wanted()) return;
      const culled = [];
      const hidden = [];
      scene.traverse((o) => {
        // plots that are too far away to show now are sent to the chip as well, not while you drive
        if (o.userData.plot && !o.visible) {
          o.visible = true;
          hidden.push(o);
        }
        if (!o.frustumCulled) return;
        o.frustumCulled = false;
        culled.push(o);
      });
      post.rehearse();
      also();
      for (const o of culled) o.frustumCulled = true;
      for (const o of hidden) o.visible = false;
      this.render(false);
    },
    get drawScale() { return pace.scale; },
  };
}
