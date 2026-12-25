// Booking, quote drafts and Fathom recaps on the site (src/edge/service-booking.js, src/edge/google-calendar.js, Dec 20, 2026).
// DIFFERENTIAL where it matters: the real getAvailability(), buildQuoteInvoiceEmail(), buildRecapEmail() and buildBookingConfirmationEmail()
// from apps-script/services/Code.gs run in a sandbox, and the new code must give the same slots and the same words.
// Google and the mail service are fakes; the database is real SQLite (tests/_d1.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fakeD1 } from './_d1.mjs';
import { freeSlots, quoteText, recapText, bookingEmail, timeLabel, book, availability, dueQuotes, fathomRecap, listDrafts, saveDraft, sendDraft, dismissDraft, findClientEmail, textMail } from '../src/edge/service-booking.js';
import { startLink, finishLink, linkStatus, zonedToUtc, forgetAccess, CALENDAR_SCOPE } from '../src/edge/google-calendar.js';
import { handleFathom, signatureOk } from '../functions/api/fathom.js';
import { handleBook, handleAvailability } from '../functions/api/service-booking.js';

const GS = readFileSync(new URL('../apps-script/services/Code.gs', import.meta.url), 'utf8');
const pad = (n) => String(n).padStart(2, '0');
function oracle(events, nowMs) {
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(nowMs); else super(...a); } static now() { return nowMs; } }
  const ctx = vm.createContext({
    Date: FakeDate, Logger: { log() {} },
    CalendarApp: { getDefaultCalendar: () => ({ getEvents: (a, b) => events.filter((e) => e.start < b.getTime() && e.end > a.getTime()).map((e) => ({ getStartTime: () => new RealDate(e.start), getEndTime: () => new RealDate(e.end) })) }) },
    Utilities: { formatDate: (d, tz, pat) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
      if (pat === 'HH:mm') return `${p.hour}:${p.minute}`;
      if (pat === 'h:mm a') return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d);
      throw new Error('pattern ' + pat);
    } },
  });
  vm.runInContext(GS, ctx);
  return ctx;
}

test('slots match the old getAvailability on many days, with and without events, across the daylight-saving change', () => {
  const prevTz = process.env.TZ; process.env.TZ = 'America/Chicago';   // the old script ran in Central time
  try {
    const days = ['2026-12-21', '2026-12-22', '2027-03-14', '2027-03-15', '2027-11-07', '2027-06-01'];
    let n = 0;
    for (const day of days) {
      const [y, m, d] = day.split('-').map(Number);
      for (let seed = 0; seed < 25; seed++) {
        const events = [];
        for (let k = 0; k < (seed % 5); k++) {
          const h = 8 + ((seed * 7 + k * 3) % 11), mi = ((seed + k) % 4) * 15, len = 15 + ((seed * k) % 6) * 15;
          const s = zonedToUtc(y, m, d, h, mi); events.push({ start: s, end: s + len * 60000 });
        }
        if (seed === 24) events.push({ start: zonedToUtc(y, m, d, 0, 0), end: zonedToUtc(y, m, d + 1, 0, 0) }); // an all-day event blocks the day
        const now = seed % 3 === 0 ? zonedToUtc(y, m, d, 11, 10) : zonedToUtc(y, m, d - 1, 9, 0);
        const ctx = oracle(events, now);
        const old = JSON.parse(JSON.stringify(vm.runInContext(`getAvailability(${JSON.stringify(day)})`, ctx)));
        assert.deepEqual(freeSlots(day, events, now), old, `${day} seed ${seed}`);
        n++;
      }
    }
    assert.equal(n, 150);
    assert.deepEqual(freeSlots('', [], 0), { error: 'Missing date' });
    assert.deepEqual(freeSlots('2026-13-40', [], 0), { error: 'Invalid date' });
  } finally { if (prevTz === undefined) delete process.env.TZ; else process.env.TZ = prevTz; }
});

