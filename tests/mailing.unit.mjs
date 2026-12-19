// The mailing list (src/edge/mailing.js, functions/api/mailing.js): double opt-in, signed links, the four ticks, leaving, limits,
// the admin list, and that another site cannot post the form. Real SQL (tests/_d1.mjs) and a fake mail service. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './_d1.mjs';
import * as M from '../src/edge/mailing.js';
import { onRequestGet, onRequestPost } from '../functions/api/mailing.js';
import { allSubmissions } from '../src/edge/submissions.js';
import { CLIENT_MAILS_PER_DAY, sendMail } from '../src/edge/client-mail.js';

function mailer() {
  const sent = [];
  const f = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); };
  return { sent, f };
}
const setup = () => { const m = mailer(); return { m, env: { DB: fakeD1(), MAILING_SECRET: 'a-long-test-secret-123', RESEND_API_KEY: 're_x', __fetch: m.f } }; };
const linkIn = (mail) => { const u = /https:\/\/www\.nrnszn\.com\/mailing-list\?[^"\s<]+/.exec(mail.body.text)[0]; return new URL(u.replace(/&amp;/g, '&')); };
const confirmBody = (u) => Object.fromEntries(['e', 'l', 'n', 'x', 't'].map((k) => [k, u.searchParams.get(k) || '']));
const count = async (db) => Number((await db.prepare('SELECT COUNT(*) AS n FROM mailing_list').first()).n);

test('off until the database, a secret and a sender all exist', () => {
  assert.equal(M.mailingOn({}), false);
  assert.equal(M.mailingOn({ DB: fakeD1(), RESEND_API_KEY: 'x' }), false);
  assert.equal(M.mailingOn({ DB: fakeD1(), RESEND_API_KEY: 'x', MAILING_SECRET: 'short' }), false);
  assert.equal(M.mailingOn({ DB: fakeD1(), MAILING_SECRET: 'a-long-test-secret-123' }), false);
  assert.equal(M.mailingOn({ DB: fakeD1(), RESEND_API_KEY: 'x', NRN_ACCOUNT_SECRET: 'a-long-test-secret-123' }), true);
});

test('sign up saves nothing, sends one confirm e-mail; the link adds the person with exactly the ticks', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const r = await M.signup(env.DB, env, { email: '  Fan@Example.com ', name: 'Ada <b>', lists: ['soul', 'services', 'bogus'] }, '1.2.3.4', now);
  assert.equal(r.ok, true);
  assert.equal(await count(env.DB), 0, 'nothing saved before the click');
  assert.equal(m.sent.length, 1);
  assert.deepEqual(m.sent[0].body.to, ['fan@example.com']);
  assert.match(m.sent[0].body.html, /Nicólas Soul/); assert.doesNotMatch(m.sent[0].body.html, /luoh/);
  const u = linkIn(m.sent[0]);
  assert.equal(u.searchParams.get('l'), 'services.soul');
  const c = await M.confirm(env.DB, env, confirmBody(u), now + 60e3);
  assert.equal(c.ok, true); assert.deepEqual(c.lists, ['services', 'soul']);
  const row = await env.DB.prepare('SELECT * FROM mailing_list').first();
  assert.equal(row.email, 'fan@example.com'); assert.equal(row.name, 'Ada b'); assert.equal(row.active, 1);
  // the manage link it hands back works
  const mu = new URL(c.manage);
  const p = await M.getPrefs(env.DB, env, { e: mu.searchParams.get('e'), t: mu.searchParams.get('t') });
  assert.deepEqual(p.lists, ['services', 'soul']);
});

test('a changed, forged or expired confirm link does nothing', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  await M.signup(env.DB, env, { email: 'a@b.co', lists: ['services'] }, 'ip', now);
  const q = confirmBody(linkIn(m.sent[0]));
  assert.equal((await M.confirm(env.DB, env, { ...q, l: 'services.luoh' }, now)).ok, false, 'extra tick added to the link');
  assert.equal((await M.confirm(env.DB, env, { ...q, e: 'other@b.co' }, now)).ok, false, 'someone else\'s address');
  assert.equal((await M.confirm(env.DB, { ...env, MAILING_SECRET: 'another-long-secret-456' }, q, now)).ok, false, 'other secret');
  const late = await M.confirm(env.DB, env, q, now + (M.CONFIRM_DAYS + 1) * 86400e3);
  assert.equal(late.ok, false); assert.equal(late.status, 410);
  assert.equal(await count(env.DB), 0);
});

