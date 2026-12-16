// Builds the static case study (dist/) from committed evidence in benchmarks/results/<theme>/.
// No framework: one HTML file, one stylesheet, self-hosted fonts, images and JSON copied
// from the results. Every number on the page is read from those files at build time.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { esc, fmt, formatP, ms, signed, stripPlot } from './lib.mjs';
import { writeFindings } from './findings.mjs';

const R = 'benchmarks/results';
const REPO = 'https://github.com/iammehedi1/woocommerce-performance-case-study';
const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const plugin = readFileSync('mu-plugins/wcpcs-mobile-variant.php', 'utf8');

const THEMES = [
  { id: 'storefront', name: 'Storefront', kind: 'classic theme' },
  { id: 'ipsum', name: 'Ipsum', kind: 'block theme, the WordPress default' },
].map((t) => ({
  ...t,
  summary: read(`${R}/${t.id}/summary.json`),
  runs: read(`${R}/${t.id}/lighthouse-runs.json`),
  trace: read(`${R}/${t.id}/cls-trace.json`),
})).filter((t) => t.summary && t.runs);
// Narrative written by hand; every number in it is read from the same results.
const findings = writeFindings(THEMES);

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
cpSync('site/styles.css', 'dist/styles.css');
cpSync('site/fonts', 'dist/fonts', { recursive: true });
cpSync('benchmarks/lighthouserc.json', 'dist/assets/lighthouserc.json');
for (const t of THEMES) cpSync(`${R}/${t.id}`, `dist/assets/${t.id}`, { recursive: true });

const labels = {
  score: 'Performance score', lcpMs: 'Largest Contentful Paint', cls: 'Cumulative Layout Shift', fcpMs: 'First Contentful Paint',
  siMs: 'Speed Index', tbtMs: 'Total Blocking Time', imageKiB: 'Image transfer', totalKiB: 'Total transfer', requests: 'Requests',
  observedLcpMs: 'LCP, observed load', observedCls: 'CLS, observed load',
};
const higherIsBetter = new Set(['score']);
const version = (t, name) => (t.summary.environment.stack.find((l) => l.startsWith(`${name}\t`)) || '').split('\t')[1] || '';
const themeLabel = (t) => `${t.name}${version(t, t.id) ? ` ${version(t, t.id)}` : ''}`;

// Code excerpts pulled from the real plugin so the page cannot drift from the code.
const excerpt = (start, end) => {
  const lines = plugin.split('\n');
  const s = lines.findIndex((l) => l.includes(start));
  const e = lines.findIndex((l, i) => i > s && l.includes(end));
  if (s < 0 || e < 0) throw new Error(`excerpt markers not found: ${start} .. ${end}`);
  const block = lines.slice(s, e + 1);
  const indent = Math.min(...block.filter((l) => l.trim()).map((l) => l.match(/^\t*/)[0].length));
  return { from: s + 1, to: e + 1, code: block.map((l) => l.slice(indent)).join('\n') };
};
const codeBlock = (title, x) => `
  <figure class="code">
    <figcaption><span>${esc(title)}</span> <a href="${REPO}/blob/main/mu-plugins/wcpcs-mobile-variant.php#L${x.from}-L${x.to}">wcpcs-mobile-variant.php lines ${x.from}–${x.to}</a></figcaption>
    <pre tabindex="0" aria-label="${esc(title)}, PHP"><code>${esc(x.code)}</code></pre>
  </figure>`;

const verdictClass = (m, s) => {
  if (!s || s.p >= 0.05 || s.diff === 0) return 'same';
  const better = higherIsBetter.has(m) ? s.diff > 0 : s.diff < 0;
  return better ? 'good' : 'bad';
};

function statsTable(t, metrics, caption) {
  const L = t.summary.lighthouse;
  const rows = metrics.map((m) => {
    const s = L.tests[m];
    const b = L.medians.before[m], a = L.medians.after[m];
    const c = verdictClass(m, s);
    const word = c === 'good' ? 'better' : c === 'bad' ? 'worse' : 'no clear change';
    return `<tr><th scope="row">${labels[m]}</th><td class="num">${fmt[m](b)}</td><td class="num">${fmt[m](a)}</td>
      <td class="num delta ${c}">${signed(m, s.diff)} <span class="ci">[${signed(m, s.ciLo)}, ${signed(m, s.ciHi)}]</span></td>
      <td class="num">${formatP(s.p)}</td><td class="verdict-cell ${c}">${word}</td></tr>`;
  }).join('');
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(caption)}">
    <table class="stats">
      <caption>${esc(caption)}</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Median change [95% CI]</th><th scope="col">p</th><th scope="col" class="left">Reading</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

