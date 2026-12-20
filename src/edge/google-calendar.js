// Nick's own Google Calendar, reached from Cloudflare (Dec 20, 2026, step 7 of the Apps Script move; Nick picked "keep my booking panel").
// The old NuServices Apps Script used CalendarApp as Nick. Here the site holds a Google sign-in of Nick's own that may ONLY touch calendar
// events (scope calendar.events): list what is on a day, add the consultation with a Meet link, and look an event up later.
//
// One-time setup (docs/google-calendar-setup.md): a small private OAuth app in Nick's Google Cloud project, its client id and secret as the
// Cloudflare secrets GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET, then /admin > Clients & projects > "Connect Google Calendar".
// The sign-in comes back to /api/google/callback, which keeps the long-lived refresh token in the site database (table google_link, one
// row). Nothing here works until that is done, and the booking panel keeps using the Apps Script until then.
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const REDIRECT_PATH = '/api/google/callback';
/** Google only accepts the exact return address set up in the Google app, so it is fixed (www) whichever address /admin was opened on. */
export const siteOrigin = (env) => String((env && env.GOOGLE_OAUTH_REDIRECT_ORIGIN) || 'https://www.nrnszn.com').replace(/\/+$/, '');
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const STATE_TTL_MS = 15 * 60 * 1000;

export const oauthConfigured = (env) => !!(env && String(env.GOOGLE_OAUTH_CLIENT_ID || '').trim() && String(env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim());
const dbOf = (env) => (env && env.DB && typeof env.DB.prepare === 'function' ? env.DB : null);
const f = (env) => (env && env.__fetch) || fetch;

async function ensure(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS google_link (id INTEGER PRIMARY KEY CHECK (id = 1), refresh_token TEXT, email TEXT, connected_at INTEGER, state TEXT, state_until INTEGER)').run();
}

/** { configured, linked, email, connectedAt } for /admin. */
export async function linkStatus(env) {
  const db = dbOf(env);
  if (!db) return { configured: oauthConfigured(env), linked: false, email: '', connectedAt: 0, db: false };
  await ensure(db);
  const r = await db.prepare('SELECT refresh_token, email, connected_at FROM google_link WHERE id = 1').first();
  return { configured: oauthConfigured(env), linked: !!(r && r.refresh_token), email: (r && r.email) || '', connectedAt: Number((r && r.connected_at) || 0), db: true };
}

/** The Google sign-in address for the Connect button. The random state is kept for 15 minutes and checked by the callback. */
export async function startLink(env, origin, now = Date.now()) {
  const db = dbOf(env);
  if (!db) return { ok: false, message: 'The site database is not connected.' };
  if (!oauthConfigured(env)) return { ok: false, message: 'Add the Cloudflare secrets GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET first (docs/google-calendar-setup.md).' };
  await ensure(db);
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const state = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  await db.prepare('INSERT INTO google_link (id, state, state_until) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, state_until = excluded.state_until').bind(state, now + STATE_TTL_MS).run();
  const q = new URLSearchParams({
    client_id: String(env.GOOGLE_OAUTH_CLIENT_ID).trim(), redirect_uri: origin + REDIRECT_PATH, response_type: 'code', scope: `${CALENDAR_SCOPE} email`,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
  });
  return { ok: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString() };
}

/** The callback: checks the state, trades the code for a refresh token and keeps it. Returns { ok, message }. */
export async function finishLink(env, origin, code, state, now = Date.now()) {
  const db = dbOf(env);
  if (!db || !oauthConfigured(env)) return { ok: false, message: 'Google Calendar is not set up on the site yet.' };
  await ensure(db);
  const row = await db.prepare('SELECT state, state_until FROM google_link WHERE id = 1').first();
  if (!row || !row.state || !state || row.state !== state || now > Number(row.state_until || 0)) return { ok: false, message: 'This sign-in link is old. Go back to /admin and press Connect Google Calendar again.' };
  await db.prepare('UPDATE google_link SET state = NULL, state_until = NULL WHERE id = 1').run();
  if (!code) return { ok: false, message: 'Google did not send a sign-in code. Nothing changed.' };
  const r = await f(env)(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000), body: new URLSearchParams({
    code, client_id: String(env.GOOGLE_OAUTH_CLIENT_ID).trim(), client_secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET).trim(), redirect_uri: origin + REDIRECT_PATH, grant_type: 'authorization_code',
  }).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.refresh_token) return { ok: false, message: 'Google did not give the site a lasting sign-in. Nothing changed. Try Connect Google Calendar again.' };
  const scopes = String(j.scope || '').split(/\s+/);
  if (!scopes.includes(CALENDAR_SCOPE)) return { ok: false, message: 'The calendar box was not ticked on Google\u2019s screen, so the site cannot add bookings. Try again and tick it.' };
  let email = '';
  try { const p = JSON.parse(atob(String(j.id_token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); email = String(p.email || ''); } catch { /* the address is only shown in /admin */ }
  await db.prepare('UPDATE google_link SET refresh_token = ?, email = ?, connected_at = ? WHERE id = 1').bind(j.refresh_token, email, now).run();
  accessCache.token = ''; accessCache.until = 0;
  return { ok: true, message: `Google Calendar is connected${email ? ' (' + email + ')' : ''}. The booking panel now uses it.` };
}

/** Removes the kept sign-in (the booking panel goes back to the Apps Script). */
export async function unlink(env) {
  const db = dbOf(env);
  if (!db) return { ok: false };
  await ensure(db);
  await db.prepare('UPDATE google_link SET refresh_token = NULL, email = NULL, connected_at = NULL WHERE id = 1').run();
  accessCache.token = ''; accessCache.until = 0;
  return { ok: true };
}

const accessCache = { token: '', until: 0 };
/** A short-lived Calendar access token, or null when the calendar is not connected or Google refuses. */
export async function accessToken(env, now = Date.now()) {
  if (accessCache.token && now < accessCache.until) return accessCache.token;
  const db = dbOf(env);
  if (!db || !oauthConfigured(env)) return null;
  await ensure(db);
  const row = await db.prepare('SELECT refresh_token FROM google_link WHERE id = 1').first();
  if (!row || !row.refresh_token) return null;
  const r = await f(env)(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000), body: new URLSearchParams({
    refresh_token: row.refresh_token, client_id: String(env.GOOGLE_OAUTH_CLIENT_ID).trim(), client_secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET).trim(), grant_type: 'refresh_token',
  }).toString() }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok || !j.access_token) return null;
  accessCache.token = j.access_token; accessCache.until = now + Math.max(60, Number(j.expires_in || 3600) - 120) * 1000;
  return accessCache.token;
}
export const forgetAccess = () => { accessCache.token = ''; accessCache.until = 0; };

