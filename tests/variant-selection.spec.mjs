// Variant selection on the synthetic variable product. Runs against the lab in
// both modes (WCPCS_VARIANT=before|after) to prove the mu-plugin keeps behavior.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const seeded = JSON.parse(readFileSync(process.env.SEEDED_JSON || '.tmp/seeded.json', 'utf8'));
const variantMode = process.env.WCPCS_VARIANT || 'before';
const pick = (size, color) => seeded.variations.find((v) => v.size === size && v.color === color);

async function expectSelected(page, v) {
  await expect(page.locator('input.variation_id')).toHaveValue(String(v.id));
  await expect(page.locator('.single_variation_wrap .woocommerce-variation-price')).toContainText(`$${v.price}`);
  await expect(page.locator('.woocommerce-product-gallery img.wp-post-image')).toHaveAttribute('src', new RegExp(`/${v.image.replace('.', '\\.')}$`));
  await expect(page.locator('.single_add_to_cart_button')).not.toHaveClass(/disabled/);
}

async function tabTo(page, isTarget, max = 80) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(isTarget)) return;
  }
  throw new Error('focus target not reached by Tab');
}

test('keyboard: Tab to attributes, type to choose, Enter adds the right variation', async ({ page }, info) => {
  test.skip(info.project.name !== 'keyboard-desktop');
  const v = pick('m', 'teal');
  await page.goto(seeded.product_url);
  await tabTo(page, () => document.activeElement?.id === 'pa_size');
  await page.keyboard.type('M');
  await expect(page.locator('#pa_size')).toHaveValue('m');
  await tabTo(page, () => document.activeElement?.id === 'pa_color');
  await page.keyboard.type('T');
  await expect(page.locator('#pa_color')).toHaveValue('teal');
  await expectSelected(page, v);
  await tabTo(page, () => document.activeElement?.classList.contains('single_add_to_cart_button'));
  await page.keyboard.press('Enter');
  // WooCommerce renders the success notice as a block banner (role=alert), not .woocommerce-message
  await expect(page.getByRole('alert').filter({ hasText: 'has been added to your cart' })).toContainText('Ridgeline Merino Tee');
});

test('touch: tap attributes, pick options, tap add to cart', async ({ page }, info) => {
  test.skip(info.project.name !== 'touch-mobile');
  const v = pick('l', 'rust');
  await page.goto(seeded.product_url);
  // The option list is native OS UI; tap the control, then choose the option as the picker would.
  await page.locator('#pa_size').tap();
  await page.selectOption('#pa_size', 'l');
  await page.locator('#pa_color').tap();
  await page.selectOption('#pa_color', 'rust');
  await expectSelected(page, v);

  if (variantMode === 'after') {
    for (const sel of ['#pa_size', '#pa_color', '.single_add_to_cart_button']) {
      const box = await page.locator(sel).boundingBox();
      expect(box.height, `${sel} touch target height`).toBeGreaterThanOrEqual(44);
    }
  }
  await page.locator('.single_add_to_cart_button').tap();
  // WooCommerce renders the success notice as a block banner (role=alert), not .woocommerce-message
  await expect(page.getByRole('alert').filter({ hasText: 'has been added to your cart' })).toContainText('Ridgeline Merino Tee');
});

test('touch: Clear hides the stale price and disables add to cart', async ({ page }, info) => {
  test.skip(info.project.name !== 'touch-mobile');
  await page.goto(seeded.product_url);
  await page.selectOption('#pa_size', 's');
  await page.selectOption('#pa_color', 'slate');
  await expectSelected(page, pick('s', 'slate'));
  await page.locator('.reset_variations').tap();
  await expect(page.locator('.single_variation_wrap .woocommerce-variation-price')).toBeHidden();
  await expect(page.locator('.single_add_to_cart_button')).toHaveClass(/disabled/);
});
