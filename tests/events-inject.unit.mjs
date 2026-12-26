// The next show written into the Events page as it is served (src/edge/events-inject.js), so link previews, search engines and
// phones without JavaScript see it. Runs against the real built page in dist/ (npm run check builds first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injectEventsHtml, eventsPage, guideDay, upcomingGuide, nextLine, centralToday, _resetEventsCache } from '../src/edge/events-inject.js';

const built = () => readFileSync(new URL('../dist/events/index.html', import.meta.url), 'utf8');
const guide = { date: 'Sat, Jan 23, 2027 · 7–11 PM', venue: 'HOME <Studios>', address: '615 Main St', cover: '$15', parking: 'Park in back.',
  people: [{ name: 'Yonna Jones', role: 'Performer', headliner: true }, { name: 'Amore Dear', role: 'Host' }, { name: '' }] };
const NOW = Date.UTC(2026, 11, 26, 18);   // Dec 26, 2026, noon in Central time

test('the built page holds no "Loading" text and has the markers the server fills', () => {
  const html = built();
  assert.ok(!html.includes('Loading the next show'));
  for (const m of ['<!--ev-next-->', '<!--/ev-next-->', '<!--ev-more-->', '<!--/ev-more-->']) assert.ok(html.includes(m), m);
});

test('dates are read the same way as the page script, in Central time', () => {
  assert.equal(guideDay('Sat, Jan 23, 2027 · 7–11 PM'), '2027-01-23');
  assert.equal(guideDay('Sept. 5 2027'), '2027-09-05');
  assert.equal(guideDay('soon'), '');
  assert.equal(centralToday(Date.UTC(2027, 0, 24, 3)), '2027-01-23', '9 PM Central is still the 23rd');
  assert.ok(upcomingGuide(guide, '2027-01-23'), 'show day itself still counts');
  assert.equal(upcomingGuide(guide, '2027-01-24'), null);
  assert.equal(upcomingGuide({ date: 'TBA' }, '2026-12-26'), null);
});

test('the next show, lineup and preview text are written in, with every value escaped', () => {
  const out = injectEventsHtml(built(), { guide: upcomingGuide(guide, '2026-12-26'), events: [] });
  const show = out.slice(out.indexOf('<!--ev-next-->'), out.indexOf('<!--/ev-next-->'));
  assert.ok(show.includes('Sat, Jan 23, 2027 · 7–11 PM') && show.includes('HOME &lt;Studios&gt;') && show.includes('Yonna Jones') && show.includes('Hosts &amp; crew'));
  assert.ok(!show.includes('<Studios>'));
  assert.ok(out.includes('id="ev-show" data-served="1"'));
  const line = 'Next show: Certified Lounge · Sat, Jan 23, 2027 · 7–11 PM · HOME &lt;Studios&gt;. Tickets, lineup and past Renaissance Certified showcases.';
  for (const tag of ['<meta name="description" content="', '<meta property="og:description" content="', '<meta name="twitter:description" content="']) assert.ok(out.includes(tag + line + '"'), tag);
});

test('with no show coming up the page says Coming soon and keeps its usual description', () => {
  const html = built();
  const out = injectEventsHtml(html, { guide: null, events: [] });
  assert.ok(out.includes('Coming soon'));
  const desc = (h) => h.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.equal(desc(out), desc(html));
});

test('upcoming /admin events become cards, and the soonest show leads the preview', () => {
  const events = [{ id: 'a', slug: 'early-show-aaaaaaaaaaaa', title: 'Early <b>Show</b>', day: '2027-01-09', time: '8 PM', where: 'The Room', details: '', tickets: 'javascript:x', flyer: 'bad' }];
  const out = injectEventsHtml(built(), { guide: upcomingGuide(guide, '2026-12-26'), events });
  const more = out.slice(out.indexOf('<!--ev-more-->'), out.indexOf('<!--/ev-more-->'));
  assert.ok(more.includes('Early &lt;b&gt;Show&lt;/b&gt;') && more.includes('/events/early-show-aaaaaaaaaaaa/'));
  assert.ok(!more.includes('javascript:') && !more.includes('api/flyer'));
  assert.match(nextLine(upcomingGuide(guide, '2026-12-26'), events), /^Next show: Early <b>Show<\/b> · Sat, Jan 9, 2027 · 8 PM · The Room\./);
});

function ctx(url, { method = 'GET', type = 'text/html; charset=utf-8', db } = {}) {
  return { request: new Request(url, { method }), env: db ? { DB: db } : {} };
}
const page = (type = 'text/html; charset=utf-8') => new Response(built(), { headers: { 'content-type': type, etag: '"x"', 'content-length': '1' } });
const fetcher = (body) => async () => new Response(JSON.stringify(body));

test('the middleware fills /events and leaves other pages, other methods and failures alone', async () => {
  _resetEventsCache();
  const r = await eventsPage(ctx('https://www.nrnszn.com/events/'), page(), { now: NOW, fetcher: fetcher({ ok: true, data: guide }) });
  const t = await r.text();
  assert.ok(t.includes('data-served="1"') && t.includes('Sat, Jan 23, 2027'));
  assert.equal(r.headers.get('etag'), null); assert.equal(r.headers.get('content-length'), null);

  _resetEventsCache();
  const other = page(); assert.equal(await eventsPage(ctx('https://www.nrnszn.com/services/'), other, { now: NOW, fetcher: fetcher({ ok: true, data: guide }) }), other);
  const post = page(); assert.equal(await eventsPage(ctx('https://www.nrnszn.com/events', { method: 'POST' }), post, { now: NOW }), post);
  const json = page('application/json'); assert.equal(await eventsPage(ctx('https://www.nrnszn.com/events'), json, { now: NOW }), json);

  _resetEventsCache();
  const down = page();
  assert.equal(await eventsPage(ctx('https://www.nrnszn.com/events'), down, { now: NOW, fetcher: async () => { throw new Error('down'); } }), down, 'guide unreachable: page as built');
});

test('a show-guide show that has passed is not shown as next', async () => {
  _resetEventsCache();
  const r = await eventsPage(ctx('https://www.nrnszn.com/events'), page(), { now: Date.UTC(2027, 1, 1, 18), fetcher: fetcher({ ok: true, data: guide }) });
  const t = await r.text();
  assert.ok(t.includes('Coming soon') && !t.includes('Next show: Certified Lounge'));
});
