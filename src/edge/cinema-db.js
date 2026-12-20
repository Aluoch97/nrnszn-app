// NuCinema catalog in the site's own D1 database (binding DB), edited in /admin > Cinema (step 4 of moving off Apps Script).
//
// One table row = one Sheet row, with the same 13 columns as apps-script/cinema/Code.gs (VideoID … ShowTitle) and a position
// that keeps the Sheet's order. The public feed builds the catalog with the SAME buildCatalog() the Sheet reader uses, so the
// answer is identical rule for rule. What it replaces from the Apps Script:
//   - the Sheet as the place you edit the catalog          -> /admin > Cinema (add, edit, hide, delete, move up/down)
//   - "Check for New Uploads Now" + the daily 6 AM timer   -> checkNewUploads(); runs once a day from the first page view after
//                                                             6 AM Central (maybeDailyCheck, called by /api/hit) and from a button
//   - "Import Episodes for a Show..."                      -> importShowEpisodes()
// The one-time copy from the Sheet (importFromSheet) switches it on: until the table has rows, the feed keeps reading the Sheet,
// and if the database ever fails the feed falls back to the Sheet, then to the old Apps Script (src/edge/feeds.js).
import { ensureDb } from './db.js';
import { buildCatalog, HEADERS, readCatalogRows, CINEMA_SHEET_ID } from './cinema.js';
import { parseServiceAccount, getAccessToken, SHEETS_SCOPE } from './google.js';
import { cleanKey } from './latest.js';

export const CHANNEL_ID = 'UCy-wvitXVh2is_RHwQBBRjQ'; // @nrnszn, same as Code.gs
export const UPLOADS_PLAYLIST = 'UU' + CHANNEL_ID.slice(2); // every channel's hidden "all uploads" playlist
export const MAX_ROWS = 2000;
export const TYPES = ['video', 'playlist', 'episode'];
export const STATUSES = ['Approved', 'New', 'Hidden']; // only Approved shows on the site (like the Sheet)
const TZ = 'America/Chicago';
export const CHECK_HOUR = 6; // the daily check runs from the first page view after 6 AM Central, like the old timer

const COLS = ['video_id', 'title', 'type', 'source_url', 'row_name', 'sub', 'synopsis', 'imdb', 'thumbnail', 'is_feature', 'status', 'badge', 'show_title'];
const LIMITS = { video_id: 40, title: 200, type: 20, source_url: 500, row_name: 40, sub: 80, synopsis: 3000, imdb: 500, thumbnail: 800, status: 20, badge: 60, show_title: 200 };

