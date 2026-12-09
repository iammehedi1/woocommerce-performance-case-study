// Checks the built or published case study: assets load, no horizontal scroll,
// keyboard reaches and operates the before/after switch, focus is visible.
// Usage: node scripts/verify-site.mjs <url> [screenshot-dir]
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const url = process.argv[2];
const out = process.argv[3];
if (!url) throw new Error('usage: node scripts/verify-site.mjs <url> [screenshot-dir]');
const browser = await chromium.launch();

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  const failed = [];
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  await page.goto(url, { waitUntil: 'networkidle' });
  // Lazy images: scroll through so every asset is requested.
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 50)); } scrollTo(0, 0); });
  await page.waitForLoadState('networkidle');
  assert.deepEqual(failed, [], `${name}: failed requests`);
  const broken = await page.$$eval('img', (imgs) => imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
  assert.deepEqual(broken, [], `${name}: broken images`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${name}: horizontal overflow ${overflow}px`);

  // Keyboard: first Tab lands on the skip link; then reach the comparison switch.
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'skip', `${name}: skip link first`);
  let steps = 0;
  while (!(await page.evaluate(() => document.activeElement?.name === 'view')) && steps++ < 40) await page.keyboard.press('Tab');
  assert.ok(steps < 40, `${name}: comparison switch not reachable by Tab`);
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement.closest('label')).outlineStyle);
  assert.notEqual(ring, 'none', `${name}: no visible focus on switch`);
  const visible = () => page.evaluate(() => ['before', 'after'].filter((v) => getComputedStyle(document.querySelector(`.shot-${v}`)).display !== 'none'));
  assert.deepEqual(await visible(), ['before', 'after']);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await visible(), ['before'], `${name}: arrow key to Before only`);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await visible(), ['after'], `${name}: arrow key to After only`);
  if (out) await page.screenshot({ path: `${out}/${name}-after-only.png`, fullPage: false });
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await visible(), ['before', 'after']);
  // Text alternative carries the numbers.
  const alts = await page.$$eval('.shot img', (imgs) => imgs.map((i) => i.alt));
  assert.ok(alts.every((a) => /\d+ px/.test(a)), `${name}: alt text lacks numbers`);
  if (out) await page.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
  console.log(`${name}: ok (assets, no overflow, skip link, switch by keyboard, alt text)`);
  await page.close();
}
await browser.close();
