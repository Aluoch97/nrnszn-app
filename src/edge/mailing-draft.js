// The monthly newsletter DRAFT (Dec 20, 2026, Nick: "Build both", answering the suggestion of a monthly newsletter that drafts itself).
// From the 1st of each month (Central time) the site writes ONE draft issue of the NuRenaissance newsletter from what it already knows:
//   * last month's updates to nrnszn.com (the version history, CHANGELOG.md -> changelog-data.js), behind-the-scenes entries left out
//   * services that are new since the last draft (the NuServices feed; names and descriptions only, never prices)
//   * upcoming published events (/admin > Events)
// It is NEVER sent by itself. It waits in /admin > Submissions > Mailing list > Send the NuRenaissance newsletter, filled into the form;
// Nick edits it, sends himself a test and presses send (mailing-news.js). Sending it marks the draft as used.
//
// No timer is needed: like the automatic phone notifications, a normal page view (/api/hit) runs maybeMonthlyDraft (at most one database
// read per isolate per month once the draft exists), and opening the newsletter in /admin does the same. The month the feature first runs
// in only records a starting point (kind 'start': which services exist), so the first real draft is the next 1st and "new services"
// means new since then. A draft is written with INSERT OR IGNORE, so it never overwrites Nick's saved edits; "Make a fresh draft" in /admin
// (rebuildDraft) is the only thing that replaces one, and only while it is unsent.
import { RELEASES } from './changelog-data.js';
import { listPublic } from './events.js';
import { FEEDS } from './feeds.js';
import { ensureMailing, mailingOn } from './mailing.js';

const TZ = 'America/Chicago';
const SITE = 'https://www.nrnszn.com';
export const MAX_UPDATES = 8, MAX_EVENTS = 6, MAX_SERVICES = 6;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mailing_drafts (month TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'draft', subject TEXT NOT NULL DEFAULT '',
    heading TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', link_label TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '[]', services TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, news_id INTEGER)`,
];
const ready = new WeakSet();
export async function ensureDrafts(db) { if (ready.has(db)) return; await ensureMailing(db); await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }

