// One NuRenaissance account for every app (Nov 2026, Nick: "sign in to all the apps").
//
// Where the accounts live: luoh's existing accounts database (Cloudflare D1), bound to THIS project too as `ACCOUNTS_DB`.
// So everyone who already has a luoh account already has a NuRenaissance account (matched by email), nothing is copied.
// The tables `users` and `login_links` are luoh's own (same columns, made here only if they do not exist yet); this file adds
// `client_projects` / `client_payments` (Nick's client work, managed in /admin) and `account_tickets` (one-time tickets the
// backends of Certified and NuDirectory trade to learn who is signed in).
//
// How "signed in everywhere" works:
//   * nrnszn.com and its sub-sites (play., directory., luoh., podi.) share ONE cookie `nrn_session` set on the whole domain
//     (`Domain=nrnszn.com`, HttpOnly, Secure, SameSite=Lax). It holds `<account id>.<expiry>.<signature>`, signed with the Cloudflare
//     secret NRN_ACCOUNT_SECRET, which must be the same value in the nrnszn and luoh projects (luoh reads the same cookie).
//   * Static apps on the domain (Certified, NuDirectory) ask `GET https://www.nrnszn.com/api/account/me` with credentials; the answer
//     carries CORS headers ONLY for the NuRenaissance sites in ORIGINS.
//   * Soul Vault (soulnicolas.com) has NO account (Nov 28, 2026, Nick: it is for fans of Nicólas Soul's music, not part of the suite).
//
// Sign-in ways: Google (the ID token is checked here: signature against Google's keys, audience = GOOGLE_CLIENT_ID, issuer, expiry,
// verified email) and a one-time email link (30 minutes, stored hashed, through Resend). Email is capped so the shared Resend
// free tier (100 a day, also used by NuDirectory and the newsletters) is never used up by sign-ins: 3 links per address per 10 minutes,
// LINKS_PER_DAY in total per 24 hours (luoh's links count too, they are in the same table).
import { directoryFn } from './directory-url.js';
import { CF_ACCOUNT_FROM, cloudflareMailReady, sendViaCloudflare } from './cf-mail.js';
import { branded, sendMail } from './client-mail.js';
import { NOTIFY_EMAIL } from './survey.js';

export const COOKIE = 'nrn_session';
export const DAYS = 180;
export const LINK_MINUTES = 30;
export const LINKS_PER_DAY = 40;
export const LINKS_PER_IP_HOUR = 6;   // security pass, Dec 23, 2026: one address can no longer use up the whole day's LINKS_PER_DAY for everyone
export const TICKET_MS = 2 * 60 * 1000;

// Sites that may read who is signed in (CORS) and that a sign-in may return to. Exact https origins only.
export const ORIGINS = [
  'https://www.nrnszn.com', 'https://nrnszn.com', 'https://app.nrnszn.com', 'https://play.nrnszn.com', 'https://directory.nrnszn.com',
  'https://luoh.nrnszn.com', 'https://podi.nrnszn.com',
];

// The Stripe Payment Link from the Support widget (public). "Pay a balance" adds the email and the project id, so the payment lands on the project.
export const PAY_LINK = 'https://buy.stripe.com/fZueVf0nt4Ws4fl7GPd3i01';
export const STATUSES = ['requested', 'quote', 'booked', 'in-progress', 'review', 'done', 'paused', 'cancelled'];
export const STATUS_LABEL = { requested: 'Quote requested', quote: 'Quote sent', booked: 'Booked', 'in-progress': 'In progress', review: 'Ready for review', done: 'Done', paused: 'Paused', cancelled: 'Cancelled' };
export const METHODS = ['stripe', 'apple-pay', 'paypal', 'cash-app', 'venmo', 'zelle', 'cash', 'check', 'other'];

