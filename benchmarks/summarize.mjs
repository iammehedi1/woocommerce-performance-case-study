// Turn raw Lighthouse, interaction and CLS-trace runs (.tmp/) into committed evidence
// (benchmarks/results/<theme>/). Fails if the two variants were not measured under the
// same conditions or run counts differ.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { bootstrapMedianDiff, conditionKey, mannWhitney, median, pctChange, quantile } from './stats.mjs';

const THEME = process.env.LAB_THEME || 'storefront';
if (!/^[a-z0-9][a-z0-9_-]*$/i.test(THEME)) throw new Error(`Invalid LAB_THEME: ${THEME}`);
const OUT = `benchmarks/results/${THEME}`;
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const VARIANTS = ['before', 'after'];

function extract(lhr) {
  const a = lhr.audits;
  const items = (id) => a[id]?.details?.items || [];
  const images = items('network-requests').filter((r) => r.resourceType === 'Image');
  const observed = items('metrics')[0] || {};
  return {
    score: Math.round(lhr.categories.performance.score * 100),
    fcpMs: a['first-contentful-paint'].numericValue,
    lcpMs: a['largest-contentful-paint'].numericValue,
    cls: a['cumulative-layout-shift'].numericValue,
    tbtMs: a['total-blocking-time'].numericValue,
    siMs: a['speed-index'].numericValue,
    totalKiB: a['total-byte-weight'].numericValue / 1024,
    imageKiB: images.reduce((s, r) => s + (r.transferSize || 0), 0) / 1024,
    requests: items('network-requests').length,
    // Observed = what the unthrottled collection load actually did; simulate mode models the rest.
    observedLcpMs: observed.observedLargestContentfulPaint ?? null,
    observedCls: observed.observedCumulativeLayoutShift ?? null,
    images: images.map((r) => ({ file: r.url.split('/').pop().slice(0, 80), kib: +((r.transferSize || 0) / 1024).toFixed(1) })),
    lcpElement: items('largest-contentful-paint-element')[0]?.items?.[0]?.node?.snippet || null,
    // Lighthouse's own attribution: shifted node, score, and root causes when Chrome reports them.
    layoutShifts: items('layout-shifts').map((s) => ({
      score: +s.score.toFixed(4),
      node: s.node?.selector || null,
      label: s.node?.nodeLabel || null,
      snippet: s.node?.snippet || null,
      rect: s.node?.boundingRect ? ['left', 'top', 'width', 'height'].map((k) => Math.round(s.node.boundingRect[k])) : null,
      causes: (s.subItems?.items || []).map((c) => ({ cause: c.cause, extra: c.extra?.snippet || c.extra?.url || c.extra?.value || null })),
    })),
  };
}

const variants = {};
for (const v of VARIANTS) {
  const dir = `.tmp/lhr/${v}`;
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort((x, y) => parseInt(x.slice(4)) - parseInt(y.slice(4)));
  variants[v] = files.map((f) => ({ file: f, lhr: read(`${dir}/${f}`) }));
}

// Equal-conditions gate.
const keys = new Set([...variants.before, ...variants.after].map((r) => conditionKey(r.lhr)));
if (keys.size !== 1) throw new Error(`Runs differ in conditions: ${[...keys].join('\n')}`);
if (variants.before.length !== variants.after.length || variants.before.length < 5) {
  throw new Error(`Need >=5 runs per variant and equal counts, got ${variants.before.length}/${variants.after.length}`);
}

