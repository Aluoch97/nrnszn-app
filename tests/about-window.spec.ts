// The header logo opens the About window (version + links), like the other NuRenaissance apps (Dec 7, 2026, Nick).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';

const release = (readFileSync('CHANGELOG.md', 'utf8').match(/^## (\d+\.\d+)\b/m) || [])[1];

test('the logo opens the About window with the version and links; Esc and × close it', async ({ page }) => {
  await page.goto('/services/');
  const dlg = page.locator('#about-app');
  await expect(dlg).toBeHidden();
  await page.locator('.bar .brand').click();
  await expect(dlg).toBeVisible();
  expect(page.url()).toContain('/services');   // stayed on the page
  await expect(dlg).toContainText(`Version ${release}`);
  await expect(dlg.getByRole('link', { name: "What's new" })).toHaveCount(0);   // the version history is admin only
  await expect(dlg.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);   // Nick, Dec 7, 2026: no Home button
  expect(await dlg.locator('a[href*="whats-new"]').count()).toBe(0);
  for (const name of ['About us', 'Your account', 'Our apps', 'Pay or support']) await expect(dlg.getByRole('link', { name, exact: true })).toHaveCount(0);   // Nick, Dec 7, 2026: redundant (header button, Apps tab, footer Support)
  for (const name of ['Ask a question', 'Add to Home Screen', 'Give feedback', 'Privacy', 'Terms', 'Admin'])
    await expect(dlg.getByRole('link', { name, exact: true })).toBeVisible();
  for (const a of await dlg.locator('a, button').all()) {
    const b = await a.boundingBox(); expect(b!.height).toBeGreaterThanOrEqual(24); expect(b!.width).toBeGreaterThanOrEqual(24);
  }
  for (const t of ['Add to Home Screen', 'Give feedback']) {   // centred (Nick, Dec 8, 2026)
    const l = (await dlg.getByRole('link', { name: t, exact: true }).locator('xpath=..').boundingBox())!, r = (await dlg.getByRole('link', { name: t, exact: true }).evaluate((a) => { const n = document.createRange(); n.selectNodeContents(a); const b = n.getBoundingClientRect(); return { x: b.x, w: b.width }; }));
    expect(Math.abs((r.x + r.w / 2) - (l.x + l.width / 2))).toBeLessThan(3);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const box = await dlg.boundingBox(); const vw = page.viewportSize()!.width;
  expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
  const axe = await new AxeBuilder({ page }).include('#about-app').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await page.locator('.bar .brand').click();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toBeHidden();
  await page.locator('.bar .brand').click();
  await dlg.getByRole('link', { name: 'Give feedback', exact: true }).click();
  await expect(page).toHaveURL(/\/survey\/?$/);
});
