import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer, createConnection } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'serve-dist.mjs');

const freePort = () => new Promise((resolve) => {
  const s = createNetServer();
  s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)); });
});

const rawRequest = (port, request) => new Promise((resolve, reject) => {
  const socket = createConnection({ host: '127.0.0.1', port }, () => socket.write(request));
  let data = '';
  socket.on('data', (chunk) => { data += chunk; });
  socket.on('end', () => resolve(data));
  socket.on('error', reject);
  setTimeout(() => { socket.destroy(); resolve(data); }, 1000).unref();
});

const waitReady = (child) => new Promise((resolve, reject) => {
  let out = '';
  let err = '';
  const cleanup = () => {
    child.stdout.off('data', onOut);
    child.stderr.off('data', onErr);
    child.off('exit', onExit);
    child.off('error', onError);
  };
  const onOut = (chunk) => {
    out += chunk;
    if (out.includes('dist on')) { cleanup(); resolve(); }
  };
  const onErr = (chunk) => { err += chunk; };
  const onExit = (code, signal) => {
    cleanup();
    reject(new Error(`serve-dist exited before listening (code=${code}, signal=${signal}): ${err}`));
  };
  const onError = (error) => { cleanup(); reject(error); };
  child.stdout.on('data', onOut);
  child.stderr.on('data', onErr);
  child.on('exit', onExit);
  child.on('error', onError);
});

test('serve-dist rejects malformed percent-encoding and keeps serving', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wcpcs-serve-'));
  mkdirSync(join(cwd, 'dist'));
  writeFileSync(join(cwd, 'dist', 'index.html'), '<h1>ok</h1>');
  const port = await freePort();
  const child = spawn(process.execPath, [script, String(port)], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await waitReady(child);
    const bad = await rawRequest(port, 'GET /woocommerce-performance-case-study/%E0%A4%A HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    assert.match(bad, /^HTTP\/1\.1 400 /);
    const good = await rawRequest(port, 'GET /woocommerce-performance-case-study/ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    assert.match(good, /^HTTP\/1\.1 200 /);
    assert.match(good, /<h1>ok<\/h1>/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited.catch(() => {});
    }
    rmSync(cwd, { recursive: true, force: true });
  }
});