const PLOTS = [
  { m: 'cls', ref: { value: 0.1, label: 'good ≤ 0.1', include: true } },
  { m: 'lcpMs' },
  { m: 'observedLcpMs' },
  { m: 'imageKiB' },
  { m: 'score' },
  { m: 'totalKiB' },
];
function plots(t) {
  return `<div class="plots">${PLOTS.map(({ m, ref }) => `
    <figure class="plot">
      <figcaption><strong>${labels[m]}</strong> <span class="num">median ${fmt[m](t.summary.lighthouse.medians.before[m])} → ${fmt[m](t.summary.lighthouse.medians.after[m])}</span></figcaption>
      ${stripPlot({ id: `${t.id}-${m}`, metric: m, label: `${labels[m]}, ${t.name}`, before: t.runs.before.map((r) => r[m]), after: t.runs.after.map((r) => r[m]), ref })}
    </figure>`).join('')}</div>`;
}

function perRunTables(t) {
  const cols = ['score', 'lcpMs', 'observedLcpMs', 'cls', 'tbtMs', 'imageKiB'];
  return ['before', 'after'].map((v) => `<div class="table-wrap" tabindex="0" role="region" aria-label="${v} runs, ${esc(t.name)}"><table class="runs">
    <caption>${v === 'before' ? 'Before' : 'After'}, ${esc(t.name)}: every Lighthouse run in the order it ran</caption>
    <thead><tr><th scope="col">Run</th>${cols.map((c) => `<th scope="col">${labels[c].replace('Largest Contentful Paint', 'LCP').replace('Cumulative Layout Shift', 'CLS').replace('Performance score', 'Score').replace('Total Blocking Time', 'TBT').replace('Image transfer', 'Images')}</th>`).join('')}</tr></thead>
    <tbody>${t.runs[v].map((r, i) => `<tr><th scope="row">${i + 1}</th>${cols.map((c) => `<td class="num">${r[c] === null ? 'n/a' : fmt[c](r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('');
}

function filmstrip(t) {
  const F = t.summary.lighthouse.filmstrip;
  if (!F) return '';
  return `<div class="filmstrip" tabindex="0" role="region" aria-label="Load filmstrip, ${esc(t.name)}: frames from the median-LCP Lighthouse run of each variant">
    ${['before', 'after'].map((v) => `<div class="film-row"><p class="film-label"><i class="key ${v}"></i>${v === 'before' ? 'Before' : 'After'} <a href="assets/${t.id}/lhr/${v}-median.json">${esc(F[v].run)}</a></p><ol>
      ${F[v].frames.map((f) => `<li><img src="assets/${t.id}/filmstrip/${f.file}" alt="" width="60" height="120" loading="lazy" decoding="async"><span class="num">${ms(f.timingMs)}</span></li>`).join('')}
    </ol></div>`).join('')}
  </div>`;
}

function attribution(t) {
  const C = t.summary.clsTrace;
  if (!C) return '';
  const rows = ['before', 'after'].flatMap((v) => (C.attribution[v].length ? C.attribution[v] : [{ node: 'no shift recorded', total: 0, entries: 0 }]).slice(0, 4).map((a, i) => `<tr>${i === 0 ? `<th scope="rowgroup" rowspan="${Math.max(1, Math.min(4, C.attribution[v].length))}">${v === 'before' ? 'Before' : 'After'}</th>` : ''}<td class="el"><code title="${esc(a.node)}">${esc(a.node.split(' > ').slice(-2).join(' > '))}</code></td><td class="num">${a.total.toFixed(4)}</td><td class="num">${a.entries}</td></tr>`)).join('');
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="Layout shift by moved element, ${esc(t.name)}"><table class="attr">
    <caption>Which element moved during load, ${esc(t.name)}. Mean CLS contribution per load over ${C.loadsPerVariant} traced loads per variant; median traced CLS ${C.medianCls.before.toFixed(3)} before, ${C.medianCls.after.toFixed(3)} after.</caption>
    <thead><tr><th scope="col">Variant</th><th scope="col" class="left">Element that moved (last two path steps)</th><th scope="col">CLS per load</th><th scope="col">Entries</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

// Event timeline of one traced load: what happened right before each shift.
function timeline(t, variant) {
  const loads = t.trace?.loads?.filter((l) => l.variant === variant) || [];
  if (!loads.length) return '';
  const sorted = [...loads].sort((a, b) => a.cls - b.cls);
  const L = sorted[sorted.length >> 1];
  const keep = new Set(['DOMContentLoaded', 'load', 'flexslider:viewport', 'flexslider:thumbnails', 'font', 'lcp']);
  const items = [
    ...L.events.filter((e) => keep.has(e.type) || (e.type === 'img' && /tee-|wp-post-image|gallery/.test(JSON.stringify(e.detail)))).map((e) => ({ t: e.t, kind: 'event', text: `${e.type}${e.detail ? ` ${typeof e.detail === 'string' ? e.detail : e.detail.file || e.detail.node || e.detail.items || ''}` : ''}` })),
    ...L.shifts.map((s) => ({ t: s.t, kind: 'shift', text: `layout shift ${s.value.toFixed(4)}: ${s.sources.map((x) => `${x.node} y ${x.prev?.[1]}→${x.curr?.[1]}, h ${x.prev?.[3]}→${x.curr?.[3]}`).join('; ')}` })),
  ].sort((a, b) => a.t - b.t);
  return `<figure class="timeline">
    <figcaption>${variant === 'before' ? 'Before' : 'After'}, ${esc(t.name)}: the traced load with the median CLS (${L.cls.toFixed(3)}). Times in ms from navigation start, unthrottled; ▲ marks a layout shift, and a rect of 0 means the element was outside the viewport.</figcaption>
    <pre tabindex="0" aria-label="Load timeline, ${variant}, ${esc(t.name)}"><code>${items.map((i) => `${String(Math.round(i.t)).padStart(5)}  ${i.kind === 'shift' ? '▲ ' : '  '}${esc(i.text)}`).join('\n')}</code></pre>
  </figure>`;
}

function themePanel(t) {
  const S = t.summary, L = S.lighthouse, I = S.interaction;
  const ixRows = I ? [
    ['Layout shift during selection (sum of entries)', 'shiftTotal', (v) => v.toFixed(3)],
    ['Add to cart button moved', 'addToCartMovedPx', (v) => `${Math.round(v)} px`],
    ['Main image box height change', 'imageBoxHeightChangePx', (v) => `${Math.round(v)} px`],
  ].map(([label, k, f]) => {
    const s = I.tests?.[k];
    const b = I.medians.before[k], a = I.medians.after[k];
    const c = b === a ? 'same' : Math.abs(a) < Math.abs(b) ? 'good' : 'bad';
    return `<tr><th scope="row">${label}</th><td class="num">${f(b)}</td><td class="num">${f(a)}</td><td class="num delta ${c}">${a - b === 0 ? 'no change' : `${a - b > 0 ? '+' : '−'}${f(Math.abs(a - b))}`}</td><td class="num">${s ? formatP(s.p) : 'n/a'}</td></tr>`;
  }).join('') : '';
  const shot = (v) => existsSync(`${R}/${t.id}/shots/${v}-after-selection.jpg`);
  const alt = (v) => I ? `${v === 'before' ? 'Before' : 'After'}, ${t.name}: synthetic product page on a 412 px wide phone after choosing size ${I.selection.size.toUpperCase()} and color ${I.selection.color}. A dashed outline marks where Add to cart sat before the choice; the button now sits ${Math.abs(Math.round(I.medians[v].addToCartMovedPx))} px ${I.medians[v].addToCartMovedPx >= 0 ? 'below' : 'above'} it.` : '';
  const clsText = findings[`cls_${t.id}`];
  return `<div class="theme-panel t-${t.id}" data-theme="${t.id}">
  <section id="${t.id}-results" class="wrap wide" aria-labelledby="${t.id}-results-h">
    <h2 id="${t.id}-results-h">Results on ${esc(themeLabel(t))}</h2>
    <p class="measure">${L.runsPerVariant} Lighthouse runs per variant, interleaved; the change column is the difference of medians with a bootstrap 95% interval, <em>p</em> is a two-sided Mann-Whitney U test. &ldquo;No clear change&rdquo; means <em>p</em> ≥ 0.05 or no difference at all.</p>
    ${statsTable(t, ['cls', 'lcpMs', 'observedLcpMs', 'fcpMs', 'siMs', 'tbtMs', 'imageKiB', 'totalKiB', 'score'], `Lighthouse, ${t.name}: medians of ${L.runsPerVariant} runs per variant. Lab measurement on a synthetic fixture.`)}
    <h3 id="${t.id}-dist">Every run, not just the median</h3>
    <p class="measure">Each dot is one Lighthouse run; the vertical tick is the median. Simulated throttling replays one unthrottled load through a network and CPU model, so runs cluster tightly; the observed LCP row is the raw unthrottled load and shows the runner's real spread.</p>
    ${plots(t)}
    <details><summary>Per-run tables, ${esc(t.name)}</summary>${perRunTables(t)}</details>
  </section>

  <section id="${t.id}-cls" class="wrap wide" aria-labelledby="${t.id}-cls-h">
    <h2 id="${t.id}-cls-h">Where the load shift comes from on ${esc(t.name)}</h2>
    ${clsText ? `<div class="measure prose">${clsText}</div>` : ''}
    ${attribution(t)}
    <div class="timelines">${timeline(t, 'before')}${timeline(t, 'after')}</div>
  </section>

  <section id="${t.id}-film" class="wrap wide" aria-labelledby="${t.id}-film-h">
    <h2 id="${t.id}-film-h">Load filmstrip, ${esc(t.name)}</h2>
    <p class="measure">Lighthouse's own frames from the run nearest the median LCP of each variant. Frame times are from the observed (unthrottled) load, so they are shorter than the simulated LCP above. Each run name opens that run's full Lighthouse JSON.</p>
    ${filmstrip(t)}
  </section>

  <section id="${t.id}-interaction" class="wrap wide" aria-labelledby="${t.id}-interaction-h">
    <h2 id="${t.id}-interaction-h">While choosing a variation, ${esc(t.name)}</h2>
    <p class="measure">Lighthouse only loads the page. This run taps the size and color selects and records every layout-shift entry Chrome reports in the next two seconds, including the ones CLS leaves out because they follow an input. It is what the shopper sees move.</p>
    ${I ? `<div class="table-wrap" tabindex="0" role="region" aria-label="Interaction results, ${esc(t.name)}"><table>
      <caption>Interaction medians, ${I.runsPerVariant} runs per variant (size ${esc(I.selection.size.toUpperCase())}, color ${esc(I.selection.color)}). Lab measurement on a synthetic fixture.</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th><th scope="col">p</th></tr></thead>
      <tbody>${ixRows}</tbody></table></div>` : ''}
    ${shot('before') && shot('after') ? `
    <fieldset class="switch view-switch">
      <legend>Show</legend>
      <label><input type="radio" name="view-${t.id}" value="both" checked> Side by side</label>
      <label><input type="radio" name="view-${t.id}" value="before"> Before only</label>
      <label><input type="radio" name="view-${t.id}" value="after"> After only</label>
    </fieldset>
    <div class="compare">
      ${['before', 'after'].map((v) => `<figure class="shot shot-${v}">
        <img src="assets/${t.id}/shots/${v}-after-selection.jpg" width="721" height="2625" alt="${esc(alt(v))}" loading="lazy" decoding="async">
        <figcaption><strong><i class="key ${v}"></i>${v === 'before' ? 'Before' : 'After'}</strong>${I ? ` <span class="num">Add to cart moved ${Math.round(I.medians[v].addToCartMovedPx)} px · shift ${I.medians[v].shiftTotal.toFixed(3)}</span>` : ''}</figcaption>
      </figure>`).join('')}
    </div>` : ''}
  </section>
</div>`;
}

function conditions() {
  const t = THEMES[0];
  const S = t.summary, L = S.lighthouse, th = L.throttling;
  const stack = (x) => x.summary.environment.stack.filter((l) => /^(WordPress version|woocommerce\t|lab theme)/.test(l)).map((l) => l.replace('\t', ' ').replace(/\tactive$/, '')).join(', ');
  return `<dl class="conditions">
    <div><dt>Lighthouse</dt><dd>${esc(S.environment.lighthouseVersion)} via <code>lhci collect</code>, performance category only, ${esc(L.formFactor)} form factor</dd></div>
    <div><dt>Viewport</dt><dd class="num">${L.viewport.width} × ${L.viewport.height} CSS px at ${L.viewport.deviceScaleFactor}x</dd></div>
    <div><dt>Throttling</dt><dd><span class="num">${esc(L.throttlingMethod)}: ${th.rttMs} ms RTT, ${th.throughputKbps} kbps down, CPU ${th.cpuSlowdownMultiplier}x</span>. Lighthouse loads the page unthrottled, then its Lantern model estimates the throttled timings from the dependency graph. The observed rows report the unthrottled load itself.</dd></div>
    <div><dt>Interleaving</dt><dd>Each round measures before and after back to back on the same container and URL; the order flips every round and a warm-up request precedes every run, so runner drift and cache warmth land on both variants.</dd></div>
    <div><dt>Runs</dt><dd class="num">${THEMES.map((x) => `${esc(x.name)}: ${x.summary.lighthouse.runsPerVariant} Lighthouse, ${x.summary.interaction?.runsPerVariant ?? 0} interaction, ${x.summary.clsTrace?.loadsPerVariant ?? 0} traced loads per variant`).join('<br>')}</dd></div>
    <div><dt>Statistics</dt><dd>${esc(L.statsMethod)} With ${L.runsPerVariant} runs per group the smallest possible exact <em>p</em> is far below 0.05; a constant metric (identical in every run) gives a zero-width interval.</dd></div>
    <div><dt>Equal conditions</dt><dd>The summarizer refuses to write results if any run differs in Lighthouse version, emulation, throttling, user agent or URL, or if run counts differ or fall below 5. The lab fails if the requested theme is not the active one.</dd></div>
    <div><dt>Environment</dt><dd>${esc(S.environment.runner)}; WordPress and MariaDB in Docker Compose on the same runner as Chrome ${esc((S.environment.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '')}; Lighthouse benchmark index median ${Math.round(S.environment.benchmarkIndexMedian)}</dd></div>
    <div><dt>Stack</dt><dd>${THEMES.map((x) => `<code>${esc(stack(x))}</code>`).join('<br>')}</dd></div>
    <div><dt>Evidence</dt><dd>${THEMES.map((x) => `${esc(x.name)}: ${x.summary.environment.ciRun ? `<a href="${esc(x.summary.environment.ciRun)}">CI run</a> · ` : ''}<a href="assets/${x.id}/summary.json">summary.json</a> · <a href="assets/${x.id}/lighthouse-runs.json">Lighthouse runs</a> · <a href="assets/${x.id}/cls-trace.json">CLS traces</a>${x.summary.interaction ? ` · <a href="assets/${x.id}/interaction-runs.json">interaction runs</a>` : ''}`).join('<br>')}<br><a href="assets/lighthouserc.json">lighthouserc.json</a></dd></div>
  </dl>`;
}

function glance() {
  if (!THEMES.length) return '';
  const rows = [
    ['Load CLS', (t, v) => fmt.cls(t.summary.lighthouse.medians[v].cls)],
    ['LCP, simulated', (t, v) => ms(t.summary.lighthouse.medians[v].lcpMs)],
    ['Image transfer', (t, v) => fmt.imageKiB(t.summary.lighthouse.medians[v].imageKiB)],
    ['Add to cart moved', (t, v) => (t.summary.interaction ? `${Math.round(t.summary.interaction.medians[v].addToCartMovedPx)} px` : 'n/a')],
  ];
  return `<div class="glance table-wrap" tabindex="0" role="region" aria-label="Medians at a glance"><table>
    <caption>Medians, before → after. Lab, synthetic fixture.</caption>
    <thead><tr><th scope="col">Measure</th>${THEMES.map((t) => `<th scope="col" class="left">${esc(t.name)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label, f]) => `<tr><th scope="row">${label}</th>${THEMES.map((t) => `<td class="num">${f(t, 'before')} → <strong>${f(t, 'after')}</strong></td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}

const primary = THEMES[0];
const PM = primary?.summary.lighthouse.medians;
const PI = primary?.summary.interaction?.medians;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Keeping a mobile variable product still: a WooCommerce case study</title>
<meta name="description" content="A measured change to one mobile WooCommerce variable-product workflow on Storefront and a block theme: Lighthouse CI distributions with confidence intervals, a traced layout-shift source, filmstrips and the mu-plugin. Synthetic fixture, lab data.">
<link rel="preload" href="fonts/ibm-plex-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <div class="wrap">
    <p class="badges"><span class="badge">Synthetic fixture</span> <span class="badge">Lab measurement</span> <span class="badge">Two themes</span></p>
    <h1>Keeping a mobile variable product still</h1>
    <div class="mast-grid"><div class="mast-text">
    <p class="lede">A WooCommerce product page with sizes, colors and mixed-ratio photos, measured before and after a ${plugin.trimEnd().split('\n').length}-line mu-plugin that reserves space and right-sizes images. Same store, same URL, same runner; one option flips the change on. Measured on a classic theme and on a block theme.</p>
    ${findings.verdict ? `<div class="verdict">${findings.verdict}</div>` : PM ? `<p class="verdict">${PI ? `Add to cart moved <strong class="num">${Math.round(PI.before.addToCartMovedPx)} px</strong> before and <strong class="num">${Math.round(PI.after.addToCartMovedPx)} px</strong> after. ` : ''}On ${esc(primary.name)}, median CLS went from <strong class="num">${PM.before.cls.toFixed(3)}</strong> to <strong class="num">${PM.after.cls.toFixed(3)}</strong> and LCP from <strong class="num">${ms(PM.before.lcpMs)}</strong> to <strong class="num">${ms(PM.after.lcpMs)}</strong>.</p>` : ''}
    </div>${glance()}</div>
    <nav aria-label="On this page"><ul>
      <li><a href="#revision">What changed</a></li><li><a href="#results">Results</a></li><li><a href="#method">Method</a></li><li><a href="#change">The change</a></li><li><a href="#tests">Tests</a></li><li><a href="#limits">Limits</a></li>
    </ul></nav>
  </div>
</header>
<main id="main">
  <section id="revision" class="wrap" aria-labelledby="revision-h">
    <h2 id="revision-h">What changed in this revision</h2>
    ${findings.revision || ''}
  </section>

  <div id="results">
  ${THEMES.length ? `<div class="wrap wide theme-bar">
    <fieldset class="switch theme-switch">
      <legend>Theme measured</legend>
      ${THEMES.map((t, i) => `<label><input type="radio" name="theme" value="${t.id}"${i === 0 ? ' checked' : ''}> ${esc(themeLabel(t))} <span class="kind">${esc(t.kind)}</span></label>`).join('')}
    </fieldset>
  </div>
  ${THEMES.map(themePanel).join('')}` : `<section class="wrap"><div class="empty" role="status"><h2>No benchmark results committed yet</h2>
    <p>Run the <a href="${REPO}/actions/workflows/lab.yml">Lab workflow</a>, download the <code>benchmark-evidence-*</code> artifacts and commit <code>benchmarks/results/</code>. The page rebuilds from those files.</p></div></section>`}
  </div>

  ${primary ? `<section id="method" class="wrap wide" aria-labelledby="method-h">
    <h2 id="method-h">Method</h2>
    <p class="measure">Everything ran in GitHub Actions: the store, the browser and the measurement share one <code>ubuntu-latest</code> runner per theme. Nothing on this page comes from a real shop or real shoppers.</p>
    ${conditions()}
  </section>` : ''}

  <section id="change" class="wrap" aria-labelledby="change-h">
    <h2 id="change-h">The change</h2>
    <p>The catalog photos are square, the variation photos are 4:5 portrait, which is common when a shop shoots colorways on a model. Three things move or waste bytes on a phone:</p>
    <ul>
      <li>Choosing a color swaps the main image for a taller one, so the gallery grows and pushes the form down.</li>
      <li>The price block slides open under the selects and pushes Add to cart down again.</li>
      <li>The zoom script preloads the full-size original on every device, though a phone never hover-zooms.</li>
    </ul>
    <p>The mu-plugin is off unless <code>wcpcs_optimize</code> is <code>1</code>. When on, it fixes the image box at the product's tallest image ratio, keeps a slot for the price block and the thumbnail row, gives images a <code>sizes</code> value that matches the real layout, fetches the main image first, and skips zoom on touch or narrow screens.</p>
    ${codeBlock('Image box at the tallest ratio', excerpt('function wcpcs_tallest_ratio', 'return $rounded > 0'))}
    ${codeBlock('Gallery CSS: image box, thumbnail row, slide layout', excerpt('function wcpcs_gallery_css', 'return $css;'))}
    ${codeBlock('No full-size zoom download on phones', excerpt("'wc-single-product',", "'before'"))}
  </section>

  <section id="tests" class="wrap" aria-labelledby="tests-h">
    <h2 id="tests-h">Tests</h2>
    <p>Playwright runs against the live lab in both modes and on both themes, so the plugin has to keep the purchase path working, not just the numbers.</p>
    <ul>
      <li><strong>Keyboard:</strong> Tab to Size, type M, Tab to Color, type T, then Enter on Add to cart. Asserts the variation id, the $34.00 price, the Teal image and the cart notice.</li>
      <li><strong>Touch:</strong> tap Size and Color on a 412 px touch viewport, choose L and Rust, tap Add to cart. Asserts id, $36.00 and the Rust image; in after mode it also asserts 44 px touch targets.</li>
      <li><strong>Clear:</strong> after a choice, Clear hides the price and disables Add to cart again, so the reserved slot never shows a stale price.</li>
      <li><strong>Statistics:</strong> the Mann-Whitney and quantile code is checked against <code>scipy.stats</code> and NumPy reference values in unit tests.</li>
    </ul>
  </section>

  <section id="limits" class="wrap" aria-labelledby="limits-h">
    <h2 id="limits-h">Limits</h2>
    <ul>
      <li>Lab data on a synthetic catalog in a CI container, not field data from real shoppers.</li>
      <li>Simulated throttling estimates timings from an unthrottled load; its run-to-run spread is much smaller than a real phone's, so the intervals describe this runner, not the field.</li>
      ${findings.limits || ''}
      <li>The native select's option list is operating-system UI. The touch test taps the control, then chooses the option the way the picker would.</li>
      <li>The fixed image box letterboxes shorter photos inside the tallest ratio instead of cropping them.</li>
    </ul>
  </section>
</main>
<footer class="wrap">
  <p>Source, workflows and raw results: <a href="${REPO}">github.com/iammehedi1/woocommerce-performance-case-study</a>. Product names, prices and photos are generated test data. MIT licensed; fonts under the SIL Open Font License.</p>
</footer>
</body>
</html>
`;
writeFileSync('dist/index.html', html);

// README results block, generated from the same files; CI fails if the committed README drifts.
if (THEMES.length && existsSync('README.md')) {
  const md = THEMES.map((t) => {
    const L = t.summary.lighthouse, I = t.summary.interaction;
    const row = (m) => { const s = L.tests[m]; return `| ${labels[m]} | ${fmt[m](L.medians.before[m])} | ${fmt[m](L.medians.after[m])} | ${signed(m, s.diff)} [${signed(m, s.ciLo)}, ${signed(m, s.ciHi)}] | ${formatP(s.p)} |`; };
    const ix = I ? `| Add to cart moved while choosing a variation | ${Math.round(I.medians.before.addToCartMovedPx)} px | ${Math.round(I.medians.after.addToCartMovedPx)} px | | ${formatP(I.tests?.addToCartMovedPx?.p)} |\n` : '';
    return `**${themeLabel(t)}** (${t.kind}), ${L.runsPerVariant} Lighthouse runs per variant, ${t.summary.environment.ciRun ? `[CI run](${t.summary.environment.ciRun})` : 'local run'}:\n\n| Metric | Before | After | Median change [95% CI] | p |\n| --- | --- | --- | --- | --- |\n${['cls', 'lcpMs', 'observedLcpMs', 'imageKiB', 'score'].map(row).join('\n')}\n${ix}`;
  }).join('\n');
  const readme = readFileSync('README.md', 'utf8');
  const next = readme.replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n<!-- generated by site/build.mjs from benchmarks/results/; do not edit by hand -->\n${md}<!-- results:end -->`);
  if (next !== readme) writeFileSync('README.md', next);
}
console.log(`built dist/index.html (${THEMES.map((t) => t.id).join(', ') || 'empty state'})`);
