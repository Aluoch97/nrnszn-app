// The NuRenaissance e-mail look (src/edge/email-look.js, Dec 26, 2026, Nick: "I like the layout of the holiday emails. Can we add that
// to our general emails as well? Along with the support button?"). Every NuRenaissance Media e-mail the site sends uses it; the
// Support us button shows on e-mails to clients and subscribers, never on the sign-in link, the list confirmation or notes to Nick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nrnEmail, SUPPORT_URL, IMG, MAILING_ADDRESS } from '../src/edge/email-look.js';
import { leadEmails, estimateEmail, statusEmail, fileEmail, branded } from '../src/edge/client-mail.js';
import { welcomeEmail } from '../src/edge/mailing-welcome.js';
import { neonEmail } from '../src/edge/email-neon.js';
import { signInEmail } from '../src/edge/accounts.js';
import { bookingEmail, textMail } from '../src/edge/service-booking.js';
import { MAILING_ADDRESS as SURVEY_ADDRESS } from '../src/edge/survey.js';

const SUPPORT = /href="https:\/\/www\.nrnszn\.com\/support\/"[^>]*>Support us</;
const look = (html) => {
  assert.ok(html.includes('#742aac'), 'the logo purple header');
  assert.ok(html.includes(IMG.header) && html.includes(IMG.wave) && html.includes(IMG.logo), 'header shapes, wave and logo from the site');
  assert.match(html, /<h1 class="nrn-h1"[^>]*text-transform:uppercase/, 'all-caps headline');
  assert.match(html, /<meta name="color-scheme" content="light">/);
  assert.doesNotMatch(html, /<script|javascript:|\son\w+="/i, 'no scripts or handlers');
  assert.ok(Buffer.byteLength(html) < 90 * 1024, 'well under the Gmail clipping size');
};

test('the frame: label, headline, sign-off, Support us only when asked, escaped text, plain-text copy', () => {
  const m = nrnEmail({ subject: 'Hi <b>', kicker: 'news <i>', heading: 'Hello <x>', body: '<p>ok</p>', bodyText: 'ok', support: true, why: 'Because <you>' });
  look(m.html);
  assert.doesNotMatch(m.html, /<b>|<i>|<x>|<you>/); assert.match(m.html, /NEWS &lt;I&gt;/);
  assert.match(m.html, />The NuRenaissance Team</); assert.match(m.html, SUPPORT); assert.match(m.html, /Want to back independent art\?/);
  assert.match(m.text, /The NuRenaissance Team/); assert.match(m.text, new RegExp(`Support us: ${SUPPORT_URL.replace(/[./]/g, '\\$&')}`));
  const plain = nrnEmail({ subject: 's', heading: 'h', signoff: false });
  assert.doesNotMatch(plain.html, /Support us|The NuRenaissance Team/);
  assert.equal(MAILING_ADDRESS, SURVEY_ADDRESS, 'one mailing address everywhere');
});

test('client e-mails get the look and Support us; notes to Nick and the cancelled/paused updates do not', () => {
  const { client, owner } = leadEmails({ name: 'Jo', email: 'jo@example.com', summary: 'Video production (Music video, $900)', total: 900 });
  look(client.html); assert.match(client.html, SUPPORT); assert.match(client.html, /REQUEST RECEIVED/);
  look(owner.html); assert.doesNotMatch(owner.html, /Support us|The NuRenaissance Team/);
  assert.match(estimateEmail({ summary: 'Photography (Studio, $150)', total: 150 }).html, SUPPORT);
  assert.match(statusEmail({ status: 'booked', title: 'X' }).html, SUPPORT);
  assert.match(fileEmail({ title: 'Cut', projectTitle: 'X' }).html, SUPPORT);
  for (const status of ['cancelled', 'paused']) assert.doesNotMatch(statusEmail({ status, title: 'X' }).html, /Support us/, status);
  assert.doesNotMatch(branded({ subject: 's', heading: 'Confirm your subscription' }).html, /Support us/, 'off unless asked');
});

test('welcome and newsletter: Support us, the mailing address and the manage link in the footer', () => {
  const manage = 'https://www.nrnszn.com/mailing-list?a=prefs&e=a%40b.co&t=xyz';
  for (const m of [welcomeEmail({ name: 'Ada', manage }), neonEmail({ subject: 's', heading: 'h', blocks: [{ text: 'x' }], manage })]) {
    look(m.html); assert.match(m.html, SUPPORT); assert.ok(m.html.includes(MAILING_ADDRESS));
    assert.ok(m.html.includes(manage.replace(/&/g, '&amp;'))); assert.ok(m.text.includes(MAILING_ADDRESS));
  }
});

test('sign-in, booking and the quote/recap frame', () => {
  const s = signInEmail('https://www.nrnszn.com/api/account/verify?t=abc');
  look(s.html); assert.doesNotMatch(s.html, /Support us/);
  const b = bookingEmail('Jo', 'Photography (Studio, $150)', 'Mon, Jan 4 at 2:00 PM CT', 'https://meet.google.com/abc-defg-hij');
  look(b.html); assert.match(b.html, SUPPORT); assert.match(b.html, /href="https:\/\/meet\.google\.com\/abc-defg-hij"[^>]*>Join Google Meet</);
  const q = textMail('Your quote', 'Quote & invoice', 'Hi Jo,\n\nYour quote is $500.\n\nBest,\nThe NuRenaissance Team', { support: true });
  look(q.html); assert.match(q.html, SUPPORT); assert.equal(q.text.includes('Support us'), false, 'the text stays exactly what Nick wrote');
  assert.doesNotMatch(textMail('Quote draft ready: Jo', 'Quote draft ready', 'FYI').html, /Support us/, 'notes to Nick');
});

test('clean layout: centered holiday-style body, headline never wider than a phone, one-column footer', () => {
  const m = branded({ subject: 's', heading: 'Confirm your subscription', paragraphs: ['Hi'], rows: [['A', 'B']] });
  const size = Number(/<h1 class="nrn-h1"[^>]*font-size:(\d+)px/.exec(m.html)[1]);
  assert.ok(size * 12 * 0.62 <= 300, `SUBSCRIPTION fits a 320px phone at ${size}px`);
  assert.match(m.html, /<td class="nrn-pad" align="center"[^>]*text-align:center/, 'centered like the holiday e-mails (Nick, Dec 26)');
  assert.match(m.html, /<p style="[^"]*text-align:center;">Hi<\/p>/);
  assert.doesNotMatch(m.html, /<td align="right"/, 'the footer is one centered column');
});

test('the NuRenaissance list is called NuCommunity (Nick, Dec 26, 2026)', async () => {
  const { newsEmail } = await import('../src/edge/mailing-news.js');
  const { LISTS } = await import('../src/edge/mailing.js');
  const n = await newsEmail({}, { subject: 's', heading: 'h', body: 'x' }, '');
  assert.match(n.html, /NUCOMMUNITY/); assert.doesNotMatch(n.html, /NURENAISSANCE NEWSLETTER/i);
  assert.match(LISTS.find((l) => l.id === 'services').what, /^NuCommunity/);
});
