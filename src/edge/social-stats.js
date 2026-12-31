// Instagram, Facebook and Threads numbers for the Command Center (Dec 31, 2026, Nick: "is there a way to still pull up my social
// media numbers without connecting metricool" / "let's do it"). Meta's own free APIs, no paid service.
//
// Secrets (Cloudflare, type Secret): META_ACCESS_TOKEN (a Business "system user" token that covers both Facebook Pages and the
// Instagram accounts linked to them), THREADS_TOKEN_NRN and THREADS_TOKEN_SOUL (one long-lived Threads token per account).
// Threads tokens last 60 days; the site renews them itself and keeps the newest in D1 (cc_social_tokens).
// Like the YouTube reader: follower totals are saved at most every 3 hours, "gained" is the difference between readings, and posts
// are remembered by id. One source failing never stops the others, and the page says which one is failing.
import { ccOn } from './cc-flag.js';

export const PAGES = [
  { id: 'nrn', label: 'NuRenaissance', page: '270284699490695', threads: 'THREADS_TOKEN_NRN' },
  { id: 'soul', label: 'Nicólas Soul', page: '1277737188756358', threads: 'THREADS_TOKEN_SOUL' },
];
const NET = { ig: 'Instagram', fb: 'Facebook', th: 'Threads' };
export const sourceName = (src) => { const [n, b] = src.split(':'); return `${NET[n]} ${(PAGES.find((p) => p.id === b) || {}).label || b}`; };
const GRAPH = 'https://graph.facebook.com/v23.0/', THREADS = 'https://graph.threads.net/';
export const SOCIAL_EVERY_MS = 3 * 3600_000;
const RENEW_AFTER_MS = 7 * 86400_000;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS cc_social_reads (src TEXT NOT NULL, at INTEGER NOT NULL, followers INTEGER, PRIMARY KEY (src, at))',
  'CREATE TABLE IF NOT EXISTS cc_social_posts (id TEXT PRIMARY KEY, src TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS cc_social_posts_at ON cc_social_posts (at)',
  'CREATE TABLE IF NOT EXISTS cc_social_state (src TEXT PRIMARY KEY, ok_at INTEGER, failed_at INTEGER, error TEXT)',
  'CREATE TABLE IF NOT EXISTS cc_social_tokens (id TEXT PRIMARY KEY, token TEXT NOT NULL, seed TEXT NOT NULL, renewed_at INTEGER NOT NULL)',
];
const ready = new WeakSet();
export async function ensureSocial(db) { if (ready.has(db)) return; await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }

const clean = (s) => String(s || '').trim();
export const socialOn = (env) => !!(clean(env.META_ACCESS_TOKEN) || PAGES.some((p) => clean(env[p.threads])));

async function getJson(env, url, params) {
  const f = env.__fetch || fetch;
  const r = await f(url + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(8000) });
  const body = await r.json().catch(() => ({}));
  // Never put the address in the message: it holds the token.
  if (!r.ok || body.error) throw new Error(`${r.status} ${String((body.error && body.error.message) || '').slice(0, 160)}`.trim());
  return body;
}

const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The Threads token to use: the renewed copy from the database, unless a new one was pasted into Cloudflare. Renews weekly. */
export async function threadsToken(env, p, now = Date.now()) {
  const seedToken = clean(env[p.threads]);
  if (!seedToken) return '';
  const db = env.DB, seed = await hex(seedToken);
  let row = await db.prepare('SELECT token, seed, renewed_at FROM cc_social_tokens WHERE id = ?').bind(p.id).first();
  const save = (token, at) => db.prepare('INSERT OR REPLACE INTO cc_social_tokens (id, token, seed, renewed_at) VALUES (?,?,?,?)').bind(p.id, token, seed, at).run();
  if (!row || row.seed !== seed) {
    // Meta only renews a token that is at least a day old, so the first renewal is tried a day after it is first seen.
    row = { token: seedToken, seed, renewed_at: now - RENEW_AFTER_MS + 86400_000 };
    await save(row.token, row.renewed_at);
  }
  if (now - row.renewed_at >= RENEW_AFTER_MS) {
    try {
      const r = await getJson(env, THREADS + 'refresh_access_token', { grant_type: 'th_refresh_token', access_token: row.token });
      if (r.access_token) { await save(r.access_token, now); return r.access_token; }
    } catch (e) { console.error('threads renew', p.id, e && e.message); }   // the current token keeps working until it runs out
  }
  return row.token;
}

async function readInstagramAndFacebook(env, p) {
  const out = [];
  const token = clean(env.META_ACCESS_TOKEN);
  if (!token) return out;
  let page = null, pageError = null;
  try { page = await getJson(env, GRAPH + p.page, { fields: 'access_token,followers_count,instagram_business_account', access_token: token }); }
  catch (e) { pageError = e; }
  out.push({ src: 'fb:' + p.id, read: async () => {
    if (pageError) throw pageError;
    const posts = await getJson(env, GRAPH + p.page + '/published_posts', { fields: 'id,created_time', limit: '50', access_token: page.access_token || token });
    return { followers: page.followers_count, posts: (posts.data || []).map((x) => ({ id: x.id, at: Date.parse(x.created_time) })) };
  } });
  out.push({ src: 'ig:' + p.id, read: async () => {
    if (pageError) throw pageError;
    const ig = page.instagram_business_account && page.instagram_business_account.id;
    if (!ig) throw new Error('no Instagram account is linked to this Facebook Page');
    const me = await getJson(env, GRAPH + ig, { fields: 'followers_count', access_token: token });
    const media = await getJson(env, GRAPH + ig + '/media', { fields: 'id,timestamp', limit: '50', access_token: token });
    return { followers: me.followers_count, posts: (media.data || []).map((x) => ({ id: x.id, at: Date.parse(x.timestamp) })) };
  } });
  return out;
}

