// /team (src/edge/team.js): only a signed-in account whose e-mail is on TEAM_EMAILS (or ADMIN_EMAILS) gets the SOPs; the SOP
// files are bundled into the server code and the committed copy is current; the SOP reader never lets an unsafe link through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fakeD1 } from './_d1.mjs';
import { accountRequest, COOKIE } from '../src/edge/accounts.js';
import { handleTeam, teamEmails, teamOn } from '../src/edge/team.js';
import { parseSop, inline, splitFront } from '../src/lib/sopmd.js';
import { buildSops } from '../scripts/gen-sops.mjs';
import { SOPS } from '../src/edge/sops-data.js';

const SECRET = 'a-long-shared-secret-for-tests-0123', CLIENT = 'test-client.apps.googleusercontent.com';
const b64u = (b) => Buffer.from(b).toString('base64url'), enc = new TextEncoder();
async function googleKit() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const token = async (claims) => { const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })), b = b64u(JSON.stringify(claims)); return `${h}.${b}.${b64u(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, enc.encode(`${h}.${b}`))))}`; };
  return { certs: async () => ({ keys: [jwk] }), token };
}
const claims = (email) => ({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: true, name: 'Pat Doe', exp: Math.floor(Date.now() / 1000) + 600 });

async function setup(over = {}) {
  const g = await googleKit();
  const env = { ACCOUNTS_DB: fakeD1(), NRN_ACCOUNT_SECRET: SECRET, GOOGLE_CLIENT_ID: CLIENT, TEAM_EMAILS: 'Pat@Example.com, other@x.co', ADMIN_EMAILS: 'owner@example.com', __googleCerts: g.certs, ...over };
  const signIn = async (email) => {
    const r = await accountRequest({ request: new Request('https://www.nrnszn.com/api/account/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: await g.token(claims(email)) }) }), env, params: { path: ['google'] } });
    return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).find((c) => c && c.startsWith(`${COOKIE}=`) && !c.includes('Max-Age=0')).split(';')[0];
  };
  const team = async (cookie, q = '', e = env) => { const r = await handleTeam(new Request('https://www.nrnszn.com/api/team' + q, { headers: cookie ? { cookie } : {} }), e); return { status: r.status, headers: r.headers, body: await r.json() }; };
  return { env, signIn, team };
}

test('off until accounts AND a team list exist; signed out, not on the list, on the list (owner too)', async () => {
  const { env, signIn, team } = await setup();
  assert.equal((await team(null, '', { ...env, TEAM_EMAILS: '', ADMIN_EMAILS: '' })).body.mode, 'not-set-up');
  assert.equal((await team(null, '', { TEAM_EMAILS: 'a@b.co' })).body.mode, 'not-set-up', 'no accounts database');
  assert.deepEqual(teamEmails(env), ['pat@example.com', 'other@x.co', 'owner@example.com']);
  assert.equal(teamOn(env), true);
  const out = await team(null);
  assert.equal(out.body.mode, 'signed-out'); assert.equal(out.body.sops, undefined, 'no SOPs while signed out');
  assert.equal(out.headers.get('cache-control'), 'private, no-store'); assert.equal(out.headers.get('x-robots-tag'), 'noindex');
  const fan = await team(await signIn('fan@example.com'));
  assert.equal(fan.body.mode, 'not-on-team'); assert.equal(fan.body.email, 'fan@example.com'); assert.equal(fan.body.sops, undefined);
  assert.equal((await team(await signIn('fan@example.com'), '?sop=start-here')).body.sop, undefined, 'and no SOP text either');
  const pat = await signIn('pat@example.com');
  const ok = await team(pat);
  assert.equal(ok.body.ok, true); assert.equal(ok.body.name, 'Pat Doe');
  assert.ok(ok.body.sops.length >= 2); assert.equal(ok.body.sops[0].slug, 'start-here'); assert.equal(ok.body.sops[0].body, undefined, 'the list has no full text');
  const one = await team(pat, '?sop=start-here');
  assert.match(one.body.sop.body, /two-step login/);
  assert.equal((await team(pat, '?sop=nope')).status, 404);
  assert.equal((await team(await signIn('owner@example.com'))).body.ok, true, 'the owner (ADMIN_EMAILS) is always on the team');
  assert.equal((await team(pat, '', { ...env, TEAM_EMAILS: 'other@x.co' })).body.mode, 'not-on-team', 'removing an e-mail takes the access away');
  assert.equal((await team(pat.replace(/\.[\w-]+$/, '.forged'))).body.mode, 'signed-out', 'a forged cookie is nobody');
  assert.equal((await handleTeam(new Request('https://www.nrnszn.com/api/team', { method: 'POST', headers: { cookie: pat } }), env)).status, 405);
});

test('the committed SOP bundle matches sops/*.md, every SOP has its front block, and they speak as "we"', () => {
  assert.equal(readFileSync('src/edge/sops-data.js', 'utf8'), buildSops(), 'run npm run build (scripts/gen-sops.mjs) and commit src/edge/sops-data.js');
  for (const s of SOPS) { assert.ok(s.title && s.summary && /^\d{4}-\d{2}-\d{2}$/.test(s.updated)); assert.ok(parseSop(s.body).length > 3); }
  assert.throws(() => splitFront('# no front block'));
  for (const s of SOPS) assert.doesNotMatch(s.body.replace(/"[^"]*"/g, ''), /\b(I|me|my)\b(?![-'])/, `${s.slug}: we write as "we" (quoted examples aside)`);
});

test('the SOP reader: headings, lists, ticks, notes; only https or site links become links; nothing is HTML', () => {
  const b = parseSop('## Title\n\nOne\ntwo **bold** `x`.\n\n- a\n- b\n\n1. one\n2. two\n\n- [ ] tick\n- [x] done\n  more\n\n> Note: careful\n\n---\n\n<script>alert(1)</script>');
  assert.deepEqual(b.map((x) => x.type), ['h2', 'p', 'ul', 'ol', 'check', 'note', 'hr', 'p']);
  assert.deepEqual(b[1].inl, [{ t: 'text', v: 'One two ' }, { t: 'b', v: 'bold' }, { t: 'text', v: ' ' }, { t: 'code', v: 'x' }, { t: 'text', v: '.' }]);
  assert.equal(b[4].items.length, 2); assert.equal(b[4].items[1].map((p) => p.v).join(''), 'done more');
  assert.equal(b[7].inl[0].v, '<script>alert(1)</script>', 'kept as plain text; the page draws it with textContent');
  assert.deepEqual(inline('[ok](https://a.co) [site](/terms) [bad](javascript:alert(1)) [proto](//evil.co)').filter((p) => p.t === 'a').map((p) => p.href), ['https://a.co', '/terms']);
});

test('a ``` box keeps its lines exactly (for text to copy, like a message to Claude), even ones that look like Markdown', () => {
  const b = parseSop('Paste this:\n\n```\nSet up **this** site.\n- not a list\n  <b>kept</b>\n```\n\nAfter.');
  assert.deepEqual(b.map((x) => x.type), ['p', 'pre', 'p']);
  assert.equal(b[1].text, 'Set up **this** site.\n- not a list\n  <b>kept</b>');
  assert.equal(parseSop('```\nnever closed').at(-1).text, 'never closed');
});

test('no SOP text is in the public site files (it only comes from /api/team)', () => {
  if (!existsSync('dist')) return;
  const files = (d) => readdirSync(d).flatMap((n) => { const p = `${d}/${n}`; return statSync(p).isDirectory() ? files(p) : /\.(html|js|json|txt|xml|md)$/.test(n) ? [p] : []; });
  const needles = SOPS.map((s) => s.body.split('\n').find((l) => l.length > 60)).filter(Boolean);
  for (const f of files('dist')) { const t = readFileSync(f, 'utf8'); for (const n of needles) assert.ok(!t.includes(n), `${f} contains SOP text`); }
});
