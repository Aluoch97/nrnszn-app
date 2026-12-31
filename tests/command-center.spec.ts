// /admin/command-center: the owner scorecard. /api/command-center is faked here (the test server has no Functions); the numbers
// themselves are tested in tests/scorecard.unit.mjs. Checks: signed out / switched off / expired messages, the empty "Awaiting data"
// state, the stream log, typed numbers, targets and the note send the right requests, text stays text, no sideways scroll, axe.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const TOKEN = 'fake-session-token';
const M = (key: string, group: string, label: string, unit: string, source: string, value: number | null, status: string, extra: any = {}) =>
  ({ key, group, label, unit, source, help: 'How this is counted.', value, target: null, status, note: '', variance: null, prev: null, manual: source === 'you', ...extra });

function card(grain: string, over: any = {}) {
  const week = grain === 'week';
  return {
    ok: true, zone: 'America/Chicago', zones: { 'America/Chicago': 'Central (Nashville)', 'America/New_York': 'Eastern (Atlanta)' }, today: '2027-01-06', asOf: '2027-01-06T18:00:00Z',
    period: week ? { grain, start: '2027-01-04', end: '2027-01-11', label: 'Week of Jan 4, 2027', complete: false, future: false, elapsedDays: 3, totalDays: 7 }
      : { grain, start: '2027-01-01', end: '2027-02-01', label: 'January 2027', complete: false, future: false, elapsedDays: 6, totalDays: 31 },
    groups: [{ id: 'audience', label: 'Tribe Link & audience' }, { id: 'sales', label: 'Artist inquiries & bookings' }, { id: 'money', label: 'Money (NuRenaissance Media only)' }],
    metrics: [
      M('streams', 'audience', 'Tribe Link streams', 'count', 'log', 1, 'in_progress', { target: 1 }),
      M('yt_views', 'audience', 'YouTube views', 'count', 'you', null, 'awaiting'),
      M('qualified', 'sales', 'Qualified artist leads', 'count', 'auto', 2, 'no_target', { prev: 1 }),
      M('win_rate', 'sales', 'Win rate', 'ratio', 'calc', null, 'na', { note: 'No qualified project was won or lost in this period.' }),
      M('payments', 'money', 'Payments received', 'usd', 'auto', 5000, 'no_target'),
      ...(week ? [] : [M('earned', 'money', 'Earned revenue', 'usd', 'you', null, 'awaiting'), M('profit', 'money', 'Profit', 'usd', 'calc', null, 'awaiting', { note: 'Enter earned revenue and expenses.' })]),
    ],
    followUps: [{ id: 'p1', title: '<img src=x onerror=alert(1)> Shoot', clientName: 'Ana', stage: 'lead', stageLabel: 'Lead', nextStep: 'Call back', due: '2027-01-05', when: 'overdue' }],
    streams: [{ id: 's1', day: '2027-01-04', clips: null, title: 'Tribe Link 1' }],
    note: week ? { happened: '', priorities: ['', '', ''], updatedAt: null } : null,
    targets: { streams: 1 }, starter: week ? { streams: 1, clips: 10 } : { qualified: 40, wins: 8, win_rate: 0.2, earned: 400000 },
    bySource: [{ source: 'Tribe Link livestream', n: 2 }], storage: { site: true, accounts: true }, ...over,
  };
}

async function fake(page: Page, mode: 'ok' | 'off' | 'expired' = 'ok') {
  const posts: any[] = [], gets: string[] = [];
  await page.route('**/api/command-center**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}` || mode === 'expired') return json({ ok: false, message: 'Please sign in again.' }, 401);
    if (mode === 'off') return json({ ok: false, off: true }, 404);
    if (req.method() === 'POST') { const b = JSON.parse(req.postData() || '{}'); posts.push(b); return json(b.values && b.values.yt_views === 'abc' ? { ok: false, message: 'YouTube views: type a number.' } : { ok: true }, b.values && b.values.yt_views === 'abc' ? 400 : 200); }
    gets.push(url.search);
    return json(card(url.searchParams.get('grain') || 'week'));
  });
  return { posts, gets };
}
const signIn = (page: Page) => page.addInitScript((t) => { try { localStorage.setItem('nrn_admin', t); } catch {} }, TOKEN);

test('signed out, switched off and an expired sign-in each say what to do', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await fake(page);
  await page.goto('/admin/command-center/');
  await expect(page.locator('#cc-state')).toContainText('Sign in on the admin page first');
  await expect(page.locator('#cc-state a')).toHaveAttribute('href', '/admin/');
  await expect(page.locator('#cc-app')).toBeHidden();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await signIn(page); await page.unroute('**/api/command-center**'); await fake(page, 'off');
  await page.reload();
  await expect(page.locator('#cc-state')).toContainText('switched off');
  await page.unroute('**/api/command-center**'); await fake(page, 'expired');
  await page.reload();
  await expect(page.locator('#cc-state')).toContainText('sign-in has ended');
});

