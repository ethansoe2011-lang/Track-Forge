/* Community tracks: post a circuit, race it, compare lap times.

   One request handler shared by every backend. A store supplies the data:
   a JSON file behind the Vite server, D1 in the Worker (d1Store.js), or
   localStorage in the browser when no server answers. Handlers take plain values and return
   { status, json } so each host can wrap them in its own request type. */

const SCENERIES = ['normal', 'daytona', 'mountain', 'forest'];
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

// metres a second, a little above what the fastest car can do on a boost pad
const TOP_SPEED = 160;

/* Straight lines between the points: never longer than the real lap. */
const lapAtLeast = (pts) => pts.reduce((sum, p, i) => {
  const q = pts[(i + 1) % pts.length];
  return sum + Math.hypot(q.x - p.x, q.z - p.z);
}, 0);

function cleanRun(body, pts) {
  const best = num(body?.best);
  if (!Number.isFinite(best) || best < 5 || best > 1800) return { error: 'That lap time is not valid.' };
  if (best < lapAtLeast(pts) / TOP_SPEED) return { error: 'That lap time is too fast for this track.' };
  const total = num(body?.total);
  const sectors = Array.isArray(body?.sectors) && body.sectors.length === 3
    && body.sectors.every((t) => Number.isFinite(num(t)) && t > 0 && t < 1800)
    && Math.abs(body.sectors[0] + body.sectors[1] + body.sectors[2] - best) < 0.05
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

export const driverKey = (r) => (r.driverId === 'anon' ? `anon:${r.driver}` : r.driverId);

/* Best run per driver, fastest first. */
export function leaderboard(runs) {
  const byDriver = new Map();
  for (const r of runs) {
    const key = driverKey(r);
    const prev = byDriver.get(key);
    if (!prev || r.best < prev.best) byDriver.set(key, r);
  }
  return [...byDriver.values()].sort((a, b) => a.best - b.best || a.createdAt - b.createdAt);
}

/* driverId and authorId stay on the server: whoever knows one can post as that driver.
   Answers only say whether a track or a time belongs to the person who asked. */
const isMine = (id, me) => id !== 'anon' && id === me;

function summary(track, stats, me) {
  return {
    id: track.id,
    name: track.name,
    author: track.author,
    mine: isMine(track.authorId, me),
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

// only the site owner gets the id of a time: it is what a removal needs
const publicRun = (r, me, owner) => ({
  ...(owner ? { id: r.id } : {}),
  driver: r.driver,
  mine: isMine(r.driverId, me),
  best: r.best,
  total: r.total,
  sectors: r.sectors,
  car: r.car,
  topSpeed: r.topSpeed,
  createdAt: r.createdAt,
});

/* A store has these methods:
   listTracks({ sort, q, me, limit }) -> [{ track, stats }]
   countTracks(), getTrack(id), insertTrack(track)
   trackDetails(id, { board, recent }) -> { stats, leaderboard, recent }
   insertRun(run) -> { rank, of, personalBest, bestLap }
   deleteTrack(id), deleteRun(trackId, id) -> true when it was there */
export function createCommunityApi(store) {
  async function listTracks(query, me, owner) {
    const sort = ['new', 'popular', 'mine'].includes(query.sort) ? query.sort : 'new';
    const q = clean(query.q, 40).toLowerCase();
    if (sort === 'mine' && !me) return ok({ tracks: [], owner });
    const list = await store.listTracks({ sort, q, me, limit: 120 });
    return ok({ tracks: list.map(({ track, stats }) => summary(track, stats, me)), owner });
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
    return ok({ track: summary(track, null, track.authorId) }, 201);
  }

  async function getTrack(id, me, owner) {
    const track = await store.getTrack(id);
    if (!track) return bad('Track not found.', 404);
    const { stats, leaderboard: board, recent } = await store.trackDetails(id, { board: 50, recent: 8 });
    return ok({
      track: { ...summary(track, stats, me), layout: track.layout },
      stats,
      leaderboard: board.map((r) => publicRun(r, me, owner)),
      recent: recent.map((r) => publicRun(r, me, owner)),
      owner,
    });
  }

  async function postRun(id, body) {
    const track = await store.getTrack(id);
    if (!track) return bad('Track not found.', 404);
    const { run, error } = cleanRun(body, track.layout.pts);
    if (error) return bad(error);
    run.id = newId(10);
    run.trackId = id;
    run.createdAt = Date.now();
    return ok(await store.insertRun(run), 201);
  }

  /* A driver can delete a track they posted. The site owner can delete every track. */
  async function deleteTrack(id, me, owner) {
    const track = await store.getTrack(id);
    if (!track) return bad('Track not found.', 404);
    if (!owner && !isMine(track.authorId, me)) return bad('Only the driver who posted this track can delete it.', 403);
    await store.deleteTrack(id);
    return ok({ deleted: true });
  }

  async function deleteRun(trackId, id, owner) {
    if (!owner) return bad('Only the site owner can remove a lap time.', 403);
    if (!(await store.deleteRun(trackId, id))) return bad('Lap time not found.', 404);
    return ok({ deleted: true });
  }

  /* method: 'GET' | 'POST' | 'DELETE'; path like '/api/tracks/abc'; query: plain object; body: parsed JSON;
     owner: true when the host has proved that the site owner sent this */
  return async function handle(method, path, query = {}, body = null, { owner = false } = {}) {
    const parts = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const id = method === 'DELETE' ? body?.me : query.me;
    const me = idOk(id) ? id : null;
    try {
      if (parts[0] === 'health') return ok({ ok: true });
      if (parts[0] !== 'tracks') return bad('Not found.', 404);
      if (parts.length === 1) {
        if (method === 'GET') return await listTracks(query, me, owner);
        if (method === 'POST') return await postTrack(body);
      } else if (idOk(parts[1])) {
        if (parts.length === 2 && method === 'GET') return await getTrack(parts[1], me, owner);
        if (parts.length === 2 && method === 'DELETE') return await deleteTrack(parts[1], me, owner);
        if (parts.length === 4 && parts[2] === 'runs' && method === 'DELETE') return await deleteRun(parts[1], parts[3], owner);
        if (parts.length === 3 && parts[2] === 'runs' && method === 'POST') return await postRun(parts[1], body);
      }
      return bad('Not found.', 404);
    } catch (err) {
      console.error('community api', err);
      return bad('The server had a problem. Try again in a moment.', 500);
    }
  };
}

/* In-memory store over a plain { tracks, runs } object; load and save are supplied by the host. */
export function createMemoryStore(data, save = () => {}) {
  data.tracks = Array.isArray(data.tracks) ? data.tracks : [];
  data.runs = Array.isArray(data.runs) ? data.runs : [];
  const runsFor = (id) => data.runs.filter((r) => r.trackId === id);
  const smallest = (list) => {
    const good = list.filter((v) => v != null);
    return good.length ? Math.min(...good) : null;
  };
  const basics = (runs, board) => ({
    runs: runs.length,
    drivers: board.length,
    bestLap: board[0]?.best ?? null,
    bestDriver: board[0]?.driver ?? null,
  });
  return {
    async listTracks({ sort, q, me, limit }) {
      const byTrack = new Map();
      for (const r of data.runs) {
        if (!byTrack.has(r.trackId)) byTrack.set(r.trackId, []);
        byTrack.get(r.trackId).push(r);
      }
      let list = data.tracks.map((track) => {
        const runs = byTrack.get(track.id) || [];
        return { track, stats: basics(runs, leaderboard(runs)) };
      });
      if (sort === 'mine') list = list.filter(({ track }) => isMine(track.authorId, me));
      if (q) list = list.filter(({ track: t }) => t.name.toLowerCase().includes(q) || t.author.toLowerCase().includes(q));
      list.sort((a, b) => (sort === 'popular' ? b.stats.runs - a.stats.runs : 0) || b.track.createdAt - a.track.createdAt);
      return list.slice(0, limit);
    },
    async countTracks() { return data.tracks.length; },
    async getTrack(id) { return data.tracks.find((t) => t.id === id) || null; },
    async insertTrack(track) { data.tracks.push(track); save(data); },
    async deleteTrack(id) {
      data.tracks = data.tracks.filter((t) => t.id !== id);
      data.runs = data.runs.filter((r) => r.trackId !== id);
      save(data);
    },
    async deleteRun(trackId, id) {
      const at = data.runs.findIndex((r) => r.trackId === trackId && r.id === id);
      if (at < 0) return false;
      data.runs.splice(at, 1);
      save(data);
      return true;
    },
    async trackDetails(id, { board: boardSize, recent }) {
      const runs = runsFor(id);
      const board = leaderboard(runs);
      return {
        stats: {
          ...basics(runs, board),
          avgBest: board.length ? board.reduce((a, r) => a + r.best, 0) / board.length : null,
          bestSectors: [0, 1, 2].map((k) => smallest(runs.map((r) => r.sectors?.[k]))),
          topSpeed: Math.max(0, ...runs.map((r) => r.topSpeed || 0)) || null,
          bestRace: smallest(runs.map((r) => r.total)),
        },
        leaderboard: board.slice(0, boardSize),
        recent: runs.sort((a, b) => b.createdAt - a.createdAt).slice(0, recent),
      };
    },
    async insertRun(run) {
      data.runs.push(run);
      // keep the file bounded: drop the oldest runs first
      if (data.runs.length > 50000) data.runs.splice(0, data.runs.length - 50000);
      save(data);
      const board = leaderboard(runsFor(run.trackId));
      const idx = board.findIndex((r) => driverKey(r) === driverKey(run));
      return { rank: idx + 1, of: board.length, personalBest: board[idx].id === run.id, bestLap: board[0].best };
    },
  };
}
