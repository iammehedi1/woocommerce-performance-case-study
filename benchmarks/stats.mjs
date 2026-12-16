const nums = (values) => values.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b);

export function median(values) {
  const v = nums(values);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Linear-interpolated quantile (type 7, the R/NumPy default).
export function quantile(values, q) {
  const v = nums(values);
  if (!v.length) return null;
  const h = (v.length - 1) * q;
  const lo = Math.floor(h);
  return v[lo] + (h - lo) * ((v[lo + 1] ?? v[lo]) - v[lo]);
}

// Relative change from before to after, in percent (negative = smaller/faster).
export function pctChange(before, after) {
  if (before === null || after === null || before === 0) return null;
  return +(((after - before) / before) * 100).toFixed(1);
}

// Small seeded PRNG (mulberry32) so a bootstrap interval is reproducible from the committed runs.
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Percentile bootstrap of median(after) - median(before), resampling each group independently.
export function bootstrapMedianDiff(before, after, { iterations = 10000, level = 0.95, seed = 20261216 } = {}) {
  const b = nums(before), a = nums(after);
  if (!b.length || !a.length) return null;
  const next = rng(seed);
  const resample = (v) => median(Array.from(v, () => v[Math.floor(next() * v.length)]));
  const diffs = new Float64Array(iterations);
  for (let i = 0; i < iterations; i++) diffs[i] = resample(a) - resample(b);
  const sorted = Array.from(diffs).sort((x, y) => x - y);
  const tail = (1 - level) / 2;
  return { estimate: median(a) - median(b), lo: quantile(sorted, tail), hi: quantile(sorted, 1 - tail), level, iterations, seed };
}

// Average ranks (ties share the mean rank), 1-based.
function ranks(values) {
  const idx = values.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(values.length);
  const ties = [];
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j + 2) / 2;
    if (j > i) ties.push(j - i + 1);
    i = j + 1;
  }
  return { r, ties };
}

// Exact null distribution of U for samples without ties: count[u] over all C(n1+n2, n1) splits.
function exactUCounts(n1, n2) {
  // f[i][j] = counts array for U with i from group 1 and j from group 2 (classic recurrence).
  let prev = Array.from({ length: n2 + 1 }, () => [1n]); // i = 0: only U = 0
  for (let i = 1; i <= n1; i++) {
    const cur = [[1n]]; // j = 0: only U = 0
    for (let j = 1; j <= n2; j++) {
      // Largest element from group 1 (adds j to U) or from group 2 (adds 0).
      const a = prev[j], b = cur[j - 1];
      const out = new Array(Math.max(a.length + j, b.length)).fill(0n);
      a.forEach((c, u) => { out[u + j] += c; });
      b.forEach((c, u) => { out[u] += c; });
      cur.push(out);
    }
    prev = cur;
  }
  return prev[n2];
}

function normalSf(z) {
  // Upper tail of the standard normal (Abramowitz-Stegun 7.1.26 erfc approximation, |error| < 1.5e-7).
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

// Two-sided Mann-Whitney U test. Exact p when there are no ties and n1*n2 <= 2500,
// otherwise the normal approximation with tie and continuity corrections.
// U counts pairs where `before` exceeds `after`; probability of superiority = U / (n1*n2).
export function mannWhitney(before, after) {
  const b = nums(before), a = nums(after);
  const n1 = b.length, n2 = a.length;
  if (!n1 || !n2) return null;
  const { r, ties } = ranks([...b, ...a]);
  const r1 = r.slice(0, n1).reduce((s, x) => s + x, 0);
  const U = r1 - (n1 * (n1 + 1)) / 2; // pairs (before > after) + 0.5 * ties
  const mu = (n1 * n2) / 2;
  let p, method;
  if (!ties.length && n1 * n2 <= 2500) {
    const counts = exactUCounts(n1, n2);
    const total = counts.reduce((s, c) => s + c, 0n);
    const lo = Math.min(U, n1 * n2 - U);
    let tail = 0n;
    for (let u = 0; u <= lo; u++) tail += counts[u] || 0n;
    p = Math.min(1, (2 * Number(tail)) / Number(total));
    method = 'exact';
  } else {
    const n = n1 + n2;
    const tieTerm = ties.reduce((s, t) => s + (t ** 3 - t), 0) / (n * (n - 1));
    const sigma = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tieTerm));
    if (sigma === 0) { p = 1; method = 'all values tied'; } else {
      const z = (Math.abs(U - mu) - 0.5) / sigma;
      p = Math.min(1, 2 * normalSf(Math.max(0, z)));
      method = 'normal approximation, tie-corrected';
    }
  }
  return { U, n1, n2, p, method, probBeforeGreater: U / (n1 * n2) };
}

// Settings that must match for a fair before/after comparison.
export function conditionKey(lhr) {
  const s = lhr.configSettings;
  return JSON.stringify({
    lighthouse: lhr.lighthouseVersion, formFactor: s.formFactor, screen: s.screenEmulation,
    method: s.throttlingMethod, throttling: s.throttling, ua: lhr.environment?.networkUserAgent,
    url: lhr.requestedUrl,
  });
}
