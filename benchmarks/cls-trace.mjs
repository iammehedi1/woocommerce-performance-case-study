// Load-time layout-shift attribution. Lighthouse reports which element shifted
// and by how much; this script records *why*: for every layout-shift entry it
// keeps the moved nodes with their previous and current rects, plus a timeline
// of the events that can cause a shift (image loads, FlexSlider building its
// viewport, the thumbnail row being inserted, web fonts, DOMContentLoaded).
// Same viewport as the Lighthouse runs, no throttling, which is how Lighthouse's
// simulate mode collects the page before it models timings.
// Usage: node benchmarks/cls-trace.mjs [loads-per-variant]
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const LOADS = Number(process.argv[2] || process.env.TRACE_RUNS || 5);
const seeded = JSON.parse(readFileSync('.tmp/seeded.json', 'utf8'));
const setVariant = (v) => execFileSync('bash', ['scripts/set-variant.sh', v], { stdio: 'inherit' });

// Runs in the page before any store script. Keeps everything on window.__trace.
function instrument() {
  const T = (window.__trace = { shifts: [], events: [] });
  const path = (n) => {
    if (!n || n.nodeType !== 1) return n ? n.nodeName : null;
    const parts = [];
    for (let el = n; el && el.nodeType === 1 && parts.length < 4; el = el.parentElement) {
      let s = el.localName;
      if (el.id) { s += '#' + el.id; parts.unshift(s); break; }
      const cls = [...el.classList].filter((c) => !/^(wp-container|is-layout|wp-elements)-/.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  const rect = (r) => r && [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  const ev = (type, detail) => T.events.push({ t: +performance.now().toFixed(1), type, detail });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      T.shifts.push({
        t: +e.startTime.toFixed(1), value: +e.value.toFixed(5), hadRecentInput: e.hadRecentInput,
        sources: (e.sources || []).map((s) => ({ node: path(s.node), prev: rect(s.previousRect), curr: rect(s.currentRect) })),
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) ev('lcp', { node: path(e.element), size: e.size, url: e.url ? e.url.split('/').pop() : null });
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  document.addEventListener('DOMContentLoaded', () => ev('DOMContentLoaded'));
  addEventListener('load', () => ev('load'));
  document.fonts?.addEventListener?.('loadingdone', (e) => ev('font', e.fontfaces.map((f) => f.family).join(', ')));
  // Image loads in capture phase (load does not bubble).
  document.addEventListener('load', (e) => {
    if (e.target.localName === 'img') ev('img', { file: (e.target.currentSrc || e.target.src).split('/').pop(), node: path(e.target) });
  }, true);
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('.flex-viewport')) ev('flexslider:viewport');
        if (n.matches('ol.flex-control-nav')) ev('flexslider:thumbnails', { items: n.children.length });
      }
      if (m.type === 'attributes' && m.target.matches?.('.woocommerce-product-gallery') && m.attributeName === 'style') {
        ev('gallery:style', m.target.getAttribute('style'));
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
}

const browser = await chromium.launch();
async function load(variant) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });
  await ctx.addInitScript(instrument);
  const page = await ctx.newPage();
  await page.goto(seeded.product_url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500); // FlexSlider init + smoothHeight animation settle
  const trace = await page.evaluate(() => {
    const box = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [Math.round(r.y + scrollY), Math.round(r.height)] : null; };
    return {
      ...window.__trace,
      theme: document.body.className.match(/\b(wp-theme-[\w-]+|theme-[\w-]+)\b/g),
      final: {
        gallery: box('.woocommerce-product-gallery'), viewport: box('.flex-viewport'),
        thumbs: box('ol.flex-control-nav'), addToCart: box('.single_add_to_cart_button'), summary: box('.summary, .wp-block-column:nth-child(2)'),
      },
    };
  });
  await ctx.close();
  // No input happens during these loads, yet Chrome flags every entry hadRecentInput in this
  // Playwright setup (cause not established). Sum them all: the totals match Lighthouse's CLS.
  const cls = trace.shifts.reduce((a, s) => a + s.value, 0);
  return { variant, cls: +cls.toFixed(4), ...trace };
}

const loads = [];
for (let i = 1; i <= LOADS; i++) {
  for (const variant of i % 2 ? ['before', 'after'] : ['after', 'before']) {
    setVariant(variant);
    const r = await load(variant);
    loads.push({ run: i, ...r });
    console.log(`trace ${i} ${variant}: CLS ${r.cls} from ${r.shifts.length} entries`);
    for (const s of r.shifts) console.log(`  t=${s.t} ${s.value} ${s.sources.map((x) => `${x.node} ${x.prev}->${x.curr}`).join(' | ')}`);
  }
}
setVariant('before');
await browser.close();
writeFileSync('.tmp/cls-trace.json', JSON.stringify({
  method: 'Playwright Chromium, 412x823 @1.75x, isMobile+hasTouch, no CPU or network throttling (as Lighthouse simulate collects), layout-shift + LCP observers and a DOM/event timeline registered before any page script; 2.5 s settle after networkidle',
  loads,
}, null, 2) + '\n');
