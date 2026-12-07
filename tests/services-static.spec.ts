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

test('the footer is only the social icons, About, Support and the copyright; Ask a question is in the logo window', async ({ page }) => {
  await page.goto('/events/');
  expect(await page.locator('.foot .links a').allTextContents()).toEqual(['About', 'Support']);
  await expect(page.locator('.foot .socials a').first()).toBeVisible();
  await expect(page.locator('.foot .copy')).toContainText(/© \d{4} NuRenaissance Media/);
  expect(await page.locator('.foot a').evaluateAll((els) => els.filter((e) => !e.closest('.socials')).length)).toBe(2);
  await expect(page.locator('.foot')).not.toContainText('@gmail.com');
  await expect(page.locator('#about-app a', { hasText: 'Ask a question' })).toHaveAttribute('href', /^mailto:support@nrnszn\.com/);
});

test('Home and Services offer Ask a question', async ({ page }) => {
  for (const path of ['/', '/services/']) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('link', { name: 'Ask a question' }).first()).toHaveAttribute('href', /^mailto:support@nrnszn\.com/);
  }
});
