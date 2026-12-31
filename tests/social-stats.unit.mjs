import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './_d1.mjs';
import { readSocial, maybeReadSocial, socialIn, threadsToken, PAGES, ensureSocial } from '../src/edge/social-stats.js';
import { scorecard } from '../src/edge/scorecard.js';

const at = (s) => Date.parse(s);
function fakeMeta() {
  const w = { calls: [], igFollowers: 100, fbFollowers: 50, thFollowers: 20, failFb: false, renewed: 0 };
  const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
  w.fetch = async (url) => {
    const u = new URL(url), path = u.pathname;
    w.calls.push(path);
    if (path === '/refresh_access_token') { w.renewed++; return ok({ access_token: 'renewed-' + w.renewed, expires_in: 5184000 }); }
    if (u.host === 'graph.threads.net') {
      if (path.endsWith('/threads')) return ok({ data: [{ id: 't1', timestamp: '2027-01-05T10:00:00+0000', media_type: 'TEXT_POST' }, { id: 't2', timestamp: '2027-01-05T11:00:00+0000', media_type: 'REPOST_FACADE' }] });
      return ok({ data: [{ name: 'followers_count', total_value: { value: w.thFollowers } }] });
    }
    if (path.endsWith('/published_posts')) return ok({ data: [{ id: 'p1', created_time: '2027-01-06T10:00:00+0000' }] });
    if (path.endsWith('/media')) return ok({ data: [{ id: 'm1', timestamp: '2027-01-07T10:00:00+0000' }, { id: 'm0', timestamp: '2026-12-01T10:00:00+0000' }] });
    if (path.includes('/ig-')) return ok({ followers_count: w.igFollowers });
    const id = path.split('/').pop();
    if (w.failFb && id === PAGES[1].page) return new Response(JSON.stringify({ error: { message: 'Error validating access token' } }), { status: 400 });
    return ok({ access_token: 'page-token', followers_count: w.fbFollowers, instagram_business_account: { id: 'ig-' + id } });
  };
  return w;
}
const make = (w, extra = {}) => ({ COMMAND_CENTER: '1', DB: fakeD1(), META_ACCESS_TOKEN: 'secret-meta', THREADS_TOKEN_NRN: 'secret-threads', __fetch: w.fetch, ...extra });

test('social numbers: off without the flag or a token', async () => {
  const w = fakeMeta();
  assert.equal((await maybeReadSocial({ DB: fakeD1(), META_ACCESS_TOKEN: 'x', __fetch: w.fetch })).reason, 'off');
  assert.equal((await maybeReadSocial({ COMMAND_CENTER: '1', DB: fakeD1(), __fetch: w.fetch })).reason, 'off');
  assert.equal(w.calls.length, 0);
});

test('social numbers: followers gained and posts counted once, reposts left out, one failing account does not stop the rest', async () => {
  const w = fakeMeta(), env = make(w);
  await readSocial(env, at('2027-01-03T12:00:00Z'));
  w.igFollowers = 110; w.fbFollowers = 48; w.thFollowers = 25; w.failFb = true;
  await readSocial(env, at('2027-01-09T12:00:00Z'));
  const r = await socialIn(env.DB, at('2027-01-04T06:00:00Z'), at('2027-01-11T06:00:00Z'));
  const by = Object.fromEntries(r.by.map((x) => [x.src, x]));
  assert.equal(by['ig:nrn'].gained, 10); assert.equal(by['fb:nrn'].gained, -2); assert.equal(by['th:nrn'].gained, 5);
  assert.equal(by['ig:soul'].failing, true); assert.equal(by['fb:soul'].failing, true);
  assert.equal(by['th:nrn'].posts, 1, 'the repost is not counted');
  assert.equal(by['ig:nrn'].posts, 1, 'the December post is outside the week');
  assert.equal(r.followers, 13);
  const kept = JSON.stringify((await env.DB.prepare('SELECT * FROM cc_social_state').all()).results);
  assert.doesNotMatch(kept, /secret-/, 'no token in saved errors');
});

test('social numbers: nothing read yet is unknown, not zero', async () => {
  const env = make(fakeMeta());
  await ensureSocial(env.DB);
  assert.deepEqual(await socialIn(env.DB, 0, 1), { followers: null, posts: null, since: null, by: [] });
});

test('Threads tokens renew weekly, and a newly pasted one replaces the saved copy', async () => {
  const w = fakeMeta(), env = make(w);
  await ensureSocial(env.DB);
  const p = PAGES[0], t0 = at('2027-01-01T00:00:00Z'), day = 86400_000;
  assert.equal(await threadsToken(env, p, t0), 'secret-threads');
  assert.equal(await threadsToken(env, p, t0 + day / 2), 'secret-threads'); assert.equal(w.renewed, 0, 'Meta refuses a renewal under a day old');
  assert.equal(await threadsToken(env, p, t0 + 2 * day), 'renewed-1');
  assert.equal(await threadsToken(env, p, t0 + 5 * day), 'renewed-1');
  assert.equal(await threadsToken(env, p, t0 + 10 * day), 'renewed-2');
  env.THREADS_TOKEN_NRN = 'pasted-again';
  assert.equal(await threadsToken(env, p, t0 + 11 * day), 'pasted-again');
});

test('the scorecard shows the social tiles with each account, and says so when not connected', async () => {
  const w = fakeMeta(), env = make(w);
  const now = at('2027-01-09T12:00:00Z');
  await readSocial(env, at('2027-01-03T12:00:00Z'));
  w.igFollowers = 110;
  await readSocial(env, now);
  const m = Object.fromEntries((await scorecard(env, 'week', '2027-01-04', now)).metrics.map((x) => [x.key, x]));
  assert.equal(m.social_followers.value, 20);
  assert.match(m.social_followers.note, /Instagram NuRenaissance \+10/);
  assert.equal(m.social_posts.value, 5);
  const none = Object.fromEntries((await scorecard({ COMMAND_CENTER: '1', DB: fakeD1() }, 'week', '2027-01-04', now)).metrics.map((x) => [x.key, x]));
  assert.equal(none.social_followers.value, null);
  assert.match(none.social_posts.note, /Connect Instagram/);
});
