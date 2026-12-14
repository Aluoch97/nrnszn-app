// Cloudflare Email Sending for one-to-one e-mails (src/edge/cf-mail.js): opt-in only when CF_EMAIL_TOKEN + CF_ACCOUNT_ID exist, the
// sign-in link and the client e-mails go to Cloudflare's REST API then (never to Resend), and without them Resend works as before.
// Fake network only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './_d1.mjs';
import { cfAddress, cloudflareMailReady, sendViaCloudflare } from '../src/edge/cf-mail.js';
import { sendMail } from '../src/edge/client-mail.js';
import { accountRequest } from '../src/edge/accounts.js';
import { setupChecklist } from '../src/edge/admin.js';

const net = (status = 200) => { const calls = []; return { calls, f: async (url, init) => { calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }); return new Response('{"success":true}', { status }); } }; };
const CF = { CF_EMAIL_TOKEN: 'cf-token-test', CF_ACCOUNT_ID: 'acc123' };

test('switched on only when both the token and the account id exist (blank values do not count)', () => {
  assert.equal(cloudflareMailReady({}), false);
  assert.equal(cloudflareMailReady({ CF_EMAIL_TOKEN: 'x' }), false);
  assert.equal(cloudflareMailReady({ CF_ACCOUNT_ID: 'x' }), false);
  assert.equal(cloudflareMailReady({ CF_EMAIL_TOKEN: '  ', CF_ACCOUNT_ID: 'x' }), false);
  assert.equal(cloudflareMailReady(CF), true);
});

test('a named sender becomes { address, name }; a bare address stays as it is', () => {
  assert.deepEqual(cfAddress('NuRenaissance <account@mail.nrnszn.com>'), { address: 'account@mail.nrnszn.com', name: 'NuRenaissance' });
  assert.deepEqual(cfAddress('"NuRenaissance Media" <projects@mail.nrnszn.com>'), { address: 'projects@mail.nrnszn.com', name: 'NuRenaissance Media' });
  assert.equal(cfAddress('account@mail.nrnszn.com'), 'account@mail.nrnszn.com');
  assert.equal(cfAddress('<account@mail.nrnszn.com>'), 'account@mail.nrnszn.com');
});

test('the request: the account\'s send endpoint, the token as a Bearer, and the message fields', async () => {
  const n = net();
  await sendViaCloudflare({ ...CF, __fetch: n.f }, { from: 'NuRenaissance <a@mail.nrnszn.com>', to: 'x@y.co', subject: 'S', html: '<p>h</p>', text: 't', reply_to: 'support@nrnszn.com' });
  assert.equal(n.calls.length, 1);
  assert.equal(n.calls[0].url, 'https://api.cloudflare.com/client/v4/accounts/acc123/email/sending/send');
  assert.equal(n.calls[0].headers.authorization, 'Bearer cf-token-test');
  assert.deepEqual(n.calls[0].body, { from: { address: 'a@mail.nrnszn.com', name: 'NuRenaissance' }, to: ['x@y.co'], subject: 'S', html: '<p>h</p>', text: 't', reply_to: 'support@nrnszn.com' });
});

test('client e-mails go through Cloudflare when it is set up, even with a Resend key; a refusal is reported, not thrown', async () => {
  const n = net(), env = { ...CF, RESEND_API_KEY: 're_x', DB: fakeD1(), __fetch: n.f };
  const r = await sendMail(env, 'k@l.co', { subject: 'Booked', html: '<p>h</p>', text: 't' });
  assert.equal(r.sent, true);
  assert.match(n.calls[0].url, /api\.cloudflare\.com/); assert.equal(n.calls.some((c) => /resend/.test(c.url)), false);
  assert.deepEqual(n.calls[0].body.from, { address: 'projects@nrnszn.com', name: 'NuRenaissance Media' });
  assert.equal(n.calls[0].body.reply_to, 'support@nrnszn.com'); assert.deepEqual(n.calls[0].body.to, ['k@l.co']);
  const bad = net(403);
  assert.equal((await sendMail({ ...CF, DB: fakeD1(), __fetch: bad.f }, 'k@l.co', { subject: 's', html: 'h', text: 't' })).reason, 'cloudflare-403');
});

test('without Cloudflare, client e-mails still go through Resend exactly as before', async () => {
  const n = net(), env = { RESEND_API_KEY: 're_x', DB: fakeD1(), __fetch: n.f };
  assert.equal((await sendMail(env, 'k@l.co', { subject: 's', html: 'h', text: 't' })).sent, true);
  assert.equal(n.calls[0].url, 'https://api.resend.com/emails'); assert.match(n.calls[0].body.from, /projects@mail\.nrnszn\.com/);
});

test('the sign-in link: sent through Cloudflare when set up (no Resend key needed), and the sign-in page offers e-mail', async () => {
  const n = net();
  const env = { ACCOUNTS_DB: fakeD1(), NRN_ACCOUNT_SECRET: 'a-long-shared-secret-for-tests-0123', GOOGLE_CLIENT_ID: 'c.apps.googleusercontent.com', ...CF, __fetch: n.f };
  const call = (path, { method = 'GET', body, origin } = {}) => {
    const headers = {}; if (origin) headers.origin = origin; if (body !== undefined) headers['content-type'] = 'application/json';
    return accountRequest({ request: new Request(`https://www.nrnszn.com/api/account/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, params: { path: path.split('?')[0].split('/') } });
  };
  const info = await (await call('me')).json();
  assert.equal(info.email, true, 'e-mail sign-in is offered with Cloudflare alone');
  const res = await call('email', { method: 'POST', body: { email: 'Fan@Example.com' } });
  assert.equal(res.status, 200);
  assert.equal(n.calls.length, 1); assert.match(n.calls[0].url, /api\.cloudflare\.com\/client\/v4\/accounts\/acc123\/email\/sending\/send$/);
  assert.deepEqual(n.calls[0].body.from, { address: 'account@nrnszn.com', name: 'NuRenaissance' });
  assert.deepEqual(n.calls[0].body.to, ['fan@example.com']);
  assert.match(n.calls[0].body.html, /api\/account\/verify\?t=/); assert.match(n.calls[0].body.text, /api\/account\/verify\?t=/);
});

test('/admin setup checklist lists the two Cloudflare e-mail settings (yes/no only)', () => {
  const items = setupChecklist({ CF_EMAIL_TOKEN: 'x' }).flatMap((g) => g.items || []);
  const tok = items.find((i) => i.name === 'CF_EMAIL_TOKEN'), acc = items.find((i) => i.name === 'CF_ACCOUNT_ID');
  assert.equal(tok.present, true); assert.equal(acc.present, false);
});

test('an explicit sender variable still wins on the Cloudflare path', async () => {
  const n = net(), env = { ...CF, DB: fakeD1(), __fetch: n.f, PROJECTS_FROM_EMAIL: 'Studio <hi@nrnszn.com>' };
  assert.equal((await sendMail(env, 'k@l.co', { subject: 's', html: 'h', text: 't' })).sent, true);
  assert.deepEqual(n.calls[0].body.from, { address: 'hi@nrnszn.com', name: 'Studio' });
});
