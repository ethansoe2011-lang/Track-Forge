import { createCommunityApi, createMemoryStore, newId } from '../server/communityApi.js';

/* Client for community tracks. Talks to /api on the game server; when no server
   answers (a plain static host), the same API runs on this device instead. */

const LOCAL_KEY = 'tf-community';
const DRIVER_ID_KEY = 'tf-driver-id';
const DRIVER_NAME_KEY = 'tf-driver-name';

let localHandle = null;
function local() {
  if (localHandle) return localHandle;
  let data = { tracks: [], runs: [] };
  try { data = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') || data; } catch { /* noop */ }
  const save = (d) => {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)); } catch { /* full or blocked */ }
  };
  localHandle = createCommunityApi(createMemoryStore(data, save));
  return localHandle;
}

export const community = {
  mode: 'unknown', // 'online' when the server answers, 'local' when it does not
  _probe: null,

  probe() {
    if (!this._probe) {
      this._probe = fetch('/api/health', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { this.mode = j && j.ok ? 'online' : 'local'; })
        .catch(() => { this.mode = 'local'; })
        .then(() => this.mode);
    }
    return this._probe;
  },

  async request(method, path, query = {}, body = null) {
    await this.probe();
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
    return this.request('GET', '/api/tracks', { sort, q, author: driverId() });
  },
  get(id) {
    return this.request('GET', `/api/tracks/${encodeURIComponent(id)}`);
  },
  post({ name, author, layout, lapLen }) {
    return this.request('POST', '/api/tracks', {}, { name, author, authorId: driverId(), layout, lapLen });
  },
  submitRun(id, run) {
    return this.request('POST', `/api/tracks/${encodeURIComponent(id)}/runs`, {}, { ...run, driverId: driverId() });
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
