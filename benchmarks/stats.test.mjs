import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapMedianDiff, conditionKey, mannWhitney, median, pctChange, quantile, rng } from './stats.mjs';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('median handles odd, even, empty and NaN', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([NaN, 2]), 2);
});

test('quantile matches NumPy type 7', () => {
  // numpy.quantile([1,2,3,4,10], [.25,.5,.9]) -> [2, 3, 7.6]
  assert.equal(quantile([10, 1, 3, 2, 4], 0.25), 2);
  assert.equal(quantile([10, 1, 3, 2, 4], 0.5), 3);
  close(quantile([10, 1, 3, 2, 4], 0.9), 7.6, 1e-12);
  assert.equal(quantile([7], 0.9), 7);
});

test('pctChange signs and guards', () => {
  assert.equal(pctChange(200, 150), -25);
  assert.equal(pctChange(0, 5), null);
  assert.equal(pctChange(null, 5), null);
});

test('Mann-Whitney matches scipy.stats.mannwhitneyu (reference values in comments)', () => {
  // exact, complete separation: U=0, p=0.007936507936507936
  let r = mannWhitney([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]);
  assert.equal(r.U, 0); assert.equal(r.method, 'exact'); close(r.p, 0.007936507936507936, 1e-12);
  // exact, overlapping: U=40, p=0.05303030303030303
  r = mannWhitney([3.1, 2.2, 5.6, 4.4, 1.9, 6.0, 7.2], [2.0, 1.1, 3.3, 0.5, 2.8, 1.7, 4.0]);
  assert.equal(r.U, 40); close(r.p, 0.05303030303030303, 1e-12);
  // ties -> asymptotic with continuity: U=2.5, p=0.13416918012812581
  r = mannWhitney([1, 2, 2, 3], [2, 3, 4, 4]);
  assert.equal(r.U, 2.5); assert.match(r.method, /normal/); close(r.p, 0.13416918012812581, 1e-6);
  // heavy ties like constant Lantern CLS: U=210, p=4.816543471070621e-06
  r = mannWhitney([...Array(14).fill(0.232), 0], Array(15).fill(0.162));
  assert.equal(r.U, 210); close(r.p, 4.816543471070621e-6, 1e-8);
});

test('Mann-Whitney is symmetric and degenerate inputs are safe', () => {
  const a = [5, 9, 2, 7, 4.5], b = [1, 3, 8, 6, 0.5, 10];
  const ab = mannWhitney(a, b), ba = mannWhitney(b, a);
  close(ab.p, ba.p, 1e-12, 'swap keeps p');
  assert.equal(ab.U + ba.U, a.length * b.length);
  assert.equal(mannWhitney([1, 1], [1, 1]).p, 1);
  assert.equal(mannWhitney([], [1]), null);
});

test('exact and normal Mann-Whitney agree on a mid-size sample', () => {
  const next = rng(7);
  const a = Array.from({ length: 12 }, () => next() + 0.3), b = Array.from({ length: 12 }, () => next());
  const exact = mannWhitney(a, b);
  const jitter = mannWhitney([...a, a[0]], [...b, b[0]]); // forces ties -> normal path
  assert.equal(exact.method, 'exact');
  assert.match(jitter.method, /normal/);
  close(exact.p, jitter.p, 0.08, 'roughly the same evidence');
});

test('bootstrap interval is reproducible, contains the estimate, collapses for constants', () => {
  const before = [9233, 9232, 9231, 9240, 9233, 9229, 9236], after = [8108, 8034, 8110, 8035, 8109, 8033, 8031];
  const x = bootstrapMedianDiff(before, after, { iterations: 4000 });
  const y = bootstrapMedianDiff(before, after, { iterations: 4000 });
  assert.deepEqual(x, y);
  assert.ok(x.lo <= x.estimate && x.estimate <= x.hi);
  assert.ok(x.hi < 0, 'whole interval below zero');
  const c = bootstrapMedianDiff([0.232, 0.232], [0.162, 0.162]);
  close(c.lo, -0.07, 1e-12); close(c.hi, -0.07, 1e-12);
  assert.equal(bootstrapMedianDiff([], [1]), null);
});

test('conditionKey ignores the variant but not throttling', () => {
  const base = { lighthouseVersion: '12', requestedUrl: 'u', environment: { networkUserAgent: 'x' },
    configSettings: { formFactor: 'mobile', screenEmulation: {}, throttlingMethod: 'simulate', throttling: { rttMs: 150 } } };
  const same = structuredClone(base);
  const other = structuredClone(base); other.configSettings.throttling.rttMs = 40;
  assert.equal(conditionKey(base), conditionKey(same));
  assert.notEqual(conditionKey(base), conditionKey(other));
});
