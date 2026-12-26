// The Services calculator honours the sheet's minimums: web design starts at its minimum pages (MinHours column), livestream at its
// minimum hours. The feed is faked here.
import { test, expect } from '@playwright/test';

const svc = (o: Record<string, unknown>) => ({ icon: 'code', tag: '', description: '', clicks: 1, hourlyRate: 0, facilityHourlyRate: 0, minHours: 1, pageRate: 0, deposit: 50, depositCredited: true, musicVideoDeposit: 0, tiers: [], startingPrice: 0, mostBooked: false, ...o });
const FEED = { source: 'sheet', bundles: [], services: [
  svc({ id: 'web', name: 'Web design', pricingModel: 'per_page', pageRate: 150, minHours: 1, startingPrice: 200 }),
  svc({ id: 'live', name: 'Livestream', icon: 'broadcast', pricingModel: 'hourly', hourlyRate: 175, minHours: 2, startingPrice: 400 }),
  svc({ id: 'video', name: 'Video production', icon: 'video', pricingModel: 'hourly_plus_edit', hourlyRate: 60, minHours: 2, startingPrice: 270 }),
] };

test('web design: custom + editor ($350 then $150) or Wix ($300 then $125), optional care plan never in the total; livestream starts at 2 hours ($350)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.goto('/services/');
  const web = page.locator('.nrn-card[data-id="web"]'), live = page.locator('.nrn-card[data-id="live"]');
  await expect(web).toContainText('from $300'); await expect(live).toContainText('from $350');
  await web.click();
  await expect(page.locator('#nrn-pages-web')).toHaveValue('1');
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $350');
  await page.fill('#nrn-pages-web', '3'); await page.locator('#nrn-pages-web').dispatchEvent('change');
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $650');
  await expect(web).toContainText('2 more page(s) @ $150/page: $300');
  // a Wix site instead: $300 + $125 a page; the care plan is monthly and never added to the total
  await web.locator('[data-field="siteKind"][data-value="wix"]').click();
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $550');
  await web.locator('[data-field="carePlan"]').click();
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $550');
  await expect(web).toContainText('Care plan: $75/month, billed monthly (not in this total)');
  await web.locator('[data-field="siteKind"][data-value="custom"]').click();
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $650'); await expect(web).toContainText('editor included');
});

test('each kind of video has its own price; the $50 deposit is part of the total, never added on top', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.clock.setFixedTime(new Date('2026-12-20T18:00:00Z'));   // outside the January music video sale
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.goto('/services/');
  const card = page.locator('.nrn-card[data-id="video"]');
  await expect(card).toContainText('from $500');   // the cheapest kind: a podcast episode
  await card.click();
  const pick = async (type: string) => { await card.locator(`[data-field="videoType"][data-value="${type}"]`).click(); };
  const total = () => card.locator('.nrn-config-total');
  for (const [type, t] of [['music', '$900'], ['podcast', '$500'], ['recap', '$750'], ['promo', '$700'], ['interview', '$600'], ['raisethebar', '$150']] as const) {
    await pick(type); await expect(total()).toHaveText(`Total: ${t}`);
  }
  await pick('interview'); await expect(card).toContainText('Interviews are a 2-hour shoot ($350)');
  await pick('raisethebar');
  await card.locator('[data-field="vertical"]').click(); await expect(total()).toHaveText('Total: $200');
  await expect(card).toContainText('Vertical cut for Reels/TikTok: $50');
  await pick('podcast'); await expect(card).toContainText('Episode length');
  await card.locator('[data-field="tierIndex"][data-value="2"]').click(); await expect(total()).toHaveText('Total: $700');   // over 60 min
  await pick('music');
  await expect(card).toContainText('$50 deposit to book (part of this total)'); await expect(total()).toHaveText('Total: $900');
  await expect(card.locator('.nrn-deposit-note')).toContainText('part of this total');
});

