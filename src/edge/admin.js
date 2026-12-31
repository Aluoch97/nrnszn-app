// /api/admin: the owner's sign-in and the owner-only facts behind the /admin page (same idea as Soul Vault's /admin).
//
//   GET  /api/admin                        no sign-in: just says whether sign-in is set up ("mode": "ready" | "not-set-up"). No data.
//   POST /api/admin {action:'login', password}   right password => a signed session token (30 days). Wrong => 401; five wrong tries from one
//                                                address lock that address out for 15 minutes (best effort: counted per Cloudflare data centre).
//   GET  /api/admin   + Authorization: Bearer <token>   the setup checklist: which secrets and bindings exist (yes/no only, never a value).
//   POST /api/admin {action:'account-login'}  (no password) the signed-in NuRenaissance account (cookie nrn_session) gets the same session token, but
//                                                ONLY when its email is in the Cloudflare variable ADMIN_EMAILS. This is the way in when the password is forgotten.
//   POST /api/admin {action:'backup'} + token             "Back up now": runs the sheet backup (src/edge/backup.js) once.
//   GET  /api/admin?section=events | analytics&days=7|30|90  + token   the events list / the website numbers (need the D1 database binding DB).
//   POST /api/admin {action:'event-save', event} | {action:'event-delete', id}  + token   add, edit or delete an event.
//   GET  /api/admin?section=cinema  + token                the NuCinema catalog in the site database (src/edge/cinema-db.js), last upload check, keys present.
//   POST /api/admin {action:'cinema-import', replace?} | {action:'cinema-save', row} | {action:'cinema-delete', id} | {action:'cinema-move', id, dir}
//                   | {action:'cinema-check'} | {action:'cinema-episodes', show, playlist}  + token   copy from the Sheet, edit, YouTube upload check, import a show's episodes.
//   GET  /api/admin?section=drafts  + token               quote and recap drafts waiting for Nick, the last ones sent, and whether Google Calendar is connected (src/edge/service-booking.js).
//   POST /api/admin {action:'draft-save', draft:{id,to,subject,body}} | {action:'draft-send', id} | {action:'draft-dismiss', id} | {action:'google-connect'} | {action:'google-disconnect'}  + token
//   GET  /api/admin?section=push  + token                   how many phones have notifications on, how many were sent today.
//   POST /api/admin {action:'push-auto', auto:{events,videos,services,gallery,cinema}}  + token   switch the automatic notifications on or off (src/edge/autopush.js).
//   POST /api/admin {action:'push-send', push:{title, body, url}}  + token   send one phone notification to everyone (at most 3 a day).
//   GET  /api/admin?section=submissions  + token            the submission lists: survey subscribers (Google Sheet), Certified artist submissions (Certified's server, secret CERTIFIED_HOST_KEY) and NuDirectory subscribers (NuDirectory's nu-subscribers function, secret DIRECTORY_SUBSCRIBERS_KEY). Read-only. src/edge/submissions.js
//   GET  /api/admin?section=clients  + token                client projects, their payments and totals (accounts database ACCOUNTS_DB, src/edge/accounts.js).
//   POST /api/admin {action:'client-save', project} | {action:'client-delete', id} | {action:'client-pay', payment} | {action:'client-pay-delete', id}  + token
//
// Switches on only when the Cloudflare secret ADMIN_PASSWORD exists (at least 10 characters). The session token is signed with a key made
// from that password, so changing the password signs every device out. The token lives in the browser's localStorage, like Soul Vault's owner key.
import { RELEASES } from './changelog-data.js';
import { sameToken } from './survey-recap-api.js';
import { runBackup, backupStatus } from './backup.js';
import { hasDb } from './db.js';
import { sendMail, statusEmail, fileEmail } from './client-mail.js';
import { listAll, saveEvent, deleteEvent } from './events.js';
import { summary } from './analytics.js';
import { pushStatus, pushSend } from './push.js';
import { getAutoSettings, setAutoSettings, maybeAuto } from './autopush.js';
import { allSubmissions } from './submissions.js';
import { cinemaStatus, importFromSheet, saveRow, deleteRow, moveRow, checkNewUploads, importShowEpisodes, dropFeedCache } from './cinema-db.js';
import { listDrafts, saveDraft as saveClientDraft, sendDraft as sendClientDraft, dismissDraft as dismissClientDraft } from './service-booking.js';
import { linkStatus, startLink, unlink as unlinkGoogle, siteOrigin } from './google-calendar.js';
import { retryHandOffs } from './mailing.js';
import { newsStatus, newsTest, newsSend } from './mailing-news.js';
import { ensureMonthlyDraft, currentDraft, saveDraft, rebuildDraft, markDraftSent } from './mailing-draft.js';
import { ccOn, reportZone, localDay } from './cc-flag.js';
import { ensurePipeline, setPipeline, STAGES, STAGE_LABEL, SOURCES } from './pipeline.js';
import { currentAccount, accountsDb, hasAccountsDb, accountsOn, allProjects, saveProject, deleteProject, addPayment, deletePayment, saveDeliverable, deleteDeliverable } from './accounts.js';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
export const SESSION_MS = 30 * 24 * 3600 * 1000;
export const MAX_TRIES = 5, LOCK_MS = 15 * 60 * 1000;
export const adminReady = (env) => String((env && env.ADMIN_PASSWORD) || '').length >= 10;
/** The emails allowed into /admin through their NuRenaissance account (ADMIN_EMAILS, separated by commas or spaces). */
export const adminEmails = (env) => String((env && env.ADMIN_EMAILS) || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
const accountDoor = (env) => accountsOn(env) && adminEmails(env).length > 0;

const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function sign(env, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`${env.ADMIN_PASSWORD}|nrn-admin-session-v1`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function makeToken(env, now = Date.now()) {
  const payload = b64u(enc.encode(JSON.stringify({ exp: now + SESSION_MS, v: 1 })));
  return `${payload}.${await sign(env, payload)}`;
}
export async function verifyToken(env, token, now = Date.now()) {
  if (!adminReady(env)) return false;
  const [payload, sig, extra] = String(token || '').split('.');
  if (!payload || !sig || extra !== undefined) return false;
  if (!sameToken(sig, await sign(env, payload))) return false;
  try { const p = JSON.parse(new TextDecoder().decode(fromB64u(payload))); return p && p.v === 1 && Number(p.exp) > now; } catch { return false; }
}

// Wrong-password counter per address. With the site database (binding DB) it is kept there, so it holds across every Cloudflare data centre
// and restart (security pass, Dec 23, 2026: the old in-memory count reset whenever Cloudflare started a new copy of the worker, so it only
// slowed guessing down). On top of the per-address limit, GLOBAL_MAX wrong passwords an hour from everyone together pause the password
// sign-in for an hour, so guessing from many addresses at once gets nowhere; Nick can still get in with his account (account-login below).
// Only a scrambled code of the address is kept, and rows are deleted after a day. Without the database it falls back to the memory count.
export const GLOBAL_MAX = 30, GLOBAL_MS = 60 * 60 * 1000;
const tries = new Map();
export const forgetTries = () => tries.clear();
const who = (request) => request.headers.get('cf-connecting-ip') || 'unknown';
const TRIES_DDL = 'CREATE TABLE IF NOT EXISTS admin_tries (k TEXT NOT NULL, at INTEGER NOT NULL)';
const ipCode = async (ip) => 'ip:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`admin-try|${ip}`)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
function memLocked(ip, now) { const t = tries.get(ip); return !!t && t.until > now; }
function memWrong(ip, now) {
  const t = tries.get(ip) || { n: 0, until: 0 };
  if (t.until && t.until <= now) { t.n = 0; t.until = 0; }
  t.n += 1; if (t.n >= MAX_TRIES) t.until = now + LOCK_MS;
  tries.set(ip, t); if (tries.size > 5000) tries.clear();
}
/** 'ip' (this address is locked), 'all' (too many wrong passwords from everyone this hour) or '' (go ahead). */
async function locked(env, ip, now) {
  if (!hasDb(env)) return memLocked(ip, now) ? 'ip' : '';
  try {
    await env.DB.prepare(TRIES_DDL).run();
    const k = await ipCode(ip);
    const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_tries WHERE k = ? AND at > ?').bind(k, now - LOCK_MS).first();
    if (Number(mine && mine.n) >= MAX_TRIES) return 'ip';
    const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_tries WHERE at > ?').bind(now - GLOBAL_MS).first();
    return Number(all && all.n) >= GLOBAL_MAX ? 'all' : '';
  } catch (e) { console.error('admin tries', e); return memLocked(ip, now) ? 'ip' : ''; }
}
async function wrong(env, ip, now) {
  memWrong(ip, now);
  if (!hasDb(env)) return;
  try {
    await env.DB.prepare(TRIES_DDL).run();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO admin_tries (k, at) VALUES (?, ?)').bind(await ipCode(ip), now),
      env.DB.prepare('DELETE FROM admin_tries WHERE at < ?').bind(now - 86400000),
    ]);
  } catch (e) { console.error('admin tries', e); }
}
async function rightPassword(env, ip) {
  tries.delete(ip);
  if (!hasDb(env)) return;
  try { await env.DB.prepare('DELETE FROM admin_tries WHERE k = ?').bind(await ipCode(ip)).run(); } catch (e) { console.error('admin tries', e); }
}

