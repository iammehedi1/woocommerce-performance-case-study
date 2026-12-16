// Hand-written narrative for the case study. The sentences are mine; every number in
// them is read from the committed results passed in, so the text cannot drift from the data.
import { esc, fmt, formatP, ms } from './lib.mjs';

const REPO = 'https://github.com/iammehedi1/woocommerce-performance-case-study';
const num = (s) => `<strong class="num">${esc(s)}</strong>`;
const median = (v) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Height of the gallery's slide viewport at rest, median over traced loads.
const viewportHeight = (t, v) => median((t.trace?.loads || []).filter((l) => l.variant === v && l.final?.viewport).map((l) => l.final.viewport[1]));

function clsSentence(t) {
  const M = t.summary.lighthouse.medians, T = t.summary.lighthouse.tests.cls;
  const good = M.after.cls <= 0.1;
  return `On ${esc(t.name)}, median load CLS went from ${num(fmt.cls(M.before.cls))} to ${num(fmt.cls(M.after.cls))} (<em>p</em> ${formatP(T.p)})${good ? ', inside the 0.1 &ldquo;good&rdquo; threshold' : ', still above the 0.1 &ldquo;good&rdquo; threshold'}.`;
}

export function writeFindings(themes) {
  if (!themes.length) return {};
  const out = {};

  out.verdict = `<p>${themes.map((t) => {
    const I = t.summary.interaction?.medians;
    return `${clsSentence(t)}${I ? ` Add to cart moved ${num(`${Math.round(I.before.addToCartMovedPx)} px`)} when a variation was chosen before the change and ${num(`${Math.round(I.after.addToCartMovedPx)} px`)} after.` : ''}`;
  }).join(' ')}</p>`;

  out.revision = `<ul>
    <li><strong>Correction.</strong> The first version of this page said Storefront, but its numbers came from Ipsum, the block theme WordPress ships as its default. <code>wp theme install storefront</code> exited 0 without installing anything and nothing checked the active theme. The lab now pins WordPress, WP-CLI, WooCommerce and Storefront, installs Storefront from its zip, and fails if the requested theme is not the active one. Both themes are measured. The round-1 files are kept in <a href="${REPO}/tree/main/benchmarks/results/archive/2026-12-09-round1">benchmarks/results/archive</a>.</li>
    <li><strong>The remaining load shift is traced${themes.every((t) => t.summary.lighthouse.medians.after.cls <= 0.1) ? ' and fixed' : ', and only partly fixed'}.</strong> Most of it came from FlexSlider's first 100 ms, not from images or fonts; the plugin now sizes and floats the slides before that window, and keeps the thumbnail-row reservation until FlexSlider inserts the row. ${themes.map((t) => `${esc(t.name)}: ${fmt.cls(t.summary.lighthouse.medians.before.cls)} → ${fmt.cls(t.summary.lighthouse.medians.after.cls)}`).join('; ')}. ${themes.some((t) => t.summary.lighthouse.medians.after.cls > 0.1) ? 'The measured residual is the thumbnail row FlexSlider inserts under the image: it still registers as a shift, so load CLS stays just above 0.1. Details per theme below.' : 'Details per theme below.'}</li>
    <li><strong>Statistics instead of medians alone.</strong> ${themes.map((t) => `${t.summary.lighthouse.runsPerVariant}`).filter((v, i, a) => a.indexOf(v) === i).join('/')} interleaved Lighthouse runs per variant, bootstrap 95% intervals, Mann-Whitney <em>p</em>, every run plotted, observed (unthrottled) metrics next to simulated ones, and Lighthouse's own filmstrips.</li>
  </ul>`;

  for (const t of themes) {
    const A = t.summary.clsTrace?.attribution;
    const lines = [];
    const C = t.summary.clsTrace, M = t.summary.lighthouse.medians;
    const agree = C && ['before', 'after'].every((v) => Math.abs(C.medianCls[v] - M[v].cls) < 0.0005);
    lines.push(`<p>${clsSentence(t)} The traced loads below register a <code>layout-shift</code> observer before any page script and log what happened around each entry.${C ? ` Their median CLS (${fmt.cls(C.medianCls.before)} before, ${fmt.cls(C.medianCls.after)} after) ${agree ? 'matches' : 'differs from'} Lighthouse's.` : ''}</p>`);
    lines.push(`<p>The shift is not an image without dimensions or a web font. When FlexSlider builds the gallery it sets the slide container to <code>(slides × 200)%</code> wide and only sizes and floats each slide in a <code>setTimeout(…, 100)</code> on init (<code>jquery.flexslider.js</code>, <code>setup()</code>). For those 100 ms the slides stack vertically instead of sitting side by side, so the gallery is as tall as every image. The content under it drops out of the viewport and comes back, and Chrome scores both moves. A second, smaller part is the thumbnail row: the space reserved for it before the slider exists has to match the theme's real row.</p>`);
    lines.push(`<p>The fix makes the gallery an inline-size container and gives each slide <code>width: 100cqi</code> and <code>float: left</code> up front, the layout FlexSlider sets inline 100 ms later, and reserves the thumbnail row with theme-specific geometry (Storefront's, or <code>woocommerce.css</code>'s for block themes) until FlexSlider inserts <code>.flex-control-thumbs</code>.${A ? ` In the traced loads after the change, ${A.after.length ? `the largest remaining source is <code>${esc(A.after[0].node.split(' > ').slice(-1)[0])}</code> at ${A.after[0].total.toFixed(4)} per load` : 'no layout shift was recorded at all'}.` : ''}</p>`);
    out[`cls_${t.id}`] = lines.join('');
  }

  const limits = [];
  limits.push('<li>The thumbnail-row reservation knows two geometries: Storefront&rsquo;s and the one in <code>woocommerce.css</code> that block themes use. Other themes can pass their own through the <code>wcpcs_thumbnail_row</code> filter. Storefront&rsquo;s full-width template is not covered.</li>');
  for (const t of themes) {
    const hb = viewportHeight(t, 'before'), ha = viewportHeight(t, 'after');
    if (hb && ha && ha > hb + 4) limits.push(`<li>On ${esc(t.name)} the fixed image box is ${num(`${Math.round(ha - hb)} px`)} taller at load (${Math.round(hb)} → ${Math.round(ha)} px), because it holds the tallest variation photo from the start. Add to cart starts lower and then never moves; that is the trade.</li>`);
    const L = t.summary.lighthouse, T = L.tests.lcpMs;
    if (T && (T.p >= 0.05 || Math.abs(T.diff) < 0.05 * L.medians.before.lcpMs)) limits.push(`<li>On ${esc(t.name)} simulated LCP barely moves (${num(ms(L.medians.before.lcpMs))} → ${num(ms(L.medians.after.lcpMs))}); the main image was not the bottleneck there.</li>`);
  }
  out.limits = limits.join('\n      ');
  return out;
}
