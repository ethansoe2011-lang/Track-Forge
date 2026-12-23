import { driverKey } from './communityApi.js';

/* Community tracks in a D1 database (see createCommunityApi for the store methods).

   runs   every race that was sent in
   bests  the fastest run of each driver on each track: the leaderboard
   tracks also carries the totals, so a list of tracks needs no other table */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, author TEXT NOT NULL, author_id TEXT NOT NULL,
    created_at INTEGER NOT NULL, lap_len INTEGER, layout TEXT NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0, drivers INTEGER NOT NULL DEFAULT 0, best_lap REAL, best_driver TEXT,
    s1 REAL, s2 REAL, s3 REAL, top_speed INTEGER, best_race REAL)`,
  'CREATE INDEX IF NOT EXISTS tracks_new ON tracks (created_at)',
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, track_id TEXT NOT NULL, driver_key TEXT NOT NULL, driver TEXT NOT NULL,
    driver_id TEXT NOT NULL, best REAL NOT NULL, total REAL, sectors TEXT, car TEXT, top_speed INTEGER,
    created_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS runs_recent ON runs (track_id, created_at)',
  `CREATE TABLE IF NOT EXISTS bests (
    track_id TEXT NOT NULL, driver_key TEXT NOT NULL, id TEXT NOT NULL, driver TEXT NOT NULL,
    driver_id TEXT NOT NULL, best REAL NOT NULL, total REAL, sectors TEXT, car TEXT, top_speed INTEGER,
    created_at INTEGER NOT NULL, PRIMARY KEY (track_id, driver_key))`,
  'CREATE INDEX IF NOT EXISTS bests_order ON bests (track_id, best, created_at)',
  'CREATE TABLE IF NOT EXISTS visits (who TEXT NOT NULL, hour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, hour))',
];

let ready = null;
function prepare(db) {
  ready ||= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

const toTrack = (r) => ({
  id: r.id,
  name: r.name,
  author: r.author,
  authorId: r.author_id,
  createdAt: r.created_at,
  lapLen: r.lap_len,
  layout: JSON.parse(r.layout),
});
const toStats = (r) => ({ runs: r.runs, drivers: r.drivers, bestLap: r.best_lap, bestDriver: r.best_driver });
const toRun = (r) => ({
  id: r.id,
  driver: r.driver,
  driverId: r.driver_id,
  best: r.best,
  total: r.total,
  sectors: r.sectors ? JSON.parse(r.sectors) : null,
  car: r.car,
  topSpeed: r.top_speed,
  createdAt: r.created_at,
});

export function createD1Store(db) {
  const sql = async (text, ...values) => {
    await prepare(db);
    return db.prepare(text).bind(...values);
  };
  const first = async (...args) => (await sql(...args)).first();

  return {
    async listTracks({ sort, q, me, limit }) {
      const where = [];
      const values = [];
      if (sort === 'mine') { where.push("author_id = ? AND author_id <> 'anon'"); values.push(me); }
      if (q) { where.push('(instr(lower(name), ?) > 0 OR instr(lower(author), ?) > 0)'); values.push(q, q); }
      const { results } = await (await sql(
        `SELECT * FROM tracks ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY ${sort === 'popular' ? 'runs DESC, ' : ''}created_at DESC LIMIT ?`,
        ...values,
        limit,
      )).all();
      return results.map((r) => ({ track: toTrack(r), stats: toStats(r) }));
    },

    async countTracks() { return (await first('SELECT COUNT(*) AS n FROM tracks')).n; },

    async getTrack(id) {
      const r = await first('SELECT * FROM tracks WHERE id = ?', id);
      return r ? toTrack(r) : null;
    },

    async insertTrack(t) {
      await (await sql(
        'INSERT INTO tracks (id, name, author, author_id, created_at, lap_len, layout) VALUES (?, ?, ?, ?, ?, ?, ?)',
        t.id, t.name, t.author, t.authorId, t.createdAt, t.lapLen, JSON.stringify(t.layout),
      )).run();
    },

    async deleteTrack(id) {
      await db.batch([
        await sql('DELETE FROM runs WHERE track_id = ?', id),
        await sql('DELETE FROM bests WHERE track_id = ?', id),
        await sql('DELETE FROM tracks WHERE id = ?', id),
      ]);
    },

    /* Take one time out, then work out that driver's best and the track totals again. */
    async deleteRun(trackId, id) {
      const run = await first('SELECT driver_key FROM runs WHERE track_id = ? AND id = ?', trackId, id);
      if (!run) return false;
      const cols = 'id, track_id, driver_key, driver, driver_id, best, total, sectors, car, top_speed, created_at';
      const from = (what) => `(SELECT ${what} FROM runs WHERE track_id = tracks.id)`;
      const lead = (what) => `(SELECT ${what} FROM bests WHERE track_id = tracks.id ORDER BY best, created_at LIMIT 1)`;
      await db.batch([
        await sql('DELETE FROM runs WHERE id = ?', id),
        await sql('DELETE FROM bests WHERE track_id = ? AND driver_key = ?', trackId, run.driver_key),
        await sql(`INSERT INTO bests (${cols}) SELECT ${cols} FROM runs
          WHERE track_id = ? AND driver_key = ? ORDER BY best, created_at LIMIT 1`, trackId, run.driver_key),
        await sql(`UPDATE tracks SET runs = ${from('COUNT(*)')},
            drivers = (SELECT COUNT(*) FROM bests WHERE track_id = tracks.id),
            best_lap = ${lead('best')}, best_driver = ${lead('driver')},
            s1 = ${from("MIN(json_extract(sectors, '$[0]'))")},
            s2 = ${from("MIN(json_extract(sectors, '$[1]'))")},
            s3 = ${from("MIN(json_extract(sectors, '$[2]'))")},
            top_speed = ${from('MAX(top_speed)')}, best_race = ${from('MIN(total)')}
          WHERE id = ?`, trackId),
      ]);
      return true;
    },

    async trackDetails(id, { board, recent }) {
      const [t, avg, top, last] = await db.batch([
        await sql('SELECT * FROM tracks WHERE id = ?', id),
        await sql('SELECT AVG(best) AS avg FROM bests WHERE track_id = ?', id),
        await sql('SELECT * FROM bests WHERE track_id = ? ORDER BY best, created_at LIMIT ?', id, board),
        await sql('SELECT * FROM runs WHERE track_id = ? ORDER BY created_at DESC LIMIT ?', id, recent),
      ]);
      const r = t.results[0];
      return {
        stats: {
          ...toStats(r),
          avgBest: avg.results[0].avg,
          bestSectors: [r.s1, r.s2, r.s3],
          topSpeed: r.top_speed,
          bestRace: r.best_race,
        },
        leaderboard: top.results.map(toRun),
        recent: last.results.map(toRun),
      };
    },

    /* One batch is one transaction, so two cars that finish together cannot lose a time. */
    async insertRun(run) {
      const key = driverKey(run);
      const row = [run.id, run.trackId, key, run.driver, run.driverId, run.best, run.total,
        run.sectors ? JSON.stringify(run.sectors) : null, run.car, run.topSpeed, run.createdAt];
      const cols = '(id, track_id, driver_key, driver, driver_id, best, total, sectors, car, top_speed, created_at)';
      const marks = '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
      const [s1, s2, s3] = run.sectors || [null, null, null];
      // MIN and MAX of two values give null when either is null, hence the COALESCE pairs
      const low = (col) => `${col} = COALESCE(MIN(${col}, ?), ${col}, ?)`;
      const out = await db.batch([
        await sql(`INSERT INTO runs ${cols} VALUES ${marks}`, ...row),
        await sql(`INSERT INTO bests ${cols} VALUES ${marks}
          ON CONFLICT (track_id, driver_key) DO UPDATE SET
            id = excluded.id, driver = excluded.driver, best = excluded.best, total = excluded.total,
            sectors = excluded.sectors, car = excluded.car, top_speed = excluded.top_speed, created_at = excluded.created_at
          WHERE excluded.best < bests.best`, ...row),
        await sql(`UPDATE tracks SET runs = runs + 1,
            drivers = (SELECT COUNT(*) FROM bests WHERE track_id = tracks.id),
            best_lap = (SELECT best FROM bests WHERE track_id = tracks.id ORDER BY best, created_at LIMIT 1),
            best_driver = (SELECT driver FROM bests WHERE track_id = tracks.id ORDER BY best, created_at LIMIT 1),
            ${low('s1')}, ${low('s2')}, ${low('s3')}, ${low('best_race')},
            top_speed = COALESCE(MAX(top_speed, ?), top_speed, ?)
          WHERE id = ?`, s1, s1, s2, s2, s3, s3, run.total, run.total, run.topSpeed, run.topSpeed, run.trackId),
        await sql(`SELECT me.id AS id, t.drivers AS drivers, t.best_lap AS best_lap,
            (SELECT COUNT(*) FROM bests b WHERE b.track_id = me.track_id
              AND (b.best < me.best OR (b.best = me.best AND b.created_at < me.created_at))) AS ahead
          FROM bests me JOIN tracks t ON t.id = me.track_id WHERE me.track_id = ? AND me.driver_key = ?`, run.trackId, key),
      ]);
      const r = out[3].results[0];
      return { rank: r.ahead + 1, of: r.drivers, personalBest: r.id === run.id, bestLap: r.best_lap };
    },

    /* True while this visitor is under the hourly limit. */
    async allow(who, limit) {
      const hour = Math.floor(Date.now() / 3600000);
      const [, hit] = await db.batch([
        await sql('DELETE FROM visits WHERE hour < ?', hour),
        await sql(`INSERT INTO visits (who, hour, n) VALUES (?, ?, 1)
          ON CONFLICT (who, hour) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n`, who, hour, limit),
      ]);
      return hit.results.length > 0;
    },
  };
}
