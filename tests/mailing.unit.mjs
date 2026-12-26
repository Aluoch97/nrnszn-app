// The mailing list (src/edge/mailing.js, functions/api/mailing.js, src/edge/mailing-news.js): double opt-in, signed links, the three
// ticks, the hand-offs to NuDirectory's Roundup and Soul Vault's Soul Tribe, leaving, limits, the admin list, the NuRenaissance newsletter,
// and that another site cannot post the form. Real SQL (tests/_d1.mjs), a fake mail service and fake NuDirectory / Soul Vault. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './_d1.mjs';
import * as M from '../src/edge/mailing.js';
import * as N from '../src/edge/mailing-news.js';
import { onRequestGet, onRequestPost } from '../functions/api/mailing.js';
import { allSubmissions } from '../src/edge/submissions.js';
import { CLIENT_MAILS_PER_DAY, sendMail } from '../src/edge/client-mail.js';

// One fake for every outside call: e-mail (Resend / its batch call), NuDirectory and Soul Vault. `down` makes those two fail.
function mailer() {
  const sent = [], dir = [], soul = [], down = { directory: false, soul: false, resend: false };
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    if (/nudirectory-backend/.test(url)) { if (down.directory) return new Response('{}', { status: 503 }); dir.push({ url, body }); return new Response('null', { status: 200 }); }
    if (/soulnicolas\.com/.test(url)) { if (down.soul) return new Response('', { status: 502 }); soul.push(body); return Response.json({ ok: true, result: { ok: true, added: true } }); }
    if (down.resend) return new Response('{}', { status: 500 });
    if (Array.isArray(body)) for (const b of body) sent.push({ url, body: b, batch: true }); else sent.push({ url, body });
    return new Response('{}', { status: 200 });
  };
  return { sent, dir, soul, down, f };
}
// RESEND_NUCOMMUNITY_SEGMENT 'off': these tests leave the NuCommunity segment out (it has its own test at the end).
const setup = () => { const m = mailer(); return { m, env: { DB: fakeD1(), MAILING_SECRET: 'a-long-test-secret-123', RESEND_API_KEY: 're_x', RESEND_NUCOMMUNITY_SEGMENT: 'off', __fetch: m.f } }; };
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
  assert.match(m.sent[0].body.html, /Nicólas Soul/); assert.match(m.sent[0].body.html, /Soul Tribe/); assert.doesNotMatch(m.sent[0].body.html, /luoh/);
  assert.equal(m.soul.length, 0, 'nothing handed to Soul Vault before the click');
  const u = linkIn(m.sent[0]);
  assert.equal(u.searchParams.get('l'), 'services.soul');
  const c = await M.confirm(env.DB, env, confirmBody(u), now + 60e3);
  assert.equal(c.ok, true); assert.deepEqual(c.lists, ['services', 'soul']); assert.deepEqual(c.handed, { soul: true });
  const row = await env.DB.prepare('SELECT * FROM mailing_list').first();
  assert.equal(row.email, 'fan@example.com'); assert.equal(row.name, 'Ada b'); assert.equal(row.active, 1); assert.ok(row.soul_sent);
  // handed to Soul Vault's Soul Tribe with the same call as soulnicolas.com/join
  assert.deepEqual(m.soul, [{ fn: 'joinSubmit', args: [{ firstName: 'Ada b', email: 'fan@example.com', emailConsent: true, source: 'NuCommunity sign-up on nrnszn.com' }] }]);
  assert.equal(m.dir.length, 0, 'NuDirectory not ticked, not told');
  // the manage link it hands back works
  const mu = new URL(c.manage);
  const p = await M.getPrefs(env.DB, env, { e: mu.searchParams.get('e'), t: mu.searchParams.get('t') });
  assert.deepEqual(p.lists, ['services', 'soul']); assert.equal(p.soulLocked, true);
});

