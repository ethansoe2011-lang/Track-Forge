import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ── In-car cockpit: dashboard, live gauges, steering wheel, pillars and trim ──
   Built only for the player's car the first time the cockpit camera is used.
   Road cars are measured by raycasting their shell, so one builder fits every body. */

const box = (w, h, d, r = 0.012) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));

function interiorMaterials(m) {
  return {
    dash: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.86, metalness: 0.05 }),
    soft: m.alcantara,
    trim: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.55 }),
    carbon: m.carbon,
    chrome: m.chrome,
    grille: m.grille,
    stitch: new THREE.MeshStandardMaterial({ color: m.caliperMat.color, roughness: 0.6 }),
    paint: m.paint,
    headliner: new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.98, metalness: 0 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0x3b4853, roughness: 0.08, metalness: 0.9, envMapIntensity: 0.9 }),
    // tinted glass seen from inside; the outer glass faces away from the driver
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fa7b8, transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.2,
      side: THREE.BackSide, depthWrite: false, envMapIntensity: 1.4,
    }),
    led: [0x22e06a, 0x22e06a, 0x22e06a, 0xffc21a, 0xffc21a, 0xffc21a, 0xff3a2a, 0xff3a2a, 0x3a8bff, 0x3a8bff]
      .map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.18 })),
  };
}

/* Digital cluster on a canvas: rev bar, speed, gear, damage and the headlight lamp. */
function clusterDisplay(w = 512, h = 224) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let last = '';
  function draw({ kmh = 0, gear = 'N', rpm = 0, damage = 0, lights = false, pit = false }) {
    const key = `${Math.round(kmh)}|${gear}|${Math.round(rpm * 40)}|${Math.round(damage * 100)}|${lights}|${pit}`;
    if (key === last) return;
    last = key;
    g.fillStyle = '#05080b';
    g.fillRect(0, 0, w, h);
    // rev bar: green, then amber, then red near the limiter
    const segs = 30;
    for (let i = 0; i < segs; i++) {
      const on = i / segs < rpm;
      const t = i / segs;
      g.fillStyle = on ? (t > 0.86 ? '#ff3a2a' : t > 0.66 ? '#ffc21a' : '#22e06a') : '#12181d';
      g.fillRect(24 + i * 15.6, 18, 12, 26);
    }
    g.textAlign = 'center';
    g.fillStyle = '#eaf4ff';
    g.font = 'bold 104px "Helvetica Neue", Arial, sans-serif';
    g.fillText(String(Math.round(kmh)), w / 2, 156);
    g.fillStyle = '#7d8c99';
    g.font = 'bold 22px "Helvetica Neue", Arial, sans-serif';
    g.fillText('KM/H', w / 2, 190);
    // gear on the left, damage on the right
    g.fillStyle = '#ffb21a';
    g.font = 'bold 76px "Helvetica Neue", Arial, sans-serif';
    g.fillText(gear, 66, 150);
    g.fillStyle = '#7d8c99';
    g.font = 'bold 18px "Helvetica Neue", Arial, sans-serif';
    g.fillText('GEAR', 66, 184);
    g.fillStyle = damage > 0.5 ? '#ff5a3c' : damage > 0.15 ? '#ffc21a' : '#5be38f';
    g.font = 'bold 40px "Helvetica Neue", Arial, sans-serif';
    g.fillText(`${Math.round(damage * 100)}%`, w - 70, 138);
    g.fillStyle = '#7d8c99';
    g.font = 'bold 18px "Helvetica Neue", Arial, sans-serif';
    g.fillText('DAMAGE', w - 70, 170);
    if (lights) {
      // blue high-beam style lamp
      g.fillStyle = '#3a8bff';
      g.beginPath();
      g.arc(w - 118, 70, 11, -Math.PI / 2, Math.PI / 2);
      g.fill();
      g.fillRect(w - 104, 61, 16, 4);
      g.fillRect(w - 104, 68, 16, 4);
      g.fillRect(w - 104, 75, 16, 4);
    }
    if (pit) {
      g.fillStyle = '#ffd21a';
      g.font = 'bold 20px "Helvetica Neue", Arial, sans-serif';
      g.fillText('PIT LIMITER', w / 2, 72);
    }
    tex.needsUpdate = true;
  }
  draw({});
  return { tex, draw };
}

