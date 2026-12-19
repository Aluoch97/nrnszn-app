// The mailing list in the browser: the sign-up card on Home (hidden while the list is off), its ticks and messages, and the
// /mailing-list page that the confirm and manage links open. /api/mailing is faked (the test server has no Functions).
import { test, expect } from '@playwright/test';

const LISTS = [
  { id: 'services', label: 'NuRenaissance Media', what: 'x' },
  { id: 'directory', label: 'NuDirectory', what: 'x' }, { id: 'soul', label: 'Nicólas Soul', what: 'x' },
];

test('Home: the form is hidden while the list is off', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/mailing', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, on: false, lists: LISTS }) }));
  await page.goto('/');
  await page.waitForTimeout(500);
  await expect(page.locator('#updates')).toBeHidden();
});

test('Home: sign up with the ticks; the answer and the errors show', async ({ page }) => {
  const posts: any[] = [];
  await page.route('**/api/mailing', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, on: true, lists: LISTS }) });
    posts.push(r.request().postDataJSON());
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, sent: true }) });
  });
  await page.goto('/');
  const box = page.locator('#updates');
  await box.scrollIntoViewIfNeeded();
  await expect(box).toBeVisible();
  await expect(box.getByRole('heading', { name: 'Join the NuCommunity' })).toBeVisible();
  await expect(box.locator('#ml-email')).toBeHidden();   // the form opens from the button
  await box.getByRole('button', { name: 'Join the NuCommunity' }).click();
  await expect(box.locator('#ml-email')).toBeVisible();
  await expect(box.locator('#ml-email')).not.toBeFocused();   // no keyboard pop-up: on iPhones it pushed the page sideways (Dec 19, 2026, Nick)
  await expect(box.locator('[data-ml-open]')).toBeHidden();
  // the open form fits the screen: nothing past the right edge, no sideways scroll
  const fit = await page.evaluate(() => {
    const W = document.documentElement.clientWidth, card = document.querySelector('#updates')!.getBoundingClientRect();
    const over = [...document.querySelectorAll('#updates *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > card.right + 1; }).length;
    return { W, sw: document.documentElement.scrollWidth, right: card.right, over };
  });
  expect(fit.sw).toBeLessThanOrEqual(fit.W);
  expect(fit.right).toBeLessThanOrEqual(fit.W);
  expect(fit.over).toBe(0);
  await expect(box.locator('input[value=services]')).toBeChecked();
  await expect(box.locator('input[value=luoh]')).toHaveCount(0);   // the luoh tick was removed (Dec 19, 2026, Nick)
  for (const id of ['directory', 'soul']) await expect(box.locator(`input[value=${id}]`)).not.toBeChecked();
  await box.locator('#ml-email').fill('not-an-email');
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('check your e-mail');
  await box.locator('#ml-email').fill('fan@example.com');
  await box.locator('input[value=services]').uncheck();
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('Tick at least one');
  await box.getByText('NuDirectory', { exact: true }).click();
  await box.getByText('Nicólas Soul', { exact: true }).click();
  await expect(box.locator('[data-ml-nameopt]')).toHaveText('(needed for the Soul Tribe)');
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('first name');
  await expect(box.locator('#ml-name')).toBeFocused();
  await box.locator('#ml-name').fill('Ada');
  await box.getByRole('button', { name: 'Sign me up' }).click();
  await expect(box.locator('[data-ml-msg]')).toContainText('we sent a confirmation e-mail to fan@example.com');
  expect(posts).toEqual([{ action: 'signup', email: 'fan@example.com', name: 'Ada', lists: ['directory', 'soul'], website: '' }]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('/mailing-list: the confirm link adds you, then you can change or stop', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const posts: any[] = [];
  await page.route('**/api/mailing', async (r) => {
    const b = r.request().postDataJSON(); posts.push(b);
    const reply = (o: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (b.action === 'confirm') return reply({ ok: true, email: 'fan@example.com', lists: ['services', 'soul'], handed: { soul: true }, manage: 'https://www.nrnszn.com/mailing-list?a=prefs&e=fan%40example.com&t=TOKEN' });
    if (b.action === 'set') return reply({ ok: true, email: 'fan@example.com', lists: [...new Set([...b.lists, 'soul'])], soulLocked: true, handed: b.lists.includes('directory') ? { directory: false } : {} });
    return reply({ ok: false, message: 'This link is not valid.' });
  });
  await page.goto('/mailing-list/?a=confirm&e=fan%40example.com&l=services.soul&x=9999999999&t=SIG');
  await expect(page.locator('#mlp-msg')).toContainText('You are on the list');
  await expect(page.locator('#mlp-email')).toHaveText('fan@example.com');
  await expect(page.locator('input[value=soul]')).toBeChecked();
  await expect(page.locator('input[value=soul]')).toBeDisabled();   // in the Soul Tribe now: Soul Vault's own e-mails carry its unsubscribe
  await expect(page.locator('#mlp-soul-note')).toBeVisible();
  await expect(page.locator('input[value=directory]')).not.toBeChecked();
  expect(page.url()).toContain('a=prefs');
  expect(posts[0]).toEqual({ action: 'confirm', e: 'fan@example.com', l: 'services.soul', n: '', x: '9999999999', t: 'SIG' });
  await page.locator('input[value=directory]').check();
  await page.getByRole('button', { name: 'Save my choices' }).click();
  await expect(page.locator('#mlp-msg')).toContainText('Saved');
  await expect(page.locator('#mlp-msg')).toContainText('could not reach NuDirectory just now');
  expect(posts[1]).toEqual({ action: 'set', e: 'fan@example.com', t: 'TOKEN', lists: ['services', 'directory', 'soul'] });
  await page.getByRole('button', { name: 'Stop all e-mails' }).click();
  await expect(page.locator('#mlp-msg')).toContainText('Our newsletter and the Monday Roundup are stopped');
  await expect(page.locator('input[name=lists]:checked')).toHaveCount(1);
  await expect(page.locator('input[value=soul]')).toBeChecked();
});

test('/mailing-list: no link points to the sign-up form; a bad link says so', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/mailing', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, message: 'This link is not valid.' }) }));
  await page.goto('/mailing-list/');
  await expect(page.locator('#mlp-none a')).toHaveAttribute('href', '/#updates');
  await page.goto('/mailing-list/?a=prefs&e=x%40y.co&t=bad');
  await expect(page.locator('#mlp-msg')).toHaveText('This link is not valid.');
  await expect(page.locator('#mlp-form')).toBeHidden();
});