test('a changed, forged or expired confirm link does nothing', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  await M.signup(env.DB, env, { email: 'a@b.co', lists: ['services'] }, 'ip', now);
  const q = confirmBody(linkIn(m.sent[0]));
  assert.equal((await M.confirm(env.DB, env, { ...q, l: 'services.soul' }, now)).ok, false, 'extra tick added to the link');
  assert.equal((await M.confirm(env.DB, env, { ...q, e: 'other@b.co' }, now)).ok, false, 'someone else\'s address');
  assert.equal((await M.confirm(env.DB, { ...env, MAILING_SECRET: 'another-long-secret-456' }, q, now)).ok, false, 'other secret');
  const late = await M.confirm(env.DB, env, q, now + (M.CONFIRM_DAYS + 1) * 86400e3);
  assert.equal(late.ok, false); assert.equal(late.status, 410);
  assert.equal(await count(env.DB), 0);
});

test('a second confirm adds ticks and never removes them; manage link sets them exactly; none = left', async () => {
  const { env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const go = async (lists, name = '') => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, 'x@y.co', lists, name, now))), now);
  await go(['services'], 'Sam'); const c = await go(['directory']);
  assert.deepEqual(c.lists, ['services', 'directory']);
  assert.equal((await env.DB.prepare('SELECT name FROM mailing_list').first()).name, 'Sam', 'empty name keeps the old one');
  const mu = new URL(c.manage), e = mu.searchParams.get('e'), t = mu.searchParams.get('t');
  assert.equal((await M.setPrefs(env.DB, env, { e, t: t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), lists: [] })).ok, false, 'forged manage link');
  assert.deepEqual((await M.setPrefs(env.DB, env, { e, t, lists: ['directory'] })).lists, ['directory']);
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
  assert.match((await M.signup(env.DB, env, { email: 'a@b.co', lists: ['soul'] }, 'ip', now)).message, /first name/, 'the Soul Tribe needs a name');
  assert.equal((await M.signup(env.DB, env, { email: 'a@b.co', lists: ['luoh'] }, 'ip', now)).ok, false, 'the old luoh tick is gone');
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
  assert.equal(off.on, false); assert.deepEqual(off.lists.map((l) => l.id), ['services', 'directory', 'soul']);
  const { m, env } = setup();
  const post = (body, origin = 'https://www.nrnszn.com') => onRequestPost({ env, request: new Request('https://www.nrnszn.com/api/mailing', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' }, body: JSON.stringify(body) }) });
  assert.equal((await post({ action: 'signup', email: 'a@b.co', lists: ['services'] }, 'https://evil.example')).status, 403);
  assert.equal((await onRequestPost({ env: {}, request: new Request('https://www.nrnszn.com/api/mailing', { method: 'POST', body: '{}' }) })).status, 503);
  const r = await post({ action: 'signup', email: 'a@b.co', lists: ['services', 'directory'] });
  assert.equal(r.status, 200);
  const c = await (await post({ action: 'confirm', ...confirmBody(linkIn(m.sent[0])) })).json();
  assert.equal(c.ok, true); assert.deepEqual(c.lists, ['services', 'directory']); assert.deepEqual(c.handed, { directory: true });
  assert.equal((await post({ action: 'confirm', e: 'a@b.co', l: 'services', x: '9999999999', t: 'x' })).status, 400);
  const sub = await allSubmissions(env);
  assert.equal(sub.mailing.ok, true); assert.equal(sub.mailing.counts.active, 1); assert.equal(sub.mailing.counts.directory, 1); assert.equal(sub.mailing.counts.soul, 0); assert.equal(sub.mailing.counts.waiting, 0);
  assert.equal(sub.mailing.rows[0].email, 'a@b.co');
});

test('NuDirectory tick: confirmed people go on the Monday Roundup; leaving it here takes them off; a failed hand-off waits and is retried', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const go = async (email, lists, name = '') => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, email, lists, name, now))), now);
  const c = await go('d@b.co', ['directory']);
  assert.deepEqual(c.handed, { directory: true });
  assert.equal(m.dir.length, 1); assert.match(m.dir[0].url, /\/rest\/v1\/rpc\/subscribe$/); assert.deepEqual(m.dir[0].body, { p_email: 'd@b.co', p_lists: ['shows'] });
  await go('d@b.co', ['directory', 'services']);
  assert.equal(m.dir.length, 1, 'never handed over twice');
  const mu = new URL(c.manage), e = mu.searchParams.get('e'), t = mu.searchParams.get('t');
  assert.deepEqual((await M.setPrefs(env.DB, env, { e, t, lists: ['services'] })).lists, ['services']);
  assert.match(m.dir[1].url, /unsubscribe_roundup$/, 'unticking the Roundup takes them off NuDirectory too');
  // NuDirectory and Soul Vault down: the person is still saved, and the hand-off waits
  m.down.directory = true; m.down.soul = true;
  const w = await go('w@b.co', ['directory', 'soul'], 'Wes');
  assert.equal(w.ok, true); assert.deepEqual(w.handed, { directory: false, soul: false });
  let sub = await M.mailingList(env);
  assert.equal(sub.counts.waiting, 1); assert.deepEqual(sub.rows.find((r) => r.email === 'w@b.co').waiting, ['directory', 'soul']);
  assert.deepEqual(await M.retryHandOffs(env, now), { ok: true, tried: 1, done: 0, failed: 1, left: 1 });
  m.down.directory = false; m.down.soul = false;
  assert.deepEqual(await M.retryHandOffs(env, now), { ok: true, tried: 1, done: 1, failed: 0, left: 0 });
  sub = await M.mailingList(env);
  assert.equal(sub.counts.waiting, 0);
  assert.equal(m.soul.at(-1).args[0].firstName, 'Wes');
});

