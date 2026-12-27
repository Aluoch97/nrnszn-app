// /website-guide: the client guide for custom websites. One checklist at a time (artist first, #business opens the business one),
// the prices match the Services calculator, and the custom-site option on Services links here.
import { test, expect } from '@playwright/test';

test('artist checklist first; the switch shows the business one; #business opens it directly', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.goto('/website-guide/');
  await expect(page.locator('#wg-artist')).toBeVisible(); await expect(page.locator('#wg-business')).toBeHidden();
  await expect(page.locator('#wg-artist a[href="https://soulnicolas.com/"]')).toBeVisible();
  await page.getByRole('button', { name: "I'm a business" }).click();
  await expect(page.locator('#wg-business')).toBeVisible(); await expect(page.locator('#wg-artist')).toBeHidden();
  await expect(page.getByRole('button', { name: "I'm a business" })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/website-guide/#business');
  await expect(page.locator('#wg-business')).toBeVisible();
  await expect(page.locator('main')).toContainText('$350 for the first page, $150 for each page after that');
  await expect(page.locator('main')).toContainText('$75 a month');
});

test('the custom-site option on Services links to the guide', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const svc = { id: 'web', name: 'Web design & apps', icon: 'code', tag: '', description: '', clicks: 1, hourlyRate: 0, facilityHourlyRate: 0, minHours: 1, pageRate: 150, deposit: 50, depositCredited: true, musicVideoDeposit: 0, tiers: [], startingPrice: 300, mostBooked: false, pricingModel: 'per_page' };
  const FEED = { source: 'sheet', bundles: [], services: [svc] };
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.goto('/services/');
  await page.locator('.nrn-card[data-id="web"]').click();
  await expect(page.locator('.nrn-card[data-id="web"] a[href="/website-guide"]')).toBeVisible();
  await page.locator('[data-field="siteKind"][data-value="wix"]').click();
  await expect(page.locator('.nrn-card[data-id="web"] a[href="/website-guide"]')).toHaveCount(0);
});

test('the three checklist PDFs (artist, personality, business) are linked and served', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.goto('/website-guide/');
  for (const kind of ['artist', 'personality', 'business']) {
    const href = `/downloads/nurenaissance-${kind}-website-checklist.pdf`;
    const link = page.locator(`#wg-downloads a[data-dl="${kind}"]`);
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', href);
    const res = await request.get(href);
    expect(res.status()).toBe(200);
    expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
  }
});