test('a second confirm adds ticks and never removes them; manage link sets them exactly; none = left', async () => {
  const { env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const go = async (lists, name = '') => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, 'x@y.co', lists, name, now))), now);
  await go(['luoh'], 'Sam'); const c = await go(['directory']);
  assert.deepEqual(c.lists, ['luoh', 'directory']);
  assert.equal((await env.DB.prepare('SELECT name FROM mailing_list').first()).name, 'Sam', 'empty name keeps the old one');
  const mu = new URL(c.manage), e = mu.searchParams.get('e'), t = mu.searchParams.get('t');
  assert.equal((await M.setPrefs(env.DB, env, { e, t: t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), lists: [] })).ok, false, 'forged manage link');
  assert.deepEqual((await M.setPrefs(env.DB, env, { e, t, lists: ['soul'] })).lists, ['soul']);
  assert.deepEqual((await M.setPrefs(env.DB, env, { e, t, lists: [] })).lists, []);
  const row = await env.DB.prepare('SELECT * FROM mailing_list').first();
  assert.equal(row.active, 0); assert.equal(row.name, ''); assert.ok(row.left_at);
  assert.deepEqual((await M.getPrefs(env.DB, env, { e, t })).lists, []);
  // joining again after leaving starts fresh with only the new ticks
  assert.deepEqual((await go(['services'])).lists, ['services']);
  // a manage link for an address that never confirmed creates nothing
  const ghost = new URL(await M.prefsUrl(env, 'ghost@y.co'));
  await M.setPrefs(env.DB, env, { e: 'ghost@y.co', t: ghost.searchParams.get('t'), lists: ['services'] });
  assert.equal(await count(env.DB), 1);
});

test('bad input, the robot trap and the limits', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  assert.equal((await M.signup(env.DB, env, { email: 'nope', lists: ['services'] }, 'ip', now)).ok, false);
  assert.equal((await M.signup(env.DB, env, { email: 'a@b.co', lists: [] }, 'ip', now)).ok, false);
  assert.equal((await M.signup(env.DB, env, { email: 'a@b.co', lists: ['services'], website: 'spam.example' }, 'ip', now)).ok, true);
  assert.equal(m.sent.length, 0, 'the trap sends nothing');
  for (let i = 0; i < M.TRIES_PER_EMAIL_DAY; i++) assert.equal((await M.signup(env.DB, env, { email: 'same@b.co', lists: ['services'] }, 'ip' + i, now)).ok, true);
  assert.equal((await M.signup(env.DB, env, { email: 'same@b.co', lists: ['services'] }, 'ip9', now)).status, 429, 'per address');
  for (let i = 0; i < M.TRIES_PER_IP_HOUR; i++) await M.signup(env.DB, env, { email: `p${i}@b.co`, lists: ['services'] }, 'one-ip', now);
  assert.equal((await M.signup(env.DB, env, { email: 'q@b.co', lists: ['services'] }, 'one-ip', now)).status, 429, 'per address of the computer');
  assert.equal((await M.signup(env.DB, env, { email: 'q@b.co', lists: ['services'] }, 'one-ip', now + 3700e3)).ok, true, 'an hour later is fine');
  const tries = await env.DB.prepare('SELECT k FROM mailing_tries').all();
  assert.ok(tries.results.every((r) => !/@|one-ip/.test(r.k)), 'only scrambled codes are kept');
});

test('confirm e-mails have their own daily count, apart from client e-mails', async () => {
  const { env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  for (let i = 0; i < CLIENT_MAILS_PER_DAY; i++) await sendMail(env, 'c@b.co', { subject: 's', html: 'h', text: 't' }, now);
  assert.equal((await sendMail(env, 'c@b.co', { subject: 's', html: 'h', text: 't' }, now)).reason, 'daily-limit');
  assert.equal((await M.signup(env.DB, env, { email: 'still@b.co', lists: ['services'] }, 'ip', now)).ok, true);
});

test('/api/mailing: off says so, another site is refused, the form works end to end', async () => {
  const off = await (await onRequestGet({ env: {} })).json();
  assert.equal(off.on, false); assert.equal(off.lists.length, 4);
  const { m, env } = setup();
  const post = (body, origin = 'https://www.nrnszn.com') => onRequestPost({ env, request: new Request('https://www.nrnszn.com/api/mailing', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' }, body: JSON.stringify(body) }) });
  assert.equal((await post({ action: 'signup', email: 'a@b.co', lists: ['services'] }, 'https://evil.example')).status, 403);
  assert.equal((await onRequestPost({ env: {}, request: new Request('https://www.nrnszn.com/api/mailing', { method: 'POST', body: '{}' }) })).status, 503);
  const r = await post({ action: 'signup', email: 'a@b.co', lists: ['services', 'luoh'] });
  assert.equal(r.status, 200);
  const c = await (await post({ action: 'confirm', ...confirmBody(linkIn(m.sent[0])) })).json();
  assert.equal(c.ok, true); assert.deepEqual(c.lists, ['services', 'luoh']);
  assert.equal((await post({ action: 'confirm', e: 'a@b.co', l: 'services', x: '9999999999', t: 'x' })).status, 400);
  const sub = await allSubmissions(env);
  assert.equal(sub.mailing.ok, true); assert.equal(sub.mailing.counts.active, 1); assert.equal(sub.mailing.counts.luoh, 1); assert.equal(sub.mailing.counts.soul, 0);
  assert.equal(sub.mailing.rows[0].email, 'a@b.co');
});
