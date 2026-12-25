// The Services page's consultation booking, the quote drafts after a call and the Fathom meeting recaps, on the site (Dec 20, 2026,
// step 7 of the Apps Script move; Nick: "Go with your picks" = keep his own booking panel, and drafts in /admin he sends with one tap).
// Replaces, rule for rule, these parts of apps-script/services/Code.gs:
//   getAvailability(date)     -> availability(): 30-minute slots 10 AM to 5 PM Central, not within the next hour, not over anything on
//                                his calendar (every event counts, all-day ones too, like CalendarApp.getEvents).
//   bookSlot(...)             -> book(): checks the slot is still free, adds "NuRenaissance consultation - <name>" with a Meet link and
//                                the client as a guest (Google e-mails the invite), sends the "You're booked" e-mail and keeps a reminder.
//   sendDueInvoices (30 min)  -> dueQuotes(): one hour after a call's start, unless the event was cancelled or deleted, makes the quote
//                                DRAFT (now in /admin > Clients & projects, not Gmail) and e-mails Nick "Quote draft ready".
//   handleFathomRecap(...)    -> fathomRecap(): the Fathom webhook makes a recap DRAFT for the client.
// Nothing reaches a client from a draft until Nick presses Send in /admin. E-mails go from projects@nrnszn.com (src/edge/client-mail.js).
// Until Google Calendar is connected (src/edge/google-calendar.js) the site hands availability and booking to the Apps Script unchanged.
import { accessToken, listEvents, insertEvent, eventState, zonedToUtc } from './google-calendar.js';
import { sendMail, splitSummaryItems } from './client-mail.js';
import { NOTIFY_EMAIL } from './survey.js';

export const TIMEZONE = 'America/Chicago';
export const WORKING_HOURS_START = 10;
export const WORKING_HOURS_END = 17;
export const SLOT_MINUTES = 30;
export const MEETING_DURATION_MINUTES = 30;
export const BOOKING_LEAD_MINUTES = 60;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SITE = 'https://www.nrnszn.com';
const dbOf = (env) => (env && env.DB && typeof env.DB.prepare === 'function' ? env.DB : null);
const one = (s, n = 200) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim().slice(0, n);

export async function ensureTables(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS service_bookings (id TEXT PRIMARY KEY, name TEXT, email TEXT, summary TEXT, total REAL, time_label TEXT, start_ms INTEGER, event_id TEXT, state TEXT NOT NULL DEFAULT \'pending\', created_ms INTEGER)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS service_drafts (id TEXT PRIMARY KEY, kind TEXT, to_email TEXT, name TEXT, subject TEXT, body TEXT, note TEXT, created_ms INTEGER, state TEXT NOT NULL DEFAULT \'draft\', sent_ms INTEGER)').run();
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---- times in Central --------------------------------------------------------------------------------------------------------------------
const fmt = (ms, o) => new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, ...o }).format(new Date(ms));
const hhmm = (ms) => fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hmma = (ms) => fmt(ms, { hour: 'numeric', minute: '2-digit' });
/** "Saturday, December 20 at 10:00 AM CST", the same as the old script's 'EEEE, MMMM d \'at\' h:mm a zzz'. */
export const timeLabel = (ms) => `${fmt(ms, { weekday: 'long', month: 'long', day: 'numeric' })} at ${hmma(ms)} ${fmt(ms, { timeZoneName: 'short' }).split(' ').pop()}`;
function parseDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return [y, mo, d];
}