const ix = existsSync('.tmp/interaction-runs.json') ? read('.tmp/interaction-runs.json') : null;
if (ix) {
  const by = (v) => ix.runs.filter((r) => r.variant === v);
  if (by('before').length !== by('after').length) throw new Error('Interaction run counts differ');
}
const tr = existsSync('.tmp/cls-trace.json') ? read('.tmp/cls-trace.json') : null;
if (tr) {
  const b = tr.loads.filter((l) => l.variant === 'before').length;
  const a = tr.loads.filter((l) => l.variant === 'after').length;
  if (b !== a) throw new Error(`CLS-trace run counts differ: ${b}/${a}`);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/filmstrip`, { recursive: true });
mkdirSync(`${OUT}/lhr`, { recursive: true });

const METRICS = ['score', 'fcpMs', 'lcpMs', 'cls', 'tbtMs', 'siMs', 'totalKiB', 'imageKiB', 'requests', 'observedLcpMs', 'observedCls'];
const describe = (vals) => ({
  median: median(vals), q1: quantile(vals, 0.25), q3: quantile(vals, 0.75), min: quantile(vals, 0), max: quantile(vals, 1),
});
const compare = (b, a) => {
  const ci = bootstrapMedianDiff(b, a);
  const mw = mannWhitney(b, a);
  return ci && mw ? { diff: ci.estimate, ciLo: ci.lo, ciHi: ci.hi, p: mw.p, U: mw.U, test: mw.method, probBeforeGreater: mw.probBeforeGreater } : null;
};

const runs = {};
const medians = {};
const distributions = {};
for (const v of VARIANTS) {
  runs[v] = variants[v].map((r) => ({ file: r.file, ...extract(r.lhr) }));
  medians[v] = Object.fromEntries(METRICS.map((m) => [m, +median(runs[v].map((r) => r[m])).toFixed(4)]));
  distributions[v] = Object.fromEntries(METRICS.map((m) => [m, describe(runs[v].map((r) => r[m]))]));
}
const deltaPct = Object.fromEntries(METRICS.map((m) => [m, pctChange(medians.before[m], medians.after[m])]));
const tests = Object.fromEntries(METRICS.map((m) => [m, compare(runs.before.map((r) => r[m]), runs.after.map((r) => r[m]))]));

// Filmstrip + full report of the run closest to the median LCP of each variant.
const filmstrip = {};
for (const v of VARIANTS) {
  const target = medians[v].lcpMs;
  const pick = variants[v].reduce((best, r) => (Math.abs(extract(r.lhr).lcpMs - target) < Math.abs(extract(best.lhr).lcpMs - target) ? r : best));
  const frames = pick.lhr.audits['screenshot-thumbnails']?.details?.items || [];
  filmstrip[v] = { run: pick.file, frames: frames.map((f, i) => {
    const file = `${v}-${String(i).padStart(2, '0')}.jpg`;
    writeFileSync(`${OUT}/filmstrip/${file}`, Buffer.from(f.data.split(',')[1], 'base64'));
    return { file, timingMs: Math.round(f.timing) };
  }) };
  writeFileSync(`${OUT}/lhr/${v}-median.json`, JSON.stringify(pick.lhr));
}

let interaction = null;
if (ix) {
  const im = ['shiftTotal', 'addToCartMovedPx', 'imageBoxHeightChangePx'];
  const by = (v) => ix.runs.filter((r) => r.variant === v);
  interaction = {
    method: ix.method,
    selection: ix.selection,
    runsPerVariant: by('before').length,
    medians: Object.fromEntries(VARIANTS.map((v) => [v, Object.fromEntries(im.map((m) => [m, median(by(v).map((r) => r[m]))]))])),
    tests: Object.fromEntries(im.map((m) => [m, compare(by('before').map((r) => r[m]), by('after').map((r) => r[m]))])),
  };
  writeFileSync(`${OUT}/interaction-runs.json`, JSON.stringify(ix, null, 2) + '\n');
}

let clsTrace = null;
if (tr) {
  // Re-derive each load's CLS from its raw entries (see cls-trace.mjs on hadRecentInput).
  for (const l of tr.loads) l.cls = +l.shifts.reduce((a, x) => a + x.value, 0).toFixed(4);
  const by = (v) => tr.loads.filter((l) => l.variant === v);
  // Which node moved, summed over every load of a variant: the attribution table on the page.
  const attribution = (v) => {
    const acc = {};
    for (const l of by(v)) for (const s of l.shifts) { // see cls-trace.mjs on hadRecentInput
      const node = s.sources[0]?.node || '?';
      (acc[node] ||= { node, total: 0, entries: 0 }).total += s.value / by(v).length;
      acc[node].entries++;
    }
    return Object.values(acc).map((x) => ({ ...x, total: +x.total.toFixed(4) })).sort((a, b) => b.total - a.total);
  };
  clsTrace = {
    method: tr.method,
    loadsPerVariant: by('before').length,
    medianCls: Object.fromEntries(VARIANTS.map((v) => [v, median(by(v).map((l) => l.cls))])),
    attribution: Object.fromEntries(VARIANTS.map((v) => [v, attribution(v)])),
  };
  writeFileSync(`${OUT}/cls-trace.json`, JSON.stringify(tr, null, 2) + '\n');
}

const first = variants.before[0].lhr;
const summary = {
  label: 'Lab measurements on a synthetic WooCommerce fixture. Not field data.',
  theme: THEME,
  generatedAt: new Date().toISOString(),
  environment: {
    runner: process.env.RUNNER_OS ? `GitHub Actions ${process.env.ImageOS || ''} (${process.env.RUNNER_OS})`.trim() : 'local',
    ciRun: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
    commit: process.env.GITHUB_SHA || null,
    lighthouseVersion: first.lighthouseVersion,
    userAgent: first.environment.hostUserAgent,
    benchmarkIndexMedian: median([...variants.before, ...variants.after].map((r) => r.lhr.environment.benchmarkIndex)),
    stack: existsSync('.tmp/versions.txt') ? readFileSync('.tmp/versions.txt', 'utf8').trim().split(/\r?\n/) : [],
  },
  lighthouse: {
    tool: 'Lighthouse CI (lhci collect), interleaved before/after rounds',
    runsPerVariant: variants.before.length,
    formFactor: first.configSettings.formFactor,
    viewport: first.configSettings.screenEmulation,
    throttlingMethod: first.configSettings.throttlingMethod,
    throttling: first.configSettings.throttling,
    medians,
    deltaPct,
    distributions,
    tests,
    statsMethod: 'Bootstrap 95% interval of median(after) - median(before), 10,000 resamples, seed 20261216; two-sided Mann-Whitney U (exact without ties, else tie-corrected normal approximation).',
    filmstrip,
  },
  interaction,
  clsTrace,
};
if (existsSync('.tmp/shots')) cpSync('.tmp/shots', `${OUT}/shots`, { recursive: true });
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
writeFileSync(`${OUT}/lighthouse-runs.json`, JSON.stringify(runs, null, 2) + '\n');
console.log(JSON.stringify({ theme: THEME, medians, interaction: interaction?.medians, clsTrace: clsTrace?.attribution }, null, 2));
for (const v of VARIANTS) {
  const r = runs[v][Math.floor(runs[v].length / 2)];
  console.log(`\n[${v}] LCP element: ${r.lcpElement}\n  shifts: ${JSON.stringify(r.layoutShifts, null, 1)}`);
}
