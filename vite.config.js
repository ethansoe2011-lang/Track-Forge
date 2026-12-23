import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { createCommunityApi, createMemoryStore } from './server/communityApi.js';

/* Serves the community API from the dev and preview servers, saved to data/community.json,
   so everyone who opens this server shares the same tracks and lap times. */
function communityServer() {
  const file = path.resolve('data/community.json');
  let data = { tracks: [], runs: [] };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  let timer = null;
  const save = (d) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(d));
      fs.renameSync(tmp, file);
    }, 150);
  };
  const handle = createCommunityApi(createMemoryStore(data, save));

  const middleware = async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/')) return next();
    const url = new URL(req.url, 'http://local');
    let body = null;
    if (req.method === 'POST' || req.method === 'DELETE') {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 64 * 1024) {
          res.statusCode = 413;
          res.end('{"error":"Request too large."}');
          return;
        }
      }
      try { body = JSON.parse(raw || 'null'); } catch { body = null; }
    }
    const out = await handle(req.method, url.pathname, Object.fromEntries(url.searchParams), body);
    res.statusCode = out.status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(out.json));
  };

  return {
    name: 'community-api',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig({
  plugins: [communityServer()],
  server: { watch: { ignored: ['**/data/**'] } },
});
