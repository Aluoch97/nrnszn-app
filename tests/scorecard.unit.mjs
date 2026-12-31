// Command Center lite scorecard (src/edge/scorecard.js, scorecard-api.js, pipeline.js, cc-flag.js). Real SQLite (tests/_d1.mjs),
// synthetic data only, a fixed clock. Covers: weeks and months in a time zone (incl. daylight saving and the year turn), blank = unknown
// vs a real 0, ratios from totals, partial periods never "below", versioned targets, owner-only access, the pipeline's counted-once
// rules, follow-ups, and Services requests becoming leads only when the switch is on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeD1 } from './_d1.mjs';
import { periodFor, shiftPeriod, zoneMidnight, readValue, statusOf, winRate, profitOf, scorecard, saveEntries, saveTargets, saveZone, METRICS } from '../src/edge/scorecard.js';
import { readYoutube, maybeReadYoutube, gained } from '../src/edge/yt-stats.js';
import { commandCenterGet, commandCenterPost } from '../src/edge/scorecard-api.js';
import { setPipeline, followUps, stageHistory, SOURCES } from '../src/edge/pipeline.js';
import { saveProject, addPayment, accountsDb, projectsFor, recordRequest, sessionCookie } from '../src/edge/accounts.js';
import { adminGet, adminPost, makeToken } from '../src/edge/admin.js';
import { ensureDb } from '../src/edge/db.js';

const PASSWORD = 'a-long-admin-password';
const SECRET = 'a-long-shared-secret-for-tests-0123';
const env0 = (over = {}) => ({ DB: fakeD1(), ACCOUNTS_DB: fakeD1(), ADMIN_PASSWORD: PASSWORD, NRN_ACCOUNT_SECRET: SECRET, COMMAND_CENTER: '1', ...over });
const at = (iso) => Date.parse(iso);   // a UTC instant
// A stand-in YouTube: the channel's running totals and its newest uploads. `yt.views` / `yt.subs` can be changed between readings.
function fakeYoutube() {
  const yt = { views: 1000, subs: 200, soulViews: 500, soulSubs: 90, calls: 0, soulVideos: [{ id: 'soulsh', title: 'Soul short', pub: '2027-01-06T20:00:00Z', dur: 'PT30S' }], videos: [
    { id: 'live1', title: 'Tribe Link #1', live: '2027-01-04T02:00:00Z', dur: 'PT1H30M' },            // Jan 3, 8 PM Central
    { id: 'live2', title: 'Tribe Link #2', live: '2027-01-11T02:00:00Z', dur: 'PT1H10M' },
    { id: 'sh1', title: 'Clip one', pub: '2027-01-05T18:00:00Z', dur: 'PT45S' },
    { id: 'sh2', title: '<b>Clip two</b>', pub: '2027-01-12T18:00:00Z', dur: 'PT2M' },
    { id: 'long', title: 'A music video', pub: '2027-01-06T18:00:00Z', dur: 'PT4M10S' },
    { id: 'soon', title: 'Next stream', pub: '2027-01-20T18:00:00Z', dur: 'P0D', upcoming: true },
  ] };
  const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
  yt.fetch = async (url) => {
    yt.calls++; const u = new URL(url);
    if (u.pathname.endsWith('/channels')) return ok({ items: [
      { id: 'UCy-wvitXVh2is_RHwQBBRjQ', statistics: { viewCount: String(yt.views), subscriberCount: String(yt.subs), videoCount: '40' } },
      { id: 'UCbmmYh6O9kaXltKu5pazb6g', statistics: { viewCount: String(yt.soulViews), subscriberCount: String(yt.soulSubs), videoCount: '90' } }] });
    const list = u.searchParams.get('playlistId') === 'UUbmmYh6O9kaXltKu5pazb6g' ? yt.soulVideos : yt.videos;
    const ids = (u.searchParams.get('id') || '').split(',');
    if (u.pathname.endsWith('/playlistItems')) return ok({ items: list.map((v) => ({ status: { privacyStatus: 'public' }, contentDetails: { videoId: v.id } })) });
    if (u.pathname.endsWith('/videos')) return ok({ items: [...yt.videos, ...yt.soulVideos].filter((v) => ids.includes(v.id)).map((v) => ({ id: v.id, snippet: { title: v.title, publishedAt: v.pub || v.live, liveBroadcastContent: v.upcoming ? 'upcoming' : 'none' }, contentDetails: { duration: v.dur }, ...(v.live ? { liveStreamingDetails: { actualStartTime: v.live } } : {}) })) });
    return new Response('', { status: 404 });
  };
  return yt;
}

