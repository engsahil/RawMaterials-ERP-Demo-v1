// Optional static asset host plus the stateless online-authorization heartbeat. No database access or write operations.
import http from 'node:http';
import { resolve, sep, extname } from 'node:path';
import { stat, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import heartbeat from '../api/heartbeat.js';
export async function serveStatic({ directory = 'site', host = '127.0.0.1', port = 4173 } = {}) {
  const root = resolve(directory);
  await stat(resolve(root, 'index.html'));
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json',
    '.json': 'application/json',
  };
  const server = http.createServer(async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    if (new URL(req.url, 'http://static.local').pathname === '/api/heartbeat')
      return heartbeat(req, res);
    try {
      const p = decodeURIComponent(new URL(req.url, 'http://static.local').pathname),
        file = resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p));
      if (!file.startsWith(root + sep) || !mime[extname(file)]) throw Error('Not found');
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[extname(file)],
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': file.includes(`${sep}assets${sep}`)
          ? 'public, max-age=31536000, immutable'
          : 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Static asset not found.');
    }
  });
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, ok);
  });
  return {
    origin: `http://${host}:${server.address().port}`,
    server,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')),
  );
  const s = await serveStatic({
    directory: args.dir || 'site',
    host: args.host || '127.0.0.1',
    port: Number(args.port || 4173),
  });
  console.log(`Servixa static application: ${s.origin}`);
}
