// The shared e-mail sender (src/edge/mailer.js): AWS Signature V4 against Amazon's published test vector, the SES request shape,
// the Resend default, the automatic fallback, and batches. No network (env.__fetch is a stand-in).
import test from 'node:test';
import assert from 'node:assert/strict';
import { signAws, sendMessage, sendMessages, mailReady, mailProvider } from '../src/edge/mailer.js';

test('SigV4 matches the published AWS "get-vanilla" test vector', async () => {
  const h = await signAws({ method: 'GET', host: 'example.amazonaws.com', path: '/', region: 'us-east-1', service: 'service', body: '', contentType: null,
    accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', now: new Date('2015-08-30T12:36:00Z') });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31');
});

const calls = () => { const c = []; return { c, f: (status = 200) => async (url, init) => { c.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }); return new Response('{}', { status }); } }; };
const M = { from: 'NuRenaissance <survey@mail.nrnszn.com>', to: 'a@b.co', subject: 'Hi\nthere', html: '<p>x</p>', text: 't', replyTo: 'me@x.co', headers: { 'List-Unsubscribe': '<https://x>' } };
const SES = { MAIL_PROVIDER: 'ses', AWS_ACCESS_KEY_ID: 'AKIAX', AWS_SECRET_ACCESS_KEY: 'sek', RESEND_API_KEY: 're_x' };

test('default is Resend and its request shape is unchanged', async () => {
  const k = calls(); const r = await sendMessage({ RESEND_API_KEY: ' re_x ', __fetch: k.f() }, M);
  assert.equal(r.provider, 'resend'); assert.equal(k.c[0].url, 'https://api.resend.com/emails'); assert.equal(k.c[0].headers.authorization, 'Bearer re_x');
  assert.deepEqual(k.c[0].body.to, ['a@b.co']); assert.equal(k.c[0].body.reply_to, 'me@x.co'); assert.equal(k.c[0].body.subject, 'Hi there');
});
test('AWS keys alone do nothing until MAIL_PROVIDER=ses', async () => {
  const k = calls(); const env = { ...SES, MAIL_PROVIDER: '', __fetch: k.f() };
  assert.equal(mailProvider(env), 'resend'); await sendMessage(env, M); assert.match(k.c[0].url, /resend/);
  assert.equal(mailReady({ MAIL_PROVIDER: 'ses' }), false); assert.equal(mailReady({}), false);
});
test('SES: signed request to the v2 API with the right fields and config set', async () => {
  const k = calls(); const env = { ...SES, AWS_REGION: 'us-west-2', SES_CONFIG_SET: 'nrn', __fetch: k.f() };
  const r = await sendMessage(env, M); assert.equal(r.provider, 'ses');
  assert.equal(k.c[0].url, 'https://email.us-west-2.amazonaws.com/v2/email/outbound-emails');
  assert.match(k.c[0].headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAX\/\d{8}\/us-west-2\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/);
  const b = k.c[0].body; assert.equal(b.FromEmailAddress, M.from); assert.deepEqual(b.Destination.ToAddresses, ['a@b.co']); assert.deepEqual(b.ReplyToAddresses, ['me@x.co']);
  assert.equal(b.ConfigurationSetName, 'nrn'); assert.equal(b.Content.Simple.Subject.Data, 'Hi there'); assert.equal(b.Content.Simple.Body.Html.Data, '<p>x</p>');
  assert.deepEqual(b.Content.Simple.Headers, [{ Name: 'List-Unsubscribe', Value: '<https://x>' }]);
});
test('SES refusal falls back to Resend, unless MAIL_FALLBACK=off or there is no Resend key', async () => {
  const fail = async (url, init) => (String(url).includes('amazonaws') ? new Response('not verified', { status: 400 }) : new Response('{}', { status: 200 }));
  const r = await sendMessage({ ...SES, __fetch: fail }, M); assert.equal(r.provider, 'resend'); assert.equal(r.fellBack, true);
  await assert.rejects(sendMessage({ ...SES, MAIL_FALLBACK: 'off', __fetch: fail }, M), /SES answered 400/);
  await assert.rejects(sendMessage({ ...SES, RESEND_API_KEY: '', __fetch: fail }, M), /SES answered 400/);
});
test('batches: Resend is one request; SES is one each and reports which went out', async () => {
  const k = calls(); const msgs = [M, { ...M, to: 'c@d.co' }];
  assert.deepEqual(await sendMessages({ RESEND_API_KEY: 'k', __fetch: k.f() }, msgs), [true, true]); assert.equal(k.c.length, 1); assert.match(k.c[0].url, /emails\/batch/); assert.equal(k.c[0].body.length, 2);
  const k2 = calls(); assert.deepEqual(await sendMessages({ ...SES, __fetch: k2.f() }, msgs), [true, true]); assert.equal(k2.c.length, 2);
  const bad = async (url, init) => (JSON.parse(init.body).Destination?.ToAddresses[0] === 'c@d.co' ? new Response('no', { status: 400 }) : new Response('{}', { status: 200 }));
  assert.deepEqual(await sendMessages({ ...SES, MAIL_FALLBACK: 'off', __fetch: bad }, msgs), [true, false]);
});

import { surveyReady } from '../src/edge/survey-api.js';
test('the survey needs a way to send e-mail: a Resend key, or SES switched on with its keys', () => {
  const base = { SURVEY_SERVICE_ACCOUNT_JSON: 'x', SURVEY_UNSUB_SECRET: 's' };
  assert.equal(surveyReady(base), false);
  assert.equal(surveyReady({ ...base, RESEND_API_KEY: 'k' }), true);
  assert.equal(surveyReady({ ...base, MAIL_PROVIDER: 'ses', AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' }), true);
  assert.equal(surveyReady({ ...base, MAIL_PROVIDER: 'ses', AWS_ACCESS_KEY_ID: 'a' }), false);
});