test('the quote, recap and booking e-mails keep the old words exactly', () => {
  const ctx = oracle([], Date.now());
  const sums = ['Video production (Music video, $900), Photography (2 hrs, $200)', 'Raise the Bar (Performance, $150)', 'Web design & apps (Custom site + editor, 3 page(s), $650)', 'Interview (2 h, $350), Livestream (3 h, $300), Admin services (Digital Foundation, $250), Graphic design (Cover art, $100)', ''];
  for (const s of sums) {
    const old = vm.runInContext(`buildQuoteInvoiceEmail('Jo', ${JSON.stringify(s)}, 900, 'Monday, December 21 at 10:00 AM CST')`, ctx);
    assert.equal(quoteText('Jo', s, 900, 'Monday, December 21 at 10:00 AM CST'), old.plainBody, s);
    const b = vm.runInContext(`buildBookingConfirmationEmail('Jo', ${JSON.stringify(s)}, 'Monday at 10', 'https://meet.google.com/abc')`, ctx);
    assert.equal(bookingEmail('Jo', s, 'Monday at 10', 'https://meet.google.com/abc').text, b.plainBody);
    assert.equal(bookingEmail('Jo', s, 'Monday at 10', 'https://meet.google.com/abc').subject, b.subject);
  }
  const rOld = vm.runInContext(`buildRecapEmail('Kickoff', 'We talked.', [{description:'Send deck'}, 'Pay deposit'], 'https://fathom.video/x')`, ctx);
  assert.equal(recapText('Kickoff', 'We talked.', [{ description: 'Send deck' }, 'Pay deposit'], 'https://fathom.video/x'), rOld);
  assert.equal(timeLabel(Date.UTC(2026, 11, 21, 16, 0)), 'Monday, December 21 at 10:00 AM CST');
  assert.equal(timeLabel(Date.UTC(2027, 5, 1, 15, 30)), 'Tuesday, June 1 at 10:30 AM CDT');
  const m = textMail('S', 'L', 'Hi <b>x</b>\n\nPay at https://www.nrnszn.com/support.');
  assert.match(m.html, /&lt;b&gt;x/); assert.match(m.html, /<a href="https:\/\/www\.nrnszn\.com\/support"[^>]*>https:\/\/www\.nrnszn\.com\/support<\/a>\./);
});

// ---- a fake Google + mail service ----------------------------------------------------------------------------------------------------
function fakes({ events = [], linked = true } = {}) {
  const calls = [], mails = [], made = [];
  const f = async (url, init = {}) => {
    url = String(url); calls.push({ url, method: init.method || 'GET', body: init.body });
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const b = new URLSearchParams(init.body);
      if (b.get('grant_type') === 'refresh_token') return Response.json({ access_token: 'AT', expires_in: 3600 });
      return Response.json({ refresh_token: 'RT', scope: CALENDAR_SCOPE + ' email', id_token: 'x.' + btoa(JSON.stringify({ email: 'nick@example.com' })) + '.y' });
    }
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events?') && init.method !== 'POST') {
      const q = new URL(url).searchParams, a = Date.parse(q.get('timeMin')), b = Date.parse(q.get('timeMax'));
      return Response.json({ items: events.filter((e) => e.start < b && e.end > a).map((e) => ({ status: e.status || 'confirmed', start: { dateTime: new Date(e.start).toISOString() }, end: { dateTime: new Date(e.end).toISOString() } })) });
    }
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events') && init.method === 'POST') {
      const ev = JSON.parse(init.body); const id = 'ev' + (made.length + 1); made.push({ id, ...ev });
      return Response.json({ id, hangoutLink: 'https://meet.google.com/abc-defg-hij' });
    }
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events/')) {
      const id = decodeURIComponent(url.split('/').pop()); const ev = made.find((x) => x.id === id);
      if (!ev) return new Response('gone', { status: 404 });
      return Response.json({ status: ev.cancelled ? 'cancelled' : 'confirmed' });
    }
    if (url.includes('/email/sending/send')) { mails.push(JSON.parse(init.body)); return Response.json({ success: true }); }
    if (url.includes('script.google.com')) return Response.json({ success: true, from: 'script' });
    return new Response('?', { status: 500 });
  };
  const DB = fakeD1();
  const env = { DB, __fetch: f, CF_EMAIL_TOKEN: 't', CF_ACCOUNT_ID: 'a', GOOGLE_OAUTH_CLIENT_ID: 'cid', GOOGLE_OAUTH_CLIENT_SECRET: 'cs' };
  return { env, calls, mails, made, link: async () => { if (!linked) return; const s = await startLink(env, 'https://www.nrnszn.com'); await finishLink(env, 'https://www.nrnszn.com', 'CODE', new URL(s.url).searchParams.get('state')); } };
}

