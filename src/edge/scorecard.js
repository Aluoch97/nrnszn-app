// Command Center, lite scorecard (Dec 31, 2026, Nick approved the lite plan). One question: is Tribe Link and the content around it
// turning into audience growth, NuRenaissance engagement, qualified artist inquiries and profitable bookings?
//
// About 15 numbers for a week (Monday to Sunday) or a calendar month, in the reporting time zone (cc-flag.js). Most fill themselves from
// data the site already keeps; the rest Nick types in (YouTube Studio numbers, Soul Tribe sign-ups, the month's earned revenue and
// expenses) or logs once per stream. Honest-number rules from the full spec (docs/command-center-spec.md):
//   - a blank is unknown (null), never zero; a typed 0 is a real zero;
//   - win rate is wins / decisions of the same period (a ratio of totals), and "n.a." when there were no decisions;
//   - weekly and monthly entries are kept apart: unique counts (returning viewers) are never added up across periods;
//   - a period still in progress is never marked "below target";
//   - profit is only shown when both earned revenue and expenses are entered; payments received are cash in, not earned revenue;
//   - only NuRenaissance Media money: Nicólas Soul's artist income is not counted here.
// Tables (D1 `DB`, made on first use): cc_settings, cc_entries, cc_targets; YouTube readings in yt-stats.js.
// Kept light on purpose (Dec 31, 2026, Nick: "this feels clunky and is a lot to keep up with"): each week only a stream is logged;
// each month three numbers are typed (YouTube views, earned revenue, expenses). Everything else fills itself.
import { hasDb } from './db.js';
import { accountsDb, accountsOn } from './accounts.js';
import { pipelineNumbers, followUps } from './pipeline.js';
import { ZONES, DEFAULT_ZONE, reportZone, forgetZone, localDay } from './cc-flag.js';
import { maybeReadYoutube, gained, videosIn, hasReadings } from './yt-stats.js';
import { maybeReadSocial, socialOn, socialIn } from './social-stats.js';
import { cleanKey } from './latest.js';

// ---- dates ------------------------------------------------------------------------------------------------------------------------
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const realDay = (s) => typeof s === 'string' && DAY.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const ms = (d) => Date.parse(d + 'T00:00:00Z');
export const addDays = (d, n) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);   // calendar arithmetic on dates, no clock time
const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 86400000);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const short = (d) => `${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${Number(d.slice(8, 10))}`;

/** The week (Monday to Sunday) or calendar month containing `day`, as half-open local dates [start, end). */
export function periodFor(grain, day) {
  if (grain === 'month') {
    const start = day.slice(0, 8) + '01', y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
    const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    return { grain, start, end, label: `${MONTHS[m - 1]} ${y}` };
  }
  const dow = new Date(ms(day)).getUTCDay();   // 0 = Sunday
  const start = addDays(day, -((dow + 6) % 7)), end = addDays(start, 7);
  return { grain: 'week', start, end, label: `Week of ${short(start)}, ${start.slice(0, 4)}` };
}
export const shiftPeriod = (p, n) => periodFor(p.grain, n < 0 ? addDays(p.start, -1) : p.end);

/** UTC milliseconds of local midnight at the start of `day` in `zone` (correct across daylight-saving changes). */
export function zoneMidnight(day, zone) {
  const guess = ms(day);
  const offset = (t) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return t;
}

