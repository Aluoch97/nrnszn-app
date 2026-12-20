// The monthly newsletter DRAFT (Dec 20, 2026, Nick: "Build both", answering the suggestion of a monthly newsletter that drafts itself).
// From the 1st of each month (Central time) the site writes ONE draft issue of the NuRenaissance newsletter from what it already knows:
//   * "New on nrnszn.com" (Dec 20, 2026, Nick: "should be the most recent video on the NuRenaissance YouTube and bigger app updates. Like
//     when it goes from up 1.1 to 2 to 3. Not 1.1 to 1.2"): the newest video on the @nrnszn channel (Shorts and live streams left out)
//     and every app whose FIRST version number went up since the last draft (nrnszn.com, Certified, NuDirectory, The Artist Bible)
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
import { cleanKey } from './latest.js';
import { YOUTUBE_CHANNEL_ID } from './survey-recap.js';
import { listPublic } from './events.js';
import { FEEDS } from './feeds.js';
import { ensureMailing, mailingOn } from './mailing.js';

const TZ = 'America/Chicago';
const SITE = 'https://www.nrnszn.com';
export const MAX_EVENTS = 6, MAX_SERVICES = 6;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mailing_drafts (month TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'draft', subject TEXT NOT NULL DEFAULT '',
    heading TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', link_label TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '[]', services TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, news_id INTEGER)`,
];
const ready = new WeakSet();
export async function ensureDrafts(db) {
  if (ready.has(db)) return;
  await ensureMailing(db); await db.batch(SCHEMA.map((s) => db.prepare(s)));
  // apps (Dec 20, 2026): each app's version when that month was recorded, { app id: '3.113' }, to spot a new first number.
  const have = new Set(((await db.prepare('PRAGMA table_info(mailing_drafts)').all()).results || []).map((c) => c.name));
  if (!have.has('apps')) await db.prepare("ALTER TABLE mailing_drafts ADD COLUMN apps TEXT NOT NULL DEFAULT '{}'").run();
  ready.add(db);
}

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