/** The slots of one day, from the events already on it (each { start, end } in ms). Pure, so the tests can check it against Code.gs. */
export function freeSlots(dateStr, busy, now) {
  const ymd = parseDate(dateStr);
  if (!ymd) return { error: dateStr ? 'Invalid date' : 'Missing date' };
  const earliest = now + BOOKING_LEAD_MINUTES * 60000;
  const slots = [];
  for (let m = WORKING_HOURS_START * 60; m < WORKING_HOURS_END * 60; m += SLOT_MINUTES) {
    const start = zonedToUtc(ymd[0], ymd[1], ymd[2], Math.floor(m / 60), m % 60, TIMEZONE);
    const end = start + MEETING_DURATION_MINUTES * 60000;
    if (start < earliest) continue;
    if (busy.some((ev) => start < ev.end && end > ev.start)) continue;
    slots.push({ time: hhmm(start), label: hmma(start) });
  }
  return { date: dateStr, slots };
}
function dayBounds(dateStr) {
  const [y, m, d] = parseDate(dateStr);
  return [zonedToUtc(y, m, d, 0, 0, TIMEZONE), zonedToUtc(y, m, d, 23, 59, TIMEZONE) + 59999];
}

/** GET availability. Returns the answer, or null when the calendar is not connected (the caller then asks the Apps Script). */
export async function availability(env, dateStr, now = Date.now()) {
  if (!parseDate(dateStr)) return freeSlots(dateStr, [], now);
  const token = await accessToken(env, now);
  if (!token) return null;
  const [a, b] = dayBounds(dateStr);
  const busy = await listEvents(env, token, a, b).catch(() => null);
  if (!busy) return null;
  return freeSlots(dateStr, busy, now);
}

// ---- the "You're booked" e-mail (same words as buildBookingConfirmationEmail in Code.gs) ---------------------------------------------
// Dec 25, 2026 (Nick): the January 2027 $500 music video takes a $250 deposit. The Services page labels it "January music video",
// so the e-mails add one line only when it was picked; everything else keeps the old words.
export const JANUARY_DEPOSIT_LINE = 'The January 2027 music video offer ($500) takes a $250 deposit instead, which counts toward its $500.';
export const hasJanuaryOffer = (s) => /January music video/.test(String(s || ''));
export function bookingEmail(name, summary, label, meetLink) {
  const lines = [`Hi ${name},`, '', "You're booked! Here's what we'll cover on the call:", '', summary || "(selection not captured — we'll go over it live)", '', 'Time: ' + label];
  if (meetLink) lines.push('Google Meet: ' + meetLink);
  lines.push('', 'Prices on the site are estimates; your written quote after the call has the final price. A $50 deposit books your date and counts toward the total (non-refundable once work is booked).' + (hasJanuaryOffer(summary) ? ' ' + JANUARY_DEPOSIT_LINE : ''),
    '', 'Need to move or cancel the call? Just reply to this e-mail, or change it from the calendar invite. There is no charge.', '', 'Best,', 'NuRenaissance Team');
  const text = lines.join('\n');
  const items = splitSummaryItems(summary);
  return { subject: "You're booked with NuRenaissance Media", text, html: shell('Booking Confirmed', [
    para(`Hi ${name},`), para('You\u2019re booked! Here\u2019s what we\u2019ll cover on the call:'),
    itemTable(items.length ? items : ['(selection not captured — we\u2019ll go over it live)']),
    `<div style="text-align:center;background:#f7f3ff;border-radius:6px;padding:20px;margin-bottom:8px;"><div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#6b5b8a;">Time</div><div style="font-size:22px;font-weight:bold;color:#4a2f7a;margin-top:6px;">${esc(label)}</div></div>`,
    meetLink && /^https:\/\//.test(meetLink) ? `<div style="text-align:center;margin:24px 0;"><a href="${esc(meetLink)}" style="display:inline-block;background:#ffd54a;color:#2b1600;font-weight:bold;font-size:15px;padding:14px 36px;border-radius:6px;text-decoration:none;">Join Google Meet</a></div>` : '',
    small('Need to move or cancel the call? Just reply to this e-mail, or change it from the calendar invite. There is no charge.'),
    small('Prices on the site are estimates; your written quote after the call has the final price. A $50 deposit books your date and counts toward the total (non-refundable once work is booked).' + (hasJanuaryOffer(summary) ? ' ' + JANUARY_DEPOSIT_LINE : '')),
    para('Best,\nNuRenaissance Team'),
  ].join('')) };
}