const SCHEMA = [
  // luoh's tables, exactly as luoh makes them (functions/_shared/db.js in the luoh repo), so either side can start first.
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, provider TEXT, created_at INTEGER NOT NULL, last_seen INTEGER, marketing INTEGER NOT NULL DEFAULT 0, marketing_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS login_links (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, marketing INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS login_links_email ON login_links (email, created_at)`,
  `CREATE TABLE IF NOT EXISTS projects (user_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT, updated_at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (user_id, id))`,
  // NuRenaissance's own.
  `CREATE TABLE IF NOT EXISTS link_returns (token_hash TEXT PRIMARY KEY, return_to TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS account_tickets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS client_projects (id TEXT PRIMARY KEY, email TEXT NOT NULL, client_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, service TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'booked', total_cents INTEGER NOT NULL DEFAULT 0, due TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS client_projects_email ON client_projects (email)`,
  `CREATE TABLE IF NOT EXISTS client_payments (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, amount_cents INTEGER NOT NULL, method TEXT NOT NULL DEFAULT 'other', paid_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS client_payments_project ON client_payments (project_id)`,
  // Files to review (Nov 29, 2026): Nick posts a link (Drive, Dropbox, YouTube...) on a project; the client approves it or asks for changes.
  `CREATE TABLE IF NOT EXISTS client_deliverables (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, link TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'waiting',
    reply TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, responded_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS client_deliverables_project ON client_deliverables (project_id)`,
  // Things a person saves in an app (NuDirectory favorites), so they follow the account to any device.
  // Profile pictures (Nov 21, 2026): one small square picture per account, resized on the phone, kept as base64 here.
  `CREATE TABLE IF NOT EXISTS account_avatars (user_id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS account_saved (user_id TEXT NOT NULL, app TEXT NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, PRIMARY KEY (user_id, app, kind, item_id))`,
  // Card / Apple Pay payments that Stripe reported (src/edge/stripe.js), matched to the account by email.
  `CREATE TABLE IF NOT EXISTS account_payments (id TEXT PRIMARY KEY, email TEXT NOT NULL, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'usd', what TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL DEFAULT '', paid_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS account_payments_email ON account_payments (email, paid_at)`,
  // Soul Vault has no account any more (Nov 28, 2026): drop the songs fans had saved to it.
  `DELETE FROM account_saved WHERE app = 'vault'`,
];

const ready = new WeakSet();
export const hasAccountsDb = (env) => !!(env && env.ACCOUNTS_DB && typeof env.ACCOUNTS_DB.prepare === 'function');
export const accountsOn = (env) => hasAccountsDb(env) && String((env && env.NRN_ACCOUNT_SECRET) || '').length >= 16;
export async function accountsDb(env) {
  if (!hasAccountsDb(env)) return null;
  const db = env.ACCOUNTS_DB;
  if (!ready.has(db)) { await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }
  return db;
}

// ---- small helpers --------------------------------------------------------------------------------------------------------------------
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0)); };
export async function sha256(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
const randomToken = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))))));
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0;
}
export const cleanEmail = (v) => { const e = String(v || '').trim().toLowerCase(); return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(e) && e.length <= 200 ? e : ''; };
const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
const cents = (v) => { const n = Math.round(Number(String(v ?? '').replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) && n >= 0 && n <= 100_000_000 ? n : null; };
const dayOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const httpsOk = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const id12 = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const reply = (obj, status = 200, headers = {}) => {
  const h = new Headers({ 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' });
  for (const [k, v] of Object.entries(headers)) { if (Array.isArray(v)) v.forEach((x) => h.append(k, x)); else if (v != null) h.set(k, v); }
  return new Response(JSON.stringify(obj), { status, headers: h });
};

// ---- the shared cookie ----------------------------------------------------------------------------------------------------------------
/** `Domain=nrnszn.com` on the real site (so every sub-site gets it); host-only on previews (pages.dev, localhost). */
export const cookieDomain = (host) => { const h = String(host || '').toLowerCase().split(':')[0]; return h === 'nrnszn.com' || h.endsWith('.nrnszn.com') ? 'nrnszn.com' : ''; };
const attrs = (host, maxAge) => `Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax${cookieDomain(host) ? `; Domain=${cookieDomain(host)}` : ''}`;

export async function sessionCookie(env, userId, host, now = Date.now()) {
  const exp = String(now + DAYS * 86400_000);
  return `${COOKIE}=${userId}.${exp}.${await hmac(env.NRN_ACCOUNT_SECRET, `${userId}.${exp}`)}; ${attrs(host, DAYS * 86400)}`;
}
export const clearCookie = (host) => `${COOKIE}=; ${attrs(host, 0)}`;

/** The account id in a request's cookie, if the signature and expiry are good (no database needed). */
export async function sessionUserId(request, env, now = Date.now()) {
  if (!accountsOn(env)) return null;
  const raw = (request.headers.get('cookie') || '').split(/;\s*/).filter((c) => c.startsWith(`${COOKIE}=`)).map((c) => c.slice(COOKIE.length + 1));
  for (const v of raw) {   // a stale host-only cookie may sit next to the domain one: any good one wins
    const [id, exp, sig, extra] = v.split('.');
    if (!id || !exp || !sig || extra !== undefined || !/^\d+$/.test(exp) || Number(exp) < now || id.length > 64) continue;
    if (await same(sig, await hmac(env.NRN_ACCOUNT_SECRET, `${id}.${exp}`))) return id;
  }
  return null;
}
export async function currentAccount(request, env, now = Date.now()) {
  const id = await sessionUserId(request, env, now);
  if (!id) return null;
  const db = await accountsDb(env);
  return db ? db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first() : null;
}

/** Adds or updates an account by email (same rules as luoh's upsertUser: never turns marketing email OFF here). */
export async function upsertAccount(db, { email, name, provider }, now = Date.now()) {
  const old = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (old) {
    await db.prepare('UPDATE users SET last_seen = ?, name = COALESCE(?, name) WHERE id = ?').bind(now, name || null, old.id).run();
    return { ...old, name: name || old.name };
  }
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO users (id, email, name, provider, created_at, last_seen, marketing) VALUES (?, ?, ?, ?, ?, ?, 0)').bind(id, email, name || null, provider, now, now).run();
  return { id, email, name: name || null, provider, created_at: now, marketing: 0 };
}
export const publicAccount = (u) => ({ email: u.email, name: u.name || null, since: u.created_at || null });

// ---- where a sign-in may go back to ------------------------------------------------------------------------------------------------
/** A safe place to return to: a path on this site, or a page on one of the NuRenaissance sites. Anything else = '/account'. */
export function safeReturn(v) {
  const s = String(v || '');
  if (/^\/(?![/\\])[^\s]*$/.test(s) && s.length <= 500) return s;
  try { const u = new URL(s); if (ORIGINS.includes(u.origin) && s.length <= 500 && !u.username && !u.password) return u.href; } catch { /* not a URL */ }
  return '/account';
}
// NuRenaissance sites may read who is signed in (credentials). Any other site gets no CORS headers.
const corsFor = (request) => {
  const o = request.headers.get('origin');
  if (o && ORIGINS.includes(o)) return { 'access-control-allow-origin': o, 'access-control-allow-credentials': 'true', vary: 'Origin' };
  return { vary: 'Origin' };
};

// ---- Google ------------------------------------------------------------------------------------------------------------------------
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let certCache = null;
async function googleCerts(env) {
  if (env.__googleCerts) return env.__googleCerts();
  if (certCache && certCache.until > Date.now()) return certCache.keys;
  const keys = await (await fetch(CERTS)).json();
  certCache = { keys, until: Date.now() + 3600_000 };
  return keys;
}
/** The checked claims of a Google ID token, or null (same checks as luoh's verifyGoogleToken). */
export async function verifyGoogle(token, env, now = Date.now()) {
  const clientId = env.GOOGLE_CLIENT_ID, parts = String(token || '').split('.');
  if (parts.length !== 3 || !clientId) return null;
  let header, claims;
  try { header = JSON.parse(new TextDecoder().decode(fromB64u(parts[0]))); claims = JSON.parse(new TextDecoder().decode(fromB64u(parts[1]))); } catch { return null; }
  if (!header || header.alg !== 'RS256') return null;
  const jwk = ((await googleCerts(env)).keys || []).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64u(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`)))) return null;
  if (claims.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || !(Number(claims.exp) > now / 1000)) return null;
  if (!claims.email || claims.email_verified === false || claims.email_verified === 'false') return null;
  return claims;
}

// ---- email link -----------------------------------------------------------------------------------------------------------------
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** The sign-in email (Nov 21, 2026, Nick: "more official"): a branded card that works in Gmail, Apple Mail and Outlook (tables and inline
 *  styles only, no web fonts, a PNG logo from the site, a light card so dark-mode apps do not invert it badly), a hidden preview line,
 *  the button, the link written out in case the button is blocked, and a footer that says who sent it and why. Plain-text copy too. */
export function signInEmail(link, origin = 'https://www.nrnszn.com') {
  const site = /^https:\/\/[\w.-]+$/.test(origin) ? origin : 'https://www.nrnszn.com';
  const L = escHtml(link), apps = 'Certified, NuDirectory and luoh';
  const subject = 'Sign in to NuRenaissance';
  const text = `Sign in to NuRenaissance\n\nUse this link to sign in:\n${link}\n\nIt works once, for the next ${LINK_MINUTES} minutes, and signs you in to every NuRenaissance app (${apps}).\n\nDidn't ask for this? Ignore this email: nobody can sign in without the link.\n\nNuRenaissance Media\n${site.replace('https://', '')}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f3f0f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f3f0f8;">Your one-time link to sign in. It works for ${LINK_MINUTES} minutes.&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f0f8;"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e4dcef;">
    <tr><td align="center" style="background:#140f1f;padding:28px 24px 22px;">
      <img src="${site}/email/mascot.png" width="72" height="72" alt="" style="display:block;border:0;width:72px;height:72px;">
      <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:bold;color:#f5c542;letter-spacing:0.3px;padding-top:8px;">NuRenaissance</div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#b9b0cf;padding-top:4px;">Empowering creatives</div>
    </td></tr>
    <tr><td style="padding:32px 32px 8px;font-family:Arial,Helvetica,sans-serif;color:#1d1528;">
      <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#1d1528;">Sign in to your account</h1>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.55;color:#3d3450;">Tap the button below to sign in. One sign-in works on every NuRenaissance app: ${apps}.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center" bgcolor="#c8175f" style="border-radius:999px;">
        <a href="${L}" style="display:inline-block;padding:15px 36px;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">Sign in to NuRenaissance</a>
      </td></tr></table>
      <p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#5b5170;text-align:center;">This link works <strong>once</strong>, for the next <strong>${LINK_MINUTES} minutes</strong>.</p>
    </td></tr>
    <tr><td style="padding:20px 32px 28px;font-family:Arial,Helvetica,sans-serif;">
      <p style="margin:0 0 6px;font-size:13px;color:#6f6585;">Button not working? Copy this link into your browser:</p>
      <p style="margin:0;font-size:13px;line-height:1.45;word-break:break-all;"><a href="${L}" style="color:#7a3cc4;">${L}</a></p>
    </td></tr>
    <tr><td style="padding:18px 32px;background:#faf8fd;border-top:1px solid #eee8f5;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#6f6585;">
      Didn't ask for this? You can ignore this email: nobody can sign in without the link, and your account stays as it is.
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;"><tr><td align="center" style="padding:18px 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8a8199;">
    NuRenaissance Media<br><a href="${site}" style="color:#8a8199;">${site.replace('https://', '')}</a> · <a href="${site}/privacy-policy" style="color:#8a8199;">Privacy policy</a>
  </td></tr></table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}

/** E-mail sign-in links work through Cloudflare Email Sending when set up, else through Resend. */
export const emailSignInReady = (env) => cloudflareMailReady(env) || !!env.RESEND_API_KEY;

export async function sendLink(db, env, { email, returnTo, origin, ip }, now = Date.now()) {
  if (!emailSignInReady(env)) return { ok: false, status: 503, message: 'Email sign-in is not set up yet. Use Google for now.' };
  const to = cleanEmail(email);
  if (!to) return { ok: false, status: 400, message: 'That does not look like an email address.' };
  const mine = await db.prepare('SELECT COUNT(*) AS n FROM login_links WHERE email = ? AND created_at > ?').bind(to, now - 10 * 60_000).first();
  if (Number(mine && mine.n) >= 3) return { ok: false, status: 429, message: 'We sent a few links already. Check your inbox (and spam), or try again in a few minutes.' };
  if (ip !== undefined) {   // a scrambled code of the sender's address, kept a day, only to count sign-in emails per address
    const k = (await sha256(`link-ip|${ip || 'unknown'}`)).slice(0, 24);
    await db.prepare('CREATE TABLE IF NOT EXISTS link_tries (k TEXT NOT NULL, at INTEGER NOT NULL)').run();
    const fromHere = await db.prepare('SELECT COUNT(*) AS n FROM link_tries WHERE k = ? AND at > ?').bind(k, now - 3600_000).first();
    if (Number(fromHere && fromHere.n) >= LINKS_PER_IP_HOUR) return { ok: false, status: 429, message: 'Too many sign-in emails from here. Try again in an hour, or use Google.' };
    await db.batch([
      db.prepare('INSERT INTO link_tries (k, at) VALUES (?, ?)').bind(k, now),
      db.prepare('DELETE FROM link_tries WHERE at < ?').bind(now - 86400_000),
    ]);
  }
  const all = await db.prepare('SELECT COUNT(*) AS n FROM login_links WHERE created_at > ?').bind(now - 86400_000).first();
  if (Number(all && all.n) >= LINKS_PER_DAY) return { ok: false, status: 429, message: 'Email sign-in is busy today. Please use Google, or try again tomorrow.' };
  const token = randomToken(), hash = await sha256(token);
  await db.batch([
    db.prepare('INSERT INTO login_links (token_hash, email, marketing, created_at, expires_at) VALUES (?, ?, 0, ?, ?)').bind(hash, to, now, now + LINK_MINUTES * 60_000),
    db.prepare('INSERT OR REPLACE INTO link_returns (token_hash, return_to) VALUES (?, ?)').bind(hash, safeReturn(returnTo)),
  ]);
  const link = `${origin}/api/account/verify?t=${token}`;
  const viaCf = cloudflareMailReady(env);
  const mail = { from: env.ACCOUNTS_FROM_EMAIL || (viaCf ? CF_ACCOUNT_FROM : 'NuRenaissance <account@mail.nrnszn.com>'), to, ...signInEmail(link, origin) };
  const r = viaCf ? await sendViaCloudflare(env, mail) : await (env.__fetch || fetch)('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(mail),
  });
  if (!r.ok) { console.error(viaCf ? 'cloudflare mail' : 'resend', r.status); return { ok: false, status: 502, message: 'The email could not be sent. Try again, or use Google.' }; }
  return { ok: true, sent: true };
}
export async function useLink(db, token, now = Date.now()) {
  const hash = await sha256(String(token || ''));
  const row = await db.prepare('SELECT * FROM login_links WHERE token_hash = ?').bind(hash).first();
  if (!row || row.used_at || Number(row.expires_at) < now) return null;
  const done = await db.prepare('UPDATE login_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, hash).run();
  if (!done.meta || !done.meta.changes) return null;   // tapped twice at the same moment: only the first one counts
  const ret = await db.prepare('SELECT return_to FROM link_returns WHERE token_hash = ?').bind(hash).first();
  return { email: row.email, returnTo: ret ? safeReturn(ret.return_to) : '/account' };
}

// ---- one-time tickets for the backends of our own sites (Cloudflare) ---------------------------------------------------------------
/** A one-time ticket for a NuRenaissance site whose BACKEND must learn, for sure, who is signed in: the page asks for it
 *  (POST /api/account/ticket, cookie), hands it to its backend, which trades it at /api/account/redeem with that site's Origin. */
export async function makeTicket(db, userId, origin, now = Date.now()) {
  const t = randomToken();
  await db.prepare('INSERT INTO account_tickets (token_hash, user_id, origin, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(t), userId, origin, now, now + TICKET_MS).run();
  return t;
}
export async function redeemTicket(db, ticket, origin, now = Date.now()) {
  if (!ORIGINS.includes(origin)) return null;
  const hash = await sha256(String(ticket || ''));
  const row = await db.prepare('SELECT * FROM account_tickets WHERE token_hash = ?').bind(hash).first();
  if (!row || row.used_at || Number(row.expires_at) < now || row.origin !== origin) return null;
  const done = await db.prepare('UPDATE account_tickets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, hash).run();
  if (!done.meta || !done.meta.changes) return null;
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(row.user_id).first();
  return u ? { ...publicAccount(u), id: u.id } : null;
}

// ---- saved items (NuDirectory favorites) ----------------------------------------------------------------
export const SAVED_APPS = { directory: ['listing'] };

// NuDirectory "My listings" (Nov 21, 2026): its backend function (nu-account) only answers calls that carry a key, and a page cannot
// send one without a CORS preflight that the backend rejects. So the NuDirectory page asks HERE (cookie), and this server makes the
// one-time ticket and calls the function with NuDirectory's PUBLIC (publishable) key, which is already in that public page.
export const DIRECTORY = 'https://directory.nrnszn.com';
export const DIRECTORY_FN = directoryFn({}, 'nu-account');   // NuDirectory's Cloudflare backend; DIRECTORY_URL can change it
export const DIRECTORY_PUBLIC_KEY = 'sb_publishable_xM1xvQQllNzFM7dIBeS3mQ_U6KgDPyL';
export async function directoryListings(db, env, uid, b) {
  if (!b || !['mine', 'claim', 'edit', 'remove'].includes(b.action)) return { status: 400, body: { ok: false, message: 'Unknown request.' } };
  const ticket = await makeTicket(db, uid, DIRECTORY);
  const body = b.action === 'claim' || b.action === 'remove' ? { action: b.action, ticket, table: String(b.table || ''), id: String(b.id || '') }
    : b.action === 'edit' ? { action: 'edit', ticket, table: String(b.table || ''), id: String(b.id || ''), fields: b.fields && typeof b.fields === 'object' && !Array.isArray(b.fields) ? Object.fromEntries(Object.entries(b.fields).slice(0, 10).map(([k, v]) => [String(k).slice(0, 40), String(v ?? '').slice(0, 5100)])) : {} }
    : { action: 'mine', ticket };
  try {
    const r = await (env.__fetch || fetch)(directoryFn(env, 'nu-account'), { method: 'POST', headers: { 'content-type': 'application/json', apikey: DIRECTORY_PUBLIC_KEY, origin: DIRECTORY }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
    const j = await r.json().catch(() => null);
    if (!j) return { status: 502, body: { ok: false, message: 'NuDirectory did not answer properly. Try again.' } };
    return { status: r.ok ? 200 : r.status, body: j.ok ? j : { ok: false, message: j.error || j.message || 'Could not load your listings right now.' } };
  } catch (e) { console.error('directory listings', e); return { status: 502, body: { ok: false, message: 'NuDirectory did not answer. Try again in a minute.' } }; }
}
// The account dashboard (/account) shows what each app keeps for this account. Certified's Passport lives in Certified's own database,
// so this server makes a one-time ticket for play.nrnszn.com and asks Certified's function (`passport_account`, read only), which
// trades the ticket at /api/account/redeem like the Certified page itself does. Its key is the public publishable key in play.nrnszn.com.
export const CERTIFIED = 'https://play.nrnszn.com';
export const CERTIFIED_FN = 'https://certified-backend.nurrenaissance.workers.dev/functions/v1/widget';
export const CERTIFIED_PUBLIC_KEY = 'sb_publishable_1G2xfrTIlTMwBnbofIKEeg_MRXYrueZ';
export async function certifiedPassport(db, env, uid) {
  const ticket = await makeTicket(db, uid, CERTIFIED);
  try {
    const r = await (env.__fetch || fetch)(CERTIFIED_FN, { method: 'POST', headers: { 'content-type': 'text/plain', apikey: CERTIFIED_PUBLIC_KEY }, body: JSON.stringify({ action: 'passport_account', ticket }), signal: AbortSignal.timeout(12000) });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) return { status: 502, body: { ok: false, message: 'Certified did not answer properly. Try again in a minute.' } };
    const stamps = (Array.isArray(j.stamps) ? j.stamps : []).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.day))).map((x) => ({ day: x.day, method: x.method === 'door' ? 'door' : 'game' }));
    const today = j.today && /^\d{4}-\d{2}-\d{2}$/.test(String(j.today.day)) ? { day: j.today.day, open: !!j.today.open } : null;
    return { status: 200, body: { ok: true, linked: !!j.linked, stamps, today } };
  } catch (e) { console.error('certified passport', e); return { status: 502, body: { ok: false, message: 'Certified did not answer. Try again in a minute.' } }; }
}
/** luoh projects saved on this account (names and dates only, never the edit itself). */
export async function luohFor(db, uid) {
  const rows = (await db.prepare('SELECT id, name, updated_at AS at FROM projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20').bind(uid).all()).results || [];
  const n = await db.prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id = ?').bind(uid).first();
  return { count: Number((n && n.n) || 0), recent: rows.map((r) => ({ id: r.id, name: r.name || 'Untitled project', at: r.at })) };
}
// ---- "Download my data" ---------------------------------------------------------------------------------------------------------
// Everything this site holds about one account, as one JSON file the person can keep: the profile, saved items, saved luoh projects (the edits,
// not videos), their client projects and payments with us, and whether a profile picture is set (the picture itself is included). What other apps keep
// on their own servers (Certified stamps, NuDirectory listings) is not in here; `notes` says so.
export async function exportAccount(db, u, now = Date.now()) {
  const projects = (await db.prepare('SELECT id, name, updated_at, data FROM projects WHERE user_id = ? ORDER BY updated_at DESC').bind(u.id).all()).results || [];
  const av = await db.prepare('SELECT mime, data, updated_at FROM account_avatars WHERE user_id = ?').bind(u.id).first();
  return {
    exportedAt: new Date(now).toISOString(),
    about: 'Everything the NuRenaissance website holds about your account. Keep it somewhere safe: it contains your saved projects.',
    account: { email: u.email, name: u.name || null, signedUpWith: u.provider || null, createdAt: u.created_at ? new Date(u.created_at).toISOString() : null, lastSeen: u.last_seen ? new Date(u.last_seen).toISOString() : null, newsAndOffers: !!u.marketing },
    savedItems: { directory: await listSaved(db, u.id, 'directory') },
    luohProjects: projects.map((r) => ({ id: r.id, name: r.name || 'Untitled project', updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null, edits: r.data })),
    clientProjects: await projectsFor(db, u.email),
    payments: await paymentsFor(db, u.email),
    profilePicture: av ? { updatedAt: new Date(av.updated_at).toISOString(), dataUrl: `data:${av.mime};base64,${av.data}` } : null,
    notes: ['Your Certified Passport stamps are kept by the Certified app, and your NuDirectory listings by NuDirectory. Email support@nrnszn.com for a copy of those.'],
  };
}
// ---- profile picture ------------------------------------------------------------------------------------------------------------
// The page shrinks the picture to a 256 px square JPEG before sending it, so it is small. The server only accepts real JPEG / PNG /
// WebP bytes (checked by their first bytes, not by what the browser says) up to AVATAR_MAX, and only serves it back to its owner.
export const AVATAR_MAX = 150_000;
const MAGIC = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
export async function setAvatar(db, userId, image, now = Date.now()) {
  if (image === null || image === '') { await db.prepare('DELETE FROM account_avatars WHERE user_id = ?').bind(userId).run(); return { ok: true, avatar: null }; }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(image || ''));
  if (!m) return { ok: false, message: 'Pick a JPEG, PNG or WebP picture.' };
  let bytes; try { bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)); } catch { return { ok: false, message: 'That picture could not be read.' }; }
  if (bytes.length > AVATAR_MAX) return { ok: false, message: 'That picture is too big. Try another one.' };
  if (!MAGIC[m[1]].every((b, i) => bytes[i] === b) || (m[1] === 'image/webp' && String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP')) return { ok: false, message: 'That file is not a picture.' };
  await db.prepare('INSERT INTO account_avatars (user_id, mime, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at').bind(userId, m[1], m[2], now).run();
  return { ok: true, avatar: now };
}
export async function avatarAt(db, userId) {
  const r = await db.prepare('SELECT updated_at FROM account_avatars WHERE user_id = ?').bind(userId).first();
  return r ? r.updated_at : null;
}
export const SAVED_MAX = 500;
export async function listSaved(db, userId, app) {
  return ((await db.prepare('SELECT kind, item_id AS id, title, url, created_at AS at FROM account_saved WHERE user_id = ? AND app = ? ORDER BY created_at DESC LIMIT ?').bind(userId, app, SAVED_MAX).all()).results || []);
}
export async function setSaved(db, userId, x, now = Date.now()) {
  x = x || {};
  const kinds = SAVED_APPS[x.app];
  if (!kinds || !kinds.includes(x.kind)) return { ok: false, message: 'Unknown item.' };
  const id = text(x.id, 100);
  if (!id || !/^[\w:.\-]+$/.test(id)) return { ok: false, message: 'Unknown item.' };
  if (!x.on) { await db.prepare('DELETE FROM account_saved WHERE user_id = ? AND app = ? AND kind = ? AND item_id = ?').bind(userId, x.app, x.kind, id).run(); return { ok: true, on: false }; }
  const url = text(x.url, 500);
  if (url && !(url.startsWith('/') && !url.startsWith('//')) && !httpsOk(url)) return { ok: false, message: 'Bad link.' };
  const n = await db.prepare('SELECT COUNT(*) AS n FROM account_saved WHERE user_id = ? AND app = ?').bind(userId, x.app).first();
  if (Number(n && n.n) >= SAVED_MAX) return { ok: false, message: `You can save up to ${SAVED_MAX}. Remove a few first.` };
  await db.prepare('INSERT INTO account_saved (user_id, app, kind, item_id, title, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, app, kind, item_id) DO UPDATE SET title = excluded.title, url = excluded.url')
    .bind(userId, x.app, x.kind, id, text(x.title, 200), url, now).run();
  return { ok: true, on: true };
}

// ---- client projects ------------------------------------------------------------------------------------------------------------
function shapeProjects(rows, pays, { admin = false, files = [] } = {}) {
  const by = new Map(rows.map((p) => [p.id, []]));
  for (const x of pays) if (by.has(x.project_id)) by.get(x.project_id).push({ id: x.id, amount: x.amount_cents, method: x.method, paidOn: x.paid_on, note: x.note });
  return rows.map((p) => {
    const payments = by.get(p.id).sort((a, b) => (a.paidOn < b.paidOn ? 1 : -1)), paid = payments.reduce((s, x) => s + x.amount, 0);
    return {
      id: p.id, title: p.title, service: p.service, status: p.status, statusLabel: STATUS_LABEL[p.status] || p.status, total: p.total_cents, paid,
      balance: Math.max(0, p.total_cents - paid), due: p.due, note: p.note, link: p.link, updatedAt: p.updated_at, payments,
      deliverables: files.filter((f) => f.project_id === p.id).sort((a, b) => b.created_at - a.created_at).map((f) => ({ id: f.id, title: f.title, link: f.link, note: f.note, state: f.state, reply: f.reply, at: f.created_at, respondedAt: f.responded_at || null })),
      ...(admin ? { email: p.email, clientName: p.client_name, createdAt: p.created_at } : {}),
    };
  });
}
const ORDER = `CASE status WHEN 'in-progress' THEN 0 WHEN 'review' THEN 1 WHEN 'booked' THEN 2 WHEN 'requested' THEN 3 WHEN 'quote' THEN 3 WHEN 'paused' THEN 4 WHEN 'done' THEN 5 ELSE 6 END, updated_at DESC`;
export async function projectsFor(db, email) {
  const rows = (await db.prepare(`SELECT * FROM client_projects WHERE email = ? ORDER BY ${ORDER}`).bind(email).all()).results || [];
  if (!rows.length) return [];
  const pays = (await db.prepare(`SELECT * FROM client_payments WHERE project_id IN (${rows.map(() => '?').join(',')})`).bind(...rows.map((r) => r.id)).all()).results || [];
  return shapeProjects(rows, pays, { files: await filesFor(db, rows.map((r) => r.id)) });
}
async function filesFor(db, ids) {
  if (!ids.length) return [];
  return (await db.prepare(`SELECT * FROM client_deliverables WHERE project_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results || [];
}
export async function allProjects(db) {
  const rows = (await db.prepare(`SELECT * FROM client_projects ORDER BY ${ORDER}`).all()).results || [];
  const pays = (await db.prepare('SELECT * FROM client_payments').all()).results || [];
  const list = shapeProjects(rows, pays, { admin: true, files: (await db.prepare('SELECT * FROM client_deliverables').all()).results || [] });
  const accounts = new Set(((await db.prepare(`SELECT email FROM users WHERE email IN (SELECT email FROM client_projects)`).all()).results || []).map((r) => r.email));
  const open = list.filter((p) => p.status !== 'done' && p.status !== 'cancelled');
  const users = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  return {
    projects: list.map((p) => ({ ...p, hasAccount: accounts.has(p.email) })),
    totals: { projects: list.length, open: open.length, owed: list.filter((p) => p.status !== 'cancelled').reduce((s, p) => s + p.balance, 0), accounts: Number((users && users.n) || 0) },
  };
}
export async function saveProject(db, p, now = Date.now()) {
  p = p || {};
  const email = cleanEmail(p.email), title = text(p.title, 120), total = cents(p.total);
  if (!email) return { ok: false, message: "Type the client's email address (it is how their account finds the project)." };
  if (!title) return { ok: false, message: 'Give the project a name.' };
  if (total === null) return { ok: false, message: 'The total must be a number of dollars, like 450 or 450.00.' };
  const status = STATUSES.includes(p.status) ? p.status : 'booked';
  const due = p.due ? (dayOk(p.due) ? p.due : null) : '';
  if (due === null) return { ok: false, message: 'The due date is not a real date.' };
  const link = text(p.link, 500);
  if (link && !httpsOk(link)) return { ok: false, message: 'The link must start with https://' };
  const row = [email, text(p.clientName, 120), title, text(p.service, 120), status, total, due, text(p.note, 2000), link];
  if (p.id) {
    const r = await db.prepare('UPDATE client_projects SET email=?, client_name=?, title=?, service=?, status=?, total_cents=?, due=?, note=?, link=?, updated_at=? WHERE id=?').bind(...row, now, String(p.id)).run();
    if (!r.meta || !r.meta.changes) return { ok: false, message: 'That project is not there any more. Reload the page.' };
    return { ok: true, id: String(p.id) };
  }
  const id = id12();
  await db.prepare('INSERT INTO client_projects (email, client_name, title, service, status, total_cents, due, note, link, created_at, updated_at, id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(...row, now, now, id).run();
  return { ok: true, id };
}
export async function deleteProject(db, id) {
  await db.batch([db.prepare('DELETE FROM client_deliverables WHERE project_id = ?').bind(String(id || '')), db.prepare('DELETE FROM client_payments WHERE project_id = ?').bind(String(id || '')), db.prepare('DELETE FROM client_projects WHERE id = ?').bind(String(id || ''))]);
  return { ok: true };
}
export async function addPayment(db, x, now = Date.now()) {
  x = x || {};
  const p = await db.prepare('SELECT id FROM client_projects WHERE id = ?').bind(String(x.projectId || '')).first();
  if (!p) return { ok: false, message: 'That project is not there any more. Reload the page.' };
  const amount = cents(x.amount);
  if (!amount) return { ok: false, message: 'Type how much was paid, like 150 or 150.00.' };
  const paidOn = x.paidOn || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now));
  if (!dayOk(paidOn)) return { ok: false, message: 'The payment date is not a real date.' };
  const id = id12();
  await db.prepare('INSERT INTO client_payments (id, project_id, amount_cents, method, paid_on, note, created_at) VALUES (?,?,?,?,?,?,?)').bind(id, p.id, amount, METHODS.includes(x.method) ? x.method : 'other', paidOn, text(x.note, 200), now).run();
  await db.prepare('UPDATE client_projects SET updated_at = ? WHERE id = ?').bind(now, p.id).run();
  return { ok: true, id };
}
export async function deletePayment(db, id) { await db.prepare('DELETE FROM client_payments WHERE id = ?').bind(String(id || '')).run(); return { ok: true }; }

// ---- files to review ------------------------------------------------------------------------------------------------------------
export const FILE_STATES = ['waiting', 'approved', 'changes'];
/** Nick adds (or edits) a file for a project to review. https links only. A changed link or note puts it back to "waiting". */
export async function saveDeliverable(db, x, now = Date.now()) {
  x = x || {};
  const p = await db.prepare('SELECT id FROM client_projects WHERE id = ?').bind(String(x.projectId || '')).first();
  if (!p) return { ok: false, message: 'That project is not there any more. Reload the page.' };
  const title = text(x.title, 120), link = text(x.link, 500), note = text(x.note, 1000);
  if (!title) return { ok: false, message: 'Give the file a name, like "Final cut v2".' };
  if (!link || !httpsOk(link)) return { ok: false, message: 'The link must start with https:// (a Drive, Dropbox or YouTube link works).' };
  if (x.id) {
    const r = await db.prepare("UPDATE client_deliverables SET title=?, link=?, note=?, state='waiting', reply='', responded_at=NULL WHERE id=? AND project_id=?").bind(title, link, note, String(x.id), p.id).run();
    if (!r.meta || !r.meta.changes) return { ok: false, message: 'That file is not there any more. Reload the page.' };
    await db.prepare('UPDATE client_projects SET updated_at = ? WHERE id = ?').bind(now, p.id).run();
    return { ok: true, id: String(x.id) };
  }
  const n = await db.prepare('SELECT COUNT(*) AS n FROM client_deliverables WHERE project_id = ?').bind(p.id).first();
  if (Number(n && n.n) >= 30) return { ok: false, message: 'A project can hold up to 30 files. Remove an old one first.' };
  const id = id12();
  await db.prepare('INSERT INTO client_deliverables (id, project_id, title, link, note, created_at) VALUES (?,?,?,?,?,?)').bind(id, p.id, title, link, note, now).run();
  await db.prepare('UPDATE client_projects SET updated_at = ? WHERE id = ?').bind(now, p.id).run();
  return { ok: true, id, projectId: p.id };
}
export async function deleteDeliverable(db, id) { await db.prepare('DELETE FROM client_deliverables WHERE id = ?').bind(String(id || '')).run(); return { ok: true }; }
/** The signed-in client answers: approve, or ask for changes (with a note). Only their own project's files; only while waiting or re-answering. */
export async function respondDeliverable(db, user, x, now = Date.now()) {
  x = x || {};
  const row = await db.prepare('SELECT d.*, p.email AS owner_email, p.title AS project_title, p.client_name AS client_name FROM client_deliverables d JOIN client_projects p ON p.id = d.project_id WHERE d.id = ?').bind(String(x.id || '')).first();
  if (!row || String(row.owner_email).toLowerCase() !== String(user.email || '').toLowerCase()) return { ok: false, status: 404, message: 'That file is not on your account.' };
  const state = x.state === 'approved' ? 'approved' : x.state === 'changes' ? 'changes' : null;
  if (!state) return { ok: false, status: 400, message: 'Choose Approve or Request changes.' };
  const reply = text(x.reply, 1000);
  if (state === 'changes' && !reply) return { ok: false, status: 400, message: 'Tell us what to change so we can fix it.' };
  await db.prepare('UPDATE client_deliverables SET state=?, reply=?, responded_at=? WHERE id=?').bind(state, state === 'approved' ? reply : reply, now, row.id).run();
  await db.prepare('UPDATE client_projects SET updated_at = ? WHERE id = ?').bind(now, row.project_id).run();
  return { ok: true, state, file: { id: row.id, title: row.title, projectTitle: row.project_title, clientName: row.client_name || user.name || '', email: row.owner_email, reply } };
}

/** Card / Apple Pay payments Stripe reported for this email (src/edge/stripe.js), newest first. */
export async function paymentsFor(db, email) {
  return ((await db.prepare('SELECT amount_cents AS amount, currency, what, paid_at AS at FROM account_payments WHERE email = ? ORDER BY paid_at DESC LIMIT 100').bind(email).all()).results || []);
}

/** A Services request sent while signed in (functions/api/service-lead.js, after the lead was saved) also appears in Your projects as
 *  "Quote requested", under the ACCOUNT's email, with the estimate the page worked out. Our own page only; the same request twice within
 *  ten minutes is kept once. Never throws: the lead itself is already saved. */
export async function recordRequest(request, env, bodyText, now = Date.now()) {
  try {
    const o = request.headers.get('origin');
    if (o && o !== new URL(request.url).origin) return null;
    const uid = await sessionUserId(request, env); if (!uid) return null;
    const db = await accountsDb(env), u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first(); if (!u) return null;
    let p = {}; try { p = JSON.parse(bodyText) || {}; } catch { return null; }
    const title = text(p.summary, 120) || 'Service request';
    const dup = await db.prepare("SELECT id FROM client_projects WHERE email = ? AND status = 'requested' AND title = ? AND created_at > ?").bind(u.email, title, now - 600_000).first();
    if (dup) return dup.id;
    const total = Number(p.total), out = await saveProject(db, { email: u.email, clientName: u.name || text(p.name, 120), title, service: text(p.role, 120), status: 'requested',
      total: Number.isFinite(total) && total > 0 ? total : 0, note: 'We got your request and will send a quote soon.' }, now);
    return out.ok ? out.id : null;
  } catch (e) { console.error('account request', e); return null; }
}

/** Erase my account (luoh projects saved on it too, as luoh's own delete does). Client projects are Nick's business records and stay. */
export async function deleteAccount(db, user) {
  await db.batch([
    db.prepare('DELETE FROM projects WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM login_links WHERE email = ?').bind(user.email),
    db.prepare('DELETE FROM account_tickets WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM account_saved WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM account_avatars WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
}

// ---- the HTTP side: /api/account/<what> -----------------------------------------------------------------------------------------
const redirect = (to, cookies = []) => { const h = new Headers({ location: to, 'cache-control': 'no-store' }); cookies.forEach((c) => h.append('set-cookie', c)); return new Response(null, { status: 303, headers: h }); };
const offMsg = 'Accounts are not switched on yet.';

export async function accountRequest({ request, env, params }) {
  env = env || {};
  const url = new URL(request.url), what = [].concat((params && params.path) || []).join('/') || url.pathname.replace(/^\/api\/account\/?/, '');
  const host = url.host, method = request.method, cors = corsFor(request);
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '600' } });
  try {
    if (what === 'me' && method === 'GET') {
      const info = { on: accountsOn(env), google: !!env.GOOGLE_CLIENT_ID, email: emailSignInReady(env), clientId: env.GOOGLE_CLIENT_ID || '' };
      if (!info.on) return reply({ ...info, user: null }, 200, cors);
      const u = await currentAccount(request, env);
      if (!u) return reply({ ...info, user: null }, 200, cors);
      // Client projects (money) only for this site's own Account page, never for another site's script.
      const o = request.headers.get('origin');
      if (url.searchParams.get('projects') === '1' && (!o || o === url.origin)) { const db = await accountsDb(env); return reply({ ...info, user: publicAccount(u), projects: await projectsFor(db, u.email), payments: await paymentsFor(db, u.email), payLink: PAY_LINK,
        saved: { directory: await listSaved(db, u.id, 'directory') }, luoh: await luohFor(db, u.id), avatar: await avatarAt(db, u.id) }, 200, cors); }
      return reply({ ...info, user: publicAccount(u) }, 200, cors);
    }
    if (!accountsOn(env)) return reply({ ok: false, message: offMsg }, 503, cors);
    const db = await accountsDb(env);

    if (what === 'verify' && method === 'GET') {
      const got = await useLink(db, url.searchParams.get('t'));
      if (!got) return redirect('/account?expired=1');
      const u = await upsertAccount(db, { email: got.email, provider: 'email' });
      return redirect(safeReturn(got.returnTo), [await sessionCookie(env, u.id, host)]);
    }
    // Saved items: the cookie, from our own sites only.
    if (what === 'saved') {
      const o = request.headers.get('origin');
      const cookieOk = !o || o === url.origin || ORIGINS.includes(o);
      const uid = cookieOk ? await sessionUserId(request, env) : null;
      if (!uid) return reply({ ok: false, message: 'Please sign in first.' }, 401, cors);
      if (method === 'GET') {
        const app = url.searchParams.get('app') || '';
        if (!SAVED_APPS[app]) return reply({ ok: false, message: 'Unknown app.' }, 400, cors);
        return reply({ ok: true, items: await listSaved(db, uid, app) }, 200, cors);
      }
      if (method !== 'POST') return reply({ ok: false, message: 'Unknown request.' }, 404, cors);
      let b; try { b = await request.json(); } catch { return reply({ ok: false, message: 'Bad request.' }, 400, cors); }
      const out = await setSaved(db, uid, b);
      return reply(out, out.ok ? 200 : 400, cors);
    }
    // Your own profile picture (the cookie; this site only, never another site's script).
    if (what === 'avatar' && method === 'GET') {
      const o = request.headers.get('origin');
      const uid = !o || o === url.origin ? await sessionUserId(request, env) : null;
      const r = uid ? await db.prepare('SELECT mime, data FROM account_avatars WHERE user_id = ?').bind(uid).first() : null;
      if (!r) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
      return new Response(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)), { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=31536000', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
    }
    if (method !== 'POST') return reply({ ok: false, message: 'Unknown request.' }, 404, cors);
    let body; try { body = await request.json(); } catch { return reply({ ok: false, message: 'Bad request.' }, 400, cors); }
    body = body || {};

    if (what === 'redeem') {   // the backends of our own sites trade a one-time ticket for the account id (no cookie involved)
      const o = request.headers.get('origin') || '';
      const who = await redeemTicket(db, body.ticket, o);
      if (!who) return reply({ ok: false, message: 'That sign-in has expired. Try again.' }, 400, { vary: 'Origin' });
      return reply({ ok: true, user: who }, 200, { vary: 'Origin' });
    }
    // NuDirectory My listings, asked through this server (see directoryListings).
    // Also asked by this site's own Account page (the dashboard), which may only read ('mine').
    if (what === 'listings') {
      const o = request.headers.get('origin') || '';
      if (o !== DIRECTORY && !(o === url.origin && body.action === 'mine')) return reply({ ok: false, message: 'Not allowed.' }, 403, cors);
      const uid = await sessionUserId(request, env);
      if (!uid) return reply({ ok: false, message: 'Please sign in first.' }, 401, cors);
      const out = await directoryListings(db, env, uid, body);
      return reply(out.body, out.status, cors);
    }
    // The Certified Passport for the dashboard: this site's own Account page only.
    if (what === 'passport') {
      if ((request.headers.get('origin') || '') !== url.origin) return reply({ ok: false, message: 'Not allowed.' }, 403);
      const uid = await sessionUserId(request, env);
      if (!uid) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      const out = await certifiedPassport(db, env, uid);
      return reply(out.body, out.status);
    }
    // A one-time ticket for this NuRenaissance site's own backend (Certified Passport, NuDirectory My listings). Cookie + our Origin only.
    if (what === 'ticket') {
      const o = request.headers.get('origin') || '';
      if (!ORIGINS.includes(o) || o === url.origin) return reply({ ok: false, message: 'Not allowed.' }, 403, cors);
      const uid = await sessionUserId(request, env);
      if (!uid) return reply({ ok: false, message: 'Please sign in first.' }, 401, cors);
      return reply({ ok: true, ticket: await makeTicket(db, uid, o) }, 200, cors);
    }
    // Everything below changes the signed-in state, so it must come from this site's own pages (not another site's script).
    const o = request.headers.get('origin');
    if (o && o !== url.origin) return reply({ ok: false, message: 'Not allowed from another site.' }, 403);
    if (what === 'google') {
      const c = await verifyGoogle(body.credential, env);
      if (!c) return reply({ ok: false, message: 'Google sign-in did not work. Try again.' }, 401);
      const u = await upsertAccount(db, { email: String(c.email).toLowerCase(), name: text(c.name, 120) || null, provider: 'google' });
      return reply({ ok: true, user: publicAccount(u), next: safeReturn(body.return) }, 200, { 'set-cookie': await sessionCookie(env, u.id, host) });
    }
    if (what === 'email') {
      const out = await sendLink(db, env, { email: body.email, returnTo: body.return, origin: url.origin, ip: request.headers.get('cf-connecting-ip') || '' });
      return reply(out, out.ok ? 200 : out.status);
    }
    if (what === 'logout') return reply({ ok: true }, 200, { 'set-cookie': [clearCookie(host), ...(cookieDomain(host) ? [`${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`] : [])] });
    if (what === 'continue') {
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      return reply({ ok: true, next: safeReturn(body.return) });
    }
    if (what === 'deliverable') {   // a client approves a file or asks for changes: this site's own page only (origin checked above)
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      const out = await respondDeliverable(db, u, body);
      if (!out.ok) return reply(out, out.status || 400);
      const f = out.file, ok = out.state === 'approved';
      const mail = branded({
        subject: `${f.clientName || f.email} ${ok ? 'approved' : 'asked for changes on'}: ${f.title}`, preheader: f.reply || '', heading: ok ? 'A file was approved' : 'Changes requested',
        paragraphs: [ok ? `${f.clientName || f.email} approved "${f.title}" on ${f.projectTitle}.` : `${f.clientName || f.email} asked for changes to "${f.title}" on ${f.projectTitle}.`],
        rows: [['Project', f.projectTitle], ['File', f.title], ...(f.reply ? [[ok ? 'Note' : 'What to change', f.reply]] : [])], button: { label: 'Open Clients & projects', url: `${url.origin}/admin` },
      });
      const sent = await sendMail(env, env.LEADS_NOTIFY_EMAIL || env.NOTIFY_EMAIL || NOTIFY_EMAIL, mail);
      return reply({ ok: true, state: out.state, notified: sent.sent, projects: await projectsFor(db, u.email) });
    }
    // Remove a luoh project saved on the account (the same as Delete in luoh's My projects).
    if (what === 'export') {   // "Download my data": this site's own account page only, never another site's script
      const o = request.headers.get('origin');
      if (o && o !== url.origin) return reply({ ok: false, message: 'Not allowed.' }, 403);
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      return reply({ ok: true, data: await exportAccount(db, u) }, 200, { 'cache-control': 'no-store' });
    }
    if (what === 'luoh-delete') {
      const uid = await sessionUserId(request, env);
      if (!uid) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      const id = text(body.id, 200);
      if (!id) return reply({ ok: false, message: 'Unknown project.' }, 400);
      await db.prepare('DELETE FROM projects WHERE user_id = ? AND id = ?').bind(uid, id).run();
      return reply({ ok: true, luoh: await luohFor(db, uid) });
    }
    if (what === 'avatar') {
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      const out = await setAvatar(db, u.id, body.image);
      return reply(out, out.ok ? 200 : 400);
    }
    if (what === 'name') {
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      const name = text(body.name, 80);
      await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name || null, u.id).run();
      return reply({ ok: true, user: publicAccount({ ...u, name: name || null }) });
    }
    if (what === 'delete') {
      const u = await currentAccount(request, env);
      if (!u) return reply({ ok: false, message: 'Please sign in first.' }, 401);
      if (cleanEmail(body.confirm) !== String(u.email).toLowerCase()) return reply({ ok: false, message: 'Type your email address exactly to confirm.' }, 400);
      await deleteAccount(db, u);
      return reply({ ok: true, deleted: true }, 200, { 'set-cookie': clearCookie(host) });
    }
    return reply({ ok: false, message: 'Unknown request.' }, 404);
  } catch (e) {
    console.error('account', what, e);
    return reply({ ok: false, message: 'Something went wrong on our side. Try again in a minute.' }, 500, cors);
  }
}