// ---- the newest video on the NuRenaissance YouTube (@nrnszn) ----
const UPLOADS = 'UU' + YOUTUBE_CHANNEL_ID.slice(2);   // a channel's uploads playlist id
export const SHORT_MAX_SECS = 180;                     // Shorts are up to 3 minutes: anything that short is left out
export const isoSecs = (d) => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(d || '')); return m ? ((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) : 0; };
const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;
/** Newest public, non-Short, already-aired video on the channel: { id, title, url, publishedAt }, or null. Never throws. */
export async function latestVideo(env) {
  const f = (env && env.__fetch) || fetch, key = cleanKey(env && env.YOUTUBE_API_KEY);
  try {
    if (key) {
      const q = new URLSearchParams({ part: 'snippet,contentDetails,status', playlistId: UPLOADS, maxResults: '25', key });
      const r = await f('https://www.googleapis.com/youtube/v3/playlistItems?' + q, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('YouTube answered ' + r.status);
      const items = ((await r.json()).items || []).filter((it) => it.status && it.status.privacyStatus === 'public' && it.contentDetails && it.contentDetails.videoId);
      if (!items.length) return null;
      const ids = items.map((it) => it.contentDetails.videoId);
      const v = await f('https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part: 'contentDetails,liveStreamingDetails,snippet', id: ids.join(','), key }), { signal: AbortSignal.timeout(10000) });
      if (!v.ok) throw new Error('YouTube answered ' + v.status);
      const info = new Map(((await v.json()).items || []).map((x) => [x.id, x]));
      const ok = items.map((it) => ({ it, x: info.get(it.contentDetails.videoId) })).filter(({ x }) => x && isoSecs(x.contentDetails && x.contentDetails.duration) > SHORT_MAX_SECS
        && !(x.snippet && ['live', 'upcoming'].includes(x.snippet.liveBroadcastContent)));
      ok.sort((a, b) => String(b.it.contentDetails.videoPublishedAt || '').localeCompare(String(a.it.contentDetails.videoPublishedAt || '')));
      const top = ok[0];
      return top ? { id: top.it.contentDetails.videoId, title: line(top.it.snippet && top.it.snippet.title, 150), url: watchUrl(top.it.contentDetails.videoId), publishedAt: top.it.contentDetails.videoPublishedAt || '' } : null;
    }
    // No key: the channel's public feed (newest first). Shorts link to /shorts/ there, so they are skipped.
    const r = await f('https://www.youtube.com/feeds/videos.xml?channel_id=' + YOUTUBE_CHANNEL_ID, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('YouTube feed answered ' + r.status);
    const xml = await r.text();
    for (const e of xml.split('<entry>').slice(1)) {
      const id = (/<yt:videoId>([\w-]{6,20})<\/yt:videoId>/.exec(e) || [])[1], href = (/<link rel="alternate" href="([^"]+)"/.exec(e) || [])[1] || '';
      if (!id || /\/shorts\//.test(href)) continue;
      const title = ((/<title>([^<]*)<\/title>/.exec(e) || [])[1] || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      return { id, title: line(title, 150), url: watchUrl(id), publishedAt: (/<published>([^<]+)<\/published>/.exec(e) || [])[1] || '' };
    }
    return null;
  } catch (e) { console.error('draft video', e); return null; }
}

// ---- big app updates: a new FIRST version number (2.0, 3.0), never 1.1 -> 1.2 ----
export const APPS = [
  { id: 'nrnszn', name: 'nrnszn.com', url: SITE },
  { id: 'certified', name: 'Certified', url: 'https://play.nrnszn.com', version: 'https://play.nrnszn.com/version.json' },
  { id: 'directory', name: 'NuDirectory', url: 'https://directory.nrnszn.com', version: 'https://directory.nrnszn.com/version.json' },
  { id: 'bible', name: 'The Artist Bible', url: 'https://bible.nrnszn.com', version: 'https://bible.nrnszn.com/version.json' },
];
const major = (v) => { const m = /^(\d+)\.\d+$/.exec(String(v || '')); return m ? Number(m[1]) : null; };
const topRelease = (releases = RELEASES) => ((/^(\d+\.\d+)\b/.exec((releases[0] && releases[0].title) || '') || [])[1]) || '';
/** Each app's current short version ('3.113'); an app that cannot be read is left out. luoh is not listed: it does not show its version file to visitors. */
export async function appVersions(env, releases = RELEASES) {
  const f = (env && env.__fetch) || fetch, out = {};
  const own = topRelease(releases); if (own) out.nrnszn = own;
  await Promise.all(APPS.filter((a) => a.version).map(async (a) => {
    try {
      const r = await f(a.version, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
      if (!r.ok) return;
      const rel = String(((await r.json().catch(() => ({}))) || {}).release || '');
      if (major(rel) != null) out[a.id] = rel;
    } catch { /* that app is skipped this month */ }
  }));
  return out;
}
/** Apps whose first number went up between `before` and `now`, with the new number: [{ name, url, version }]. Unknown before = not counted. */
export function majorJumps(before, now) {
  return APPS.filter((a) => major(before && before[a.id]) != null && major(now[a.id]) != null && major(now[a.id]) > major(before[a.id]))
    .map((a) => ({ name: a.name, url: a.url, version: `${major(now[a.id])}.0` }));
}
/** What nrnszn.com's own x.0 entry says (first sentence), for its line in the draft. */
function ownMajorNote(version, releases = RELEASES) {
  const r = releases.find((x) => new RegExp('^' + version.replace('.', '\\.') + '\\b').test(x.title || ''));
  const t = r && ((r.items && r.items[0]) || (r.intro && r.intro[0]));
  return t ? firstSentence(t) : '';
}

// The services feed, read through the site's cached copy when we know our own address (as autopush does), else directly.
async function servicesNow(env, origin) {
  const text = origin ? await (async () => { const r = await fetch(origin + '/api/feed/services', { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('services feed ' + r.status); return r.text(); })()
    : await FEEDS.services.load(env);
  const d = JSON.parse(text);
  return (d.services || []).filter((s) => s.id && s.name).map((s) => ({ id: String(s.id), name: line(s.name, 80), description: line(s.description, 200) }));
}

/** Builds the draft for month `ym` (the month it is sent in). `seen` = service ids already known. Returns the issue + notes for /admin. */
export async function composeDraft(env, ym, now, { origin = '', seen = null, prevApps = null } = {}) {
  const notes = [];
  const video = await latestVideo(env);
  if (!video) notes.push('The newest YouTube video could not be read, so it is not in this draft.');
  const apps = await appVersions(env);
  const jumps = prevApps ? majorJumps(prevApps, apps) : [];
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
  const fresh = [];
  if (video) fresh.push(`New video: ${video.title} ${video.url}`);
  for (const j of jumps) { const note = j.name === 'nrnszn.com' ? ownMajorNote(j.version) : ''; fresh.push(`${j.name} ${j.version} is out${note ? `: ${note}` : ''} ${j.url}`); }
  if (fresh.length) parts.push('New on nrnszn.com:\n' + fresh.map((u) => `- ${u}`).join('\n'));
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
  return { issue, notes, services: services ? services.map((s) => s.id) : null, apps };
}

const rowShape = (r) => r && ({ month: r.month, label: monthName(r.month), subject: r.subject, heading: r.heading, body: r.body, link: r.link, linkLabel: r.link_label,
  notes: JSON.parse(r.notes || '[]'), at: new Date(Number(r.created_at)).toISOString(), edited: Number(r.updated_at) !== Number(r.created_at), sent: r.news_id != null });

/** The newest services list any earlier month recorded (draft or starting point), or null. */
async function lastSeen(db, beforeYm) {
  const r = await db.prepare("SELECT services FROM mailing_drafts WHERE month < ? AND services <> '[]' ORDER BY month DESC LIMIT 1").bind(beforeYm).first();
  return r ? JSON.parse(r.services) : null;
}

/** The newest app versions any earlier month recorded, or null. */
async function lastApps(db, beforeYm) {
  const r = await db.prepare("SELECT apps FROM mailing_drafts WHERE month < ? AND apps <> '{}' ORDER BY month DESC LIMIT 1").bind(beforeYm).first();
  return r ? JSON.parse(r.apps) : null;
}
const mergeApps = (older, now) => ({ ...(older || {}), ...now });   // an app that could not be read keeps its last known version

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
    const apps = await appVersions(env);
    await db.prepare("INSERT OR IGNORE INTO mailing_drafts (month, kind, services, apps, created_at, updated_at) VALUES (?, 'start', ?, ?, ?, ?)").bind(ym, JSON.stringify(ids), JSON.stringify(apps), now, now).run();
    return { made: false, reason: 'start' };
  }
  const prevApps = await lastApps(db, ym);
  const { issue, notes, services, apps } = await composeDraft(env, ym, now, { origin, seen: await lastSeen(db, ym), prevApps });
  const seenNow = services || (await lastSeen(db, ym)) || [];
  const r = await db.prepare(`INSERT OR IGNORE INTO mailing_drafts (month, kind, subject, heading, body, link, link_label, notes, services, apps, created_at, updated_at)
    VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(ym, issue.subject, issue.heading, issue.body, issue.link, issue.linkLabel, JSON.stringify(notes), JSON.stringify(seenNow), JSON.stringify(mergeApps(prevApps, apps)), now, now).run();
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
  const prevApps = row && row.kind === 'start' ? JSON.parse(row.apps || '{}') : await lastApps(db, ym);
  const { issue, notes, services, apps } = await composeDraft(env, ym, now, { origin, seen, prevApps: prevApps && Object.keys(prevApps).length ? prevApps : null });
  const keep = services || seen || [];
  await db.prepare(`INSERT INTO mailing_drafts (month, kind, subject, heading, body, link, link_label, notes, services, apps, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (month) DO UPDATE SET kind = 'draft', subject = excluded.subject, heading = excluded.heading, body = excluded.body, link = excluded.link,
      link_label = excluded.link_label, notes = excluded.notes, services = CASE WHEN mailing_drafts.kind = 'start' THEN mailing_drafts.services ELSE excluded.services END,
      apps = CASE WHEN mailing_drafts.kind = 'start' THEN mailing_drafts.apps ELSE excluded.apps END,
      created_at = excluded.created_at, updated_at = excluded.updated_at`)
    .bind(ym, issue.subject, issue.heading, issue.body, issue.link, issue.linkLabel, JSON.stringify(notes), JSON.stringify(keep), JSON.stringify(mergeApps(prevApps, apps)), now, now).run();
  return currentDraft(db);
}

/** After an issue is sent from the composer: the draft it came from is used up. */
export async function markDraftSent(db, month, newsId) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return;
  await ensureDrafts(db);
  await db.prepare("UPDATE mailing_drafts SET news_id = ? WHERE month = ? AND kind = 'draft' AND news_id IS NULL").bind(Number(newsId), month).run();
}
