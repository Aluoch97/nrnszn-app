// /admin > Submissions (src/edge/submissions.js): survey subscribers from a fake Google Sheet, Certified artists from a fake Certified server.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { surveySubscribers, certifiedSubmissions, directorySubscribers, DIRECTORY_FN, soulFans, SOUL_API, allSubmissions, parseSubscribers, cleanCertified, CERTIFIED_WIDGET, surveyReady, certifiedReady } from '../src/edge/submissions.js';
import { adminGet, makeToken, setupChecklist } from '../src/edge/admin.js';
import { forgetToken, SHEETS_SCOPE } from '../src/edge/google.js';

let pem, calls, sheetStatus, certReply, scopes, dirReply, soulReply;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
before(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
});
const env = () => ({ SURVEY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'svc@nrn.iam.gserviceaccount.com', private_key: pem }), CERTIFIED_HOST_KEY: 'host-passcode-123', SOUL_FANS_KEY: 's'.repeat(40), DIRECTORY_SUBSCRIBERS_KEY: 'd'.repeat(40), ADMIN_PASSWORD: 'a-long-admin-password' });
const SUBS = [['Timestamp', 'Name', 'Email', 'Status', 'Unsubscribed Date'], ['2026-11-02 10:00', 'Jo <b>Fan</b>', 'JO@Example.com', 'Subscribed', ''], ['2026-10-01 09:00', 'Ann', 'ann@example.com', 'Unsubscribed', '2026-11-01'], ['x', 'No mail', 'not-an-email', '', '']];
const SERVICE = [['Timestamp', 'Name', 'Email', 'Status', 'Unsubscribed Date'], ['2026-11-10 12:00', 'Cy', 'cy@example.com', 'Subscribed', '']];
const ARTIST = { id: 7, created_at: '2026-11-20T10:00:00Z', artist: 'DJ <i>X</i>', contact_name: 'Dee', email: 'dee@example.com', phone: '555', city: 'Atlanta', genre: 'Rap', music_link: 'https://x.example/m', instagram: '@dj', about: 'Hello', status: 'new' };

beforeEach(() => {
  soulReply = () => json({ ok: true, rows: [{ email: 'Ana@Example.com', name: 'Ana <b>Lee</b>', city: 'Nashville', since: '2026-11-01T00:00:00Z', consent: true, news: true, source: '/join' }, { email: 'bye@example.com', name: '', consent: true, news: false }, { email: 'not-an-email', consent: true, news: true }] });
  forgetToken(); calls = []; scopes = []; sheetStatus = 200; dirReply = () => json({ ok: true, rows: [{ email: 'Jo@Example.com', lists: ['Roundup: shows', 'Alerts: Studios'], active: true, since: '2026-11-02T10:00:00Z' }, { email: 'gone@example.com', lists: ['Roundup: unsubscribed'], active: false, since: '2026-10-01T10:00:00Z' }, { email: 'bad', lists: [], active: true, since: '' }] }); certReply = () => json({ ok: true, data: [ARTIST], counts: { new: 1, starred: 2 } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); calls.push(u.href);
    if (u.href === 'https://oauth2.googleapis.com/token') {
      scopes.push(JSON.parse(Buffer.from(new URLSearchParams(String(init.body)).get('assertion').split('.')[1], 'base64url').toString()).scope);
      return json({ access_token: 'tok', expires_in: 3600 });
    }
    if (u.hostname === 'sheets.googleapis.com') { assert.equal(init.method || 'GET', 'GET', 'the sheet is only read'); return sheetStatus === 200 ? json({ valueRanges: [{ values: SUBS }, { values: SERVICE }] }) : json({}, sheetStatus); }
    if (u.href === SOUL_API) { const b = JSON.parse(init.body); assert.equal(b.fn, 'fansRead', 'only the read call is made'); assert.deepEqual(b.args, ['s'.repeat(40)]); return soulReply(); }
    if (u.href === DIRECTORY_FN) { assert.equal(JSON.parse(init.body).key, 'd'.repeat(40)); return dirReply(); }
    if (u.href === CERTIFIED_WIDGET) { const b = JSON.parse(init.body); assert.equal(b.action, 'submissions_list', 'only the list is ever asked'); assert.equal(b.key, 'host-passcode-123'); return certReply(); }
    throw new Error('unexpected ' + u.href);
  };
});