/** Which secrets and bindings exist. Yes/no only. */
export function setupChecklist(env) {
  const has = (k) => !!String(env[k] || '').trim();
  const groups = [
    { group: 'Command Center', items: [
      { name: 'COMMAND_CENTER', label: 'Command Center switched on (variable COMMAND_CENTER = 1; docs/command-center-setup.md)', present: String(env.COMMAND_CENTER || '').trim() === '1' },
      { name: 'META_ACCESS_TOKEN', label: 'Command Center: Instagram and Facebook numbers (Meta token)', present: has('META_ACCESS_TOKEN') },
      { name: 'THREADS_TOKEN_NRN', label: 'Command Center: NuRenaissance Threads numbers', present: has('THREADS_TOKEN_NRN') },
      { name: 'THREADS_TOKEN_SOUL', label: 'Command Center: Nicólas Soul Threads numbers', present: has('THREADS_TOKEN_SOUL') },
    ] },
    { group: 'Survey and emails', items: [
      { name: 'SURVEY_SERVICE_ACCOUNT_JSON', label: 'Survey sheet key', present: has('SURVEY_SERVICE_ACCOUNT_JSON') },
      { name: 'RESEND_API_KEY', label: 'Email sending key (Resend)', present: has('RESEND_API_KEY') },
      { name: 'CF_EMAIL_TOKEN', label: 'Cloudflare email sending token (sign-in links and client e-mails)', present: has('CF_EMAIL_TOKEN') },
      { name: 'CF_ACCOUNT_ID', label: 'Cloudflare account ID (for email sending)', present: has('CF_ACCOUNT_ID') },
      { name: 'SURVEY_UNSUB_SECRET', label: 'Unsubscribe link secret', present: has('SURVEY_UNSUB_SECRET') },
      { name: 'MAILING_SECRET', label: 'Mailing list link secret (NRN_ACCOUNT_SECRET is used when this is missing)', present: has('MAILING_SECRET') || String(env.NRN_ACCOUNT_SECRET || '').length >= 16 },
      { name: 'DIRECTORY_SUBSCRIBERS_KEY', label: 'NuDirectory subscriber list key (lets Submissions read NuDirectory\u2019s subscribers)', present: has('DIRECTORY_SUBSCRIBERS_KEY') },
      { name: 'CERTIFIED_HOST_KEY', label: 'Certified host passcode (lets Submissions read the Perform at Certified list)', present: has('CERTIFIED_HOST_KEY') },
      { name: 'RECAP_CRON_TOKEN', label: 'Daily recap job password', present: has('RECAP_CRON_TOKEN') },
      { name: 'BACKUP_KEY', label: 'Weekly app backup key (docs/weekly-backups.md)', present: has('BACKUP_KEY') },
    ] },
    { group: 'Payments and services', items: [
      { name: 'PAYMENTS_SERVICE_ACCOUNT_JSON', label: 'Payments log key', present: has('PAYMENTS_SERVICE_ACCOUNT_JSON') },
      { name: 'SERVICES_SERVICE_ACCOUNT_JSON', label: 'Services clicks and requests key', present: has('SERVICES_SERVICE_ACCOUNT_JSON') },
      { name: 'GOOGLE_OAUTH_CLIENT_ID', label: 'Booking calendar: Google app client id (docs/google-calendar-setup.md)', present: has('GOOGLE_OAUTH_CLIENT_ID') },
      { name: 'GOOGLE_OAUTH_CLIENT_SECRET', label: 'Booking calendar: Google app client secret', present: has('GOOGLE_OAUTH_CLIENT_SECRET') },
      { name: 'FATHOM_WEBHOOK_SECRET', label: 'Fathom webhook secret (meeting recaps; optional but safer)', present: has('FATHOM_WEBHOOK_SECRET') },
    ] },
    { group: 'Feeds', items: [
      { name: 'GOOGLE_SERVICE_ACCOUNT_JSON', label: 'Gallery, cinema and prices read key', present: has('GOOGLE_SERVICE_ACCOUNT_JSON') },
      { name: 'YOUTUBE_API_KEY', label: 'YouTube key', present: has('YOUTUBE_API_KEY') },
    ] },
    { group: 'Events and analytics', items: [
      { name: 'DB', label: 'Site database (D1 binding)', present: hasDb(env) },
    ] },
    { group: 'Phone notifications', items: [
      { name: 'VAPID_PUBLIC_KEY', label: 'Notifications public key', present: has('VAPID_PUBLIC_KEY') },
      { name: 'VAPID_PRIVATE_KEY', label: 'Notifications private key', present: has('VAPID_PRIVATE_KEY') },
    ] },
    { group: 'NuRenaissance accounts', items: [
      { name: 'ACCOUNTS_DB', label: 'Accounts database (D1 binding, the same one luoh uses)', present: hasAccountsDb(env) },
      { name: 'NRN_ACCOUNT_SECRET', label: 'Account sign-in secret (same value in luoh)', present: accountsOn(env) },
      { name: 'GOOGLE_CLIENT_ID', label: 'Google sign-in client id', present: has('GOOGLE_CLIENT_ID') },
      { name: 'STRIPE_WEBHOOK_SECRET', label: 'Stripe payments reach accounts (webhook signing secret)', present: has('STRIPE_WEBHOOK_SECRET') },
      { name: 'ADMIN_EMAILS', label: 'Admin emails (sign in here with your account if you forget the password)', present: adminEmails(env).length > 0 },
      { name: 'TEAM_EMAILS', label: 'Team emails (who can open the Team login page, /team)', present: String(env.TEAM_EMAILS || '').trim().length > 0 },
    ] },
    { group: 'Page videos', items: [
      { name: 'MEDIA', label: 'Page video storage bucket (R2 binding)', present: !!(env.MEDIA && typeof env.MEDIA.put === 'function') },
    ] },
    { group: 'Backups and sign-in', items: [
      { name: 'BACKUPS', label: 'Backup storage bucket (R2 binding)', present: !!(env.BACKUPS && typeof env.BACKUPS.put === 'function') },
      { name: 'BACKUP_CRON_TOKEN', label: 'Nightly backup job password', present: has('BACKUP_CRON_TOKEN') },
      { name: 'ADMIN_PASSWORD', label: 'Admin password (this page)', present: adminReady(env) },
    ] },
  ];
  // For anything missing, say why in plain words, using variable NAMES only (never a value): the name exists but is empty, or a similarly spelled name exists.
  const norm = (n) => String(n).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const keys = Object.keys(env || {});
  for (const g of groups) for (const it of g.items) {
    if (it.present || !/^[A-Z][A-Z0-9_]+$/.test(it.name) || it.name === 'DB') continue;
    if (keys.includes(it.name)) { it.hint = 'the variable exists but its value is empty'; continue; }
    const near = keys.filter((k) => norm(k) === norm(it.name) || (norm(it.name).length > 8 && (norm(k).startsWith(norm(it.name).slice(0, 10)) || norm(it.name).startsWith(norm(k).slice(0, 10))) && k !== it.name)).slice(0, 3);
    if (near.length) it.hint = `the site sees a variable named ${near.map((k) => JSON.stringify(k)).join(' or ')}, which is not the same name`;
    else if (it.name.endsWith('_KEY') || it.name.endsWith('_SECRET') || it.name.endsWith('_JSON') || it.name.endsWith('_TOKEN') || it.name.endsWith('_ID')) it.hint = 'no variable with this name reaches the site (check the name, the Production list and a fresh deployment)';
  }
  return groups;
}

