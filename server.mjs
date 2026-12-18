// Local frontend server for the Retain v2 app.
// Serves /app/* and proxies the same-origin API prefixes to a running gateway.
import { createServer } from 'node:http';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ROOT = resolve(fileURLToPath(new URL('./app/', import.meta.url)));
const INDEX_FILE = resolve(APP_ROOT, 'index.html');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const API_ORIGIN = String(process.env.API_ORIGIN || '').replace(/\/+$/, '');
const PROXY_PREFIXES = ['/auth', '/users', '/srs', '/words', '/read', '/stats', '/reader'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function resolveInsideApp(pathname) {
  const target = resolve(APP_ROOT, '.' + pathname);
  return target === APP_ROOT || target.startsWith(APP_ROOT + (process.platform === 'win32' ? '\\' : '/')) ? target : null;
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  };
}

async function send(res, target, method) {
  try {
    const body = await readFile(target);
    const name = extname(target).toLowerCase();
    const headers = Object.assign({ 'Content-Type': MIME[name] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-cache' }, securityHeaders());
    res.writeHead(200, headers);
    res.end(method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error('[static] failed to read', target, error?.code || error);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Could not read this file');
  }
}

async function serveFile(res, pathname, method) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Bad request'); return; }
  const target = resolveInsideApp(path);
  if (!target) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Forbidden'); return; }
  let info;
  try { info = await stat(target); } catch { info = null; }
  if (info && info.isFile()) return send(res, target, method);
  if (!extname(path) || path === '/index.html') return send(res, INDEX_FILE, method);
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(method === 'HEAD' ? undefined : 'Not found');
}

function writeJson(res, status, code, message) {
  if (res.headersSent) { res.end(); return; }
  const body = JSON.stringify({ code, message, data: null });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function proxy(req, res, pathname, search) {
  if (!API_ORIGIN) {
    writeJson(res, 502, 90000, '本地服务未配置 API_ORIGIN，请在启动时指定后端网关地址。');
    return;
  }
  let target;
  try { target = new URL(pathname + search, API_ORIGIN + '/'); } catch { writeJson(res, 500, 90000, 'API_ORIGIN 不是有效地址。'); return; }
  const headers = Object.assign({}, req.headers);
  headers.host = target.host;
  delete headers.connection; delete headers['proxy-connection']; delete headers['keep-alive']; delete headers['transfer-encoding']; delete headers.upgrade;
  const impl = target.protocol === 'https:' ? httpsRequest : httpRequest;
  const outbound = impl({
    protocol: target.protocol, hostname: target.hostname, port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: target.pathname + target.search, method: req.method, headers
  }, function (upstream) {
    const responseHeaders = Object.assign({}, upstream.headers);
    delete responseHeaders.connection; delete responseHeaders['keep-alive']; delete responseHeaders['transfer-encoding']; delete responseHeaders.upgrade;
    res.writeHead(upstream.statusCode || 502, responseHeaders);
    upstream.pipe(res);
  });
  outbound.setTimeout(35000, function () { outbound.destroy(new Error('upstream timeout')); });
  outbound.on('error', function (error) { console.error('[proxy] upstream failed:', error?.code || error?.message || 'unknown'); writeJson(res, 502, 90000, '后端服务暂时不可达，请稍后再试。'); });
  req.on('aborted', function () { outbound.destroy(); });
  req.pipe(outbound);
}

const server = createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end(); return; }
  const pathname = url.pathname;
  if (PROXY_PREFIXES.some(function (prefix) { return pathname === prefix || pathname.startsWith(prefix + '/'); })) {
    proxy(req, res, pathname, url.search);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }
  if (pathname === '/' || pathname === '/app') {
    res.writeHead(302, { Location: '/app/today' });
    res.end();
    return;
  }
  if (pathname === '/app/') {
    res.writeHead(302, { Location: '/app/today' });
    res.end();
    return;
  }
  if (pathname.startsWith('/app/')) {
    await serveFile(res, '/' + pathname.slice('/app/'.length), req.method);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') console.error('Port ' + PORT + ' is already in use. Try another PORT.');
  else console.error(error);
  process.exitCode = 1;
});
server.listen(PORT, HOST, () => {
  console.log('Retain v2 app: http://' + HOST + ':' + PORT + '/app/today');
  console.log('API proxy: ' + (API_ORIGIN || 'not configured (set API_ORIGIN)'));
});
function shutdown() { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1000).unref(); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
