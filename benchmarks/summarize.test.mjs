import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'summarize.mjs');

const lhr = (i, rttMs = 150) => ({
  lighthouseVersion: '13.6.0',
  requestedUrl: 'http://127.0.0.1:11000/product/test/',
  environment: { networkUserAgent: 'ua', hostUserAgent: 'host', benchmarkIndex: 1000 },
  configSettings: {
    formFactor: 'mobile',
    screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
    throttlingMethod: 'simulate',
    throttling: { rttMs, throughputKbps: 1638.4 },
  },
  categories: { performance: { score: 0.8 + i * 0.001 } },
  audits: {
    'first-contentful-paint': { numericValue: 1800 },
    'largest-contentful-paint': { numericValue: 4000 + i },
    'cumulative-layout-shift': { numericValue: 0.1 },
    'total-blocking-time': { numericValue: 0 },
    'speed-index': { numericValue: 1900 },
    'total-byte-weight': { numericValue: 1024 * 1000 },
    'network-requests': { details: { items: [{ resourceType: 'Image', transferSize: 1024 * 500, url: 'http://127.0.0.1:11000/a.jpg' }] } },
    metrics: { details: { items: [{ observedLargestContentfulPaint: 200, observedCumulativeLayoutShift: 0.1 }] } },
    'largest-contentful-paint-element': { details: { items: [{ node: { snippet: '<img>' } }] } },
    'layout-shifts': { details: { items: [] } },
    'screenshot-thumbnails': { details: { items: [{ data: 'data:image/jpeg;base64,AAAA', timing: 100 }] } },
  },
});

function fixture(before = 5, after = 5) {
  const cwd = mkdtempSync(join(tmpdir(), 'wcpcs-summarize-'));
  for (const [v, count] of [['before', before], ['after', after]]) {
    const dir = join(cwd, '.tmp', 'lhr', v);
    mkdirSync(dir, { recursive: true });
    for (let i = 1; i <= count; i++) writeFileSync(join(dir, `run-${i}.json`), JSON.stringify(lhr(i)));
  }
  return cwd;
}

const run = (cwd, theme = 'storefront') => spawnSync(process.execPath, [script], {
  cwd, encoding: 'utf8', env: { ...process.env, LAB_THEME: theme },
});
const sentinel = (cwd, ...parts) => {
  mkdirSync(join(cwd, ...parts.slice(0, -1)), { recursive: true });
  const p = join(cwd, ...parts);
  writeFileSync(p, 'keep');
  return p;
};

test('summarize rejects a path-traversing LAB_THEME before touching files', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wcpcs-summarize-theme-'));
  try {
    const resultSentinel = sentinel(cwd, 'benchmarks', 'results', 'storefront', 'summary.json');
    const siblingSentinel = sentinel(cwd, 'benchmarks', 'escape', 'keep.txt');
    const res = run(cwd, '../escape');
    assert.notEqual(res.status, 0);
    assert.ok(existsSync(resultSentinel));
    assert.ok(existsSync(siblingSentinel));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('summarize does not delete existing results when input gates fail', () => {
  const cwd = fixture();
  try {
    writeFileSync(join(cwd, '.tmp', 'lhr', 'after', 'run-5.json'), JSON.stringify(lhr(5, 40)));
    const keep = sentinel(cwd, 'benchmarks', 'results', 'storefront', 'summary.json');
    const res = run(cwd);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /differ in conditions/);
    assert.ok(existsSync(keep));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('summarize rejects unequal or too few Lighthouse runs without deleting results', () => {
  for (const [before, after] of [[5, 4], [4, 4]]) {
    const cwd = fixture(before, after);
    try {
      const keep = sentinel(cwd, 'benchmarks', 'results', 'storefront', 'summary.json');
      const res = run(cwd);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /Need >=5 runs per variant and equal counts/);
      assert.ok(existsSync(keep));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
});

test('summarize rejects unequal interaction run counts without deleting results', () => {
  const cwd = fixture();
  try {
    writeFileSync(join(cwd, '.tmp', 'interaction-runs.json'), JSON.stringify({
      method: 'test',
      selection: { size: 'm', color: 'teal' },
      runs: [
        { run: 1, variant: 'before', shiftTotal: 0, addToCartMovedPx: 0, imageBoxHeightChangePx: 0 },
        { run: 2, variant: 'before', shiftTotal: 0, addToCartMovedPx: 0, imageBoxHeightChangePx: 0 },
        { run: 1, variant: 'after', shiftTotal: 0, addToCartMovedPx: 0, imageBoxHeightChangePx: 0 },
      ],
    }));
    const keep = sentinel(cwd, 'benchmarks', 'results', 'storefront', 'summary.json');
    const res = run(cwd);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Interaction run counts differ/);
    assert.ok(existsSync(keep));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('summarize rejects unequal CLS-trace run counts without deleting results', () => {
  const cwd = fixture();
  try {
    const loads = [
      ...Array.from({ length: 5 }, (_, i) => ({ run: i + 1, variant: 'before', shifts: [], events: [], final: {} })),
      ...Array.from({ length: 4 }, (_, i) => ({ run: i + 1, variant: 'after', shifts: [], events: [], final: {} })),
    ];
    writeFileSync(join(cwd, '.tmp', 'cls-trace.json'), JSON.stringify({ method: 'test', loads }));
    const keep = sentinel(cwd, 'benchmarks', 'results', 'storefront', 'summary.json');
    const res = run(cwd);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /CLS-trace run counts differ/);
    assert.ok(existsSync(keep));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('summarize normalizes CRLF in versions.txt', () => {
  const cwd = fixture();
  try {
    writeFileSync(join(cwd, '.tmp', 'versions.txt'), 'WordPress version: 7.2\r\nwoocommerce\t11.3.2\tactive\r\nlab theme: storefront\r\n');
    const res = run(cwd);
    assert.equal(res.status, 0, res.stderr);
    const summary = JSON.parse(readFileSync(join(cwd, 'benchmarks', 'results', 'storefront', 'summary.json'), 'utf8'));
    assert.deepEqual(summary.environment.stack, [
      'WordPress version: 7.2',
      'woocommerce\t11.3.2\tactive',
      'lab theme: storefront',
    ]);
    assert.ok(summary.environment.stack.every((line) => !line.includes('\r')));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