test('after a call is booked, the deposit is offered (amount from the picks, email prefilled); no deposit service means no card', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/api/service-lead', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }));
  await page.route('**/script.google.com/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'POST') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, time: '10:00 AM' }) });
    if (u.includes('action=availability')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ slots: [{ time: '10:00', label: '10:00 AM' }] }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) });
  });
  await page.goto('/services/');
  await page.locator('.nrn-card[data-id="video"]').click();
  await page.locator('.nrn-card[data-id="video"] [data-field="videoType"][data-value="music"]').click();
  await page.click('#nrn-continue');
  await page.fill('#nrn-intake-name', 'Jo <b>Client</b>'); await page.fill('#nrn-intake-email', 'jo@example.com');
  await page.click('#nrn-role-artist'); await page.click('#nrn-intake-submit');
  await page.click('#nrn-cta');
  await page.click('#nrn-book-date-btn');
  await page.locator('button.nrn-cal-day[data-date]:not([disabled])').last().click();
  await page.locator('.nrn-slot').first().click();
  await page.click('#nrn-book-submit');
  const card = page.locator('#nrn-deposit');
  await expect(card).toContainText('$50 deposit');
  await expect(card).toContainText('not an extra fee');
  const href = await card.locator('#nrn-deposit-pay').getAttribute('href');
  expect(href).toBe('https://buy.stripe.com/fZueVf0nt4Ws4fl7GPd3i01?prefilled_email=jo%40example.com');
  await expect(card.locator('#nrn-deposit-pay')).toHaveAttribute('rel', /noopener/);
});

test('no "Not sure what you need?" quiz (removed as redundant); who the work is for is asked in the form', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.goto('/services/');
  await expect(page.locator('.nrn-card[data-id="video"]')).toBeVisible();
  await expect(page.locator('#nrn-help-toggle, #nrn-quiz')).toHaveCount(0);
  await expect(page.locator('#nrn-select')).not.toContainText('Not sure what you need');
  // the request form asks who it is for, and that reaches the team with the request
  let lead: any = null;
  await page.route('**/api/service-lead', (r) => { lead = JSON.parse(r.request().postData() || '{}'); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }); });
  await page.locator('.nrn-card[data-id="video"]').click();
  await page.click('#nrn-continue');
  await expect(page.locator('#nrn-intake')).toContainText('Who is this for?');
  await page.fill('#nrn-intake-name', 'Jo'); await page.fill('#nrn-intake-email', 'jo@example.com');
  await page.click('#nrn-role-org'); await page.click('#nrn-intake-submit');
  await expect.poll(() => lead && lead.role).toBe('Event or organization');
});

test('web design & apps: the web app choice is a custom quote; demo recording is $30 an hour, 2-hour minimum, no deposit, mixing and mastering not included', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const feed = { ...FEED, services: [...FEED.services, svc({ id: 'recording', name: 'Demo recording', icon: 'mic', pricingModel: 'hourly', hourlyRate: 30, minHours: 2, deposit: 0, startingPrice: 60 })] };
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.goto('/services/');
  const web = page.locator('.nrn-card[data-id="web"]');
  await web.click();
  await web.locator('[data-field="siteKind"][data-value="app"]').click();
  await expect(web).toContainText('usually start at $1500');
  await expect(web.locator('.nrn-config-total')).toHaveCount(0);
  await expect(page.locator('#nrn-pages-web')).toHaveCount(0);
  await expect(page.locator('#nrn-loadout')).toContainText('Custom quote');
  await web.locator('[data-field="siteKind"][data-value="custom"]').click();
  await expect(web.locator('.nrn-config-total')).toHaveText('Total: $350');
  // cards go cheapest first: demo recording $60, web $300, livestream $350, video last
  await expect.poll(() => page.locator('.nrn-card').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))).toEqual(['recording', 'web', 'live', 'video']);
  const rec = page.locator('.nrn-card[data-id="recording"]');
  await expect(rec).toContainText('from $60');   // 2-hour minimum at $30
  await rec.click();
  await expect(rec.locator('.nrn-config-total')).toHaveText('Total: $60');
  await page.fill('#nrn-hours-recording', '3'); await page.locator('#nrn-hours-recording').dispatchEvent('change');
  await expect(rec.locator('.nrn-config-total')).toHaveText('Total: $90');
  await expect(rec).toContainText('No deposit: paid at the session');
  await expect(rec.locator('.nrn-deposit-note')).toHaveCount(0);
  // Dec 7, 2026: mixing and mastering are not included (mixing depends on the engineer) and nothing is added for them
  await expect(rec).toContainText('Mixing: not included; depends on the engineer');
  await expect(rec).toContainText('Mastering: not included');
  await expect(rec.locator('#nrn-master-recording')).toHaveCount(0);
  await expect(rec.locator('.nrn-config-total')).toHaveText('Total: $90');
});

