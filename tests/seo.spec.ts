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

test('every page in the sitemap names itself as its canonical address (Search Console, Dec 6, 2026)', () => {
  // Google reports "Alternate page with proper canonical tag" when a sitemap address and the page's canonical differ (e.g. a missing trailing slash).
  const locs = [...readFileSync('dist/sitemap-0.xml', 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs.length).toBeGreaterThan(5);
  for (const loc of locs) {
    const path = new URL(loc).pathname;
    const html = readFileSync(`dist${path}${path.endsWith('/') ? '' : '/'}index.html`, 'utf8');
    expect(/<link rel="canonical" href="([^"]+)"/.exec(html)?.[1], loc).toBe(loc);
  }
});

test('shared links show the new bio line on every page (Dec 20, 2026)', async ({ page }) => {
  const line = 'Creative studio and media-tech company for artists and brands. Video, photo, web & apps.';
  for (const path of ['/', '/services/', '/about/']) {
    await page.goto(path);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', line);
    await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute('content', line);
  }
});