export const centralDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
const centralHour = (now) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The two cinema tables. Made on first use, like the rest of the site's database. */
export async function ensureCinema(db) {
  await ensureDb(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cinema_rows (
      id TEXT PRIMARY KEY, pos INTEGER NOT NULL, video_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '', row_name TEXT NOT NULL DEFAULT '', sub TEXT NOT NULL DEFAULT '', synopsis TEXT NOT NULL DEFAULT '',
      imdb TEXT NOT NULL DEFAULT '', thumbnail TEXT NOT NULL DEFAULT '', is_feature INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT '',
      badge TEXT NOT NULL DEFAULT '', show_title TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS cinema_rows_pos ON cinema_rows (pos)'),
    db.prepare('CREATE TABLE IF NOT EXISTS cinema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
  ]);
}

const getMeta = async (db, k) => { const r = await db.prepare('SELECT v FROM cinema_meta WHERE k = ?').bind(k).first(); return r ? r.v : null; };
const setMeta = (db, k, v) => db.prepare('INSERT INTO cinema_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v));

// A Sheet cell (string, number or true/false) as text for the table. is_feature keeps the Sheet's rule: true when it reads "true".
const cellText = (v) => (v === undefined || v === null ? '' : String(v));

/** A Sheet data row (13 cells, maybe short) as table values. */
function fromSheetRow(r) {
  const c = (i) => cellText(r && r[i]);
  return { video_id: c(0), title: c(1), type: c(2), source_url: c(3), row_name: c(4), sub: c(5), synopsis: c(6), imdb: c(7), thumbnail: c(8),
    is_feature: String(r && r[9]).toLowerCase() === 'true' ? 1 : 0, status: c(10), badge: c(11), show_title: c(12) };
}

/** A table row back as the 13 Sheet cells, so buildCatalog() reads it exactly as it reads the Sheet. */
export function toSheetRow(t) {
  return [t.video_id, t.title, t.type, t.source_url, t.row_name, t.sub, t.synopsis, t.imdb, t.thumbnail, t.is_feature ? true : false, t.status, t.badge, t.show_title];
}

/** How a row looks in /admin. */
const shape = (t) => ({ id: t.id, pos: Number(t.pos), videoId: t.video_id, title: t.title, type: t.type, url: t.source_url, row: t.row_name, sub: t.sub,
  synopsis: t.synopsis, imdb: t.imdb, thumbnail: t.thumbnail, feature: !!Number(t.is_feature), status: t.status, badge: t.badge, show: t.show_title });

async function allRows(db) {
  return (await db.prepare(`SELECT id, pos, ${COLS.join(', ')} FROM cinema_rows ORDER BY pos, id`).all()).results || [];
}
export async function rowCount(db) {
  await ensureCinema(db);
  const r = await db.prepare('SELECT COUNT(*) AS n FROM cinema_rows').first();
  return Number((r && r.n) || 0);
}

/** The public catalog from the database, or null when nothing has been copied in yet (the feed then reads the Sheet). */
export async function dbCatalog(db) {
  await ensureCinema(db);
  const rows = await allRows(db);
  if (!rows.length) return null;
  return buildCatalog(rows.map(toSheetRow));
}

/** Everything /admin > Cinema shows. */
export async function cinemaStatus(db, env = {}) {
  await ensureCinema(db);
  const rows = (await allRows(db)).map(shape);
  const lastCheck = await getMeta(db, 'last_check');
  const imported = await getMeta(db, 'imported_at');
  return { rows, count: rows.length, on: rows.length > 0, importedAt: imported ? Number(imported) : null, lastCheck: lastCheck ? JSON.parse(lastCheck) : null,
    youtube: !!cleanKey(env.YOUTUBE_API_KEY), sheetKey: !!String(env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim() };
}

// ---- checking what /admin sends ------------------------------------------------------------------------------------------------
const isHttps = (s) => { try { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const one = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

/** Checks a row from /admin. Answers { ok, row } or { ok:false, error } in plain words. */
export function cleanRow(input) {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Nothing to save.' };
  const row = {
    video_id: one(input.videoId, LIMITS.video_id), title: one(input.title, LIMITS.title), type: one(input.type, 20).toLowerCase(),
    source_url: one(input.url, LIMITS.source_url), row_name: one(input.row, LIMITS.row_name), sub: one(input.sub, LIMITS.sub),
    synopsis: String(input.synopsis === undefined || input.synopsis === null ? '' : input.synopsis).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, LIMITS.synopsis),
    imdb: one(input.imdb, LIMITS.imdb), thumbnail: one(input.thumbnail, LIMITS.thumbnail), is_feature: input.feature === true ? 1 : 0,
    status: one(input.status, 20), badge: one(input.badge, LIMITS.badge), show_title: one(input.show, LIMITS.show_title),
  };
  if (!row.title) return { ok: false, error: 'Give it a title.' };
  if (!TYPES.includes(row.type)) return { ok: false, error: 'Pick a kind: film or video, show, or episode.' };
  const st = STATUSES.find((s) => s.toLowerCase() === row.status.toLowerCase());
  if (!st) return { ok: false, error: 'Pick whether it shows on the site.' };
  row.status = st;
  if (row.video_id && !/^[A-Za-z0-9_-]{6,20}$/.test(row.video_id)) return { ok: false, error: 'The YouTube video ID does not look right.' };
  for (const [k, label] of [['source_url', 'The video link'], ['imdb', 'The IMDb link'], ['thumbnail', 'The poster picture link']]) {
    if (row[k] && !isHttps(row[k])) return { ok: false, error: `${label} must start with https://` };
  }
  if (row.type === 'episode') {
    if (!row.show_title) return { ok: false, error: 'An episode needs the show it belongs to.' };
    row.row_name = row.row_name || 'Shows';
  } else row.show_title = '';
  if (row.type === 'playlist') row.row_name = 'Shows';
  if (row.type === 'video' && row.row_name === 'Shows') return { ok: false, error: 'A film or video goes in a Films row. Pick "Show" to add a show.' };
  return { ok: true, row };
}

/** Add (no id) or edit (id) one row. A new row goes to the end, like appending to the Sheet. */
export async function saveRow(db, input, now = Date.now()) {
  const c = cleanRow(input);
  if (!c.ok) return c;
  await ensureCinema(db);
  const r = c.row;
  if (input.id !== undefined && input.id !== null && input.id !== '') {
    const id = String(input.id);
    if (!/^[a-f0-9]{12}$/.test(id)) return { ok: false, error: 'That entry is not in the catalog any more.' };
    const res = await db.prepare(`UPDATE cinema_rows SET ${COLS.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...COLS.map((k) => r[k]), now, id).run();
    if (!res.meta || !res.meta.changes) return { ok: false, error: 'That entry is not in the catalog any more.' };
    return { ok: true, id };
  }
  if ((await rowCount(db)) >= MAX_ROWS) return { ok: false, error: `The catalog is full (${MAX_ROWS} entries).` };
  const id = newId(), pos = await nextPos(db);
  await db.prepare(`INSERT INTO cinema_rows (id, pos, ${COLS.join(', ')}, updated_at) VALUES (?, ?, ${COLS.map(() => '?').join(', ')}, ?)`).bind(id, pos, ...COLS.map((k) => r[k]), now).run();
  return { ok: true, id };
}

async function nextPos(db) {
  const r = await db.prepare('SELECT COALESCE(MAX(pos), 0) AS m FROM cinema_rows').first();
  return Number((r && r.m) || 0) + 1;
}

export async function deleteRow(db, id) {
  if (!/^[a-f0-9]{12}$/.test(String(id || ''))) return { ok: false, error: 'That entry is not in the catalog any more.' };
  await ensureCinema(db);
  const res = await db.prepare('DELETE FROM cinema_rows WHERE id = ?').bind(String(id)).run();
  return res.meta && res.meta.changes ? { ok: true } : { ok: false, error: 'That entry is not in the catalog any more.' };
}

/** Swap a row with the one above (dir -1) or below (dir 1). Order decides the order of rows and episodes on the site. */
export async function moveRow(db, id, dir) {
  if (!/^[a-f0-9]{12}$/.test(String(id || '')) || ![-1, 1].includes(Number(dir))) return { ok: false, error: 'Bad request.' };
  await ensureCinema(db);
  const rows = await allRows(db);
  const i = rows.findIndex((r) => r.id === id), j = i + Number(dir);
  if (i < 0) return { ok: false, error: 'That entry is not in the catalog any more.' };
  if (j < 0 || j >= rows.length) return { ok: true };
  await db.batch([
    db.prepare('UPDATE cinema_rows SET pos = ? WHERE id = ?').bind(Number(rows[j].pos), rows[i].id),
    db.prepare('UPDATE cinema_rows SET pos = ? WHERE id = ?').bind(Number(rows[i].pos), rows[j].id),
  ]);
  return { ok: true };
}

// Many rows in ONE query each 200 rows: the rows travel as one JSON text read back with json_each(), because D1 allows only
// 100 bound values per query and a limited number of queries per request (50 on the free plan).
const CHUNK = 200;
const INSERT_JSON = `INSERT INTO cinema_rows (id, pos, ${COLS.join(', ')}, updated_at) SELECT json_extract(value, '$.id'), json_extract(value, '$.pos'), ${COLS.map((k) => `json_extract(value, '$.${k}')`).join(', ')}, json_extract(value, '$.updated_at') FROM json_each(?)`;
function insertStatements(db, rows, firstPos, now) {
  const out = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK).map((t, j) => ({ ...Object.fromEntries(COLS.map((k) => [k, t[k]])), id: newId(), pos: firstPos + i + j, updated_at: now }));
    out.push(db.prepare(INSERT_JSON).bind(JSON.stringify(part)));
  }
  return out;
}

/** Put the given Sheet data rows in the table, replacing what is there, in the Sheet's order. */
export async function replaceWithSheetRows(db, sheetRows, now = Date.now()) {
  await ensureCinema(db);
  const rows = (sheetRows || []).filter((r) => Array.isArray(r) && r.some((v) => cellText(v).trim() !== '')).slice(0, MAX_ROWS).map((r) => {
    const t = fromSheetRow(r);
    for (const k of Object.keys(LIMITS)) t[k] = String(t[k]).slice(0, LIMITS[k]);
    return t;
  });
  await db.batch([db.prepare('DELETE FROM cinema_rows'), ...insertStatements(db, rows, 1, now), setMeta(db, 'imported_at', now)]);
  return rows.length;
}

/**
 * The one-time copy from the NuCinema Sheet (read-only key GOOGLE_SERVICE_ACCOUNT_JSON). Refused when the catalog already has rows,
 * unless `replace` is true, so a second tap cannot wipe edits made in /admin.
 */
export async function importFromSheet(db, env, { replace = false, fetchRows } = {}) {
  await ensureCinema(db);
  const have = await rowCount(db);
  if (have && !replace) return { ok: false, result: 'has-rows', error: `The catalog already has ${have} entries. Copying again would replace them and any edits made here.` };
  let rows;
  if (fetchRows) rows = await fetchRows();
  else {
    const secret = String(env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
    if (!secret) return { ok: false, result: 'no-key', error: 'The site cannot read the NuCinema sheet yet: the Cloudflare secret GOOGLE_SERVICE_ACCOUNT_JSON is missing (docs/cinema-sheet-setup.md).' };
    const token = await getAccessToken(parseServiceAccount(secret), Date.now(), SHEETS_SCOPE);
    rows = await readCatalogRows(token, env.CINEMA_SHEET_ID || CINEMA_SHEET_ID);
  }
  const check = buildCatalog(rows);
  if (!check.films.length && !check.shows.length) return { ok: false, result: 'empty', error: 'The sheet came back with nothing to show, so nothing was copied.' };
  const n = await replaceWithSheetRows(db, rows);
  return { ok: true, copied: n };
}

// ---- YouTube ---------------------------------------------------------------------------------------------------------------------
/** [{ videoId, title }] newest first, skipping private and deleted videos, like fetchPlaylistEntries_ in Code.gs. */
export async function fetchPlaylistEntries(key, playlistId, maxPages = 0, fetchImpl = fetch) {
  if (!/^[A-Za-z0-9_-]{10,80}$/.test(String(playlistId || ''))) throw new Error('That does not look like a YouTube playlist ID.');
  const entries = [];
  let pageToken = '', pages = 0;
  do {
    const u = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
    u.searchParams.set('part', 'snippet,status'); u.searchParams.set('maxResults', '50'); u.searchParams.set('playlistId', playlistId); u.searchParams.set('key', key);
    if (pageToken) u.searchParams.set('pageToken', pageToken);
    const res = await fetchImpl(u.toString(), { signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(`YouTube answered ${res.status}${data.error && data.error.message ? ': ' + String(data.error.message).slice(0, 120) : ''}`);
    for (const item of data.items || []) {
      const sn = item.snippet || {}, videoId = sn.resourceId && sn.resourceId.videoId, privacy = item.status && item.status.privacyStatus;
      if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) continue;
      if (privacy === 'private' || privacy === 'privacyStatusUnspecified') continue;
      if (sn.title === 'Private video' || sn.title === 'Deleted video') continue;
      entries.push({ videoId, title: String(sn.title || '').slice(0, LIMITS.title) });
    }
    pageToken = data.nextPageToken || '';
    pages++;
  } while (pageToken && (!maxPages || pages < maxPages) && pages < 40);
  return entries;
}

async function existingIds(db) {
  return new Set(((await db.prepare('SELECT video_id FROM cinema_rows').all()).results || []).map((r) => r.video_id).filter(Boolean));
}
const ytRow = (videoId, title, extra) => ({ video_id: videoId, title, type: 'video', source_url: `https://youtu.be/${videoId}`, row_name: '', sub: '', synopsis: '', imdb: '',
  thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`, is_feature: 0, status: 'New', badge: '', show_title: '', ...extra });

async function addRows(db, rows, now) {
  if (!rows.length) return 0;
  const room = Math.max(0, MAX_ROWS - (await rowCount(db)));
  const list = rows.slice(0, room);
  if (list.length) await db.batch(insertStatements(db, list, await nextPos(db), now));
  return list.length;
}

/** The newest 50 channel uploads not in the catalog yet, added as "New" (hidden until you sort them), like checkForNewUploads(). */
export async function checkNewUploads(db, env, now = Date.now(), fetchImpl = fetch) {
  const key = cleanKey(env.YOUTUBE_API_KEY);
  if (!key) return { ok: false, result: 'no-key', error: 'The Cloudflare secret YOUTUBE_API_KEY is missing.' };
  await ensureCinema(db);
  if (!(await rowCount(db))) return { ok: false, result: 'not-on', error: 'Copy the catalog from the sheet first.' };
  let added = 0, error = '';
  try {
    const have = await existingIds(db), fresh = [];
    for (const e of await fetchPlaylistEntries(key, UPLOADS_PLAYLIST, 1, fetchImpl)) if (!have.has(e.videoId)) { have.add(e.videoId); fresh.push(ytRow(e.videoId, e.title)); }
    added = await addRows(db, fresh, now);
  } catch (e) { error = String((e && e.message) || e).slice(0, 200); }
  await setMeta(db, 'last_check', JSON.stringify({ at: now, added, error })).run();
  return error ? { ok: false, result: 'youtube', error: `The check did not finish. ${error}` } : { ok: true, added };
}

/** Every episode of a show's YouTube playlist that is not in the catalog yet, as Approved episodes (importShowEpisodes in Code.gs). */
export async function importShowEpisodes(db, env, showTitle, playlistId, now = Date.now(), fetchImpl = fetch) {
  const key = cleanKey(env.YOUTUBE_API_KEY);
  if (!key) return { ok: false, error: 'The Cloudflare secret YOUTUBE_API_KEY is missing.' };
  await ensureCinema(db);
  const show = one(showTitle, LIMITS.show_title), list = one(playlistId, 80).replace(/^.*[?&]list=([A-Za-z0-9_-]+).*$/, '$1');
  const def = await db.prepare("SELECT id FROM cinema_rows WHERE LOWER(type) = 'playlist' AND title = ?").bind(show).first();
  if (!def) return { ok: false, error: 'Pick a show that is already in the catalog (add the show first).' };
  let entries;
  try { entries = await fetchPlaylistEntries(key, list, 0, fetchImpl); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
  const have = await existingIds(db), fresh = [];
  for (const e of entries) if (!have.has(e.videoId)) { have.add(e.videoId); fresh.push(ytRow(e.videoId, e.title, { type: 'episode', row_name: 'Shows', status: 'Approved', show_title: show })); }
  return { ok: true, added: await addRows(db, fresh, now), found: entries.length };
}

/**
 * Once a day, from the first page view after 6 AM Central: the upload check. Never throws. The day is claimed BEFORE YouTube is
 * asked, so two page views at once run it only once (the claim is a conditional write on cinema_meta).
 */
export async function maybeDailyCheck(env, now = Date.now(), fetchImpl = fetch) {
  try {
    if (!env || !env.DB || typeof env.DB.prepare !== 'function' || !cleanKey(env.YOUTUBE_API_KEY)) return { ran: false };
    if (centralHour(now) < CHECK_HOUR) return { ran: false };
    const db = env.DB, today = centralDay(now);
    if (!(await rowCount(db))) return { ran: false };
    const claim = await db.prepare("INSERT INTO cinema_meta (k, v) VALUES ('check_day', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE cinema_meta.v <> excluded.v").bind(today).run();
    if (!claim.meta || !claim.meta.changes) return { ran: false };
    return { ran: true, ...(await checkNewUploads(db, env, now, fetchImpl)) };
  } catch (e) { console.error('cinema daily check', e); return { ran: false }; }
}

/** After an edit: forget this data centre's cached copy of /api/feed/cinema so the change shows on the next load. */
export async function dropFeedCache(origin) {
  try { if (typeof caches !== 'undefined' && caches.default) await caches.default.delete(new Request(new URL('/__feed-cache/cinema', origin).toString())); } catch { /* it expires in 5 minutes anyway */ }
}

export { HEADERS };