/** 'YYYY-MM' of `now` in Central time. */
export const centralMonth = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(new Date(now)).slice(0, 7);
const centralDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
export const prevMonth = (ym) => { let [y, m] = ym.split('-').map(Number); m -= 1; if (!m) { m = 12; y -= 1; } return `${y}-${String(m).padStart(2, '0')}`; };
export const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const prettyDay = (iso) => { const d = new Date(iso + 'T12:00:00Z'); return isNaN(d) ? iso : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); };
const line = (v, n) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** First sentence (or the whole thing if short), so a long changelog entry stays one line in the e-mail. */
const firstSentence = (t) => {
  const s = line(t, 600), re = /[.!?](?=\s|$)/g;
  for (let m; (m = re.exec(s));) {
    const cut = s.slice(0, m.index + 1);
    if (cut.length >= 20 && cut.length <= 260 && (cut.match(/"/g) || []).length % 2 === 0) return cut;   // never stop inside a quote
    if (cut.length > 260) break;
  }
  return s.length > 260 ? s.slice(0, 257).replace(/\s+\S*$/, '') + '…' : s;
};

// Version-history entries that are only about the inside of the site are left out of the newsletter.
const BACKSTAGE = /nothing changes for visitors|behind the scenes|\/admin|briefly had|removed again|took out the .* that \d|for nick|github|cloudflare|resend|apps script|d1\b|secret|database/i;

/** The site's own updates in month `ym` (from the version history), newest first, visitor-facing only. */
export function monthUpdates(ym, releases = RELEASES) {
  const [y, m] = ym.split('-').map(Number), want = `${SHORT[m - 1]} `;
  const out = [];
  for (const r of releases) {
    const dm = /·\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(r.title || '');
    if (!dm || Number(dm[3]) !== y || dm[1] + ' ' !== want) continue;
    for (const t of (r.items && r.items.length ? r.items : r.intro || [])) {
      if (BACKSTAGE.test(t)) continue;
      const s = firstSentence(t);
      if (s && !out.includes(s)) out.push(s);
    }
  }
  return out;
}

// The services feed, read through the site's cached copy when we know our own address (as autopush does), else directly.
async function servicesNow(env, origin) {
  const text = origin ? await (async () => { const r = await fetch(origin + '/api/feed/services', { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('services feed ' + r.status); return r.text(); })()
    : await FEEDS.services.load(env);
  const d = JSON.parse(text);
  return (d.services || []).filter((s) => s.id && s.name).map((s) => ({ id: String(s.id), name: line(s.name, 80), description: line(s.description, 200) }));
}

/** Builds the draft for month `ym` (the month it is sent in). `seen` = service ids already known. Returns the issue + notes for /admin. */
export async function composeDraft(env, ym, now, { origin = '', seen = null } = {}) {
  const notes = [];
  const last = prevMonth(ym);
  const updates = monthUpdates(last).slice(0, MAX_UPDATES);
  if (!updates.length) notes.push(`No visitor-facing site updates were listed in ${monthName(last)}.`);
  let services = null, newServices = [];
  try { services = await servicesNow(env, origin); } catch (e) { console.error('draft services', e); notes.push('The services list could not be read, so new services are not in this draft.'); }
  if (services) {
    if (seen) newServices = services.filter((s) => !seen.includes(s.id)).slice(0, MAX_SERVICES);
    else notes.push('This is the first draft, so no service counts as new yet.');
  }
  let events = [];
  try {
    const today = centralDay(now);
    events = (await listPublic(env.DB)).filter((e) => e.day >= today).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(0, MAX_EVENTS);
  } catch (e) { console.error('draft events', e); notes.push('The events could not be read, so upcoming events are not in this draft.'); }
  if (!events.length) notes.push('No upcoming events are published in /admin > Events.');

  const parts = [`Here is what is new at NuRenaissance Media this month.`];
  if (updates.length) parts.push(`New on nrnszn.com in ${MONTHS[Number(last.slice(5)) - 1]}:\n` + updates.map((u) => `- ${u}`).join('\n'));
  if (newServices.length) parts.push('New services:\n' + newServices.map((s) => `- ${s.name}${s.description ? `: ${s.description}` : ''}`).join('\n'));
  if (events.length) parts.push('Coming up:\n' + events.map((e) => `- ${prettyDay(e.day)}: ${line(e.title, 120)}${e.where ? `, ${line(e.where, 120)}` : ''}`).join('\n'));
  parts.push(`Want to work with us? See our services and book at ${SITE}/services`);
  const issue = {
    subject: `NuRenaissance Media · ${monthName(ym)}`,
    heading: `What's new at NuRenaissance: ${MONTHS[Number(ym.slice(5)) - 1]}`,
    body: parts.join('\n\n').slice(0, 6000),
    link: events.length ? `${SITE}/events` : `${SITE}/services`,
    linkLabel: events.length ? 'See what is coming up' : 'See our services',
  };
  return { issue, notes, services: services ? services.map((s) => s.id) : null };
}

const rowShape = (r) => r && ({ month: r.month, label: monthName(r.month), subject: r.subject, heading: r.heading, body: r.body, link: r.link, linkLabel: r.link_label,
  notes: JSON.parse(r.notes || '[]'), at: new Date(Number(r.created_at)).toISOString(), edited: Number(r.updated_at) !== Number(r.created_at), sent: r.news_id != null });

/** The newest services list any earlier month recorded (draft or starting point), or null. */
async function lastSeen(db, beforeYm) {
  const r = await db.prepare("SELECT services FROM mailing_drafts WHERE month < ? AND services <> '[]' ORDER BY month DESC LIMIT 1").bind(beforeYm).first();
  return r ? JSON.parse(r.services) : null;
}

/** Makes this month's draft if it does not exist yet. The very first month only records the starting point. Returns what it did. */
export async function ensureMonthlyDraft(env, now = Date.now(), origin = '') {
  if (!mailingOn(env)) return { made: false, reason: 'off' };
  const db = env.DB;
  await ensureDrafts(db);
  const ym = centralMonth(now);
  if (await db.prepare('SELECT 1 AS x FROM mailing_drafts WHERE month = ?').bind(ym).first()) return { made: false, reason: 'exists' };
  const any = await db.prepare('SELECT 1 AS x FROM mailing_drafts LIMIT 1').first();
  if (!any) {
    // First run ever: remember which services exist, write no draft (the first one comes on the next 1st).
    let ids = [];
    try { ids = (await servicesNow(env, origin)).map((s) => s.id); } catch (e) { console.error('draft start', e); return { made: false, reason: 'services-unreadable' }; }
    await db.prepare("INSERT OR IGNORE INTO mailing_drafts (month, kind, services, created_at, updated_at) VALUES (?, 'start', ?, ?, ?)").bind(ym, JSON.stringify(ids), now, now).run();
    return { made: false, reason: 'start' };
  }
  const { issue, notes, services } = await composeDraft(env, ym, now, { origin, seen: await lastSeen(db, ym) });
  const seenNow = services || (await lastSeen(db, ym)) || [];
  const r = await db.prepare(`INSERT OR IGNORE INTO mailing_drafts (month, kind, subject, heading, body, link, link_label, notes, services, created_at, updated_at)
    VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(ym, issue.subject, issue.heading, issue.body, issue.link, issue.linkLabel, JSON.stringify(notes), JSON.stringify(seenNow), now, now).run();
  return { made: (Number((r.meta || {}).changes) || 0) > 0, month: ym };
}

let checkedMonth = '', lastTry = 0;
export const RETRY_MS = 10 * 60e3;
/** Called on every page view (functions/api/hit.js): once the month's draft exists, nothing; before that, at most one try per isolate
 *  every RETRY_MS (a source that cannot be read is tried again later). Never throws. */
export async function maybeMonthlyDraft(env, { origin = '', now = Date.now() } = {}) {
  try {
    const ym = centralMonth(now);
    if (checkedMonth === ym || now - lastTry < RETRY_MS || !mailingOn(env || {})) return;
    lastTry = now;
    const r = await ensureMonthlyDraft(env, now, origin);
    if (r.reason === 'exists' || r.made || r.reason === 'start') checkedMonth = ym;
  } catch (e) { console.error('monthly draft', e); }
}
export const _resetCheck = () => { checkedMonth = ''; lastTry = 0; };   // tests

/** The newest unsent draft, for the composer in /admin (or null). */
export async function currentDraft(db) {
  await ensureDrafts(db);
  // Only the newest month's draft, and only while unsent (an older unsent one never comes back after a newer issue went out).
  const r = await db.prepare("SELECT * FROM mailing_drafts WHERE kind = 'draft' ORDER BY month DESC LIMIT 1").first();
  return r && r.news_id == null ? rowShape(r) : null;
}

/** /admin "Save draft": keeps Nick's edits to the open draft (or starts this month's if there is none). */
export async function saveDraft(env, input, now = Date.now()) {
  const db = env.DB;
  await ensureDrafts(db);
  const ym = /^\d{4}-\d{2}$/.test(String(input && input.month || '')) ? input.month : centralMonth(now);
  const f = { subject: line(input && input.subject, 120), heading: line(input && input.heading, 120), body: String((input && input.body) || '').replace(/\r\n?/g, '\n').slice(0, 6000),
    link: line(input && input.link, 500), linkLabel: line(input && input.linkLabel, 40) };
  if (f.link && !/^https:\/\/[^\s<>"]+$/.test(f.link)) throw new Error('The button link must start with https://');
  const row = await db.prepare('SELECT * FROM mailing_drafts WHERE month = ?').bind(ym).first();
  if (row && row.news_id != null) throw new Error('That draft was already sent. Start a new one with "Make a fresh draft".');
  if (row) await db.prepare("UPDATE mailing_drafts SET kind = 'draft', subject = ?, heading = ?, body = ?, link = ?, link_label = ?, updated_at = ? WHERE month = ?")
    .bind(f.subject, f.heading, f.body, f.link, f.linkLabel, Math.max(now, Number(row.created_at) + 1), ym).run();
  else await db.prepare("INSERT INTO mailing_drafts (month, kind, subject, heading, body, link, link_label, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?)")
    .bind(ym, f.subject, f.heading, f.body, f.link, f.linkLabel, now, now + 1).run();
  return currentDraft(db);
}

/** /admin "Make a fresh draft": rebuilds this month's draft from the site now (replaces an unsent one, edits included). */
export async function rebuildDraft(env, now = Date.now(), origin = '') {
  if (!mailingOn(env)) throw new Error('The mailing list is not switched on yet (see docs/mailing-list-setup.md).');
  const db = env.DB;
  await ensureDrafts(db);
  const ym = centralMonth(now);
  const row = await db.prepare('SELECT * FROM mailing_drafts WHERE month = ?').bind(ym).first();
  if (row && row.news_id != null) throw new Error(`The ${monthName(ym)} newsletter was already sent. The next draft comes on the 1st.`);
  const seen = row && row.kind === 'draft' ? await lastSeen(db, ym) : (row ? JSON.parse(row.services || '[]') : await lastSeen(db, ym));
  const { issue, notes, services } = await composeDraft(env, ym, now, { origin, seen });
  const keep = services || seen || [];
  await db.prepare(`INSERT INTO mailing_drafts (month, kind, subject, heading, body, link, link_label, notes, services, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (month) DO UPDATE SET kind = 'draft', subject = excluded.subject, heading = excluded.heading, body = excluded.body, link = excluded.link,
      link_label = excluded.link_label, notes = excluded.notes, services = CASE WHEN mailing_drafts.kind = 'start' THEN mailing_drafts.services ELSE excluded.services END,
      created_at = excluded.created_at, updated_at = excluded.updated_at`)
    .bind(ym, issue.subject, issue.heading, issue.body, issue.link, issue.linkLabel, JSON.stringify(notes), JSON.stringify(keep), now, now).run();
  return currentDraft(db);
}

/** After an issue is sent from the composer: the draft it came from is used up. */
export async function markDraftSent(db, month, newsId) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return;
  await ensureDrafts(db);
  await db.prepare("UPDATE mailing_drafts SET news_id = ? WHERE month = ? AND kind = 'draft' AND news_id IS NULL").bind(Number(newsId), month).run();
}
