// /team: the Team login page. /api/team is faked (the test server has no Functions). Signed out -> Sign in; not on the list -> says so;
// on the list -> the guides, one guide drawn as text with steps you can tick (remembered on this device), and back to the list.
import { test, expect } from '@playwright/test';

const SOPS = [
  { slug: 'start-here', title: 'Start here: how we work', summary: 'The rules.', updated: '2026-12-06' },
  { slug: 'new-service-request', title: 'A new service request comes in', summary: 'From request to booked.', updated: '2026-12-06' },
];
const BODY = '## Rules\n\nWe reply within **2 business days**. See [the Terms](/terms) and [bad](javascript:alert(1)).\n\n- [ ] Read the request\n- [ ] Reply\n\n> Note: The client owns the accounts.\n\n<img src=x onerror=alert(1)>\n\n```\nSet up this **site**.\n<b>x</b>\n```';

async function fake(page, mode: string) {
  await page.route('**/api/team**', (route) => {
    const u = new URL(route.request().url());
    if (mode !== 'ok') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, mode, email: 'fan@example.com' }) });
    const slug = u.searchParams.get('sop');
    if (slug) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, mode, sop: { ...SOPS.find((s) => s.slug === slug), body: BODY } }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, mode, name: 'Pat Doe', email: 'pat@example.com', sops: SOPS }) });
  });
}

test('signed out: one Sign in button that comes back to /team; not on the list: says which email', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await fake(page, 'signed-out');
  await page.goto('/team/');
  await expect(page.locator('#team-signin')).toBeVisible();
  await expect(page.locator('#team-signin')).toHaveAttribute('href', '/account?return=%2Fteam');
  await page.unroute('**/api/team**'); await fake(page, 'not-on-team');
  await page.reload();
  await expect(page.locator('#team-no')).toContainText('fan@example.com');
  await expect(page.locator('#team-signin')).toBeHidden();
});

test('a team member: the guides, a guide drawn safely as text, ticks remembered, back to the list', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const dialogs: string[] = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await fake(page, 'ok');
  await page.goto('/team/');
  await expect(page.locator('#team-hi')).toHaveText(', Pat');
  await expect(page.locator('.sop-card')).toHaveCount(2);
  await page.locator('.sop-card').first().click();
  await expect(page.locator('#sop-title')).toHaveText('Start here: how we work');
  await expect(page.locator('#sop-body strong')).toHaveText('2 business days');
  await expect(page.locator('#sop-body a')).toHaveCount(1);
  await expect(page.locator('#sop-body a')).toHaveAttribute('href', '/terms');
  await expect(page.locator('#sop-body img')).toHaveCount(0);
  await expect(page.locator('#sop-body')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#sop-body .note')).toContainText('The client owns the accounts.');
  await expect(page.locator('#sop-body .pre pre')).toHaveText('Set up this **site**.\n<b>x</b>');
  await expect(page.locator('#sop-body .pre b')).toHaveCount(0);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('#sop-body .pre button').click();
  await expect(page.locator('#sop-body .pre button')).toHaveText(/Copied|Selected/);
  await page.locator('#sop-body .checks input').first().check();
  await page.reload();
  await expect(page.locator('#sop-body .checks input').first()).toBeChecked();
  await expect(page.locator('#sop-body .checks input').nth(1)).not.toBeChecked();
  await page.locator('#sop-back').click();
  await expect(page.locator('.sop-card')).toHaveCount(2);
  expect(dialogs).toEqual([]);
});

test('the logo window has a Team login link on every page', async ({ page }) => {
  await page.goto('/terms/');
  await expect(page.locator('#about-app a[href="/team"]')).toHaveText('Team login');
});