/** Every event between two times (like CalendarApp.getEvents: cancelled ones left out). Throws when Google refuses. */
export async function listEvents(env, token, startMs, endMs) {
  const q = new URLSearchParams({ timeMin: new Date(startMs).toISOString(), timeMax: new Date(endMs).toISOString(), singleEvents: 'true', maxResults: '250', orderBy: 'startTime' });
  const r = await f(env)(`${API}?${q}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('calendar list ' + r.status);
  const j = await r.json();
  return (j.items || []).filter((e) => e.status !== 'cancelled').map((e) => ({ start: eventTime(e.start), end: eventTime(e.end) }));
}
// A timed event has dateTime; an all-day one only a date, which counts from midnight Central (the calendar's own time zone).
function eventTime(t) {
  if (!t) return NaN;
  if (t.dateTime) return Date.parse(t.dateTime);
  const [y, m, d] = String(t.date || '').split('-').map(Number);
  return zonedToUtc(y, m, d, 0, 0, t.timeZone || 'America/Chicago');
}

/** Adds an event (with a Meet link when asked) and e-mails the guests, like Calendar.Events.insert(..., {conferenceDataVersion:1, sendUpdates:'all'}). */
export async function insertEvent(env, token, resource) {
  const r = await f(env)(`${API}?conferenceDataVersion=1&sendUpdates=all`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(resource), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('calendar insert ' + r.status); e.status = r.status; throw e; }
  return j;
}

/** One event by id: 'active', 'cancelled' (cancelled or deleted), or null when Google could not be asked. */
export async function eventState(env, token, id) {
  const r = await f(env)(`${API}/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r) return null;
  if (r.status === 404 || r.status === 410) return 'cancelled';
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  return j.status === 'cancelled' ? 'cancelled' : 'active';
}

// ---- time zones (Workers run in UTC) -------------------------------------------------------------------------------------------------
function offsetMs(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/** The UTC time of a wall-clock time in a time zone (handles daylight saving). */
export function zonedToUtc(y, m, d, h, mi, tz = 'America/Chicago') {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMs(guess, tz);
  t = guess - offsetMs(t, tz);
  return t;
}
