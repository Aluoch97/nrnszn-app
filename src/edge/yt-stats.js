// Automatic YouTube numbers for the Command Center (Dec 31, 2026, Nick: "if some of the data fill in automatically based on how the
// websites worked and api keys, it could catch things in real time vs me having to"). Uses the key the site already has
// (YOUTUBE_API_KEY) and the NuRenaissance channel the site already reads (YOUTUBE_CHANNEL_ID). No new service, no sign-in.
//
//   - Channel totals (views, subscribers) are saved as readings (table cc_yt_readings), at most every 3 hours. The views and
//     subscribers GAINED in a week or month = the last reading before its end minus the last reading before its start. YouTube's public
//     subscriber count is rounded (3 significant figures), so small changes can show as 0: the page says so.
//   - The newest 50 uploads are saved (table cc_yt_videos): live streams (they have an actual start time) and Shorts (3 minutes or less,
//     not live) are counted by when they aired / were posted.
// A reading costs about 3 units of YouTube's free 10,000 a day. It runs from page views (functions/api/hit.js) and when the
// Command Center is opened, only when the Command Center is switched on. Never throws.
import { cleanKey } from './latest.js';
import { YOUTUBE_CHANNEL_ID } from './survey-recap.js';
import { SHORT_MAX_SECS, isoSecs } from './mailing-draft.js';
import { ccOn } from './cc-flag.js';

export const READ_EVERY_MS = 3 * 3600_000;
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS cc_yt_readings (at INTEGER PRIMARY KEY, views INTEGER NOT NULL, subs INTEGER, videos INTEGER)',
  `CREATE TABLE IF NOT EXISTS cc_yt_videos (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, seen_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS cc_yt_videos_at ON cc_yt_videos (kind, at)',
];
const ready = new WeakSet();
export async function ensureYt(db) { if (ready.has(db)) return; await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }

let lastTry = 0;
/** Saves a new reading when the last one is older than 3 hours (and not more than once every 10 minutes per server). */
export async function maybeReadYoutube(env, now = Date.now(), { force = false } = {}) {
  try {
    if (!ccOn(env) || !env.DB || !cleanKey(env.YOUTUBE_API_KEY)) return { ok: false, reason: 'off' };
    if (!force && now - lastTry < 600_000) return { ok: false, reason: 'throttled' };
    lastTry = now;
    const db = env.DB; await ensureYt(db);
    const last = await db.prepare('SELECT MAX(at) AS at FROM cc_yt_readings').first();
    if (!force && last && last.at && now - last.at < READ_EVERY_MS) return { ok: false, reason: 'fresh' };
    return await readYoutube(env, now);
  } catch (e) { console.error('youtube reading', e && e.message); return { ok: false, reason: 'error' }; }
}

export async function readYoutube(env, now = Date.now()) {
  const f = env.__fetch || fetch, key = cleanKey(env.YOUTUBE_API_KEY), db = env.DB;
  await ensureYt(db);
  const get = async (path, params) => {
    const r = await f(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams({ ...params, key }), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`YouTube ${path} answered ${r.status}`);
    return r.json();
  };
  const ch = ((await get('channels', { part: 'statistics', id: YOUTUBE_CHANNEL_ID })).items || [])[0];
  if (!ch || !ch.statistics) throw new Error('channel not found');
  const st = ch.statistics, num = (x) => (x === undefined || x === null || x === '' ? null : Number(x));
  const stmts = [db.prepare('INSERT OR REPLACE INTO cc_yt_readings (at, views, subs, videos) VALUES (?,?,?,?)')
    .bind(now, num(st.viewCount) || 0, st.hiddenSubscriberCount ? null : num(st.subscriberCount), num(st.videoCount))];
  const items = ((await get('playlistItems', { part: 'contentDetails,status', playlistId: 'UU' + YOUTUBE_CHANNEL_ID.slice(2), maxResults: '50' })).items || [])
    .filter((it) => it.status && it.status.privacyStatus === 'public' && it.contentDetails && it.contentDetails.videoId);
  if (items.length) {
    const vids = (await get('videos', { part: 'snippet,contentDetails,liveStreamingDetails', id: items.map((it) => it.contentDetails.videoId).join(',') })).items || [];
    for (const v of vids) {
      const live = v.liveStreamingDetails && v.liveStreamingDetails.actualStartTime;
      if (v.snippet && ['live', 'upcoming'].includes(v.snippet.liveBroadcastContent)) continue;   // counted once it has aired
      const secs = isoSecs(v.contentDetails && v.contentDetails.duration);
      const kind = live ? 'stream' : secs && secs <= SHORT_MAX_SECS ? 'short' : 'video';
      const at = Date.parse(live || (v.snippet && v.snippet.publishedAt) || '');
      if (!Number.isFinite(at)) continue;
      stmts.push(db.prepare('INSERT INTO cc_yt_videos (id, title, kind, at, seen_at) VALUES (?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, at = excluded.at, seen_at = excluded.seen_at')
        .bind(String(v.id), String((v.snippet && v.snippet.title) || '').slice(0, 200), kind, at, now));
    }
  }
  await db.batch(stmts);
  return { ok: true };
}

/** Views and subscribers gained in [a, b) (UTC ms), from the saved readings. null when there is not enough to say. */
export async function gained(db, a, b) {
  await ensureYt(db);
  const before = await db.prepare('SELECT at, views, subs FROM cc_yt_readings WHERE at < ? ORDER BY at DESC LIMIT 1').bind(a).first();
  const first = before || await db.prepare('SELECT at, views, subs FROM cc_yt_readings WHERE at >= ? AND at < ? ORDER BY at LIMIT 1').bind(a, b).first();
  const end = await db.prepare('SELECT at, views, subs FROM cc_yt_readings WHERE at < ? ORDER BY at DESC LIMIT 1').bind(b).first();
  if (!first || !end || end.at <= first.at) return { views: null, subs: null, since: first ? first.at : null, partial: !before };
  const stale = !!before && a - before.at > 86400_000;   // the nearest reading before the start is over a day early
  return { views: end.views - first.views, subs: end.subs === null || first.subs === null ? null : end.subs - first.subs, since: first.at, partial: !before || stale };
}

/** Live streams and Shorts in [a, b), newest first (titles and dates only). */
export async function videosIn(db, a, b) {
  await ensureYt(db);
  return ((await db.prepare("SELECT id, title, kind, at FROM cc_yt_videos WHERE kind IN ('stream','short') AND at >= ? AND at < ? ORDER BY at DESC").bind(a, b).all()).results || []);
}
export async function hasReadings(db) { await ensureYt(db); return !!(await db.prepare('SELECT 1 AS x FROM cc_yt_readings LIMIT 1').first()); }