async function authed(request, env) {
  return verifyToken(env, (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
}

export async function adminGet({ request, env }) {
  env = env || {};
  if (!adminReady(env)) return reply({ status: 'ok', message: 'NuRenaissance admin.', mode: 'not-set-up' });
  if (!request.headers.get('authorization')) return reply({ status: 'ok', message: 'NuRenaissance admin.', mode: 'ready', accountLogin: accountDoor(env) });
  if (!(await authed(request, env))) return reply({ ok: false, message: 'Please sign in again.' }, 401);
  const url = new URL(request.url), section = url.searchParams.get('section');
  if (section === 'push') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try { return reply({ ok: true, ...(await pushStatus(env.DB, env)), auto: await getAutoSettings(env.DB) }); } catch (e) { console.error('admin push', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (section === 'cinema') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try { return reply({ ok: true, ...(await cinemaStatus(env.DB, env)) }); } catch (e) { console.error('admin cinema', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (section === 'drafts') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try { return reply({ ok: true, ...(await listDrafts(env)), google: await linkStatus(env) }); } catch (e) { console.error('admin drafts', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (section === 'whatsnew') return reply({ ok: true, releases: RELEASES });   // version history: admin only (Dec 7, 2026)
  if (section === 'submissions') {
    try { return reply(await allSubmissions(env)); } catch (e) { console.error('admin submissions', e); return reply({ ok: false, message: 'Could not load the submissions. Try again in a minute.' }, 502); }
  }
  if (section === 'news') {
    try {
      const st = await newsStatus(env);
      if (st.ok) {   // the monthly draft (mailing-draft.js): made here too if no page view has made it yet this month
        await ensureMonthlyDraft(env, Date.now(), url.origin).catch((e) => console.error('admin draft', e));
        st.draft = await currentDraft(env.DB);
      }
      return reply(st);
    } catch (e) { console.error('admin news', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (section === 'clients') {
    if (!hasAccountsDb(env)) return reply({ ok: false, result: 'no-db', message: 'The accounts database is not connected yet (see docs/accounts-setup.md).' }, 503);
    try {
      const db = await accountsDb(env);
      // With the Command Center on, projects also carry the sales pipeline fields (src/edge/pipeline.js) and their stage history.
      if (ccOn(env)) await ensurePipeline(db);
      const out = await allProjects(db);
      if (ccOn(env)) {
        const ev = (await db.prepare('SELECT project_id, from_stage, to_stage, day FROM client_stage_events ORDER BY at').all()).results || [];
        const hist = {}; for (const e of ev) (hist[e.project_id] = hist[e.project_id] || []).push({ to: e.to_stage, day: e.day });
        out.projects = out.projects.map((p) => ({ ...p, history: hist[p.id] || [] }));
        out.pipeline = { stages: STAGES, labels: STAGE_LABEL, sources: SOURCES };
      }
      return reply({ ok: true, ...out });
    } catch (e) { console.error('admin clients', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (section === 'events' || section === 'analytics') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try {
      return reply(section === 'events' ? { ok: true, events: await listAll(env.DB) } : { ok: true, ...(await summary(env.DB, Number(url.searchParams.get('days')))) });
    } catch (e) { console.error('admin section', section, e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  let backup = null; try { backup = await (await backupStatus(env)).json(); } catch { /* the page shows its own backup row */ }
  return reply({ status: 'ok', mode: 'ready', signedIn: true, setup: setupChecklist(env), backup, commandCenter: ccOn(env) });
}

export async function adminPost({ request, env, waitUntil }) {
  env = env || {};
  if (!adminReady(env)) return reply({ ok: false, message: 'Admin sign-in is not set up yet (see docs/admin-setup.md).' }, 503);
  let body; try { body = await request.json(); } catch { return reply({ ok: false, message: 'Bad request.' }, 400); }
  const now = Date.now(), ip = who(request);
  if (body && body.action === 'login') {
    const lock = await locked(env, ip, now);
    if (lock === 'ip') return reply({ ok: false, message: 'Too many wrong tries. Please wait 15 minutes.' }, 429);
    if (lock === 'all') return reply({ ok: false, message: 'Password sign-in is paused for an hour after many wrong tries. Use "Sign in with my account" instead.' }, 429);
    if (typeof body.password !== 'string' || !sameToken(body.password, env.ADMIN_PASSWORD)) { await wrong(env, ip, now); return reply({ ok: false, message: 'That password is not right.' }, 401); }
    await rightPassword(env, ip);
    return reply({ ok: true, token: await makeToken(env, now), days: SESSION_MS / 86400000 });
  }
  if (body && body.action === 'account-login') {
    const o = request.headers.get('origin');
    if (o && o !== new URL(request.url).origin) return reply({ ok: false, message: 'Not allowed from another site.' }, 403);
    if (!accountDoor(env)) return reply({ ok: false, result: 'not-set-up', message: 'Signing in with your account is not set up yet: add your email to ADMIN_EMAILS in Cloudflare (see docs/admin-setup.md).' }, 503);
    let who = null; try { who = await currentAccount(request, env); } catch (e) { console.error('admin account-login', e); }
    if (!who) return reply({ ok: false, result: 'signed-out', message: 'Sign in to your NuRenaissance account first.' }, 401);
    if (!adminEmails(env).includes(String(who.email).toLowerCase())) return reply({ ok: false, result: 'not-admin', message: `${who.email} is not on the admin list.` }, 403);
    return reply({ ok: true, token: await makeToken(env, now), days: SESSION_MS / 86400000 });
  }
  if (!(await authed(request, env))) return reply({ ok: false, message: 'Please sign in again.' }, 401);
  if (body && body.action === 'backup') {
    if (!(env.BACKUPS && typeof env.BACKUPS.put === 'function')) return reply({ ok: false, result: 'not-set-up', message: 'The backup bucket is not connected yet (see docs/backup-setup.md).' }, 503);
    try { const out = await runBackup(env); return reply(out, out.ok ? 200 : 502); }
    catch (e) { return reply({ ok: false, result: 'failed', error: String((e && e.message) || e).slice(0, 200) }, 502); }
  }
  if (body && (body.action === 'event-save' || body.action === 'event-delete')) {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try {
      const out = body.action === 'event-save' ? await saveEvent(env.DB, body.event) : await deleteEvent(env.DB, body.id);
      if (out.ok && body.action === 'event-save' && waitUntil) waitUntil(maybeAuto(env, { force: true, origin: new URL(request.url).origin }));   // a new event goes out right away (if it is between 9 AM and 9 PM Central and the switch is on)
      return reply(out, out.ok ? 200 : 400);
    } catch (e) { console.error('admin event', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (body && ['client-save', 'client-delete', 'client-pay', 'client-pay-delete', 'file-save', 'file-delete'].includes(body.action)) {
    if (!hasAccountsDb(env)) return reply({ ok: false, result: 'no-db', message: 'The accounts database is not connected yet (see docs/accounts-setup.md).' }, 503);
    try {
      const db = await accountsDb(env), a = body.action;
      const before = a === 'client-save' && body.project && body.project.id ? await db.prepare('SELECT status FROM client_projects WHERE id = ?').bind(String(body.project.id)).first() : null;
      const pipe = a === 'client-save' && ccOn(env) && body.project && body.project.pipeline ? body.project.pipeline : null;
      if (pipe && pipe.nextDue && !/^\d{4}-\d{2}-\d{2}$/.test(String(pipe.nextDue))) return reply({ ok: false, message: 'The next-step date is not a real date.' }, 400);
      const out = a === 'client-save' ? await saveProject(db, body.project) : a === 'client-delete' ? await deleteProject(db, body.id) : a === 'client-pay' ? await addPayment(db, body.payment) : a === 'file-save' ? await saveDeliverable(db, body.file) : a === 'file-delete' ? await deleteDeliverable(db, body.id) : await deletePayment(db, body.id);
      // The pipeline fields are Nick's only and never e-mail anyone (the e-mail below follows the separate status field).
      if (pipe && out.ok) { const r = await setPipeline(db, out.id, pipe, localDay(await reportZone(env))); if (!r.ok) return reply(r, 400); }
      if (a === 'client-delete' && out.ok && ccOn(env)) { await ensurePipeline(db); await db.prepare('DELETE FROM client_stage_events WHERE project_id = ?').bind(String(body.id || '')).run(); }
      // A new project, or a status change, emails the client what it means (unless "Email the client" was turned off).
      if (a === 'client-save' && out.ok && body.project.notify !== false && (!before || before.status !== body.project.status)) {
        const row = await db.prepare('SELECT * FROM client_projects WHERE id = ?').bind(out.id).first();
        const paid = await db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS n FROM client_payments WHERE project_id = ?').bind(out.id).first();
        if (row) {
          const r = await sendMail(env, row.email, statusEmail({ status: row.status, title: row.title, clientName: row.client_name, due: row.due, note: row.note, link: row.link, totalCents: row.total_cents, balanceCents: Math.max(0, row.total_cents - Number(paid && paid.n || 0)) }));
          out.emailed = r.sent; if (!r.sent) out.emailNote = r.reason;
        }
      }
      // A NEW file to review emails the client (unless "Email the client" was turned off).
      if (a === 'file-save' && out.ok && !body.file.id && body.file.notify !== false) {
        const row = await db.prepare('SELECT email, client_name, title FROM client_projects WHERE id = ?').bind(String(body.file.projectId)).first();
        if (row) { const r = await sendMail(env, row.email, fileEmail({ clientName: row.client_name, projectTitle: row.title, title: body.file.title, note: body.file.note })); out.emailed = r.sent; if (!r.sent) out.emailNote = r.reason; }
      }
      return reply(out, out.ok ? 200 : 400);
    } catch (e) { console.error('admin client', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (body && ['news-test', 'news-send', 'mailing-sync', 'news-draft-save', 'news-draft-build'].includes(body.action)) {
    try {
      if (body.action === 'mailing-sync') return reply(await retryHandOffs(env));
      if (body.action === 'news-test') return reply({ ok: true, ...(await newsTest(env, body.news)) });
      if (body.action === 'news-draft-save') { if (!hasDb(env)) throw new Error('The site database is not connected yet.'); return reply({ ok: true, draft: await saveDraft(env, body.news) }); }
      if (body.action === 'news-draft-build') return reply({ ok: true, draft: await rebuildDraft(env, Date.now(), new URL(request.url).origin) });
      const sent = await newsSend(env, body.id != null ? { id: body.id } : { input: body.news });
      if (body.id == null && body.draftMonth) await markDraftSent(env.DB, body.draftMonth, sent.id).catch((e) => console.error('draft sent', e));
      return reply({ ok: true, ...sent });
    } catch (e) { return reply({ ok: false, message: String((e && e.message) || e).slice(0, 240) }, 400); }   // plain-language messages from mailing-news.js
  }
  if (body && ['cinema-import', 'cinema-save', 'cinema-delete', 'cinema-move', 'cinema-check', 'cinema-episodes'].includes(body.action)) {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try {
      const db = env.DB, a = body.action, origin = new URL(request.url).origin;
      const out = a === 'cinema-import' ? await importFromSheet(db, env, { replace: body.replace === true })
        : a === 'cinema-save' ? await saveRow(db, body.row)
        : a === 'cinema-delete' ? await deleteRow(db, body.id)
        : a === 'cinema-move' ? await moveRow(db, body.id, body.dir)
        : a === 'cinema-check' ? await checkNewUploads(db, env)
        : await importShowEpisodes(db, env, body.show, body.playlist);
      if (out.ok) await dropFeedCache(origin);
      return reply(out, out.ok ? 200 : 400);
    } catch (e) { console.error('admin cinema', e); return reply({ ok: false, message: 'That did not work. Try again in a minute.' }, 502); }
  }
  if (body && ['draft-save', 'draft-send', 'draft-dismiss', 'google-connect', 'google-disconnect'].includes(body.action)) {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try {
      const a = body.action;
      const out = a === 'draft-save' ? await saveClientDraft(env, body.draft || {})
        : a === 'draft-send' ? await sendClientDraft(env, body.id)          // Nick's own tap: the only way a draft reaches a client
        : a === 'draft-dismiss' ? await dismissClientDraft(env, body.id)
        : a === 'google-connect' ? await startLink(env, siteOrigin(env))
        : await unlinkGoogle(env);
      return reply(out, out.ok ? 200 : 400);
    } catch (e) { console.error('admin drafts', e); return reply({ ok: false, message: 'That did not work. Try again in a minute.' }, 502); }
  }
  if (body && body.action === 'push-auto') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try { return reply({ ok: true, auto: await setAutoSettings(env.DB, body.auto, env, Date.now(), undefined, new URL(request.url).origin) }); } catch (e) { console.error('admin push-auto', e); return reply({ ok: false, message: 'The database did not answer. Try again in a minute.' }, 502); }
  }
  if (body && body.action === 'push-send') {
    if (!hasDb(env)) return reply({ ok: false, result: 'no-db', message: 'The site database is not connected yet (see docs/admin-setup.md).' }, 503);
    try { return reply({ ok: true, ...(await pushSend(env.DB, env, body.push)) }); }
    catch (e) { return reply({ ok: false, message: String((e && e.message) || e).slice(0, 240) }, 400); }   // plain-language messages from push.js (no title, nobody subscribed, daily limit, keys missing)
  }
  return reply({ ok: false, message: 'Unknown request.' }, 400);
}
