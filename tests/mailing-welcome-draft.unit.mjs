// The welcome e-mail (src/edge/mailing-welcome.js) and the monthly newsletter draft (src/edge/mailing-draft.js), Dec 20, 2026.
// Real SQL (tests/_d1.mjs), a fake mail service and a fake services feed. No network. The draft is never sent: every draft test
// checks that no e-mail went out.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './_d1.mjs';
import * as M from '../src/edge/mailing.js';
import * as W from '../src/edge/mailing-welcome.js';
import * as D from '../src/edge/mailing-draft.js';
import * as N from '../src/edge/mailing-news.js';
import { saveEvent } from '../src/edge/events.js';
import { startingPrices } from '../src/data/servicePrices.js';
import { about } from '../src/data/site.js';
import { bibleTips, pickTips } from '../src/data/bible-tips.js';
import { blocksFrom } from '../src/edge/email-neon.js';
import { adminGet, adminPost, makeToken } from '../src/edge/admin.js';

function mailer() {
  const sent = [], down = { mail: false };
  const f = async (url, init = {}) => {
    url = String(url);
    if (/googleapis\.com|youtube\.com\/feeds|version\.json/.test(url)) return web(url);
    const body = JSON.parse(init.body);
    if (/nudirectory|soulnicolas/.test(url)) return Response.json({ ok: true, result: { ok: true, added: true } });
    if (down.mail) return new Response('{}', { status: 500 });
    if (Array.isArray(body)) for (const b of body) sent.push({ url, body: b }); else sent.push({ url, body });
    return new Response('{}', { status: 200 });
  };
  return { sent, down, f };
}
// Stand-ins for YouTube (API and public feed) and the apps' version files; tests change `web.*` to change what they answer.
const web = (url) => {
  if (/playlistItems/.test(url)) return web.yt ? Response.json({ items: web.yt.map((v) => ({ status: { privacyStatus: v.privacy || 'public' }, contentDetails: { videoId: v.id, videoPublishedAt: v.at }, snippet: { title: v.title } })) }) : new Response('', { status: 403 });
  if (/youtube\/v3\/videos/.test(url)) return Response.json({ items: (web.yt || []).map((v) => ({ id: v.id, contentDetails: { duration: v.dur }, snippet: { liveBroadcastContent: v.live || 'none' } })) });
  if (/feeds\/videos\.xml/.test(url)) return web.rss ? new Response(web.rss) : new Response('', { status: 500 });
  const app = Object.keys(web.versions || {}).find((h) => url.includes(h));
  return app ? Response.json({ version: 'nrn-x', release: web.versions[app] }) : new Response('<html>', { status: 404 });
};
const setup = (extra = {}) => { const m = mailer(); return { m, env: { DB: fakeD1(), MAILING_SECRET: 'a-long-test-secret-123', RESEND_API_KEY: 're_x', __fetch: m.f, ...extra } }; };
const confirmWith = async (env, email, lists, name, now) => {
  const u = new URL(await M.confirmUrl(env, email, lists, name, now));
  return M.confirm(env.DB, env, Object.fromEntries(['e', 'l', 'n', 'x', 't'].map((k) => [k, u.searchParams.get(k) || ''])), now);
};
const welcomes = (m) => m.sent.filter((x) => x.body.subject === 'Welcome to NuRenaissance Media');
const NOW = Date.UTC(2026, 11, 20, 18);

