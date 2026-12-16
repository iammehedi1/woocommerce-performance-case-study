// Serves dist/ under /woocommerce-performance-case-study/ like GitHub Pages does,
// so relative asset paths are checked under the real subpath. Loopback only.
// Usage: node scripts/serve-dist.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.argv[2] || 11001);
const BASE = '/woocommerce-performance-case-study/';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (!path.startsWith(BASE)) { res.writeHead(404).end(); return; }
  let rel = normalize(path.slice(BASE.length));
  if (rel.startsWith('..')) { res.writeHead(400).end(); return; }
  if (rel === '.' || rel.endsWith('/')) rel = join(rel, 'index.html');
  try {
    const body = await readFile(join('dist', rel));
    res.writeHead(200, { 'content-type': types[extname(rel)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(PORT, '127.0.0.1', () => console.log(`dist on http://127.0.0.1:${PORT}${BASE}`));