test('the email "Book a 30-minute call" link (/services?book=1) opens the Google Calendar picker at once; Back goes to the services', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.goto('/services/?book=1');
  await expect(page.locator('#nrn-booking')).toContainText('Pick a time');
  await expect(page.locator('#nrn-book-date-btn')).toBeVisible();
  await expect(page.locator('#nrn-page-services')).toBeHidden();
  await page.locator('#nrn-back-to-actions').click();
  await expect(page.locator('#nrn-page-services')).toBeVisible();
  await expect(page.locator('.nrn-card[data-id="web"]')).toBeVisible();
});

test('request form: says everything that is missing, moves to the first empty box, and never says "sent" when it was not', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  let answer: { status: number; body: string } = { status: 502, body: '{"success":false,"error":"Something went wrong. Please try again or contact NuRenaissance Media directly."}' };
  let posts = 0;
  await page.route('**/api/service-lead', (r) => { posts++; return r.fulfill({ status: answer.status, contentType: 'application/json', body: answer.body }); });
  await page.goto('/services/');
  await expect(page.locator('#nrn-page-services')).toContainText('Unsure which one fits?');
  await page.locator('.nrn-card[data-id="video"]').click();
  await page.click('#nrn-continue');
  // required fields are marked in plain words
  await expect(page.locator('label[for="nrn-intake-name"]')).toContainText('required');
  await expect(page.locator('label[for="nrn-intake-email"]')).toContainText('required');
  await expect(page.locator('#nrn-role-label')).toContainText('required');
  // nothing filled in: one message lists all three, the first empty box gets the cursor and is marked
  await page.click('#nrn-intake-submit');
  const err = page.locator('#nrn-intake-error');
  await expect(err).toContainText('your name');
  await expect(err).toContainText('your email address');
  await expect(err).toContainText('Artist, Small business, or Event or organization');
  await expect(page.locator('#nrn-intake-name')).toBeFocused();
  await expect(page.locator('#nrn-intake-name')).toHaveAttribute('aria-invalid', 'true');
  expect(posts).toBe(0);
  // only the role missing: the message matches the three real choices and the first role button gets the cursor
  await page.fill('#nrn-intake-name', 'Jo'); await page.fill('#nrn-intake-email', 'jo@example.com');
  await page.click('#nrn-intake-submit');
  await expect(err).toContainText('who this is for');
  await expect(err).not.toContainText('your name');
  await expect(page.locator('#nrn-role-artist')).toBeFocused();
  // the server says it did not save: the form stays, nothing says "sent", and the button offers another try
  await page.click('#nrn-role-artist'); await page.click('#nrn-intake-submit');
  await expect(err).toContainText('Something went wrong');
  await expect(err).toContainText('Nothing has been lost');
  await expect(page.locator('#nrn-intake-submit')).toHaveText('Try again');
  await expect(page.locator('#nrn-intake-name')).toHaveValue('Jo');
  await expect(page.locator('#nrn-cta')).toHaveCount(0);
  // a second try that works moves on to booking
  answer = { status: 200, body: '{"success":true}' };
  await page.click('#nrn-intake-submit');
  await expect(page.locator('#nrn-cta')).toBeVisible();
  expect(posts).toBe(2);
});

