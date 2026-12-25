// The Services page's estimate email at the edge (functions/api/service-estimate.js, Dec 20, 2026; replaces emailEstimate() in Code.gs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleEstimate } from '../functions/api/service-estimate.js';
import { estimateEmail, splitSummaryItems } from '../src/edge/client-mail.js';

const ok = async () => true;
const req = (body, ip = '1.2.3.4') => new Request('https://www.nrnszn.com/api/service-estimate', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'cf-connecting-ip': ip } });
const calls = () => { const sent = []; return { sent, f: async (url, init) => { sent.push({ url: String(url), body: init.body }); return new Response(url.includes('script.google') ? '{"success":true,"via":"script"}' : '{}', { status: 200 }); } }; };
const SUMMARY = 'Video production (Standard (Tier 2), $450), Photo shoot (1 hour, $150)';

test('items split exactly like the old script (inner brackets do not split an item)', () => {
  assert.deepEqual(splitSummaryItems(SUMMARY), ['Video production (Standard (Tier 2), $450)', 'Photo shoot (1 hour, $150)']);
  assert.deepEqual(splitSummaryItems(''), []);
});

test('the email keeps the old wording: each service, the total, the deposit line and the booking button; typed text is escaped', () => {
  const m = estimateEmail({ summary: SUMMARY + ', <b>x</b> ($5)', total: 600 });
  assert.equal(m.subject, 'Your NuRenaissance Media estimate');
  assert.match(m.html, /Standard \(Tier 2\), \$450\)/);
  assert.match(m.html, /\$600/);
  assert.match(m.html, /A \$50 deposit books your date/);
  assert.match(m.html, /services\?book=1/);
  assert.doesNotMatch(m.html, /<b>x<\/b>/);
});

test('sent from the site through Cloudflare, never also by the old script', async () => {
  const { sent, f } = calls();
  const env = { CF_EMAIL_TOKEN: 't', CF_ACCOUNT_ID: 'a', __fetch: f };
  const r = await handleEstimate({ request: req({ action: 'estimate', email: 'jo@example.com', summary: SUMMARY, total: 600 }), env }, ok);
  assert.deepEqual(await r.json(), { success: true });
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /api\.cloudflare\.com\/.*\/email\/sending\/send/);
  const body = JSON.parse(sent[0].body);
  assert.deepEqual(body.to, ['jo@example.com']);
  assert.equal(body.subject, 'Your NuRenaissance Media estimate');
});

test('no mail key: handed to the old script unchanged, and its answer is passed back', async () => {
  const { sent, f } = calls();
  const r = await handleEstimate({ request: req({ action: 'estimate', email: 'jo@example.com', summary: SUMMARY, total: 600 }), env: { __fetch: f } }, ok);
  assert.deepEqual(await r.json(), { success: true, via: 'script' });
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /script\.google\.com/);
  assert.deepEqual(JSON.parse(sent[0].body), { action: 'estimate', email: 'jo@example.com', summary: SUMMARY, total: 600 });
});

test('a bad address, bad JSON and too many tries are refused before anything is sent', async () => {
  const { sent, f } = calls();
  const env = { CF_EMAIL_TOKEN: 't', CF_ACCOUNT_ID: 'a', __fetch: f };
  assert.deepEqual(await (await handleEstimate({ request: req({ email: 'nope' }), env }, ok)).json(), { success: false, error: 'Invalid email' });
  assert.equal((await handleEstimate({ request: req('{'), env }, ok)).status, 400);
  const r = await handleEstimate({ request: req({ email: 'jo@example.com' }), env }, async () => false);
  assert.equal(r.status, 429);
  assert.equal(sent.length, 0);
});

test('a send that may have gone out (an error, not a refusal) is not passed on, so nobody gets two', async () => {
  const sent = [];
  const env = { CF_EMAIL_TOKEN: 't', CF_ACCOUNT_ID: 'a', __fetch: async (url) => { sent.push(String(url)); throw new Error('timeout'); } };
  const r = await handleEstimate({ request: req({ email: 'jo@example.com', summary: SUMMARY, total: 1 }), env }, ok);
  assert.equal((await r.json()).success, false);
  assert.equal(sent.length, 1);
});

test('the estimate names the $250 deposit only when the January music video was picked', () => {
  assert.match(estimateEmail({ summary: 'Video production (January music video, Up to 5 min, $500)', total: 500 }).html, /takes a \$250 deposit instead/);
  assert.doesNotMatch(estimateEmail({ summary: SUMMARY, total: 600 }).html, /\$250/);
});