test('Nicólas Soul tick: once in the Soul Tribe it stays (Soul Vault e-mails carry the unsubscribe); turning it on later needs a name', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const go = async (email, lists, name = '') => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, email, lists, name, now))), now);
  const c = await go('s@b.co', ['soul', 'services'], 'Sol');
  const mu = new URL(c.manage), e = mu.searchParams.get('e'), t = mu.searchParams.get('t');
  const r = await M.setPrefs(env.DB, env, { e, t, lists: ['services'] });
  assert.deepEqual(r.lists, ['services', 'soul']); assert.equal(r.soulLocked, true);
  // someone who signed up without a name cannot be handed to the Soul Tribe from the manage page
  const n = await go('n@b.co', ['services']);
  const nu = new URL(n.manage);
  assert.match((await M.setPrefs(env.DB, env, { e: nu.searchParams.get('e'), t: nu.searchParams.get('t'), lists: ['services', 'soul'] })).message, /first name/);
  assert.equal(m.soul.length, 1);
});

test('an older table (with the luoh column, without the hand-off columns) is brought up to date and keeps working', async () => {
  const { env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  await env.DB.prepare(`CREATE TABLE mailing_list (email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', services INTEGER NOT NULL DEFAULT 0, luoh INTEGER NOT NULL DEFAULT 0,
    directory INTEGER NOT NULL DEFAULT 0, soul INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, joined_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, left_at INTEGER)`).run();
  await env.DB.prepare(`INSERT INTO mailing_list (email, name, services, luoh, joined_at, updated_at) VALUES ('old@b.co', '', 1, 1, ?, ?)`).bind(now, now).run();
  const sub = await M.mailingList(env);
  assert.deepEqual(sub.rows[0].lists, ['services'], 'the luoh tick is no longer shown');
  const c = await M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, 'old@b.co', ['directory'], '', now))), now);
  assert.deepEqual(c.lists, ['services', 'directory']);
});