// ---- the metrics ------------------------------------------------------------------------------------------------------------------
// source: 'auto' = the site counts it; 'you' = typed in; 'calc' = worked out from other numbers.
// grains: which views show it. unit: count | usd (cents) | ratio. signed: negative values allowed.
export const GROUPS = [
  { id: 'audience', label: 'Tribe Link & audience' },
  { id: 'engage', label: 'NuRenaissance engagement' },
  { id: 'sales', label: 'Artist inquiries & bookings' },
  { id: 'money', label: 'Money (NuRenaissance Media only)' },
];
export const METRICS = [
  { key: 'streams', group: 'audience', label: 'Live streams', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Live streams that aired on the NuRenaissance and Nicólas Soul YouTube channels, read with the site\'s YouTube key.' },
  { key: 'social_followers', group: 'audience', label: 'Social followers gained', unit: 'count', source: 'auto', signed: true, grains: ['week', 'month'], help: 'Instagram, Facebook and Threads followers for both brands, added up, from readings the site saves every few hours.' },
  { key: 'social_posts', group: 'audience', label: 'Social posts', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Posts and reels published on Instagram, Facebook and Threads by both brands. The same clip posted in two places counts twice.' },
  { key: 'clips', group: 'audience', label: 'Shorts posted', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'YouTube Shorts (3 minutes or less) posted on either channel.' },
  { key: 'yt_views', group: 'audience', label: 'YouTube views gained', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Growth of both channels\' total view counts, from readings the site saves every few hours.' },
  { key: 'yt_subs', group: 'audience', label: 'Subscribers gained', unit: 'count', source: 'auto', signed: true, grains: ['week', 'month'], help: 'Growth of the public subscriber count. YouTube rounds it, so small changes can show as 0.' },
  { key: 'site_visits', group: 'engage', label: 'nrnszn.com visits', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Our cookieless counter: one person counts once a day.' },
  { key: 'from_soul', group: 'engage', label: 'Visits from soulnicolas.com', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Visits whose first page came from a link on soulnicolas.com.' },
  { key: 'list_signups', group: 'engage', label: 'New NuCommunity sign-ups', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Confirmed sign-ups to the NuRenaissance mailing list.' },
  { key: 'inquiries', group: 'sales', label: 'New inquiries', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Projects added to the pipeline (Services requests are added as leads).' },
  { key: 'qualified', group: 'sales', label: 'Qualified artist leads', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Projects that first reached Qualified (or further) in this period.' },
  { key: 'wins', group: 'sales', label: 'Bookings won', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Qualified projects marked Won in this period.' },
  { key: 'win_rate', group: 'sales', label: 'Win rate', unit: 'ratio', source: 'calc', grains: ['week', 'month'], help: 'Won / (won + lost) of qualified projects decided in this period.' },
  { key: 'payments', group: 'money', label: 'Payments received', unit: 'usd', source: 'auto', grains: ['week', 'month'], help: 'Cash in: payments recorded on client projects (deposits included).' },
  { key: 'earned', group: 'money', label: 'Earned revenue', unit: 'usd', source: 'you', grains: ['month'], help: 'From your books: work delivered this month, NuRenaissance Media only (not artist income).' },
  { key: 'expenses', group: 'money', label: 'Business expenses', unit: 'usd', source: 'you', grains: ['month'], help: 'All NuRenaissance Media costs for the month.' },
  { key: 'profit', group: 'money', label: 'Profit', unit: 'usd', source: 'calc', signed: true, grains: ['month'], help: 'Earned revenue minus business expenses. Shown only when both are entered.' },
];
const BY_KEY = Object.fromEntries(METRICS.map((m) => [m.key, m]));
export const MANUAL = METRICS.filter((m) => m.source === 'you').map((m) => m.key);
/** Suggested starting targets from the reference workbook. Not saved until Nick presses Save; he can change every one. */
export const STARTER = {
  week: { streams: 1, clips: 10 },
  // (month: streams and clips are filled per Monday by the page)
  month: { qualified: 40, wins: 8, win_rate: 0.2, earned: 400000 },
};

// ---- storage ----------------------------------------------------------------------------------------------------------------------
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS cc_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS cc_entries (metric TEXT NOT NULL, grain TEXT NOT NULL, start TEXT NOT NULL, value REAL NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (metric, grain, start))`,
  `CREATE TABLE IF NOT EXISTS cc_targets (metric TEXT NOT NULL, grain TEXT NOT NULL, from_start TEXT NOT NULL, value REAL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (metric, grain, from_start))`,
];
const ready = new WeakSet();
export async function ensureScorecard(db) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}
const rid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);

/** Reads a typed number. '' or null = unknown. Money is typed in dollars and kept in cents; a rate is typed in percent. */
export function readValue(metric, raw) {
  const m = BY_KEY[metric];
  if (!m) return { error: 'Unknown number.' };
  const s = String(raw == null ? '' : raw).replace(/[$,\s]/g, '').replace(/%$/, '');
  if (s === '') return { value: null };
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { error: `${m.label}: type a number, like 12${m.unit === 'usd' ? ' or 450.00' : ''}.` };
  const n = Number(s);
  if (n < 0 && !m.signed) return { error: `${m.label} cannot be below zero.` };
  if (m.unit === 'usd') { if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return { error: `${m.label}: use dollars and cents, like 450.00.` }; return { value: Math.round(n * 100) }; }
  if (m.unit === 'ratio') { if (n > 100) return { error: `${m.label} is a percentage from 0 to 100.` }; return { value: Math.round(n * 100) / 10000 }; }
  if (!Number.isInteger(n)) return { error: `${m.label} is a whole number.` };
  return { value: n };
}

export async function saveEntries(db, grain, start, values, now = Date.now()) {
  await ensureScorecard(db);
  const p = checkPeriod(grain, start); if (p.error) return { ok: false, message: p.error };
  const stmts = [];
  for (const [k, raw] of Object.entries(values || {})) {
    const m = BY_KEY[k];
    if (!m || m.source !== 'you' || !m.grains.includes(grain)) return { ok: false, message: 'That number cannot be typed in for this view.' };
    const r = readValue(k, raw); if (r.error) return { ok: false, message: r.error };
    stmts.push(r.value === null ? db.prepare('DELETE FROM cc_entries WHERE metric = ? AND grain = ? AND start = ?').bind(k, grain, start)
      : db.prepare('INSERT INTO cc_entries (metric, grain, start, value, updated_at) VALUES (?,?,?,?,?) ON CONFLICT (metric, grain, start) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(k, grain, start, r.value, now));
  }
  if (stmts.length) await db.batch(stmts);
  return { ok: true };
}

export async function saveTargets(db, grain, from, values, now = Date.now()) {
  await ensureScorecard(db);
  const p = checkPeriod(grain, from); if (p.error) return { ok: false, message: p.error };
  const stmts = [];
  for (const [k, raw] of Object.entries(values || {})) {
    const m = BY_KEY[k];
    if (!m || !m.grains.includes(grain)) return { ok: false, message: 'That target does not belong to this view.' };
    const r = readValue(k, raw); if (r.error) return { ok: false, message: r.error.replace(/^/, 'Target for ') };
    const prior = await targetFor(db, k, grain, from);
    if (r.value === prior) continue;   // unchanged: keep the history short
    stmts.push(db.prepare('INSERT INTO cc_targets (metric, grain, from_start, value, updated_at) VALUES (?,?,?,?,?) ON CONFLICT (metric, grain, from_start) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind(k, grain, from, r.value, now));
  }
  if (stmts.length) await db.batch(stmts);
  return { ok: true, changed: stmts.length };
}
/** The target in force for a period: the newest one set at or before it. A cleared target (null) means "no target" from then on. */
export async function targetFor(db, metric, grain, start) {
  const r = await db.prepare('SELECT value FROM cc_targets WHERE metric = ? AND grain = ? AND from_start <= ? ORDER BY from_start DESC LIMIT 1').bind(metric, grain, start).first();
  return r && r.value !== null && r.value !== undefined ? Number(r.value) : null;
}


export async function saveZone(env, zone) {
  if (!ZONES[zone]) return { ok: false, message: 'Pick one of the listed time zones.' };
  await ensureScorecard(env.DB);
  await env.DB.prepare("INSERT INTO cc_settings (k, v) VALUES ('zone', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(zone).run();
  forgetZone(env);
  return { ok: true, zone };
}

function checkPeriod(grain, start) {
  if (grain !== 'week' && grain !== 'month') return { error: 'Choose Week or Month.' };
  if (!realDay(start) || periodFor(grain, start).start !== start) return { error: 'That is not the first day of a week or month.' };
  return {};
}

// ---- working out the numbers -------------------------------------------------------------------------------------------------------
/** Status of one number against its target. A period still in progress is never "below". All lite metrics are higher-is-better. */
export function statusOf(value, target, complete) {
  if (value === null || value === undefined) return 'awaiting';
  if (target === null || target === undefined) return 'no_target';
  if (value >= target) return 'on_target';
  return complete ? 'below' : 'in_progress';
}
export const winRate = (wins, decisions) => (decisions > 0 ? wins / decisions : null);
export const profitOf = (earned, expenses) => (earned === null || earned === undefined || expenses === null || expenses === undefined ? null : earned - expenses);

async function safe(fn) { try { return await fn(); } catch (e) { console.error('scorecard source', e && e.message); return undefined; } }

/** Raw values for one period. undefined = the source is not available; null = available but nothing entered. */
async function valuesFor(env, p, zone) {
  const v = {}, a = zoneMidnight(p.start, zone), b = zoneMidnight(p.end, zone), db = hasDb(env) ? env.DB : null;
  if (db) {
    await ensureScorecard(db);
    const rows = (await db.prepare('SELECT metric, value FROM cc_entries WHERE grain = ? AND start = ?').bind(p.grain, p.start).all()).results || [];
    for (const k of MANUAL) v[k] = null;
    for (const r of rows) if (MANUAL.includes(r.metric)) v[r.metric] = Number(r.value);
    if (cleanKey(env.YOUTUBE_API_KEY) && await hasReadings(db)) {
      const vids = await videosIn(db, a, b), g = await gained(db, a, b);
      v.streams = vids.filter((x) => x.kind === 'stream').length;
      v.clips = vids.filter((x) => x.kind === 'short').length;
      v.yt_views = g.views; v.yt_subs = g.subs; v._ytSince = g.partial ? g.since : null; v._ytStart = a; v._videos = vids; v._ytBy = g.by;
    }
    if (socialOn(env)) {
      const soc = await safe(() => socialIn(db, a, b));
      if (soc && soc.by.length) { v.social_followers = soc.followers; v.social_posts = soc.posts; v._social = soc; v._socialStart = a; }
    }
    const visits = await safe(async () => (await db.prepare("SELECT COUNT(DISTINCT visitor || '|' || day) AS n, COUNT(DISTINCT CASE WHEN ref = 'soulnicolas.com' OR ref LIKE '%.soulnicolas.com' THEN visitor || '|' || day END) AS soul FROM page_views WHERE ts >= ? AND ts < ? AND visitor != ''").bind(a, b).first()) || {});
    v.site_visits = visits ? Number(visits.n || 0) : undefined;
    v.from_soul = visits ? Number(visits.soul || 0) : undefined;
    const signups = await safe(async () => (await db.prepare('SELECT COUNT(*) AS n FROM mailing_list WHERE services = 1 AND joined_at >= ? AND joined_at < ?').bind(a, b).first()) || {});
    v.list_signups = signups ? Number(signups.n || 0) : undefined;
  }
  const adb = accountsOn(env) ? await safe(() => accountsDb(env)) : null;
  if (adb) {
    const pipe = await safe(() => pipelineNumbers(adb, { start: p.start, end: p.end, a, b }));
    if (pipe) {
      Object.assign(v, { inquiries: pipe.inquiries, qualified: pipe.qualified, wins: pipe.wins });
      v.win_rate = winRate(pipe.wins, pipe.decisions);
      v._decisions = pipe.decisions; v._unpriced = pipe.unpriced; v._bySource = pipe.bySource;
    }
    const pay = await safe(async () => (await adb.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS s, COUNT(*) AS n FROM client_payments WHERE paid_on >= ? AND paid_on < ?').bind(p.start, p.end).first()) || {});
    if (pay) { v.payments = Number(pay.s || 0); v._payCount = Number(pay.n || 0); }
  }
  if (p.grain === 'month' && db) v.profit = profitOf(v.earned, v.expenses);
  return v;
}

const usd = (c) => (c < 0 ? '−' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** Everything the page shows for one period. */
export async function scorecard(env, grain, startDay, now = Date.now()) {
  await maybeReadYoutube(env, now);   // a fresh reading when the last is older than 3 hours
  await maybeReadSocial(env, now);
  const zone = await reportZone(env), today = localDay(zone, now);
  const p = periodFor(grain === 'month' ? 'month' : 'week', realDay(startDay) ? startDay : today);
  const prev = shiftPeriod(p, -1);
  const complete = today >= p.end, future = today < p.start;
  const totalDays = daysBetween(p.start, p.end), elapsed = complete ? totalDays : future ? 0 : daysBetween(p.start, today) + 1;
  const [cur, before] = await Promise.all([valuesFor(env, p, zone), valuesFor(env, prev, zone)]);
  const db = hasDb(env) ? env.DB : null;
  const metrics = [];
  for (const m of METRICS) {
    if (!m.grains.includes(p.grain)) continue;
    const raw = cur[m.key];
    const unavailable = raw === undefined;
    const value = unavailable ? null : raw;
    const target = db ? await targetFor(db, m.key, p.grain, p.start) : null;
    let status = unavailable ? 'unavailable' : statusOf(value, target, complete);
    let note = '';
    if (m.key === 'win_rate' && !unavailable && value === null) { status = 'na'; note = 'No qualified project was won or lost in this period.'; }
    if (m.key === 'win_rate' && value !== null) note = `${cur.wins} of ${cur._decisions} decided`;
    if ((m.key === 'yt_views' || m.key === 'yt_subs') && !unavailable && value === null) note = 'Starts counting after the next reading (every few hours).';
    if ((m.key === 'yt_views' || m.key === 'yt_subs') && value !== null) {
      const k = m.key === 'yt_views' ? 'views' : 'subs';
      note = (cur._ytBy || []).map((c) => `${c.label} ${c[k] === null ? 'not counted yet' : (c[k] > 0 && k === 'subs' ? '+' : '') + c[k].toLocaleString('en-US')}`).join(' · ');
    }
    if ((m.key === 'yt_views' || m.key === 'yt_subs') && value !== null && cur._ytSince) note += ' · ' + (cur._ytSince < cur._ytStart ? `Includes growth since ${localDay(zone, cur._ytSince)} (no reading closer to the start).` : `Counted since ${localDay(zone, cur._ytSince)}, when readings began.`);
    if (m.key === 'social_followers' || m.key === 'social_posts') {
      const soc = cur._social, k = m.key === 'social_followers' ? 'gained' : 'posts';
      if (soc) {
        note = soc.by.map((c) => `${c.label} ${c.failing ? 'not answering' : c[k] === null ? 'not counted yet' : (k === 'gained' && c[k] > 0 ? '+' : '') + c[k].toLocaleString('en-US')}`).join(' · ');
        if (k === 'gained' && value !== null && soc.since) note += ' · ' + (soc.since < cur._socialStart ? `Includes growth since ${localDay(zone, soc.since)}.` : `Counted since ${localDay(zone, soc.since)}, when readings began.`);
      }
    }
    if (m.key === 'profit' && value === null && !unavailable) note = cur.earned === null && cur.expenses === null ? 'Enter earned revenue and expenses.' : cur.earned === null ? 'Enter earned revenue.' : 'Enter expenses.';
    if (unavailable && (m.key === 'social_followers' || m.key === 'social_posts')) note = socialOn(env) ? 'Waiting for the first reading.' : 'Connect Instagram, Facebook and Threads to fill this in (docs/command-center-setup.md).';
    else if (unavailable) note = m.group === 'sales' || m.key === 'payments' ? 'The accounts database is not connected here.' : m.group === 'audience' ? (cleanKey(env.YOUTUBE_API_KEY) ? 'Waiting for the first YouTube reading.' : 'Needs the YouTube key (YOUTUBE_API_KEY) on this site.') : 'The site database is not connected here.';
    const pv = before[m.key];
    metrics.push({ key: m.key, group: m.group, label: m.label, unit: m.unit, source: m.source, help: m.help, value, target, status, note,
      variance: value !== null && target !== null ? value - target : null, prev: pv === undefined ? null : pv, manual: m.source === 'you' });
  }
  const adb = accountsOn(env) ? await safe(() => accountsDb(env)) : null;
  const follow = adb ? (await safe(() => followUps(adb, today))) || [] : null;
  let targets = {};
  if (db) {
    for (const m of metrics) targets[m.key] = m.target;
  }
  return {
    ok: true, zone, zoneLabel: ZONES[zone], zones: ZONES, today, asOf: new Date(now).toISOString(),
    period: { ...p, complete, future, elapsedDays: elapsed, totalDays }, previous: prev,
    groups: GROUPS, metrics, followUps: follow, youtube: (cur._videos || []).map((x) => ({ title: x.title, kind: x.kind, channel: x.channel, day: localDay(zone, x.at) })), targets, starter: STARTER[p.grain] || {},
    bySource: cur._bySource || null, storage: { site: !!db, accounts: !!adb },
  };
}
export { usd as formatUsd, DEFAULT_ZONE };