/** POST book. Returns { result } (the answer for the page) or { fallback: true } when the Apps Script should take it. */
export async function book(env, p, now = Date.now()) {
  const { date, time, name, email, summary, total } = p || {};
  if (!date || !time || !name || !email) return { result: { success: false, error: 'Missing required fields' } };
  if (!EMAIL_RE.test(String(email))) return { result: { success: false, error: 'Invalid email' } };
  const ymd = parseDate(date), hm = /^(\d{2}):(\d{2})$/.exec(String(time));
  if (!ymd || !hm) return { result: { success: false, error: 'Missing required fields' } };
  const token = await accessToken(env, now);
  if (!token) return { fallback: true };
  const start = zonedToUtc(ymd[0], ymd[1], ymd[2], Number(hm[1]), Number(hm[2]), TIMEZONE);
  const end = start + MEETING_DURATION_MINUTES * 60000;
  const busy = await listEvents(env, token, start, end).catch(() => null);
  if (!busy) return { fallback: true }; // Google did not answer before anything was booked: the Apps Script can still try
  if (busy.some((ev) => start < ev.end && end > ev.start)) return { result: { success: false, error: 'That slot was just booked — pick another time' } };
  const cleanName = one(name, 120), cleanSummary = String(summary || '').slice(0, 2000);
  let event;
  try {
    event = await insertEvent(env, token, {
      summary: 'NuRenaissance consultation — ' + cleanName,
      description: 'Services discussed: ' + (cleanSummary || 'not specified'),
      start: { dateTime: new Date(start).toISOString(), timeZone: TIMEZONE }, end: { dateTime: new Date(end).toISOString(), timeZone: TIMEZONE },
      attendees: [{ email: String(email) }],
      conferenceData: { createRequest: { requestId: newId(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    });
  } catch (e) {
    console.error('booking insert', e);
    return { result: { success: false, error: 'We could not book that time.' } }; // never passed on: the event may exist
  }
  const meetLink = event.hangoutLink || '';
  const label = timeLabel(start);
  await sendMail(env, String(email), bookingEmail(cleanName, cleanSummary, label, meetLink), now);
  const db = dbOf(env);
  if (db) {
    try {
      await ensureTables(db);
      await db.prepare('INSERT INTO service_bookings (id, name, email, summary, total, time_label, start_ms, event_id, state, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?)')
        .bind(newId(), cleanName, String(email), cleanSummary, Number(total) || 0, label, start, String(event.id || ''), now).run();
    } catch (e) { console.error('booking reminder', e); }
  }
  return { result: { success: true, time: label, meetLink } };
}

// ---- the quote after a call (same words as buildQuoteInvoiceEmail in Code.gs, plain text so Nick can edit it in /admin) --------------
export function quoteText(name, summary, total, label) {
  const s = summary || '', low = s.toLowerCase();
  const hasInterview = low.includes('interview'), hasRaiseTheBar = low.includes('raise the bar');
  const hasVideo = s.includes('Video production') && !hasInterview && !hasRaiseTheBar;
  const hasPhotography = s.includes('Photography'), hasLivestream = s.includes('Livestream'), hasWeb = s.includes('Web design');
  const hasAdmin = s.includes('Admin services') || s.includes('Artist management'), hasGraphicDesign = s.includes('Graphic design');
  const pay = [];
  if (hasVideo || hasInterview || hasRaiseTheBar || hasPhotography || hasLivestream || hasWeb) pay.push('A $50 deposit books your date, due right after this consultation. It counts toward this total and is non-refundable.' + (hasJanuaryOffer(s) ? ' ' + JANUARY_DEPOSIT_LINE : ''));
  if (hasVideo) pay.push('', 'For the video production portion: the shoot fee is due after the last production date, and the edit fee is due 5 business days after the final draft is completed.');
  if (hasRaiseTheBar) pay.push('', 'For the Raise the Bar performance: $50 books your slot and counts toward the $150 total (plus $50 if you added the vertical cut). The rest is due at the shoot.');
  if (hasPhotography || hasLivestream || hasInterview) pay.push('', 'For the ' + [hasPhotography ? 'photography' : null, hasLivestream ? 'livestream' : null, hasInterview ? 'interview' : null].filter(Boolean).join(', ') + ' portion: the balance is due before the session/event.');
  if (hasWeb) pay.push('', 'For the web design portion: the balance is due immediately on launch.');
  pay.push('', 'Payment can be made through this link, which has all accepted payment options: https://www.nrnszn.com/support');
  const inc = [];
  const add = (h, t) => { if (inc.length) inc.push(''); inc.push(h, t); };
  if (hasInterview) add('\uD83C\uDF99 Interview:', '2 free creative revision rounds included (extra rounds $75/round). Includes high-res promotional stills and a social media promo cadence after the shoot. Raw footage and stills held for 30 days post-shoot, delivered via Google Drive after full payment.');
  if (hasRaiseTheBar) add('\uD83C\uDFA4 Raise the Bar:', 'One mic performance slot filmed at City Limit Studios in Mt. Juliet, TN, produced with the Underground Music Collective. $150: $50 to book, the rest due at the shoot. Optional vertical cut for Reels/TikTok: $50.');
  if (hasVideo) add('\uD83C\uDFA5 Video production:', '2 free creative revision rounds included (extra rounds $75/round). Raw footage transferred at no extra cost after final payment, held for 30 days post-shoot — request early. Additional locations are $50 each ($5/mile beyond 25 miles of the primary shoot). Want your branding removed entirely? White-label buyout is 25% of the total project cost.');
  if (hasPhotography) add('\uD83D\uDCF7 Photography:', 'All session photos delivered in full; you select 10\u201315 for professional light retouching. Extra edited photos beyond that are $10 each (or 5 for $40). Rush delivery within 48 hours is available for $75. Photos delivered via private Google Drive within 10 business days of full payment.');
  if (hasGraphicDesign) add('\uD83C\uDFA8 Graphic design:', 'Full fee due upfront. Includes 2 free revision rounds; additional rounds are $50/round.');
  if (hasWeb) add('\uD83D\uDCBB Web design:', 'Site build completed within 15 business days of receiving all required assets. Includes one 1-hour review session and 2 free revision rounds after that (extra rounds $50/round; meeting time beyond the 1-hour session is $25/hr). A custom site comes with a simple editor you use yourself (included); a Wix site is built in your own Wix account (Wix bills its plan to you). Your domain and accounts are in your name. Optional care plan: $75/month if you would rather we make the edits.');
  if (hasLivestream) add('\uD83D\uDCE1 Livestream:', 'Covers the live broadcast only — highlight reels and clips are billed separately. Stream archive access is immediate after the broadcast; high-quality backup files are available on request within 14 days.');
  if (hasAdmin) add('\uD83D\uDCCB Admin services:', 'One-time services (like Digital Foundation) are non-refundable once work has begun, with 2 free revisions included on deliverables like your YouTube banner (extra rounds $25/round). Recurring services (Monthly Momentum, social media management) are billed at the start of each cycle and require 14 days\u2019 written notice to cancel.');
  return ['Hi ' + name + ',', '', 'Thanks again for your time on ' + label + ". Here's the quote for what we discussed:", '', summary || '(services not captured — fill in before sending)', '', 'Total: $' + (total || 0), '']
    .concat(pay).concat(['']).concat(inc.length ? ["What's included:", ''].concat(inc) : [])
    .concat(['', 'Let us know if you have any questions or want to adjust anything before we lock in your date.', '', 'Best,', 'The NuRenaissance team']).join('\n');
}

/** The every-30-minutes job: quote drafts for calls that started at least an hour ago. Returns { drafted, skipped, waiting }. */
export async function dueQuotes(env, now = Date.now()) {
  const db = dbOf(env);
  const out = { drafted: 0, skipped: 0, waiting: 0 };
  if (!db) return out;
  await ensureTables(db);
  const { results = [] } = await db.prepare('SELECT * FROM service_bookings WHERE state = \'pending\' AND start_ms + 3600000 <= ? ORDER BY start_ms LIMIT 20').bind(now).all();
  if (!results.length) return out;
  const token = await accessToken(env, now);
  for (const b of results) {
    if (b.event_id) {
      const st = token ? await eventState(env, token, b.event_id) : null;
      if (st === null) { out.waiting++; continue; } // Google could not be asked: try again next time, like a blank "Sent" cell
      if (st === 'cancelled') { await db.prepare('UPDATE service_bookings SET state = \'skipped\' WHERE id = ?').bind(b.id).run(); out.skipped++; continue; }
    }
    const id = newId();
    const claim = await db.prepare('UPDATE service_bookings SET state = ? WHERE id = ? AND state = \'pending\'').bind('drafted:' + id, b.id).run();
    if (!claim.meta || !claim.meta.changes) continue; // another run took it
    await db.prepare('INSERT INTO service_drafts (id, kind, to_email, name, subject, body, note, created_ms, state) VALUES (?, \'quote\', ?, ?, ?, ?, ?, ?, \'draft\')')
      .bind(id, b.email, b.name, 'Quote & invoice — NuRenaissance Media', quoteText(b.name, b.summary, b.total, b.time_label), `Consultation was ${b.time_label}. Total in the booking: $${b.total}.`, now).run();
    out.drafted++;
    const fyi = [`A quote for ${b.name} is waiting in nrnszn.com/admin > Clients & projects (made 1 hour after their consultation).`, 'Check the services and total against what you agreed on the call, edit if needed, then press Send.',
      'Tip: after sending, add or update the project in Clients & projects (status "Quote sent") so they can follow it.', '', 'Consultation was: ' + b.time_label, 'Total: $' + b.total, '', 'Services discussed:', b.summary || '(not captured)', '', 'Client email: ' + b.email].join('\n');
    await sendMail(env, env.LEADS_NOTIFY_EMAIL || NOTIFY_EMAIL, textMail('Quote draft ready: ' + b.name, 'Quote draft ready', fyi), now);
  }
  return out;
}

// ---- Fathom meeting recap (same words as buildRecapEmail in Code.gs) ----------------------------------------------------------------------
export function recapText(title, summaryText, actionItems, meetingUrl) {
  const lines = ['Hi,', '', "Great connecting today. Here's a quick recap of what we covered:", '', summaryText || '(summary unavailable — check the Fathom recording)'];
  if (actionItems && actionItems.length) { lines.push('', 'Next steps:'); for (const it of actionItems) lines.push('- ' + (it && typeof it === 'object' ? (it.description || it.text || '') : it)); }
  if (meetingUrl) lines.push('', 'Full recording: ' + meetingUrl);
  lines.push('', "Let us know if we're missing anything, and we'll follow up on next steps — including the service agreement and deposit invoice to lock in your date.", '', 'Best,', 'Nick');
  return lines.join('\n');
}
/** Nick's own addresses, never the client: OWNER_EMAILS, ADMIN_EMAILS, the support address and anything @nrnszn.com. */
function ownerSet(env) {
  return new Set([NOTIFY_EMAIL, ...String((env && env.OWNER_EMAILS) || '').split(/[\s,]+/), ...String((env && env.ADMIN_EMAILS) || '').split(/[\s,]+/)].map((s) => s.trim().toLowerCase()).filter(Boolean));
}
export function findClientEmail(env, meeting) {
  const own = ownerSet(env);
  const people = [].concat(meeting.calendar_invitees || [], meeting.invitees || [], meeting.participants || [], meeting.attendees || []).filter((x) => x && x.email);
  const isOwner = (e) => own.has(e.toLowerCase()) || /@nrnszn\.com$/i.test(e);
  const external = people.find((x) => x.is_external === true && !isOwner(String(x.email)));
  if (external) return String(external.email);
  const other = people.find((x) => !isOwner(String(x.email)));
  return other ? String(other.email) : null;
}
export async function fathomRecap(env, payload, now = Date.now()) {
  const db = dbOf(env);
  if (!db) return { success: false, error: 'The site database is not connected.' };
  const meeting = (payload && payload.meeting) || payload || {};
  const title = meeting.title || meeting.meeting_title || 'our meeting';
  const meetingUrl = meeting.share_url || meeting.meeting_url || meeting.url || '';
  const so = meeting.summary || meeting.default_summary;
  const summaryText = (so && typeof so === 'object' ? (so.markdown_formatted || so.text) : so) || '';
  const actions = meeting.action_items || meeting.actionItems || [];
  const to = findClientEmail(env, meeting);
  if (!to) return { success: false, error: 'No client email found in payload' };
  await ensureTables(db);
  const id = newId();
  await db.prepare('INSERT INTO service_drafts (id, kind, to_email, name, subject, body, note, created_ms, state) VALUES (?, \'recap\', ?, ?, ?, ?, ?, ?, \'draft\')')
    .bind(id, to, '', one('Recap: ' + title, 150), recapText(one(title, 200), String(summaryText).slice(0, 8000), Array.isArray(actions) ? actions.slice(0, 30) : [], /^https:\/\//.test(meetingUrl) ? meetingUrl : ''), 'From Fathom.', now).run();
  await sendMail(env, env.LEADS_NOTIFY_EMAIL || NOTIFY_EMAIL, textMail('Recap draft ready: ' + one(title, 100), 'Recap draft ready',
    `A meeting recap for ${to} is waiting in nrnszn.com/admin > Clients & projects.\n\nRead it, edit if needed, then press Send. Nothing goes to the client until you do.`), now);
  return { success: true, draftedTo: to };
}

// ---- drafts in /admin --------------------------------------------------------------------------------------------------------------
export async function listDrafts(env) {
  const db = dbOf(env);
  if (!db) return { drafts: [], sent: [] };
  await ensureTables(db);
  const d = await db.prepare('SELECT id, kind, to_email, name, subject, body, note, created_ms FROM service_drafts WHERE state = \'draft\' ORDER BY created_ms DESC LIMIT 50').all();
  const s = await db.prepare('SELECT id, kind, to_email, subject, sent_ms FROM service_drafts WHERE state = \'sent\' ORDER BY sent_ms DESC LIMIT 10').all();
  const map = (r) => ({ id: r.id, kind: r.kind, to: r.to_email, name: r.name || '', subject: r.subject, body: r.body, note: r.note || '', created: r.created_ms });
  return { drafts: (d.results || []).map(map), sent: (s.results || []).map((r) => ({ id: r.id, kind: r.kind, to: r.to_email, subject: r.subject, sent: r.sent_ms })) };
}
export async function saveDraft(env, { id, to, subject, body }) {
  const db = dbOf(env);
  if (!db) return { ok: false, message: 'The site database is not connected.' };
  if (!EMAIL_RE.test(String(to || ''))) return { ok: false, message: 'That email address does not look right.' };
  if (!String(subject || '').trim() || !String(body || '').trim()) return { ok: false, message: 'The subject and the message cannot be empty.' };
  await ensureTables(db);
  const r = await db.prepare('UPDATE service_drafts SET to_email = ?, subject = ?, body = ? WHERE id = ? AND state = \'draft\'').bind(one(to, 200), one(subject, 150), String(body).slice(0, 20000), String(id || '')).run();
  return r.meta && r.meta.changes ? { ok: true } : { ok: false, message: 'That draft was already sent or removed.' };
}
/** Nick's one tap: sends the draft as it is now (claimed first, so two taps never send twice). */
export async function sendDraft(env, id, now = Date.now()) {
  const db = dbOf(env);
  if (!db) return { ok: false, message: 'The site database is not connected.' };
  await ensureTables(db);
  const row = await db.prepare('SELECT * FROM service_drafts WHERE id = ? AND state = \'draft\'').bind(String(id || '')).first();
  if (!row) return { ok: false, message: 'That draft was already sent or removed.' };
  const claim = await db.prepare('UPDATE service_drafts SET state = \'sending\' WHERE id = ? AND state = \'draft\'').bind(row.id).run();
  if (!claim.meta || !claim.meta.changes) return { ok: false, message: 'That draft is already being sent.' };
  const r = await sendMail(env, row.to_email, textMail(row.subject, row.kind === 'recap' ? 'Meeting recap' : 'Quote & invoice', row.body), now, { cap: 1000 });
  if (r.sent) { await db.prepare('UPDATE service_drafts SET state = \'sent\', sent_ms = ? WHERE id = ?').bind(now, row.id).run(); return { ok: true }; }
  if (r.reason === 'error') { await db.prepare('UPDATE service_drafts SET state = \'sent\', sent_ms = ?, note = ? WHERE id = ?').bind(now, 'Sending may not have finished; check with the client before sending again.', row.id).run(); return { ok: false, message: 'The email service did not answer in time. It may have gone out, so it was not sent again. Check with the client.' }; }
  await db.prepare('UPDATE service_drafts SET state = \'draft\' WHERE id = ?').bind(row.id).run();
  return { ok: false, message: r.reason === 'no-key' ? 'Email sending is not set up on the site (CF_EMAIL_TOKEN or RESEND_API_KEY).' : 'The email service refused it. Nothing was sent; try again in a minute.' };
}
export async function dismissDraft(env, id) {
  const db = dbOf(env);
  if (!db) return { ok: false };
  await ensureTables(db);
  const r = await db.prepare('UPDATE service_drafts SET state = \'dismissed\' WHERE id = ? AND state = \'draft\'').bind(String(id || '')).run();
  return { ok: !!(r.meta && r.meta.changes) };
}

// ---- e-mail look (the old script's purple header, with the logo hosted on the site instead of attached) ---------------------------------
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const para = (t) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3d2e57;">${esc(t).replace(/\n/g, '<br>')}</p>`;
const small = (t) => `<p style="margin:24px 0 0;font-size:14px;line-height:1.6;color:#6b5b8a;">${esc(t)}</p>`;
const itemTable = (items) => `<table style="width:100%;border-collapse:collapse;margin-bottom:24px;">${items.map((i) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee4fb;color:#3d2e57;font-size:15px;">${esc(i)}</td></tr>`).join('')}</table>`;
function shell(label, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#ffffff;">`
    + `<div style="max-width:600px;margin:0 auto;font-family:Helvetica,Arial,sans-serif;background:#ffffff;">`
    + `<div style="background:#2b1650;padding:28px 32px;text-align:center;"><img src="${SITE}/email/mascot.png" width="60" height="60" style="display:block;margin:0 auto 12px;border:0;" alt="NuRenaissance Media">`
    + `<div style="color:#ffd54a;font-size:22px;font-weight:bold;letter-spacing:1px;">NuRenaissance Media</div><div style="color:#c9a6ff;font-size:13px;letter-spacing:2px;text-transform:uppercase;margin-top:4px;">${esc(label)}</div></div>`
    + `<div style="padding:32px;">${inner}</div><div style="background:#f7f3ff;padding:16px 32px;text-align:center;font-size:12px;color:#6b5b8a;">NuRenaissance Media \u00b7 nrnszn.com</div></div></body></html>`;
}
/** A plain-text e-mail in the branded frame, paragraph by paragraph, https links clickable (like brandedTextHtml in Code.gs). */
export function textMail(subject, label, text) {
  const paras = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => p.trim());
  const body = paras.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3d2e57;">${esc(p.trim()).replace(/https:\/\/[^\s<>"']+/g, (u) => {
    let tail = ''; if (/[.,)]$/.test(u)) { tail = u.slice(-1); u = u.slice(0, -1); }
    return `<a href="${u}" style="color:#c8175f;">${u}</a>${tail}`;
  }).replace(/\n/g, '<br>')}</p>`).join('');
  return { subject: one(subject, 150), text: String(text || ''), html: shell(label, body) };
}