function threadsSource(env, p, now) {
  return { src: 'th:' + p.id, read: async () => {
    const access_token = await threadsToken(env, p, now);
    const list = await getJson(env, THREADS + 'v1.0/me/threads', { fields: 'id,timestamp,media_type', limit: '50', access_token });
    const ins = await getJson(env, THREADS + 'v1.0/me/threads_insights', { metric: 'followers_count', access_token });
    const m = (ins.data || []).find((x) => x.name === 'followers_count');
    // A repost is someone else's post, so it is not counted.
    return { followers: m && m.total_value ? m.total_value.value : null, posts: (list.data || []).filter((x) => x.media_type !== 'REPOST_FACADE').map((x) => ({ id: x.id, at: Date.parse(x.timestamp) })) };
  } };
}

export async function readSocial(env, now = Date.now()) {
  const db = env.DB;
  await ensureSocial(db);
  const sources = [];
  for (const p of PAGES) {
    sources.push(...(await readInstagramAndFacebook(env, p)));
    if (clean(env[p.threads])) sources.push(threadsSource(env, p, now));
  }
  for (const s of sources) {
    try {
      const got = await s.read();
      const stmts = [db.prepare('INSERT OR REPLACE INTO cc_social_reads (src, at, followers) VALUES (?,?,?)')
        .bind(s.src, now, Number.isFinite(Number(got.followers)) && got.followers !== null && got.followers !== undefined ? Number(got.followers) : null)];
      for (const x of got.posts) if (x.id && Number.isFinite(x.at)) stmts.push(db.prepare('INSERT OR IGNORE INTO cc_social_posts (id, src, at) VALUES (?,?,?)').bind(`${s.src}:${x.id}`, s.src, x.at));
      stmts.push(db.prepare('INSERT INTO cc_social_state (src, ok_at, failed_at, error) VALUES (?,?,NULL,NULL) ON CONFLICT (src) DO UPDATE SET ok_at = excluded.ok_at, failed_at = NULL, error = NULL').bind(s.src, now));
      await db.batch(stmts);
    } catch (e) {
      console.error('social reading', s.src, e && e.message);
      await db.prepare('INSERT INTO cc_social_state (src, ok_at, failed_at, error) VALUES (?,NULL,?,?) ON CONFLICT (src) DO UPDATE SET failed_at = excluded.failed_at, error = excluded.error')
        .bind(s.src, now, String((e && e.message) || 'failed').slice(0, 200)).run();
    }
  }
  return { ok: true };
}

let lastTry = 0;
export async function maybeReadSocial(env, now = Date.now(), { force = false } = {}) {
  try {
    if (!ccOn(env) || !env.DB || !socialOn(env)) return { ok: false, reason: 'off' };
    if (!force && now - lastTry < 600_000) return { ok: false, reason: 'throttled' };
    lastTry = now;
    await ensureSocial(env.DB);
    const last = await env.DB.prepare('SELECT MAX(MAX(COALESCE(ok_at, 0), COALESCE(failed_at, 0))) AS at FROM cc_social_state').first();
    if (!force && last && last.at && now - last.at < SOCIAL_EVERY_MS) return { ok: false, reason: 'fresh' };
    return await readSocial(env, now);
  } catch (e) { console.error('social reading', e && e.message); return { ok: false, reason: 'error' }; }
}

/** Followers gained and posts published in [a, b) (UTC ms), with each account's share, and which sources are failing now.
 *  null when no account has been read yet. */
export async function socialIn(db, a, b) {
  await ensureSocial(db);
  const states = (await db.prepare('SELECT src, ok_at, failed_at FROM cc_social_state ORDER BY src').all()).results || [];
  const by = [];
  for (const s of states) {
    const q = (sql, ...x) => db.prepare(sql).bind(s.src, ...x).first();
    const before = await q('SELECT at, followers FROM cc_social_reads WHERE src = ? AND followers IS NOT NULL AND at < ? ORDER BY at DESC LIMIT 1', a);
    const first = before || await q('SELECT at, followers FROM cc_social_reads WHERE src = ? AND followers IS NOT NULL AND at >= ? AND at < ? ORDER BY at LIMIT 1', a, b);
    const end = await q('SELECT at, followers FROM cc_social_reads WHERE src = ? AND followers IS NOT NULL AND at < ? ORDER BY at DESC LIMIT 1', b);
    const gained = first && end && end.at > first.at ? end.followers - first.followers : null;
    const since = gained !== null && (!before || a - before.at > 86400_000) ? first.at : null;
    const n = await q('SELECT COUNT(*) AS n FROM cc_social_posts WHERE src = ? AND at >= ? AND at < ?', a, b);
    by.push({ src: s.src, label: sourceName(s.src), gained, since, posts: s.ok_at ? Number(n.n || 0) : null, failing: !!s.failed_at });
  }
  const sum = (k) => { const known = by.filter((x) => x[k] !== null); return known.length ? known.reduce((t, x) => t + x[k], 0) : null; };
  const since = by.filter((x) => x.since !== null).map((x) => x.since);
  return { followers: sum('gained'), posts: sum('posts'), since: since.length ? Math.min(...since) : null, by };
}
