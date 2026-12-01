// Names and starting prices are in the page itself, and there is a way to ask a question without picking a service.
import { test, expect } from '@playwright/test';
import { startingPrices } from '../src/data/servicePrices.js';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('Services lists every service with a starting price', async ({ page }) => {
    await page.goto('/services/');
    for (const s of startingPrices) { const row = page.locator('.nrn-static li', { hasText: s.name }); await expect(row.first()).toContainText(s.price); }
  });
});

test('if the price list cannot load, the written prices stay', async ({ page }) => {
  await page.route('**/api/feed/services**', (r) => r.abort());
  await page.route('**/script.google.com/**', (r) => r.abort());
  await page.goto('/services/');
  await expect(page.locator('.nrn-load-error')).toBeVisible();
  await expect(page.locator('.nrn-static li')).toHaveCount(startingPrices.length);
});

test('the footer offers Ask a question instead of the written address', async ({ page }) => {
  await page.goto('/events/');
  await expect(page.locator('.foot .contact a')).toHaveText('Ask a question');
  await expect(page.locator('.foot')).not.toContainText('@gmail.com');
});

test('Home and Services offer Ask a question', async ({ page }) => {
  for (const path of ['/', '/services/']) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('link', { name: 'Ask a question' }).first()).toHaveAttribute('href', /^mailto:nurrenaissance@gmail\.com/);
  }
});
