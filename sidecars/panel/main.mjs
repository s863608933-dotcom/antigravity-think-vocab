import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_ROUTES, dispatchApiRequest } from './api-router.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function readAsset(filename) {
  return readFileSync(join(__dirname, filename), 'utf8');
}

function parseQueryParams(rawUrl, data) {
  const out = {};
  if (rawUrl) {
    try {
      const u = new URL(rawUrl, 'http://127.0.0.1');
      for (const [k, v] of u.searchParams.entries()) {
        out[k] = v;
      }
    } catch {
      // ignore invalid URL
    }
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    Object.assign(out, data);
  }
  return out;
}

function isStandaloneMode() {
  return (
    process.argv.includes('--standalone') ||
    process.env.THINK_VOCAB_STANDALONE === '1'
  );
}

function getStandalonePort() {
  const idx = process.argv.indexOf('--port');
  if (idx >= 0 && process.argv[idx + 1]) {
    const p = Number(process.argv[idx + 1]);
    if (Number.isInteger(p) && p >= 0 && p <= 65535) return p;
  }
  const envPort = Number(process.env.THINK_VOCAB_PORT);
  if (Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535) return envPort;
  return 18421;
}

export function startStandaloneServer(port = getStandalonePort(), { onRestart = null } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (pathname === '/' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...NO_STORE_HEADERS });
        res.end(readAsset('index.html'));
        return;
      }
      if (pathname === '/app.js' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', ...NO_STORE_HEADERS });
        res.end(readAsset('app.js'));
        return;
      }
      if (pathname === '/styles.css' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', ...NO_STORE_HEADERS });
        res.end(readAsset('styles.css'));
        return;
      }
      if (pathname === '/preload.js' && method === 'GET') {
        // Standalone preview stub simulating Antigravity sidecar preload bridge
        const convFromQuery = urlObj.searchParams.get('conversationId') || '';
        const stub = `(() => {
  const fromPage = new URLSearchParams(window.location.search).get('conversationId') || '';
  const initialCid = ${JSON.stringify(convFromQuery)} || fromPage;
  window.sidecar = window.sidecar || { conversationId: initialCid, fetch: (u, init) => window.fetch(u, init) };
  if (!window.sidecar.conversationId && initialCid) window.sidecar.conversationId = initialCid;
})();`;
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', ...NO_STORE_HEADERS });
        res.end(stub);
        return;
      }

      if (pathname.startsWith('/api/')) {
        let bodyData = {};
        if (method !== 'GET' && method !== 'HEAD') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          if (raw) {
            try {
              bodyData = JSON.parse(raw);
            } catch {
              res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ error: 'Invalid JSON body' }));
              return;
            }
          }
        }
        const params = parseQueryParams(req.url, bodyData);
        const out = await dispatchApiRequest(pathname, method, params, { onRestart });
        res.writeHead(out.status, { 'Content-Type': out.contentType, ...(out.headers || {}) });
        res.end(out.body);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err?.message || 'Internal Error' }));
    }
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function startSidecarHost() {
  const { Response, SidecarApp } = await import('sidecar_sdk');
  const app = new SidecarApp();

  app.page(
    '/',
    async () =>
      new Response(readAsset('index.html'), {
        contentType: 'text/html; charset=utf-8',
        headers: NO_STORE_HEADERS,
      })
  );

  app.page(
    '/app.js',
    async () =>
      new Response(readAsset('app.js'), {
        contentType: 'application/javascript; charset=utf-8',
        headers: NO_STORE_HEADERS,
      })
  );

  app.page(
    '/styles.css',
    async () =>
      new Response(readAsset('styles.css'), {
        contentType: 'text/css; charset=utf-8',
        headers: NO_STORE_HEADERS,
      })
  );

  let restartScheduled = false;
  const scheduleSidecarRestart = () => {
    if (restartScheduled) return;
    restartScheduled = true;
    setTimeout(() => {
      // sidecar.json configures restart_policy: "always", so exiting lets Antigravity relaunch the updated plugin cleanly
      process.exit(0);
    }, 350);
  };

  for (const route of API_ROUTES) {
    app.api(
      route.path,
      async (data, req) => {
        const params = parseQueryParams(req?.url || '', data);
        const out = await dispatchApiRequest(route.path, route.method, params, {
          onRestart: scheduleSidecarRestart,
        });
        return new Response(out.body, {
          status: out.status,
          contentType: out.contentType,
          headers: out.headers,
        });
      },
      route.method
    );
  }

  app.run();
}

const isEntrypoint =
  process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase();

if (isEntrypoint) {
  if (isStandaloneMode()) {
    let activeServer = null;
    let restarting = false;
    const restartStandalone = () => {
      if (restarting) return;
      restarting = true;
      setTimeout(() => {
        let spawned = false;
        const doRespawn = () => {
          if (spawned) return;
          spawned = true;
          const child = spawn(process.execPath, process.argv.slice(1), {
            cwd: process.cwd(),
            env: process.env,
            detached: true,
            stdio: 'inherit',
            windowsHide: true,
          });
          child.unref();
          process.exit(0);
        };
        if (activeServer) {
          activeServer.close(doRespawn);
          setTimeout(doRespawn, 600).unref();
        } else {
          doRespawn();
        }
      }, 350);
    };

    startStandaloneServer(getStandalonePort(), { onRestart: restartStandalone }).then(({ server, url }) => {
      activeServer = server;
      console.log(`[think-vocab] standalone server listening at ${url}`);
    });
  } else {
    startSidecarHost().catch((err) => {
      console.error('[think-vocab] failed to start SidecarApp:', err);
      process.exit(1);
    });
  }
}