// ---- the welcome e-mail -------------------------------------------------------------------------------------------------------------
test('welcome: what it says comes from the site (Home line, starting prices), with a Book button, links and the manage link', () => {
  const w = W.welcomeEmail({ name: 'Ada Lovelace', manage: 'https://www.nrnszn.com/mailing-list?a=prefs&e=a%40b.co&t=xyz' });
  assert.match(w.html, /<h1[^>]*>Welcome, Ada<\/h1>/); assert.match(w.html, /WELCOME TO THE NUCOMMUNITY/);
  assert.ok(w.text.includes(about), 'the same sentence as under the Home headline');
  for (const n of W.MAIN_SERVICES) {
    const s = startingPrices.find((p) => p.name === n);
    assert.ok(s, `${n} is a real service on the Services page`);
    assert.ok(w.text.includes(`${s.name}: ${s.price}`), `${n} with its published price`);
  }
  assert.match(w.html, /href="https:\/\/www\.nrnszn\.com\/services"[^>]*>Book a service</);
  for (const p of ['gallery', 'apps', 'events']) assert.match(w.html, new RegExp(`href="https://www\\.nrnszn\\.com/${p}"`));
  assert.ok(w.html.includes('href="https://www.nrnszn.com/mailing-list?a=prefs&amp;e=a%40b.co&amp;t=xyz"'), 'manage link in the footnote');
  assert.match(w.text, /Change your e-mails or unsubscribe: https:\/\/www\.nrnszn\.com\/mailing-list\?a=prefs/);
  assert.doesNotMatch(w.html, /\$\d+[^<]*(off|discount)/i, 'no offers made up');
  assert.match(W.welcomeEmail({}).html, /<h1[^>]*>Welcome to the NuCommunity<\/h1>/, 'works without a name');
  // two Artist Bible tips (Nick: "Do 2 artist bible tips"), each linking to the chapter it comes from
  const tipLinks = [...w.html.matchAll(/href="(https:\/\/bible\.nrnszn\.com\/guides\/[a-z-]+)"/g)].map((m) => m[1]);
  assert.equal(tipLinks.length, 2);
  for (const u of tipLinks) assert.ok(bibleTips.some((t) => t.page === u && w.html.includes(t.tip.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'))), u);
  assert.match(w.text, /From The Artist Bible:\n- .+\n  Read .+: https:\/\/bible\.nrnszn\.com\/guides\//);
});

test('welcome: sent once when the NuRenaissance Media tick is confirmed, never again (second confirm, leave and rejoin)', async () => {
  const { m, env } = setup();
  const c = await confirmWith(env, 'fan@b.co', ['services', 'directory'], 'Ada', NOW);
  assert.equal(c.welcomed, true);
  assert.equal(welcomes(m).length, 1); assert.deepEqual(welcomes(m)[0].body.to, ['fan@b.co']);
  assert.ok(welcomes(m)[0].body.html.includes(c.manage.replace(/&/g, '&amp;')), 'their own manage link');
  assert.equal((await confirmWith(env, 'fan@b.co', ['services'], 'Ada', NOW + 60e3)).welcomed, false);
  const mu = new URL(c.manage), e = mu.searchParams.get('e'), t = mu.searchParams.get('t');
  await M.setPrefs(env.DB, env, { e, t, lists: [] }, NOW + 120e3);           // leaves
  await confirmWith(env, 'fan@b.co', ['services'], 'Ada', NOW + 180e3);    // and comes back
  assert.equal(welcomes(m).length, 1, 'one welcome per address, ever');
});

test('welcome: not for NuDirectory or Soul only; ticking NuRenaissance Media later on the manage link sends it then', async () => {
  const { m, env } = setup();
  const c = await confirmWith(env, 'dir@b.co', ['directory'], '', NOW);
  assert.equal(c.welcomed, false); assert.equal(welcomes(m).length, 0);
  const mu = new URL(c.manage);
  await M.setPrefs(env.DB, env, { e: mu.searchParams.get('e'), t: mu.searchParams.get('t'), lists: ['directory', 'services'] }, NOW + 60e3);
  assert.equal(welcomes(m).length, 1);
  await M.setPrefs(env.DB, env, { e: mu.searchParams.get('e'), t: mu.searchParams.get('t'), lists: ['services'] }, NOW + 120e3);
  assert.equal(welcomes(m).length, 1);
});

test('welcome: a failed send is released (so it can go later); its own daily count; Cloudflare when set up', async () => {
  const { m, env } = setup();
  m.down.mail = true;
  await M.confirm(env.DB, env, {}, NOW).catch(() => {});
  // sign the person up while the mail service is down: the confirm still works, the welcome is not marked as sent
  const c = await confirmWith(env, 'x@b.co', ['services'], '', NOW);
  assert.equal(c.ok, true); assert.equal(c.welcomed, false);
  assert.equal((await env.DB.prepare('SELECT welcome_sent FROM mailing_list WHERE email = ?').bind('x@b.co').first()).welcome_sent, null);
  m.down.mail = false;
  assert.equal((await confirmWith(env, 'x@b.co', ['services'], '', NOW + 60e3)).welcomed, true);
  const log = await env.DB.prepare('SELECT n FROM mailing_welcome_log').first();
  assert.equal(log.n, 2, 'counted on its own log (the failed try counts too)');
  // Cloudflare Email Sending when its token and account exist (one-to-one mail), Resend otherwise
  const cf = setup({ CF_EMAIL_TOKEN: 'cf', CF_ACCOUNT_ID: 'acc' });
  await confirmWith(cf.env, 'y@b.co', ['services'], '', NOW);
  assert.match(welcomes(cf.m)[0].url, /api\.cloudflare\.com\/client\/v4\/accounts\/acc\/email\/sending\/send$/);
  assert.match(welcomes(m).at(-1).url, /api\.resend\.com\/emails$/);
});

test('welcome: people already on the list when it shipped never get a late one', async () => {
  const { m, env } = setup();
  // an older table without the welcome_sent column, with one NuRenaissance subscriber and one NuDirectory-only subscriber
  await env.DB.prepare(`CREATE TABLE mailing_list (email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', services INTEGER NOT NULL DEFAULT 0, luoh INTEGER NOT NULL DEFAULT 0,
    directory INTEGER NOT NULL DEFAULT 0, soul INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, joined_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, left_at INTEGER,
    directory_sent INTEGER, soul_sent INTEGER)`).run();
  await env.DB.prepare("INSERT INTO mailing_list (email, services, directory, joined_at, updated_at) VALUES ('old@b.co', 1, 0, 1, 1), ('dir@b.co', 0, 1, 1, 1)").run();
  await confirmWith(env, 'old@b.co', ['services'], '', NOW);
  assert.equal(welcomes(m).length, 0, 'already a subscriber before the welcome existed');
  await confirmWith(env, 'dir@b.co', ['services'], '', NOW);
  assert.equal(welcomes(m).length, 1, 'newly ticking NuRenaissance Media does get it');
});

test('Artist Bible tips: real chapter links, three different ones, random but never the same chapter twice', () => {
  const chapters = new Set(['show-up-and-cook-up', 'creation-rights', 'copyright-registration', 'distribution-metadata', 'royalties-collection',
    'sync-licensing', 'marketing-rollout', 'artist-opsec', 'red-flag-glossary']);
  for (const t of bibleTips) {
    assert.match(t.page, /^https:\/\/bible\.nrnszn\.com\/guides\/[a-z-]+$/);
    assert.ok(chapters.has(t.page.split('/').pop()), t.page);
    assert.ok(t.tip.length > 20 && t.from, t.tip);
  }
  for (let i = 0; i < 200; i++) {
    const p = pickTips(3);
    assert.equal(p.length, 3); assert.equal(new Set(p.map((t) => t.page)).size, 3, 'three chapters');
    assert.equal(new Set(pickTips(2).map((t) => t.page)).size, 2);
  }
  let n = 0; const fixed = () => (n++ % 7) / 7;
  assert.deepEqual(pickTips(3, fixed).map((t) => t.tip).length, 3);
});

test('newsletter in the NuRenaissance look: sections from "Title:" + "- " lines, the same tips for the test and the send, links escaped', async () => {
  assert.deepEqual(blocksFrom('Hello there.\n\nComing up:\n- Sat, Jan 9: Open mic\n- Jan 16: Show\n\nJust: a line'), [
    { text: 'Hello there.' }, { title: 'Coming up', items: ['Sat, Jan 9: Open mic', 'Jan 16: Show'] }, { text: 'Just: a line' }]);
  const { env } = setup();
  const issue = { subject: 'Hi <b>', heading: 'Hello', body: 'Intro\n\nNew on nrnszn.com in December:\n- One <script>\n- Two', link: 'https://www.nrnszn.com/events', linkLabel: 'Go' };
  const a = await N.newsEmail(env, issue, 'a@b.co'), b = await N.newsEmail(env, issue, '');
  assert.match(a.html, /<h2[^>]*>(<span[^>]*><\/span>)?New on nrnszn\.com in December<\/h2>/);
  assert.match(a.html, /href="https:\/\/www\.nrnszn\.com\/support\/"[^>]*>Support us</, 'the Support us button (Dec 26, 2026)');
  assert.match(a.html, /14919 Lebanon Rd/, 'the mailing address in the footer'); assert.doesNotMatch(a.html, /<script>|<b>/);
  const tips = (h) => [...h.matchAll(/bible\.nrnszn\.com\/guides\/[a-z-]+/g)].map((m) => m[0]).join();
  assert.equal(tips(a.html), tips(b.html), 'test copy and real send show the same tips');
  assert.equal(N.issueTips(issue).length, 2);
  const v = await N.newsEmail(env, { ...issue, body: 'New on nrnszn.com:\n- Certified 3.0 is out https://play.nrnszn.com/?a=1&b=2.\n- Bad "https://x.co/<b>"\n- New video: Winter <set> https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5' }, '');
  assert.match(v.html, /<a href="https:\/\/play\.nrnszn\.com\/\?a=1&amp;b=2"[^>]*>play\.nrnszn\.com\/\?a=1&amp;b=2<\/a>\./, 'typed links become links');
  // a YouTube line shows the video's thumbnail; picture and title open the video (Nick: "show the YouTube Thumbnail")
  assert.match(v.html, /<a href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"[^>]*><img src="https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
  assert.match(v.html, /New video: Winter &lt;set&gt;<\/span><br><span[^>]*>Watch on YouTube/);
  assert.match(v.text, /- New video: Winter <set> https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&t=5/, 'the plain-text copy keeps the link');
  assert.doesNotMatch(v.html, /<b>/);
  assert.ok(a.html.includes(a.manage.replace(/&/g, '&amp;')), 'their manage link');
});

// ---- the monthly draft -------------------------------------------------------------------------------------------------------------
let services = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  D._resetCheck();
  services = [{ id: 'video', name: 'Video production', description: 'Music videos and more' }, { id: 'photo', name: 'Photography', description: 'Shoots' }];
  globalThis.fetch = async (url) => {
    if (/script\.google\.com|\/api\/feed\/services/.test(String(url))) return Response.json({ services, bundles: [] });
    throw new Error('unexpected fetch ' + url);
  };
});
afterEach(() => { globalThis.fetch = realFetch; });
const at = (y, mo, d, h = 18) => Date.UTC(y, mo - 1, d, h);

test('draft: Central months; Shorts and live streams are not "the newest video"; only a new FIRST version number counts', async () => {
  assert.equal(D.centralMonth(Date.UTC(2027, 0, 1, 5, 30)), '2026-12', 'Dec 31, 11:30 PM in Nashville is still December');
  assert.equal(D.centralMonth(Date.UTC(2027, 0, 1, 6, 5)), '2027-01');
  assert.equal(D.prevMonth('2027-01'), '2026-12'); assert.equal(D.monthName('2027-01'), 'January 2027');
  assert.equal(D.isoSecs('PT3M'), 180); assert.equal(D.isoSecs('PT1H2M3S'), 3723); assert.equal(D.isoSecs('P1DT1S'), 86401); assert.equal(D.isoSecs('bad'), 0);
  // with the YouTube key: newest public video that is longer than a Short and not live
  web.yt = [
    { id: 'short1', title: 'A Short', at: '2026-12-30T10:00:00Z', dur: 'PT45S' },
    { id: 'live1', title: 'Live now', at: '2026-12-29T10:00:00Z', dur: 'PT0S', live: 'live' },
    { id: 'priv1', title: 'Private', at: '2026-12-28T10:00:00Z', dur: 'PT10M', privacy: 'private' },
    { id: 'vid2', title: 'Older video', at: '2026-12-01T10:00:00Z', dur: 'PT6M' },
    { id: 'vid1', title: 'RAISE THE BAR: Live set', at: '2026-12-20T10:00:00Z', dur: 'PT4M10S' },
  ];
  const { env } = setup({ YOUTUBE_API_KEY: ' "key" ' });
  assert.deepEqual(await D.latestVideo(env), { id: 'vid1', title: 'RAISE THE BAR: Live set', url: 'https://www.youtube.com/watch?v=vid1', publishedAt: '2026-12-20T10:00:00Z' });
  // without a key: the public feed, skipping /shorts/ links
  web.rss = `<feed><entry><yt:videoId>sh0rt00</yt:videoId><title>Short</title><link rel="alternate" href="https://www.youtube.com/shorts/sh0rt00"/><published>2026-12-30</published></entry>
    <entry><yt:videoId>longvid1</yt:videoId><title>Ben &amp; Jerry&#39;s set</title><link rel="alternate" href="https://www.youtube.com/watch?v=longvid1"/><published>2026-12-20</published></entry></feed>`;
  const noKey = setup();
  assert.equal((await D.latestVideo(noKey.env)).title, "Ben & Jerry's set");
  web.rss = null;
  assert.equal(await D.latestVideo(noKey.env), null, 'unreadable = left out, never throws');
  // versions: 1.1 -> 1.9 is not big; 1.9 -> 2.0 is; an app that could not be read before is not counted
  assert.deepEqual(D.majorJumps({ nrnszn: '3.113', certified: '2.46', directory: '3.23' }, { nrnszn: '3.130', certified: '3.0', directory: '3.40', bible: '2.0' }),
    [{ name: 'Certified', url: 'https://play.nrnszn.com', version: '3.0' }]);
  web.versions = { 'play.nrnszn.com': '2.46', 'directory.nrnszn.com': 'not-a-number' };
  const v = await D.appVersions(noKey.env, [{ title: '3.113 · Dec 19, 2026' }]);
  assert.deepEqual(v, { nrnszn: '3.113', certified: '2.46' }, 'unreadable apps are left out');
  web.versions = null; web.yt = null;
});

test('draft: the first month only records a starting point; the 1st writes one draft (newest video, big app updates, new services, events), and nothing is sent', async () => {
  const { m, env } = setup({ YOUTUBE_API_KEY: 'k' });
  web.versions = { 'play.nrnszn.com': '2.46', 'directory.nrnszn.com': '3.23' };
  assert.deepEqual(await D.ensureMonthlyDraft({}, NOW), { made: false, reason: 'off' }, 'off until the mailing list is on');
  assert.equal((await D.ensureMonthlyDraft(env, NOW)).reason, 'start');
  assert.equal(await D.currentDraft(env.DB), null, 'no draft in the month it was switched on');
  assert.equal((await D.ensureMonthlyDraft(env, NOW + 3600e3)).reason, 'exists');
  // during December: a new service appears, events get published (one past, two coming, one unpublished)
  services.push({ id: 'drone', name: 'Drone video', description: 'Aerial shots' });
  web.versions = { 'play.nrnszn.com': '3.0', 'directory.nrnszn.com': '3.40' };
  web.yt = [{ id: 'win1', title: 'Winter set', at: '2026-12-21T10:00:00Z', dur: 'PT5M' }];
  await saveEvent(env.DB, { title: 'Past show', day: '2026-12-10', where: 'HOME Studios' }, NOW);
  await saveEvent(env.DB, { title: 'Certified Lounge Winter', day: '2027-01-16', where: 'HOME Studios' }, NOW);
  await saveEvent(env.DB, { title: 'Open mic', day: '2027-01-09', where: 'City Limit Studios' }, NOW);
  await saveEvent(env.DB, { title: 'Secret draft event', day: '2027-01-20', published: false }, NOW);
  assert.equal((await D.ensureMonthlyDraft(env, Date.UTC(2027, 0, 1, 5, 30))).reason, 'exists', 'still Dec 31 in Nashville');
  const r = await D.ensureMonthlyDraft(env, Date.UTC(2027, 0, 1, 7));
  assert.deepEqual(r, { made: true, month: '2027-01' });
  const d = await D.currentDraft(env.DB);
  assert.equal(d.month, '2027-01'); assert.equal(d.subject, 'NuRenaissance Media · January 2027'); assert.equal(d.sent, false);
  assert.match(d.body, /New on nrnszn\.com:\n- New video: Winter set https:\/\/www\.youtube\.com\/watch\?v=win1\n- Certified 3\.0 is out https:\/\/play\.nrnszn\.com/);
  assert.doesNotMatch(d.body, /NuDirectory 3/, 'NuDirectory only went from 3.23 to 3.40: not a big update');
  assert.match(d.body, /New services:\n- Drone video: Aerial shots/); assert.doesNotMatch(d.body, /- Photography/, 'only new services');
  assert.doesNotMatch(d.body, /\$\d/, 'no prices invented');
  assert.match(d.body, /Coming up:\n- Sat, Jan 9: Open mic, City Limit Studios\n- Sat, Jan 16: Certified Lounge Winter, HOME Studios/);
  assert.doesNotMatch(d.body, /Past show|Secret draft/);
  assert.equal(d.link, 'https://www.nrnszn.com/events');
  assert.doesNotThrow(() => N.cleanIssue(d), 'the composer can send it as it is');
  assert.equal(m.sent.length, 0, 'a draft never sends anything');
  assert.equal((await D.ensureMonthlyDraft(env, Date.UTC(2027, 0, 20))).reason, 'exists', 'one draft a month');
  assert.deepEqual(JSON.parse((await env.DB.prepare("SELECT apps FROM mailing_drafts WHERE month = '2027-01'").first()).apps).certified, '3.0', 'versions recorded for next month');
  web.versions = null; web.yt = null;
});

test('draft: saved edits are kept; "Make a fresh draft" replaces; sending from the draft uses it up', async () => {
  const { m, env } = setup();
  await D.ensureMonthlyDraft(env, NOW);
  await D.ensureMonthlyDraft(env, at(2027, 1, 1));
  const d = await D.currentDraft(env.DB);
  const edited = await D.saveDraft(env, { ...d, month: d.month, subject: 'My own subject', body: 'My words' }, at(2027, 1, 2));
  assert.equal(edited.subject, 'My own subject'); assert.equal(edited.edited, true);
  D._resetCheck();
  await D.maybeMonthlyDraft(env, { now: at(2027, 1, 3) });
  assert.equal((await D.currentDraft(env.DB)).body, 'My words', 'a page view never overwrites his edits');
  await assert.rejects(D.saveDraft(env, { month: d.month, subject: 's', body: 'b', link: 'javascript:x' }, at(2027, 1, 3)), /https/);
  const fresh = await D.rebuildDraft(env, at(2027, 1, 4));
  assert.equal(fresh.subject, 'NuRenaissance Media · January 2027'); assert.equal(fresh.edited, false);
  // send it (one subscriber), the way the composer does
  await confirmWith(env, 'a@b.co', ['services'], '', at(2027, 1, 4));
  const sent = await N.newsSend(env, { input: fresh }, at(2027, 1, 5));
  await D.markDraftSent(env.DB, fresh.month, sent.id);
  assert.equal(await D.currentDraft(env.DB), null, 'used up');
  await assert.rejects(D.rebuildDraft(env, at(2027, 1, 6)), /already sent/);
  await assert.rejects(D.saveDraft(env, { month: '2027-01', subject: 's', body: 'b' }, at(2027, 1, 6)), /already sent/);
  assert.ok(m.sent.some((x) => /emails\/batch$/.test(x.url)), 'only the press of send sent the issue');
});

test('draft: a source that cannot be read is noted, not fatal; page views retry the start later', async () => {
  const { env } = setup();
  globalThis.fetch = async () => new Response('down', { status: 503 });
  await D.maybeMonthlyDraft(env, { now: NOW });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM mailing_drafts').first().then((r) => r.n), 0, 'nothing recorded while services are unreadable');
  await D.maybeMonthlyDraft(env, { now: NOW + 60e3 });                  // throttled: no second try within RETRY_MS
  globalThis.fetch = async () => Response.json({ services, bundles: [] });
  await D.maybeMonthlyDraft(env, { now: NOW + D.RETRY_MS + 1 });
  assert.equal((await env.DB.prepare('SELECT kind FROM mailing_drafts').first()).kind, 'start');
  globalThis.fetch = async () => new Response('down', { status: 503 });
  const r = await D.ensureMonthlyDraft(env, at(2027, 1, 1));
  assert.equal(r.made, true);
  const d = await D.currentDraft(env.DB);
  assert.ok(d.notes.some((n) => /services list could not be read/.test(n)));
  assert.ok(d.notes.some((n) => /No upcoming events/.test(n)));
  assert.ok(d.notes.some((n) => /newest YouTube video could not be read/.test(n)));
});

test('/api/admin: the draft shows in the newsletter section; saving and rebuilding need the sign-in', async () => {
  const { env } = setup({ ADMIN_PASSWORD: 'a-long-admin-password' });
  const post = (body, token) => adminPost({ env, request: new Request('https://www.nrnszn.com/api/admin', { method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://www.nrnszn.com', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }) });
  assert.equal((await post({ action: 'news-draft-build' })).status, 401);
  assert.equal((await post({ action: 'news-draft-save', news: { subject: 's', body: 'b' } })).status, 401);
  const token = await makeToken(env);
  const b = await (await post({ action: 'news-draft-build' }, token)).json();
  assert.equal(b.ok, true); assert.match(b.draft.subject, /^NuRenaissance Media · /);
  const s = await (await post({ action: 'news-draft-save', news: { ...b.draft, month: b.draft.month, body: 'Edited' } }, token)).json();
  assert.equal(s.draft.body, 'Edited');
  const g = await (await adminGet({ env, request: new Request('https://www.nrnszn.com/api/admin?section=news', { headers: { authorization: `Bearer ${token}` } }) })).json();
  assert.equal(g.ok, true); assert.equal(g.draft.body, 'Edited');
});
