// The mailing list in the browser: the sign-up form on Services (hidden while the list is off), its ticks and messages, and the
// /mailing-list page that the confirm and manage links open. /api/mailing is faked (the test server has no Functions).
import { test, expect } from '@playwright/test';

const LISTS = [
  { id: 'services', label: 'NuRenaissance Media', what: 'x' }, { id: 'luoh', label: 'luoh', what: 'x' },
  { id: 'directory', label: 'NuDirectory', what: 'x' }, { id: 'soul', label: 'Nicólas Soul', what: 'x' },
];

test('Services: the form is hidden while the list is off', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/mailing', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, on: false, lists: LISTS }) }));
  await page.goto('/services/');
  await page.waitForTimeout(500);
  await expect(page.locator('#updates')).toBeHidden();
});

test('Services: sign up with the ticks; the answer and the errors show', async ({ page }) => {
  const posts: any[] = [];
  await page.route('**/api/mailing', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, on: true, lists: LISTS }) });
    posts.push(r.request().postDataJSON());
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, sent: true }) });
  });
  await page.goto('/services/');
  const box = page.locator('#updates');
  await box.scrollIntoViewIfNeeded();
  await expect(box).toBeVisible();
  await expect(box.getByRole('heading', { name: 'Join the NuCommunity' })).toBeVisible();
  await expect(box.locator('#ml-email')).toBeHidden();   // the form opens from the button
  await box.getByRole('button', { name: 'Join the NuCommunity' }).click();
  await expect(box.locator('#ml-email')).toBeFocused();
  await expect(box.locator('[data-ml-open]')).toBeHidden();
  await expect(box.locator('input[value=services]')).toBeChecked();
  for (const id of ['luoh', 'directory', 'soul']) await expect(box.locator(`input[value=${id}]`)).not.toBeChecked();
  await box.locator('#ml-email').fill('not-an-email');
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('check your e-mail');
  await box.locator('#ml-email').fill('fan@example.com');
  await box.locator('input[value=services]').uncheck();
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('Tick at least one');
  await box.getByText('luoh', { exact: true }).click();
  await box.getByText('Nicólas Soul', { exact: true }).click();
  await box.locator('#ml-name').fill('Ada');
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('we sent a confirmation e-mail to fan@example.com');
  expect(posts).toEqual([{ action: 'signup', email: 'fan@example.com', name: 'Ada', lists: ['luoh', 'soul'], website: '' }]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('/mailing-list: the confirm link adds you, then you can change or stop', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const posts: any[] = [];
  await page.route('**/api/mailing', async (r) => {
    const b = r.request().postDataJSON(); posts.push(b);
    const reply = (o: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (b.action === 'confirm') return reply({ ok: true, email: 'fan@example.com', lists: ['services', 'soul'], manage: 'https://www.nrnszn.com/mailing-list?a=prefs&e=fan%40example.com&t=TOKEN' });
    if (b.action === 'set') return reply({ ok: true, email: 'fan@example.com', lists: b.lists });
    return reply({ ok: false, message: 'This link is not valid.' });
  });
  await page.goto('/mailing-list/?a=confirm&e=fan%40example.com&l=services.soul&x=9999999999&t=SIG');
  await expect(page.locator('#mlp-msg')).toContainText('You are on the list');
  await expect(page.locator('#mlp-email')).toHaveText('fan@example.com');
  await expect(page.locator('input[value=soul]')).toBeChecked();
  await expect(page.locator('input[value=luoh]')).not.toBeChecked();
  expect(page.url()).toContain('a=prefs');
  expect(posts[0]).toEqual({ action: 'confirm', e: 'fan@example.com', l: 'services.soul', n: '', x: '9999999999', t: 'SIG' });
  await page.locator('input[value=luoh]').check();
  await page.getByRole('button', { name: 'Save my choices' }).click();
  await expect(page.locator('#mlp-msg')).toContainText('Saved');
  expect(posts[1]).toEqual({ action: 'set', e: 'fan@example.com', t: 'TOKEN', lists: ['services', 'luoh', 'soul'] });
  await page.getByRole('button', { name: 'Stop all e-mails' }).click();
  await expect(page.locator('#mlp-msg')).toContainText('You will not get any more e-mails');
  await expect(page.locator('input[name=lists]:checked')).toHaveCount(0);
});

test('/mailing-list: no link points to the sign-up form; a bad link says so', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/mailing', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, message: 'This link is not valid.' }) }));
  await page.goto('/mailing-list/');
  await expect(page.locator('#mlp-none a')).toHaveAttribute('href', '/services#updates');
  await page.goto('/mailing-list/?a=prefs&e=x%40y.co&t=bad');
  await expect(page.locator('#mlp-msg')).toHaveText('This link is not valid.');
  await expect(page.locator('#mlp-form')).toBeHidden();
});