test('pick-a-time and estimate forms: required labels, everything missing in one message, cursor to the box, and plain "nothing was booked/sent" on failure', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
  await page.route('**/api/service-lead', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }));
  // The estimate goes to the site first (Dec 20, 2026); here the site cannot send it.
  // The booking panel asks the site first (Dec 20, 2026); here the site is not there, so the page falls back to the old script.
  await page.route('**/api/service-booking**', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'not here' }));
  await page.route('**/api/service-estimate', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'We could not send the estimate.' }) }));
  let mode: 'fail' | 'ok' = 'fail';
  await page.route('**/script.google.com/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'POST') {
      if (mode === 'fail') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'That time was just taken.' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, time: '10:00 AM' }) });
    }
    if (u.includes('action=availability')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ slots: [{ time: '10:00', label: '10:00 AM' }] }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) });
  });
  await page.goto('/services/');
  await page.locator('.nrn-card[data-id="video"]').click();
  await page.locator('.nrn-card[data-id="video"] [data-field="videoType"][data-value="music"]').click();
  await page.click('#nrn-continue');
  await page.fill('#nrn-intake-name', 'Jo'); await page.fill('#nrn-intake-email', 'jo@example.com');
  await page.click('#nrn-role-artist'); await page.click('#nrn-intake-submit');

  // ---- estimate form
  await page.click('#nrn-cta-estimate');
  await expect(page.locator('label[for="nrn-estimate-email"]')).toContainText('required');
  await page.fill('#nrn-estimate-email', '');
  await page.click('#nrn-estimate-submit');
  await expect(page.locator('#nrn-estimate-error')).toContainText('Please add your email address');
  await expect(page.locator('#nrn-estimate-email')).toBeFocused();
  await expect(page.locator('#nrn-estimate-email')).toHaveAttribute('aria-invalid', 'true');
  await page.fill('#nrn-estimate-email', 'jo@example.com');
  await page.click('#nrn-estimate-submit');
  await expect(page.locator('#nrn-estimate-error')).toContainText('Nothing was sent');
  await expect(page.locator('#nrn-estimate-submit')).toHaveText('Send');
  await expect(page.locator('#nrn-estimate-status')).not.toBeVisible();

  // ---- booking form
  await page.click('#nrn-back-to-actions-2');
  await page.click('#nrn-cta');
  await page.click('#nrn-book-date-btn');
  await page.locator('button.nrn-cal-day[data-date]:not([disabled])').last().click();
  await page.locator('.nrn-slot').first().click();
  await expect(page.locator('label[for="nrn-book-name"]')).toContainText('required');
  await expect(page.locator('label[for="nrn-book-email"]')).toContainText('required');
  await page.fill('#nrn-book-name', ''); await page.fill('#nrn-book-email', 'nope');
  await page.click('#nrn-book-submit');
  await expect(page.locator('#nrn-book-error')).toContainText('your name and a valid email address');
  await expect(page.locator('#nrn-book-name')).toBeFocused();
  await page.fill('#nrn-book-name', 'Jo'); await page.fill('#nrn-book-email', 'jo@example.com');
  await page.click('#nrn-book-submit');
  await expect(page.locator('#nrn-book-error')).toContainText('That time was just taken.');
  await expect(page.locator('#nrn-book-error')).toContainText('Nothing was booked');
  await expect(page.locator('#nrn-book-submit')).toBeEnabled();
  mode = 'ok';
  await page.click('#nrn-book-submit');
  await expect(page.locator('#nrn-deposit')).toContainText('$50 deposit');
});

