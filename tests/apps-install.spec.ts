// The Apps page: every card opens its app. The "Add to Home Screen" buttons were removed (Dec 19, 2026, Nick).
import { test, expect } from '@playwright/test';

test('four app cards that open their apps; no card for this site, no Add to Home Screen button', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390' && info.project.name !== 'desktop-1280', 'one phone and one desktop size');
  await page.goto('/apps/');
  await expect(page.locator('.app')).toHaveCount(4);
  await expect(page.locator('.app-open', { hasText: 'Open Certified' })).toHaveAttribute('href', '/play');
  await expect(page.locator('.app-open', { hasText: 'Open The Artist Bible' })).toHaveAttribute('href', 'https://bible.nrnszn.com');
  await expect(page.locator('.app-open', { hasText: 'Open NuRenaissance' })).toHaveCount(0);   // no card for this website itself (Dec 19, 2026)
  await expect(page.locator('.apps').getByText('Add to Home Screen')).toHaveCount(0);   // the logo's About window keeps the site's own
  await expect(page.locator('dialog#a2hs')).toHaveCount(0);
});
