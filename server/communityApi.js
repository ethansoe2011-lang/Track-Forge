/* Community tracks: post a circuit, race it, compare lap times.

   One request handler shared by every backend. A store supplies the data:
   a JSON file behind the Vite server, D1 in the Worker, or localStorage in
   the browser when no server answers. Handlers take plain values and return
   { status, json } so each host can wrap them in its own request type. */

const SCENERIES = ['normal', 'daytona', 'mountain'];
const HILL_SIZES = [6, 11, 16];
const MAX_POINTS = 240;
const MAX_TRACKS = 5000;

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const fraction = (v) => Number.isFinite(num(v)) && v >= 0 && v < 1;
const idOk = (v) => typeof v === 'string' && /^[a-z0-9_-]{4,40}$/i.test(v);

export function newId(len = 8) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

const bad = (message, status = 400) => ({ status, json: { error: message } });
const ok = (json, status = 200) => ({ status, json });

/* Check a posted layout and return a clean copy, or a reason it is rejected. */
export function cleanLayout(layout) {
  if (!layout || !Array.isArray(layout.pts)) return { error: 'Missing track points.' };
  if (layout.pts.length < 4 || layout.pts.length > MAX_POINTS) return { error: 'Track has the wrong number of points.' };
  const pts = [];
  for (const p of layout.pts) {
    const x = num(p?.x);
    const z = num(p?.z);
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 2000 || Math.abs(z) > 2000) {
      return { error: 'Track points are out of range.' };
    }
    pts.push({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
  }
  const jumps = (Array.isArray(layout.jumps) ? layout.jumps : []).filter(fraction).slice(0, 8);
  const boosts = (Array.isArray(layout.boosts) ? layout.boosts : []).filter(fraction).slice(0, 8);
  const hills = (Array.isArray(layout.hills) ? layout.hills : [])
    .filter((h) => h && fraction(h.u) && HILL_SIZES.includes(h.h))
    .slice(0, 6)
    .map((h) => ({ u: h.u, h: h.h }));
  const scenery = SCENERIES.includes(layout.scenery) ? layout.scenery : 'normal';
  return { layout: { pts, jumps, boosts, hills, scenery } };
}

function cleanRun(body) {
  const best = num(body?.best);
  if (!Number.isFinite(best) || best < 5 || best > 1800) return { error: 'That lap time is not valid.' };
  const total = num(body?.total);
  const sectors = Array.isArray(body?.sectors) && body.sectors.length === 3
    && body.sectors.every((t) => Number.isFinite(num(t)) && t > 0 && t < 1800)
    ? body.sectors.map((t) => Math.round(t * 1000) / 1000)
    : null;
  const topSpeed = num(body?.topSpeed);
  return {
    run: {
      driver: clean(body?.driver, 16) || 'Driver',
      driverId: idOk(body?.driverId) ? body.driverId : 'anon',
      best: Math.round(best * 1000) / 1000,
      total: Number.isFinite(total) && total >= best ? Math.round(total * 1000) / 1000 : null,
      sectors,
      car: clean(body?.car, 16) || 'gt',
      topSpeed: Number.isFinite(topSpeed) ? Math.round(Math.min(600, Math.max(0, topSpeed))) : null,
    },
  };
}

/* Best run per driver, fastest first. */
export function leaderboard(runs) {
  const byDriver = new Map();
  for (const r of runs) {
    const key = r.driverId === 'anon' ? `anon:${r.driver}` : r.driverId;
    const prev = byDriver.get(key);
    if (!prev || r.best < prev.best) byDriver.set(key, r);
  }
  return [...byDriver.values()].sort((a, b) => a.best - b.best || a.createdAt - b.createdAt);
}

function summary(track, stats) {
  return {
    id: track.id,
    name: track.name,
    author: track.author,
    authorId: track.authorId,
    createdAt: track.createdAt,
    lapLen: track.lapLen,
    scenery: track.layout.scenery,
    pts: track.layout.pts,
    counts: {
      jumps: track.layout.jumps.length,
      hills: track.layout.hills.length,
      boosts: track.layout.boosts.length,
    },
    runs: stats?.runs || 0,
    drivers: stats?.drivers || 0,
    bestLap: stats?.bestLap ?? null,
    bestDriver: stats?.bestDriver ?? null,
  };
}

function details(track, runs) {
  const board = leaderboard(runs);
  const bestSectors = [Infinity, Infinity, Infinity];
  let topSpeed = 0;
  let totalBest = Infinity;
  for (const r of runs) {
    if (r.sectors) r.sectors.forEach((t, i) => { if (t < bestSectors[i]) bestSectors[i] = t; });
    if (r.topSpeed > topSpeed) topSpeed = r.topSpeed;
    if (r.total && r.total < totalBest) totalBest = r.total;
  }
  const avgBest = board.length ? board.reduce((a, r) => a + r.best, 0) / board.length : null;
  const stats = {
    runs: runs.length,
    drivers: board.length,
    bestLap: board[0]?.best ?? null,
    bestDriver: board[0]?.driver ?? null,
  };
  return {
    track: { ...summary(track, stats), layout: track.layout },
    stats: {
      ...stats,
      avgBest,
      bestSectors: bestSectors.map((t) => (Number.isFinite(t) ? t : null)),
      topSpeed: topSpeed || null,
      bestRace: Number.isFinite(totalBest) ? totalBest : null,
    },
    leaderboard: board.slice(0, 50),
    recent: runs.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 8),
  };
}

