// Builds the static case study (dist/) from committed evidence in benchmarks/results/.
// No framework: one HTML file, one stylesheet, self-hosted fonts, screenshots.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const R = 'benchmarks/results';
const REPO = 'https://github.com/iammehedi1/woocommerce-performance-case-study';
const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const summary = read(`${R}/summary.json`);
const lhRuns = read(`${R}/lighthouse-runs.json`);
const ixRuns = read(`${R}/interaction-runs.json`);
const plugin = readFileSync('mu-plugins/wcpcs-mobile-variant.php', 'utf8');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
cpSync('site/styles.css', 'dist/styles.css');
cpSync('site/fonts', 'dist/fonts', { recursive: true });
if (existsSync(`${R}/shots`)) for (const f of readdirSync(`${R}/shots`)) cpSync(`${R}/shots/${f}`, `dist/assets/${f}`);
for (const f of ['summary.json', 'lighthouse-runs.json', 'interaction-runs.json']) if (existsSync(`${R}/${f}`)) cpSync(`${R}/${f}`, `dist/assets/${f}`);
cpSync('benchmarks/lighthouserc.json', 'dist/assets/lighthouserc.json');

// Formatting
const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const fmt = {
  score: (v) => String(Math.round(v)), fcpMs: ms, lcpMs: ms, siMs: ms, tbtMs: (v) => `${Math.round(v)} ms`,
  cls: (v) => v.toFixed(3), totalKiB: (v) => `${Math.round(v)} KiB`, imageKiB: (v) => `${Math.round(v)} KiB`, requests: (v) => String(Math.round(v)),
};
const labels = {
  score: 'Performance score', lcpMs: 'Largest Contentful Paint', cls: 'Cumulative Layout Shift', fcpMs: 'First Contentful Paint',
  siMs: 'Speed Index', tbtMs: 'Total Blocking Time', imageKiB: 'Image transfer', totalKiB: 'Total transfer', requests: 'Requests',
};
const better = { score: 1 }; // higher is better only for score
const change = (m, b, a) => {
  if (b === a) return { text: 'no change', cls: 'same' };
  const d = a - b;
  const good = better[m] ? d > 0 : d < 0;
  const pct = b ? ` (${d > 0 ? '+' : ''}${((d / b) * 100).toFixed(0)}%)` : '';
  const raw = m === 'cls' ? d.toFixed(3) : m === 'score' || m === 'requests' ? String(Math.round(d)) : fmt[m](Math.abs(d));
  const sign = m === 'cls' || m === 'score' || m === 'requests' ? (d > 0 && !raw.startsWith('-') ? '+' : '') : d > 0 ? '+' : '−';
  return { text: `${sign}${raw}${pct}`, cls: good ? 'good' : 'bad' };
};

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
    <pre tabindex="0"><code>${esc(x.code)}</code></pre>
  </figure>`;

let results;
// Only stated when results exist; the empty state has no numbers to qualify.
const Lm = summary?.lighthouse.medians.after;
const clsLimit = !Lm ? '' : `<li>Median load CLS after the change is ${Lm.cls.toFixed(3)}${Lm.cls > 0.1 ? ', still above the 0.1 &ldquo;good&rdquo; threshold. The remaining shift was not traced in this study' : ''}. LCP stays slow (${(Lm.lcpMs / 1000).toFixed(2)} s) under this throttle profile.</li>`;
if (!summary) {
  results = `<div class="empty" role="status"><h3>No benchmark results committed yet</h3>
    <p>Run the <a href="${REPO}/actions/workflows/ci.yml">CI workflow</a>, download the <code>benchmark-evidence</code> artifact and commit <code>benchmarks/results/</code>. The page rebuilds from those files.</p></div>`;
} else {
  const L = summary.lighthouse;
  const I = summary.interaction;
  const rows = Object.keys(labels).map((m) => {
    const b = L.medians.before[m], a = L.medians.after[m], c = change(m, b, a);
    return `<tr><th scope="row">${labels[m]}</th><td class="num">${fmt[m](b)}</td><td class="num">${fmt[m](a)}</td><td class="num delta ${c.cls}">${c.text}</td></tr>`;
  }).join('');
  const perRun = (v) => lhRuns[v].map((r, i) => `<tr><th scope="row">${i + 1}</th><td class="num">${r.score}</td><td class="num">${ms(r.lcpMs)}</td><td class="num">${r.cls.toFixed(3)}</td><td class="num">${Math.round(r.tbtMs)} ms</td><td class="num">${Math.round(r.imageKiB)} KiB</td></tr>`).join('');
  const t = L.throttling;
  const ixRows = I ? [
    ['Layout shift during selection (sum of entries)', (v) => v.toFixed(3), 'shiftTotal'],
    ['Add to cart button moved', (v) => `${Math.round(v)} px`, 'addToCartMovedPx'],
    ['Main image box height change', (v) => `${Math.round(v)} px`, 'imageBoxHeightChangePx'],
  ].map(([label, f, k]) => {
    const b = I.medians.before[k], a = I.medians.after[k];
    const c = b === a ? { text: 'no change', cls: 'same' } : { text: `${f(a - b)}`.replace(/^(?!-)/, a - b > 0 ? '+' : ''), cls: Math.abs(a) < Math.abs(b) ? 'good' : 'bad' };
    return `<tr><th scope="row">${label}</th><td class="num">${f(b)}</td><td class="num">${f(a)}</td><td class="num delta ${c.cls}">${c.text}</td></tr>`;
  }).join('') : '';
  results = `
  <div class="table-wrap">
    <table>
      <caption>Lighthouse medians, ${L.runsPerVariant} runs per variant. Lab measurement on a synthetic fixture.</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  ${I ? `<h3 id="interaction">While choosing a variation</h3>
  <p>Lighthouse only loads the page; it never taps anything. This second measurement taps the size and color selects and records every layout-shift entry Chrome reports in the next two seconds, including the ones Core Web Vitals CLS leaves out because they follow an input. It is what the shopper sees move.</p>
  <div class="table-wrap">
    <table>
      <caption>Interaction medians, ${I.runsPerVariant} runs per variant (selection: size ${esc(I.selection.size.toUpperCase())}, color ${esc(I.selection.color)}). Lab measurement on a synthetic fixture.</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
      <tbody>${ixRows}</tbody>
    </table>
  </div>` : ''}
  <h3 id="conditions">Conditions</h3>
  <dl class="conditions">
    <div><dt>Tool</dt><dd>${esc(L.tool)}, Lighthouse ${esc(summary.environment.lighthouseVersion)}</dd></div>
    <div><dt>Runs</dt><dd class="num">${L.runsPerVariant} per variant (Lighthouse), ${I ? I.runsPerVariant : 0} per variant (interaction)</dd></div>
    <div><dt>Viewport</dt><dd class="num">${L.viewport.width} × ${L.viewport.height} CSS px at ${L.viewport.deviceScaleFactor}x, ${esc(L.formFactor)} emulation</dd></div>
    <div><dt>Throttling</dt><dd class="num">${esc(L.throttlingMethod)}: ${t.rttMs} ms RTT, ${t.throughputKbps} kbps, CPU ${t.cpuSlowdownMultiplier}x slowdown</dd></div>
    <div><dt>Environment</dt><dd>${esc(summary.environment.runner)}; WordPress and MariaDB in Docker Compose on the same runner; Chrome ${esc((summary.environment.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '')}; benchmark index median ${Math.round(summary.environment.benchmarkIndexMedian)}</dd></div>
    <div><dt>Stack</dt><dd><code>${summary.environment.stack.map(esc).join('<br>')}</code></dd></div>
    <div><dt>Evidence</dt><dd>${summary.environment.ciRun ? `<a href="${esc(summary.environment.ciRun)}">CI run</a> · ` : ''}<a href="assets/summary.json">summary.json</a> · <a href="assets/lighthouse-runs.json">every Lighthouse run</a> · <a href="assets/interaction-runs.json">every interaction run</a> · <a href="assets/lighthouserc.json">lighthouserc.json</a></dd></div>
  </dl>
  <details>
    <summary>Every Lighthouse run</summary>
    ${['before', 'after'].map((v) => `<div class="table-wrap"><table class="runs"><caption>${v === 'before' ? 'Before' : 'After'}: each run</caption>
      <thead><tr><th scope="col">Run</th><th scope="col">Score</th><th scope="col">LCP</th><th scope="col">CLS</th><th scope="col">TBT</th><th scope="col">Images</th></tr></thead>
      <tbody>${perRun(v)}</tbody></table></div>`).join('')}
  </details>`;
}

const M = summary?.lighthouse.medians;
const IX = summary?.interaction?.medians;
const shot = (v) => existsSync(`${R}/shots/${v}-after-selection.jpg`);
const alt = (v) => IX
  ? `${v === 'before' ? 'Before' : 'After'}: synthetic product page on a 412 px wide phone after choosing size M and color Teal. A dashed outline marks where Add to cart sat before the choice; the button now sits ${Math.round(IX[v].addToCartMovedPx)} px ${IX[v].addToCartMovedPx >= 0 ? 'below' : 'above'} it.`
  : '';

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Keeping a mobile variable product still: a WooCommerce case study</title>
<meta name="description" content="A measured change to one mobile WooCommerce variable-product workflow, with Lighthouse CI medians, interaction measurements and the mu-plugin that made the change. Synthetic fixture, lab data.">
<link rel="preload" href="fonts/ibm-plex-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <div class="wrap">
    <p class="badges"><span class="badge">Synthetic fixture</span> <span class="badge">Lab measurement</span></p>
    <h1>Keeping a mobile variable product still</h1>
    <p class="lede">A WooCommerce product page with sizes, colors and mixed-ratio photos, measured before and after a ${plugin.trimEnd().split('\n').length}-line mu-plugin that reserves space and right-sizes images. Same store, same URL, same runner; one option flips the change on.</p>
    ${M ? `<p class="verdict">${IX ? `Add to cart moved <strong class="num">${Math.round(IX.before.addToCartMovedPx)} px</strong> when a variation was chosen before the change and <strong class="num">${Math.round(IX.after.addToCartMovedPx)} px</strong> after. ` : ''}Lighthouse median CLS went from <strong class="num">${M.before.cls.toFixed(3)}</strong> to <strong class="num">${M.after.cls.toFixed(3)}</strong>, LCP from <strong class="num">${ms(M.before.lcpMs)}</strong> to <strong class="num">${ms(M.after.lcpMs)}</strong>, image transfer from <strong class="num">${Math.round(M.before.imageKiB)} KiB</strong> to <strong class="num">${Math.round(M.after.imageKiB)} KiB</strong>.</p>` : ''}
    <nav aria-label="On this page"><ul>
      <li><a href="#comparison">Comparison</a></li><li><a href="#results">Results</a></li><li><a href="#change">The change</a></li><li><a href="#tests">Tests</a></li><li><a href="#limits">Limits</a></li>
    </ul></nav>
  </div>
</header>
<main id="main">
  <section id="comparison" class="wrap wide" aria-labelledby="comparison-h">
    <h2 id="comparison-h">After choosing a variation</h2>
    <p class="measure">Both captures come from the last interaction run of each variant: same phone emulation, same taps (size M, then Teal). The dashed outline is drawn by the measurement script where Add to cart sat before the first tap.</p>
    ${shot('before') && shot('after') ? `
    <fieldset class="switch">
      <legend>Show</legend>
      <label><input type="radio" name="view" value="both" checked> Side by side</label>
      <label><input type="radio" name="view" value="before"> Before only</label>
      <label><input type="radio" name="view" value="after"> After only</label>
    </fieldset>
    <div class="compare">
      ${['before', 'after'].map((v) => `<figure class="shot shot-${v}">
        <img src="assets/${v}-after-selection.jpg" width="721" height="2625" alt="${esc(alt(v))}" loading="lazy" decoding="async">
        <figcaption><strong>${v === 'before' ? 'Before' : 'After'}</strong>${IX ? ` <span class="num">Add to cart moved ${Math.round(IX[v].addToCartMovedPx)} px · layout shift ${IX[v].shiftTotal.toFixed(3)}</span>` : ''}</figcaption>
      </figure>`).join('')}
    </div>` : `<div class="empty" role="status"><p>Screenshots are not committed yet. They come from the <code>benchmark-evidence</code> CI artifact.</p></div>`}
  </section>

  <section id="results" class="wrap wide" aria-labelledby="results-h">
    <h2 id="results-h">Results</h2>
    <p class="measure">Medians of interleaved runs: each round measures before and after back to back and flips the order every round, so runner drift lands on both. Every run is listed below and committed as JSON.</p>
    ${results}
  </section>

  <section id="change" class="wrap" aria-labelledby="change-h">
    <h2 id="change-h">The change</h2>
    <p>The baseline is stock WooCommerce with the Storefront theme. The catalog photos are square, the variation photos are 4:5 portrait, which is common when a shop shoots colorways on a model. Three things move or waste bytes on a phone:</p>
    <ul>
      <li>Choosing a color swaps the main image for a taller one, so the gallery grows and pushes the form down.</li>
      <li>The price block slides open under the selects and pushes Add to cart down again.</li>
      <li>The zoom script preloads the full-size original on every device, though a phone never hover-zooms.</li>
    </ul>
    <p>The mu-plugin is off unless <code>wcpcs_optimize</code> is <code>1</code>. When on, it fixes the image box at the product's tallest image ratio, keeps a slot for the price block and the thumbnail row, gives images a <code>sizes</code> value that matches the real layout, fetches the main image first, and skips zoom on touch or narrow screens.</p>
    ${codeBlock('Image box at the tallest ratio', excerpt('function wcpcs_tallest_ratio', 'return round'))}
    ${codeBlock('Reserved space', excerpt("$g      = 'body.single-product", "</style>"))}
    ${codeBlock('No full-size zoom download on phones', excerpt("'wc-single-product',", "'before'"))}
  </section>

  <section id="tests" class="wrap" aria-labelledby="tests-h">
    <h2 id="tests-h">Tests</h2>
    <p>Playwright runs against the live lab in both modes, so the plugin has to keep the purchase path working, not just the numbers.</p>
    <ul>
      <li><strong>Keyboard:</strong> Tab to Size, type M, Tab to Color, type T, then Enter on Add to cart. Asserts the variation id, the $34.00 price, the Teal image and the cart notice.</li>
      <li><strong>Touch:</strong> tap Size and Color on a 412 px touch viewport, choose L and Rust, tap Add to cart. Asserts id, $36.00 and the Rust image; in after mode it also asserts 44 px touch targets.</li>
      <li><strong>Clear:</strong> after a choice, Clear hides the price and disables Add to cart again, so the reserved slot never shows a stale price.</li>
      <li><strong>Equal conditions:</strong> the summary step refuses to write results if any run differs in Lighthouse version, emulation, throttling, user agent or URL, or if the run counts differ.</li>
    </ul>
  </section>

  <section id="limits" class="wrap" aria-labelledby="limits-h">
    <h2 id="limits-h">Limits</h2>
    <ul>
      <li>Lab data on a synthetic catalog in a CI container, not field data from real shoppers.</li>
      <li>Simulated throttling estimates timings from an unthrottled load; treat small millisecond differences as noise.</li>
${clsLimit}
      <li>The thumbnail-row reservation is tuned to Storefront's four-column gallery. Other themes need their own numbers.</li>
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
console.log(`built dist/index.html (${summary ? 'with results' : 'empty state'})`);