test('weeks run Monday to Sunday and months from the 1st, across the year turn', () => {
  assert.deepEqual(periodFor('week', '2027-01-01'), { grain: 'week', start: '2026-12-28', end: '2027-01-04', label: 'Week of Dec 28, 2026' });
  assert.equal(periodFor('week', '2027-01-04').start, '2027-01-04', 'the first Monday of 2027 starts its own week');
  assert.equal(periodFor('week', '2027-01-10').start, '2027-01-04', 'Sunday belongs to the week before it');
  assert.deepEqual(periodFor('month', '2027-01-03'), { grain: 'month', start: '2027-01-01', end: '2027-02-01', label: 'January 2027' });
  assert.equal(periodFor('month', '2026-12-31').end, '2027-01-01');
  assert.equal(periodFor('month', '2028-02-10').end, '2028-03-01');
  assert.equal(shiftPeriod(periodFor('month', '2027-01-15'), -1).start, '2026-12-01');
  assert.equal(shiftPeriod(periodFor('week', '2027-01-01'), 1).start, '2027-01-04');
});

test('local midnight in the reporting time zone, including the daylight-saving change and Eastern time', () => {
  assert.equal(new Date(zoneMidnight('2027-03-14', 'America/Chicago')).toISOString(), '2027-03-14T06:00:00.000Z', 'before the spring-forward');
  assert.equal(new Date(zoneMidnight('2027-03-15', 'America/Chicago')).toISOString(), '2027-03-15T05:00:00.000Z', 'after it');
  assert.equal(new Date(zoneMidnight('2027-11-07', 'America/Chicago')).toISOString(), '2027-11-07T05:00:00.000Z');
  assert.equal(new Date(zoneMidnight('2027-01-04', 'America/New_York')).toISOString(), '2027-01-04T05:00:00.000Z');
  assert.equal(new Date(zoneMidnight('2027-07-01', 'America/New_York')).toISOString(), '2027-07-01T04:00:00.000Z');
});

test('typed numbers: blank is unknown, 0 is zero, money in cents, rates in percent, no negatives', () => {
  assert.deepEqual(readValue('yt_views', ''), { value: null });
  assert.deepEqual(readValue('yt_views', '0'), { value: 0 });
  assert.deepEqual(readValue('yt_views', '1,250'), { value: 1250 });
  assert.deepEqual(readValue('earned', '$1,234.5'), { value: 123450 });
  assert.ok(readValue('earned', '12.345').error);
  assert.ok(readValue('yt_views', '-3').error);
  assert.deepEqual(readValue('win_rate', '20%'), { value: 0.2 });
  assert.ok(readValue('win_rate', '120').error);
  assert.ok(readValue('yt_views', '1.5').error);
  assert.ok(readValue('yt_views', '=1+1').error, 'a formula is refused');
  assert.ok(readValue('nope', '1').error);
});

test('status, win rate and profit follow the honest-number rules', () => {
  assert.equal(statusOf(null, 10, true), 'awaiting');
  assert.equal(statusOf(5, null, true), 'no_target');
  assert.equal(statusOf(5, 10, false), 'in_progress', 'a period still running is never below target');
  assert.equal(statusOf(5, 10, true), 'below');
  assert.equal(statusOf(10, 10, false), 'on_target');
  assert.equal(winRate(0, 0), null, 'no decisions = n.a., not 0%');
  assert.equal(winRate(1, 4), 0.25);
  assert.equal(profitOf(null, 100), null);
  assert.equal(profitOf(100, null), null);
  assert.equal(profitOf(100, 100), 0, 'a confirmed zero profit is 0, not unknown');
});