test('the NuRenaissance newsletter: only the NuRenaissance tick, each with their own unsubscribe link, daily portions, never twice', async () => {
  const { m, env } = setup(), now = Date.UTC(2026, 11, 19, 15);
  const go = async (email, lists) => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, email, lists, '', now))), now);
  for (let i = 0; i < N.NEWS_PER_DAY + 5; i++) await go(`p${i}@b.co`, ['services']);
  await go('dir-only@b.co', ['directory']);
  const left = await go('left@b.co', ['services']); const lu = new URL(left.manage);
  await M.setPrefs(env.DB, env, { e: lu.searchParams.get('e'), t: lu.searchParams.get('t'), lists: [] });
  assert.throws(() => N.cleanIssue({ subject: '', body: 'x' }), /subject/);
  assert.throws(() => N.cleanIssue({ subject: 's', body: 'x', link: 'javascript:alert(1)' }), /https/);
  const issue = { subject: 'New: <b>photo</b> days', body: 'Hello <script>x</script>\n\nSecond paragraph.', link: 'https://www.nrnszn.com/services', linkLabel: 'See services' };
  const st = await N.newsStatus(env, now);
  assert.equal(st.people, N.NEWS_PER_DAY + 5); assert.equal(st.today, N.NEWS_PER_DAY);
  // a test goes to Nick only
  const t = await N.newsTest(env, issue);
  const test1 = m.sent.at(-1).body; assert.deepEqual(test1.to, [t.sentTo]); assert.match(test1.subject, /^\[Test\] /);
  const before = m.sent.length;
  const r1 = await N.newsSend(env, { input: issue }, now);
  assert.equal(r1.sent, N.NEWS_PER_DAY); assert.equal(r1.left, 5); assert.equal(r1.limitReached, true);
  const mails = m.sent.slice(before);
  assert.ok(mails.every((x) => x.batch && /emails\/batch$/.test(x.url)), 'sent with the batch call');
  assert.ok(!mails.some((x) => ['dir-only@b.co', 'left@b.co'].includes(x.body.to[0])), 'only active NuRenaissance subscribers');
  const one = mails[0].body;
  assert.doesNotMatch(one.html, /<script>|<b>photo/, 'what Nick typed is escaped');
  const manage = /<([^>]+)>/.exec(one.headers['List-Unsubscribe'])[1];
  assert.equal(new URL(manage).searchParams.get('e'), one.to[0], 'their own manage link');
  assert.ok(one.html.includes(manage.replace(/&/g, '&amp;')), 'and visible in the e-mail');
  assert.equal((await N.newsSend(env, { id: r1.id }, now + 3600e3)).sent, 0, 'nothing more today');
  const r2 = await N.newsSend(env, { id: r1.id }, now + 86400e3 + 1000);
  assert.equal(r2.sent, 5); assert.equal(r2.left, 0);
  const to = m.sent.slice(before).map((x) => x.body.to[0]);
  assert.equal(new Set(to).size, to.length, 'nobody got it twice');
  // Resend refusing: nothing counted as sent, so it can be tried again
  m.down.resend = true;
  await assert.rejects(N.newsSend(env, { input: { subject: 'Two', body: 'b' } }, now + 3 * 86400e3), /Resend/);
  m.down.resend = false;
  const st2 = await N.newsStatus(env, now + 3 * 86400e3);
  assert.equal(st2.issues[0].sent, 0); assert.equal(st2.issues[0].left, N.NEWS_PER_DAY + 5);
});

test('/api/admin: the newsletter and the retry button need the admin sign-in', async () => {
  const { adminPost } = await import('../src/edge/admin.js');
  const { env } = setup();
  const res = await adminPost({ env: { ...env, ADMIN_PASSWORD: 'a-long-admin-password' }, request: new Request('https://www.nrnszn.com/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://www.nrnszn.com' }, body: JSON.stringify({ action: 'news-send', news: { subject: 's', body: 'b' } }) }) });
  assert.equal(res.status, 401);
});