test('the scorecard: numbers, statuses, follow-ups as text, the stream log, typed numbers, targets and the weekly note', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const dialogs: string[] = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await signIn(page); const api = await fake(page);
  await page.goto('/admin/command-center/');
  await expect(page.locator('#cc-label')).toHaveText('Week of Jan 4, 2027');
  await expect(page.locator('#cc-asof')).toContainText('In progress: day 3 of 7');
  await expect(page.locator('[data-key="yt_views"] .cc-chip')).toHaveText('Awaiting data');
  await expect(page.locator('[data-key="yt_views"] .cc-k-value')).toHaveText('—');
  await expect(page.locator('[data-key="win_rate"] .cc-k-value')).toHaveText('n.a.');
  await expect(page.locator('[data-key="payments"] .cc-k-value')).toHaveText('$50');
  await expect(page.locator('[data-key="streams"] .cc-chip')).toHaveText('In progress');
  await expect(page.locator('.cc-sources')).toContainText('Tribe Link livestream 2');
  await expect(page.locator('#cc-follow')).toContainText('<img src=x onerror=alert(1)> Shoot');
  await expect(page.locator('#cc-follow img')).toHaveCount(0);
  await expect(page.locator('#cc-follow .cc-chip')).toHaveText('Overdue');
  await expect(page.locator('#cc-streams')).toContainText('clips not entered');

  // Stream log: add one, then edit the first.
  await page.locator('#cc-s-clips').fill('8'); await page.locator('#cc-s-title').fill('Tribe Link 2');
  await page.locator('#cc-s-save').click();
  await expect(page.locator('#cc-s-msg')).toHaveText('Stream added.');
  expect(api.posts.at(-1)).toEqual({ action: 'stream-save', stream: { day: '2027-01-06', clips: '8', title: 'Tribe Link 2' } });
  await page.getByRole('button', { name: 'Edit the stream on Jan 4' }).click();
  await page.locator('#cc-s-clips').fill('11'); await page.locator('#cc-s-save').click();
  await expect(page.locator('#cc-s-msg')).toHaveText('Stream saved.');
  expect(api.posts.at(-1).stream).toEqual({ id: 's1', day: '2027-01-04', clips: '11', title: 'Tribe Link 1' });

  // Typed numbers: an error is shown, then a good save; a blank stays blank.
  await page.locator('#cc-e-yt_views').fill('abc'); await page.getByRole('button', { name: 'Save numbers' }).click();
  await expect(page.locator('#cc-e-msg')).toHaveText('YouTube views: type a number.');
  await page.locator('#cc-e-yt_views').fill('1200'); await page.getByRole('button', { name: 'Save numbers' }).click();
  await expect(page.locator('#cc-e-msg')).toHaveText('Numbers saved.');
  expect(api.posts.at(-1)).toEqual({ action: 'entries-save', grain: 'week', start: '2027-01-04', values: { yt_views: '1200' } });

  // Weekly note.
  await page.locator('#cc-note-box > summary').click();
  await page.locator('#cc-n-happened').fill('Two streams, one booking call.'); await page.locator('#cc-n-p1').fill('Post clips');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.locator('#cc-n-msg')).toHaveText('Note saved.');
  expect(api.posts.at(-1)).toEqual({ action: 'note-save', week: '2027-01-04', note: { happened: 'Two streams, one booking call.', priorities: ['Post clips', '', ''] } });

  // Month view: targets are suggested (not saved) until Save targets.
  await page.getByRole('button', { name: 'Month' }).click();
  await expect(page.locator('#cc-label')).toHaveText('January 2027');
  await expect(page.locator('#cc-note-box')).toBeHidden();
  await expect(page.locator('[data-key="profit"] .cc-k-note')).toHaveText('Enter earned revenue and expenses.');
  await expect(page.locator('.cc-card .cc-hint').filter({ hasText: 'Payments received = cash that came in' })).toBeVisible();
  await page.locator('#cc-target-box > summary').click();
  const before = api.posts.length;
  await page.locator('#cc-starter').click();
  await expect(page.locator('#cc-t-qualified')).toHaveValue('40');
  await expect(page.locator('#cc-t-win_rate')).toHaveValue('20');
  await expect(page.locator('#cc-t-earned')).toHaveValue('4000');
  expect(api.posts.length).toBe(before);
  await page.getByRole('button', { name: 'Save targets' }).click();
  await expect(page.locator('#cc-t-msg')).toHaveText('Targets saved.');
  const t = api.posts.at(-1); expect(t.action).toBe('targets-save'); expect(t.from).toBe('2027-01-01'); expect(t.values.qualified).toBe('40');

  // Time zone.
  await page.locator('#cc-zone-box > summary').click();
  await page.locator('#cc-zone').selectOption('America/New_York');
  await page.locator('#cc-zone-form button[type=submit]').click();
  await expect(page.locator('#cc-z-msg')).toHaveText('Time zone saved.');
  expect(api.posts.at(-1)).toEqual({ action: 'zone-save', zone: 'America/New_York' });
  expect(dialogs).toEqual([]);
  expect(api.gets.some((q) => q.includes('grain=month'))).toBe(true);
});

test('fits the screen with nothing sideways and passes the accessibility check', async ({ page }) => {
  await signIn(page); await fake(page);
  await page.goto('/admin/command-center/');
  await expect(page.locator('#cc-app')).toBeVisible();
  for (const s of ['#cc-note-box', '#cc-target-box', '#cc-zone-box']) await page.locator(`${s} > summary`).click();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});
