// Checks the built or published case study: assets load, no horizontal scroll, the
// skip link comes first, the theme switch and the before/after switch work by keyboard
// with a visible focus ring, and image text alternatives carry the numbers.
// Usage: node scripts/verify-site.mjs <url> [screenshot-dir]
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const url = process.argv[2];
const out = process.argv[3];
if (!url) throw new Error('usage: node scripts/verify-site.mjs <url> [screenshot-dir]');
const browser = await chromium.launch();

const visiblePanels = (page) => page.$$eval('.theme-panel', (els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.dataset.theme));
const focusRing = (page) => page.evaluate(() => {
  const el = document.activeElement.closest('label') || document.activeElement;
  const s = getComputedStyle(el);
  return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
});
async function tabUntil(page, test, max = 80) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(test)) return;
  }
  throw new Error('target not reachable by Tab');
}

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  const failed = [];
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => failed.push(`pageerror ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  const themes = await page.$$eval('input[name="theme"]', (els) => els.map((e) => e.value));
  assert.ok(themes.length >= 1, `${name}: no theme switch`);

  // Every theme panel: lazy images requested and decoded, no overflow.
  for (const theme of themes) {
    await page.check(`input[name="theme"][value="${theme}"]`);
    assert.deepEqual(await visiblePanels(page), [theme], `${name}: only ${theme} panel visible`);
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } scrollTo(0, 0); });
    await page.waitForLoadState('networkidle');
    const broken = await page.$$eval('.theme-panel img', (imgs) => imgs.filter((i) => i.offsetParent && (!i.complete || i.naturalWidth === 0)).map((i) => i.src));
    assert.deepEqual(broken, [], `${name}/${theme}: broken images`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `${name}/${theme}: horizontal overflow ${overflow}px`);
  }
  assert.deepEqual(failed, [], `${name}: failed requests or script errors`);
  await page.check(`input[name="theme"][value="${themes[0]}"]`);

  // Keyboard: skip link first, then the theme switch, operated with arrow keys.
  await page.goto(url, { waitUntil: 'networkidle' }); // fresh focus start for the keyboard path
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'skip', `${name}: skip link first`);
  await tabUntil(page, () => document.activeElement?.name === 'theme');
  assert.ok(await focusRing(page), `${name}: no visible focus on theme switch`);
  if (themes.length > 1) {
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await visiblePanels(page), [themes[1]], `${name}: arrow key switches theme`);
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual(await visiblePanels(page), [themes[0]]);
  }

  // Before/after screenshots inside the visible panel.
  const view = `view-${themes[0]}`;
  if (await page.$(`input[name="${view}"]`)) {
    // Native radios are in the tab order; focus the group directly after the keyboard checks above.
    await page.focus(`input[name="${view}"]:checked`);
    assert.ok(await focusRing(page), `${name}: no visible focus on before/after switch`);
    const shots = () => page.$$eval(`.t-${themes[0]} .shot`, (els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.className.match(/shot-(\w+)/)[1]));
    assert.deepEqual(await shots(), ['before', 'after']);
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await shots(), ['before'], `${name}: arrow key to Before only`);
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await shots(), ['after'], `${name}: arrow key to After only`);
    await page.keyboard.press('ArrowRight');
    const alts = await page.$$eval('.shot img', (imgs) => imgs.map((i) => i.alt));
    assert.ok(alts.every((a) => /\d+ px/.test(a)), `${name}: alt text lacks numbers`);
  }

  // Scrollable regions are keyboard-reachable and named.
  const unnamed = await page.$$eval('[tabindex="0"]', (els) => els.filter((e) => !e.getAttribute('aria-label')).length);
  assert.equal(unnamed, 0, `${name}: focusable scroll regions without a name`);
  if (out) await page.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
  console.log(`${name}: ok (${themes.join(', ')}: assets, no overflow, skip link, theme + view switches by keyboard with focus ring, alt text)`);
  await page.close();
}
await browser.close();