test('owner only: switched off = 404 with no data; no token, a wrong token or an account cookie alone = 401', async () => {
  const req = (headers = {}) => new Request('https://www.nrnszn.com/api/command-center?grain=week', { headers });
  const off = env0({ COMMAND_CENTER: '' });
  const r0 = await commandCenterGet({ request: req({ authorization: `Bearer ${await makeToken(off)}` }), env: off });
  assert.equal(r0.status, 404); assert.equal((await r0.json()).metrics, undefined);
  const env = env0();
  assert.equal((await commandCenterGet({ request: req(), env })).status, 401);
  assert.equal((await commandCenterGet({ request: req({ authorization: 'Bearer nope' }), env })).status, 401);
  const cookie = await sessionCookie(env, 'u1', 'www.nrnszn.com');
  assert.equal((await commandCenterGet({ request: req({ cookie: String(cookie).split(';')[0] }), env })).status, 401, 'a NuRenaissance account never inherits admin');
  const ok = await commandCenterGet({ request: req({ authorization: `Bearer ${await makeToken(env)}` }), env });
  assert.equal(ok.status, 200); assert.equal((await ok.json()).ok, true);
  const post = (body, headers = {}) => commandCenterPost({ request: new Request('https://www.nrnszn.com/api/command-center', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env });
  assert.equal((await post({ action: 'zone-save', zone: 'America/New_York' })).status, 401);
  assert.equal((await post({ action: 'zone-save', zone: 'America/New_York' }, { authorization: `Bearer ${await makeToken(env)}`, origin: 'https://evil.example' })).status, 403);
});

test('an empty scorecard says Awaiting data for typed numbers and counts real zeros for the automatic ones', async () => {
  const env = env0();
  const s = await scorecard(env, 'week', '', at('2027-01-06T18:00:00Z'));
  assert.equal(s.period.start, '2027-01-04'); assert.equal(s.period.complete, false); assert.equal(s.period.elapsedDays, 3);
  const m = Object.fromEntries(s.metrics.map((x) => [x.key, x]));
  assert.deepEqual(s.metrics.filter((x) => x.manual), [], 'nothing is typed in a week');
  assert.equal(m.streams.status, 'unavailable'); assert.match(m.streams.note, /YOUTUBE_API_KEY/, 'no YouTube key: says so, never a fake 0');
  assert.equal(m.inquiries.value, 0); assert.equal(m.payments.value, 0);
  assert.equal(m.win_rate.status, 'na');
  assert.equal(m.earned, undefined, 'earned revenue is monthly only');
  assert.equal(s.zone, 'America/Chicago');
  const month = await scorecard(env, 'month', '2027-01-01', at('2027-01-06T18:00:00Z'));
  const mm = Object.fromEntries(month.metrics.map((x) => [x.key, x]));
  assert.equal(mm.profit.value, null); assert.match(mm.profit.note, /earned revenue and expenses/);
  assert.deepEqual(METRICS.filter((x) => x.source === 'you').map((x) => x.key), ['earned', 'expenses'], 'only two numbers are ever typed, once a month');
  const noDb = await scorecard({ COMMAND_CENTER: '1' }, 'week', '2027-01-04', at('2027-01-06T18:00:00Z'));
  assert.ok(noDb.metrics.filter((x) => x.source === 'auto').every((x) => x.status === 'unavailable'), 'no database = Not available, never a fake zero');
});

test('a month with real activity: streams, clips, typed numbers, the pipeline, payments, profit and targets', async () => {
  const env = env0(), db = env.DB, adb = await accountsDb(env);
  const NOW = at('2027-02-03T15:00:00Z');   // January is complete
  // YouTube, read by itself: readings on Dec 31 (before January), Jan 15 and Feb 1 (after January ended).
  const yt = fakeYoutube(); env.YOUTUBE_API_KEY = 'AIzaTestKey123'; env.__fetch = yt.fetch;
  await readYoutube(env, at('2026-12-31T18:00:00Z'));
  yt.views = 3000; yt.subs = 210; yt.soulViews = 800; yt.soulSubs = 95; await readYoutube(env, at('2027-01-15T18:00:00Z'));
  yt.views = 6400; yt.subs = 230; await readYoutube(env, at('2027-02-01T12:00:00Z'));
  // Typed numbers (monthly, from the books).
  assert.equal((await saveEntries(db, 'month', '2027-01-01', { earned: '2500', expenses: '2500' })).ok, true);
  assert.equal((await saveEntries(db, 'month', '2027-01-01', { yt_views: '5400' })).ok, false, 'YouTube views are never typed');
  assert.equal((await saveEntries(db, 'month', '2027-01-02', { earned: '1' })).ok, false, 'not the first of a month');
  assert.equal((await saveEntries(db, 'week', '2027-01-04', { earned: '1' })).ok, false, 'earned revenue is not a weekly number');
  // Website visits and NuCommunity sign-ups.
  await ensureDb(db);
  const view = (iso, visitor, ref = '') => db.prepare('INSERT INTO page_views (ts, day, path, visitor, device, ref, country, region, city) VALUES (?,?,?,?,?,?,?,?,?)').bind(at(iso), iso.slice(0, 10), '/', visitor, 'phone', ref, '', '', '').run();
  await view('2027-01-05T15:00:00Z', 'v1', 'soulnicolas.com'); await view('2027-01-05T16:00:00Z', 'v1'); await view('2027-01-06T15:00:00Z', 'v1'); await view('2027-01-07T15:00:00Z', 'v2');
  await view('2027-01-01T05:30:00Z', 'v3');   // Dec 31 at 11:30 PM Central: December, not January
  await view('2027-01-09T12:00:00Z', '');      // not counted (no visitor code)
  await db.prepare('CREATE TABLE IF NOT EXISTS mailing_list (email TEXT PRIMARY KEY, services INTEGER, joined_at INTEGER)').run();
  await db.prepare('INSERT INTO mailing_list (email, services, joined_at) VALUES (?,?,?), (?,?,?)').bind('a@x.co', 1, at('2027-01-10T12:00:00Z'), 'b@x.co', 0, at('2027-01-10T12:00:00Z')).run();
  // Pipeline: 3 leads in January; 2 qualified; 1 won ($1,500), 1 lost; plus an old project decided in January that never qualified.
  const mk = async (title, total, iso) => (await saveProject(adb, { email: `${title}@x.co`, title, status: 'requested', total }, at(iso))).id;
  const p1 = await mk('alpha', 1500, '2027-01-05T15:00:00Z'), p2 = await mk('beta', 900, '2027-01-12T15:00:00Z'), p3 = await mk('gamma', 0, '2027-01-20T15:00:00Z');
  await setPipeline(adb, p1, { stage: 'lead', source: 'Tribe Link livestream' }, '2027-01-05');
  await setPipeline(adb, p1, { stage: 'qualified', source: 'Tribe Link livestream' }, '2027-01-07');
  await setPipeline(adb, p1, { stage: 'won', source: 'Tribe Link livestream' }, '2027-01-20');
  await setPipeline(adb, p2, { stage: 'proposal', source: 'YouTube' }, '2027-01-14');
  await setPipeline(adb, p2, { stage: 'lost', source: 'YouTube' }, '2027-01-28');
  await setPipeline(adb, p3, { stage: 'lead' }, '2027-01-20');
  const old = await mk('delta', 100, '2026-11-01T15:00:00Z');
  await setPipeline(adb, old, { stage: 'lost' }, '2027-01-15');
  // Payments: a deposit in January, the rest in February.
  await addPayment(adb, { projectId: p1, amount: 50, method: 'zelle', paidOn: '2027-01-20' });
  await addPayment(adb, { projectId: p1, amount: 1450, method: 'zelle', paidOn: '2027-02-02' });
  // Targets: set in December, changed for January, cleared for February.
  await saveTargets(db, 'month', '2026-12-01', { qualified: '40', earned: '4000', wins: '8' });
  await saveTargets(db, 'month', '2027-01-01', { qualified: '2' });
  await saveTargets(db, 'month', '2027-02-01', { qualified: '' });

  const s = await scorecard(env, 'month', '2027-01-01', NOW);
  const m = Object.fromEntries(s.metrics.map((x) => [x.key, x]));
  assert.equal(s.period.complete, true);
  assert.equal(m.streams.value, 2, 'both streams aired in January, Central time (Jan 3 and Jan 10, 8 PM)');
  assert.equal(m.clips.value, 3, 'Shorts of 3 minutes or less on both channels; the long video and the upcoming stream are not counted');
  assert.equal(m.yt_views.value, 2300, 'the Dec 31 reading to the last reading inside January (Jan 15); the Feb 1 reading is after January ended');
  assert.equal(m.yt_subs.value, 15, 'both channels added up');
  assert.equal(m.yt_views.note, 'NuRenaissance 2,000 · Nicólas Soul 300');
  assert.equal(m.site_visits.value, 3, 'one person counts once a day; the Dec 31 night visit is December');
  assert.equal(m.from_soul.value, 1);
  assert.equal(m.list_signups.value, 1, 'only the NuRenaissance list');
  assert.equal(m.inquiries.value, 3, 'pipeline projects created in January');
  assert.equal(m.qualified.value, 2);
  assert.equal(m.wins.value, 1);
  assert.equal(m.win_rate.value, 0.5, 'never-qualified decisions do not count'); assert.equal(m.win_rate.note, '1 of 2 decided');
  assert.equal(m.payments.value, 5000, 'cash in January only');
  assert.equal(m.earned.value, 250000); assert.equal(m.profit.value, 0, 'earned = expenses: a confirmed zero');
  assert.equal(m.qualified.target, 2); assert.equal(m.qualified.status, 'on_target');
  assert.equal(m.wins.target, 8); assert.equal(m.wins.status, 'below'); assert.equal(m.wins.variance, -7);
  assert.equal(m.earned.status, 'below');
  assert.deepEqual(s.bySource, [{ source: 'Tribe Link livestream', n: 1 }, { source: 'YouTube', n: 1 }]);
  assert.equal(m.inquiries.prev, 0, 'December had none');

  const feb = await scorecard(env, 'month', '2027-02-01', NOW);
  const f = Object.fromEntries(feb.metrics.map((x) => [x.key, x]));
  assert.equal(f.qualified.target, null, 'a cleared target means no target from then on'); assert.equal(f.qualified.status, 'no_target');
  assert.equal(f.wins.status, 'in_progress', 'February is still running: no fail verdict');
  assert.equal(f.payments.value, 145000);
  assert.equal(f.earned.value, null, 'a month\'s typed number never carries into the next');

  const wk = await scorecard(env, 'week', '2027-01-04', NOW);
  assert.deepEqual(wk.youtube.map((x) => [x.kind, x.title, x.channel, x.day]), [['stream', 'Tribe Link #2', 'NuRenaissance', '2027-01-10'], ['short', 'Soul short', 'Nicólas Soul', '2027-01-06'], ['short', 'Clip one', 'NuRenaissance', '2027-01-05']]);
  const fv = feb.metrics.find((x) => x.key === 'yt_views');
  assert.equal(fv.value, 3400); assert.match(fv.note, /Nicólas Soul 0 · Includes growth since 2027-01-15/, 'says when the nearest reading is far from the start');

  // Time zone: switching to Eastern moves the Dec 31 11:30 PM Central visit (= 12:30 AM Eastern) into January.
  assert.equal((await saveZone(env, 'Europe/Paris')).ok, false);
  await saveZone(env, 'America/New_York');
  const east = await scorecard(env, 'month', '2027-01-01', NOW);
  assert.equal(east.zone, 'America/New_York');
  assert.equal(east.metrics.find((x) => x.key === 'site_visits').value, 4);
});

test('YouTube readings: at most every 3 hours, only when switched on with a key, never throw; growth needs two readings', async () => {
  const yt = fakeYoutube(), env = env0({ YOUTUBE_API_KEY: 'AIzaTestKey123', __fetch: yt.fetch });
  assert.equal((await maybeReadYoutube(env0({ COMMAND_CENTER: '', YOUTUBE_API_KEY: 'AIzaTestKey123', __fetch: yt.fetch }), at('2027-01-01T00:00:00Z'), { force: true })).reason, 'off');
  assert.equal((await maybeReadYoutube(env0({ __fetch: yt.fetch }), at('2027-01-01T00:00:00Z'), { force: true })).reason, 'off', 'no key');
  assert.equal(yt.calls, 0);
  assert.equal((await maybeReadYoutube(env, at('2027-01-01T00:00:00Z'), { force: true })).ok, true);
  assert.equal(yt.calls, 5, 'one reading = five small YouTube calls for the two channels');
  assert.equal((await maybeReadYoutube(env, at('2027-01-01T01:00:00Z'))).ok, false, 'not again within 3 hours');
  const g = await gained(env.DB, at('2027-01-01T00:00:00Z'), at('2027-01-02T00:00:00Z'));
  assert.equal(g.views, null, 'one reading is not enough to show growth');
  const types = (await env.DB.prepare('SELECT id, ch, kind FROM cc_yt_vids ORDER BY id').all()).results.map((r) => `${r.id}:${r.ch}:${r.kind}`);
  assert.deepEqual(types, ['live1:nrn:stream', 'live2:nrn:stream', 'long:nrn:video', 'sh1:nrn:short', 'sh2:nrn:short', 'soulsh:soul:short'], 'the upcoming stream is not saved until it airs');
  const bad = env0({ YOUTUBE_API_KEY: 'AIzaTestKey123', __fetch: async () => new Response('', { status: 403 }) });
  assert.equal((await maybeReadYoutube(bad, at('2027-01-02T00:00:00Z'), { force: true })).ok, false, 'a refusal never throws');
});

test('pipeline: qualified once, a decision counted once (reopen clears it), history kept, clients never see it', async () => {
  const env = env0(), adb = await accountsDb(env);
  const id = (await saveProject(adb, { email: 'c@x.co', title: 'Video', status: 'quote', total: 500 })).id;
  await setPipeline(adb, id, { stage: 'qualified' }, '2027-01-05');
  await setPipeline(adb, id, { stage: 'won' }, '2027-01-10');
  await setPipeline(adb, id, { stage: 'proposal' }, '2027-01-12');   // reopened
  let row = await adb.prepare('SELECT qualified_on, decided_on FROM client_projects WHERE id = ?').bind(id).first();
  assert.equal(row.qualified_on, '2027-01-05'); assert.equal(row.decided_on, '');
  await setPipeline(adb, id, { stage: 'won' }, '2027-02-02');
  row = await adb.prepare('SELECT qualified_on, decided_on FROM client_projects WHERE id = ?').bind(id).first();
  assert.equal(row.decided_on, '2027-02-02', 'the decision now belongs to February only');
  assert.deepEqual((await stageHistory(adb, id)).map((h) => h.toStage), ['qualified', 'won', 'proposal', 'won']);
  await setPipeline(adb, id, { stage: 'won', nextStep: 'Send files' }, '2027-02-03');
  assert.equal((await stageHistory(adb, id)).length, 4, 'saving without a stage change adds no history');
  assert.equal((await setPipeline(adb, id, { stage: 'won', nextDue: '2027-02-31' }, '2027-02-03')).ok, false);
  const mine = await projectsFor(adb, 'c@x.co');
  assert.equal(mine[0].stage, undefined, 'the client view has no pipeline fields'); assert.equal(mine[0].nextStep, undefined);
});

test('follow-ups: overdue, due today and missing next steps first; closed stages left out', async () => {
  const env = env0(), adb = await accountsDb(env);
  const mk = async (title, x) => { const id = (await saveProject(adb, { email: 'f@x.co', title, status: 'requested', total: 0 })).id; await setPipeline(adb, id, x, '2027-01-01'); };
  await mk('Late', { stage: 'lead', nextStep: 'Call', nextDue: '2027-01-05' });
  await mk('Today', { stage: 'proposal', nextStep: 'Chase', nextDue: '2027-01-08' });
  await mk('Blank', { stage: 'qualified' });
  await mk('Soon', { stage: 'lead', nextDue: '2027-01-12' });
  await mk('Far', { stage: 'lead', nextDue: '2027-03-01' });
  await mk('Won', { stage: 'won', nextDue: '2027-01-02' });
  const list = await followUps(adb, '2027-01-08');
  assert.deepEqual(list.map((x) => [x.title, x.when]), [['Late', 'overdue'], ['Today', 'today'], ['Blank', 'none'], ['Soon', 'soon']]);
  assert.equal(Object.keys(list[0]).includes('email'), false, 'contact details are not in the follow-up list');
});

test('Services requests become pipeline leads with their source only when the Command Center is on', async () => {
  const body = JSON.stringify({ action: 'lead', name: 'Ana', email: 'Ana@Example.com', role: 'Artist', heardAbout: 'Tribe Link livestream', summary: 'Music video', total: 500 });
  const req = () => new Request('https://www.nrnszn.com/api/service-lead', { method: 'POST' });
  const off = env0({ COMMAND_CENTER: '' });
  assert.equal(await recordRequest(req(), off, body), null, 'switched off: a signed-out request makes no project (as before)');
  const env = env0();
  const id = await recordRequest(req(), env, body, at('2027-01-05T15:00:00Z'));
  assert.ok(id);
  assert.equal(await recordRequest(req(), env, body, at('2027-01-05T15:03:00Z')), id, 'a double tap is kept once');
  const row = await (await accountsDb(env)).prepare('SELECT email, status, stage, source, created_at FROM client_projects WHERE id = ?').bind(id).first();
  assert.deepEqual([row.email, row.status, row.stage, row.source], ['ana@example.com', 'requested', 'lead', 'Tribe Link livestream']);
  const s = await scorecard(env, 'week', '2027-01-04', at('2027-01-06T15:00:00Z'));
  assert.equal(s.metrics.find((x) => x.key === 'inquiries').value, 1);
});

test('admin Clients & projects saves the pipeline only when switched on, and never e-mails for a stage change', async () => {
  const mails = [];
  const env = env0({ RESEND_API_KEY: 're_test', __fetch: async (u, init) => { mails.push(init && init.body); return new Response('{}'); } });
  const auth = { authorization: `Bearer ${await makeToken(env)}` };
  const post = (e, body) => adminPost({ request: new Request('https://www.nrnszn.com/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(body) }), env: e });
  const r = await (await post(env, { action: 'client-save', project: { email: 'p@x.co', title: 'Shoot', status: 'quote', total: '800', notify: false, pipeline: { stage: 'qualified', source: 'YouTube', nextStep: 'Send quote', nextDue: '2027-01-09' } } })).json();
  assert.equal(r.ok, true);
  const g = await (await adminGet({ request: new Request('https://www.nrnszn.com/api/admin?section=clients', { headers: auth }), env })).json();
  assert.equal(g.projects[0].stage, 'qualified'); assert.equal(g.projects[0].source, 'YouTube'); assert.equal(g.projects[0].nextDue, '2027-01-09');
  assert.equal(g.projects[0].history.length, 1); assert.deepEqual(g.pipeline.sources, SOURCES);
  const sent = mails.length;
  await post(env, { action: 'client-save', project: { id: r.id, email: 'p@x.co', title: 'Shoot', status: 'quote', total: '800', pipeline: { stage: 'won', source: 'YouTube' } } });
  assert.equal(mails.length, sent, 'same status, new stage: no e-mail');
  assert.equal((await (await post(env, { action: 'client-save', project: { id: r.id, email: 'p@x.co', title: 'Shoot', status: 'quote', total: '800', pipeline: { stage: 'won', nextDue: 'soon' } } })).json()).ok, false);
  await post(env, { action: 'client-delete', id: r.id });
  assert.equal((await env.ACCOUNTS_DB.prepare('SELECT COUNT(*) AS n FROM client_stage_events').first()).n, 0, 'deleting a project deletes its stage history');

  const off = env0({ COMMAND_CENTER: '' });
  const offAuth = { authorization: `Bearer ${await makeToken(off)}` };
  await adminPost({ request: new Request('https://www.nrnszn.com/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', ...offAuth }, body: JSON.stringify({ action: 'client-save', project: { email: 'q@x.co', title: 'X', status: 'quote', total: '1', notify: false, pipeline: { stage: 'won' } } }) }), env: off });
  const g2 = await (await adminGet({ request: new Request('https://www.nrnszn.com/api/admin?section=clients', { headers: offAuth }), env: off })).json();
  assert.equal(g2.pipeline, undefined);
  const cols = (await off.ACCOUNTS_DB.prepare('PRAGMA table_info(client_projects)').all()).results.map((c) => c.name);
  assert.equal(cols.includes('stage'), false, 'switched off: the accounts database is not changed');
});

test('the Services "How did you hear about us?" list is the pipeline source list', () => {
  const src = fs.readFileSync(new URL('../src/pages/services.astro', import.meta.url), 'utf8');
  const m = src.match(/var heardAboutOptions = (\[[^\]]*\]);/);
  assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), SOURCES);
});
