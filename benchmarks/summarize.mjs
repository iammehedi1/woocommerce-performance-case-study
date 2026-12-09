// Turn raw Lighthouse + interaction runs (.tmp/) into committed evidence (benchmarks/results/).
// Fails if the two variants were not measured under the same conditions or run counts differ.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { conditionKey, median, pctChange } from './stats.mjs';

const OUT = 'benchmarks/results';
mkdirSync(OUT, { recursive: true });
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

function extract(lhr) {
  const a = lhr.audits;
  const items = (id) => a[id]?.details?.items || [];
  const images = items('network-requests').filter((r) => r.resourceType === 'Image');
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
    images: images.map((r) => ({ file: r.url.split('/').pop(), kib: +((r.transferSize || 0) / 1024).toFixed(1) })),
    lcpElement: items('largest-contentful-paint-element')[0]?.items?.[0]?.node?.snippet || null,
    layoutShifts: items('layout-shifts').map((s) => ({ score: +s.score.toFixed(4), node: s.node?.selector || s.node?.snippet || null })),
  };
}

const variants = {};
for (const v of ['before', 'after']) {
  const dir = `.tmp/lhr/${v}`;
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  variants[v] = files.map((f) => ({ file: f, lhr: read(`${dir}/${f}`) }));
}

// Equal-conditions gate.
const keys = new Set([...variants.before, ...variants.after].map((r) => conditionKey(r.lhr)));
if (keys.size !== 1) throw new Error(`Runs differ in conditions: ${[...keys].join('\n')}`);
if (variants.before.length !== variants.after.length || variants.before.length < 5) {
  throw new Error(`Need >=5 runs per variant and equal counts, got ${variants.before.length}/${variants.after.length}`);
}

const metrics = ['score', 'fcpMs', 'lcpMs', 'cls', 'tbtMs', 'siMs', 'totalKiB', 'imageKiB', 'requests'];
const runs = {};
const medians = {};
for (const v of ['before', 'after']) {
  runs[v] = variants[v].map((r) => ({ file: r.file, ...extract(r.lhr) }));
  medians[v] = Object.fromEntries(metrics.map((m) => [m, +median(runs[v].map((r) => r[m])).toFixed(4)]));
}
const deltaPct = Object.fromEntries(metrics.map((m) => [m, pctChange(medians.before[m], medians.after[m])]));

let interaction = null;
if (existsSync('.tmp/interaction-runs.json')) {
  const ix = read('.tmp/interaction-runs.json');
  const im = ['shiftTotal', 'addToCartMovedPx', 'imageBoxHeightChangePx'];
  const by = (v) => ix.runs.filter((r) => r.variant === v);
  if (by('before').length !== by('after').length) throw new Error('Interaction run counts differ');
  interaction = {
    method: ix.method,
    selection: ix.selection,
    runsPerVariant: by('before').length,
    medians: Object.fromEntries(['before', 'after'].map((v) => [v, Object.fromEntries(im.map((m) => [m, median(by(v).map((r) => r[m]))]))])),
  };
  writeFileSync(`${OUT}/interaction-runs.json`, JSON.stringify(ix, null, 2) + '\n');
}

const first = variants.before[0].lhr;
const summary = {
  label: 'Lab measurements on a synthetic WooCommerce fixture. Not field data.',
  generatedAt: new Date().toISOString(),
  environment: {
    runner: process.env.RUNNER_OS ? `GitHub Actions ${process.env.ImageOS || ''} (${process.env.RUNNER_OS})`.trim() : 'local',
    ciRun: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
    commit: process.env.GITHUB_SHA || null,
    lighthouseVersion: first.lighthouseVersion,
    userAgent: first.environment.hostUserAgent,
    benchmarkIndexMedian: median([...variants.before, ...variants.after].map((r) => r.lhr.environment.benchmarkIndex)),
    stack: existsSync('.tmp/versions.txt') ? readFileSync('.tmp/versions.txt', 'utf8').trim().split('\n') : [],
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
  },
  interaction,
};
if (existsSync('.tmp/shots')) cpSync('.tmp/shots', `${OUT}/shots`, { recursive: true });
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
writeFileSync(`${OUT}/lighthouse-runs.json`, JSON.stringify(runs, null, 2) + '\n');
console.log(JSON.stringify({ medians, deltaPct, interaction: interaction?.medians }, null, 2));
for (const v of ['before', 'after']) {
  const r = runs[v][0];
  console.log(`\n[${v}] LCP element: ${r.lcpElement}\n  shifts: ${JSON.stringify(r.layoutShifts)}\n  images: ${JSON.stringify(r.images)}`);
}
