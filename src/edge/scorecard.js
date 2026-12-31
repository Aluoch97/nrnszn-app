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
// Tables (D1 `DB`, made on first use): cc_settings, cc_entries, cc_targets, cc_streams, cc_notes.
import { hasDb } from './db.js';
import { accountsDb, accountsOn } from './accounts.js';
import { pipelineNumbers, followUps } from './pipeline.js';
import { ZONES, DEFAULT_ZONE, reportZone, forgetZone, localDay } from './cc-flag.js';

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
// source: 'auto' = the site counts it; 'log' = from the stream log; 'you' = typed in; 'calc' = worked out from other numbers.
// grains: which views show it. unit: count | usd (cents) | ratio. signed: negative values allowed.
export const GROUPS = [
  { id: 'audience', label: 'Tribe Link & audience' },
  { id: 'engage', label: 'NuRenaissance engagement' },
  { id: 'sales', label: 'Artist inquiries & bookings' },
  { id: 'money', label: 'Money (NuRenaissance Media only)' },
];
export const METRICS = [
  { key: 'streams', group: 'audience', label: 'Tribe Link streams', unit: 'count', source: 'log', grains: ['week', 'month'], help: 'Streams in the stream log below.' },
  { key: 'clips', group: 'audience', label: 'Clips published from those streams', unit: 'count', source: 'log', grains: ['week', 'month'], help: 'Clips you logged for the streams in this period (counted by the stream date).' },
  { key: 'yt_views', group: 'audience', label: 'YouTube views', unit: 'count', source: 'you', grains: ['week', 'month'], help: 'YouTube Studio > Analytics, the same dates. Nicólas Soul channel, all formats.' },
  { key: 'yt_returning', group: 'audience', label: 'YouTube returning viewers', unit: 'count', source: 'you', grains: ['week', 'month'], help: 'YouTube Studio > Analytics > Audience. A month is its own number, never weeks added up.' },
  { key: 'yt_net_subs', group: 'audience', label: 'YouTube net subscribers', unit: 'count', source: 'you', signed: true, grains: ['week', 'month'], help: 'Gained minus lost; can be negative.' },
  { key: 'soul_tribe', group: 'audience', label: 'New Soul Tribe sign-ups', unit: 'count', source: 'you', grains: ['week', 'month'], help: 'Soul Vault > Settings > Soul Tribe fan list.' },
  { key: 'site_visits', group: 'engage', label: 'nrnszn.com visits', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Our cookieless counter: one person counts once a day.' },
  { key: 'from_soul', group: 'engage', label: 'Visits from soulnicolas.com', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Visits whose first page came from a link on soulnicolas.com.' },
  { key: 'list_signups', group: 'engage', label: 'New NuCommunity sign-ups', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Confirmed sign-ups to the NuRenaissance mailing list.' },
  { key: 'inquiries', group: 'sales', label: 'New inquiries', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Projects added to the pipeline (Services requests are added as leads).' },
  { key: 'qualified', group: 'sales', label: 'Qualified artist leads', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Projects that first reached Qualified (or further) in this period.' },
  { key: 'wins', group: 'sales', label: 'Bookings won', unit: 'count', source: 'auto', grains: ['week', 'month'], help: 'Qualified projects marked Won in this period.' },
  { key: 'win_rate', group: 'sales', label: 'Win rate', unit: 'ratio', source: 'calc', grains: ['week', 'month'], help: 'Won / (won + lost) of qualified projects decided in this period.' },
  { key: 'won_value', group: 'sales', label: 'Value of bookings won', unit: 'usd', source: 'auto', grains: ['week', 'month'], help: 'The project totals of bookings won. Not money received.' },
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
  month: { qualified: 40, wins: 8, win_rate: 0.2, earned: 400000 },
};

// ---- storage ----------------------------------------------------------------------------------------------------------------------
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS cc_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS cc_entries (metric TEXT NOT NULL, grain TEXT NOT NULL, start TEXT NOT NULL, value REAL NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (metric, grain, start))`,
  `CREATE TABLE IF NOT EXISTS cc_targets (metric TEXT NOT NULL, grain TEXT NOT NULL, from_start TEXT NOT NULL, value REAL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (metric, grain, from_start))`,
  `CREATE TABLE IF NOT EXISTS cc_streams (id TEXT PRIMARY KEY, day TEXT NOT NULL, clips INTEGER, title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS cc_streams_day ON cc_streams (day)',
  `CREATE TABLE IF NOT EXISTS cc_notes (week TEXT PRIMARY KEY, happened TEXT NOT NULL DEFAULT '', priorities TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL)`,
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

export async function saveStream(db, s, now = Date.now()) {
  await ensureScorecard(db);
  s = s || {};
  const day = clean(s.day, 10); if (!realDay(day)) return { ok: false, message: 'Pick the date of the stream.' };
  const c = String(s.clips == null ? '' : s.clips).trim();
  if (c !== '' && !/^\d{1,4}$/.test(c)) return { ok: false, message: 'Clips published is a whole number (leave it blank if you do not know yet).' };
  const clips = c === '' ? null : Number(c), title = clean(s.title, 120);
  if (s.id) {
    const r = await db.prepare('UPDATE cc_streams SET day=?, clips=?, title=?, updated_at=? WHERE id=?').bind(day, clips, title, now, String(s.id)).run();
    if (!r.meta || !r.meta.changes) return { ok: false, message: 'That stream is not there any more. Reload the page.' };
    return { ok: true, id: String(s.id) };
  }
  const id = rid();
  await db.prepare('INSERT INTO cc_streams (id, day, clips, title, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(id, day, clips, title, now, now).run();
  return { ok: true, id };
}
export async function deleteStream(db, id) { await ensureScorecard(db); await db.prepare('DELETE FROM cc_streams WHERE id = ?').bind(String(id || '')).run(); return { ok: true }; }

export async function saveNote(db, week, n, now = Date.now()) {
  await ensureScorecard(db);
  const p = checkPeriod('week', week); if (p.error) return { ok: false, message: p.error };
  n = n || {};
  const pr = (Array.isArray(n.priorities) ? n.priorities : []).slice(0, 3).map((x) => clean(x, 200));
  while (pr.length < 3) pr.push('');
  await db.prepare('INSERT INTO cc_notes (week, happened, priorities, updated_at) VALUES (?,?,?,?) ON CONFLICT (week) DO UPDATE SET happened = excluded.happened, priorities = excluded.priorities, updated_at = excluded.updated_at')
    .bind(week, clean(n.happened, 3000), JSON.stringify(pr), now).run();
  return { ok: true };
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
    const s = (await db.prepare('SELECT COUNT(*) AS n, SUM(clips) AS clips, SUM(CASE WHEN clips IS NULL THEN 1 ELSE 0 END) AS open FROM cc_streams WHERE day >= ? AND day < ?').bind(p.start, p.end).first()) || {};
    v.streams = Number(s.n || 0);
    v.clips = v.streams === 0 ? 0 : Number(s.open) === v.streams ? null : Number(s.clips || 0);
    v._clipsOpen = Number(s.open || 0);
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
      Object.assign(v, { inquiries: pipe.inquiries, qualified: pipe.qualified, wins: pipe.wins, won_value: pipe.wonValue });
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
    if (m.key === 'clips' && cur._clipsOpen && value !== null) note = `Clips not entered yet for ${cur._clipsOpen} ${cur._clipsOpen === 1 ? 'stream' : 'streams'}.`;
    if (m.key === 'won_value' && cur._unpriced) note = `${cur._unpriced} won ${cur._unpriced === 1 ? 'booking has' : 'bookings have'} no total yet.`;
    if (m.key === 'profit' && value === null && !unavailable) note = cur.earned === null && cur.expenses === null ? 'Enter earned revenue and expenses.' : cur.earned === null ? 'Enter earned revenue.' : 'Enter expenses.';
    if (unavailable) note = m.group === 'sales' || m.key === 'payments' ? 'The accounts database is not connected here.' : 'The site database is not connected here.';
    const pv = before[m.key];
    metrics.push({ key: m.key, group: m.group, label: m.label, unit: m.unit, source: m.source, help: m.help, value, target, status, note,
      variance: value !== null && target !== null ? value - target : null, prev: pv === undefined ? null : pv, manual: m.source === 'you' });
  }
  const adb = accountsOn(env) ? await safe(() => accountsDb(env)) : null;
  const follow = adb ? (await safe(() => followUps(adb, today))) || [] : null;
  let streams = [], note = null, targets = {};
  if (db) {
    streams = ((await db.prepare('SELECT id, day, clips, title FROM cc_streams WHERE day >= ? AND day < ? ORDER BY day DESC').bind(p.start, p.end).all()).results || []);
    if (p.grain === 'week') {
      const n = await db.prepare('SELECT happened, priorities, updated_at FROM cc_notes WHERE week = ?').bind(p.start).first();
      note = n ? { happened: n.happened, priorities: JSON.parse(n.priorities || '[]'), updatedAt: n.updated_at } : { happened: '', priorities: ['', '', ''], updatedAt: null };
    }
    for (const m of metrics) targets[m.key] = m.target;
  }
  return {
    ok: true, zone, zoneLabel: ZONES[zone], zones: ZONES, today, asOf: new Date(now).toISOString(),
    period: { ...p, complete, future, elapsedDays: elapsed, totalDays }, previous: prev,
    groups: GROUPS, metrics, followUps: follow, streams, note, targets, starter: STARTER[p.grain] || {},
    bySource: cur._bySource || null, storage: { site: !!db, accounts: !!adb },
  };
}
export { usd as formatUsd, DEFAULT_ZONE };