test('connecting the calendar: only with the state from /admin, and only with the calendar box ticked', async () => {
  forgetAccess();
  const { env, link } = fakes();
  assert.equal((await linkStatus(env)).linked, false);
  const s = await startLink(env, 'https://www.nrnszn.com');
  assert.match(s.url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  assert.match(s.url, /calendar\.events/); assert.match(s.url, /redirect_uri=https%3A%2F%2Fwww\.nrnszn\.com%2Fapi%2Fgoogle%2Fcallback/);
  assert.equal((await finishLink(env, 'https://www.nrnszn.com', 'CODE', 'wrong')).ok, false);
  assert.equal((await linkStatus(env)).linked, false);
  await link();
  const st = await linkStatus(env);
  assert.equal(st.linked, true); assert.equal(st.email, 'nick@example.com');
  assert.equal((await finishLink(env, 'https://www.nrnszn.com', 'CODE', new URL(s.url).searchParams.get('state'))).ok, false, 'a state works once');
  assert.equal((await startLink({ DB: env.DB }, 'https://x')).ok, false, 'needs the client id and secret');
});

test('not connected: availability and booking go to the old script unchanged', async () => {
  forgetAccess();
  const { env, calls } = fakes();
  assert.equal(await availability(env, '2026-12-21'), null);
  const r = await handleBook({ request: new Request('https://www.nrnszn.com/api/service-booking', { method: 'POST', body: JSON.stringify({ date: '2026-12-21', time: '10:00', name: 'Jo', email: 'jo@example.com', summary: 'S', total: 50 }) }), env }, async () => true);
  assert.deepEqual(await r.json(), { success: true, from: 'script' });
  const sent = calls.find((c) => c.url.includes('script.google.com'));
  assert.deepEqual(JSON.parse(sent.body), { action: 'book', date: '2026-12-21', time: '10:00', name: 'Jo', email: 'jo@example.com', summary: 'S', total: 50 });
  const a = await handleAvailability({ request: new Request('https://www.nrnszn.com/api/service-booking?date=2026-12-21'), env });
  assert.deepEqual(await a.json(), { success: true, from: 'script' });
  assert.ok(calls.some((c) => c.url.endsWith('?action=availability&date=2026-12-21')));
});

test('connected: a booking adds the event with a Meet link, e-mails the client, and a quote draft appears an hour after the call', async () => {
  forgetAccess();
  const start = zonedToUtc(2026, 12, 22, 14, 0);
  const { env, mails, made, link, calls } = fakes({ events: [{ start: zonedToUtc(2026, 12, 22, 10, 0), end: zonedToUtc(2026, 12, 22, 11, 0) }] });
  await link();
  const now = zonedToUtc(2026, 12, 21, 9, 0);
  const av = await availability(env, '2026-12-22', now);
  assert.equal(av.slots[0].time, '11:00'); assert.equal(av.slots.length, 12);
  const taken = await book(env, { date: '2026-12-22', time: '10:30', name: 'Jo', email: 'jo@example.com' }, now);
  assert.equal(taken.result.success, false);
  const r = await book(env, { date: '2026-12-22', time: '14:00', name: 'Jo Client', email: 'jo@example.com', summary: 'Video production (Music video, $900)', total: 900 }, now);
  assert.deepEqual(r.result, { success: true, time: 'Tuesday, December 22 at 2:00 PM CST', meetLink: 'https://meet.google.com/abc-defg-hij' });
  assert.equal(made.length, 1);
  assert.equal(made[0].summary, 'NuRenaissance consultation — Jo Client');
  assert.deepEqual(made[0].attendees, [{ email: 'jo@example.com' }]);
  assert.equal(made[0].conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.equal(Date.parse(made[0].start.dateTime), start);
  assert.ok(calls.some((c) => c.method === 'POST' && c.url.includes('conferenceDataVersion=1&sendUpdates=all')));
  assert.equal(mails.length, 1); assert.deepEqual(mails[0].to, ['jo@example.com']); assert.match(mails[0].text, /Google Meet: https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.equal(mails[0].from.address, 'projects@nrnszn.com');

  assert.deepEqual(await dueQuotes(env, start + 59 * 60000), { drafted: 0, skipped: 0, waiting: 0 }, 'not before an hour');
  assert.deepEqual(await dueQuotes(env, start + 61 * 60000), { drafted: 1, skipped: 0, waiting: 0 });
  assert.deepEqual(await dueQuotes(env, start + 91 * 60000), { drafted: 0, skipped: 0, waiting: 0 }, 'only once');
  const nickNote = mails[mails.length - 1];
  assert.match(nickNote.subject, /^Quote draft ready: Jo Client/); assert.deepEqual(nickNote.to, ['support@nrnszn.com']);
  const { drafts } = await listDrafts(env);
  assert.equal(drafts.length, 1); assert.equal(drafts[0].kind, 'quote'); assert.equal(drafts[0].to, 'jo@example.com');
  assert.equal(drafts[0].body, quoteText('Jo Client', 'Video production (Music video, $900)', 900, 'Tuesday, December 22 at 2:00 PM CST'));
  const before = mails.length;
  assert.equal((await saveDraft(env, { id: drafts[0].id, to: 'jo@example.com', subject: 'Your quote', body: 'Edited.' })).ok, true);
  assert.equal(mails.length, before, 'nothing goes out until Send');
  assert.equal((await sendDraft(env, drafts[0].id)).ok, true);
  assert.equal(mails.length, before + 1); assert.equal(mails[before].subject, 'Your quote'); assert.equal(mails[before].text, 'Edited.');
  assert.equal((await sendDraft(env, drafts[0].id)).ok, false, 'never twice');
  assert.equal((await listDrafts(env)).sent.length, 1);
});

test('a cancelled call gets no quote draft', async () => {
  forgetAccess();
  const { env, made, link } = fakes();
  await link();
  const now = zonedToUtc(2026, 12, 21, 9, 0), start = zonedToUtc(2026, 12, 22, 11, 0);
  await book(env, { date: '2026-12-22', time: '11:00', name: 'Ann', email: 'ann@example.com' }, now);
  made[0].cancelled = true;
  assert.deepEqual(await dueQuotes(env, start + 2 * 3600000), { drafted: 0, skipped: 1, waiting: 0 });
  assert.equal((await listDrafts(env)).drafts.length, 0);
});

test('Fathom: the client (not Nick) gets a recap draft; with a secret, only signed calls count', async () => {
  forgetAccess();
  const { env, mails } = fakes();
  env.OWNER_EMAILS = 'nick@example.com';
  const meeting = { title: 'Kickoff', share_url: 'https://fathom.video/share/x', default_summary: { markdown_formatted: 'We talked.' }, action_items: [{ description: 'Send deck' }],
    calendar_invitees: [{ email: 'nick@example.com', is_external: false }, { email: 'client@band.com', is_external: true }] };
  assert.equal(findClientEmail(env, meeting), 'client@band.com');
  assert.equal(findClientEmail(env, { invitees: [{ email: 'NICK@example.com' }, { email: 'support@nrnszn.com' }] }), null);
  const out = await fathomRecap(env, meeting);
  assert.deepEqual(out, { success: true, draftedTo: 'client@band.com' });
  const d = (await listDrafts(env)).drafts[0];
  assert.equal(d.kind, 'recap'); assert.equal(d.subject, 'Recap: Kickoff');
  assert.equal(d.body, recapText('Kickoff', 'We talked.', [{ description: 'Send deck' }], 'https://fathom.video/share/x'));
  assert.ok(mails.every((m) => !m.to.includes('client@band.com')), 'the client gets nothing yet');
  assert.equal((await dismissDraft(env, d.id)).ok, true);

  const secretBytes = new Uint8Array(24).map((_, i) => i + 1), secret = 'whsec_' + Buffer.from(secretBytes).toString('base64');
  env.FATHOM_WEBHOOK_SECRET = secret;
  const body = JSON.stringify(meeting), ts = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`m1.${ts}.${body}`))).toString('base64');
  const req = (h) => new Request('https://www.nrnszn.com/api/fathom', { method: 'POST', body, headers: h });
  assert.equal((await handleFathom({ request: req({}), env })).status, 401);
  assert.equal((await handleFathom({ request: req({ 'webhook-id': 'm1', 'webhook-timestamp': ts, 'webhook-signature': 'v1,AAAA' }), env })).status, 401);
  const ok = await handleFathom({ request: req({ 'webhook-id': 'm1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` }), env });
  assert.equal(ok.status, 200); assert.equal((await ok.json()).draftedTo, 'client@band.com');
  assert.equal(await signatureOk(secret, new Headers({ 'webhook-id': 'm1', 'webhook-timestamp': String(Number(ts) - 3600), 'webhook-signature': `v1,${sig}` }), body), false, 'old calls are refused');
});

test('the January music video offer adds its $250 deposit line to the booking and quote e-mails, and only then', () => {
  const jan = 'Video production (January music video, Up to 5 min, $500)';
  const line = 'The January 2027 music video offer ($500) takes a $250 deposit instead, which counts toward its $500.';
  const b = bookingEmail('Jo', jan, 'Monday at 10', 'https://meet.google.com/abc');
  assert.ok(b.text.includes(line)); assert.ok(b.html.includes('takes a $250 deposit instead'));
  assert.ok(quoteText('Jo', jan, 500, 'Monday, January 4 at 10:00 AM CST').includes(line));
  const other = 'Video production (Music video, $900)';
  assert.ok(!bookingEmail('Jo', other, 'Monday at 10', '').text.includes('$250'));
  assert.ok(!quoteText('Jo', other, 900, 'Monday at 10').includes('$250'));
});
