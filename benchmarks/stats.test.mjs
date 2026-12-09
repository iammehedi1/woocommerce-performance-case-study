import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, pctChange, conditionKey } from './stats.mjs';

test('median handles odd, even, empty and NaN', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([NaN, 2]), 2);
});

test('pctChange signs and guards', () => {
  assert.equal(pctChange(200, 150), -25);
  assert.equal(pctChange(0, 5), null);
  assert.equal(pctChange(null, 5), null);
});

test('conditionKey ignores the variant but not throttling', () => {
  const base = { lighthouseVersion: '12', requestedUrl: 'u', environment: { networkUserAgent: 'x' },
    configSettings: { formFactor: 'mobile', screenEmulation: {}, throttlingMethod: 'simulate', throttling: { rttMs: 150 } } };
  const same = structuredClone(base);
  const other = structuredClone(base); other.configSettings.throttling.rttMs = 40;
  assert.equal(conditionKey(base), conditionKey(same));
  assert.notEqual(conditionKey(base), conditionKey(other));
});
