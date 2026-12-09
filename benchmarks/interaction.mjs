// Measures layout movement while a shopper picks a variation on mobile.
// Same emulation as the Lighthouse runs (412x823 @1.75x, touch, 4x CPU slowdown).
// Runs are interleaved before/after. Records every layout-shift entry in the
// selection window (including ones Chrome flags hadRecentInput, which CWV CLS
// excludes), Add to cart displacement, and the main image box height change.
// Usage: node benchmarks/interaction.mjs [runs]
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const RUNS = Number(process.argv[2] || process.env.IX_RUNS || 5);
const seeded = JSON.parse(readFileSync('.tmp/seeded.json', 'utf8'));
const target = seeded.variations.find((v) => v.size === 'm' && v.color === 'teal');
const shots = '.tmp/shots';
mkdirSync(shots, { recursive: true });

const setVariant = (v) => execFileSync('bash', ['scripts/set-variant.sh', v], { stdio: 'inherit' });
const browser = await chromium.launch();

async function measure(variant, capture) {
  const ctx = await browser.newContext({
    viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true,
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(seeded.product_url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const btn = page.locator('.single_add_to_cart_button');
  const img = page.locator('.woocommerce-product-gallery img.wp-post-image');
  await btn.scrollIntoViewIfNeeded();
  const box0 = await page.evaluate(() => {
    const b = document.querySelector('.single_add_to_cart_button').getBoundingClientRect();
    const i = document.querySelector('.woocommerce-product-gallery img.wp-post-image').getBoundingClientRect();
    return { btnTop: b.top + scrollY, btnLeft: b.left, btnW: b.width, btnH: b.height, imgH: i.height };
  });
  if (capture) {
    // Dashed marker where Add to cart sat before selection (drawn by this script, not part of the store).
    await page.evaluate((r) => {
      const m = document.createElement('div');
      m.style.cssText = `position:absolute;left:${r.btnLeft - 4}px;top:${r.btnTop - 4}px;width:${r.btnW + 8}px;height:${r.btnH + 8}px;border:3px dashed #d4380d;z-index:9999;pointer-events:none`;
      document.body.appendChild(m);
    }, box0);
  }
  await page.evaluate(() => {
    window.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__shifts.push({
          value: e.value, hadRecentInput: e.hadRecentInput,
          sources: (e.sources || []).map((s) => (s.node && (s.node.className || s.node.nodeName)) || '?').map(String),
        });
      }
    }).observe({ type: 'layout-shift' });
  });

  await page.locator('#pa_size').tap();
  await page.selectOption('#pa_size', target.size);
  await page.locator('#pa_color').tap();
  await page.selectOption('#pa_color', target.color);
  await page.waitForFunction((id) => document.querySelector('input.variation_id')?.value === String(id), target.id);
  await page.waitForTimeout(2000); // let slideDown (200ms), flexslider smoothHeight and image load settle

  const result = await page.evaluate(() => {
    const b = document.querySelector('.single_add_to_cart_button').getBoundingClientRect();
    const i = document.querySelector('.woocommerce-product-gallery img.wp-post-image').getBoundingClientRect();
    return { btnTop: b.top + scrollY, imgH: i.height, shifts: window.__shifts };
  });
  if (capture) {
    // Fixed clip from the top of the page through the purchase form, identical for both variants.
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${shots}/${variant}-after-selection.jpg`, type: 'jpeg', quality: 82, fullPage: true, clip: { x: 0, y: 0, width: 412, height: 1500 } });
  }
  await ctx.close();
  return {
    variant,
    shiftTotal: +result.shifts.reduce((s, e) => s + e.value, 0).toFixed(4),
    shiftEntries: result.shifts.length,
    shiftSources: [...new Set(result.shifts.flatMap((e) => e.sources))],
    addToCartMovedPx: +(result.btnTop - box0.btnTop).toFixed(1),
    imageBoxHeightChangePx: +(result.imgH - box0.imgH).toFixed(1),
  };
}

const runs = [];
for (let i = 1; i <= RUNS; i++) {
  for (const variant of i % 2 ? ['before', 'after'] : ['after', 'before']) {
    setVariant(variant);
    const r = await measure(variant, i === RUNS);
    runs.push({ run: i, ...r });
    console.log(JSON.stringify(runs.at(-1)));
  }
}
setVariant('before');
await browser.close();
writeFileSync('.tmp/interaction-runs.json', JSON.stringify({
  method: 'Playwright, Chromium, 412x823 @1.75x, isMobile+hasTouch, CPU 4x via CDP, no network throttle; tap select then choose option; 2s settle',
  selection: { size: target.size, color: target.color, variation_id: target.id },
  runs,
}, null, 2));
