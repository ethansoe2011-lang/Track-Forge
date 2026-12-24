import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  addWheels, chip, hitFront, hitRear, hitSide, hitTop, levelFront, levelSide, lune, makeKit, onFront, onRear, onSide,
  onTop, plate, projector, ribbon, ribbonHits, rimLine, strut, surfGeo, tipPipe,
} from './carkit.js';
import { shared } from './steps.js';

/* ── Road cars ───────────────────────────────────────────────
   A body is described the way a designer draws it: lines that run from tail to nose
   (sill, widest point, shoulder, wing crown, bonnet centre). Each cross-section joins those
   lines with a curve that can be soft or creased. Wheel arches and the cabin opening are
   cut out of the skin, so wheels sit inside the body and the glass shows a real interior. */

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bell = (z, c, w) => Math.exp(-(((z - c) / w) ** 2));

/* A smooth line through [z, value] points that never overshoots them. */
function line(pts) {
  if (typeof pts === 'number') return () => pts;
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    if (d[i - 1] * d[i] <= 0) return 0;
    const h0 = p[i][0] - p[i - 1][0];
    const h1 = p[i + 1][0] - p[i][0];
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
  });
  return (z) => {
    if (z <= p[0][0]) return p[0][1];
    if (z >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (z > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (z - p[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/* Curve through half-section points. soft[i] is 0 for a hard corner and 1 for a smooth one. */
function curve(P, soft, counts) {
  const n = P.length;
  const len = [];
  for (let i = 0; i < n - 1; i++) len.push(Math.max(1e-4, Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])));
  const T = P.map((p, i) => {
    const a = P[Math.max(0, i - 1)];
    const b = P[Math.min(n - 1, i + 1)];
    const L = (i > 0 ? len[i - 1] : 0) + (i < n - 1 ? len[i] : 0);
    return [((b[0] - a[0]) / L) * soft[i], ((b[1] - a[1]) / L) * soft[i]];
  });
  // the section crosses the middle of the car level
  T[0] = [soft[0], 0];
  T[n - 1] = [-soft[n - 1], 0];
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const c = counts[i];
    for (let k = 0; k < c; k++) {
      const t = k / c;
      const t2 = t * t;
      const t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1;
      const h1 = (t3 - 2 * t2 + t) * len[i];
      const h2 = -2 * t3 + 3 * t2;
      const h3 = (t3 - t2) * len[i];
      out.push([0, 1].map((q) => h0 * P[i][q] + h1 * T[i][q] + h2 * P[i + 1][q] + h3 * T[i + 1][q]));
    }
  }
  out.push([...P[n - 1]]);
  return out;
}

const BODY_COUNTS = [2, 2, 5, 5, 5, 6, 6, 7];
const CAB_COUNTS = [3, 6, 6, 9];

/* Turn a body description into its outer skin, glasshouse and measuring functions. */
function* buildShell(B) {
  const [zr, zf] = B.ends;
  const F = {};
  for (const k of ['plan', 'yc', 'yf', 'yh', 'ym', 'ys', 'yb']) F[k] = line(B[k]);
  const C = {};
  for (const k of ['yt', 'xr', 'xb']) C[k] = line(B.cab[k]);
  const drop = line(B.cab.drop ?? 0.05);
  const [wf, wr] = [B.wheels.f, B.wheels.r];
  const soft = { edge: 0.25, low: 0.9, mid: 0.85, shoulder: 0.4, crown: 0.9, valley: 0.9, ...B.soft };
  const tuck = line(B.tuck ?? 0.035);
  const kf = line(B.crownX ?? 0.8);
  const ki = line(B.valleyX ?? 0.46);
  const dip = line(B.dip ?? 0);
  const inset = B.inset ?? 0.05;

  const half = (z) => {
    const gf = bell(z, wf.z, B.flareLen ?? 0.44);
    const gr = bell(z, wr.z, B.flareLen ?? 0.48);
    const xm = F.plan(z) + (B.flare?.[0] ?? 0.03) * gf + (B.flare?.[1] ?? 0.04) * gr;
    const ym = F.ym(z);
    const ys = F.ys(z);
    const yb = F.yb(z);
    const g = Math.max(gf, gr);
    const xs = xm - (B.sillIn ?? 0.06) * (1 - 0.5 * g);
    const yf = F.yf(z);
    const yc = F.yc(z);
    const xf = xm * kf(z);
    const xi = xm * ki(z);
    return curve([
      [0, yb], [xs - 0.1, yb], [xs, ys],
      [xm - inset * (1 - g), ys + (ym - ys) * 0.5],
      [xm, ym], [xm - tuck(z), F.yh(z)], [xf, yf],
      [xi, Math.min(yf, yc) + Math.abs(yf - yc) * 0.4 - dip(z)], [0, yc],
    ], [1, 0.2, soft.edge, soft.low, soft.mid, soft.shoulder, soft.crown, soft.valley, 1], BODY_COUNTS);
  };

  // the nose and tail sweep back toward the corners of the car
  const nose = { d: 0.14, y: 0.42, n: 3.6, bow: 0.26, from: 1.3, ...B.nose };
  const tail = { d: 0.08, y: 0.62, n: 5, bow: 0.12, from: -1.5, ...B.tail };
  const sweep = (x, z) => {
    const a = Math.min(1.1, Math.abs(x));
    if (z > nose.from) z -= nose.bow * Math.pow(a, 2.3) * Math.pow((z - nose.from) / (zf + nose.d - nose.from), 1.4);
    else if (z < tail.from) z += tail.bow * Math.pow(a, 2.3) * Math.pow((tail.from - z) / (tail.from - zr + tail.d), 1.4);
    return z;
  };

  /* Height of the top skin at (x, z), found on the drawn section. */
  const topAt = (x, z) => {
    const P = half(z);
    const ax = Math.abs(x);
    for (let i = P.length - 1; i > 0; i--) {
      if (P[i][0] <= ax && P[i - 1][0] >= ax) {
        const t = (ax - P[i][0]) / Math.max(1e-6, P[i - 1][0] - P[i][0]);
        return P[i][1] + (P[i - 1][1] - P[i][1]) * t;
      }
      if (P[i][1] < F.ym(z)) break;
    }
    return P[P.length - 1][1];
  };

  const arches = [wf, wr].map((w) => ({ z: w.z, y: w.r + (w.lift ?? 0), R: w.r + (w.gap ?? 0.045) }));
  const cabFrom = B.cab.yt[0][0];
  const cabTo = B.cab.yt[B.cab.yt.length - 1][0];
  const cut = (x, y, z) => {
    let d = 1;
    const ax = Math.abs(x);
    if (ax > 0.52) {
      for (const a of arches) {
        const dz = Math.abs(z - a.z);
        d = Math.min(d, y > a.y ? Math.hypot(y - a.y, dz) - a.R : dz - a.R);
      }
    }
    if (y > 0.5 && z < cabTo && z > cabFrom) {
      const hole = Math.max(ax - (C.xb(z) - 0.03), z - (B.cab.hole?.[1] ?? cabTo - 0.12), (B.cab.hole?.[0] ?? cabFrom + 0.2) - z);
      d = Math.min(d, hole);
    }
    return d;
  };

  /* ── skin ── */
  const pos = [];
  const mark = [];
  const idx = [];
  const steps = B.steps ?? 104;
  const capN = 9;
  let cols = 0;
  const pushRing = (ring) => {
    cols = ring.length;
    for (const [x, y, z] of ring) {
      pos.push(x, y, z);
      mark.push(cut(x, y, z), B.dark ? B.dark(x, y, z) : -1);
    }
  };
  const fullRing = (z) => {
    const h = half(z);
    const left = h.slice(1, -1).reverse().map(([x, y]) => [-x, y]);
    return [...h, ...left];
  };
  const capRing = (R, zEnd, dir, cap, j) => {
    const f = (j / capN) * (Math.PI / 2);
    const s = Math.pow(Math.cos(f), 2 / cap.n);
    const dz = cap.d * Math.pow(Math.sin(f), 2 / cap.n);
    return R.map(([x, y]) => {
      const X = x * s;
      return [X, cap.y + (y - cap.y) * s, sweep(X, zEnd + dir * dz)];
    });
  };
  const tailR = fullRing(zr);
  const noseR = fullRing(zf);
  for (let j = capN - 1; j > 0; j--) pushRing(capRing(tailR, zr, -1, tail, j));
  for (let j = 0; j <= steps; j++) {
    const z = zr + ((zf - zr) * j) / steps;
    if (j % 8 === 7) yield;
    pushRing(fullRing(z).map(([x, y]) => [x, y, sweep(x, z)]));
  }
  for (let j = 1; j < capN; j++) pushRing(capRing(noseR, zf, 1, nose, j));
  yield;
  const rows = pos.length / 3 / cols;
  for (let j = 0; j < rows - 1; j++) {
    for (let k = 0; k < cols; k++) {
      const k2 = (k + 1) % cols;
      const a = j * cols + k;
      const b = j * cols + k2;
      idx.push(a, b, a + cols, b, b + cols, a + cols);
    }
  }
  for (const [row, z, y, front] of [[0, zr - tail.d, tail.y, false], [rows - 1, zf + nose.d, nose.y, true]]) {
    const c = pos.length / 3;
    pos.push(0, y, z);
    mark.push(1, B.dark ? B.dark(0, y, z) : -1);
    for (let k = 0; k < cols; k++) {
      const a = row * cols + k;
      const b = row * cols + ((k + 1) % cols);
      if (front) idx.push(a, b, c);
      else idx.push(b, a, c);
    }
  }
  const skin = new THREE.BufferGeometry();
  skin.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  skin.setAttribute('aMark', new THREE.Float32BufferAttribute(mark, 2));
  skin.setIndex(idx);
  skin.computeVertexNormals();
  yield;

  /* ── glasshouse: glass, pillars and roof in one surface ── */
  const G = { pillar: 0.05, rail: 0.035, belt: 0.012, bPillar: null, ...B.glass };
  const cabHalf = (z) => {
    const yt = C.yt(z);
    const xr = C.xr(z);
    const yr = yt - drop(z);
    const xb = C.xb(z);
    const base = topAt(xb, clamp(z, zr, zf));
    const y0 = Math.min(base, yr) - 0.06;
    const bulge = B.cab.bulge ?? 0.02;
    return curve([[xb + 0.004, y0 - 0.05], [xb, y0], [(xb + xr) / 2 + bulge, (y0 + yr) / 2], [xr, yr], [0, yt]],
      [0.6, 0.6, 1, B.cab.soft ?? 0.45, 1], CAB_COUNTS);
  };
  const cabBow = B.cab.bow ?? 0.16;
  const zTop = G.top; // where the roof meets the windscreen
  const cabZ = (x, z) => {
    const front = smooth(zTop - 0.25, cabTo, z);
    const back = smooth(G.rear[1] + 0.15, cabFrom, z);
    return z - cabBow * x * x * (0.35 + front * 0.9) * smooth(-0.2, 0.3, z) + (B.cab.rearBow ?? 0.1) * x * x * back;
  };
  const cpos = [];
  const cmark = [];
  const cidx = [];
  const cs = 64;
  let cc = 0;
  for (let j = 0; j <= cs; j++) {
    yield;
    const z0 = cabFrom + ((cabTo - cabFrom) * j) / cs;
    const h = cabHalf(z0);
    const xr = C.xr(z0);
    const yr = C.yt(z0) - drop(z0);
    const ring = [...h, ...h.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
    cc = ring.length;
    for (const [x, y] of ring) {
      const z = cabZ(x, z0);
      const ax = Math.abs(x);
      const skinY = topAt(x, clamp(z, zr, zf));
      const above = y - skinY - G.belt;
      // windscreen and rear window lie between the two rails
      const rail = xr - G.pillar - ax;
      const screen = Math.min(rail, z0 - zTop, above + 0.02);
      const rearRail = xr - (G.rearPillar ?? G.pillar) - ax;
      const back = Math.min(rearRail, G.rear[1] - z0, z0 - G.rear[0], above + 0.02);
      // side window: from the belt to the roof rail, ending on a sloped line
      const t = clamp((y - skinY) / Math.max(0.05, yr - skinY), 0, 1);
      const end = G.side[0] + (G.side[1] - G.side[0]) * t;
      const lean = 0.72;
      let side = Math.min(above, (yr - G.rail - y), (z0 - end) * lean);
      if (G.sideFront) side = Math.min(side, (G.sideFront[0] + (G.sideFront[1] - G.sideFront[0]) * t - z0) * lean);
      if (G.bPillar !== null) {
        const zb = G.bPillar[0] + (G.bPillar[1] - G.bPillar[0]) * t;
        side = Math.max(Math.min(side, Math.abs(z0 - zb) - G.bPillar[2]), Math.min(side, 0.012));
      }
      cpos.push(x, y, z);
      cmark.push(1, Math.max(screen, back, side) + 0.0);
    }
  }
  for (let j = 0; j < cs; j++) {
    for (let k = 0; k < cc - 1; k++) {
      const a = j * cc + k;
      cidx.push(a, a + 1, a + cc, a + 1, a + cc + 1, a + cc);
    }
  }
  const cabin = new THREE.BufferGeometry();
  cabin.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
  cabin.setAttribute('aMark', new THREE.Float32BufferAttribute(cmark, 2));
  cabin.setIndex(cidx);
  cabin.computeVertexNormals();

  /* ── inner tub: door cards and floor under the glass ── */
  const tpos = [];
  const tidx = [];
  const hz0 = (B.cab.hole?.[0] ?? cabFrom + 0.2) - 0.03;
  const hz1 = (B.cab.hole?.[1] ?? cabTo - 0.12) + 0.03;
  const N = 14;
  for (let j = 0; j <= N; j++) {
    const z = hz0 + ((hz1 - hz0) * j) / N;
    const x = C.xb(z) - 0.025;
    const y = topAt(x, z) - 0.012;
    const fy = 0.24;
    for (const [px, py] of [[x, y], [x - 0.05, y - 0.2], [x - 0.06, fy], [-(x - 0.06), fy], [-(x - 0.05), y - 0.2], [-x, y]]) tpos.push(px, py, z);
    if (j) for (let k = 0; k < 5; k++) { const a = (j - 1) * 6 + k; tidx.push(a, a + 1, a + 6, a + 1, a + 7, a + 6); }
  }
  for (const row of [0, N]) { const o = row * 6; tidx.push(o, o + 1, o + 5, o + 1, o + 4, o + 5, o + 1, o + 2, o + 4, o + 2, o + 3, o + 4); }
  const tub = new THREE.BufferGeometry();
  tub.setAttribute('position', new THREE.Float32BufferAttribute(tpos, 3));
  tub.setIndex(tidx);
  tub.computeVertexNormals();

  return { skin, cabin, tub, arches, topAt, half, C, F, hz0, hz1, zTop, cabFrom, cabTo, sweep };
}

const _shells = new Map();
function* shellFor(id, B) {
  if (!_shells.has(id)) _shells.set(id, shared(() => buildShell(B)));
  return yield* _shells.get(id)();
}

/* Rolled edge round each wheel opening, and a dark liner behind it. */
function wheelHouses(ctx, S, B) {
  const kit = makeKit();
  const { m } = ctx;
  for (const a of S.arches) {
    for (const s of [1, -1]) {
      const ring = [];
      const N = 34;
      for (let i = 0; i <= N; i++) {
        const t = -0.5 + (Math.PI + 1.0) * (i / N);
        // below the axle the opening runs straight down
        const low = Math.sin(t) < 0;
        const at = (R) => [a.y + (low ? t < 0 || t > Math.PI ? -Math.abs(Math.sin(t)) * R : 0 : Math.sin(t) * R), a.z + (low ? Math.sign(Math.cos(t)) * R : Math.cos(t) * R)];
        const [y0, z0] = at(a.R - 0.001);
        const [y1, z1] = at(a.R + 0.03);
        const h0 = hitSide(ctx, s, y0, z0);
        const h1 = hitSide(ctx, s, y1, z1);
        if (!h0 || !h1 || y0 < S.F.ys(a.z) - 0.02) { ring.push(null); continue; }
        const x0 = Math.abs(h0.p.x);
        const x1 = Math.abs(h1.p.x);
        const [yi, zi] = at(a.R - 0.006);
        const [ym, zm] = at(a.R + 0.012);
        ring.push([[x0 - 0.075, yi, zi], [x0 + 0.002, yi, zi], [x0 + 0.009, y0, z0], [(x0 + x1) / 2 + 0.008, ym, zm], [x1 + 0.0005, y1, z1]]);
      }
      const pos = [];
      const uv = [];
      const idx = [];
      const hint = V3(0, 0, 0);
      let prev = -1;
      for (const r of ring) {
        if (!r) { prev = -1; continue; }
        const o = pos.length / 3;
        r.forEach(([x, y, z], k) => { pos.push(s * x, y, z); uv.push(k / 4, 0); });
        if (prev >= 0) for (let k = 0; k < 4; k++) idx.push(prev + k, prev + k + 1, o + k, prev + k + 1, o + k + 1, o + k);
        prev = o;
      }
      hint.set(s, 0, 0);
      if (idx.length) kit.put(surfGeo(pos, uv, idx, hint), B.archMat === 'trim' ? m.trimSolid : m.paint);
      // liner: a half drum and a wall on the inside
      let xi = 0.5;
      while (xi < 0.8 && S.topAt(xi, a.z) < a.y + a.R + 0.03) xi += 0.02;
      const xo = Math.abs((hitSide(ctx, s, a.y + a.R + 0.01, a.z) || { p: { x: 0.95 } }).p.x) - 0.06;
      const drum = new THREE.CylinderGeometry(a.R + 0.012, a.R + 0.012, xo - xi, 24, 1, true, -Math.PI / 2 - 0.35, Math.PI + 0.7);
      drum.rotateZ(Math.PI / 2);
      drum.rotateX(-Math.PI / 2);
      kit.at(drum, m.liner, s * (xi + (xo - xi) / 2), a.y, a.z);
      const wall = new THREE.CircleGeometry(a.R + 0.012, 20);
      wall.rotateY((s * Math.PI) / 2);
      kit.at(wall, m.liner, s * xi, a.y, a.z);
    }
  }
  kit.flush(ctx.group, false);
}

/* Seats, dash and wheel seen through the glass from outside. */
function cabinFill(ctx, S, B) {
  const { m } = ctx;
  const g = new THREE.Group();
  const kit = makeKit();
  kit.put(S.tub, m.inside);
  const dashZ = S.hz1 - 0.34;
  const yd = S.topAt(0.3, S.hz1) - 0.03;
  const w = S.C.xb(dashZ) * 2 - 0.12;
  kit.at(plate(w, 0.2, 0.5, 0.07), m.seat, 0, yd - 0.09, dashZ + 0.1);
  const seatZ = B.seatZ ?? S.hz1 - 1.3;
  const top = S.C.yt(seatZ) - 0.13;
  for (const s of [1, -1]) {
    const x = s * S.C.xb(seatZ) * 0.46;
    kit.at(plate(0.44, 0.62, 0.13, 0.06), m.seat, x, top - 0.42, seatZ, -0.2);
    kit.at(plate(0.24, 0.2, 0.09, 0.045), m.seat, x, top - 0.04, seatZ - 0.08, -0.15);
    kit.at(plate(0.44, 0.16, 0.5, 0.06), m.seat, x, 0.38, seatZ + 0.32, 0.12);
    kit.at(chip(0.07, 0.5, 0.02), m.stripe, x, top - 0.42, seatZ + 0.07, -0.2);
  }
  const rim = new THREE.TorusGeometry(0.165, 0.016, 8, 26);
  kit.at(rim, m.seat, S.C.xb(0) * 0.46, yd + 0.0, dashZ - 0.3, 0.38);
  const bz = Math.max(S.hz0 + 0.06, seatZ - (B.glass.bPillar ? 0.9 : 0.24));
  const bt = Math.min(top, S.C.yt(bz) - 0.14, S.topAt(0.4, bz) + 0.05);
  kit.at(plate(S.C.xb(bz) * 2 - 0.2, bt - 0.25, 0.05, 0.02), m.inside, 0, (bt + 0.25) / 2, bz);
  kit.flush(g, false);
  ctx.group.add(g);
  return g;
}

/* Door mirrors on a slim arm. Each side can break off. */
function mirrors(ctx, S, B) {
  const { m } = ctx;
  const z = B.mirrorZ ?? S.hz1 - 0.42;
  for (const s of [1, -1]) {
    const y = S.topAt(S.C.xb(z), z) + 0.03;
    const hit = hitSide(ctx, s, y, z);
    if (!hit) continue;
    const x = Math.abs(hit.p.x);
    const mg = new THREE.Group();
    ctx.group.add(mg);
    ctx.detach(mg, 0.3);
    const kit = makeKit();
    kit.beam(V3(s * (x - 0.03), y - 0.01, z), V3(s * (x + 0.13), y + 0.055, z - 0.02), 0.014, m.trimSolid, 8);
    kit.beam(V3(s * (x - 0.03), y - 0.01, z - 0.05), V3(s * (x + 0.13), y + 0.05, z - 0.05), 0.01, m.trimSolid, 8);
    // a teardrop shell: round in front, cut flat where the glass sits
    const shell = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    shell.rotateX(Math.PI / 2);
    shell.scale(0.125, 0.062, 0.1);
    kit.at(shell, m.paint, s * (x + 0.19), y + 0.08, z - 0.05, 0, s * 0.1, 0);
    const pane = new THREE.CircleGeometry(1, 24);
    pane.rotateY(Math.PI);
    pane.scale(0.121, 0.058, 1);
    kit.at(pane, m.trimSolid, s * (x + 0.19), y + 0.08, z - 0.049, 0, s * 0.1, 0);
    const glass = new THREE.CircleGeometry(1, 24);
    glass.rotateY(Math.PI);
    glass.scale(0.11, 0.05, 1);
    kit.at(glass, m.mirrorGlass, s * (x + 0.19), y + 0.08, z - 0.052, 0, s * 0.1, 0);
    for (const mesh of kit.flush(mg)) if (mesh.material === m.mirrorGlass) (ctx.mirrorPanes ||= []).push({ mesh, side: s });
  }
}

/* ── Wings ───────────────────────────────────────────────── */

/* An aerofoil section swept across the car. */
export function aerofoil(width, chord, thick, { rake = 0, bow = 0, curl = 0.35 } = {}) {
  const prof = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    prof.push([t, 0.5 * Math.sqrt(t) * (1 - t) * 2.4 + 0.02]);
  }
  for (let i = n - 1; i > 0; i--) prof.push([i / n, -0.12 * Math.sin((i / n) * Math.PI) - 0.02]);
  const rows = 14;
  const pos = [];
  const uv = [];
  const idx = [];
  const c = prof.length;
  for (let j = 0; j <= rows; j++) {
    const f = (j / rows) * 2 - 1;
    for (const [t, y] of prof) {
      const zz = (0.5 - t) * chord;
      const yy = y * thick - curl * thick * t * t * -1.6;
      pos.push((f * width) / 2, yy * Math.cos(rake) - zz * Math.sin(rake) + bow * (1 - f * f), yy * Math.sin(rake) + zz * Math.cos(rake));
      uv.push(f * width * 2, t);
    }
    if (j) {
      for (let k = 0; k < c; k++) {
        const a = (j - 1) * c + k;
        const b = (j - 1) * c + ((k + 1) % c);
        idx.push(a, a + c, b, b, a + c, b + c);
      }
    }
  }
  // closed ends
  for (const row of [0, rows]) {
    for (let k = 1; k < c - 1; k++) {
      const o = row * c;
      if (row) idx.push(o, o + k + 1, o + k);
      else idx.push(o, o + k, o + k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* Race wing hung from two swan necks. */
function swanWing(ctx, z, { width = 1.8, rise = 0.34, chord = 0.36, x = 0.4, mat = null } = {}) {
  const { m } = ctx;
  const wg = new THREE.Group();
  ctx.group.add(wg);
  ctx.detach(wg, 0.72);
  const kit = makeKit();
  const deck = hitTop(ctx, x, z + 0.12);
  const y0 = deck ? deck.p.y : 0.95;
  const y = y0 + rise;
  kit.at(aerofoil(width, chord, 0.075, { rake: -0.14, bow: 0.012 }), mat || m.carbon, 0, y, z - 0.06);
  kit.at(aerofoil(width - 0.02, 0.12, 0.03, { rake: -0.5 }), mat || m.carbon, 0, y + 0.055, z - 0.27);
  for (const s of [1, -1]) {
    const neck = new THREE.Shape();
    neck.moveTo(0.2, -0.02);
    neck.lineTo(0.02, -0.02);
    neck.bezierCurveTo(0.0, rise * 0.5, 0.0, rise * 0.8, 0.04, rise + 0.085);
    neck.bezierCurveTo(0.07, rise + 0.115, 0.0, rise + 0.115, -0.1, rise + 0.07);
    neck.lineTo(-0.09, rise + 0.035);
    neck.bezierCurveTo(0.03, rise + 0.075, 0.06, rise * 0.75, 0.2, -0.02);
    const g = new THREE.ExtrudeGeometry(neck, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 10 });
    g.translate(0, 0, -0.008);
    g.rotateY(-Math.PI / 2);
    kit.at(g, m.trimSolid, s * x, y0, z + 0.02);
    const end = new THREE.Shape();
    end.moveTo(0.2, 0.06);
    end.lineTo(-0.3, 0.12);
    end.lineTo(-0.32, -0.1);
    end.quadraticCurveTo(-0.1, -0.16, 0.18, -0.06);
    end.closePath();
    const eg = new THREE.ExtrudeGeometry(end, { depth: 0.012, bevelEnabled: false });
    eg.translate(0, 0, -0.006);
    eg.rotateY(-Math.PI / 2);
    kit.at(eg, m.carbon, s * (width / 2), y, z - 0.04);
  }
  kit.flush(wg);
}

/* A lip that follows the trailing edge of the deck. */
function lipSpoiler(ctx, zAt, halfW, { height = 0.04, chord = 0.13, mat = null } = {}) {
  const { m } = ctx;
  const wg = new THREE.Group();
  ctx.group.add(wg);
  ctx.detach(wg, 0.58);
  const pos = [];
  const uv = [];
  const idx = [];
  const n = 26;
  const c = 5;
  for (let i = 0; i <= n; i++) {
    const x = -halfW + (2 * halfW * i) / n;
    const z = zAt + 0.14 * x * x;
    const f = 1 - Math.pow(Math.abs(x / halfW), 6);
    const y = (h) => (h ? h.p.y : 0.9);
    const front = y(hitTop(ctx, x, z + chord));
    const back = y(hitTop(ctx, x, z + 0.01));
    const H = height * f;
    for (const [py, pz] of [[front - 0.004, z + chord], [(front + back) / 2 + H * 0.45, z + chord * 0.45], [back + H, z - 0.02], [back + H * 0.55, z - 0.024], [back - 0.02, z + 0.012]]) {
      pos.push(x, py, pz);
      uv.push(x * 3, pz * 3);
    }
    if (i) for (let k = 0; k < c - 1; k++) { const a = (i - 1) * c + k; idx.push(a, a + c, a + 1, a + 1, a + c, a + c + 1); }
  }
  const kit = makeKit();
  kit.put(surfGeo(pos, uv, idx, V3(0, 1, -0.4)), mat || m.paint);
  kit.flush(wg);
}

/* ── Shared trim ─────────────────────────────────────────── */

const pair = (fn) => { fn(1); fn(-1); };
const flip = (pts, s) => pts.map(([x, y]) => [s * x, y]);

/* A dark opening with a mesh or fins inside and a clean lip. */
function intake(ctx, kit, project, top, bot, { fill = 'mesh', lip = 'trim', width = 0.014, slats = 0, nu = 18, nv = 14 } = {}) {
  const { m } = ctx;
  lune(kit, project, top, bot, m.hollow, { nu, nv, lift: 0.005 });
  if (fill === 'mesh') lune(kit, project, top, bot, m.grille, { nu, nv, lift: 0.007 });
  for (let i = 1; i <= slats; i++) {
    const v = i / (slats + 1);
    const mid = Array.from({ length: 9 }, (_, k) => {
      const u = 0.03 + (k / 8) * 0.94;
      const A = top.length > 1 ? lineAt(top, u) : top[0];
      const B = lineAt(bot, u);
      return [A[0] + (B[0] - A[0]) * v, A[1] + (B[1] - A[1]) * v];
    });
    ribbon(kit, project, mid, m.trim, { width: 0.012, lift: 0.012, step: 0.06 });
  }
  if (lip) ribbon(kit, project, rimLine(top, bot), lip === 'paint' ? m.paintTrim : lip === 'chrome' ? m.chromeTrim : m.trim, { width, lift: 0.0085, step: 0.03, closed: true });
}
const lineAt = (pts, u) => {
  const f = clamp(u, 0, 0.9999) * (pts.length - 1);
  const i = Math.floor(f);
  return [0, 1].map((k) => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * (f - i));
};

/* A lamp unit: black housing, projectors, a light guide and a clear cover. */
function lampUnit(ctx, kit, project, top, bot, { eyes = [], guide = null, guideW = 0.014, amber = null } = {}) {
  const { m } = ctx;
  lune(kit, project, top, bot, m.lampBed, { nu: 16, nv: 8, lift: 0.004 });
  for (const [x, y, r] of eyes) projector(kit, m, project(x, y), r);
  if (guide) ribbon(kit, project, guide, m.drlMat, { width: guideW, lift: 0.01, step: 0.03 });
  if (amber) ribbon(kit, project, amber, m.amberMat, { width: 0.012, lift: 0.009, step: 0.03 });
  lune(kit, project, top, bot, m.cover, { nu: 14, nv: 4, lift: 0.014, bulge: (u, v) => 0.012 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) });
  ribbon(kit, project, rimLine(top, bot), m.gap, { width: 0.008, lift: 0.0045, step: 0.05, closed: true });
}

/* Splitter, skirts, shut lines, handles, wipers, diffuser and plates. */
function roadTrim(ctx, S, B) {
  const { group, m } = ctx;
  const kit = makeKit();
  const [doorF, doorR] = B.door;

  // blade splitter following the plan of the nose
  const edge = (front, y, xMax) => {
    const pts = [];
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const x = -xMax + (2 * xMax * i) / n;
      const h = front ? hitFront(ctx, x, y) : hitRear(ctx, x, y);
      if (h && (!front || h.p.z > S.arches[0].z + S.arches[0].R + 0.05)) pts.push([x, h.p.z]);
    }
    return pts;
  };
  const blade = (pts, y, out, back, thick, tilt = 0) => {
    const pos = [];
    const uv = [];
    const idx = [];
    pts.forEach(([x, z], i) => {
      const d = Math.sign(out);
      for (const [py, pz] of [[y, z - d * back], [y + tilt + thick, z - d * 0.02], [y + tilt + thick, z + out - d * 0.006], [y + tilt, z + out], [y - 0.004, z - d * back]]) {
        pos.push(x, py, pz);
        uv.push(x * 3, pz * 3);
      }
      if (i) for (let k = 0; k < 4; k++) { const a = (i - 1) * 5 + k; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    });
    return surfGeo(pos, uv, idx, V3(0, 1, out * 2));
  };
  {
    const fg = new THREE.Group();
    group.add(fg);
    ctx.detach(fg, 0.46);
    const fk = makeKit();
    const sp = B.splitter ?? {};
    const y = sp.y ?? 0.17;
    const pts = edge(true, y + 0.03, sp.w ?? 0.86);
    if (pts.length > 3) fk.put(blade(pts, y - 0.012, sp.out ?? 0.05, 0.3, 0.014), m.carbonSolid);
    if (sp.fences) {
      pair((s) => {
        const e = pts[s > 0 ? pts.length - 1 : 0];
        if (e) fk.at(plate(0.012, 0.11, 0.24, 0.005), m.carbon, e[0], y + 0.04, e[1] - 0.05, 0, s * 0.3);
      });
    }
    fk.flush(fg);
  }
  pair((s) => {
    const flank = onSide(ctx, s);
    // side skirt blade
    const sill = [];
    const z0 = S.arches[1].z + S.arches[1].R + 0.03;
    const z1 = S.arches[0].z - S.arches[0].R - 0.03;
    for (let i = 0; i <= 14; i++) {
      const z = z0 + ((z1 - z0) * i) / 14;
      const h = hitSide(ctx, s, S.F.ys(z) + 0.012, z);
      if (h) sill.push([z, h.p.x]);
    }
    const pos = [];
    const uv = [];
    const idx = [];
    sill.forEach(([z, x], i) => {
      const y = S.F.ys(z);
      const f = smooth(z0, z0 + 0.2, z);
      for (const [dx, dy] of [[-0.02, 0.022], [0.028 + (1 - f) * 0.014, 0.006], [0.03 + (1 - f) * 0.014, -0.012], [-0.08, -0.02]]) { pos.push(x + s * dx, y + dy, z); uv.push(z * 3, dx * 3); }
      if (i) for (let k = 0; k < 3; k++) { const a = (i - 1) * 4 + k; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
    });
    if (idx.length) kit.put(surfGeo(pos, uv, idx, V3(s, 0.4, 0)), m.carbonSolid);

    // door shut lines: down from the window, round the sill, and back up
    const top = (z) => S.topAt(S.C.xb(z) + 0.02, z) + 0.01;
    const low = Math.max(S.F.ys(doorF), S.F.ys(doorR)) + 0.09;
    const cut = B.doorCut ?? 0.1;
    ribbon(kit, flank, [
      [top(doorF), doorF], [0.55, doorF + cut * 0.2], [low + 0.05, doorF + cut * 0.1], [low, doorF - 0.06],
      [low, doorR + 0.2], [low + 0.07, doorR + 0.08], [0.62, doorR + cut * 0.05], [top(doorR), doorR - cut * 0.35],
    ], m.gap, { width: 0.0065, lift: 0.002, step: 0.02, round: true });
    if (B.handle !== false) {
      const [hy, hz] = B.handle ?? [0.74, doorR + 0.24];
      const h = flank(hy, hz);
      if (h) {
        lune(kit, flank, [[hy + 0.017, hz - 0.09], [hy + 0.019, hz + 0.09]], [[hy - 0.017, hz - 0.09], [hy - 0.013, hz + 0.09]], m.gap, { nu: 6, nv: 2, lift: 0.002 });
        ribbon(kit, flank, [[hy + 0.004, hz - 0.08], [hy + 0.006, hz + 0.08]], m.paintTrim, { width: 0.017, lift: 0.007, step: 0.04 });
      }
    }
    // small side markers
    for (const [y, z, mat] of [[B.markerY?.[0] ?? 0.5, S.arches[0].z + S.arches[0].R + 0.12, m.amberMat], [B.markerY?.[1] ?? 0.54, S.arches[1].z - S.arches[1].R - 0.12, m.tailMat]]) {
      ribbon(kit, flank, [[y, z - 0.035], [y + 0.004, z + 0.035]], mat, { width: 0.014, lift: 0.004, step: 0.035 });
    }
  });

  // panel gaps: front lid, rear lid, bumpers
  for (const path of B.seams ?? []) {
    const f = { top: onTop(ctx), front: onFront(ctx), rear: onRear(ctx) }[path.on];
    if (path.on === 'side') pair((s) => ribbon(kit, onSide(ctx, s), path.pts, m.gap, { width: 0.006, lift: 0.002, round: true }));
    else pair((s) => ribbon(kit, f, flip(path.pts, s), m.gap, { width: 0.006, lift: 0.002, round: true }));
  }
  // round fuel flap
  if (B.fuel !== false) {
    const [fy, fz] = B.fuel ?? [0.76, S.arches[1].z + 0.1];
    const f = onSide(ctx, B.fuelSide ?? 1);
    const loop = Array.from({ length: 22 }, (_, i) => [fy + Math.sin((i / 22) * 2 * Math.PI) * 0.058, fz + Math.cos((i / 22) * 2 * Math.PI) * 0.058]);
    ribbon(kit, f, loop, m.gap, { width: 0.006, lift: 0.002, closed: true });
  }

  // two parked wipers at the foot of the windscreen
  const glassTop = (x, z) => hitTop(ctx, x, z);
  let zw = null;
  for (let z = S.cabTo; z > S.cabTo - 0.9; z -= 0.01) { const h = glassTop(0, z); if (h && h.glass) { zw = z; break; } }
  if (zw !== null) {
    for (const [x0, x1] of B.wipers ?? [[0.06, 0.62], [-0.56, 0.02]]) {
      const w = [];
      for (let i = 0; i <= 6; i++) {
        const x = x0 + ((x1 - x0) * i) / 6;
        const h = glassTop(x, zw - 0.05 - 0.13 * x * x - i * 0.006);
        if (h) { h.p.addScaledVector(h.n, 0.012); w.push(h); }
      }
      ribbonHits(kit, w, m.trimSolid, 0.016, 0.0);
    }
  }

  // diffuser with fins under the tail
  {
    const dg = new THREE.Group();
    group.add(dg);
    ctx.detach(dg, 0.82);
    const dk = makeKit();
    const D = { w: 0.62, y0: 0.15, y1: 0.33, fins: 5, ...B.diffuser };
    const back = hitRear(ctx, 0, D.y1 + 0.02);
    if (back) {
      const z = back.p.z;
      const n = D.fins;
      for (let i = 0; i < n; i++) {
        const x = -D.w + (2 * D.w * i) / (n - 1);
        const fin = new THREE.Shape();
        fin.moveTo(0.04, D.y0 + 0.0);
        fin.lineTo(-0.035, D.y0 + 0.035);
        fin.lineTo(-0.03, D.y1 + 0.01);
        fin.lineTo(0.3, D.y0 - 0.01);
        fin.closePath();
        const g = new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: false });
        g.translate(0, 0, -0.006);
        g.rotateY(-Math.PI / 2);
        dk.at(g, m.carbon, x, 0, z + 0.09 * x * x);
      }
      dk.at(plate(D.w * 2 + 0.1, 0.016, 0.5, 0.006), m.carbon, 0, (D.y0 + D.y1) / 2 - 0.035, z + 0.22, 0.36);
    }
    dk.flush(dg);
  }
  // plate and badges
  const pl = hitRear(ctx, 0, B.plateY ?? 0.5);
  if (B.plateY !== null && pl) {
    kit.at(plate(0.45, 0.125, 0.02, 0.006), m.trimSolid, 0, B.plateY ?? 0.5, pl.p.z - 0.004);
    const pg = new THREE.PlaneGeometry(0.42, 0.1);
    pg.rotateY(Math.PI);
    kit.at(pg, m.plate, 0, B.plateY ?? 0.5, pl.p.z - 0.017);
  }
  const badge = new THREE.CylinderGeometry(0.032, 0.034, 0.008, 24);
  badge.rotateX(Math.PI / 2);
  for (const h of [B.badge && hitFront(ctx, 0, B.badge), B.rearBadge && hitRear(ctx, 0, B.rearBadge)]) if (h) kit.stick(h, badge, m.chrome, 0.004);
  // flat floor
  kit.at(plate(1.5, 0.03, 3.7, 0.01), m.liner, 0, 0.165, 0);
  kit.flush(group);
}

/* Pipes at a point on the tail. */
function pipes(ctx, kit, list, opts = {}) {
  for (const [x, y, r] of list) {
    const h = hitRear(ctx, x, y);
    if (!h) continue;
    h.n.set(0, 0, -1);
    tipPipe(kit, ctx.m, h, r, opts.len ?? 0.14, opts.sides ?? 24, opts.sx ?? 1);
  }
}

export function* buildRoadCar(ctx, B) {
  const { group, m } = ctx;
  const S = yield* shellFor(ctx.bodyId, B);
  // the skin is copied because a crash bends it; the glasshouse is shared
  const skin = S.skin.clone();
  skin.userData = S.skin.userData;
  const body = new THREE.Mesh(skin, m.paint);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  const cabGeo = S.cabin.clone();
  cabGeo.userData = S.cabin.userData;
  const cabin = new THREE.Mesh(cabGeo, m.paint);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  group.add(cabin);
  const glass = new THREE.Mesh(cabGeo, m.glass);
  glass.renderOrder = 3;
  group.add(glass);
  ctx.shell.push(body, cabin);
  ctx.glassSet.add(cabin);

  yield;
  wheelHouses(ctx, S, B);
  yield;
  const fill = cabinFill(ctx, S, B);
  ctx.roadCockpit = { hide: [cabin, glass, fill] };
  ctx.shape = S;
  ctx.bodySpec = B;

  yield;
  // each wheel sits just inside the skin above it
  const specs = [];
  for (const [w, front] of [[B.wheels.f, true], [B.wheels.r, false]]) {
    const a = S.arches[front ? 0 : 1];
    for (const s of [1, -1]) {
      const h = hitSide(ctx, s, a.y + a.R + 0.012, a.z);
      const x = (h ? Math.abs(h.p.x) : 0.96) - w.w / 2 - (w.tuck ?? 0.012);
      specs.push({ x: s * x, z: w.z, r: w.r, w: w.w, front });
    }
  }
  ctx.wheels = addWheels(ctx, specs, B.rim);
  ctx.wheelZ = specs.map((w) => w.z);

  yield;
  const ez = S.cabTo + 0.05;
  const eyeHit = hitTop(ctx, 0, ez);
  ctx.eye = V3(0, (eyeHit ? eyeHit.p.y : 0.9) + 0.25, ez);

  mirrors(ctx, S, B);
  yield;
  const kit = makeKit();
  B.details(ctx, kit, S);
  yield;
  kit.flush(group);
  yield;
  roadTrim(ctx, S, B);
  yield;

  const wing = ctx.opts.wing;
  if (wing === 'gt') swanWing(ctx, B.wingZ ?? -2.0, { x: B.neckX ?? 0.4, width: B.wingW ?? 1.76 });
  else if (wing === 'stock' && B.stockWing) B.stockWing(ctx, S);
}

/* ── The cars ────────────────────────────────────────────── */

export const BODIES = {
  /* Le Mans style hypercar: teardrop cabin, deep intakes, swan-neck wing. */
  gt: {
    ends: [-2.24, 2.16],
    plan: [[-2.24, 0.9], [-1.4, 0.95], [-0.2, 0.92], [0.7, 0.93], [1.4, 0.95], [2.16, 0.88]],
    flare: [0.035, 0.045], inset: 0.085,
    yc: [[-2.24, 0.84], [-1.6, 0.93], [-0.9, 0.95], [0.2, 0.84], [1.0, 0.72], [1.5, 0.64], [2.16, 0.47]],
    yf: [[-2.24, 0.88], [-1.4, 0.94], [-0.4, 0.84], [0.6, 0.79], [1.38, 0.85], [2.16, 0.56]],
    yh: [[-2.24, 0.8], [-1.4, 0.85], [-0.2, 0.75], [1.38, 0.765], [2.16, 0.48]],
    ym: [[-2.24, 0.64], [-1.4, 0.6], [0, 0.6], [1.4, 0.58], [2.16, 0.38]],
    ys: [[-2.24, 0.34], [-1.7, 0.22], [1.8, 0.18], [2.16, 0.19]],
    yb: [[-2.24, 0.26], [-1.8, 0.13], [2.16, 0.13]],
    dip: [[0.9, 0], [1.4, 0.03], [2.0, 0]],
    soft: { shoulder: 0.5 },
    nose: { d: 0.15, y: 0.37, n: 3.2, bow: 0.3, from: 1.2 },
    tail: { d: 0.07, y: 0.6, n: 5, bow: 0.14, from: -1.5 },
    wheels: { f: { z: 1.38, r: 0.35, w: 0.29 }, r: { z: -1.36, r: 0.36, w: 0.34 } },
    cab: {
      yt: [[-2.0, 0.86], [-1.3, 1.02], [-0.7, 1.12], [-0.15, 1.16], [0.12, 1.14], [0.6, 0.94], [1.05, 0.68]],
      xr: [[-2.0, 0.2], [-1.0, 0.42], [-0.2, 0.54], [0.15, 0.55], [1.05, 0.7]],
      xb: [[-2.0, 0.34], [-1.0, 0.66], [-0.3, 0.77], [0.4, 0.79], [1.05, 0.74]],
      drop: [[-2.0, 0.04], [0, 0.06], [1.05, 0.05]], hole: [-0.95, 0.88], soft: 0.6,
    },
    glass: { top: 0.14, rear: [-1.5, -0.9], side: [-0.78, -0.42], rearPillar: 0.1 },
    door: [0.72, -0.62], doorCut: 0.16,
    rim: { n: 5, twin: true, root: 0.16, splay: 0.24, w0: 0.03, w1: 0.022, dish: 0.07 },
    splitter: { y: 0.15, out: 0.09, w: 0.88, fences: true }, diffuser: { w: 0.66, y1: 0.36, fins: 7 },
    archMat: 'trim', plateY: null, wingZ: -2.02, wingW: 1.84,
    dark: (x, y, z) => Math.max(0.235 - y, -1),
    seams: [
      { on: 'top', pts: [[0.7, 0.98], [0.52, 1.1], [0.48, 1.6], [0.4, 1.92], [0, 2.0]] },
      { on: 'side', pts: [[0.32, 1.86], [0.52, 1.88], [0.66, 1.84]] },
      { on: 'top', pts: [[0, -1.62], [0.5, -1.6], [0.62, -1.2], [0.7, -0.75]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      pair((s) => {
        // tall lamp blades in the wings
        lampUnit(ctx, kit, front, flip([[0.5, 0.545], [0.66, 0.62], [0.82, 0.68]], s), flip([[0.52, 0.47], [0.68, 0.5], [0.84, 0.53]], s), {
          eyes: [[s * 0.62, 0.548, 0.03], [s * 0.71, 0.578, 0.03]], guide: flip([[0.53, 0.485], [0.68, 0.517], [0.82, 0.55], [0.81, 0.64]], s),
        });
        intake(ctx, kit, front, flip([[0.5, 0.4], [0.65, 0.41], [0.77, 0.43]], s), flip([[0.44, 0.21], [0.62, 0.21], [0.75, 0.23]], s), { slats: 2 });
        // wing-top louvres
        for (let i = 0; i < 5; i++) strut(kit, top, [s * (0.66 - i * 0.004), 1.5 - i * 0.055], [s * (0.86 - i * 0.004), 1.48 - i * 0.055], m.trim, { h: 0.024, d: 0.006, out: 0.003 });
        // bonnet exit duct
        intake(ctx, kit, top, flip([[0.1, 1.42], [0.3, 1.4], [0.46, 1.32]], s), flip([[0.12, 1.62], [0.26, 1.6], [0.4, 1.52]], s), { fill: 'none', slats: 2 });
        const flank = onSide(ctx, s);
        // deep intake behind the door
        intake(ctx, kit, flank, [[0.78, -0.94], [0.76, -0.7], [0.66, -0.44]], [[0.38, -0.92], [0.4, -0.72], [0.54, -0.44]], { slats: 1 });
        // vent behind the front wheel
        intake(ctx, kit, flank, [[0.7, 0.88], [0.66, 0.72]], [[0.4, 0.92], [0.46, 0.76]], { fill: 'none', slats: 3, nu: 6 });
      });
      intake(ctx, kit, front, [[-0.42, 0.32], [0, 0.34], [0.42, 0.32]], [[-0.4, 0.2], [0, 0.2], [0.4, 0.2]], { slats: 1 });
      // full-width light blade over a black tail panel
      lune(kit, rear, [[-0.82, 0.76], [0, 0.79], [0.82, 0.76]], [[-0.8, 0.5], [0, 0.5], [0.8, 0.5]], m.lampBed, { nu: 24, nv: 4, lift: 0.003 });
      lune(kit, rear, [[-0.7, 0.66], [0, 0.68], [0.7, 0.66]], [[-0.68, 0.52], [0, 0.52], [0.68, 0.52]], m.grille, { nu: 20, nv: 3, lift: 0.005 });
      ribbon(kit, rear, [[-0.8, 0.62], [-0.79, 0.725], [-0.4, 0.745], [0, 0.75], [0.4, 0.745], [0.79, 0.725], [0.8, 0.62]], m.tailMat, { width: 0.018, lift: 0.014, step: 0.03 });
      pipes(ctx, kit, [[0.14, 0.44, 0.052], [-0.14, 0.44, 0.052]]);
      // engine cover louvres and a roof scoop
      for (let i = 0; i < 6; i++) strut(kit, top, [-0.3 + i * 0.012, -1.56 - i * 0.075], [0.3 - i * 0.012, -1.56 - i * 0.075], m.trim, { h: 0.045, d: 0.012, out: 0.006 });
      const roof = hitTop(ctx, 0, -0.3);
      if (roof) {
        const sc = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
        sc.scale(0.15, 0.085, 0.42);
        kit.at(sc, m.paint, 0, roof.p.y - 0.02, -0.52);
        const mouth = new THREE.CircleGeometry(1, 20, 0, Math.PI);
        mouth.scale(0.115, 0.06, 1);
        kit.at(mouth, m.hollow, 0, roof.p.y - 0.004, -0.205, -0.35);
        // spine fin
        const fin = new THREE.Shape();
        fin.moveTo(-0.62, 0.86); fin.lineTo(-1.95, 0.8); fin.lineTo(-2.0, 1.04); fin.quadraticCurveTo(-1.3, 1.16, -0.62, 1.14); fin.closePath();
        const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.014, bevelEnabled: false, curveSegments: 12 });
        fg.translate(0, 0, -0.007);
        fg.rotateY(-Math.PI / 2);
        kit.put(fg, m.carbon);
      }
    },
    stockWing(ctx) { swanWing(ctx, -2.0, { width: 1.84, rise: 0.3, chord: 0.38, x: 0.42 }); },
  },

  /* Angular V12 wedge. */
  toro: {
    ends: [-2.26, 2.2],
    plan: [[-2.26, 0.92], [-1.4, 0.97], [-0.3, 0.94], [0.6, 0.93], [1.4, 0.95], [2.2, 0.88]],
    flare: [0.025, 0.04], inset: 0.09,
    yc: [[-2.26, 0.86], [-1.6, 0.93], [-0.8, 0.93], [0.4, 0.8], [1.0, 0.71], [1.6, 0.61], [2.2, 0.44]],
    yf: [[-2.26, 0.87], [-1.4, 0.92], [-0.4, 0.84], [0.6, 0.79], [1.38, 0.835], [2.2, 0.51]],
    yh: [[-2.26, 0.79], [-1.4, 0.82], [-0.2, 0.74], [1.38, 0.755], [2.2, 0.43]],
    ym: [[-2.26, 0.66], [-1.4, 0.62], [0, 0.56], [1.4, 0.54], [2.2, 0.36]],
    ys: [[-2.26, 0.36], [-1.7, 0.23], [1.8, 0.18], [2.2, 0.2]],
    yb: [[-2.26, 0.3], [-1.8, 0.14], [2.2, 0.14]],
    soft: { shoulder: 0.08, mid: 0.4, crown: 0.4, valley: 0.4, low: 0.5 }, crownX: 0.84, valleyX: 0.42,
    nose: { d: 0.13, y: 0.36, n: 2.8, bow: 0.34, from: 1.2 },
    tail: { d: 0.08, y: 0.62, n: 4, bow: 0.16, from: -1.6 },
    wheels: { f: { z: 1.4, r: 0.35, w: 0.28 }, r: { z: -1.36, r: 0.365, w: 0.36 } },
    cab: {
      yt: [[-1.95, 0.88], [-1.2, 1.02], [-0.5, 1.12], [-0.1, 1.145], [0.14, 1.125], [0.6, 0.93], [1.16, 0.65]],
      xr: [[-1.95, 0.42], [-0.6, 0.5], [0.14, 0.52], [1.16, 0.72]],
      xb: [[-1.95, 0.62], [-0.8, 0.78], [0.4, 0.8], [1.16, 0.77]],
      drop: [[-1.95, 0.02], [0, 0.035], [1.16, 0.035]], hole: [-0.95, 0.98], soft: 0.15, bulge: 0.012, bow: 0.12,
    },
    glass: { top: 0.16, rear: [-1.35, -0.62], side: [-0.7, -0.36], rearPillar: 0.09 },
    door: [0.72, -0.62], doorCut: 0.1,
    rim: { n: 5, twin: true, root: 0.1, splay: 0.3, w0: 0.036, w1: 0.03, dish: 0.045 },
    splitter: { y: 0.16, out: 0.05, w: 0.86 }, diffuser: { w: 0.66, y1: 0.37, fins: 6 },
    archMat: 'trim', plateY: 0.52, badge: 0.42, wingZ: -2.04,
    dark: (x, y) => 0.24 - y,
    seams: [
      { on: 'top', pts: [[0.72, 1.06], [0.5, 1.15], [0.44, 1.7], [0.3, 2.02], [0, 2.06]] },
      { on: 'top', pts: [[0, -1.72], [0.56, -1.7], [0.62, -1.1]] },
      { on: 'side', pts: [[0.3, 1.9], [0.44, 1.92], [0.56, 1.86]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      pair((s) => {
        lampUnit(ctx, kit, front, flip([[0.46, 0.455], [0.66, 0.54], [0.86, 0.615]], s), flip([[0.52, 0.41], [0.68, 0.45], [0.87, 0.5]], s), {
          eyes: [[s * 0.75, 0.533, 0.022]], guide: flip([[0.52, 0.45], [0.66, 0.487], [0.74, 0.478], [0.84, 0.51]], s), guideW: 0.012,
        });
        // upper branch of the Y
        ribbon(kit, front, flip([[0.66, 0.487], [0.76, 0.555], [0.85, 0.595]], s), m.drlMat, { width: 0.012, lift: 0.011, step: 0.03 });
        intake(ctx, kit, front, flip([[0.3, 0.33], [0.54, 0.36], [0.76, 0.4]], s), flip([[0.42, 0.21], [0.58, 0.21], [0.74, 0.23]], s), { slats: 1 });
        strut(kit, front, [s * 0.56, 0.36], [s * 0.66, 0.21], m.trim, { h: 0.03, d: 0.02, out: 0.012 });
        const flank = onSide(ctx, s);
        // blade intakes: a big one behind the door, a slim one on the shoulder
        intake(ctx, kit, flank, [[0.7, -0.93], [0.7, -0.66], [0.5, -0.2]], [[0.3, -0.93], [0.31, -0.6], [0.4, -0.2]], { lip: 'trim', slats: 1 });
        intake(ctx, kit, top, flip([[0.8, -0.66], [0.82, -1.0]], s), flip([[0.64, -0.7], [0.66, -1.06]], s), { slats: 1, nu: 6 });
        ribbon(kit, flank, [[0.3, 0.86], [0.42, 0.78], [0.5, 0.5], [0.52, 0.1]], m.gap, { width: 0.005, lift: 0.002 });
        // Y tail lamps
        lune(kit, rear, flip([[0.36, 0.78], [0.6, 0.79], [0.86, 0.78]], s), flip([[0.42, 0.66], [0.62, 0.62], [0.86, 0.6]], s), m.lampBed, { lift: 0.003 });
        for (const l of [[[0.45, 0.72], [0.62, 0.705], [0.74, 0.76]], [[0.62, 0.705], [0.72, 0.655]], [[0.66, 0.708], [0.84, 0.705]]]) ribbon(kit, rear, flip(l, s), m.tailMat, { width: 0.017, lift: 0.014, step: 0.03 });
      });
      lune(kit, rear, [[-0.78, 0.6], [0, 0.62], [0.78, 0.6]], [[-0.7, 0.36], [0, 0.36], [0.7, 0.36]], m.hollow, { nu: 22, nv: 4, lift: 0.003 });
      lune(kit, rear, [[-0.76, 0.58], [0, 0.6], [0.76, 0.58]], [[-0.68, 0.38], [0, 0.38], [0.68, 0.38]], m.grille, { nu: 22, nv: 4, lift: 0.005 });
      pipes(ctx, kit, [[0.1, 0.7, 0.05], [-0.1, 0.7, 0.05]], { sides: 6, len: 0.12 });
      // bonnet creases and hexagon engine slats
      pair((s) => ribbon(kit, top, flip([[0.16, 2.0], [0.32, 1.1]], s), m.paintTrim, { width: 0.012, lift: 0.004 }));
      for (let i = 0; i < 4; i++) {
        const z = -0.86 - i * 0.2;
        strut(kit, (x, y) => hitTop(ctx, x, y), [-0.32 + i * 0.02, z], [0.32 - i * 0.02, z], m.trim, { h: 0.12, d: 0.02, out: 0.014 });
      }
    },
    stockWing(ctx) { swanWing(ctx, -2.08, { width: 1.66, rise: 0.15, chord: 0.28, x: 0.44 }); },
  },

  /* Curvy Italian berlinetta. */
  cavallo: {
    ends: [-2.18, 2.16],
    plan: [[-2.18, 0.86], [-1.36, 0.95], [-0.2, 0.9], [0.6, 0.91], [1.38, 0.94], [2.16, 0.84]],
    flare: [0.035, 0.055], inset: 0.1, flareLen: 0.5,
    yc: [[-2.18, 0.84], [-1.5, 0.92], [-0.8, 0.94], [0.3, 0.83], [0.9, 0.74], [1.5, 0.64], [2.16, 0.47]],
    yf: [[-2.18, 0.86], [-1.34, 0.96], [-0.4, 0.84], [0.5, 0.78], [1.36, 0.85], [2.16, 0.55]],
    yh: [[-2.18, 0.78], [-1.34, 0.86], [-0.2, 0.75], [1.36, 0.765], [2.16, 0.47]],
    ym: [[-2.18, 0.64], [-1.36, 0.6], [0, 0.55], [1.38, 0.58], [2.16, 0.38]],
    ys: [[-2.18, 0.34], [-1.7, 0.22], [1.8, 0.18], [2.16, 0.19]],
    yb: [[-2.18, 0.28], [-1.8, 0.14], [2.16, 0.14]],
    soft: { shoulder: 0.9, mid: 1, crown: 1, valley: 1, low: 1 }, crownX: 0.78, valleyX: 0.44, dip: [[0.7, 0], [1.3, 0.035], [2, 0.01]],
    nose: { d: 0.16, y: 0.36, n: 2.7, bow: 0.3, from: 1.2 },
    tail: { d: 0.08, y: 0.62, n: 3.6, bow: 0.2, from: -1.5 },
    wheels: { f: { z: 1.36, r: 0.345, w: 0.27 }, r: { z: -1.32, r: 0.355, w: 0.33 } },
    cab: {
      yt: [[-1.8, 0.86], [-1.2, 1.0], [-0.6, 1.14], [-0.15, 1.19], [0.12, 1.17], [0.6, 0.97], [1.1, 0.68]],
      xr: [[-1.8, 0.34], [-0.7, 0.48], [0.1, 0.53], [1.1, 0.7]],
      xb: [[-1.8, 0.5], [-0.8, 0.72], [0.35, 0.77], [1.1, 0.73]],
      drop: [[-1.8, 0.04], [0, 0.07], [1.1, 0.05]], hole: [-0.9, 0.92], soft: 0.85, bulge: 0.03,
    },
    glass: { top: 0.14, rear: [-1.42, -0.62], side: [-0.86, -0.48], rearPillar: 0.07 },
    door: [0.7, -0.62], doorCut: 0.14,
    rim: { n: 5, twin: true, root: 0.05, splay: 0.17, w0: 0.03, w1: 0.018, dish: 0.055 },
    splitter: { y: 0.16, out: 0.035, w: 0.8 }, diffuser: { w: 0.56, y1: 0.34, fins: 5 },
    plateY: 0.47, badge: 0.5, rearBadge: 0.72, wingZ: -1.92,
    dark: (x, y) => 0.215 - y,
    seams: [
      { on: 'top', pts: [[0.7, 1.0], [0.52, 1.1], [0.48, 1.6], [0.34, 1.96], [0, 2.02]] },
      { on: 'top', pts: [[0, -1.68], [0.46, -1.64], [0.58, -1.0]] },
      { on: 'side', pts: [[0.32, 1.82], [0.48, 1.85], [0.64, 1.8]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      pair((s) => {
        // swept lamp that climbs the wing
        lampUnit(ctx, kit, front, flip([[0.5, 0.535], [0.66, 0.62], [0.84, 0.69]], s), flip([[0.56, 0.5], [0.7, 0.545], [0.86, 0.6]], s), {
          eyes: [[s * 0.7, 0.585, 0.024], [s * 0.765, 0.612, 0.021]], guide: flip([[0.56, 0.512], [0.7, 0.555], [0.83, 0.605]], s), guideW: 0.011,
        });
        intake(ctx, kit, front, flip([[0.52, 0.36], [0.65, 0.37], [0.75, 0.39]], s), flip([[0.5, 0.215], [0.64, 0.215], [0.73, 0.235]], s), { slats: 1 });
        const flank = onSide(ctx, s);
        // scallop that starts in the door and ends in the intake
        intake(ctx, kit, flank, [[0.74, -0.88], [0.71, -0.64], [0.6, -0.36]], [[0.46, -0.86], [0.48, -0.62], [0.565, -0.36]], { fill: 'mesh' });
        ribbon(kit, flank, [[0.58, -0.36], [0.53, 0.1], [0.5, 0.6]], m.gap, { width: 0.004, lift: 0.002 });
        // twin round tail lamps in black rings
        for (const x of [0.5, 0.7]) {
          const h = rear(s * x, 0.7);
          if (!h) continue;
          const disc = new THREE.CylinderGeometry(0.07, 0.07, 0.02, 28); disc.rotateX(Math.PI / 2);
          kit.stick(h, disc, m.lampBedSolid, 0.004);
          kit.stick(h, new THREE.TorusGeometry(0.052, 0.0085, 8, 30), m.tailMat, 0.017);
          kit.stick(h, new THREE.TorusGeometry(0.072, 0.006, 8, 30), m.trimSolid, 0.01);
          const core = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 20); core.rotateX(Math.PI / 2);
          kit.stick(h, core, m.chrome, 0.008);
        }
        // three louvres on each front wing
        for (let i = 0; i < 3; i++) strut(kit, top, [s * 0.68, 1.42 - i * 0.07], [s * 0.82, 1.4 - i * 0.07], m.trim, { h: 0.026, d: 0.006, out: 0.002 });
      });
      intake(ctx, kit, front, [[-0.44, 0.36], [0, 0.375], [0.44, 0.36]], [[-0.4, 0.2], [0, 0.2], [0.4, 0.2]], {});
      lune(kit, rear, [[-0.72, 0.58], [0, 0.6], [0.72, 0.58]], [[-0.64, 0.38], [0, 0.38], [0.64, 0.38]], m.grille, { nu: 20, nv: 3, lift: 0.004 });
      pipes(ctx, kit, [[0.44, 0.4, 0.046], [0.55, 0.4, 0.046], [-0.44, 0.4, 0.046], [-0.55, 0.4, 0.046]]);
      for (let i = 0; i < 5; i++) strut(kit, top, [-0.2, -1.5 - i * 0.05], [0.2, -1.5 - i * 0.05], m.trim, { h: 0.02, d: 0.006, out: 0.002 });
    },
    stockWing(ctx) { lipSpoiler(ctx, -2.2, 0.7, { height: 0.035 }); },
  },

  /* Front-engine German coupe. */
  bavaria: {
    ends: [-2.24, 2.26],
    plan: [[-2.24, 0.86], [-1.4, 0.92], [-0.2, 0.89], [0.6, 0.89], [1.42, 0.92], [2.26, 0.88]],
    flare: [0.03, 0.045], inset: 0.06,
    yc: [[-2.24, 1.0], [-1.7, 1.03], [-0.8, 1.0], [0.5, 0.98], [1.0, 0.965], [1.7, 0.91], [2.26, 0.8]],
    yf: [[-2.24, 0.98], [-1.4, 0.99], [-0.4, 0.94], [0.5, 0.93], [1.42, 0.92], [2.26, 0.79]],
    yh: [[-2.24, 0.88], [-1.4, 0.89], [0, 0.85], [1.42, 0.82], [2.26, 0.7]],
    ym: [[-2.24, 0.7], [-1.4, 0.66], [0, 0.62], [1.42, 0.62], [2.26, 0.52]],
    ys: [[-2.24, 0.34], [-1.7, 0.24], [1.8, 0.2], [2.26, 0.22]],
    yb: [[-2.24, 0.26], [-1.8, 0.16], [2.26, 0.16]],
    soft: { shoulder: 0.25, mid: 0.8, crown: 0.7 }, crownX: 0.82, valleyX: 0.42, dip: [[0.8, 0], [1.2, 0.012], [2.1, 0.012]],
    nose: { d: 0.1, y: 0.52, n: 4.4, bow: 0.24, from: 1.4 },
    tail: { d: 0.08, y: 0.68, n: 4.6, bow: 0.18, from: -1.6 },
    wheels: { f: { z: 1.44, r: 0.35, w: 0.28 }, r: { z: -1.36, r: 0.355, w: 0.3 } },
    cab: {
      yt: [[-2.0, 0.97], [-1.45, 1.18], [-0.85, 1.35], [-0.25, 1.4], [0.12, 1.375], [0.5, 1.2], [1.02, 0.91]],
      xr: [[-2.0, 0.56], [-0.9, 0.55], [0.1, 0.57], [1.02, 0.72]],
      xb: [[-2.0, 0.68], [-1.0, 0.76], [0.3, 0.785], [1.02, 0.76]],
      drop: [[-2.0, 0.03], [0, 0.06], [1.02, 0.04]], hole: [-1.6, 0.86], soft: 0.5, bow: 0.12,
    },
    glass: { top: 0.13, rear: [-1.86, -0.98], side: [-1.42, -0.98], rearPillar: 0.06, bPillar: [-0.38, -0.44, 0.025] },
    seatZ: -0.35,
    door: [0.7, -0.5], doorCut: 0.08, mirrorZ: 0.5,
    rim: { n: 5, twin: true, root: 0.09, splay: 0.23, w0: 0.028, w1: 0.018, dish: 0.045 },
    splitter: { y: 0.18, out: 0.04, w: 0.84 }, diffuser: { w: 0.56, y1: 0.34, fins: 5 },
    plateY: 0.7, rearBadge: 0.88, badge: 0.74, wingZ: -2.04, handle: [0.8, -0.24], fuel: [0.8, -1.42], fuelSide: -1,
    dark: (x, y) => 0.25 - y,
    seams: [
      { on: 'top', pts: [[0.74, 0.92], [0.7, 1.2], [0.66, 2.0], [0.4, 2.16], [0, 2.2]] },
      { on: 'top', pts: [[0.68, -1.9], [0.7, -2.12], [0, -2.18]] },
      { on: 'side', pts: [[0.34, 1.92], [0.56, 1.94], [0.78, 1.9]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      pair((s) => {
        // tall kidneys with vertical bars
        const kt = flip([[0.045, 0.68], [0.14, 0.7], [0.235, 0.67]], s);
        const kb = flip([[0.05, 0.36], [0.14, 0.34], [0.2, 0.38]], s);
        lune(kit, front, kt, kb, m.hollow, { nu: 10, nv: 6, lift: 0.003 });
        for (let i = 1; i < 7; i++) {
          const u = i / 7;
          const a = lineAt(kt, u);
          const b = lineAt(kb, u);
          ribbon(kit, front, [a, b], m.trim, { width: 0.01, lift: 0.012, step: 0.06 });
        }
        ribbon(kit, front, rimLine(kt, kb), m.trim, { width: 0.02, lift: 0.012, step: 0.03, closed: true });
        lampUnit(ctx, kit, front, flip([[0.36, 0.69], [0.6, 0.715], [0.86, 0.73]], s), flip([[0.4, 0.62], [0.62, 0.615], [0.87, 0.64]], s), {
          eyes: [[s * 0.55, 0.668, 0.026], [s * 0.7, 0.676, 0.026]], guide: flip([[0.44, 0.64], [0.52, 0.632], [0.66, 0.632], [0.82, 0.65], [0.83, 0.71]], s), guideW: 0.012,
        });
        intake(ctx, kit, front, flip([[0.5, 0.46], [0.66, 0.48], [0.82, 0.5]], s), flip([[0.46, 0.25], [0.64, 0.24], [0.8, 0.27]], s), { slats: 1 });
        // L-shaped tail lamps
        lune(kit, rear, flip([[0.4, 0.87], [0.62, 0.885], [0.86, 0.88]], s), flip([[0.42, 0.8], [0.64, 0.79], [0.86, 0.74]], s), m.lampBed, { lift: 0.003 });
        ribbon(kit, rear, flip([[0.43, 0.835], [0.62, 0.842], [0.82, 0.84], [0.835, 0.77]], s), m.tailMat, { width: 0.024, lift: 0.013, step: 0.03 });
        lune(kit, rear, flip([[0.4, 0.87], [0.62, 0.885], [0.86, 0.88]], s), flip([[0.42, 0.8], [0.64, 0.79], [0.86, 0.74]], s), m.redCover, { lift: 0.017 });
        intake(ctx, kit, rear, flip([[0.6, 0.52], [0.72, 0.53], [0.8, 0.52]], s), flip([[0.62, 0.34], [0.72, 0.34], [0.78, 0.36]], s), { fill: 'none' });
        const flank = onSide(ctx, s);
        intake(ctx, kit, flank, [[0.72, 0.93], [0.71, 0.8]], [[0.5, 0.96], [0.6, 0.82]], { fill: 'none', slats: 1, nu: 5 });
        ribbon(kit, flank, [[0.78, 0.9], [0.775, 0.2], [0.79, -0.6], [0.82, -1.3]], m.paintTrim, { width: 0.012, lift: 0.004, step: 0.06 });
        ribbon(kit, top, flip([[0.2, 2.1], [0.3, 1.1]], s), m.paintTrim, { width: 0.016, lift: 0.005 });
      });
      intake(ctx, kit, front, [[-0.42, 0.31], [0, 0.32], [0.42, 0.31]], [[-0.4, 0.22], [0, 0.22], [0.4, 0.22]], {});
      pipes(ctx, kit, [[0.5, 0.36, 0.046], [0.62, 0.36, 0.046], [-0.5, 0.36, 0.046], [-0.62, 0.36, 0.046]]);
    },
    stockWing(ctx) { lipSpoiler(ctx, -2.22, 0.72, { height: 0.035, chord: 0.12, mat: ctx.m.carbonSolid }); },
  },

  /* American fastback muscle car. */
  stallion: {
    ends: [-2.26, 2.28],
    plan: [[-2.26, 0.88], [-1.4, 0.94], [-0.2, 0.9], [0.6, 0.9], [1.46, 0.93], [2.28, 0.9]],
    flare: [0.03, 0.05], inset: 0.06,
    yc: [[-2.26, 1.0], [-1.7, 1.04], [-0.8, 1.02], [0.5, 1.0], [1.0, 0.99], [1.8, 0.94], [2.28, 0.84]],
    yf: [[-2.26, 0.99], [-1.4, 1.02], [-0.4, 0.95], [0.5, 0.94], [1.46, 0.95], [2.28, 0.83]],
    yh: [[-2.26, 0.9], [-1.4, 0.92], [0, 0.85], [1.46, 0.85], [2.28, 0.74]],
    ym: [[-2.26, 0.72], [-1.4, 0.68], [0, 0.62], [1.46, 0.64], [2.28, 0.56]],
    ys: [[-2.26, 0.34], [-1.7, 0.25], [1.8, 0.21], [2.28, 0.23]],
    yb: [[-2.26, 0.26], [-1.8, 0.17], [2.28, 0.17]],
    soft: { shoulder: 0.2, mid: 0.6, crown: 0.6 }, crownX: 0.84, valleyX: 0.44,
    nose: { d: 0.09, y: 0.58, n: 5, bow: 0.2, from: 1.5 },
    tail: { d: 0.06, y: 0.7, n: 6, bow: 0.14, from: -1.7 },
    wheels: { f: { z: 1.46, r: 0.355, w: 0.28 }, r: { z: -1.36, r: 0.365, w: 0.32 } },
    cab: {
      yt: [[-2.1, 0.98], [-1.5, 1.16], [-0.9, 1.31], [-0.35, 1.375], [-0.02, 1.35], [0.36, 1.18], [0.86, 0.92]],
      xr: [[-2.1, 0.5], [-0.9, 0.53], [0, 0.56], [0.86, 0.72]],
      xb: [[-2.1, 0.66], [-1.0, 0.77], [0.2, 0.795], [0.86, 0.77]],
      drop: [[-2.1, 0.03], [0, 0.055], [0.86, 0.04]], hole: [-1.6, 0.7], soft: 0.4, bow: 0.12,
    },
    glass: { top: -0.02, rear: [-1.98, -1.02], side: [-1.3, -0.98], rearPillar: 0.05, bPillar: [-0.58, -0.62, 0.025] },
    seatZ: -0.48,
    door: [0.52, -0.68], doorCut: 0.06, mirrorZ: 0.36,
    rim: { n: 5, twin: false, w0: 0.075, w1: 0.05, dish: 0.05, depth: 0.045 },
    splitter: { y: 0.19, out: 0.045, w: 0.86 }, diffuser: { w: 0.52, y1: 0.34, fins: 4 },
    plateY: 0.52, badge: null, rearBadge: 0.78, wingZ: -2.06, handle: [0.8, -0.42], fuel: [0.82, -1.42],
    dark: (x, y) => 0.25 - y,
    seams: [
      { on: 'top', pts: [[0.76, 0.78], [0.74, 1.1], [0.7, 2.02], [0.5, 2.2], [0, 2.24]] },
      { on: 'top', pts: [[0.66, -2.02], [0.7, -2.16], [0, -2.2]] },
      { on: 'side', pts: [[0.36, 1.95], [0.6, 1.97], [0.84, 1.94]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      // one wide mouth with the lamps set at its ends
      intake(ctx, kit, front, [[-0.58, 0.735], [0, 0.75], [0.58, 0.735]], [[-0.52, 0.48], [0, 0.46], [0.52, 0.48]], { nu: 24, nv: 6, width: 0.02 });
      const bar = front(0, 0.605);
      if (bar) { kit.stick(bar, chip(0.15, 0.05, 0.012, 0.005), m.chrome, 0.012); }
      pair((s) => {
        lampUnit(ctx, kit, front, flip([[0.6, 0.735], [0.74, 0.745], [0.88, 0.75]], s), flip([[0.6, 0.64], [0.74, 0.635], [0.88, 0.66]], s), {
          eyes: [[s * 0.69, 0.692, 0.027], [s * 0.79, 0.697, 0.025]],
        });
        for (let i = 0; i < 3; i++) ribbon(kit, front, flip([[0.845 + i * 0.018, 0.735], [0.835 + i * 0.018, 0.67]], s), m.drlMat, { width: 0.008, lift: 0.02, step: 0.03 });
        intake(ctx, kit, front, flip([[0.6, 0.46], [0.72, 0.47], [0.84, 0.48]], s), flip([[0.58, 0.29], [0.7, 0.28], [0.82, 0.3]], s), { slats: 1 });
        // three-bar tail lamps
        for (const x of [0.5, 0.62, 0.74]) {
          lune(kit, rear, flip([[x - 0.046, 0.87], [x + 0.036, 0.87]], s), flip([[x - 0.036, 0.66], [x + 0.046, 0.66]], s), m.lampBed, { nu: 3, nv: 6, lift: 0.003 });
          lune(kit, rear, flip([[x - 0.028, 0.85], [x + 0.016, 0.85]], s), flip([[x - 0.018, 0.68], [x + 0.026, 0.68]], s), m.tailMat, { nu: 3, nv: 6, lift: 0.012 });
        }
        // heat extractors on the bonnet
        intake(ctx, kit, top, flip([[0.3, 1.36], [0.48, 1.34]], s), flip([[0.28, 1.66], [0.44, 1.62]], s), { fill: 'none', slats: 3, nu: 6 });
        ribbon(kit, top, flip([[0.24, 2.16], [0.26, 0.95]], s), m.paintTrim, { width: 0.02, lift: 0.006 });
        const flank = onSide(ctx, s);
        ribbon(kit, flank, [[0.8, 0.94], [0.78, 0.2], [0.795, -0.8]], m.paintTrim, { width: 0.012, lift: 0.004, step: 0.06 });
        intake(ctx, kit, flank, [[0.84, -0.86], [0.83, -0.72]], [[0.66, -0.9], [0.74, -0.74]], { fill: 'none', nu: 5 });
      });
      lune(kit, rear, [[-0.44, 0.87], [0, 0.88], [0.44, 0.87]], [[-0.42, 0.66], [0, 0.66], [0.42, 0.66]], m.lampBed, { nu: 16, nv: 3, lift: 0.0025 });
      intake(ctx, kit, front, [[-0.5, 0.38], [0, 0.38], [0.5, 0.38]], [[-0.48, 0.26], [0, 0.26], [0.48, 0.26]], {});
      pipes(ctx, kit, [[0.52, 0.37, 0.05], [0.65, 0.37, 0.05], [-0.52, 0.37, 0.05], [-0.65, 0.37, 0.05]]);
    },
    stockWing(ctx) { lipSpoiler(ctx, -2.24, 0.76, { height: 0.06, chord: 0.16, mat: ctx.m.trimSolid }); },
  },

  /* American mid-engine sports car. */
  vette: {
    ends: [-2.22, 2.16],
    plan: [[-2.22, 0.93], [-1.4, 0.96], [-0.3, 0.92], [0.6, 0.92], [1.4, 0.94], [2.16, 0.84]],
    flare: [0.03, 0.04], inset: 0.09,
    yc: [[-2.22, 0.96], [-1.6, 0.99], [-0.9, 0.97], [0.3, 0.85], [0.9, 0.76], [1.5, 0.66], [2.16, 0.48]],
    yf: [[-2.22, 0.97], [-1.4, 0.99], [-0.4, 0.88], [0.6, 0.8], [1.4, 0.85], [2.16, 0.55]],
    yh: [[-2.22, 0.87], [-1.4, 0.88], [-0.2, 0.77], [1.4, 0.765], [2.16, 0.47]],
    ym: [[-2.22, 0.7], [-1.4, 0.64], [0, 0.58], [1.4, 0.58], [2.16, 0.38]],
    ys: [[-2.22, 0.36], [-1.7, 0.23], [1.8, 0.18], [2.16, 0.19]],
    yb: [[-2.22, 0.28], [-1.8, 0.14], [2.16, 0.14]],
    soft: { shoulder: 0.12, mid: 0.5, crown: 0.5, valley: 0.6, low: 0.6 }, crownX: 0.82, valleyX: 0.42, dip: [[0.8, 0], [1.4, 0.02], [2, 0]],
    nose: { d: 0.15, y: 0.37, n: 2.8, bow: 0.32, from: 1.2 },
    tail: { d: 0.06, y: 0.68, n: 5, bow: 0.12, from: -1.6 },
    wheels: { f: { z: 1.4, r: 0.35, w: 0.28 }, r: { z: -1.34, r: 0.365, w: 0.34 } },
    cab: {
      yt: [[-1.98, 0.95], [-1.3, 1.08], [-0.6, 1.19], [-0.15, 1.225], [0.1, 1.205], [0.6, 0.97], [1.08, 0.69]],
      xr: [[-1.98, 0.42], [-0.7, 0.5], [0.1, 0.53], [1.08, 0.7]],
      xb: [[-1.98, 0.6], [-0.8, 0.76], [0.35, 0.785], [1.08, 0.75]],
      drop: [[-1.98, 0.02], [0, 0.05], [1.08, 0.04]], hole: [-0.95, 0.9], soft: 0.3, bulge: 0.015,
    },
    glass: { top: 0.12, rear: [-1.5, -0.68], side: [-0.76, -0.5], rearPillar: 0.09 },
    door: [0.7, -0.62], doorCut: 0.12,
    rim: { n: 5, twin: true, root: 0.12, splay: 0.12, w0: 0.026, w1: 0.03, dish: 0.045 },
    splitter: { y: 0.16, out: 0.05, w: 0.82 }, diffuser: { w: 0.6, y1: 0.35, fins: 5 },
    plateY: 0.66, badge: 0.47, rearBadge: 0.86, wingZ: -2.02, handle: false,
    dark: (x, y) => 0.225 - y,
    seams: [
      { on: 'top', pts: [[0.7, 0.98], [0.54, 1.1], [0.5, 1.62], [0.36, 1.96], [0, 2.02]] },
      { on: 'top', pts: [[0, -1.98], [0.6, -1.92], [0.64, -1.0]] },
      { on: 'side', pts: [[0.32, 1.86], [0.5, 1.88], [0.64, 1.82]] },
    ],
    details(ctx, kit) {
      const { m } = ctx;
      const front = onFront(ctx);
      const rear = onRear(ctx);
      const top = onTop(ctx);
      pair((s) => {
        lampUnit(ctx, kit, front, flip([[0.48, 0.52], [0.66, 0.61], [0.86, 0.69]], s), flip([[0.54, 0.475], [0.7, 0.52], [0.87, 0.58]], s), {
          eyes: [[s * 0.68, 0.565, 0.024], [s * 0.755, 0.598, 0.022]], guide: flip([[0.55, 0.488], [0.7, 0.53], [0.85, 0.585], [0.84, 0.66]], s),
        });
        intake(ctx, kit, front, flip([[0.4, 0.37], [0.58, 0.395], [0.76, 0.425]], s), flip([[0.44, 0.21], [0.6, 0.21], [0.74, 0.235]], s), { slats: 2 });
        const flank = onSide(ctx, s);
        // boomerang intake behind the door with a painted blade
        intake(ctx, kit, flank, [[0.84, -0.92], [0.83, -0.68], [0.8, -0.46]], [[0.36, -0.94], [0.38, -0.66], [0.62, -0.42]], { slats: 0 });
        ribbon(kit, flank, [[0.8, -0.58], [0.62, -0.68], [0.4, -0.86]], m.paintTrim, { width: 0.05, lift: 0.012, step: 0.03 });
        ribbon(kit, flank, [[0.6, -0.4], [0.5, 0.2], [0.44, 0.7]], m.gap, { width: 0.004, lift: 0.002 });
        // stacked tail lamps
        lune(kit, rear, flip([[0.44, 0.87], [0.64, 0.885], [0.88, 0.87]], s), flip([[0.5, 0.74], [0.68, 0.73], [0.88, 0.72]], s), m.lampBed, { lift: 0.003 });
        for (const x of [0, 0.19]) ribbon(kit, rear, flip([[0.66 + x, 0.845], [0.52 + x, 0.84], [0.55 + x, 0.765], [0.67 + x, 0.765]], s), m.tailMat, { width: 0.017, lift: 0.013, step: 0.025 });
        intake(ctx, kit, rear, flip([[0.56, 0.6], [0.72, 0.61], [0.86, 0.6]], s), flip([[0.6, 0.44], [0.72, 0.43], [0.84, 0.45]], s), {});
        ribbon(kit, top, flip([[0.14, 2.02], [0.3, 1.05]], s), m.paintTrim, { width: 0.014, lift: 0.005 });
      });
      intake(ctx, kit, front, [[-0.32, 0.3], [0, 0.31], [0.32, 0.3]], [[-0.34, 0.2], [0, 0.2], [0.34, 0.2]], {});
      lune(kit, rear, [[-0.5, 0.58], [0, 0.6], [0.5, 0.58]], [[-0.5, 0.38], [0, 0.38], [0.5, 0.38]], m.hollow, { nu: 16, nv: 3, lift: 0.003 });
      pipes(ctx, kit, [[0.07, 0.47, 0.046], [0.19, 0.47, 0.046], [-0.07, 0.47, 0.046], [-0.19, 0.47, 0.046]], { sides: 24 });
      for (let i = 0; i < 5; i++) strut(kit, top, [-0.34, -1.62 - i * 0.07], [0.34, -1.62 - i * 0.07], m.trim, { h: 0.035, d: 0.01, out: 0.004 });
    },
    stockWing(ctx) { lipSpoiler(ctx, -2.2, 0.84, { height: 0.075, chord: 0.16, mat: ctx.m.trimSolid }); },
  },
};
