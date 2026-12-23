import { createCommunityApi, createMemoryStore, newId } from '../server/communityApi.js';

/* Client for community tracks. Talks to /api on the game server. A plain static host has
   no such API, and then the same code runs on this device instead. */

const LOCAL_KEY = 'tf-community';
const DRIVER_ID_KEY = 'tf-driver-id';
const DRIVER_NAME_KEY = 'tf-driver-name';

function readLocal() {
  try {
    const data = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (Array.isArray(data?.tracks) && Array.isArray(data?.runs)) return data;
  } catch { /* noop */ }
  return { tracks: [], runs: [] };
}

let localHandle = null;
function local() {
  if (localHandle) return localHandle;
  const data = readLocal();
  const save = (d) => {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)); } catch { /* full or blocked */ }
  };
  localHandle = createCommunityApi(createMemoryStore(data, save));
  return localHandle;
}

export const community = {
  mode: 'unknown', // 'online' when the server answers, 'local' on a host without one, 'offline' when nothing answers
  _probe: null,

  probe() {
    if (!this._probe) {
      this._probe = fetch('/api/health', { cache: 'no-store' })
        .then(async (r) => {
          const json = await r.json().catch(() => null);
          this.mode = json?.ok ? 'online' : r.status >= 500 ? 'offline' : 'local';
        })
        .catch(() => { this.mode = 'offline'; })
        .then(() => {
          // a lost connection can come back, so ask again next time
          if (this.mode === 'offline') this._probe = null;
          return this.mode;
        });
    }
    return this._probe;
  },

  async request(method, path, query = {}, body = null) {
    await this.probe();
    if (this.mode === 'offline') throw new Error('The game server does not answer. Check your connection.');
    if (this.mode === 'local') {
      const out = await local()(method, path, query, body);
      if (out.status >= 400) throw new Error(out.json.error || 'Request failed.');
      return out.json;
    }
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
    const res = await fetch(path + (qs ? `?${qs}` : ''), {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    let json = null;
    try { json = await res.json(); } catch { /* not json */ }
    if (!res.ok) throw new Error(json?.error || `Request failed (${res.status}).`);
    return json;
  },

  list(sort = 'new', q = '') {
    return this.request('GET', '/api/tracks', { sort, q, me: driverId() });
  },
  get(id) {
    return this.request('GET', `/api/tracks/${encodeURIComponent(id)}`, { me: driverId() });
  },
  post({ name, author, layout, lapLen }) {
    return this.request('POST', '/api/tracks', {}, { name, author, authorId: driverId(), layout, lapLen });
  },
  submitRun(id, run) {
    return this.request('POST', `/api/tracks/${encodeURIComponent(id)}/runs`, {}, { ...run, driverId: driverId() });
  },

  removeTrack(id) {
    return this.request('DELETE', `/api/tracks/${encodeURIComponent(id)}`, {}, { me: driverId() });
  },
  /* For the site owner only; the server checks this, not the page. */
  removeRun(trackId, id) {
    return this.request('DELETE', `/api/tracks/${encodeURIComponent(trackId)}/runs/${encodeURIComponent(id)}`, {}, {});
  },
  ownerSignIn(key) {
    return this.request('POST', '/api/owner', {}, { key });
  },
  ownerSignOut() {
    return this.request('DELETE', '/api/owner', {}, {});
  },

  /* Tracks that were posted while the site had no shared board. They are still on this device. */
  waiting() {
    return this.mode === 'online' ? readLocal().tracks.length : 0;
  },
  /* Send them, each with this driver's best time. A track leaves this device once the server has it. */
  async uploadWaiting() {
    const me = driverId();
    for (const track of readLocal().tracks) {
      const { track: sent } = await this.post({
        name: track.name, author: track.author, layout: track.layout, lapLen: track.lapLen ?? undefined,
      });
      const data = readLocal();
      const best = data.runs.filter((r) => r.trackId === track.id && r.driverId === me).sort((a, b) => a.best - b.best)[0];
      data.tracks = data.tracks.filter((t) => t.id !== track.id);
      data.runs = data.runs.filter((r) => r.trackId !== track.id);
      localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
      if (best) await this.submitRun(sent.id, best).catch(() => { /* the track itself is safe */ });
    }
  },
};

/* A random id for this device, so "Mine" and personal bests follow the same driver. */
export function driverId() {
  try {
    let id = localStorage.getItem(DRIVER_ID_KEY);
    if (!id) {
      id = `d_${newId(12)}`;
      localStorage.setItem(DRIVER_ID_KEY, id);
    }
    return id;
  } catch {
    return 'anon';
  }
}

export function savedDriverName() {
  try { return localStorage.getItem(DRIVER_NAME_KEY) || ''; } catch { return ''; }
}

export function saveDriverName(name) {
  try { localStorage.setItem(DRIVER_NAME_KEY, String(name || '').slice(0, 16)); } catch { /* noop */ }
}