/* A static centre screen: a simple nav-style page. */
function centerScreenTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 160);
  grad.addColorStop(0, '#0b1a28');
  grad.addColorStop(1, '#050b12');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#1e88d8';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(30, 130);
  g.bezierCurveTo(70, 40, 140, 140, 220, 34);
  g.stroke();
  g.fillStyle = '#ff6a2a';
  g.beginPath();
  g.arc(118, 96, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#9fc4e6';
  g.font = 'bold 16px Arial, sans-serif';
  g.fillText('TRACKFORGE', 12, 22);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = '#163049';
    g.fillRect(12 + i * 60, 140, 52, 14);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Raycast helpers in car space (the car may already sit somewhere in the world). */
function makeProbe(group, meshes) {
  const ray = new THREE.Raycaster();
  const o = new THREE.Vector3();
  const d = new THREE.Vector3();
  group.updateMatrixWorld(true);
  return (ox, oy, oz, dx, dy, dz, filter = null) => {
    o.set(ox, oy, oz);
    group.localToWorld(o);
    d.set(dx, dy, dz).transformDirection(group.matrixWorld);
    ray.set(o, d);
    ray.far = 10;
    const hits = ray.intersectObjects(meshes, false).filter((h) => !filter || filter(h.object));
    if (!hits.length) return null;
    return { p: group.worldToLocal(hits[0].point.clone()), object: hits[0].object };
  };
}

/* Measure a lofted road car: where the windshield clears the body, the roof edge, the
   cabin width and the body's top skin inside the cabin (it becomes the floor of the tub). */
function measureRoadCar(ctx) {
  const glass = ctx.shell.find((s) => ctx.glassSet.has(s));
  if (!glass) return null;
  const body = ctx.shell[0];
  const roofs = ctx.shell.filter((s) => s !== body && s !== glass);
  glass.geometry.computeBoundingBox();
  const cab = glass.geometry.boundingBox;
  const probe = makeProbe(ctx.group, ctx.shell);
  const halfCab = (cab.max.x - cab.min.x) / 2;
  const driverX = halfCab * 0.46; // +x is the car's left: a left-hand-drive seat
  const down = (x, z, list) => probe(x, 4, z, 0, -1, 0, (o) => list.includes(o));
  const bodyTop = (x, z) => { const h = down(x, z, [body]); return h ? h.p.y : cab.min.y; };
  const glassTop = (x, z) => { const h = down(x, z, [glass]); return h ? h.p.y : -Infinity; };

  // windshield base: walking back from the front of the glasshouse to where the glass clears the body
  let wsZ = cab.max.z - 0.05;
  for (let z = cab.max.z; z > cab.min.z; z -= 0.02) {
    if (glassTop(driverX, z) > bodyTop(driverX, z) + 0.035) { wsZ = z; break; }
  }
  const wsY = Math.max(glassTop(driverX, wsZ), bodyTop(driverX, wsZ));
  // roof edge: the front of the painted skin over the glasshouse
  let roofFrontZ = null;
  for (let z = cab.max.z; z > cab.min.z; z -= 0.02) {
    if (down(driverX, z, roofs)) { roofFrontZ = z; break; }
  }
  if (roofFrontZ == null) roofFrontZ = wsZ - 0.7;
  const rh = down(driverX, roofFrontZ - 0.25, roofs) || down(driverX, roofFrontZ - 0.25, [glass]);
  const roofY = (rh ? rh.p.y : cab.max.y) - 0.035;

  const dashTop = wsY + 0.02;
  const wheelZ = wsZ - 0.48;
  const eyeZ = Math.max(cab.min.z + 0.3, wheelZ - 0.55);
  // Roof and dark glass are hidden in cockpit view, so sit a little higher over the dash
  // and give the driver a clear view down the road.
  const eyeY = Math.max(dashTop + 0.26, roofY - 0.04);
  // highest point of the body skin across the cabin at z, so the tub floor covers it all
  const floor = (z) => Math.max(bodyTop(0, z), bodyTop(driverX, z), bodyTop(-driverX, z), bodyTop(driverX * 1.6, z));
  const halfAt = (y, z) => {
    const h = probe(3, y, z, -1, 0, 0, (o) => o === glass);
    return h ? h.p.x : halfCab;
  };
  return {
    driverX,
    eye: new THREE.Vector3(driverX, eyeY, eyeZ),
    wsZ,
    wsY,
    dashTop,
    roofY,
    roofFrontZ,
    wheelZ,
    halfBase: halfAt(wsY + 0.04, wsZ - 0.03),
    halfTop: halfAt(roofY - 0.04, roofFrontZ - 0.05),
    rearZ: cab.min.z + 0.15,
    floor,
    halfAt,
    glass,
  };
}

export function buildCockpit(ctx) {
  const root = new THREE.Group();
  root.name = 'cockpit';
  root.visible = false;
  ctx.group.add(root);
  const mat = interiorMaterials(ctx.m);
  const add = (geo, material, x, y, z, parent = root) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const beam = (a, b, r, material) => {
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    root.add(mesh);
    return mesh;
  };

  // turn a flat part's face (+z) toward the driver's eyes, kept upright
  const look = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const faceEye = (mesh) => {
    look.lookAt(eye, mesh.position, up);
    mesh.quaternion.setFromRotationMatrix(look);
    return mesh;
  };

  const cluster = clusterDisplay();
  const displayMat = new THREE.MeshBasicMaterial({ map: cluster.tex });
  const leds = [];
  let wheel = null;
  let eye;

  /* Steering wheel: flat-bottom rim, three spokes, badge, paddles, shift lights on top. */
  function makeWheel(x, y, z, tilt, radius = 0.175) {
    const mount = new THREE.Group();
    mount.position.set(x, y, z);
    mount.rotation.x = tilt;
    root.add(mount);
    const w = new THREE.Group();
    mount.add(w);
    // the rim leaves a gap at the bottom for the flat section
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.023, 12, 40, Math.PI * 1.62), mat.soft);
    rim.rotation.z = -Math.PI * 0.31;
    w.add(rim);
    // the flat bottom closes the rim
    const flat = new THREE.Mesh(box(radius * 1.16, 0.04, 0.042, 0.018), mat.soft);
    flat.position.y = -radius * 0.83;
    w.add(flat);
    // red top-centre marker
    const marker = new THREE.Mesh(box(0.03, 0.05, 0.05, 0.01), mat.stitch);
    marker.position.y = radius;
    w.add(marker);
    // two side spokes and one down to the flat bottom
    for (const [sx, sy, rot] of [[1, 0, 0], [-1, 0, 0], [0, -1, Math.PI / 2]]) {
      const spoke = new THREE.Mesh(box(radius * (sy ? 0.8 : 0.86), 0.034, 0.02, 0.01), mat.carbon);
      spoke.position.set(sx * radius * 0.48, sy * radius * 0.42, -0.008);
      spoke.rotation.z = rot;
      w.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.05, 24), mat.dash);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = -0.012;
    w.add(hub);
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 20), mat.paint);
    badge.rotation.x = Math.PI / 2;
    badge.position.z = 0.016;
    w.add(badge);
    // rotary dials and buttons on the spokes
    for (const s of [1, -1]) {
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 12), mat.trim);
      dial.rotation.x = Math.PI / 2;
      dial.position.set(s * radius * 0.5, -0.03, 0.01);
      w.add(dial);
      const btn = new THREE.Mesh(box(0.018, 0.014, 0.01, 0.004), mat.led[s > 0 ? 0 : 8]);
      btn.material = btn.material.clone();
      btn.material.opacity = 0.9;
      btn.position.set(s * radius * 0.55, 0.026, 0.008);
      w.add(btn);
      // carbon shift paddles behind the rim
      const paddle = new THREE.Mesh(box(0.09, 0.05, 0.008, 0.008), mat.carbon);
      paddle.position.set(s * radius * 0.78, 0.04, -0.05);
      mount.add(paddle);
    }
    // column into the dash
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 14), mat.dash);
    column.rotation.x = Math.PI / 2;
    column.position.z = -0.19;
    mount.add(column);
    // shift lights across the top of the wheel
    for (let i = 0; i < mat.led.length; i++) {
      const led = new THREE.Mesh(box(0.014, 0.01, 0.008, 0.003), mat.led[i].clone());
      led.position.set((i - (mat.led.length - 1) / 2) * 0.019, radius * 0.62, 0.006);
      w.add(led);
      leds.push(led);
    }
    return w;
  }

  /* Roof header, ceiling lining and rear-view mirror framing the top of the view.
     Positioned near the eye so the header covers only the top band, like a real windscreen. */
  const addRoof = (half, back = 1.05) => {
    const h = 0.16;
    const y = eye.y + h;
    const fz = eye.z + 0.34;
    const w = Math.max(0.95, half * 2);
    add(box(w, 0.035, back, 0.02), mat.headliner, 0, y, fz - back / 2);
    add(box(w - 0.04, 0.055, 0.085, 0.024), mat.headliner, 0, y - 0.006, fz - 0.04);
    for (const s of [1, -1]) {
      add(box(0.04, 0.05, back, 0.018), mat.headliner, s * (w / 2 - 0.02), y - 0.018, fz - back / 2);
    }
    // compact rear-view mirror hanging just under the header, to the right of the road view
    const mx = eye.x - 0.31;
    const mz = eye.z + 0.36;
    add(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 8), mat.trim, mx + 0.045, eye.y + 0.125, mz);
    const rv = add(box(0.13, 0.046, 0.018, 0.01), mat.trim, mx, eye.y + 0.095, mz);
    rv.rotation.x = 0.08;
    const rvGlass = add(box(0.116, 0.033, 0.004, 0.008), mat.mirror, mx, eye.y + 0.095, mz - 0.011);
    rvGlass.rotation.x = 0.08;
  };

  if (ctx.bodyId === 'formula') {
    // open cockpit: eyes inside the helmet, an F1-style wheel with its own screen
    eye = new THREE.Vector3(0, 0.79, 0.1);
    const mount = new THREE.Group();
    mount.position.set(0, 0.6, 0.5);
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
  } else if (ctx.bodyId === 'gt') {
    // The GT already has its dash and seats. The body shell, roof slab, roof trim and old
    // wheel are hidden in cockpit view (see car.js). Sit higher over the dash and use a
    // smaller, lower wheel so the road is clear, then frame the top with roof trim.
    eye = new THREE.Vector3(-0.34, 1.235, -0.18);
    wheel = makeWheel(-0.34, 0.97, 0.24, -0.38, 0.15);
    addRoof(0.72, 1.0);
    for (const s of [1, -1]) {
      beam(
        new THREE.Vector3(s * 0.84, 0.96, 0.58),
        new THREE.Vector3(s * 0.62, eye.y + 0.135, eye.z + 0.32),
        0.036, mat.headliner,
      );
    }
    // dark cabin floor and panel under the dash so the road is never seen through the shell
    add(box(1.54, 0.06, 1.5, 0.03), mat.headliner, 0, 0.95, -0.08);
    add(box(1.5, 0.24, 0.05, 0.02), mat.dash, 0, 0.86, 0.23);
    // instrument display above the binnacle and its shift-light strip
    faceEye(add(new THREE.PlaneGeometry(0.27, 0.118), displayMat, -0.34, 1.14, 0.41));
    for (let i = 0; i < mat.led.length; i++) {
      const led = add(box(0.016, 0.01, 0.008, 0.003), mat.led[i].clone(), -0.34 + (i - 4.5) * 0.022, 1.2, 0.385);
      leds.push(led);
    }
    // light tinted glass from the inside, replacing the dark exterior panes
    if (ctx.gtCockpit && ctx.gtCockpit.glass) {
      const innerGlass = new THREE.MeshPhysicalMaterial({
        color: 0x9fb6c5, transparent: true, opacity: 0.09, roughness: 0.05, metalness: 0.2,
        side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2,
      });
      for (const g of ctx.gtCockpit.glass) {
        const pane = new THREE.Mesh(g.geometry, innerGlass);
        pane.renderOrder = 2;
        root.add(pane);
      }
    }
  } else {
    const M = measureRoadCar(ctx);
    if (!M) return null;
    eye = M.eye;
    const dashTop = M.dashTop;
    const dashW = M.halfBase * 2 - 0.04;
    const dashDepth = 0.5;
    const dashBack = M.wsZ - dashDepth;
    const dashZ = M.wsZ - dashDepth / 2 + 0.04;
    const floorEye = M.floor(M.eye.z);

    // tub floor: a dark skin laid over the body's top inside the glasshouse
    const tubPos = [];
    const tubIdx = [];
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const z = M.rearZ + ((M.wsZ + 0.05 - M.rearZ) * i) / steps;
      const y = M.floor(z) + 0.012;
      const w = M.halfAt(y + 0.05, z) + 0.02;
      tubPos.push(-w, y, z, w, y, z);
      if (i) {
        const a = (i - 1) * 2;
        tubIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const tubGeo = new THREE.BufferGeometry();
    tubGeo.setAttribute('position', new THREE.Float32BufferAttribute(tubPos, 3));
    tubGeo.setIndex(tubIdx);
    tubGeo.computeVertexNormals();
    add(tubGeo, mat.headliner, 0, 0, 0).material = new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 1, side: THREE.DoubleSide });

    // dashboard: main body, soft top, carbon trim strip and a knee roll below
    add(box(dashW, 0.2, dashDepth, 0.06), mat.dash, 0, dashTop - 0.1, dashZ);
    add(box(dashW - 0.04, 0.03, dashDepth - 0.06, 0.014), mat.soft, 0, dashTop - 0.005, dashZ + 0.01);
    add(box(dashW - 0.1, 0.03, 0.02, 0.008), mat.carbon, 0, dashTop - 0.13, dashBack + 0.005);
    add(box(dashW - 0.08, 0.16, 0.14, 0.05), mat.dash, 0, dashTop - 0.25, dashBack + 0.02);
    // air vents
    for (const vx of [-dashW / 2 + 0.12, -0.1, 0.1, dashW / 2 - 0.12]) {
      add(box(0.15, 0.065, 0.012, 0.012), mat.chrome, vx, dashTop - 0.07, dashBack - 0.002);
      add(box(0.13, 0.05, 0.02, 0.01), mat.grille, vx, dashTop - 0.07, dashBack - 0.006);
    }

    // instrument binnacle and digital cluster in front of the driver
    const clusterZ = M.wheelZ + 0.24;
    const clusterY = dashTop + 0.035;
    const screen = faceEye(add(new THREE.PlaneGeometry(0.29, 0.127), displayMat, M.driverX, clusterY, clusterZ));
    add(box(0.34, 0.15, 0.03, 0.01), mat.dash, M.driverX, clusterY - 0.005, clusterZ + 0.025).quaternion.copy(screen.quaternion);
    const cowl = add(box(0.36, 0.022, 0.14, 0.01), mat.dash, M.driverX, clusterY + 0.08, clusterZ + 0.01);
    cowl.rotation.x = -0.12;
    for (const s of [1, -1]) {
      add(box(0.02, 0.13, 0.12, 0.008), mat.dash, M.driverX + s * 0.175, clusterY + 0.01, clusterZ + 0.02);
    }

    // centre screen, console, switches and gear selector
    const cs = add(new THREE.PlaneGeometry(0.22, 0.13), new THREE.MeshBasicMaterial({ map: centerScreenTexture() }), 0, dashTop + 0.05, dashBack + 0.1);
    faceEye(cs);
    add(box(0.25, 0.16, 0.025, 0.012), mat.dash, 0, dashTop + 0.05, dashBack + 0.115).quaternion.copy(cs.quaternion);
    const consoleTop = Math.max(floorEye, M.floor(dashBack)) + 0.07;
    const consoleLen = Math.max(0.4, dashBack - (M.eye.z - 0.15));
    add(box(0.24, 0.14, consoleLen, 0.05), mat.dash, 0, consoleTop - 0.07, dashBack - consoleLen / 2);
    add(box(0.2, 0.012, consoleLen - 0.08, 0.005), mat.carbon, 0, consoleTop + 0.002, dashBack - consoleLen / 2);
    for (let i = 0; i < 5; i++) {
      add(box(0.026, 0.014, 0.04, 0.005), mat.trim, -0.06 + i * 0.03, consoleTop + 0.012, dashBack - 0.06);
    }
    add(new THREE.CylinderGeometry(0.012, 0.014, 0.1, 10), mat.chrome, 0, consoleTop + 0.05, dashBack - consoleLen * 0.45);
    add(new THREE.SphereGeometry(0.028, 16, 12), mat.soft, 0, consoleTop + 0.105, dashBack - consoleLen * 0.45);

    // Roof header, ceiling lining, rear-view mirror and A-pillars are kept slim and close
    // to the eye, so the view has a cockpit frame without blocking the road.
    addRoof(M.halfTop, 1.05);
    for (const s of [1, -1]) {
      beam(
        new THREE.Vector3(s * (M.halfBase - 0.05), M.wsY + 0.01, M.wsZ - 0.04),
        new THREE.Vector3(s * (M.halfTop - 0.03), eye.y + 0.14, eye.z + 0.32),
        0.03, mat.headliner,
      );
    }

    // door cards with an armrest, a handle and a speaker
    const doorLen = Math.max(0.6, M.wsZ - (M.eye.z - 0.45));
    const doorZ = M.wsZ - 0.05 - doorLen / 2;
    const doorTop = floorEye + 0.08;
    for (const s of [1, -1]) {
      const x = s * (M.halfAt(doorTop + 0.04, M.eye.z + 0.2) - 0.04);
      add(box(0.05, 0.16, doorLen, 0.02), mat.dash, x, doorTop - 0.08, doorZ);
      add(box(0.06, 0.025, doorLen - 0.05, 0.01), mat.soft, x - s * 0.005, doorTop, doorZ);
      add(box(0.08, 0.04, 0.3, 0.015), mat.soft, x - s * 0.05, doorTop + 0.01, M.eye.z + 0.15);
      add(box(0.025, 0.022, 0.11, 0.008), mat.chrome, x - s * 0.035, doorTop + 0.035, M.eye.z + 0.42);
      add(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 20), mat.grille, x - s * 0.03, doorTop - 0.05, M.wsZ - 0.25).rotation.z = Math.PI / 2;
    }

    // bucket seats with a coloured centre stripe; the passenger's is in view
    const seatBase = floorEye + 0.04;
    const seatTop = Math.min(M.roofY - 0.08, M.eye.y + 0.06);
    const backH = Math.max(0.3, seatTop - seatBase);
    for (const s of [1, -1]) {
      const sx = s * M.driverX;
      const back = add(box(0.46, backH, 0.12, 0.06), mat.soft, sx, seatBase + backH / 2, M.eye.z - 0.3);
      back.rotation.x = -0.12;
      const stripe = add(box(0.12, backH - 0.1, 0.02, 0.008), mat.stitch, sx, seatBase + backH / 2, M.eye.z - 0.235);
      stripe.rotation.x = -0.12;
      for (const b of [1, -1]) add(box(0.07, backH * 0.6, 0.3, 0.03), mat.soft, sx + b * 0.22, seatBase + backH * 0.35, M.eye.z - 0.22);
    }

    // tinted glass from the inside (the outer shell faces away from the driver)
    const inner = new THREE.Mesh(M.glass.geometry, mat.glass);
    inner.renderOrder = 2;
    root.add(inner);

    wheel = makeWheel(M.driverX, Math.max(dashTop - 0.1, M.eye.y - 0.27), M.wheelZ, -0.38);
  }

  return {
    root,
    eye,
    update({ steer = 0, kmh = 0, gear = 'N', rpm = 0, damage = 0, lights = false, pit = false } = {}) {
      if (wheel && wheel !== ctx.steeringWheel) wheel.rotation.z = -steer * 1.35;
      cluster.draw({ kmh, gear, rpm, damage, lights, pit });
      const lit = Math.round(rpm * leds.length);
      for (let i = 0; i < leds.length; i++) leds[i].material.opacity = i < lit ? 1 : 0.16;
    },
  };
}
