import { execFileSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

let cachedWinProxy = { checkedAt: 0, url: '' };

function normalizeProxyUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  // Windows registry can contain "http=127.0.0.1:7890;https=127.0.0.1:7890"
  if (val.includes('=')) {
    const parts = val.split(';');
    for (const prefix of ['https=', 'http=']) {
      const hit = parts.find((p) => p.toLowerCase().startsWith(prefix));
      if (hit) return `http://${hit.slice(prefix.length).trim()}`;
    }
  }
  return `http://${val}`;
}

export function detectSystemProxyUrl() {
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  if (envProxy.trim()) return normalizeProxyUrl(envProxy);

  if (process.platform !== 'win32') return '';
  const now = Date.now();
  if (now - cachedWinProxy.checkedAt < 60_000) {
    return cachedWinProxy.url;
  }

  let detected = '';
  try {
    const out = execFileSync(
      'reg',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
        '/v',
        'ProxyEnable',
      ],
      { encoding: 'utf8', timeout: 800, windowsHide: true }
    );
    if (/ProxyEnable\s+REG_DWORD\s+0x1/i.test(out)) {
      const srvOut = execFileSync(
        'reg',
        [
          'query',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '/v',
          'ProxyServer',
        ],
        { encoding: 'utf8', timeout: 800, windowsHide: true }
      );
      const match = /ProxyServer\s+REG_SZ\s+(.+)/i.exec(srvOut);
      if (match) detected = normalizeProxyUrl(match[1]);
    }
  } catch {
    detected = '';
  }

  cachedWinProxy = { checkedAt: now, url: detected };
  return detected;
}

function requestViaHttpProxy(targetUrlStr, options, proxyUrlStr, timeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(targetUrlStr);
    const proxy = new URL(proxyUrlStr);
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    const bodyBuf =
      options.body == null
        ? null
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(String(options.body), 'utf8');

    if (bodyBuf && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = String(bodyBuf.length);
    }

    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => {
      done(new Error(`Proxy request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const isHttps = target.protocol === 'https:';
    const targetPort = Number(target.port || (isHttps ? 443 : 80));

    if (!isHttps) {
      const req = http.request(
        {
          host: proxy.hostname,
          port: Number(proxy.port || 80),
          method,
          path: target.href,
          headers: { Host: target.host, ...headers },
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const buf = Buffer.concat(chunks);
            done(null, {
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode || 0,
              headers: res.headers,
              buffer: buf,
              text: () => buf.toString('utf8'),
              json: () => JSON.parse(buf.toString('utf8')),
            });
          });
        }
      );
      req.on('error', (err) => done(err));
      if (bodyBuf) req.write(bodyBuf);
      req.end();
      return;
    }

    // HTTPS over HTTP CONNECT tunnel
    const connectReq = http.request({
      host: proxy.hostname,
      port: Number(proxy.port || 80),
      method: 'CONNECT',
      path: `${target.hostname}:${targetPort}`,
      headers: { Host: `${target.hostname}:${targetPort}` },
    });

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        done(new Error(`Proxy CONNECT failed with HTTP ${res.statusCode}`));
        return;
      }
      const tlsSocket = tls.connect({
        socket,
        servername: target.hostname,
      });

      const req = https.request(
        {
          hostname: target.hostname,
          port: targetPort,
          path: `${target.pathname}${target.search}`,
          method,
          headers: { Host: target.host, ...headers },
          createConnection: () => tlsSocket,
        },
        (httpsRes) => {
          const chunks = [];
          httpsRes.on('data', (c) => chunks.push(c));
          httpsRes.on('end', () => {
            const buf = Buffer.concat(chunks);
            done(null, {
              ok: httpsRes.statusCode >= 200 && httpsRes.statusCode < 300,
              status: httpsRes.statusCode || 0,
              headers: httpsRes.headers,
              buffer: buf,
              text: () => buf.toString('utf8'),
              json: () => JSON.parse(buf.toString('utf8')),
            });
          });
        }
      );
      req.on('error', (err) => done(err));
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });

    connectReq.on('error', (err) => done(err));
    connectReq.end();
  });
}

async function requestDirect(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers || {},
      body: options.body,
      signal: controller.signal,
    });
    const arr = await res.arrayBuffer();
    const buf = Buffer.from(arr);
    const headersObj = {};
    res.headers.forEach((v, k) => {
      headersObj[k.toLowerCase()] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      headers: headersObj,
      buffer: buf,
      text: () => buf.toString('utf8'),
      json: () => JSON.parse(buf.toString('utf8')),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Smart HTTP fetch supporting direct, custom proxy, and Windows auto-proxy fallback.
 */
export async function smartFetch(url, options = {}, { timeoutMs = 4000, proxy } = {}) {
  const mode = proxy?.mode || 'auto';
  const customUrl = normalizeProxyUrl(proxy?.url || '');

  if (mode === 'custom' && customUrl) {
    return requestViaHttpProxy(url, options, customUrl, timeoutMs);
  }
  if (mode === 'direct') {
    return requestDirect(url, options, timeoutMs);
  }

  // auto mode: try direct first (fastest for CN endpoints & TUN mode); on transport failure fall back to detected HTTP proxy
  try {
    return await requestDirect(url, options, timeoutMs);
  } catch (directErr) {
    const detected = detectSystemProxyUrl();
    if (!detected) throw directErr;
    return requestViaHttpProxy(url, options, detected, timeoutMs);
  }
}
