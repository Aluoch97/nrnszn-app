import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('Home tells search engines who the business is and where', async ({ page }) => {
  await page.goto('/');
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(data['@type']).toBe('ProfessionalService');
  expect(data.address).toMatchObject({ addressLocality: 'Nashville', addressRegion: 'TN' });
  expect(data.address.streetAddress).toBeUndefined();
});

test('Services names the city', async ({ page }) => {
  await page.goto('/services/');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Nashville, TN/);
  await expect(page.locator('main')).toContainText('based in Nashville, TN');
});

test('old artist and sitemap addresses redirect', () => {
  const rules = readFileSync('public/_redirects', 'utf8');
  for (const from of ['/soulnicolas', '/nicolassoul']) expect(rules).toContain(`${from}  https://soulnicolas.com/  301`);
  expect(rules).toContain('/sitemap.xml  /sitemap-index.xml  301');
});
