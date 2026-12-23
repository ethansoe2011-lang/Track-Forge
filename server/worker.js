import { createCommunityApi } from './communityApi.js';
import { createD1Store } from './d1Store.js';
import { isOwner, ownerReady, ownerSignIn, ownerSignOut } from './owner.js';

/* The live site: the built game from ASSETS, and the community API on the DB database. */

const MAX_BODY = 64 * 1024;
// what one connection can send in an hour
const LIMITS = { track: 20, run: 200, remove: 60, owner: 10 };

const reply = (status, json, headers = {}) => new Response(JSON.stringify(json), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
});

/* The address is only kept as a short hash, and only for the current hour. */
async function visitorKey(request, kind) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const bytes = new TextEncoder().encode(`${kind}|${Math.floor(Date.now() / 3600000)}|${ip}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return kind + Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function api(request, env, url) {
  const store = createD1Store(env.DB);
  const owner = await isOwner(request, env);
  const signIn = url.pathname === '/api/owner';
  let body = null;
  if (request.method !== 'GET') {
    if (request.headers.get('Origin') !== url.origin) return reply(403, { error: 'Send this from the game.' });
    if (Number(request.headers.get('Content-Length')) > MAX_BODY) return reply(413, { error: 'Request too large.' });
    const kind = signIn ? 'owner' : request.method === 'DELETE' ? 'remove' : url.pathname.endsWith('/runs') ? 'run' : 'track';
    if (!owner && !(await store.allow(await visitorKey(request, kind), LIMITS[kind]))) {
      return reply(429, { error: 'Too many requests from this connection. Try again in an hour.' });
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: 'Request too large.' });
    try { body = JSON.parse(raw); } catch { /* the handler rejects an empty body */ }
  }
  if (signIn) {
    if (request.method === 'DELETE') return reply(200, { owner: false }, { 'Set-Cookie': ownerSignOut() });
    if (request.method !== 'POST') return reply(200, { owner });
    if (!ownerReady(env)) return reply(503, { error: 'This site has no owner key yet.' });
    const pass = await ownerSignIn(body?.key, env);
    return pass ? reply(200, { owner: true }, { 'Set-Cookie': pass }) : reply(403, { error: 'That key is not correct.' });
  }
  const handle = createCommunityApi(store);
  const out = await handle(request.method, url.pathname, Object.fromEntries(url.searchParams), body, { owner });
  return reply(out.status, out.json);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (err) {
      console.error('worker', err);
      return reply(500, { error: 'The server had a problem. Try again in a moment.' });
    }
  },
};