// Dec 25, 2026 (Nick: "Add the January offer"): music videos are $500 from Jan 1 to Jan 31, 2027 (Central time), $900 otherwise.
for (const [when, on] of [['2027-01-01T06:30:00Z', true], ['2027-01-31T23:00:00Z', true], ['2026-12-31T23:00:00Z', false], ['2027-02-01T06:30:00Z', false]] as const) {
  test(`January music video sale at ${when}: ${on ? 'shown, $500' : 'hidden, $900'}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone-390', 'one size');
    await page.clock.setFixedTime(new Date(when));
    await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
    await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FEED) }));
    await page.goto('/services/');
    const banner = page.locator('#nrn-sale');
    if (on) await expect(banner).toBeVisible(); else await expect(banner).toBeHidden();
    const card = page.locator('.nrn-card[data-id="video"]');
    await card.click();
    const music = card.locator('[data-field="videoType"][data-value="music"]');
    await music.click();
    const total = card.locator('.nrn-config-total');
    if (on) {
      await expect(music).toContainText('$500 in January');
      await expect(total).toHaveText('Total: $500');
      await expect(card).toContainText('January music video price, through Jan 31');
      await expect(card).toContainText('$250 deposit to book (part of this total)');   // Nick: "Use a $250 deposit" for this offer
      await expect(card.locator('.nrn-deposit-note')).toContainText('$250 deposit to book');
      await expect(page.locator('.sv-faq')).toContainText('takes a $250 deposit instead');
      await card.locator('[data-field="tierIndex"][data-value="1"]').click();   // over 5 min: the longer edit keeps its usual extra $200
      await expect(total).toHaveText('Total: $700');
      await card.locator('[data-field="videoType"][data-value="promo"]').click();   // other kinds are not on sale
      await expect(total).toHaveText('Total: $700');
      await expect(card).toContainText('$50 deposit to book (part of this total)');   // other kinds keep the $50 deposit
    } else {
      await expect(music).not.toContainText('in January');
      await expect(total).toHaveText('Total: $900');
      await expect(card).toContainText('$50 deposit to book (part of this total)');
    }
  });
}

test('Digital Foundation pieces: lyric syncing is per song; no reminder while the pieces cost less than the package', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const tier = (name: string, price: number, sortOrder: number) => ({ name, price, deposit: 0, depositCredited: false, description: '', sortOrder });
  const feed = { source: 'sheet', bundles: [], services: [svc({ id: 'admin', name: 'Admin services', icon: 'briefcase', pricingModel: 'package', deposit: 0, startingPrice: 75, tiers: [
    tier('Creative consultation', 75, 1), tier('Digital Foundation', 400, 2), tier('YouTube Official Artist Channel', 150, 3),
    tier('Royalty setup', 150, 4), tier('Lyric syncing (per song)', 15, 5),
  ] })] };
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.goto('/services/');
  const card = page.locator('.nrn-card[data-id="admin"]');
  await card.click();
  const pick = (i: number) => card.locator(`[data-field="tierToggle"][data-value="${i}"]`).click();
  const songs = async (n: number) => { await page.fill('#nrn-songs-admin', String(n)); await page.locator('#nrn-songs-admin').dispatchEvent('change'); };
  // lyric syncing alone (consultation is picked by default, so swap it out)
  await pick(4); await pick(0);
  await expect(card.locator('#nrn-songs-admin')).toHaveValue('1');
  await expect(card.locator('.nrn-config-total')).toHaveText('Total: $15');
  await songs(6);
  await expect(card.locator('.nrn-config-total')).toHaveText('Total: $90');
  await expect(card).toContainText('6 songs @ $15');
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);   // one piece: no reminder
  await pick(2);                                                     // $150 + $90 = $240
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
  await pick(3);                                                     // + $150 = $390; Digital Foundation with 6 songs = $400 + $15
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
  await songs(10);                                                   // $450 vs Digital Foundation $400 + 5 x $15 = $475: still not cheaper
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
  await songs(5);                                                    // $375 vs $400
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
});

test('Digital Foundation reminder: pieces worth the package price offer the switch; songs past 5 are added on', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-390', 'one size');
  const tier = (name: string, price: number, sortOrder: number) => ({ name, price, deposit: 0, depositCredited: false, description: '', sortOrder });
  const feed = { source: 'sheet', bundles: [], services: [svc({ id: 'admin', name: 'Admin services', icon: 'briefcase', pricingModel: 'package', deposit: 0, startingPrice: 75, tiers: [
    tier('Creative consultation', 75, 1), tier('Digital Foundation', 400, 2), tier('YouTube Official Artist Channel', 150, 3),
    tier('Royalty setup', 150, 4), tier('Streaming profile verification', 75, 5), tier('Lyric syncing (per song)', 15, 6),
  ] })] };
  await page.route('**/api/feed/services**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.route('**/script.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.goto('/services/');
  const card = page.locator('.nrn-card[data-id="admin"]');
  await card.click();
  const pick = (i: number) => card.locator(`[data-field="tierToggle"][data-value="${i}"]`).click();
  const songs = async (n: number) => { await page.fill('#nrn-songs-admin', String(n)); await page.locator('#nrn-songs-admin').dispatchEvent('change'); };
  await pick(2); await pick(0); await pick(3); await pick(4);       // $375: under $400
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
  await pick(5); await songs(8);                                     // $375 + $120 = $495; package = $400 + 3 x $15 = $445
  await expect(card.locator('[data-df-nudge]')).toContainText('These add up to $495. Digital Foundation covers all of this and more for $445.');
  await card.locator('[data-field="useDF"]').click();
  await expect(card.locator('[data-df-nudge]')).toHaveCount(0);
  await expect(card.locator('[data-field="tierToggle"][data-value="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toContainText('Lyric syncing past 5 songs (3 @ $15): $45');
  await expect(card.locator('.nrn-config-total')).toHaveText('Total: $445');
  await expect(card.locator('label[for="nrn-songs-admin"]')).toContainText('5 included, then $15 each');
  await songs(4);
  await expect(card.locator('.nrn-config-total')).toHaveText('Total: $400');
  // the FAQ says the same song limit
  await expect(page.locator('.sv-faq')).toContainText('lyric syncing to Genius and Musixmatch for up to 5 songs. Each song after that is $15');
});
