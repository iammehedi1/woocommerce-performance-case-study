import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { esc, formatP, signed, stripPlot, ticks } from './lib.mjs';

test('esc covers HTML metacharacters', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('signed uses the metric unit and a real minus sign', () => {
  assert.equal(signed('lcpMs', -1190), '−1.19 s');
  assert.equal(signed('cls', 0.05), '+0.050');
  assert.equal(signed('imageKiB', -668.2), '−668 KiB');
  assert.equal(signed('cls', 0), '0.000');
});

test('formatP floors tiny values', () => {
  assert.equal(formatP(4.8e-6), '< 0.001');
  assert.equal(formatP(0.0531), '0.053');
  assert.equal(formatP(null), 'n/a');
});

test('ticks are nice, ordered and inside the range', () => {
  assert.deepEqual(ticks(0, 1), [0, 0.5, 1]);
  assert.deepEqual(ticks(7900, 9400), [8000, 8500, 9000]);
  const t = ticks(0.155, 0.241);
  assert.ok(t.every((v, i) => i === 0 || v > t[i - 1]));
  assert.ok(t[0] >= 0.155 && t.at(-1) <= 0.241);
  const tiny = ticks(1e-12, 2e-12);
  assert.ok(tiny.length >= 2);
  assert.ok(tiny.every((v, i) => i === 0 || v > tiny[i - 1]));
  const largeOffset = ticks(1e10, 1e10 + 1e-3);
  assert.ok(largeOffset.length >= 2);
  assert.ok(largeOffset.every((v, i) => i === 0 || v > largeOffset[i - 1]));
  assert.deepEqual(ticks(5, 5), [5]);
});

test('strip plot draws one dot per run, two medians, a labelled reference and an accessible name', () => {
  const svg = stripPlot({ id: 'p', metric: 'cls', label: 'CLS', before: [0.232, 0.232, 0], after: [0.01, 0.01, 0.01], ref: { value: 0.1, label: 'good ≤ 0.1', include: true } });
  assert.equal((svg.match(/class="dot /g) || []).length, 6);
  assert.equal((svg.match(/class="median"/g) || []).length, 2);
  assert.match(svg, /good ≤ 0\.1/);
  assert.match(svg, /aria-label="CLS: before median 0\.232, 3 runs from 0\.000 to 0\.232; after median 0\.010/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});

test('strip plot survives identical values in both variants', () => {
  const svg = stripPlot({ id: 'q', metric: 'score', label: 'Score', before: [65, 65], after: [65, 65] });
  assert.doesNotMatch(svg, /NaN|Infinity/);
});

test('package version matches the latest released CHANGELOG entry', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const version = changelog.match(/^## (\d+\.\d+\.\d+)/m)?.[1];
  assert.equal(pkg.version, version);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
});