export function createCommunityApi(store) {
  async function listTracks(query) {
    const sort = ['new', 'popular', 'mine'].includes(query.sort) ? query.sort : 'new';
    const q = clean(query.q, 40).toLowerCase();
    const tracks = await store.allTracks();
    const stats = await store.trackStats();
    let list = tracks.map((t) => summary(t, stats.get(t.id)));
    if (sort === 'mine') list = list.filter((t) => t.authorId && t.authorId === query.author);
    if (q) list = list.filter((t) => t.name.toLowerCase().includes(q) || t.author.toLowerCase().includes(q));
    if (sort === 'popular') list.sort((a, b) => b.runs - a.runs || b.createdAt - a.createdAt);
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return ok({ tracks: list.slice(0, 120) });
  }

  async function postTrack(body) {
    const name = clean(body?.name, 32);
    if (name.length < 2) return bad('Give the track a name (2 letters or more).');
    const author = clean(body?.author, 16);
    if (!author) return bad('Enter a driver name.');
    const { layout, error } = cleanLayout(body?.layout);
    if (error) return bad(error);
    if ((await store.countTracks()) >= MAX_TRACKS) return bad('The community board is full.', 503);
    const lapLen = Number.isFinite(num(body?.lapLen)) ? Math.round(Math.min(5000, Math.max(100, body.lapLen))) : null;
    const track = {
      id: newId(),
      name,
      author,
      authorId: idOk(body?.authorId) ? body.authorId : 'anon',
      createdAt: Date.now(),
      lapLen,
      layout,
    };
    await store.insertTrack(track);
    return ok({ track: summary(track, null) }, 201);
  }

  async function getTrack(id) {
    const track = await store.getTrack(id);
    if (!track) return bad('Track not found.', 404);
    return ok(details(track, await store.runsFor(id)));
  }

  async function postRun(id, body) {
    const track = await store.getTrack(id);
    if (!track) return bad('Track not found.', 404);
    const { run, error } = cleanRun(body);
    if (error) return bad(error);
    run.id = newId(10);
    run.trackId = id;
    run.createdAt = Date.now();
    await store.insertRun(run);
    const board = leaderboard(await store.runsFor(id));
    const key = run.driverId === 'anon' ? null : run.driverId;
    const idx = board.findIndex((r) => (key ? r.driverId === key : r.id === run.id));
    return ok({
      rank: idx + 1,
      of: board.length,
      personalBest: idx >= 0 && board[idx].id === run.id,
      bestLap: board[0]?.best ?? null,
    }, 201);
  }

  /* method: 'GET' | 'POST'; path like '/api/tracks/abc'; query: plain object; body: parsed JSON */
  return async function handle(method, path, query = {}, body = null) {
    const parts = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    try {
      if (parts[0] === 'health') return ok({ ok: true });
      if (parts[0] !== 'tracks') return bad('Not found.', 404);
      if (parts.length === 1) {
        if (method === 'GET') return await listTracks(query);
        if (method === 'POST') return await postTrack(body);
      } else if (idOk(parts[1])) {
        if (parts.length === 2 && method === 'GET') return await getTrack(parts[1]);
        if (parts.length === 3 && parts[2] === 'runs' && method === 'POST') return await postRun(parts[1], body);
      }
      return bad('Not found.', 404);
    } catch (err) {
      return bad(err?.message || 'Server error.', 500);
    }
  };
}

/* In-memory store over a plain { tracks, runs } object; load and save are supplied by the host. */
export function createMemoryStore(data, save = () => {}) {
  data.tracks = Array.isArray(data.tracks) ? data.tracks : [];
  data.runs = Array.isArray(data.runs) ? data.runs : [];
  return {
    async allTracks() { return data.tracks; },
    async countTracks() { return data.tracks.length; },
    async getTrack(id) { return data.tracks.find((t) => t.id === id) || null; },
    async insertTrack(track) { data.tracks.push(track); save(data); },
    async runsFor(id) { return data.runs.filter((r) => r.trackId === id); },
    async insertRun(run) {
      data.runs.push(run);
      // keep the file bounded: drop the oldest runs first
      if (data.runs.length > 50000) data.runs.splice(0, data.runs.length - 50000);
      save(data);
    },
    async trackStats() {
      const byTrack = new Map();
      for (const r of data.runs) {
        let list = byTrack.get(r.trackId);
        if (!list) byTrack.set(r.trackId, (list = []));
        list.push(r);
      }
      const out = new Map();
      for (const [id, runs] of byTrack) {
        const board = leaderboard(runs);
        out.set(id, { runs: runs.length, drivers: board.length, bestLap: board[0]?.best ?? null, bestDriver: board[0]?.driver ?? null });
      }
      return out;
    },
  };
}