test('NuCommunity in Resend: confirmed NuRenaissance ticks join the segment, unticking leaves it, others never go in, old subscribers copy over from /admin', async () => {
  const SEG = M.NUCOMMUNITY_SEGMENT;
  const calls = [], m = mailer();
  let existing = new Set(), down = false;
  const f = async (url, init = {}) => {
    if (!/api\.resend\.com\/contacts/.test(url)) return m.f(url, init);
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, auth: init.headers.authorization });
    if (down) return new Response('{}', { status: 500 });
    if (url.endsWith('/contacts') && init.method === 'POST') { const b = JSON.parse(init.body); if (existing.has(b.email)) return new Response('{}', { status: 409 }); existing.add(b.email); return Response.json({ id: 'c1' }); }
    return Response.json({ ok: true });
  };
  const env = { DB: fakeD1(), MAILING_SECRET: 'a-long-test-secret-123', RESEND_API_KEY: 're_x', RESEND_NUCOMMUNITY_SEGMENT: 'off', __fetch: f };
  const now = Date.UTC(2026, 11, 26, 15);
  const go = async (email, lists, name = '') => M.confirm(env.DB, env, confirmBody(new URL(await M.confirmUrl(env, email, lists, name, now))), now);
  // before the segment is set: nothing goes to Resend contacts, and nobody shows as waiting for it
  await go('early@b.co', ['services']);
  assert.equal(calls.length, 0);
  assert.deepEqual((await M.mailingList(env)).rows[0].waiting, []);
  delete env.RESEND_NUCOMMUNITY_SEGMENT;   // the built-in NuCommunity segment
  // a Roundup-only sign-up never goes into NuCommunity
  await go('roundup@b.co', ['directory']);
  assert.equal(calls.length, 0);
  // a new NuCommunity sign-up becomes a contact in the segment, with the first name, and is never marked unsubscribed or resubscribed
  const c = await go('nu@b.co', ['services'], 'Nia');
  assert.equal(c.handed.services, true);
  assert.deepEqual(calls[0].body, { email: 'nu@b.co', first_name: 'Nia', segments: [{ id: SEG }] });
  assert.equal(calls[0].auth, 'Bearer re_x');
  await go('nu@b.co', ['services']);
  assert.equal(calls.length, 1, 'never added twice');
  // someone already in Resend (say, on the Roundup) is added to the segment instead
  existing.add('both@b.co');
  await go('both@b.co', ['services', 'directory']);
  assert.match(calls.at(-1).url, new RegExp(`/contacts/both%40b\\.co/segments/${SEG}$`)); assert.equal(calls.at(-1).method, 'POST');
  // unticking NuRenaissance Media takes them out of the segment (only that segment)
  const mu = new URL(c.manage);
  await M.setPrefs(env.DB, env, { e: mu.searchParams.get('e'), t: mu.searchParams.get('t'), lists: [] });
  assert.equal(calls.at(-1).method, 'DELETE'); assert.match(calls.at(-1).url, new RegExp(`/contacts/nu%40b\\.co/segments/${SEG}$`));
  // the person who signed up before the segment existed waits, and /admin's retry copies them over
  let list = await M.mailingList(env);
  assert.deepEqual(list.rows.find((r) => r.email === 'early@b.co').waiting, ['services']);
  down = true;
  assert.deepEqual(await M.retryHandOffs(env, now), { ok: true, tried: 1, done: 0, failed: 1, left: 1 });
  down = false;
  assert.deepEqual(await M.retryHandOffs(env, now), { ok: true, tried: 1, done: 1, failed: 0, left: 0 });
  assert.deepEqual(calls.at(-1).body, { email: 'early@b.co', segments: [{ id: SEG }] });
  // a malformed segment id switches it off
  assert.equal(M.nuSegment({ ...env, RESEND_NUCOMMUNITY_SEGMENT: 'x' }), '');
});