test('survey subscribers: both lists, newest first, bad e-mails skipped, read-only scope, text kept as text', async () => {
  const r = await surveySubscribers(env());
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.email), ['cy@example.com', 'jo@example.com', 'ann@example.com']);
  assert.deepEqual(r.counts, { active: 2, left: 1 }); assert.equal(r.rows[1].name, 'Jo <b>Fan</b>'); assert.equal(r.rows[2].active, false); assert.equal(r.rows[2].left, '2026-11-01');
  assert.equal(r.rows[0].list, 'Service survey'); assert.deepEqual(scopes, [SHEETS_SCOPE], 'read-only Google permission');
});
test('survey subscribers: not set up, Google trouble and a sheet with no tabs yet are each said plainly', async () => {
  assert.equal((await surveySubscribers({})).off, true);
  sheetStatus = 500; const bad = await surveySubscribers(env()); assert.equal(bad.ok, false); assert.match(bad.message, /Google did not answer/);
  sheetStatus = 400; const none = await surveySubscribers(env()); assert.equal(none.ok, true); assert.deepEqual(none.rows, []);
});
test('parseSubscribers reads columns by heading name and ignores a sheet without an e-mail column', () => {
  assert.equal(parseSubscribers([['Email', 'Name'], ['a@b.co', 'A']], 'L')[0].name, 'A');
  assert.deepEqual(parseSubscribers([['Name'], ['A']], 'L'), []); assert.deepEqual(parseSubscribers(undefined, 'L'), []);
});
test('certified submissions: cleaned rows and counts; only submissions_list is called', async () => {
  const r = await certifiedSubmissions(env());
  assert.equal(r.ok, true); assert.equal(r.rows[0].artist, 'DJ <i>X</i>'); assert.equal(r.rows[0].city, 'Atlanta'); assert.deepEqual(r.counts, { new: 1, starred: 2, archived: 0 });
  assert.equal(cleanCertified({ status: 'weird' }).status, 'new'); assert.equal(cleanCertified({ about: 'a\u0000b' }).about, 'a b');
});
test('certified submissions: no passcode, refused passcode, paused server and network errors give plain messages', async () => {
  assert.equal((await certifiedSubmissions({})).off, true); assert.equal(certifiedReady({ CERTIFIED_HOST_KEY: 'short' }), false);
  certReply = () => json({ ok: false, error: 'host only' }); assert.match((await certifiedSubmissions(env())).message, /refused the passcode/);
  certReply = () => json({}, 402); assert.match((await certifiedSubmissions(env())).message, /paused/);
  certReply = () => { throw new Error('down'); }; assert.match((await certifiedSubmissions(env())).message, /Could not reach Certified/);
});
test('NuDirectory subscribers: rows cleaned, bad e-mails dropped, counts; each failure says what to fix', async () => {
  const r = await directorySubscribers(env());
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.email), ['jo@example.com', 'gone@example.com']); assert.deepEqual(r.counts, { active: 1, left: 1 });
  assert.equal((await directorySubscribers({})).off, true); assert.equal((await directorySubscribers({ DIRECTORY_SUBSCRIBERS_KEY: 'short' })).off, true);
  dirReply = () => json({}, 401); assert.match((await directorySubscribers(env())).message, /refused the key/);
  dirReply = () => json({}, 404); assert.match((await directorySubscribers(env())).message, /not deployed/);
  dirReply = () => json({}, 503); assert.match((await directorySubscribers(env())).message, /not set up on its side/);
  dirReply = () => { throw new Error('down'); }; assert.match((await directorySubscribers(env())).message, /Could not reach NuDirectory/);
});
test('Soul Tribe: rows cleaned, bad e-mails dropped, only news+consent counts as subscribed; each failure says what to fix', async () => {
  const r = await soulFans(env());
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.email), ['ana@example.com', 'bye@example.com']); assert.deepEqual(r.counts, { active: 1, left: 1 }); assert.equal(r.rows[0].name, 'Ana <b>Lee</b>');
  assert.equal((await soulFans({})).off, true); assert.equal((await soulFans({ SOUL_FANS_KEY: 'short' })).off, true);
  soulReply = () => json({ ok: false, error: 'Not allowed.' }, 401); assert.match((await soulFans(env())).message, /refused the key/);
  soulReply = () => json({ ok: false, error: 'not-set-up' }, 503); assert.match((await soulFans(env())).message, /not set up on its side/);
  soulReply = () => json({ ok: false, error: 'Unknown function: fansRead' }); assert.match((await soulFans(env())).message, /does not have the fan-list call/);
  soulReply = () => { throw new Error('down'); }; assert.match((await soulFans(env())).message, /Could not reach Soul Vault/);
});
test('one list failing does not hide the other', async () => {
  sheetStatus = 500; const r = await allSubmissions(env());
  assert.equal(r.surveys.ok, false); assert.equal(r.certified.ok, true); assert.equal(r.directory.ok, true);
  assert.equal(surveyReady(env()), true);
});
test('the admin API gives the lists only to a signed-in admin, and the checklist names the Certified passcode (yes/no only)', async () => {
  const e = env(); const get = (headers) => adminGet({ request: new Request('https://www.nrnszn.com/api/admin?section=submissions', { headers }), env: e });
  assert.equal((await get({ authorization: 'Bearer nope' })).status, 401);
  const ok = await (await get({ authorization: 'Bearer ' + (await makeToken(e)) })).json();
  assert.equal(ok.ok, true); assert.equal(ok.certified.ok, true); assert.equal(ok.surveys.rows.length, 3); assert.equal(ok.directory.rows.length, 2); assert.equal(ok.soul.rows.length, 2);
  const item = setupChecklist(e).flatMap((g) => g.items).find((i) => i.name === 'CERTIFIED_HOST_KEY');
  assert.equal(item.present, true); assert.equal(JSON.stringify(setupChecklist(e)).includes('host-passcode-123'), false, 'never the value'); assert.equal(JSON.stringify(setupChecklist(e)).includes('ddddd'), false);
});

test('the setup checklist says why a secret is missing: a similar name, an empty value, or no such variable (names only, never values)', () => {
  const find = (e) => setupChecklist(e).flatMap((g) => g.items).find((i) => i.name === 'DIRECTORY_SUBSCRIBERS_KEY');
  assert.equal(find({ ADMIN_PASSWORD: 'x' }).present, false);
  assert.match(find({ DIRECTORY_SUBSCRIBER_KEY: 'secretvalue-123' }).hint, /not the same name/);
  assert.match(find({ DIRECTORY_SUBSCRIBERS_KEY: '   ' }).hint, /value is empty/);
  assert.match(find({}).hint, /no variable with this name/);
  assert.equal(find({ DIRECTORY_SUBSCRIBERS_KEY: 'd'.repeat(40) }).present, true);
  assert.equal(find({ DIRECTORY_SUBSCRIBERS_KEY: 'd'.repeat(40) }).hint, undefined);
  assert.equal(JSON.stringify(setupChecklist({ DIRECTORY_SUBSCRIBER_KEY: 'secretvalue-123' })).includes('secretvalue-123'), false, 'never a value');
});
